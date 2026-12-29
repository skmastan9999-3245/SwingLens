import os,sys,subprocess,time,json,tempfile,shutil,urllib.request,urllib.error
from pathlib import Path
root=Path(__file__).resolve().parents[1]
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
                if len(d['quotes'])==24 and d['alerts']:break
            except OSError:pass
            time.sleep(.3)
        else:raise RuntimeError('Replay did not produce alerts')
        assert not d['error'] and d['mode']=='replay'
        key='a'*64
        (target/'data/bridge-key').write_text(key)
        hosted='https://swinglens-two.vercel.app'
        def remote(route,origin=hosted,token=key,method='GET'):
            return open_url(urllib.request.Request(url+route,method=method,headers={'Origin':origin,'X-SwingLens-Bridge':token}),timeout=3)
        with remote('/api/runner') as response:
            assert response.headers['Access-Control-Allow-Origin']==hosted
            assert json.load(response)['mode']=='replay'
        for route,origin,secret in [('/api/runner','https://example.com',key),('/api/runner',hosted,'wrong'),('/api/pairs',hosted,key)]:
            try:remote(route,origin,secret)
            except urllib.error.HTTPError as e:assert e.code==403
            else:raise AssertionError('Unpaired or out-of-scope browser accepted')
        pre=urllib.request.Request(url+'/api/runner',method='OPTIONS',headers={'Origin':hosted,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'X-SwingLens-Bridge','Access-Control-Request-Private-Network':'true'})
        with open_url(pre,timeout=3) as response:assert response.headers['Access-Control-Allow-Private-Network']=='true'
        print('Paired hosted bridge and rejected origin/token/path tests passed')

        print('Replay:',len(d['quotes']),d['scanned'],len(d['alerts']))
        for minutes in [1,5,15]:
            bars=json.loads(get('/api/bars/SIM01/'+str(minutes)))
            assert len(bars)>=8 and all(b['l']<=b['c']<=b['h'] for b in bars)
        with open_url(url+'/api/live',timeout=4) as stream:
            assert stream.readline().startswith(b'data:')
            stream.readline()
            assert stream.readline().startswith(b'data:')
        assert b'Private runner' in get('/desk')
        with open_url(url+'/desk?embed=1') as r:
            assert 'frame-ancestors https://swinglens-two.vercel.app' in r.headers['Content-Security-Policy']
            assert not r.headers.get('X-Frame-Options')
            assert b'data-embedded="true"' in r.read()
        with open_url(url+'/desk') as r:
            assert r.headers['X-Frame-Options']=='DENY'
        with open_url(url+'/broker?embed=1') as r:
            assert 'frame-ancestors https://swinglens-two.vercel.app' in r.headers['Content-Security-Policy']
            assert b'App secret' in r.read()
        try:remote('/api/broker/status',hosted,key)
        except urllib.error.HTTPError as e:assert e.code==403
        else:raise AssertionError('Broker credential API unexpectedly accessible from hosted origin')
        bs=json.loads(get('/api/broker/status'));assert bs['mode']=='replay'
        meta=json.loads(get('/api/broker/saved'));assert meta['saved']==False and 'digest' not in meta and 'token' not in meta
        for private in ['/api/broker/saved','/api/broker/forget','/api/broker/auth/start']:
            try:remote(private,hosted,key)
            except urllib.error.HTTPError as e:assert e.code==403
            else:raise AssertionError('Saved credential route accessible from hosted origin')
        # Reject unknown broker mode without calling FYERS or exposing credential values.
        try:post('/api/broker/auth/start',b'{"app_id":"TEST-100","secret":"fixture-secret","redirect":"https://invalid.invalid","mode":"fyers-smart"}')
        except urllib.error.HTTPError as e:assert e.code==400 and b'fixture-secret' not in e.read()
        print('Embedded desk framing and private broker endpoint checks passed')

        assert b'Market watch' in get('/')
        assert post('/api/pairs',b'[{"symbol":"SIM","reported":"2025-01-01","estimate":100,"actual":120}]')['count']==1
        try:open_url(urllib.request.Request(url+'/api/research/recorded',data=b'{}'))
        except urllib.error.HTTPError as e:assert e.code==403
        else:raise AssertionError('Cross origin check failed')
        result=post('/api/research/recorded')
        assert result['symbols']==24
        with (target/'data/daily.csv').open('w') as f:
            f.write('symbol,date,open,high,low,close,volume\n')
            for i,b in enumerate(a):
                f.write(f"SIM,{today+timedelta(days=i)},{b['o']},{b['h']},{b['l']},{b['c']},{b['v']}\n")
        result=post('/api/research/daily')
        assert result['n']>=1 and b'Target HIT' in get('/api/trades.csv')
        print('Runner API, streaming, signal, EPS, daily and recorded research checks passed')
    finally:
        proc.terminate();proc.wait(timeout=15)
