"""Supervisor foundation. Requires provisioned engine and credentials."""
import os
import sys
import time
import subprocess
from pathlib import Path
from logging.handlers import RotatingFileHandler
import logging

ROOT = Path(os.environ.get("SWINGLENS_V7_DIR", str(Path.home() / "Lense")))
def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    log = logging.getLogger("swinglens-supervisor")
    log.setLevel(logging.INFO)
    log.addHandler(RotatingFileHandler(ROOT / "runner-supervisor.log", maxBytes=1000000, backupCount=3))
    engine = ROOT / "engine.py"
    env = dict(os.environ, SWINGLENS_V7_DIR=str(ROOT), PYTHONUNBUFFERED="1")
    env.setdefault("SWINGLENS_SUPABASE_URL", "https://nnaqqzgjweccatuyanvp.supabase.co")
    if not engine.is_file():
        log.error("Engine not provisioned")
        return 1
    # A scheduled task must enforce a single supervisor instance.
    delay = 30
    while True:
        started = time.monotonic()
        try:
            log.info("Starting engine")
            with (ROOT / "runner-engine.log").open("ab") as output:
                child = subprocess.Popen([sys.executable, str(engine)], cwd=ROOT,
                    env=env, stdin=subprocess.DEVNULL, stdout=output,
                    stderr=subprocess.STDOUT, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                try:
                    code = child.wait()
                finally:
                    if child.poll() is None:
                        child.terminate()
                        child.wait(timeout=20)
            log.warning("Engine exited: %s", code)
        except Exception:
            log.exception("Engine launch failed")
        if time.monotonic() - started > 300:
            delay = 30
        time.sleep(delay)
        delay = min(delay * 2, 300)

if __name__ == "__main__":
    sys.exit(main())
