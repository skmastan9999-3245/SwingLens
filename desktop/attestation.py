"""Verify GitHub/Sigstore build provenance for a public release, without a user token."""
from pathlib import Path
import json,os,subprocess,tempfile
REPO="skmastan9999-3245/SwingLens"
REPO_ID="1513912759"
IDENTITY="https://github.com/"+REPO+"/.github/workflows/hybrid-release.yml@refs/heads/main"
ISSUER="https://token.actions.githubusercontent.com"

def verify_file(path,bundle,gh,trust):
    if not all(Path(p).is_file() for p in (path,bundle,gh,trust)):raise ValueError("Missing verified release material")
    args=[str(gh),"attestation","verify",str(path),"--repo",REPO,
          "--bundle",str(bundle),"--custom-trusted-root",str(trust),
          "--cert-identity",IDENTITY,"--cert-oidc-issuer",ISSUER,
          "--source-ref","refs/heads/main","--deny-self-hosted-runners","--format","json"]
    env={k:v for k,v in os.environ.items() if k not in ("GH_TOKEN","GITHUB_TOKEN","GH_ENTERPRISE_TOKEN","GITHUB_ENTERPRISE_TOKEN","FYERS_ACCESS_TOKEN","KITE_API_KEY","KITE_ACCESS_TOKEN")}
    env.update(GH_PROMPT_DISABLED="1",GH_NO_UPDATE_NOTIFIER="1",GH_NO_EXTENSION_UPDATE_NOTIFIER="1")
    result=subprocess.run(args,env=env,capture_output=True,text=True,timeout=90,
                         creationflags=subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0)
    if result.returncode:raise ValueError("Build provenance verification failed")
    records=json.loads(result.stdout)
    if not isinstance(records,list) or not records:raise ValueError("No verified attestation")
    for item in records:
        cert=item["verificationResult"]["signature"]["certificate"]
        if str(cert.get("sourceRepositoryIdentifier"))!=REPO_ID:raise ValueError("Repository identity mismatch")
    return True

def verify_bytes(raw,bundle,gh,trust):
    if not 1<=len(raw)<=8192 or not 1<=len(bundle)<=262144:raise ValueError("Release metadata size invalid")
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp)/"hybrid-manifest.json";p.write_bytes(raw)
        b=Path(tmp)/"hybrid-manifest.bundle.json";b.write_bytes(bundle)
        verify_file(p,b,gh,trust)
