from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from ema20 import scan,Lens,merge_history
from tempfile import TemporaryDirectory
from datetime import date
def check():
    def bar(i,p):return [str(i+1000),p,p+1,p-1,p,100]
    rising=[bar(i,100+i) for i in range(135)]
    stock=[bar(i,100+min(i,100)*.5) for i in range(106)]+[bar(106,147)]
    series={str(j):rising[:107] for j in range(10)}
    series['TEST']=stock
    def run(cutoff):return scan(series,{'TEST':'Power'},str(cutoff),11)[0]
    from ema20 import analysis
    sample=Lens(False);sample.groups={'Small':list(series)};sample.hist=series
    sample.caps={'TEST':'Small'};sample.sessions={'Small':'1106'}
    checks=analysis(sample,'TEST')
    assert checks['price']==147 and dict(checks['checks'])['First close below EMA20']
    assert not run(1105)
    assert run(1106)[0]['entry'] is None
    live=Lens(False);live.last='1106';live.hist={'TEST':stock.copy()};live.update(run(1106))
    live.daily_tick('TEST',1800000000,150,151,149,150,100)
    assert live.rows[0]['target']==171 and live.rows[0]['age']==1
    live.daily_tick('TEST',1800000001,150,151,138,140,110)
    assert not live.selected
    stock.append(bar(107,150))
    extended={str(j):rising+[bar(135,235),bar(136,236)] for j in range(10)}
    extended['TEST']=stock+[bar(i,150) for i in range(108,137)]
    events=[]
    scan(extended,{'TEST':'Power'},'1136',11,events)
    assert events[0]['reason']=='Time exit' and events[0]['day']=='1136'
    long={s:b+[bar(i,b[-1][4]) for i in range(137,175)] for s,b in extended.items()}
    replay=[]
    scan(long,{'TEST':'Power'},'1174',11,replay,replay=True)
    assert replay[0]['opened']=='1107' and replay[0]['day']=='1136' and replay[0]['entry']==150
    short=[]
    scan(long,{'TEST':'Power'},'1174',11,short)
    assert not short
    gap={**long,'TEST':[x for x in long['TEST'] if x[0]!='1111']}
    gap_events=[]
    scan(gap,{'TEST':'Power'},'1174',11,gap_events,replay=True)
    assert not gap_events
    row=run(1106)[0]
    assert row['entry']==150 and row['target']==171 and row['stop']==139.5
    feed=Lens(False);feed.update([row]);assert feed.selected==['TEST']
    feed.tick('TEST',1800000000,171)
    assert not feed.selected and feed.events['TEST','1106']['reason']=='Target'
    stock[-1][3]=139
    assert not run(1106)
    stock[-1][3]=149
    assert not scan(series,{},'1106',11)[0]
    for j in range(10):series[str(j)]=[bar(i,100) for i in range(107)]
    assert not run(1106)
    from ema20 import equity_directory
    master=equity_directory({'NSE:M&M-EQ':dict(tradeStatus=1,description='Mahindra & Mahindra'),
        'NSE:SUSPENDED-EQ':dict(tradeStatus=0),'NSE:TEST-BE':dict(tradeStatus=1),'BSE:OTHER-EQ':dict(tradeStatus=1)})
    assert master=={'M&M':'Mahindra & Mahindra'}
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
    with TemporaryDirectory() as tmp:
        from unittest.mock import patch
        with patch('ema20.DATA',Path(tmp)):
            from datetime import datetime
            from market_common import IST
            close_time=datetime(2026,12,31,15,37,tzinfo=IST)
            daytime=close_time.replace(hour=12)
            test=Lens(True);test.universe(groups)
            test.hist['S0']=[['2026-12-30',99,102,98,100,200]]
            test.tick('S0',int(daytime.timestamp()),102)
            assert 'S0' not in test.pending_quotes(daytime)[1]
            from datetime import timedelta
            early=daytime+timedelta(seconds=45)
            assert 'S0' in test.pending_quotes(early)[1]
            test.quote_attempt['S0']=early.timestamp()
            assert 'S0' not in test.pending_quotes(early+timedelta(seconds=30))[1]
            assert 'S0' in test.pending_quotes(early+timedelta(seconds=60))[1]
            class Quiet(Hub):
                quotes={'S0':dict(t=int(daytime.timestamp()),price=102)}
                active={'S0'}
                def quote_view(self,*args):return {'fresh':False}
            with patch('ema20.time.time',return_value=daytime.timestamp()+70):
                row=test.snapshot(Quiet())['coverage'][0]
                assert row['source']=='Stale' and not row['live'] and row['price'] is None
                assert row['lastPrice']==102 and row['prev']==100
            with patch('ema20.time.time',return_value=daytime.timestamp()+86400):
                assert 'lastPrice' not in test.snapshot(Quiet())['coverage'][0]
            phase,pending=test.pending_quotes(close_time)
            assert phase and len(pending)==400
            snapshot={'d':[dict(s='ok',n='NSE:S0-EQ',v=dict(lp=106,prev_close_price=100))]}
            assert test.accept_quotes(snapshot,['S0'],close_time.timestamp(),phase)==1
            assert 'S0' not in test.pending_quotes(close_time)[1]
            assert 'S0' in test.pending_quotes(close_time.replace(minute=40))[1]
            with patch('ema20.time.time',return_value=close_time.timestamp()):
                row=test.snapshot(Hub())['coverage'][0]
                assert row['price']==106 and row['prev']==100 and not row['live'] and row['source']=='Quote fetched'
                assert test.hist['S0'][-1][4]==100 and not test.preview and not test.events
                test.sessions['Small']='2026-12-31'
                test.hist['S0'].append(['2026-12-31',100,107,99,105,250])
                row=test.snapshot(Hub())['coverage'][0]
                assert row['price']==105 and row['source']=='Daily bar' and row['prev']==100
            log=Lens(True)
            log.preview={'M149':151}
            log.journal('2026-12-30',grid)
            log.preview={'M149':152}
            log.journal('2026-12-30',grid)
            restored=Lens(True)
            restored.journal('2026-12-30',grid)
            assert restored.liveEvents['M149']['ema']==151 and not restored.preview
            restored.journal('2026-12-31',grid)
            assert not restored.liveEvents
            outside=Lens(True);outside.directory=master;outside.universe(groups)
            assert 'M&M' in outside.selected
            class Active(Hub):
                active={'M&M'}
                quotes={'M&M':dict(t=now,price=500)}
            assert outside.snapshot(Active())['directoryTicks']==[['M&M',now,500]]
            outside.set_watch('M&M',True)
            assert len(outside.selected)==401 and 'M&M' not in outside.caps and 'M&M' not in outside.names
            assert outside.snapshot(Hub())['coverage'][-1]['cap']=='NSE'
            outside.set_watch('M&M',False)
            assert len(outside.selected)==401
            outside.directory.update({f'EXTRA{i}':'Active' for i in range(5000)})
            outside.update([])
            assert len(set(outside.selected))==5000 and set(outside.names)<=set(outside.selected)
            outside.set_watch('EXTRA4999',True)
            assert outside.selected[0]=='EXTRA4999'
            outside.set_watch('EXTRA4999',False)
            a=Lens(False);a.universe(groups);a.set_watch('M149',True)
            b=Lens(False);b.universe(groups)
            assert b.watch==['M149'] and b.selected[0]=='M149' and len(b.selected)==100
            b.set_watch('M149',False)
            assert not Lens(False).watch
            try:b.set_watch('UNKNOWN',True)
            except ValueError:pass
            else:raise AssertionError('Unknown ticker accepted')
    old=[['2026-12-28',11,12,10,11,50],['2026-12-29',12,13,11,12,110]]
    new=[old[-1],['2026-12-30',13,14,12,13,120]]
    day=date(2026,12,30)
    assert merge_history(old,new,day)==old+new[1:]
    assert merge_history(old,new[1:],day) is None
    assert merge_history(old,[old[1][:4]+[11,110],new[-1]],day) is None
    print('Watch persistence, incremental history and correction fallback passed')
    print('Dual-cap stream selection and snapshot freshness passed')
    print('Small-cap breadth, close, open, stop, target and subscription checks passed')
if __name__=='__main__':check()
