"""Offline H4 short simulation. Requires the runner's NSE archive and cap snapshot."""
import argparse
import csv
import json
import sqlite3
import statistics
from collections import Counter
from pathlib import Path

def fourth_high(rows):
    """Four rising pushes with three intervening bases. Only closed bars."""
    if len(rows)<30:return None
    rows=rows[-66:]
    peaks=[]
    for i in range(2,len(rows)-2):
        h=rows[i][2]
        if h>max(rows[i-1][2],rows[i-2][2]) and h>=max(rows[i+1][2],rows[i+2][2]):
            peaks.append(i)
    # Check only the most recent seven bars plus today's potential breakout.
    for j in range(len(rows)-1,len(rows)-9,-1):
        event=rows[j]
        avg=statistics.mean(r[5] for r in rows[j-20:j])
        if avg<=0 or event[5]<1.5*avg or event[4]<=event[1]:continue
        prior=[i for i in peaks if i<=j-3][-3:]
        if len(prior)!=3 or event[4]<=rows[prior[-1]][2]:continue
        indices=prior+[j]
        bases=[]
        for left,right in zip(indices,indices[1:]):
            top=rows[left][2]
            if not 4<=right-left<=16 or rows[right][2]<1.01*top:break
            base=rows[left+1:right]
            # The base ends at the next high. Permit a short final breakout run.
            trough=min(range(len(base)),key=lambda k:base[k][3])
            low=base[trough][3]
            if not .88*top<=low<=.98*top:break
            if max(r[2] for r in base[:3])>top or max(r[2] for r in base)>rows[right][2]:break
            if bases and low<=bases[-1][3]:break
            bases.append([base[0][0],base[-1][0],top,low])
        if len(bases)!=3 or any(r[2]>event[2] for r in rows[j+1:]):continue
        stage='Fourth high watch'
        support=None
        confirm=None
        after=rows[j+1:]
        if len(after)>=2:
            if any(r[4]<event[4]*.97 for r in after[:2]):continue
            support=min(r[3] for r in after[:2])
            stage='Stalled'
            for bar in after[2:]:
                if bar[4]<support and bar[4]<bar[1]:
                    confirm=bar[0]
                    stage='Stall low broken'
                    break
            if confirm and rows[-1][4]>=support:continue
        return dict(stage=stage,peaks=[[rows[i][0],rows[i][2]] for i in indices],
                    bases=bases,support=support,confirm=confirm,volume=round(event[5]/avg,2))
    return False



def simulate(bars, high, horizon, cost):
    entry=bars[0][1]
    stop=high*1.001
    target=entry-2*(stop-entry)
    if entry>=stop or target<=0 or entry<=0:return None
    for k,bar in enumerate(bars[:horizon],1):
        day,o,h,l,c=bar[:5]
        if o>=stop:price,reason=o,'gap stop'
        elif o<=target:price,reason=target,'gap target'
        elif h>=stop:price,reason=stop,'stop'
        elif l<=target:price,reason=target,'target'
        elif k==horizon:price,reason=c,'time'
        else:continue
        gross=100*(entry-price)/entry
        return dict(entry_day=bars[0][0],entry=entry,stop=stop,target=target,
                    exit_day=day,exit=price,reason=reason,gross=gross,net=gross-cost)
    return None


def run(path,cost):
    cap=json.loads((path/'nse-full-cap.json').read_text())
    stocks=cap['stocks']
    universe=[s for s in sorted(stocks,key=lambda s:(-stocks[s][0],s))[100:] if 1500<=stocks[s][0]<75000]
    db=sqlite3.connect((path/'nse-five-year.sqlite3').resolve().as_uri()+'?mode=ro',uri=True)
    days=[d for d, in db.execute('SELECT day FROM sessions WHERE bars>0 AND day<=? ORDER BY day',(cap['date'],))]
    index={d:i for i,d in enumerate(days)}
    print('snapshot',cap['date'],'universe',len(universe),'sessions',len(days),days[0],days[-1])
    output=[]
    counts=Counter()
    for s in universe:
        rows=db.execute('SELECT day,open,high,low,close,volume,previous FROM candles WHERE symbol=? AND day BETWEEN ? AND ? ORDER BY day',(s,days[0],days[-1])).fetchall()
        def connected(i):
            return (index[rows[i][0]]==index[rows[i-1][0]]+1 and
                    abs(rows[i][6]-rows[i-1][4])<=.011 and abs(rows[i][4]/rows[i-1][4]-1)<=.35)
        start=0
        used=set()
        for i,b in enumerate(rows):
            if i and not connected(i):start=i
            if i-start<29 or b[4]<=b[1] or b[5]<1.5*(sum(a[5] for a in rows[i-20:i])/20):continue
            for j in range(i,min(i+8,len(rows))):
                if j>i and not connected(j):break
                p=fourth_high(rows[max(start,j-65):j+1])
                if not p or p['peaks'][-1][0]!=b[0]:break
                if j not in (i,i+2) and p['confirm']!=rows[j][0]:continue
                stage=p['stage']
                if (stage,b[0]) in used:continue
                used.add((stage,b[0]))
                counts[stage]+=1
                for horizon in (1,5):
                    future=[]
                    for t in range(j+1,min(len(rows),j+1+horizon)):
                        if not connected(t) or rows[t][2]==rows[t][3]:break
                        future.append(rows[t])
                    if not future:continue
                    trade=simulate(future,b[2],horizon,cost)
                    if trade:
                        output.append(dict(symbol=s,stage=stage,horizon=horizon,h4=b[0],signal=rows[j][0],**trade))
    db.close()
    print('setups',counts)
    return sorted(output,key=lambda r:(r['entry_day'],r['symbol']))


def summary(a):
    net=[x['net'] for x in a]
    if not net:return
    loss=-sum(x for x in net if x<0)
    print(len(a),sum(x>0 for x in net),*(round(x,3) for x in
          (statistics.mean(t['gross'] for t in a),statistics.mean(net),statistics.median(net),
           sum(x for x in net if x>0)/loss if loss else float('inf'),min(net),max(net))),
          dict(Counter(t['reason'] for t in a)))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive',type=Path)
    parser.add_argument('--csv',type=Path)
    parser.add_argument('--cost-bps',type=float,default=25)
    args=parser.parse_args()
    results=run(args.archive,args.cost_bps/100)
    if args.csv and results:
        with args.csv.open('w',newline='') as f:
            writer=csv.DictWriter(f,fieldnames=results[0])
            writer.writeheader()
            writer.writerows(results)
    print('trades wins gross% net% median% PF worst% best% exits')
    for stage in sorted({r['stage'] for r in results}):
        for h in (1,5):
            a=[r for r in results if r['stage']==stage and r['horizon']==h]
            print(stage,h)
            summary(a)
            for year in sorted({t['entry_day'][:4] for t in a}):
                print(year,end=' ')
                summary([r for r in a if r['entry_day'].startswith(year)])
