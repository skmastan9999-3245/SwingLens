'use strict'
const by=id=>document.getElementById(id),say=s=>by('brokerStatus').textContent=s
const HOSTED='https://swinglens-two.vercel.app'
const REDIRECT='https://trade.fyers.in/api-login/redirect-uri/index.html'
let busy=false,prepared=false
function feedback(id,message,kind='info'){const el=by(id);el.textContent=message;el.dataset.kind=kind}
by('appSecret').oninput=()=>feedback('secretFeedback',by('appSecret').value.trim()?'✓ Secret entered. Click Prepare login to continue.':'Enter your FYERS API Secret Key.',by('appSecret').value.trim()?'success':'info')
by('result').oninput=()=>feedback('authFeedback',by('result').value.trim()?'URL entered. Click Connect & verify market data.':'Paste the full browser address after FYERS login.')
function setPrepared(value){prepared=value;by('result').disabled=!value;by('complete').disabled=!value;by('loginHint').hidden=value}
async function call(route,body){
 const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-SwingLens':'1'},body:JSON.stringify(body)}
 const r=await fetch('/api/broker/'+route,{...options,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(50000)})
 const d=await r.json()
 if(!r.ok)throw Error(d.error||'Local broker request failed')
 return d
}
async function act(fn,field){
 if(busy)return
 busy=true;for(const b of document.querySelectorAll('button'))b.disabled=true
 try{await fn()}catch(e){const message=e.message||'Connection failed. Try a fresh authorized session.';say(message);if(field)feedback(field,message,'error')}
 finally{busy=false;for(const b of document.querySelectorAll('button'))b.disabled=false;setPrepared(prepared)}
}
async function loadSaved(){
 try{
  const d=await call('saved')
  by('rememberRow').hidden=!d.available;by('remember').checked=d.available
  by('vaultNote').hidden=!d.available
  by('savedConnection').hidden=!d.saved;by('newApp').hidden=!!d.saved
  by('usePrime').hidden=!d.saved||d.mode==='fyers-prime'||!!d.pendingLogin
  if(d.saved)by('plan').value=d.mode==='fyers-prime'?'fyers-prime':'fyers-smart'
  if(d.saved)by('savedSummary').textContent='Saved on this Windows account · '+d.app_id+(String(d.app_id).endsWith('-200')?' · Trading · ':' · Data only · ')+(d.session_current?'today’s session may be reused':'daily sign-in required')
  if(d.pendingLogin&&!prepared){
   setPrepared(true)
   feedback('authFeedback','Paste the full FYERS result URL here to finish this login.')
   say('Your login is pending. Continue with step 3.')
  }
  if(d.error)say(d.error)
 }catch{by('newApp').hidden=false;by('rememberRow').hidden=true;by('remember').checked=false}
}
function resetLogin(){
 setPrepared(false);by('login').hidden=true;by('login').removeAttribute('href');by('result').value=''
 feedback('authFeedback','Prepare login first, then paste the full result URL.')
}
function verified(){
 if(window.parent!==window)window.parent.postMessage({type:'swinglens-quote-verified'},HOSTED)
}
by('login').onclick=()=>{
 say('FYERS opens separately. Copy the full address from the result tab and return here.')
 by('result').focus()
}
async function prepare(body){
 resetLogin()
 const d=await call('auth/start',body)
 if(d.resumed){say('Today’s saved session and market quote verified. Feed started. No repeat login needed.');await loadSaved();verified();return}
 const u=new URL(d.login_url);if(u.origin!=='https://api-t1.fyers.in'||u.pathname!=='/api/v3/generate-authcode')throw Error('Unexpected login URL.')
 by('login').href=u.href;by('login').hidden=false;setPrepared(true)
 by('appSecret').placeholder='Prepared securely; secret cleared'
 feedback('secretFeedback','✓ Secret received securely. Login prepared; the secret field was cleared. The connection is not yet verified or saved.','success')
 feedback('authFeedback','Open FYERS login, complete 2FA, then paste the resulting browser address.')
 say('Login prepared securely. Open FYERS login, authorize, then paste the full returned URL.')
}
by('begin').onclick=()=>act(async()=>{
 const secret=by('appSecret').value.trim(),appId=by('appId').value.trim()
 if(!/^[A-Za-z0-9_-]{3,100}$/.test(appId))throw Error('Enter a valid FYERS App ID from the API dashboard.')
 if(!secret)throw Error('App Secret is required. Copy the Secret Key from the FYERS API dashboard, not an auth code.')
 if(/\s/.test(secret)||secret.length>1024)throw Error('App Secret contains spaces or unexpected characters. Copy only the Secret Key.')
 feedback('secretFeedback','Preparing secure login…')
 by('appSecret').value='';by('appSecret').placeholder='Enter securely on this PC'
 await prepare({app_id:appId,secret,redirect:REDIRECT,mode:by('plan').value,remember:by('remember').checked})
},'secretFeedback')
by('usePrime').onclick=()=>act(async()=>{
 by('plan').value='fyers-prime'
 await prepare({use_saved:true,mode:'fyers-prime'})
})
by('resume').onclick=()=>act(()=>prepare({use_saved:true,mode:by('plan').value}))
by('change').onclick=()=>{resetLogin();by('newApp').hidden=false;feedback('secretFeedback','Enter your FYERS API Secret Key.')}
by('forget').onclick=()=>act(async()=>{await call('forget',{});resetLogin();await loadSaved();say('Saved connection removed from this PC.')})
by('complete').onclick=()=>act(async()=>{
 if(!prepared)throw Error('Prepare a fresh FYERS login first.')
 const redirect_url=by('result').value.trim();let u
 try{u=new URL(redirect_url)}catch{throw Error('Copy the entire FYERS browser address, not the auth code displayed on the page.')}
 const expected=new URL(REDIRECT)
 if(u.origin!==expected.origin||u.pathname!==expected.pathname||!u.searchParams.get('auth_code')||!u.searchParams.get('state'))throw Error('Paste the full FYERS result URL, including its authorization code and state.')
 by('result').value=''
 feedback('authFeedback','Authorizing and verifying a market quote…')
 setPrepared(false);by('login').hidden=true;by('login').removeAttribute('href');by('appSecret').placeholder='Enter secret for a fresh login'
 const d=await call('auth/complete',{redirect_url})
 await loadSaved();const message='✓ FYERS authorization and quote verified. '+(d.saved?'Connection saved securely on this PC. ':'')+(d.warning||'Waiting for live exchange ticks.')
 feedback('authFeedback',message,d.warning?'info':'success');say(message);if(!d.warning)verified()
},'authFeedback')
by('disconnect').onclick=()=>act(async()=>{await call('disconnect',{});resetLogin();await loadSaved();say('Live feed disconnected.')})
async function status(){
 try{const d=await call('status');by('feedState').textContent=d.mode.toUpperCase()+' · '+(d.fresh_ticks?'fresh ticks':d.status)}
 catch{by('feedState').textContent='Runner unavailable'}
}
setPrepared(false);loadSaved();status();setInterval(status,5000)
if(window.parent!==window)window.parent.postMessage({type:'swinglens-desk-ready'},HOSTED)
