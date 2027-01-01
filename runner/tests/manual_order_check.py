"""Offline only. No connection to any broker."""
import asyncio,sys,tempfile,time
from pathlib import Path
from types import SimpleNamespace
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import options_desk as desk
from manual_orders import Tickets,Blocked,live_app

class Mock:
    net=0
    fail=False
    def __init__(self):
        self.sent=[]
        self.rows=[]
        self.cancelled=[]
    def orderbook(self):return dict(s='ok',orderBook=self.rows)
    def positions(self):return dict(s='ok',netPositions=[dict(symbol=s,productType='INTRADAY',netQty=self.net)])
    def place_order(self,data):
        self.sent.append(data)
        if self.fail:raise TimeoutError()
        return dict(s='ok',id='42')
    def cancel_order(self,data):
        self.cancelled.append(data)
        return dict(s='ok')

s='NSE:NIFTY2710525000CE'
async def check(folder):
    assert live_app('abc-200') and not live_app('abc-100')
    now=[time.time()]
    desk.masters['NSE_FO']=(now[0]+600,{s:(now[0]+86400,65)})
    desk.tick_sizes[s]='0.05'
    ticks=SimpleNamespace(ticks={s:[now[0],100]})
    api=Mock()
    t=Tickets(folder,lambda:now[0])
    async def review(**kw):
        q=dict(symbol=s,type=1,action='BUY',lots=2,limit='99.95')
        q.update(kw)
        r=await t.review(api,q,ticks)
        return dict(ticket=r['ticket'],confirm=True)
    async def blocked(coro):
        try:await coro
        except Blocked:return
        raise AssertionError('expected rejection')
    await blocked(review(lots=1.5))
    await blocked(review(limit='99.93'))
    await blocked(review(action='SELL'))
    await blocked(review(type=4,trigger='103'))
    q=await review()
    assert not api.sent
    await blocked(t.confirm(Mock(),q,ticks))
    assert (await t.confirm(api,q,ticks))['accepted']
    assert api.sent[0]['qty']==130 and api.sent[0]['limitPrice']==99.95
    await blocked(t.confirm(api,q,ticks))
    q=await review()
    now[0]+=31
    await blocked(t.confirm(api,q,ticks))
    await blocked(review())
    ticks.ticks[s][0]=now[0]
    api.net=130
    q=await review(action='SELL')
    api.net=0
    await blocked(t.confirm(api,q,ticks))
    api.rows=[dict(api.sent[0],id='42',status=6)]
    await blocked(review())
    q=await review(action='cancel',id='42')
    await t.confirm(api,q,ticks)
    assert api.cancelled==[dict(id='42')]
    api.rows=[]
    now[0]+=2
    api.fail=True
    await blocked(t.confirm(api,await review(),ticks))
    await blocked(review())
    assert len(api.sent)==2 and Tickets(folder).marker.exists()
    tag=t.marker.read_text()
    await blocked(t.handle(api,dict(op='reconcile',tag=tag),ticks))
    api.rows=[dict(orderTag='1:'+tag,symbol=s)]
    await t.handle(api,dict(op='reconcile',tag=tag),ticks)
    assert not t.marker.exists()
with tempfile.TemporaryDirectory() as root:asyncio.run(check(Path(root)))
print('Offline manual option checks passed')
