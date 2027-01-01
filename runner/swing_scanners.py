"""Daily cash screens on the runner's completed session. None means unknown."""
from datetime import date
from math import isfinite
import sqlite3


def mean(values, n):
    return sum(values[-n:]) / n


def ema(values, n):
    x = sum(values[:n]) / n
    for value in values[n:]:
        x += (value-x)*2/(n+1)
    return x


def rsi_pair(values):
    changes = [b-a for a,b in zip(values, values[1:])]
    up = sum(max(0,d) for d in changes[:14])/14
    down = sum(max(0,-d) for d in changes[:14])/14
    current = 100*up/(up+down) if up+down else None
    for d in changes[14:]:
        previous = current
        up, down = (13*up+max(0,d))/14, (13*down+max(0,-d))/14
        current = 100*up/(up+down) if up+down else None
    return previous, current


def periods(rows, weekly=True):
    result = []
    last = None
    for d,_,h,l,c,*_ in rows:
        key = date.fromisoformat(d).isocalendar()[:2] if weekly else d[:7]
        if key != last:
            result.append([h,l,c])
            last = key
        else:
            bar = result[-1]
            bar[:] = max(h,bar[0]), min(l,bar[1]), c
    return result


def evaluate(rows):
    # A string records a match, False a known miss.
    out = [None]*5
    if len(rows)<9:return out
    close = [r[4] for r in rows]
    if not all(isfinite(c) and c>0 for c in close):return out
    c,v = rows[-1][4:6]
    fast = ema(close,9)
    out[2] = c>fast and f'EMA 9  {fast:,.2f}'
    if len(rows)<20:return out
    old,new = rsi_pair(close)
    if old is not None and new is not None:
        # Source explicitly compares share volume to the price average.
        out[1] = (v>mean(close,20) and old<=60<new and c>=100 and v>=10000
                  and f'RSI  {old:.2f} → {new:.2f}')
    if len(rows)>=200:
        levels = [ema(close,n) for n in (20,50,200)]
        out[3] = c>max(levels) and ' / '.join(f'{x:,.2f}' for x in levels)
    weeks = periods(rows)
    if len(weeks)>=50 and len(rows)>=50:
        w = [r[2] for r in weeks]
        slope = (sum(i*x for i,x in enumerate(w[-8:],1))/36-mean(w,8))*6/29
        out[4] = (c>10 and c>mean(close,50) and slope<.5
                  and ema(w,13)>ema(w,26)>mean(w,50)
                  and mean(w,40)>mean(w[:-5],40)>mean(w[:-10],40)
                  and c>=1.3*min(x[1] for x in weeks[-50:])
                  and c>=.75*max(x[0] for x in weeks[-50:])
                  and ema(close[:-20],13)>ema(w[:-20],26)
                  and f'Weekly spread  {slope:.3f}')
    if len(rows)>=1251:
        high = max(x[2] for x in rows[-1251:-1])
        if rows[-1][1]<=high*.8 or v<=mean([r[5] for r in rows[-20:]],20):
            out[0] = False
        elif c>high:
            out[0] = f'1,250D high  {high:,.2f}'
        else:
            unknown = False
            for series,n,label in [(weeks,960,'W'),(periods(rows,False),240,'M')]:
                if len(series)<=n:
                    unknown |= c>max((x[0] for x in series[:-1]),default=0)
                elif c>max(x[0] for x in series[-n-1:-1]):
                    out[0] = f'Above prior {n}{label} high'
                    break
            if not unknown and out[0] is None:out[0] = False
    return out


def screen(day, history, archive):
    groups = [dict(matches=[],checked=0) for _ in range(5)]
    aligned = 0
    for symbol,bars in history.items():
        rows = [b for b in bars if b[0]<=day]
        if not rows or rows[-1][0]!=day:continue
        aligned += 1
        if archive and len(rows)<1251:
            try:
                rows = archive.older(symbol,rows[0],'1900-01-01')+rows
            except (OSError,sqlite3.Error):
                pass
        try:
            result = evaluate(rows)
        except (ValueError,TypeError,IndexError):
            continue
        for g,reason in zip(groups,result):
            if reason is None:continue
            g['checked'] += 1
            if reason:g['matches'].append([symbol,rows[-1][4],reason])
    return dict(day=day,total=len(history),aligned=aligned,groups=groups)
