from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ema20 import scan,Lens
def check():
    def bar(i,p):return [str(i+1000),p,p+1,p-1,p,100]
    rising=[bar(i,100+i) for i in range(135)]
    stock=[bar(i,100+min(i,100)*.5) for i in range(106)]+[bar(106,147)]
    series={str(j):rising[:107] for j in range(10)}
    series['TEST']=stock
    def run(cutoff):return scan(series,{'TEST':'Power'},str(cutoff),11)[0]
    assert not run(1105)
    assert run(1106)[0]['entry'] is None
    live=Lens(False);live.last='1106';live.hist={'TEST':stock.copy()};live.update(run(1106))
    live.daily_tick('TEST',1800000000,150,151,149,150,100)
    assert live.rows[0]['target']==171 and live.rows[0]['age']==1
    live.daily_tick('TEST',1800000001,150,151,138,140,110)
    assert not live.selected
    stock.append(bar(107,150))
    row=run(1106)[0]
    assert row['entry']==150 and row['target']==171 and row['stop']==139.5
    feed=Lens(False);feed.update([row]);assert feed.selected==['TEST']
    feed.tick('TEST',1800000000,171)
    assert not feed.selected
    stock[-1][3]=139
    assert not run(1106)
    stock[-1][3]=149
    assert not scan(series,{},'1106',11)[0]
    for j in range(10):series[str(j)]=[bar(i,100) for i in range(107)]
    assert not run(1106)
    groups={'Small':['S'+str(i) for i in range(250)],'Mid':['M'+str(i) for i in range(150)]}
    feed=Lens(False);feed.universe(groups)
    assert len(feed.selected)==100 and feed.selected[:2]==['S0','M0']
    feed.update([dict(s='M149',signal='2026-12-30')])
    assert feed.selected[0]=='M149' and len(set(feed.selected))==100
    import time
    now=int(time.time())
    batch=['S'+str(i) for i in range(200,250)]
    response={'d':[dict(s='ok',n='NSE:'+s+'-EQ',v={'lp':101}) for s in batch+['M0']]}
    assert feed.accept_quotes(response,batch,now)==50 and 'M0' not in feed.snap
    class Hub:
        quotes={'M149':dict(t=now,price=150)}
        active={'M149'}
        def quote_view(self,*args):return {'fresh':True}
    feed.snap['S200']=(101,now-121)
    view=feed.snapshot(Hub())
    grid={x['s']:x for x in view['coverage']}
    assert len(grid)==400 and view['rows'][0]['live']
    assert grid['S249']['source']=='Snapshot' and not grid['S249']['live']
    assert grid['S200']['source']=='Stale' and grid['S200']['price'] is None
    prime=Lens(True);prime.universe(groups)
    assert len(set(prime.selected))==400
    print('Dual-cap stream selection and snapshot freshness passed')
    print('Small-cap breadth, close, open, stop, target and subscription checks passed')
if __name__=='__main__':check()
