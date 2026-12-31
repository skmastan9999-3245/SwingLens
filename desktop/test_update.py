import io,unittest,tempfile,hashlib,json,zipfile
from unittest.mock import patch
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives import serialization
from update import *
from attestation import verify_file, REPO_ID
class TestUpdate(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.key=Ed25519PrivateKey.generate()
  self.pub=self.key.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)
  self.boot=self.root/'bootstrap';self.boot.mkdir()
  self.make(self.boot,'3.0.0')
 def verify_fixture(self,raw,sig):self.key.public_key().verify(sig,raw)
 def tearDown(self):self.tmp.cleanup()
 def make(self,d,v):
  p=d/PAYLOAD
  with zipfile.ZipFile(p,'w') as z:
   z.writestr('runner/launch.py','# fixture');z.writestr('runner/web/index.html','<html></html>')
  m=dict(product='SwingLensHybrid',platform='windows-x64',protocol=1,version=v,size=p.stat().st_size,sha256=hashlib.sha256(p.read_bytes()).hexdigest())
  raw=json.dumps(m).encode();(d/MANIFEST).write_bytes(raw);(d/SIG).write_bytes(self.key.sign(raw))
  return raw,self.key.sign(raw),p
 def test_signature_and_hash(self):
  raw=(self.boot/MANIFEST).read_bytes();sig=(self.boot/SIG).read_bytes()
  m=verified_manifest(raw,sig,self.verify_fixture)
  with self.assertRaises(Exception):verified_manifest(raw+b' ',sig,self.verify_fixture)
  verify_payload(self.boot/PAYLOAD,m)
  with (self.boot/PAYLOAD).open('ab') as f:f.write(b'corrupt')
  with self.assertRaises(ValueError):verify_payload(self.boot/PAYLOAD,m)
 def test_release_choice(self):
  rs=[{'tag_name':t,'draft':False,'prerelease':False} for t in ['java-runner-v9.0.0','hybrid-v3.0.1','hybrid-v3.0.10','hybrid-v3.0.2']]
  self.assertEqual(choose_release(rs,'3.0.2'),'hybrid-v3.0.10')
  self.assertIsNone(choose_release(rs,'3.0.10'))
 def test_zip_traversal(self):
  p=self.root/'evil.zip'
  with zipfile.ZipFile(p,'w') as z:z.writestr('../escape','bad')
  with self.assertRaises(ValueError):extract(p,self.root/'dest')
  self.assertFalse((self.root/'escape').exists())
 def test_clean_slot(self):
  up=Updater(self.root/'state',self.boot,verify=self.verify_fixture)
  v=up.bootstrap_version();self.assertEqual(v,'3.0.0')
  d=up.installed(v);(d/'runner'/'launch.py').write_text('modified')
  self.assertEqual((up.installed(v)/'runner'/'launch.py').read_text(),'# fixture')
 def test_offline_fallback_and_floor(self):
  up=Updater(self.root/'state',self.boot,verify=self.verify_fixture)
  with patch('update.fetch',side_effect=OSError):
   current,candidate,floor=up.startup()
  self.assertEqual((current,candidate,floor),('3.0.0',None,'3.0.0'))
  # Stage a signed replacement, retain prior current until health checks confirm.
  newer=self.root/'new';newer.mkdir();raw,sig,p=self.make(newer,'3.0.1')
  resp=json.dumps([{'tag_name':'hybrid-v3.0.1','draft':False,'prerelease':False}]).encode()
  def fake(url,limit):return resp if 'api.github' in url else p.read_bytes()
  with patch('update.fetch',side_effect=fake),patch('update.release_assets',return_value=(raw,sig,'https://github.com/fixture.zip')):
   self.assertEqual(up.available(),'3.0.1')
   self.assertEqual(up.read()['floor'],'3.0.0')
   self.assertFalse((up.slots/'3.0.1').exists())
   self.assertEqual(up.download('3.0.1'),'3.0.1')
   up.trial('3.0.0','3.0.1')
  self.assertEqual(up.read()['current'],'3.0.0')
  # Failure/interrupt keeps floor at 3.0.1 and previous confirmed worker.
  with patch('update.fetch',return_value=resp):self.assertEqual(up.startup(),('3.0.0',None,'3.0.1'))
  up.confirm('3.0.1','3.0.1');self.assertEqual(up.read()['current'],'3.0.1')
 def test_install_upgrade(self):
  up=Updater(self.root/'state',self.boot,verify=self.verify_fixture)
  up.startup()
  self.make(self.boot,'3.0.14')
  self.assertEqual(up.startup(),('3.0.0','3.0.14','3.0.14'))
  up.confirm('3.0.14','3.0.14')
  self.assertEqual(up.startup(),('3.0.14',None,'3.0.14'))
 def test_approved_switch(self):
  from maintenance import approved_update
  from unittest.mock import Mock
  u=Mock();u.download.return_value='3.0.14'
  steps=[]
  def go(v):steps.append('start'+v)
  def cycle(launch, busy=False):
   return approved_update(u,'3.0.13','3.0.14',lambda:dict(version='3.0.13',maintenanceBusy=busy),
    lambda v:steps.append('prepare'),lambda:steps.append('stop'),launch,lambda text:None)
  self.assertEqual(cycle(go,True),'busy')
  self.assertEqual(steps,['prepare']);u.trial.assert_not_called()
  steps.clear()
  self.assertEqual(cycle(go),'updated')
  self.assertEqual(steps,['prepare','stop','start3.0.14'])
  def crash(v):
   go(v)
   if v=='3.0.14':raise RuntimeError()
  steps.clear()
  self.assertEqual(cycle(crash),'restored')
  self.assertEqual(steps,['prepare','stop','start3.0.14','stop','start3.0.13'])
  u.confirm.assert_called_with('3.0.13','3.0.14')
 def test_one_dashboard(self):
  from maintenance import connect_dashboard,release_status
  from unittest.mock import Mock
  launch=Mock()
  state=Mock(side_effect=[None,{},dict(dashboardActive=True)])
  self.assertIn("Reconnected",connect_dashboard(state,launch,lambda delay:None))
  launch.assert_not_called()
  connect_dashboard(lambda:dict(dashboardActive=False),launch,lambda delay:None)
  launch.assert_called_once()
  self.assertNotIn('Up to date',release_status('3.0.10','3.0.14'))
  self.assertIn('Up to date',release_status('3.0.15','3.0.15'))
 def test_rollback_upgrade(self):
  up=Updater(self.root/'state',self.boot,verify=self.verify_fixture)
  self.make(self.boot,'3.0.10')
  up.startup()
  up.confirm('3.0.10','3.0.14')
  self.make(self.boot,'3.0.15')
  self.assertEqual(up.startup(),('3.0.10','3.0.15','3.0.15'))
 def test_attestor_command_policy(self):
  from types import SimpleNamespace
  p=self.root/'dummy';p.write_text('fixture')
  good=json.dumps([{"verificationResult":{"signature":{"certificate":{"sourceRepositoryIdentifier":REPO_ID}}}}])
  with patch('attestation.subprocess.run',return_value=SimpleNamespace(returncode=0,stdout=good)) as run:
   self.assertTrue(verify_file(p,p,p,p))
   args=run.call_args.args[0];self.assertIn('--source-ref',args);self.assertIn('refs/heads/main',args);self.assertIn('--deny-self-hosted-runners',args)
  bad=good.replace(REPO_ID,'invalid')
  with patch('attestation.subprocess.run',return_value=SimpleNamespace(returncode=0,stdout=bad)):
   with self.assertRaises(ValueError):verify_file(p,p,p,p)
class LauncherUpgrade(unittest.TestCase):
 def test_handoff(self):
  from maintenance import claim_launcher
  from unittest.mock import Mock
  busy=Mock(side_effect=OSError())
  stop=Mock()
  self.assertFalse(claim_launcher(busy,False,lambda:True,stop))
  self.assertFalse(claim_launcher(busy,True,lambda:False,stop,lambda _:None,5))
  stop.assert_not_called()
  acquire=Mock(side_effect=[OSError(),OSError(),None])
  self.assertTrue(claim_launcher(acquire,True,lambda:True,stop,lambda _:None))
  stop.assert_called_once()
 def test_runtime_reuse(self):
  from maintenance import compatible_runtime
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp);old=root/'3.0.21';exe=old/'Scripts'/'python.exe'
   exe.parent.mkdir(parents=True);exe.touch();(old/'pyvenv.cfg').touch()
   (old/'requirements.sha256').write_text('same')
   self.assertEqual(compatible_runtime(root,'same',lambda p:True),exe)
   self.assertIsNone(compatible_runtime(root,'new',lambda p:True))
   self.assertIsNone(compatible_runtime(root,'same',lambda p:False))
   self.assertTrue(exe.exists())
 def test_install_layout(self):
  script=Path(__file__).with_name('SwingLensHybrid.iss').read_text()
  self.assertNotIn(r'{app}\SwingLensLauncher.exe',script)
  self.assertEqual(script.count(r'{app}\{code:InstallSlot}'),6)
  self.assertIn('Parameters: "--installed"',script)

if __name__=='__main__':unittest.main()
