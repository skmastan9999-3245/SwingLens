"""Windows GUI front end; runs only a signature-verified Hybrid worker."""
from pathlib import Path
import mmap,hashlib,json,os,queue,secrets,shutil,socket,subprocess,sys,threading,time,tkinter as tk
from tkinter import ttk,messagebox
import urllib.request,webbrowser
from update import Updater
from maintenance import progress_window,approved_update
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
def open_ui():webbrowser.open(HOSTED+"/#runner="+pair)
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
    lock.seek(0);lock.write(b"0");lock.flush();lock.seek(0)
    try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
    except OSError:
        if key_status():open_ui()
        else:messagebox.showinfo("SwingLens","Launcher is already open. Switch to its window.")
        sys.exit(0)

ROOT=tk.Tk();ROOT.title("SwingLens Hybrid Runner");ROOT.geometry("610x350");ROOT.resizable(False,False)
style=ttk.Style();style.theme_use("clam");style.configure("Title.TLabel",font=("Segoe UI",20,"bold"),foreground="#183b75")
wrap=ttk.Frame(ROOT,padding=22);wrap.pack(fill="both",expand=True)
ttk.Label(wrap,text="SwingLens Hybrid",style="Title.TLabel").pack(anchor="w")
ttk.Label(wrap,text="Private market streaming · verified updates with your approval").pack(anchor="w",pady=(0,15))
cfg=DATA/"settings.json"
ttk.Label(wrap,text="Small + mid cap EMA20 · Live prices and FYERS alerts").pack(anchor="w")
status=tk.StringVar(value="Click Run once. Updates are checked every 15 minutes.")
ttk.Label(wrap,textvariable=status,wraplength=515).pack(anchor="w",pady=14)
bar=ttk.Frame(wrap);bar.pack(fill="x")
events=queue.Queue();proc=None;running_path=None;starting=False;closing=False
progress=STATE/"updates.log"
def show(s):
    events.put(("status",s))
    try:
        with progress.open("a",encoding="utf8") as log:print(s,file=log)
    except OSError:pass
def finish_progress():
    try:
        with progress.open("a",encoding="utf8") as log:print("[DONE]",file=log)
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
    venv=STATE/"runtime"/v
    python=venv/"Scripts"/"python.exe" if os.name=="nt" else venv/"bin"/"python"
    if not python.exists():
        show("Preparing Python environment…")
        run_checked([*find_python(),"-m","venv",str(venv)],env)
    files=[path/"runner"/"requirements.txt"]
    if selected.startswith("fyers"):files.append(path/"runner"/"requirements-fyers.txt")
    mark=venv/"requirements.sha256"
    digest=hashlib.sha256(b"\0".join(x.read_bytes() for x in files)).hexdigest()
    if not mark.exists() or mark.read_text()!=digest:
        show("Installing first-run Python dependencies…")
        run_checked([str(python),"-m","pip","install",*sum((["-r",str(f)] for f in files),[])],env)
        mark.write_text(digest)
    return python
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
    env.update(SWING_MODE=selected,SWING_DATA_DIR=str(DATA),SWING_VERSION=v,SWING_RESUME_MAP=channel_name)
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
check_at=0
declined=None
updater=Updater(STATE,APP/"bootstrap")

def launch():
    try:
        progress.write_text('',encoding='utf8')
        try:progress_window(progress)
        except OSError:pass
        existing=key_status()
        if existing:
            show("Runner already paired on this PC.");open_ui();return
        if local_status():raise RuntimeError("Another program is using port 8765.")
        show("Verifying your installed release…")
        current,candidate,floor=updater.startup()
        for v in [x for x in (candidate,current) if x is not None]:
            try:
                start_version(updater,v)
                updater.confirm(v,floor)
                show("Running verified "+v+". Checking for updates…")
                open_ui()
                discover(False)
                return
            except Exception:
                stop_worker()
                if v==current:raise
                show("Update failed. Restoring the previous version…")
    except Exception as e:
        show(str(e) if isinstance(e,RuntimeError) else "Startup failed. Check setup.log and runner.log.")
    finally:
        finish_progress()
        events.put(("ready",None))

def start():
    global starting
    if starting or closing:return
    if proc is not None and proc.poll() is None:open_ui();return
    starting=True;runbtn.state(["disabled"])
    threading.Thread(target=launch,daemon=True).start()

def discover(manual):
    try:
        candidate=updater.available()
        current=updater.read()["current"]
        if candidate and (manual or candidate!=declined):
            events.put(("offer",(current,candidate)))
        elif candidate:show("Version "+candidate+" available. Click Check updates when ready.")
        else:show("Running verified "+current+". Up to date.")
    except Exception:
        show("Release check unavailable. Retrying in 15 minutes.")

def check_updates(manual=True):
    global starting
    if closing or starting or not proc or proc.poll() is not None:return
    starting=True
    checkbtn.state(["disabled"])
    def task():
        try:discover(manual)
        finally:events.put(("ready",None))
    threading.Thread(target=task,daemon=True).start()

def apply_update(current,candidate):
    def report():
        if closing or proc is None or proc.poll() is not None:return None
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
        progress.write_text('',encoding='utf8')
        try:progress_window(progress)
        except OSError:pass
        show("Downloading and verifying approved version "+candidate+"…")
        approved_update(updater,current,candidate,report,prepare,stop_for_update,
                        lambda v:start_version(updater,v),show)
    except Exception:
        show("Update unavailable. Your current worker is still running." if proc and proc.poll() is None
             else "Could not restore the worker. Check setup.log and runner.log.")
    finally:
        if channel is not None:channel[:]=bytes(len(channel))
        finish_progress()
        events.put(("ready",None))

def close():
    global closing
    if closing and not starting and getattr(close,"finishing",False):return
    closing=True
    runbtn.state(["disabled"])
    status.set("Closing SwingLens safely…")
    if starting:return
    close.finishing=True
    def finish():
        try:stop_worker()
        finally:events.put(("closed",None))
    threading.Thread(target=finish,daemon=True).start()

runbtn=ttk.Button(bar,text="Run",command=start)
runbtn.pack(side="left")
checkbtn=ttk.Button(bar,text="Check updates",command=check_updates)
checkbtn.pack(side="left",padx=(8,0));checkbtn.state(["disabled"])
ttk.Button(bar,text="Open dashboard",command=open_ui).pack(side="left",padx=8)
ttk.Label(wrap,text="Minimize to keep prices and alerts running. Closing this window exits SwingLens.",wraplength=520).pack(anchor="w",pady=12)

def tick():
    global starting,check_at,declined
    try:
        while True:
            k,v=events.get_nowait()
            if k=="closed":ROOT.destroy();return
            if k=="status" and not closing:status.set(v)
            if k=="offer" and not closing:
                current,candidate=v
                ROOT.deiconify();ROOT.lift()
                if messagebox.askokcancel("SwingLens update",
                    f"Update {current} to {candidate}?\n\nOK installs the verified update and reconnects the dashboard and FYERS. Live prices may pause briefly.\n\nCancel keeps {current} running. Use Check updates to try later.",parent=ROOT):
                    events.put(("approved",v))
                else:
                    declined=candidate
                    show("Running "+current+". Update postponed.")
            if k=="approved" and not closing:
                if starting:
                    ROOT.after(250,lambda value=v:events.put(("approved",value)))
                else:
                    starting=True
                    checkbtn.state(["disabled"])
                    threading.Thread(target=apply_update,args=v,daemon=True).start()
            if k=="ready":
                starting=False
                if closing:close()
                else:
                    check_at=time.monotonic()+900
                    if proc is None or proc.poll() is not None:runbtn.state(["!disabled"])
                    else:checkbtn.state(["!disabled"])
    except queue.Empty:pass
    if not closing and not starting and proc is not None:
        if proc.poll() is not None:
            stop_worker();runbtn.state(["!disabled"]);status.set("Runner exited. Click Run to reopen.")
        elif time.monotonic()>=check_at:
            check_updates(False)
    ROOT.after(250,tick)

ROOT.protocol("WM_DELETE_WINDOW",close);ROOT.after(200,tick)
if key_status():ROOT.after(100,open_ui)
elif len(sys.argv)==2 and sys.argv[1]=="swinglens-hybrid://start":ROOT.after(250,start)
ROOT.mainloop()
