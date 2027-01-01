"""Offline H4 short simulation. Requires the runner's NSE archive and cap snapshot."""
import argparse
import csv
import json
import sqlite3
import statistics
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'runner'))
from swing_scanners import fourth_high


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
