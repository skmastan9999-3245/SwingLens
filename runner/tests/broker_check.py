import sys,unittest,json,urllib.parse,hashlib
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from broker_auth import AuthFlow,RECOMMENDED,LOOPBACK
class BrokerAuthTest(unittest.TestCase):
 def test_login_and_single_use_state(self):
  now=1
  f=AuthFlow(lambda:now)
  url=f.begin('TEST-100','secret',RECOMMENDED,'fyers-smart')
  q=urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
  self.assertNotIn('secret',url)
  self.assertEqual(q['redirect_uri'],[RECOMMENDED])
  state=q['state'][0]
  with self.assertRaises(ValueError):f.consume(RECOMMENDED+'?state=evil&auth_code=code')
  with self.assertRaises(ValueError):f.consume('https://example.org/?state='+state+'&auth_code=code')
  a,d,c,m=f.consume(RECOMMENDED+'?state='+state+'&auth_code=code')
  self.assertEqual((a,d,c,m),('TEST-100',hashlib.sha256(b'TEST-100:secret').hexdigest(),'code','fyers-smart'))
  with self.assertRaises(ValueError):f.consume(RECOMMENDED+'?state='+state+'&auth_code=code')
 def test_expiry(self):
  times=[1]
  f=AuthFlow(lambda:times[0]);url=f.begin('TEST-100','secret',LOOPBACK,'fyers-prime')
  q=urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
  times[0]+=601
  with self.assertRaises(ValueError):f.consume(LOOPBACK+'?state='+q['state'][0]+'&auth_code=code')
 def test_reject_redirect(self):
  f=AuthFlow()
  with self.assertRaises(ValueError):f.begin('TEST-100','secret','https://example.org/','fyers')
class ModeSwitchTest(unittest.IsolatedAsyncioTestCase):
 async def test_mode_switch_and_disconnect(self):
  import server,os
  from unittest.mock import patch,AsyncMock
  with patch.object(server,"MODE","replay"),patch.object(server,"LIVE",False),patch.object(server,"SMART",False),patch.object(server,"hub",server.Hub()),patch.object(server,"start_services",AsyncMock()),patch.object(server,"stop_services",AsyncMock()),patch("server.importlib.util.find_spec",return_value=object()),patch.dict(os.environ,{},clear=False):
   await server.switch_mode("fyers-smart","TEST-100:fixture-token")
   self.assertEqual(server.MODE,"fyers-smart")
   self.assertEqual(os.environ["FYERS_ACCESS_TOKEN"],"TEST-100:fixture-token")
   self.assertNotIn("fixture-token",json.dumps(server.hub.snapshot()))
   await server.switch_mode("replay")
   self.assertEqual(server.MODE,"replay")
   self.assertNotIn("FYERS_ACCESS_TOKEN",os.environ)
 async def test_switch_rollback(self):
  import server,os
  from unittest.mock import patch,AsyncMock
  with patch.object(server,"MODE","replay"),patch.object(server,"LIVE",False),patch.object(server,"SMART",False),patch.object(server,"hub",server.Hub()),patch.object(server,"start_services",AsyncMock(side_effect=[RuntimeError("fixture"),None])),patch.object(server,"stop_services",AsyncMock()),patch("server.importlib.util.find_spec",return_value=object()),patch.dict(os.environ,{},clear=False):
   with self.assertRaises(ValueError):await server.switch_mode("fyers-prime","TEST-100:fixture-token")
   self.assertEqual(server.MODE,"replay")
   self.assertFalse(server.LIVE)
   self.assertNotIn("FYERS_ACCESS_TOKEN",os.environ)
if __name__=='__main__':unittest.main()
