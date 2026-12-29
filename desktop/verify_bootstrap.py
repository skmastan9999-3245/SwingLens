from pathlib import Path
import sys
from update import *
from attestation import verify_file,verify_bytes
root=Path(sys.argv[1]);gh=Path(sys.argv[2]);trust=Path(sys.argv[3])
m=verified_manifest((root/MANIFEST).read_bytes(),(root/SIG).read_bytes(),lambda raw,b:verify_bytes(raw,b,gh,trust))
if m["version"]!="3.0.0":raise ValueError("Wrong bootstrap version")
verify_payload(root/PAYLOAD,m)
verify_file(root/"SwingLensHybridSetup.exe",root/"SwingLensHybridSetup.bundle.json",gh,trust)
print("Verified attested bootstrap manifest, worker and installer")
