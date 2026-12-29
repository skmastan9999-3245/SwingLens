"""Owner runs this locally once. Keep the private key outside Git and chat."""
import base64,sys
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
dest=Path(sys.argv[1]).resolve();dest.mkdir(parents=True,exist_ok=False)
key=Ed25519PrivateKey.generate()
private=key.private_bytes(serialization.Encoding.DER,serialization.PrivateFormat.PKCS8,serialization.NoEncryption())
public=key.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
(dest/'SWINGLENS_HYBRID_SIGNING_PKCS8_B64.txt').write_bytes(base64.b64encode(private))
(dest/'SWINGLENS_HYBRID_PUBLIC_X509_B64.txt').write_bytes(base64.b64encode(public))
print("Signing identity created outside repository. Store private secret securely; never commit or share it.")
