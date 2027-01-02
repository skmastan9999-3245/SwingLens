"""One daily setup. All FYERS data stays on the paired computer."""
import asyncio, csv, io, json, math, os, time, urllib.request, sqlite3
from collections import Counter
from contextlib import nullcontext
from datetime import datetime,timedelta
from statistics import mean
from feeds import DATA, ROOT
import nse_daily, nse_caps, nse_archive
import fakeouts
from scan_cache import ScanCache,signature
exchange=nse_daily.Exchange(DATA)
from market_common import IST,SYMBOL

GROWTH=json.loads((ROOT/'growth.json').read_text())
def equity_directory(master):
    result={}
    for ticker,row in master.items():
        if not ticker.startswith('NSE:') or not ticker.endswith('-EQ') or not isinstance(row,dict):continue
        symbol=ticker[4:-3]
        if not SYMBOL.fullmatch(symbol) or str(row.get('tradeStatus'))!='1':continue
        label=next((row[k] for k in ('description','companyName','symDetails','symDescription','shortName','name')
                    if isinstance(row.get(k),str) and row[k].strip()),symbol)
        result[symbol]=' '.join(label.split())[:120]
    return result

def fetch_directory():
    url='https://public.fyers.in/sym_details/NSE_CM_sym_master.json'
    with urllib.request.urlopen(url,timeout=25) as response:
        result=equity_directory(json.load(response))
    if len(result)<1000:raise ValueError('Incomplete NSE directory')
    # Resolve exchange company names even when the broker only lists a ticker.
    try:
        req=urllib.request.Request('https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv',headers={'User-Agent':'Mozilla/5.0'})
        with urllib.request.urlopen(req,timeout=6) as response:
            for row in csv.DictReader(io.StringIO(response.read(4000000).decode('utf-8-sig')),skipinitialspace=True):
                s=row.get('SYMBOL','').strip()
                name=row.get('NAME OF COMPANY','').strip()
                if s in result and name:result[s]=name[:120]
    except (OSError,ValueError,csv.Error,AttributeError):pass
    return result

def candles(rows):
    out={}
    for t,o,h,l,c,v in rows:
        if not all(math.isfinite(x) for x in (o,h,l,c,v)) or not (0<l<=min(o,c)<=max(o,c)<=h and v>0):continue
        day=datetime.fromtimestamp(t,IST).date().isoformat()
        out[day]=[day,o,h,l,c,v]
    return [out[d] for d in sorted(out)]

def pattern_blocker(b,ema,i):
    # Use the same checks for completed closes and provisional ticks.
    k=i-6
    if i<99:return 'Needs 100 candles'
    if not b[k][4]>b[k-20][4]:return 'No prior 20-session rally'
    if not ema[k]>ema[k-5]:return 'EMA20 was not rising'
    if not max(x[2] for x in b[k+1:i])/min(x[3] for x in b[k+1:i])<=1.08:return 'Five-session range exceeds 8%'
    if not abs(b[i-1][4]/b[k][4]-1)<=.03:return 'Consolidation drift exceeds 3%'
    if not b[i-1][4]>ema[i-1]:return 'Previous close was not above EMA20'
    if not b[i][4]<ema[i]:return 'Waiting for price below EMA20'
    if not all(abs(b[j][4]/b[j-1][4]-1)<=.35 for j in range(i-53,i+1)):return 'Price gap exceeds 35%'
    return None

def setup(b,ema,i):
    return pattern_blocker(b,ema,i) is None

def merge_history(old,new,date):
    # Require matching overlap before mixing two price bases.
    first=str(date-timedelta(days=345))
    if not old:return new
    if not new or new[-1][0]<old[-1][0]:return None
    prior={b[0]:b for b in old if b[0]>=first}
    updated={b[0]:b for b in new}
    shared=set(prior)&set(updated)
    if not shared or any(prior[d]!=updated[d] for d in shared):return None
    prior.update(updated)
    return [prior[d] for d in sorted(prior)]

def scan(hist,eligible,cutoff,total,events=None,*,replay=False,peer_closes=None):
    # Use common trading dates and exclude today's unfinished candle.
    counts=Counter(x[0] for b in hist.values() for x in b if x[0]<=cutoff)
    if peer_closes:
        for series in peer_closes.values():counts.update(series.keys())
    dates=sorted(d for d,n in counts.items() if n>total*.8)
    if len(dates)<100:return [],None
    last=dates[-1]
    if any(d>last and n>10 for d,n in counts.items()):return [],None
    close={s:{x[0]:x[4] for x in b} for s,b in hist.items()}
    if peer_closes:close.update(peer_closes)
    returns={}
    if replay:
        possible=set()
        for symbol in eligible:
            b=hist.get(symbol,[])
            ema=[]
            for x in b:ema.append(x[4] if not ema else ema[-1]+2/21*(x[4]-ema[-1]))
            possible.update(b[j][0] for j in range(99,len(b)) if setup(b,ema,j))
    for i in range(20 if replay else max(20,len(dates)-31),len(dates)):
        if replay and dates[i] not in possible:continue
        ds=dates[i-20:i+1]
        returns[ds[-1]]={s:m[ds[-1]]/m[ds[0]]-1 for s,m in close.items()
            if all(d in m for d in ds) and all(abs(m[d]/m[p]-1)<=.35 for p,d in zip(ds,ds[1:]))}
    rows=[]
    for s in sorted(set(hist)&set(eligible)):
        b=hist[s]
        if not b or last not in close[s]:continue
        ema=[]
        for x in b:ema.append(x[4] if not ema else ema[-1]+2/21*(x[4]-ema[-1]))
        for i in range(99 if replay else max(99,len(b)-32),len(b)):
            day=b[i][0]
            if day not in returns or not setup(b,ema,i):continue
            ix=dates.index(day)
            if [x[0] for x in b[i-54:i+1]]!=dates[ix-54:ix+1]:continue
            peers=[r for k,r in returns[day].items() if k!=s]
            if len(peers)<.8*total or mean(peers)<.05 or sum(v>0 for v in peers)<=len(peers)/2:continue
            after=b[i+1:]
            if day!=last and (not after or after[0][0]!=dates[ix+1]):continue
            entry=after[0][1] if after else None
            if entry and (abs(entry/b[i][4]-1)>.35 or (after[0][0]<=cutoff and after[0][2]==after[0][3])):continue

            target=round(entry*1.14,8) if entry else None
            stop=round(entry*.93,8) if entry else None
            hit=next((x for x in after[:30] if x[3]<=stop or x[2]>=target),None)
            if replay:
                # Missing bars after the exit cannot invalidate a closed trade.
                horizon=after.index(hit)+1 if hit else 30
                if [x[0] for x in after[:horizon]]!=dates[ix+1:ix+1+horizon]:continue
            if hit or sum(x[0]<=cutoff for x in after)>=30:
                if events is not None:
                    bar=hit or after[29]
                    reason='Time exit' if not hit else ('Stop' if bar[3]<=stop else 'Target')
                    price=bar[4] if not hit else (min(bar[1],stop) if reason=='Stop' else max(bar[1],target))
                    events.append(dict(s=s,signal=day,entry=entry,opened=after[0][0],day=bar[0],reason=reason,price=price))
                continue
            rows.append(dict(s=s,industry=eligible[s],signal=day,entry=entry,opened=after[0][0] if entry else None,
                rally=round(100*(b[i-6][4]/b[i-26][4]-1),2),
                spread=round(100*(max(x[2] for x in b[i-5:i])/min(x[3] for x in b[i-5:i])-1),2),
                breadth=round(100*sum(v>0 for v in peers)/len(peers),2),peer=round(mean(peers)*100,2),
                target=target,stop=stop,age=len(after),close=b[i][4],ema=ema[i],
                bars=[[*x,ema[j]] for j,x in enumerate(b) if j>=len(b)-75]))
            break
    return sorted(rows,key=lambda r:(r['signal'],r['s']),reverse=True),last

def archived_exits(symbol,bars,before):
    # Only replay archived model trades if the displayed prices agree.
    archive=ROOT/'ema-replay.json'
    if not archive.exists():return []
    index={b[0]:b for b in bars}
    result=[]
    for signal,opened,day,entry,price,reason in json.loads(archive.read_text())['trades'].get(symbol,[]):
        if signal>=before or not all(d in index for d in (signal,opened,day)):continue
        if abs(index[opened][1]-entry)>.011:continue
        if not index[day][3]-.011<=price<=index[day][2]+.011:continue
        result.append(dict(s=symbol,signal=signal,opened=opened,entry=entry,day=day,
                           price=price,reason=reason,archive=True))
    return result

def archive_replay(archive,symbol,members,bars,before):
    from contextlib import closing
    ema=[]
    for b in bars:ema.append(b[4] if not ema else ema[-1]+(b[4]-ema[-1])*2/21)
    candidates=[i for i in range(99,len(bars)) if bars[i][0]<before and setup(bars,ema,i)]
    if not candidates:return []
    start=bars[max(0,candidates[0]-110)][0]
    stop=bars[min(len(bars)-1,candidates[-1]+30)][0]
    with closing(sqlite3.connect(archive.path,timeout=1)) as db:
        # Reuse date strings across thousands of securities.
        days={}
        peers={}
        for name in members:
            if name==symbol:continue
            rows=db.execute('SELECT day,close FROM candles WHERE symbol=? AND day BETWEEN ? AND ?', (name,start,stop))
            peers[name]={days.setdefault(d,d):c for d,c in rows}
    # Match the scan's breadth, alignment, entry and exit rules. The query is
    # deliberately restricted to dates on which the chart has a candidate.
    rows=[r for r in bars if r[0]<=stop]
    events=[]
    scan({symbol:rows},{symbol:True},stop,len(members),events,replay=True,peer_closes=peers)
    return [e for e in events if e['signal']<before]

def entry_history(lens,symbol,cutoff,chart=None):
    # Reconstruct older exits separately. Never inject them into the live alert queue.
    cap=lens.caps[symbol]
    members=lens.groups[cap]
    last=lens.sessions.get(cap)
    if not last:return {'status':'Waiting for daily close checks','exits':[]}
    through=min(last,cutoff)
    history={s:[x for x in lens.hist.get(s,[]) if x[0]<=through] for s in members}
    events=[]
    _,end=scan(history,{symbol:GROWTH.get(symbol,'NSE equity')},through,len(members),events,replay=True)
    bars=history[symbol]
    if not end or len(bars)<100 or bars[-1][0]!=end:
        return {'status':'Insufficient aligned daily history','exits':[]}
    partial=False
    if chart:
        earlier=archived_exits(symbol,chart,bars[99][0])
        # Resolve additional symbols against the local NSE archive. Keep the
        # displayed (possibly adjusted) symbol bars separate from raw peer closes.
        old=[b[:6] for b in chart if b[0]<=through]
        archive=getattr(lens,'archive',None)
        partial=bool(old and old[0][0]<bars[0][0])
        if archive and archive.path.exists() and partial:
            try:
                extra=archive_replay(archive,symbol,members,old,bars[99][0])
                known=archive.prepare()
                partial=any(not known.get(b[0]) for b in old if b[0]<bars[0][0])
                by_signal={e['signal']:e for e in earlier+extra}
                earlier=list(by_signal.values())
            except sqlite3.Error:pass
        events=earlier+events
    return {'status':'Model replay through '+end+' · NSE replay uses current groups, bundled fallback uses Oct 2026 groups'+(' · Partial archive' if partial else ''),'exits':events,'partial':partial}

def analysis(lens,symbol):
    cap=lens.caps[symbol];last=lens.sessions.get(cap)
    bars=[b for b in lens.hist.get(symbol,[]) if last and b[0]<=last]
    if len(bars)<100 or bars[-1][0]!=last:
        return {'error':'Need at least 100 daily bars and the latest confirmed close.'}
    ema=[]
    for b in bars:ema.append(b[4] if not ema else ema[-1]+(b[4]-ema[-1])*2/21)
    i=len(bars)-1;k=i-6;peers=[]
    dates=[x[0] for x in bars[-21:]]
    for s in lens.groups[cap]:
        if s==symbol:continue
        recent=[b for b in lens.hist.get(s,[])[-25:] if b[0]<=last][-21:]
        if [b[0] for b in recent]!=dates:continue
        if any(abs(b[4]/a[4]-1)>.35 for a,b in zip(recent,recent[1:])):continue
        peers.append(recent[-1][4]/recent[0][4]-1)
    checks=[
        ('NSE market cap range',symbol in lens.caps),
        ('20-session rally',bars[k][4]>bars[k-20][4]),
        ('Rising EMA20',ema[k]>ema[k-5]),
        ('Five-day range ≤8%',max(b[2] for b in bars[k+1:i])/min(b[3] for b in bars[k+1:i])<=1.08),
        ('Drift within ±3%',abs(bars[i-1][4]/bars[k][4]-1)<=.03),
        ('First close below EMA20',bars[-2][4]>ema[-2] and bars[-1][4]<ema[-1]),
        ('Peer coverage ≥80%',len(peers)>=.8*len(lens.groups[cap])),
        ('Peer gain ≥5%',bool(peers) and mean(peers)>=.05),
        ('Majority advancing',sum(x>0 for x in peers)>len(peers)/2)]
    return dict(day=last,price=bars[-1][4],ema=ema[-1],checks=checks)

def chart_bars(source,interval):
    result=[]
    for stamp,o,h,l,c,v in source:
        if interval.isdigit():
            t=datetime.fromtimestamp(stamp,IST)
            minute=t.hour*60+t.minute
            if not 555<=minute<930:continue
            start=minute-(minute-555)%int(interval)
            label=f'{t.date()} {start//60:02}:{start%60:02}'
            key=label
        else:
            label=stamp
            key=datetime.fromisoformat(stamp).isocalendar()[:2] if interval=='W' else stamp[:7] if interval=='M' else stamp
        if result and key==last:
            b=result[-1];b[2]=max(b[2],h);b[3]=min(b[3],l);b[4]=c;b[5]+=v
        else:result.append([label,o,h,l,c,v])
        last=key
    ema=None
    for b in result:
        ema=b[4] if ema is None else ema+(b[4]-ema)*2/21
        b.append(ema)
    return result

def live_candidates(hist, groups, sessions, coverage, now, audit=None):
    """One provisional close per symbol. Do not change the history or trade plans."""
    today=str(now.date())
    if audit is None:audit={}
    if now.weekday()>4 or not 555<=now.hour*60+now.minute<930:
        for cap in groups:audit[cap]={'state':'Outside preview hours'}
        return {}
    prices={s:r['price'] for s,r in coverage.items() if r.get('source') in ('Live','Snapshot')
        and r.get('tick') and r.get('price') and 0<=now.timestamp()-r['tick']<=(60 if r['source']=='Live' else 120)
        and str(datetime.fromtimestamp(r['tick'],IST).date())==today}
    out={}
    for cap,names in groups.items():
        info=audit[cap]={'state':'Waiting for recent daily close'}
        last=sessions.get(cap)
        if not last or last>=today or (now.date()-datetime.fromisoformat(last).date()).days>5:continue
        counts=Counter(x[0] for s in names for x in hist.get(s,[])[-56:] if x[0]<=last)
        dates=sorted(d for d,n in counts.items() if n>len(names)*.8)[-54:]
        info['state']='History dates incomplete'
        if len(dates)!=54 or dates[-1]!=last:continue
        returns={}; candidates={}
        required=math.ceil(.8*len(names))
        for s in names:
            q=coverage[s]
            if s not in prices:
                q['gate']='Waiting for a recent quote';continue
            b=hist.get(s,[])
            if b and b[-1][0]==today:b=b[:-1]
            if len(b)<20 or [x[0] for x in b[-20:]]!=dates[-20:]:
                q['gate']='20-session history incomplete';continue
            price=prices[s]
            if abs(price/b[-1][4]-1)>.35 or any(abs(b[j][4]/b[j-1][4]-1)>.35 for j in range(-19,0)):
                q['gate']='Price gap exceeds 35%';continue
            returns[s]=price/b[-20][4]-1
            if q['source']!='Live':
                q['gate']='Needs a live trade';continue
            if len(b)<99 or [x[0] for x in b[-54:]]!=dates:
                q['gate']='History too short or dates missing';continue
            ema=[b[0][4]]
            for bar in b[1:]:ema.append(ema[-1]+2/21*(bar[4]-ema[-1]))
            ema.append(ema[-1]+2/21*(price-ema[-1]))
            reason=pattern_blocker(b+[[today,None,None,None,price,None]],ema,len(b))
            if reason:q['gate']=reason
            else:candidates[s]=ema[-1]
        info.update(state='Scanning' if len(returns)>required else 'Insufficient peer data',
                    valid=len(returns),required=required,patterns=len(candidates),matched=0)
        for s,level in candidates.items():
            peers=[r for k,r in returns.items() if k!=s]
            q=coverage[s]
            q['peerCount']=len(peers)
            if len(peers)<required:q['gate']='Insufficient peer coverage';continue
            avg=mean(peers);up=sum(r>0 for r in peers)
            q.update(peerGain=round(100*avg,3),advancing=up)
            if avg<.05:q['gate']='Peer gain below 5%'
            elif up<=len(peers)/2:q['gate']='No advancing majority'
            else:
                q['gate']='Preview matched · Wait for close'
                out[s]=level
                info['matched']+=1
    return out

class Pause(Exception):pass

class Lens:
    def __init__(self,prime):
        self.historySource='Checking NSE'
        self.exchangeDate=None
        self.preview={};self.liveEvents={};self.eventDay=''
        from breakout import LiveJournal
        self.breakout_live=LiveJournal(DATA/'breakout-live.json');self.breakout_triggers={}
        self.api=None;self.minute_cache={};self.chart_lock=asyncio.Lock()
        self.limit=5000 if prime else 100
        self.prime=bool(prime)
        self.data_cap=42000 if prime else 4200
        self.replay_reserve=1000 if prime else 300
        try:self.usage=json.loads((DATA/'ema-budget.json').read_text())
        except (OSError,ValueError):self.usage={}

        self.directory={};self.directory_date='';self.extra_history={};self.chart_archive={}
        self.quote_attempt={};self.last_ticks={};self.quote_prev={};self.after_hours={};self.after_pass={}
        self.market={};self.capDate=None;self.groups={};self.caps={};self.snap={};self.quote_error=''
        self.replay_api=None
        self.replay_lock=asyncio.Lock()
        self.replay_job=None
        self.replay_phase=''
        self.replay_timeout=15
        self.lock=asyncio.Lock();self.paused=0;self.pause_reason=''
        self.sessions={};self.unavailable=[];self.checked=0
        self.selected=[];self.rows=[];self.names=[];self.done=0;self.last=None
        self.status='Loading NSE market caps';self.error='';self.ready=False
        self.cache=DATA/'ema20-dual.json'
        self.archive=nse_archive.Archive(DATA)
        self.scans=ScanCache(DATA/'strategy-cache.sqlite3')
        self.geetha_generation=0;self.closed_key=None;self.restored=0
        self.exited=set();self.hist={};self.events={}
        self.watch_path=DATA/'ema20-watch.json'
        from broker_vault import read_preferences
        self.watch_error=''
        try:
            saved=read_preferences(self.watch_path,[])
            self.watch=list(dict.fromkeys(x for x in saved if isinstance(x,str) and SYMBOL.fullmatch(x)))[:400] if isinstance(saved,list) else []
        except (OSError,ValueError):
            self.watch=[];self.watch_error='Cannot open watchlist on this Windows account.'
    def ticker(self,s):
        series='EQ' if s in self.directory and s not in self.caps else self.market.get(s,(None,'EQ'))[1]
        return 'NSE:'+s+'-'+series
    def wire_names(self):
        return [s if self.ticker(s).endswith('-EQ') else s+'~'+self.market[s][1] for s in self.selected]
    def known(self,s):
        return s in self.caps or s in self.directory
    async def directory_loop(self):
        path=DATA/'nse-directory.json'
        try:
            saved=json.loads(path.read_text())
            day=datetime.fromisoformat(saved['date']).date()
            if 0<=(datetime.now(IST).date()-day).days<=7:
                self.directory={s:name for s,name in saved['symbols'].items() if SYMBOL.fullmatch(s) and isinstance(name,str)}
                self.directory_date=str(day)
                self.update(self.rows)
        except (KeyError,TypeError,AttributeError,OSError,ValueError):pass
        while True:
            today=str(datetime.now(IST).date())
            if self.directory_date!=today:
                try:
                    self.directory=await asyncio.to_thread(fetch_directory)
                    self.directory_date=today
                    self.update(self.rows)
                    await asyncio.to_thread(nse_daily.atomic,path,dict(date=today,symbols=self.directory))
                except (OSError,ValueError,AttributeError,TypeError):pass
            await asyncio.sleep(300 if self.directory_date==today else 60)
    def set_watch(self,symbol,add):
        if not isinstance(symbol,str) or type(add)!=bool or not self.known(symbol):raise ValueError('Select an NSE equity.')
        names=list(self.watch)
        if add and symbol not in names:
            if len(names)>=min(400,self.limit):raise ValueError('Your stream watchlist is full.')
            names.append(symbol)
        if not add:names=[x for x in names if x!=symbol]
        from broker_vault import save_preferences
        if self.watch_error:raise ValueError(self.watch_error)
        save_preferences(self.watch_path,names)
        self.watch=names;self.update(self.rows)
    def record_exit(self,row,day,reason,price):
        key=(row['s'],row['signal'])
        self.events[key]=dict(s=key[0],signal=key[1],entry=row['entry'],opened=row.get('opened'),day=day,reason=reason,price=price)
        self.exited.add(key);self.update(self.rows)
    def update(self,rows):
        self.rows=[r for r in rows if (r['s'],r['signal']) not in self.exited]
        # Fill unused stream slots evenly from both groups. Only matches are trade plans.
        priority=[s for s in self.watch if self.known(s)]+[r['s'] for r in self.rows]
        # Keep the feed independent of browser tabs and strategy filters.
        # Subscribe the entire active EQ directory after the strategy universe.
        extra=list(self.directory) if self.limit>100 and self.names else []
        self.selected=list(dict.fromkeys(priority+self.names+extra))[:self.limit]
    def universe(self,groups):
        if set(groups['Small']) & set(groups['Mid']):raise ValueError('Overlapping constituents')
        self.groups=groups
        self.caps={s:cap for cap,names in groups.items() for s in names}
        self.names=[names[i] for i in range(max(map(len,groups.values()))) for names in groups.values() if i<len(names)]
        self.snap={};self.update([])
    def evaluate(self,cutoff,today):
        rows=[];self.sessions={};self.unavailable=[];self.restored=0
        for cap,names in self.groups.items():
            history={s:self.hist[s] for s in names if self.hist.get(s)}
            events=[]
            # Breadth depends on peers, so invalidate a whole cap together.
            eligible={s:GROWTH.get(s,'NSE equity') for s in names}
            key=signature('ema20-cap-v2',cap,names,cutoff,eligible,history)
            saved=self.scans.read('ema:'+cap,key)
            if saved is not None:
                matches,last,events=saved
                self.restored+=len(history)
            else:
                matches,last=scan(history,eligible,cutoff,len(names),events)
                if last:self.scans.write('ema:'+cap,key,[matches,last,events])
            if not last or (today-datetime.fromisoformat(last).date()).days>5:
                self.unavailable.append(cap);continue
            for e in events:self.events.setdefault((e['s'],e['signal']),e)
            self.sessions[cap]=last
            rows.extend(dict(r,cap=cap) for r in matches)
        self.last=max(self.sessions.values(),default=None)
        self.ready=bool(self.sessions)
        closed_key=signature(self.caps,{s:[b for b in rows_ if b[0]<=cutoff] for s,rows_ in self.hist.items()})
        if closed_key!=self.closed_key:
            self.closed_key=closed_key;self.geetha_generation+=1
        self.update(sorted(rows,key=lambda x:x['signal'],reverse=True))
        # Build tomorrow/today's closed-bar pivots independently of the tab.
        # Unit tests may invoke evaluate without a running loop.
        if self.ready:
            try:asyncio.get_running_loop()
            except RuntimeError:pass
            else:
                from breakout import snapshot
                snapshot(self)

    def daily_tick(self,s,t,o,h,l,c,v):
        day=datetime.fromtimestamp(t,IST).date().isoformat()
        last=self.sessions.get(self.caps.get(s),self.last)
        if not last or day<=last or not self.hist.get(s) or s not in self.selected:return
        if not (0<l<=min(o,c)<=max(o,c)<=h and v>0):return
        bar=[day,o,h,l,c,v]
        history=self.hist[s]
        if history[-1][0]==day:history[-1]=bar
        elif history[-1][0]<day:history.append(bar)
        else:return
        from geetha import update_day
        for state in (getattr(self,'geetha',None),getattr(self,'breakout',None)):
            if state and state.get('generation',self.geetha_generation)==self.geetha_generation:
                update_day(self,s,bar,state)
        for row in self.rows:
            if row['s']!=s:continue
            if row['entry'] is None:
                if abs(o/row['close']-1)>.35:
                    self.exited.add((s,row['signal']));self.update(self.rows);return
                row.update(entry=o,opened=day,target=round(o*1.14,8),stop=round(o*.93,8))
            if l<=row['stop'] or h>=row['target']:
                if l<=row['stop']:self.record_exit(row,day,'Stop',min(o,row['stop']))
                else:self.record_exit(row,day,'Target',max(o,row['target']))
                return
            bars=row['bars']
            if bars[-1][0]==day:bars.pop()
            else:row['age']+=1
            bars.append([*bar,bars[-1][6]+2/21*(c-bars[-1][6])])
            break
    def breakout_tick(self,s,t,price,volume,now):
        if s not in self.caps:return
        from breakout import observe
        observe(self,s,t,price,volume,now)
    def tick(self,s,t,price):
        self.last_ticks[s]=t
        for row in self.rows:
            if row['s']==s and row['entry'] and datetime.fromtimestamp(t,IST).date().isoformat()>=row['opened']:
                if price<=row['stop'] or price>=row['target']:
                    self.record_exit(row,datetime.fromtimestamp(t,IST).date().isoformat(),
                                     'Stop' if price<=row['stop'] else 'Target',price)
                break
    def journal(self,day,coverage):
        # Only the first preview is historical. Recompute active status from ticks.
        from broker_vault import read_preferences,save_preferences
        path=DATA/'ema20-previews.json'
        if self.eventDay!=day:
            self.liveEvents={};self.eventDay=day;self.logError=''
            try:
                saved=read_preferences(path,{})
                if isinstance(saved,dict) and saved.get('day')==day:
                    self.liveEvents={r['s']:r for r in saved['events']
                        if isinstance(r,dict) and SYMBOL.fullmatch(r['s'])
                        and all(isinstance(r[k],(int,float)) and r[k]>0 for k in ('price','ema','tick'))}
            except (ValueError,OSError,TypeError,KeyError):
                self.logError='Earlier preview history unavailable'
        count=len(self.liveEvents)
        for s,level in self.preview.items():
            coverage[s]['preview']=level
            self.liveEvents.setdefault(s,dict(s=s,price=coverage[s]['price'],ema=level,tick=coverage[s]['tick']))
        if count!=len(self.liveEvents):
            try:
                save_preferences(path,dict(day=day,events=list(self.liveEvents.values())))
                self.logError=''
            except (OSError,ValueError):
                self.logError='Preview history in memory only'
    def snapshot(self,hub):
        now=time.time();coverage={};selected=set(self.selected)
        clock=datetime.fromtimestamp(now,IST)
        today=str(clock.date())
        regular=clock.weekday()<5 and 555<=clock.hour*60+clock.minute<930
        matched={r['s'] for r in self.rows}
        tracked=list(dict.fromkeys(self.names+sorted(matched)+[s for s in self.watch if self.known(s)]))
        # Send compact directory quotes without expanding scans or polling
        # the entire exchange through REST when some shares haven't traded.
        directory_ticks=[]
        if self.directory and self.limit>100:
            for s in selected.difference(tracked):
                q=hub.quotes.get(s)
                live=q and s in hub.active and hub.quote_view(s,q,now)['fresh']
                directory_ticks.append([s,q['t'],q['price']] if live else [s])
        for s in tracked:
            q=hub.quotes.get(s)
            fresh=bool(q and s in selected and s in hub.active and hub.quote_view(s,q,now)['fresh'])
            snap=self.snap.get(s)
            price=None;stamp=None;source='Waiting'
            if fresh:price,stamp,source=q['price'],q['t'],'Live'
            elif snap and (not q or snap[1]>q['t']):
                price,stamp=snap;source='Snapshot' if now-stamp<=120 else 'Stale'
            elif q:stamp=q['t'];source='Stale'
            elif self.hist.get(s):price=self.hist[s][-1][4];source='Daily bar'
            last_price=None
            if source=='Stale':
                last_price=price if price is not None else q['price']
                price=None
            bars=self.hist.get(s,[]) if s in self.caps else self.extra_history.get(s,(0,[]))[1]
            # A post-session quote is display-only. No synthesized candles, alerts or closes.
            post=self.after_hours.get(s)
            if not regular and not fresh:
                confirmed=bars and bars[-1][0]==today and self.sessions.get(self.caps.get(s))==today
                if confirmed:
                    price,stamp,source=bars[-1][4],None,'Daily bar'
                elif post and post[0]==today and (not q or post[2]>=q['t']):
                    _,price,stamp=post;source='Quote fetched'
            if source=='Waiting' and bars:price,source=bars[-1][4],'Daily bar'
            date=datetime.fromtimestamp(stamp,IST).date().isoformat() if stamp else bars[-1][0] if bars else ''
            prev=next((b[4] for b in reversed(bars) if b[0]<date),None)
            if (fresh or source=='Stale') and prev is None and snap and str(datetime.fromtimestamp(snap[1],IST).date())==date:
                prev=self.quote_prev.get(s)
            if source in ('Snapshot','Quote fetched'):
                prev=self.quote_prev.get(s) or prev
            coverage[s]=dict(s=s,marketCap=self.market.get(s,[None])[0],prev=prev,cap=self.caps.get(s,"NSE"),live=fresh,price=price,tick=stamp,source=source,
                dayVolume=q.get('volume') if fresh else None,stream=s in selected,match=s in matched,history=bars[-1][0] if bars else None)
            if source=='Stale' and date==today and last_price:
                coverage[s]['lastPrice']=last_price
        clock=datetime.fromtimestamp(now,IST)
        audit={}
        if self.ready and not self.error and not getattr(hub,'error',''):
            self.preview=live_candidates(self.hist,self.groups,self.sessions,coverage,clock,audit)
        else:
            self.preview={}
            audit={cap:{'state':'Feed error' if self.error or getattr(hub,'error','') else 'Loading history'} for cap in self.groups}
        self.journal(str(clock.date()),coverage)
        plans=[{**r,**coverage[r['s']]} for r in self.rows]
        return dict(charts=True,valiStructure=True,valiCycles=True,fakeouts=fakeouts.snapshot(self,coverage,today,regular),breakoutLive=self.breakout_live.view(),dataBudget=self.data_budget(),archiveStatus=self.archive.status,capDate=self.capDate,reused=self.restored,audit=audit,logError=self.logError,rows=plans,historySource=self.historySource,exchangeDate=self.exchangeDate,liveEvents=list(self.liveEvents.values()),asof=self.last,status=self.status,error=self.error,ready=self.ready,
                    directoryTicks=directory_ticks,directoryDate=self.directory_date,tracked=len(self.caps.keys() | self.directory.keys()) if self.limit>100 and self.names else len(tracked),total=len(self.names),done=self.done,subscribed=len(self.selected),limit=self.limit,
                    watchError=self.watch_error,watch=[s for s in self.watch if self.known(s)],
                    exits=sorted(self.events.values(),key=lambda e:e['day'],reverse=True)[:50],
                    coverage=list(coverage.values()),sessions=self.sessions,unavailable=self.unavailable,
                    quoteError=self.quote_error,checked=self.checked)
    def data_budget(self):
        """Local counters only. FYERS may also count calls from other clients."""
        today=str(datetime.now(IST).date())
        state=getattr(self,'usage',{})
        if state.get('date')!=today:state={}
        cap=self.data_cap+self.replay_reserve
        return dict(mode='Prime' if self.prime else 'Standard',replayPhase=self.replay_phase,used=state.get('count',0),
                    cap=cap,expiredLeft=None if self.prime else max(0,10-state.get('expired',0)))

    async def request(self,fn,data,*,replay=False,expired=False):
        if not replay:
            return await self._request(fn,data,replay=False,expired=expired)
        # Only one replay call may be outstanding, even after a browser timeout.
        if self.replay_job and not self.replay_job.done():
            raise Pause('Previous replay request still pending. Wait for it to finish before trying again.')
        self.replay_phase='Waiting for Runner'
        job=self.replay_job=asyncio.create_task(self._request(fn,data,replay=True,expired=expired))
        def completed(task):
            if not task.cancelled():task.exception()  # Observe late broker errors too.
            if self.replay_job is task:self.replay_phase=''
        job.add_done_callback(completed)
        done,_=await asyncio.wait([job],timeout=self.replay_timeout)
        if not done:
            if self.replay_phase!='Waiting for FYERS':job.cancel()
            raise Pause(self.replay_phase+' timed out. Run again after the pending request clears.')
        return job.result()

    async def option_read(self,method,data):
        # Share Prime's second read client and its pacing, not replay's reserved budget.
        if method not in ('optionchain','history'):raise ValueError('Invalid options read')
        if self.prime and self.replay_api:
            return await self._request(getattr(self.replay_api,method),data,
                                       replay=False,expired=False,interactive=True)
        return await self.request(getattr(self.api,method),data)

    async def _request(self,fn,data,*,replay,expired,interactive=False):
        # Prime uses a dedicated read-only SDK client. Standard remains serial.
        fast=self.prime and (interactive or replay)
        async with (self.replay_lock if fast else self.lock):
            if time.time()<self.paused:raise Pause(self.pause_reason)
            if replay:self.replay_phase='Preparing request'
            await asyncio.sleep(.35 if fast else 1.4)
            if time.time()<self.paused:raise Pause(self.pause_reason)
            # Reservation through replace() is synchronous on the same event loop.
            date=datetime.now(IST).date()
            quota=DATA/'ema-budget.json'
            state=json.loads(quota.read_text()) if quota.exists() else {}
            if state.get('date')!=str(date):state={'date':str(date),'count':0}
            self.usage=state
            cap=self.data_cap+(self.replay_reserve if replay else 0)
            if state['count']>=cap:
                mode='Prime' if self.prime else 'Standard'
                raise Pause(f'SwingLens {mode} daily data budget reached ({cap:,}). Resets at midnight IST.')
            if expired:
                used=state.get('expired',0)
                if not self.prime and used>=10:
                    raise Pause('Standard expired intraday budget reached (10/day). Resets at midnight IST.')
                state['expired']=used+1
            state['count']+=1
            temp=quota.with_suffix('.tmp');temp.write_text(json.dumps(state));temp.replace(quota)
            if replay:self.replay_phase='Waiting for FYERS'
            res=await asyncio.to_thread(fn,data=data)
            if not isinstance(res,dict):raise ValueError('Invalid FYERS response')
            code=str(res.get('code'))
            if code in ('-16','-17','-8','401','403','-401','-403','429','-429'):
                self.paused=time.time()+600
                self.pause_reason='FYERS rate limit. Retrying in 10 minutes.' if '429' in code else 'FYERS access denied. Reconnect FYERS.'
                raise Pause(self.pause_reason)
            return res
    def pending_quotes(self,now):
        minutes=now.hour*60+now.minute
        tracked=list(dict.fromkeys([s for s in self.watch if self.known(s)]+[r['s'] for r in self.rows]+self.names))
        if now.weekday()<5 and 555<=minutes<930:
            selected=set(self.selected)
            ts=now.timestamp()
            # Start fallback before the 60s freshness cutoff. Keep the existing
            # per-symbol cadence even when a symbol is missing from a reply.
            due=[s for s in tracked if ts-self.quote_attempt.get(s,0)>=60 and
                 (s not in selected or ts-self.last_ticks.get(s,0)>=45 or
                  (s not in self.caps and (s not in self.snap or datetime.fromtimestamp(self.snap[s][1],IST).date()!=now.date())))]
            return None,due
        phase=(str(now.date()),sum(minutes>=t for t in (930,940,950,965)))
        return phase,[s for s in tracked if self.after_pass.get(s)!=phase]

    def accept_quotes(self,res,batch,now,phase=None):
        names={self.ticker(s):s for s in batch}
        valid=0
        for item in res.get('d') or []:
            s=names.get(item.get('n'))
            if not s or item.get('s')!='ok':continue
            try:p=float(item['v']['lp'])
            except (KeyError,TypeError,ValueError):continue
            if p>0 and math.isfinite(p):
                try:prev=float(item['v']['prev_close_price'])
                except (KeyError,TypeError,ValueError):prev=0
                self.quote_prev[s]=prev if math.isfinite(prev) and prev>0 else None
                if phase is None:self.snap[s]=(p,int(now))
                else:
                    self.after_hours[s]=(phase[0],p,int(now))
                    self.after_pass[s]=phase
                valid+=1
        return valid
    async def snapshot_loop(self,api):
        while True:
            now=datetime.now(IST);start=time.monotonic()
            if not self.names:
                await asyncio.sleep(3);continue
            phase,pending=self.pending_quotes(now)
            if not pending:
                self.quote_error=''
                await asyncio.sleep(10);continue
            try:
                received=0
                for i in range(0,len(pending),50):
                    batch=pending[i:i+50]
                    res=await self.request(api.quotes,{'symbols':','.join(self.ticker(s) for s in batch)})
                    fetched=time.time()
                    if phase is None:self.quote_attempt.update(dict.fromkeys(batch,fetched))
                    received+=self.accept_quotes(res,batch,fetched,phase)
                self.quote_error='' if received==len(pending) else f'Quotes returned {received}/{len(pending)}'
            except Pause as e:
                self.quote_error=str(e);await asyncio.sleep(600);continue
            except Exception:
                self.quote_error='Snapshot refresh interrupted. Retrying.'
                await asyncio.sleep(180 if phase else 60)
                continue
            # Missing or suspended instruments must not exhaust the daily allowance overnight.
            interval=(180 if self.quote_error else 10) if phase else 15
            await asyncio.sleep(max(2,interval-(time.monotonic()-start)))
    async def chart_history(self,s,source,interval,before=''):
        """Extend only this chart. Never seed strategy calculations with chart pages."""
        if not source:return {'bars':[]}
        # Daily snapshots never await I/O. Read the last committed archive
        # without queuing behind minute downloads or older chart pages.
        snapshot = interval == 'D' and not before
        async with (nullcontext() if snapshot else self.chart_lock):
            recent=list(source)
            archive=self.chart_archive.get(s,[])
            # Keep the overlapping anchor in the cache to detect a price adjustment.
            if archive:
                shared={b[0]:b for b in archive if b[0]>=recent[0][0]}
                overlap=[b for b in recent if b[0] in shared]
                if not overlap or any(b!=shared[b[0]] for b in overlap):
                    archive=[];self.chart_archive.pop(s,None)
            rows=[b for b in archive if b[0]<recent[0][0]]+recent
            floor=nse_archive.window(datetime.now(IST).date())
            if getattr(self,'archive',None) and (before==rows[0][0] or (interval in ('W','M') and not before and not archive)):
                try:cached=await asyncio.to_thread(self.archive.older,s,rows[0],floor)
                except (OSError,sqlite3.Error):cached=[]
                if cached:
                    rows=cached+rows
                    if s not in self.chart_archive and len(self.chart_archive)>=40:
                        self.chart_archive.pop(next(iter(self.chart_archive)))
                    self.chart_archive[s]=[b for b in rows if b[0]<recent[0][0]]+recent[:5]
            start=datetime.fromisoformat(rows[0][0]).date()
            note=''
            more=start>floor
            # Another tab or a retried request may have already prepended this page.
            if more and before==rows[0][0]:
                try:
                    low=max(floor,start-timedelta(days=345))
                    high=min(start+timedelta(days=7),datetime.now(IST).date())
                    res=await self.request(self.api.history,{'symbol':self.ticker(s),'resolution':'D',
                        'date_format':'1','range_from':str(low),'range_to':str(high),'cont_flag':'1'})
                    if res.get('s')!='ok':raise ValueError()
                    fresh=[b for b in candles(res.get('candles',[])) if str(low)<=b[0]<=str(high)]
                    known={b[0]:b for b in rows}
                    if not any(b==rows[0] for b in fresh) or any(b!=known[b[0]] for b in fresh if b[0] in known):
                        raise ValueError()
                    earlier=[b for b in fresh if b[0]<before]
                    more=bool(earlier) and low>floor
                    if earlier:
                        rows=earlier+rows
                        if s not in self.chart_archive and len(self.chart_archive)>=40:
                            self.chart_archive.pop(next(iter(self.chart_archive)))
                        self.chart_archive[s]=earlier+[b for b in archive if b[0]<recent[0][0]]+recent[:5]
                except Pause as e:note=str(e)
                except Exception:note='Earlier FYERS candles unavailable or inconsistent. Drag to retry.'
            return {'bars':chart_bars(rows,interval),'more':more,'historyNote':note}
    async def history(self,api,s,now,old=None):
        date=now.date()
        start=date-timedelta(days=345)
        if old:start=max(start,datetime.fromisoformat(old[-1][0]).date()-timedelta(days=10))
        res=await self.request(api.history,{'symbol':self.ticker(s),'resolution':'D','date_format':'1',
            'range_from':str(start),'range_to':str(date),'cont_flag':'1'})
        if res.get('s')!='ok':return []
        fresh=candles(res.get('candles',[]))
        if not fresh:return []
        merged=merge_history(old,fresh,date)
        if merged is None:
            full=await self.history(api,s,now)
            return full if full and full[-1][0]>=old[-1][0] else []
        return merged
    async def run(self):
        from fyers_apiv3 import fyersModel
        app,token=os.environ['FYERS_ACCESS_TOKEN'].split(':',1)
        api=fyersModel.FyersModel(client_id=app,token=token,is_async=False,log_path=str(DATA))
        if self.prime:
            self.replay_api=fyersModel.FyersModel(client_id=app,token=token,is_async=False,log_path=str(DATA))
        self.api=api
        quotes=asyncio.create_task(self.snapshot_loop(api))
        directory=asyncio.create_task(self.directory_loop())
        archive=asyncio.create_task(self.archive.run(self))
        try:await self.sync(api)
        finally:
            quotes.cancel();directory.cancel();archive.cancel()
            await asyncio.gather(quotes,directory,archive,return_exceptions=True)
    async def sync(self,api):
        key=None;retry=0;reconcile=0;cap_retry=0
        while True:
            now=datetime.now(IST);day=now.date();minutes=60*now.hour+now.minute
            cutoff=nse_daily.cutoff(now)
            phase=(str(day),cutoff)
            try:
                if phase!=key or time.time()>=cap_retry:
                    try:
                        stamp,market,groups,lag=await asyncio.to_thread(nse_caps.load,DATA,cutoff)
                    except Exception:
                        self.ready=False
                        if self.names:self.update([])
                        self.error='NSE market caps unavailable · retrying in 5 min'
                        await asyncio.sleep(300)
                        continue
                    if self.error.startswith('NSE market caps unavailable'):key=None
                    cap_retry=time.time()+900 if lag else math.inf
                    if self.capDate!=stamp:key=None
                    self.capDate=stamp;self.market=market
                if phase!=key:
                    self.ready=False;self.done=0;self.error='';self.status='Checking NSE market caps'
                    self.sessions={};self.last=None;self.unavailable=[];self.checked=0
                    # Keep the existing subscription set until replacement names are ready.
                    try:cached=json.loads(self.cache.read_text())
                    except (OSError,ValueError):cached={}
                    self.universe(groups)
                    prior={s:b for s,b in cached.get('hist',{}).items() if s in self.caps}
                    rebuild=cached.get('scope')!='nse-cap-v1'
                    self.hist={}
                    if not rebuild and cached.get('cutoff')==cutoff and cached.get('date')==str(day):
                        self.hist={s:list(b) for s,b in prior.items() if s in self.caps and b and b[-1][0]<=cutoff}
                        if len(self.hist)==len(self.names):
                            self.evaluate(cutoff,day)
                            self.done=len(self.hist)
                    self.historySource='Checking NSE';self.exchangeDate=None
                    self.status='Updating completed daily history'
                    def progress(i,total):self.status=f'NSE daily reports {i} / {total}'
                    try:reports=await exchange.refresh({} if rebuild else prior,self.names,now,progress)
                    except Exception:reports={}
                    self.exchangeDate=max(reports,default=None)
                    # If a weekday archive is missing, do not assume a holiday.
                    # Check broker history before accepting an older last session.
                    expected=day if minutes>=950 else day-timedelta(days=1)
                    while expected.weekday()>4:expected-=timedelta(days=1)
                    nse=nse_daily.merge({} if rebuild else prior,reports,self.names,day) if reports else {}
                    recent=self.exchangeDate and self.exchangeDate>=str(expected)
                    same=cached.get('cutoff')==cutoff
                    scope='nse-cap-v1' if recent or not rebuild else 'pending'
                    arriving={s:b[-1] for s,b in self.hist.items() if b and b[-1][0]>cutoff}
                    self.hist={s:b for s,b in prior.items() if same and s in self.caps and b
                               and b[-1][0]>=str(expected) and not recent}
                    if recent:
                        self.hist.update(nse)
                        self.historySource=f'NSE {self.exchangeDate} · {len(nse)}/{len(self.names)} merged'
                        if len(nse)<len(self.names):self.historySource+=' + FYERS checks'
                    else:
                        self.historySource='FYERS fallback · NSE pending'
                    for s,bar in arriving.items():
                        if s in self.hist and self.hist[s][-1][0]<bar[0]:self.hist[s]=self.hist[s]+[bar]
                    # Retain validated overlapping history for incremental broker requests.
                    # Failed NSE continuity needs a clean broker window.
                    if recent:prior={s:b for s,b in prior.items() if s in nse}
                    elif reports:
                        prior.update(nse)
                    key=phase;retry=0;reconcile=time.time()+900
                if time.time()>=reconcile and (not self.exchangeDate or self.exchangeDate<str(expected)):
                    # Preserve the current live feed while waiting for the official file.
                    reconcile=time.time()+900
                    try:reports=await exchange.refresh({s:[b for b in bars if b[0]<=cutoff] for s,bars in self.hist.items()},self.names,now)
                    except Exception:reports={}
                    if reports and max(reports)>=str(expected):
                        key=None
                        continue
                if time.time()>=retry:
                    self.status='Checking daily candles';self.done=len(self.hist)
                    if (not self.exchangeDate or self.exchangeDate<cutoff) and retry and minutes>=950 and day.weekday()<5 and any(d==cutoff for d in self.sessions.values()):
                        # Later broker corrections may fill an initially delayed close.
                        for symbol,bars in list(self.hist.items()):
                            if bars[-1][0]<cutoff:
                                prior[symbol]=bars
                                del self.hist[symbol]
                    retry_stale=bool(self.exchangeDate and self.exchangeDate>=str(expected) or
                                     str(expected) in self.sessions.values())
                    for i,s in enumerate(self.names):
                        existing=self.hist.get(s)
                        # A merged but stale symbol is still incomplete. Retry it
                        # without discarding the last valid candles or short IPOs.
                        if existing and (not retry_stale or existing[-1][0]>=str(expected)):continue
                        self.status=f'FYERS history · checking {i+1}/{len(self.names)}'
                        try:bars=await self.history(api,s,now,existing or prior.get(s))
                        except Pause:raise
                        except (OSError,ValueError,KeyError,TypeError):bars=[]
                        old=cached.get('hist',{}).get(s)
                        if bars and (not old or bars[-1][0]>=old[-1][0]):self.hist[s]=bars
                        elif old and old[-1][0]>=str(expected):self.hist[s]=old
                        self.done=len(self.hist)
                        if i%100==99:
                            completed={k:[x for x in v if x[0]<=cutoff] for k,v in self.hist.items()}
                            stored={**{k:v for k,v in cached.get('hist',{}).items()},**completed}
                            await asyncio.to_thread(nse_daily.atomic,self.cache,dict(scope=scope,date=str(day),cutoff=cutoff,groups=self.groups,hist=stored))
                    completed={k:[x for x in v if x[0]<=cutoff] for k,v in self.hist.items()}
                    # A failed refresh must not erase the last good cache on disk.
                    stored={**{s:b for s,b in cached.get('hist',{}).items()},**completed}
                    await asyncio.to_thread(nse_daily.atomic,self.cache,dict(scope=scope,date=str(day),cutoff=cutoff,groups=self.groups,hist=stored))
                    cached['hist']=stored
                    retry=time.time()+900
                if nse_daily.cutoff(datetime.now(IST))!=cutoff:continue
                self.evaluate(cutoff,day)
                self.checked=int(time.time())
                if self.unavailable:
                    self.error='Incomplete history for '+', '.join(self.unavailable)+'. Retrying.'
                    for cap in self.unavailable:
                        for s in self.groups[cap]:
                            if self.hist.get(s) and self.hist[s][-1][0]<str(expected):self.hist.pop(s,None)
                    retry=0;await asyncio.sleep(300);continue
                self.status='Daily scan complete';self.error=''
                if now.weekday()<5 and 555<=minutes<950:
                    for row in list(self.rows):
                        # Streamed plans already have day OHLC. Reserve quota for broad quotes.
                        if row['entry'] and self.hist[row['s']][-1][0]==str(day) and row['s'] in self.selected:continue
                        s=row['s'];bars=await self.history(api,s,now,[b for b in self.hist[s] if b[0]<=cutoff])
                        if bars and bars[-1][0]>=self.hist[s][-1][0]:
                            if bars[-1][0]==self.hist[s][-1][0] and bars[-1][5]<self.hist[s][-1][5]:continue
                            self.hist[s]=bars
                    self.evaluate(cutoff,day)
                await asyncio.sleep(90)
            except Pause as e:
                self.error=str(e);await asyncio.sleep(600)
            except Exception:
                self.error='NSE or FYERS data unavailable. Retrying in 60 seconds.'
                await asyncio.sleep(60)
