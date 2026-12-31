"""Windows current-user DPAPI vault; no plaintext fallback or browser credential storage."""
import ctypes, json, os, re, sys, tempfile, time
from ctypes import wintypes
from datetime import datetime, timedelta, timezone
from pathlib import Path
from broker_auth import APP, MODES, safe_text

IST=timezone(timedelta(hours=5,minutes=30))
def daily_expiry(now=None):
    dt=datetime.fromtimestamp(time.time() if now is None else now,IST)
    boundary=dt.replace(hour=6,minute=30,second=0,microsecond=0)
    return (boundary if dt<boundary else boundary+timedelta(days=1)).timestamp()

class Blob(ctypes.Structure):
    _fields_=[('cbData',wintypes.DWORD),('pbData',ctypes.POINTER(ctypes.c_ubyte))]

def dpapi(data,protect):
    if sys.platform!='win32':raise ValueError('Windows credential storage is unavailable on this device.')
    c=ctypes.WinDLL('crypt32',use_last_error=True);k=ctypes.WinDLL('kernel32',use_last_error=True)
    # Current-user scope: deliberately do not use CRYPTPROTECT_LOCAL_MACHINE.
    fn=c.CryptProtectData if protect else c.CryptUnprotectData
    fn.argtypes=[ctypes.POINTER(Blob),wintypes.LPCWSTR if protect else ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p,ctypes.c_void_p,wintypes.DWORD,ctypes.POINTER(Blob)]
    fn.restype=wintypes.BOOL
    k.LocalFree.argtypes=[ctypes.c_void_p];k.LocalFree.restype=ctypes.c_void_p
    buf=(ctypes.c_ubyte*len(data)).from_buffer_copy(data);source=Blob(len(data),ctypes.cast(buf,ctypes.POINTER(ctypes.c_ubyte)));out=Blob()
    try:
        if not fn(ctypes.byref(source),None,None,None,None,1,ctypes.byref(out)):raise ValueError('Cannot access the Windows credential vault.')
        return ctypes.string_at(out.pbData,out.cbData)
    finally:
        ctypes.memset(buf,0,len(data))
        if out.pbData:
            ctypes.memset(out.pbData,0,out.cbData);k.LocalFree(ctypes.cast(out.pbData,ctypes.c_void_p))

class Vault:
    def __init__(self,path,backend=None,clock=time.time):
        self.path=Path(path);self.backend=backend or dpapi;self.clock=clock
        self.available=backend is not None or sys.platform=='win32'
    def read(self):
        if not self.available or not self.path.exists():return None
        try:
            if self.path.stat().st_size>65536:raise ValueError()
            data=json.loads(self.backend(self.path.read_bytes(),False).decode())
            if not isinstance(data,dict) or data.get('v')!=1 or not APP.fullmatch(data['app_id']) or not re.fullmatch(r'[0-9a-f]{64}',data['digest']) or data['mode'] not in MODES:raise ValueError()
            token=data.get('token')
            if token is not None:safe_text(token,8192)
            if not isinstance(data.get('expires'),(int,float)):raise ValueError()
            return data
        except Exception:raise ValueError('Saved FYERS connection could not be opened. Re-enter the app details or forget this saved connection.') from None
    def save(self,app_id,digest,mode,token=None):
        if not self.available:raise ValueError('Windows credential storage is unavailable on this device.')
        if not APP.fullmatch(app_id) or not re.fullmatch(r'[0-9a-f]{64}',digest) or mode not in MODES:raise ValueError('Invalid FYERS connection.')
        if token is not None:safe_text(token,8192)
        data={'v':1,'app_id':app_id,'digest':digest,'mode':mode,'token':token,'expires':daily_expiry(self.clock()) if token else 0}
        try:
            encrypted=self.backend(json.dumps(data,separators=(',',':')).encode(),True)
            self.path.parent.mkdir(parents=True,exist_ok=True)
            fd,tmp=tempfile.mkstemp(prefix='fyers-',suffix='.tmp',dir=self.path.parent)
            try:
                with os.fdopen(fd,'wb') as f:f.write(encrypted);f.flush();os.fsync(f.fileno())
                os.replace(tmp,self.path)
            finally:
                if os.path.exists(tmp):os.unlink(tmp)
        except Exception:raise ValueError('Cannot save the FYERS connection securely on this PC.') from None
    def active_token(self,record):
        return record.get('token') if record and self.clock()<record.get('expires',0) else None
    def metadata(self):
        try:
            d=self.read()
            return {'available':self.available,'saved':bool(d),'app_id':d['app_id'] if d else None,'mode':d['mode'] if d else None,'session_current':bool(self.active_token(d))}
        except ValueError as e:return {'available':self.available,'saved':False,'error':str(e)}
    def clear_token(self):
        d=self.read()
        if d:self.save(d['app_id'],d['digest'],d['mode'])
    def forget(self):
        try:self.path.unlink(missing_ok=True)
        except OSError:raise ValueError('Cannot remove the saved FYERS connection.') from None

# Personal chart preferences use the same Windows user scope as broker credentials.
# Non-Windows development runners retain their existing JSON preference format.
def private_path(path):
    return path.with_suffix('.dpapi') if sys.platform=='win32' else path

def save_preferences(path,value):
    target=private_path(path)
    raw=json.dumps(value,separators=(',',':')).encode()
    if target!=path:raw=dpapi(raw,True)
    fd,tmp=tempfile.mkstemp(dir=target.parent,suffix='.tmp')
    try:
        with os.fdopen(fd,'wb') as f:
            f.write(raw);f.flush();os.fsync(f.fileno())
        os.replace(tmp,target)
        if target!=path:path.unlink(missing_ok=True)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

def read_preferences(path,default):
    target=private_path(path)
    if target.exists():
        raw=target.read_bytes()
        return json.loads(dpapi(raw,False) if target!=path else raw)
    if target!=path and path.exists():
        data=json.loads(path.read_bytes())
        save_preferences(path,data)
        return data
    return default
