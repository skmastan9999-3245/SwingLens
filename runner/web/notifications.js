'use strict'
const el=id=>document.getElementById(id)
let ready=false, busy=false, enabled=false, pending=false
function buttons(){
 el('enable').disabled=!ready||busy||pending||!el('only').checked||!el('hook').value.trim()
 el('test').disabled=el('enable').disabled
 el('sendTest').disabled=el('test').disabled
 el('disable').disabled=!ready||busy||pending||!enabled
}
async function refresh(action){
 if(pending)return
 pending=true;buttons()
 const options={cache:'no-store',redirect:'error',credentials:'omit'}
 if(action!==undefined){
  el('reviewTest').hidden=true
  options.method='POST'
  options.headers={'Content-Type':'application/json','X-SwingLens':'1'}
  const test=action==='test'
  el('feedback').hidden=false
  el('feedback').textContent=test?'Sending one test…':'Updating settings…'
  options.body=JSON.stringify(test?{op:'test',confirmed:el('only').checked,url:el('hook').value.trim()}:action?{enabled:true,confirmed:el('only').checked,url:el('hook').value.trim(),remember:el('save').checked}:{enabled:false})
  el('hook').value=''
  el('only').checked=false
 }
 try{
  const res=await fetch('/api/notifications',options)
  const data=await res.json()
  if(!res.ok){el('feedback').textContent=data.error||'Check your settings.';return}
  ready=true;busy=data.busy;enabled=data.enabled||data.configured
  el('state').textContent=data.enabled?(data.saved?'On · Saved on this PC':'On · Until runner exits'):'Off'
  el('saveRow').hidden=!data.available
  el('enable').textContent=data.enabled?'Replace URL':'Enable FYERS alerts'
  if(action==='test')el('feedback').textContent=data.testResult||'Check FYERS Activity. No automatic retry.'
  else if(action!==undefined)el('feedback').textContent=action?'Alerts enabled.':'Alerts disabled. URL removed.'
  el('result').textContent=busy?'Sending…':[data.day,data.result].filter(Boolean).join(' · ')||'No recorded attempt in this session.'
 }catch{
  if(action==='test')el('feedback').textContent='Delivery unknown. Check FYERS Activity before another test.'
  ready=false;el('state').textContent='Runner offline'}
 finally{pending=false;buttons()}
}
el('hook').oninput=el('only').onchange=()=>{el('reviewTest').hidden=true;buttons()}
el('test').onclick=()=>{el('reviewTest').hidden=false}
el('cancelTest').onclick=()=>{el('reviewTest').hidden=true}
el('sendTest').onclick=()=>{if(!el('reviewTest').hidden&&!el('sendTest').disabled)refresh('test')}
el('enable').onclick=()=>refresh(true)
el('disable').onclick=()=>refresh(false)
refresh()
setInterval(()=>refresh(),5000)
