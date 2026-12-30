'use strict'
const $=id=>document.getElementById(id),txt=(id,v)=>$(id).textContent=v
const fmt=n=>n==null?'—':n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const pc=n=>n==null?'—':(n>0?'+':'')+n.toFixed(2)+'%'
const stamp=t=>new Date(t*1000).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Kolkata'})
let data=null,selected='',minutes=5,bars=[],offset=0,width=56,drag=null,seq=0,hover=-1,seen=''
const hosted=location.origin==='https://swinglens-two.vercel.app'
const loopback='http://127.0.0.1:8765'
let pairing=null,deskReady=false,deskLoaded=false,deskView='runner',deskTimer=null,deskKind=''
const deskViews=new Set(['screener','breakouts','watchlist','eps','backtest','broker','alerts'])
if(hosted){
 let l=null,ss=null;try{l=window.localStorage}catch{}try{ss=window.sessionStorage}catch{}
 pairing=createSwingLensPairing(l,ss)
 if(pairing.initialize(location.hash))history.replaceState(null,'',location.pathname+location.search)
 $('desktopControl').hidden=false
 document.body.classList.add('hosted-shell')
 $('offlineFeatures').hidden=false
 txt('source','RUNNER OFFLINE')
 for(const a of document.querySelectorAll('nav a[data-view]'))a.href='#'+a.dataset.view
 for(const a of document.querySelectorAll('footer a[href^="/desk"]'))a.href='#eps'
}else{
 $('runnerMenu').hidden=true
 for(const a of document.querySelectorAll('nav a[data-view]'))if(a.dataset.view==='runner')a.href='#runnerMain'
}
function requestedView(){const hash=location.hash.slice(1);return hash==='research'?'backtest':deskViews.has(hash)?hash:'runner'}
function showRunner(){
 leaveLive()
 document.body.classList.remove('desk-view')
 $('deskShell').hidden=true
 $('runnerMain').hidden=false
 for(const a of document.querySelectorAll('nav a[data-view]'))a.classList.toggle('nav-active',a.dataset.view==='runner')
}
function sendDeskView(view){
 if(deskReady)$('privateDesk').contentWindow?.postMessage({type:'swinglens-desk-view',view},loopback)
}
function showDesk(view){
 leaveLive()
 if(!hosted||!deskViews.has(view)){showRunner();return}
 if(!document.body.classList.contains('connected')){
  showRunner();txt('desktopStatus','Start or pair the runner first to open this tool.');return
 }
 if(!data?.embedded_desk){
  showRunner();$('updateBanner').hidden=false;txt('updateBanner','New UI update: click Runner ▾ → Stop runner, then Run / auto-update in the Windows app to enable the integrated desk.');return
 }
 $('updateBanner').hidden=true;deskView=view;document.body.classList.add('desk-view')
 $('runnerMain').hidden=true;$('deskShell').hidden=false
 for(const a of document.querySelectorAll('nav a[data-view]'))a.classList.toggle('nav-active',a.dataset.view===view)
 const kind=view==='broker'?'broker':'desk';$('deskFallbackLink').href=loopback+'/'+kind;$('deskFallbackLink').textContent=kind==='broker'?'Open private FYERS setup ↗':'Open local desk ↗'
 if(!deskLoaded||kind!==deskKind){
  deskReady=false;deskLoaded=true;deskKind=kind
  $('deskNotice').hidden=false;$('deskFallback').hidden=true
  $('privateDesk').setAttribute('sandbox',kind==='broker'?'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox':'allow-scripts allow-same-origin allow-downloads allow-forms')
  $('privateDesk').src=kind==='broker'?loopback+'/broker?embed=1':loopback+'/desk?embed=1&view='+encodeURIComponent(view)
  clearTimeout(deskTimer);deskTimer=setTimeout(()=>{if(!deskReady){$('deskNotice').hidden=true;$('deskFallback').hidden=false}},12000)
 }else sendDeskView(view)
}
function navigateView(view,historyUpdate=true){
 if(!hosted)return
 $('runnerMenu').open=false
 if(historyUpdate){history.pushState(null,'','#'+view);window.scrollTo(0,0)}
 if(['screener','breakouts'].includes(view)&&data?.mode?.startsWith('fyers')&&document.body.classList.contains('connected'))return openLive(view)
 if(view==='runner'){deskView='runner';showRunner();paint();draw()}
 else showDesk(view)
}
if(hosted){
 window.addEventListener('message',e=>{
  if(e.origin!==loopback||e.source!==$('privateDesk').contentWindow||e.data?.type!=='swinglens-desk-ready')return
  deskReady=true;clearTimeout(deskTimer);$('deskNotice').hidden=true;$('deskFallback').hidden=true
  if(deskViews.has(deskView))sendDeskView(deskView)
 })
 window.addEventListener('popstate',()=>navigateView(requestedView(),false))
 window.addEventListener('hashchange',()=>navigateView(requestedView(),false))
 const forget=()=>{pairing.forget();deskReady=false;deskLoaded=false;deskKind='';$('privateDesk').removeAttribute('src');data=null;bars=[];selected='';seq++;navigateView('runner');updatePairState(false);txt('desktopStatus','Pairing forgotten. Open the Windows runner to pair again.')}
 $('forgetPair').onclick=forget;$('menuForget').onclick=forget
}
function updatePairState(connected){
 if(!hosted)return
 document.body.classList.toggle('connected',connected)
 $('menuStop').disabled=!connected;$('menuForget').disabled=!pairing?.get();txt('menuStatus',connected?'● Runner connected ▾':'Runner offline ▾')
 $('offlineFeatures').hidden=connected
 $('setupSteps').hidden=connected
 $('connectedActions').hidden=!connected
 $('desktopStop').disabled=!connected
 $('desktopVersion').classList.toggle('online',connected)
}
if(hosted){
 updatePairState(false)
 for(const a of document.querySelectorAll('nav a[data-view]'))a.addEventListener('click',e=>{e.preventDefault();navigateView(a.dataset.view)})
 for(const a of document.querySelectorAll('footer a[href="#eps"]'))a.addEventListener('click',e=>{e.preventDefault();navigateView('eps')})
}
function apiFetch(path,options={}){
 if(!hosted)return fetch(path,options)
 const key=pairing?.get()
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

let liveView='',savedSearch='',savedOnly=false
const liveTools=document.createElement('section'), liveTitle=document.createElement('strong'), liveStats=document.createElement('span'), archive=document.createElement('button'), backLive=document.createElement('button')
liveTools.className='bar'
liveTools.id='liveTools'
liveTools.style.cssText='padding:12px 16px;margin-bottom:12px;flex-wrap:wrap;gap:10px'
liveStats.style.cssText='flex:1;min-width:220px;font-size:14px'
liveTools.append(liveTitle,liveStats,archive)
$('warning').after(liveTools)
$('deskShell').before(backLive)
backLive.textContent='← Return to FYERS live'
backLive.onclick=()=>navigateView(requestedView(),false)
archive.onclick=()=>{showDesk(liveView);backLive.hidden=false}
const styleLive=document.createElement('style')
styleLive.textContent='body.live-view #runnerMain > :not(.work):not(.info):not(#liveTools):not(#warning){display:none!important} #liveTools[hidden]{display:none!important} #liveTools strong{color:#006750}'
document.head.append(styleLive)
function leaveLive(){
 liveTools.hidden=backLive.hidden=true
 if(!liveView)return
 liveView=''
 document.body.classList.remove('live-view')
 $('only').parentElement.hidden=false
 $('only').checked=savedOnly
 $('search').value=savedSearch
}
leaveLive()
function openLive(view){
 showRunner()
 savedSearch=$('search').value;savedOnly=$('only').checked
 $('only').checked=false;$('search').value='';pageSize=100
 liveView=view;deskView='runner'
 document.body.classList.add('live-view')
 for(const a of document.querySelectorAll('nav a[data-view]'))a.classList.toggle('nav-active',a.dataset.view===view)
 const breakout=view==='breakouts'
 $('only').parentElement.hidden=breakout
 liveTitle.textContent=breakout?'FYERS · 5m volume breakouts':'FYERS · Live screener'
 archive.textContent=breakout?'NSE daily strategies':'NSE daily archive'
 liveTools.hidden=false
 paint();draw();chart()
}
function liveRows(feed,breakout){
 const fresh=feed.mode.startsWith('fyers')&&!feed.error&&feed.last&&feed.now-feed.last<=15?feed.quotes.filter(x=>x.fresh===true&&x.price>0&&feed.now>=x.t&&feed.now-x.t<=60):[]
 const ready=fresh.filter(x=>Number.isFinite(x.candle)&&feed.now-x.candle>=300&&feed.now-x.candle<=630)
 const hits=ready.filter(x=>x.rules?.includes('Volume breakout'))
 return {fresh,ready,hits,rows:breakout?hits:fresh}
}
function paint(){
 if(!data)return
 const q=$('search').value.toUpperCase()
 let source=data.quotes
 if(liveView){
  const breakout=liveView==='breakouts'
  const {fresh,ready,hits,rows}=liveRows(data,breakout)
  source=rows
  liveStats.textContent=fresh.length+' fresh · '+stamp(data.now)+' IST · '+(breakout?ready.length+' evaluated · '+(fresh.length-ready.length)+' awaiting valid bars · '+hits.length+' matches · 5m close > previous 20-bar high, RVOL ≥ 1.5×':'Subscribed ticks only · Signals use completed 5m bars')
 }
 const a=source.filter(x=>x.s.includes(q)&&(!$('only').checked||x.rules?.length)).sort((a,b)=>a.s.localeCompare(b.s))
 if(liveView&&!a.some(x=>x.s===selected)){
  selected=a[0]?.s||'';seq++;offset=0;bars=[];hover=-1;draw()
  if(!selected){txt('symbol','No matching stocks');for(const k of ['price','move','clock','ohlc'])txt(k,'')}
 }else if(!selected&&a.length)selected=a[0].s
 const host=$('stocks');host.replaceChildren();txt('size',a.length)
 if(liveView&&!a.length)row(host,[q?'No search results':liveView==='breakouts'?'No confirmed 5m breakouts':'Waiting for matching FYERS ticks']).cells[0].colSpan=4
 for(const x of a.slice(0,pageSize)){
  const r=row(host,[x.s,fmt(x.price),pc(x.change),x.rv?x.rv.toFixed(2)+'×':'—'],x.s,[2])
  if(!['csv','replay'].includes(data.mode)&&!x.fresh){r.cells[0].textContent+=' · stale';r.title=stamp(x.t)}
  if(liveView){
   const time=document.createElement('small')
   time.style.cssText='display:block;color:#335675'
   time.textContent=liveView==='breakouts'?'Close '+stamp(x.candle+300).slice(-5):stamp(x.t).slice(-5)+' IST'
   r.cells[0].append(time)
  }
  if(x.s===selected)r.classList.add('chosen')
  if(x.rules?.length)r.classList.add('hit')
 }
 $('more').hidden=pageSize>=a.length
 const x=source.find(x=>x.s===selected)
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
const onStreamError=()=>{fyLive.clear();txt('connection','Disconnected · reconnecting');$('dot').className='dot';$('warning').hidden=false;txt('warning','Retained values are stale.');if(hosted){updatePairState(false);showRunner();if(!pairing?.get()&&deskLoaded){$('privateDesk').removeAttribute('src');deskReady=false;deskLoaded=false;deskKind=''}txt('desktopStatus',pairing?.get()?'Runner is offline. Start it again, then allow local network access.':'Start or pair the installed Windows runner. You do not need to reinstall it.');txt('desktopVersion','● Not connected');txt('source','RUNNER OFFLINE')}}
function updateRunner(e){
 const oldMode=data?.mode
 data=JSON.parse(e.data);if(hosted){const was=document.body.classList.contains('connected');updatePairState(true);txt('desktopVersion','● Runner '+(data.version||'local'));txt('desktopStatus','Paired on this PC · '+data.mode);if((!was||oldMode!==data.mode)&&requestedView()!=='runner')navigateView(requestedView(),false)};const demo=['replay','csv'].includes(data.mode)
 const stale=!demo&&(!data.last||data.now-data.last>15)
 txt('source',data.mode==='replay'?'SYNTHETIC REPLAY':data.mode==='csv'?'CSV REPLAY':data.mode.toUpperCase()+' · PRIVATE')
 txt('services',' · '+data.bus+' / '+data.db)
 txt('connection',stale?'Waiting for fresh market ticks · '+data.status:data.status);$('dot').className='dot'+(!stale&&!data.error?' ok':'')
 txt('warning',data.error||(stale?'No fresh trades in 15 seconds. Check FYERS setup and market hours. Snapshot prices are delayed.':data.mode==='replay'?'Simulated prices · one trading minute per second · no broker connected.':''))
 $('warning').hidden=!$('warning').textContent
 txt('eps',data.eps);txt('scans',data.scanned.toLocaleString()+' five-minute bars processed')
 txt('signalCount',data.alerts.length)
 const latest=data.alerts[0],id=latest?.s+':'+latest?.t
 if(id!==seen){
  seen=id;$('signals').replaceChildren()
  for(const t of data.alerts)row($('signals'),[stamp(t.t),t.s,t.rules.join(' · '),t.rv.toFixed(2)+'×',pc(t.eps),fmt(t.entry),fmt(t.sl),fmt(t.target)],t.s)
  if(!latest)row($('signals'),['No alerts yet'])
 }
 paint();chart();fyLive.update(data)
}
if(hosted){
 let busy=false
 async function poll(){
  if(busy)return
  busy=true
  try{const k=pairing?.get();const r=await apiFetch('/api/runner');if(!r.ok)throw Error();const j=await r.json();if(k&&k===pairing?.get())updateRunner({data:JSON.stringify(j)})}catch{onStreamError()}finally{busy=false}
 }
 setInterval(poll,1000)
 const stop=async()=>{try{const r=await apiFetch('/api/control/stop',{method:'POST'});if(!r.ok)throw Error();txt('desktopStatus','Stopping runner on this PC…')}catch{txt('desktopStatus','Unable to stop; use the local launcher.')} };$('desktopStop').onclick=stop;$('menuStop').onclick=stop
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
 if(!bars.length){txt('ohlc',liveView&&!selected?'':'Waiting for first completed bar');return}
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

// Read-only local FYERS stream. Daily setups never change on an intraday tick.
const fyLive=(()=>{
 const make=(tag,content='')=>{const n=document.createElement(tag);n.textContent=content;return n}
 const bar=make('div'), status=make('strong'),ticker=make('span'),action=make('button','FYERS setup'),panel=make('details')
 bar.style.cssText='display:flex;align-items:center;gap:14px;padding:8px 16px;background:#eef6ff;color:#123665;flex-wrap:wrap;border-bottom:1px solid #cbdff8;font-size:14px'
 ticker.style.cssText='flex:1;min-width:140px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
 action.onclick=()=>hosted?navigateView('broker'):location.assign('/broker')
 bar.append(status,ticker,action)
 $('deskShell').before(bar)
 panel.style.cssText='margin:8px 0 12px;padding:10px 14px;background:white;border:1px solid #cbdff8;border-radius:10px'
 const heading=make('summary','EMA20 stock filter · FYERS watch'),input=make('input'),mode=make('select'),info=make('div'),scroll=make('div'),table=make('table')
 heading.style.cssText='cursor:pointer;font-weight:700;color:#164d9c'
 input.type='file';input.accept='.html,.csv';input.setAttribute('aria-label','Local SwingLens filter HTML or signals CSV')
 for(const [key,title] of [['broad','Strength + market breadth'],['selection','Strength + two checks'],['sector_only','Strong sector'],['base','All daily dips']])mode.add(new Option(title,key))
 mode.setAttribute('aria-label','EMA20 rule')
 const date=make('select');date.setAttribute('aria-label','Signal date')
 const controls=make('div');controls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:8px 0'
 controls.append(input,mode,date)
 scroll.style.cssText='overflow:auto;max-height:265px'
 const head=table.createTHead().insertRow()
 for(const title of ['Symbol','Daily close','EMA20','RS rank','Checks','FYERS price','Quote status'])head.append(make('th',title))
 const body=table.createTBody()
 scroll.append(table)
 panel.append(heading,make('p','Load SwingLens-Stock-Filter.html or signals.csv on this device. Archived daily signals stay separate from FYERS prices. No file upload.'),controls,info,scroll)
 $('warning').after(panel)
 let archive=[],feed=null,received=0,snapshots=[],lastSweep=0
 function decode(text){
  const prefix='const MODEL=',pos=text.indexOf(prefix)
  let keys,rows
  if(pos>=0){
   const end=text.indexOf(';\n',pos)
   if(end<0)throw Error()
   const model=JSON.parse(text.slice(pos+prefix.length,end))
   keys=model.keys;rows=model.events
  }else{
   const lines=text.trim().split(/\r?\n/)
   keys=lines.shift().replace(/^\uFEFF/,'').split(',')
   rows=lines.map(x=>x.split(','))
  }
  const cols=['signal','symbol','small','close','ema20','rs','score','broad','selection','sector_only','base']
  const ids=cols.map(k=>keys.indexOf(k))
  if(ids.includes(-1)||rows.length>100000)throw Error()
  const yes=x=>x===true||x==='True'
  return rows.filter(r=>yes(r[ids[2]])).map(r=>{
   const a=Object.fromEntries(cols.map((k,i)=>[k,r[ids[i]]]))
   if(!/^\d{4}-\d\d-\d\d$/.test(a.signal)||!/^[-A-Z0-9&.]{1,36}$/.test(a.symbol)||!(+a.close>0&&+a.ema20>0))throw Error()
   for(const k of cols.slice(7))a[k]=yes(a[k])
   return a
  })
 }
 input.onchange=async()=>{
  const file=input.files[0];if(!file)return
  archive=[];date.replaceChildren();body.replaceChildren()
  try{
   if(file.size>12000000)throw Error()
   archive=decode(await file.text())
   if(!archive.length)throw Error()
   for(const d of [...new Set(archive.map(a=>a.signal))].sort().reverse())date.add(new Option(d,d))
   paintLive()
  }catch{archive=[];info.textContent='Use the original filter HTML or signals.csv with Smallcap daily rows.'}
 }
 mode.onchange=date.onchange=()=>paintLive()
 function paintLive(){
  const online=feed&&Date.now()-received<6000&&feed.mode.startsWith('fyers')
  const now=online?feed.now+(Date.now()-received)/1000:0
  const fresh=online&&!feed.error&&now-feed.last<=15?feed.quotes.filter(q=>q.fresh===true&&now-q.t>=0&&now-q.t<=60&&q.price>0):[]
  const live=new Map(fresh.map(q=>[q.s,q]))
  const recent=online?snapshots.filter(x=>x.price>0&&now-x.asof>=0&&now-x.asof<=900):[]
  const snap=new Map(recent.map(x=>[x.s,x]))
  const chosen=fresh.length?fresh:recent
  bar.style.display=online?'flex':'none'
  status.textContent=fresh.length?'FYERS · '+fresh.length+' fresh':'FYERS · no fresh trades'
  status.style.color=fresh.length?'#006750':'#994300'
  ticker.textContent=chosen.length?(fresh.length?'':'Snapshots only · ')+chosen.slice(0,6).map(x=>x.s+' ₹'+fmt(x.price)).join('    ·    '):'Subscriptions: '+(feed?.universe?.selected?.length??'—')+' · '+(feed?.status||'Waiting')
  if(!archive.length)return
  const hits=archive.filter(a=>a.signal===date.value&&a[mode.value])
  info.textContent=hits.length+' daily matches · '+hits.filter(a=>live.has(a.symbol)).length+' fresh FYERS prices · '+date.value
  body.replaceChildren()
  for(const a of hits){
   const tick=live.get(a.symbol),quote=tick||snap.get(a.symbol)
   const r=row(body,[a.symbol,fmt(+a.close),fmt(+a.ema20),a.rs?fmt(+a.rs):'—',a.score+'/4',quote?fmt(quote.price):'—',tick?'Fresh · '+stamp(tick.t):quote?'Snapshot · '+stamp(quote.asof):'Awaiting tick'],tick?a.symbol:null)
   if(tick)r.onclick=()=>pick(a.symbol)
  }
 }
 bar.style.display='none'
 setInterval(()=>{if(feed&&Date.now()-received>6000){feed=null;snapshots=[];universeData=null;paintLive()}},2000)
 return {update(f){
  if(feed?.mode!==f.mode)snapshots=[]
  feed=f;received=Date.now()
  if(f.mode.startsWith('fyers')&&f.universe){
   if(universeData?.rows)snapshots=universeData.rows
   else if(received-lastSweep>9000){lastSweep=received;readUniverse().then(()=>{if(feed?.mode===f.mode&&universeData?.rows){snapshots=universeData.rows;paintLive()}}).catch(()=>{})}
  }
  paintLive()
 },clear(){feed=null;snapshots=[];universeData=null;paintLive()}}
})()
