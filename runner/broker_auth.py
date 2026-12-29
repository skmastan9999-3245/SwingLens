"""FYERS individual-app OAuth. App secret is hashed on the private local runner."""
import hashlib,hmac,json,re,secrets,time,urllib.parse,urllib.request
import requests

LOGIN='https://api-t1.fyers.in/api/v3/generate-authcode'
TOKEN='https://api-t1.fyers.in/api/v3/validate-authcode'
RECOMMENDED='https://trade.fyers.in/api-login/redirect-uri/index.html'
LOOPBACK='http://127.0.0.1:8765/fyers-callback'
MODES={'fyers-smart','fyers-prime','fyers'}
APP=re.compile(r'^[A-Za-z0-9_-]{3,100}$')
def safe_text(s,max_len):
    if not isinstance(s,str) or not 1<=len(s)<=max_len or any(x.isspace() for x in s):raise ValueError('Invalid credential input')
    return s

QUOTES='https://api-t1.fyers.in/data/quotes?'+urllib.parse.urlencode({'symbols':'NSE:SBIN-EQ'})
def error_detail(d,status=None):
    # Never display arbitrary provider text: it may contain credentials or user data.
    code=d.get('code') if isinstance(d,dict) else None
    suffix=[]
    if isinstance(code,int) and not isinstance(code,bool) and abs(code)<=99999:suffix.append(f'FYERS code {code}')
    if isinstance(status,int) and 100<=status<=599:suffix.append(f'HTTP {status}')
    return ' ('+', '.join(suffix)+')' if suffix else ''
def request_json(req,operation):
    # FYERS documents that Python-urllib default HTTP requests can be rejected
    # with a bare 403 at its API edge. Its official SDK uses requests.
    # Keep redirects disabled; do not retry an authorization code automatically.
    try:
        with requests.request(req.get_method(),req.full_url,headers=dict(req.header_items()),
                              data=req.data,timeout=(5,20),allow_redirects=False,stream=True) as response:
            status=response.status_code
            raw=bytearray()
            for chunk in response.iter_content(chunk_size=8192):
                raw.extend(chunk)
                if len(raw)>65536:break
    except (requests.RequestException,OSError,ValueError):
        raise ValueError(operation+' could not reach FYERS. Check internet connection and prepare a fresh login.') from None
    try:
        d=json.loads(raw) if len(raw)<=65536 else {}
        if not isinstance(d,dict):d={}
    except (ValueError,TypeError):d={}
    if not 200<=status<300:
        raise ValueError(operation+' rejected'+error_detail(d,status)+'. Check the FYERS app permissions and fresh credentials.') from None
    if not d:raise ValueError(operation+' returned an unexpected response. Retry only with a fresh login.')
    return d

def exchange(digest,code):
    payload=json.dumps({'grant_type':'authorization_code','appIdHash':digest,'code':code}).encode()
    req=urllib.request.Request(TOKEN,data=payload,headers={'Content-Type':'application/json','Accept':'application/json'},method='POST')
    d=request_json(req,'FYERS authorization code exchange')
    if d.get('s')!='ok' or str(d.get('code'))!='200':
        raise ValueError('FYERS authorization code exchange rejected'+error_detail(d)+'. Check App Secret and start a fresh login.')
    try:return safe_text(d['access_token'],8192)
    except (ValueError,KeyError):raise ValueError('FYERS did not return a valid access token.') from None

def verify_market_token(app_id,token):
    # This read-only quote check requires no orders or private account information.
    # It validates both access-token authentication and Market Data permission.
    req=urllib.request.Request(QUOTES,headers={'Authorization':app_id+':'+token,'Accept':'application/json'},method='GET')
    d=request_json(req,'FYERS market token verification')
    if d.get('s')!='ok':
        raise ValueError('FYERS market token rejected'+error_detail(d)+'. Use a current access token, not an authorization code, and check Market Data permission.')
    rows=d.get('d')
    if not isinstance(rows,list) or not any(isinstance(row,dict) and row.get('s')=='ok' and row.get('n')=='NSE:SBIN-EQ' and isinstance(row.get('v'),dict) and isinstance(row['v'].get('lp'),(int,float)) for row in rows):
        raise ValueError('FYERS did not return a valid market quote'+error_detail(d)+'. Check Market Data permission or provider status.')

class AuthFlow:
    def __init__(self,clock=time.monotonic):
        self.clock=clock;self.pending=None;self.next_allowed=0
    def begin(self,app_id,secret,redirect,mode):
        app_id=safe_text(app_id,100);secret=safe_text(secret,1024)
        return self.begin_digest(app_id,hashlib.sha256((app_id+':'+secret).encode()).hexdigest(),redirect,mode)
    def begin_digest(self,app_id,digest,redirect,mode):
        if self.clock()<self.next_allowed:raise ValueError('Wait briefly before starting another FYERS login.')
        if not APP.fullmatch(app_id) or not re.fullmatch(r'[0-9a-f]{64}',digest) or mode not in MODES or redirect not in (RECOMMENDED,LOOPBACK):raise ValueError('Use your registered FYERS app ID, redirect URL, and plan.')
        state=secrets.token_urlsafe(32)
        self.pending={'app_id':app_id,'digest':digest,'redirect':redirect,'mode':mode,'state':state,'expiry':self.clock()+600}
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
