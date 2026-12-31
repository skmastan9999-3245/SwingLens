import sys,unittest,json,urllib.parse,hashlib,tempfile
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
  from unittest.mock import patch,MagicMock
  response=MagicMock();response.status_code=400;response.iter_content.return_value=[b'{"s":"error","code":-371,"message":"private fixture"}']
  with patch('broker_auth.requests.request') as request:
   request.return_value.__enter__.return_value=response
   with self.assertRaisesRegex(ValueError,'FYERS code -371, HTTP 400') as err:exchange('digest','secret-code')
   self.assertNotIn('private fixture',str(err.exception))
   args,kwargs=request.call_args
   self.assertEqual(args,('POST','https://api-t1.fyers.in/api/v3/validate-authcode'))
   self.assertFalse(kwargs['allow_redirects'])
   self.assertEqual(json.loads(kwargs['data']),{'grant_type':'authorization_code','appIdHash':'digest','code':'secret-code'})
 def test_requests_transport_success_and_bare_403(self):
  from unittest.mock import patch,MagicMock
  response=MagicMock();response.status_code=200;response.iter_content.return_value=[b'{"s":"ok","code":200,"access_token":"fixture-token"}']
  with patch('broker_auth.requests.request') as request:
   request.return_value.__enter__.return_value=response
   self.assertEqual(exchange('digest','secret-code'),'fixture-token')
   self.assertEqual(request.call_count,1)
   response.status_code=403;response.iter_content.return_value=[b'<html>private information</html>']
   with self.assertRaisesRegex(ValueError,'HTTP 403') as err:exchange('digest','secret-code')
   self.assertNotIn('private information',str(err.exception))
   self.assertEqual(request.call_count,2)
class VaultTest(unittest.TestCase):
 def test_encrypted_backend_contract_and_daily_expiry(self):
  from broker_vault import Vault,daily_expiry
  from datetime import datetime,timezone,timedelta
  # Reversible fixture only; production must use Windows DPAPI.
  backend=lambda data,protect:bytes(x^0xA5 for x in data)
  now=[datetime(2026,12,29,6,31,tzinfo=timezone(timedelta(hours=5,minutes=30))).timestamp()]
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'fixture';v=Vault(p,backend,lambda:now[0]);v.save('TEST-100','a'*64,'fyers-smart','fixture-token')
   self.assertNotIn(b'fixture-token',p.read_bytes());self.assertEqual(v.active_token(v.read()),'fixture-token')
   meta=v.metadata();self.assertTrue(meta['session_current']);self.assertNotIn('token',meta);self.assertNotIn('digest',meta)
   now[0]=daily_expiry(now[0]);self.assertIsNone(v.active_token(v.read()));v.clear_token();self.assertIsNone(v.read()['token'])
   v.forget();self.assertFalse(v.metadata()['saved'])
 @unittest.skipUnless(sys.platform=='win32','Windows DPAPI test runs in Windows release CI')
 def test_real_current_user_dpapi(self):
  from broker_vault import Vault
  with tempfile.TemporaryDirectory() as d:
   from broker_vault import read_preferences,save_preferences
   old=Path(d)/'watch.json'
   old.write_text('["WATCHTEST"]')
   self.assertEqual(read_preferences(old,[]),['WATCHTEST'])
   self.assertFalse(old.exists())
   self.assertNotIn(b'WATCHTEST',old.with_suffix('.dpapi').read_bytes())
   self.assertEqual(read_preferences(old,[]),['WATCHTEST'])
   p=Path(d)/'windows-vault';v=Vault(p);v.save('TEST-100','b'*64,'fyers-smart','fixture-token')
   self.assertNotIn(b'fixture-token',p.read_bytes());self.assertEqual(v.read()['token'],'fixture-token')
   p.write_bytes(p.read_bytes()[:-1]+bytes([p.read_bytes()[-1]^1]))
   self.assertRaises(ValueError,v.read)
   v.forget()
 def test_non_windows_has_no_plaintext_fallback(self):
  if sys.platform=='win32':self.skipTest('Windows only')
  from broker_vault import Vault
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'no-vault';v=Vault(p)
   self.assertFalse(v.available);self.assertRaises(ValueError,v.save,'TEST-100','b'*64,'fyers-smart','fixture-token');self.assertFalse(p.exists())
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
 async def test_saved_session_reuses_verified_token(self):
  import server
  from unittest.mock import patch,AsyncMock,MagicMock
  req=AsyncMock();req.json.return_value={'use_saved':True}
  fixture={'app_id':'TEST-100','digest':'d'*64,'mode':'fyers-smart','token':'fixture-token'}
  v=MagicMock();v.read.return_value=fixture;v.active_token.return_value='fixture-token'
  with patch.object(server,'vault',v),patch.object(server,'verify_market_token') as verify,patch.object(server,'switch_mode',AsyncMock()) as switch,patch.object(server,'auth',MagicMock()):
   result=await server.broker_start(req)
   verify.assert_called_once_with('TEST-100','fixture-token');switch.assert_awaited_once_with('fyers-smart','TEST-100:fixture-token')
   self.assertTrue(result['resumed']);self.assertNotIn('fixture-token',json.dumps(result))
 async def test_restore_retries_network_failure(self):
  import server
  from unittest.mock import patch,AsyncMock,MagicMock
  v=MagicMock();v.read.return_value={'app_id':'TEST-100','mode':'fyers-smart'};v.active_token.return_value='fixture'
  with patch.object(server,'MODE','replay'),patch.object(server,'vault',v),patch.object(server,'auth',server.AuthFlow()),patch.object(server,'hub',server.Hub()),patch.object(server,'verify_market_token',side_effect=[ValueError('could not reach FYERS'),None]),patch.object(server,'switch_mode',AsyncMock()) as switch,patch.object(server.asyncio,'sleep',AsyncMock()) as sleep:
   await server.restore()
   sleep.assert_awaited_once_with(5)
   switch.assert_awaited_once_with('fyers-smart','TEST-100:fixture')
   v.clear_token.assert_not_called()
 async def test_switch_rollback(self):
  import server,os
  from unittest.mock import patch,AsyncMock
  with patch.object(server,"MODE","replay"),patch.object(server,"LIVE",False),patch.object(server,"SMART",False),patch.object(server,"hub",server.Hub()),patch.object(server,"start_services",AsyncMock(side_effect=[RuntimeError("fixture"),None])),patch.object(server,"stop_services",AsyncMock()),patch("server.importlib.util.find_spec",return_value=object()),patch.dict(os.environ,{},clear=False):
   with self.assertRaises(ValueError):await server.switch_mode("fyers-prime","TEST-100:fixture-token")
   self.assertEqual(server.MODE,"replay")
   self.assertFalse(server.LIVE)
   self.assertNotIn("FYERS_ACCESS_TOKEN",os.environ)
from integrated_check import Cases as IntegratedCases
if __name__=='__main__':unittest.main()
