import sys,unittest,json,urllib.parse,hashlib,io,urllib.error
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from broker_auth import AuthFlow,RECOMMENDED,LOOPBACK,exchange,verify_market_token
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
 def test_quote_validation_requires_actual_market_data(self):
  from unittest.mock import patch
  with patch('broker_auth.request_json',return_value={'s':'ok','d':[{'n':'NSE:SBIN-EQ','s':'ok','v':{'lp':810.0}}]}) as call:
   verify_market_token('TEST-100','fixture-token')
   self.assertEqual(call.call_args.args[0].get_header('Authorization'),'TEST-100:fixture-token')
  for response in ({'s':'error','code':-16,'message':'fixture-token'}, {'s':'ok','d':[]}, {'s':'ok','d':[{'n':'NSE:SBIN-EQ','s':'error'}]}):
   with patch('broker_auth.request_json',return_value=response):
    with self.assertRaises(ValueError) as err:verify_market_token('TEST-100','fixture-token')
    self.assertNotIn('fixture-token',str(err.exception))
 def test_exchange_errors_report_only_numeric_code(self):
  from unittest.mock import patch
  with patch('broker_auth.request_json',return_value={'s':'error','code':-371,'message':'secret-code'}):
   with self.assertRaisesRegex(ValueError,'FYERS code -371') as err:exchange('digest','secret-code')
   self.assertNotIn('secret-code',str(err.exception))
  with patch('broker_auth.request_json',return_value={'s':'ok','code':200,'access_token':'fixture-token'}):
   self.assertEqual(exchange('digest','secret-code'),'fixture-token')
 def test_http_errors_do_not_echo_response(self):
  from unittest.mock import patch
  error=urllib.error.HTTPError('https://api-t1.fyers.in/api/v3/validate-authcode',400,'test',None,io.BytesIO(b'{"s":"error","code":-371,"message":"private fixture"}'))
  with patch('broker_auth.urllib.request.build_opener') as op:
   op.return_value.open.side_effect=error
   with self.assertRaisesRegex(ValueError,'FYERS code -371, HTTP 400') as err:exchange('digest','secret-code')
   self.assertNotIn('private fixture',str(err.exception))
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
 async def test_manual_invalid_token_does_not_switch_mode(self):
  import server
  from unittest.mock import patch,AsyncMock
  req=AsyncMock();req.json.return_value={'app_id':'TEST-100','access_token':'fixture-token','mode':'fyers-smart'}
  with patch.object(server,'verify_market_token',side_effect=ValueError('Token rejected (FYERS code -16)')),patch.object(server,'switch_mode',AsyncMock()) as switch:
   result=await server.broker_token(req)
   self.assertEqual(result.status_code,400);switch.assert_not_called()
   self.assertNotIn(b'fixture-token',result.body)
 async def test_switch_rollback(self):
  import server,os
  from unittest.mock import patch,AsyncMock
  with patch.object(server,"MODE","replay"),patch.object(server,"LIVE",False),patch.object(server,"SMART",False),patch.object(server,"hub",server.Hub()),patch.object(server,"start_services",AsyncMock(side_effect=[RuntimeError("fixture"),None])),patch.object(server,"stop_services",AsyncMock()),patch("server.importlib.util.find_spec",return_value=object()),patch.dict(os.environ,{},clear=False):
   with self.assertRaises(ValueError):await server.switch_mode("fyers-prime","TEST-100:fixture-token")
   self.assertEqual(server.MODE,"replay")
   self.assertFalse(server.LIVE)
   self.assertNotIn("FYERS_ACCESS_TOKEN",os.environ)
if __name__=='__main__':unittest.main()
