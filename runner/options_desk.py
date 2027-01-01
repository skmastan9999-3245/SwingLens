"""Read-only derivatives data. No trading or account APIs."""
import asyncio, csv, io, json, math, os, re, sys, time, urllib.request
from datetime import datetime, timedelta
from contextlib import nullcontext
from market_common import IST

INDEX = {'NIFTY':'NSE:NIFTY50-INDEX','BANKNIFTY':'NSE:NIFTYBANK-INDEX','SENSEX':'BSE:SENSEX-INDEX'}
MCX = ('NATURALGAS','CRUDEOIL')
OPTION = re.compile(r'(NSE|BSE|MCX):[A-Z0-9&_.-]{1,48}(CE|PE)')
masters = {}
tick_sizes = {}

def num(v):
    try:
        n=float(v)
        if math.isfinite(n):return n
    except (ValueError,TypeError):pass

def master(segment):
    now=time.time()
    if segment in masters and masters[segment][0]>now:return masters[segment][1]
    result={}
    try:
        with urllib.request.urlopen('https://public.fyers.in/sym_details/'+segment+'.csv',timeout=8) as f:
            for r in csv.reader(io.TextIOWrapper(f,encoding='utf-8-sig')):
                if len(r)>9 and num(r[8]) and num(r[3]):
                    if num(r[4]) and float(r[4])>0:tick_sizes[r[9]]=r[4]
                    result[r[9]]=(int(float(r[8])),int(float(r[3])))
    except (OSError,ValueError,csv.Error):pass
    masters[segment]=(now+(3600 if result else 180),result)
    return result

def resolve(name,contracts,now):
    if name in INDEX:return INDEX[name]
    if name in MCX:
        futures=sorted((exp,s) for s,(exp,_) in contracts.items()
                       if re.fullmatch('MCX:'+name+'[0-9]{2}[A-Z]{3}FUT',s) and exp>=now)
        if not futures:raise ValueError('MCX futures master unavailable')
        return futures[0][1]
    if not re.fullmatch('[A-Z0-9][A-Z0-9&.-]{0,24}',name):raise ValueError('Invalid stock')
    return 'NSE:'+name+'-EQ'

def normalize(data,contracts):
    rows=[]
    spot=None
    for item in data.get('optionsChain',[]):
        if not item.get('option_type'):
            spot=num(item.get('ltp'))
            continue
        s=item.get('symbol','')
        if not OPTION.fullmatch(s) or item['option_type'] not in ('CE','PE') or not num(item.get('strike_price')):continue
        row={k:num(item.get(k)) for k in ('ltp','ltpch','oi','oich','volume','ask','bid','strike_price')}
        for k in ('delta','gamma','theta','vega','iv'):row[k]=num((item.get('greeks') or {}).get(k))
        row.update(s=s,side=item['option_type'],lot=contracts.get(s,(0,None))[1])
        rows.append(row)
    expiries=[dict(date=str(e['date']),id=str(e['expiry'])) for e in data.get('expiryData',[])]
    if not rows or not spot or not expiries:raise ValueError('No chain')
    return dict(rows=rows,spot=spot,expiries=expiries,call=num(data.get('callOi')),put=num(data.get('putOi')),at=int(time.time()))

def parse_tick(m,received):
    s=m['symbol']
    p=num(m.get('ltp'))
    if not p or p<=0:return
    t=num(m.get('last_traded_time'))
    if s.endswith('-INDEX'):
        t=num(m.get('exch_feed_time')) or t
        if not t or t<0:return [s,int(received),p,True]
    if not t or t<0:return
    t=int(t/1000 if t>1e12 else t)
    if t<=received+2:return [s,t,p,False]

def socket_child():
    # Keep the SDK global connection and console output isolated from the equity worker.
    out=os.fdopen(os.dup(1),'w',buffering=1)
    os.dup2(os.open(os.devnull,os.O_WRONLY),1)
    from fyers_apiv3.FyersWebsocket import data_ws
    import threading
    symbols=json.loads(sys.stdin.readline())
    def update(m):
        if not isinstance(m,dict) or m.get('symbol') not in symbols:return
        tick=parse_tick(m,time.time())
        if tick:out.write(json.dumps(tick)+'\n')
    def ready():
        ws.subscribe(symbols=symbols,data_type='SymbolUpdate')
        ws.keep_running()
    def shutdown():
        sys.stdin.read()
        os._exit(0)
    threading.Thread(target=shutdown,daemon=True).start()
    ws=data_ws.FyersDataSocket(access_token=os.environ['FYERS_ACCESS_TOKEN'],litemode=False,
        write_to_file=False,reconnect=True,on_connect=ready,on_message=update)
    ws.connect()
    threading.Event().wait()

class Desk:
    def __init__(self):
        self.lock=asyncio.Lock()
        self.expiries=[]
        self.expiry_day=None
        self.expiry_count=0
        self.replay_symbols={}
        self.master_tasks={}
        self.listeners=set()
        self.inflight={}
        self.generation=0
        self.forming={}
        self.cache={}
        self.candles={}
        self.ticks={}
        self.worker=None
        self.symbols=[]
        self.until=0

    async def close(self):
        self.generation+=1
        self.inflight.clear()
        if self.worker:
            self.worker.cancel()
            await asyncio.gather(self.worker,return_exceptions=True)
        self.worker=None
        self.expiries.clear()
        self.expiry_day=None
        self.replay_symbols.clear()
        self.ticks.clear()
        self.forming.clear()
        for event in self.listeners:event.set()
        self.cache.clear()
        self.candles.clear()
        self.symbols=[]

    def update(self,s,t,p,received=False):
        if s not in self.symbols or t<self.ticks.get(s,[0])[0]:return
        self.ticks[s]=[t,p,received]
        start=t-t%300
        bar=self.forming.get(s)
        if not bar or bar[0]!=start:self.forming[s]=[start,p,p,p,p]
        else:bar[2:]=[max(bar[2],p),min(bar[3],p),p]
        for event in self.listeners:event.set()

    async def frames(self,lens,symbol,root):
        changed=asyncio.Event()
        self.listeners.add(changed)
        previous_lots=None
        try:
            while symbol in self.symbols:
                changed.clear()
                data=await self.get(lens,dict(op='ticks',symbol=symbol))
                data['forming']={s:self.forming[s] for s in (symbol,root) if s in self.forming and s in data['ticks']}
                # Metadata may arrive after the chain. Send it on change, not on every tick.
                segment='MCX_COM' if root.startswith('MCX:') else 'BSE_FO' if root.startswith('BSE:') else 'NSE_FO'
                master_rows=masters.get(segment,(0,{}))[1]
                if master_rows is not previous_lots:
                    previous_lots=master_rows
                    data['lots']={s:master_rows[s][1] for s in self.symbols if s in master_rows}
                yield json.dumps(data,separators=(',',':'))+'\n'
                # Coalesce tick bursts while keeping a heartbeat during idle periods.
                await asyncio.sleep(.025)
                try:await asyncio.wait_for(changed.wait(),1.5)
                except asyncio.TimeoutError:pass
        finally:self.listeners.discard(changed)

    async def stream(self,symbols):
        retry=1
        while time.monotonic()<self.until:
            child=None
            try:
                child=await asyncio.create_subprocess_exec(sys.executable,os.path.abspath(__file__),
                    stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL)
                child.stdin.write((json.dumps(symbols)+'\n').encode())
                await child.stdin.drain()
                while time.monotonic()<self.until:
                    try:line=await asyncio.wait_for(child.stdout.readline(),5)
                    except asyncio.TimeoutError:continue
                    if not line:break
                    self.update(*json.loads(line))
                    retry=1
            except (OSError,ValueError):pass
            finally:
                if child and child.returncode is None:
                    try:child.kill()
                    except ProcessLookupError:pass
                    await child.wait()
            await asyncio.sleep(retry)
            retry=min(10,retry*2)

    async def gamma_history(self,lens,q):
        """Read only expired NIFTY sessions. Keep requests on the shared FYERS budget."""
        today=datetime.now(IST).date()
        root=INDEX['NIFTY']
        api=getattr(lens,'replay_api',None) or lens.api
        async def fetch(fn,**params):
            result=await lens.request(fn,dict(symbol=root,**params),replay=True)
            if result.get('s')=='no_data':return {}
            if result.get('s')!='ok':raise ValueError('History unavailable')
            return result
        if q['op']=='gamma-dates':
            count=max(1,min(72,int(q.get('count',1))))
            if self.expiry_day==today and self.expiries and count<=self.expiry_count:
                return dict(dates=self.expiries[:count])
            dates=set()
            end=today-timedelta(days=1)
            for _ in range(2):
                start=end-timedelta(days=364)
                result=await fetch(api.expiry_dates,date_format='1',range_from=str(start),range_to=str(end))
                items=result.get('data',{}).get('expiry_dates',{}).get('options',[])
                dates.update(d for d in items if str(start)<=d<=str(end))
                if len(dates)>=count:break
                end=start-timedelta(days=1)
            self.expiries=sorted(dates,reverse=True)[:72]
            self.expiry_day=today
            self.expiry_count=count
            return dict(dates=self.expiries[:count])
        date=q.get('date')
        if date not in self.expiries or date>=str(today):raise ValueError()
        start=int(datetime.strptime(date,'%Y-%m-%d').replace(hour=9,minute=15,tzinfo=IST).timestamp())
        params=dict(resolution='1',date_format='1',range_from=date,range_to=date)
        def clean(result,option=False):
            columns=result.get('columns') or []
            # Without OI the documented Greek layout is IV, delta, gamma, theta, vega.
            col=columns.index('gamma') if 'gamma' in columns else None if columns else 8
            out={}
            for b in result.get('candles',[]):
                if len(b)<6:continue
                t,o,h,l,c,v=map(num,b[:6])
                if None in (t,o,h,l,c,v) or t%60 or not start<=t<start+375*60:continue
                if not 0<l<=min(o,c)<=max(o,c)<=h or v<0:continue
                gamma=num(b[col]) if option and col is not None and col<len(b) else None
                out[t]=[int(t),o,h,l,c,v,gamma]
            return [out[t] for t in sorted(out)]
        if q['op']=='gamma-session':
            under=clean(await fetch(api.history,**params))
            if not under or under[0][0]!=start:return dict(under=[],legs=[])
            listing=await fetch(api.history_underlying_symbols,expiry_date=date)
            symbols=listing.get('data',{}).get('contracts',{}).get('options',[])
            legs=[]
            for symbol in set(symbols):
                match=re.fullmatch(r'NSE:NIFTY\d{2}(?:[A-Z]{3}|[1-9OND]\d{2})(\d+)(CE|PE)',symbol)
                # Some dates list only distant long-dated strikes.
                if match and abs(int(match[1])/under[0][1]-1)<=.01:
                    legs.append(dict(s=symbol,strike=int(match[1]),side=match[2]))
            legs.sort(key=lambda x:(abs(x['strike']-under[0][1]),x['strike'],x['s']))
            chosen=[r for side in ('CE','PE') for r in [x for x in legs if x['side']==side][:3]]
            self.replay_symbols[date]={r['s'] for r in chosen}
            return dict(under=under,legs=chosen)
        symbol=q.get('symbol')
        if q['op']!='gamma-leg' or symbol not in self.replay_symbols.get(date,set()):raise ValueError()
        result=await lens.request(api.fno_historical_data,dict(symbol=symbol,include_greeks='1',**params),replay=True,expired=True)
        if result.get('s') not in ('ok','no_data') or result.get('symbol',symbol)!=symbol:raise ValueError()
        return dict(bars=clean(result,True))

    async def get(self,lens,q):
        op=q.get('op')
        if op in ('gamma-dates','gamma-session','gamma-leg'):
            return await self.gamma_history(lens,q)
        if op=='ticks':
            if lens.limit<=100 or len(lens.selected)+len(self.symbols)>lens.limit:
                self.until=0
                return {'ticks':{},'now':int(time.time())}
            if q.get('symbol') not in self.symbols:return {'ticks':{},'now':int(time.time())}
            self.until=time.monotonic()+45
            if not self.worker or self.worker.done():self.worker=asyncio.create_task(self.stream(self.symbols))
            return dict(ticks=dict(self.ticks),now=int(time.time()),
                        forming={s:list(self.forming[s]) for s in (q.get('symbol'),q.get('root')) if s in self.forming})
        async def read(method,args):
            if hasattr(lens,'option_read'):return await lens.option_read(method,args)
            return await lens.request(getattr(lens.api,method),args)
        generation=self.generation
        # Serialize chain changes only. Cached charts must bypass unrelated I/O.
        async with (self.lock if op=='chain' else nullcontext()):
            now=datetime.now(IST)
            name=str(q['name']).upper().strip()
            segment='MCX_COM' if name in MCX else 'BSE_FO' if name=='SENSEX' else 'NSE_FO'
            # Resolve commodity futures first. Other markets can fetch their lot
            # metadata concurrently with the first broker request.
            contracts=await asyncio.to_thread(master,segment) if name in MCX else {}
            root=resolve(name,contracts,now.timestamp())
            expiry=str(q.get('expiry',''))
            if expiry and not re.fullmatch(r'\d{10}',expiry):raise ValueError()
            key=(root,expiry)
            cached=self.cache.get(key)
            if op=='chain':
                if not cached or time.time()-cached['at']>=55:
                    request=read('optionchain',dict(symbol=root,strikecount=8,timestamp=expiry,greeks='1'))
                    if name in MCX:data=await request
                    else:
                        # Slow instrument downloads must not block prices or history.
                        task=self.master_tasks.get(segment)
                        if not task or task.done():
                            task=asyncio.create_task(asyncio.to_thread(master,segment))
                            self.master_tasks[segment]=task
                        data=await request
                        contracts=masters.get(segment,(0,{}))[1]
                    if generation!=self.generation:raise ValueError('Session changed')
                    cached=normalize(data['data'],contracts)
                    cached['root']=root
                    if len(self.cache)>=36:self.cache.pop(next(iter(self.cache)))
                    self.cache[key]=cached
                    if not expiry:self.cache[root,cached['expiries'][0]['id']]=cached
                lots=masters.get(segment,(0,{}))[1]
                for r in cached['rows']:
                    if r['s'] in lots:r['lot']=lots[r['s']][1]
                names=[root]+[r['s'] for r in cached['rows']]
                live=lens.limit>100 and len(lens.selected)+len(names)<=lens.limit
                if live and (set(self.symbols)!=set(names) or not self.worker or self.worker.done()):
                    if self.worker:
                        self.worker.cancel()
                        await asyncio.gather(self.worker,return_exceptions=True)
                    self.ticks.clear()
                    self.forming.clear()
                    self.symbols=names
                    self.until=time.monotonic()+45
                    self.worker=asyncio.create_task(self.stream(names))
                return dict(cached,stream=live,push=live,splitBars=True)
            symbol=str(q['symbol'])
            if op!='bars' or not OPTION.fullmatch(symbol):raise ValueError()
            expired=bool(q.get('end'))
            end=datetime.strptime(q['end'],'%Y-%m-%d').date() if expired else now.date()
            if expired:
                if end>=now.date() or not symbol.startswith(root.split(':')[0]+':'+name) or not symbol.split(':')[1][len(name):len(name)+1].isdigit():raise ValueError()
            elif not cached or not any(r['s']==symbol for r in cached['rows']):raise ValueError()
            days=int(q.get('days',5))
            if days not in (5,15,30):raise ValueError()
            async def bars(s,old):
                cachekey=(s,end,days,old)
                hit=self.candles.get(cachekey)
                if hit:
                    age=time.time()-hit['at']
                    if old and age<3600:return hit['bars']
                    if not old and not q.get('refresh'):
                        bucket=int(now.timestamp())//300
                        complete=hit['bars'][-1][0]>=(bucket-1)*300
                        if int(hit['at'])//300==bucket and (complete or age<5):return hit['bars']
                        # Only reuse a post-session fetch from this same local date.
                        if name not in MCX and datetime.fromtimestamp(hit['at'],IST).hour>=16 and age<1800:
                            return hit['bars']
                args=dict(symbol=s,resolution='5',date_format='1',range_from=str(end-timedelta(days=days-1)),range_to=str(end))
                if old:
                    args['include_oi']=1
                    fn=lens.api.fno_historical_data
                else:
                    args.update(cont_flag='0')
                    if s==symbol:args['oi_flag']='1'
                    fn=lens.api.history
                # Simultaneous lookups (including rapid strike changes) share a broker read.
                pending_key=(id(lens),cachekey,int(now.timestamp())//300)
                job=self.inflight.get(pending_key)
                if job is None:
                    request=lens.request(fn,args,expired=old) if expired or days!=5 else read('history',args)
                    job=asyncio.create_task(request)
                    self.inflight[pending_key]=job
                    def done(task):
                        if self.inflight.get(pending_key) is task:self.inflight.pop(pending_key,None)
                        if not task.cancelled():task.exception()
                    job.add_done_callback(done)
                res=await asyncio.shield(job)
                if generation!=self.generation:raise ValueError('Session changed')
                rows=[]
                for b in res.get('candles',[]):
                    if len(b)<6 or not all(num(x) is not None for x in b[:6]):continue
                    t,o,h,l,c,v=map(float,b[:6])
                    if not 0<l<=min(o,c)<=max(o,c)<=h or v<0:continue
                    if t+300<=now.timestamp():
                        rows.append([t,o,h,l,c,v,num(b[6]) if len(b)>6 else None])
                    elif not old and s in self.symbols and t==int(time.time())//300*300:
                        # Seed a mid-bar subscription from FYERS. Never promote this
                        # provisional candle into closed history or strategy input.
                        live=self.forming.get(s)
                        if live and live[0]==t:
                            live[1:4]=[o,max(h,live[2]),min(l,live[3])]
                rows=sorted({r[0]:r for r in rows}.values())
                if rows:
                    if len(self.candles)>=64:self.candles.pop(next(iter(self.candles)))
                    self.candles[cachekey]=dict(at=now.timestamp(),bars=rows)
                return rows
            if expired and name in MCX:
                root=str(q.get('future',''))
                if not re.fullmatch('MCX:'+name+'[0-9]{2}[A-Z]{3}FUT',root):raise ValueError()
            if not expired and q.get('part')=='under':return dict(under=await bars(root,False))
            if not expired and q.get('part')=='premium':
                candles=await bars(symbol,False)
                lot=masters.get(segment,(0,{}))[1].get(symbol,(0,None))[1]
                return dict(premium=candles,lot=lot)
            return dict(under=await bars(root,expired and name in MCX),premium=await bars(symbol,expired))

if __name__=='__main__':socket_child()
