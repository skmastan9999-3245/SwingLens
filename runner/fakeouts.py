"""Price-action warnings only. No changes to plan fills, stops or exits."""
import asyncio
import logging
from datetime import datetime


def detect(rows):
    """Each reference is built before its test. No future candles or fitted outcomes."""
    if len(rows) < 24:
        return None
    b = rows[-45:]
    day, o, high, low, close = b[-1][:5]
    span = high-low
    if span <= 0 or low <= 0:
        return None
    margin = max(close*.001, sum(r[2]-r[3] for r in b[-15:-1])/140)
    weak = close < o and close <= low+.4*span
    strong = close > o and close >= low+.6*span
    if not (weak or strong):
        return None
    # Reflect the price axis for a bullish failed breakdown.
    sign = 1 if weak else -1
    top, bottom = (2,3) if weak else (3,2)
    tip, last = sign*b[-1][top], sign*close

    def event(label, start, level, price=None):
        return dict(day=day, kind=label, bearish=weak, level=round(sign*level, 4),
                    origin=start[0], anchor=round(sign*(level if price is None else price), 4))

    # A prior break followed by a failed hold, including a failed retest.
    for age in (1,2,3):
        prior = b[-21-age:-1-age]
        ref = max(prior, key=lambda r:sign*r[top])
        level = sign*ref[top]
        if min(sign*r[4] for r in b[-1-age:-1]) > level+margin and last < level-margin:
            return event('Failed breakout' if weak else 'Breakdown reclaimed', ref, level)

    # A broken rising support (falling resistance) is tested from the other side.
    pivots = [i for i in range(2,len(b)-4)
              if all(sign*b[i][bottom] < sign*b[j][bottom] for j in (i-2,i-1,i+1,i+2))]
    if len(pivots) >= 2:
        i,j = pivots[-2:]
        anchor = sign*b[i][bottom]
        slope = (sign*b[j][bottom]-anchor)/(j-i)
        if slope > 0:
            line = lambda k: anchor+slope*(k-i)
            broken = any(sign*b[k-1][4] >= line(k-1) and sign*b[k][4] < line(k)-margin
                         for k in range(j+2,len(b)-1))
            level = line(len(b)-1)
            if (broken and sign*b[-2][4] < line(len(b)-2) and
                    level-margin <= tip <= level+3*margin and last < level-margin):
                return event('Trendline rejection' if weak else 'Trendline reclaim', b[i], level, anchor)

    ref = max(b[-21:-1], key=lambda r:sign*r[top])
    level = sign*ref[top]
    if tip > level+margin and last < level-margin and tip-max(sign*o,last) >= .25*span:
        return event('Resistance sweep' if weak else 'Support sweep reclaimed', ref, level)
    return None


def scan(hist):
    return {s:hit for s,bars in hist.items() if (hit:=detect(bars))}


async def monitor(lens, zone):
    generation, closed, known, live = None, {}, {}, {}
    while True:
        try:
            if lens.ready and lens.last:
                key = lens.geetha_generation, lens.last
                if key != generation:
                    hist = {s:[r for r in lens.hist.get(s, [])[-46:] if r[0]<=key[1]]
                            for s in lens.caps}
                    closed = await asyncio.to_thread(scan, {s:b for s,b in hist.items() if b and b[-1][0]==key[1]})
                    generation, known, live = key, {}, {}
                today = datetime.now(zone).date().isoformat()
                updates = {}
                if today > key[1]:
                    for s in lens.selected:
                        bars = lens.hist.get(s)
                        if not bars or len(bars)<24 or bars[-1][0]!=today or bars[-2][0]!=key[1]:
                            continue
                        state = tuple(bars[-1][:5])
                        if known.get(s)!=state:
                            known[s]=state
                            updates[s]=bars[-45:]
                if updates:
                    hits = await asyncio.to_thread(scan, updates)
                    for s in updates:
                        live.pop(s,None)
                    live.update(hits)
                lens.fakeout_state = (generation,closed,live.copy())
        except Exception:
            logging.exception('Fakeout monitor')
        await asyncio.sleep(2)


def snapshot(lens, coverage, today, regular):
    key, closed, live = getattr(lens,'fakeout_state',(None,{},{}))
    if not lens.ready or key != (lens.geetha_generation,lens.last):
        return {}
    signals = dict(closed)
    if regular:
        for s,hit in live.items():
            quote=coverage.get(s,{})
            if hit['day']==today and quote.get('live') and quote.get('price') and (
                    quote['price'] < hit['level'] if hit['bearish'] else quote['price'] > hit['level']):
                signals[s]=dict(hit,provisional=True)
    result={}
    for s,hit in signals.items():
        result[s]=dict(hit,plans=[])
    def add(s,p,mode):
        hit=result.get(s)
        if (hit and hit['bearish'] and p.get('entry') and p.get('opened') and
                p['opened']<=hit['day'] and not p.get('ended') and not p.get('watchOnly')):
            hit['plans'].append([mode,p['opened']])
    for p in lens.rows:
        add(p['s'],p,'ema')
    for mode in ('geetha','breakout','vali'):
        state=getattr(lens,'vali_feed' if mode=='vali' else mode,None) or {}
        if state.get('generation')!=key[0] or state.get('asof')!=key[1]:
            continue
        for row in state.get('rows',[]):
            add(row['s'],row['p'] if mode=='vali' else row,mode)
    return result
