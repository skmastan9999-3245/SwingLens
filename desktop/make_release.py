"""CI release packaging. Signing secret is never written to the repository."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import base64,hashlib,json,os,sys
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from update import *
root=Path(__file__).resolve().parents[1]
out=root/"desktop"/"dist"/"bootstrap";out.mkdir(parents=True,exist_ok=True)
v=sys.argv[1];version(v)
key=serialization.load_der_private_key(base64.b64decode(os.environ["SWINGLENS_HYBRID_SIGNING_PKCS8_B64"]),password=None)
if not isinstance(key,Ed25519PrivateKey):raise ValueError("Expected Ed25519 key")
pub=key.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
expected=base64.b64decode(os.environ["SWINGLENS_HYBRID_PUBLIC_X509_B64"])
if pub!=expected:raise ValueError("Signing key mismatch")
p=out/PAYLOAD
with ZipFile(p,"w",ZIP_DEFLATED) as z:
    for directory in ["runner","public","app"]:
        for f in sorted((root/directory).rglob("*")):
            rel=f.relative_to(root)
            if not f.is_file() or any(q in {"__pycache__","data","build",".venv"} for q in rel.parts) or f.name=="settings.json":continue
            z.write(f,rel.as_posix())
with p.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
m={"product":"SwingLensHybrid","platform":"windows-x64","protocol":1,"version":v,"size":p.stat().st_size,"sha256":digest}
raw=json.dumps(m,separators=(",",":"),sort_keys=True).encode()
(out/MANIFEST).write_bytes(raw);(out/SIG).write_bytes(key.sign(raw));(out/"release-public.der").write_bytes(pub)
verified_manifest(raw,key.sign(raw),pub);verify_payload(p,m)
print("Verified signed payload",v,digest)
