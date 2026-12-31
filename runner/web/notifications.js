'use strict'
const el=id=>document.getElementById(id)
let ready=false, busy=false, enabled=false, pending=false
function buttons(){
 el('enable').disabled=!ready||busy||pending||!el('only').checked||!el('hook').value.trim()
 el('disable').disabled=!ready||busy||pending||!enabled
}
async function refresh(action){
 if(pending)return
 pending=true;buttons()
 const options={cache:'no-store',redirect:'error',credentials:'omit'}
 if(action!==undefined){
  options.method='POST'
  options.headers={'Content-Type':'application/json','X-SwingLens':'1'}
  options.body=JSON.stringify(action?{enabled:true,confirmed:el('only').checked,url:el('hook').value.trim(),remember:el('save').checked}:{enabled:false})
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
  if(action!==undefined)el('feedback').textContent=action?'Alerts enabled.':'Alerts disabled. URL removed.'
  el('result').textContent=busy?'Sending…':[data.day,data.result].filter(Boolean).join(' · ')||'No recorded attempt in this session.'
 }catch{ready=false;el('state').textContent='Runner offline'}
 finally{pending=false;buttons()}
}
el('hook').oninput=el('only').onchange=buttons
el('enable').onclick=()=>refresh(true)
el('disable').onclick=()=>refresh(false)
refresh()
setInterval(()=>refresh(),5000)
