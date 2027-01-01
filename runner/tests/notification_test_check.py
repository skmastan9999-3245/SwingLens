import asyncio,sys,tempfile
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from fyers_alerts import Notifications,send

async def run(folder):
    n=Notifications(folder)
    url='https://api-t2.fyers.in/test?key=example'
    q=dict(op='test',confirmed=True,url=url)
    before=n.view()
    for invalid in (dict(confirmed=False),dict(enabled=True),dict(url='https://other.example/'),dict(url='http://api-t2.fyers.in/test')):
        try:await n.test_once({**q,**invalid},lambda u:None)
        except ValueError:pass
        else:raise AssertionError('accepted unsafe test')
    with patch('fyers_alerts.http.client.HTTPSConnection') as connection:
        conn=connection.return_value
        conn.getresponse.return_value.status=204
        assert '204' in await n.test_once(q,send)
        assert 'Wait' in await n.test_once(q,send)
        conn.request.assert_called_once_with('POST','/test?key=example',body=b'')
        conn.close.assert_called_once()
        assert n.view()==before and not n.url and not n.path.exists() and len(list((folder/'automate-buy').glob('alert-*')))==1
        n.next_test=0
        n.url=url
        assert 'separate' in await n.test_once(q,send)
        n.url='https://api-t2.fyers.in/daily'
        conn.request.side_effect=TimeoutError(url)
        result=await n.test_once(q,send)
        assert 'uncertain' in result and url not in result and not n.busy and not n.day
        assert conn.request.call_count==2 and n.url.endswith('/daily')
with tempfile.TemporaryDirectory() as root:asyncio.run(run(Path(root)))
print('Offline webhook test passed')
