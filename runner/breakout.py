"""Breakout Stocks: closed-bar setups and read-only intraday observations."""
import asyncio, math
from datetime import datetime
from market_common import IST,SYMBOL
from scan_cache import signature
from geetha import manage,update_day

def avg(rows,k):
    return sum(r[k] for r in rows)/len(rows)

def context(rows):
    """Two bars on each side confirm a swing. Never inspect later candles."""
    turns=[]
    for i in range(2,len(rows)-2):
        r=rows[i]
        around=rows[i-2:i]+rows[i+1:i+3]
        high=all(r[2]>x[2] for x in around)
        low=all(r[3]<x[3] for x in around)
        if high==low:continue
        price=r[2 if high else 3]
        if turns and turns[-1][2]==high:
            if (price-turns[-1][1])*(1 if high else -1)<=0:continue
            turns.pop()
        turns.append([r[0],price,high])
    if len(turns)<4:return '',[]
    pts=[t[:2] for t in turns[-6:]]
    prices=[t[1] for t in pts]
    direction='Bearish' if turns[-1][2] else 'Bullish'
    if len(pts)==6:
        sign=1 if turns[-1][2] else -1
        x,a,b,c,d,e=[v*sign for v in prices]
        if x<b<a<d<c<e and c-b>=min(a-x,e-d):
            return 'Impulse-like',pts
    a,b,c,d=prices[-4:]
    if not abs(a-b) or not abs(b-c):return '',[]
    bc=abs(b-c)/abs(a-b)
    if len(pts)>=5 and .33<=bc<=.94:
        x=prices[-5]
        if x!=a:
            ab=abs(a-b)/abs(x-a)
            ad=abs(a-d)/abs(x-a)
            for name,lo,hi,target in [('Gartley',.57,.67,.786),('Bat',.35,.54,.886),
                                     ('Butterfly',.73,.83,1.27),('Crab',.35,.67,1.618)]:
                if lo<=ab<=hi and abs(ad-target)<=.06:
                    return direction+' '+name+'-like',pts[-5:]
    if .35<=bc<=.94 and any(abs(abs(c-d)/abs(a-b)-k)<.07 for k in (1,1.27,1.618)):
        return direction+' ABCD-like',pts[-4:]
    return '',[]

def classic_candidate(symbol,cap,b,day=None):
    # All geometry comes from completed candles. The same projected pivot
    # serves both the next-session tick detector and the daily-close model.
    if len(b)<15:return
    edge=b[-15:]
    hi=max(edge,key=lambda r:r[2])
    floor=min(edge,key=lambda r:r[3])
    pivot=hi[2]
    support=min(r[3] for r in b[-5:])
    baseline=avg(b[-50:],5)
    if baseline<=0 or support>=pivot:return
    tight=max(r[2] for r in b[-5:])/support-1
    span=pivot/floor[3]-1
    left=edge[0]; points=[]; curves=[]; kind=''
    # Rounded base with two rims, recovery and an optional shallower handle.
    for size in (105,65,36):
        if len(b)<size:continue
        part=b[-size:]
        rim=max(part[:size//3],key=lambda r:r[2])
        bottom=min(part[size//3:-10],key=lambda r:r[3])
        right=max(part[-12:],key=lambda r:r[2])
        if not (.08<=1-bottom[3]/rim[2]<=.38 and .96<=right[2]/rim[2]<=1.035):continue
        if bottom[3]>min(r[3] for r in part)*1.02:continue
        if max(r[2] for r in part)>max(rim[2],right[2])*1.015:continue
        handle=part[part.index(right)+1:]
        pivot=max(rim[2],right[2])
        left=rim
        curves=[[rim[0],rim[2],bottom[0],bottom[3],right[0],right[2]]]
        kind='Rounded base'
        if 3<=len(handle)<=11:
            dip=min(handle,key=lambda r:r[3])
            if (bottom[3]+right[2])/2<dip[3]<right[2]*.985 and b[-1][4]>dip[3]*1.01:
                kind='Cup & handle'
                curves.append([right[0],right[2],dip[0],dip[3],b[-1][0],b[-1][4]])
        break
    if not kind:
        # Two wick contacts, with no intervening close above the upper line.
        j=max(range(6),key=lambda i:edge[i][2])
        k=max(range(j+4,15),key=lambda i:(edge[i][2]-edge[j][2])/(i-j))
        m=(edge[k][2]-edge[j][2])/(k-j)
        u=min(range(6),key=lambda i:edge[i][3])
        w=min(range(u+4,15),key=lambda i:(edge[i][3]-edge[u][3])/(i-u))
        n=(edge[w][3]-edge[u][3])/(w-u)
        top=edge[j][2]+m*(15-j)
        bot=edge[u][3]+n*(15-u)
        valid=bot<top and top>support and all(r[2]<=edge[j][2]+m*(i-j)+.001*pivot for i,r in enumerate(edge) if i>=j)
        pole=len(b)>=30 and edge[0][4]>=1.12*min(r[3] for r in b[-30:-15])
        if valid and span<.28:
            if m<0<n and pole:kind='Bullish pennant'
            elif m<n<0 and m<-.001*pivot:kind='Falling wedge'
            elif m>0>n and span>.08:kind='Broadening wedge'
            elif m<-.001*pivot and n>=0:kind='Falling trendline'
            elif abs(m)<.001*pivot and n>.0005*pivot:kind='Ascending triangle'
            if kind:
                points=[[edge[j][0],edge[j][2],day,top],[edge[u][0],edge[u][3],day,bot]]
                pivot=top
        if not kind and span<=.18 and tight<=.075:
            kind='Short-history base' if len(b)<30 else 'Tight range'
        if not kind:return
    if support>=pivot:return
    # A support sweep must recover the old low on the same candle.
    old=min(r[3] for r in edge[:-5])
    sweep=next(([r[0],r[3]] for r in edge[-5:] if r[3]<old<r[4]),None)
    return dict(s=symbol,cap=cap,breakout=True,kind=kind,
        start=[left[0],left[2]],peak=[hi[0],hi[2]],pivot=pivot,support=support,
        baseline=baseline,period=min(len(b),50),tight=100*tight,curves=curves,lines=points,
        floor=floor[3],sweep=sweep,box=b[-5][0],boxHigh=max(r[2] for r in b[-5:]))

def classic(symbol,cap,rows):
    if len(rows)<16:return
    b=rows[:-1]
    day,o,h,l,c,v=rows[-1][:6]
    if min(c,l,v)<=0 or h<=l:return
    # Preserve the original daily classifier's two price gates.
    high=max(r[2] for r in b[-15:])
    if not .78*high<=c<=1.08*high:return
    p=classic_candidate(symbol,cap,b,day)
    if not p:return
    pivot,support=p['pivot'],p['support']
    if not .88*pivot<=c<=1.05*pivot:return
    ratio=v/p['baseline']
    strong=c>o and c>=l+.70*(h-l)
    trend=c>avg(b[-20:],4) and (len(b)<50 or c>avg(b[-50:],4))
    crossed=b[-1][4]<=pivot<c
    confirmed=crossed and strong and trend and ratio>=1.4 and c<=1.03*pivot and support>=.88*pivot
    if c>pivot and not confirmed:return
    stage='Breakout' if confirmed else 'Breakout Soon' if c>=.97*pivot and max(r[2] for r in b[-5:])/support-1<=.06 and trend else 'Base'
    hint,swings=context(b[-60:]) if confirmed else ('',[])
    p.pop('baseline')
    return dict(p,stage=stage,asof=day,volume=ratio,close=c,hint=hint,swings=swings,
                preferred=bool(p['sweep'] or ratio>=1.4))

def live_candidates(symbol,cap,b):
    # No current-day OHLC or synthetic bar is used. Classic patterns and
    # descending pullbacks are independent; keep both eligible levels.
    if len(b)<16:return []
    b=b[-105:]
    p=classic_candidate(symbol,cap,b)
    classic_ok=p and .88*p['pivot']<=b[-1][4]<=p['pivot'] and p['support']>=.88*p['pivot']
    return [x for x in (p if classic_ok else None,pullback(symbol,cap,b)) if x]


def pullback(symbol,cap,b,day=None):
    """Project both wick envelopes one candle forward using closed bars only."""
    end=len(b)
    for size in (20,15,10,7,5):
        if end<size+3:continue
        left=end-size
        j=max(range(left,left+max(1,size//3)),key=lambda i:b[i][2])
        peak=b[j][2]
        u=min(range(max(0,j-12),j),key=lambda i:b[i][3])
        low=b[u][3]
        if low<=0 or peak<low*1.15:continue
        floor=min(r[3] for r in b[j+1:])
        if not peak*.70<=floor<=peak*.98:continue
        impulse=avg(b[u:j+1],5)
        quiet=avg(b[-3:],5)
        if not 0<quiet<.8*impulse or avg(b[-50:],5)<=0:continue
        m=max((b[i][2]-peak)/(i-j) for i in range(j+2,end))
        if m>=-.001*peak or b[j+1][2]>peak+m+.001*peak:continue
        pivot=peak+m*(end-j)
        support=min(r[3] for r in b[-5:])
        if pivot<=support or b[-1][4]>pivot-m:continue
        n=min((b[i][3]-low)/(i-u) for i in range(u+1,end))
        lines=[[b[j][0],peak,day,pivot]]
        if n>0:
            # Stop at the last real candle if the projected lines converge.
            if low+n*(end-u)<pivot:lines.append([b[u][0],low,day,low+n*(end-u)])
            else:lines.append([b[u][0],low,b[-1][0],low+n*(end-1-u)])
        return dict(s=symbol,cap=cap,breakout=True,kind='Pullback trendline',
            start=[b[j][0],peak],peak=[b[j][0],peak],pivot=pivot,support=support,
            baseline=avg(b[-50:],5),period=min(len(b),50),curves=[],lines=lines,
            pullbackBars=size,rally=100*(peak/low-1),dry=quiet/impulse)

def setup(symbol,cap,rows):
    old=classic(symbol,cap,rows)
    if len(rows)<16 or old and old['stage']=='Breakout':return old
    day,o,h,l,c,v=rows[-1][:6]
    b=rows[:-1]
    if c<=o or h<=l or min(l,v)<=0:return old
    p=pullback(symbol,cap,b,day)
    if not p or c<=p['pivot']:return old
    ratio=v/p['baseline']
    checks=[]
    if ratio<1.4:checks.append('Volume below 1.4×')
    if c>1.03*p['pivot']:checks.append('Above 3% zone')
    if c<l+.7*(h-l):checks.append('Weak close')
    if c<=avg(b[-20:],4) or len(b)>=50 and c<=avg(b[-50:],4):checks.append('Below average')
    if p['support']<.88*p['pivot']:checks.append('Wide stop')
    return dict(p,stage='Price Break' if checks else 'Breakout',asof=day,
                close=c,volume=ratio,checks=' · '.join(checks),preferred=not checks)

def replay(symbol,cap,bars,history=True):
    records=[]; latest=None; previous=None; last_signal=-100
    # A 30-session cooldown follows each raw trigger. The extra 30 bars make
    # the current scan agree with a longer chart at the right edge.
    for i in range(15 if history else max(15,len(bars)-61),len(bars)):
        p=setup(symbol,cap,bars[max(0,i-105):i+1])
        if not p:
            previous=None
            continue
        if p['stage']=='Breakout':
            prior=last_signal
            last_signal=i
            if i-prior<=30:continue
            p['signal']=p['asof']
            after=bars[i+1:i+31]
            t=manage(p,after)
            previous=None
            if not t:
                records.append(dict(p,review=after[0][0],reason='Open outside entry zone'))
                continue
            if 'day' not in t and len(after)==30:
                t.update(day=after[-1][0],price=after[-1][4],reason='Time exit')
            for row in after[:t.get('age',0)]:
                if row[0]!=t.get('opened') and row[3]<=p['pivot']*1.015 and row[4]>=p['pivot'] and row[3]>=p['pivot']*.97:
                    t['retest']=[row[0],row[3]]
                    t['stage']='Retest'
                    break
            t['review']=t.get('day',bars[-1][0])
            records.append(t)
            if 'day' not in t:latest=t
            continue
        if latest or i-last_signal<=30:continue
        if not history and i<len(bars)-1:continue
        key=(p['stage'],p['kind'])
        p['review']=p['asof']
        if previous==key:records[-1]=p
        else:records.append(p)
        previous=key
        if i==len(bars)-1:latest=p
    return latest,records[::-1]

class LiveJournal:
    """One first-observed crossing per stock/session; local, never an order."""
    def __init__(self,path):
        from broker_vault import read_preferences
        self.path=path
        self.day=''
        self.events={}
        self.error=''
        self.dirty=False;self.writer=None
        try:
            saved=read_preferences(path,{})
            if isinstance(saved,dict):
                self.day=saved.get('day','')
                self.events={e['s']:e for e in saved.get('events',[]) if
                    isinstance(e,dict) and SYMBOL.fullmatch(e.get('s','')) and
                    e.get('asof')==self.day and e.get('stage')=='Live Breakout'}
        except (OSError,ValueError,TypeError,KeyError):
            self.error='Earlier live breakout history unavailable'

    def session(self,t):
        clock=datetime.fromtimestamp(t,IST)
        day=clock.date().isoformat()
        if clock.weekday()>=5 or not 555<=clock.hour*60+clock.minute<930 or day<self.day:return
        if day!=self.day:
            self.day=day
            self.events={}
            self.save()
        return day

    def write(self,payload):
        from broker_vault import save_preferences
        try:
            save_preferences(self.path,payload)
            return ''
        except (OSError,ValueError):
            return 'Live breakout history in memory only'

    def payload(self):
        return dict(day=self.day,events=list(self.events.values()))

    def save(self):
        # Batch disk writes off the quote loop. A graceful stop waits for them.
        self.dirty=True
        try:loop=asyncio.get_running_loop()
        except RuntimeError:
            self.error=self.write(self.payload());self.dirty=False
            return
        if not self.writer or self.writer.done():self.writer=loop.create_task(self.persist())

    async def persist(self):
        while self.dirty:
            await asyncio.sleep(.1)
            self.dirty=False
            self.error=await asyncio.to_thread(self.write,self.payload())
            if self.error:
                self.dirty=True
                return

    async def flush(self):
        if self.writer:await asyncio.gather(self.writer,return_exceptions=True)
        if self.dirty:
            self.error=await asyncio.to_thread(self.write,self.payload())
            self.dirty=bool(self.error)

    def observe(self,s,t,price,volume,candidates,anchor,now):
        if not 0<=now-t<=60 or not math.isfinite(price) or price<=0:return
        day=self.session(t)
        if not day or not anchor or day<=anchor or s in self.events:return
        crossed=[p for p in candidates if price>p['pivot']]
        if not crossed:return
        p=max(crossed,key=lambda p:p['pivot'])
        event=dict(p,stage='Live Breakout',asof=day,tick=t,close=price,
            volume=volume/p['baseline'] if volume is not None and volume>=0 else None,
            checks='First observed intraday break · Not a confirmed entry',
            lines=[[d,v,to or day,y] for d,v,to,y in p['lines']])
        self.events[s]=event
        self.save()

    def view(self):
        return dict(liveDay=self.day,liveEvents=list(self.events.values()),liveLogError=self.error)

def observe(lens,s,t,price,volume,now):
    journal=lens.breakout_live
    # New session clears old events on the first fresh in-session trade, even
    # while history is loading. Keep the last session after market close.
    if not 0<=now-t<=60:return
    if not lens.breakout_triggers:
        journal.session(t)
        return
    state=getattr(lens,'breakout',{})
    if state.get('generation')!=lens.geetha_generation:
        journal.session(t)
        return
    journal.observe(s,t,price,volume,lens.breakout_triggers.get(s,()),state.get('asof'),now)

def closed_crossing(symbol,cap,rows,records,previous):
    """Reconstruct a completed session's pivot touch from daily OHLCV.
    Never infer an exact tick time, fill price or trade from a daily high.
    """
    if len(rows)<17 or rows[-2][0]!=previous:return
    prior=rows[:-1]
    day,o,h,l,c,v=rows[-1][:6]
    if not (0<l<=min(o,c)<=max(o,c)<=h and v>0):return
    # Same cooldown and candidates the live detector had before this session.
    if any(p.get('signal') and prior[-30:][0][0]<=p['signal']<day for p in records):return
    candidates=live_candidates(symbol,cap,prior)
    crossed=[p for p in candidates if h>p['pivot']]
    if not crossed:return
    p=max(crossed,key=lambda p:p['pivot'])
    return dict(p,stage='Live Breakout',asof=day,evidence='daily-high',sessionHigh=h,
        close=c,volume=v/p['baseline'],checks='Completed session high crossed pivot · Exact time unknown · Not an entry',
        lines=[[d,val,to or day,y] for d,val,to,y in p['lines']])


async def run(lens,state):
    try:
        previous=max((b[0] for symbol in lens.caps for b in lens.hist.get(symbol,[]) if b[0]<state['asof']),default=None)
        for symbol,cap in list(lens.caps.items()):
            if lens.breakout is not state:return
            rows=[r[:6] for r in lens.hist.get(symbol,[]) if r[0]<=state['asof']]
            if len(rows)<16 or rows[-1][0]!=state['asof']:
                state['missing']+=1
                reason='No history' if not rows else 'Stale close' if rows[-1][0]!=state['asof'] else 'Fewer than 16 candles'
                state['historyProblems'].append(dict(s=symbol,reason=reason,bars=len(rows),last=rows[-1][0] if rows else None))
            else:
                latest,records=await asyncio.to_thread(replay,symbol,cap,rows,False)
                if lens.breakout is not state or state['generation']!=lens.geetha_generation:return
                closed=closed_crossing(symbol,cap,rows,records,previous)
                if closed:state['closedCrossings'].append(closed)
                if latest:
                    state['rows' if latest.get('signal') else 'watching'].append(latest)
                    # A tick may already have arrived while the background scan ran.
                    # Only evaluate the session immediately following the last closed bar.
                    history=lens.hist.get(symbol,[])
                    if (latest.get('signal') and len(history)>=2 and
                            history[-2][0]==state['asof']<history[-1][0]):
                        update_day(lens,symbol,history[-1][:6],state)
                if not any(p.get('signal') and p['signal']>=rows[-30:][0][0] for p in records):
                    triggers=live_candidates(symbol,cap,rows)
                    if triggers:
                        state['triggers'].extend(triggers)
                        if hasattr(lens,'breakout_triggers'):lens.breakout_triggers[symbol]=triggers
                since=rows[max(0,len(rows)-30)][0]
                state['exits'].extend(p for p in records if p.get('day') and p['day']>=since)
            state['done']+=1
        state['complete']=True
        state['status']='Scan complete' if not state['missing'] else 'Partial scan'
    except Exception:
        state['status']='Scan interrupted · retry pending'
        state['retry']=asyncio.get_running_loop().time()+30
    finally:state['busy']=False

def snapshot(lens):
    if not lens or not lens.ready or not lens.last:return dict(status=getattr(lens,'status','Waiting for daily history'))
    state=getattr(lens,'breakout',{})
    if (state.get('generation')!=lens.geetha_generation or state.get('asof')!=lens.last or
            state.get('retry',float('inf'))<=asyncio.get_running_loop().time()):
        old=getattr(lens,'breakout_task',None)
        if old:old.cancel()
        lens.breakout_triggers={}
        state=lens.breakout=dict(generation=lens.geetha_generation,asof=lens.last,status='Scanning bases and volume',
            busy=True,complete=False,total=len(lens.caps),done=0,missing=0,rows=[],watching=[],exits=[],triggers=[],closedCrossings=[],historyProblems=[])
        lens.breakout_task=asyncio.create_task(run(lens,state))
    return state

async def history(lens,s,markers):
    if not lens or not lens.known(s) or not lens.last:return {'error':'Waiting for daily history'}
    source=lens.hist.get(s) or lens.extra_history.get(s,(0,[]))[1]
    if not source:return {'error':'Load the daily chart first'}
    page=await lens.chart_history(s,source,'D')
    bars=[r[:6] for r in page['bars'] if r[0]<=lens.last]
    key=signature('breakout-2',bars,lens.caps.get(s))
    slot='breakout:'+s
    records=await asyncio.to_thread(lens.scans.read,slot,key)
    if records is None:
        _,records=await asyncio.to_thread(replay,s,lens.caps.get(s,'NSE'),bars)
        await asyncio.to_thread(lens.scans.write,slot,key,records)
    return dict(records=records,partial=len(bars)<16,bars=[] if markers else page['bars'])
