"""FYERS individual-app OAuth. App secret is hashed on the private local runner."""
import hashlib,hmac,json,re,secrets,time,urllib.parse,urllib.request

LOGIN='https://api-t1.fyers.in/api/v3/generate-authcode'
TOKEN='https://api-t1.fyers.in/api/v3/validate-authcode'
RECOMMENDED='https://trade.fyers.in/api-login/redirect-uri/index.html'
LOOPBACK='http://127.0.0.1:8765/fyers-callback'
MODES={'fyers-smart','fyers-prime','fyers'}
APP=re.compile(r'^[A-Za-z0-9_-]{3,100}$')
def safe_text(s,max_len):
    if not isinstance(s,str) or not 1<=len(s)<=max_len or any(x.isspace() for x in s):raise ValueError('Invalid credential input')
    return s
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise ValueError('Unexpected FYERS response redirect')

def exchange(digest,code):
    payload=json.dumps({'grant_type':'authorization_code','appIdHash':digest,'code':code}).encode()
    req=urllib.request.Request(TOKEN,data=payload,headers={'Content-Type':'application/json','Accept':'application/json'},method='POST')
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=20) as response:
            raw=response.read(65537)
        if len(raw)>65536:raise ValueError()
        d=json.loads(raw)
        if d.get('s')!='ok' or str(d.get('code'))!='200':raise ValueError()
        return safe_text(d['access_token'],8192)
    except Exception:
        raise ValueError('FYERS did not accept the authorization code. Check app permissions, secret, redirect URL and login expiry.') from None

class AuthFlow:
    def __init__(self,clock=time.monotonic):
        self.clock=clock;self.pending=None;self.next_allowed=0
    def begin(self,app_id,secret,redirect,mode):
        if self.clock()<self.next_allowed:raise ValueError('Wait briefly before starting another FYERS login.')
        app_id=safe_text(app_id,100);secret=safe_text(secret,1024)
        if not APP.fullmatch(app_id) or mode not in MODES or redirect not in (RECOMMENDED,LOOPBACK):raise ValueError('Use your registered FYERS app ID, redirect URL, and plan.')
        state=secrets.token_urlsafe(32)
        self.pending={'app_id':app_id,'digest':hashlib.sha256((app_id+':'+secret).encode()).hexdigest(),'redirect':redirect,'mode':mode,'state':state,'expiry':self.clock()+600}
        self.next_allowed=self.clock()+10
        return LOGIN+'?'+urllib.parse.urlencode({'client_id':app_id,'redirect_uri':redirect,'response_type':'code','state':state})
    def consume(self,url):
        if not self.pending or self.clock()>self.pending['expiry']:
            self.pending=None;raise ValueError('Start a fresh FYERS login.')
        if not isinstance(url,str) or len(url)>20000:raise ValueError('Invalid redirect URL.')
        d=self.pending;parsed=urllib.parse.urlsplit(url.strip());expected=urllib.parse.urlsplit(d['redirect'])
        if (parsed.scheme,parsed.netloc,parsed.path)!=(expected.scheme,expected.netloc,expected.path) or parsed.fragment:raise ValueError('Paste the exact registered redirect URL returned by FYERS.')
        q=urllib.parse.parse_qs(parsed.query,keep_blank_values=True)
        if len(q.get('state',[]))!=1 or not hmac.compare_digest(q['state'][0],d['state']):raise ValueError('Login state mismatch; do not use this authorization code.')
        if len(q.get('auth_code',[]))!=1:raise ValueError('FYERS authorization code missing.')
        code=safe_text(q['auth_code'][0],16000)
        self.pending=None
        return d['app_id'],d['digest'],code,d['mode']
    def clear(self):self.pending=None
