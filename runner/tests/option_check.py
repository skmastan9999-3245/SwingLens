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
    async def request(self,fn,args,**flags):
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

async def replay_test():
    from datetime import datetime,timedelta
    d=desk.Desk()
    dt=datetime.now(desk.IST)-timedelta(days=7)
    day=str(dt.date())
    start=int(dt.replace(hour=9,minute=15,second=0,microsecond=0).timestamp())
    class Replay(Lens):
        api=type('Mock',(),dict(expiry_dates=1,history_underlying_symbols=2,history=3,fno_historical_data=4))()
        async def request(self,fn,args,**flags):
            assert flags.get("replay") and bool(flags.get("expired"))==(fn==4)
            if fn==1:return dict(s='ok',data=dict(expiry_dates=dict(options=[day])))
            if fn==2:
                names=['NSE:NIFTY26DEC'+str(k)+side for side in ('CE','PE') for k in (24500,24950,25000,25050)]
                return dict(s='ok',data=dict(contracts=dict(options=names)))
            if fn==3:return dict(s='ok',candles=[[start,25000,25200,25000,25200,0]])
            assert fn==4 and args['include_greeks']=='1' and args['resolution']=='1'
            return dict(s='ok',candles=[[start,50,51,49,50,10,None],[start+60,50,51,49,50,10,.002]],
                        columns=['timestamp','open','high','low','close','volume','gamma'])
    lens=Replay()
    assert (await d.get(lens,dict(op='gamma-dates')))['dates']==[day]
    # Cached expiry dates need no new broker request.
    lens.replay_api=lens.api
    lens.api=None
    assert (await d.get(lens,dict(op='gamma-dates')))['dates']==[day]
    lens.api=lens.replay_api
    result=await d.get(lens,dict(op='gamma-session',date=day))
    assert len(result['legs'])==6 and result['legs'][0]['strike']==25000
    leg=dict(op='gamma-leg',date=day,symbol=result['legs'][0]['s'])
    assert [r[6] for r in (await d.get(lens,leg))['bars']]==[None,.002]
    class FarOnly(Replay):
        async def request(self,fn,args,**flags):
            if fn==2:return dict(s='ok',data=dict(contracts=dict(options=['NSE:NIFTY26DEC29000CE'])))
            return await super().request(fn,args,**flags)
    assert not (await d.get(FarOnly(),dict(op='gamma-session',date=day)))['legs']
    try:await d.get(lens,dict(leg,symbol='NSE:NIFTY26DEC24500PE'))
    except ValueError:pass
    else:raise AssertionError('Unexpected contract')
asyncio.run(replay_test())

async def concurrent_bars():
    # A slow premium must not block cached index candles or trigger a duplicate read.
    started,release=asyncio.Event(),asyncio.Event()
    class Slow(Lens):
        reads=0
        async def request(self,fn,args,**flags):
            if args['symbol']==contract:
                self.reads+=1
                started.set()
                await release.wait()
            return await super().request(fn,args,**flags)
    lens=Slow()
    d=desk.Desk()
    r=await d.get(lens,dict(op='chain',name='NIFTY'))
    q=dict(op='bars',name='NIFTY',expiry=r['expiries'][0]['id'],symbol=contract)
    assert (await d.get(lens,dict(q,part='under')))['under']
    a=asyncio.create_task(d.get(lens,dict(q,part='premium')))
    await asyncio.wait_for(started.wait(),2)
    b=asyncio.create_task(d.get(lens,dict(q,part='premium')))
    cold=await asyncio.wait_for(d.get(lens,dict(q,part='under')),1)
    assert cold['under']
    release.set()
    assert await a==await b and lens.reads==1
    await d.close()
asyncio.run(concurrent_bars())
