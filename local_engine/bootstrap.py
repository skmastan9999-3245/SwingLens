"""Stable per-user launcher. Installed independently from signed worker releases."""
import json
import logging
import os
import secrets
import subprocess
import sys
import tempfile
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

HERE = Path(__file__).resolve().parent
if __name__ == "__main__":
    sys.path.insert(0, str(HERE))

from pc_bridge import pair, serve
from release_verify import version_tuple
from update_feed import REPO, SERVICE, download, ReleaseHTTPError
from update_slots import Slots, atomic_json, exclusive, verify_folder

LOG = logging.getLogger("SwingLens")
INTERVAL = 6 * 3600


def safe_error(exc):
    # Never expose credentials, URLs, headers or arbitrary exception text.
    if isinstance(exc, ReleaseHTTPError):
        hints = {401: "Check token validity", 403: "Check repository Contents permission or rate limit",
                 404: "Check private repository access and stable release availability"}
        return f"HTTP {exc.status}: {hints.get(exc.status, 'Release request failed')}"
    if isinstance(exc, OSError):
        return f"{type(exc).__name__} (errno={exc.errno}, winerror={getattr(exc, 'winerror', None)})"
    return type(exc).__name__


def vault():
    from keyring.backends.Windows import WinVaultKeyring
    return WinVaultKeyring()


def status(root, message):
    LOG.info(message)
    atomic_json(root / "updates.json", dict(message=message, time=int(time.time())))


def stop(child):
    if child is None:
        return
    try:
        if child.stdin:
            child.stdin.close()  # EOF asks the worker to stop, including after a launcher crash.
        child.wait(timeout=15)
    except subprocess.TimeoutExpired:
        child.terminate()
        child.wait(timeout=15)


class Supervisor:
    def __init__(self, slots, bundled, *, grace=20, timeout=120, poll=1):
        self.slots, self.root, self.bundled = slots, slots.root, bundled
        self.grace, self.timeout, self.poll = grace, timeout, poll
        self.child = None

    def launch(self, version):
        app = self.slots.verified_app(version)
        nonce = secrets.token_hex(24)
        marker = self.root / ("ready-" + nonce)
        env = dict(os.environ, SWINGLENS_VERSION=version, SWINGLENS_READY=str(marker),
                   SWINGLENS_HOME=str(self.root))
        for name in ("SWINGLENS_SUPABASE_SECRET", "SWINGLENS_SUPABASE_URL"):
            env.pop(name, None)
        LOG.info("Launching verified worker %s", version)
        self.child = subprocess.Popen(
            [str(HERE / "python.exe") if (HERE / "python.exe").is_file() else sys.executable, "-I", "-B", str(app)], cwd=self.root, env=env,
            stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        LOG.info("Worker launched pid=%s", self.child.pid)
        return marker

    def start(self):
        journal = self.slots.journal
        if journal.exists() and self.slots.read()["pending"]:
            status(self.root, "Restoring previous version after interrupted update")
        state = self.slots.initialize(self.bundled)
        self.marker = self.launch(state["current"])

    def close(self):
        stop(self.child)
        self.child = None
        if hasattr(self, "marker"):
            self.marker.unlink(missing_ok=True)

    def healthy(self, version):
        deadline = time.monotonic() + self.timeout
        ready = None
        while self.child.poll() is None and time.monotonic() < deadline:
            if ready is None and self.marker.is_file():
                if self.marker.read_text(encoding="utf8") != f"{self.child.pid} {version}":
                    return False
                ready = time.monotonic()
            if ready is not None and time.monotonic() - ready >= self.grace:
                return self.child.poll() is None
            time.sleep(self.poll)
        return False

    def switch(self, version):
        # Old worker keeps running throughout download, validation and staging.
        self.slots.activate(version)
        try:
            self.close()
            self.marker = self.launch(version)
            if not self.healthy(version):
                LOG.warning("Candidate %s failed readiness; exit=%s; marker=%s", version, self.child.poll(), self.marker.exists())
                raise RuntimeError("Worker did not become ready")
            self.slots.confirm_healthy(version)
        except Exception as exc:
            LOG.warning("Update failed (%s)", safe_error(exc))
            self.close()
            old = self.slots.rollback()
            self.marker = self.launch(old)
            status(self.root, f"Rolled back {version} to {old} after startup failure")
            return False
        status(self.root, f"Running verified update {version}")
        return True

    def check(self, access, fetch=download):
        floor = self.slots.read()["floor"]
        try:
            bundled = verify_folder(self.bundled, self.slots.key)
            if version_tuple(bundled) > version_tuple(floor):
                version = self.slots.stage(self.bundled, floor)
            else:
                token = access()
                if not token:
                    status(self.root, "Private feed access has not been configured")
                    return
                with tempfile.TemporaryDirectory(dir=self.root) as temp:
                    work = Path(temp)
                    if not fetch(work, self.slots.key, floor, token):
                        status(self.root, "Checked the feed. No newer eligible release.")
                        return
                    version = self.slots.stage(work, floor)
        except Exception as exc:
            # Never include request headers, temporary URLs or server response text.
            status(self.root, f"Update check failed ({safe_error(exc)}). Kept installed version.")
            return
        return self.switch(version)

    def run(self):
        delay, due = 5, 0
        try:
            self.start()
            started = time.monotonic()
            while not (self.root / "stop").exists():
                check = self.root / "check"
                if time.monotonic() >= due or check.exists():
                    check.unlink(missing_ok=True)
                    self.check(lambda: vault().get_password(SERVICE, REPO))
                    due = time.monotonic() + INTERVAL
                if self.child.poll() is not None:
                    if time.monotonic() - started > 300:
                        delay = 5
                    LOG.warning("Worker stopped (exit=%s). Retrying in %d seconds", self.child.returncode, delay)
                    self.close()
                    for _ in range(delay):
                        if (self.root / "stop").exists():
                            return
                        time.sleep(1)
                    self.start()
                    started = time.monotonic()
                    delay = min(delay * 2, 300)
                time.sleep(1)
        finally:
            self.close()


def settings(root):
    import tkinter as tk
    from tkinter import messagebox, ttk
    import webbrowser

    window = tk.Tk()
    window.title("SwingLens Runner")
    frame = ttk.Frame(window, padding=24)
    frame.grid()
    ttk.Label(frame, text="SwingLens Runner", font=("Segoe UI", 16, "bold")).grid(sticky="w")
    summary = tk.StringVar()
    ttk.Label(frame, textvariable=summary, wraplength=460).grid(sticky="w", pady=12)
    ttk.Label(frame, text="Use the saved V7 FYERS profile and SwingLens Cloud credential on this PC. "
              "Scanning continues after you close the browser.", wraplength=460).grid(sticky="w")
    ttk.Label(frame, text="Automatic updates from private GitHub releases", font=("Segoe UI", 11, "bold")).grid(sticky="w", pady=(20, 6))
    ttk.Label(frame, text="Use a fine-grained token scoped to SwingLens with read-only Contents. "
              "It is saved in Windows Credential Manager. Leave blank to keep current settings.",
              wraplength=460).grid(sticky="w")
    token = ttk.Entry(frame, show="*", width=60)
    token.grid(sticky="ew", pady=8)
    ttk.Button(frame, text="Open GitHub token settings",
               command=lambda: webbrowser.open("https://github.com/settings/personal-access-tokens/new")).grid(sticky="w")
    buttons = ttk.Frame(frame)
    buttons.grid(sticky="ew", pady=(16, 0))

    def refresh():
        lines = []
        for file, field in [("active.json", "current"), ("updates.json", "message"), ("worker.json", "message")]:
            try:
                item = json.loads((root / file).read_text(encoding="utf8"))
                lines.append(("Selected version " if field == "current" else "Last report · ") + item[field])
            except (OSError, ValueError, KeyError):
                pass
        summary.set("\n".join(lines) or "Save and start to launch the runner.")
        window.after(2000, refresh)

    def start():
        try:
            value = token.get().strip()
            if value:
                if not value.startswith("github_pat_"):
                    raise ValueError()
                vault().set_password(SERVICE, REPO, value)
                token.delete(0, "end")
            (root / "stop").unlink(missing_ok=True)
            (root / "check").touch()
            subprocess.Popen([str(HERE / "python.exe") if (HERE / "python.exe").is_file() else sys.executable, "-I", "-B", str(HERE / "bootstrap.py")], cwd=HERE, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except Exception:
            messagebox.showerror("SwingLens", "Check the fine-grained token and Windows Credential Manager.")

    def disable():
        store = vault()
        if store.get_password(SERVICE, REPO):
            store.delete_password(SERVICE, REPO)
        token.delete(0, "end")

    ttk.Button(buttons, text="Save, start and check", command=start).pack(side="left")
    ttk.Button(buttons, text="Stop runner", command=lambda: (root / "stop").touch()).pack(side="left", padx=6)
    ttk.Button(buttons, text="Remove update token", command=disable).pack(side="left")
    ttk.Button(frame, text="Open dashboard and pair this browser",
               command=lambda: webbrowser.open(pair(root))).grid(sticky="ew", pady=12)
    refresh()
    window.mainloop()


def main():
    root = (Path(os.environ["LOCALAPPDATA"]) / "SwingLens" / "State").resolve()
    root.mkdir(parents=True, exist_ok=True)
    if sys.argv[1:] == ["--settings"]:
        return settings(root)
    if sys.argv[1:] == ["--stop"]:
        (root / "stop").touch()
        return
    if sys.argv[1:] == ["--resume"]:
        (root / "stop").unlink(missing_ok=True)
        (root / "check").touch()
        sys.argv[1:] = []
    if sys.argv[1:] or (root / "stop").exists():
        return
    try:
        with exclusive(root / "launcher.lock"):
            handler = RotatingFileHandler(root / "supervisor.log", maxBytes=500000, backupCount=2)
            handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
            LOG.addHandler(handler)
            LOG.setLevel(logging.INFO)
            try:
                slots = Slots(root, (HERE / "release.pub").read_bytes())
                server = serve(root)
                try:
                    Supervisor(slots, HERE / "bundled").run()
                finally:
                    server.shutdown()
                    server.server_close()
            except Exception as exc:
                status(root, f"Runner unavailable ({safe_error(exc)}). Check installation.")
                return 1
    except OSError:
        return 1  # Another launcher owns the file lock.


if __name__ == "__main__":
    sys.exit(main())
