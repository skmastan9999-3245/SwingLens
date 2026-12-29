'use strict'
const by=id=>document.getElementById(id),say=s=>by('brokerStatus').textContent=s
const HOSTED='https://swinglens-two.vercel.app'
const REDIRECT='https://trade.fyers.in/api-login/redirect-uri/index.html'
let busy=false,prepared=false
function setPrepared(value){prepared=value;by('result').disabled=!value;by('complete').disabled=!value;by('loginHint').hidden=value}
async function call(route,body){
 const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-SwingLens':'1'},body:JSON.stringify(body)}
 const r=await fetch('/api/broker/'+route,{...options,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(50000)})
 const d=await r.json()
 if(!r.ok)throw Error(d.error||'Local broker request failed')
 return d
}
async function act(fn){
 if(busy)return
 busy=true;for(const b of document.querySelectorAll('button'))b.disabled=true
 try{await fn()}catch(e){say(e.message||'Connection failed. Try a fresh authorized session.')}
 finally{busy=false;for(const b of document.querySelectorAll('button'))b.disabled=false;setPrepared(prepared)}
}
by('begin').onclick=()=>act(async()=>{
 const secret=by('appSecret').value.trim()
 by('appSecret').value='';by('appSecret').placeholder='Enter securely on this PC'
 setPrepared(false);by('login').hidden=true;by('login').removeAttribute('href');by('result').value=''
 const d=await call('auth/start',{app_id:by('appId').value.trim(),secret,redirect:REDIRECT,mode:by('plan').value})
 const u=new URL(d.login_url);if(u.origin!=='https://api-t1.fyers.in'||u.pathname!=='/api/v3/generate-authcode')throw Error('Unexpected login URL.')
 by('login').href=u.href;by('login').hidden=false;setPrepared(true)
 by('appSecret').placeholder='Prepared securely; secret cleared'
 say('Login prepared securely. Open FYERS login, authorize, then paste the full returned URL.')
})
by('complete').onclick=()=>act(async()=>{
 if(!prepared)throw Error('Prepare a fresh FYERS login first.')
 const redirect_url=by('result').value.trim();let u
 try{u=new URL(redirect_url)}catch{throw Error('Copy the entire FYERS browser address, not the auth code displayed on the page.')}
 const expected=new URL(REDIRECT)
 if(u.origin!==expected.origin||u.pathname!==expected.pathname||!u.searchParams.get('auth_code')||!u.searchParams.get('state'))throw Error('Paste the full FYERS result URL, including its authorization code and state.')
 by('result').value=''
 setPrepared(false);by('login').hidden=true;by('login').removeAttribute('href');by('appSecret').placeholder='Enter secret for a fresh login'
 const d=await call('auth/complete',{redirect_url})
 say('FYERS '+d.state+'. Mode: '+d.mode+'. Check the runner status; fresh ticks require a live exchange session.')
})
by('disconnect').onclick=()=>act(async()=>{await call('disconnect',{});setPrepared(false);by('login').hidden=true;by('login').removeAttribute('href');by('result').value='';say('Live feed disconnected. Synthetic replay is active.')})
async function status(){
 try{const d=await call('status');by('feedState').textContent=d.mode.toUpperCase()+' · '+(d.fresh_ticks?'fresh ticks':d.status)}
 catch{by('feedState').textContent='Runner unavailable'}
}
setPrepared(false);status();setInterval(status,5000)
if(window.parent!==window)window.parent.postMessage({type:'swinglens-desk-ready'},HOSTED)
