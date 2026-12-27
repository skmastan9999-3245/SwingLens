"""Entry point inside each signed application package. No interactive input."""
import ast
import faulthandler
import contextlib
import json
import logging
import os
import sqlite3
import sys
import tempfile
import threading
import time
from logging.handlers import RotatingFileHandler
from pathlib import Path

PROJECT = "https://nnaqqzgjweccatuyanvp.supabase.co"


def service_name(path):
    # Read the verified profile's service name without importing code from Lense.
    for node in ast.parse(path.read_text(encoding="utf-8-sig")).body:
        targets = (node.targets if isinstance(node, ast.Assign) else
                   [node.target] if isinstance(node, ast.AnnAssign) else [])
        if any(isinstance(t, ast.Name) and t.id == "SERVICE" for t in targets):
            value = ast.literal_eval(node.value)
            if isinstance(value, str) and value:
                return value
    raise ValueError("Missing V7 profile service")


def snapshot(source, dest):
    """Use SQLite online backup, including committed WAL data. Never overwrite a cache."""
    if dest.exists() or not source.is_file():
        return
    with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
        path = Path(temp) / dest.name
        with contextlib.closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as src:
            with contextlib.closing(sqlite3.connect(path)) as db:
                deadline = time.monotonic() + 45
                def progress(status, remaining, total):
                    if time.monotonic() >= deadline:
                        raise TimeoutError('SQLite backup deadline exceeded')
                src.backup(db, pages=128, progress=progress, sleep=0.1)
                db.execute("PRAGMA journal_mode=DELETE")
                if db.execute("PRAGMA quick_check").fetchone() != ("ok",):
                    raise ValueError("Invalid snapshot")
        path.rename(dest)


def self_test():
    import engine
    import backtest_v83
    import keyring
    import requests
    import pandas as pd
    assert callable(engine.MarketData) and callable(backtest_v83.run)
    frame = pd.DataFrame({"close": range(100, 160), "high": range(101, 161), "volume": [100]*60})
    if engine.indicators(frame).iloc[-1].breakout:
        raise RuntimeError("Signal check failed")


def main():
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return
    home = Path(os.environ["SWINGLENS_HOME"])
    marker = Path(os.environ["SWINGLENS_READY"])
    version = os.environ["SWINGLENS_VERSION"]
    log = logging.getLogger("worker")
    log.setLevel(logging.INFO)
    sink = RotatingFileHandler(home / "runner.log", maxBytes=500000, backupCount=2)
    sink.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
    log.addHandler(sink)

    def report(message):
        log.info(message)
        tmp = home / "worker.tmp"
        tmp.write_text(json.dumps(dict(message=message, version=version, time=time.time())), encoding="utf8")
        tmp.replace(home / "worker.json")

    report("Worker process started. Checking parent pipe.")
    phase = "parent pipe"
    # A private parent pipe is used solely for lifetime management.
    def watch_parent():
        try:
            if sys.stdin is None:
                report("Startup failed: parent stdin unavailable")
                return
            sys.stdin.buffer.read(1)
            log.warning("Parent pipe closed; worker exiting")
        finally:
            os._exit(0)

    threading.Thread(target=watch_parent, daemon=True).start()
    # pythonw has no standard output handles on some Windows installations.
    sys.stdout = sys.stderr = open(os.devnull, "w", encoding="utf8")
    diagnostic = open(home / "startup-trace.log", "w", encoding="utf8")
    faulthandler.dump_traceback_later(45, repeat=True, file=diagnostic)
    try:
        phase = "runtime self-test"
        report("Startup: runtime self-test")
        self_test()
        phase = "V7 profile and cache"
        report("Startup: V7 profile and cache")
        import engine
        from keyring.backends.Windows import WinVaultKeyring
        source = engine.ROOT.resolve()
        cache = home / "market"
        cache.mkdir(exist_ok=True)
        for name in ("fyers_history.sqlite3", "v82_budget.sqlite3"):
            report("Startup: snapshot " + name)
            snapshot(source / name, cache / name)
        engine.CACHE = cache
        report("Startup: initialize market cache")
        engine.init_cache()
        phase = "Windows credential vault"
        report("Startup: Windows credential vault")
        store = WinVaultKeyring()

        def ready():
            faulthandler.cancel_dump_traceback_later()
            tmp = marker.with_suffix(".tmp")
            tmp.write_text(f"{os.getpid()} {version}", encoding="utf8")
            tmp.replace(marker)
            report("Local engine ready. Verifying cloud and FYERS.")

        phase = "V7 profile and cloud credential validation"
        report("Startup: V7 profile and cloud credential validation")
        engine.main(managed=(store, PROJECT, service_name, ready, report, version))
    except Exception as exc:
        report(f"Startup failed at {phase} ({type(exc).__name__}). Check the V7 profile and saved V8.2 cloud credential.")
        return 1
    finally:
        faulthandler.cancel_dump_traceback_later()
        diagnostic.close()
