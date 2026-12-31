"""Build offline model exits from a trusted local adjusted OHLCV pickle and membership CSV."""
import sys,json
from pathlib import Path
import pandas as pd
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'runner'))
import ema20
d=pd.read_pickle(sys.argv[1])
groups=pd.read_csv(sys.argv[2])
snapshot=groups.avail.max()
out=dict(snapshot=snapshot,through=d.date.max(),start=d.date.min(),trades={})
for cap in ['Mid','Small']:
    members=set(groups[(groups.avail==snapshot)&(groups.group==cap)].symbol)
    hist={s:list(v[['date','open','high','low','close','volume']].itertuples(index=False,name=None))
          for s,v in d[d.symbol.isin(members)].sort_values('date').groupby('symbol')}
    eligible={s:ema20.GROWTH[s] for s in members if s in ema20.GROWTH}
    events=[]
    _,last=ema20.scan(hist,eligible,out['through'],len(members),events,replay=True)
    assert last==out['through']
    print(cap,len(members),len(events))
    for e in events:
        out['trades'].setdefault(e.pop('s'),[]).append([e[k] for k in ('signal','opened','day','entry','price','reason')])
print(out['trades'].get('BHEL'))
(ema20.ROOT/'ema-replay.json').write_text(json.dumps(out,separators=(',',':'))+'\n')
