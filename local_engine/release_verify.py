"""Trust boundary for the Windows runner. The public key ships in the installer."""
import hashlib
import json
import re
import zipfile
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

FILES = frozenset({"__main__.py", "managed_runner.py", "engine.py", "backtest_v83.py"})
MAX_PACKAGE = 8 * 1024 * 1024
PROTOCOL = 1


def version_tuple(value):
    if not isinstance(value, str) or not re.fullmatch(
        r"(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}", value
    ):
        raise ValueError("Invalid version")
    return tuple(map(int, value.split(".")))


def unique_fields(pairs):
    d = dict(pairs)
    if len(d) != len(pairs):
        raise ValueError("Duplicate manifest keys")
    return d


def signed_metadata(raw, signature, public_key):
    if len(raw) > 65536 or len(signature) != 64:
        raise ValueError("Invalid metadata length")
    Ed25519PublicKey.from_public_bytes(public_key).verify(signature, raw)
    m = json.loads(raw.decode("utf8"), object_pairs_hook=unique_fields)
    if not isinstance(m, dict) or set(m) != {
        "product", "platform", "protocol", "version", "size", "sha256"
    }:
        raise ValueError("Unexpected manifest fields")
    if (m["product"], m["platform"]) != ("SwingLens", "windows-x64"):
        raise ValueError("Wrong product or platform")
    if type(m["protocol"]) is not int or m["protocol"] != PROTOCOL:
        raise ValueError("Different bootstrap version required")
    version_tuple(m["version"])
    if type(m["size"]) is not int or not 0 < m["size"] <= MAX_PACKAGE:
        raise ValueError("Invalid payload size")
    if not isinstance(m["sha256"], str) or not re.fullmatch("[0-9a-f]{64}", m["sha256"]):
        raise ValueError("Invalid SHA-256")
    return m


def verify_release(manifest_bytes, signature, public_key, artifact_path, installed_version):
    m = signed_metadata(manifest_bytes, signature, public_key)
    if version_tuple(m["version"]) <= version_tuple(installed_version):
        raise ValueError("Release is not newer")
    path = Path(artifact_path)
    if path.stat().st_size != m["size"]:
        raise ValueError("Artifact size mismatch")
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != m["sha256"]:
            raise ValueError("Artifact digest mismatch")
    # Python executes this archive in place. No extraction, package installation
    # or commands supplied by the release server are permitted.
    with zipfile.ZipFile(path) as archive:
        members = archive.infolist()
        if len(members) != len(FILES) or set(archive.namelist()) != FILES:
            raise ValueError("Unexpected runner files")
        for member in members:
            if (member.file_size > 2_000_000 or member.flag_bits & 1
                    or member.compress_type != zipfile.ZIP_STORED):
                raise ValueError("Invalid runner member")
            compile(archive.read(member), member.filename, "exec")
    return m["version"]
