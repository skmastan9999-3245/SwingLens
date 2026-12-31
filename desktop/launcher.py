"""Windows background supervisor; runs only a signature-verified Hybrid worker."""
from pathlib import Path
import mmap,hashlib,json,os,secrets,shutil,subprocess,sys,time
import urllib.request,webbrowser
from update import Updater,atomic_json
from maintenance import compatible_runtime,claim_launcher,progress_window,approved_update,connect_dashboard,release_status
HOSTED="https://swinglens-two.vercel.app"
LOCAL="http://127.0.0.1:8765"
STATE=Path(os.environ.get("LOCALAPPDATA",str(Path.home())))/"SwingLensHybrid"
APP=Path(sys.executable).resolve().parent if getattr(sys,"frozen",False) else Path(__file__).resolve().parent
DATA=STATE/"data"
DATA.mkdir(parents=True,exist_ok=True)
KEY=DATA/"bridge-key"
if not KEY.exists():
    try:
        with KEY.open("x") as f:f.write(secrets.token_hex(32))
    except FileExistsError:pass
pair=KEY.read_text().strip()
if len(pair)!=64 or any(c not in '0123456789abcdef' for c in pair):raise RuntimeError("Local pairing key is invalid")
def open_ui():
    # Shared, short-lived lock across simultaneous launcher invocations.
    guard=STATE/"opening-dashboard"
    try:
        if guard.exists() and time.time()-guard.stat().st_mtime<12:return
        guard.unlink(missing_ok=True)
        with guard.open("x"):pass
    except FileExistsError:return
    webbrowser.open(HOSTED+"/#runner="+pair)
def local_status():
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(LOCAL+"/api/runner",timeout=1) as r:return json.load(r)
    except (OSError,ValueError):return None
def key_status():
    try:
        req=urllib.request.Request(LOCAL+"/api/runner",headers={"Origin":HOSTED,"X-SwingLens-Bridge":pair})
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=1) as r:return json.load(r)
    except (OSError,ValueError):return None
def request_stop():
    if not key_status():return
    try:
        req=urllib.request.Request(LOCAL+"/api/control/stop",method="POST",data=b"{}",headers={"Origin":LOCAL,"X-SwingLens":"1","Content-Type":"application/json"})
        urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=3).close()
    except OSError:pass
# Per-user mutex (Windows) so URL handler cannot launch duplicate worker instances.
lock=(STATE/"launcher.lock").open("a+b")
if os.name=="nt":
    import msvcrt
    def acquire():
        # Locking past EOF works on Windows. Writing a byte first can itself fail
        # when a running launcher already holds the byte-range lock.
        lock.seek(0)
        msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
    installing=sys.argv[1:]==['--installed']
    if not claim_launcher(acquire,installing,key_status,request_stop):
        if installing:
            import ctypes
            ctypes.windll.user32.MessageBoxW(0,
                'Setup finished, but the previous launcher is still busy. Restart Windows, then open SwingLens Hybrid from Start.',
                'SwingLens | Restart required',48)
        elif key_status():
            if any(arg.startswith('swinglens-hybrid:') for arg in sys.argv[1:]):
                open_ui()
            elif not (STATE/"updates.log").exists() or "[DONE]" in (STATE/"updates.log").read_text(encoding="utf8"):
                connect_dashboard(key_status,open_ui)
        sys.exit(0)

cfg=DATA/"settings.json"
proc=None
running_path=None
offer_file=DATA/"worker-offer.json"
reply_file=DATA/"worker-response.json"
progress=STATE/"updates.log"
def show(s):
    try:
        with progress.open("a",encoding="utf8") as log:print(s,file=log)
    except OSError:pass
def finish_progress(error=False):
    try:
        with progress.open("a",encoding="utf8") as log:print("[ERROR]" if error else "[DONE]",file=log)
    except OSError:pass
def platform_flags():return subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
def find_python():
    py=shutil.which("py")
    if py:
        check=subprocess.run([py,"-3.12","-c","import sys"],creationflags=platform_flags(),timeout=15)
        if check.returncode==0:return [py,"-3.12"]
    p=shutil.which("python")
    if p and "windowsapps" not in p.lower():
        check=subprocess.run([p,"-c","import sys;sys.exit(sys.version_info[:2] != (3,12))"],creationflags=platform_flags(),timeout=15)
        if check.returncode==0:return [p]
    raise RuntimeError("Python 3.12 is required. Install it once, then restart SwingLens.")
def run_checked(args,env):
    with (STATE/"setup.log").open("ab") as f:
        result=subprocess.run(args,env=env,stdout=f,stderr=subprocess.STDOUT,creationflags=platform_flags(),timeout=420)
    if result.returncode:raise RuntimeError("Dependency setup failed. See SwingLens setup.log.")
def dependencies(v,path,selected):
    if not shutil.which("java"):raise RuntimeError("Java JDK 21 is required. Install it once and add to PATH.")
    env={k:x for k,x in os.environ.items() if k not in ("FYERS_ACCESS_TOKEN","KITE_API_KEY","KITE_ACCESS_TOKEN","DATABASE_URL","REDIS_URL")}
    files=[path/"runner"/"requirements.txt"]
    if selected.startswith("fyers"):files.append(path/"runner"/"requirements-fyers.txt")
    digest=hashlib.sha256(b"\0".join(x.read_bytes() for x in files)).hexdigest()
    def validate(python):
        for cmd in (["-c","import sys,fastapi,uvicorn,requests,fyers_apiv3;sys.exit(sys.version_info[:2] != (3,12) or sys.prefix==sys.base_prefix)"],["-m","pip","check"]):
            r=subprocess.run([str(python),"-I","-B",*cmd],env=env,stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,creationflags=platform_flags(),timeout=25)
            if r.returncode:return False
        return True
    root=STATE/"runtime"
    show("Checking installed dependencies…")
    cached=compatible_runtime(root,digest,validate)
    if cached:
        show("Reusing verified Python environment.")
        return cached
    # Never change the running worker's environment or a rollback slot in place.
    venv=root/("py312-"+digest[:16]+"-"+secrets.token_hex(4))
    python=venv/"Scripts"/"python.exe"
    try:
        show("Preparing a new Python environment…")
        run_checked([*find_python(),"-m","venv",str(venv)],env)
        show("Installing missing or changed dependencies…")
        run_checked([str(python),"-m","pip","install",*sum((["-r",str(f)] for f in files),[])],env)
        if not validate(python):raise RuntimeError("Python dependency check failed. See setup.log.")
        (venv/"requirements.sha256").write_text(digest)
        return python
    except Exception:
        shutil.rmtree(venv,ignore_errors=True)
        raise
channel_name="Local\\SwingLens-"+secrets.token_hex(24)
channel=mmap.mmap(-1,65536,tagname=channel_name) if os.name=="nt" else None

def start_version(updater,v):
    global proc,running_path
    selected="replay"
    running_path=updater.installed(v)
    python=dependencies(v,running_path,selected)
    if not cfg.exists():
        shutil.copy2(running_path/"runner"/"settings.example.json",cfg)
    settings=json.loads(cfg.read_text());settings["mode"]=selected
    t=cfg.with_suffix(".tmp");t.write_text(json.dumps(settings));t.replace(cfg)
    env={k:x for k,x in os.environ.items() if k not in ("FYERS_ACCESS_TOKEN","KITE_API_KEY","KITE_ACCESS_TOKEN","DATABASE_URL","REDIS_URL","SWING_CONTAINER")}
    env.update(SWING_MANAGED_CHECK='1',SWING_MODE=selected,SWING_DATA_DIR=str(DATA),SWING_VERSION=v,SWING_RESUME_MAP=channel_name)
    log=(STATE/"runner.log").open("ab")
    try:proc=subprocess.Popen([str(python),str(running_path/"runner"/"launch.py"),"--no-open"],cwd=running_path/"runner",env=env,stdout=log,stderr=subprocess.STDOUT,creationflags=platform_flags())
    finally:log.close()
    show("Starting verified runner "+v+"…")
    for _ in range(80):
        if proc.poll() is not None:break
        d=key_status()
        if d and d.get("version")==v:
            # Trial health: process stays alive and authenticated localhost continues to answer.
            time.sleep(2)
            if proc.poll() is None and key_status():return
            break
        time.sleep(.5)
    stop_worker();raise RuntimeError("Runner failed startup. See runner.log.")
def stop_worker():
    global proc,running_path
    if proc is not None and proc.poll() is None:
        request_stop()
        try:proc.wait(timeout=12)
        except subprocess.TimeoutExpired:proc.terminate();proc.wait(timeout=8)
    proc=None
    if running_path:shutil.rmtree(running_path,ignore_errors=True)
    running_path=None
updater=Updater(STATE,APP/"bootstrap")

def begin_progress():
    progress.write_text('',encoding='utf8')
    try:progress_window(progress)
    except OSError:pass

def launch():
    show("Checking the verified Windows installation…")
    if key_status():
        show(connect_dashboard(key_status,open_ui))
        return False
    if local_status():raise RuntimeError("Another program is using port 8765.")
    current,candidate,floor=updater.startup()
    for v in ([candidate,current] if candidate else [current]):
        try:
            start_version(updater,v)
            updater.confirm(v,floor)
        except Exception as error:
            stop_worker()
            if v==current:raise
            show(f"Could not start {v} ({type(error).__name__}). Restoring {current}. See setup.log and runner.log.")
            continue
        if v==floor:show("Runner installed · SwingLens "+v)
        else:show(release_status(v,floor))
        show(connect_dashboard(key_status,open_ui))
        return True

def apply_update(current,candidate):
    def report():
        if proc is None or proc.poll() is not None:return None
        return key_status()
    def prepare(v):
        show("Preparing verified "+v+" while the current runner stays online…")
        path=updater.installed(v)
        try:dependencies(v,path,"replay")
        finally:shutil.rmtree(path,ignore_errors=True)
    def stop_for_update():
        if channel is not None and channel[0]==0:channel[0]=1
        stop_worker()
    try:
        begin_progress()
        show("Downloading and verifying approved version "+candidate+"…")
        approved_update(updater,current,candidate,report,prepare,stop_for_update,
                        lambda v:start_version(updater,v),show)
    except Exception:
        show("Update unavailable. Your current worker is still running." if proc and proc.poll() is None
             else "Could not restore the worker. Check setup.log and runner.log.")
    finally:
        if channel is not None:channel[:]=bytes(len(channel))
        finish_progress()



def supervise():
    # Version and nonce must match a pending, locally discovered release.
    # Neither file supplies a URL, command, path or executable.
    check_file=DATA/"check-update"
    next_check=0
    last_check=-60
    pending=None
    while proc and proc.poll() is None:
        if reply_file.exists():
            try:
                reply=json.loads(reply_file.read_text())
                reply_file.unlink(missing_ok=True)
            except (ValueError,OSError):
                time.sleep(1)
                continue
            if pending and isinstance(reply,dict) and reply.get("id")==pending["id"] and reply.get("version")==pending["version"]:
                if reply.get("accept") is True:
                    offer_file.unlink(missing_ok=True)
                    apply_update(pending["current"],pending["version"])
                    pending=None
                    next_check=time.monotonic()+300
                elif reply.get("accept") is False:
                    pending["later"]=True
                    atomic_json(offer_file,pending)
        force=check_file.exists() and time.monotonic()-last_check>=30
        if force or time.monotonic()>=next_check:
            check_file.unlink(missing_ok=True)
            last_check=time.monotonic()
            next_check=last_check+300
            try:
                candidate=updater.available()
                state=updater.read()
                atomic_json(DATA/"release-check.json",dict(checked=int(time.time()),result=candidate or "current"))
                if candidate and (not pending or pending["version"]!=candidate):
                    pending=dict(current=state["current"],version=candidate,id=secrets.token_hex(16),later=False)
                    atomic_json(offer_file,pending)
                elif not candidate and not pending:
                    show(release_status(state["current"],state["floor"]))
            except Exception:
                show("Release check unavailable. Retrying in 5 minutes.")
                try:atomic_json(DATA/"release-check.json",dict(checked=int(time.time()),result="failed"))
                except OSError:pass
        time.sleep(.75)

def main():
    begin_progress()
    error=True
    try:
        offer_file.unlink(missing_ok=True)
        reply_file.unlink(missing_ok=True)
        running=launch()
        error=False
    except Exception as exc:
        show(str(exc) if isinstance(exc,RuntimeError) else "Startup failed ("+type(exc).__name__+"). Check %LOCALAPPDATA%/SwingLensHybrid/setup.log and runner.log.")
        stop_worker()
        return 1
    finally:
        finish_progress(error)
    if running:
        try:supervise()
        finally:
            stop_worker()
            offer_file.unlink(missing_ok=True)
    return 0

if __name__=="__main__":sys.exit(main())
