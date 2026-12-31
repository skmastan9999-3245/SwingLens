from pathlib import Path
import subprocess,os,sys,shutil,json,threading,webbrowser,time,urllib.request,socket
root=Path(__file__).resolve().parent
os.chdir(root)
data=Path(os.environ.get('SWING_DATA_DIR',str(root/'data'))).resolve()
if os.environ.get('SWING_DATA_DIR'):data.mkdir(parents=True,exist_ok=True)
cfg=(data/'settings.json') if os.environ.get('SWING_DATA_DIR') else root/'settings.json'
if not cfg.exists():shutil.copyfile('settings.example.json',cfg)
settings=json.loads(cfg.read_text(encoding='utf-8-sig'))
mode=os.environ.get('SWING_MODE',settings['mode'])
if '--choose' in sys.argv:
    from getpass import getpass
    print("1 Simulated market | 2 Kite | 3 FYERS manual (100) | 4 CSV replay | 5 FYERS Smart (FREE) | 6 FYERS Prime (5000)")
    mode={'1':'replay','2':'kite','3':'fyers','4':'csv','5':'fyers-smart','6':'fyers-prime'}.get(input('Mode [1]: ').strip() or '1')
    if not mode: sys.exit('Unknown selection.')
    os.environ['SWING_MODE']=mode
    if mode=='kite':
        os.environ['KITE_API_KEY']=getpass('Kite API key: ').strip()
        os.environ['KITE_ACCESS_TOKEN']=getpass('Current Kite access token: ').strip()
    if mode.startswith('fyers'):
        os.environ['FYERS_ACCESS_TOKEN']=getpass('FYERS app_id:access_token: ').strip()
        import importlib.util
        if not importlib.util.find_spec('fyers_apiv3'):
            clean={k:v for k,v in os.environ.items() if k!='FYERS_ACCESS_TOKEN'}
            subprocess.run([sys.executable,'-m','pip','install','-r','requirements-fyers.txt'],check=True,env=clean)
if mode=='kite' and not all(os.getenv(k) for k in ('KITE_ACCESS_TOKEN','KITE_API_KEY')):
    sys.exit('Set KITE_ACCESS_TOKEN and KITE_API_KEY for the current session.')
if mode.startswith('fyers') and not os.getenv('FYERS_ACCESS_TOKEN'):sys.exit('Set FYERS_ACCESS_TOKEN for this session.')
if not shutil.which('java'):sys.exit('Install a JDK 17 or later and add java to PATH.')
build=root/'build'
build.mkdir(exist_ok=True)
subprocess.run(['java','-m','jdk.compiler/com.sun.tools.javac.Main','-d',str(build),'java/Market.java'],check=True,env={k:v for k,v in os.environ.items() if k not in ['KITE_API_KEY','KITE_ACCESS_TOKEN','FYERS_ACCESS_TOKEN','DATABASE_URL','REDIS_URL']})
if mode.startswith('fyers'):
    import importlib.util
    if not importlib.util.find_spec('fyers_apiv3'):sys.exit('Install requirements-fyers.txt in the virtual environment.')
import uvicorn
host='0.0.0.0' if os.getenv('SWING_CONTAINER')=='1' else '127.0.0.1'
url='http://127.0.0.1:8765'
with socket.socket() as probe:
    try:probe.bind((host,8765))
    except OSError:sys.exit('Port 8765 is occupied. Stop the other runner first.')
def launch():
    for _ in range(60):
        try:
            with urllib.request.urlopen(url+'/api/runner',timeout=2) as r:
                if r.status==200:webbrowser.open(url);return
        except OSError:time.sleep(.5)
if '--no-open' not in sys.argv:threading.Thread(target=launch,daemon=True).start()
print('SwingLens',mode,url,flush=True)
from server import app
sv=uvicorn.Server(uvicorn.Config(app,host=host,port=8765,access_log=False,proxy_headers=False))
def stop():
    app.state.stopping=True
    sv.should_exit=True
app.state.stop_runner=stop
sv.run()
