"""Signal rules use completed candles and dated inputs only."""
from collections import defaultdict,deque
from datetime import datetime,timezone,timedelta
from statistics import mean
import csv,math,re

IST=timezone(timedelta(hours=5,minutes=30))
SYMBOL=re.compile(r'[A-Z0-9][A-Z0-9&_.-]{0,34}')
def date(t):return datetime.fromtimestamp(t,IST).date().isoformat()
def earnings(path):
    reports=defaultdict(list)
    if not path.exists():return reports
    with path.open(encoding='utf-8-sig',newline='') as f:
        data=csv.DictReader(f)
        if not {'Symbol','Reported','Actual','Estimate'}<=set(data.fieldnames or []):raise ValueError('EPS headers')
        for r in data:
            try:
                s=r['Symbol'].strip().upper()
                when=datetime.strptime(r['Reported'],'%Y-%m-%d').date()
                a=float(r['Actual']);e=float(r['Estimate'])
                if SYMBOL.fullmatch(s) and e>0 and math.isfinite(a/e):
                    reports[s].append((when,round(100*(a/e-1),4)))
            except (ValueError,TypeError,AttributeError):continue
    for events in reports.values():events.sort()
    return reports

def eps_for(events,s,t):
    # Exclude same-day reports because the file does not include announcement time.
    day=datetime.fromtimestamp(t,IST).date()
    for d,v in reversed(events.get(s,())):
        if d<day:return v if (day-d).days<=30 else None
    return None

def evaluate(a,eps=None,threshold=15):
    if len(a)<21:return [],0
    window=list(a)[-21:]
    prev=window[:-1];b=window[-1];p=prev[-1]
    vol=mean(x['v'] for x in prev)
    rv=b['v']/vol if vol else 0
    peak=max(x['h'] for x in prev)
    close=b['c'];signals=[]
    if close>peak and rv>=1.5:signals.append('Volume breakout')
    if 0.05<=1-p['c']/peak<=0.15 and close>p['h']:
        signals.append('Pullback recovery')
    if b['o']<=p['c']*.98 and close>p['h']:signals.append('Gap reclaim')
    def rsi(x):
        changes=[r['c']-l['c'] for l,r in zip(x,x[1:])]
        absolute=sum(map(abs,changes))
        return 100*sum(max(v,0) for v in changes)/absolute if absolute else 50
    if rsi(window[-16:-1])<30<=rsi(window[-15:]):signals.append('RSI recovery')
    if eps is not None and eps>=threshold and close>p['h'] and rv>=1.2:
        signals.append('EPS momentum')
    return signals,round(rv,2)

def plan(entry):return {'entry':entry,'sl':entry*.95,'target':entry*1.10}
def contiguous(bars,step=300):
    return all(b['t']-a['t']==step for a,b in zip(bars,bars[1:]))
def backtest(series,reports,threshold,hold=10,require_contiguous=False):
    trades=[]
    for s,a in series.items():
        busy={}
        for i in range(20,len(a)-hold):
            if require_contiguous and not contiguous(a[i-20:i+hold+1]):continue
            rules,_=evaluate(a[i-20:i+1],eps_for(reports,s,a[i]['t']),threshold)
            for rule in rules:
                if busy.get(rule,-1)>i:continue
                start=a[i+1];entry=start['o'];levels=plan(entry)
                sl=levels['sl'];tp=levels['target']
                for j in range(i+1,i+hold+1):
                    b=a[j]
                    if b['o']<=sl or b['o']>=tp:exit=b['o']
                    elif b['l']<=sl:exit=sl
                    elif b['h']>=tp:exit=tp
                    elif j==i+hold:exit=b['c']
                    else:continue
                    busy[rule]=j
                    trades.append(dict(s=s,rule=rule,signal=a[i]['t'],start=start['t'],**levels,
                        end=b['t'],exit=exit,outcome='SL' if exit<=sl else 'Target HIT' if exit>=tp else 'Time',
                        net=round(100*(exit/entry-1)-.30,5)))
                    break
    return trades

def summary(trades):
    by=defaultdict(list)
    for t in trades:by[t['rule']].append(t)
    return [dict(rule=rule,n=len(ts),stocks=len({x['s'] for x in ts}),
        win=100*sum(x['net']>0 for x in ts)/len(ts),avg=mean(x['net'] for x in ts),
        target=sum(x['outcome']=='Target HIT' for x in ts),sl=sum(x['outcome']=='SL' for x in ts))
        for rule,ts in by.items()]
