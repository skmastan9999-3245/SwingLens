"""No outbound traffic. Exercise review, cancellation and single dispatch."""
import asyncio, sys, tempfile, json, time
from pathlib import Path
from datetime import datetime
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import options_desk as instruments
from automate_buy import BuyTrigger, Blocked, IST
from fyers_alerts import Notifications

async def check(data):
    now=[datetime(2027,1,1,11,tzinfo=IST).timestamp()]
    s='NSE:NIFTY2710525000CE'
    api=object()
    desk=instruments.Desk()
    desk.symbols=[s]
    desk.update(s,now[0],110)
    instruments.masters['NSE_FO']=(time.time()+600,{s:(now[0]+345600,65)})
    instruments.tick_sizes[s]='0.05'
    sent=[]
    def send(url):
        sent.append(url)
        if url.endswith('timeout'):raise TimeoutError(url)
        return 202
    alerts=Notifications(data)
    create=lambda:BuyTrigger(data,alerts,lambda:now[0],send)
    engine=create()
    url='https://api-t2.fyers.in/example-only-not-real'
    q=dict(op='automate-review',verified=True,action='BUY',symbol=s,workflowSymbol=s,lots=2,limit='99.95',url=url)
    async def review(**kwargs):
        result=await engine.handle(api,{**q,**kwargs},desk)
        assert result['order']['qty']==130 and url not in json.dumps(result)
        return dict(ticket=result['ticket'],op='automate-confirm',confirm=True,phrase='BUY '+s)
    async def fail(coro):
        try:await coro
        except Blocked:return
        raise AssertionError('unsafe operation succeeded')
    for args in [dict(action='SELL'),dict(verified=False),dict(workflowSymbol=s+'X'),dict(lots=0),
                 dict(limit='1.03'),dict(url='https://other.example/hook')]:
        await fail(review(**args))
    alerts.configure(dict(enabled=True,confirmed=True,url=url+'alert'))
    await fail(review(url=url+'alert'))
    confirm=await review()
    await fail(engine.handle(object(),confirm,desk))
    await engine.handle(api,{**confirm,'op':'automate-discard'},desk)
    await fail(engine.handle(api,confirm,desk))
    await fail(engine.handle(api,{**await review(),'phrase':'BUY'},desk))
    confirm=await review()
    now[0]+=7
    await fail(engine.handle(api,confirm,desk))
    desk.ticks[s]=[now[0],110,False]
    confirm=await review()
    now[0]+=31
    desk.ticks[s]=[now[0],110,False]
    await fail(engine.handle(api,confirm,desk))
    assert not sent
    confirm=await review()
    r=await asyncio.gather(*(engine.handle(api,confirm,desk) for _ in range(2)),return_exceptions=True)
    assert r[0]['http']==202 and isinstance(r[1],Blocked) and sent==[url]
    engine=create()
    await fail(review())
    try:alerts.configure(dict(enabled=True,confirmed=True,url=url))
    except ValueError:pass
    else:raise AssertionError('trading workflow used as alert')
    result=await engine.handle(api,await review(url=url+'timeout'),desk)
    assert result['http'] is None and sent==[url,url+'timeout']
    await fail(review(url=url+'timeout'))
    assert all(url not in f.read_text() for f in engine.folder.iterdir())
with tempfile.TemporaryDirectory() as folder:asyncio.run(check(Path(folder)))
print('Offline Automate BUY checks passed')
