"""Closed-session Vali monitor. No quotes, subscriptions or order APIs."""
import asyncio
import logging
import math
import time


def early_break(b, i):
    """A close above the prior 20 highs, even before a 20% rally exists."""
    if i < 20:
        return
    day, o, _, low, c, v = b[i][:6]
    if c <= o:
        return
    window = b[i-20:i]
    pivot = max(window, key=lambda r:r[2])
    avg = sum(r[5] for r in window)/20
    if c > pivot[2] and avg > 0 and v >= 1.5*avg:
        return dict(day=day, level=pivot[2], origin=pivot[0], close=c, rv=v/avg)


def ema_context(b):
    """Descriptive only. Caller supplies closed candles through the setup day."""
    if len(b) < 20:
        return None
    fast = mid = slow = prev = b[0][4]
    event = None
    for i, row in enumerate(b[1:], 1):
        close = row[4]
        f, m = fast, mid
        fast += (close-fast)*2/21
        mid += (close-mid)*2/51
        slow += (close-slow)*2/201
        if i >= len(b)-10:
            name = None
            if i >= 50 and f >= m and fast < mid:
                name = 'EMA20 crossed below 50'
            elif i >= 50 and f <= m and fast > mid:
                name = 'EMA20 crossed above 50'
            elif i >= 20 and prev <= f and close > fast:
                name = 'EMA20 reclaim'
            if name:
                event = dict(name=name, day=row[0], close=close)
        prev = close
    trend = ('20 > 50 > 200' if fast > mid > slow else
             '20 < 50 < 200' if fast < mid < slow else 'Mixed') if len(b)>=200 else '200 unavailable'
    return dict(day=b[-1][0], trend=trend, below=close<fast, event=event)


def structure(rows, day, peak_day, anchor=None):
    """Daily candle pivots known on the signal day. Never infer a future path."""
    b = [r for r in rows if r[0] <= day][-1020:]
    k = next((i for i, r in enumerate(b) if r[0] == peak_day), None)
    if not k or b[-1][0] != day:
        return []
    low = lambda i: b[i][3]
    high = lambda i: b[i][2]
    start = min(range(max(0, k-252), k), key=low)
    if anchor:
        # Preserve the numbered setup's own rally, extending to an earlier
        # swing low if the initial breakout was just outside the scan window.
        at = next((i for i in range(k) if b[i][0] == anchor), None)
        if at is not None:
            start = min(range(max(0, at-20), at+1), key=low)
    # A prior higher high followed by a material decline separates a recovery
    # from a new high. The most recent peak remains the pullback reference.
    top = max(range(start+1, k+1), key=high)
    trough = min(range(k-1, top, -1), key=low, default=k)
    if top < k and (k-top < 5 or not high(top)*.60 <= low(trough) <= high(top)*.88 or high(k) < low(trough)*1.08):
        if trough < k:
            start = trough
        top = k

    if not anchor:
        # A deep decline inside the initial advance starts another leg.
        prior = start
        for i in range(start+1, top):
            if i <= start:
                continue
            if high(i) > high(prior):
                prior = i
            elif low(i) <= high(prior)*.75:
                start = prior = min(range(i, top), key=low)
    legs = []
    def leg(name, left, right, up):
        if right <= left:
            return
        # Preserve intermediate turns. A high and low in the same daily bar
        # have unknown order, so never use both as consecutive pivots.
        points = [[b[left][0], low(left) if up else high(left)]]
        rising, extreme = up, left+1
        for i in range(left+2, right):
            if rising and high(i) >= high(extreme) or not rising and low(i) <= low(extreme):
                extreme = i
            elif (low(i) <= high(extreme)*.90 if rising else high(i) >= low(extreme)*1.10):
                points.append([b[extreme][0], high(extreme) if rising else low(extreme)])
                rising, extreme = not rising, i
        if rising != up:
            points.append([b[extreme][0], high(extreme) if rising else low(extreme)])
        points.append([b[right][0], high(right) if up else low(right)])
        legs.append(dict(name=name, points=points, change=points[-1][1]/points[0][1]-1))

    def decline(left, right, name):
        if right <= left:
            return
        leg(name, left, right, False)
        # Only mark an actual five-day range, never call a falling line a base.
        ranges = []
        for j in range(left+5, right+1):
            bars = b[j-4:j+1]
            floor, ceiling = min(r[3] for r in bars), max(r[2] for r in bars)
            if ceiling <= floor*1.12 and abs(bars[-1][4]/bars[0][4]-1) <= .04:
                ranges.append((ceiling/floor, bars[0][0], bars[-1][0], floor, ceiling))
        if ranges:
            legs[-1]['zone'] = min(ranges)[1:]

    leg('Rally', start, top, True)
    if top != k:
        decline(top, trough, 'Correction')
        leg('Recovery', trough, k, True)
    if k+1 < len(b):
        decline(k, min(range(k+1, len(b)), key=low), 'Pullback')
    for phase in legs:
        if phase['name'] in ('Rally','Recovery'):
            left, right = phase['points'][0][0], phase['points'][-1][0]
            for i in range(start+1, k+1):
                if left < b[i][0] <= right:
                    event = early_break(b, i)
                    if event:
                        phase['early'] = event
                        break
    if anchor:
        # Re-run only the state transitions on the same prefix. Include bases
        # formed during indicator warm-up, without making them tradable.
        zones = []
        for _ in bases(b, 0, zones):
            pass
        if zones and zones[-1]['peak'] == peak_day:
            first = next(i for i, r in enumerate(b) if r[0] == zones[0]['peak'])
            if len(zones) > 1:
                start = next((i for i,r in enumerate(b) if r[0] == anchor), start)
                legs.clear()
                for idx, zone in enumerate(zones):
                    end = zone.pop('index')
                    if idx:
                        prior = zones[idx-1]
                        begin = prior.pop('endIndex')
                        left = min(range(begin, end), key=low, default=begin)
                    else:
                        left = min(start, first-1)
                    leg('Rally', left, end, True)
                    for j in range(left+1, end+1):
                        event = early_break(b, j)
                        if event:
                            legs[-1]['early'] = event
                            break
                    # If support failed, trace the correction out of the
                    # previous base to the actual low of the following leg.
                    if idx and left > begin:
                        legs[-1]['dip'] = [[b[begin][0], b[begin][4]], [b[left][0], low(left)]]
            for z in zones:
                z.pop('index',None)
                z.pop('endIndex',None)
            legs[0]['bases'] = zones
    legs[0]['ema'] = ema_context(b)
    legs[0]['sessions'] = len(b)-start
    return legs


def bases(b, lookback=127, zones=None, archive=None):
    start = number = 0
    k = None
    sums = [0.]
    for row in b:
        sums.append(sums[-1]+row[4])
    for i in range(1, len(b)):
        day, o, h, low, close, vol = b[i][:6]
        # Confirm loss of a locked swing floor on two closes. A wick or
        # elapsed time alone cannot terminate the cycle.
        if k is not None:
            swing = support if i-k > 5 else b[a][3]
            pair = max(close, b[i-1][4])
            weak = i >= 199 and max(pair*200, 4*(sums[i+1]-sums[i-49])) < sums[i+1]-sums[i-199]
        if k is not None and pair < swing and (pair <= high*.70 or (weak and pair <= high*.85)):
            if archive is not None:
                archive['resets'].append([day, close])
            k, start = None, i
            continue
        if k is None:
            a = min(range(i-1, max(start, i-32)-1, -1), key=lambda j: b[j][3])
            if h < b[a][3]*1.20:
                continue
            if zones is not None:zones.clear()
            number, k, high, support, locked = 1, i, h, math.inf, False
            continue
        age, peak = i-k, b[k][2]
        high = max(high, h)
        # A recovered, consumed base can form a higher high without a
        # breakout close. Count it only after five completed holding bars.
        if locked and age > 10 and b[i-5][2] > peak:
            candidate = b[i-5][2]
            hold = b[i-4:i+1]
            trough = min(r[3] for r in b[max(k+1,i-37):i-5])
            if (candidate >= trough*1.20 and max(r[2] for r in hold) <= candidate
                    and min(r[3] for r in hold) > support):
                number += 1
                k, age, peak, locked = i-5, 5, candidate, False
                support = min(r[3] for r in hold)
        index, n, floor = k, number, support
        stage, rv = 'Watching', None
        if zones and age > 5 and not locked and close <= peak and low >= support:
            zones[-1].update(end=day,endIndex=i)
        if age <= 5:
            if h > peak:
                k, support = i, math.inf
                continue
            floor = support = min(support, low)
            if age < 5:
                continue
            if zones is not None:
                zones.append(dict(number=n,peak=b[k][0],start=b[k+1][0],end=day,
                                  high=peak,low=floor,index=k,endIndex=i))
                if archive is not None:
                    # Keep references after zones.clear() so later events on
                    # this same zone survive the next cycle boundary.
                    begin = zones[-2]['endIndex'] if len(zones)>1 else a
                    left = min(range(begin,k),key=lambda j:b[j][3],default=a)
                    zone = zones[-1]
                    zone['run'] = [[b[left][0],b[left][3]],[b[k][0],peak]]
                    if len(zones)>1 and left>begin:
                        zone['dip'] = [[b[begin][0],b[begin][4]],zone['run'][0]]
                    archive['zones'].append(zone)
        elif close > peak:
            consumed, locked = locked, False
            number, k, support = number+1, i, math.inf
            if zones and not consumed:
                zones[-1]['breakDay']=day
            if consumed or i < 20 or close <= o:
                continue
            mean = sum(r[5] for r in b[i-20:i])/20
            if not mean or vol < 1.5*mean:
                continue
            stage, rv = 'Breakout', vol/mean
            if zones:zones[-1]['breakout']=day
        elif low < support:
            consumed, locked = locked, True
            if consumed or low < support*.96 or close <= support:
                continue
            stage = 'Sweep'
            if zones:zones[-1]['sweep']=day
        elif locked:
            continue
        elif close <= support*1.02:
            stage = 'Near support'
        if i < 39 or i < len(b)-lookback:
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


def chart_cycles(rows, day, filing):
    """Historical annotations only. Never enqueue alerts or fetch filings."""
    b = [r for r in rows if r[0] <= day]
    result = dict(zones=[], resets=[], trades=[])
    if not b:
        return result
    # Only the same strategy history as the daily runner may produce trades.
    # Older chart pages supply drawings, never inputs to the current scan.
    recent = b[-1020:]
    signals = list(bases(recent, len(recent), [], result))
    if len(b)>len(recent):
        older = dict(zones=[], resets=[])
        for _ in bases(b,0,[],older):
            pass
        cutoff = recent[0][0]
        result['zones'][:0] = [z for z in older['zones'] if z['end'] < cutoff]
        result['resets'][:0] = [r for r in older['resets'] if r[0] < cutoff]
    for z in result['zones']:
        z.pop('index')
        z.pop('endIndex')
        if z.get('sweep'):
            i = next(j for j,r in enumerate(b) if r[0]==z['sweep'])
            for r in b[i+1:]:
                if r[4] < z['low']:
                    break
                if r[4] > max(r[1],b[i][2]):
                    z['reversal'] = r[0]
                    break
    until = ''
    for i, signal in signals:
        if signal['day'] <= until or signal['route'] not in ('Sweep','Breakout'):
            continue
        trade = replay(recent,i,signal)
        if not trade or not trade.get('entry'):
            continue
        f = filing(signal['day'])
        if not f or not eligible(f,signal['day']):
            continue
        if not trade.get('ended'):
            break
        result['trades'].append({k:trade[k] for k in
                                 ('day','opened','entry','stop','target','ended','fill','reason')})
        until = trade['ended']
    return result


def candidates(hist, day):
    items, checked = [], 0
    for s, rows in hist.items():
        b = [r for r in rows[-1021:] if r[0] <= day][-1020:]
        if len(b) < 40 or b[-1][0] != day:
            continue
        checked += 1
        # Include preceding trades which can have blocked an otherwise
        # current entry. They are only used for occupancy, never published.
        timeline = []
        for i, signal in bases(b, 253):
            p = replay(b, i, signal)
            if not p:
                continue
            if not p.get('ended') or p['ended'] == day:
                p['structure'] = structure(b, p['day'], p['peakDay'], p['run'][0][0])
                item = dict(s=s, p=p, close=b[-1][4])
                cutoff = p['day']
                blockers = []
                for prior in reversed(timeline):
                    if prior['ended'] >= cutoff:
                        blockers.append((prior['day'], prior['ended']))
                        cutoff = prior['day']
                if blockers:
                    item['_prior'] = blockers[::-1]
                items.append(item)
            elif p.get('opened'):
                timeline.append(p)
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
    return dict(s=row['s'], close=row['close'], p=p)


def early_watches(hist, day):
    matches = []
    for s, rows in hist.items():
        b = [bar for bar in rows[-22:] if bar[0] <= day]
        if len(b) < 21 or b[-1][0] != day or sum(r[4]*r[5] for r in b[-20:])/20 < 2e7:
            continue
        e = early_break(b, len(b)-1)
        if e:
            p = dict(vali=True, stage='Early breakout', kind='20-session high', day=day,
                     watchOnly='Technical breakout', ema=ema_context([r for r in rows if r[0]<=day][-1020:]), early=e, rv=e['rv'], bars=0)
            matches.append(dict(s=s, p=p, close=e['close']))
    return matches


def corrections(hist, day):
    """Known pivots only, confirmed before the current closed session."""
    matches = []
    for s, rows in hist.items():
        b = [r for r in rows[-1021:] if r[0] <= day][-1020:]
        if len(b)<21 or b[-1][0]!=day or sum(r[4]*r[5] for r in b[-20:])<4e8:
            continue
        n = len(b)-1
        k = max(range(max(0,n-126),n),key=lambda j:b[j][2])
        if not k:
            continue
        peak = b[k][2]
        a = min(range(max(0,k-252),k),key=lambda j:b[j][3])
        low, close = b[n][3:5]
        rise, depth = peak/b[a][3]-1, 1-low/peak
        if rise<.30-1e-10 or not .15-1e-10<=depth<=.40+1e-10 or close>=peak or min(r[3] for r in b[k+1:])<peak*.60:
            continue
        # Prefer a reclaimed support to a simultaneous retest.
        levels = []
        support = min(range(n-20,n), key=lambda j:b[j][3])
        if low<b[support][3]<close:
            levels.append((0,support,b[support][3]))
        for j in range(n-3,max(1,n-127),-1):
            others = b[j-2:j]+b[j+1:j+3]
            floor, high = b[j][3], b[j][2]
            if low<floor<close and floor<min(r[3] for r in others) and min(r[4] for r in b[j+1:n])>=floor:
                levels.append((0,j,floor))
            if j+2<k and high>max(r[2] for r in others) and .98*high<=low<=1.02*high and close>=high:
                if max(r[4] for r in b[j+3:k+1])>high and min(r[4] for r in b[k:n])>=high*.98:
                    levels.append((1,j,high))
        if not levels:
            continue
        idx,j,level = min(levels,key=lambda x:x[0])
        stage = 'Swing high retest' if idx else 'Support sweep'
        phases = structure(b, day, b[k][0])
        if not phases or phases[0]['change'] < .30-1e-10:
            continue
        rise = phases[0]['change']
        p = dict(vali=True, correction=True, day=day, peakDay=b[k][0], peak=peak,
                 stage=stage, kind=stage, rise=rise, depth=depth, trigger=level,
                 support=[[b[j][0],level],[day,level]], watchOnly='Checking filings',
                 structure=phases, bars=0)
        p['retest' if idx else 'sweepDay'] = day
        matches.append(dict(s=s,p=p,close=close))
    return matches


async def monitor(lens, lookup):
    # Reuse the runner's closed-history generation. Never poll FYERS per stock.
    while True:
        try:
            if not lens.ready or not lens.last:
                await asyncio.sleep(3)
                continue
            generation, day = lens.geetha_generation, lens.last
            hist = {s: lens.hist.get(s, ()) for s in lens.caps}
            dips = await asyncio.to_thread(corrections, hist, day)
            checked, items = await asyncio.to_thread(candidates, hist, day)
            if generation != lens.geetha_generation or day != lens.last:
                continue
            feed = dict(corrections=dips, early=early_watches(hist, day), asof=day, generation=generation, checked=checked, total=len(hist), rows=[], missing=0,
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
                occupied = ''
                uncertain = False
                for signal_day, ended in row.pop('_prior', ()):
                    if signal_day <= occupied:
                        continue
                    earlier = await lookup(s, signal_day)
                    f = earlier.get('financial') if isinstance(earlier, dict) else None
                    if not f or any(f.get(key) is None for key in ('salesYoY','profitYoY','eps')):
                        uncertain = True
                        break
                    if eligible(f, signal_day):
                        occupied = ended
                if uncertain or p['day'] <= occupied:
                    feed['done'] += 1
                    if uncertain:
                        feed['missing'] += 1
                    if s in previews and previews[s]['p']['day'] == p['day']:
                        if uncertain:
                            previews[s]['p']['watchOnly'] = 'Earlier filing unavailable'
                        else:
                            previews.pop(s)
                            feed['technical'] = list(previews.values())
                    continue
                data = await lookup(s, p['day'])
                if generation != lens.geetha_generation or day != lens.last:
                    break
                f = data.get('financial') if isinstance(data, dict) else None
                errors = 0 if f is not None else errors+1
                feed['done'] += 1
                if not f or any(f.get(k) is None for k in ('salesYoY','profitYoY','eps')):
                    feed['missing'] += 1
                    status = (data.get('issue') if isinstance(data, dict) else 'Filing request failed') or 'Financial data unavailable'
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
            for row in dips:
                if generation != lens.geetha_generation or day != lens.last:
                    break
                p = row['p']
                f = None
                if errors < 3:
                    result = await lookup(row['s'], day)
                    f = result.get('financial') if isinstance(result,dict) else None
                    errors = 0 if f else errors+1
                p['quality'] = bool(f and eligible(f,day))
                p['watchOnly'] = ('Quality passed' if p['quality'] else 'Quality filter failed'
                                  if f and all(f.get(x) is not None for x in ('salesYoY','profitYoY','eps'))
                                  else 'Financial data unavailable')
                feed['revision'] = str(time.time_ns())
            retry = time.monotonic() + (600 if feed['missing'] else 21600)
            while generation == lens.geetha_generation and day == lens.last and time.monotonic() < retry:
                await asyncio.sleep(3)
        except Exception:
            logging.exception('Vali daily monitor')
            await asyncio.sleep(30)
