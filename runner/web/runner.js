'use strict'
const $=id=>document.getElementById(id),txt=(id,v)=>$(id).textContent=v
const fmt=n=>n==null?'—':n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const pc=n=>n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%'
const stamp=t=>new Date(t*1000).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'})
let data=null,selected='',minutes=5,bars=[],offset=0,width=56,drag=null,seq=0,hover=-1,seen=''
const hosted=location.origin==='https://swinglens-two.vercel.app'
const loopback='http://127.0.0.1:8765'
if(hosted){
 const key=/^#runner=([a-f0-9]{64})$/.exec(location.hash)
 if(key){sessionStorage.setItem('swinglens-bridge',key[1]);history.replaceState(null,'',location.pathname+location.search)}
 $('desktopControl').hidden=false
 document.body.classList.add('hosted-shell')
 $('offlineFeatures').hidden=false
 txt('source','RUNNER OFFLINE')
 for(const a of document.querySelectorAll('a[href^="/desk"]')){a.href=loopback+a.getAttribute('href');a.target='_blank';a.rel='noopener noreferrer'}
}
function updatePairState(connected){
 if(!hosted)return
 document.body.classList.toggle('connected',connected)
 $('offlineFeatures').hidden=connected
 $('setupSteps').hidden=connected
 $('connectedActions').hidden=!connected
 $('desktopStop').disabled=!connected
 $('desktopVersion').classList.toggle('online',connected)
}
async function releaseCheck(){
 const el=$('downloadRunner'),fixed='https://github.com/skmastan9999-3245/SwingLens/releases/download/hybrid-v3.0.0/SwingLensHybridSetup.exe'
 try{
  const r=await fetch('https://api.github.com/repos/skmastan9999-3245/SwingLens/releases/tags/hybrid-v3.0.0',{cache:'no-store',signal:AbortSignal.timeout(6000)})
  if(!r.ok)throw Error()
  const d=await r.json()
  if(d.draft||d.prerelease||!d.assets?.some(a=>a.name==='SwingLensHybridSetup.exe'&&a.browser_download_url===fixed&&a.size>0))throw Error()
  el.href=fixed;el.textContent='Download Windows runner ↓'
  txt('releaseStatus','Installer available · Windows x64')
 }catch{
  el.href='https://github.com/skmastan9999-3245/SwingLens/releases';el.textContent='View releases ↗'
  txt('releaseStatus','Installer is not available yet, or release check failed.')
 }
}
if(hosted){
 updatePairState(false)
 releaseCheck()
 setInterval(releaseCheck,120000)
 for(const a of document.querySelectorAll('nav a, footer a'))a.addEventListener('click',e=>{
  if(!document.body.classList.contains('connected')){e.preventDefault();txt('desktopStatus','Start or pair the runner first to open this tool.');$('desktopControl').scrollIntoView({behavior:'smooth'})}
 })
}
function apiFetch(path,options={}){
 if(!hosted)return fetch(path,options)
 const key=sessionStorage.getItem('swinglens-bridge')
 if(!key)return Promise.reject(new Error('Pair the installed runner first'))
 const headers=new Headers(options.headers||{})
 headers.delete('x-swinglens')
 headers.set('X-SwingLens-Bridge',key)
 return fetch(loopback+path,{...options,headers,credentials:'omit',redirect:'error',cache:'no-store',signal:options.signal||AbortSignal.timeout(5000)})
}

function row(parent,values,s,color=[]) {
 const tr=parent.insertRow()
 if(s)tr.dataset.s=s
 values.forEach((v,i)=>{const c=tr.insertCell();c.textContent=v;if(color.includes(i))c.className=String(v).startsWith('-')?'neg':'pos'})
 return tr
}
function paint(){
 if(!data)return
 const q=$('search').value.toUpperCase()
 const a=data.quotes.filter(x=>x.s.includes(q)&&(!$('only').checked||x.rules?.length)).sort((a,b)=>a.s.localeCompare(b.s))
 if(!selected&&a.length)selected=a[0].s
 const host=$('stocks');host.replaceChildren();txt('size',a.length)
 for(const x of a.slice(0,pageSize)){
  const r=row(host,[x.s,fmt(x.price),pc(x.change),x.rv?x.rv.toFixed(2)+'×':'—'],x.s,[2])
  if(!['csv','replay'].includes(data.mode)&&!x.fresh){r.cells[0].textContent+=' · stale';r.title=stamp(x.t)}
  if(x.s===selected)r.classList.add('chosen')
  if(x.rules?.length)r.classList.add('hit')
 }
 $('more').hidden=pageSize>=a.length
 const x=data.quotes.find(x=>x.s===selected)
 if(x){txt('symbol',x.s);txt('price','₹'+fmt(x.price));txt('move',pc(x.change));$('move').className=x.change>=0?'pos':'neg';txt('clock',(x.fresh===false?'Retained last trade · ':'Last trade · ')+stamp(x.t)+' IST')}
}
async function chart(){
 if(!selected)return
 const rev=++seq
 try{
  const res=await apiFetch('/api/bars/'+encodeURIComponent(selected)+'/'+minutes)
  const a=await res.json()
  if(seq!==rev)return
  if(offset&&bars.length&&a.length)offset+=a.filter(b=>b.t>bars.at(-1).t).length
  bars=a;draw()
 }catch{if(seq===rev)txt('ohlc','Chart disconnected')}
}
function pick(s){selected=s;offset=0;bars=[];hover=-1;paint();draw();chart()}
for(const id of ['stocks','signals'])$(id).onclick=e=>{const s=e.target.closest('tr')?.dataset.s;if(s)pick(s)}
let pageSize=100
$('more').onclick=()=>{pageSize+=100;paint()}
$('search').oninput=$('only').onchange=()=>{pageSize=100;paint()}
for(const b of document.querySelectorAll('[data-m]'))b.onclick=()=>{minutes=+b.dataset.m;document.querySelector('.active').classList.remove('active');b.classList.add('active');pick(selected)}
const onStreamError=()=>{txt('connection','Disconnected · reconnecting');$('dot').className='dot';$('warning').hidden=false;txt('warning','Retained values are stale.');if(hosted){updatePairState(false);txt('desktopStatus',sessionStorage.getItem('swinglens-bridge')?'Runner is offline. Start it again, then allow local network access.':'Install the Windows runner, then click Start to pair this browser.');txt('desktopVersion','● Not connected');txt('source','RUNNER OFFLINE')}}
function updateRunner(e){
 data=JSON.parse(e.data);if(hosted){updatePairState(true);txt('desktopVersion','● Runner '+(data.version||'local'));txt('desktopStatus','Paired on this PC · '+data.mode)};const demo=['replay','csv'].includes(data.mode)
 const stale=!demo&&(!data.last||data.now-data.last>15)
 txt('source',data.mode==='replay'?'SYNTHETIC REPLAY':data.mode==='csv'?'CSV REPLAY':data.mode.toUpperCase()+' · PRIVATE')
 txt('services',' · '+data.bus+' / '+data.db)
 txt('connection',stale?'Waiting for fresh market ticks · '+data.status:data.status);$('dot').className='dot'+(!stale&&!data.error?' ok':'')
 txt('warning',data.error||(stale?'No fresh ticks in 15 seconds. Check feed and market hours.':data.mode==='replay'?'Simulated prices · one trading minute per second · no broker connected.':''))
 $('warning').hidden=!$('warning').textContent
 txt('eps',data.eps);txt('scans',data.scanned.toLocaleString()+' five-minute bars processed')
 txt('signalCount',data.alerts.length)
 const latest=data.alerts[0],id=latest?.s+':'+latest?.t
 if(id!==seen){
  seen=id;$('signals').replaceChildren()
  for(const t of data.alerts)row($('signals'),[stamp(t.t),t.s,t.rules.join(' · '),t.rv.toFixed(2)+'×',pc(t.eps),fmt(t.entry),fmt(t.sl),fmt(t.target)],t.s)
  if(!latest)row($('signals'),['No alerts yet'])
 }
 paint();chart()
}
if(hosted){
 let busy=false
 async function poll(){
  if(busy)return
  busy=true
  try{const r=await apiFetch('/api/runner');if(!r.ok)throw Error();const j=await r.json();updateRunner({data:JSON.stringify(j)})}catch{onStreamError()}finally{busy=false}
 }
 setInterval(poll,1000)
 $('desktopStop').onclick=async()=>{try{const r=await apiFetch('/api/control/stop',{method:'POST'});if(!r.ok)throw Error();txt('desktopStatus','Stopping runner on this PC…')}catch{txt('desktopStatus','Unable to stop; use the local launcher.')} }
}else{
 const stream=new EventSource('/api/live')
 stream.onerror=onStreamError
 stream.onmessage=updateRunner
}
const canvas=$('plot'),ctx=canvas.getContext('2d')
function draw(){
 const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio||1
 canvas.width=w*d;canvas.height=h*d;ctx.scale(d,d)
 ctx.font='12px Segoe UI, sans-serif'
 if(!bars.length){txt('ohlc','Waiting for first completed bar');return}
 offset=Math.max(0,Math.min(offset,Math.max(0,bars.length-width)))
 const last=bars.length-offset,first=Math.max(0,last-width),a=bars.slice(first,last)
 let ema=bars[0].c
 const ma=bars.map(x=>ema+=(x.c-ema)*2/21).slice(first,last)
 const lo=Math.min(...a.map(x=>x.l),...ma),hi=Math.max(...a.map(x=>x.h),...ma),v=Math.max(1,...a.map(x=>x.v))
 const step=(w-92)/a.length,center=i=>12+(i+.5)*step,y=n=>15+(hi-n)/Math.max(.01,hi-lo)*(h*.71-25)
 for(let i=0;i<=5;i++){
  const n=lo+i*(hi-lo)/5;ctx.fillStyle='#e3eaf4';ctx.fillRect(10,y(n),w-90,1)
  ctx.fillStyle='#506481';ctx.fillText(fmt(n),w-77,y(n)+4)
 }
 const bw=Math.max(1,Math.min(20,step*.65))
 a.forEach((b,i)=>{
  const x=center(i)
  ctx.fillStyle=b.c>=b.o?'#008e78':'#dc4865';ctx.globalAlpha=b.partial?.4:1
  ctx.fillRect(x,y(b.h),1,Math.max(1,y(b.l)-y(b.h)))
  ctx.fillRect(x-bw/2,y(Math.max(b.o,b.c)),bw,Math.max(1,Math.abs(y(b.o)-y(b.c))))
  ctx.globalAlpha=.32;ctx.fillRect(x-bw/2,h-26,bw,-(b.v/v)*h*.17);ctx.globalAlpha=1
  if(i%Math.max(1,Math.ceil(a.length*92/w))===0){ctx.fillStyle='#526989';ctx.fillText(stamp(b.t).slice(-5),Math.max(6,x-13),h-6)}
 })
 ctx.strokeStyle='#4561dc';ctx.lineWidth=1.7;ctx.beginPath();ma.forEach((n,i)=>ctx.lineTo(center(i),y(n)));ctx.stroke()
 const pos=hover<0?a.length-1:Math.max(0,Math.min(a.length-1,Math.floor((hover-12)/step)))
 const t=a[pos]
 if(hover>=0){ctx.fillStyle='#687d9d';ctx.fillRect(center(pos),8,1,h-35)}
 txt('ohlc',stamp(t.t)+'  O '+fmt(t.o)+'  H '+fmt(t.h)+'  L '+fmt(t.l)+'  C '+fmt(t.c)+'  V '+t.v.toLocaleString())
}
new ResizeObserver(draw).observe(canvas)
canvas.onpointerdown=e=>{drag=[e.clientX,offset];canvas.setPointerCapture(e.pointerId)}
canvas.onpointermove=e=>{hover=e.offsetX;if(drag)offset=drag[1]+Math.round((e.clientX-drag[0])*width/(canvas.clientWidth-92));draw()}
canvas.onpointerup=canvas.onpointercancel=()=>drag=null
canvas.onpointerleave=()=>{hover=-1;draw()}
function zoom(x){width=Math.max(10,Math.min(240,width+x));draw()}
canvas.onwheel=e=>{e.preventDefault();zoom(Math.sign(e.deltaY)*6)}
$('minus').onclick=()=>zoom(10);$('plus').onclick=()=>zoom(-10);$('latest').onclick=()=>{offset=0;draw()}
$('run').onclick=async()=>{
 $('run').disabled=true;$('results').replaceChildren();$('csv').hidden=true;txt('note','Calculating completed trades…')
 try{
  const r=await apiFetch('/api/research/'+$('kind').value,{method:'POST',headers:{'x-swinglens':'1'}}),x=await r.json()
  if(!r.ok)throw Error(x.error||'Backtest failed')
  txt('note',x.symbols+' symbols · '+x.n+' closed trades · 10 bars max · 5% SL · 10% target · 0.30% costs · independent trades')
  $('csv').hidden=!x.n
  for(const t of x.summary)row($('results'),[t.rule,t.stocks,t.n,t.target,t.sl,t.n-t.target-t.sl,pc(t.win),pc(t.avg)],null,[7])
 }catch(e){txt('note',e.message)}finally{$('run').disabled=false}
}

let universeData=null,universePage=100
function paintUniverse(){
 if(!universeData?.enabled)return
 const d=universeData
 $('universe').hidden=false
 txt('universeStatus',d.status)
 txt('universeStats',d.plan+' · eligible NSE EQ '+d.universe+' / master '+d.master_total+' · intended subscriptions '+d.selected.length+' · tick-observed '+(data?.quotes.filter(x=>x.fresh).length||0)+' · snapshots '+d.observed+' · quote budget '+d.quote_requests+'/4000 · screener '+d.screener_requests+'/40 · '+d.screener_status)
 const query=$('universeSearch').value.toUpperCase()
 const selected=new Set(d.selected)
 const rows=d.rows.filter(x=>x.s.includes(query))
 $('universeRows').replaceChildren()
 for(const x of rows.slice(0,universePage))row($('universeRows'),[x.s,fmt(x.price),pc(x.change),fmt(x.score),pc(x.eps),x.reason,stamp(x.asof),selected.has(x.s)?'Live shortlist':'Snapshot only'])
 if(!rows.length)row($('universeRows'),[d.plan==='Prime'?'Prime full universe: use live watchlist':'Waiting for first snapshot sweep'])
 $('universeMore').hidden=universePage>=rows.length
}
$('universeSearch').oninput=()=>{universePage=100;paintUniverse()}
$('universeMore').onclick=()=>{universePage+=100;paintUniverse()}
async function readUniverse(){
 if(!data?.universe)return
 try{const r=await apiFetch('/api/universe');universeData=await r.json();paintUniverse()}catch{}
}
setInterval(readUniverse,10000)

if(hosted)$('csv').onclick=async e=>{
 e.preventDefault()
 try{const r=await apiFetch('/api/trades.csv');if(!r.ok)throw Error();const u=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=u;a.download='SwingLens-trades.csv';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}catch{txt('note','Unable to export. Check local runner.')}
}
