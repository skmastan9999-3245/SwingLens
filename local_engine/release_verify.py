"""Verify release metadata and payload before installation.
Caller must supply an installer-pinned Ed25519 public key, never a key from the release server.
No installation or network operations are performed here.
"""
import hashlib
import json
import re
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

def version_tuple(value):
    if not isinstance(value,str) or not re.fullmatch(r"[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}",value):
        raise ValueError("Invalid release version")
    return tuple(map(int,value.split(".")))

def verify_release(manifest_bytes, signature, public_key, artifact_path, installed_version):
    if len(manifest_bytes)>65536:
        raise ValueError("Manifest too large")
    Ed25519PublicKey.from_public_bytes(public_key).verify(signature,manifest_bytes)
    manifest=json.loads(manifest_bytes)
    if manifest.get("product")!="SwingLens" or manifest.get("platform")!="windows-x64":
        raise ValueError("Wrong release target")
    if version_tuple(manifest["version"])<=version_tuple(installed_version):
        raise ValueError("Release is not newer")
    path=Path(artifact_path)
    size=manifest["size"]
    if type(size) is not int or not 0<size<=500_000_000 or path.stat().st_size!=size:
        raise ValueError("Artifact size mismatch")
    digest=hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda:stream.read(1024*1024),b""):
            digest.update(chunk)
    if digest.hexdigest()!=manifest["sha256"]:
        raise ValueError("Artifact digest mismatch")
    return manifest["version"]
