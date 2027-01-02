"""Closed-session Vali monitor. No quotes, subscriptions or order APIs."""
import asyncio
import logging
import math
import time


def bases(b):
    start = number = 0
    k = None
    for i in range(1, len(b)):
        day, o, h, low, close, vol = b[i][:6]
        if k is not None and (low <= high * .70 or i-k > 60):
            k, start = None, i
            continue
        if k is None:
            a = min(range(i-1, max(start, i-32)-1, -1), key=lambda j: b[j][3])
            if h < b[a][3]*1.20:
                continue
            number, k, high, support, locked = 1, i, h, math.inf, False
            continue
        age, peak = i-k, b[k][2]
        high = max(high, h)
        index, n, floor = k, number, support
        stage, rv = 'Watching', None
        if age <= 5:
            if h > peak:
                k, support = i, math.inf
                continue
            floor = support = min(support, low)
            if age < 5:
                continue
        elif close > peak:
            consumed, locked = locked, False
            number, k, support = number+1, i, math.inf
            if consumed or i < 20 or close <= o:
                continue
            mean = sum(r[5] for r in b[i-20:i])/20
            if not mean or vol < 1.5*mean:
                continue
            stage, rv = 'Breakout', vol/mean
        elif low < support:
            consumed, locked = locked, True
            if consumed or low < support*.96 or close <= support:
                continue
            stage = 'Sweep'
        elif locked:
            continue
        elif close <= support*1.02:
            stage = 'Near support'
        if i < 39 or i < len(b)-127:
            continue
        if sum(r[4]*r[5] for r in b[i-19:i+1])/20 < 2e7:
            continue
        origin, level = b[index+1][0], peak if stage == 'Breakout' else floor
        sweep = stage == 'Sweep'
        yield i, dict(vali=True, baseNo=n, day=day, stage=stage, route=stage, rv=rv,
                      origin=origin, kind=f'Base {n}', peak=peak, peakDay=b[index][0],
                      rise=peak/b[a][3]-1, depth=1-min(floor, low)/peak, pivot=peak,
                      trigger=floor, bottom=floor, floor=min(floor, low), entryMin=level,
                      entryMax=level*1.03, run=[[b[a][0], b[a][3]], [b[index][0], peak]],
                      support=[[origin, floor], [day, floor]], sweepDay=day if sweep else None,
                      bars=age-int(stage in ('Sweep', 'Breakout')))

    # A qualifying first leg is a watch item until five bars lock the base.
    if k is not None and number == 1 and len(b)-1-k < 5 and len(b) >= 40:
        i = len(b)-1
        if sum(r[4]*r[5] for r in b[-20:])/20 >= 2e7:
            peak = b[k][2]
            yield i, dict(vali=True, day=b[i][0], stage='Rally', route='Rally',
                          kind='Rally', peak=peak, peakDay=b[k][0], rise=peak/b[a][3]-1,
                          depth=1-b[i][4]/peak, bars=i-k,
                          run=[[b[a][0], b[a][3]], [b[k][0], peak]])


def replay(b, i, signal):
    p = signal.copy()
    if i == len(b)-1:
        return p
    if p['route'] not in ('Sweep', 'Breakout'):
        return None
    opened, entry, hi, lo = b[i+1][:4]
    if hi <= lo or not p['entryMin'] <= entry <= p['entryMax']:
        # A gap can invalidate the entry without invalidating the observed recovery.
        if p['sweepDay']:
            for bar in b[i+1:]:
                if bar[4] < p['trigger']:
                    break
                if bar[4] > max(bar[1], b[i][2]):
                    if bar[0] == b[-1][0]:
                        p.update(reversalDay=bar[0], stage='Skipped', skipped=True)
                        return p
                    break
        return None
    stop, target, pivot = entry*.92, entry*1.35, p['pivot']
    p.update(opened=opened, entry=entry, target=target, stop=stop, stage='Open')
    if p['route'] == 'Breakout':
        p['breakoutDay'] = p['day']
    for j in range(i+1, len(b)):
        day, o, h, low, close, vol = b[j][:6]
        if o <= stop or o >= target or low <= stop or h >= target or j-i >= 126:
            if o <= stop or o >= target:
                reason, fill = ('SL hit' if o <= stop else 'Target hit'), o
            elif low <= stop:
                reason, fill = 'SL hit', stop
            elif h >= target:
                reason, fill = 'Target hit', target
            else:
                reason, fill = 'Time exit', close
            p.update(stage='Exit', ended=day, reason=reason, fill=fill)
            return p
        if p['sweepDay'] and not p.get('reversalDay') and close > max(o, b[i][2]):
            p['reversalDay'] = day
        if not p.get('breakoutDay'):
            mean = sum(r[5] for r in b[j-20:j])/20
            if close > max(o, pivot) and mean > 0 and vol >= 1.5*mean:
                p['breakoutDay'] = day
        elif not p.get('retest') and pivot*.97 <= low <= pivot*1.02 and close >= pivot:
            p['retest'] = day
    return p


def eligible(f, day):
    return (bool(f.get('quarter') and f.get('filed')) and f['quarter'] <= f['filed'] < day
            and all(isinstance(f.get(k), (int, float)) and math.isfinite(f[k])
                    for k in ('salesYoY', 'profitYoY', 'eps'))
            and f['salesYoY'] >= 10 and f['profitYoY'] >= 15 and f['eps'] > 0)


def candidates(hist, day):
    items, checked = [], 0
    for s, rows in hist.items():
        b = [r for r in rows[-1021:] if r[0] <= day][-1020:]
        if len(b) < 40 or b[-1][0] != day:
            continue
        checked += 1
        for i, signal in bases(b):
            p = replay(b, i, signal)
            if p and (not p.get('ended') or p['ended'] == day):
                items.append(dict(s=s, p=p, close=b[-1][4]))
    def priority(row):
        p = row['p']
        return (p['route'] == 'Sweep', p['route'] == 'Breakout', p['stage'] == 'Near support', p['stage'] == 'Rally', p['day'])
    groups = {}
    for row in items:
        groups.setdefault(row['s'], []).append(row)
    # Resolve older positions before publishing a later signal for the same symbol.
    ordered = sorted(groups.values(), key=lambda group: max(map(priority, group)), reverse=True)
    return checked, [row for group in ordered for row in group]


def watch(row, status):
    # Never send unverified model fills to the chart, alert inbox or exit log.
    p = row['p'].copy()
    for key in ('opened', 'entry', 'stop', 'target', 'ended', 'fill', 'reason', 'entryMin', 'entryMax'):
        p.pop(key, None)
    p.update(stage=p['route'], watchOnly=status)
    return dict(row, p=p)


async def monitor(lens, lookup):
    # Reuse the runner's closed-history generation. Never poll FYERS per stock.
    while True:
        try:
            if not lens.ready or not lens.last:
                await asyncio.sleep(3)
                continue
            generation, day = lens.geetha_generation, lens.last
            hist = {s: lens.hist.get(s, ()) for s in lens.caps}
            checked, items = await asyncio.to_thread(candidates, hist, day)
            if generation != lens.geetha_generation or day != lens.last:
                continue
            feed = dict(asof=day, generation=generation, checked=checked, total=len(hist), rows=[], missing=0,
                        done=0, reviews=len(items), revision=str(time.time_ns()))
            previews = {}
            for row in items:
                if not row['p'].get('ended'):
                    previews[row['s']] = watch(row, 'Checking filings')
            feed['technical'] = list(previews.values())
            lens.vali_feed = feed
            errors = 0
            chosen = set()
            for row in items:
                if generation != lens.geetha_generation or day != lens.last:
                    break
                p, s = row['p'], row['s']
                if s in chosen:
                    feed['done'] += 1
                    continue
                data = await lookup(s, p['day'])
                if generation != lens.geetha_generation or day != lens.last:
                    break
                f = data.get('financial') if isinstance(data, dict) else None
                errors = 0 if f is not None else errors+1
                feed['done'] += 1
                if not f or any(f.get(k) is None for k in ('salesYoY','profitYoY','eps')):
                    feed['missing'] += 1
                    status = 'Financial data unavailable'
                elif eligible(f, p['day']):
                    p['financial'] = f
                    # One position per symbol. An existing open trade takes precedence.
                    chosen.add(s)
                    feed['rows'].append(row)
                    previews.pop(s, None)
                    feed['technical'] = list(previews.values())
                    continue
                else:
                    status = 'Quality filter failed'
                if s in previews and previews[s]['p']['day'] == p['day']:
                    previews[s]['p']['watchOnly'] = status
                if errors >= 3:
                    feed['error'] = 'NSE filings unavailable'
                    for item in previews.values():
                        if item['p']['watchOnly'] == 'Checking filings':
                            item['p']['watchOnly'] = 'Awaiting filing retry'
                    break
            retry = time.monotonic() + (600 if feed['missing'] else 21600)
            while generation == lens.geetha_generation and day == lens.last and time.monotonic() < retry:
                await asyncio.sleep(3)
        except Exception:
            logging.exception('Vali daily monitor')
            await asyncio.sleep(30)
