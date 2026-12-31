"""CI release packaging. Signing secret is never written to the repository."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import base64,hashlib,json,os,sys
from update import *
root=Path(__file__).resolve().parents[1]
out=root/"desktop"/"dist"/"bootstrap";out.mkdir(parents=True,exist_ok=True)
v=sys.argv[1];version(v)
p=out/PAYLOAD
with ZipFile(p,"w",ZIP_DEFLATED) as z:
    import time
    z.writestr('runner/build-utc.txt',str(int(time.time())))
    for directory in ["runner"]:
        for f in sorted((root/directory).rglob("*")):
            rel=f.relative_to(root)
            if f.name in {'strategies.py','smart_universe.py','bridge.js'} or 'tests' in rel.parts:continue
            if not f.is_file() or any(q in {"__pycache__","data","build",".venv"} for q in rel.parts) or f.name=="settings.json":continue
            z.write(f,rel.as_posix())
with p.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
m={"product":"SwingLensHybrid","platform":"windows-x64","protocol":1,"version":v,"size":p.stat().st_size,"sha256":digest}
raw=json.dumps(m,separators=(",",":"),sort_keys=True).encode()
(out/MANIFEST).write_bytes(raw)
verify_payload(p,m)
print("Created versioned manifest for GitHub build attestation",v,digest)
