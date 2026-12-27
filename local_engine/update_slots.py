"""Atomic update journal. Only the stable launcher holds the write lock."""
import json
import os
import shutil
import tempfile
from contextlib import contextmanager
from pathlib import Path

from release_verify import verify_release, version_tuple

META = "manifest.json"
SIG = "manifest.sig"
APP = "runner.pyz"


@contextmanager
def exclusive(path):
    """Nonblocking process lock released by the OS even after a crash."""
    with Path(path).open("a+b") as f:
        f.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def atomic_json(path, data):
    fd, name = tempfile.mkstemp(prefix=".state-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf8") as f:
            json.dump(data, f, allow_nan=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def verify_folder(folder, key, floor="0.0.0"):
    for name, limit in ((META, 65536), (SIG, 64), (APP, 8 * 1024 * 1024)):
        p = folder / name
        if p.resolve() != p or not p.is_file() or p.stat().st_size > limit:
            raise ValueError("Invalid slot file")
    return verify_release((folder / META).read_bytes(), (folder / SIG).read_bytes(),
                          key, folder / APP, floor)


class Slots:
    def __init__(self, root, key):
        self.root = Path(root).resolve()
        self.key = key
        self.folder = self.root / "releases"
        self.folder.mkdir(parents=True, exist_ok=True)
        if self.folder.resolve() != self.folder:
            raise ValueError("Unsafe releases directory")
        self.journal = self.root / "active.json"

    def read(self):
        state = json.loads(self.journal.read_text(encoding="utf8"))
        if type(state["pending"]) is not bool:
            raise ValueError("Invalid journal")
        if version_tuple(state["floor"]) < version_tuple(state["current"]):
            raise ValueError("Invalid update floor")
        if state["previous"] is not None:
            version_tuple(state["previous"])
        return state

    def verified_app(self, version):
        version_tuple(version)
        folder = self.folder / version
        if verify_folder(folder, self.key) != version:
            raise ValueError("Slot and manifest disagree")
        return folder / APP

    def stage(self, source, floor):
        version = verify_folder(source, self.key, floor)
        dest = self.folder / version
        if dest.exists():
            # A crash between staging and activation can leave a valid orphan.
            self.verified_app(version)
            if (dest / META).read_bytes() != (source / META).read_bytes():
                raise ValueError("Version already staged with different bytes")
        else:
            with tempfile.TemporaryDirectory(dir=self.folder) as work:
                tmp = Path(work) / "slot"
                tmp.mkdir()
                for name in (META, SIG, APP):
                    with (source / name).open("rb") as f, (tmp / name).open("xb") as dst:
                        shutil.copyfileobj(f, dst)
                        dst.flush()
                        os.fsync(dst.fileno())
                if verify_folder(tmp, self.key, floor) != version:
                    raise ValueError("Stage changed")
                tmp.rename(dest)
        return version

    def initialize(self, bundled):
        if not self.journal.exists():
            v = self.stage(bundled, "0.0.0")
            atomic_json(self.journal, dict(current=v, previous=None, pending=False, floor=v))
        if self.read()["pending"]:
            self.rollback()
        state = self.read()
        self.verified_app(state["current"])
        return state

    def activate(self, version):
        state = self.read()
        if state["pending"] or version_tuple(version) <= version_tuple(state["floor"]):
            raise ValueError("Invalid activation")
        self.verified_app(state["current"])
        self.verified_app(version)
        atomic_json(self.journal, dict(current=version, previous=state["current"],
                                      pending=True, floor=version))

    def confirm_healthy(self, running_version):
        state = self.read()
        if not state["pending"] or state["current"] != running_version:
            raise ValueError("Unexpected health acknowledgement")
        self.verified_app(running_version)
        atomic_json(self.journal, dict(state, pending=False))

    def rollback(self):
        state = self.read()
        if not state["pending"]:
            raise ValueError("No pending release")
        previous = state["previous"]
        self.verified_app(previous)
        # Keep the failed version as a floor, so polling cannot retry it forever.
        atomic_json(self.journal, dict(current=previous, previous=None, pending=False,
                                       floor=state["floor"]))
        return previous
