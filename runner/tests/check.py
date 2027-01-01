import os,sys,subprocess,time,json,tempfile,shutil,urllib.request,urllib.error
from pathlib import Path
root=Path(__file__).resolve().parents[1]
subprocess.run([sys.executable,str(root/"tests"/"scanners_check.py")],check=True)
subprocess.run([sys.executable,str(root/"tests"/"manual_order_check.py")],check=True)
subprocess.run([sys.executable,str(root/"tests"/"notification_test_check.py")],check=True)
subprocess.run([sys.executable,str(root/"tests"/"automate_buy_check.py")],check=True)
subprocess.run([sys.executable,str(root/"tests"/"option_check.py")],check=True)
sys.path.insert(0,str(root))
from strategies import backtest,eps_for,IST
from datetime import datetime,timedelta
t=int(datetime(2025,1,6,9,15,tzinfo=IST).timestamp())
a=[dict(t=t+300*i,o=100,h=101,l=99,c=100,v=100) for i in range(31)]
a[20].update(c=102,h=103,v=210)
a[21].update(o=102,h=120,l=90)
trades=backtest({'SIM':a},{},15)
assert len(trades)==1 and trades[0]['outcome']=='SL' and trades[0]['net']==-5.3
a[21].update(l=101,c=110)
assert backtest({'SIM':a},{},15)[0]['outcome']=='Target HIT'
today=datetime.fromtimestamp(t,IST).date()
assert eps_for({'SIM':[(today,31),(today-timedelta(days=2),17)]},'SIM',t)==17
with tempfile.TemporaryDirectory() as temp:
    base=Path(temp)
    target=base/'runner'
    shutil.copytree(root,target,ignore=shutil.ignore_patterns('data','build','settings.json','.venv','*.log','__pycache__'))
    shutil.copytree(root.parent/'public',base/'public')
    (base/'app').mkdir()
    shutil.copyfile(root.parent/'app/screen.html',base/'app/screen.html')
    env={k:v for k,v in os.environ.items() if k not in ('REDIS_URL','DATABASE_URL','FYERS_ACCESS_TOKEN','KITE_API_KEY','KITE_ACCESS_TOKEN')}
    # Match installed startup, including history warm-up. Use cached fixture
    # reports on either side of the 15:50 cutoff to keep the test offline.
    cache=target/'data'/'nse-eod'
    cache.mkdir(parents=True)
    for delta in (0,1,2,3,4):
        day=str(datetime.now(IST).date()-timedelta(days=delta))
        (cache/(day+'.json')).write_text(json.dumps({str(i):[day,10,11,9,10,10,10] for i in range(500)}))
    env.update(SWING_VERSION='3.0.15',SWING_DATA_DIR=str(target/'data'))
    proc=subprocess.Popen([sys.executable,'launch.py','--no-open'],cwd=target,env=dict(env,SWING_MODE='replay'))
    url='http://127.0.0.1:8765'
    open_url=urllib.request.build_opener(urllib.request.ProxyHandler({})).open
    def get(route):
        return open_url(url+route,timeout=5).read()
    def post(route,body=b'{}'):
        return json.load(open_url(urllib.request.Request(url+route,data=body,headers={'Origin':url,'X-SwingLens':'1','Content-Type':'application/json'}),timeout=5))
    try:
        for _ in range(150):
            assert proc.poll() is None
            try:
                d=json.loads(get('/api/runner'))
                if d['strategy']=='ema20-small-v1' and d['lens'] is None:break
            except OSError:pass
            time.sleep(.3)
        else:raise RuntimeError('EMA runner did not start')
        assert not d['error'] and d['mode']=='replay'
        assert d["version"]=="3.0.15" and not d["dashboardActive"]
        key='a'*64
        (target/'data/bridge-key').write_text(key)
        hosted='https://swinglens-two.vercel.app'
        def remote(route,origin=hosted,token=key,method='GET'):
            return open_url(urllib.request.Request(url+route,method=method,headers={'Origin':origin,'X-SwingLens-Bridge':token}),timeout=3)
        with remote('/api/runner') as response:
            assert response.headers['Access-Control-Allow-Origin']==hosted
            assert json.load(response)['mode']=='replay'
        with remote('/api/runner?desk=1') as response:
            assert json.load(response)['dashboardActive']
        assert json.loads(get('/api/runner'))["dashboardActive"]
        with remote('/api/geetha') as response:
            assert 'Waiting' in json.load(response)['status']
        try:remote('/api/manual-orders',method='POST')
        except urllib.error.HTTPError as e:assert e.code==403
        else:raise AssertionError('Hosted access to local trading route')
        def change_policy(value,token):
            req=urllib.request.Request(url+'/api/control/automatic',data=json.dumps(dict(enabled=value)).encode(),
                headers={'Origin':hosted,'X-SwingLens-Bridge':token,'Content-Type':'application/json'})
            with open_url(req,timeout=3) as r:return json.load(r)
        for value,token,expected in [(True,'wrong',403),(1,key,400)]:
            try:change_policy(value,token)
            except urllib.error.HTTPError as e:assert e.code==expected
            else:raise AssertionError('Invalid auto-update preference accepted')
        for value in [True,False]:
            assert change_policy(value,key)['enabled'] is value
            assert json.loads(get('/api/runner'))['autoUpdates'] is value
        offer=dict(current='3.0.15',version='3.0.16',id='b'*32,later=False)
        (target/'data'/'worker-offer.json').write_text(json.dumps(offer))
        with remote('/api/runner') as response:
            assert json.load(response)["updateOffer"]['id']==offer['id']
        for body in (dict(offer,accept=1),dict(offer,accept=True,id='c'*32),dict(offer,accept=True,version='3.0.17')):
            try:post('/api/control/update',json.dumps(body).encode())
            except urllib.error.HTTPError as e:assert e.code==409
            else:raise AssertionError("Invalid update approval accepted")
        assert not (target/'data'/'worker-response.json').exists()
        for decision in (False,True):
            body=json.dumps(dict(offer,accept=decision)).encode()
            req=urllib.request.Request(url+'/api/control/update',data=body,headers={'Origin':hosted,'X-SwingLens-Bridge':key,'Content-Type':'application/json'})
            with open_url(req,timeout=3) as response:assert json.load(response)["ok"]
            assert json.loads((target/'data'/'worker-response.json').read_text())["accept"] is decision
        print('Installed worker, dashboard detection and exact update approvals passed')
        for route,origin,secret in [('/api/control/update',hosted,'wrong'),('/api/runner','https://example.com',key),('/api/runner',hosted,'wrong'),('/api/pairs',hosted,key)]:
            try:remote(route,origin,secret)
            except urllib.error.HTTPError as e:assert e.code==403
            else:raise AssertionError('Unpaired or out-of-scope browser accepted')
        pre=urllib.request.Request(url+'/api/runner',method='OPTIONS',headers={'Origin':hosted,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'X-SwingLens-Bridge','Access-Control-Request-Private-Network':'true'})
        with open_url(pre,timeout=3) as response:assert response.headers['Access-Control-Allow-Private-Network']=='true'
        print('Paired hosted bridge and rejected origin/token/path tests passed')

        assert b'EMA20' in get('/desk')
        assert 'quotes' not in d and 'alerts' not in d
        with open_url(url+'/broker?embed=1') as r:
            assert 'frame-ancestors https://swinglens-two.vercel.app' in r.headers['Content-Security-Policy']
            assert b'App secret' in r.read()
        try:remote('/api/broker/status',hosted,key)
        except urllib.error.HTTPError as e:assert e.code==403
        else:raise AssertionError('Broker credential API unexpectedly accessible from hosted origin')
        bs=json.loads(get('/api/broker/status'));assert bs['mode']=='replay'
        meta=json.loads(get('/api/broker/saved'));assert meta['saved']==False and 'digest' not in meta and 'token' not in meta
        for private in ['/api/broker/saved','/api/broker/forget','/api/broker/auth/start','/api/notifications']:
            try:remote(private,hosted,key)
            except urllib.error.HTTPError as e:assert e.code==403
            else:raise AssertionError('Saved credential route accessible from hosted origin')
        # Reject unknown broker mode without calling FYERS or exposing credential values.
        try:post('/api/broker/auth/start',b'{"app_id":"TEST-100","secret":"fixture-secret","redirect":"https://invalid.invalid","mode":"fyers-smart"}')
        except urllib.error.HTTPError as e:assert e.code==400 and b'fixture-secret' not in e.read()
        print('Embedded desk framing and private broker endpoint checks passed')

        # Historical simulation is confined to the options dialog.
        page=get('/')
        stocks,options=page.split(b'<dialog id="optDesk"',1)
        options,tail=options.split(b'</dialog>',1)
        assert b'EMA20' in stocks and b'Backtest' not in stocks+tail
        assert b'Backtest' in options and b'id="opRun"' in options
        assert b'OptionModel' in get('/ui/option-model.js')
        assert b'openOptions' in get('/ui/options.js')
        for path in ['/api/research/daily','/api/universe','/api/alerts']:
            try:get(path)
            except urllib.error.HTTPError as e:assert e.code==404
            else:raise AssertionError(path)
        from ema_check import check
        check()
    finally:
        proc.terminate();proc.wait(timeout=15)
