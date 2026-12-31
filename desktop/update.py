"""SwingLens Hybrid signed release bootstrap / updater. No secrets downloaded or executed."""
from pathlib import Path, PurePosixPath
from attestation import verify_bytes
import hashlib, json, os, re, shutil, stat, tempfile, urllib.request, urllib.parse, zipfile
REPO="skmastan9999-3245/SwingLens"
API=f"https://api.github.com/repos/{REPO}/releases"
TAG="hybrid-v"
MANIFEST="hybrid-manifest.json"
SIG="hybrid-manifest.bundle.json"
MAX_BUNDLE=262144
PAYLOAD="hybrid-payload.zip"
MAX=64*1024*1024
def version(v):
    if not isinstance(v,str) or not re.fullmatch(r"3\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})",v):raise ValueError("Not a Hybrid V3 version")
    return tuple(map(int,v.split(".")))
def valid_json(raw):
    def pairs(values):
        out={}
        for k,v in values:
            if k in out:raise ValueError("Duplicate manifest field")
            out[k]=v
        return out
    return json.loads(raw,object_pairs_hook=pairs)
def verified_manifest(raw,bundle,verify):
    if not 1<=len(raw)<=8192 or not 1<=len(bundle)<=MAX_BUNDLE:raise ValueError("Invalid release metadata")
    verify(raw,bundle)
    m=valid_json(raw)
    if set(m)!={"product","platform","protocol","version","size","sha256"} or m["product"]!="SwingLensHybrid" or m["platform"]!="windows-x64" or m["protocol"]!=1:
        raise ValueError("Wrong release product or protocol")
    version(m["version"])
    if type(m["size"]) is not int or not 1<=m["size"]<=MAX or not re.fullmatch(r"[a-f0-9]{64}",m["sha256"]):raise ValueError("Invalid release payload")
    return m
def verify_payload(path,m):
    if path.stat().st_size!=m["size"]:raise ValueError("Payload size mismatch")
    with path.open("rb") as f:digest=hashlib.file_digest(f,"sha256").hexdigest()
    if digest!=m["sha256"]:raise ValueError("Payload hash mismatch")
def extract(path,dest):
    seen=set();total=0
    with zipfile.ZipFile(path) as z:
        for i in z.infolist():
            p=PurePosixPath(i.filename.replace("\\","/"))
            if p.is_absolute() or not p.parts or any(q in (".","..") or ":" in q or q.endswith((".", " ")) for q in p.parts):raise ValueError("Unsafe release path")
            if any(q.lower() in (".git",".env",".env.local","data",".venv","__pycache__") for q in p.parts):raise ValueError("Unsafe mutable path")
            key=str(p).lower()
            if key in seen or stat.S_ISLNK(i.external_attr>>16):raise ValueError("Duplicate/link release entry")
            seen.add(key);total+=i.file_size
            if total>MAX*4:raise ValueError("Expanded payload too large")
            out=dest.joinpath(*p.parts)
            if i.is_dir():out.mkdir(parents=True,exist_ok=True);continue
            out.parent.mkdir(parents=True,exist_ok=True)
            with z.open(i) as src,out.open("xb") as dst:shutil.copyfileobj(src,dst)
    if not (dest/"runner"/"launch.py").is_file() or not (dest/"runner"/"web"/"index.html").is_file():raise ValueError("Incomplete release")
def atomic_json(path,d):
    temp=path.with_suffix(".tmp");temp.write_text(json.dumps(d));os.replace(temp,path)
class StrictRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        u=urllib.parse.urlsplit(newurl)
        if u.scheme!="https" or u.hostname not in {"github.com","release-assets.githubusercontent.com","objects.githubusercontent.com","api.github.com"} or u.username or u.password or u.port is not None:raise ValueError("Unexpected download redirect")
        return super().redirect_request(req,fp,code,msg,headers,newurl)
def fetch(url,limit):
    u=urllib.parse.urlsplit(url)
    if u.scheme!="https" or u.hostname not in {"github.com","api.github.com"} or u.username or u.password or u.port is not None:raise ValueError("Unexpected release URL")
    opener=urllib.request.build_opener(StrictRedirect())
    req=urllib.request.Request(url,headers={"User-Agent":"SwingLens-Hybrid-V3","Accept":"application/vnd.github+json" if u.hostname=="api.github.com" else "application/octet-stream"})
    with opener.open(req,timeout=25) as r:
        if int(r.headers.get("Content-Length",0))>limit:raise ValueError("Download too large")
        data=r.read(limit+1)
        if len(data)>limit:raise ValueError("Download too large")
        return data
def choose_release(releases,floor):
    candidates=[]
    for r in releases:
        tag=r.get("tag_name","")
        if r.get("draft",True) or r.get("prerelease",True) or not tag.startswith(TAG):continue
        try:v=version(tag[len(TAG):])
        except ValueError:continue
        if v>version(floor):candidates.append((v,tag))
    return max(candidates)[1] if candidates else None
def release_assets(tag):
    v=tag[len(TAG):];version(v)
    base=f"https://github.com/{REPO}/releases/download/{tag}/"
    return fetch(base+MANIFEST,8192),fetch(base+SIG,MAX_BUNDLE),base+PAYLOAD
class Updater:
    def __init__(self,state,bootstrap,verify=None):
        self.state=Path(state);self.bootstrap=Path(bootstrap)
        self.slots=self.state/"versions";self.slots.mkdir(parents=True,exist_ok=True)
        self.verify=verify if verify is not None else lambda raw,bundle:verify_bytes(raw,bundle,self.bootstrap/"gh.exe",self.bootstrap/"trusted-root.jsonl")
        self.journal=self.state/"active.json"
    def read(self):
        if not self.journal.exists():return {"current":None,"floor":"3.0.0"}
        j=valid_json(self.journal.read_bytes());version(j["floor"])
        if j["current"] is not None:version(j["current"])
        return j
    def stage(self,raw,sig,payload):
        m=verified_manifest(raw,sig,self.verify);verify_payload(payload,m)
        d=self.slots/m["version"]
        if d.exists():
            # Re-verify sealed artifact and re-extract to avoid executing modified files.
            existing=d/"archive"
            verify_payload(existing/PAYLOAD,m)
            if (existing/MANIFEST).read_bytes()!=raw or (existing/SIG).read_bytes()!=sig:raise ValueError("Version reuse rejected")
            return m["version"]
        tmp=Path(tempfile.mkdtemp(prefix="stage-",dir=self.slots))
        try:
            a=tmp/"archive";a.mkdir();shutil.copy2(payload,a/PAYLOAD);(a/MANIFEST).write_bytes(raw);(a/SIG).write_bytes(sig)
            os.replace(tmp,d)
        finally:
            if tmp.exists():shutil.rmtree(tmp)
        return m["version"]
    def bootstrap_version(self):
        a=self.bootstrap
        return self.stage((a/MANIFEST).read_bytes(),(a/SIG).read_bytes(),a/PAYLOAD)
    def installed(self,v):
        a=self.slots/v/"archive"
        m=verified_manifest((a/MANIFEST).read_bytes(),(a/SIG).read_bytes(),self.verify)
        if m["version"]!=v:raise ValueError("Slot version mismatch")
        verify_payload(a/PAYLOAD,m)
        # Extract a clean working image for every launch; private state is outside it.
        tmp=Path(tempfile.mkdtemp(prefix="run-",dir=self.state))
        try:extract(a/PAYLOAD,tmp);return tmp
        except BaseException:shutil.rmtree(tmp,ignore_errors=True);raise
    def available(self):
        j=self.read()
        floor=max(j["floor"],j["current"],key=version)
        tags=valid_json(fetch(API+"?per_page=50",1024*1024))
        tag=choose_release(tags,floor)
        return tag[len(TAG):] if tag else None
    def download(self,candidate):
        version(candidate)
        raw,sig,url=release_assets(TAG+candidate)
        m=verified_manifest(raw,sig,self.verify)
        if m["version"]!=candidate:raise ValueError("Release tag mismatch")
        with tempfile.TemporaryDirectory(dir=self.state) as tmp:
            p=Path(tmp)/PAYLOAD
            p.write_bytes(fetch(url,m["size"]))
            return self.stage(raw,sig,p)
    def trial(self,current,candidate):
        j=self.read()
        if j["current"]!=current or version(candidate)<=version(j["floor"]):
            raise ValueError("Candidate is no longer current")
        self.installed_check(candidate)
        atomic_json(self.journal,{"current":current,"floor":candidate})
    def startup(self):
        # Running a new installer authorizes its bundled version only.
        baseline=self.bootstrap_version()
        j=self.read()
        current=j["current"] or baseline
        self.installed_check(current)
        floor=max(j["floor"],current,key=version)
        candidate=baseline if version(baseline)>version(floor) else None
        floor=candidate or floor
        atomic_json(self.journal,{"current":current,"floor":floor})
        return current,candidate,floor
    def installed_check(self,v):
        a=self.slots/v/"archive"
        m=verified_manifest((a/MANIFEST).read_bytes(),(a/SIG).read_bytes(),self.verify)
        if m["version"]!=v:raise ValueError("Slot version mismatch")
        verify_payload(a/PAYLOAD,m)
    def confirm(self,v,floor):
        atomic_json(self.journal,{"current":v,"floor":floor})
