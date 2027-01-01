"""Closed weekly/monthly chart studies. No alert or order state is changed."""
import asyncio
from datetime import date,datetime,timedelta
import breakout,geetha
from ema20 import chart_bars
from market_common import IST

def period_end(stamp,tf):
    d=date.fromisoformat(stamp)
    if tf=='W':return d+timedelta(days=4-d.weekday())
    nxt=(d.replace(day=28)+timedelta(days=4)).replace(day=1)
    end=nxt-timedelta(days=1)
    return end-timedelta(days=max(0,end.weekday()-4))

def geetha_period(s,cap,bars,daily,market,ends):
    # Keep the 52-week and Nifty filters in trading days. Pattern geometry,
    # volume, entries and trade management use the selected chart interval.
    records=[];active=None;previous=None;blocked=''
    for i in range(24,len(bars)+1):
        prefix=bars[:i]
        stamp=prefix[-1][0]
        if stamp<=blocked:continue
        history=daily[:ends[stamp]]
        metrics=geetha.trend(history,market)
        if not metrics:
            previous=None
            continue
        plan=geetha.base(prefix[:-1],compact=True)
        if plan and geetha.breakout(prefix[-1],plan):
            p=dict(plan,**metrics,s=s,cap=cap,geetha=True,signal=stamp,asof=stamp,stage='Breakout',
                   volume=prefix[-1][5]/plan['avg'],close=prefix[-1][4])
            trade=geetha.manage(p,bars[i:])
            previous=None
            if not trade:
                records.append(dict(p,reason='Open outside entry zone',review=bars[i][0]))
                continue
            blocked=trade.get('day',bars[-1][0])
            trade['review']=blocked
            records.append(trade)
            if 'day' not in trade:active=trade
            continue
        p=geetha.base(prefix,compact=True)
        if p:p['stage']='Ready'
        else:p=geetha.forming(prefix,compact=True)
        if not p:
            previous=None
            continue
        item=dict(p,**metrics,s=s,cap=cap,geetha=True,asof=stamp,review=stamp)
        key=(item['stage'],item['peak'][0])
        if key==previous:records[-1]=item
        else:records.append(item)
        previous=key
        if i==len(bars):active=item
    return active,records[::-1]

def calculate(s,cap,daily,tf,asof,today,kind,market):
    if tf not in ('W','M'):raise ValueError('Invalid interval')
    daily=[r[:6] for r in daily if r[0]<=asof]
    grouped=chart_bars(daily,tf)
    ends={r[0]:i for i,r in enumerate(daily)}
    stop={r[0]:ends[grouped[i+1][0]] if i+1<len(grouped) else len(daily) for i,r in enumerate(grouped)}
    # A later trading session or a completed scheduled close confirms a period.
    if grouped:
        end=period_end(grouped[-1][0],tf)
        if end>today or (end==today and str(end)>asof) or daily[-1][0]<asof and str(end)>=asof:
            grouped.pop()
    bars=[r[:6] for r in grouped]
    if kind=='breakout':active,records=breakout.replay(s,cap,bars)
    else:active,records=geetha_period(s,cap,bars,daily,market,stop)
    for record in records:
        record['periodClose']=daily[stop[record['review']]-1][0]
    return dict(interval=tf,records=records,active=active,bars=grouped,
                closedThrough=bars[-1][0] if bars else None,
                partial=len(bars)<(16 if kind=='breakout' else 24) or
                        (kind=='geetha' and (not market or not bars or daily[stop[bars[-1][0]]-1][0] not in market)))

async def history(lens,s,tf,kind,markers):
    if tf not in ('W','M') or not lens or not lens.last or not lens.known(s):
        return {'error':'Waiting for daily history'}
    source=lens.hist.get(s) or lens.extra_history.get(s,(0,[]))[1]
    if not source:return {'error':'Load chart history first'}
    page=await lens.chart_history(s,source,'D')
    daily=[b[:6] for b in page['bars'] if b[0]<=lens.last]
    market=getattr(lens,'geetha_market',{}) or {}
    if kind=='geetha' and len(daily)>=220 and market:
        market=await geetha.historical_market(lens,daily,market)
    result=await asyncio.to_thread(calculate,s,lens.caps.get(s,'NSE'),daily,tf,lens.last,datetime.now(IST).date(),kind,market)
    if markers:result['bars']=[]
    return result
