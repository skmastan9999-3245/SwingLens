"""Build the exact signed Python worker and isolated, per-user Windows runtime."""
import argparse
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parent / "local_engine"
sys.path.insert(0, str(ENGINE))
from release_verify import FILES, PROTOCOL, verify_release, version_tuple

STAGE = HERE / "stage"
BUNDLE = STAGE / "bundled"


def package(out, key, version, sources=None):
    version_tuple(version)
    out.mkdir(parents=True, exist_ok=True)
    app = out / "runner.pyz"
    if sources is None:
        sources = {name: (ENGINE / name).read_bytes() for name in FILES - {"__main__.py"}}
        sources["__main__.py"] = b"from managed_runner import main\nraise SystemExit(main())\n"
    with zipfile.ZipFile(app, "w") as archive:
        for name in sorted(sources):
            archive.writestr(zipfile.ZipInfo(name), sources[name])
    meta = json.dumps(dict(version=version, platform="windows-x64", product="SwingLens",
                           protocol=PROTOCOL, size=app.stat().st_size,
                           sha256=hashlib.sha256(app.read_bytes()).hexdigest()),
                      sort_keys=True, separators=(",", ":")).encode()
    sig = key.sign(meta)
    (out / "manifest.json").write_bytes(meta)
    (out / "manifest.sig").write_bytes(sig)
    public = key.public_key().public_bytes_raw()
    verify_release(meta, sig, public, app, "0.0.0")
    return public


def runtime():
    if sys.platform != "win32" or sys.version_info[:2] != (3, 12) or sys.maxsize < 2**32:
        raise RuntimeError("Build with Windows x64 Python 3.12")
    python = Path(sys.base_prefix)
    if STAGE.exists():
        shutil.rmtree(STAGE)
    STAGE.mkdir()
    for name in ("python.exe", "pythonw.exe", "LICENSE.txt"):
        shutil.copy2(python / name, STAGE)
    for dll in python.glob("*.dll"):
        shutil.copy2(dll, STAGE)
    for folder in ("DLLs", "Lib", "tcl"):
        shutil.copytree(python / folder, STAGE / folder,
                        ignore=shutil.ignore_patterns("site-packages", "__pycache__", "test", "tests", "ensurepip"))
    subprocess.run([sys.executable, "-m", "pip", "install", "--no-compile",
                    "--target", str(STAGE / "Lib" / "site-packages"),
                    "-r", str(ENGINE / "requirements.txt")], check=True)
    for name in ("bootstrap.py", "pc_bridge.py", "release_verify.py", "update_slots.py", "update_feed.py"):
        shutil.copy2(ENGINE / name, STAGE)
    exe = str(STAGE / "python.exe")
    subprocess.run([exe, "-I", "-B", "-c",
                    "import tkinter,cryptography; from keyring.backends.Windows import WinVaultKeyring; tkinter.Tcl()"],
                   check=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--smoke", action="store_true")
    parser.add_argument("--sign-only", action="store_true")
    args = parser.parse_args()
    version = (HERE / "VERSION").read_text().strip()
    version_tuple(version)
    if args.smoke and not args.sign_only:
        runtime()
    key = (Ed25519PrivateKey.generate() if args.smoke else Ed25519PrivateKey.from_private_bytes(
        base64.b64decode(os.environ.pop("SWINGLENS_RELEASE_SEED_B64"), validate=True)))
    public = package(BUNDLE, key, version)
    (STAGE / "release.pub").write_bytes(public)
    (HERE / "version.iss").write_text(f'#define RunnerVersion "{version}"\n', encoding="ascii")
    if args.smoke and not args.sign_only:
        subprocess.run([str(STAGE / "python.exe"), "-I", "-B", str(BUNDLE / "runner.pyz"), "--self-test"],
                       check=True)


if __name__ == "__main__":
    main()
