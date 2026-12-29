from pathlib import Path
import base64,sys
from update import *
root=Path(sys.argv[1]);pub=base64.b64decode(sys.argv[2])
m=verified_manifest((root/MANIFEST).read_bytes(),(root/SIG).read_bytes(),pub)
if m["version"]!="3.0.0":raise ValueError("Wrong bootstrap version")
verify_payload(root/PAYLOAD,m)
print("Verified pinned bootstrap worker")
