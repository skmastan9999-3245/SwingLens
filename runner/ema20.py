"""One daily setup. All FYERS data stays on the paired computer."""
import asyncio, csv, io, json, math, os, time, urllib.request
from collections import Counter
from datetime import datetime,timedelta
from statistics import mean
from feeds import DATA, ROOT
from market_common import IST,SYMBOL

GROWTH=json.loads((ROOT/'growth.json').read_text())
LIST='https://www.niftyindices.com/IndexConstituent/ind_niftysmallcap250list.csv'
def constituents():
    with urllib.request.urlopen(urllib.request.Request(LIST,headers={'User-Agent':'Mozilla/5.0'}),timeout=15) as res:
        rows=csv.DictReader(io.StringIO(res.read(300000).decode('utf-8-sig')))
        names={r['Symbol'].strip() for r in rows if r.get('Series','EQ').strip()=='EQ'}
    if not 240<=len(names)<=255 or not all(SYMBOL.fullmatch(s) for s in names):
        raise ValueError('Incomplete index')
    return sorted(names)

def candles(rows):
    out={}
    for t,o,h,l,c,v in rows:
        if not all(math.isfinite(x) for x in (o,h,l,c,v)) or not (0<l<=min(o,c)<=max(o,c)<=h and v>0):continue
        day=datetime.fromtimestamp(t,IST).date().isoformat()
        out[day]=[day,o,h,l,c,v]
    return [out[d] for d in sorted(out)]

def setup(b,ema,i):
    # i is a completed signal day. Five consolidation sessions end at i-1.
    k=i-6
    return (i>=99 and b[k][4]>b[k-20][4] and ema[k]>ema[k-5]
            and max(x[2] for x in b[k+1:i])/min(x[3] for x in b[k+1:i])<=1.08
            and abs(b[i-1][4]/b[k][4]-1)<=.03
            and b[i-1][4]>ema[i-1] and b[i][4]<ema[i]
            and all(abs(b[j][4]/b[j-1][4]-1)<=.35 for j in range(i-53,i+1)))

def scan(hist,eligible,cutoff,total):
    # Use common trading dates and exclude today's unfinished candle.
    counts=Counter(x[0] for b in hist.values() for x in b if x[0]<=cutoff)
    dates=sorted(d for d,n in counts.items() if n>total*.8)
    if len(dates)<100:return [],None
    last=dates[-1]
    if any(d>last and n>10 for d,n in counts.items()):return [],None
    close={s:{x[0]:x[4] for x in b} for s,b in hist.items()}
    returns={}
    for i in range(max(20,len(dates)-30),len(dates)):
        ds=dates[i-20:i+1]
        returns[ds[-1]]={s:m[ds[-1]]/m[ds[0]]-1 for s,m in close.items()
            if all(d in m for d in ds) and all(abs(m[d]/m[p]-1)<=.35 for p,d in zip(ds,ds[1:]))}
    rows=[]
    for s in sorted(set(hist)&set(eligible)):
        b=hist[s]
        if not b or last not in close[s]:continue
        ema=[]
        for x in b:ema.append(x[4] if not ema else ema[-1]+2/21*(x[4]-ema[-1]))
        for i in range(max(99,len(b)-31),len(b)):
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
            if sum(x[0]<=cutoff for x in after)>=30:continue
            target=round(entry*1.14,8) if entry else None
            stop=round(entry*.93,8) if entry else None
            if any(x[3]<=stop or x[2]>=target for x in after):continue
            rows.append(dict(s=s,industry=eligible[s],signal=day,entry=entry,opened=after[0][0] if entry else None,
                target=target,stop=stop,age=len(after),close=b[i][4],ema=ema[i],
                bars=[[*x,ema[j]] for j,x in enumerate(b) if j>=len(b)-75]))
            break
    return sorted(rows,key=lambda r:(r['signal'],r['s']),reverse=True),last

class Pause(Exception):pass

class Lens:
    def __init__(self,prime):
        self.limit=250 if prime else 100
        self.selected=[];self.rows=[];self.names=[];self.done=0;self.last=None
        self.status='Loading Smallcap 250';self.error='';self.ready=False
        self.cache=DATA/'ema20-daily.json'
        self.exited=set();self.hist={}
    def update(self,rows):
        self.rows=[r for r in rows if (r['s'],r['signal']) not in self.exited]
        self.selected=[r['s'] for r in self.rows[:self.limit]]
    def daily_tick(self,s,t,o,h,l,c,v):
        day=datetime.fromtimestamp(t,IST).date().isoformat()
        if not self.last or day<=self.last or s not in self.hist or s not in self.selected:return
        if not (0<l<=min(o,c)<=max(o,c)<=h and v>0):return
        bar=[day,o,h,l,c,v]
        history=self.hist[s]
        if history[-1][0]==day:history[-1]=bar
        elif history[-1][0]<day:history.append(bar)
        else:return
        for row in self.rows:
            if row['s']!=s:continue
            if row['entry'] is None:
                if abs(o/row['close']-1)>.35:
                    self.exited.add((s,row['signal']));self.update(self.rows);return
                row.update(entry=o,opened=day,target=round(o*1.14,8),stop=round(o*.93,8))
            if l<=row['stop'] or h>=row['target']:
                self.exited.add((s,row['signal']));self.update(self.rows);return
            bars=row['bars']
            if bars[-1][0]==day:bars.pop()
            else:row['age']+=1
            bars.append([*bar,bars[-1][6]+2/21*(c-bars[-1][6])])
            break
    def tick(self,s,t,price):
        for row in self.rows:
            if row['s']==s and row['entry'] and datetime.fromtimestamp(t,IST).date().isoformat()>=row['opened']:
                if price<=row['stop'] or price>=row['target']:
                    self.exited.add((s,row['signal']));self.update(self.rows)
                break
    def snapshot(self,hub):
        now=time.time();plans=[]
        for r in self.rows:
            q=hub.quotes.get(r['s'])
            fresh=q and r['s'] in hub.active and hub.quote_view(r['s'],q,now)['fresh']
            plans.append({**r,'live':bool(fresh),'price':q['price'] if fresh else None,'tick':q['t'] if q else None})
        return dict(rows=plans,asof=self.last,status=self.status,error=self.error,ready=self.ready,
                    total=len(self.names),done=self.done,subscribed=len(self.selected),limit=self.limit)
    async def history(self,api,s,now):
        await asyncio.sleep(1.4)
        date=now.date()
        quota=DATA/'ema-budget.json'
        state=json.loads(quota.read_text()) if quota.exists() else {}
        if state.get('date')!=str(date):state={'date':str(date),'count':0}
        if state['count']>=4200:raise Pause('Daily data budget reached. Retry tomorrow.')
        state['count']+=1
        temp=quota.with_suffix('.tmp');temp.write_text(json.dumps(state));temp.replace(quota)
        res=await asyncio.to_thread(api.history,data={'symbol':'NSE:'+s+'-EQ','resolution':'D','date_format':'1',
            'range_from':str(date-timedelta(days=345)),'range_to':str(date),'cont_flag':'1'})
        if str(res.get('code')) in ('-16','-17','-8','401','403','-401','-403'):
            raise Pause('FYERS access expired or denied. Reconnect FYERS.')
        if str(res.get('code')) in ('429','-429'):raise Pause('FYERS rate limit. Waiting before retry.')
        if res.get('s')!='ok':return []
        return candles(res.get('candles',[]))
    async def run(self):
        from fyers_apiv3 import fyersModel
        app,token=os.environ['FYERS_ACCESS_TOKEN'].split(':',1)
        api=fyersModel.FyersModel(client_id=app,token=token,is_async=False,log_path=str(DATA))
        key=None;hist={};retry=0
        while True:
            now=datetime.now(IST);day=now.date();minutes=60*now.hour+now.minute
            cutoff=str(day if minutes>=950 else day-timedelta(days=1))
            phase=(str(day),cutoff)
            try:
                if phase!=key:
                    self.ready=False;self.done=0;self.error='';self.status='Checking Smallcap 250 membership'
                    self.update([])
                    try:cached=json.loads(self.cache.read_text())
                    except (OSError,ValueError):cached={}
                    if cached.get('date')==str(day):self.names=cached['names']
                    else:self.names=await asyncio.to_thread(constituents)
                    hist=cached.get('hist',{}) if cached.get('cutoff')==cutoff else {}
                    hist={s:b for s,b in hist.items() if s in self.names and b}
                    key=phase;retry=0;self.hist=hist
                if time.time()>=retry:
                    self.status='Checking daily candles';self.done=len(hist)
                    for s in self.names:
                        if s in hist:continue
                        bars=await self.history(api,s,now)
                        if bars:hist[s]=bars
                        self.done+=1
                        if self.done%20==0 or self.done==len(self.names):
                            tmp=self.cache.with_suffix('.tmp')
                            tmp.write_text(json.dumps(dict(date=str(day),cutoff=cutoff,names=self.names,hist=hist)))
                            tmp.replace(self.cache)
                    retry=time.time()+900
                rows,last=scan(hist,GROWTH,cutoff,len(self.names))
                if not last or (day-datetime.fromisoformat(last).date()).days>5:
                    self.update([]);self.ready=False;self.error='Insufficient recent FYERS history. Retrying.'
                    retry=0;hist={};await asyncio.sleep(300);continue
                self.last=last
                if now.weekday()<5 and 555<=minutes<950:
                    for row in rows:
                        s=row['s'];bars=await self.history(api,s,now)
                        if bars and bars[-1][0]>=hist[s][-1][0]:
                            if bars[-1][0]==hist[s][-1][0] and bars[-1][5]<hist[s][-1][5]:continue
                            hist[s]=bars
                    rows,self.last=scan(hist,GROWTH,cutoff,len(self.names))
                self.update(rows);self.ready=True;self.done=len(hist)
                self.status='Daily scan complete';self.error=''
                await asyncio.sleep(90)
            except Pause as e:
                self.error=str(e);await asyncio.sleep(600)
            except Exception:
                self.error='Index or FYERS data unavailable. Retrying in 60 seconds.'
                await asyncio.sleep(60)
