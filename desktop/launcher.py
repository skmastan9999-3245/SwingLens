"""Windows GUI front end; runs only a signature-verified Hybrid worker."""
from pathlib import Path
import hashlib,json,os,queue,secrets,shutil,socket,subprocess,sys,threading,time,tkinter as tk
from tkinter import ttk,messagebox
import urllib.request,webbrowser
from update import Updater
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

ROOT=tk.Tk();ROOT.title("SwingLens Hybrid Runner");ROOT.geometry("580x450");ROOT.resizable(False,False)
style=ttk.Style();style.theme_use("clam");style.configure("Title.TLabel",font=("Segoe UI",20,"bold"),foreground="#183b75")
wrap=ttk.Frame(ROOT,padding=22);wrap.pack(fill="both",expand=True)
ttk.Label(wrap,text="SwingLens Hybrid",style="Title.TLabel").pack(anchor="w")
ttk.Label(wrap,text="Private market streaming · automatic verified updates").pack(anchor="w",pady=(0,15))
mode=tk.StringVar(value="replay")
choices={"Simulated replay":"replay","FYERS Standard Smart (free)":"fyers-smart","FYERS Prime (subscription required)":"fyers-prime","FYERS Manual (100)":"fyers","Kite Connect":"kite","CSV replay":"csv"}
cfg=DATA/"settings.json"
try:
    last=json.loads(cfg.read_text()).get("mode","replay")
except (OSError,ValueError):last="replay"
name=tk.StringVar(value=next((k for k,v in choices.items() if v==last),"Simulated replay"))
ttk.Label(wrap,text="Market feed").pack(anchor="w")
selector=ttk.Combobox(wrap,values=list(choices),textvariable=name,state="readonly");selector.pack(fill="x")
ttk.Label(wrap,text="FYERS app_id:access_token or Kite access token (local only)").pack(anchor="w",pady=(10,0))
token=ttk.Entry(wrap,show="•");token.pack(fill="x")
ttk.Label(wrap,text="Kite API key (only for Kite)").pack(anchor="w",pady=(10,0))
keyinput=ttk.Entry(wrap,show="•");keyinput.pack(fill="x")
status=tk.StringVar(value="Ready. Updates are checked before each start.")
ttk.Label(wrap,textvariable=status,wraplength=515).pack(anchor="w",pady=14)
bar=ttk.Frame(wrap);bar.pack(fill="x")
events=queue.Queue();proc=None;running_path=None;starting=False;closing=False
def show(s):events.put(("status",s))
def platform_flags():return subprocess.CREATE_NO_WINDOW if os.name=="nt" else 0
def find_python():
    py=shutil.which("py")
    if py:return [py,"-3.12"]
    p=shutil.which("python")
    if p:return [p]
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
def start_version(updater,v,selected,secret,kite):
    global proc,running_path
    running_path=updater.installed(v)
    python=dependencies(v,running_path,selected)
    if not cfg.exists():
        shutil.copy2(running_path/"runner"/"settings.example.json",cfg)
    settings=json.loads(cfg.read_text());settings["mode"]=selected
    t=cfg.with_suffix(".tmp");t.write_text(json.dumps(settings));t.replace(cfg)
    env={k:x for k,x in os.environ.items() if k not in ("FYERS_ACCESS_TOKEN","KITE_API_KEY","KITE_ACCESS_TOKEN","DATABASE_URL","REDIS_URL","SWING_CONTAINER")}
    env.update(SWING_MODE=selected,SWING_DATA_DIR=str(DATA),SWING_VERSION=v)
    if selected.startswith("fyers"):env["FYERS_ACCESS_TOKEN"]=secret
    if selected=="kite":env.update(KITE_ACCESS_TOKEN=secret,KITE_API_KEY=kite)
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
    stop_worker();raise RuntimeError("Runner failed startup; see runner.log")
def stop_worker():
    global proc,running_path
    if proc is not None and proc.poll() is None:
        request_stop()
        try:proc.wait(timeout=12)
        except subprocess.TimeoutExpired:proc.terminate();proc.wait(timeout=8)
    proc=None
    if running_path:shutil.rmtree(running_path,ignore_errors=True)
    running_path=None
def launch(selected,secret,kite):
    global starting
    try:
        existing=key_status()
        if existing:
            show("Runner already paired on this PC.");open_ui();return
        if local_status():raise RuntimeError("Another runner is using port 8765. Stop the old terminal first.")
        show("Verifying installed release and checking GitHub…")
        u=Updater(STATE,APP/"bootstrap")
        current,candidate,floor=u.candidates()
        for v in [x for x in (candidate,current) if x is not None]:
            try:
                start_version(u,v,selected,secret,kite)
                u.confirm(v,floor);show("Running verified version "+v);open_ui();return
            except Exception:
                stop_worker()
                if v==current:raise
                show("Update startup failed. Restoring previous verified version…")
    except Exception as e:events.put(("error",str(e)))
    finally:starting=False;events.put(("ready",None))
def start():
    global starting
    if starting:return
    if proc is not None and proc.poll() is None:open_ui();return
    selected=choices[name.get()];secret=token.get().strip();kite=keyinput.get().strip()
    if (selected.startswith("fyers") and ":" not in secret) or (selected=="kite" and (not secret or not kite)):
        status.set("Enter the current broker credentials locally, then Run.");return
    token.delete(0,"end");keyinput.delete(0,"end")
    starting=True;runbtn.state(["disabled"])
    threading.Thread(target=launch,args=(selected,secret,kite),daemon=True).start()
def stop():
    global starting
    if starting:return
    starting=True;runbtn.state(["disabled"])
    def task():
        global starting
        try:stop_worker();request_stop();show("Runner stopped. Run again when ready.")
        finally:starting=False;events.put(("ready",None))
    threading.Thread(target=task,daemon=True).start()
def close():
    if starting:
        messagebox.showinfo("SwingLens","Wait for startup or update to finish.");return
    if proc and proc.poll() is None and not messagebox.askyesno("SwingLens","Stop the runner and exit?"):return
    stop_worker();ROOT.destroy()
runbtn=ttk.Button(bar,text="Run / auto-update",command=start);runbtn.pack(side="left")
ttk.Button(bar,text="Stop",command=stop).pack(side="left",padx=8)
ttk.Button(bar,text="Open paired dashboard",command=open_ui).pack(side="left")
ttk.Label(wrap,text="The original broker token is never uploaded to GitHub or Vercel.",wraplength=515).pack(anchor="w",pady=12)
def tick():
    try:
        while True:
            k,v=events.get_nowait()
            if k in ("status","error"):status.set(v)
            if k=="ready":runbtn.state(["!disabled"])
    except queue.Empty:pass
    ROOT.after(200,tick)
ROOT.protocol("WM_DELETE_WINDOW",close);ROOT.after(200,tick)
if key_status():ROOT.after(100,open_ui)
elif len(sys.argv)==2 and sys.argv[1]=="swinglens-hybrid://start" and choices[name.get()] in ("replay","csv"):ROOT.after(250,start)
ROOT.mainloop()
