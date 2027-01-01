import math
import asyncio,csv,io,os,random,threading,sys,time,json
from datetime import datetime,timedelta
from pathlib import Path
from market_common import IST,SYMBOL

ROOT=Path(__file__).resolve().parent
DATA=Path(os.environ.get('SWING_DATA_DIR',str(ROOT/'data'))).resolve()
def symbols(cfg):
    names=[s.strip().upper() for s in cfg['symbols']]
    if not names or not all(SYMBOL.fullmatch(s) for s in names):raise ValueError('Invalid NSE symbol')
    return list(dict.fromkeys(names))

def kite_map(cfg):
    import urllib.request,gzip
    key=os.environ['KITE_API_KEY'];token=os.environ['KITE_ACCESS_TOKEN']
    req=urllib.request.Request('https://api.kite.trade/instruments/NSE',headers={
        'X-Kite-Version':'3','Authorization':'token '+key+':'+token})
    with urllib.request.urlopen(req,timeout=18) as r:
        body=r.read()
    if body.startswith(b'\x1f\x8b'):body=gzip.decompress(body)
    mapping={r['tradingsymbol']:int(r['instrument_token']) for r in csv.DictReader(io.StringIO(body.decode('utf-8-sig')))
             if r['exchange']=='NSE' and r['instrument_type']=='EQ' and SYMBOL.fullmatch(r['tradingsymbol'])}
    names=symbols(cfg)
    if not 1<=len(names)<=3000 or set(names)-mapping.keys():raise ValueError('NSE symbol list does not match daily master')
    p=DATA/'instruments.csv'
    p.write_text(''.join(f'{mapping[s]},{s}\n' for s in names))
    return str(p)

async def send(proc,lines):
    proc.stdin.write(('\n'.join(lines)+'\n').encode())
    await proc.stdin.drain()

async def demo(proc):
    # Synthetic time advances by 1 minute per second after initial warmup.
    rand=random.Random(36)
    names=['SIM'+str(i+1).zfill(2) for i in range(24)]
    p=[100+17*i for i in range(len(names))]
    day=datetime(2025,1,6,9,15,tzinfo=IST)
    first=True
    while True:
        volumes=[0]*len(p)
        for minute in range(375):
            lines=[]
            t=int(day.timestamp())+60*minute
            for j in range(4):
                for i,s in enumerate(names):
                    jump=minute%47==(i*7+3)%47
                    p[i]*=1+rand.uniform(-.003,.003)+(.009 if jump else 0)
                    volumes[i]+=rand.randint(10,140)*(4 if jump else 1)
                    lines.append(f'{s},{t+15*j},{p[i]:.2f},{volumes[i]}')
            lines.append(f'FLUSH,{t+60}')
            await send(proc,lines)
            if not first or minute>=124:await asyncio.sleep(1)
            elif minute%10==0:await asyncio.sleep(.01)
        first=False
        day+=timedelta(days=3 if day.weekday()==4 else 1)

async def replay_file(proc,cfg):
    last=0
    speed=max(1,float(cfg.get('speed',60)))
    with (DATA/'ticks.csv').open(encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            t=int(r['epoch']);s=r['symbol'].strip().upper()
            if not SYMBOL.fullmatch(s) or t<last:raise ValueError('Sort ticks by epoch')
            if last and t!=last:await asyncio.sleep(min((t-last)/speed,2))
            await send(proc,[f"{s},{t},{float(r['price'])},{int(r['volume'])}"])
            last=t
    await send(proc,[f'FLUSH,{last}'])

def fyers_child(names,pipe=None):
    # Official SDK writes diagnostics to stdout. Reserve a separate pipe handle for ticks.
    direct=pipe is None
    if direct:pipe=os.fdopen(os.dup(1),'w',buffering=1)
    os.dup2(os.open(os.devnull,os.O_WRONLY),1)
    from fyers_apiv3.FyersWebsocket import data_ws
    ids={'NSE:'+s+'-'+(series or 'EQ'):s for s,_,series in (key.partition('~') for key in names)}
    unsubscribed=threading.Event()
    def update(m):
        if isinstance(m,dict) and m.get('type')=='unsub' and str(m.get('code'))=='200':
            unsubscribed.set();return
        if not isinstance(m,dict) or m.get('symbol') not in ids:return
        try:
            ts=int(m['last_traded_time']);v=int(m['vol_traded_today']);p=float(m['ltp'])
            if ts>10**12:ts//=1000
            try:
                prices=[float(m[k]) for k in ('open_price','high_price','low_price')]
                if all(math.isfinite(x) and x>0 for x in prices):
                    pipe.write('DAY,'+ids[m['symbol']]+','+str(ts)+','+','.join(map(str,prices))+','+str(p)+','+str(v)+'\n')
            except (KeyError,ValueError,TypeError):pass
            pipe.write(f"{ids[m['symbol']]},{ts},{p},{v}\n")
        except (ValueError,TypeError,KeyError):return
    def connect():
        pipe.write('CONNECTED\n')
        client.subscribe(symbols=list(ids),data_type='SymbolUpdate')
        client.keep_running()
    def reset(*args):pipe.write('RESET\n')
    client=data_ws.FyersDataSocket(access_token=os.environ['FYERS_ACCESS_TOKEN'],log_path=str(DATA),
        litemode=False,write_to_file=False,reconnect=True,on_connect=connect,
        on_message=update,on_error=reset,on_close=reset)
    def control():
        for line in sys.stdin:
            if line.strip()=='STOP':
                try:
                    client.unsubscribe(symbols=list(ids),data_type='SymbolUpdate')
                    unsubscribed.wait(4)
                except Exception:pass
                # Exit only this isolated socket process after acknowledgement or timeout.
                os._exit(0)
    if direct:threading.Thread(target=control,daemon=True).start()
    client.connect()
    threading.Event().wait()

def _fresh_trade(line, subscribed, now):
    # Only real, recently traded NSE quotes prove feed liveness.
    try:
        s,ts,price,vol=line.decode("ascii").strip().split(",")
        p=float(price)
        return (s in subscribed and -2 <= now-int(ts) <= 60
                and math.isfinite(p) and p>0 and int(vol)>=0)
    except (ValueError,OverflowError):
        return False

def _retry_idle(elapsed, clock):
    return elapsed>=60 and clock.weekday()<5 and 555<=clock.hour*60+clock.minute<930

async def fyers(proc,cfg,selection=None,on_state=None,limit=100,on_day=None,link=None,on_frame=None):
    # One child and one active subscription set at a time. A rotation closes the prior
    # connection before starting another; no simultaneous subscriptions to exceed cap.
    backoff=3
    while True:
        wire=list(dict.fromkeys(selection() if selection else symbols(cfg)))
        names=[s.partition('~')[0] for s in wire]
        if not names:
            if on_state:on_state([], "Waiting for FYERS shortlist")
            await asyncio.sleep(2);continue
        if len(names)>limit:raise ValueError("FYERS plan symbol limit exceeded")
        path=DATA/'fyers-subscriptions.json'
        tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(wire));tmp.replace(path)
        if on_state:on_state(names,"FYERS connecting; waiting for trades")
        if link:
            task=asyncio.create_task(asyncio.to_thread(link.attach,ROOT/'feeds.py',DATA,wire))
            try:resumed=await asyncio.shield(task)
            except asyncio.CancelledError:
                await task
                await asyncio.to_thread(link.close)
                raise
            if resumed and on_state:on_state(names,'FYERS stream retained · waiting for fresh trades')
        else:child=await asyncio.create_subprocess_exec(sys.executable,str(ROOT/'feeds.py'),'--list',str(path),
            stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL,cwd=DATA)
        last=time.monotonic();rotation=False;receiving=False
        subscribed=set(names);previous={}
        wire_set=set(wire);next_check=last+.5
        try:
            while True:
                # The subscription set changes rarely. Avoid rebuilding thousands
                # of FYERS tickers on every quote, day update and minute bar.
                if selection and time.monotonic()>=next_check:
                    next_check=time.monotonic()+.5
                    if set(selection())!=wire_set:
                        rotation=True;break
                # RESET frames and duplicate quotes must not indefinitely postpone a restart.
                if _retry_idle(time.monotonic()-last,datetime.now(IST)):
                    if on_state:on_state(names,"FYERS reconnecting after 60s without fresh trades")
                    break
                try:line=await link.readline() if link else await asyncio.wait_for(child.stdout.readline(),timeout=3)
                except asyncio.TimeoutError:
                    continue
                if not line:break
                if line==b'IDLE\n':continue
                if link and line==b'GAP\n':
                    link.gaps+=1
                    receiving=False
                    if on_state:on_state(names,'FYERS buffer gap · waiting for fresh trades')
                    continue
                if link and line.startswith((b'Q,',b'B,')):
                    if line.startswith(b'Q,'):
                        _,symbol,t,p,v,_=line.strip().split(b',')
                        tick=b','.join((symbol,t,p,v))
                        if _fresh_trade(tick,subscribed,time.time()) and previous.get(symbol)!=tick:
                            previous[symbol]=tick
                            last=time.monotonic()
                            backoff=3
                            if not receiving and on_state:on_state(names,'FYERS receiving ticks')
                            receiving=True
                    on_frame(line.decode('ascii').strip())
                    continue
                if line.startswith(b'DAY,'):
                    if on_day:
                        _,symbol,t,o,h,l,c,v=line.decode().strip().split(',')
                        if symbol in subscribed and 0<=time.time()-int(t)<=60:
                            on_day(symbol,int(t),float(o),float(h),float(l),float(c),int(v))
                    continue
                if line.strip() in (b'RESET',b'CONNECTED'):
                    receiving=False
                    if on_state:
                        on_state(names,"FYERS socket open · waiting for first trade" if line.strip()==b'CONNECTED' else "FYERS connection interrupted · reconnecting")
                    line=b'RESET\n'
                elif _fresh_trade(line,subscribed,time.time()):
                    symbol=line.split(b',',1)[0]
                    if previous.get(symbol)!=line:
                        previous[symbol]=line
                        last=time.monotonic()
                        backoff=3
                        if not receiving and on_state:on_state(names,"FYERS receiving ticks")
                        receiving=True
                if not link:
                    proc.stdin.write(line);await proc.stdin.drain()
        finally:
            if link:await asyncio.to_thread(link.close)
            elif child.returncode is None:
                try:
                    child.stdin.write(b'STOP\n');await child.stdin.drain()
                    await asyncio.wait_for(child.wait(),timeout=6)
                except (OSError,asyncio.TimeoutError):
                    if child.returncode is None:child.kill()
            if not link:await child.wait()
            if on_state:on_state([], "FYERS rotating shortlist" if rotation else "FYERS reconnecting")
            if not link:await send(proc,['RESET'])
        await asyncio.sleep(3 if rotation else backoff)
        if not rotation:backoff=min(60,backoff*2)

if __name__=='__main__':
    if sys.argv[1:]==['--relay']:
        from stream_bridge import run
        run(fyers_child,engine=True)
    elif len(sys.argv)==3 and sys.argv[1]=='--list':
        fyers_child(json.loads(Path(sys.argv[2]).read_text()))
    else:
        fyers_child(sys.argv[1:])
