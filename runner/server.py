import breakout
import vali
import fakeouts
from options_desk import Desk
from automate_buy import BuyTrigger
from manual_orders import Tickets,Blocked,live_app
options_desk=Desk()
import geetha
import asyncio,contextlib,functools,json,os,time,sys,csv,math,io,collections,subprocess,hmac,secrets,importlib.util
from pathlib import Path
from datetime import datetime,timedelta
from concurrent.futures import ThreadPoolExecutor
from fastapi import FastAPI,Request
from fastapi.responses import HTMLResponse,Response,JSONResponse,StreamingResponse,FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from feeds import ROOT,DATA,kite_map,demo,replay_file,fyers,symbols
from market_common import IST
from fyers_alerts import Notifications
from worker_updates import Policy,valid_pair
from resume import open_channel, export_session, resume_session
from storage import Database
from ema20 import entry_history,Lens,chart_bars,Pause,analysis,exchange as nse_history
from broker_auth import AuthFlow,exchange,verify_market_token,RECOMMENDED,LOOPBACK,MODES,APP,safe_text
from broker_vault import Vault,read_preferences,save_preferences,daily_expiry

DATA.mkdir(exist_ok=True)
tickets=Tickets(DATA)
channel=open_channel()
from stream_bridge import Link
stream_link=Link() if channel is not None else None
notifications=Notifications(DATA)
automate_buy=BuyTrigger(DATA,notifications)
BUILD=int((ROOT/'build-utc.txt').read_text()) if (ROOT/'build-utc.txt').exists() else None
vault=Vault(DATA/'fyers-connection.dpapi')
CFG_PATH=(DATA/'settings.json') if os.environ.get('SWING_DATA_DIR') else ROOT/'settings.json'
CFG=json.loads((CFG_PATH if CFG_PATH.exists() else ROOT/'settings.example.json').read_text(encoding='utf-8-sig'))
MODE=os.environ.get('SWING_MODE',CFG['mode']).lower()
if MODE not in ('replay','csv','kite','fyers','fyers-smart','fyers-prime'):raise ValueError('Unknown mode')
LIVE=MODE not in ('replay','csv')
SMART=MODE in ('fyers-smart','fyers-prime')
THRESHOLD=float(CFG.get('eps_threshold',15))
PUBLIC=ROOT.parent/'public'
pool=ThreadPoolExecutor(1)
async def dbcall(fn,*args):return await asyncio.get_running_loop().run_in_executor(pool,fn,*args)

last_dashboard=None

def release_check():
    if os.getenv('SWING_MANAGED_CHECK')!='1':return None
    try:
        data=json.loads((DATA/'release-check.json').read_text())
        return dict(checked=int(data['checked']),result=str(data['result'])[:32],pending=(DATA/'check-update').exists())
    except (OSError,ValueError,KeyError,TypeError):return dict(checked=0,result='',pending=(DATA/'check-update').exists())

def update_offer():
    try:
        d=json.loads((DATA/"worker-offer.json").read_text())
        if (isinstance(d,dict) and d.get("current")==os.getenv("SWING_VERSION")
                and isinstance(d.get("id"),str) and len(d["id"])==32
                and valid_pair(d.get("current"),d.get("version")) and type(d.get("later")) is bool):
            return {key:d[key] for key in ("id","version","later")}
    except (OSError,ValueError,KeyError):
        pass
    return None

def market_guard():
    now=datetime.now(IST)
    return MODE in MODES and now.weekday()<5 and 540<=now.hour*60+now.minute<950

def maintenance_busy(manual=False):
    return bool(tickets.lock.locked() or (not manual and market_guard()) or notifications.busy or (auth.pending and auth.clock() < auth.pending["expiry"])
                or broker_lock.locked() or transition_lock.locked())

updates=Policy(DATA,update_offer,maintenance_busy)

class Hub:
    def __init__(self):
        self.expires=daily_expiry();self.recoveries=collections.deque(maxlen=10)
        self.bars=collections.defaultdict(lambda:collections.deque(maxlen=400))
        self.quotes={};self.alerts=collections.deque(maxlen=120);self.reports={}
        self.pending=[];self.signals={};self.last=0;self.count=0;self.late=False
        self.status='Starting Java';self.error='';self.redis=None;self.proc=None;self.db=None
        self.tests=[];self.scanned=0;self.eps_stamp=None;self.eps_status='No EPS file'
        self.testing=asyncio.Lock()
        self.lens=Lens(MODE=="fyers-prime") if MODE in MODES else None
        self.active=set();self.connected=False;self.listeners={}
    def apply(self,line):
        f=line.split(',')
        if f[0]=='S':
            self.status=f[1];return
        if f[0]=='Q':
            _,s,t,p,v,op=f
            if LIVE and time.time()-60<=int(t)<self.quotes.get(s,{}).get('t',0):return
            self.quotes[s]={'s':s,'t':int(t),'price':float(p),'volume':int(v),'change':100*(float(p)/float(op)-1)}
            self.last=time.time();self.count+=1
            if self.lens and s in self.active and (not LIVE or self.quote_view(s,self.quotes[s],self.last).get('fresh')):
                self.lens.tick(s,int(t),float(p))
                if LIVE and s in self.lens.caps:
                    self.lens.breakout_tick(s,int(t),float(p),int(v),self.last)
            if s in self.active:
                for changed,dirty in self.listeners.items():
                    dirty.add(s);changed.set()
            if MODE=='kite' and self.status.startswith('Kite connected'):self.status='Kite receiving ticks'
            return
        if f[0]!='B':return
        _,s,m,t,o,h,l,c,v,partial=f
        m=int(m)
        b=dict(s=s,m=m,t=int(t),o=float(o),h=float(h),l=float(l),c=float(c),v=int(v),partial=bool(int(partial)))
        history=self.bars[s,m]
        if history and history[-1]['t']>=b['t']:return
        history.append(b)
        self.pending.append(('bar',b))
    def feed_state(self,names,status):
        new=set(names)
        if new!=self.active or 'receiving ticks' not in status:
            for s in self.active|new:self.signals.pop(s,None)
        self.active=new;self.status=status
    def quote_view(self,s,x,now):
        row={**x,**self.signals.get(s,{})}
        if LIVE:
            current=(not MODE.startswith('fyers') or s in self.active) and 0<=now-x['t']<=60 and now-self.last<=15 and not self.error and not any(w in self.status.lower() for w in ('disconnect','reconnect','connecting','waiting','rotating','refused','changing'))
            row['fresh']=bool(current);row['source']='Live tick' if current else 'Retained / stale'
            if not current or now-row.get('candle',0)>630:row['rules']=[]
        return row
    def snapshot(self):
        now=time.time()
        return dict(recoveries=list(self.recoveries),build=BUILD,version=os.environ.get("SWING_VERSION","2.0.0"),strategy="ema20-small-v1",
            engine=('Reattached' if stream_link.resumed else 'Running') if stream_link and stream_link.conn else None,
            engineGaps=stream_link.gaps if stream_link else 0,
            mode=MODE,status=self.status,error=self.error,now=int(now),
            dashboardActive=bool(self.listeners) or (last_dashboard is not None and time.monotonic()-last_dashboard<4),
            updateOffer=update_offer(),releaseCheck=release_check(),
            fyersNotify=bool(notifications.url),
            marketGuard=market_guard(),manualMarketUpdate=True,maintenanceBusy=maintenance_busy(manual=True),autoUpdates=updates.active,
            lens=self.lens.snapshot(self) if self.lens else None)
hub=Hub()

async def feed_loop():
    if stream_link and MODE.startswith('fyers'):
        if not os.getenv('FYERS_ACCESS_TOKEN'):raise ValueError('FYERS token required')
        # The managed desktop has no Redis and consumes completed Java frames directly.
        return await fyers(None,CFG,link=stream_link,on_frame=hub.apply,
            selection=lambda:stream_link.info['names'] if stream_link.info and not hub.lens.names else hub.lens.wire_names(),
            on_state=hub.feed_state,on_day=hub.lens.daily_tick,limit=hub.lens.limit)
    args=['java','-cp',str(ROOT/'build'),'Market',MODE]
    if MODE=='kite':
        hub.status='Loading NSE instrument master'
        args.append(await asyncio.to_thread(kite_map,CFG))
    if MODE.startswith('fyers') and not os.getenv('FYERS_ACCESS_TOKEN'):raise ValueError('FYERS token required')
    env={k:v for k,v in os.environ.items() if k in ['PATH','JAVA_HOME','SystemRoot','SYSTEMROOT','TEMP','TMP','HOME','LANG','WINDIR','USERPROFILE','SystemDrive'] or MODE=='kite' and k in ['KITE_API_KEY','KITE_ACCESS_TOKEN']}
    proc=hub.proc=await asyncio.create_subprocess_exec(*args,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL,env=env)
    async def receive():
        remain=''
        while data:=await proc.stdout.read(131072):
            lines=(remain+data.decode('ascii')).split('\n')
            remain=lines.pop()
            clean=[x.strip() for x in lines if x.strip()]
            if not clean:continue
            if hub.redis:
                await hub.redis.xadd(hub.channel,{'batch':'\n'.join(clean)},maxlen=600,approximate=True)
            else:
                for line in clean:hub.apply(line)
        raise RuntimeError('Java feed stopped')
    hub.status={'kite':'Connecting to Kite','fyers':'FYERS · waiting for trades','fyers-smart':'FYERS Smart · waiting for shortlist','fyers-prime':'FYERS Prime · waiting for master','csv':'CSV replay','replay':'Synthetic replay'}[MODE]
    reader=asyncio.create_task(receive())
    writer=None
    try:
        if MODE!='kite':
            if MODE.startswith('fyers'):
                writer=asyncio.create_task(fyers(proc,CFG,
                    selection=hub.lens.wire_names,
                    on_state=hub.feed_state,on_day=hub.lens.daily_tick,limit=5000 if MODE=='fyers-prime' else 100))
            else:writer=asyncio.create_task({'replay':demo,'csv':replay_file}[MODE](proc,*(() if MODE=='replay' else (CFG,))))
            finished,_=await asyncio.wait([reader,writer],return_when=asyncio.FIRST_COMPLETED)
            for f in finished:f.result()
            if MODE=='csv':hub.status='CSV finished'
        await reader
    finally:
        for task in (writer,reader):
            if task:task.cancel()
        await asyncio.gather(*(t for t in (writer,reader) if t),return_exceptions=True)
        if proc.returncode is None:proc.terminate()
        await proc.wait()

async def redis_loop():
    cursor='0-0'
    while True:
        result=await hub.redis.xread({hub.channel:cursor},count=100,block=2000)
        for _,entries in result:
            for cursor,fields in entries:
                for line in fields['batch'].splitlines():hub.apply(line)

async def persist():
    while True:
        await asyncio.sleep(1)
        if hub.pending:
            batch,hub.pending=hub.pending,[]
            try:await dbcall(hub.db.save,batch)
            except Exception:
                hub.pending=batch+hub.pending
                raise

async def guard(name,coro):
    try:await coro
    except Exception as e:
        hub.error=name+' stopped ('+type(e).__name__+'). Check settings, data and service access. Restart required.'
        if name=='Feed':hub.status='Disconnected'
        if name!='Feed' and hub.proc and hub.proc.returncode is None:hub.proc.terminate()
        print(hub.error,flush=True)

tasks=[]
transition_lock=asyncio.Lock()
auth=AuthFlow()
async def start_services():
    global tasks
    tasks=[]
    if not hub.lens:
        hub.status='Connect FYERS';return
    if stream_link and stream_link.info:
        hub.lens.selected=[s.partition('~')[0] for s in stream_link.info['names']][:hub.lens.limit]
    hub.db=await dbcall(Database,MODE)
    tasks.append(asyncio.create_task(guard('Index scan',recover_service('History',hub.lens.run))))
    tasks.append(asyncio.create_task(geetha.monitor(hub.lens)))
    tasks.append(asyncio.create_task(vali.monitor(hub.lens, vali_results)))
    tasks.append(asyncio.create_task(fakeouts.monitor(hub.lens, IST)))
    if os.getenv('REDIS_URL'):
        import redis.asyncio as redis
        hub.redis=redis.from_url(os.environ['REDIS_URL'],decode_responses=True)
        await hub.redis.ping()
        hub.channel='swing:'+MODE+':'+os.urandom(8).hex()
        tasks.append(asyncio.create_task(guard('Redis',redis_loop())))
    tasks.extend([asyncio.create_task(guard('Feed',recover_service('Feed',feed_loop))),asyncio.create_task(guard('Database',persist()))])
async def stop_services():
    tickets.pending=None
    automate_buy.pending=None
    await options_desk.close()
    task=getattr(hub.lens,'research_task',None)
    if task:task.cancel();await asyncio.gather(task,return_exceptions=True)
    task=getattr(hub.lens,'breakout_task',None)
    if task:task.cancel();await asyncio.gather(task,return_exceptions=True)
    task=getattr(hub.lens,'geetha_task',None)
    if task:task.cancel();await asyncio.gather(task,return_exceptions=True)
    global tasks
    for task in tasks:task.cancel()
    await asyncio.gather(*tasks,return_exceptions=True)
    tasks=[]
    journal=getattr(hub.lens,'breakout_live',None)
    if journal:await journal.flush()
    if stream_link and stream_link.info and not stream_link.hold:
        await asyncio.to_thread(stream_link.close)
    if hub.redis:
        await hub.redis.delete(hub.channel)
        await hub.redis.aclose();hub.redis=None
    if hub.db:
        await dbcall(hub.db.save,hub.pending)
        await dbcall(hub.db.close);hub.db=None
async def switch_mode(mode,token=None,retained=None):
    global hub,MODE,LIVE,SMART
    if mode not in MODES and mode!='replay':raise ValueError('Unsupported feed mode')
    if mode in MODES and (not token or not importlib.util.find_spec('fyers_apiv3')):
        raise ValueError('FYERS runtime not installed. Run the signed updater before connecting.')
    if transition_lock.locked() or hub.testing.locked():raise ValueError('A research job or mode switch is active. Wait for it to finish.')
    async with transition_lock:
        async with hub.testing:
            if mode=='replay' and MODE=='replay':return
            old_mode=MODE;old_token=os.environ.get('FYERS_ACCESS_TOKEN')
            hub.status='Changing market feed'
            await stop_services()
            try:
                if token:os.environ['FYERS_ACCESS_TOKEN']=token
                else:os.environ.pop('FYERS_ACCESS_TOKEN',None)
                if stream_link and token:
                    from stream_engine import recover
                    stream_link.info=retained or recover(DATA,token)
                MODE=mode;LIVE=mode!='replay';SMART=mode in ('fyers-smart','fyers-prime')
                hub=Hub();await start_services()
            except Exception:
                await stop_services()
                MODE=old_mode;LIVE=MODE not in ('replay','csv');SMART=MODE in ('fyers-smart','fyers-prime')
                if old_token:os.environ['FYERS_ACCESS_TOKEN']=old_token
                else:os.environ.pop('FYERS_ACCESS_TOKEN',None)
                hub=Hub();await start_services()
                raise ValueError('Feed switch failed. Previous feed restored.') from None
def transient(error):
    msg=str(error)
    return any(part in msg for part in ('could not reach','HTTP 5','HTTP 429','code -429','unexpected response','valid market quote'))

async def restore():
    try:handoff=resume_session(channel)
    except Exception:
        hub.status='Could not resume this session. Reconnect FYERS.'
        return
    if handoff:
        if handoff.get('webhook') and not notifications.saved:
            notifications.url=handoff['webhook']
        token=handoff.get('token')
        if token and handoff['mode'] in MODES:
            async with broker_lock:
                try:
                    if MODE=='replay' and not auth.pending and time.time()<handoff['expiry']:
                        await switch_mode(handoff['mode'],token,handoff.get('stream'))
                        hub.expires=handoff['expiry']
                except ValueError:hub.status='Session could not be restored. Reconnect FYERS.'
            return
        # A disconnected session must stay disconnected across updates.
        return
    delay=5
    while MODE=='replay':
        async with broker_lock:
            if MODE!='replay' or auth.pending:return
            try:
                record=vault.read()
                token=vault.active_token(record)
                if not token:
                    if record:hub.status='FYERS sign-in required · Saved app ready'
                    return
                hub.status='Verifying saved FYERS session'
                await asyncio.to_thread(verify_market_token,record['app_id'],token)
                if not vault.active_token(record):
                    hub.status='Daily FYERS sign-in required';return
                await switch_mode(record['mode'],record['app_id']+':'+token)
                return
            except ValueError as exc:
                if not transient(exc):
                    hub.status='Saved session unavailable. Connect FYERS.'
                    return
                wait=600 if '429' in str(exc) else delay
                hub.status=f'FYERS unavailable · Retrying saved session in {wait}s'
            except Exception:
                hub.status='Could not start the saved feed. Check FYERS setup.'
                return
        await asyncio.sleep(wait)
        delay=min(delay*2,120)

async def monitor_session():
    while True:
        await asyncio.sleep(10)
        if MODE not in MODES or time.time()<hub.expires:continue
        async with broker_lock:
            if MODE not in MODES or time.time()<hub.expires:continue
            try:
                await switch_mode('replay')
                hub.status='Daily FYERS sign-in required · 06:30 IST reset'
                vault.clear_token()
            except ValueError:hub.status='Session expired. Reconnect FYERS.'

async def recover_service(name,make):
    owner=hub
    for attempt in range(5):
        if owner is not hub:return
        try:
            await make()
            raise RuntimeError('Unexpected stop')
        except Exception:
            if attempt==4:raise
            delay=5*2**attempt
            if name=='Feed':owner.feed_state([],f'FYERS reconnecting in {delay}s')
            else:owner.lens.error=f'History sync interrupted · Retrying in {delay}s'
            owner.recoveries.append([int(time.time()),f'{name} interrupted · retry in {delay}s'])
            await asyncio.sleep(delay)

async def notification_loop():
    while True:
        await asyncio.sleep(5)
        if broker_lock.locked() or transition_lock.locked():
            continue
        try:
            await notifications.check(hub, MODE, datetime.now(IST))
        except Exception:
            notifications.result='Alert check failed. Check the local runner and file permissions.'
            await asyncio.sleep(55)

@contextlib.asynccontextmanager
async def life(app):
    if sys.platform=='win32':
        for path in DATA.glob('draw-*.json'):
            try:read_preferences(path,None)
            except (OSError,ValueError):hub.status='Check chart storage permissions'
    await start_services()
    warm=asyncio.create_task(nse_history.warm(DATA/'ema20-dual.json')) if os.getenv('SWING_VERSION') else None
    watcher=asyncio.create_task(updates.watch())
    notifier=asyncio.create_task(notification_loop())
    saved=asyncio.create_task(restore());expiry=asyncio.create_task(monitor_session())
    try:yield
    finally:
        try:
            upgrading=channel is not None and channel[0]==1
            export_session(channel, MODE, os.getenv('FYERS_ACCESS_TOKEN'),hub.expires,
                           notifications.url if not notifications.saved else '',
                           stream=stream_link.info if stream_link else None)
            if upgrading and stream_link and channel[0]==2 and hub.expires>time.time():
                stream_link.hold=True
        except Exception:
            pass  # Saved Windows sessions can still use normal recovery.
        if warm:
            warm.cancel()
            await asyncio.gather(warm,return_exceptions=True)
        saved.cancel();expiry.cancel();notifier.cancel();watcher.cancel()
        await asyncio.gather(saved,expiry,notifier,watcher,return_exceptions=True)
        auth.clear()
        await stop_services()
        os.environ.pop('FYERS_ACCESS_TOKEN',None)

app=FastAPI(lifespan=life,docs_url=None,redoc_url=None,openapi_url=None)
app.add_middleware(TrustedHostMiddleware,allowed_hosts=['localhost','127.0.0.1'])
HOSTED_ORIGIN="https://swinglens-two.vercel.app"
def bridge_path(path):
    return path in ('/api/vali','/api/options','/api/breakout','/api/geetha','/api/runner','/api/control/stop','/api/control/update','/api/control/automatic','/api/control/check','/api/watch','/api/live','/api/chart','/api/drawings','/api/analysis','/api/catalog')
def bridge_key():
    # Only the installed desktop launcher creates the key in the private state folder.
    try:
        k=(DATA/'bridge-key').read_text().strip()
        return k if len(k)==64 and all(c in '0123456789abcdef' for c in k) else ''
    except OSError:return ''
def bridge_headers(response):
    response.headers.update({'Access-Control-Allow-Origin':HOSTED_ORIGIN,
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'Content-Type, X-SwingLens-Bridge',
        'Access-Control-Allow-Private-Network':'true','Vary':'Origin',
        'Cache-Control':'no-store'})
    return response
@app.middleware('http')
async def local(req:Request,call_next):
    origin=req.headers.get('origin','')
    paired=origin==HOSTED_ORIGIN and bridge_path(req.url.path)
    if paired and req.method=='OPTIONS':
        if req.headers.get('access-control-request-method') not in ('GET','POST'):return Response(status_code=403)
        return bridge_headers(Response(status_code=204))
    if paired:
        key=bridge_key()
        if not key or not hmac.compare_digest(req.headers.get('x-swinglens-bridge',''),key):
            return bridge_headers(Response(status_code=403))
    else:
        if origin and origin!=str(req.base_url).rstrip('/') and req.url.path.startswith('/api/'):
            return Response(status_code=403)
        if req.headers.get('sec-fetch-site')=='cross-site' and req.url.path.startswith('/api/'):return Response(status_code=403)
        if req.method=='POST' and (origin!=str(req.base_url).rstrip('/') or req.headers.get('x-swinglens')!='1'):return Response(status_code=403)
    res=await call_next(req)
    if paired:bridge_headers(res)
    embedded=req.url.path in ('/desk','/broker','/notifications') and req.query_params.get('embed')=='1'
    ancestors=(HOSTED_ORIGIN+" 'self'") if embedded else "'none'"
    res.headers.update({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://raw.githubusercontent.com https://api.github.com; img-src 'self' data:; frame-ancestors "+ancestors+"; form-action 'self'; base-uri 'none'"})
    if not embedded:res.headers['X-Frame-Options']='DENY'
    return res

@app.post('/api/control/automatic')
async def update_preferences(req:Request):
    if req.headers.get('origin')!=HOSTED_ORIGIN or not os.getenv('SWING_VERSION'):
        return Response(status_code=403)
    try:
        body=await req.json()
        if not isinstance(body,dict) or set(body)!={'enabled'}:return Response(status_code=400)
        updates.configure(body['enabled'])
        return dict(enabled=updates.active)
    except (ValueError,OSError):return Response(status_code=400)

@app.post('/api/control/check')
async def request_check():
    if os.getenv('SWING_MANAGED_CHECK')!='1':return Response(status_code=409)
    (DATA/'check-update').touch()
    return {'requested':True}

@app.post('/api/control/update')
async def decide_update(req:Request):
    try:
        data=await req.json()
        offer=update_offer()
        if (not offer or not isinstance(data,dict) or data.get("id")!=offer["id"]
                or data.get("version")!=offer["version"] or type(data.get("accept")) is not bool):
            return Response(status_code=409)
        if data["accept"]:
            # The exception applies only to this paired, exact-version decision.
            manual=data.get("marketRestart") is True
            if maintenance_busy(manual):return JSONResponse({"busy":True})
            await updates.prepare(offer)
            if offer!=update_offer() or maintenance_busy(manual):return JSONResponse({"busy":True})
            if updates.sent==offer['id']:return {"ok":True}
        updates.respond(offer,data['accept'])
        return {"ok":True}
    except (ValueError,OSError):
        return Response(status_code=400)

@app.post('/api/control/stop')
async def stop_runner():
    f=getattr(app.state,'stop_runner',None)
    if not f:return JSONResponse({'error':'Stop unavailable'},409)
    asyncio.get_running_loop().call_later(.2,f)
    return {'stopping':True}

@app.get('/')
def home():return FileResponse(ROOT/'web/index.html')
@app.get('/desk')
def old_desk():
    return Response(status_code=303,headers={'Location':'/'})
@app.get('/notifications')
async def notification_page():
    return FileResponse(ROOT/'web/notifications.html')

# Like the broker form, these routes are local-only, outside the hosted bridge.
@app.get('/api/notifications')
async def notification_status():
    return notifications.view()

@app.post('/api/notifications')
async def notification_settings(req:Request):
    try:
        if len(await req.body()) > 8192:
            raise ValueError()
        body=await req.json()
    except (TypeError, ValueError):
        return JSONResponse({'error':'Invalid alert settings.'},400)
    try:
        if isinstance(body,dict) and body.get('op')=='test':
            if req.headers.get('sec-fetch-site')!='same-origin':
                return Response(status_code=403)
            result=await notifications.test_once(body)
            return dict(notifications.view(),testResult=result)
        notifications.configure(body)
        return notifications.view()
    except (ValueError, OSError):
        return JSONResponse({'error':'Check the Simple Webhook URL, notification-only confirmation and local storage.'},400)

# Trading stays on loopback. These routes are never in the hosted bridge.
@app.get('/orders')
async def order_page():
    return FileResponse(ROOT/'web/orders.html')

@app.post('/api/manual-orders')
async def manual_orders(req:Request):
    if req.url.hostname not in ('127.0.0.1','localhost') or req.headers.get('sec-fetch-site')!='same-origin':return Response(status_code=403)
    if tickets.lock.locked():return {'error':'One request is in progress. Check FYERS before retrying.'}
    try:
        q=await req.json()
        async with tickets.lock,transition_lock:
            identity=os.getenv('FYERS_ACCESS_TOKEN','').partition(':')[0]
            if q.get('op')=='status':
                return dict(trading=live_app(identity),connected=bool(identity and MODE in MODES and hub.lens and hub.lens.api and time.time()<hub.expires))
            if str(q.get('op','')).startswith('automate-'):
                if not identity or MODE not in MODES or not hub.lens or not hub.lens.api or time.time()>=hub.expires:
                    return {'error':'Connect FYERS market data first.'}
                if tickets.marker.exists() or tickets.pending and tickets.pending[2]>time.time():
                    return {'error':'Resolve the outstanding direct order first.'}
                return await automate_buy.handle(hub.lens.api,q,options_desk)
            if q.get('op')=='review':
                automate_buy.pending=None
            if not live_app(identity) or MODE not in MODES or not hub.lens or not hub.lens.api or time.time()>=hub.expires:
                return {'error':'Sign in with your active FYERS Trading app ending in -200.'}
            return await tickets.handle(hub.lens.api,q,options_desk)
    except Blocked as e:return {'error':str(e)}
    except Exception:return {'error':'Request not confirmed. Check FYERS before retrying.'}

@app.get('/broker')
async def broker_page():
    return FileResponse(ROOT/'web/broker.html')
@app.get('/api/broker/status')
async def broker_status():
    return {'mode':MODE,'status':hub.status,'fresh_ticks':bool(LIVE and hub.last and time.time()-hub.last<=15)}
broker_lock=asyncio.Lock()
def broker_operation(fn):
    @functools.wraps(fn)
    async def wrapped(*args,**kwargs):
        if broker_lock.locked():return JSONResponse({'error':'Another broker operation is active. Wait briefly.'},409)
        async with broker_lock:return await fn(*args,**kwargs)
    return wrapped
@app.get('/api/broker/saved')
async def broker_saved():
    return {**vault.metadata(),'pendingLogin':bool(auth.pending and auth.clock()<auth.pending["expiry"])}
@app.post('/api/broker/auth/start')
@broker_operation
async def broker_start(req:Request):
    try:
        r=await req.json()
        if r.get('use_saved') is True:
            saved=vault.read()
            if not saved:raise ValueError('No saved FYERS app. Enter your App ID and Secret.')
            mode=r.get('mode',saved['mode'])
            if mode not in ('fyers-smart','fyers-prime'):raise ValueError('Choose Standard or Prime.')
            token=vault.active_token(saved)
            if token:
                try:
                    await asyncio.to_thread(verify_market_token,saved['app_id'],token)
                except ValueError as exc:
                    if transient(exc):raise ValueError('FYERS unavailable. Saved session retained. Retry shortly.')
                    vault.clear_token()
                else:
                    await switch_mode(mode,saved['app_id']+':'+token)
                    if mode!=saved['mode']:vault.save(saved['app_id'],saved['digest'],mode,token)
                    auth.clear()
                    return {'resumed':True,'mode':MODE}
            url=auth.begin_digest(saved['app_id'],saved['digest'],RECOMMENDED,mode)
            auth.pending['remember']=True
        else:
            if r.get('remember') is True and not vault.available:raise ValueError('Windows credential storage is unavailable on this device.')
            url=auth.begin(r['app_id'],r['secret'],r['redirect'],r['mode'])
            auth.pending['remember']=r.get('remember') is True
        return {'login_url':url}
    except (ValueError,KeyError,TypeError) as e:return JSONResponse({'error':str(e) if isinstance(e,ValueError) else 'Invalid FYERS setup'},400)
async def complete_fyers(url):
    remember=bool(auth.pending and auth.pending.get('remember'))
    app_id,digest,code,mode=auth.consume(url)
    token=await asyncio.to_thread(exchange,digest,code)
    await asyncio.to_thread(verify_market_token,app_id,token)
    await switch_mode(mode,app_id+':'+token)
    saved=False;warning=''
    if remember:
        try:vault.save(app_id,digest,mode,token);saved=True
        except ValueError:warning='Connected, but secure storage failed. Re-enter app details next time.'
    return {'state':'authorization and market quote verified; waiting for live ticks','mode':MODE,'saved':saved,'warning':warning}
@app.post('/api/broker/auth/complete')
@broker_operation
async def broker_complete(req:Request):
    try:
        r=await req.json();return await complete_fyers(r['redirect_url'])
    except (ValueError,KeyError,TypeError) as e:return JSONResponse({'error':str(e) if isinstance(e,ValueError) else 'Invalid login response'},400)
@app.get('/fyers-callback')
@broker_operation
async def broker_callback(req:Request):
    try:
        await complete_fyers(str(req.url))
        return HTMLResponse('<!doctype html><title>SwingLens FYERS</title><h2>FYERS authorization accepted</h2><p>Return to your paired SwingLens website. The live feed will start; market data remains private.</p>')
    except (ValueError,KeyError,TypeError):
        return HTMLResponse('<!doctype html><title>SwingLens FYERS</title><h2>Authorization not accepted</h2><p>Return to SwingLens and start a fresh login.</p>',status_code=400)
@app.post('/api/broker/token')
@broker_operation
async def broker_token(req:Request):
    try:
        r=await req.json();app_id=safe_text(r['app_id'],100);token=safe_text(r['access_token'],8192)
        if not APP.fullmatch(app_id) or r['mode'] not in MODES:raise ValueError('Invalid FYERS app or plan.')
        await asyncio.to_thread(verify_market_token,app_id,token)
        await switch_mode(r['mode'],app_id+':'+token)
        return {'state':'access token and market quote verified; waiting for live ticks','mode':MODE}
    except (ValueError,KeyError,TypeError) as e:return JSONResponse({'error':str(e) if isinstance(e,ValueError) else 'Invalid token'},400)
@app.post('/api/broker/disconnect')
@broker_operation
async def broker_disconnect():
    try:
        auth.clear();await switch_mode('replay')
        vault.clear_token()
        return {'mode':MODE}
    except ValueError as e:return JSONResponse({'error':str(e)},409)
@app.post('/api/broker/forget')
@broker_operation
async def broker_forget():
    try:
        auth.clear()
        if MODE in MODES:await switch_mode('replay')
        notifications.configure({'enabled':False})
        vault.forget()
        return {'mode':MODE}
    except ValueError as e:return JSONResponse({'error':str(e)},409)
async def frames(source):
    # One bounded set per browser. Slow readers receive the newest quote per symbol.
    changed=asyncio.Event();dirty=set()
    source.listeners[changed]=dirty
    try:
        deadline=0
        while hub is source and not getattr(app.state,'stopping',False):
            remaining=deadline-time.monotonic()
            if remaining<=0:
                dirty.clear();changed.clear()
                deadline=time.monotonic()+1
                yield json.dumps(source.snapshot(),separators=(',',':'))+'\n'
                continue
            try:await asyncio.wait_for(changed.wait(),remaining)
            except asyncio.TimeoutError:continue
            await asyncio.sleep(.015)
            changed.clear()
            now=time.time()
            ticks=[]
            for symbol in dirty:
                q=source.quotes.get(symbol)
                if q and symbol in source.active and source.quote_view(symbol,q,now).get('fresh'):
                    ticks.append([symbol,q['t'],q['price']])
            dirty.clear()
            if ticks:yield json.dumps({'ticks':ticks},separators=(',',':'))+'\n'
    finally:source.listeners.pop(changed,None)

@app.get('/api/live')
async def live_prices():
    return StreamingResponse(frames(hub),media_type='application/x-ndjson',
                             headers={'Cache-Control':'no-store','X-Accel-Buffering':'no'})

def drawing_path(symbol,interval):
    if not hub.lens or not hub.lens.known(symbol) or interval not in ('1','3','5','10','15','30','60','D','W','M'):
        raise ValueError('Unknown chart')
    return DATA/('draw-'+symbol.encode().hex()+'-'+interval+'.json')

def read_drawing(path):
    return read_preferences(path,{'version':0,'items':[]})

@app.get('/api/drawings')
async def drawings(symbol:str,interval:str):
    try:return read_drawing(drawing_path(symbol,interval))
    except (OSError,ValueError):return JSONResponse({'error':'Chart unavailable'},409)

@app.post('/api/drawings')
async def save_drawings(req:Request,symbol:str,interval:str):
    try:
        raw=await req.body()
        if len(raw)>256000:return JSONResponse({'error':'Drawing limit reached'},413)
        data=json.loads(raw)
        path=drawing_path(symbol,interval)
        previous=read_drawing(path)
        if data['version']!=previous['version']:return JSONResponse(previous,409)
        items=data['items']
        if not isinstance(items,list) or len(items)>200:raise ValueError()
        for item in items:
            if item['type'] not in ('line','ray','level','date','box','fib','measure','pen','note'):raise ValueError()
            if not isinstance(item['color'],str) or len(item['color'])!=7:raise ValueError()
            if not isinstance(item.get('text',''),str) or len(item.get('text',''))>90:raise ValueError()
            if not isinstance(item['points'],list) or not 1<=len(item['points'])<=1500:raise ValueError()
            for d,p in item['points']:
                if not isinstance(d,str) or len(d)>16 or not isinstance(p,(float,int)) or not math.isfinite(p):raise ValueError()
        result={'version':previous['version']+1,'items':items}
        save_preferences(path,result)
        return result
    except (OSError,ValueError,TypeError,KeyError,OverflowError):return JSONResponse({'error':'Cannot save drawings'},400)

@app.get('/api/analysis')
async def analyze_stock(symbol:str):
    lens=hub.lens
    if not lens or symbol not in lens.caps:return {'error':'Select a current member.'}
    return analysis(lens,symbol)

# Only return quarterly growth available before the signal session.
_vali_lock=asyncio.Lock()
_vali_cache=collections.OrderedDict()

def _vali_report(symbol,day):
    import strength as research
    with research.requests.Session() as client:
        client.headers.update({'User-Agent':'Mozilla/5.0','Accept':'*/*'})
        try:
            research.get(client,'https://www.nseindia.in/companies-listing/corporate-integrated-filing')
        except (OSError,ValueError):pass
        report=research.fetch(client,symbol,day,None)
    if not report or not report['quarter']<=report['filed']<day:return {}
    if (datetime.fromisoformat(day)-datetime.fromisoformat(report['quarter'])).days>150:return {}
    return {key:report.get(key) for key in ('quarter','filed','basis','salesYoY','profitYoY','eps')}

@app.get('/api/vali')
async def vali_results(symbol:str='',day:str='',feed:bool=False,since:str='',peak:str='',anchor:str='',cycles:bool=False):
    lens=hub.lens
    if feed:
        result=getattr(lens,'vali_feed',None)
        if not result or not lens.ready or result['asof']!=lens.last or result['generation']!=lens.geetha_generation:return {'waiting':True}
        if since==result['revision']+'|'+str(result['done']):return {'unchanged':True}
        return result
    if not lens or symbol not in lens.caps or not any(row[0]==day for row in lens.hist.get(symbol,())):
        return JSONResponse({'error':'Unknown symbol or session'},400)
    if cycles:
        rows = list(lens.hist[symbol])
        archive = lens.chart_archive.get(symbol, [])
        if archive and rows[0] in archive:
            rows = [r for r in archive if r[0]<rows[0][0]] + rows
        def cached_filing(date):
            return lens.scans.read('vali:'+symbol+':'+date, 'vali-v1')
        result = await asyncio.to_thread(vali.chart_cycles, rows, day, cached_filing)
        return dict(symbol=symbol,day=day,**result)
    if peak:
        return dict(symbol=symbol,day=day,peak=peak,
                    structure=vali.structure(lens.hist[symbol],day,peak,anchor))
    key=(symbol,day)
    cached=_vali_cache.get(key)
    if cached and cached[0]>time.monotonic():return cached[1]
    async with _vali_lock:
        cached=_vali_cache.get(key)
        if cached and cached[0]>time.monotonic():return cached[1]
        # A dated filing can be reused after a runner restart.
        slot='vali:'+symbol+':'+day
        info=await asyncio.to_thread(lens.scans.read,slot,'vali-v1')
        if info:
            result=dict(symbol=symbol,day=day,financial=info)
            _vali_cache[key]=(time.monotonic()+21600,result)
            if len(_vali_cache)>1000:_vali_cache.popitem(last=False)
            return result
        try:
            info=await asyncio.to_thread(_vali_report,symbol,day)
            if info:await asyncio.to_thread(lens.scans.write,slot,'vali-v1',info)
        except Exception:
            return JSONResponse({'error':'NSE filing unavailable'},503)
        finally:
            await asyncio.sleep(.6)
        result=dict(symbol=symbol,day=day,financial=info)
        if not info:result['issue']='No eligible quarterly filing within 150 days'
        elif any(info.get(k) is None for k in ('eps','profitYoY','salesYoY')):
            result['issue']='Missing '+', '.join(k for k in ('eps','profitYoY','salesYoY') if info.get(k) is None)
        _vali_cache[key]=(time.monotonic()+(21600 if info else 600),result)
        if len(_vali_cache)>1000:_vali_cache.popitem(last=False)
        return result

@app.get('/api/catalog')
async def catalog():
    lens=hub.lens
    return {'date':lens.directory_date,'symbols':lens.directory} if lens else {'date':'','symbols':{}}

@app.get('/api/breakout')
async def breakout_results(symbol:str='',markers:bool=False,interval:str='D',strength:bool=False):
    if symbol and interval!='D':
        from period_replay import history
        return await history(hub.lens,symbol,interval,'breakout',markers)
    if symbol:return await breakout.history(hub.lens,symbol,markers)
    state=breakout.snapshot(hub.lens)
    if strength:
        import strength as research
        state=research.snapshot(hub.lens,state)
    journal=getattr(hub.lens,'breakout_live',None)
    return {**state,**journal.view()} if journal else state

@app.get('/api/geetha')
async def geetha_results(symbol:str='',markers:bool=False,interval:str='D'):
    if symbol and interval!='D':
        from period_replay import history
        return await history(hub.lens,symbol,interval,'geetha',markers)
    if symbol:return await geetha.history(hub.lens,symbol,markers)
    return geetha.snapshot(hub.lens)

@app.post('/api/options')
async def options_data(req:Request):
    lens=hub.lens
    if not lens or not lens.api:return {'error':'Connect FYERS to load derivatives'}
    try:
        q=await req.json()
        if q.get('op')=='stream':
            return StreamingResponse(options_desk.frames(lens,q['symbol'],q['root']),
                media_type='application/x-ndjson',headers={'Cache-Control':'no-store','X-Accel-Buffering':'no'})
        result=await options_desk.get(lens,q)
        if hub.lens is lens:return result
        await options_desk.close()
        return {'error':'Runner restarted. Refresh the chain.'}
    except Pause as e:return {'error':str(e)}
    except AttributeError:return {'error':'Check FYERS SDK support for this data request'}
    except Exception:return {'error':'Data unavailable. Check the symbol, expiry and FYERS access.'}

@app.get('/api/chart')
async def daily_chart(symbol:str,interval:str='D',entries:bool=False,before:str=''):
    lens=hub.lens
    if not lens or not lens.known(symbol):return {'bars':[]}
    if not lens.hist.get(symbol) and interval in ('D','W','M') and not entries:
        try:
            async with lens.chart_lock:
                cached=lens.extra_history.get(symbol)
                if not cached or time.monotonic()-cached[0]>120:
                    bars=await lens.history(lens.api,symbol,datetime.now(IST))
                    if not bars:return {'bars':[],'error':'FYERS daily history unavailable'}
                    if len(lens.extra_history)>=40:lens.extra_history.pop(next(iter(lens.extra_history)))
                    lens.extra_history[symbol]=(time.monotonic(),bars)
                source=lens.extra_history[symbol][1]
            return await lens.chart_history(symbol,source,interval,before)
        except Pause as e:return {'bars':[],'error':str(e)}
        except Exception:return {'bars':[],'error':'Could not retrieve daily history'}
    if entries and interval=='D':
        page=await lens.chart_history(symbol,lens.hist.get(symbol,[]),'D')
        page['replay']=await asyncio.to_thread(entry_history,lens,symbol,nse_history.cutoff(datetime.now(IST)),page['bars'])
        return page
    if interval in ('D','W','M'):return await lens.chart_history(symbol,lens.hist.get(symbol,[]),interval,before)
    if interval not in ('1','3','5','10','15','30','60') or not lens.api:return {'bars':[]}
    now=datetime.now(IST)
    try:
        async with lens.chart_lock:
            cached=lens.minute_cache.get(symbol)
            if not cached or time.monotonic()-cached[0]>60:
                data=await lens.request(lens.api.history,{'symbol':lens.ticker(symbol),'resolution':'1','date_format':'1',
                    'range_from':str(now.date()-timedelta(days=12)),'range_to':str(now.date()),'cont_flag':'1'})
                if data.get('s')!='ok':return {'bars':[],'error':'FYERS minute history unavailable'}
                valid={}
                for t,o,h,l,c,v in data.get('candles',[]):
                    if all(math.isfinite(x) for x in (o,h,l,c,v)) and 0<l<=min(o,c)<=max(o,c)<=h and v>=0:
                        valid[t]=[t,o,h,l,c,v]
                if len(lens.minute_cache)>=20:lens.minute_cache.pop(next(iter(lens.minute_cache)))
                cached=(time.monotonic(),[valid[t] for t in sorted(valid)])
                lens.minute_cache[symbol]=cached
            return {'bars':chart_bars(cached[1],interval)[-900:]}
    except Pause as e:return {'bars':[],'error':str(e)}
    except Exception:return {'bars':[],'error':'Could not retrieve minute history'}

@app.post('/api/watch')
async def watch(req:Request):
    try:
        body=await req.json()
        if not hub.lens or not hub.lens.names:return JSONResponse({'error':'Wait for NSE market caps to load.'},409)
        hub.lens.set_watch(body['symbol'],body['add'])
        return {'watch':hub.lens.watch}
    except (TypeError,ValueError,KeyError):return JSONResponse({'error':'Check symbol or watchlist capacity.'},400)
    except OSError:return JSONResponse({'error':'Cannot save watchlist on this PC.'},500)

@app.get('/api/runner')
async def snapshot(req:Request):
    global last_dashboard
    # Browser polling is distinct from the supervisor health probe.
    if req.query_params.get("desk")=="1" or req.headers.get("sec-fetch-mode")=="cors":
        last_dashboard=time.monotonic()
    if req.query_params.get('update')=='1':
        return dict(version=os.getenv('SWING_VERSION','2.0.0'),updateOffer=update_offer(),
                    releaseCheck=release_check(),marketGuard=market_guard(),
                    manualMarketUpdate=True,maintenanceBusy=maintenance_busy(manual=True))
    return hub.snapshot()
app.mount('/ui',StaticFiles(directory=ROOT/'web'))
