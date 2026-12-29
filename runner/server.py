import asyncio,contextlib,functools,json,os,time,sys,csv,math,io,collections,subprocess,hmac,secrets,importlib.util
from pathlib import Path
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
from fastapi import FastAPI,Request
from fastapi.responses import HTMLResponse,Response,JSONResponse,StreamingResponse,FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from feeds import ROOT,DATA,kite_map,demo,replay_file,fyers,symbols
from strategies import IST,evaluate,eps_for,earnings,plan,summary,backtest,date,SYMBOL,contiguous
from storage import Database
from smart_universe import Universe
from broker_auth import AuthFlow,exchange,verify_market_token,RECOMMENDED,LOOPBACK,MODES,APP,safe_text
from broker_vault import Vault

DATA.mkdir(exist_ok=True)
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

class Hub:
    def __init__(self):
        self.bars=collections.defaultdict(lambda:collections.deque(maxlen=400))
        self.quotes={};self.alerts=collections.deque(maxlen=120);self.reports={}
        self.pending=[];self.signals={};self.last=0;self.count=0;self.late=False
        self.status='Starting Java';self.error='';self.redis=None;self.proc=None;self.db=None
        self.tests=[];self.scanned=0;self.eps_stamp=None;self.eps_status='No EPS file'
        self.testing=asyncio.Lock()
        self.universe=Universe(CFG,MODE=="fyers-prime") if SMART else None
        self.active=set();self.connected=False
    def apply(self,line):
        f=line.split(',')
        if f[0]=='S':
            self.status=f[1];return
        if f[0]=='Q':
            _,s,t,p,v,op=f
            self.quotes[s]={'s':s,'t':int(t),'price':float(p),'volume':int(v),'change':100*(float(p)/float(op)-1)}
            self.last=time.time();self.count+=1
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
        if m!=5:return
        if LIVE:self.signals.pop(s,None)
        if b['partial']:return
        recent=[x for x in history if not x['partial']][-21:]
        if LIVE:
            q=self.quotes.get(s,{})
            # Bars may arrive ahead of the subsequent quote message; use the previous
            # observed exchange timestamp and reject stale/retired instruments.
            if MODE.startswith('fyers') and s not in self.active:return
            if self.status.lower().find('disconnect')>=0 or self.status.lower().find('reconnect')>=0:return
            if not 0<=time.time()-(b['t']+300)<=90 or q.get('t',0)<b['t']+240:return
            if SMART and self.universe.joined.get(s,0)>b['t']:return
            if SMART:
                recent=[x for x in recent if x['t']>=self.universe.joined.get(s,0)]
                if len(recent)<21 or not contiguous(recent):return
        eps=eps_for(self.reports,s,b['t']) if MODE!='replay' else None
        rules,rv=evaluate(recent,eps,THRESHOLD)
        self.scanned+=1
        self.signals[s]=dict(rv=rv,rules=rules,eps=eps,candle=b['t'])
        if rules:
            alert=dict(s=s,m=m,t=b['t'],rules=rules,rv=rv,eps=eps,**plan(b['c']))
            self.alerts.appendleft(alert);self.pending.append(('alert',alert))
    def reload(self):
        p=DATA/'earnings.csv'
        stamp=p.stat().st_mtime_ns if p.exists() else 0
        if stamp!=self.eps_stamp:
            try:
                self.reports=earnings(p)
                self.eps_status=str(sum(map(len,self.reports.values())))+' dated EPS pairs'
                self.eps_stamp=stamp
            except Exception:self.reports={};self.eps_status='Invalid earnings.csv'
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
        return dict(version=os.environ.get("SWING_VERSION","2.0.0"),embedded_desk=True,broker_ui=True,mode=MODE,status=self.status,error=self.error,eps=self.eps_status,scanned=self.scanned,
            db='PostgreSQL' if self.db and self.db.pg else 'SQLite',bus='Redis' if self.redis else 'Local pipe',
            quotes=[self.quote_view(s,x,now) for s,x in self.quotes.items()],
            universe=self.universe.info() if self.universe else None,
            alerts=list(self.alerts),batches=self.count,now=int(time.time()),last=self.last)
hub=Hub()

async def feed_loop():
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
                    selection=(lambda:hub.universe.selected) if SMART else None,
                    on_state=hub.feed_state,limit=5000 if MODE=='fyers-prime' else 100))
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
        hub.reload()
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
    hub.reload()
    hub.db=await dbcall(Database,MODE)
    tasks=[]
    if SMART:tasks.append(asyncio.create_task(guard('Universe',hub.universe.run(lambda:hub.reports))))
    if os.getenv('REDIS_URL'):
        import redis.asyncio as redis
        hub.redis=redis.from_url(os.environ['REDIS_URL'],decode_responses=True)
        await hub.redis.ping()
        hub.channel='swing:'+MODE+':'+os.urandom(8).hex()
        tasks.append(asyncio.create_task(guard('Redis',redis_loop())))
    tasks.extend([asyncio.create_task(guard('Feed',feed_loop())),asyncio.create_task(guard('Database',persist()))])
async def stop_services():
    global tasks
    for task in tasks:task.cancel()
    await asyncio.gather(*tasks,return_exceptions=True)
    tasks=[]
    if hub.redis:
        await hub.redis.delete(hub.channel)
        await hub.redis.aclose();hub.redis=None
    if hub.db:
        await dbcall(hub.db.save,hub.pending)
        await dbcall(hub.db.close);hub.db=None
async def switch_mode(mode,token=None):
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
                MODE=mode;LIVE=mode!='replay';SMART=mode in ('fyers-smart','fyers-prime')
                hub=Hub();await start_services()
            except Exception:
                await stop_services()
                MODE=old_mode;LIVE=MODE not in ('replay','csv');SMART=MODE in ('fyers-smart','fyers-prime')
                if old_token:os.environ['FYERS_ACCESS_TOKEN']=old_token
                else:os.environ.pop('FYERS_ACCESS_TOKEN',None)
                hub=Hub();await start_services()
                raise ValueError('Feed switch failed. Previous feed restored.') from None
@contextlib.asynccontextmanager
async def life(app):
    await start_services()
    try:yield
    finally:
        auth.clear()
        await stop_services()
        os.environ.pop('FYERS_ACCESS_TOKEN',None)

app=FastAPI(lifespan=life,docs_url=None,redoc_url=None,openapi_url=None)
app.add_middleware(TrustedHostMiddleware,allowed_hosts=['localhost','127.0.0.1'])
HOSTED_ORIGIN="https://swinglens-two.vercel.app"
BRIDGE_PATHS={'/api/runner','/api/universe','/api/alerts','/api/trades.csv',
              '/api/research/recorded','/api/research/daily','/api/control/stop'}
def bridge_path(path):
    return path in BRIDGE_PATHS or path.startswith('/api/bars/')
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
    embedded=req.url.path in ('/desk','/broker') and req.query_params.get('embed')=='1'
    ancestors=HOSTED_ORIGIN if embedded else "'none'"
    res.headers.update({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://raw.githubusercontent.com https://api.github.com; img-src 'self' data:; frame-ancestors "+ancestors+"; form-action 'self'; base-uri 'none'"})
    if not embedded:res.headers['X-Frame-Options']='DENY'
    return res

@app.post('/api/control/stop')
async def stop_runner():
    f=getattr(app.state,'stop_runner',None)
    if not f:return JSONResponse({'error':'Stop unavailable'},409)
    asyncio.get_running_loop().call_later(.2,f)
    return {'stopping':True}

@app.get('/')
def home():return FileResponse(ROOT/'web/index.html')
@app.get('/desk')
def desk(request:Request):
    markup=(ROOT.parent/'app/screen.html').read_text(encoding='utf8')
    markup=markup.replace('<button id="broker">Connect FYERS</button>','<button id="broker" hidden>Broker</button><a style="color:white" href="/">Private runner</a>')
    markup=markup.replace('</html>','<script src="/ui/bridge.js?v=3.2"></script></html>')
    if request.query_params.get("embed")=="1":markup=markup.replace("<html ",'<html data-embedded="true" ',1)
    markup=markup.replace('Use an EODHD token','The local desk accepts CSV only. Use the hosted edition with an EODHD token')
    markup=markup.replace('<option value="feed">Live feed</option>','<option value="feed" disabled>Hosted feed only</option>')
    return HTMLResponse(markup)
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
    return vault.metadata()
@app.post('/api/broker/auth/start')
@broker_operation
async def broker_start(req:Request):
    try:
        r=await req.json()
        if r.get('use_saved') is True:
            saved=vault.read()
            if not saved:raise ValueError('No saved FYERS app. Enter your App ID and Secret.')
            token=vault.active_token(saved)
            if token:
                try:
                    await asyncio.to_thread(verify_market_token,saved['app_id'],token)
                except ValueError:
                    vault.clear_token()
                else:
                    await switch_mode(saved['mode'],saved['app_id']+':'+token)
                    auth.clear()
                    return {'resumed':True,'mode':MODE}
            url=auth.begin_digest(saved['app_id'],saved['digest'],RECOMMENDED,saved['mode'])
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
        vault.forget()
        return {'mode':MODE}
    except ValueError as e:return JSONResponse({'error':str(e)},409)
@app.get('/api/runner')
async def snapshot():
    return hub.snapshot()
@app.get('/api/universe')
async def universe():
    if not hub.universe:return {'enabled':False,'rows':[]}
    return {**hub.universe.info(),'rows':hub.universe.ranked}
@app.get('/api/bars/{symbol}/{minutes}')
async def bars(symbol:str,minutes:int):
    return list(hub.bars.get((symbol,minutes),()))
@app.get('/api/alerts')
async def alerts():return list(hub.alerts)
@app.post('/api/earnings')
async def no_external_keys():return {'state':'offline'}
@app.get('/api/sectors')
@app.get('/api/smallcaps')
async def fallback():return {}
@app.get('/api/live')
async def live(req:Request):
    async def stream():
        while not await req.is_disconnected():
            yield 'data:'+json.dumps(hub.snapshot(),separators=(',',':'))+'\n\n'
            await asyncio.sleep(1)
    return StreamingResponse(stream(),media_type='text/event-stream')

def daily():
    data=collections.defaultdict(dict)
    with (DATA/'daily.csv').open(encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            r={k.lower().strip():v for k,v in row.items()}
            s=r['symbol'].strip().upper()
            t=int(datetime.strptime(r['date'],'%Y-%m-%d').replace(tzinfo=IST).timestamp())
            o,h,l,c,v=[float(r[k]) for k in ('open','high','low','close','volume')]
            if not SYMBOL.fullmatch(s) or not (0<l<=min(o,c)<=max(o,c)<=h and v>0 and math.isfinite(h+v)) or t in data[s]:raise ValueError()
            data[s][t]=dict(t=t,o=o,h=h,l=l,c=c,v=v)
    return {s:[a[t] for t in sorted(a)] for s,a in data.items()}

@app.post('/api/research/{kind}')
async def research(kind:str):
    if kind not in ('daily','recorded'):return JSONResponse({'error':'Unknown source'},400)
    async with transition_lock,hub.testing:
        try:
            if kind=='daily':data=await asyncio.to_thread(daily)
            else:data=await dbcall(hub.db.history)
            trades=await asyncio.to_thread(backtest,data,{} if kind=='recorded' and MODE=='replay' else hub.reports,THRESHOLD,require_contiguous=SMART and kind=='recorded')
            hub.tests=trades
            return {'summary':summary(trades),'n':len(trades),'symbols':len(data)}
        except (KeyError,ValueError,FileNotFoundError,TypeError):
            return JSONResponse({'error':'Check data/daily.csv using the sample header. Use unique dates and valid OHLCV.'},400)
@app.get('/api/trades.csv')
async def export():
    f=io.StringIO()
    if hub.tests:
        w=csv.DictWriter(f,fieldnames=list(hub.tests[0]))
        w.writeheader()
        for t in hub.tests:
            w.writerow({**t,**{k:datetime.fromtimestamp(t[k],IST).isoformat() for k in ('signal','start','end')}})
    return Response(f.getvalue(),media_type='text/csv',headers={'Content-Disposition':'attachment; filename=SwingLens-trades.csv'})

@app.post('/api/pairs')
async def import_pairs(request:Request):
    path=DATA/'earnings.csv'
    try:
        incoming=await request.json()
        if not isinstance(incoming,list) or not 1<=len(incoming)<=20000:raise ValueError()
        records={}
        if path.exists():
            with path.open(encoding='utf-8-sig',newline='') as f:
                reader=csv.DictReader(f)
                if reader.fieldnames!=['Symbol','Reported','Estimate','Actual']:
                    return JSONResponse({'error':'Existing file has other columns. Import manually.'},409)
                for r in reader:records[r['Symbol'],r['Reported']]=(r['Estimate'],r['Actual'])
        for r in incoming:
            s,d=r['symbol'],r['reported']
            if not SYMBOL.fullmatch(s) or datetime.strptime(d,'%Y-%m-%d').date()>datetime.now(IST).date():raise ValueError()
            e,a=float(r['estimate']),float(r['actual'])
            if not (math.isfinite(a) and math.isfinite(e) and e>0):raise ValueError()
            if (s,d) in records and tuple(map(float,records[s,d]))!=(e,a):
                return JSONResponse({'error':'Existing EPS differs. Review earnings.csv.'},409)
            records[s,d]=e,a
        tmp=path.with_suffix('.tmp')
        with tmp.open('w',newline='') as f:
            w=csv.writer(f);w.writerow(['Symbol','Reported','Estimate','Actual'])
            for k,v in sorted(records.items()):w.writerow([*k,*v])
        tmp.replace(path)
        hub.reload()
        return {'count':len(incoming)}
    except (TypeError,ValueError,KeyError,OSError):
        return JSONResponse({'error':'Invalid EPS data or file unavailable'},400)

app.mount('/ui',StaticFiles(directory=ROOT/'web'))
app.mount('/',StaticFiles(directory=PUBLIC))
