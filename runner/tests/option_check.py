import asyncio, sys, time
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import options_desk as desk

contract='NSE:NIFTY2710525000CE'
data={'expiryData':[{'date':'05-01-2027','expiry':'1799145000'}],
      'optionsChain':[{'option_type':'','ltp':25002},{'option_type':'CE','symbol':contract,'ltp':90,
      'strike_price':25000,'greeks':{'delta':.53}}]}
class Api:
    def optionchain(self):pass
    def history(self):pass
    def fno_historical_data(self):pass
class Lens:
    limit=100
    selected=[]
    api=Api()
    async def request(self,fn,args):
        if fn==self.api.optionchain:return {'data':data}
        return {'candles':[[100,90,100,88,95,44,32],[int(time.time()),10,10,10,10,2]]}
async def test():
    desk.masters['NSE_FO']=(time.time()+30,{contract:(0,65)})
    d=desk.Desk()
    lens=Lens()
    r=await d.get(lens,dict(op='chain',name='NIFTY'))
    assert not r['stream'] and r['rows'][0]['lot']==65 and r['rows'][0]['delta']==.53
    q=dict(op='bars',name='NIFTY',expiry=r['expiries'][0]['id'],symbol=contract)
    b=await d.get(lens,q)
    assert len(b['premium'])==1 and b['under'][0][6]==32
    try:await d.get(lens,dict(q,symbol='NSE:SBIN27105600CE'))
    except ValueError:pass
    else:raise AssertionError()
    assert desk.resolve('CRUDEOIL',{'MCX:CRUDEOIL27JANFUT':(100,100),'MCX:CRUDEOILM27JANFUT':(90,10)},40)=='MCX:CRUDEOIL27JANFUT'
    await d.close()
asyncio.run(test())
