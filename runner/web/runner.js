'use strict'
const $=id=>document.getElementById(id),text=(id,t)=>$(id).textContent=t
const hosted=location.origin==='https://swinglens-two.vercel.app'
const base=hosted?'http://127.0.0.1:8765':''
const fmt=x=>x==null?'—':x.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const time=t=>new Date(t*1000).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'})
let local,session
try{local=window.localStorage;session=window.sessionStorage}catch{}
const pair=createSwingLensPairing(local,session)
const pairingLaunch=hosted&&pair.initialize(location.hash)
if(pairingLaunch)history.replaceState(null,'',location.pathname)
// When an expired pairing needs a new launcher fragment, let an open tab
// acknowledge the shared grant. Never broadcast credentials or close user tabs.
if(hosted&&typeof BroadcastChannel==='function'){
 try{
  const channel=new BroadcastChannel('swinglens-dashboard-v1')
  const nonce=pairingLaunch&&history.length===1?crypto.randomUUID():null
  let waiting=!!nonce
  channel.onmessage=({data})=>{
   if(data?.type==='paired'&&pair.get()&&typeof data.nonce==='string'){
    channel.postMessage({type:'received',nonce:data.nonce})
   }else if(waiting&&data?.type==='received'&&data.nonce===nonce){
    waiting=false
    if(history.length===1)window.close()
   }
  }
  if(waiting){
   channel.postMessage({type:'paired',nonce})
   setTimeout(()=>{waiting=false},1300)
  }
 }catch{}
}
$('menu').hidden=!hosted
let connected=false,rows=[],chosen='',width=75,hover=-1,previous='',current,epoch=0
function openSetup(event){
 const mobile=event?.currentTarget===$('mobile')
 const path=mobile?'/notifications':'/broker'
 text('local',mobile?'Full-page alert settings':'Full-page FYERS setup')
 $('broker').title=mobile?'Private FYERS alerts':'Private FYERS login'
 if(!connected||$('setup').open)return
 $('local').href=base+path
 $('broker').src=base+path+'?embed=1'
 $('setup').showModal()
}
$('mobile').onclick=$('connect').onclick=$('login').onclick=openSetup
$('close').onclick=()=>$('setup').close()
$('setup').onclose=()=>$('broker').removeAttribute('src')
function status(label,ok=false){
 text('connect',label);$('connect').classList.toggle('ok',ok)
}
window.addEventListener('message',e=>{
 if(e.origin!==(base||location.origin)||e.source!==$('broker').contentWindow||
    e.data?.type!=='swinglens-quote-verified'||!$('setup').open||!$('broker').src.includes('/broker?'))return
 $('setup').close()
})
$('retry').onclick=()=>{retryAt=0;location.reload()}
function message(title,hint,action=''){
 const paired=connected,login=action==='login'
 $('repair').hidden=$('launchRunner').hidden=paired||!hosted
 $('retry').hidden=paired
 $('runnerStep').className=paired?'ready':'attention'
 $('brokerStep').className=paired?'attention':''
 text('runnerHint',paired?'Paired on this PC':hosted&&!pair.get()?'Pairing required':'Connection unavailable')
 text('brokerHint',login?'Ready to sign in':paired?'Checking session':'Waiting for runner')
 $('entryDialog').close();$('liveLog').close();$('liveNotice').hidden=true;selectedExit=null
 $('workspace').hidden=true;$('empty').hidden=false
 $('login').hidden=action!=='login'
 text('title',title);text('hint',hint);previous='';rows=[];current=null
 universe=[];events=[];watch=[];chosen='';chartData=[];manual=false;renderCoverage();text('notice','');$('reports').close();$('help').close()
}
function offline(reason){
 $('mobile').hidden=true
 latestReport=null;$('agent').close();$('liveLog').close();$('liveNotice').hidden=true;lastLog=''
 text('transport','')
 $('tracking').hidden=true
 connected=false;$('connect').hidden=true;$('upgrade').hidden=$('review').hidden=true;text('runner','Runner offline ▾');$('stop').disabled=true
 text('state','Runner offline');text('feed','');text('updated','Daily signals · IST')
 const unpaired=hosted&&(!pair.get()||reason.includes('valid pairing'))
 message(unpaired?'Pair this browser':'Reconnect your runner',unpaired?
  'Open SwingLens Hybrid on this PC. The runner will pair this browser and return you to your dashboard.':
  'Start SwingLens Hybrid on this PC. We’ll reconnect automatically when the runner responds.')
}
async function api(path,method='GET',payload){
 const headers={}
 if(hosted){
  const k=pair.get();if(!k)throw Error('SwingLens will connect automatically when the Windows runner is ready.')
  headers['X-SwingLens-Bridge']=k
 }
 if(payload){
  headers['Content-Type']='application/json'
  if(!hosted)headers['X-SwingLens']='1'
 }
 const r=await fetch(base+path,{method,headers,keepalive:!!payload&&JSON.stringify(payload).length<16000,body:JSON.stringify(payload),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(path.startsWith('/api/chart')?20000:4000)})
 if(!r.ok)throw Object.assign(Error('Waiting for a valid pairing from this PC.'),{status:r.status})
 return r.json()
}
$('forget').onclick=()=>{epoch++;stream?.abort();pair.forget();$('menu').open=false;$('setup').close();offline('This browser has been unpaired.')}
$('stop').onclick=async()=>{
 $('menu').open=false
 try{await api('/api/control/stop','POST');epoch++;stream?.abort();offline('Runner stopped.')}catch{ text('state','Could not stop the runner. Check the connection.') }
}
let universe=[],desktop=false,watch=[],saving=false

async function toggleWatch(symbol){
 if(saving)return
 saving=true;text('watchError','')
 try{
  const d=await api('/api/watch','POST',{symbol,add:!watch.includes(symbol)})
  watch=d.watch;renderTabs();renderCoverage();paint()
 }catch{text('watchError','Could not save. Check connection and watchlist limit.')}
 finally{saving=false}
}
let tab='market',chartData=[],fetched=0,loading=false,offset=0,scale=1,scanReady=false,events=[],manual=false
function change(r){
 if(!r?.prev||!r.price)return '—'
 const pct=100*(r.price/r.prev-1)
 return (pct>0?'+':'')+pct.toFixed(2)+'%'
}
function stamp(r){
 const date=r.tick?new Date((r.tick+19800)*1000).toISOString().slice(0,10):''
 const today=latestReport?.now?new Date((latestReport.now+19800)*1000).toISOString().slice(0,10):''
 const old=r.source==='Daily bar'&&r.history&&today&&r.history<today
 return (old?'Prior bar':r.source)+' '+(r.tick?(date!==today?date+' ':'')+time(r.tick):r.history||'')
}
function choose(s,exit=null){
 if(book?.failed&&!confirm('This chart has unsaved drawings. Leave it anyway?'))return
 focusDay='';selectedExit=exit;try{local?.setItem('desk-symbol',s)}catch{}
 if(chosen!==s){
  chosen=s;resetView()
 }
 manual=true;renderCoverage();paint()
}
let directory=new Map(),directoryDate='',directoryBusy=false,retryCatalog=0,searchCache=null
function searchKey(value){
 return value.toUpperCase().trim().replace(/^NSE\s*:/,'').replace(/(-EQ|[.]NS)$/,'').replace(/[^A-Z0-9]/g,'')
}
function stockIndex(symbols){
 return new Map(Object.entries(symbols).map(([s,name])=>[s,{s,name,key:searchKey(s),company:searchKey(name),cap:'NSE',source:'Chart only'}]))
}
function findStocks(index,tracked,raw){
 const key=searchKey(raw)
 if(!key)return []
 const results=[],seenSymbols=new Set()
 function rank(r){
  if(seenSymbols.has(r.s))return
  seenSymbols.add(r.s)
  const info=index.get(r.s)||r
  const sym=info.key||searchKey(r.s),name=info.company||''
  const score=sym===key?0:sym.startsWith(key)?1:name.startsWith(key)?2:sym.includes(key)?3:name.includes(key)?4:5
  if(score<5)results.push({r,score})
 }
 tracked.forEach(rank);index.forEach(rank)
 return results.sort((a,b)=>a.score-b.score||a.r.s.localeCompare(b.r.s)).map(x=>x.r)
}
async function syncCatalog(l){
 if(!l.directoryDate||directoryDate===l.directoryDate||directoryBusy||Date.now()<retryCatalog)return
 directoryBusy=true
 try{
  const data=await api('/api/catalog')
  if(data.date&&latestReport?.lens?.directoryDate===data.date){
   directory=stockIndex(data.symbols);directoryDate=data.date;searchCache=null;renderCoverage()
  }
 }catch{retryCatalog=Date.now()+15000}
 finally{directoryBusy=false}
}
function renderCoverage(changes){
 const term=$('find').value.trim(),cap=$('group').value
 let list
 if(term){
  if(searchCache?.term!==term||searchCache.universe!==universe){
   searchCache={term,universe,results:findStocks(directory,universe,term)}
  }
  const results=searchCache.results
  list=results.slice(0,80)
  const source=directory.size?'NSE EQ · '+directory.size+' symbols · '+directoryDate:
    latestReport?.lens?.directoryDate===undefined?'Tracked only · Update runner for NSE search':'Tracked only · Loading NSE directory'
  const hint=source+' · '+(results.length>80?'Top 80 of ':'')+results.length+' results · All tabs'
  if($('searchHint').textContent!==hint)text('searchHint',hint)
 }else list=universe.filter(r=>(tab==='market'||(tab==='saved'?watch.includes(r.s):tab==='preview'?r.preview:r.match))&&(!cap||cap===r.cap))
 $('searchHint').hidden=!term
 const root=$('all')
 if(root.children.length!==list.length){
  root.replaceChildren(...list.map(()=>{
   const row=document.createElement('div')
   row.className='quote'
   row.innerHTML='<button class="pin"></button><button class="pick"><span><b></b><small></small></span><span class="move"></span><span class="price"></span></button>'
   return row
  }))
 }
 $('noStocks').hidden=!!list.length
 if(!list.length)text('noStocks',term?(directory.size?'No active NSE EQ match. Check the symbol or company name.':'No tracked match. NSE directory unavailable.'):tab==='saved'?'Select ☆ in Tracked to save a stock.':tab==='preview'?'No live previews. Requires fresh trades and enough current peer prices.':tab==='matches'?(scanReady?'No active EMA20 setups':'Checking daily candles…'):'Waiting for index members')
 list.forEach((r,i)=>{
  const row=root.children[i],pin=row.firstChild,pick=row.lastChild
  if(changes instanceof Map&&!changes.has(r.s)&&row.dataset.s===r.s)return
  if(row.dataset.s!==r.s){
   row.dataset.s=r.s;pin.onclick=()=>toggleWatch(r.s);pick.onclick=()=>choose(r.s)
   pin.setAttribute('aria-label','Watch '+r.s)
   pick.firstChild.firstChild.textContent=r.s
  }
  row.classList.toggle('selected',r.s===chosen)
  const saved=watch.includes(r.s)
  pin.textContent=saved?'★':'☆';pin.setAttribute('aria-pressed',String(saved))
  const note=pick.firstChild.lastChild
  const company=directory.get(r.s)?.name
  note.textContent=term&&company&&company!==r.s?company:r.preview?'Preview · EMA '+fmt(r.preview):r.cap+' · '+stamp(r);note.className=r.live?'green':''
  pick.title=company||r.s
  note.title=stamp(r)
  const pct=change(r)
  pick.className='pick '+(pct.startsWith('+')?'up':pct.startsWith('-')?'down':'')
  pick.children[1].textContent=pct;pick.lastChild.textContent=r.source==='Chart only'?'Chart ›':fmt(r.price)
 })
}
for(const id of ['market','saved','preview','matches'])$(id).onclick=()=>{
 tab=id
 try{local?.setItem('desk-tab',id)}catch{}
 $('find').value='';$('group').value='';$('all').parentNode.scrollTop=0
 renderTabs();renderCoverage()
 const first=$('all').firstChild
 if(first&&!$('all').querySelector('.selected'))choose(first.dataset.s)
}
try{const t=local?.getItem('desk-tab');if(['market','saved','preview','matches'].includes(t))tab=t}catch{}
function renderTabs(){
 for(const [id,label,count] of [['market','Tracked',universe.length],['saved','Watchlist',watch.length],['preview','Preview',universe.filter(r=>r.preview).length],['matches','Plans',rows.length]]){
  text(id,label+' '+count);$(id).setAttribute('aria-pressed',String(tab===id))
 }
}
$('find').oninput=$('group').onchange=()=>{renderCoverage();$('all').parentNode.scrollTop=0}
$('find').onkeydown=e=>{
 if(e.key==='Enter'&&$('all').firstChild)choose($('all').firstChild.dataset.s)
 if(e.key==='Escape'){$('find').value='';renderCoverage()}
 if(e.key==='ArrowDown'&&$('all').firstChild){e.preventDefault();$('all').firstChild.lastChild.focus()}
}
$('all').onkeydown=e=>{
 if(!['ArrowDown','ArrowUp'].includes(e.key))return
 e.preventDefault()
 const row=e.target.closest('.quote')
 const next=e.key==='ArrowDown'?row.nextElementSibling:row.previousElementSibling
 if(next)next.lastChild.focus()
 else if(e.key==='ArrowUp')$('find').focus()
}
document.addEventListener('keydown',e=>{
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!document.querySelector('dialog[open]')&&!$('tracking').hidden&&!e.target.closest('input,textarea,select')){
  e.preventDefault();$('tracking').classList.remove('wide');$('find').focus();$('find').select()
 }
})
$('star').onclick=()=>chosen&&toggleWatch(chosen)
$('totals').onclick=$('rulesBtn').onclick=()=>{showQuality();$('help').showModal()}
function showQuality(){
 const l=latestReport?.lens
 if(!l)return
 const q=universe.find(x=>x.s===chosen)
 const cards=['Small','Mid'].map(cap=>{
  const a=l.audit?.[cap],group=universe.filter(r=>r.cap===cap)
  const live=group.filter(r=>r.live)
  const last=Math.max(0,...live.map(r=>r.tick))
  const el=document.createElement('section')
  const title=document.createElement('b')
  title.textContent=cap+' cap · '+(a?.state||'Waiting for runner data')
  title.className=a?.state==='Scanning'?'green':''
  el.append(title)
  const lines=[live.length+'/'+group.length+' fresh · Latest '+(last?time(last)+' IST':'—'),
    group.filter(r=>['Snapshot','Quote fetched'].includes(r.source)).length+' snapshots · '+group.filter(r=>r.source==='Stale').length+' stale']
  if(a?.valid!=null)lines.push(a.valid+' valid · '+a.required+' peers required per stock',a.patterns+' price patterns · '+a.matched+' live matches')
  for(const line of lines){const item=document.createElement('div');item.textContent=line;el.append(item)}
  return el
 })
 $('quality').replaceChildren(...cards)
 text('gate',q?[q.s+' · Intraday',q.cap==='NSE'?'Outside strategy universe':q.gate||l.audit?.[q.cap]?.state||'Diagnostics require updated runner',
  q.peerCount!=null?q.peerCount+' peers':'',q.peerGain!=null?'Average '+fmt(q.peerGain)+'% · '+q.advancing+' advancing':''].filter(Boolean).join(' · '):'')
}
$('hideHelp').onclick=()=>$('help').close()
$('showReports').onclick=()=>{$('reports').showModal();renderExits(events)}
$('hideReports').onclick=()=>$('reports').close()
$('expand').onclick=()=>{$('tracking').classList.toggle('wide');draw()}
$('latest').onclick=()=>{selectedExit=null;focusDay='';offset=0;scale=1;hover=-1;paint()}
let focusDay='',entryRequest=0
function patterns(bars,through){
 const result=[]
 for(let i=99;i<bars.length;i++){
  const k=i-6,b=bars[i],prev=bars[i-1],base=bars[k],range=bars.slice(k+1,i)
  if(b[0]>through||base[4]<=bars[k-20][4]||base[6]<=bars[k-5][6]||
    Math.max(...range.map(x=>x[2]))/Math.min(...range.map(x=>x[3]))>1.08||
    Math.abs(prev[4]/base[4]-1)>.03||prev[4]<=prev[6]||b[4]>=b[6])continue
  if(bars.slice(i-53,i+1).some((x,j)=>Math.abs(x[4]/bars[i-54+j][4]-1)>.35))continue
  result.push({signal:b[0],pattern:true})
 }
 return result
}
function historyRows(s,bars,through,replay,plans,exits){
 const trades=new Map(patterns(bars,through).map(p=>[p.signal,{...p,s}]))
 for(const item of [...(replay?.exits||[]),...exits,...plans]){
  if(item.s===s)trades.set(item.signal,item)
 }
 return [...trades.values()].sort((a,b)=>b.signal.localeCompare(a.signal))
}
function focusTrade(t,bars){
 if(book?.failed){text('notice','Save the current drawing before replay.');return}
 $('tf').value='D';$('marks').checked=true;resetView()
 if(chosen!==t.s)choose(t.s)
 if(bars?.length){chartData=bars;fetched=Date.now()}
 selectedExit=t.day||t.pattern?t:null
 width=64;focusDay=t.opened||t.signal;manual=true;paint()
}
$('entryClose').onclick=()=>$('entryDialog').close()
$('entries').onclick=async()=>{
 if(!chosen||!latestReport?.lens)return
 const id=++entryRequest,s=chosen,l=latestReport.lens
 const q=l.coverage.find(r=>r.s===s)
 const outside=!q||q.cap==='NSE'
 text('entryTitle',s+' · Entry history');text('entryScope','Checking daily candles…')
 $('entryRows').replaceChildren();text('entryEmpty','');$('entryDialog').showModal()
 try{
  const data=await api('/api/chart?symbol='+encodeURIComponent(s)+'&interval=D&entries=true')
  if(id!==entryRequest||!$('entryDialog').open)return
  if(chosen!==s){$('entryDialog').close();return}
  const bars=data.bars
  if(!bars?.length)throw Error()
  const ist=new Date((latestReport.now+19800)*1000)
  if(ist.getUTCHours()*60+ist.getUTCMinutes()<950)ist.setUTCDate(ist.getUTCDate()-1)
  const through=ist.toISOString().slice(0,10)
  const records=historyRows(s,bars,through,data.replay,rows,events)
  const scope=outside?'Watch only · Outside the EMA20 universe':data.replay?.status||'Recent plans and exits only · Update runner for older model exits'
  text('entryScope',bars[0][0]+' – '+bars.at(-1)[0]+' · '+scope+'. Pattern only = price setup without a verified model entry. Select a signal date to view it.')
  text('entryEmpty',records.length?'':bars.length<100?'At least 100 daily candles are required.':'No matching signals in the available history.')
  for(const t of records){
   const row=$('entryRows').insertRow(),btn=document.createElement('button')
   btn.textContent=t.signal;row.insertCell().append(btn)
   row.onclick=()=>{$('entryDialog').close();focusTrade(t,bars)}
   const mark=t.day?t.price:q?.price
   const result=t.pattern?'Pattern only':t.reason||(t.entry?'Open':'Awaiting open')
   const move=t.entry&&mark?change({prev:t.entry,price:mark}):'—'
   for(const v of [t.opened||'—',fmt(t.entry),fmt(t.entry?t.entry*1.14:null),fmt(t.entry?t.entry*.93:null),t.day||'—',result,fmt(t.day?t.price:null),move])row.insertCell().textContent=v
   row.lastChild.className=move.startsWith('+')?'green':move.startsWith('-')?'red':''
  }
 }catch{if(id===entryRequest)text('entryScope','Daily history unavailable. Check the runner and try again.')}
}
function renderExits(events){
 text('exitTitle','Recent model exits · '+events.length)
 if(!$('reports').open)return
 $('exitRows').replaceChildren(...events.map(e=>{
  const tr=document.createElement('tr')
  tr.onclick=()=>{$('reports').close();focusTrade(e)}
  for(const v of [e.s,e.signal,e.opened||'—',fmt(e.entry),e.day,e.reason,fmt(e.price)])tr.insertCell().textContent=v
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
let lastLog='',noticeUntil=0
$('switchPlan').onclick=openSetup
$('liveNotice').onclick=()=>{ $('liveLog').showModal();liveAlerts(latestReport.lens) }
$('logFilter').onchange=()=>liveAlerts(latestReport.lens)
$('hideLog').onclick=()=>$('liveLog').close()
function tradeLevels(q,plan,exit){
 const live=q?.live?q.price:null
 const entry=exit?.entry||plan?.entry
 const ref=entry||plan?.close||(q?.preview?live:null)
 if(!ref)return null
 const mark=exit?exit.price:live
 return {ref,estimate:!entry,target:entry&&!exit?plan.target:ref*1.14,stop:entry&&!exit?plan.stop:ref*.93,
  move:entry&&mark?change({prev:entry,price:mark}):'—'}
}
function alertRows(l,filter){
 const quotes=new Map(l.coverage.map(q=>[q.s,q]))
 const data=[]
 function add(kind,item,stage,when,plan,exit){
  if(filter&&filter!==kind)return
  const q=quotes.get(item.s)
  const v=tradeLevels(q,plan,exit)
  const price=x=>x?'₹'+fmt(x):'—'
  data.push({exit,s:item.s,values:[item.s,stage,when,price(q?.live?q.price:null),
   (v?.estimate?'Ref ':'')+price(v?.ref),(v?.estimate?'Est ':'')+price(v?.target),
   (v?.estimate?'Est ':'')+price(v?.stop),price(exit?.price),v?.move||'—']})
 }
 for(const p of l.rows)add('plan',p,p.entry?'Open':'Next open',p.opened||p.signal,p,null)
 for(const e of (l.liveEvents||[]).slice().sort((a,b)=>b.tick-a.tick)){
  const active=quotes.get(e.s)?.preview
  add('preview',e,active?'Preview':'Inactive',time(e.tick),{close:e.price},null)
 }
 for(const e of l.exits)add('exit',e,e.reason,e.day,null,e)
 return data
}
function liveAlerts(l){
 const active=l.coverage.filter(q=>q.preview).length
 const open=l.rows.filter(q=>q.entry).length
 $('liveNotice').hidden=false
 const summary='Alerts  ›   '+active+' previews · '+(l.rows.length-open)+' pending · '+open+' open'
 if($('liveNotice').textContent!==summary)text('liveNotice',summary)
 if(!$('liveLog').open)return
 const data=alertRows(l,$('logFilter').value)
 text('logCount',data.length+' records')
 $('logEmpty').hidden=!!data.length
 const key=JSON.stringify(data)
 if(lastLog===key)return
 lastLog=key
 const root=$('liveRows')
 data.forEach(({exit,s,values},i)=>{
  const tr=root.rows[i]||root.insertRow()
  values.forEach((v,j)=>{
   const td=tr.cells[j]||tr.insertCell()
   if(!j){
    if(!td.firstChild)td.append(document.createElement('button'))
    td.firstChild.textContent=s
   }else if(td.textContent!==v)td.textContent=v
   td.className=j===5?'green':j===6?'red':''
  })
  tr.onclick=()=>{$('liveLog').close();if(exit)focusTrade(exit);else choose(s)}
 })
 while(root.rows.length>data.length)root.deleteRow(-1)
}
function track(l,now){
 text('sources',l.historySource||'')

 $('tracking').hidden=false
 universe=l.coverage;syncCatalog(l);watch=l.watch;events=l.exits;liveAlerts(l);renderTabs();renderExits(events)
 const live=universe.filter(x=>x.live).length,snap=universe.filter(x=>['Snapshot','Quote fetched'].includes(x.source)).length
 $('switchPlan').hidden=l.limit!==100
 const counts=['Small','Mid'].map(c=>{
  const members=universe.filter(q=>q.cap===c)
  return c+' '+members.filter(q=>q.live).length+'/'+members.length
 })
 text('totals',`${l.limit===100?'Standard':'Prime'} · ${live} fresh · ${l.subscribed}/${l.tracked||l.total} requested · ${snap} snapshots\n${counts.join('   ·   ')} fresh · Details ›`)
 text('dates',['Small','Mid'].map(c=>c+' daily close '+(l.sessions[c]||'pending')).join(' · '))
 renderCoverage()
 const today=new Date((now+19800)*1000).toISOString().slice(0,10)
 const alerts=[]
 for(const e of l.liveEvents||[]){
  if(!universe.some(q=>q.s===e.s&&q.preview&&q.live)||now-e.tick>90||now<e.tick)continue
  const key='preview:'+today+':'+e.s
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  alerts.push(e.s+' · Preview at '+time(e.tick)+' IST · ₹'+fmt(e.price)+' below EMA20 ₹'+fmt(e.ema)+' · Unconfirmed')
 }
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
 if(!alerts.length){
  if(now>=noticeUntil&&$('notice').textContent)text('notice','')
  return
 }
 noticeUntil=now+25
 const body=alerts.slice(0,2).join('  /  ')+(alerts.length>2?' · +'+(alerts.length-2)+' more':'')
 text('notice',body)
 if(desktop)try{new Notification('SwingLens · EMA20',{body,tag:'ema20-'+body.split(' ')[0]})}catch{desktop=false;labelAlerts()}
}

let latestReport,lastQuality,question=0
function summary(d){
 const l=d.lens
 const lines=['Daily summary · '+(l.asof||'History pending')+' · '+time(d.now)+' IST']
 for(const cap of ['Small','Mid']){
  const stocks=l.coverage.filter(r=>r.cap===cap)
  const live=stocks.filter(r=>r.live),known=live.filter(r=>r.prev&&r.price)
  lines.push(cap+' cap · '+stocks.length+' stocks · '+live.length+' live · '+stocks.filter(r=>r.source==='Snapshot').length+' snapshots')
  if(known.length)lines.push('Live vs previous close · '+known.filter(r=>r.price>r.prev).length+' up · '+known.filter(r=>r.price<r.prev).length+' down · '+known.filter(r=>r.price===r.prev).length+' flat')
 }
 const pending=l.rows.filter(r=>!r.entry)
 const today=new Date((d.now+19800)*1000).toISOString().slice(0,10)
 lines.push(l.ready?'Awaiting open · '+(pending.map(r=>r.s).join(', ')||'None'):'Daily checks incomplete')
 lines.push(l.rows.filter(r=>r.entry).length+' open plans · '+l.exits.filter(e=>e.day===today).length+' model exits today')
 return lines.join('\n')
}
function health(d){
 const l=d.lens
 const lines=[d.status,l.status+' · '+l.done+'/'+l.total+' histories',l.subscribed+' requested · '+l.coverage.filter(r=>r.live).length+' fresh trades']
 for(const cap of ['Small','Mid']){
  const group=l.coverage.filter(r=>r.cap===cap),last=l.sessions[cap]
  const missing=group.filter(r=>!r.history||(last&&r.history<last))
  lines.push(cap+' cap · '+(last||'Pending')+' · '+missing.length+' missing or behind '+missing.slice(0,6).map(r=>r.s).join(', '))
 }
 if(l.total!==400)lines.push('Expected 400 index members. Currently loaded '+l.total+' EQ symbols.')
 const delayed=l.coverage.filter(r=>l.watch.includes(r.s)&&!r.live)
 if(delayed.length)lines.push('Watchlist without fresh trades · '+delayed.map(r=>r.s).join(', '))
 lines.push(d.error,l.error,l.quoteError,l.watchError,...(d.recoveries||[]).map(([t,m])=>time(t)+' '+m))
 return lines.filter(Boolean).join('\n')
}
const commandHelp=()=>'Try “daily summary”, “health check”, “signals”, “watchlist”, “exits” or “analyse selected”.\nUse a loaded symbol with “analysis”, “విశ్లేషణ”, “chart 5m” or “చార్ట్ 15m”.\nExample · '+(chosen||'SYMBOL')+' analysis\nThis assistant supports these local commands only.'
async function answer(input){
 const seq=++question,d=latestReport,q=input.trim().toLowerCase()
 const reply=s=>{if(seq===question)text('answer',s)}
 if(!d?.lens||!connected)return reply('Connect FYERS to inspect the local feed.')
 if(/help|సహాయం/.test(q))return reply(commandHelp())
 if(/summary|overview|సారాంశం|సమ్మరీ|సమరీ/.test(q))return reply(summary(d))
 if(/health|status|connection|హెల్త్|స్టేటస్|డేటా/.test(q))return reply(health(d))
 if(/orders?|buy|sell|కొను|అమ్ము/.test(q))return reply('Read-only. No orders are placed.')
 if(/watchlist|watch list|వాచ్/.test(q))return reply(universe.filter(r=>watch.includes(r.s)).map(r=>r.s+' · '+fmt(r.price)+' · '+stamp(r)).join('\n')||'No saved stocks. Select ☆ in All.')
 if(/exits?|ఎగ్జిట్/.test(q))return reply(events.slice(0,15).map(e=>e.day+' · '+e.s+' · '+e.reason+' ₹'+fmt(e.price)).join('\n')||'No recent model exits.')
 if(/signals?|setups?|సిగ్నల్|సెటప్/.test(q))return reply(rows.map(r=>r.s+' · '+r.signal+' · '+(r.entry?'Entry ₹'+fmt(r.entry)+' · Target ₹'+fmt(r.target)+' · SL ₹'+fmt(r.stop):'Awaiting open')).join('\n')||(scanReady?'No active setups. Use Analyse selected for the daily checks.':'Waiting for completed history.'))
 const words=q.toUpperCase().split(/[\s,?!]+/)
 const r=universe.find(x=>words.includes(x.s))||(/selected|ఈ స్టాక్|^analysis$|^analyse$/.test(q)&&universe.find(x=>x.s===chosen))
 if(!r)return reply('Choose a loaded ticker.\n'+commandHelp())
 if(/chart|చార్ట్/.test(q)){
  const unit=q.match(/\b(1|3|5|10|15|30|60)\s*(?:min|m)\b/)
  const tf=unit?.[1]||(/weekly|1w/.test(q)?'W':/monthly/.test(q)?'M':/1h/.test(q)?'60':'D')
  $('tf').value=tf;resetView();choose(r.s);$('agent').close();return
 }
 reply('Checking completed candles…')
 try{
  const data=await api('/api/analysis?symbol='+encodeURIComponent(r.s))
  if(data.error)return reply(data.error)
  const plan=rows.find(x=>x.s===r.s)
  reply([r.s+' · '+stamp(r)+' · '+fmt(r.price),data.day+' close ₹'+fmt(data.price)+' · EMA20 ₹'+fmt(data.ema),
    ...data.checks.map(([label,ok])=>(ok?'✓ ':'× ')+label),
    plan?'Active signal '+plan.signal+(plan.entry?' · Entry ₹'+fmt(plan.entry)+' · SL ₹'+fmt(plan.stop)+' · Target ₹'+fmt(plan.target):' · Awaiting open'):'No active plan. The scanner also checks for missing dates and price gaps.'
  ].join('\n'))
 }catch{reply('Update the runner or check the connection.')}
}
$('agentBtn').onclick=()=>{$('agent').showModal();answer('daily summary');$('command').focus()}
$('hideAgent').onclick=()=>$('agent').close()
$('ask').onsubmit=e=>{e.preventDefault();answer($('command').value)}
for(const btn of $('quick').children)btn.onclick=()=>answer(btn.textContent)

let installedVersion='', update=null, reviewing=false, sending=false
function displayOffer(next){
 if(next?.id!==update?.id){reviewing=false;sending=false}
 update=next
 $('review').hidden=!next||!next.later
 $('upgrade').hidden=!next||(next.later&&!reviewing)
 if(!next)return
 if(!sending)text('offer','SwingLens '+next.version+' is available. Prices may pause briefly while the dashboard reconnects.')
 $('approve').disabled=$('later').disabled=sending
}
$('review').onclick=()=>{$('menu').open=false;reviewing=true;displayOffer(update)}
async function decide(accept){
 if(!update||sending)return
 const pending=update
 sending=true;displayOffer(update)
 try{
  const result=await api('/api/control/update','POST',{id:pending.id,version:pending.version,accept})
  if(update?.id!==pending.id)return
  if(result.busy)throw Error()
  reviewing=false
  if(!accept){sending=false;displayOffer({...pending,later:true})}
  else text('offer','Preparing the verified update…')
 }catch{
  sending=false;$('approve').disabled=$('later').disabled=false
  text('offer','Finish any pending FYERS login and retry the update.')
 }
}
$('approve').onclick=()=>decide(true)
$('later').onclick=()=>decide(false)
function feedLabel(d){
 const raw=d.status||''
 if(d.error||!d.lens||!raw.startsWith('FYERS'))return raw
 const clock=new Date((d.now+19800)*1000),mins=clock.getUTCHours()*60+clock.getUTCMinutes()
 const session=clock.getUTCDay()%6!==0&&mins>=555&&mins<930
 if(d.lens.coverage.some(q=>q.live))return raw
 const legacy=raw==='FYERS reconnecting; awaiting fresh trades'
 if(!session&&(legacy||raw.includes('socket open')||raw.includes('receiving ticks')))
  return 'Outside regular hours · No fresh ticks'
 if(legacy||raw.includes('receiving ticks'))return 'FYERS · No recent trades'
 return raw
}
function display(d){
 if(installedVersion && installedVersion!==d.version && !book?.writing && !book?.failed && !$('setup').open){
  installedVersion=d.version
  try{if(!hosted||local?.getItem('swinglens-browser-pair-v1')){location.reload();return}}catch{}
 }
 installedVersion=d.version
 $('mobile').hidden=typeof d.fyersNotify!=='boolean'
 text('mobile',d.fyersNotify?'FYERS alerts · On':'FYERS alerts')
 latestReport=d
 $('tracking').hidden=!d.lens||!Array.isArray(d.lens.watch)
 displayOffer(d.updateOffer)
 connected=true;$('connect').hidden=false;text('runner','Runner paired ▾');$('stop').disabled=false
 text('feed','');text('updated','')
 text('build','v'+d.version+(d.build?' · Built '+new Date(d.build*1000).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' IST':''))
 const l=d.lens
 if(d.strategy!=='ema20-small-v1'||(l&&!l.charts)){
  connected=false;$('connect').hidden=$('tracking').hidden=true
  text('runner','Runner v'+d.version+' ▾');text('state','Older version connected')
  return message('Waiting for the current runner','This tab will reconnect automatically after installation.')
 }
 if(!l){
  if(/Verifying|Retrying/.test(d.status)){
   status('Reconnecting…');text('state',d.status)
   return message('Restoring FYERS',d.status)
  }
  status('Connect FYERS');text('state',d.status)
  return message('Connect your FYERS account','The runner is ready. Use your saved connection or sign in on a separate tab. Your dashboard stays open.','login')
 }
 const error=d.error||l.error||l.watchError
 rows=l.rows;scanReady=l.ready;track(l,d.now)
 status(error?'Check FYERS':l.limit>100?'FYERS · Prime mode':'FYERS · Standard',!error)
 text('state',error||l.status+' · '+l.done+' / '+(l.total||400)+' histories')
 text('feed',[feedLabel(d),l.quoteError,l.logError].filter(Boolean).join(' · '))
 text('updated',(l.historySource?l.historySource+' · ':'')+(l.asof?'Daily close '+l.asof+' · ':'')+'Scan '+(l.checked?time(l.checked):'pending')+' IST')
 $('workspace').hidden=false;$('empty').hidden=true
 if(!manual||(!universe.some(x=>x.s===chosen)&&!directory.has(chosen))){
  if(!chosen){try{const old=local?.getItem('desk-symbol');if(universe.some(q=>q.s===old)){chosen=old;manual=true}}catch{}}
  const first=(manual&&universe.find(x=>x.s===chosen))||universe.find(r=>r.s===watch[0]&&tab==='saved')||universe.find(r=>r.s===rows[0]?.s&&tab==='matches')||universe.find(r=>r.s===chosen&&r.history)||universe.find(r=>r.history)||universe[0]
  if(first&&first.s!==chosen){chosen=first.s;chartData=[];fetched=0}renderCoverage()
 }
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
 for(const r of universe)apply(r)
 if(changes.has(chosen))paint()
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
    else{display(frame);text('transport','Browser ↔ Runner connected')}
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
  const d=await api('/api/runner?desk=1')
  if(version===epoch){display(d);text('transport','1s refresh · Retrying stream')}
 }catch(e){if(version===epoch)offline(e.status===403?'Needs valid pairing':'Runner unavailable')}
 setTimeout(poll,1000)
}
async function loadChart(s){
 const tf=$('tf').value
 if(!s||loading||Date.now()-fetched<(chartError?30000:intraday()?60000:chartData.length?10000:2000))return
 loading=true
 const version=epoch
 try{
  const data=await api('/api/chart?symbol='+encodeURIComponent(s)+'&interval='+tf)
  if(chosen===s&&version===epoch&&tf===$('tf').value){
   if(data.bars.length||!chartData.length)chartData=data.bars
   chartError=data.error||'';fetched=Date.now()
  }
 }catch{if(chosen===s&&version===epoch&&tf===$('tf').value){fetched=Date.now();chartError='History request failed'}}
 finally{loading=false}
 if(connected&&!$('tracking').hidden)paint()
}
function paint(){
 const quote=universe.find(x=>x.s===chosen)||directory.get(chosen),plan=rows.find(x=>x.s===chosen)
 if(!quote){
  current=null;text('symbol','Market watch');text('info','');text('levels','');text('why','');$('symbol').className=''
  text('loading','Loading index members…');$('loading').hidden=false;draw();return
 }
 loadChart(chosen);syncDrawings()
 current={...plan,...quote,bars:chartData.length?chartData:$('tf').value==='D'&&plan?plan.bars:[]}
 const r=current
 const lastBar=r.bars.at(-1)
 text('symbol',r.s+'   '+(r.price==null?(r.cap==='NSE'&&lastBar?'Bar ₹'+fmt(lastBar[4]):'—'):'₹'+fmt(r.price)+'   '+change(r)))
 const external=r.cap==='NSE'
 const label=directory.get(r.s)?.name
 text('info',(label&&label!==r.s?label+' · ':'')+(external?'NSE EQ':r.cap+' cap')+' · '+stamp(r)+(selectedExit?.s===r.s?' · Reviewing '+selectedExit.signal:plan?' · Signal '+r.signal:''))
 $('symbol').className=change(r).startsWith('+')?'green':change(r).startsWith('-')?'red':''
 $('star').textContent=watch.includes(r.s)?'★':'☆'
 $('star').className=watch.includes(r.s)?'gold':''
 if($('help').open&&lastQuality!==latestReport){lastQuality=latestReport;showQuality()}
 text('why',external?'Outside the two strategy indices. Chart and watchlist only.':plan?`${r.s} · ${r.industry} · Close ₹${fmt(r.close)} below EMA20 ₹${fmt(r.ema)} · Prior rally +${fmt(r.rally)}% · Five-day range ${fmt(r.spread)}% · Peers +${fmt(r.peer)}% · ${fmt(r.breadth)}% advanced`:r.s+' · '+(scanReady?'No active plan':'Checking daily history'))
 const past=selectedExit?.s===r.s?selectedExit:null
 const v=tradeLevels(r,plan,past)
 if(past?.pattern)text('levels','Pattern only · '+past.signal+' · No verified entry')
 else if(v){
  const state=past?'Replay · '+past.opened+' → '+past.day+' · '+past.reason+' ₹'+fmt(past.price):v.estimate?
   (plan?'Confirmed · Next open':'Preview · Unconfirmed'):'Open · '+r.opened+' · '+r.age+'/30'
  const fields=[state,(v.estimate?'Ref':'Entry')+' ₹'+fmt(v.ref),(v.estimate?'Est target':'Target')+' ₹'+fmt(v.target),
    (v.estimate?'Est SL':'SL')+' ₹'+fmt(v.stop)]
  if(plan?.entry&&!past&&!r.live&&r.price)fields.push((r.source==='Daily bar'?'Bar ':'Quote ')+change({price:r.price,prev:plan.entry}))
  if(v.move!=='—')fields.push((past?'Exit ':'Live ')+v.move)
  $('levels').replaceChildren(...fields.map((value,i)=>{
   const a=document.createElement('span')
   a.className=['stage','','green','red',value.includes('-')?'red':'green'][i]
   a.textContent=value;return a
  }))
 }else text('levels',external?(watch.includes(r.s)?'Watch only · Outside EMA20 universe':'☆ Add to watchlist to request live ticks'):scanReady?'No active signal':'Checking history…')
 $('loading').hidden=!!r.bars.length
 if(!r.bars.length)text('loading',chartError||(!fetched||loading?'Loading candles…':'History unavailable · Retrying'))
 draw()
}
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
let selectedExit=null,chartError='',geometry,drag=null,draft=null,mouseY=0,book=null
const intraday=()=>/^\d+$/.test($('tf').value)
function resetView(){
 chartData=[];fetched=offset=0;scale=1;hover=-1;drag=draft=null;chartError=''
}
function saveState(msg,bad=false){
 text('savedState',msg);$('savedState').classList.toggle('red',bad)
}
async function syncDrawings(){
 const key='/api/drawings?symbol='+encodeURIComponent(chosen)+'&interval='+$('tf').value
 if(book?.key!==key){
  drag=draft=null
  book={key,items:[],undo:[],redo:[],version:null,checked:0}
  saveState('Opening drawings…')
 }
 const b=book
 if(b.busy||b.failed||Date.now()-b.checked<5000)return
 b.busy=true;b.checked=Date.now()
 try{
  const data=await api(key)
  if(book!==b)return
  if(data.version!==b.version){
   b.items=data.items;b.version=data.version;b.undo=[];b.redo=[];draft=drag=null;draw()
  }
  saveState(b.items.length?'Saved on runner':'')
 }catch{if(b===book)saveState('Drawings offline · Retrying',true)}
 finally{b.busy=false}
}
async function persist(b){
 if(b.busy||b.version===null)return
 b.busy=true;b.writing=true;b.failed=false;saveState('Saving…')
 try{
  const data=await api(b.key,'POST',{version:b.version,items:b.items})
  b.version=data.version
  if(book===b)saveState('Saved on runner')
 }catch(e){
  b.failed=true
  if(book===b)saveState(e.status===409?'Changed in another browser · Click to reload':'Unsaved · Click to retry',true)
  b.conflict=e.status===409
 }finally{b.busy=false;b.writing=false}
}
$('savedState').onclick=()=>{
 if(!book?.failed)return
 if(book.conflict){if(confirm('Discard unsaved edits and load the other browser’s changes?')){book=null;syncDrawings()}}
 else persist(book)
}
function edit(items,action='new'){
 const b=book
 if(!b||b.busy||b.version===null||b.failed)return
 if(action==='undo')b.redo.push(b.items)
 else{b.undo.push(b.items);if(action==='new')b.redo=[]}
 if(b.undo.length>50)b.undo.shift()
 b.items=items;draw();persist(b)
}
$('undo').onclick=()=>{if(book?.undo.length&&!book.busy&&!book.failed)edit(book.undo.pop(),'undo')}
$('redo').onclick=()=>{if(book?.redo.length&&!book.busy&&!book.failed)edit(book.redo.pop(),'redo')}
$('clear').onclick=()=>{if(book?.items.length&&confirm('Clear all drawings on this symbol and timeframe?'))edit([])}
$('tf').onchange=()=>{selectedExit=null;focusDay='';resetView();paint()}
for(const id of ['kind','ema','vol','marks'])$(id).onchange=draw
function liveBar(r){
 const bars=r.bars
 if(!r.live||!bars.length)return
 const date=new Date((r.tick+19800)*1000).toISOString(),day=date.slice(0,10)
 let key=day
 if(intraday()){
  const mins=Number(date.slice(11,13))*60+Number(date.slice(14,16))
  if(mins<555||mins>=930)return
  const start=mins-(mins-555)%Number($('tf').value)
  key+=' '+String(Math.floor(start/60)).padStart(2,'0')+':'+String(start%60).padStart(2,'0')
 }
 const last=bars.at(-1)
 if(['W','M'].includes($('tf').value)){
  const monday=d=>{const a=new Date(d);return a.setUTCDate(a.getUTCDate()-(a.getUTCDay()+6)%7)}
  if($('tf').value==='M'?day.slice(0,7)===last[0].slice(0,7):monday(day)===monday(last[0]))key=last[0]
 }
 if(key<last[0])return
 const p=r.price
 if(key===last[0]){
  last[6]+=(p-last[4])*2/21;last[4]=p;last[2]=Math.max(last[2],p);last[3]=Math.min(last[3],p)
 }else{
  bars.push([key,p,p,p,p,0,last[6]+(p-last[6])*2/21,true])
  if(offset)offset++
 }
}
function draw(){
 const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio||1
 geometry=null
 if(w<110||h<95)return
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h)
 if(!current?.bars.length){text('ohlc','');return}
 const r=current,all=r.bars
 liveBar(r)
 const n=Math.min(width,all.length)
 if(focusDay&&$('tf').value==='D'&&chartData.length){
  const at=all.findIndex(b=>b[0]===focusDay)
  if(at>=0)offset=all.length-at-Math.floor(n*.68)
  else text('notice','Entry candle is outside the available history.')
  focusDay=''
 }
 offset=Math.max(0,Math.min(all.length-n,Math.round(offset)))
 const first=all.length-n-offset,a=all.slice(first,first+n)
 const end=w-76,bottom=h-22,base=bottom*($('vol').checked?.81:1)
 const step=(end-12)/n,x=i=>6+(i+.5)*step
 const ex=selectedExit?.s===r.s?selectedExit:null
 const v=ex?.pattern?null:tradeLevels(r,r.signal?r:null,ex)
 const levels=$('marks').checked&&v?[[v.estimate?'Ref':'Entry',v.ref,'#245cb0'],[v.estimate?'Est Tgt':'Target',v.target,'#008465'],[v.estimate?'Est SL':'SL',v.stop,'#ca3a45']]:[]
 if(ex&&levels.length)levels.push(['Exit',ex.price,'#7848b7'])
 const vals=a.flatMap(b=>[b[2],b[3]])
 if($('ema').checked)vals.push(...a.map(b=>b[6]))
 if(scale===1&&(offset===0||ex||a.some(b=>b[0]===r.opened)))vals.push(...levels.map(l=>l[1]))
 const high=Math.max(...vals),low=Math.min(...vals),mid=(high+low)/2,span=Math.max(high-low,mid*.005,.01)*1.16*scale
 const y=v=>base*(.5-(v-mid)/span),price=py=>mid+(.5-py/base)*span
 const index=px=>Math.max(0,Math.min(n-1,Math.floor((px-6)/step)))
 geometry={price,index,step,a,end}
 ctx.font='11px "Segoe UI",sans-serif';ctx.lineWidth=1
 function line(x1,y1,x2,y2,c,dash=[]){
  ctx.beginPath();ctx.strokeStyle=c;ctx.setLineDash(dash);ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([])
 }
 function label(s,px,py,c){
  const len=ctx.measureText(s).width+10
  px=Math.max(0,Math.min(w-len,px));py=Math.max(9,Math.min(h-9,py))
  ctx.fillStyle=c;ctx.fillRect(px,py-8,len,16);ctx.fillStyle='white';ctx.fillText(s,px+5,py+4)
 }
 const maxVol=Math.max(1,...a.map(b=>b[5]))
 for(let i=0;i<6;i++){
  const gy=10+i*(base-20)/5
  line(0,gy,end,gy,'#edf0f4');ctx.fillStyle='#77808f';ctx.fillText(fmt(price(gy)),end+6,gy+4)
 }
 ctx.save();ctx.beginPath();ctx.rect(0,0,end,bottom);ctx.clip()
 a.forEach(([t,o,hi,lo,c,v,ema],i)=>{
  const px=x(i),color=c>=o?'#06997b':'#e15251',size=Math.max(1,step*.64)
  if(i%Math.ceil(95/step)===0)line(px,0,px,bottom,'#f2f4f7')
  if($('vol').checked){
   const vh=(bottom-base-6)*v/maxVol
   ctx.fillStyle=color+'55';ctx.fillRect(px-size/2,bottom-vh,size,vh)
  }
  if($('kind').value==='Line'){
   if(i)line(x(i-1),y(a[i-1][4]),px,y(c),'#1d67c3')
  }else{
   line(px,y(hi),px,y(lo),color)
   if($('kind').value==='OHLC'){line(px-size/2,y(o),px,y(o),color);line(px,y(c),px+size/2,y(c),color)}
   else{ctx.fillStyle=color;ctx.fillRect(px-size/2,y(Math.max(o,c)),size,Math.max(1,Math.abs(y(o)-y(c))))}
  }
  if(i&&$('ema').checked)line(x(i-1),y(a[i-1][6]),px,y(ema),'#476de2')
 })
 const pos=new Map(all.map((b,i)=>[b[0],i-first]))
 for(const item of [...(book?.items||[]),draft].filter(Boolean)){
  const pts=item.points.map(([t,v])=>[x(pos.get(t)),y(v)])
  if(pts.some(p=>!Number.isFinite(p[0])))continue
  const [u,v]=pts[0],[j,k]=pts.at(-1),c=item.color
  switch(item.type){
   case 'line':line(u,v,j,k,c);break
   case 'ray':{const dx=j>=u?end:0;line(u,v,dx,v+(dx-u)*(k-v)/(j-u||1),c);break}
   case 'level':line(0,v,end,v,c);label(fmt(price(v)),5,v,c);break
   case 'date':line(u,0,u,bottom,c);break
   case 'box':ctx.strokeStyle=c;ctx.strokeRect(u,v,j-u,k-v);ctx.fillStyle=c+'18';ctx.fillRect(u,v,j-u,k-v);break
   case 'fib':for(const f of [0,.236,.382,.5,.618,.786,1]){
    const z=k+(v-k)*f;line(u,z,j,z,c,[4,3]);ctx.fillStyle=c;ctx.fillText(f+'  '+fmt(price(z)),Math.min(u,j),z-3)
   }break
   case 'pen':pts.slice(1).forEach(([px,py],i)=>line(...pts[i],px,py,c));break
   case 'measure':line(u,v,j,k,c);label(((price(k)/price(v)-1)*100).toFixed(2)+'% · '+Math.round(Math.abs(j-u)/step)+' bars',j,k,c);break
   case 'note':label(item.text||'Text',u,v,c);break
  }
 }
 ctx.restore()
 a.forEach(([t],i)=>{
  if(i%Math.ceil(95/step)===0){ctx.fillStyle='#758093';ctx.fillText(t.length>10?t.slice(5):t.slice(2),Math.max(2,x(i)-18),h-6)}
 })
 if($('marks').checked&&$('tf').value==='D'){
  const trade=ex||r
  for(const [day,caption,color] of [[trade.signal,trade.pattern?'Pattern':'Signal','#7860b6'],[trade.opened,'Entry','#245cb0'],[ex?.day,'Exit','#7848b7']]){
   const j=a.findIndex(b=>b[0]===day)
   if(j<0)continue
   const py=caption==='Entry'?base-13:caption==='Exit'?35:12
   line(x(j),0,x(j),base,color,[2,5])
   label(caption+' '+day.slice(5),x(j)-33,py,color)
  }
 }
 const used=[]
 for(const [title,value,color] of levels){
  const py=y(value)
  if(py<0||py>base)continue
  line(0,py,end,py,color,[5,4])
  let tag=py
  while(used.some(k=>Math.abs(k-tag)<17))tag+=17
  if(tag>base){tag=py;while(used.some(k=>Math.abs(k-tag)<17))tag-=17}
  used.push(tag);label(title+' '+fmt(value),end-100,tag,color)
  if(title==='Entry'||title==='Exit'){
   const day=title==='Exit'?ex.day:ex?.opened||r.opened
   const i=a.findIndex(b=>b[0].slice(0,10)===day)
   if(i>=0&&(title!=='Exit'||a[i][0].length===10)){ctx.beginPath();ctx.fillStyle=color;ctx.arc(x(i),py,4,0,Math.PI*2);ctx.fill()}
  }
 }
 const last=a.at(-1),py=y(last[4]),lc=last[4]>=last[1]?'#058369':'#ce4753'
 if(py>=0&&py<base){line(0,py,end,py,lc,[2,4]);label(fmt(last[4]),end,py,lc)}
 const i=hover<0?n-1:index(hover),b=a[i]
 if(hover>=0){
  line(x(i),0,x(i),bottom,'#8192a8',[3,3]);label(b[0],x(i)-36,h-10,'#44536b')
  if(mouseY<base){line(0,mouseY,end,mouseY,'#8192a8',[3,3]);label(fmt(price(mouseY)),end,mouseY,'#44536b')}
 }
 text('ohlc',b[0]+'   O '+fmt(b[1])+'   H '+fmt(b[2])+'   L '+fmt(b[3])+'   C '+fmt(b[4])+($('vol').checked?'   Vol '+b[5].toLocaleString('en-IN'):'')+($('ema').checked?'   EMA20 '+fmt(b[6]):'')+(b[7]?' · Partial':''))
}
function point(e){
 return [geometry.a[geometry.index(e.offsetX)][0],geometry.price(e.offsetY)]
}
canvas.onpointerdown=e=>{
 if(!geometry)return
 const type=$('tool').value
 canvas.setPointerCapture(e.pointerId)
 if(e.offsetX>=geometry.end||type==='pan'){
  drag={x:e.offsetX,y:e.offsetY,offset,scale,axis:e.offsetX>=geometry.end};return
 }
 if(book?.version==null||book.busy||book.failed)return
 draft={type,color:$('ink').value,points:[point(e)]}
 if(type==='note'){
  const note=prompt('Chart note')
  if(!note){draft=null;return}
  draft.text=note.slice(0,90)
 }
 draw()
}
canvas.onpointermove=e=>{
 if(!geometry)return
 hover=e.offsetX;mouseY=e.offsetY
 canvas.style.cursor=hover>=geometry.end?'ns-resize':drag?'grabbing':'crosshair'
 if(drag){
  if(drag.axis)scale=Math.min(10,Math.max(.1,drag.scale*Math.exp((mouseY-drag.y)/130)))
  else offset=drag.offset+(hover-drag.x)/geometry.step
 }
 if(draft){
  if(draft.type==='pen'){if(draft.points.length<1499)draft.points.push(point(e))}
  else draft.points[1]=point(e)
 }
 draw()
}
canvas.onpointerup=e=>{
 drag=null
 if(draft&&geometry){
  const item=draft;draft=null
  if(item.type!=='pen')item.points[1]=point(e)
  edit([...book.items,item]);$('tool').value='pan'
 }
 draw()
}
canvas.onpointercancel=()=>{drag=draft=null;draw()}
canvas.onpointerleave=()=>{hover=-1;draw()}
function zoom(factor){
 width=Math.min(500,Math.max(8,Math.round(width*factor)));draw()
}
canvas.onwheel=e=>{
 if(!geometry)return
 e.preventDefault()
 if(e.offsetX>=geometry.end){scale=Math.max(.1,Math.min(10,scale*Math.exp(Math.sign(e.deltaY)*.1)));draw()}
 else zoom(e.deltaY>0?1.18:.84)
}
canvas.ondblclick=()=>{$('latest').click()}
$('minus').onclick=()=>zoom(1.25)
$('plus').onclick=()=>zoom(.8)
window.addEventListener('beforeunload',e=>{
 if(book?.failed||book?.writing){e.preventDefault();e.returnValue=''}
})
new ResizeObserver(draw).observe($('plot'))
poll()
