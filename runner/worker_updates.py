"""Update policy for the installed, signature-verifying SwingLens launcher."""
import asyncio, hashlib, json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

VERSION = re.compile(r"3\.(?:0|[1-9][0-9]{0,5})\.(?:0|[1-9][0-9]{0,5})")

def valid_pair(current, target):
    return (all(isinstance(v,str) and VERSION.fullmatch(v) for v in (current,target))
            and tuple(map(int,target.split('.'))) > tuple(map(int,current.split('.'))))

def atomic(path, value):
    with tempfile.NamedTemporaryFile(mode='w', dir=path.parent, delete=False) as f:
        json.dump(value,f)
    try:
        os.replace(f.name,path)
    finally:
        Path(f.name).unlink(missing_ok=True)

def enabled(data):
    try:
        return json.loads((data/'auto-update.json').read_text()) == 'verified-workers'
    except (ValueError,OSError):
        return False

def cache_legacy(data,current,target):
    """Old launchers insist on runtime/<version>. Build an isolated cache
    from the active private environment, never alias or modify rollback files.
    The launcher checks the incoming requirements digest before using it.
    """
    if os.name!='nt' or os.getenv('SWING_MANAGED_CHECK')=='1' or not valid_pair(current,target):
        return
    root=data.parent/'runtime'
    src=root/current
    dest=root/target
    if dest.exists() or Path(sys.prefix).resolve()!=src.resolve() or sys.prefix==sys.base_prefix:
        return
    if src.is_symlink() or src.is_junction() or root.is_symlink() or root.is_junction():
        return
    digest=hashlib.sha256(Path(__file__).with_name("requirements.txt").read_bytes()).hexdigest()
    if (src/'requirements.sha256').read_text().strip()!=digest:return
    env={k:v for k,v in os.environ.items() if not k.upper().startswith(('FYERS_','KITE_','SWING_','PYTHON','PIP_'))}
    def run(*cmd):
        subprocess.run(cmd,check=True,timeout=60,env=env,creationflags=subprocess.CREATE_NO_WINDOW,
                       stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    tmp=Path(tempfile.mkdtemp(dir=root,prefix='warm-'))
    try:
        run(sys.executable,'-I','-m','venv','--without-pip',str(tmp))
        site=Path('Lib')/'site-packages'
        shutil.copytree(src/site,tmp/site,dirs_exist_ok=True,ignore=shutil.ignore_patterns('__pycache__','*.pyc'))
        python=str(tmp/'Scripts'/'python.exe')
        run(python,'-I','-B','-c','import fastapi,uvicorn,requests,fyers_apiv3')
        run(python,'-I','-B','-m','pip','check')
        (tmp/'requirements.sha256').write_text(digest)
        if not dest.exists():tmp.rename(dest)
    finally:
        if tmp.exists():shutil.rmtree(tmp,ignore_errors=True)

class Policy:
    def __init__(self,data,offer,busy):
        self.data,self.offer,self.busy=data,offer,busy
        self.active=enabled(data)
        self.preparing=None
        self.preparation=asyncio.Lock()
        self.sent=None
        self.skipped=None
    def configure(self,value):
        if type(value) is not bool:raise ValueError('Expected boolean')
        atomic(self.data/'auto-update.json','verified-workers' if value else 'ask')
        self.active=value
    def respond(self,offer,accept):
        atomic(self.data/'worker-response.json',dict(id=offer['id'],version=offer['version'],accept=accept))
        if accept:self.sent=offer['id']
        else:self.skipped=offer['id']
    async def prepare(self,item):
        async with self.preparation:
            if self.preparing==item['id']:return
            try:
                await asyncio.to_thread(cache_legacy,self.data,os.getenv('SWING_VERSION'),item['version'])
            except (OSError,ValueError,subprocess.SubprocessError):
                pass  # The launcher can prepare missing dependencies normally.
            self.preparing=item['id']
    async def process(self):
        item=self.offer()
        if not item or item['id'] in (self.sent,self.skipped) or item['later'] or self.busy():return
        await self.prepare(item)
        if self.active and self.offer()==item and not self.busy() and item['id'] not in (self.skipped,self.sent):
            self.respond(item,True)
    async def watch(self):
        while True:
            await asyncio.sleep(3)
            try:await self.process()
            except OSError:pass
