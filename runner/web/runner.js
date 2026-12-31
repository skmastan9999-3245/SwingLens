'use strict'
const $=id=>document.getElementById(id),text=(id,t)=>$(id).textContent=t
const hosted=location.origin==='https://swinglens-two.vercel.app'
const base=hosted?'http://127.0.0.1:8765':''
const fmt=x=>x==null?'—':x.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const time=t=>new Date(t*1000).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'})
let local,session
try{local=window.localStorage;session=window.sessionStorage}catch{}
const pair=createSwingLensPairing(local,session)
if(hosted&&pair.initialize(location.hash))history.replaceState(null,'',location.pathname)
$('menu').hidden=!hosted
let connected=false,rows=[],chosen='',width=45,hover=-1,previous='',current,epoch=0
function openSetup(){
 if(!connected){if(hosted)location.href='swinglens-hybrid://start';return}
 if(!hosted){window.open('/broker','_blank','noopener');return}
 $('local').href=base+'/broker'
 $('broker').src=base+'/broker'+(hosted?'?embed=1':'')
 $('setup').showModal()
}
$('connect').onclick=$('login').onclick=openSetup
$('close').onclick=()=>$('setup').close()
$('setup').onclose=()=>$('broker').removeAttribute('src')
function status(label,ok=false){
 text('connect',label);$('connect').classList.toggle('ok',ok)
}
function message(title,hint,action=''){
 $('workspace').hidden=true;$('empty').hidden=false
 $('actions').hidden=action!=='pair';$('login').hidden=action!=='login'
 text('title',title);text('hint',hint);previous='';rows=[];current=null
 $('rows').replaceChildren()
}
function offline(reason){
 text('transport','')
 $('tracking').hidden=true
 connected=false;status('Connect FYERS');text('runner','Runner offline ▾');$('stop').disabled=true
 text('state','Runner offline');text('feed','');text('updated','Daily signals · IST')
 message('Pair your Windows runner',reason,'pair')
}
async function api(path,method='GET',payload){
 const headers={}
 if(hosted){
  const k=pair.get();if(!k)throw Error('Open the paired dashboard from SwingLens on your PC, then connect FYERS.')
  headers['X-SwingLens-Bridge']=k
 }
 if(payload){
  headers['Content-Type']='application/json'
  if(!hosted)headers['X-SwingLens']='1'
 }
 const r=await fetch(base+path,{method,headers,body:JSON.stringify(payload),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(3500)})
 if(!r.ok)throw Error('Open the paired dashboard from the Windows runner again.')
 return r.json()
}
$('forget').onclick=()=>{epoch++;stream?.abort();pair.forget();$('menu').open=false;$('setup').close();offline('This browser has been unpaired.')}
$('stop').onclick=async()=>{
 $('menu').open=false
 try{await api('/api/control/stop','POST');epoch++;stream?.abort();offline('Runner stopped.')}catch{ text('state','Stop the runner from the Windows app.') }
}
let universe=[],desktop=false,watch=[],saving=false
$('browse').onclick=()=>{$('coverage').open=true;$('find').focus()}
async function toggleWatch(symbol){
 if(saving)return
 saving=true;text('watchError','')
 try{
  const d=await api('/api/watch','POST',{symbol,add:!watch.includes(symbol)})
  watch=d.watch;renderWatch();renderCoverage()
 }catch{text('watchError','Could not save. Check connection and watchlist limit.')}
 finally{saving=false}
}
function renderWatch(){
 const map=new Map(universe.map(r=>[r.s,r]))
 const items=watch.map(s=>map.get(s)).filter(Boolean)
 text('watchTitle',`Watchlist · ${items.length} saved · ${items.filter(x=>x.live).length} live`)
 const root=$('watchPrices')
 if(root.children.length!==items.length)root.replaceChildren(...items.map(()=>{
  const btn=document.createElement('button')
  btn.append(document.createElement('span'),document.createElement('small'))
  return btn
 }))
 items.forEach((r,i)=>{
  const btn=root.children[i]
  btn.title='Remove '+r.s+' from watchlist'
  btn.onclick=()=>toggleWatch(r.s)
  btn.firstChild.textContent='★ '+r.s+'  '+(r.price==null?'—':'₹'+fmt(r.price))+'   ×'
  btn.lastChild.textContent=r.source+' '+(r.tick?time(r.tick):r.history||'')
  btn.className=r.live?'green':''
 })
}
function renderExits(events){
 text('exitTitle','Recent model exits · '+events.length)
 if(!$('exitLog').open)return
 $('exitRows').replaceChildren(...events.map(e=>{
  const tr=document.createElement('tr')
  for(const v of [e.s,e.signal,fmt(e.entry),e.day,e.reason,fmt(e.price)])tr.insertCell().textContent=v
  return tr
 }))
}
const seen=new Set()
try{desktop=local?.getItem('ema-desktop')==='on'&&window.Notification?.permission==='granted'}catch{}
function labelAlerts(){text('alerts',desktop?'Mute desktop alerts':'Enable desktop alerts')}
labelAlerts()
$('alerts').onclick=async()=>{
 try{
  desktop=!desktop&&!!window.Notification&&await Notification.requestPermission()==='granted'
  local?.setItem('ema-desktop',desktop?'on':'off')
 }catch{desktop=false}
 labelAlerts()
 if(!desktop)text('alerts','Desktop off · Try again')
}
function renderCoverage(changes){
 if(!$('coverage').open)return
 const term=$('find').value.trim().toUpperCase(),cap=$('group').value
 const list=universe.filter(r=>(!cap||cap===r.cap)&&r.s.includes(term))
 const body=$('all')
 if(body.rows.length!==list.length)body.replaceChildren(...list.map(()=>{
  const tr=document.createElement('tr')
  for(let i=0;i<6;i++)tr.insertCell()
  tr.cells[0].append(document.createElement('button'))
  return tr
 }))
 list.forEach((r,i)=>{
  if(changes instanceof Map&&!changes.has(r.s))return
  const cells=body.rows[i].cells
  const star=cells[0].firstChild,active=watch.includes(r.s)
  star.textContent=active?'★':'☆';star.setAttribute('aria-pressed',String(active))
  star.setAttribute('aria-label','Watch '+r.s);star.onclick=()=>toggleWatch(r.s)
  const fields=[r.s,r.cap,fmt(r.price),r.source,r.tick?time(r.tick):r.history||'—']
  fields.forEach((v,j)=>{if(cells[j+1].textContent!==v)cells[j+1].textContent=v})
  cells[4].className=r.live?'green':r.source==='Stale'?'red':''
 })
}
$('coverage').ontoggle=$('find').oninput=$('group').onchange=renderCoverage
function track(l,now){
 $('tracking').hidden=false
 universe=l.coverage;watch=l.watch;renderWatch();renderExits(l.exits)
 const live=universe.filter(x=>x.live).length,snap=universe.filter(x=>x.source==='Snapshot').length
 text('totals',`Coverage · ${l.limit===100?'Standard':'Prime'} · ${universe.length} stocks · ${l.subscribed} streams requested · ${live} live · ${snap} snapshots · ${universe.length-live-snap} other`)
 text('dates',['Small','Mid'].map(c=>c+' daily close '+(l.sessions[c]||'pending')).join(' · '))
 renderCoverage()
 const today=new Date((now+19800)*1000).toISOString().slice(0,10)
 const alerts=[]
 for(const r of l.rows){
  if(r.entry?r.opened!==today:r.signal!==l.sessions[r.cap])continue
  const key='ema20:'+r.cap+':'+r.s+':'+r.signal+(r.entry?':open':':close')
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  alerts.push(r.s+' · '+(r.entry?r.opened+' open ₹'+fmt(r.entry)+' · SL ₹'+fmt(r.stop)+' · Target ₹'+fmt(r.target):r.signal+' confirmed · Awaiting open'))
 }
 for(const e of l.exits){
  if(e.day!==today)continue
  const key='exit:'+e.s+':'+e.signal
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  alerts.push(e.s+' · '+e.reason+' · Model exit ₹'+fmt(e.price))
 }
 if(!alerts.length)return
 const body=alerts.slice(0,2).join('  /  ')+(alerts.length>2?' · +'+(alerts.length-2)+' more':'')
 text('notice',body)
 if(desktop)try{new Notification('SwingLens · EMA20',{body,tag:'ema20-'+body.split(' ')[0]})}catch{desktop=false;labelAlerts()}
}

function display(d){
 $('tracking').hidden=!d.lens||!Array.isArray(d.lens.watch)
 connected=true;text('runner','Runner paired ▾');$('stop').disabled=false
 text('feed','');text('updated','Runner '+d.version+' · IST')
 const l=d.lens
 if(d.strategy!=='ema20-small-v1'||(l&&!Array.isArray(l.watch))){
  connected=false;status('Update runner');text('state','Runner update required')
  return message('Update the Windows runner','Stop the old runner, then choose Run / auto-update. Select Simulated replay on legacy launchers and sign in here after the update.','pair')
 }
 if(!l){
  status('Connect FYERS');text('state',d.status)
  return message('Connect FYERS to scan both indices','Your runner is paired. Use your saved FYERS app or sign in once on this PC.','login')
 }
 const error=d.error||l.error
 track(l,d.now)
 status(error?'Check FYERS':'FYERS connected',!error)
 text('state',error||l.status+' · '+l.done+' / '+(l.total||400)+' histories')
 text('feed',[d.status,l.quoteError].filter(Boolean).join(' · '))
 text('updated',(l.asof?'Daily close '+l.asof+' · ':'')+'Scan '+(l.checked?time(l.checked):'pending')+' IST · Runner '+d.version)
 if(!l.ready)return message(error?'Check data connection':'Scanning both indices',error||'The first history sync takes several minutes. Subsequent scans reuse the daily cache.',error?'login':'')
 if(!l.rows.length)return message(error?'Scan interrupted':'No qualifying stocks',error||'The scanner is ready. Stocks appear only after a qualifying daily close. Open Coverage to check all prices.',error?'login':'')
 rows=l.rows
 if(!rows.some(r=>r.s===chosen))chosen=rows[0].s
 $('workspace').hidden=false;$('empty').hidden=true
 paint()
}
let stream,retryAt=0
function updateTicks(ticks){
 const changes=new Map(ticks.map(([s,tick,price])=>[s,{tick,price,live:true,source:'Live'}]))
 function apply(r){
  const next=changes.get(r.s)
  if(!next)return false
  Object.assign(r,next)
  return true
 }
 let watched=false,matched=false
 for(const r of universe)if(apply(r)&&watch.includes(r.s))watched=true
 for(const r of rows)if(apply(r))matched=true
 if(watched)renderWatch()
 if(matched){
  rows.forEach((r,i)=>{
   if(!changes.has(r.s))return
   const cells=$('rows').rows[i]?.cells
   if(!cells)return
   cells[0].lastChild.textContent=r.cap+' · Live '+time(r.tick)
   cells[1].textContent=fmt(r.price)
  })
  if(current&&changes.has(current.s)){
   text('symbol',current.s+'  ₹'+fmt(current.price))
   draw()
  }
 }
 renderCoverage(changes)
}
async function listen(version){
 const headers={}
 if(hosted){
  const key=pair.get()
  if(!key)throw Error('Pair runner')
  headers['X-SwingLens-Bridge']=key
 }
 const ctl=stream=new AbortController()
 let timer
 const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),5000)}
 arm()
 try{
  const res=await fetch(base+'/api/live',{headers,cache:'no-store',credentials:'omit',redirect:'error',signal:ctl.signal})
  if(!res.ok||!res.body)throw Error('Stream unavailable')
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf=''
  while(version===epoch){
   const {done,value}=await reader.read()
   if(done||version!==epoch)return
   buf+=value
   let end
   while((end=buf.indexOf('\n'))>=0){
    const frame=JSON.parse(buf.slice(0,end));buf=buf.slice(end+1)
    arm()
    if(frame.ticks)updateTicks(frame.ticks)
    else{display(frame);text('transport','Runner stream connected')}
   }
  }
 }finally{clearTimeout(timer);ctl.abort()}
}
async function poll(){
 const version=epoch
 if(Date.now()>=retryAt){
  try{await listen(version);return setTimeout(poll,250)}
  catch{retryAt=Date.now()+5000}
 }
 try{
  const d=await api('/api/runner')
  if(version===epoch){display(d);text('transport','1s refresh · Retrying stream')}
 }catch(e){if(version===epoch)offline(e.name==='Error'?e.message:'Start the Windows runner and allow local network access in your browser.')}
 setTimeout(poll,1000)
}
function paint(){
 current=rows.find(r=>r.s===chosen)
 if(!current)return
 text('count',rows.length)
 const key=JSON.stringify([chosen,rows.map(r=>[r.s,r.tick,r.price,r.entry,r.live,r.source,r.signal,r.cap,r.age])])
 if(previous!==key){
  previous=key
  $('rows').replaceChildren(...rows.map(r=>{
   const tr=document.createElement('tr')
   tr.className=r.s===chosen?'active':''
   tr.onclick=()=>{chosen=r.s;hover=-1;paint()}
   const head=tr.insertCell(),btn=document.createElement('button'),note=document.createElement('span')
   btn.textContent=r.s;note.textContent=r.cap+' · '+r.source+(r.tick?' '+time(r.tick):'')
   head.append(btn,note)
   for(const field of ['price','entry','target','stop']){
    const td=tr.insertCell();td.textContent=fmt(r[field]);td.className=field==='target'?'green':field==='stop'?'red':''
   }
   tr.insertCell().textContent=r.entry?'Day '+r.age+'/30':'Pending'
   return tr
  }))
 }
 const r=current
 text('symbol',r.s+'  '+(r.live?'₹'+fmt(r.price):''))
 text('why',`Close ₹${fmt(r.close)} below EMA20 ₹${fmt(r.ema)} · Prior rally +${fmt(r.rally)}% · Five-day range ${fmt(r.spread)}% · ${r.cap}-cap peers +${fmt(r.peer)}% · ${fmt(r.breadth)}% advanced`)
 text('info',r.industry+' · Signal '+r.signal+' · '+(r.entry?'Opened '+r.opened+' · Session '+r.age+'/30':'Waiting for next session open'))
 $('levels').replaceChildren(...['entry','target','stop'].map((f,i)=>{
  const a=document.createElement('span');a.className=['','green','red'][i]
  a.textContent=['Entry','Target','SL'][i]+' '+(r[f]?'₹'+fmt(r[f]):'—');return a
 }))
 draw()
}
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
function draw(){
 if(!current)return
 const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio||1
 if(w<120||h<90)return
 canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d);ctx.font='11px system-ui'
 const r=current,a=r.bars.slice(-width).map(x=>x.slice())
 const levels=[[r.target,'#008461'],[r.entry,'#2052ab'],[r.stop,'#bf3651']]
 if(r.live){
  const day=new Date((r.tick+19800)*1000).toISOString().slice(0,10)
  const b=a.at(-1)
  if(day===b[0]){b[6]+=(r.price-b[4])*2/21;b[4]=r.price;b[2]=Math.max(b[2],r.price);b[3]=Math.min(b[3],r.price)}
 }
 const vals=a.flatMap(b=>[b[2],b[3],b[6]]).concat(levels.map(l=>l[0]).filter(Boolean))
 const lo=Math.min(...vals),hi=Math.max(...vals),step=(w-82)/a.length
 const x=i=>5+(i+.5)*step,y=v=>18+(hi-v)/Math.max(.01,hi-lo)*(h-55)
 function line(v,c,label){
  ctx.fillStyle=c;ctx.fillRect(4,y(v),w-81,1)
  if(label){ctx.fillStyle='#546684';ctx.fillText(fmt(v),w-73,y(v)+4)}
 }
 for(let i=0;i<=5;i++){
  const v=lo+(hi-lo)*i/5;line(v,'#e6ebf3',!levels.some(([p])=>p&&Math.abs(y(p)-y(v))<15))
 }
 a.forEach(([day,o,high,low,c],i)=>{
  ctx.fillStyle=c>=o?'#009b7c':'#e15061'
  ctx.fillRect(x(i),y(high),1,Math.max(1,y(low)-y(high)))
  ctx.fillRect(x(i)-step*.32,y(Math.max(o,c)),step*.64,Math.max(1,Math.abs(y(o)-y(c))))
  if(i%Math.ceil(a.length*63/(w-82))===0){ctx.fillStyle='#647690';ctx.fillText(day.slice(5),Math.max(0,x(i)-12),h-8)}
 })
 ctx.beginPath();ctx.strokeStyle='#6553d8';ctx.lineWidth=1.6
 a.forEach((b,i)=>ctx.lineTo(x(i),y(b[6])));ctx.stroke()
 for(const [v,c] of levels)if(v)line(v,c,true)
 const pos=hover<0?a.length-1:Math.max(0,Math.min(a.length-1,Math.floor((hover-5)/step)))
 if(hover>=0){ctx.fillStyle='#7891ac';ctx.fillRect(x(pos),5,1,h-28)}
 const b=a[pos];text('ohlc',b[0]+'   O '+fmt(b[1])+'   H '+fmt(b[2])+'   L '+fmt(b[3])+'   C '+fmt(b[4])+'   · EMA20 '+fmt(b[6]))
}
canvas.onpointermove=e=>{hover=e.offsetX;draw()};canvas.onpointerleave=()=>{hover=-1;draw()}
$('minus').onclick=()=>{width=Math.min(75,width+10);draw()}
$('plus').onclick=()=>{width=Math.max(15,width-10);draw()}
window.addEventListener('resize',draw)
poll()
