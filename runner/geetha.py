"""VWAP - Geetha. Daily VCP model, isolated from EMA20 and order routing."""
import asyncio
from scan_cache import ScanCache,signature
import math
import time
from datetime import date, datetime, timedelta
from statistics import mean
from market_common import IST

NAME='VWAP - Geetha'
WINDOW=60

def base(b,compact=False):
    """Completed bars strictly before the breakout. Return actual chart anchors."""
    if len(b)<(24 if compact else 80):return
    # Find the most recent impulse high followed by a flag or a wider VCP.
    hi=max(range(max(7,len(b)-45),len(b)-5),key=lambda i:b[i][2])
    peak=b[hi]
    if max(x[2] for x in b[-5:])>peak[2]*1.03:return
    start=min(range(max(3,hi-32),hi),key=lambda i:b[i][3])
    rally=peak[2]/b[start][3]-1
    if rally<.15:return
    waves=b[hi:]
    size=len(waves)
    n=3 if size>=12 else 2
    parts=[waves[i*size//n:(i+1)*size//n] for i in range(n)]
    lows=[min(p,key=lambda x:x[3]) for p in parts]
    highs=[max(p,key=lambda x:x[2]) for p in parts]
    ranges=[h[2]/l[3]-1 for h,l in zip(highs,lows)]
    selling=[mean(x[5] for x in ([r for r in p if r[4]<r[1]] or p)) for p in parts]
    average=mean(x[5] for x in b[-50:])
    tight=b[-3:]
    pivot=max(x[2] for x in b[-5:])
    support=min(x[3] for x in b[-5:])
    if not (average>0 and .02<=1-min(x[3] for x in lows)/peak[2]<=.30
            and ranges[-1]<ranges[0]*.8 and ranges[-1]<=.1
            and all(y<x for x,y in zip(selling,selling[1:]))
            and mean(x[5] for x in tight)<.8*average
            and max(x[2]/x[3]-1 for x in tight)<=.045
            and b[-1][4]>=.95*pivot and .90*pivot<=support<pivot
            and not any(x[4]<x[1] and x[5]>=1.4*average for x in b[-5:])):return
    return dict(pivot=pivot,support=support,rally=rally*100,days=hi-start,
        start=[b[start][0],b[start][3]],peak=[peak[0],peak[2]],
        waves=[[p[0][0],l[0],l[3],p[-1][0]] for p,l in zip(parts,lows)],
        pullback=100*(1-min(x[3] for x in lows)/peak[2]),avg=average,
        preferred=lows[-1][3]>lows[0][3] and peak[2]>max(x[2] for x in b[start-3:hi]),
        dry=mean(x[5] for x in tight)/average)

def forming(b,compact=False):
    """Early stages describe price action only. They are not entries."""
    if len(b)<(24 if compact else 80):return
    i=max(range(max(7,len(b)-45),len(b)),key=lambda i:b[i][2])
    j=min(range(max(0,i-32),i),key=lambda j:b[j][3])
    peak,start=b[i],b[j]
    rally=peak[2]/start[3]-1
    leg=b[i:]
    pull=1-min(x[3] for x in leg)/peak[2]
    if rally<.15 or pull>.30:return
    if len(leg)<=5 and b[-1][4]>=.93*peak[2] and b[-1][4]>b[-11][4]:
        stage='Rally'
    elif len(leg)>=6 and .02<=pull and b[-1][4]>=.80*peak[2]:
        stage='Consolidation'
    else:return
    pivot=max(x[2] for x in leg[-5:])
    return dict(stage=stage,asof=b[-1][0],rally=100*rally,days=i-j,start=[start[0],start[3]],
        peak=[peak[0],peak[2]],pullback=100*pull,pivot=pivot,support=min(x[3] for x in leg),
        dry=mean(x[5] for x in b[-3:])/mean(x[5] for x in b[-50:]),waves=[])

def trend(b,market):
    if len(b)<220:return
    last=b[-1][0]
    since=str(date.fromisoformat(last)-timedelta(days=364))
    if b[0][0]>since or last not in market:return
    # Reject gaps in the benchmark comparison and insufficient listing history.
    dates=[d for d in market if d<=last]
    if len(dates)<64 or [x[0] for x in b[-64:]]!=dates[-64:]:return
    c=[r[4] for r in b]
    dma=[mean(c[-n:]) for n in (50,150,200)]
    index=[market[d] for d in dates]
    rs=100*(c[-1]/c[-64]-index[-1]/index[-64])
    high=max(x[2] for x in b if x[0]>since)
    if (c[-1]>dma[0]>dma[1]>dma[2]>mean(c[-220:-20]) and c[-1]>=.75*high
            and rs>0 and index[-1]>mean(index[-50:])>mean(index[-60:-10])):
        return dict(dma=dma,rs=rs,high52=high)

def breakout(bar,p):
    _,o,h,l,c,v=bar
    return p['pivot']<c<=1.03*p['pivot'] and c>o and c-l>=.7*(h-l) and v>=1.4*p['avg']

def manage(plan,bars):
    """Every revised stop applies from the following session, never retroactively."""
    p=dict(plan)
    if not bars:return p
    entry=bars[0][1]
    if not p['pivot']<=entry<=1.03*p['pivot']:return None
    risk=entry-p['support']
    if risk<=0:return None
    p.update(entry=entry,opened=bars[0][0],stop=p['support'],target=entry+2*risk,
             third=entry+3*risk,trail=[],partial=None)
    for i,(day,o,h,l,c,v) in enumerate(bars):
        p['age']=i+1
        if l<=p['stop']:
            p.update(day=day,price=min(o,p['stop']),reason='Trailing stop' if p['trail'] else 'Stop')
            break
        if not p['partial'] and h>=p['target']:
            p['partial']=day
        if c<p['pivot']:
            p.update(day=day,price=c,reason='Failed breakout');break
        if i==2 and not p['partial'] and max(r[4] for r in bars[:3])<=max(entry,p['close']):
            p.update(day=day,price=c,reason='No follow-through');break
        next_stop=max(p['stop'],entry if p['partial'] else 0,
                      min(x[3] for x in bars[i-2:i+1]) if i>=2 else 0)
        if next_stop>p['stop']:
            p['stop']=next_stop;p['trail'].append([day,next_stop])
    return p

def scan(s,cap,b,market,window=WINDOW):
    events=[];active=None;watch=None
    for i in range(max(220,len(b)-window),len(b)+1):
        if i<len(b) and b[i][5]<1.4*mean(x[5] for x in b[i-50:i]):continue
        setup=base(b[:i])
        if not setup or (i<len(b) and not breakout(b[i],setup)):continue
        checks=trend(b[:i+1],market)
        if not checks:continue
        p=dict(s=s,cap=cap,geetha=True,**setup,**checks)
        if i==len(b):
            watch=dict(p,stage='Ready',asof=b[-1][0]);break
        if events and b[i][0]<=events[-1]['day']:continue
        p.update(stage='Breakout',signal=b[i][0],close=b[i][4],volume=b[i][5]/p['avg'])
        trade=manage(p,b[i+1:])
        if not trade:continue
        if 'day' in trade:events.append(trade)
        else:active=trade;break
    if not active and not watch:
        early=forming(b)
        metrics=trend(b,market)
        if early and metrics:
            watch=dict(s=s,cap=cap,geetha=True,preferred=False,**early,**metrics)
    for p in [active,watch,*events]:
        if not p:continue
        start,high=p['peak']
        # Upper envelope from the impulse high to a later wick. The horizontal
        # five-bar pivot remains independent of this visual guide.
        leg=[r for r in b if start<r[0]<=p.get('asof',p.get('signal')) and r[0]!=p.get('signal')]
        anchor=max(enumerate(leg,1),key=lambda z:(z[1][2]-high)/z[0])[1] if leg else None
        p['resistance']=[anchor[0],anchor[2]] if anchor else p['peak']
    return active,watch,events

class BenchmarkError(Exception):
    """Safe diagnostic for the UI. Never include a raw API response."""

def benchmark_rows(result,begin,end):
    if result.get('s')!='ok':
        code=str(result.get('code',''))
        detail='no data' if result.get('s')=='no_data' else ('code '+code if code.lstrip('-').isdigit() else 'request rejected')
        raise BenchmarkError('Nifty 50 · FYERS '+detail)
    rows={}
    for row in result.get('candles') or []:
        try:
            stamp=float(row[0])
            if stamp>1e12:stamp/=1000
            day=datetime.fromtimestamp(stamp,IST).date()
            close=float(row[4])
        except (TypeError,IndexError,KeyError,ValueError,OverflowError,OSError):
            continue
        if begin<=day<=end and math.isfinite(close) and close>0:
            rows[str(day)]=close
    return rows

def validate_market(rows,through,required):
    market=dict(sorted(rows.items()))
    if through not in market:
        latest=max(market,default=None)
        raise BenchmarkError('Nifty 50 · '+('last close '+latest if latest else 'no usable closes'))
    if len(market)<125:
        raise BenchmarkError(f'Nifty 50 · only {len(market)}/125 closes')
    if required and list(market)[-64:]!=list(required):
        raise BenchmarkError('Nifty 50 · session dates do not match stock history')
    return market

async def benchmark(lens,end,state):
    from collections import Counter
    import json
    from ema20 import Pause
    from nse_daily import atomic
    through=str(end)
    begin=end-timedelta(days=360)
    # A single suspended share must not define the exchange calendar.
    calendars=Counter()
    for s in lens.caps:
        days=tuple(b[0] for b in lens.hist.get(s,[]) if b[0]<=through)[-64:]
        if len(days)==64 and days[-1]==through:calendars[days]+=1
    required=None
    if calendars:
        common,count=calendars.most_common(1)[0]
        if count>len(lens.caps)/2:required=common
    path=lens.cache.with_name('geetha-nifty50.json')
    try:
        saved=json.loads(path.read_text())
        if isinstance(saved,dict) and saved.get('asof')==through:
            rows={d:float(c) for d,c in saved['closes'].items()
                  if begin<=date.fromisoformat(d)<=end and math.isfinite(float(c)) and float(c)>0}
            cached=validate_market(rows,through,required)
            state['benchmark']='Nifty 50 · cached'
            return cached
    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,BenchmarkError):pass

    async def page(low,high,epoch=False):
        params=dict(symbol='NSE:NIFTY50-INDEX',resolution='D',date_format='1',
                    range_from=str(low),range_to=str(high),cont_flag='1')
        if epoch:
            def midnight(d):return int(datetime.combine(d,datetime.min.time(),IST).timestamp())
            params.update(date_format='0',range_from=str(midnight(low)),range_to=str(midnight(high)+86399))
        try:result=await lens.request(lens.api.history,params)
        except Pause:raise
        except Exception as exc:raise BenchmarkError('Nifty 50 · FYERS request failed') from exc
        return benchmark_rows(result,low,high)

    try:market=validate_market(await page(begin,end),through,required)
    except BenchmarkError:
        state['status']='Retrying Nifty 50 in shorter windows'
        split=end-timedelta(days=180)
        recent=await page(split,end,True)
        if through not in recent:validate_market(recent,through,required)
        older=await page(begin,split-timedelta(days=1),True)
        market=validate_market({**older,**recent},through,required)
    state['benchmark']='Nifty 50 · FYERS'
    try:atomic(path,dict(asof=through,closes=market))
    except OSError:pass
    return market

async def run(lens,state):
    from ema20 import Pause
    through=state['asof']
    try:
        end=date.fromisoformat(through)
        market=await benchmark(lens,end,state)
        lens.geetha_market=market
        state['status']='Scanning contractions'
        sessions=list(market)[-64:]
        cache=getattr(lens,'scans',None) or ScanCache(lens.cache.with_name('strategy-cache.sqlite3'))
        context=signature('geetha-v1',through,market)
        state['reused']=0
        for s,cap in list(lens.caps.items()):
            if lens.last!=through:return
            try:
                b=[r for r in lens.hist.get(s,[]) if r[0]<=through]
                if len(b)<160 or [x[0] for x in b[-64:]]!=sessions:
                    state['missing']+=1;continue
                key=signature(context,s,cap,b)
                slot='geetha:'+s
                saved=await asyncio.to_thread(cache.read,slot,key)
                if saved is not None:
                    plan,watch,events=saved
                    state['reused']+=1
                else:
                    if not forming(b) and not any(base(b[:i]) for i in range(len(b),len(b)-WINDOW-1,-1)
                               if i==len(b) or b[i][5]>=1.4*mean(x[5] for x in b[i-50:i])):
                        await asyncio.to_thread(cache.write,slot,key,[None,None,[]]);continue
                    extended=b
                    since=str(end-timedelta(days=364))
                    if b[0][0]>since or len(b)<220+WINDOW:
                        page=await lens.chart_history(s,b,'D',b[0][0])
                        if page['historyNote']:
                            state['missing']+=1;continue
                        extended=[r[:6] for r in page['bars']]
                    if len(extended)<220 or extended[0][0]>since:
                        state['missing']+=1;continue
                    plan,watch,events=scan(s,cap,extended,market)
                    await asyncio.to_thread(cache.write,slot,key,[plan,watch,events])
                if plan:
                    state['rows'].append(plan)
                    latest=lens.hist.get(s,[])
                    if latest and latest[-1][0]>through:update_day(lens,s,latest[-1])
                if watch:state['watching'].append(watch)
                state['exits'].extend(events)
            except Pause:raise
            except (ValueError,TypeError,ArithmeticError,IndexError,KeyError,OSError):
                state['missing']+=1
            finally:state['done']+=1
            await asyncio.sleep(0)
        state['watching'].sort(key=lambda p:(p['preferred'],p['rs']),reverse=True)
        state['exits'].sort(key=lambda p:p['day'],reverse=True)
        state['complete']=True
        state['status']='Scan complete' if not state['missing'] else 'Partial scan'
        if state['missing']:state['retry']=time.monotonic()+900
    except (BenchmarkError,Pause) as exc:
        state['status']=str(exc)+' · retry pending'
        state['retry']=time.monotonic()+max(120,getattr(lens,'paused',0)-time.time())
    except Exception as exc:
        state['status']='Scan interrupted · '+type(exc).__name__+' · retry pending'
        state['retry']=time.monotonic()+120
    finally:state['busy']=False

async def monitor(lens):
    while True:
        snapshot(lens)
        await asyncio.sleep(15)

def update_day(lens,s,bar,state=None):
    # Use the reported opening price, never the first observed tick. Close-based
    # exits and revised trails are computed only by the completed-session scan.
    if state is None:state=lens.geetha
    day,o,h,l,c,v=bar
    if not lens.ready or state.get('asof')!=lens.last or day<=lens.last:return
    for p in list(state['rows']):
        if p['s']!=s:continue
        if not p.get('entry'):
            if p['signal']!=lens.last or not p['pivot']<=o<=1.03*p['pivot'] or o<=p['support']:
                state['rows'].remove(p);continue
            risk=o-p['support']
            p.update(entry=o,opened=day,stop=p['support'],target=o+2*risk,third=o+3*risk,
                     trail=[],partial=None,age=1)
        if l<=p['stop']:
            state['rows'].remove(p)
            state['exits'].insert(0,dict(p,day=day,price=min(o,p['stop']),
                reason='Trailing stop' if p['trail'] else 'Stop'))
        elif h>=p['target'] and not p.get('partial'):p['partial']=day

def snapshot(lens):
    if not lens or not lens.ready or not lens.last or not lens.api:return {'status':(getattr(lens,'error','') or getattr(lens,'status','') or 'Waiting for daily history')}
    state=getattr(lens,'geetha',{})
    generation=getattr(lens,'geetha_generation',0)
    if state.get('generation')!=generation or state.get('asof')!=lens.last or state.get('retry',float('inf'))<=time.monotonic():
        old=getattr(lens,'geetha_task',None)
        if old:old.cancel()
        state=lens.geetha=dict(generation=generation,status='Checking Nifty 50',asof=lens.last,done=0,total=len(lens.caps),
            missing=0,complete=False,busy=True,rows=[],watching=[],exits=[])
        lens.geetha_task=asyncio.create_task(run(lens,state))
    if "retry" in state:state["retryIn"]=max(0,math.ceil(state["retry"]-time.monotonic()))
    return state

def replay(symbol,cap,bars,market):
    """Only use candles closed by each review date. Keep the last day of each stage."""
    active,_,closed=scan(symbol,cap,bars,market,window=len(bars))
    records=[dict(p,review=p['day']) for p in closed]
    if active:
        records.append(dict(active,review=bars[-1][0]))
    trades=list(records)
    previous=None
    # Reconstruct each day's stage from that prefix only. A zero window checks
    # the current base without rescanning old breakouts on every single day.
    for end in range(220,len(bars)+1):
        day=bars[end-1][0]
        if any(t['signal']<=day<=t['review'] for t in trades):
            previous=None
            continue
        _,p,_=scan(symbol,cap,bars[:end],market,window=0)
        if not p:
            previous=None
            continue
        key=(p['stage'],p['start'][0])
        item=dict(p,review=day)
        if previous==key:records[-1]=item
        else:records.append(item)
        previous=key
    return sorted(records,key=lambda p:(p['review'],bool(p.get('opened'))),reverse=True)

async def historical_market(lens,bars,market):
    # Backfill index dates only for the history view. Never modify live eligibility.
    start=bars[157][0]  # 63 earlier sessions for the first possible breakout
    cached=getattr(lens,'geetha_archive',{})
    if cached and all(cached.get(d)==v for d,v in market.items()):
        market=cached
    while min(market)>start:
        end=date.fromisoformat(min(market))
        begin=end-timedelta(days=360)
        try:
            res=await lens.request(lens.api.history,dict(symbol='NSE:NIFTY50-INDEX',
                resolution='D',date_format='1',range_from=str(begin),range_to=str(end),cont_flag='1'))
            older=benchmark_rows(res,begin,end)
            if older.get(str(end))!=market[str(end)] or min(older)>=str(end):break
        except Exception:break
        market=dict(sorted({**older,**market}.items()))
        lens.geetha_archive=market
    return market

async def prior_sessions(lens,s,anchor):
    """Read chart-only lookback for the first visible bar, on the same price basis."""
    import sqlite3
    from ema20 import candles,Pause
    key=(s,tuple(anchor))
    if not hasattr(lens,'replay_warm'):lens.replay_warm={}
    cache=lens.replay_warm
    if key in cache:return cache[key]
    high=date.fromisoformat(anchor[0])
    low=high-timedelta(days=365)
    warm=[]
    archive=getattr(lens,'archive',None)
    if archive:
        try:warm=await asyncio.to_thread(archive.older,s,anchor,low)
        except (OSError,ValueError,RuntimeError,sqlite3.Error):pass
    if not warm or warm[0][0]>str(high-timedelta(days=360)):
        try:
            result=await lens.request(lens.api.history,dict(symbol=lens.ticker(s),resolution='D',
                date_format='1',range_from=str(low),range_to=str(high),cont_flag='1'))
            rows=candles(result.get('candles',[]))
            if rows and rows[-1]==anchor and len(rows)>len(warm)+1:
                warm=rows[:-1]
        except (ValueError,TypeError,AttributeError,KeyError,OSError,RuntimeError,Pause):pass
    if warm and warm[0][0]<=str(high-timedelta(days=360)):
        if len(cache)>=32:cache.pop(next(iter(cache)))
        cache[key]=warm
    return warm


async def history(lens,s,markers=False):
    from ema20 import chart_bars
    if not lens or not lens.known(s) or not lens.api:return {'error':'Select a known NSE symbol'}
    snapshot(lens)
    market=getattr(lens,'geetha_market',{})
    if not market or lens.last not in market:return {'error':'Waiting for aligned Nifty history. Retry shortly.'}
    try:
        source=lens.hist.get(s) or lens.extra_history.get(s,(0,[]))[1]
        if not source and s not in lens.caps:source=await lens.history(lens.api,s,datetime.now(IST))
        source=[r for r in source if r[0]<=lens.last]
        if not source:return {'error':'Daily history unavailable'}
        page=await lens.chart_history(s,source,'D')
        shown=[r[:6] for r in page['bars'] if r[0]<=lens.last]
        if not shown:return {'error':'Daily history unavailable'}
        warm=await prior_sessions(lens,s,shown[0])
        b=warm+shown
        partial=b[0][0]>str(date.fromisoformat(shown[0][0])-timedelta(days=364))
        if len(b)<221:return {'error':'Need 221 or more sessions for breakout replay'}
        market=await historical_market(lens,b,market)
        cap=lens.caps.get(s,'NSE')
        key=signature('daily-replay-v2',s,cap,b,market)
        slot='markers:'+s
        records=await asyncio.to_thread(lens.scans.read,slot,key)
        if records is None:
            records=await asyncio.to_thread(replay,s,cap,b,market)
            await asyncio.to_thread(lens.scans.write,slot,key,records)
        records=[p for p in records if p['review']>=shown[0][0]]
        if markers:
            return dict(records=records,partial=partial or min(market)>b[157][0])
        return dict(bars=chart_bars(shown,'D'),records=records,benchmarkFrom=min(market),
                    partial=partial or min(market)>b[157][0])
    except Exception:return {'error':'Earlier candles unavailable. Retry after the scan finishes.'}
