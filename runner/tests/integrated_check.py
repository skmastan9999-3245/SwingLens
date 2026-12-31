"""No network, broker account or real secrets."""
import io,zipfile,sys,tempfile,unittest,json
from datetime import datetime,timedelta
from pathlib import Path
from types import SimpleNamespace as Obj
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from market_common import IST
from fyers_alerts import Notifications, target, send
from nse_daily import parse, merge, cutoff, Exchange
from ema20 import live_candidates, scan, GROWTH
import resume

now=datetime(2026,12,31,16,tzinfo=IST)
day=str(now.date())
fake='https://api-t2.fyers.in/fixture-only'

def sample():
    lens=Obj(sessions=dict(Small=day,Mid=day),checked=now.timestamp(),ready=True,error='',
             unavailable=[],status='Daily scan complete',
             rows=[dict(s=s,signal=day,cap='Mid',entry=None,close=93,ema=99) for s in ('AAA','BBB')])
    return Obj(lens=lens,expires=now.timestamp()+500,error='')

def report(stamp=day):
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w') as z:
        z.writestr('fixture.csv','TckrSymb,SctySrs,TradDt,OpnPric,HghPric,LwPric,ClsPric,TtlTradgVol,PrvsClsgPric\n'
            f'ABB,EQ,{stamp},98,102,95,97,1000,99\nXYZ,BE,{stamp},98,102,95,97,1000,99\n')
    return buf.getvalue()

class Cases(unittest.IsolatedAsyncioTestCase):
 async def test_verified_update_policy(self):
    from worker_updates import Policy,valid_pair
    self.assertFalse(valid_pair("3.0.23","3.0.22"))
    self.assertFalse(valid_pair("3.0.23","../escape"))
    self.assertTrue(valid_pair("3.0.23","3.0.100"))
    with tempfile.TemporaryDirectory() as tmp, patch("worker_updates.cache_legacy") as cached:
        data=Path(tmp)
        offer=dict(id='a'*32,version='3.0.24',later=False)
        busy=False
        policy=Policy(data,lambda:offer,lambda:busy)
        reply=data/'worker-response.json'
        await policy.process()
        self.assertFalse(reply.exists())
        with self.assertRaises(ValueError):policy.configure(1)
        policy.configure(True)
        self.assertTrue(Policy(data,lambda:None,lambda:False).active)
        busy=True
        await policy.process()
        self.assertFalse(reply.exists())
        busy=False
        await policy.process()
        self.assertEqual(json.loads(reply.read_text()),dict(id='a'*32,version='3.0.24',accept=True))
        cached.assert_called_once()
        reply.unlink()
        await policy.process()
        self.assertFalse(reply.exists())
        offer.update(id='b'*32,later=True)
        await policy.process()
        self.assertFalse(reply.exists())
        policy.configure(False)
        self.assertFalse(Policy(data,lambda:None,lambda:False).active)

 def test_date_and_merge(self):
    self.assertEqual(cutoff(now.replace(hour=15,minute=49)),'2026-12-30')
    self.assertEqual(cutoff(now.replace(hour=15,minute=50)),day)
    self.assertRaises(ValueError,parse,report('2026-12-29'),day)
    fresh=parse(report(),day)
    self.assertEqual(list(fresh),['ABB','XYZ'])
    prior={'ABB':[[str(now.date()-timedelta(days=i)),99,101,96,99,100] for i in range(100,0,-1)]}
    merged=merge(prior,{day:fresh},['ABB'],now.date())
    self.assertEqual(len(merged['ABB']),101)
    self.assertEqual(merged['ABB'][-1],[day,98,102,95,97,1000])
    self.assertEqual(merged,merge(merged,{day:fresh},['ABB'],now.date()))
    prior['ABB'][-1][4]=200
    self.assertFalse(merge(prior,{day:fresh},['ABB'],now.date()))

 async def test_nse_gap(self):
    with tempfile.TemporaryDirectory() as tmp:
        svc=Exchange(Path(tmp))
        dates=['2026-12-29','2026-12-30',day]
        async def read(d):
            return {'ABB':[d,9,11,8,10,100,10]}
        svc.read=read
        reports=await svc.refresh({'ABB':[[dates[0],9,11,8,10,100]]},['ABB'],now)
        self.assertEqual(sorted(reports),dates)

 def test_live_preview(self):
    live=now.replace(hour=12)
    dates=[str(now.date()-timedelta(days=i)) for i in range(106,0,-1)]
    def bars(prices):return [[d,p,p+1,p-1,p,100] for d,p in zip(dates,prices)]
    hist={str(i):bars(range(100,206)) for i in range(10)}
    hist['ABB']=bars([100+min(i,100)*.5 for i in range(106)])
    groups={'Small':list(hist)}; sessions={'Small':dates[-1]}
    prices={s:dict(tick=live.timestamp(),source='Live',price=206 if s!='ABB' else 147) for s in hist}
    audit={}
    def candidates():return live_candidates(hist,groups,sessions,prices,live,audit)
    initial=candidates()
    self.assertIn('ABB',initial)
    self.assertEqual(audit['Small']['matched'],1)
    self.assertEqual(prices['ABB']['peerCount'],10)
    self.assertEqual(audit['Small']['required'],9)
    prices['ABB']['price']=151
    self.assertFalse(candidates())
    self.assertEqual(prices['ABB']['gate'],'Waiting for price below EMA20')
    prices['ABB']['price']=147
    self.assertEqual(candidates(),initial)
    self.assertEqual(len(hist['ABB']),106)
    closed={s:b+[[day,r['price'],r['price']+1,r['price']-1,r['price'],100]] for s,b in hist.items() for r in [prices[s]]}
    self.assertAlmostEqual(scan(closed,GROWTH,day,len(hist))[0][0]['ema'],initial['ABB'])
    prices['ABB']['source']='Snapshot'
    self.assertFalse(candidates())
    prices['ABB']['source']='Live'
    for s in ('1','2','3'):prices[s]['tick']-=150
    self.assertFalse(candidates())
    self.assertEqual(audit['Small']['state'],'Insufficient peer data')
    self.assertEqual(prices['ABB']['gate'],'Insufficient peer coverage')

 async def test_notification(self):
    with tempfile.TemporaryDirectory() as tmp:
        data=Path(tmp)/'data';data.mkdir()
        sent=[]
        def post(value):sent.append(value);return 202
        for _ in range(2):
            n=Notifications(data)
            n.configure(dict(enabled=True,confirmed=True,url=fake))
            self.assertNotIn(fake,json.dumps(n.view()))
            hub=sample()
            await n.check(hub,'replay',now,post)
            await n.check(hub,'fyers-prime',now.replace(hour=14),post)
            hub.lens.sessions['Small']='2026-12-30'
            await n.check(hub,'fyers-prime',now,post)
            if not _:self.assertFalse(sent)
            await n.check(sample(),'fyers-prime',now,post)
            n.configure(dict(enabled=False))
            self.assertFalse(n.url)
        self.assertEqual(sent,[fake])
        for f in Path(tmp).rglob('*.txt'):self.assertNotIn(fake,f.read_text())

 def test_transport(self):
    for u in ['http://api-t2.fyers.in/test','https://api-t2.fyers.in@invalid.test/test',fake+'\n','https://fyers.in/web/automate']:
        self.assertRaises(ValueError,target,u)
    with patch('fyers_alerts.http.client.HTTPSConnection') as client:
        client.return_value.getresponse.return_value.status=302
        self.assertEqual(send(fake),302)
        client.return_value.request.assert_called_once_with('POST','/fixture-only',body=b'')

 def test_memory_resume(self):
    channel=bytearray(65536)
    with patch('resume.dpapi',side_effect=lambda x,protect:x[::-1]):
        resume.export_session(channel,'fyers-prime','stub',300,fake,100)
        self.assertIsNone(resume.resume_session(channel,101))
        channel[0]=1
        resume.export_session(channel,'fyers-prime','stub',150,fake,100)
        self.assertEqual(resume.resume_session(channel,110)['token'],'stub')
        self.assertIsNone(resume.resume_session(channel,151)['token'])
        self.assertIsNone(resume.resume_session(channel,281))
        self.assertNotIn(b'stub',channel)

 @unittest.skipUnless(sys.platform=='win32','Windows DPAPI')
 def test_windows_handoff(self):
    import mmap,uuid
    name='Local\\SwingLens-'+uuid.uuid4().hex
    with mmap.mmap(-1,65536,tagname=name) as sender,mmap.mmap(-1,65536,tagname=name) as receiver:
        sender[0]=1
        resume.export_session(sender,'fyers-prime','fixture-only',150,fake,100)
        self.assertNotIn(b'fixture-only',receiver[:])
        self.assertEqual(resume.resume_session(receiver,101)['token'],'fixture-only')
if __name__=='__main__':unittest.main()
