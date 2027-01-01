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
    assert r['splitBars']
    assert set(await d.get(lens,dict(q,part='under')))=={'under'}
    single=await d.get(lens,dict(q,part='premium'))
    assert single['lot']==65 and single['premium'] and 'under' not in single
    b=await d.get(lens,q)
    assert len(b['premium'])==1 and b['under'][0][6]==32
    try:await d.get(lens,dict(q,symbol='NSE:SBIN27105600CE'))
    except ValueError:pass
    else:raise AssertionError()
    assert desk.resolve('CRUDEOIL',{'MCX:CRUDEOIL27JANFUT':(100,100),'MCX:CRUDEOILM27JANFUT':(90,10)},40)=='MCX:CRUDEOIL27JANFUT'
    lens.limit=5000
    root='NSE:NIFTY50-INDEX'
    assert desk.parse_tick({'symbol':root,'ltp':25042},600)==[root,600,25042,True]
    assert desk.parse_tick({'symbol':root,'ltp':25042,'exch_feed_time':599},600)==[root,599,25042,False]
    assert desk.parse_tick({'symbol':contract,'ltp':98},600) is None
    assert desk.parse_tick({'symbol':contract,'ltp':98,'last_traded_time':990},600) is None
    d.symbols=[contract,root]
    d.worker=asyncio.create_task(asyncio.sleep(60))
    frames=d.frames(lens,contract,root)
    assert not desk.json.loads(await anext(frames))['ticks']
    start=time.monotonic()
    d.update(contract,600,100)
    d.update(contract,601,107)
    d.update(contract,602,95)
    d.update(contract,601,300)
    d.update(root,602,25042)
    data=desk.json.loads(await asyncio.wait_for(anext(frames),.8))
    print('Local tick burst to frame',round((time.monotonic()-start)*1000),'ms')
    assert data['forming'][contract]==[600,100,107,95,95] and data['ticks'][root][1]==25042
    d.update(contract,900,98)
    assert d.forming[contract]==[900,98,98,98,98]
    await frames.aclose()
    assert not d.listeners
    await d.close()
asyncio.run(test())
