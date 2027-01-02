'use strict'
// Internal bar and drawing keys remain ISO. Only display strings change.
function displayDate(t){
 return typeof t==='string'?t.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,'$3-$2-$1'):t
}
function chartTime(t){return displayDate(t)+(t?.length>10?' IST':'')}
const $=id=>document.getElementById(id),text=(id,t)=>$(id).textContent=displayDate(t)
const hosted=location.origin==='https://swinglens-two.vercel.app'
const base=hosted?'http://127.0.0.1:8765':''
const rupees=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const istClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',second:'2-digit'})
const fmt=x=>x==null?'—':rupees.format(x)
const time=t=>istClock.format(t*1000)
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
const runnerMenu=$('menu')
document.addEventListener('pointerdown',e=>{if(runnerMenu.open&&!runnerMenu.contains(e.target))runnerMenu.open=false},true)
document.addEventListener('click',e=>{
 if(runnerMenu.open&&!runnerMenu.querySelector('summary').contains(e.target))runnerMenu.open=false
},true)
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&runnerMenu.open){runnerMenu.open=false;$('runner').focus()}
})
document.addEventListener('focusin',e=>{if(!runnerMenu.contains(e.target))runnerMenu.open=false})
window.addEventListener('blur',()=>{runnerMenu.open=false})
let published=runnerMenu.dataset.published||''
function compareVersion(a,b){
 const parse=s=>s.split('.').map(Number)
 const left=parse(a),right=parse(b)
 for(let i=0;i<3;i++)if(left[i]!==right[i])return left[i]-right[i]
 return 0
}
// The hosted version is informational. Only the installed launcher may
// select a worker and verify its release before execution.
const optKey='swinglens-auto-next'
let staged=false, savingPolicy=false, attempted='', retryPolicy=0
try{staged=Number(session?.getItem(optKey))>Date.now()}catch{}
function automatic(){
 return typeof latestReport?.autoUpdates==='boolean'?latestReport.autoUpdates:staged
}
async function setAutomatic(value){
 if(savingPolicy||!connected)return
 savingPolicy=true
 try{
  if(typeof latestReport?.autoUpdates==='boolean'){
   const result=await api('/api/control/automatic','POST',{enabled:value})
   if(result.enabled!==value)throw Error()
   if(latestReport)latestReport.autoUpdates=value
   staged=false
  }else staged=value
  try{if(staged)session?.setItem(optKey,String(Date.now()+3600000));else session?.removeItem(optKey)}catch{}
  text('versionNote',staged?'Auto-updates requested · Keep this tab open for the first update':value?'Auto-updates on · This PC':'Ask before updating')
 }catch{retryPolicy=Date.now()+60000;text('versionNote','Could not save auto-updates. Check pairing and retry.')}
 finally{savingPolicy=false;versions()}
}
$('automatic').onclick=()=>setAutomatic(!automatic())
let installedVersion='', update=null, sending=null, updateError=''
function targetVersion(){
 if(!connected||!installedVersion)return ''
 return [published,update?.version].filter(v=>v&&compareVersion(v,installedVersion)>0).sort(compareVersion).at(-1)||''
}
function updateBlocked(){
 return latestReport?.maintenanceBusy||book?.writing||book?.failed||draft||editing||selection?.copy||saving||$('setup').open
}
function renderUpdate(){
 const target=targetVersion(), waiting=sending?.phase==='waiting'
 const offered=!!target&&target===update?.version
 const guarded=!!(latestReport?.marketGuard&&target)
 const legacy=guarded&&!latestReport.manualMarketUpdate
 const automaticInstall=!guarded&&offered&&latestReport?.autoUpdates&&!update.later
 const recovery=target&&updateError&&!sending
 $('marketInstaller').hidden=(!legacy&&!recovery)||!!sending
 if(legacy||recovery)$('marketInstaller').href='https://github.com/skmastan9999-3245/SwingLens/releases/tag/hybrid-v'+target
 text('approve',guarded?'Update now':recovery?'Retry':'Update')
 const applying=sending&&['posting','installing'].includes(sending.phase)
 $('upgrade').hidden=!sending&&!updateError&&(!target||offered&&update.later)
 $('checkRelease').disabled=!connected||!!sending||!!automaticInstall
 text('checkRelease',legacy?'After 15:50 IST':sending?'Updating…':automaticInstall?'Auto-updating…':target?'Update':connected?'Check for updates':'Update')
 $('approve').hidden=!target||!!sending||!!automaticInstall
 $('later').hidden=sending?!waiting:(!offered||!!automaticInstall||!!update.later)
 text('later',waiting?'Cancel':'Later')
 $('automatic').disabled=!connected||savingPolicy||!!sending
 $('stop').disabled=!connected||!!applying
 if(legacy&&!sending){
  $('checkRelease').disabled=true;$('approve').hidden=true
  text('offer','Runner '+target+' · Stop the old runner and install manually now, or update here after 15:50 IST.')
 }else if(applying)text('offer','Updating to '+sending.version+' · Verifying and reconnecting in this tab…')
 else if(waiting){
  const elapsed=Math.max(0,Math.floor((Date.now()-sending.started)/1000))
  const stage=sending.checks>1?'Rechecking':'Checking'
  const detail=sending.checks?stage+' release '+sending.version+' · '+elapsed+'s / 90s':
    'Waiting for launcher '+sending.version+' · '+elapsed+'s'
  text('offer',updateBlocked()?'Update queued · Finish FYERS setup or save your drawing.':
   offered?'Update ready · Retrying when runner is free':detail+' · Keep this tab open')
 }
 else if(sending)text('offer','Postponing update…')
 else if(updateError)text('offer',updateError)
 else if(guarded)text('offer','Runner '+target+' · Update now pauses prices and alerts during restart. Automatic updates wait until 15:50 IST.')
 else if(automaticInstall)text('offer',(latestReport.maintenanceBusy?'Waiting for FYERS · ':'Preparing automatic update · ')+target)
 else if(target)text('offer','Runner '+target+' available · Prices may pause briefly while this tab reconnects.')
}
// One click approves only this version on this paired runner. Do not persist
// the request or accept a different offer while waiting for a launcher check.
async function askLauncher(job){
 // A pending flag also occurs before the first status file exists. Touching
 // the launcher's check flag is idempotent and respects its 30s cooldown.
 job.checks++
 job.lastCheck=Date.now()
 try{
  await api('/api/control/check','POST',{})
 }catch{
  if(sending!==job||job.phase!=='waiting'||update?.version===job.version)return
  sending=null
  updateError='Could not contact the launcher. Check Runner pairing and retry.'
  renderUpdate()
 }
}
function advanceUpdate(){
 const job=sending
 if(!job)return
 if(job.from!==installedVersion||job.key!==pair.get()){
  sending=null;return
 }
 if(Date.now()>=job.until){
  sending=null;updateError='Update timed out. Check your runner and retry.';return
 }
 if(job.phase!=='waiting'||!connected)return
 if(latestReport?.marketGuard&&!job.marketRestart){
  sending=null;updateError='Market hours started. Confirm Update now to restart.';return
 }
 const currentTarget=targetVersion()
 if(currentTarget&&currentTarget!==job.version){
  sending=null;updateError='Available version changed. Review the latest version in Runner.';return
 }
 const check=latestReport?.releaseCheck

 const recent=check?.checked>job.previousCheck
 if(job.checks&&Date.now()-job.started>=90000){
  sending=null
  updateError=recent&&check.result==='failed'?'Launcher could not fetch releases. Retry or use Windows release.':
    recent?'Launcher has not offered '+job.version+'. Retry or use Windows release.':
    'Launcher did not respond. Restart SwingLens Hybrid from Start and retry.'
  return
 }
 if(update?.version===job.version){
  job.checks=0
  if(!updateBlocked()&&Date.now()>=job.retry)void submitUpdate(job,update,true)
  return
 }
 if(!check)return
 if(!job.checks||job.checks===1&&Date.now()-job.lastCheck>=35000)void askLauncher(job)

}
// Discovery must progress even if the dashboard stream is stalled. Older
// workers return their full report here. Only consume the update fields.
async function refreshUpdateStatus(){
 const job=sending
 if(!job||job.phase!=='waiting'||job.reading)return
 advanceUpdate();renderUpdate()
 if(sending!==job||job.phase!=='waiting'||!connected||update?.version===job.version)return
 job.reading=true
 try{
  const d=await api('/api/runner?desk=1&update=1')
  if(sending!==job||job.phase!=='waiting'||!connected||job.key!==pair.get())return
  if(d.version!==job.from){
   sending=null;updateError='Runner changed. Check the installed version.';renderUpdate();return
  }
  latestReport={...latestReport,releaseCheck:d.releaseCheck,marketGuard:d.marketGuard,
   maintenanceBusy:d.maintenanceBusy,manualMarketUpdate:d.manualMarketUpdate,updateOffer:d.updateOffer}
  update=d.updateOffer
  advanceUpdate();renderUpdate()
 }catch{
  // The regular stream may still deliver the offer before the deadline.
 }finally{job.reading=false}
}
setInterval(refreshUpdateStatus,3000)
async function submitUpdate(job,offer,accept){
 job.phase=accept?'posting':'later'
 job.until=Date.now()+10*60000
 renderUpdate()
 try{
  const result=await api('/api/control/update','POST',{id:offer.id,version:offer.version,accept,...(accept&&job.marketRestart?{marketRestart:true}:{})})
  if(sending!==job)return
  if(result.busy&&accept){
   job.phase='waiting';job.retry=Date.now()+3000;job.until=job.deadline
  }else if(!result.ok)throw Error()
  else if(accept)job.phase='installing'
  else{
   if(update?.id===offer.id)update={...offer,later:true}
   sending=null
  }
 }catch{
  if(sending!==job)return
  sending=null;updateError='Runner did not confirm the request. Check the connection and retry.'
 }
 renderUpdate()
}
async function requestUpdate(){
 runnerMenu.open=false
 if(!connected||sending)return
 updateError=''
 const version=targetVersion()
 if(version){
  const marketRestart=!!latestReport?.marketGuard
  if(marketRestart&&(!latestReport.manualMarketUpdate||!confirm('Update to '+version+' during market hours? Prices, scans and alerts may pause during restart. The dashboard will reconnect.')))return
  const deadline=Date.now()+(marketRestart?3:18)*60000
  sending={from:installedVersion,version,marketRestart,key:pair.get(),phase:'waiting',deadline,until:deadline,retry:0,started:Date.now(),checks:0,previousCheck:latestReport?.releaseCheck?.checked||0}
  advanceUpdate();renderUpdate()
  return
 }else{
  await checkVersion()
  if(!connected||sending||targetVersion())return
  text('versionNote',latestReport?.releaseCheck?'Checking for a verified update…':'Installed '+installedVersion+' · Launcher checks periodically')
 }
 if(latestReport?.releaseCheck){
  try{await api('/api/control/check','POST',{})}catch{
   text('versionNote','Check failed · Waiting for the next launcher check')
  }
 }
}
$('checkRelease').onclick=$('approve').onclick=requestUpdate
$('later').onclick=()=>{
 if(sending?.phase==='waiting'){sending=null;renderUpdate();return}
 if(!connected||!update||sending)return
 updateError=''
 sending={from:installedVersion,key:pair.get(),version:update.version}
 return submitUpdate(sending,update,false)
}
function versions(){
 advanceUpdate();renderUpdate()
 if(!hosted)return
 const check=latestReport?.releaseCheck
 const newest=targetVersion()||published||installedVersion
 const status=check?.pending?'Checking…':check?.result==='failed'?'Check failed':check?.checked?'Checked '+time(check.checked)+' IST':connected?'Launcher checks periodically':''
 text('releaseStatus',[connected?'Installed '+installedVersion:'Runner offline',newest?'Latest known '+newest:'',status].filter(Boolean).join(' · '))
 text('automatic','Auto-updates · '+(automatic()?'On':'Off'))
 $('automatic').setAttribute('aria-pressed',String(!!automatic()))
 if(!connected||sending)return
 if(staged&&typeof latestReport?.autoUpdates==='boolean'&&!savingPolicy&&Date.now()>retryPolicy){
  void setAutomatic(true)
 }else if(staged&&typeof latestReport?.autoUpdates!=='boolean'&&update&&!update.later&&
          !updateBlocked()&&attempted!==update.id&&targetVersion()===update.version){
  attempted=update.id
  void requestUpdate()
 }
}
async function checkVersion(){
 try{
  const res=await fetch('/runner-version.json',{cache:'no-store',signal:AbortSignal.timeout(5000)})
  const v=(await res.json()).version
  if(/^3[.]\d+[.]\d+$/.test(v)&&(!published||compareVersion(v,published)>=0))published=v
  versions()
 }catch{text('releaseStatus','Version check unavailable · Retry')}
}
if(hosted){
 setInterval(checkVersion,60000)
 runnerMenu.addEventListener('toggle',()=>{if(runnerMenu.open)checkVersion()})
}
let connected=false,rows=[],chosen='',width=65,hover=-1,previous='',current,epoch=0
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
 $('firstInstall').hidden=paired||!hosted||!!pair.get()||!!installedVersion
 try{if(local?.getItem('swinglens-browser-pair-v1'))$('firstInstall').hidden=true}catch{}
 $('retry').hidden=paired
 $('runnerStep').className=paired?'ready':'attention'
 $('brokerStep').className=paired?'attention':''
 text('runnerHint',paired?'Paired on this PC':hosted&&!pair.get()?'Pairing required':'Connection unavailable')
 text('brokerHint',login?'Ready to sign in':paired?'Checking session':'Waiting for runner')
 if(full)$('maximize').click()
 $('entryDialog').close();$('liveLog').close();$('liveNotice').hidden=true;selectedExit=null
 $('workspace').hidden=true;$('empty').hidden=false
 $('login').hidden=action!=='login'
 text('title',title);text('hint',hint);previous='';rows=[];current=null
 candleCache.clear();cancelChart();fetched=0;chartError=''
 universe=[];events=[];watch=[];chosen='';chartData=[];manual=false;renderCoverage();text('notice','');$('reports').close();$('help').close()
}
function offline(reason){
 dyDesk?.clear()
 $('mobile').hidden=true;$('compareDesk').close()
 pastKey='';pastTrades=[];pastBases=[];replayCache.clear();rawDesk=scanG=reviewG=null;nextG=0;latestReport=null;$('agent').close();$('liveLog').close();$('liveNotice').hidden=true;lastLog=''
 text('transport','')
 $('tracking').hidden=true
 if(reason.includes('valid pairing'))sending=null
 closeInk();connected=false;update=null;versions();$('connect').hidden=true;text('runner','Runner offline ▾');$('stop').disabled=true
 $('breakoutTab').hidden=true;text('state','Runner offline');text('feed','');text('updated','Daily signals · IST')
 if(sending){
  message('Updating SwingLens','Waiting for your runner to reconnect in this tab…')
  $('repair').hidden=$('launchRunner').hidden=$('retry').hidden=true
  return
 }
 const unpaired=hosted&&(!pair.get()||reason.includes('valid pairing'))
 message(unpaired?'Pair this browser':'Reconnect your runner',unpaired?
  'Open SwingLens Hybrid on this PC. The runner will pair this browser and return you to your dashboard.':
  'Start SwingLens Hybrid on this PC. We’ll reconnect automatically when the runner responds.')
}
async function api(path,method='GET',payload,streamSignal,requestSignal){
 const headers={}
 if(hosted){
  const k=pair.get();if(!k)throw Error('SwingLens will connect automatically when the Windows runner is ready.')
  headers['X-SwingLens-Bridge']=k
 }
 if(payload){
  headers['Content-Type']='application/json'
  if(!hosted)headers['X-SwingLens']='1'
 }
 const r=await fetch(base+path,{method,headers,keepalive:!requestSignal&&!streamSignal&&!!payload&&JSON.stringify(payload).length<16000,body:method==='GET'||method==='HEAD'?undefined:JSON.stringify(payload),cache:'no-store',credentials:'omit',redirect:'error',signal:requestSignal||streamSignal||AbortSignal.timeout(path==='/api/options'?45000:path==='/api/control/update'?180000:(path.startsWith('/api/chart')||path.startsWith('/api/geetha?')||path.startsWith('/api/breakout?'))?20000:4000)})
 if(!r.ok)throw Object.assign(Error('Waiting for a valid pairing from this PC.'),{status:r.status})
 return streamSignal?r.body:r.json()
}
$('forget').onclick=()=>{sending=null;updateError='';epoch++;stream?.abort();pair.forget();staged=false;try{session?.removeItem(optKey)}catch{};$('menu').open=false;$('setup').close();offline('This browser has been unpaired.')}
$('stop').onclick=async()=>{
 $('menu').open=false
 sending=null;updateError=''
 try{await api('/api/control/stop','POST');epoch++;stream?.abort();offline('Runner stopped.')}catch{ text('state','Could not stop the runner. Check the connection.') }
}
let universe=[],desktop=false,watch=[],saving=false

async function toggleWatch(symbol){
 if(saving)return
 saving=true;text('watchError','')
 try{
  const d=await api('/api/watch','POST',{symbol,add:!watch.includes(symbol)})
  watch=d.watch
  if(rawDesk?.lens)rawDesk.lens.watch=watch
  if(inWatch()&&watch.includes(symbol))$('find').value=''
  renderTabs();renderCoverage();paint()
 }catch{text('watchError','Could not save. Check connection and watchlist limit.')}
 finally{saving=false}
}
let tab='market',chartData=[],fetched=0,loading=false,offset=0,scale=1,scanReady=false,events=[],manual=false
// Last-known prices are labels only. Never pass them to liveBar or trade logic.
const shownPrice=r=>r.price??(r.source==='Stale'?r.lastPrice:null)
function shownMove(r){
 return change({price:shownPrice(r),prev:r.prev})
}
function change(r){
 if(!r?.prev||!r.price)return '—'
 const pct=100*(r.price/r.prev-1)
 return (pct>0?'+':'')+pct.toFixed(2)+'%'
}
function stamp(r){
 const date=r.tick?new Date((r.tick+19800)*1000).toISOString().slice(0,10):''
 const today=latestReport?.now?new Date((latestReport.now+19800)*1000).toISOString().slice(0,10):''
 const old=r.source==='Daily bar'&&r.history&&today&&r.history<today
 return displayDate((old?'Prior bar':r.source)+' '+(r.tick?(date!==today?date+' ':'')+time(r.tick):r.history||''))
}
function chartLink(symbol,tf,strategy,stage){
 return location.origin+location.pathname+'#chart='+encodeURIComponent(symbol)+'/'+tf+'/'+strategy+'/'+stage
}
function readChartLink(hash){
 const m=/^#chart=([A-Z0-9_.%-]+)\/(D|W|M|1|3|5|10|15|30|60)\/(ema|geetha|breakout)\/(market|saved|preview|matches|liveBreak|priceBreak|strengthTab|watchTab)$/.exec(hash)
 if(!m)return null
 const symbol=m[1].replaceAll('%26','&')
 if(!/^[A-Z0-9][A-Z0-9&_.-]{0,34}$/.test(symbol))return null
 if(m[3]!=='breakout'&&['liveBreak','priceBreak','strengthTab'].includes(m[4])||m[3]==='ema'&&m[4]==='watchTab')return null
 return {symbol,tf:m[2],strategy:m[3],stage:m[4]}
}
let chartLaunch=readChartLink(location.hash)
function openChartTab(symbol){
 if(!symbol)return
 const link=document.createElement('a')
 link.href=chartLink(symbol,$('tf').value,$('strategy').value,tab)
 link.target='_blank';link.rel='noopener noreferrer';link.click()
}
$('openChartTab').onclick=()=>openChartTab(chosen)
function choose(s,exit=null,approved=false){
 chartLaunch=null
 if(reviewG)resetView()
 selectG=false
 if(!approved&&book?.failed&&!confirm('This chart has unsaved drawings. Leave it anyway?'))return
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
function filterList(list,index,raw){
 const key=searchKey(raw)
 if(!key)return list
 return list.filter(r=>searchKey(r.s).includes(key)||(index.get(r.s)?.company||searchKey(r.name||'')).includes(key))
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
function syncDirectoryPrices(l){
 if(!directory.size||!l?.directoryTicks)return
 for(const r of directory.values()){
  r.price=null;r.live=false;r.stream=false;r.tick=null;r.source='Chart only'
 }
 for(const [s,tick,price] of l.directoryTicks){
  const r=directory.get(s)
  if(r)Object.assign(r,{stream:true,tick,price,live:!!tick,source:tick?'Live':'Waiting'})
 }
}
async function syncCatalog(l){
 if(!l.directoryDate||directoryDate===l.directoryDate||directoryBusy||Date.now()<retryCatalog)return
 directoryBusy=true
 try{
  const data=await api('/api/catalog')
  if(data.date&&latestReport?.lens?.directoryDate===data.date){
   directory=stockIndex(data.symbols);directoryDate=data.date;syncDirectoryPrices(rawDesk?.lens);searchCache=null;renderCoverage()
   if(chartLaunch&&connected&&rawDesk)display(rawDesk)
  }
 }catch{retryCatalog=Date.now()+15000}
 finally{directoryBusy=false}
}
function inWatch(){return tab===(geetha?'watchTab':'saved')}
function watchRows(){
 const byName=new Map(universe.map(q=>[q.s,q]))
 return watch.map(s=>byName.get(s)||directory.get(s)||{s,cap:'NSE',source:'Subscribing…'})
}
function inStrength(){return breakout&&tab==='strengthTab'}
function candidates(){
 const scores=scanG?.research?.stocks||{},mode=$('strengthFilter').value
 return universe.filter(r=>{
  if(!['Breakout Soon','Breakout','Retest'].includes(r.setup?.stage))return false
  const data=scores[r.s]
  if(mode==='all')return true
  if(mode==='unknown')return !data?.sector||data.financial?.score==null
  return data?.pass&&(mode!=='confirmed'||!!r.setup.signal)
 }).sort((a,b)=>Number(!!b.setup.signal)-Number(!!a.setup.signal)||(scores[b.s]?.sector?.move||0)-(scores[a.s]?.sector?.move||0))
}
function strengthPanel(s){
 const data=scanG?.research?.stocks?.[s],card=$('strengthCard')
 card.hidden=!breakout||!data||!!reviewG
 if(card.hidden)return
 const f=data.financial||{},sector=data.sector
 const num=(n,suffix='')=>Number.isFinite(n)?fmt(n)+suffix:'—'
 const pct=n=>num(n,'%')
 card.dataset.pass=String(!!data.pass)
 text('strengthTitle','Daily · '+s+' · '+(data.pass?'Matches':!sector||f.score==null?'Incomplete':'Below filter')+
   ' · Sales '+pct(f.salesYoY)+' · Profit '+pct(f.profitYoY)+' YoY · Sector '+pct(sector?.move))
 text('strengthDetail',[
  (f.quarter?f.basis+' · Quarter ended '+f.quarter+' · Filed '+f.filed:'NSE results unavailable')+' · Growth score '+(f.score==null?'—':f.score+'/100'),
  'Sales QoQ '+pct(f.salesQoQ)+' · Profit QoQ '+pct(f.profitQoQ)+' · EPS ₹ '+num(f.eps)+' · P/E (TTM) '+num(f.pe),
  'ROE '+pct(f.roe)+' · ROCE '+pct(f.roce)+' · Ratios require four quarters and applicable balance sheets.',
  sector?sector.group+' · '+sector.peers+' peers · 20 sessions '+pct(sector.move)+' vs universe '+pct(sector.market):(data.group||'Industry unavailable')+' · Insufficient peers',
  'Scan '+scanG.asof+' · Current shortlist only. — means unavailable.'
 ].join('\n'))
 const link=$('filingLink')
 link.hidden=!/^https:\/\/(?:nsearchives|archives)\.nseindia\.com\//.test(f.url||'')
 if(!link.hidden)link.href=f.url
}
$('strengthFilter').onchange=()=>{renderCoverage();renderTabs();if($('all').firstChild)choose($('all').firstChild.dataset.s)}
const quoteRows=new Map()
function sessionBreakouts(g,journal){
 const day=[g?.asof,journal?.liveDay].filter(Boolean).sort().at(-1)||''
 const result=new Map()
 for(const e of g?.closedCrossings||[])if(e.asof===day)result.set(e.s,e)
 // Exact observations supersede retrospective evidence on the same date.
 for(const e of journal?.liveEvents||[])if(e.asof===day)result.set(e.s,e)
 return {day,records:[...result.values()]}
}
function stageSetup(r,id=tab){
 return breakout&&id==='liveBreak'?(r.liveSetup|| (r.setup?.stage==='Live Breakout'?r.setup:null)):r.setup
}
function renderCoverage(){
 const term=$('find').value.trim(),cap=$('group').value
 const watching=inWatch()
 $('strengthControls').hidden=!inStrength()
 if(inStrength()){
  const r=scanG?.research
  const missing=Object.values(r?.stocks||{}).filter(v=>!v.sector||v.financial?.score==null).length
  text('strengthStatus',r?r.status+' · '+r.done+'/'+r.total+' · '+missing+' incomplete':scanG?.busy?'Waiting for daily scan':'Loading results · Requires updated runner')
 }
 $('watchInfo').hidden=!watching
 $('group').hidden=watching
 $('find').placeholder=watching?'Search all NSE stocks to add':'Search NSE symbol or company  /'
 const pinned=watching?watchRows():[]
 if(watching)text('watchCount',pinned.filter(r=>r.live).length+'/'+watch.length+' live · '+Math.min(400,rawDesk?.lens?.limit||100)+' max')
 const browsing=!breakout&&!inStrength()&&!watching&&geetha&&!term&&!scanReady&&!universe.some(q=>q.setup)&&universe.length>0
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
 }else if(inStrength()){
  list=candidates().filter(r=>!cap||r.cap===cap)
 }else if(watching){
  list=pinned
 }else if(browsing){
  list=universe.filter(q=>!cap||q.cap===cap)
  text('searchHint','Browse '+list.length+' tracked stocks · Stage results pending')
 }else if(geetha){
  list=universe.filter(q=>(!cap||q.cap===cap)&&stageSetup(q)?.stage===stages[tab])
  list.sort((a,b)=>Number(b.match)-Number(a.match)||Number(!!b.setup?.preferred)-Number(!!a.setup?.preferred)||(b.setup?.rs||0)-(a.setup?.rs||0))
 }else list=universe.filter(r=>(tab==='market'||(tab==='saved'?watch.includes(r.s):tab==='preview'?r.preview:r.match))&&(!cap||cap===r.cap))
 $('listTools').hidden=!!term
 const size=list.length,filter=$('listFind').value.trim()
 if(!term){
  list=filterList(list,directory,filter)
  const count=filter?list.length+' / '+size:size+' stocks'
  if($('listCount').textContent!==count)text('listCount',count)
 }
 $('searchHint').hidden=!term&&!browsing
 const root=$('all')
 quoteRows.clear()
 if(root.children.length!==list.length){
  root.replaceChildren(...list.map(()=>{
   const row=document.createElement('div')
   row.className='quote'
   row.innerHTML='<button class="pin"></button><button class="pick"><span><b></b><small></small></span><span class="move"></span><span class="price"></span></button>'
   return row
  }))
 }
 $('noStocks').hidden=!!list.length
 if(!list.length)text('noStocks',!term&&!filter&&breakout&&tab==='liveBreak'&&rawDesk?.lens?.breakoutLive?(scanG?.busy?'Checking session crossings…':'No qualifying crossings')+(latestReport?.lens?.breakoutSession?' · '+latestReport.lens.breakoutSession:' · Waiting for completed history')+(scanG?.missing?' · '+scanG.missing+' histories incomplete':''):term?(directory.size?'No active NSE match. Check the symbol or company name.':'No tracked match. NSE directory unavailable.'):filter?'No match in this list. Clear the filter or search all NSE stocks above.':inStrength()?(scanG?.research?.busy?'Checking filings…':'No matches. Choose All candidates to inspect coverage.'):watching?'Your watchlist is empty. Search by symbol or company and click ☆.':geetha?(scanReady?'No qualifying setups in this view':geethaMessage(scanG)):tab==='saved'?'Select ☆ in Tracked to save a stock.':tab==='preview'?'No live previews. Requires fresh trades and enough current peer prices.':tab==='matches'?(scanReady?'No active EMA20 setups':'Checking daily candles…'):'Waiting for index members')
 function renderRow(r,row){
  const pin=row.firstChild,pick=row.lastChild
  quoteRows.set(r.s,{r,row,renderRow})
  if(row.dataset.s!==r.s){
   row.dataset.s=r.s;pin.onclick=()=>toggleWatch(r.s);pick.onclick=e=>e?.ctrlKey||e?.metaKey?openChartTab(r.s):choose(r.s)
   pick.onmousedown=e=>{if(e.button===1)e.preventDefault()}
   pick.onauxclick=e=>{if(e.button===1){e.preventDefault();openChartTab(r.s)}}
   pin.setAttribute('aria-label','Watch '+r.s)
   pick.firstChild.firstChild.textContent=r.s
  }
  row.classList.toggle('selected',r.s===chosen)
  const saved=watch.includes(r.s)
  pin.textContent=saved?'★':'☆';pin.setAttribute('aria-pressed',String(saved))
  const note=pick.firstChild.lastChild,setup=stageSetup(r)
  const company=directory.get(r.s)?.name
  note.textContent=watching&&!term?(r.stream===false?'Outside stream limit · ':'')+stamp(r):breakout&&setup?setup.kind+' · '+(setup.tick?time(setup.tick)+' IST · ':setup.evidence==='daily-high'?setup.asof+' · EOD high ₹'+fmt(setup.sessionHigh)+' · ':'')+(setup.volume==null?'Vol —':setup.volume.toFixed(1)+'× vol'):geetha&&r.setup?r.setup.stage+(r.setup.stage==='Rally'?' +'+r.setup.rally.toFixed(1)+'%':' · Pivot '+fmt(r.setup.pivot)):term&&company&&company!==r.s?company:r.preview?'Preview · EMA '+fmt(r.preview):r.cap+' · '+stamp(r);note.className=r.live?'green':''
  if(inStrength()&&!term){
   const d=scanG?.research?.stocks?.[r.s]
   note.textContent=r.setup.stage+' · '+(d?.pass?'Matches':d?.financial?.score==null||!d.sector?'Incomplete':'Below filter')
  }
  pick.lastChild.dataset.feed=r.source==='Stale'&&r.lastPrice&&r.tick?'Last '+time(r.tick):r.live?'Live':r.source==='Chart only'?'':r.source==='Daily bar'?'Close':r.source==='Quote fetched'?'Quote':r.source||'Waiting'
  pick.lastChild.title=stamp(r)
  pick.title=(company||r.s)+' · Ctrl/⌘ + click or middle-click for new tab'
  note.title=note.textContent+' · '+stamp(r)
  const pct=shownMove(r)
  pick.className='pick '+(pct.startsWith('+')?'up':pct.startsWith('-')?'down':'')
  pick.children[1].textContent=pct;pick.lastChild.textContent=r.source==='Chart only'?'Chart ›':fmt(shownPrice(r))
 }
 list.forEach((r,i)=>renderRow(r,root.children[i]))
}
for(const id of ['market','saved','preview','matches','watchTab','strengthTab','liveBreak','priceBreak'])$(id).onclick=()=>changeStage(id)
$('stagePicker').onchange=()=>changeStage($('stagePicker').value)
function changeStage(id){
 chartLaunch=null
 if(geetha&&(reviewG||id!=='watchTab'&&intraday())){selectedExit=null;if(intraday())$('tf').value='D';resetView()}
 tab=id;selectG=geetha&&!inWatch()&&!inStrength()
 if(inStrength()){nextG=0;void loadGeetha()}
 if(!geetha)try{local?.setItem('desk-tab',id)}catch{}
 $('listFind').value='';$('find').value='';$('group').value='';$('all').parentNode.scrollTop=0
 renderTabs();renderCoverage()
 const first=$('all').firstChild
 if(first&&(inWatch()||!geetha||universe.some(q=>stageSetup(q)))&&(reviewG||!$('all').querySelector('.selected')))choose(first.dataset.s)
 if(first&&(!geetha||universe.some(q=>stageSetup(q))))selectG=false
}
try{const t=local?.getItem('desk-tab');if(['market','saved','preview','matches'].includes(t))tab=t}catch{}
function renderTabs(){
 $('liveBreak').hidden=$('priceBreak').hidden=$('strengthTab').hidden=!breakout
 if(breakout){
  const scores=Object.values(scanG?.research?.stocks||{})
  text('strengthTab','Strength '+(scanG?.research?scores.filter(r=>r.pass).length:'—'))
  $('strengthTab').setAttribute('aria-pressed',String(inStrength()))
 }
 $('watchTab').hidden=!geetha
 if(geetha){
  text('watchTab','Watchlist '+watch.length)
  $('watchTab').setAttribute('aria-pressed',String(inWatch()))
  for(const [id,stage] of Object.entries(stages)){
   const count=universe.filter(q=>stageSetup(q,id)?.stage===stage).length
   text(id,(breakout&&stage==='Breakout'?'Confirmed Breakout':stage)+' '+(count||scanReady||id==='liveBreak'&&rawDesk?.lens?.breakoutLive?count:'—'))
   $(id).setAttribute('aria-pressed',String(tab===id))
  }
  if(breakout){
   for(const option of $('stagePicker').options){
    const label=$(option.value).textContent
    if(option.textContent!==label)option.textContent=label
   }
   if($('stagePicker').value!==tab)$('stagePicker').value=tab
  }
  return
 }
 for(const [id,label,count] of [['market','Tracked',universe.length],['saved','Watchlist',watch.length],['preview','Preview',universe.filter(q=>q.preview).length],['matches','Plans',rows.length]]){
  text(id,label+' '+count);$(id).setAttribute('aria-pressed',String(tab===id))
 }
}
function expandStocks(on){
 $('tracking').classList.toggle('listExpanded',on)
 const button=$('expandList')
 button.setAttribute('aria-pressed',String(on))
 button.title=on?'Restore strategy controls':'Use the full sidebar for this list'
 button.textContent=on?'Show filters':'Expand list'
 $('listFind').placeholder=on&&!breakout?'Search '+($(tab).textContent||'this list').replace(/ (?:[0-9]+|—)$/,'')+'…':'Search this list…'
}
$('expandList').onclick=()=>expandStocks($('expandList').getAttribute('aria-pressed')!=='true')
function refreshList(){
 renderCoverage();$('all').parentNode.scrollTop=0
}
$('listFind').oninput=$('group').onchange=refreshList
$('listFind').onkeydown=e=>{
 if(e.key==='Escape'){e.preventDefault();$('listFind').value='';refreshList()}
 if(e.key==='Enter'&&$('all').firstChild)choose($('all').firstChild.dataset.s)
 if(e.key==='ArrowDown'&&$('all').firstChild){e.preventDefault();$('all').firstChild.lastChild.focus()}
}
$('find').oninput=()=>{$('listFind').value='';refreshList()}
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
 else if(e.key==='ArrowUp')$($('listTools').hidden?'find':'listFind').focus()
}
document.addEventListener('keydown',e=>{
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!document.querySelector('dialog[open]')&&!$('tracking').hidden&&!e.target.closest('input,textarea,select')){
  e.preventDefault();expandStocks(false);$('tracking').classList.remove('wide');$('find').focus();$('find').select()
 }
})
$('star').onclick=()=>chosen&&toggleWatch(chosen)
$('totals').onclick=$('rulesBtn').onclick=()=>{showQuality();$('help').showModal()}
function showQuality(){
 if(geetha){
  $('quality').replaceChildren()
  if(rawDesk?.lens){
   const details=document.createElement('section')
   details.textContent=health(rawDesk)
   details.style.whiteSpace='pre-line'
   $('quality').append(details)
  }
  text('gate',$('scanG').textContent);return
 }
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
$('latest').onclick=()=>{if(reviewG)resetView();selectedExit=null;focusDay='';offset=0;fitPrice();hover=-1;paint()}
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
const higher=()=>['W','M'].includes($('tf').value)
const nativePeriod=()=>geetha&&higher()&&$('patternScope').value!=='daily'
const periodName=tf=>tf==='W'?'Weekly':tf==='M'?'Monthly':'Daily'
let periodStudy=null
let pastKey='',pastTrades=[],pastBases=[],pastRetry=0
const replayCache=new Map()
function verifiedTrades(symbol,records){
 const unique=new Map()
 for(const t of records)if(t.s===symbol&&t.opened&&t.entry>0&&!t.pattern)unique.set(t.signal,t)
 return [...unique.values()]
}
function showPast(symbol){
 if(!connected||reviewG||intraday()||!$('marks').checked||!chartData.length||typeof setTimeout==='undefined')return
 const day=rawDesk?.lens?.asof
 const tf=$('tf').value,scope=nativePeriod()?tf:'D'
 if(!day||geetha&&scope==='D'&&!scanG?.asof)return
 const key=[epoch,symbol,geetha,breakout,day,tf,scope,chartData[0][0]].join('|')
 if(key===pastKey&&Date.now()<pastRetry)return
 const cached=replayCache.get(key)
 if(cached&&Date.now()<cached.until){
  periodStudy=cached.study;pastKey=key;pastTrades=cached.items;pastBases=cached.bases||[];pastRetry=cached.until;return
 }
 if(!pastKey.startsWith([epoch,symbol,geetha,breakout,day,tf,scope,''].join('|'))){pastTrades=[];pastBases=[];periodStudy=null}
 pastKey=key;pastRetry=Infinity
 const isG=geetha
 const path=(isG?scanPath()+'?markers=true&interval='+scope+'&symbol=':'/api/chart?interval=D&entries=true&symbol=')+encodeURIComponent(symbol)
 setTimeout(async()=>{
  if(pastKey!==key||symbol!==chosen||isG!==geetha||!connected||reviewG||$('tf').value!==tf){if(pastKey===key)pastKey='';return}
  try{
   const result=await api(path)
   if(pastKey!==key||isG!==geetha||symbol!==chosen||reviewG||tf!==$('tf').value)return
   if(scope!=='D'&&result.interval!==scope){
    text('historyState',result.error||'Update runner for chart patterns or select Daily overlay')
    pastRetry=Date.now()+30000;return
   }
   periodStudy=scope==='D'?null:result
   const items=isG?result.records:result.replay?.exits
   if(!paging){
    if(scope!=='D')text('historyState',periodName(scope)+' · '+(result.partial?'Limited history':items.length+' patterns'))
    else if(result.partial||result.replay?.partial)text('historyState','Partial replay · Waiting for aligned history')
    else if(items&&$('historyState').textContent.startsWith('Partial replay'))text('historyState','From '+chartData[0][0])
   }
   if(!items)throw Error()
   pastTrades=verifiedTrades(symbol,items)
   pastBases=isG?items.filter(t=>t.s===symbol&&t.asof&&t.peak&&!t.opened):[]
   pastRetry=Date.now()+(result.partial||result.replay?.partial||!isG&&!result.replay.status?.startsWith('Model replay')?30000:300000)
   if(replayCache.size>=80)replayCache.delete(replayCache.keys().next().value)
   replayCache.set(key,{study:periodStudy,items:pastTrades,bases:pastBases,until:pastRetry})
   if(scope==='D')draw();else paint()
  }catch{if(pastKey===key){
   pastRetry=Date.now()+30000
   if(!paging)text('historyState','Partial replay · Retrying')
  }}
 },45)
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
 if(geetha){
  const scope=nativePeriod()?$('tf').value:'D'
  text('entryTitle',s+' · '+periodName(scope)+' patterns')
  text('entryScope','Checking closed '+periodName(scope).toLowerCase()+' candles…')
  try{
   const data=await api(scanPath()+'?interval='+scope+'&symbol='+encodeURIComponent(s))
   if(id!==entryRequest||!$('entryDialog').open||!geetha||s!==chosen)return
   if(data.error){text('entryScope',data.error);return}
   if(scope!=='D'&&data.interval!==scope){text('entryScope','Update runner for chart patterns');return}
   if(!data.bars?.length){text('entryScope','Waiting for a completed candle');return}
   pastTrades=verifiedTrades(s,data.records)
   text('entryScope',pastTrades.length+' model entries · '+data.bars[0][0]+' to '+data.bars.at(-1)[0]+' · '+(data.partial?'Partial replay · ':'')+(breakout?'Daily patterns · Drag left to extend history.':'Nifty from '+(data.benchmarkFrom||'recent history')+' · Stages across aligned history. Select a date to review.'))
   if(scope!=='D')text('entryScope',periodName(scope)+' · '+data.records.length+' setups · Review by close, trade dates by candle start · '+(data.partial?'Limited history':'Completed candles only'))
   draw()
   text('entryEmpty',data.records.length?'':'No qualifying pattern in the available history.')
   for(const t of data.records){
    const row=$('entryRows').insertRow(),btn=document.createElement('button')
    btn.textContent=displayDate(t.periodClose||t.review);row.insertCell().append(btn)
    row.onclick=()=>{
     $('entryDialog').close();$('tf').value=scope;$('marks').checked=true
     resetView();width=breakout?128:95;manual=true;selectG=false
     reviewG={pattern:t,bars:data.bars.filter(b=>b[0]<=t.review)}
     selectedExit=t.day?t:null;focusDay=t.opened||t.signal||t.review;paint()
    }
    for(const v of [t.opened||'—',fmt(t.entry),fmt(t.target),fmt(t.stop),t.day||'—',t.reason||(t.kind?t.kind+' · ':'')+t.stage,fmt(t.price),t.partial?'½ at 2R':'—'])row.insertCell().textContent=displayDate(v)
   }
  }catch{if(id===entryRequest)text('entryScope','Waiting for runner history. Retry shortly.')}
  return
 }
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
   btn.textContent=displayDate(t.signal);row.insertCell().append(btn)
   row.onclick=()=>{$('entryDialog').close();focusTrade(t,bars)}
   const mark=t.day?t.price:q?.price
   const result=t.pattern?'Pattern only':(t.archive?'Replay · ':'')+(t.reason||(t.entry?'Open':'Awaiting open'))
   const move=t.entry&&mark?change({prev:t.entry,price:mark}):'—'
   for(const v of [t.opened||'—',fmt(t.entry),fmt(t.geetha?t.target:t.entry?t.entry*1.14:null),fmt(t.geetha?t.stop:t.entry?t.entry*.93:null),t.day||'—',result,fmt(t.day?t.price:null),move])row.insertCell().textContent=displayDate(v)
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
  for(const v of [e.s,e.signal,e.opened||'—',fmt(e.entry),e.day,e.reason,fmt(e.price)])tr.insertCell().textContent=displayDate(v)
  return tr
 }))
}
// Delivery suppression and a user's read receipt are independent.
const inboxPrefix='swinglens:inbox:v1:',inbox=new Map()
let inboxFilter='all',inboxPage=0,inboxVolatile=!local
function restoreAlert(key,value){
 if(!key?.startsWith(inboxPrefix))return
 const id=key.slice(inboxPrefix.length)
 if(value===null){inbox.delete(id);return}
 try{
  const a=JSON.parse(value)
  if(a.id===id&&typeof a.s==='string'&&typeof a.body==='string'&&Number.isFinite(a.at)&&['ema','geetha','breakout','options','vali','fakeout'].includes(a.strategy))inbox.set(id,a)
 }catch{}
}
function earlierAlert(id){
 const parts=id.split(':'),[tag]=parts
 const plan=/^(ema20|breakout|geetha)$/.test(tag)
 const preview=tag==='preview'
 if(plan?parts.length!==5||!['open','close'].includes(parts[4]):parts.length!==3||!preview&&!/^(exit|(geetha|breakout)-(exit|half))$/.test(tag))return
 const s=parts[plan||preview?2:1],date=parts[plan?3:preview?1:2]
 if(!/^[A-Z0-9&_.-]{1,35}$/.test(s)||!/^\d{4}-\d{2}-\d{2}$/.test(date))return
 const at=Date.parse(date+'T00:00:00+05:30')/1000
 if(!Number.isFinite(at))return
 const kind=plan?(parts[4]==='open'?'Entry':'Confirmed'):preview?'Preview':tag.endsWith('half')?'Partial exit':'Exit'
 const strategy=tag.startsWith('breakout')?'breakout':tag.startsWith('geetha')?'geetha':'ema'
 if(!inbox.has(id))inbox.set(id,{id,s,strategy,kind,body:(preview?'Preview date ':'Signal date ')+date,at,earlier:true,read:null})
}
try{
 for(let i=0;i<(local?.length||0);i++){
  const key=local.key(i)
  if(key?.startsWith(inboxPrefix))restoreAlert(key,local.getItem(key))
  else if(key&&/^(preview|ema20|exit|geetha|breakout)[:-]/.test(key)&&local.getItem(key)==='1')earlierAlert(key)
 }
}catch{inboxVolatile=true}
function saveAlert(a){
 inbox.set(a.id,a)
 try{local?.setItem(inboxPrefix+a.id,JSON.stringify(a))}catch{inboxVolatile=true}
}
function receiveAlert(id,s,strategy,kind,body,at,record){
 if(inbox.has(id))return false
 try{restoreAlert(inboxPrefix+id,local?.getItem(inboxPrefix+id))}catch{inboxVolatile=true}
 if(inbox.has(id))return false
 saveAlert({id,s,strategy,kind,body,at,read:false,record})
 return true
}
function setRead(a,read){
 if(read!==a.read)saveAlert({...a,read})
}
function inboxView(filter){
 return [...inbox.values()].filter(a=>filter==='all'||a.read===(filter==='read')).sort((a,b)=>b.at-a.at||a.s.localeCompare(b.s))
}
function refreshInbox(){
 const unread=[...inbox.values()].filter(a=>a.read===false).length
 text('alertCount',unread)
 $('alertCount').hidden=!unread
 if(!$('inbox').open)return
 text('inboxNote',inboxVolatile?'Storage unavailable · New changes may be lost on refresh':'Received on this browser · Times in IST')
 for(const [key,count] of [['all',inbox.size],['unread',unread],['read',[...inbox.values()].filter(a=>a.read===true).length]]){
  const id='filter'+key
  $(id).setAttribute('aria-pressed',String(inboxFilter===key))
  text(id,key[0].toUpperCase()+key.slice(1)+' '+count)
 }
 $('readAll').disabled=!unread
 const data=inboxView(inboxFilter),size=30
 inboxPage=Math.max(0,Math.min(inboxPage,Math.ceil(data.length/size)-1))
 const start=inboxPage*size
 $('alertPages').hidden=data.length<=size
 $('olderAlerts').disabled=start+size>=data.length
 $('newerAlerts').disabled=!start
 text('pageInfo',(start+1)+'–'+Math.min(start+size,data.length)+' of '+data.length)
 const list=$('alertList')
 list.replaceChildren()
 if(!data.length)text('alertList',inboxFilter==='unread'?'You’re all caught up.':inboxFilter==='read'?'No alerts marked as read yet.':'New strategy alerts will appear here.')
 for(const a of data.slice(start,start+size)){
  const row=document.createElement('div'),open=document.createElement('button'),toggle=document.createElement('button')
  row.className='alertRow'+(a.read===false?' unread':'')
  const title=document.createElement('strong'),detail=document.createElement('span'),stamp=document.createElement('small')
  title.textContent=a.s+' · '+a.kind
  detail.textContent=displayDate(a.body)
  stamp.textContent=({ema:'EMA20',geetha:'VWAP - Geetha',breakout:'Breakout Stocks',options:'Options',vali:'Vali',fakeout:'Swing risk'})[a.strategy]+' · '+(a.earlier?'Earlier · receipt time unavailable':displayDate(new Date((a.at+19800)*1000).toISOString().slice(0,10))+' '+time(a.at))
  open.append(title,detail,stamp)
  open.title='Open '+a.s+' chart'
  open.onclick=()=>{
   if(book?.failed&&!confirm('This chart has unsaved drawings. Leave it anyway?'))return
   setRead(a,true);$('inbox').close();refreshInbox()
   if(a.strategy==='options'){openOptions(a);return}
   if(a.strategy==='vali'){dyDesk.openAlert(a);return}
   if(a.strategy==='fakeout'){
    if(dyDesk?.active())$('dyClose').click()
    $('tf').value='D';$('marks').checked=true
    resetView();choose(a.s,null,true)
    if(a.record?.day){focusDay=a.record.day;draw()}
    return
   }
   if($('strategy').value!==a.strategy){$('strategy').value=a.strategy;$('strategy').onchange()}
   choose(a.s,null,true)
  }
  toggle.textContent=a.read?'Mark unread':'Mark read'
  toggle.onclick=()=>{setRead(a,!a.read);refreshInbox()}
  row.append(open,toggle);list.append(row)
 }
}
function showAlerts(filter,page=0){
 inboxFilter=filter;inboxPage=page;refreshInbox();$('alertList').scrollTop=0
}
$('inboxTab').onclick=()=>{$('inbox').showModal();showAlerts('all')}
$('closeInbox').onclick=()=>$('inbox').close()
for(const f of ['all','unread','read'])$('filter'+f).onclick=()=>showAlerts(f)
$('readAll').onclick=()=>{for(const a of inbox.values())if(a.read===false)setRead(a,true);refreshInbox()}
$('newerAlerts').onclick=()=>showAlerts(inboxFilter,inboxPage-1)
$('olderAlerts').onclick=()=>showAlerts(inboxFilter,inboxPage+1)
window.addEventListener('storage',e=>{
 if(e.key===null)inbox.clear()
 else if(e.key.startsWith(inboxPrefix))restoreAlert(e.key,e.newValue)
 else return
 refreshInbox()
})
refreshInbox()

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
 const g=exit||plan||q?.setup
 if(g?.geetha||g?.breakout){
  if(g.breakout&&!g.entry&&(g.stage==='Live Breakout'||g.signal)&&!g.reason){
   const ref=g.pivot,stop=g.support,risk=ref-stop
   if(!(Number.isFinite(ref)&&Number.isFinite(stop)&&ref>stop&&stop>0))return null
   return {ref,stop,target:ref+2*risk,third:ref+3*risk,maxEntry:ref*1.03,
    estimate:true,preview:!g.signal,move:'—'}
  }
  if(['Price Break','Live Breakout','Base'].includes(g.stage)||g.reason==='Open outside entry zone')return null
  if(['Rally','Consolidation'].includes(g.stage))return null
  const ref=g.entry||g.pivot
  return {ref,estimate:!g.entry,target:g.target||ref+2*(ref-g.support),stop:g.stop||g.support,move:'—'}
 }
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
  if(e.stage==='Live Breakout')add('preview',e,e.evidence==='daily-high'?'Session crossing · Time unknown':'Live Breakout · Unconfirmed',e.asof+(e.tick?' '+time(e.tick):''),null,null)
  else add('preview',e,active?'Preview':'Inactive',time(e.tick),{close:e.price},null)
 }
 for(const e of l.exits)add('exit',e,e.reason,e.day,null,e)
 return data
}
function liveAlerts(l){
 const active=l.coverage.filter(q=>q.preview).length,observed=breakout?(l.liveEvents||[]).filter(e=>e.tick).length:0,closed=breakout?(l.liveEvents||[]).filter(e=>e.evidence==='daily-high').length:0
 const open=l.rows.filter(q=>q.entry).length
 $('liveNotice').hidden=false
 const summary=geetha&&!scanReady&&!l.rows.length&&!l.exits.length?'Breakout alerts · Scan pending':geetha?'Breakout  ›  '+(breakout?observed+' live observed · '+closed+' EOD crossings · ':'')+(l.rows.length-open)+' pending · '+open+' open · '+l.exits.length+' exits':'Alerts  ›   '+active+' previews · '+(l.rows.length-open)+' pending · '+open+' open'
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
   }else if(td.textContent!==displayDate(v))td.textContent=displayDate(v)
   td.className=j===5?'green':j===6?'red':''
  })
  tr.onclick=()=>{$('liveLog').close();if(exit)focusTrade(exit);else choose(s)}
 })
 while(root.rows.length>data.length)root.deleteRow(-1)
}
function riskReviews(hits,localPlans){
 const reviews=[]
 const names={ema:'EMA20',geetha:'VWAP - Geetha',breakout:'Breakout Stocks',vali:'Vali',dip:'EMA20 dip',D:'Daily patterns',W:'Weekly patterns'}
 for(const [s,h] of Object.entries(hits||{})){
  if(!h.bearish||!Number.isFinite(h.level))continue
  const plans=new Map(h.plans||[])
  for(const [mode,opened] of localPlans?.get(s)||[])if(opened<=h.day)plans.set(mode,opened)
  for(const [mode,opened] of plans){
   const state=h.provisional?'Live · unconfirmed':'Daily close'
   const id=['risk',s,mode,opened,h.day,h.provisional?'live':'closed'].join(':')
   const body=[s,names[mode],h.day,state,h.kind+' ₹'+fmt(h.level),'Review early exit · model unchanged'].join(' · ')
   reviews.push({s,id,body,day:h.day})
  }
 }
 return reviews
}
function track(l,now){
 text('sources',[rawDesk?.engine?'Stream engine · '+rawDesk.engine:'',l.historySource,l.archiveStatus].filter(Boolean).join(' · '))

 $('tracking').hidden=false
 universe=l.coverage;syncDirectoryPrices(l);syncCatalog(l);watch=l.watch;events=l.exits;liveAlerts(l);renderTabs();renderExits(events);updateEntryTracker(l,now)
 const live=universe.filter(x=>x.live).length+(l.directoryTicks||[]).filter(q=>q[1]).length,snap=universe.filter(x=>['Snapshot','Quote fetched'].includes(x.source)).length
 $('switchPlan').hidden=l.limit!==100
 const strategyRows=geetha?universe.filter(r=>r.setup):universe.filter(r=>r.cap!=='NSE')
 const coverageLabel=geetha?(breakout?'Breakout Stocks':'Geetha'):'EMA20'
 const currentFeed=coverageLabel+' · '+strategyRows.filter(r=>r.live).length+'/'+strategyRows.length+' live · '+strategyRows.filter(r=>r.stream).length+' requested'
 const counts=['Small','Mid'].map(c=>{
  const members=universe.filter(q=>q.cap===c)
  return c+' '+members.filter(q=>q.live).length+'/'+members.length
 })
 text('totals',`${l.limit===100?'Standard':'Prime'} · ${live} fresh · ${l.subscribed}/${l.tracked||l.total} requested · ${snap} snapshots\n${currentFeed}\n${counts.join('   ·   ')} fresh · ${l.archiveStatus||'Details'} ›`)
 $('totals').title=$('totals').textContent
 text('dates',['Small','Mid'].map(c=>c+' daily close '+(l.sessions[c]||'pending')).join(' · '))
 renderCoverage()
 const today=new Date((now+19800)*1000).toISOString().slice(0,10)
 const alerts=[]
 let changed=false
 function deliver(key,s,strategy,kind,body){
  if(receiveAlert(key,s,strategy,kind,body,now)){
   changed=true
   alerts.push(body)
  }
 }
 const ema=rawDesk?.lens||l
 for(const {s,id,body,day} of riskReviews(ema.fakeouts,dyDesk?.openPlans?.())){
  if(receiveAlert(id,s,'fakeout','Early exit review',body,now,{day})){
   changed=true;alerts.push(body)
  }
 }
 for(const e of ema.breakoutLive?.liveEvents||[]){
  if(e.asof!==today||now-e.tick>90||now<e.tick)continue
  const key='live-breakout:'+e.asof+':'+e.s
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  deliver(key,e.s,'breakout','Live Breakout',e.s+' · First observed '+time(e.tick)+' IST · ₹'+fmt(e.close)+' above pivot ₹'+fmt(e.pivot)+' · Not confirmed')
 }
 for(const e of ema.liveEvents||[]){
  if(!ema.coverage.some(q=>q.s===e.s&&q.preview&&q.live)||now-e.tick>90||now<e.tick)continue
  const key='preview:'+today+':'+e.s
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  deliver(key,e.s,'ema','Preview',e.s+' · Preview at '+time(e.tick)+' IST · ₹'+fmt(e.price)+' below EMA20 ₹'+fmt(e.ema)+' · Unconfirmed')
 }
 function collect(l,isG){
 const strategy=isG?(breakout?'breakout':'geetha'):'ema'
 const prefix=isG?(breakout?'Breakout Stocks · ':'Geetha · '):'EMA20 · '
 for(const r of l.rows){
  if(r.entry?r.opened!==today:r.signal!==l.sessions[r.cap])continue
  const key=(isG?(breakout?'breakout:':'geetha:'):'ema20:')+r.cap+':'+r.s+':'+r.signal+(r.entry?':open':':close')
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  const next=strategy==='breakout'?'Next open ₹'+fmt(r.pivot)+'–'+fmt(r.pivot*1.03)+' · SL ₹'+fmt(r.support):'Awaiting open'
  deliver(key,r.s,strategy,r.entry?'Entry':'Confirmed',prefix+r.s+' · '+(r.entry?r.opened+' open ₹'+fmt(r.entry)+' · SL ₹'+fmt(r.stop)+(isG?' · ½ exit at 2R ₹':' · Target ₹')+fmt(r.target):r.signal+' confirmed · '+next))
 }
 for(const e of l.exits){
  if(e.day!==today)continue
  const key=(isG?(breakout?'breakout-exit:':'geetha-exit:'):'exit:')+e.s+':'+e.signal
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  deliver(key,e.s,strategy,'Exit',prefix+e.s+' · '+e.reason+' · Model exit ₹'+fmt(e.price))
 }
 if(isG)for(const r of l.rows){
  if(r.partial!==today)continue
  const key=(breakout?'breakout-half:':'geetha-half:')+r.s+':'+r.signal
  if(seen.has(key))continue
  seen.add(key)
  try{if(local?.getItem(key))continue;local?.setItem(key,'1')}catch{}
  deliver(key,r.s,strategy,'Partial exit',prefix+r.s+' · 2R ₹'+fmt(r.target)+' · Model half exit')
 }
 }
 collect(l,geetha)
 const raw=rawDesk?.lens
 if(geetha&&raw)collect(raw,false)
 else if(!geetha&&scanG?.asof&&scanG.asof===raw?.asof&&scanG.rows)collect({...scanG,sessions:raw.sessions},true)
 if(changed)refreshInbox()
 if(!alerts.length){
  if(now>=noticeUntil&&$('notice').textContent)text('notice','')
  return
 }
 noticeUntil=now+25
 const body=alerts.slice(0,2).join('  /  ')+(alerts.length>2?' · +'+(alerts.length-2)+' more':'')
 text('notice',body)
 if(desktop)try{new Notification('SwingLens · Strategy alerts',{body,tag:(geetha?'geetha-':'ema20-')+body.split(' ')[0]})}catch{desktop=false;labelAlerts()}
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
 const lines=[d.status,l.status+' · '+l.done+'/'+l.total+' stock histories',l.subscribed+' requested · '+(l.coverage.filter(r=>r.live).length+(l.directoryTicks||[]).filter(q=>q[1]).length)+' fresh trades']
 if(d.engine)lines.push('Independent FYERS + Java engine · '+d.engine+' · Buffer gaps '+(d.engineGaps||0))
 for(const cap of ['Small','Mid']){
  const group=l.coverage.filter(r=>r.cap===cap),last=l.sessions[cap]
  const missing=group.filter(r=>!r.history||(last&&r.history<last))
  lines.push(cap+' cap · '+(last||'Pending')+' · '+missing.length+' missing or behind '+missing.slice(0,6).map(r=>r.s).join(', '))
 }
 if(l.capDate)lines.push('NSE ₹1,500 to < ₹75,000 cr · top 100 excluded · '+l.total+' stocks · '+l.capDate.split('-').reverse().join('-'))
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

const geethaStages={market:'Rally',saved:'Consolidation',preview:'Ready',matches:'Breakout'}
const breakoutStages={market:'Base',saved:'Breakout Soon',preview:'Breakout',matches:'Retest',liveBreak:'Live Breakout',priceBreak:'Price Break'}
let stages=geethaStages,breakout=false,strategyEpoch=0
const scanPath=()=>breakout?'/api/breakout':'/api/geetha'
let reviewG=null,geetha=false,rawDesk=null,scanG=null,nextG=0,pendingG=false,selectG=false
try{
 const saved=chartLaunch?.strategy||local?.getItem('desk-strategy')
 breakout=saved==='breakout';geetha=breakout||saved==='geetha'
}catch{}
function strategyUI(){
 text('entries',geetha?'Entries & patterns':'Entry history')
 text('historyDate',geetha?'Review date':'Signal')
 stages=breakout?breakoutStages:geethaStages
 $('strategy').value=breakout?'breakout':geetha?'geetha':'ema'
 $('breakoutTab').setAttribute('aria-pressed',String(breakout))
 $('breakoutRules').hidden=!breakout
 $('stagePicker').hidden=!breakout;$('stageTabs').hidden=breakout
 if(breakout)$('stagePicker').value=tab
 $('scanG').hidden=!geetha;$('stageTabs').classList.toggle('geetha',geetha)
 $('emaRules').hidden=geetha;$('geethaRules').hidden=!geetha||breakout
 text('ruleName',breakout?'Breakout Stocks':geetha?'VWAP - Geetha':'EMA20 pullback')
 text('modelName',breakout?'Breakout Stocks':geetha?'VWAP - Geetha':'EMA20 · 1:2')
 $('agentBtn').hidden=geetha
 $('mobile').hidden=typeof rawDesk?.fyersNotify!=='boolean'
}
if(chartLaunch){
 tab=chartLaunch.stage;$('tf').value=chartLaunch.tf
}else if(geetha){tab=breakout?'saved':'market';selectG=true}
$('breakoutTab').onclick=()=>{
 if(breakout)return
 $('strategy').value='breakout';$('strategy').onchange()
}
strategyUI()
$('strategy').onchange=()=>{
 expandStocks(false)
 chartLaunch=null
 breakout=$('strategy').value==='breakout'
 geetha=breakout||$('strategy').value==='geetha'
 strategyEpoch++;scanG=null;pendingG=false;replayCache.clear()
 try{local?.setItem('desk-strategy',$('strategy').value)}catch{}
 strategyUI()
 selectedExit=null;entryRequest++;lastLog='';searchCache=null;nextG=0
 text('notice','');$('listFind').value='';$('find').value='';$('group').value=''
 tab=breakout?'saved':geetha?'market':'matches';selectG=geetha
 if(breakout)$('stagePicker').value=tab
 if(geetha){if(!higher())$('tf').value='D';$('marks').checked=true;resetView()}else{manual=false;chosen='';resetView()}
 if(rawDesk)display(rawDesk)
}
async function loadGeetha(){
 if(pendingG||Date.now()<nextG)return
 pendingG=true
 const generation=epoch,selection=strategyEpoch
 try{
  const data=await api(scanPath()+(inStrength()?'?strength=true':''))
  if(selection!==strategyEpoch)return
  if(generation===epoch&&connected)scanG=data
 }catch{if(selection===strategyEpoch)scanG={status:'Check connection or use Runner → Update'}}
 finally{
  if(selection!==strategyEpoch)return
  pendingG=false;nextG=Date.now()+(scanG?.busy||scanG?.research?.busy||inStrength()&&!scanG?.research?1800:scanG?.rows?.length?3000:scanG?.asof?15000:5000)
  if(geetha&&rawDesk&&connected)display(rawDesk)
 }
}
function geethaComplete(g){
 return !!g?.asof&&!g.busy&&!g.missing&&g.done===g.total&&g.total>0&&
  (g.complete===true||(g.complete===undefined&&g.status==='Scan complete'))
}
function geethaMessage(g){
 if(!g||g.busy)return 'Checking daily history…'
 if(g.missing)return 'Partial results · '+g.missing+' histories incomplete'
 return g.status||'Waiting for Nifty 50 history'
}
function livePullback(q){
 const p=q.trigger
 if(!p||!q.live||!(q.price>p.pivot)||!q.tick||!rawDesk?.now)return q.closedSetup
 const date=new Date((q.tick+19800)*1000),day=date.toISOString().slice(0,10)
 const mins=date.getUTCHours()*60+date.getUTCMinutes()
 if(day<=scanG.asof||date.getUTCDay()%6===0||mins<555||mins>=930||
    Math.floor((rawDesk.now+19800)/86400)!==Math.floor((q.tick+19800)/86400))return q.closedSetup
 return {...p,stage:'Live Breakout',asof:day,close:q.price,volume:q.dayVolume==null?null:q.dayVolume/p.baseline,
  checks:'Waiting for daily close',lines:p.lines.map(([d,v,to,y])=>[d,v,to||day,y])}
}
function geethaLens(l){
 if(scanG?.asof&&l.asof!==scanG.asof){scanG=null;nextG=Math.min(nextG,Date.now()+3000)}
 void loadGeetha()
 const g=scanG||{},plans=g.rows||[],watching=g.watching||[]
 const journal=breakout?l.breakoutLive:null
 const session=breakout?sessionBreakouts(g,journal):{day:'',records:[]}
 const observed=new Map(session.records.map(p=>[p.s,p]))
 const triggers=new Map((g.triggers||[]).map(p=>[p.s,p]))
 const setups=new Map([...plans,...watching].map(p=>[p.s,p]))
 const summary=['Daily close',g.status||'Starting scan',g.total?g.done+'/'+g.total+' checked':'',g.reused?g.reused+' reused':'',g.asof,g.missing?g.missing+' incomplete':'',g.retryIn?'Retry in ~'+Math.ceil(g.retryIn/60)+' min':''].filter(Boolean).join(' · ')
 $('scanG').dataset.state=geethaComplete(g)?'ok':g.busy?'busy':'waiting'
 text('scanG',!l.ready && l.status ? (l.error||l.status) : summary)
 $('scanG').title=[$('scanG').textContent,...(g.historyProblems||[]).map(p=>p.s+' · '+p.reason+' · '+p.bars+' bars · '+(p.last||'—'))].join('\n')
 if(!l.ready&&!l.error)$('scanG').dataset.state='busy'
 const coverage=l.coverage.map(q=>{
  const closedSetup=setups.get(q.s)
  const trigger=triggers.get(q.s)
  if(!journal&&trigger&&!closedSetup?.signal){
   q={...q,closedSetup,trigger}
   const live=livePullback(q)
   if(live)setups.set(q.s,live)
  }
  const setup=setups.get(q.s)
  return {...q,setup,liveSetup:observed.get(q.s),preview:null,match:!!setup?.signal,gate:setup?'Pivot ₹'+fmt(setup.pivot):'No qualifying setup'}
 })
 if(selectG&&(setups.size||observed.size)&&!book?.failed&&!book?.writing&&!draft&&!selection){
  const first=(tab==='liveBreak'&&journal?[...observed.values()]:[...setups.values()]).find(p=>p.stage===stages[tab])
  if(first){
   if(first.s!==chosen){chosen=first.s;resetView()}
   manual=true;selectG=false
  }
 }
 return {...l,coverage,rows:plans,exits:g.exits||[],liveEvents:session.records,breakoutSession:session.day,audit:{},status:summary,ready:geethaComplete(g)}
}
function feedLabel(d){
 const raw=d.status||''
 if(d.error||!d.lens||!raw.startsWith('FYERS'))return raw
 const clock=new Date((d.now+19800)*1000),mins=clock.getUTCHours()*60+clock.getUTCMinutes()
 const session=clock.getUTCDay()%6!==0&&mins>=555&&mins<930
 if(d.lens.coverage.some(q=>q.live))return raw
 const legacy=raw==='FYERS reconnecting; awaiting fresh trades'
 if(!session&&(legacy||raw.includes('socket open')||raw.includes('receiving ticks')||raw.includes('waiting for fresh trades')))
  return 'Outside regular hours · No fresh ticks'
 if(legacy||raw.includes('receiving ticks'))return 'FYERS · No recent trades'
 return raw
}
function display(d){
 // Also retain the last displayed value for older paired workers on this session.
 if(d!==rawDesk&&d.lens?.coverage&&rawDesk?.lens?.coverage&&d.now){
  const before=new Map(rawDesk.lens.coverage.map(r=>[r.s,r]))
  for(const r of d.lens.coverage){
   if(r.source!=='Stale'||r.lastPrice!=null||!r.tick)continue
   const prior=before.get(r.s)
   if(prior?.tick===r.tick&&Math.floor((r.tick+19800)/86400)===Math.floor((d.now+19800)/86400))
    r.lastPrice=shownPrice(prior)
  }
 }
 rawDesk=d
 if(geetha&&d.lens?.charts)d={...d,lens:geethaLens(d.lens)}
 else if(d.lens?.charts&&d.lens.ready&&connected&&d.lens.asof)void loadGeetha()

 if(d.releaseCheck?.checked&&!d.releaseCheck.pending&&$('versionNote').textContent.startsWith('Checking for a verified'))
  text('versionNote',d.releaseCheck.result==='failed'?'Release check failed':d.updateOffer?'Update ready':'Installed '+d.version+' · Last checked '+time(d.releaseCheck.checked))
 if(installedVersion!==d.version){sending=null;updateError=''}
 if(installedVersion && installedVersion!==d.version && !updateBlocked()){
  installedVersion=d.version
  try{if(!hosted||local?.getItem('swinglens-browser-pair-v1')){location.reload();return}}catch{}
 }
 installedVersion=d.version
 $('mobile').hidden=typeof d.fyersNotify!=='boolean'
 text('mobile',d.fyersNotify?'FYERS alerts · On':'FYERS alerts')
 latestReport=d
 $('breakoutTab').hidden=!d.lens
 $('tracking').hidden=!d.lens||!Array.isArray(d.lens.watch)
 update=d.updateOffer
 connected=true;versions();$('connect').hidden=false;text('runner','Runner paired ▾')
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
 const base=rawDesk.lens
 const reports=/^NSE daily reports (\d+) \/ (\d+)/.exec(base.status||'')
 const meter=$('historyProgress')
 meter.hidden=!!error||(base.ready&&(!geetha||!scanG?.busy))
 if(!meter.hidden){
  const [done,total]=reports?[+reports[1],+reports[2]]:base.ready?[scanG?.done,scanG?.total]:[base.done,base.total]
  if(total){meter.max=total;meter.value=done||0}
  else meter.removeAttribute('value')
 }
 rows=l.rows;scanReady=l.ready;track(l,d.now);dyDesk?.refresh()
 status(error?'Check FYERS':l.limit>100?'FYERS · Prime mode':'FYERS · Standard',!error)
 text('state',error||(!base.ready&&base.status?base.status+(reports?'':' · '+base.done+'/'+base.total+' histories'):geetha&&l.ready?l.done+'/'+l.total+' stock histories · '+(breakout?'Breakout Stocks':scanG?.benchmark||'Nifty 50 pending'):l.status+' · '+l.done+' / '+(l.total||'…')+' histories'+(l.reused?' · '+l.reused+' reused':'')))
 text('feed',[feedLabel(d),d.engineGaps?'Stream buffer gap · '+d.engineGaps:'',l.quoteError,l.logError,l.breakoutLive?.liveLogError].filter(Boolean).join(' · '))
 $('feed').title=d.engine?'Independent FYERS + Java engine · '+d.engine:''
 text('updated',(l.capDate?'₹1,500–<75,000 cr · '+l.capDate.split('-').reverse().join('-')+' · ':'')+(l.historySource?l.historySource+' · ':'')+(l.asof?'Daily close '+l.asof+' · ':'')+'Scan '+(l.checked?time(l.checked):'pending')+' IST')
 $('workspace').hidden=false;$('empty').hidden=true
 if(chartLaunch){
  const symbol=chartLaunch.symbol
  if(universe.some(q=>q.s===symbol)||directory.has(symbol)){
   chosen=symbol;manual=true;chartLaunch=null;resetView();renderCoverage()
  }else{
   current=null;renderTicker(null);draw();$('loading').hidden=false
   text('loading',directoryDate||!l.directoryDate?'Stock unavailable · '+symbol:'Looking up '+symbol+'…')
   return
  }
 }
 if(!manual||(!universe.some(x=>x.s===chosen)&&!directory.has(chosen))){
  if(!chosen){try{const old=local?.getItem('desk-symbol');if(universe.some(q=>q.s===old)){chosen=old;manual=true;width=openingWidth()}}catch{}}
  const first=(manual&&universe.find(x=>x.s===chosen))||universe.find(r=>inWatch()&&r.s===watch[0])||universe.find(r=>r.s===rows[0]?.s&&tab==='matches')||universe.find(r=>r.s===chosen&&r.history)||universe.find(r=>r.history)||universe[0]
  if(first&&first.s!==chosen){chosen=first.s;resetView()}renderCoverage()
 }
 paint()
}

let stream,retryAt=0
// Apply only the changed rows. Keep hidden strategy quotes current in the model.
function updateTicks(ticks){
 const changes=new Map()
 for(const [s,tick,price] of ticks){
  if(tick<(changes.get(s)?.tick||0))continue
  changes.set(s,{tick,price,live:true,source:'Live'})
 }
 function apply(r){
  const next=changes.get(r.s)
  if(!next||r.live&&r.tick>next.tick)return false
  Object.assign(r,next)
  return true
 }
 // Pattern tabs derive copies from the latest runner frame. Preserve new
 // prices when a slower scan response re-renders those copies.
 if(rawDesk?.lens?.coverage&&rawDesk.lens.coverage!==universe)
  for(const r of rawDesk.lens.coverage)apply(r)
 let changedStage=false
 for(const r of universe)if(apply(r)&&r.trigger){
  const before=r.setup?.stage
  r.setup=livePullback(r)
  if(before!==r.setup?.stage)changedStage=true
 }
 if(changedStage){renderTabs();renderCoverage()}
 if(rawDesk?.lens?.directoryTicks){
  for(const q of rawDesk.lens.directoryTicks){
   const next=changes.get(q[0])
   if(next&&!(q[1]>next.tick)){q[1]=next.tick;q[2]=next.price}
  }
 }
 for(const s of changes.keys())if(directory.has(s))apply(directory.get(s))
 if(changes.has(chosen))paint()
 for(const s of changes.keys()){
  const item=quoteRows.get(s)
  if(item)item.renderRow(item.r,item.row)
 }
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
let paging=false,oldest='',retryOlder=0,viewId=0,queuedPage=null
function extendLeft(all=false,pan=null){
 if(reviewG||intraday()||paging||!connected||!chartData.length||!chosen||retryOlder>Date.now())return
 const tf=$('tf').value,s=chosen,before=chartData[0][0],view=viewId
 if(oldest===before){text('historyState','First available bar · '+before);return}
 if(loading){queuedPage={view,all,pan};return}
 paging=true;text('historyState','Loading earlier candles…')
 const keepWidth=width
 void (async()=>{
  try{
   const data=await chartRequest('/api/chart?symbol='+encodeURIComponent(s)+'&interval='+tf+'&before='+encodeURIComponent(before))
   if(view!==viewId||!connected||s!==chosen||tf!==$('tf').value)return
   if(data.error||data.historyNote)throw Error(data.historyNote||data.error)
   if(data.more===undefined)throw Error('Use Runner → Update for earlier candles')
   if(data.more===false)oldest=data.bars[0]?.[0]
   if(!data.bars.length||data.bars[0][0]>=before){
    text('historyState','First available bar · '+before);return
   }
   // Offset is measured from the latest candle. Keep the visible dates anchored
   // when the original range had fewer bars than the requested zoom.
   if(all&&width===keepWidth&&offset===0)width=data.bars.length
   else{
    width=Math.min(width,chartData.length)
    if(pan&&width===keepWidth&&geometry?.first===0&&(!drag||drag===pan)){
     offset=Math.max(offset,pan.requested||0)
    }
   }
   chartData=data.bars;fetched=Date.now();text('historyState','From '+chartData[0][0])
  }catch(e){
   if(view===viewId){
    retryOlder=Date.now()+5000
    text('historyState',e.message||'Earlier history unavailable · Drag to retry')
   }
  }finally{
   if(view===viewId){paging=false;if(connected)paint()}
  }
 })()
}
const candleCache=new Map()
let chartController=null
function cancelChart(){
 viewId++;paging=loading=false;queuedPage=null
 chartController?.abort();chartController=null
}
function chartRequest(path){
 if(typeof AbortController==="undefined"||!AbortSignal.any)return api(path)
 chartController=new AbortController()
 const signal=AbortSignal.any([chartController.signal,AbortSignal.timeout(20000)])
 return api(path,'GET',undefined,undefined,signal)
}
async function loadChart(s){
 const tf=$('tf').value
 if(!s||paging||loading)return
 const key=[epoch,s,tf,rawDesk?.lens?.asof].join('|')
 const cached=candleCache.get(key)
 if(!chartData.length&&!fetched&&cached&&Date.now()-cached.at<10000){
  chartData=cached.bars;fetched=cached.at;return
 }
 if(Date.now()-fetched<(chartError?30000:intraday()?60000:chartData.length?10000:2000))return
 loading=true
 const version=epoch,view=viewId
 const active=()=>view===viewId&&chosen===s&&version===epoch&&tf===$('tf').value
 try{
  const data=await chartRequest('/api/chart?symbol='+encodeURIComponent(s)+'&interval='+tf)
  if(active()){
   if(data.bars.length||!chartData.length)chartData=data.bars
   chartError=data.error||'';fetched=Date.now()
   if(!chartError&&data.bars.length&&!intraday()){
    if(candleCache.size>=32)candleCache.delete(candleCache.keys().next().value)
    candleCache.set(key,{bars:data.bars,at:fetched})
   }
  }
 }catch{if(active()){fetched=Date.now();chartError='History request failed'}}
 finally{if(view===viewId)loading=false}
 if(!active())return
 const queued=queuedPage;queuedPage=null
 if(queued?.view===viewId)extendLeft(queued.all,queued.pan)
 if(connected&&!$('tracking').hidden)paint()
}
function renderTicker(r,lastBar){
 text('tickerName',r?r.s:'Market watch')
 $('tickerName').className=r?'green':''
 const move=r?shownMove(r):''
 $('tickerQuote').className=move.startsWith('+')?'green':move.startsWith('-')?'red':''
 if(!r){text('tickerQuote','');return}
 text('tickerQuote','   '+(shownPrice(r)==null?(r.cap==='NSE'&&lastBar?'Bar ₹'+fmt(lastBar[4]):'—'):'₹'+fmt(shownPrice(r))+'   '+move))
}
function renderBreakoutBar(p,v){
 const fields=[]
 const add=(label,style='')=>fields.push([label,style])
 const price=n=>Number.isFinite(n)&&n>0?'₹'+fmt(n):'—'
 if(!v.estimate&&p.entry>0){
  add(p.day?'Exit · '+(p.reason||'Closed'):p.partial?'Half open':'Open')
  add('Entry date '+(p.opened||'—'))
  add('Entry '+price(p.entry),'dyEntry')
  add('Target '+price(v.target)+(p.partial?' · ½ exited at 2R':' · ½ at 2R'),'dyTarget')
  add((p.trail?.length?'Trail SL ':'SL ')+price(v.stop),'dyStop')
  if(p.day)add('Exit '+price(p.price)+' · '+p.day)
 }else{
  if(p.kind)add(p.kind)
  add(v.preview?(p.evidence==='daily-high'?'EOD crossing · Not an entry':p.tick?'Observed break · Not a confirmed entry':'Preview · Await daily close'):p.signal?'Confirmed · Next open':'Watching · No entry')
  if(v.maxEntry)add('Entry zone '+price(v.ref)+'–'+price(v.maxEntry),'dyEntry')
  else add('Pivot '+price(v.ref))
  add('Est. target '+price(v.target)+' · ½ at 2R','dyTarget')
  add('Est. SL '+price(v.stop),'dyStop')
 }
 if(p.third||v.third)add('3R ref '+price(p.third||v.third),'dyTarget')
 const nodes=fields.map(([value,style])=>{
  const chip=document.createElement('span')
  chip.className='dyLevel '+style
  chip.textContent=displayDate(value)+' '
  return chip
 })
 $('levels').replaceChildren(...nodes)
}
function paint(){
 $('patternScope').hidden=!higher()||!geetha
 const quote=universe.find(x=>x.s===chosen)||directory.get(chosen)
 let plan=rows.find(x=>x.s===chosen)
 if(!quote){
  current=null;renderTicker(null);text('info','');text('levels','');text('why','')
  text('loading','Loading NSE market caps…');$('loading').hidden=false;draw();return
 }
 if(!reviewG){loadChart(chosen);if(!dyDesk?.active())showPast(chosen)}
 syncDrawings()
 if(nativePeriod())plan=periodStudy?.active||null
 if(breakout&&tab==='liveBreak'&&quote.liveSetup&&!nativePeriod()&&!reviewG)plan=null
 current={...plan,...quote,bars:chartData.length?chartData:$('tf').value==='D'&&plan?.bars?plan.bars:[]}
 if(breakout&&tab==='liveBreak'&&quote.liveSetup&&!nativePeriod()&&!reviewG)current.setup=quote.liveSetup
 if(nativePeriod()){
  current.setup=plan
  current.preview=null
  if(plan?.signal)current.signal=plan.signal
 }
 if(reviewG){
  const p=reviewG.pattern
  current={...quote,...p,setup:p,live:false,bars:reviewG.bars,price:reviewG.bars.at(-1)[4],prev:reviewG.bars.at(-2)?.[4]}
 }
 const r=current
 if(breakout&&tab!=='liveBreak'&&!nativePeriod()&&!reviewG&&!plan&&!selectedExit&&rawDesk?.now){
  const today=new Date((rawDesk.now+19800)*1000).toISOString().slice(0,10)
  r.closedToday=events?.find(t=>t.breakout&&t.s===r.s&&t.day===today&&t.entry)
  if(r.closedToday)r.setup=r.closedToday
 }
 const lastBar=r.bars.at(-1)
 renderTicker(r,lastBar)
 strengthPanel(r.s)
 const external=r.cap==='NSE'
 const label=directory.get(r.s)?.name
 text('info',(label&&label!==r.s?label+' · ':'')+(external?'NSE EQ':r.cap+' cap')+(r.marketCap?' · ₹'+fmt(r.marketCap)+' cr':'')+' · '+stamp(r)+(selectedExit?.s===r.s?' · Reviewing '+selectedExit.signal:plan&&r.signal?' · Signal '+r.signal:''))
 $('star').textContent=watch.includes(r.s)?'★':'☆'
 $('star').className=watch.includes(r.s)?'gold':''
 if($('help').open&&lastQuality!==latestReport){lastQuality=latestReport;showQuality()}
 const setup=(selectedExit?.geetha||selectedExit?.breakout)&&selectedExit.s===r.s?selectedExit:r.setup
 text('why',breakout?(setup?[setup.kind,setup.stage,'Pivot ₹'+fmt(setup.pivot),setup.volume==null?'Volume pending':'Volume '+setup.volume.toFixed(2)+'× vs '+setup.period+' bars',setup.pullbackBars?setup.pullbackBars+' bars · Dry-up '+setup.dry.toFixed(2)+'×':'5-bar range '+setup.tight.toFixed(1)+'%',setup.tick?'First observed '+setup.asof+' '+time(setup.tick)+' IST · ₹'+fmt(setup.close):setup.evidence==='daily-high'?setup.asof+' EOD high ₹'+fmt(setup.sessionHigh)+' · Close ₹'+fmt(setup.close):'',setup.checks,setup.sweep?'Support sweep':'',setup.hint].filter(Boolean).join(' · '):'No confirmed setup on this date.'):geetha?(setup?['Rally +'+setup.rally.toFixed(1)+'%', 'Pullback '+setup.pullback.toFixed(1)+'%', 'Final volume '+setup.dry.toFixed(2)+'×','RS +'+setup.rs.toFixed(1)+' pp','DMA '+setup.dma.map(fmt).join(' / '),'52w high '+fmt(setup.high52),setup.volume?'Breakout '+setup.volume.toFixed(2)+'× volume':'Waiting for breakout'].join(' · '):scanReady?'No qualifying breakout or base for this symbol.':geethaMessage(scanG)):external?'Outside the two strategy indices. Chart and watchlist only.':plan?`${r.s} · ${r.industry} · Close ₹${fmt(r.close)} below EMA20 ₹${fmt(r.ema)} · Prior rally +${fmt(r.rally)}% · Five-day range ${fmt(r.spread)}% · Peers +${fmt(r.peer)}% · ${fmt(r.breadth)}% advanced`:r.s+' · '+(scanReady?'No active plan':'Checking daily history'))
 const past=selectedExit?.s===r.s?selectedExit:r.closedToday||null
 if(reviewG)text('info','Review · '+setup.review+' · '+setup.stage+' · Select Latest to return')
 const v=tradeLevels(r,reviewG?setup:plan,past)
 if(breakout&&v&&(past||plan||setup)){
  renderBreakoutBar(past||(reviewG?setup:plan)||setup,v)
 }else if(geetha){
  text('levels',breakout&&setup&&!v?setup.kind+' · Resistance ₹'+fmt(setup.pivot)+' · '+(setup.checks||setup.reason||'Watching'):setup&&v?[
   breakout?setup.kind:'',
   past?past.reason+' ₹'+fmt(past.price):setup.entry?'Open · '+setup.opened:setup.signal?'Confirmed · Next open':'Watching',
   (setup.entry?'Entry ':'Pivot ')+fmt(v.ref), 'SL '+fmt(v.stop),
   (setup.entry?'2R ':'Est. 2R ')+fmt(v.target),setup.third?'3R '+fmt(setup.third):'',setup.partial?'½ booked '+setup.partial:''
  ].filter(Boolean).join('   ·   '):setup?setup.stage+' · Rally +'+setup.rally.toFixed(1)+'% · Pullback '+setup.pullback.toFixed(1)+'% · No entry':scanReady?(breakout?'No breakout setup':'No VWAP - Geetha setup'):geethaMessage(scanG))
 }else if(past?.pattern)text('levels','Pattern only · '+past.signal+' · No verified entry')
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
   a.textContent=displayDate(value);return a
  }))
 }else text('levels',external?(r.stream||watch.includes(r.s)?'Outside strategy universe · '+stamp(r):'☆ Add to watchlist to request live ticks'):scanReady?'No active signal':'Checking history…')
 if(higher()){
  const scope=nativePeriod()?periodName($('tf').value):'Daily overlay'
  if(nativePeriod()&&!setup)text('levels',periodStudy?(periodStudy.partial?'Limited history · No verified current setup':'No active setup'):'Checking completed candles…')
  text('modelName',(breakout?'Breakout Stocks':geetha?'VWAP - Geetha':'EMA20')+' · '+scope)
 }else text('modelName',breakout?'Breakout Stocks':geetha?'VWAP - Geetha':'EMA20 · 1:2')
 dyDesk?.info()
 $('loading').hidden=!!r.bars.length
 if(!r.bars.length)text('loading',chartError||(!fetched||loading?'Loading candles…':'History unavailable · Retrying'))
 draw()
}
const canvas=$('plot').querySelector('canvas'),ctx=canvas.getContext('2d')
let selectedExit=null,chartError='',geometry,drag=null,draft=null,mouseY=0,book=null
const intraday=()=>/^\d+$/.test($('tf').value)
function openingWidth(){
 const pixels=canvas.clientWidth-88
 return pixels>0?Math.max(18,Math.min(65,Math.round(pixels/20))):65
}
function resetView(){
 width=openingWidth()
 periodStudy=null
 pastKey='';pastTrades=[];pastBases=[];reviewG=null
 cancelChart();retryOlder=0;oldest='';text('historyState','')
 closeInk()
 chartData=[];fetched=offset=0;fitPrice();hover=-1;editing=drag=draft=null;chartError=''
}
function saveState(msg,bad=false){
 text('savedState',msg);$('savedState').classList.toggle('red',bad)
}
async function syncDrawings(){
 const key='/api/drawings?symbol='+encodeURIComponent(chosen)+'&interval='+$('tf').value
 if(book?.key!==key){
  closeInk();editing=drag=draft=null
  book={key,items:[],undo:[],redo:[],version:null,checked:0}
  saveState('Opening drawings…')
 }
 const b=book
 if(selection||draft||b.busy||b.failed||Date.now()-b.checked<5000)return
 b.busy=true;b.checked=Date.now()
 try{
  const data=await api(key)
  if(book!==b)return
  if(data.version!==b.version){
   closeInk();editing=null;b.items=data.items;b.version=data.version;b.undo=[];b.redo=[];draft=drag=null;draw()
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
 if($('lockInk').checked)return
 closeInk()
 if(action==='undo')b.redo.push(b.items)
 else{b.undo.push(b.items);if(action==='new')b.redo=[]}
 if(b.undo.length>50)b.undo.shift()
 b.items=items;draw();persist(b)
}
$('undo').onclick=()=>{if(!$('lockInk').checked&&book?.undo.length&&!book.busy&&!book.failed)edit(book.undo.pop(),'undo')}
$('redo').onclick=()=>{if(!$('lockInk').checked&&book?.redo.length&&!book.busy&&!book.failed)edit(book.redo.pop(),'redo')}
$('clear').onclick=()=>{if(book?.items.length&&confirm('Clear all drawings on this symbol and timeframe?'))edit([])}
$('patternScope').onchange=$('tf').onchange=()=>{selectedExit=null;focusDay='';resetView();paint()}
// Time slots are independent of OHLC. A projected slot never enters a study.
function nextSlot(t,tf){
 const d=new Date(t.slice(0,10)+'T00:00:00Z')
 const day=()=>d.toISOString().slice(0,10)
 function advance(){do{d.setUTCDate(d.getUTCDate()+1)}while(d.getUTCDay()%6===0)}
 if(tf==='M'){d.setUTCMonth(d.getUTCMonth()+1,1);if(d.getUTCDay()%6===0)advance();return day()}
 if(tf==='W'){d.setUTCDate(d.getUTCDate()+7-(d.getUTCDay()+6)%7);return day()}
 if(tf==='D'){advance();return day()}
 let m=60*Number(t.slice(11,13))+Number(t.slice(14,16))+Number(tf)
 if(m>=930){advance();m=555}
 return day()+' '+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')
}
function chartWindow(count,width,pct,pan){
 const n=Math.min(count,width)
 const pad=n&&pct?Math.max(1,Math.round(n*pct/(100-pct))):0
 const slots=n+pad
 const offset=Math.max(Math.ceil(-.75*slots)+pad,Math.min(count-n,Math.round(pan)))
 const first=Math.max(0,count-n-offset)
 return {first,slots,offset,empty:Math.max(0,first+slots-count)}
}
function seriesValues(rows,minute,period=9,mode='EMA'){
 let fast,slow,signal,ma,longEMA,rolling=0
 let avg,ha,gain=0,loss=0,total=0,volume=0,sum=0,sq=0,longSum=0
 return rows.map(([t,o,h,l,c,v],i)=>{
  const close=(o+h+l+c)/4,open=ha?(ha[0]+ha[3])/2:(o+c)/2
  ha=[open,Math.max(h,open,close),Math.min(l,open,close),close]
  avg=i?avg+2/51*(c-avg):c
  longEMA=i?longEMA+2/201*(c-longEMA):c
  sum+=c;sq+=c*c;longSum+=c
  if(i>=200)longSum-=rows[i-200][4]
  if(i>=20){const prev=rows[i-20][4];sum-=prev;sq-=prev*prev}
  const mean=sum/20,dev=2*Math.sqrt(Math.max(0,sq/20-mean*mean))
  if(minute&&i&&t.slice(0,10)!==rows[i-1][0].slice(0,10))total=volume=0
  total+=(h+l+c)*v/3;volume+=v
  if(!minute&&i>=20){
   const [,,high,low,end,qty]=rows[i-20]
   total-=(high+low+end)*qty/3;volume-=qty
  }
  if(i){
   const delta=c-rows[i-1][4]
   gain=(i<=14?gain:gain*13/14)+Math.max(delta,0)/14
   loss=(i<=14?loss:loss*13/14)+Math.max(-delta,0)/14
  }
  fast=i?fast+(c-fast)*2/13:c
  slow=i?slow+(c-slow)*2/27:c
  const macd=fast-slow
  if(i>=25)signal=i===25?macd:signal+(macd-signal)*.2
  rolling+=c-(i>=period?rows[i-period][4]:0)
  ma=i?ma+(c-ma)*2/(period+1):c
  return {ma:i+1<period?null:mode==='SMA'?rolling/period:ma,
   macd:i>=25?macd:null,signal:i>=33?signal:null,hist:i>=33?macd-signal:null,ha,ema50:i>=49?avg:null,ema200:i>=199?longEMA:null,sma200:i>=199?longSum/200:null,
   upper:i>=19?mean+dev:null,lower:i>=19?mean-dev:null,average:i>=19?mean:null,
   vwap:volume>0&&(minute||i>=19)?total/volume:null,rsi:i<14?null:gain+loss?100*gain/(gain+loss):50}
 })
}
// Limit the influence of far-away overlays without changing plotted values.
function chartBounds(candles,values,log,fitAll){
 const valid=v=>Number.isFinite(v)&&(!log||v>0)
 const prices=values.filter(valid),bars=candles.filter(valid)
 const low=Math.min(...prices),high=Math.max(...prices)
 if(fitAll||!bars.length)return [low,high]
 const min=Math.min(...bars),max=Math.max(...bars)
 if(log){
  const factor=Math.pow(max/min,.2)
  return [Math.max(low,min/factor),Math.min(high,max*factor)]
 }
 const pad=(max-min)*.2
 return [Math.max(low,min-pad),Math.min(high,max+pad)]
}
function priceTransform(low,high,log,base,scale,limits){
 const map=log?Math.log:x=>x,inverse=log?Math.exp:x=>x
 const min=map(low),max=map(high),mid=(min+max)/2
 const span=Math.max(max-min,log?.005:Math.max(mid*.005,.01))*1.16*scale
 const lo=limits?map(limits[0]):mid-span/2,hi=limits?map(limits[1]):mid+span/2
 return {y:v=>base*(hi-map(v))/(hi-lo),price:py=>inverse(hi-(hi-lo)*py/base)}
}
let manualRange=null,editing=null,full=false
const switches=['macd','customMA','ema','ema50','ema200','sma200','bands','rsi','vol','marks','vwap','magnet','lockInk','showInk','grid','fitOverlays']
function rememberChart(){
 try{
  const prefs={maPeriod:$('maPeriod').value,maType:$('maType').value,future:$('future').value,kind:$('kind').value,scaleMode:$('scaleMode').value}
  for(const k of switches)prefs[k]=$(k).checked
  local?.setItem('chart-preferences-v1',JSON.stringify(prefs))
 }catch{}
}
try{
 const prefs=JSON.parse(local?.getItem('chart-preferences-v1')||'{}')
 for(const id of switches)if(typeof prefs[id]==='boolean')$(id).checked=prefs[id]
 if(Number(prefs.maPeriod)>=2&&Number(prefs.maPeriod)<=500)$('maPeriod').value=prefs.maPeriod
 for(const id of ['maType','future','kind','scaleMode'])if(prefs[id]&&[...$(id).options].some(o=>o.value===prefs[id]))$(id).value=prefs[id]
}catch{}
$('showVolume').checked=$('vol').checked
$('showVolume').onchange=()=>{
 $('vol').checked=$('showVolume').checked
 $('vol').onchange()
}
function fitPrice(){manualRange=null;scale=1}
for(const id of [...switches,'maPeriod','maType','future','kind','scaleMode'])$(id).onchange=()=>{
 if(id==='maPeriod'||id==='maType'){
  $('maPeriod').value=Math.min(500,Math.max(2,Math.round(Number($('maPeriod').value)||9)))
  $('customMA').checked=true
 }
 if(id==='vol')$('showVolume').checked=$('vol').checked
 if(id==='future')offset=0
 if(id==='scaleMode'||id==='marks'||id==='fitOverlays')fitPrice()
 if(id==='marks'&&$('marks').checked)showPast(chosen)
 if(id==='lockInk'||id==='showInk')cancelDrawing()
 rememberChart();draw()
}
function maxState(enable){
 full=enable
 document.body.classList.toggle('chartMax',full)
 $('maximize').textContent=full?'⤢':'⛶'
 $('maximize').title=full?'Exit full screen (Esc)':'Full screen (F)'
 $('maximize').setAttribute('aria-label',$('maximize').title)
 $('maximize').setAttribute('aria-pressed',String(full));draw()
}
$('maximize').onclick=async()=>{
 if(full){
  maxState(false)
  if(document.fullscreenElement)try{await document.exitFullscreen()}catch{}
 }else{
  maxState(true)
  try{await document.documentElement.requestFullscreen()}catch{/* Retain in-page maximize. */}
 }
}
document.addEventListener('fullscreenchange',()=>{if(full&&!document.fullscreenElement)maxState(false)})
$('studies').onclick=()=>$('indicators').showModal()
$('options').onclick=()=>{
 text('rangeError','')
 if(geometry){
  $('floorPrice').value=Math.max(0,geometry.price(geometry.base)).toFixed(2)
  $('ceilPrice').value=geometry.price(0).toFixed(2)
 }
 $('chartOptions').showModal()
}
$('priceRange').onsubmit=e=>{
 e.preventDefault()
 const low=Number($('floorPrice').value),high=Number($('ceilPrice').value)
 if(!Number.isFinite(high)||!(high>low&&low>=0)||($('scaleMode').value==='log'&&low<=0))return text('rangeError','High must exceed low. Log scale needs a positive low.')
 manualRange=[low,high];$('chartOptions').close();draw()
}
$('fitView').onclick=()=>{
 width=openingWidth()
 $('future').value='10';$('fitOverlays').checked=false
 rememberChart();$('latest').click()
}
$('autoScale').onclick=()=>{fitPrice();draw()}
$('goDate').onclick=()=>{
 if(!current?.bars.length)return
 const b=current.bars
 text('jumpHint','Loaded '+b[0][0]+' to '+b.at(-1)[0]+'. Later dates are estimated weekdays without prices.')
 $('jumpDate').min=b[0][0].slice(0,10);let end=b.at(-1)[0]
 for(let j=1;j<Math.floor(Math.min(width,b.length)*.66);j++)end=nextSlot(end,$('tf').value)
 $('jumpDate').max=end.slice(0,10)
 $('jumpDialog').showModal()
}
$('jumpForm').onsubmit=e=>{
 e.preventDefault()
 const bars=current?.bars||[],i=bars.findIndex(b=>b[0].slice(0,10)>=$('jumpDate').value)
 if(!bars.length)return
 const view=chartWindow(bars.length,width,Number($('future').value),0)
 let target=i
 if(i<0){
  let day=bars.at(-1)[0];target=bars.length-1
  while(day.slice(0,10)<$('jumpDate').value&&target<bars.length+view.slots){
   day=nextSlot(day,$('tf').value);target++
  }
 }
 offset=bars.length-Math.min(bars.length,width)-target+Math.round(view.slots*.5)
 hover=-1;fitPrice();$('jumpDialog').close();draw()
 if(geometry)hover=6+(target-chartWindow(bars.length,width,Number($('future').value),offset).first+.5)*geometry.step
 draw()
}
$('ranges').onclick=e=>{
 if(e.target.dataset.count==null)return
 width=Number(e.target.dataset.count)||Math.max(8,current?.bars.length||75)
 $('latest').click()
 if(Number(e.target.dataset.count)===0)extendLeft(true)
}
$('savePng').onclick=()=>{
 if(!geometry)return
 const out=document.createElement('canvas'),d=devicePixelRatio||1
 out.width=canvas.width;out.height=canvas.height+Math.round(d*40)
 const g=out.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,out.width,out.height)
 g.fillStyle='#102644';g.font='600 '+14*d+'px sans-serif'
 g.fillText('SwingLens   /   '+chosen+'   ·   '+$('tf').selectedOptions[0].text+'   ·   '+$('kind').value+'   ·   '+geometry.a[0][0]+' – '+geometry.a.at(-1)[0],14*d,25*d)
 g.drawImage(canvas,0,40*d)
 const a=document.createElement('a');a.href=out.toDataURL('image/png');a.download=chosen+'-'+$('tf').value+'.png';a.click()
}
function cancelDrawing(){closeInk();drag=draft=editing=null;draw()}
document.addEventListener('keydown',e=>{
 if(!current||$('workspace').hidden||document.querySelector('dialog[open]')||e.target.closest('input,select,textarea'))return
 if(e.key==='Escape'){
  if(selection||draft||drag||$('tool').value!=='pan'){$('tool').value='pan';cancelDrawing()}
  else if(full)$('maximize').click()
  return
 }
 if(e.ctrlKey||e.metaKey||e.altKey)return
 if(selection&&e.key==='Delete'){e.preventDefault();$('inkDelete').click();return}
 if(e.key.toLowerCase()==='f')$('maximize').click()
 else if(e.key==='Home')$('latest').click()
 else if(e.key==='+'||e.key==='=')zoom(.8)
 else if(e.key==='-')zoom(1.25)
 else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){offset+=e.key==='ArrowLeft'?3:-3;draw();if(e.key==='ArrowLeft'&&geometry?.first===0)extendLeft()}
 else return
 e.preventDefault()
})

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
 const volume=$('tf').value==='D'&&Number.isFinite(r.dayVolume)?r.dayVolume:0
 if(key===last[0]){
  if(volume>0)last[5]=Math.max(last[5],volume)
  last[6]+=(p-last[4])*2/21;last[4]=p;last[2]=Math.max(last[2],p);last[3]=Math.min(last[3],p)
 }else{
  bars.push([key,p,p,p,p,volume,last[6]+(p-last[6])*2/21,true])
  if(offset>0)offset++
 }
}
let studyMemo
function chartStudies(bars,period,mode){
 const tail=bars.at(-1)
 const key=[period,mode,intraday(),bars.length,...tail].join('|')
 if(studyMemo?.bars!==bars||studyMemo.key!==key)
  studyMemo={bars,key,values:seriesValues(bars,intraday(),period,mode)}
 return studyMemo.values
}
// A change calculated at a daily close takes effect at the next session.
function stopSegments(t,start,finish,pos){
 let value=(t.geetha||t.breakout)?t.support:t.entry*.93
 const result=[]
 for(const [day,stop] of t.trail||[]){
  const next=pos.get(day)+1
  if(!Number.isFinite(next)||next>finish)continue
  if(next>start)result.push([start,next-1,value])
  start=Math.max(start,next);value=stop
 }
 result.push([start,finish,value])
 return result
}
// Price-only outlines use closed candles and never feed either strategy.
const outlineCache=new WeakMap()
function priceOutlines(bars,through){
 const old=outlineCache.get(bars)
 if(old&&old.through===through&&old.length===bars.length)return old.results
 const results=[]
 for(let i=15;i+5<bars.length&&bars[i+5][0]<=through;i++){
  const peak=bars[i]
  if(bars.slice(i-5,i+6).some(b=>b[2]>peak[2]))continue
  let j=i-1
  for(let k=Math.max(0,i-32);k<i;k++)if(bars[k][3]<bars[j][3])j=k
  const rally=100*(peak[2]/bars[j][3]-1)
  if(rally<15||i-j<4)continue
  let last=i,low=peak[2]
  for(let k=i+1;k<=i+44&&k<bars.length&&bars[k][0]<=through;k++){
   if(bars[k][4]>peak[2]||bars[k][3]<peak[2]*.7)break
   low=Math.min(low,bars[k][3]);last=k
  }
  if(last-i<5||low>.98*peak[2])continue
  results.push({priceOnly:true,stage:'Base',start:[bars[j][0],bars[j][3]],peak:[peak[0],peak[2]],
   days:i-j,rally,asof:bars[last][0],support:low,pivot:peak[2],waves:[]})
 }
 outlineCache.set(bars,{through,length:bars.length,results})
 return results
}
function visibleBases(records,pos,count,current){
 const ranked=[]
 for(const p of records){
  if(!p?.start||!p.peak)continue
  const lo=pos.get(p.start[0]),peak=pos.get(p.peak[0]),hi=pos.get(p.signal||p.asof)
  if(![lo,peak,hi].every(Number.isFinite)||hi<0||lo>=count)continue
  const score=p===current?6:p.opened?5:p.signal?4:p.priceOnly?0:p.stage==='Ready'?3:p.stage==='Consolidation'?2:1
  ranked.push({p,lo,peak,hi,score})
 }
 ranked.sort((a,b)=>b.score-a.score||b.hi-a.hi||b.p.rally-a.p.rally)
 const picked=[]
 for(const item of ranked){
  if(picked.some(q=>item.lo<=q.hi&&q.lo<=item.hi))continue
  picked.push(item)
 }
 return picked
}
function bucket(day,tf){
 if(tf==='M')return day.slice(0,7)
 return Math.floor((Date.parse(day)/86400000+3)/7)
}
// Hit-test the same screen-space segments we paint, including log price scales.
function nearSegment(px,py,x1,y1,x2,y2,tolerance){
 if(px<Math.min(x1,x2)-tolerance||px>Math.max(x1,x2)+tolerance||
    py<Math.min(y1,y2)-tolerance||py>Math.max(y1,y2)+tolerance)return
 const dx=x2-x1,dy=y2-y1
 const t=Math.max(0,Math.min(1,((px-x1)*dx+(py-y1)*dy)/(dx*dx+dy*dy||1)))
 const x=x1+t*dx,y=y1+t*dy,gap=Math.hypot(px-x,py-y)
 if(gap<=tolerance)return {x,y,gap}
}
// Shared canvas typography for strategy views, comparisons, and options.
const slChartInk=Object.freeze({
 callout:'bold 14px "Segoe UI", sans-serif',font:'bold 14px "Segoe UI", sans-serif',paper:'#fffffff0',axis:'#374861',
 rally:'#0b9279',support:'#2663b8',pivot:'#2563bc',resistance:'#8a54c5',
 entry:'#6d49be',target:'#008661',stop:'#be2847'
})
function slTagColor(name,fallback){
 const key=String(name).replace(/^Past |^Est\.?(?: |$)/,'')
 if(/^Rally\b/.test(key))return slChartInk.rally
 if(/^Support\b/.test(key))return slChartInk.support
 if(/^(Resistance|Trendline)\b/.test(key))return slChartInk.resistance
 if(/^Pivot\b/.test(key))return slChartInk.pivot
 if(/^Entry\b/.test(key))return slChartInk.entry
 if(/^(Target|2R|3R)\b/.test(key))return slChartInk.target
 if(/^(SL|Stop|Trail SL)\b/.test(key))return slChartInk.stop
 return fallback
}
const chartColors={up:'#089981',down:'#f23645',grid:'#f0f3fa',axis:slChartInk.axis,cross:'#758696',
 ema20:'#2962ff',ema50:'#ff9800',ema200:'#7e57c2',sma200:'#37474f',vwap:'#00897b'}
// Price annotations use CSS pixels. Keep text clear of the full wick,
 // including when the chart is panned, rescaled or switched to Heikin Ashi.
function slPlaceTags(tags,rects,end,base,measure){
 const placed=[]
 const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
 const priority=t=>/^Past Base /.test(t)?1:/^(Entry|Exit|SL|2R|Target|Breakout|Retest|EMA dip|Early breakout|Base [0-9])/.test(t)?0:/^Past /.test(t)?2:1
 const intersects=(q,l,t,r,b)=>q.l<r&&q.r>l&&q.t<b&&q.b>t
 for(const [title,ax,ay,color] of tags.slice().sort((a,b)=>priority(a[0])-priority(b[0])).slice(0,36)){
  if(!Number.isFinite(ax+ay)||ax<0||ay<0||ax>end||ay>base)continue
  const w=measure(title)+14
  if(w>end-8||base<28)continue
  const below=/^(Support|SL|Retest|Entry|Sweep|Base [0-9])/.test(title)
  let best=null
  for(let d=0;d<=Math.max(end,base);d+=22){
   if(best&&d>best.cost+35)break
   const tryBox=(dx,dy)=>{
    const l=clamp(ax+dx-w/2,4,end-w-4),r=l+w
    const t=clamp(ay+dy-10,4,base-24),b=t+20
    const sx=clamp(ax,l,r),sy=clamp(ay,t,b)
    const dist=Math.hypot(sx-ax,sy-ay)
    if(dist<24||best&&dist>=best.cost)return
    if(placed.some(q=>intersects(q,l-5,t-4,r+5,b+4)))return
    let cost=dist+((below?sy<ay:sy>ay)?16:0)+Math.abs(dx)*.04
    for(const q of rects){
     if(q.l>Math.max(r,ax)+5)break
     if(q.r<Math.min(l,ax)-5)continue
     if(intersects(q,l-4,t-5,r+4,b+5))return
     if(Math.abs(sx-ax)>8){
      const f=((q.l+q.r)/2-ax)/(sx-ax),y=ay+(sy-ay)*f
      if(f>.02&&f<1&&y>=q.t&&y<=q.b)cost+=7
     }
    }
    for(const q of placed){
     for(let i=1;i<=5;i++){
      const xx=ax+(sx-ax)*i/6,yy=ay+(sy-ay)*i/6
      if(xx>=q.l&&xx<=q.r&&yy>=q.t&&yy<=q.b){cost+=75;break}
     }
    }
    if(!best||cost<best.cost)best={title,color,ax,ay,sx,sy,l,t,r,b,cost}
   }
   for(const sign of [1,-1]){
    const h=sign*(36+d),v=sign*(w/2+30+d)
    tryBox(0,h);tryBox(v,0)
    for(const side of [1,-1]){
     tryBox(side*(w/2+19+d*.7),h*.8)
     tryBox(v,side*20)
     tryBox(side*(w/2+8),h)
    }
   }
  }
  if(best)placed.push(best)
  if(placed.length>=32)break
 }
 return placed
}
function slPaintTags(ctx,tags,rects,end,base){
 if(!tags.length)return
 ctx.save();ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip()
 ctx.font=slChartInk.callout;ctx.textAlign='left';ctx.textBaseline='middle';ctx.setLineDash([])
 const placed=slPlaceTags(tags,rects,end,base,t=>ctx.measureText(t).width)
 for(const {ax,ay,sx,sy,color} of placed){
  const length=Math.hypot(ax-sx,ay-sy),u=(ax-sx)/length,v=(ay-sy)/length
  const tx=ax-u*4,ty=ay-v*4
  ctx.strokeStyle=color;ctx.lineWidth=1.2;ctx.lineCap='round'
  ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(tx,ty)
  ctx.moveTo(tx-6*u+3*v,ty-6*v-3*u);ctx.lineTo(tx,ty);ctx.lineTo(tx-6*u-3*v,ty-6*v+3*u);ctx.stroke()
 }
 ctx.lineJoin='round';ctx.lineWidth=2;ctx.strokeStyle='#ffffffeb'
 for(const {l,t,title,color} of placed){
  ctx.strokeText(title,l+7,t+10)
  ctx.fillStyle=color;ctx.fillText(title,l+7,t+10)
 }
 ctx.restore()
 return placed
}
function draw(){
 $('patternKey').hidden=true
 $('tradeReview').hidden=true
 const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio||1
 const occupied=dyDesk?.active()&&$('marks').checked?[]:null
 geometry=null
 if(w<110||h<95)return
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h)
 if(!current?.bars.length){text('ohlc','');text('rightSpace','');return}
 const r=current,all=r.bars
 liveBar(r)
 const n=Math.min(width,all.length)
 if(focusDay&&!intraday()&&all.length){
  const at=all.findIndex(b=>b[0]===focusDay)
  // Keep a historical signal in view without panning beyond the latest candle.
  if(at>=0)offset=Math.max(0,all.length-n-Math.max(0,at-Math.floor(n*.35)))
  else text('notice','Entry candle is outside the available history.')
  focusDay=''
 }
 const view=chartWindow(all.length,width,Number($('future').value),offset)
 offset=view.offset
 const {first,slots,empty}=view,tf=$('tf').value
 const a=all.slice(first,first+slots),dates=a.map(b=>b[0])
 const end=w-76,bottom=h-24,rs=$('rsi').checked,vol=$('vol').checked
 const mc=$('macd').checked,panes=Number(rs)+Number(mc)
 const paneHeight=panes===2?bottom*.185:bottom*.225
 const volumeEnd=bottom-paneHeight*panes,base=volumeEnd*(vol?.82:1)
 const step=(end-12)/slots,x=i=>6+(i+.5)*step
 const pos=new Map(all.map((b,i)=>[b[0],i-first]))
 // Daily overlays retain the actual event dates and price levels.
 // Resolve dates into their own calendar buckets, including holiday weeks.
 if(higher()&&!nativePeriod()){
  const keys=new Map(all.map((b,i)=>[bucket(b[0],tf),i-first]))
  const get=pos.get.bind(pos)
  pos.get=d=>get(d)??(d&&keys.get(bucket(d,tf)))
  pos.has=d=>Number.isFinite(pos.get(d))
 }
 let future=all.at(-1)[0]
 for(let i=0;i<empty;i++){future=nextSlot(future,tf);pos.set(future,dates.length);dates.push(future)}
 const projected=empty?'≈ '+chartTime(dates.at(-1))+' · Estimated dates':''
 if($('rightSpace').textContent!==projected)text('rightSpace',projected)
 const ha=$('kind').value==='Heikin Ashi',area=$('kind').value==='Area'
 const overlays=[['ema50',chartColors.ema50,'EMA 50'],['ema200',chartColors.ema200,'EMA 200'],['sma200',chartColors.sma200,'SMA 200'],['vwap',chartColors.vwap,'VWAP']].filter(([key])=>$(key).checked)
 if($('bands').checked)overlays.push(['upper','#38a7b0','BB+'],['lower','#38a7b0','BB−'],['average','#477482','Basis'])
 const period=Math.min(500,Math.max(2,Math.round(Number($('maPeriod').value)||9)))
 if($('customMA').checked)overlays.push(['ma','#d81b60',$('maType').value+' '+period])
 const studies=(ha||rs||mc||overlays.length)?chartStudies(all,period,$('maType').value).slice(first,first+a.length):[]
 const pastVisible=!intraday()&&!reviewG&&$('marks').checked?verifiedTrades(r.s,[...pastTrades,...(nativePeriod()?[]:events)].filter(t=>(breakout?!!t.breakout:geetha?!!t.geetha:!t.geetha&&!t.breakout))):[]
 const visible=day=>pos.has(day)&&pos.get(day)>=0&&pos.get(day)<a.length
 const ex=selectedExit?.s===r.s?selectedExit:r.closedToday||null
 const historical=ex||reviewG?[]:pastVisible.filter(t=>t.day&&t.signal!==r.signal&&pos.get(t.opened)<a.length&&pos.get(t.day)>=0)
 const detailed=!dyDesk?.active()&&!intraday()&&$('marks').checked
 const v=ex?.pattern?null:tradeLevels(r,r.signal?r:null,ex)
 const active=ex||r
 const trades=historical.slice()
 if(detailed&&active.opened&&active.entry&&pos.get(active.opened)<a.length&&(!active.day||pos.get(active.day)>=0))trades.push(active)
 const levels=!dyDesk?.active()&&$('marks').checked&&v&&(!detailed||!active.opened)&&(!offset||visible(r.signal)||visible(r.setup?.asof))?
  [[v.estimate?(geetha?'Pivot':'Ref'):'Entry',v.ref,'#245cb0'],[geetha?(v.estimate?'Est 2R':'Target 2R'):v.estimate?'Est Tgt':'Target',v.target,'#008465'],[v.estimate?'Est SL':'SL',v.stop,'#ca3a45']]:[]
 if(levels.length&&v.maxEntry){
  levels[0][0]='Entry min'
  levels.push(['Entry max',v.maxEntry,'#245cb0'],['3R ref',v.third,'#008465'])
 }
 const candles=a.flatMap(b=>[b[2],b[3]])
 if(ha)for(const study of studies)candles.push(study.ha[1],study.ha[2])
 const vals=[...candles]
 for(const t of trades){
  const lv=tradeLevels(r,null,t)
  vals.push(lv.ref,lv.target,(t.geetha||t.breakout)?t.support:lv.stop)
  if(t.third)vals.push(t.third)
  if(t.price&&t.day)vals.push(t.price)
 }
 if($('ema').checked)vals.push(...a.map(b=>b[6]))
 if(scale===1&&(offset===0||ex||a.some(b=>b[0]===r.opened)))vals.push(...levels.map(l=>l[1]))
 for(const study of studies){
  for(const [key] of overlays)if(study[key]!=null)vals.push(study[key])
 }
 const log=$('scaleMode').value==='log'
 const [lo,hi]=chartBounds(candles,vals,log,reviewG||ex||$('fitOverlays').checked)
 const extra=scale===1&&!manualRange?dyDesk?.prices?.(a)||[]:[]
 const low=Math.min(lo,...extra),high=Math.max(hi,...extra)
 let transform=priceTransform(low,high,log,base,scale,manualRange)
 // A fixed price pan can become unrelated to the next set of visible candles.
 if(!a.some(b=>transform.y(b[2])<=base&&transform.y(b[3])>=0)){
  fitPrice()
  transform=priceTransform(low,high,log,base,1,null)
 }
 const {y,price}=transform
 const index=px=>Math.max(0,Math.min(slots-1,Math.floor((px-6)/step)))
 const inspect=hover>=0&&hover<=end&&mouseY>=0&&mouseY<=base&&!drag&&!draft&&!selection&&!pinch
 const hits=new Map()
 let shape=null
 geometry={price,index,step,a,end,base,dates,handles:[],shapes:[],first,slots}
 $('autoScale').setAttribute('aria-pressed',String(!manualRange&&scale===1))
 ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)
 if(empty){
  const split=x(a.length)-step/2
  ctx.fillStyle='#f8faff';ctx.fillRect(split,0,end-split,bottom)
  line(split,0,split,bottom,'#adc3e1',[3,4])
 }
 ctx.font=slChartInk.font;ctx.lineWidth=1
 function line(x1,y1,x2,y2,c,dash=[],name=''){
  if(occupied&&(name||shape))occupied.push({l:Math.min(x1,x2),r:Math.max(x1,x2),t:Math.min(y1,y2),b:Math.max(y1,y2)})
  if(inspect&&name){
   const hit=nearSegment(hover,mouseY,x1,y1,x2,y2,6)
   if(hit&&hit.y>=0&&hit.y<=base&&hit.gap<(hits.get(name)?.gap??Infinity))
    hits.set(name,{...hit,name,color:c})
  }
  if(shape)shape.lines.push([x1,y1,x2,y2])
  ctx.beginPath();ctx.strokeStyle=c;ctx.setLineDash(dash);ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([])
 }
 function whiteTag(x,y,width,height){
  ctx.save()
  ctx.fillStyle=slChartInk.paper;ctx.fillRect(x,y,width,height)
  ctx.restore()
 }
 function label(s,px,py,c,axis=false){
  const len=ctx.measureText(s).width+10
  px=Math.max(0,Math.min(w-len,px));py=Math.max(9,Math.min(h-9,py))
  if(!axis)occupied?.push({l:px,r:px+len,t:py-8,b:py+8})
  if(shape)shape.label=[px,py-8,len,16]
  if(axis){
   ctx.fillStyle=c;ctx.fillRect(px,py-8,len,16);ctx.fillStyle='#fff'
  }else{
   ctx.save();ctx.lineJoin='round';ctx.lineWidth=2;ctx.strokeStyle='#ffffffeb'
   ctx.strokeText(s,px+5,py+4);ctx.restore()
   ctx.fillStyle=shape?'#242936':slTagColor(s,c)
  }
  ctx.fillText(s,px+5,py+4)
 }
 const maxVol=Math.max(1,...a.map(b=>b[5]))
 for(let i=0;i<6;i++){
  const gy=10+i*(base-20)/5
  if($('grid').checked)line(0,gy,end,gy,chartColors.grid);ctx.fillStyle=chartColors.axis;ctx.fillText(fmt(price(gy)),end+5,gy+4,69)
 }
 ctx.save();ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip()
 if(area){
  const fill=ctx.createLinearGradient(0,0,0,base);fill.addColorStop(0,'#2962ff55');fill.addColorStop(1,'#2962ff04')
  ctx.beginPath();ctx.moveTo(x(0),base);a.forEach((b,i)=>ctx.lineTo(x(i),y(b[4])));ctx.lineTo(x(a.length-1),base);ctx.fillStyle=fill;ctx.fill()
 }
 a.forEach(([t,o,hi,lo,c,v,ema],i)=>{
  if(ha)[o,hi,lo,c]=studies[i].ha
  const px=x(i),color=c>=o?chartColors.up:chartColors.down,size=Math.max(1,step*.64)
  if($('grid').checked&&i%Math.ceil(95/step)===0)line(px,0,px,base,chartColors.grid)
  if($('kind').value==='Line'||area){
   if(i)line(x(i-1),y(a[i-1][4]),px,y(c),'#2962ff')
  }else{
   line(px,y(hi),px,y(lo),color)
   if($('kind').value==='OHLC'){line(px-size/2,y(o),px,y(o),color);line(px,y(c),px+size/2,y(c),color)}
   else{ctx.fillStyle=color;ctx.fillRect(px-size/2,y(Math.max(o,c)),size,Math.max(1,Math.abs(y(o)-y(c))))}
  }
  if(i&&$('ema').checked)line(x(i-1),y(a[i-1][6]),px,y(ema),chartColors.ema20,[],'EMA 20')
 })
 for(const [key,color,name] of overlays){
  for(let i=1;i<studies.length;i++)if(studies[i-1][key]!=null&&studies[i][key]!=null)
   line(x(i-1),y(studies[i-1][key]),x(i),y(studies[i][key]),color,[],name)
 }
 // Consolidate successive observations of one impulse. A confirmed
 // breakout takes priority over the earlier developing base on the chart.
 const callouts=[]
 const breakoutDrawings=[]
 if(detailed&&breakout){
  const now=ex||r.setup
  const ranked=pastBases.filter(t=>t.breakout&&t.s===r.s)
   .sort((a,b)=>Number(b.stage==='Breakout Soon')-Number(a.stage==='Breakout Soon')||b.asof.localeCompare(a.asof))
  const candidates=reviewG||ex?[now]:[now,...pastVisible.slice().reverse(),...ranked]
  for(const p of candidates){
   if(!p?.breakout||p.s!==r.s||!pos.has(p.start[0])||!pos.has(p.asof))continue
   const i=pos.get(p.start[0]),j=pos.get(p.asof)
   if(i>=a.length||j<0)continue
   if(p!==now&&!p.signal&&breakoutDrawings.length>=3&&step>=5)continue
   if(breakoutDrawings.some(q=>q.asof===p.asof||(!p.signal&&q.start[0]<=p.asof&&q.asof>=p.start[0])))continue
   breakoutDrawings.push(p)
  }
  ctx.save()
  ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip()
  const px=t=>x(pos.get(t)),ink=slChartInk.pivot,wine=slChartInk.resistance,teal=slChartInk.rally
  function note(caption,at,py,color){
   callouts.push([caption,at,py,slTagColor(caption,color)])
  }
  // Sparse charts can still show a prior range. It is never an entry,
  // breakout event or an input to the screener.
  if(nativePeriod()&&!reviewG&&!breakoutDrawings.length&&periodStudy?.closedThrough){
   const closed=a.filter(b=>b[0]<=periodStudy.closedThrough)
   if(closed.length>=7){
    const window=closed.slice(-13,-1)
    const hi=window.reduce((u,b)=>b[2]>u[2]?b:u)
    const lo=window.reduce((u,b)=>b[3]<u[3]?b:u)
    const right=px(closed.at(-1)[0])
    for(const [bar,key,name] of [[hi,2,'Resistance'],[lo,3,'Support']]){
     const at=px(bar[0]),py=y(bar[key])
     line(at,py,right,py,slTagColor(name,'#718397'),[4,4])
     note(name+' '+fmt(bar[key]),(at+right)/2,py,'#51687d')
    }
    $('patternKey').hidden=false
   }
  }
  for(const p of breakoutDrawings){
   const left=px(p.start[0]),right=px(p.asof),top=y(p.pivot)
   const last=Math.min(end,right+(p===now&&!p.signal?step*3:0))
   const mid=(Math.max(0,left)+Math.min(end,right))/2
   const low=y(p.support),box=p.box?px(p.box)-step/2:0
   if(p.box){
   ctx.fillStyle='#189a9b15'
   ctx.fillRect(box,y(p.boxHigh),right-step/2-box,low-y(p.boxHigh))
   ctx.strokeStyle='#13877d';ctx.lineWidth=1
   ctx.strokeRect(box,y(p.boxHigh),right-step/2-box,low-y(p.boxHigh))
   }
   if(!p.lines.length)line(left,top,last,top,slChartInk.resistance,[],'Resistance')
   if(!p.lines.length&&!p.curves.length){
    const floor=y(p.floor??p.support)
    ctx.fillStyle='#0f85631a';ctx.fillRect(left,floor-3,last-left,6)
    line(left,floor,last,floor,slChartInk.support,[4,3],'Support')
   }
   for(const [d1,v1,d2,v2] of p.lines)line(px(d1),y(v1),px(d2),y(v2),ink,[],p.kind||'Trendline')
   let floor=low
   for(const [d1,v1,d2,v2,d3,v3] of p.curves){
    const bottom=y(v2)+6
    floor=Math.max(floor,bottom)
    ctx.beginPath();ctx.moveTo(px(d1),y(v1)+5)
    ctx.quadraticCurveTo((px(d1)+px(d2))/2,bottom,px(d2),bottom)
    ctx.quadraticCurveTo((px(d2)+px(d3))/2,bottom,px(d3),y(v3)+5)
    ctx.setLineDash([4,3]);ctx.strokeStyle=wine;ctx.lineWidth=1.6;ctx.stroke();ctx.setLineDash([])
   }
   if(step>=5||p===now||hover>=0&&hover>=left&&hover<=right){
    note(p.kind,mid,floor,ink)
    const roof=p.lines.length?Math.min(top,y(p.lines[0][1])):top
    note((p.lines.length?'Trendline ':'Resistance ')+fmt(p.pivot),mid,roof,wine)
    if(p.kind!=='Tight range'&&p.tight<=6&&right<end&&right-left>160)note('Tight range',box,low,teal)
   }
   if(step>=5&&p.sweep&&visible(p.sweep[0]))note('Sweep',px(p.sweep[0]),y(p.sweep[1]),wine)
   if(step>=5&&p.retest&&visible(p.retest[0])){
    const at=px(p.retest[0])
    ctx.fillStyle='#087c6920';ctx.fillRect(right,top-5,at-right+step,10)
    line(right,top,at,top,teal,[3,3]);note('Retest',at,top,teal)
   }
   if(p.hint&&step>=6&&p.swings.every(([t])=>pos.has(t))){
    const letters=p.swings.length===6?'012345':p.swings.length===5?'XABCD':'ABCD'
    p.swings.forEach(([t,v],idx)=>{
     if(idx)line(px(p.swings[idx-1][0]),y(p.swings[idx-1][1]),px(t),y(v),'#8057a7',[3,3])
     if(visible(t))note(letters[idx],px(t),y(v),'#8057a7')
    })
    note(p.hint,mid,top-38,'#8057a7')
   }
  }
  ctx.restore()
 }

 if(detailed&&geetha&&!breakout){
  const primary=ex||r.setup
  const records=[primary]
  if(!reviewG&&!ex){
   records.push(...pastVisible,...pastBases.filter(p=>p.s===r.s&&p.geetha))
   const through=nativePeriod()?periodStudy?.closedThrough:higher()?null:rawDesk?.lens?.asof
   if(through)records.push(...priceOutlines(all,through))
  }
  const picks=visibleBases(records,pos,a.length,primary)
  const cursor=hover<0?-1:index(hover)
  const hit=cursor>=0&&cursor<a.length?picks.find(q=>q.lo<=cursor&&cursor<=q.hi):null
  const focus=hit||picks[0]
  geometry.bases=picks
   $('patternKey').hidden=!picks.some(q=>q.p.priceOnly)
  ctx.save();ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip()
  ctx.font=slChartInk.font
  for(const q of picks){
   const {p,lo,hi,peak}=q
   const left=x(lo),right=x(peak),last=x(hi)
   const high=p.peak[1],low=p.start[1]
   const floor=p.waves?.length?Math.min(...p.waves.map(w=>w[2])):p.support
   const tinted=p.priceOnly
   const blue=tinted?'#718397':slChartInk.rally,teal=tinted?'#718397':slChartInk.support
   const accent=q===focus&&(step>=5||hit===q)
   const full=accent&&!tinted
   const mark=tinted?[3,4]:[]
   ctx.lineWidth=accent?1.5:1
   // One rising leg per impulse. No stacked measurement boxes.
   line(left,y(low),right,y(high),blue,mark,'Rally')
   if(p.stage!=='Rally'&&last>right){
    if(full){
     ctx.fillStyle='#198d840b'
     ctx.fillRect(right,y(high),last-right,y(floor)-y(high))
    }
    const anchor=p.resistance
    const ai=anchor&&pos.get(anchor[0])
    const slope=ai>peak?(anchor[1]-high)/(ai-peak):0
    const roof=high+slope*(hi-peak)
    line(right,y(high),last,y(roof>floor?roof:high),tinted?blue:slChartInk.resistance,mark,'Resistance')
    line(right,y(floor),last,y(floor),teal,[3,3],'Support')
    if(full)for(const [from,at,pr,to] of p.waves||[]){
     const bottom=y(pr)+4
     ctx.beginPath();ctx.moveTo(x(pos.get(from)),bottom-10)
     ctx.quadraticCurveTo(x(pos.get(at)),bottom+10,x(pos.get(to)),bottom-10)
     ctx.strokeStyle=teal;ctx.stroke()
    }
    if(full&&p.pivot&&p.pivot>floor&&p.pivot<=high*1.05){
     line(Math.max(right,last-step*5),y(p.pivot),last,y(p.pivot),teal)
    }
   }
   if(peak>=0&&peak<a.length){
    ctx.beginPath();ctx.arc(right,y(high),accent?3:2,0,Math.PI*2);ctx.fillStyle=blue;ctx.fill()
   }
   if(accent&&!p.opened&&peak>=0&&peak<a.length){
    const caption=(tinted?'Price only · ':'')+'+'+p.rally.toFixed(1)+'% · '+p.days+' bars'
    callouts.push([caption,right,y(high),blue])
   }
   if(hit===q&&!p.opened){
    const baseLine=p.stage==='Rally'?'':'\nBase −'+(100*(1-floor/high)).toFixed(1)+'%   ·   Low ₹'+fmt(floor)+'   ·   Pivot ₹'+fmt(p.pivot)
    text('tradeReview',(tinted?'Price only · No signal':p.stage)+'   ·   '+p.start[0]+' → '+(p.signal||p.asof)+'\nRally +'+p.rally.toFixed(1)+'%   ·   '+p.days+' bars'+baseLine)
    $('tradeReview').style.left=hover>end/2?'10px':'auto'
    $('tradeReview').style.right=hover>end/2?'auto':'78px'
    $('tradeReview').hidden=false
   }
  }
  ctx.restore()
 }
 if(detailed&&!geetha&&!ex?.pattern)for(const t of [...historical,active]){
  const signal=pos.get(t.signal)
  if(signal!=null&&signal>=0&&signal<a.length){
   const idx=signal+first
   if(tf==='D'&&idx>=26){
    const baseBars=all.slice(idx-5,idx)
    const ceiling=Math.max(...baseBars.map(b=>b[2])),floor=Math.min(...baseBars.map(b=>b[3]))
    const left=Math.max(6,x(signal-5)-step/2),right=x(signal)-step/2
    ctx.fillStyle='#2468ba15';ctx.fillRect(left,y(ceiling),right-left,y(floor)-y(ceiling))
    for(const level of [ceiling,floor])line(left,y(level),right,y(level),'#476de2',[3,2])
    if(signal>=6)line(x(Math.max(0,signal-26)),y(all[Math.max(first,idx-26)][4]),x(signal-6),y(all[idx-6][4]),'#008465')
   }
  }
 }
 const items=$('showInk').checked&&!reviewG?[...(book?.items||[])]:[]
 if(selection?.copy)items[selection.item]=selection.copy
 if(editing&&draft)items[editing.item]=draft
 else if(draft)items.push(draft)
 // Keep projected anchors when sessions shift for a holiday.
 function slotFor(t){
  if(pos.has(t))return pos.get(t)
  if(t<all[0][0])return NaN
  if(t<all.at(-1)[0])return all.findIndex(b=>b[0]>=t)-first
  let stepIndex=all.length-first+empty-1
  let next=future
  for(let i=0;i<1100&&next<t;i++){next=nextSlot(next,tf);stepIndex++}
  return next>=t?stepIndex:NaN
 }
 for(const [itemIndex,item] of items.entries()){
  const pts=item.points.map(([t,v])=>[x(slotFor(t)),y(v)])
  if(pts.some(p=>!Number.isFinite(p[0])))continue
  shape={item:itemIndex,lines:[]}
  geometry.shapes.push(shape)
  if((selection?.item===itemIndex||['edit','erase'].includes($('tool').value))&&!$('lockInk').checked){
   pts.forEach(([px,py],index)=>{
    if(index&&['date','level','note'].includes(item.type))return
    if(item.type==='pen'&&index!==0&&index!==pts.length-1)return
    geometry.handles.push({item:itemIndex,index,px,py})
    ctx.fillStyle='#fff';ctx.strokeStyle=item.color;ctx.beginPath();ctx.arc(px,py,5,0,2*Math.PI);ctx.fill();ctx.stroke()
   })
  }
  const [u,v]=pts[0],[j,k]=pts.at(-1),c=item.color
  switch(item.type){
   case 'line':line(u,v,j,k,c,[],'Trendline');break
   case 'ray':{const dx=j>=u?end:0;line(u,v,dx,v+(dx-u)*(k-v)/(j-u||1),c,[],'Ray');break}
   case 'level':line(0,v,end,v,c,[],'Horizontal');label(fmt(price(v)),5,v,c);break
   case 'date':line(u,0,u,bottom,c);break
   case 'box':shape.lines.push([u,v,j,v],[j,v,j,k],[j,k,u,k],[u,k,u,v]);ctx.strokeStyle=c;ctx.strokeRect(u,v,j-u,k-v);ctx.fillStyle=c+'18';ctx.fillRect(u,v,j-u,k-v);break
   case 'fib':for(const f of [0,.236,.382,.5,.618,.786,1]){
    const z=k+(v-k)*f;line(u,z,j,z,c,[4,3]);ctx.fillStyle=c;ctx.fillText(f+'  '+fmt(price(z)),Math.min(u,j),z-3)
   }break
   case 'pen':pts.slice(1).forEach(([px,py],i)=>line(...pts[i],px,py,c));break
   case 'measure':line(u,v,j,k,c);label(((price(k)/price(v)-1)*100).toFixed(2)+'% · '+Math.round(Math.abs(j-u)/step)+' bars',j,k,c);break
   case 'note':label(item.text||'Text',u,v,c);break
  }
  shape=null
 }
 ctx.restore()
 if(vol){
  line(0,base,end,base,'#91a5b544')
  ctx.fillStyle='#526579';ctx.fillText('Vol',end+6,base+13)
 }
 if(vol)a.forEach((b,i)=>{
  const vh=Math.max(0,volumeEnd-base-6)*b[5]/maxVol,size=Math.max(1,step*.64)
  ctx.fillStyle=b[4]>=b[1]?chartColors.up+'72':chartColors.down+'72';ctx.fillRect(x(i)-size/2,volumeEnd-vh,size,b[5]>0?Math.max(1,vh):0)
 })
 if(vol)for(const p of breakoutDrawings){
  if(!visible(p.asof)||p.volume==null||p.volume<1.4||step<5&&p!==r.setup)continue
  const j=pos.get(p.asof),px=x(j),top=volumeEnd-(volumeEnd-base-6)*a[j][5]/maxVol
  const ty=Math.max(base+10,top-14)
  line(px,top,px,ty,'#087c69')
  label('Vol '+p.volume.toFixed(1)+'×',Math.min(end-75,px-25),ty,'#087c69')
 }
 if(rs){
  const ry=v=>volumeEnd+paneHeight*(1-v/100)
  for(const v of [30,70]){line(0,ry(v),end,ry(v),'#cfc9e2',[3,4]);ctx.fillStyle='#6c4da8';ctx.fillText(String(v),end+6,ry(v)+4)}
  for(let i=1;i<studies.length;i++)if(studies[i-1].rsi!=null)line(x(i-1),ry(studies[i-1].rsi),x(i),ry(studies[i].rsi),'#794ac0')
  ctx.fillStyle='#654299';ctx.fillText('RSI 14',6,volumeEnd+10)
 }
 if(mc){
  const vals=studies.flatMap(s=>[s.macd,s.signal,s.hist]).filter(Number.isFinite)
  const lo=Math.min(0,...vals),hi=Math.max(0,...vals)
  const my=n=>bottom-4-(paneHeight-12)*(n-lo)/(hi-lo||1)
  line(0,bottom-paneHeight,end,bottom-paneHeight,'#dce4ef')
  line(0,my(0),end,my(0),'#98aabd',[3,3])
  studies.forEach((s,i)=>{
   if(s.hist!=null){
    ctx.fillStyle=s.hist>=0?'#26a69a99':'#ef535099'
    ctx.fillRect(x(i)-step*.32,my(0),Math.max(1,step*.64),my(s.hist)-my(0))
   }
   for(const [k,c] of [['macd','#2168c9'],['signal','#de7d25']])
    if(i&&studies[i-1][k]!=null&&s[k]!=null)line(x(i-1),my(studies[i-1][k]),x(i),my(s[k]),c)
  })
  ctx.fillStyle='#315f96';ctx.fillText('MACD 12,26,9',6,bottom-paneHeight+12)
  ctx.fillText('0',end+6,my(0))
 }
 let edge=-100
 dates.forEach((t,i)=>{
  const labelText=intraday()&&i&&dates[i-1].slice(0,10)===t.slice(0,10)?t.slice(11):displayDate(t)
  if(x(i)+2<edge)return
  const size=ctx.measureText(labelText).width,px=Math.max(2,x(i)-size/2)
  if(px<edge||px+size>end)return
  ctx.fillStyle=i>=a.length?'#2866b7':chartColors.axis;ctx.fillText(labelText,px,h-6)
  edge=px+size+15
 })
 if(detailed){
  const cursor=hover<0?-1:index(hover)
  const blue=slChartInk.entry,red=slChartInk.stop,green=slChartInk.target,purple=slChartInk.resistance
  const stamps=[]
  function tag(name,value,at,color){
   callouts.push([name+' '+fmt(value),Math.max(1,at),y(value),color])
  }
  for(const t of trades){
   const begin=pos.get(t.opened),finish=t.day?pos.get(t.day):all.length-first-1
   if(begin==null||finish==null||finish<begin)continue
   const left=Math.max(1,x(begin)-step/2),right=Math.min(end,x(finish)+step/2)
   const lv=tradeLevels(r,null,t)
   const stops=stopSegments(t,begin,finish,pos)
   const over=cursor>=0&&cursor>=begin&&cursor<=finish
   const prefix=t.day?'Past ':''
   const show=over||(!t.day||step>=5)&&(trades.length===1||right-left>=95)
   function level(name,value,color,dash){
    line(left,y(value),right,y(value),color,dash,prefix+name)
    if(show)stamps.push([prefix+name,value,left,color,over])
   }
   level('Entry',t.entry,blue,[])
   level((t.geetha||t.breakout)?'2R':'Target',lv.target,green,[5,3])
   if(t.third)level('3R',t.third,green,[2,4])
   let currentStop=stops[0][2]
   for(const [from,to,value] of stops){
    if(to<0||from>=a.length)continue
    const x1=Math.max(1,x(from)-step/2),x2=Math.min(end,x(to)+step/2)
    line(x1,y(value),x2,y(value),red,[],prefix+'SL')
    if(from>begin&&from>=0)line(x1,y(currentStop),x1,y(value),red)
    currentStop=value
    if(show&&(!over||cursor>=from&&cursor<=to)&&(over||to>=Math.min(finish,a.length-1)))stamps.push([prefix+'SL',value,x1,red,over])
   }
   for(const [slot,value,color,dir] of [[begin,t.entry,blue,1],[finish,t.price,purple,-1]]){
    if(slot<0||slot>=a.length||!Number.isFinite(value)||dir<0&&!t.day)continue
    const px=x(slot),py=y(value)
    line(px,py,px,py+dir*11,color)
    line(px-4,py+dir*5,px,py,color);line(px+4,py+dir*5,px,py,color)
    if(dir<0&&show)stamps.push(['Past Exit',value,px+5,color,over])
   }
   if(over){
    const held=finish-begin+1
    const stop=stops.find(([lo,hi])=>cursor>=lo&&cursor<=hi)[2]
    const move=t.day?(t.price/t.entry-1)*100:null
    const outcome=t.day?'Exit ₹'+fmt(t.price)+' · '+(t.reason||'Model exit')+' · '+(move>=0?'+':'')+move.toFixed(2)+'% price change':'Open'
    text('tradeReview',displayDate(t.opened)+' → '+(t.day?displayDate(t.day):'Latest')+' · '+held+' bars\nEntry ₹'+fmt(t.entry)+'   SL ₹'+fmt(stop)+'   '+((t.geetha||t.breakout)?'2R':'Target')+' ₹'+fmt(lv.target)+(t.third?'   3R ₹'+fmt(t.third):'')+'\n'+outcome)
    $('tradeReview').style.left=hover>end/2?'10px':'auto'
    $('tradeReview').style.right=hover>end/2?'auto':'78px'
    $('tradeReview').hidden=false
   }
  }
  if(visible(active.signal)){
   const at=x(pos.get(active.signal))
   line(at,0,at,base,purple,[2,5])
   const caption=(active.pattern?'Pattern ':'Signal ')+displayDate(active.signal)
   callouts.push([caption,at,y(a[pos.get(active.signal)][2]),purple])
  }
  stamps.sort((a,b)=>Number(b[4])-Number(a[4])).forEach(args=>tag(...args))
 }
 for(const [title,value,color] of levels){
  const py=y(value)
  if(py<0||py>base)continue
  line(0,py,end,py,color,[5,4],title)
  callouts.push([title+' '+fmt(value),Math.min(end-4,x(a.length-1)),py,slTagColor(title,color)])
  if(title==='Entry'||title==='Exit'){
   const day=title==='Exit'?ex.day:ex?.opened||r.opened
   const i=a.findIndex(b=>b[0].slice(0,10)===day)
   if(i>=0&&(title!=='Exit'||a[i][0].length===10)){ctx.beginPath();ctx.fillStyle=color;ctx.arc(x(i),py,4,0,Math.PI*2);ctx.fill()}
  }
 }
 dyDesk?.overlay(pos,x,y,end,base,callouts,a,occupied)
 const hit=rawDesk?.lens?.fakeouts?.[r.s]
 if(hit&&tf==='D'&&$('marks').checked&&pos.has(hit.day)){
  const j=pos.get(hit.day),start=pos.get(hit.origin)
  if(j>=0&&j<a.length&&Number.isFinite(start)&&j>start){
   const color=hit.bearish?'#b42343':'#007861'
   const first=Math.max(0,start),v=hit.anchor+(hit.level-hit.anchor)*(first-start)/(j-start)
   const open=hit.plans?.length||dyDesk?.openPlans?.().get(r.s)?.some(([,opened])=>opened<=hit.day)
   const label=(hit.provisional?'Live? · ':'')+(hit.bearish&&open?'Review exit · ':'')+hit.kind+' '+fmt(hit.level)
   ctx.save();ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip()
   line(x(first),y(v),x(j),y(hit.level),color,[5,3])
   ctx.restore()
   callouts.push([label,x(j),y(hit.level),color])
  }
 }
 if(callouts.length||occupied){
  const half=Math.max(2,step*.35)
  const rects=a.map((bar,i)=>{
   const high=ha?studies[i].ha[1]:bar[2],low=ha?studies[i].ha[2]:bar[3]
   return {l:x(i)-half,r:x(i)+half,t:y(high),b:y(low)}
  })
  const placed=slPaintTags(ctx,callouts,rects,end,base)||[]
  if(occupied){
   for(const rect of rects)occupied.push(rect)
   for(const q of placed)occupied.push({l:Math.min(q.l,q.ax),r:Math.max(q.r,q.ax),t:Math.min(q.t,q.ay),b:Math.max(q.b,q.ay)})
   const lastY=y(a.at(-1)[4])
   occupied.push({l:0,r:end,t:lastY,b:lastY})
   dyDesk.card(end,base,occupied)
  }
 }
 const last=a.at(-1),py=y(last[4]),lc=last[4]>=last[1]?chartColors.up:chartColors.down
 if(py>=0&&py<base){line(0,py,end,py,lc,[2,4]);label(fmt(last[4]),end,py,lc,true)}
 const i=hover<0?a.length-1:index(hover),b=a[i]
 if(hover>=0){
  line(x(i),0,x(i),bottom,chartColors.cross,[3,3]);label((b?'':'≈ ')+chartTime(dates[i]),x(i)-44,h-10,'#363a45',true)
  if(mouseY<base){line(0,mouseY,end,mouseY,chartColors.cross,[3,3]);label(fmt(price(mouseY)),end,mouseY,'#363a45',true)}
 }
 if(hits.size){
  const nearest=[...hits.values()].sort((a,b)=>a.gap-b.gap)
  const tips=nearest.filter(t=>t.gap<=nearest[0].gap+1.5).slice(0,3)
  ctx.save()
  ctx.font=slChartInk.font
  const names=tips.map(t=>t.name+'  ₹'+fmt(price(t.y)))
  const tw=Math.min(w-4,Math.ceil(Math.max(...names.map(t=>ctx.measureText(t).width)))+30)
  const th=9+tips.length*20
  const left=Math.max(2,hover+tw+16<w?hover+14:hover-tw-14)
  const top=Math.max(2,Math.min(h-th-2,mouseY>th+14?mouseY-th-12:mouseY+14))
  whiteTag(left,top,tw,th)
  tips.forEach(({x,y,color},i)=>{
   const cy=top+14+i*20
   ctx.fillStyle=color;ctx.strokeStyle='#fff';ctx.lineWidth=1.5
   ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fill();ctx.stroke()
   ctx.fillRect(left+8,cy-5,4,10)
   ctx.fillStyle=slTagColor(tips[i].name,'#1e314d');ctx.fillText(names[i],left+18,cy+4,tw-24)
  })
  ctx.restore()
 }
 if(!b){text('ohlc',chartTime(dates[i])+' · Projected time only · No market data');return}
 const extras=overlays.map(([key,,name])=>name+' '+fmt(studies[i][key]))
 if(mc)extras.push('MACD '+fmt(studies[i].macd)+' / '+fmt(studies[i].signal)+' / '+fmt(studies[i].hist))
 if(rs)extras.push('RSI '+fmt(studies[i].rsi))
 text('ohlc',chartTime(b[0])+'   O '+fmt(b[1])+'   H '+fmt(b[2])+'   L '+fmt(b[3])+'   C '+fmt(b[4])+($('vol').checked?'   Vol '+b[5].toLocaleString('en-IN'):'')+($('ema').checked?'   EMA20 '+fmt(b[6]):'')+(b[7]?' · Partial':'')+(ha?' · Raw OHLC':'')+'   '+extras.join('   '))
}
function point(e){
 const i=geometry.index(e.offsetX),bar=geometry.a[i]
 let price=geometry.price(Math.min(geometry.base,Math.max(0,e.offsetY)))
 if($('magnet').checked&&bar)price=bar.slice(1,5).sort((a,b)=>Math.abs(a-price)-Math.abs(b-price))[0]
 return [geometry.dates[i],price]
}
let selection=null
function closeInk(){
 selection=null;$('inkMenu').hidden=true
}
function canSelect(){
 return book?.version!=null&&!book.failed&&!$('lockInk').checked&&$('showInk').checked
}
function pickInk(x,y,pad=7){
 if(!geometry||!canSelect()||x>=geometry.end||y>geometry.base)return null
 let best=null,dist=pad
 for(const shape of geometry.shapes){
  for(const [a,b,c,d] of shape.lines){
   const dx=c-a,dy=d-b
   const t=Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)))
   const gap=Math.hypot(x-a-t*dx,y-b-t*dy)
   if(gap<=dist){best=shape.item;dist=gap}
  }
  if(shape.label){
   const [l,t,w,h]=shape.label
   if(x>=l&&x<=l+w&&y>=t&&y<=t+h){best=shape.item;dist=0}
  }
 }
 return best
}
function placeInk(){
 const menu=$('inkMenu'),{x,y,copy}=selection
 const w=canvas.clientWidth,h=canvas.clientHeight
 menu.style.left=Math.max(5,Math.min(w-menu.offsetWidth-6,copy?10:x-20))+'px'
 const top=copy?(y<h/2?h-menu.offsetHeight-26:8):y>menu.offsetHeight+15?y-menu.offsetHeight-12:y+12
 menu.style.top=Math.max(4,Math.min(h-menu.offsetHeight-5,top))+'px'
}
function selectInk(item,x,y){
 selection={item,x,y,original:book.items[item]}
 $('inkMenu').hidden=false
 $('inkEditor').hidden=true;$('inkActions').hidden=false
 placeInk();draw()
}
function editableInk(){
 return selection&&canSelect()&&book.items[selection.item]===selection.original
}
$('inkEdit').onclick=()=>{
 if(!editableInk())return closeInk()
 const item=selection.copy=structuredClone(selection.original)
 $('inkActions').hidden=true;$('inkEditor').hidden=false
 $('inkColor').value=item.color;$('inkNote').hidden=item.type!=='note'
 $('inkNote').value=item.text||'';placeInk();draw()
}
$('inkColor').oninput=()=>{if(selection?.copy){selection.copy.color=$('inkColor').value;draw()}}
$('inkNote').oninput=()=>{if(selection?.copy){selection.copy.text=$('inkNote').value;draw()}}
$('inkDelete').onclick=()=>{
 if(editableInk())edit(book.items.filter((_,i)=>i!==selection.item))
}
$('inkSave').onclick=()=>{
 if(!editableInk()||!selection.copy)return
 if(selection.copy.type==='note'&&!selection.copy.text?.trim())return $('inkNote').focus()
 edit(book.items.map((item,i)=>i===selection.item?selection.copy:item))
}
$('inkCancel').onclick=()=>{closeInk();draw()}
document.addEventListener('pointerdown',e=>{
 if(selection&&e.target!==canvas&&!$('inkMenu').contains(e.target)){closeInk();draw()}
},true)
$('inkMenu').addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.stopPropagation();closeInk();draw()}
})
const fingers=new Map()
let pinch=null
const distance=()=>{const [a,b]=[...fingers.values()];return Math.max(4,Math.hypot(a[0]-b[0],a[1]-b[1]))}
$('tool').onchange=()=>{cancelDrawing();if(['edit','erase'].includes($('tool').value))saveState('Select a drawing endpoint')}
canvas.onpointerdown=e=>{
 if(!geometry)return
 const type=$('tool').value
 if(reviewG&&type!=='pan')return saveState('Use Latest to edit drawings')
 canvas.setPointerCapture(e.pointerId)
 if(e.pointerType==='touch'){
  fingers.set(e.pointerId,[e.offsetX,e.offsetY])
  if(fingers.size>=2){pinch={distance:distance(),width};cancelDrawing();return}
 }
 if(selection?.copy&&editableInk()){
  const handle=geometry.handles.find(p=>p.item===selection.item&&Math.hypot(e.offsetX-p.px,e.offsetY-p.py)<14)
  const single=['date','level','note'].includes(selection.copy.type)
  if(handle||single&&pickInk(e.offsetX,e.offsetY)===selection.item){
   editing=handle||{item:selection.item,index:0}
   draft=structuredClone(selection.copy);return
  }
  return
 }
 if(selection){closeInk();draw()}
 if(e.offsetX>=geometry.end||type==='pan'){
  drag={x:e.offsetX,y:e.offsetY,offset,scale,top:geometry.price(0),low:geometry.price(geometry.base),axis:e.offsetX>=geometry.end};return
 }
 if($('lockInk').checked||!$('showInk').checked){saveState('Unlock and show drawings in Chart settings',true);return}
 if(book?.version==null||book.busy||book.failed)return
 if(type==='edit'||type==='erase'){
  const h=geometry.handles.find(p=>Math.hypot(e.offsetX-p.px,e.offsetY-p.py)<13)
  if(!h)return
  if(type==='erase'){edit(book.items.filter((_,i)=>i!==h.item));return}
  editing=h;draft=structuredClone(book.items[h.item]);return
 }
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
 if(fingers.has(e.pointerId))fingers.set(e.pointerId,[e.offsetX,e.offsetY])
 if(pinch&&fingers.size>=2){zoom(pinch.width*pinch.distance/distance()/width);return}
 hover=e.offsetX;mouseY=e.offsetY
 canvas.style.cursor=hover>=geometry.end?'ns-resize':drag?'grabbing':'crosshair'
 if(drag){
  if(!drag.started&&Math.hypot(hover-drag.x,mouseY-drag.y)<5)return
  drag.started=true
  if(drag.axis){manualRange=null;scale=Math.min(10,Math.max(.1,drag.scale*Math.exp((mouseY-drag.y)/130)))}
  else{
   offset=drag.requested=drag.offset+(hover-drag.x)/geometry.step
   if(hover>drag.x&&geometry.first<=Math.max(8,Math.floor(width*.4)))extendLeft(false,drag)
   const dy=(mouseY-drag.y)/geometry.base
   if(!drag.direction)drag.direction=Math.abs(hover-drag.x)>=Math.abs(mouseY-drag.y)?'time':'price'
   if(drag.direction==='time'){
    manualRange=null
   }else if(Math.abs(mouseY-drag.y)>6||drag.moved){
    drag.moved=true
    const delta=(drag.top-drag.low)*dy
    manualRange=$('scaleMode').value==='log'?[drag.low,drag.top].map(v=>v*Math.pow(drag.top/drag.low,dy)):[drag.low+delta,drag.top+delta]
   }
  }
 }
 if(draft){
  if(editing)draft.points[editing.index]=point(e)
  else if(draft.type==='pen'){if(draft.points.length<1499)draft.points.push(point(e))}
  else draft.points[1]=point(e)
 }
 draw()
}
canvas.onpointerup=e=>{
 fingers.delete(e.pointerId);pinch=null
 const pan=drag
 drag=null
 if(pan&&!pan.axis&&!pan.started&&Math.hypot(e.offsetX-pan.x,e.offsetY-pan.y)<5){
  const hit=pickInk(e.offsetX,e.offsetY,e.pointerType==='touch'?13:7)
  if(hit!=null)return selectInk(hit,e.offsetX,e.offsetY)
 }
 if(pan&&!pan.axis&&pan.started&&e.offsetX>pan.x&&geometry?.first<=8)extendLeft(false,pan)
 if(editing&&draft){
  const items=book.items.slice()
  draft.points[editing.index]=point(e);items[editing.item]=draft
  if(selection?.copy){selection.copy=draft;draft=editing=null;draw();return}
  draft=editing=null;edit(items);return
 }
 if(draft&&geometry){
  const item=draft;draft=null
  if(item.type!=='pen')item.points[1]=point(e)
  edit([...book.items,item])
 }
 draw()
}
canvas.onpointercancel=e=>{fingers.delete(e.pointerId);pinch=null;cancelDrawing()}
canvas.onpointerleave=()=>{hover=-1;draw()}
function zoom(factor,anchor){
 const next=Math.min(Math.max(8,current?.bars.length||900),Math.max(8,Math.round(width*factor)))
 if(geometry&&anchor!=null&&current?.bars.length){
  const ratio=Math.max(0,(anchor-6)/(geometry.end-12)),pct=Number($('future').value)
  const count=current.bars.length
  const before=chartWindow(count,width,pct,offset),after=chartWindow(count,next,pct,offset)
  offset=count-Math.min(count,next)-before.first+ratio*(after.slots-before.slots)
 }
 width=next;draw()
 if(factor>1&&geometry?.first===0)extendLeft()
}
canvas.onwheel=e=>{
 if(!geometry)return
 e.preventDefault()
 if(e.offsetX>=geometry.end){manualRange=null;scale=Math.max(.1,Math.min(10,scale*Math.exp(Math.sign(e.deltaY)*.1)));draw()}
 else zoom(e.deltaY>0?1.18:.84,e.offsetX)
}
canvas.ondblclick=e=>{if(selection){if(!selection.copy)$('inkEdit').click();return}if(geometry&&e.offsetX>=geometry.end)$('autoScale').click();else $('latest').click()}
$('minus').onclick=()=>zoom(1.25)
$('plus').onclick=()=>zoom(.8)
window.addEventListener('beforeunload',e=>{
 if(book?.failed||book?.writing||selection?.copy){e.preventDefault();e.returnValue=''}
})
new ResizeObserver(draw).observe($('plot'))
// Keep the visible right edge and the user's candle spacing while resizing.
function stockDivider(){
 const split=$('stockDivider'),host=$('tracking'),pane=$('stockPane')
 if(!split||!host.style?.setProperty)return
 const key='swinglens:stock-width'
 const bounds=()=>Math.max(310,Math.floor(host.clientWidth-620))
 const clamp=n=>Math.min(bounds(),Math.max(310,Math.round(n)))
 const apply=n=>n==null?host.style.removeProperty('--stock-width'):host.style.setProperty('--stock-width',n+'px')
 try{const saved=Number(local?.getItem(key));if(Number.isFinite(saved)&&saved>=310)apply(saved)}catch{}
 function report(){
  split.setAttribute('aria-valuemin','310')
  split.setAttribute('aria-valuemax',String(bounds()))
  split.setAttribute('aria-valuenow',String(clamp(pane.offsetWidth)))
 }
 new ResizeObserver(report).observe(host)
 new ResizeObserver(report).observe(pane)
 let grab=null
 function start(){return {bars:width,pixels:Math.max(1,canvas.clientWidth-88),left:pane.offsetWidth}}
 function resize(n,initial,save){
  const value=n==null?null:clamp(n)
  apply(value)
  if(current?.bars?.length&&initial.bars<current.bars.length){
   width=Math.min(current.bars.length,Math.max(8,Math.round(initial.bars*Math.max(1,canvas.clientWidth-88)/initial.pixels)))
  }
  hover=-1
  if(save)try{if(value==null)local?.removeItem(key);else local?.setItem(key,String(value))}catch{}
 }
 split.onpointerdown=e=>{
  if(e.button!==0||grab)return
  split.setPointerCapture(e.pointerId)
  grab={...start(),x:e.clientX,id:e.pointerId,prior:host.style.getPropertyValue('--stock-width')}
 }
 split.onpointermove=e=>{
  if(grab?.id===e.pointerId)resize(grab.left+e.clientX-grab.x,grab,false)
 }
 split.onpointerup=e=>{
  if(grab?.id!==e.pointerId)return
  if(grab.x!==e.clientX)resize(grab.left+e.clientX-grab.x,grab,true)
  else resize(grab.prior?parseFloat(grab.prior):null,grab,false)
  grab=null
 }
 split.onlostpointercapture=split.onpointercancel=e=>{
  if(grab?.id!==e.pointerId)return
  resize(grab.prior?parseFloat(grab.prior):null,grab,false);grab=null
 }
 split.ondblclick=()=>resize(null,start(),true)
 split.onkeydown=e=>{
  const step=e.shiftKey?64:16
  const values={ArrowLeft:pane.offsetWidth-step,ArrowRight:pane.offsetWidth+step,Home:310,End:bounds(),Enter:null}
  if(!Object.hasOwn(values,e.key))return
  e.preventDefault();e.stopPropagation();resize(values[e.key],start(),true)
 }
}
stockDivider()
poll()

// Daily comparison is a view of private history, independent of strategy evaluation.
const tileGrid=$('tileGrid')
let savedTiles=[]
try{
 const layout=JSON.parse(local?.getItem('comparison-v1')||'{}')
 if(Array.isArray(layout.symbols))savedTiles=layout.symbols.slice(0,8)
 for(const id of ['tiles','tileBars'])if([...$(id).options].some(o=>o.value===layout[id]))$(id).value=layout[id]
}catch{}
function tileSymbols(universe,chosen,watch,previous,count){
 const items=new Set(universe.map(r=>r.s))
 return [...new Set([...previous,chosen,...watch,...items].filter(s=>items.has(s)))].slice(0,count)
}
function drawTile(canvas,rows){
 const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio||1
 if(!w||!h||!rows.length)return
 canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)
 const g=canvas.getContext('2d');g.scale(d,d)
 const lo=Math.min(...rows.map(b=>b[3])),hi=Math.max(...rows.map(b=>b[2]))
 const step=(w-12)/rows.length,y=v=>8+(h-38)*(hi-v)/(hi-lo||1)
 g.fillStyle=slChartInk.axis;g.font=slChartInk.font
 const right=w-g.measureText(rows.at(-1)[0]).width-5
 if(right>g.measureText(rows[0][0]).width+12)g.fillText(rows[0][0],5,h-5)
 g.fillText(rows.at(-1)[0],Math.max(4,right),h-5,Math.max(1,w-8))
 rows.forEach(([,o,high,low,c],i)=>{
  const x=6+(i+.5)*step
  g.fillStyle=c>=o?'#008b72':'#dc5059'
  g.fillRect(x-.5,y(high),1,Math.max(1,y(low)-y(high)))
  g.fillRect(x-step*.32,Math.min(y(o),y(c)),Math.max(1,step*.64),Math.max(1,Math.abs(y(o)-y(c))))
 })
}
function saveTiles(){
 try{local?.setItem('comparison-v1',JSON.stringify({tiles:$('tiles').value,tileBars:$('tileBars').value,symbols:savedTiles}))}catch{}
}
function compareCharts(){
 const names=tileSymbols(universe,chosen,watch,savedTiles,Number($('tiles').value))
 savedTiles=names.slice();saveTiles()
 tileGrid.replaceChildren();tileGrid.dataset.count=String(names.length)
 if(!names.length){tileGrid.textContent='Waiting for daily histories.';return}
 const symbols=universe.map(r=>r.s).sort()
 for(const [i,name] of names.entries()){
  const cell=document.createElement('section'),select=document.createElement('select')
  select.setAttribute('aria-label','Chart '+(i+1))
  for(const symbol of symbols)select.add(new Option(symbol,symbol))
  select.value=name
  const note=document.createElement('span'),button=document.createElement('button')
  const graph=document.createElement('canvas')
  button.append(graph);cell.append(select,note,button);tileGrid.append(cell)
  button.onclick=()=>{$('compareDesk').close();choose(select.value)}
  let request=0
  select.onchange=async()=>{
   const symbol=select.value,version=++request
   savedTiles[i]=symbol;saveTiles()
   button.title='Open '+symbol;button.setAttribute('aria-label',button.title)
   graph.width=1;note.textContent='Loading…'
   try{
    const data=await api('/api/chart?symbol='+encodeURIComponent(symbol)+'&interval=D')
    if(!cell.isConnected||request!==version)return
    const bars=data.bars.slice(-Number($('tileBars').value))
    if(!bars.length)throw Error()
    const close=bars.at(-1)[4],start=bars[0][4]
    note.textContent='₹'+fmt(close)+' · '+change({prev:start,price:close})
    note.className=close>=start?'green':'red'
    graph.bars=bars;drawTile(graph,bars)
   }catch{if(request===version)note.textContent='History unavailable'}
  }
  select.onchange()
 }
}
$('compare').onclick=()=>{$('compareDesk').showModal();compareCharts()}
$('tiles').onchange=$('tileBars').onchange=compareCharts
$('compareDesk').onclose=()=>tileGrid.replaceChildren()
new ResizeObserver(()=>{for(const g of tileGrid.querySelectorAll('canvas'))if(g.bars)drawTile(g,g.bars)}).observe(tileGrid)

// Use the same strategy ledger as the chart. A quote alone cannot settle a trade.
function trackerRecords(l,now){
 const quotes=new Map(l.coverage.map(q=>[q.s,q]))
 const unique=new Map()
 for(const p of [...l.rows,...l.exits]){
  if(!p.s||!p.signal||p.reason==='Open outside entry zone'||(p.day&&!p.entry))continue
  const id=p.s+'|'+p.signal
  const closed=!!p.day, pending=!p.entry, stopped=/^(stop|stop loss|trailing stop|sl)$/i.test(p.reason||'')
  const hit=!!p.partial||/^target( hit)?$/i.test(p.reason||'')
  const q=quotes.get(p.s)
  const live=!closed&&q?.live&&q.price>0&&q.tick>0&&now>=q.tick&&now-q.tick<=60
  const status=pending?'Next open':closed?(stopped?(p.reason==='Trailing stop'?'Trailing SL hit':'SL hit'):hit&&!p.partial?'Target hit':p.reason||'Closed'):hit?'Half open':'Open'
  const flags=['all',pending?'pending':closed?'closed':'open']
  if(hit)flags.push('target')
  if(stopped)flags.push('sl')
  unique.set(id,{p,live,closed,pending,hit,stopped,status,flags,q})
 }
 return [...unique.values()].sort((a,b)=>Number(a.closed)-Number(b.closed)||Number(a.pending)-Number(b.pending)||(b.p.day||b.p.opened||b.p.signal).localeCompare(a.p.day||a.p.opened||a.p.signal)||a.p.s.localeCompare(b.p.s))
}
function installEntryTracker(){
 const button=document.createElement('button'),dialog=document.createElement('dialog')
 button.id='entryTrackerTab';button.textContent='Entry Tracker';button.setAttribute('aria-haspopup','dialog')
 $('showReports').before(button)
 dialog.id='entryTracker';dialog.setAttribute('aria-labelledby','etTitle')
 dialog.innerHTML=`<div class="intro"><h2 id="etTitle">Entry Tracker</h2><button id="etClose">Close ×</button></div>
 <div id="etFeed"></div><div id="etTools"><div id="etFilters"></div><input id="etSearch" type="search" placeholder="Search symbol" aria-label="Search tracked stocks"></div>
 <div class="etScroll"><table><thead><tr><th>Stock / signal</th><th>Position</th><th>Entry ₹</th><th>Live ₹</th><th>Target ₹</th><th>Stop ₹</th><th>Exit ₹</th><th>Price move</th></tr></thead><tbody id="etRows"></tbody></table><div id="etEmpty"></div></div>
 <div id="etNote"></div>`
 document.body.append(dialog)
 const css=document.createElement('style')
 css.textContent=`
 header .right #entryTrackerTab{background:#ccfaf0;color:#065c50;font-weight:700;white-space:nowrap}
 header .right #entryTrackerTab:hover{background:#a2f4df;color:#063e37}
 #entryTracker{width:min(1160px,96vw);max-height:92dvh;padding:18px;border-radius:14px;background:#fff;color:#142b46;font:14px/1.45 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
 #entryTracker .intro,#etTools,#etFilters{display:flex;gap:7px;align-items:center;flex-wrap:wrap;justify-content:space-between}
 #entryTracker h2{margin:0;font-size:21px}
 #etTools{margin:14px 0}
 #etFilters{justify-content:start}
 #entryTracker button,#etSearch{font:600 14px "Segoe UI",sans-serif;background:white;color:#23466a;border:1px solid #cfdeed;border-radius:7px;padding:8px 11px;cursor:pointer}
 #etSearch{width:176px;cursor:text}
 #etFilters button[aria-pressed=true]{background:#154eb6;color:white;border-color:#154eb6}
 #etFeed,#etNote,#etEmpty{color:#405974;margin-top:9px}
 #etEmpty{text-align:center;padding:30px}
 #entryTracker .etScroll{overflow:auto;max-height:58dvh;border:1px solid #dce6f1;border-radius:9px}
 #entryTracker table{width:100%;border-collapse:separate;border-spacing:0;white-space:nowrap}
 #entryTracker td,#entryTracker th{padding:9px 12px;text-align:right;border-bottom:1px solid #e4ebf4;font-size:14px}
 #entryTracker th{position:sticky;top:0;background:#edf4fd;color:#284668;z-index:1}
 #entryTracker tr>*:nth-child(-n+2){text-align:left}
 #etRows tr:hover{background:#f2f8ff}
 #etRows small{display:block;font-size:12px;color:#516681}
 #etRows button{border:0;color:#1351b4;padding:0;background:transparent}
 #etRows .good,#etRows .good small{color:#00735b;font-weight:650}
 #etRows .bad{color:#b1213c;font-weight:650}
 #etRows .wait{color:#995000}
 @media(max-width:700px){#entryTracker{padding:10px}#entryTracker tr>*:first-child{position:sticky;left:0;background:#f5f9ff}#entryTracker th:first-child{z-index:2}#entryTracker .etScroll{max-height:45dvh}}
 `
 document.head.append(css)
 let filter='all',ledger=null,received=0,signature='',scope=''
 const options={all:'All',open:'Open',pending:'Pending',target:'Target hit',sl:'SL hit',closed:'Closed'}
 const chips=Object.keys(options).map(k=>{
  const el=document.createElement('button')
  el.onclick=()=>{filter=k;render();dialog.querySelector('.etScroll').scrollTop=0}
  $('etFilters').append(el);return [k,el]
 })
 function render(){
  if(!dialog.open)return
  const valid=connected&&ledger&&scope===strategyEpoch
  const age=(Date.now()-received)/1000
  const records=valid?trackerRecords(ledger,age>8?Infinity:ledger.now+age):[]
  const term=$('etSearch').value.trim().toUpperCase()
  const matches=records.filter(r=>r.p.s.includes(term))
  for(const [k,el] of chips){
   el.textContent=options[k]+'  '+matches.filter(r=>r.flags.includes(k)).length
   el.setAttribute('aria-pressed',String(filter===k))
  }
  const list=matches.filter(r=>r.flags.includes(filter))
  text('etFeed',!valid?'Waiting for paired runner…':(breakout?'Breakout Stocks':geetha?'VWAP · Geetha':'EMA')+' · '+(age>8?'Feed delayed':records.filter(r=>r.live).length+' live quotes')+' · '+(ledger.ready?'Scan complete':'Partial scan')+' · '+(ledger.asof||'')+' · Updated '+time(ledger.now)+' IST')
  text('etNote','Model entries only. '+(geetha?'At 2R half exits and the rest trails. Target and SL counts can overlap. ':'')+(breakout?'Exits cover the last 30 sessions. ':'')+'Price move compares entry with live or exit price, before costs. A dash means unavailable. Daily ties use SL first.')
  $('etEmpty').hidden=!!list.length
  text('etEmpty',!valid?'Connect the runner to see entries.':!records.length&&!ledger.ready?'Loading entry history…':'No entries match this filter.')
  const key=JSON.stringify(list.map(r=>[r.p,r.live?r.q.price:null,r.live?r.q.tick:null]))
  if(key===signature)return
  signature=key
  const body=$('etRows'),money=v=>v>0?fmt(v):'—'
  list.forEach(({p,q,live,closed,pending,hit,stopped,status},i)=>{
   const tr=body.rows[i]||body.insertRow()
   const levels=tradeLevels(q,closed?null:p,closed?p:null)
   const mark=closed?p.price:live?q.price:null
   const move=change({prev:p.entry,price:mark})
   const values=[
    [p.s,p.signal],[status,closed?p.reason===status?'':p.reason:pending?'Awaiting entry':p.kind,stopped?'bad':pending?'wait':closed&&!hit?'':'good'],
    [money(p.entry),p.opened],[live?money(q.price):'—',live?time(q.tick)+' IST':'',live?'good':''],
    [pending?'—':money(p.target||levels?.target),hit?'Hit · '+(p.partial||p.day):'',hit?'good':''],
    [pending?'—':money(p.stop||levels?.stop),stopped?'SL hit':p.trail?.length?'Trailing':'',stopped?'bad':''],
    [closed?money(p.price):'—',p.day],[move,'',move.startsWith('-')?'bad':move.startsWith('+')?'good':'']
   ]
   values.forEach(([value,note,cls],j)=>{
    const cell=tr.cells[j]||tr.insertCell()
    if(!cell.firstChild)cell.append(document.createElement(j?'span':'button'),document.createElement('small'))
    cell.firstChild.textContent=value;cell.lastChild.textContent=displayDate(note||'');cell.className=cls||''
    if(!j)cell.firstChild.onclick=()=>{dialog.close();if(closed)focusTrade(p);else choose(p.s)}
   })
  })
  while(body.rows.length>list.length)body.deleteRow(-1)
 }
 $('etClose').onclick=()=>dialog.close()
 $('etSearch').oninput=render
 button.onclick=()=>{dialog.showModal();render()}
 setInterval(()=>{if(dialog.open&&(!connected||Date.now()-received>8000))render()},2000)
 return (l,now)=>{ledger={rows:l.rows,exits:l.exits,coverage:l.coverage,ready:l.ready,asof:l.asof,now};received=Date.now();scope=strategyEpoch;render()}
}
const updateEntryTracker=installEntryTracker()

// Dhanayoga: independent, closed-bar interpretation of supplied chart examples.
function dyWeekly(daily,through){
 const weeks=[]
 for(const b of daily){
  if(b[0]>through)break
  const w=weeks.at(-1)
  if(!w||bucket(w[0],'W')!==bucket(b[0],'W'))weeks.push(b.slice(0,6))
  else {w[2]=Math.max(w[2],b[2]);w[3]=Math.min(w[3],b[3]);w[4]=b[4];w[5]+=b[5]}
 }
 if(weeks.length&&bucket(through,'W')===bucket(weeks.at(-1)[0],'W')&&new Date(through).getUTCDay()<5)weeks.pop()
 return weeks
}
function dyShape(b,i,weekly){
 const bar=b[i],price=bar[4],day=bar[0]
 let best=null
 for(const n of weekly?[6,14,26]:[8,20,45]){
  if(i<n+5)continue
  const start=i-n,mid=start+Math.floor(n/2)
  let hi=start,lo=start,hi2=mid,lo2=mid,low=start-1,volume=0
  for(let j=Math.max(0,start-(weekly?15:40));j<start;j++)if(b[j][3]<b[low][3])low=j
  for(let j=start;j<i;j++){
   volume+=b[j][5]
   if(j<mid){
    if(b[j][2]>b[hi][2])hi=j
    if(b[j][3]<b[lo][3])lo=j
   }else{
    if(b[j][2]>b[hi2][2])hi2=j
    if(b[j][3]<b[lo2][3])lo2=j
   }
  }
  const top=b[hi][2],right=b[hi2][2],floor=b[lo][3],higher=b[lo2][3]
  const pivot=Math.max(top,right),bottom=Math.min(floor,higher),rise=top/b[low][3]-1
  const depth=1-bottom/pivot,rising=higher>floor*1.012,falling=right<top*.98
  const flat=Math.abs(right/top-1)<=.03
  const tight=depth<=(weekly?.16:.09)
  const rounded=n>=14&&flat&&bottom<pivot*.86&&Math.abs((bottom===floor?lo:lo2)-mid)<n*.32
  if(!(pivot>0&&bottom>0&&volume>0&&price>=bottom)||depth>(weekly?.44:.29))continue
  if(!(rise>=.15||rounded||rising&&(flat||falling)))continue
  if(!(flat||falling||tight)||price<pivot*.85)continue
  const kind=rounded?'Rounded recovery':rising&&falling?'Symmetrical triangle':tight?'Tight range':rising&&flat?'Ascending triangle':falling?'Falling resistance':'Horizontal base'
  const rv=bar[5]*n/volume
  const cross=price>pivot&&b[i-1][4]<=pivot
  const stage=cross?(rv>=1.5&&price>bar[1]?'Breakout':'Price break'):price>=pivot*.97?'Near pivot':'Consolidation'
  const score=({Breakout:100,'Price break':70,'Near pivot':40,Consolidation:10})[stage]+(rising?4:0)+(flat?3:0)+n/10
  if(!best||score>best.score)best={stage,day,score,kind,n,pivot,bottom,rv,rise,
   support:[[b[lo][0],floor],[b[lo2][0],higher]],resistance:[[b[hi][0],top],[b[hi2][0],right]],
   origin:b[start][0],run:[[b[low][0],b[low][3]],[b[hi][0],top]]}
 }
 if(best)return best
 const start=Math.max(0,i-(weekly?8:20))
 let low=start
 for(let j=start;j<i;j++)if(b[j][3]<b[low][3])low=j
 const rise=price/b[low][3]-1
 if(rise>=.2&&price>=b[start][4]*1.12)return {stage:'Rally',day,rise,kind:'Rising leg',run:[[b[low][0],b[low][3]],[day,price]]}
}
function dyReplay(b,weekly=false,collect=false){
 const log=[],limit=weekly?8:30
 let active=null,last=null,exit=null
 for(let i=0;i<b.length;i++){
  const [day,o,h,l,c]=b[i]
  if(active){
   if(!active.entry){
    const risk=o-active.stop
    if(o<active.pivot||o>active.pivot*1.03||risk<=0||risk/o>.12)active=null
    else Object.assign(active,{entry:o,opened:day,target:o+2*risk,at:i,stage:'Open'})
   }
   if(active){
    const a=active
    let reason='',fill
    if(o<=a.stop){reason='SL hit';fill=o}
    else if(o>=a.target){reason='Target hit';fill=o}
    else if(l<=a.stop){reason='SL hit';fill=a.stop}
    else if(h>=a.target){reason='Target hit';fill=a.target}
    else if(c<a.pivot*.98){reason='Pivot lost';fill=c}
    else if(i-a.at+1>=limit){reason='Time exit';fill=c}
    if(reason){
     exit={...a,stage:'Exit',reason,fill,ended:day,endIndex:i}
     if(collect)log.push(exit)
     active=null;last=exit;continue
    }
    if(l<=a.pivot*1.02&&l>=a.pivot*.97&&c>=a.pivot&&i>a.at){
     a.retest=day;a.stage='Retest'
    }
    last=a;continue
   }
  }
  if(i<11)continue
  const p=dyShape(b,i,weekly)
  if(p?.stage==='Breakout'){
   p.stop=Math.min(...b.slice(i-5,i).map(k=>k[3]))
   if(p.stop>=p.pivot||p.stop<p.pivot*.88)p.stage='Price break'
   else active=p
  }
  last=p||((exit&&i-exit.endIndex<=(weekly?2:5))?exit:null)
 }
 return {last,log}
}

function dyDips(series,rLimit=100,observe=null){
 // Peer statistics use only closes available at each signal. Missing sectors don't earn a point.
 const peers=new Map(),answer=new Map(),avg=a=>a.reduce((n,x)=>n+x,0)/a.length
 for(const r of series){
  const b=r.b
  let fast=b[0][4],slow=fast
  r.ma=b.map(row=>[fast+=(row[4]-fast)*2/21,slow+=(row[4]-slow)*2/51])
  for(let i=Math.max(61,b.length-(rLimit||100));i<b.length;i++){
   const day=b[i][0],a=peers.get(day)||{returns:[],up:0}
   if(r.cap!=='Small'||r.member&&!r.member.has(day))continue
   if(b[i][4]>avg(b.slice(i-49,i+1).map(k=>k[4])))a.up++
   a.returns.push(b[i-1][4]/b[i-61][4]-1)
   peers.set(day,a)
  }
 }
 for(const {s,b,ma,member} of series){
  let trade=null,exit=null
  for(let i=Math.max(61,b.length-(rLimit||100));i<b.length;i++){
   const [day,o,h,l,c,v]=b[i]
   if(trade){
    if(!trade.entry){
     if(h<=l||o<=0)trade=null
     else Object.assign(trade,{entry:o,opened:day,at:i,stage:'Open'})
    }
    if(trade){
     if(i-trade.at===29){
      exit={...trade,stage:'Exit',ended:day,fill:c,reason:'30 bars',endIndex:i}
      if(observe)observe(s,exit)
      trade=null
     }else continue
    }
   }
   const [fast,slow]=ma[i],p=b[i-1][4],m=peers.get(day)
   if(member&&!member.has(day))continue
   if(!m||m.returns.length<150||m.up/m.returns.length<.5||c>=fast||p<ma[i-1][0]||ma[i-1][0]<=ma[i-1][1]||ma[i-1][0]<=ma[i-6][0]||c<20)continue
   const mom=p/b[i-61][4]-1
   if(mom<=0)continue
   const rs=100*m.returns.filter(r=>r<=mom).length/m.returns.length
   if(rs<75)continue
   const prev=b.slice(i-20,i),turn=prev.map(r=>r[4]*r[5]).sort((a,b)=>a-b)
   if(turn[9]+turn[10]<2e7||b.slice(i-19,i+1).some((k,j)=>Math.abs(k[1]/prev[j][4]-1)>.4))continue
   const volume=avg(prev.map(r=>r[5]))
   if(!volume)continue
   const rv=v/volume,up=prev.reduce((n,k,j)=>n+(k[4]>b[i-21+j][4]?k[5]:0),0)/(20*volume)
   const score=Number(c>=fast*.97&&c>slow)+Number(rv<=1)+Number(up>=.55)
   if(score<2)continue
   trade={stage:'Dip',kind:'EMA20 dip',day,pivot:fast,origin:b[i-20][0],rs,breadth:100*m.up/m.returns.length,rv,score}
  }
  const row=trade||(exit&&b.length-1-exit.endIndex<=10?exit:null)
  if(row)answer.set(s,row)

 }
 return {answer,peers}
}

function dyBars(data,day,limit=205){
 if(!Array.isArray(data?.bars)||!data.bars.length)return {error:data?.error?'History unavailable':'No bars'}
 const byDay=new Map()
 for(const row of data.bars){
  if(!Array.isArray(row)||typeof row[0]!=='string')continue
  const date=row[0].slice(0,10)
  if(date<=day&&/^\d{4}-\d{2}-\d{2}$/.test(date))byDay.set(date,row)
 }
 if(!byDay.has(day))return {error:'Missing scan date'}
 const b=[]
 for(const date of [...byDay.keys()].sort().slice(-limit)){
  const r=byDay.get(date)
  const numbers=r.slice(1,6).map(v=>typeof v==='string'&&v.trim()?Number(v):v)
  if(numbers.length!==5||!numbers.every(Number.isFinite)||Math.min(...numbers.slice(0,4))<=0||numbers[4]<0){
   if(date===day)return {error:'Invalid last candle'}
   b.length=0;continue
  }
  b.push([date,...numbers])
 }
 return b.length<12?{error:'Short history'}:{b}
}
// Walk forward once. Only a close over a completed base advances the count.
function valiBases(b){
 const signals=new Map()
 let number=1,start=0,k=-1,a=0,high=0,support=Infinity,locked=false
 for(let i=1;i<b.length;i++){
  const [day,o,h,l,c,v]=b[i]
  const swing=i-k>5?support:b[a][3],pair=Math.max(c,b[i-1][4])
  let weak=false
  if(k>=0&&pair<swing&&i>=199){
   let fast=0,slow=0
   for(let j=i;j>i-200;j--){slow+=b[j][4];if(j>i-50)fast+=b[j][4]}
   weak=Math.max(pair*200,fast*4)<slow
  }
  if(k>=0&&pair<swing&&(pair<=high*.70||(weak&&pair<=high*.85))){
   locked=false;start=i;k=-1;number=1
   continue
  }
  if(k<0){
   a=i-1
   for(let j=i-2;j>=Math.max(start,i-32);j--)if(b[j][3]<b[a][3])a=j
   if(h<b[a][3]*1.20)continue
   k=i;high=h;support=Infinity
   continue
  }
  let age=i-k,peak=b[k][2]
  high=Math.max(high,h)
  if(locked&&age>10&&b[i-5][2]>peak){
   const candidate=b[i-5][2],hold=b.slice(i-4,i+1)
   const trough=Math.min(...b.slice(Math.max(k+1,i-37),i-5).map(r=>r[3]))
   if(candidate>=trough*1.20&&hold.every(r=>r[2]<=candidate&&r[3]>support)){
    number++;k=i-5;age=5;peak=candidate;locked=false
    support=Math.min(...hold.map(r=>r[3]))
   }
  }
  if(age<=5&&h>peak){k=i;support=Infinity;continue}
  const index=k,baseNo=number,level=support
  let stage='Watching',rv
  if(age<=5){
   support=Math.min(support,l)
   if(age<5)continue
  }else if(c>peak){
   // Even an untradeable breakout advances the structure.
   number++;k=i;support=Infinity
   const consumed=locked
   locked=false
   if(consumed||i<20||c<=o)continue
   let sum=0
   for(let j=i-20;j<i;j++)sum+=b[j][5]
   if(!sum||v<1.5*sum/20)continue
   rv=v/(sum/20);stage='Breakout'
  }else if(l<support){
   const consumed=locked
   locked=true
   if(consumed||l<support*.96||c<=support)continue
   stage='Sweep'
  }else if(!locked&&c<=support*1.02)stage='Near support'
  else if(locked)continue
  if(i<39)continue
  let turnover=0
  for(let j=i-19;j<=i;j++)turnover+=b[j][4]*b[j][5]
  if(turnover/20<2e7)continue
  const floor=age===5?support:level
  const origin=b[index+1][0],entryMin=stage==='Breakout'?peak:floor
  signals.set(i,{vali:true,baseNo,day,stage,route:stage,rv,origin,
   kind:'Base '+baseNo,peak,peakDay:b[index][0],
   rise:peak/b[a][3]-1,depth:1-Math.min(floor,l)/peak,pivot:peak,trigger:floor,
   bottom:floor,floor:Math.min(floor,l),entryMin,entryMax:entryMin*1.03,
   run:[[b[a][0],b[a][3]],[b[index][0],peak]],support:[[origin,floor],[day,floor]],
   sweepDay:stage==='Sweep'?day:null,bars:['Sweep','Breakout'].includes(stage)?age-1:age})
 }
 return signals
}
// Mirror vali.structure on the signal prefix. The latest high still
// determines pullback depth, even when it belongs to a recovery.
function valiLeg(b,k){
 let a=Math.max(0,k-252)
 for(let j=a+1;j<k;j++)if(b[j][3]<b[a][3])a=j
 let top=a+1
 for(let j=top+1;j<=k;j++)if(b[j][2]>b[top][2])top=j
 if(top<k){
  if(k-top<2)return null
  let low=k-1
  for(let j=low-1;j>top;j--)if(b[j][3]<b[low][3])low=j
  const correction=1-b[low][3]/b[top][2]
  if(k-top<5||correction<.12||correction>.40||b[k][2]<b[low][3]*1.08){
   a=low;top=k
  }
 }
 let prior=a
 for(let j=a+1;j<top;j++){
  if(b[j][2]>b[prior][2])prior=j
  else if(b[j][3]<=b[prior][2]*.75){
   a=j
   for(let n=j+1;n<top;n++)if(b[n][3]<b[a][3])a=n
   prior=a;j=a
  }
 }
 return {rise:b[top][2]/b[a][3]-1,run:[[b[a][0],b[a][3]],[b[top][0],b[top][2]]]}
}
function valiBounce(b,i){
 if(i<39)return null
 const [day,o,,l,c]=b[i]
 if(c<=o||c<=b[i-1][4])return null
 let k=i,turn=0
 for(let j=i;j>=i-49&&j>=0;j--){
  if(b[j][2]>b[k][2])k=j
  if(j>i-20)turn+=b[j][4]*b[j][5]
 }
 if(i-k<3||k<5||turn/20<2e7)return null
 let d=k+1
 for(let j=k+1;j<=i;j++)if(b[j][3]<b[d][3])d=j
 const peak=b[k][2],floor=b[d][3],depth=1-floor/peak
 if(d===i||i-d>5||l<floor||c>floor*1.06||depth<.10||depth>.35)return null
 const leg=valiLeg(b,k)
 if(!leg||leg.rise<.30-1e-10)return null
 const {rise,run}=leg
 // First higher green close after this low, not every rising candle.
 for(let j=d+1;j<i;j++)if(b[j][4]>b[j][1]&&b[j][4]>b[j-1][4])return null
 return {vali:true,bounce:true,day,kind:'Low reversal',rise,depth,stage:'Reversal',peak,peakDay:b[k][0],
  floor,pivot:floor,trigger:floor,origin:b[d][0],run,
  support:[[b[d][0],floor],[day,floor]],bars:0}
}
// Read only the signal candle and earlier candles. Freeze base before the sweep.
function valiSetup(b,i,style='base'){
 if(style==='sequence')return valiBases(b.slice(0,i+1)).get(i)||null
 if(style==='bounce')return valiBounce(b,i)
 const length=style==='short'?5:10
 if(i<39)return null
 const day=b[i][0]
 let turn=0
 for(let j=i;j>i-20;j--)turn+=b[j][4]*b[j][5]
 if(turn/20<2e7)return null
 const d=i
 const start=d-length
 let support=Infinity,top=0
 for(let j=start;j<d;j++){support=Math.min(support,b[j][3]);top=Math.max(top,b[j][2])}
 if(top/support>1.12)return null
 const floor=b[d][3]
 if(floor>=support||floor<support*.96||b[d][4]<=support)return null
 let first=-1,last=-1
 for(let j=start;j<d;j++)if(b[j][3]<=support*1.02){
  if(first<0)first=j
  last=j
 }
 if(last-first<2)return null
 let k=start-1
 for(let j=k-1;j>=Math.max(0,d-50);j--)if(b[j][2]>b[k][2])k=j
 if(k<5||b[k][2]<=top)return null
 const peak=b[k][2],depth=1-floor/peak
 if(depth<.10||depth>.35)return null
 const leg=valiLeg(b,k)
 if(!leg||leg.rise<.30-1e-10)return null
 const {rise,run}=leg
 return {vali:true,day,kind:'Base sweep',rise,depth,stage:'Reversal',peak,peakDay:b[k][0],floor,
  pivot:top,trigger:support,origin:b[start][0],bottom:support,run,
  support:[[b[start][0],support],[b[d][0],support]],sweepDay:b[d][0],bars:length}
}
function valiOpen(p,bar){
 const [,o,h,l]=bar
 if(p.baseNo)return ['Sweep','Breakout'].includes(p.route)&&h>l&&o>=p.entryMin&&o<=p.entryMax
 return h>l&&o>=p.trigger&&(!p.bounce||o>p.floor)&&o<=p.floor*1.086
}
function valiExit(t,b,i,limit){
 const [day,o,h,l,c]=b[i]
 let reason,fill
 if(o<=t.stop){reason='SL hit';fill=o}
 else if(o>=t.target){reason='Target hit';fill=o}
 else if(l<=t.stop){reason='SL hit';fill=t.stop}
 else if(h>=t.target){reason='Target hit';fill=t.target}
 else if(i-t.at+1>=limit){reason='Time exit';fill=c}
 else return null
 return {...t,stage:'Exit',ended:day,reason,fill,endIndex:i}
}
// A pending signal can only show a reference plan. Fills use the next open.
function valiChartPlan(p){
 if(!p?.vali||p.watchOnly)return null
 if(p.entry)return {entry:p.entry,stop:p.stop,target:p.target,day:p.opened,est:false}
 if(!['Sweep','Breakout','Reversal'].includes(p.stage))return null
 const entry=p.entryMin??p.trigger
 return {entry,stop:entry*.92,target:entry*1.35,day:p.day,est:true}
}
function valiMilestones(t,b,i){
 if(!t.bars||!t.pivot)return
 if(t.sweepDay&&!t.reversalDay&&b[i][4]>Math.max(b[i][1],b[t.at-1][2]))t.reversalDay=b[i][0]
 const [day,o,,l,c,v]=b[i]
 if(!t.breakoutDay){
  if(c<=t.pivot||c<=o||i<20)return
  let sum=0
  for(let j=i-20;j<i;j++)sum+=b[j][5]
  if(sum>0&&v>=1.5*sum/20)t.breakoutDay=day
 }else if(!t.retest&&day>t.breakoutDay&&l>=t.pivot*.97&&l<=t.pivot*1.02&&c>=t.pivot){
  t.retest=day
 }
}
function valiReplay(b,risk=.08,limit=126,gain=.35,approved=null,style='base',bases=style==='sequence'?valiBases(b):null){
 let trade=null,last=null,used=''
 const log=[]
 for(let i=39;i<b.length;i++){
  if(trade&&!trade.entry){
   if(!valiOpen(trade,b[i]))trade=null
   else{
    const [opened,entry]=b[i]
    used=trade.bounce?trade.origin:trade.peakDay
    trade={...trade,stage:'Open',opened,entry,at:i,stop:entry*(1-risk),target:entry*(1+gain)}
    if(trade.route==='Breakout')trade.breakoutDay=trade.day
   }
  }
  if(trade){
   const exit=valiExit(trade,b,i,limit)
   if(!exit)valiMilestones(trade,b,i)
   if(exit){log.push(exit);trade=null}
   last=exit||trade
   continue
  }
  const p=approved&&!approved.has(b[i][0])?null:bases?bases.get(i):valiSetup(b,i,style)
  last=p&&(p.bounce?p.origin:p.peakDay)!==used&&(!approved||approved.has(p.day))?p:null
  if(last&&approved)last={...last,financial:approved.get(p.day)}
  if(last&&['Reversal','Sweep','Breakout'].includes(last.stage))trade=last
 }
 return {last,log}
}

function installDhanayoga(){
 const btn=document.createElement('button'),pane=document.createElement('div')
 btn.id='dyBtn';btn.textContent='Dhanayoga';btn.setAttribute('aria-pressed','false')
 const valiBtn=document.createElement('button')
 valiBtn.id='valiBtn';valiBtn.textContent='Vali';valiBtn.setAttribute('aria-pressed','false')
 $('breakoutTab').after(btn,valiBtn)
 pane.id='dyPane';pane.hidden=true
 document.querySelector('#tracking aside').prepend(pane)
 pane.innerHTML=`<div class="dyHead"><strong id="dyTitle">Dhanayoga</strong><select id="valiRange" aria-label="Vali scan range"><option value="1">Daily</option><option value="21">21 sessions</option><option value="205">205 sessions</option></select><button id="dyRefresh">Rescan</button><button id="dyClose" aria-label="Leave Dhanayoga">×</button></div>
 <div class="dyModes" id="dyModes"><button data-dy="dip">EMA20 dip</button><button data-dy="D">Daily patterns</button><button data-dy="W">Weekly</button></div>
 <div id="valiTools" hidden>
  <div class="vChoice"><label for="valiPatterns">Pattern</label><select id="valiPatterns"></select></div>
  <div id="valiFilters" hidden><div id="valiBases" role="group" aria-label="Base number"></div>
   <select id="valiMore" aria-label="More bases"></select>
  </div>
 </div>
 <progress id="dyProgress" hidden></progress>
 <div class="dyHead"><select id="dyStage" aria-label="Filter stage"></select><input id="dySearch" type="search" placeholder="Find stock" aria-label="Search Dhanayoga"></div>
 <div id="dyList"></div>
 <details id="dyNotes"><summary><span id="dyBrief" role="status"></span><b>Details</b></summary><div id="dyStatus"></div><div id="dyRules"></div></details>`
 const css=document.createElement('style')
 css.textContent=`
 body.dyMode #tracking aside>:not(#dyPane),body.dyMode :is(#entries,#rulesBtn,#patternScope,#strengthPanel,#entryTrackerTab,#showReports){display:none!important}
 body.dyMode header .right :is(#dyBtn,#valiBtn)[aria-pressed=true]{color:#083333;background:#85f2d9}
 body.dyMode header .right #breakoutTab{background:transparent;color:white}
 #dyPane:not([hidden]){display:flex;flex-direction:column;min-height:0;flex:1;background:#fff;overflow:hidden;color:#183356}
 #dyPane .dyHead,#dyPane .dyModes{display:flex;align-items:center;gap:5px;padding:4px 7px}
 .dyHead strong{flex:1;font-size:17px}
 #dyPane button,#dyPane input,#dyPane select{font:600 13px "Segoe UI",sans-serif;min-width:0;border:1px solid #ccd9e8;background:white;color:#193454;padding:7px;border-radius:6px;cursor:pointer}
 #dyPane #valiRange{width:auto;max-width:34%;font-size:12px}
 #dyPane #valiTools{padding:4px 7px 5px;border-block:1px solid #dce7ee;background:#f5f9fc;color:#365575;font:600 13px "Segoe UI",sans-serif}
 #valiTools .vChoice{display:flex;gap:10px;align-items:center;padding-left:4px}
 #dyPane #valiPatterns{flex:1;width:auto;color:#104477;padding:5px 8px}
 #dyPane #valiFilters{display:flex;gap:4px;align-items:stretch;margin-top:5px}
 #dyPane #valiBases{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));flex:1;gap:4px}
 #dyPane #valiBases button{display:flex;align-items:center;justify-content:center;gap:5px;padding:6px 1px;font-size:12px;white-space:nowrap}
 #dyPane #valiBases small{font:600 11px "Segoe UI",sans-serif;color:#40617f;background:#eaf0f6;border-radius:10px;padding:1px 5px}
 #dyPane #valiBases [aria-pressed=true] small{color:white;background:#ffffff30}
 #dyPane #valiMore{width:106px;font-size:12px;padding:4px}
 #dyPane #valiMore.selected{background:#006a61;color:white}
 #dyPane #valiMore option{color:#193454;background:white}
 @container (max-width:435px){
  #dyPane #valiBases button{flex-direction:column;gap:1px;padding:3px 1px}
  #dyPane #valiMore{width:90px;font-size:11px}
 }
 #dyPane .dyModes{padding-top:0;flex-wrap:wrap}
 #dyPane [hidden]{display:none!important}
 #dyPane #valiFilters .dyModes{padding:3px 0 0;gap:4px}
 #dyPane #valiFilters button{font-size:12px;padding:4px 3px}
 #dyPane :is(.dyHead,.dyModes) :is(select,input,button){padding:4px 6px}
 #dyPane .dyModes{scrollbar-width:none;position:relative}
 #dyPane .dyModes::-webkit-scrollbar{display:none}
 #dyPane .dyHead strong{font-size:15px}
 #dyPane #dyStage{width:49%}
 #dyPane #dyList button{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:6px;row-gap:1px;width:100%;text-align:left;padding:5px 9px;border:0;border-bottom:1px solid #e2eaf3;border-radius:0;font-size:14px;line-height:17px}
 #dyList button>*{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
 #dyList button[data-watch] span::after{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#b57414;vertical-align:middle;margin-left:6px}
 #dyPane #dyList button[aria-current=true]{background:#e5f2ff;box-shadow:inset 3px 0 #255ace}
 #dyPane #dyList button:hover{background:#f0f6fc}
 #stockDetails{display:none}
 body.dyMode #stockDetails{display:block;font-size:12px;color:#145690;margin-left:auto}
 #stockDetails[open]{flex-basis:100%}
 #stockDetails summary{cursor:pointer;white-space:nowrap}
 #stockDetails #dyDetail{max-height:110px;overflow:auto;margin-top:4px}
 #dyPane #dyNotes{padding:0;background:#f4f8fc;border-top:1px solid #dae4ed;font-size:12px;flex-shrink:0}
 #dyNotes summary{display:flex;align-items:center;padding:4px 8px;gap:5px}
 #dyNotes summary b{margin-left:auto;color:#145690}
 #dyNotes summary b::after{content:" ▾"}
 #dyNotes[open] summary b::after{content:" ▴"}
 #dyBrief{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
 #dyRules{padding:6px 9px}
 #dyPane #dyList{min-height:64px;overscroll-behavior:contain}
 #dyPane #valiFilters button[aria-pressed=true]{background:#006a61;border-color:#006a61;color:white}
 #dyPane .dyModes button{flex:auto;padding:8px 4px}
 #dyPane .dyModes [aria-pressed=true]{background:#184ba0;color:white;border-color:#184ba0}
 body.dyMode .plan{justify-content:flex-start;gap:8px;flex-shrink:0}
 body.dyMode #levels{gap:5px;min-width:0}
 #levels .dyLevel{font:700 15px/1.35 "Segoe UI",sans-serif;font-variant-numeric:tabular-nums;border-radius:5px;color:#1d4982;background:#e6f0ff;padding:4px 8px}
 #levels .dyEntry{color:#6037ad;background:#eee9ff}
 #levels .dyTarget{color:#00664e;background:#d9f6ed}
 #levels .dyStop{color:#ad2343;background:#ffebef}
 #dyPane select{width:56%}#dySearch{flex:1}
 #dyStatus,#dyDetail,#dyNotes{font:13px/1.5 "Segoe UI",sans-serif;padding:7px 10px;color:#234871;background:#eef5ff}
 #dyProgress{width:100%;height:5px}
 #dyList{overflow:auto;min-height:80px;flex:1}
 #dyList small{color:#425772;font:12px "Segoe UI",sans-serif}
 #dyList button>:nth-child(even){text-align:right}
 #dyList b{color:#007960;font-size:13px}
 #dyList [data-stage=Exit] b{color:#934b23;font-size:14px}
 #dyList [data-outcome="Target hit"] b{color:#00765e}
 #dyList [data-outcome="SL hit"] b{color:#be2847}
 #dyList [data-outcome="Time exit"] b{color:#465772}
 #dyDetail{background:#e7f9f5;color:#134940;white-space:pre-line}
 #dyNotes{max-height:32%;overflow:auto;background:white}
 #dyNotes summary{font-weight:700;cursor:pointer}
 header .right{flex-wrap:wrap;justify-content:flex-end;gap:5px}body:has(#tracking:not([hidden])) header{height:auto;min-height:50px}
 @media(max-width:800px){body.dyMode #tracking:not(.wide) aside{height:430px;max-height:60vh}}
 `
 document.head.append(css)
 let diagnostic='',blocked='',mode='dip',version=0,cache=[],found=[],history=[],review=null,asof='',busy=false,fail=0,token=null,waiting=false,complete=false
 const active=()=>!pane.hidden
 let valiType='sequence'
 const patterns=[['rally','Rally'],['sequence','Rally bases'],['correction','Rally correction'],['base','10-bar base + sweep'],['short','5-bar base + sweep'],['bounce','Low reversal'],['early','Early breakout']]
 const rallyMode=()=>mode==='V'&&valiType==='rally'
 const numberedMode=()=>mode==='V'&&valiType==='sequence'
 const earlyMode=()=>mode==='V'&&valiType==='early'
 const correctionMode=()=>mode==='V'&&valiType==='correction'
 const daily=()=>correctionMode()||earlyMode()||rallyMode()||numberedMode()&&$('valiRange').value==='1'
 let feed=null,nextPoll=0,polling=false,stamp='',baseFilter=0,autoPick=false
 const picker=$('valiPatterns')
 picker.replaceChildren(...patterns.map(([key,label])=>{
  const option=document.createElement('option')
  option.value=key;option.textContent=label
  return option
 }))
 picker.onchange=()=>{
  if(picker.value===valiType)return
  valiType=picker.value;switchMode('V',true)
 }
 function chooseBase(number){
  baseFilter=number
  render(true)
 }
 $('valiMore').onchange=()=>chooseBase(Number($('valiMore').value))
 function baseTabs(rows,past,n){
  const count=i=>rows.filter(r=>!i||r.p.baseNo===i).length
  $('valiBases').replaceChildren(...[0,1,2,3].map(i=>{
   const button=document.createElement('button'),badge=document.createElement('small')
   button.textContent=i?'Base '+i:'All'
   badge.textContent=count(i)
   button.append(badge)
   button.setAttribute('aria-pressed',String(i===n))
   button.setAttribute('aria-label',(i?'Base '+i:'All bases')+', '+count(i)+' current')
   button.onclick=()=>chooseBase(i)
   return button
  }))
  const more=$('valiMore')
  const numbers=[...new Set([...rows,...past].map(r=>r.p.baseNo).concat(n))].filter(i=>i>3).sort((a,b)=>a-b)
  more.hidden=!numbers.length
  more.replaceChildren(new Option('More bases','0'),...numbers.map(i=>new Option('Base '+i+' ('+count(i)+')',String(i))))
  more.value=n>3?String(n):'0'
  more.classList.toggle('selected',n>3)
 }
 function notifyVali(data){
  const notices=[]
  for(const record of data.rows){
   const {s,p}=record,plan=valiChartPlan(p)
   if(!plan&&!p.skipped)continue
   const levels=p.skipped?'No entry · next open outside rules':(plan.est?'Est. entry ₹'+fmt(plan.entry)+'–'+fmt(p.entryMax):'Entry ₹'+fmt(plan.entry))+' · SL ₹'+fmt(plan.stop)+' · Target ₹'+fmt(plan.target)
   for(const [date,kind] of [[p.sweepDay,'Sweep'],[p.reversalDay,'Sweep → Reversal'],[p.opened,'Model entry'],[p.ended,p.reason]]){
    if(date!==data.asof||!p.sweepDay)continue
    const body=[s,p.kind,kind,date,'Support ₹'+fmt(p.trigger),levels,p.ended?'Exit ₹'+fmt(p.fill):''].filter(Boolean).join(' · ')
    if(receiveAlert(['vali',s,p.day,kind,date].join(':'),s,'vali',kind,body,Date.now()/1000,record))notices.push(displayDate(body))
   }
  }
  if(!notices.length)return
  refreshInbox()
  if(desktop)try{new Notification('SwingLens · Vali',{body:notices.slice(0,2).join(' / '),tag:'vali-'+data.asof})}catch{}
 }
 function showFeed(){
  if(!active()||!daily())return
  const data=feed?.asof===rawDesk?.lens?.asof?feed:null
  waiting=!data;busy=false;blocked=''
  if(!data){set('dyStatus','Waiting for Vali daily scan…');render();info();draw();return}
  const records=correctionMode()?(data.corrections||[]):earlyMode()?(data.early||[]):data.rows.concat(data.technical||[])
  found=records.filter(r=>!r.p.ended&&(r.p.stage==='Rally')===rallyMode())
  if(rallyMode())found.sort((a,b)=>b.p.rise-a.p.rise)
  history=correctionMode()||rallyMode()||earlyMode()?[]:data.rows.filter(r=>r.p.ended)
  if(correctionMode())set('dyStatus',data.corrections?data.asof+' · '+found.length+' stocks · '+found.filter(r=>r.p.quality).length+' quality passed · Watch only':'Update runner for Rally correction')
  else if(earlyMode())set('dyStatus',data.early?data.asof+' · '+found.length+' stocks · Price and volume only · No model entry':'Update runner for early breakouts')
  else set('dyStatus',[data.asof+' close',data.checked+'/'+data.total+' stocks',data.rows.length+' verified',(data.technical?.length??0)+' watch only',data.done+'/'+data.reviews+' reviews',data.missing+' unavailable',data.error||'Paper only'].join(' · '))
  if(review&&!review.archived)review=records.find(r=>r.s===review.s&&r.p.day===review.p.day)||null
  render(autoPick&&!review)
  if(review)autoPick=false
  draw()
 }
 async function poll(){
  if(!connected||!rawDesk?.lens?.ready||polling||Date.now()<nextPoll)return
  const generation=epoch
  polling=true;nextPoll=Date.now()+10000
  try{
   const data=await api('/api/vali?feed=true&since='+encodeURIComponent(stamp))
   if(epoch!==generation||!connected||data.unchanged||data.waiting||data.asof!==rawDesk?.lens?.asof||!Array.isArray(data.rows))return
   const key=data.revision+'|'+data.done
   if(stamp===key)return
   stamp=key;feed=data;notifyVali(data);showFeed()
  }catch(e){
   if(epoch===generation&&active()&&daily())set('dyStatus',[404,422].includes(e.status)?'Update Windows runner for Vali':'Runner unavailable · retrying')
  }finally{polling=false}
 }
 const tf=()=>mode==='W'?'W':'D'
 const selected=()=>review?.s===chosen?review:found.find(r=>r.s===chosen&&r.p.stage!=='Exit')
 const set=(id,v)=>{
  if($(id).textContent!==displayDate(v))text(id,v)
  if(id==='dyStatus'){
   const parts=v.split(' · ')
   const brief=parts.filter(t=>/stocks$|histories$|checked$|verified$|unavailable|review|missing|retry|waiting|scanning/i.test(t))
   text('dyBrief',brief.length?brief.join(' · '):v)
   $('dyBrief').title=displayDate(v)
  }
 }
 const rules={
 sequence:'Sweep → Reversal = a later green daily close above the sweep high after the sweep. A skipped open gives no entry. No second entry. Rally ≥20% from a low within 32 sessions, no upper cap. First five bars after peak set support. Near support = close within 2% above support after formation. Sweep up to 4% below support and close back above, or green breakout close above peak with ≥1.5× prior 20-day volume. Breakout takes precedence. Next open 0–3% above the respective level. One signal per base. A close above the peak starts the next leg. After support fails, a 20% recovery to a higher high with five bars holding above old support can also form a base. Reset on two closes below support with either a 30% closing drawdown on both or a 15% drawdown with both closes and SMA50 below SMA200. No time expiry. Levels shows older cycles in muted colors. Past trades are paper replays using locally cached, qualifying filings only. Average turnover ≥₹2 cr over 20 days. Previous quarter ≤150 days old, filed before signal · sales YoY ≥10%, profit YoY ≥15%, EPS positive. SL 8%, target 35%, time exit 126 sessions. Gaps at open, SL first on ambiguous bars. Gross model results within chosen window.',
 V:'Experimental daily model. Rally ≥30% within 252 sessions. A higher peak followed by a 12–40% correction and ≥8% rebound over a combined ≥5 sessions separates rally from recovery. Pullback measured from the recent peak. Pullback 10–35%. Base sweep · 5 or 10 bars within 12%, with two lows near support at least two bars apart. Sweep ≤4% below support and close back above. Low reversal · no base required. First green higher close within 5 bars after a pullback low and within 6% of it. 20-day average turnover ≥₹2 cr. Previous filing only · quarter no older than 150 days · sales YoY ≥10%, profit YoY ≥15%, EPS positive. Next open from support to 8.6% above sweep low. No flat bars. One position at a time per symbol in the chosen window. One entry per peak for sweeps or per new low for reversals. Exit at −8%, +35% or session 126. Gaps at open, SL first on ambiguous bars. Choose history for entries and exits. Type a symbol and press Enter to limit filing requests. Only loaded sessions count. Figures gross. No orders.',
 dip:'First close below EMA20 in a rising trend. Prior 60-bar relative strength ≥75th percentile and positive. At least half of tracked small caps above SMA50. Two of three checks required — shallow dip above EMA50, quiet volume, up-volume ≥55%. Runner peers replace historical index members. Sector check unavailable. Model at next open, exit on close of day 30, no fixed stop. Exit list covers the last 100 bars.',
 D:'Daily bases over 8, 20 or 45 bars. ',
 W:'Weekly bases over 6, 14 or 26 bars. The current week waits for Friday or the next week. Dates label the first trading day. '}
 function info(){
  if(!active())return
  if(busy||waiting||blocked){set('dyDetail',blocked||'Waiting for daily scan…');set("modelName",mode==="V"?"Vali":"Dhanayoga");set("levels",blocked||"Waiting for daily scan…");return}
  const p=selected()?.p
  const label=mode==='V'?'Vali':mode==='dip'?'EMA20 dip':mode==='W'?'Weekly patterns':'Daily patterns'
  const f=p?.financial
  const quality=p?.watchOnly?'Watch only · '+p.watchOnly:f?'Q ended '+f.quarter+' · Filed '+f.filed+' · Sales +'+f.salesYoY+'% · Profit +'+f.profitYoY+'% YoY · EPS ₹'+fmt(f.eps):''
  const early=p?.early||(p&&legsFor(chosen,p))?.find(leg=>leg.early)?.early
  const event=early?'Early breakout '+early.day+' · Close ₹'+fmt(early.close)+' > ₹'+fmt(early.level)+' · '+fmt(early.rv)+'× vol':''
  const detail=p?[p.stage,p.kind===p.stage?null:p.kind,p.day,quality,event,p.vali&&p.peak?'Peak ₹'+fmt(p.peak)+' · '+p.peakDay+' · Pullback −'+Math.round(p.depth*100)+'%':'',p.rv!=null?fmt(p.rv)+'× vol':'',p.rs?'RS '+Math.round(p.rs)+' · Breadth '+Math.round(p.breadth)+'%':p.rise?(p.vali?'Range gain ':'Prior leg ')+Math.round(100*p.rise)+'%':'',p.reversalDay?'Reversal '+p.reversalDay:'',p.retest?'Retest '+p.retest:''].filter(Boolean).join(' · '):'Select a result to see the annotated chart.'
  const fields=p?.early?event+' · Watch only · No entry':p?.watchOnly?[p.kind,p.trigger?(p.correction&&p.retest?'Prior high ₹':'Support ₹')+fmt(p.trigger):'Rally +'+fmt(p.rise*100)+'%',p.watchOnly,'Watch only · No entry'].join(' · '):p?.stage==='Rally'&&p.vali?'Rally +'+fmt(p.rise*100)+'% · Peak ₹'+fmt(p.peak)+' · '+p.bars+'/5 sessions after peak · Watch only':p?.vali?[p.baseNo?p.kind:'','Support ₹'+fmt(p.trigger),!p.sweepDay?'':'Sweep low ₹'+fmt(p.floor),p.bars?'Base high ₹'+fmt(p.pivot):'',p.skipped?'No entry · next open outside rules':p.baseNo?(!['Sweep','Breakout'].includes(p.route)?p.route+' · No entry':!p.entry?p.route+' · Next open ₹'+fmt(p.entryMin)+'–'+fmt(p.entryMax):''):p.stage==='Reversal'?'Next open ₹'+fmt(p.trigger)+'–'+fmt(p.floor*1.086):'',p.entry?'Entry ₹'+fmt(p.entry)+' · '+p.opened+' · Target ₹'+fmt(p.target)+' · SL ₹'+fmt(p.stop):'',p.ended?p.reason+' · '+p.ended+' · '+change({prev:p.entry,price:p.fill})+' gross':''].filter(Boolean).join(' · '):p?[p.pivot?(p.rs?'EMA20 ':'Pivot ')+fmt(p.pivot):'',p.entry?'Entry '+fmt(p.entry)+' · '+p.opened:p.stage==='Breakout'?'Pending · Next open ₹'+fmt(p.pivot)+'–'+fmt(Math.min(p.pivot*1.03,p.stop/.88)):p.stage==='Dip'?'Await next open':'',p.stop?'SL '+fmt(p.stop):'',p.target?'2R '+fmt(p.target):'',p.ended?p.reason+' '+fmt(p.fill)+' · '+p.ended+' · '+change({prev:p.entry,price:p.fill})+' gross':''].filter(Boolean).join('  ·  '):''
  const pending=valiChartPlan(p)
  const summary=fields+(p?.vali&&p.peakDay&&!rawDesk?.lens?.valiStructure&&!p.structure?' · Update runner for swing history':'')+(pending?.est?' · Est. SL ₹'+fmt(pending.stop)+' · Est. target ₹'+fmt(pending.target)+' at minimum entry':'')
  set('dyDetail',detail+(emaInfo(p)?'\n'+p.day+' · '+emaInfo(p):'')+(summary?'\n'+summary:''))
  set('modelName',label)
  const hint=$('tf').value!==tf()?'Return to '+label+' timeframe for drawings':''
  if(!p?.opened||!(p.entry>0)){
   const compact=p?.early?summary:p?.watchOnly&&!p.correction?'Watch only · '+p.watchOnly+' · No entry':summary||detail
   set('levels',hint||[compact,emaInfo(p)].filter(Boolean).join(' · '));return
  }
  const chips=[
   ['Entry date '+p.opened,''],
   ['Entry ₹'+fmt(p.entry),'dyEntry'],
   [p.target?'Target ₹'+fmt(p.target)+(p.vali?' (+35%)':' (2R)'):'No fixed target',p.target?'dyTarget':''],
   [p.stop?'SL ₹'+fmt(p.stop):'No fixed SL',p.stop?'dyStop':'']
  ]
  if(p.pivot&&!p.bounce)chips.push([(p.vali?'Base high':mode==='dip'?'EMA20':'Pivot')+' ₹'+fmt(p.pivot),''])
  if(p.ended){
   chips.push([p.reason+' ₹'+fmt(p.fill),p.reason==='Target hit'?'dyTarget':p.reason==='SL hit'?'dyStop':''],
    ['Exit date '+p.ended,''],[change({prev:p.entry,price:p.fill})+' gross',''])
  }
  if(emaInfo(p))chips.push([p.day+' · '+emaInfo(p),''])
  if(p.vali&&p.retest)chips.push(['Retest '+p.retest,''])
  if(p.baseNo)chips.unshift([p.kind+' · '+p.route,''])
  if(p.vali)chips.push(['Support ₹'+fmt(p.trigger),''])
  const nodes=chips.map(([value,kind])=>{
   const el=document.createElement('span')
   el.className='dyLevel '+kind
   el.textContent=displayDate(value)
   return el
  })
  if(hint)nodes.push(hint)
  $('levels').replaceChildren(...nodes)
 }
 // Daily records already carry runner pivots. Ask the same runner for
 // historical drawings independently of the (slower) financial checks.
 const phases=new Map(),cycleCache=new Map()
 // Only request the selected chart. Panning reuses this snapshot until
 // an older page is prepended, the runner rescans or a new session closes.
 function chartCycles(p){
  if(!rawDesk?.lens?.valiCycles||!current?.bars?.length)return
  const s=chosen,day=p.day,key=[epoch,s,day,current.bars[0][0],feed?.revision].join('|')
  const old=cycleCache.get(key)
  if(old&&(!old.retry||old.retry>Date.now()))return old.data
  const slot={}
  if(cycleCache.size>=32)cycleCache.delete(cycleCache.keys().next().value)
  cycleCache.set(key,slot)
  api('/api/vali?'+new URLSearchParams({symbol:s,day,cycles:'true'})).then(data=>{
   if(cycleCache.get(key)!==slot)return
   if(data.symbol!==s||data.day!==day||!Array.isArray(data.zones))throw Error('Missing cycles')
   slot.data=data
   if(active()&&chosen===s&&selected()?.p.day===day)draw()
  }).catch(()=>{slot.retry=Date.now()+30000})
 }

 function emaInfo(p){
  if(!p?.vali)return ''
  const e=p.ema||legsFor(chosen,p)?.[0]?.ema
  if(!e||e.day!==p.day)return ''
  return ['EMA '+e.trend,e.below?'Below EMA20':'',e.event?e.event.name+' · '+e.event.day:''].filter(Boolean).join(' · ')
 }
 const phaseKey=(s,p)=>[s,p.day,p.peakDay,p.run?.[0]?.[0],p.peak].join('|')
 const legsFor=(s,p)=>p.structure||phases.get(phaseKey(s,p))
 async function loadPhases(s,p){
  if(!p.vali||!p.peakDay||!rawDesk?.lens?.valiStructure||legsFor(s,p))return
  const version=epoch,key=phaseKey(s,p),initialWidth=width
  try{
   const q=new URLSearchParams({symbol:s,day:p.day,peak:p.peakDay,anchor:p.baseNo?p.run?.[0]?.[0]||'':''})
   const data=await api('/api/vali?'+q)
   if(version!==epoch||data.symbol!==s||data.day!==p.day||data.peak!==p.peakDay||!Array.isArray(data.structure))return
   if(phases.size>=256)phases.delete(phases.keys().next().value)
   phases.set(key,data.structure)
   if(!active()||chosen!==s||!review||phaseKey(s,review.p)!==key)return
   if(!offset&&width===initialWidth&&!p.ended)width=Math.max(width,(data.structure[0]?.sessions||0)+6)
   draw();info()
  }catch{if(review?.p===p)set('dyStatus','Swing history unavailable · Refresh to retry')}
 }
 function pickStock(record){
  const {s,p}=record
  if(book?.failed||book?.writing){$('dyNotes').open=true;set('dyStatus','Finish saving your drawing before switching.');return}
  $('tf').value=tf();$('marks').checked=true
  review=record;resetView();choose(s)
  width=mode==='V'?Math.max(openingWidth(),(legsFor(s,p)?.[0]?.sessions||0)+6):mode==='W'?60:100
  loadPhases(s,p)
  offset=0;focusDay=p.ended?p.day:''
  draw();info()
  for(const el of $('dyList').children)el.setAttribute('aria-current',String(el.dataset.symbol===chosen&&el.dataset.signal===p.day))
 }
 function render(auto=false){
  if(!active())return
  if(busy||waiting||blocked){
   $('valiFilters').hidden=true
   const label=busy?'Scanning…':waiting?'Waiting for history…':'Scan unavailable'
   $('dyStage').replaceChildren(new Option(label,'All'));$('dyStage').disabled=true
   $('dyList').textContent=blocked||label
   set('dyDetail',blocked?'Check runner status and rescan.':'The list will appear after the scan.')
   return
  }
  $('dyStage').disabled=false
  const query=$('dySearch').value.trim().toUpperCase()
  const numbered=numberedMode()
  $('valiFilters').hidden=!numbered
  const currentRows=found.filter(r=>r.p.stage!=='Exit'&&r.s.includes(query))
  const previousRows=history.filter(r=>r.s.includes(query))
  const n=numbered?baseFilter:0
  const list=currentRows.filter(r=>!n||r.p.baseNo===n),past=previousRows.filter(r=>!n||r.p.baseNo===n)
  if(numbered)baseTabs(currentRows,previousRows,n)
  const stages=mode==='V'?(numbered?['Watching','Near support','Breakout']:[]):mode==='dip'?[]:['Rally','Consolidation','Near pivot','Price break','Retest']
  const filter=$('dyStage'),old=filter.value
  const entries=list.filter(r=>r.p.entry>0&&r.p.opened&&!r.p.ended).sort((a,b)=>b.p.opened.localeCompare(a.p.opened))
  const pending=list.filter(r=>!r.p.watchOnly&&!r.p.entry&&['Breakout','Dip','Reversal','Sweep'].includes(r.p.stage))
  const outcome=p=>p.reason==='30 bars'?'Time exit':p.reason||'Exit'
  const outcomes=mode==='V'?['Target hit','SL hit','Time exit']:mode==='dip'?['Time exit']:['Target hit','SL hit','Pivot lost','Time exit']
  const groups=new Map([['All',list],['Active entries',entries],['Pending',pending],['Exit',past],...outcomes.map(k=>[k,past.filter(r=>outcome(r.p)===k)]),...stages.map(k=>[k,list.filter(r=>r.p.stage===k)])])
  if(mode==='V'){
   groups.set('Verified',list.filter(r=>!r.p.watchOnly))
   groups.set('Watch only',list.filter(r=>r.p.watchOnly))
  }
  if(numbered){
   groups.set('Sweep',list.filter(r=>r.p.sweepDay&&!r.p.reversalDay))
   groups.set('Sweep → Reversal',list.filter(r=>r.p.reversalDay))
   groups.set('Retest',list.filter(r=>r.p.retest))
  }
  if(mode==='V')for(const n of [100,200,300,400,500,600,700])groups.set('Range gain ≥'+n+'%',list.filter(r=>r.p.rise>=n/100))
  if(correctionMode()){
   groups.clear()
   groups.set('All',list)
   for(const stage of ['Swing high retest','Support sweep'])groups.set(stage,list.filter(r=>r.p.stage===stage))
   groups.set('Quality passed',list.filter(r=>r.p.quality))
  }
  const names={All:numbered?'All stages':'Current',Pending:mode==='V'?(valiType==='sequence'?'Pending':'Reversal · Pending'):mode==='dip'?'Dip · Pending':'Breakout · Pending'}
  filter.replaceChildren(...Array.from(groups,([k,v])=>new Option((names[k]||k)+' · '+v.length,k)))
  filter.value=groups.has(old)?old:'All'
  const visible=rallyMode()||earlyMode()?list:groups.get(filter.value)
  const host=$('dyList');host.replaceChildren()
  for(const {s,p,close} of visible){
   const row=document.createElement('button')
   row.dataset.signal=p.day;row.dataset.symbol=s;row.dataset.stage=p.stage;row.dataset.outcome=p.ended?outcome(p):'';row.setAttribute('aria-current',String(s===chosen&&p.day===review?.p.day))
   const stage=p.ended?outcome(p):p.reversalDay?'Sweep → Reversal':p.stage
   const sub=p.ended?'₹'+fmt(p.entry)+' → ₹'+fmt(p.fill):filter.value==='Active entries'?'Entry '+displayDate(p.opened):
    p.correction?'−'+fmt(100*p.depth)+'% · ₹'+fmt(p.trigger)+(p.quality?' · Quality ✓':''):p.early?'₹'+fmt(p.early.level)+' · '+fmt(p.rv)+'× vol':p.vali?[p.baseNo?p.kind:'',p.entry?p.route:'',p.structure?.length?'Rally +'+Math.round(p.structure.filter(l=>l.name==='Rally').at(-1).change*100)+'%':'Range +'+Math.round(p.rise*100)+'%'].filter(Boolean).join(' · '):p.reason||p.kind
   if(p.watchOnly){
    row.dataset.watch='true'
    row.title='Watch only · '+p.watchOnly
    row.setAttribute('aria-label',[s,stage,sub,fmt(close),row.title].join(', '))
   }
   for(const [tag,v] of [['span',s],['b',stage],['small',sub],['small',p.ended?displayDate(p.ended):'₹'+fmt(filter.value==='Active entries'?p.entry:close)]]){
    const el=document.createElement(tag);el.textContent=v;row.append(el)
   }
   row.onclick=()=>pickStock({s,p,close});host.append(row)
  }
  if(!visible.length)host.textContent=daily()?(!feed?.technical&&feed?.missing?'Update runner for technical previews · Missing financials':'No matches for these filters · Check All bases or search'):mode==='V'?'No matches for this filter. Check Current or the selected range.':filter.value==='Active entries'?'No open entries in this scan. Check Pending or Exit.':'No matches in this list.'
  if(auto&&visible.length)pickStock(visible[0])
  else if(auto){review=null;draw()}
  info()
 }
 let valiRun=0
 async function scanVali(){
  const id=++valiRun,items=[],style=valiType||'base'
  const valid=()=>id===valiRun&&active()&&mode==='V'&&!busy
  found=[];history=[];review=null
  for(const r of cache){
   const b=r.valiBars

   const bases=style==='sequence'?valiBases(b):null
   for(let i=b.length-1;i>=Math.max(39,b.length-(Number($('valiRange').value)||1));i--){
    const p=bases?bases.get(i):valiSetup(b,i,style)
    if(p&&(i===b.length-1||['Reversal','Sweep','Breakout'].includes(p.stage)&&valiOpen(p,b[i+1])))items.push({r,p,bases})
   }
  }
  items.sort((a,b)=>b.p.day.localeCompare(a.p.day))
  const approved=new Map(),checks=new Map()
  const pendingByStock=new Map()
  for(const {r} of items)pendingByStock.set(r.s,(pendingByStock.get(r.s)||0)+1)
  let done=0,missing=0,errors=0,upgrade=false
  function show(){
   const left=items.length-done
   const results=new Map()
   found=[];history=[]
   for(const {r,bases} of items){
    if(pendingByStock.get(r.s)||results.has(r.s)||!approved.has(r.s))continue
    const result=valiReplay(r.valiBars,.08,126,.35,approved.get(r.s),style,bases)
    results.set(r.s,result)
    if(result.last&&!result.last.ended)found.push({s:r.s,p:result.last,close:r.b.at(-1)[4]})
    for(const p of result.log)history.push({s:r.s,p,close:p.fill})
   }
   history.sort((a,b)=>b.p.ended.localeCompare(a.p.ended))
   // Publish every current technical match before the first network request.
   // Open/exit history and pending trade plans still require dated financials.
   const verified=found.length
   const shown=new Set(found.map(r=>r.s))
   for(const {r,p} of items){
    if(p.day!==asof||shown.has(r.s))continue
    const watchOnly=checks.get(p)||(upgrade||errors>=3?'Awaiting filing retry':'Checking filings')
    found.push({s:r.s,p:{...p,watchOnly},close:r.b.at(-1)[4]})
   }
   const msg=upgrade?'Update Windows runner for Vali':errors>=3?'Filings paused · partial scan':left?'Checking filings…':'Research only'
   const closed=history.length,wins=history.filter(x=>x.p.fill>x.p.entry).length
   set('dyStatus',[asof,cache.length+' histories',verified+' verified',found.length-verified+' watch only',msg,done+'/'+items.length+' reviews',missing+' missing',closed?closed+' exits · '+wins+' positive gross':'',diagnostic].filter(Boolean).join(' · '))
   if(review)review=found.concat(history).find(r=>r.s===review.s&&r.p.day===review.p.day)||null
   if(!left)rememberPlans()
   render(!review&&!$('dySearch').value)
   if(review)draw()
  }
  show()
  for(const {r,p} of items){
   if(!valid())return
   try{
    const data=await api('/api/vali?symbol='+encodeURIComponent(r.s)+'&day='+p.day,'GET',undefined,undefined,AbortSignal.timeout(90000))
    if(!valid())return
    if(data.symbol!==r.s||data.day!==p.day){upgrade=true;break}
    const f=data.financial
    errors=0
    if(!f?.quarter||!f.filed||f.filed>=p.day||f.quarter>f.filed||![f.salesYoY,f.profitYoY,f.eps].every(Number.isFinite)){missing++;checks.set(p,data.issue||'Financial data unavailable')}
    else if(f.salesYoY>=10&&f.profitYoY>=15&&f.eps>0){
     if(!approved.has(r.s))approved.set(r.s,new Map())
     approved.get(r.s).set(p.day,f)
     checks.set(p,'Checking trade history')
    }else checks.set(p,'Quality filter failed')
   }catch(e){
    if(!valid())return
    if([403,404,405].includes(e.status)){upgrade=true;break}
    missing++;errors++;checks.set(p,'Filing request failed')
   }
   pendingByStock.set(r.s,pendingByStock.get(r.s)-1)
   done++
   if(errors>=3)break
   if(done<items.length&&(done===1||done%10===0))show()
  }
  if(valid())show()
 }
 function compute(){
  review=null;history=[]
  if(mode==='V'&&cache.length){blocked='';scanVali();return}
  const dips=mode==='dip'?dyDips(cache,100,(s,p)=>history.push({s,p,close:p.fill})):null
  found=[]
  for(const r of cache){
   const seq=mode==='W'?dyWeekly(r.b,asof):r.b
   const replay=dips?null:dyReplay(seq,mode==='W',true)
   if(replay)for(const p of replay.log)history.push({s:r.s,p,close:p.fill})
   const p=dips?dips.answer.get(r.s):replay.last
   if(p)found.push({s:r.s,p,close:seq.at(-1)[4]})
  }
  history.sort((a,b)=>b.p.ended.localeCompare(a.p.ended))
  found.sort((a,b)=>(b.p.ended||b.p.day).localeCompare(a.p.ended||a.p.day)||a.s.localeCompare(b.s))
  const n=dips?.peers.get(asof)?.returns.length||0
  const tested=dips?cache.filter(r=>r.b.length>=62).length:cache.filter(r=>(mode==='W'?dyWeekly(r.b,asof):r.b).length>=(mode==='W'?12:14)).length
  blocked=!cache.length?'No daily histories loaded. No stocks evaluated.':!tested?'Not enough completed candles.':dips&&n<150?'EMA20 needs 150 small-cap peers with 62 bars. Try Daily patterns.':''
  set('dyStatus',[asof+' close',cache.length+' loaded',blocked?'Scan unavailable':tested+' checked',dips?n+' small-cap peers':'',diagnostic].filter(Boolean).join(' · '))
  rememberPlans();render(true)
 }
 function switchMode(next,preserve=false){
  valiRun++;mode=next
  $('valiTools').hidden=mode!=='V'
  $('valiRange').hidden=mode!=='V'||correctionMode()||rallyMode()||earlyMode()
  $('dyStage').hidden=rallyMode()||earlyMode()
  if(mode==='V')picker.value=valiType
  baseFilter=0;review=null;autoPick=true
  $('valiFilters').hidden=!numberedMode()
  $('dyModes').hidden=mode==='V'
  set('dyTitle',mode==='V'?'Vali':'Dhanayoga')
  btn.setAttribute('aria-pressed',String(mode!=='V'))
  valiBtn.setAttribute('aria-pressed',String(mode==='V'))
  if(mode!=='V'||!preserve)$('dySearch').value=''
  $('dyStage').value='All'
  for(const m of pane.querySelectorAll('[data-dy]'))m.setAttribute('aria-pressed',String(m.dataset.dy===mode))
  set('dyRules',rules[mode==='V'&&valiType==='sequence'?'sequence':mode]+(mode==='V'||mode==='dip'?'':'Rally ≥20% or consolidating after a prior rise or recovery. Breakout requires a green close above the base high at ≥1.5× base volume. Next open within 0–3% above pivot. Risk ≤12% to prior five-bar low. Retest holds pivot within −3% / +2%. Exit at SL, 2R, close 2% below pivot or '+(mode==='W'?'8 weeks':'30 sessions')+'. Stop first on ambiguous bars. Exits from loaded history only.')+' Independent interpretation of shared charts. No orders.')
  if(correctionMode())set('dyRules','Daily watch only. Peak in prior 126 sessions, up ≥30% from a preceding low within 252 sessions. Today’s low 15–40% below peak. Swing high retest within 2% of a broken high and close at or above it. Support sweep dips below a 20-day low or held pivot low and closes above it. Pivots use two bars on each side. Sweeps take priority. ₹2 cr average turnover over 20 sessions. Quality passed requires prior filing, sales +10%, profit +15%, positive EPS. EMA is context only.')
  if(earlyMode())set('dyRules','Closed daily green candle above the preceding 20 highs with ≥1.5× prior 20-session average volume and ₹2 cr average turnover. Daily technical watch only, independent of the base entry and financial checks.')
  if(mode==='V'&&!earlyMode())set('dyRules',$('dyRules').textContent+' Chart: runner traces 10% swings. Recovery follows a ≥12% correction and ≥8% bounce under an earlier high. Consolidation marks five bars within 12% with ≤4% close drift. Early breakout = green close over prior 20 highs on ≥1.5× volume. Range gain is a scan filter, not a single rally.')
  if(rallyMode())set('dyRules','At least 20% from a low within 32 sessions. A higher peak restarts the five-session count. Watch only until a base forms.')
  set('dyRefresh',daily()?'Refresh':'Rescan')
  if(daily()){cancel();found=[];history=[];showFeed();nextPoll=0;poll();return}
  if(complete&&asof===rawDesk?.lens?.asof){waiting=false;compute()}else if(!busy)scan();else render()
 }
 function cancel(){
  valiRun++;version++;token?.abort();busy=false;waiting=false;$('dyProgress').hidden=true
 }
 async function scan(){
  cancel()
  const l=rawDesk?.lens
  blocked=diagnostic="";complete=false;cache=[];found=[];history=[];review=null;fail=0
  if(!connected||!l?.ready||!l.asof){
   waiting=true;set('dyStatus','Waiting for completed runner history…');render();return
  }
  asof=l.asof
  const all=l.coverage.filter(q=>['Small','Mid'].includes(q.cap))
  const skipped=new Map()
  const skip=key=>{fail++;skipped.set(key,(skipped.get(key)||0)+1)}
  const eligible=all.filter(q=>{
   if(!q.history){skip('No history');return false}
   return true
  })
  const id=version
  let at=0,done=0
  busy=true;render()
  const progress=$('dyProgress')
  progress.hidden=false;progress.max=eligible.length||1;progress.value=0
  set('dyStatus','Reading completed candles from the runner…')
  async function readDaily(s){
   const key=[epoch,s,'D',asof].join('|')
   const cached=candleCache.get(key)
   if(cached?.bars?.some(b=>b[0]===asof))return cached
   // Match the chart URL and transport, without sharing its cancellation token.
   return api('/api/chart?symbol='+encodeURIComponent(s)+'&interval=D')
  }
  async function worker(){
   while(id===version&&at<eligible.length){
    const q=eligible[at++]
    try{
     const data=await readDaily(q.s)
     if(id!==version)return
     const result=dyBars(data,asof,1020)
     if(result.error)skip(result.error)
     else cache.push({s:q.s,cap:q.cap,b:result.b.slice(-205),valiBars:result.b})
    }catch(err){
     if(id!==version)return
     skip(err?.status?'HTTP '+err.status:err?.name==='TimeoutError'?'Timeout':err?.name==='SyntaxError'?'Invalid response':'Request failed ('+(err?.name||'unknown')+')')
    }
    progress.value=++done
    if(done%20===0)set('dyStatus','Daily histories · '+done+' / '+eligible.length+' · '+cache.length+' loaded')
   }
  }
  await Promise.all([worker(),worker(),worker()])
  if(id!==version)return
  busy=false;complete=true;progress.hidden=true
  diagnostic=[...skipped].map(([k,n])=>k+' '+n).join(' · ')
  compute()
 }
 function toggle(on){
  if(active()===on)return
  pane.hidden=!on;btn.setAttribute('aria-pressed',String(on));document.body.classList.toggle('dyMode',on)
  if(on){
   expandStocks(false)
   $('tracking').classList.remove('wide')
   selectG=false;manual=true
   $('breakoutTab').setAttribute('aria-pressed','false')
   if(!cache.length||asof!==rawDesk?.lens?.asof)complete=false
   switchMode(mode)

  }else{
   cancel();valiBtn.setAttribute('aria-pressed','false');$('breakoutTab').setAttribute('aria-pressed',String(breakout));paint()
  }
 }
 function openMode(next){
  if(active()){if(asof!==rawDesk?.lens?.asof)complete=false;switchMode(next)}
  else{mode=next;toggle(true)}
 }
 btn.onclick=()=>active()&&mode!=='V'?toggle(false):openMode('dip')
 valiBtn.onclick=()=>active()&&mode==='V'?toggle(false):openMode('V')
 $('dyClose').onclick=()=>toggle(false)
 $('breakoutTab').addEventListener('click',()=>toggle(false),true)
 $('dyStage').onchange=()=>render(true);$('dySearch').oninput=()=>render(false)

 $('valiRange').onchange=()=>{if(mode==='V')switchMode('V',true)}
 $('dySearch').onkeydown=e=>{if(e.key==='Enter')render(true)}
 $('dyRefresh').onclick=()=>{if(daily()){nextPoll=0;stamp='';poll()}else scan()}
 for(const m of pane.querySelectorAll('[data-dy]'))m.onclick=()=>switchMode(m.dataset.dy)
 // Keep the price scale, candles, indicators and label leaders clear. When
 // every corner is occupied the same information stays in Stock details.
 function card(end,base,occupied){
  const p=selected()?.p
  if(!active()||busy||blocked||waiting||!p||current?.s!==chosen||$('tf').value!==tf()||!$('marks').checked)return
  const title=[p.reversalDay?'Sweep → Reversal':p.stage,p.kind!==p.stage?p.kind:''].filter(Boolean).join(' · ')
  const rally=p.vali&&legsFor(chosen,p)?.filter(l=>l.name==='Rally').at(-1)
  const date=[p.day,p.rv!=null?fmt(p.rv)+'× vol':'',rally?'Rally +'+fmt(rally.change*100)+'%':p.rise?(p.vali?'Range +':'Prior leg +')+Math.round(p.rise*100)+'%':''].filter(Boolean).join(' · ')
  const levels=[p.trigger?(p.correction&&p.retest?'Prior high ₹':'Support ₹')+fmt(p.trigger):'',p.pivot&&p.pivot!==p.trigger?(p.rs?'EMA20':p.vali?'High':'Pivot')+' ₹'+fmt(p.pivot):''].filter(Boolean)
  const peak=p.early?'Close ₹'+fmt(p.early.close)+' > ₹'+fmt(p.early.level):p.vali&&p.peak?'Peak ₹'+fmt(p.peak)+' · '+p.peakDay+' · Pullback '+Math.round(100*p.depth)+'%':''
  const lines=[title,date,levels.join(' · '),peak,emaInfo(p),p.watchOnly?'Watch only · '+p.watchOnly:p.financial?'Financial checks passed':''].filter(Boolean).map(displayDate)
  ctx.save()
  ctx.font='600 12px "Segoe UI", sans-serif'
  const w=Math.ceil(Math.max(...lines.map(t=>ctx.measureText(t).width)))+22,h=lines.length*17+14
  const xs=[10,end-w-10,(end-w)/2]
  let spot
  for(const top of [10,base-h-10,(base-h)/2]){
   if(top<8||top+h>base-8)continue
   const left=xs.find(l=>l>=8&&l+w<=end-8&&!occupied.some(q=>q.r>=l-5&&q.l<=l+w+5&&q.b>=top-5&&q.t<=top+h+5))
   if(left!==undefined){spot={left,top};break}
  }
  if(spot){
   const {left,top}=spot
   ctx.fillStyle='#f5fafb';ctx.fillRect(left,top,w,h)
   ctx.fillStyle='#008879';ctx.fillRect(left,top,3,h)
   ctx.textAlign='left';ctx.textBaseline='middle'
   lines.forEach((t,i)=>{
    ctx.fillStyle=!i?'#075f57':p.watchOnly&&i===lines.length-1?'#895713':'#31465f'
    ctx.fillText(t,left+11,top+15+i*17)
   })
  }
  ctx.restore()
 }
 function overlay(pos,x,y,end,base,tags,visibleBars,occupied){
  if(!active()||$('tf').value!==tf()||!$('marks').checked)return
  const p=selected()?.p
  if(!p||current?.s&&current.s!==chosen)return
  if(p.rs){
   const bars=current?.bars||[]
   ctx.save();ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip();ctx.beginPath();ctx.strokeStyle='#1466bc';ctx.lineWidth=1.7;ctx.setLineDash([])
   for(const row of bars)if(row[6]>0&&pos.has(row[0]))ctx.lineTo(x(pos.get(row[0])),y(row[6]))
   ctx.stroke();ctx.restore()
  }
  ctx.save();ctx.beginPath();ctx.rect(0,0,end,base);ctx.clip()
  const pt=d=>x(pos.get(d)??NaN)
  if(p.origin&&p.bottom&&pos.has(p.origin)&&pos.has(p.day)){
   const zone=p.vali&&legsFor(chosen,p)?.[0]?.bases?.at(-1)
   const left=pt(p.origin),right=pt(zone?.end||p.day)
   ctx.fillStyle='#3979bc10';ctx.fillRect(left,y(p.pivot),right-left,y(p.bottom)-y(p.pivot))
  }
  const historicalTags=[]
  function segment(pair,color,label,extend=false){
   if(!pair)return
   const [[d1,v1],[d2,v2]]=pair,x1=pt(d1),x2=pt(d2),y1=y(v1),y2=y(v2)
   if(!Number.isFinite(x1+x2+y1+y2)||x1===x2)return
   const tail=extend?Math.max(x2,pt(p.day)):x2
   occupied?.push({l:x1,r:tail,t:Math.min(y1,y2),b:Math.max(y1,y2)})
   ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.8;ctx.setLineDash([])
   ctx.moveTo(x1,y1);ctx.lineTo(tail,y2+(tail-x2)*(y2-y1)/(x2-x1));ctx.stroke()
   if(label&&x2>0&&x1<end){
    const mx=(Math.max(0,x1)+Math.min(end,x2))/2
    tags.push([label,mx,y1+(mx-x1)*(y2-y1)/(x2-x1),color])
   }
  }
  if(!p.vali)segment(p.run,slChartInk.rally,'Rally')
  function markEarly(e){
   if(!e||!pos.has(e.day))return
   const xx=pt(e.day),yy=y(e.level)
   if(xx<0||xx>end)return
   ctx.beginPath();ctx.strokeStyle='#1264bf';ctx.setLineDash([4,3])
   ctx.moveTo(pos.has(e.origin)?Math.max(0,pt(e.origin)):0,yy);ctx.lineTo(xx,yy);ctx.stroke()
   tags.push(['Early breakout '+fmt(e.level),xx,y(e.close),'#1264bf'])
  }
  if(p.vali){
   markEarly(p.early)
   const legs=legsFor(chosen,p)||[],zones=legs[0]?.bases||[]
   const archive=chartCycles(p),past=[],details=[]
   const visible=d=>pos.has(d)&&pt(d)>=0&&pt(d)<=end
   const known=new Set(zones.map(z=>z.peak))
   if(p.baseNo)known.add(p.peakDay)
   for(const [day,close] of archive?.resets||[]){
    if(!visible(day))continue
    const xx=pt(day),yy=y(close)
    ctx.strokeStyle='#9686af';ctx.lineWidth=1;ctx.setLineDash([3,4])
    ctx.beginPath();ctx.moveTo(xx,0);ctx.lineTo(xx,base);ctx.stroke()
    past.push(['Cycle reset',xx,yy,'#785e96'])
   }
   function drawZone(zone,old){
    if(!old&&zone.number===p.baseNo)return
    if(old){
     for(const pair of [zone.dip,zone.run]){
      if(!pair||pt(pair[1][0])<0||pt(pair[0][0])>end)continue
      const rising=pair===zone.run
      segment(pair,rising?'#68a99e':'#c39372')
      if(rising&&visible(pair[1][0])&&pt(pair[1][0])-pt(pair[0][0])>55)
       details.push(['Rally +'+fmt(100*(pair[1][1]/pair[0][1]-1))+'%',pt(pair[1][0]),y(pair[1][1]),'#418578'])
     }
    }
    const a=pt(zone.start),z=pt(zone.end)
    if(z>a&&z>=0&&a<end){
     const top=y(zone.high),bottom=y(zone.low)
     ctx.fillStyle=old?'#7198bd0e':'#3479be10';ctx.fillRect(a,top,z-a,bottom-top)
     ctx.strokeStyle=old?'#829fbd':'#306aab';ctx.lineWidth=old?1:1.25;ctx.setLineDash([4,3])
     ctx.beginPath();ctx.moveTo(a,top);ctx.lineTo(z,top)
     ctx.moveTo(a,bottom);ctx.lineTo(z,bottom);ctx.stroke()
     occupied?.push({l:a,r:z,t:top,b:bottom})
     const mid=(Math.max(0,a)+Math.min(z,end))/2
     if(old&&Math.min(z,end)-Math.max(0,a)>110){
      details.push(['High '+fmt(zone.high),mid,top,'#597ea4'],['Support '+fmt(zone.low),mid,bottom,'#597ea4'])
     }
     ;(old?past:tags).push([old?'Past Base '+zone.number:'Base '+zone.number,mid,bottom,old?'#557a9e':'#205ca0'])
    }
    // A signal often falls just outside the rectangle, including on pan.
    for(const [date,label,color,col] of [[zone.sweep,'Sweep','#a5531a',3],[zone.reversal,'Reversal','#007662',2],[zone.breakout,'Breakout','#135aaa',2]]){
     const candle=visibleBars[pos.get(date)]
     if(date&&candle&&visible(date))(old?details:tags).push([label,pt(date),y(candle[col]),color])
    }
   }
   for(const zone of zones)drawZone(zone,false)
   for(const zone of archive?.zones||[]){
    if(!known.has(zone.peak))drawZone(zone,true)
    else if(zone.reversal&&visible(zone.reversal)&&zone.reversal!==p.reversalDay){
     const candle=visibleBars[pos.get(zone.reversal)]
     if(candle)details.push(['Reversal',pt(zone.reversal),y(candle[2]),'#007662'])
    }
   }
   const trades=history.filter(r=>r.s===chosen&&r.p.financial).map(r=>r.p)
   if(numberedMode())for(const t of archive?.trades||[])if(!trades.some(v=>v.day===t.day))trades.push(t)
   for(const t of trades){
    const l=pt(t.opened),r=pt(t.ended)
    if(t.day===p.day||t.ended>p.day||!Number.isFinite(l+r)||r<0||l>end)continue
    for(const [label,v,color] of [['Entry',t.entry,'#8466ac'],['SL',t.stop,'#bd6374'],['Target',t.target,'#438f7e']]){
     if(!v)continue
     ctx.strokeStyle=color;ctx.lineWidth=1;ctx.setLineDash([3,3]);ctx.beginPath()
     ctx.moveTo(l,y(v));ctx.lineTo(Math.max(r,l+4),y(v));ctx.stroke()
     details.push(['Past '+label+' '+fmt(v),Math.max(0,l),y(v),color])
    }
    if(visible(t.ended))details.push(['Past Exit '+fmt(t.fill)+' · '+t.reason,r,y(t.fill),'#73598c'])
   }
   historicalTags.push(...past,...details)
   for(const leg of legs){
    if(leg.dip)segment(leg.dip,'#975428',zones.length>3?null:'Pullback')
    const color=({Rally:slChartInk.rally,Correction:'#b25a21',Recovery:'#087b60',Pullback:'#8254b5'})[leg.name]
    const points=leg.points
    let widest=0,anchor
    for(let i=1;i<points.length;i++){
     const [d1,v1]=points[i-1],[d2,v2]=points[i]
     if(!pos.has(d1)||!pos.has(d2))continue
     const a=pt(d1),z=pt(d2),left=Math.max(a,0),right=Math.min(z,end)
     if(right<=left)continue
     const yy=y(v1),zz=y(v2)
     ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.setLineDash(v2<v1?[5,3]:[])
     ctx.moveTo(a,yy);ctx.lineTo(z,zz);ctx.stroke()
     occupied?.push({l:left,r:right,t:Math.min(yy,zz),b:Math.max(yy,zz)})
     if(right-left>widest){
      widest=right-left
      const mx=(left+right)/2
      anchor=[mx,yy+(zz-yy)*(mx-a)/(z-a)]
     }
    }
    if(anchor&&(zones.length<=1||leg===legs.at(-1)))tags.push([leg.name+' '+(leg.change>0?'+':'')+fmt(leg.change*100)+'%',...anchor,color])
    if(leg.zone){
     const [from,to,low,high]=leg.zone,l=pt(from),r=pt(to)
     if(r>l&&r>=0&&l<end){
      ctx.fillStyle='#5774bf17';ctx.fillRect(l,y(high),r-l,y(low)-y(high))
      tags.push(['Consolidation',(Math.max(0,l)+Math.min(end,r))/2,y(low),'#405ea1'])
     }
    }
    if(leg.early&&(zones.length<=3||leg===legs.at(-1))&&!zones.some(z=>z.breakout===leg.early.day))markEarly(leg.early)
   }
  }
  segment(p.support,slChartInk.support,p.correction?(p.retest?'Prior high ':'Support ')+fmt(p.trigger):p.baseNo?'Base '+p.baseNo+' · Support '+fmt(p.trigger):p.vali&&!p.bounce?'Base support':'Support',true)
  if(p.kind==='Symmetrical triangle'||p.kind==='Falling resistance')segment(p.resistance,slChartInk.resistance,'Resistance',true)
  const plan=valiChartPlan(p),prefix=plan?.est?'Est. ':''
  const tradeDay=plan?.day||p.opened
  for(const [name,price,day,color] of [[p.vali?'Base high':'Pivot',p.rs||p.vali&&!p.bars?null:p.pivot,p.origin,'#2563bc'],[prefix+'SL',plan?.stop??p.stop,plan?.day||p.day,'#be2847'],[p.vali?prefix+'Target':'2R',plan?.target??p.target,tradeDay,'#008661'],[prefix+'Entry',plan?.entry??p.entry,tradeDay,'#6d49be']]){
   if(!price||!day||day>visibleBars.at(-1)?.[0]||p.ended<visibleBars[0]?.[0])continue
   const a=pos.has(day)?pt(day):0,z=y(price),stop=pos.has(p.ended)?pt(p.ended):end
   if(a>end||stop<0)continue
   occupied?.push({l:a,r:stop,t:z,b:z})
   ctx.strokeStyle=color;ctx.setLineDash([6,4]);ctx.beginPath();ctx.moveTo(a,z);ctx.lineTo(stop,z);ctx.stroke()
   tags.push([name+' '+fmt(price),Math.max(4,a),z,color])
  }
  for(const [day,value,color] of [[p.opened,p.entry,slChartInk.entry],[p.ended,p.fill,p.reason==='Target hit'?slChartInk.target:slChartInk.stop]]){
   if(!day||!value||!pos.has(day))continue
   ctx.beginPath();ctx.setLineDash([]);ctx.fillStyle=color;ctx.strokeStyle='white';ctx.lineWidth=1.5
   ctx.arc(pt(day),y(value),4.5,0,2*Math.PI);ctx.fill();ctx.stroke()
  }
  for(const [day,label,color] of [[p.reversalDay,'Reversal','#007662'],[p.sweepDay,p.vali?'Sweep':null,'#ab5122'],[p.breakoutDay||p.day,p.vali?(p.breakoutDay||p.route==='Breakout'?'Breakout':p.bounce?'Reversal':null):p.rs?'EMA dip':p.stage==='Price break'?'Price break':p.stop?'Breakout':null,'#1156ad'],[p.retest,'Retest','#037662'],[p.ended,p.ended?'Exit '+fmt(p.fill)+' · '+p.reason:null,p.reason==='Target hit'?'#007862':'#ab3b30']]){
   if(!label||!pos.has(day))continue
   const xx=pt(day)
   if(xx<0||xx>end)continue
   const candle=visibleBars[pos.get(day)]
   if(!candle)continue
   const target=label.startsWith('Exit ')?p.fill:label==='Sweep'||label==='Retest'?candle[3]:candle[2]
   tags.push([label,xx,y(target),color])
  }
  tags.push(...historicalTags)
  ctx.restore()
 }
 function prices(bars){
  if(!active()||$('tf').value!==tf()||!$('marks').checked||!bars.length)return []
  const p=selected()?.p
  if(!p?.vali||p.day>bars.at(-1)[0]||(p.ended&&p.ended<bars[0][0]))return []
  const plan=valiChartPlan(p)
  return [p.trigger,p.pivot,plan?.entry,plan?.stop,plan?.target].filter(v=>Number.isFinite(v)&&v>0)
 }
 const scannedPlans=new Map()
 function rememberPlans(){
  const id=mode==='V'?'vali':mode
  const records=found.filter(({p})=>p.entry&&p.opened&&!p.ended&&!p.watchOnly)
  scannedPlans.set(mode==='V'?valiType:mode,{asof,id,records})
 }
 function openPlans(){
  const bySymbol=new Map()
  for(const scan of scannedPlans.values()){
   if(scan.asof!==rawDesk?.lens?.asof)continue
   for(const {s,p} of scan.records){
    if(!bySymbol.has(s))bySymbol.set(s,[])
    bySymbol.get(s).push([scan.id,p.opened])
   }
  }
  return bySymbol
 }
 return {active,overlay,info,prices,openPlans,card,guide(){
  if(!active())return {title:$('modelName').textContent,plan:[$('levels').textContent,geetha?'Confirmed signal తర్వాతి open pivot నుంచి 3% లోపు ఉంటే model entry. 2R వద్ద సగం exit, మిగతా భాగానికి trailing SL.':'తర్వాతి open వద్ద model entry. Target +14%, SL −7%, గరిష్ఠంగా 30 sessions.'].filter(Boolean).join('\n')}
  return {title:mode==='V'?'Vali':mode==='dip'?'EMA20 dip':mode==='W'?'Weekly patterns':'Daily patterns',plan:busy||waiting||blocked?blocked||'Scan జరుగుతోంది…':dyGuideText(selected()?.p,mode)}
 },openAlert(a){
  valiType='sequence';$('valiRange').value='1'
  openMode('V');autoPick=false
  if(a.record?.s===a.s&&a.record.p?.vali)pickStock({...a.record,archived:true})
 },refresh(){
  poll()
  if(active()&&daily()){
   if(!waiting&&feed?.asof!==rawDesk?.lens?.asof){review=null;found=[];history=[];showFeed()}
   return
  }
  if(active()&&!busy&&rawDesk?.lens?.asof&&rawDesk.lens.ready&&(waiting||asof!==rawDesk.lens.asof))scan()
 },clear(){cancel();cycleCache.clear();phases.clear();scannedPlans.clear();feed=null;stamp='';nextPoll=0;valiBtn.setAttribute('aria-pressed','false');cache=[];found=[];history=[];review=null;complete=false;pane.hidden=true;document.body.classList.remove('dyMode');btn.setAttribute('aria-pressed','false')}}
}

function dyGuideText(p,mode){
 const weekly=mode==='W',dip=mode==='dip'
 const money=v=>'₹'+fmt(v),lines=[]
 if(!p)return 'ఈ స్టాక్‌కి scan result ఎంచుకోండి. Entry, SL, target వివరాలు ఇక్కడ కనిపిస్తాయి.'
 if(p.watchOnly)return p.kind+' · '+p.watchOnly+' · Watch only. No verified entry, SL or target.'
 if(p.vali&&p.stage==='Rally')return 'Rally +'+fmt(p.rise*100)+'% · '+p.bars+'/5 sessions after peak · Watch only'
 if(p.vali){
  lines.push('Range gain +'+Math.round(p.rise*100)+'% · Pullback −'+Math.round(p.depth*100)+'% · '+(p.baseNo?p.kind+' · '+p.route+' · '+p.bars+' base sessions':p.bounce?'Low reversal':('Sweep '+displayDate(p.sweepDay)+' · '+p.bars+' base sessions'))+' · Support '+money(p.trigger))
  if(p.skipped)lines.push('No entry · next open outside rules')
  else if(p.entry)lines.push('Entry '+displayDate(p.opened)+' · '+money(p.entry)+' · SL '+money(p.stop)+' · Target '+money(p.target))
  else if(p.baseNo)lines.push(!['Sweep','Breakout'].includes(p.route)?p.route+' · Sweep / Breakout కోసం వేచి చూస్తున్నాం': 'Next open '+money(p.entryMin)+' – '+money(p.entryMax))
  else lines.push(p.stage==='Reversal'?'Next open '+money(p.trigger)+' – '+money(p.floor*1.086):'Base breakout కోసం వేచి చూస్తున్నాం. Entry ఇంకా లేదు.')
  if(p.ended)lines.push(displayDate(p.ended)+' · '+p.reason+' · '+money(p.fill))
  if(p.breakoutDay)lines.push('Breakout '+displayDate(p.breakoutDay))
  if(p.retest)lines.push('Retest '+displayDate(p.retest))
  if(valiChartPlan(p)?.est)lines.push('Estimated levels use the lower end of the next open range.')
  lines.push('SL 8% · Target 35% · 126 sessions · Model only')
  return lines.join('\n')
 }
 if(p.ended)lines.push('Exit · '+displayDate(p.ended)+' · '+money(p.fill)+' · '+p.reason)
 if(p.entry)lines.push('Entry · '+displayDate(p.opened)+' · '+money(p.entry))
 else if(p.stage==='Breakout'){
  const upper=Math.min(p.pivot*1.03,p.stop/.88)
  lines.push('Breakout confirmed · ఇంకా entry లేదు.')
  lines.push((weekly?'వచ్చే వారం మొదటి trading session':'తర్వాతి trading session')+' open '+money(p.pivot)+' – '+money(upper)+' మధ్య ఉంటేనే entry. బయట ఉంటే ఈ signal వదిలేస్తాం.')
  lines.push('Open ధర pivot నుంచి 3% లోపు ఉండాలి. SL వరకు risk 12% మించకూడదు.')
 }else if(p.stage==='Dip')lines.push('Dip confirmed · తర్వాతి session open వద్ద model entry. High, low ఒకే ధర అయితే ఆ entry తీసుకోదు.')
 else if(p.stage==='Price break')lines.push('ధర pivot దాటింది. అన్ని confirmation లేదా risk checks సరిపోలేదు. Entry లేదు.')
 else lines.push('ఇంకా entry లేదు. Pivot పైన green close, base సగటుకి కనీసం 1.5× volume, సరైన stop అవసరం.')
 if(dip){
  lines.push('ఈ EMA20 dip modelలో fixed SL లేదా target లేదు. Entry రోజుతో కలిపి 30వ trading session close వద్ద exit.')
 }else if(p.stage==='Breakout'||p.entry){
  lines.push('SL '+money(p.stop)+' · '+(p.target?'2R target '+money(p.target):'Entry ఖరారైన తర్వాత target = Entry + 2 × (Entry − SL)'))
  lines.push('SL లేదా 2R తాకితే exit. రెండూ ఒకే candleలో తాకి క్రమం తెలియకపోతే SL ముందు అని లెక్కిస్తాం.')
  lines.push('Close '+money(p.pivot*.98)+' కంటే దిగితే pivot lost. లేదంటే గరిష్ఠంగా '+(weekly?'8 వారాలు':'30 trading sessions')+' పూర్తయ్యాక exit.')
 }
 if(weekly)lines.push('Weekly scanలో వారం పూర్తయ్యాకే entry లేదా exit కనిపిస్తుంది. చూపించే తేదీ ఆ వారం మొదటి trading day.')
 else lines.push('Daily scanలో రోజు పూర్తయ్యాకే entry లేదా exit కనిపిస్తుంది.')
 return lines.join('\n')
}
function installChartGuide(read){
 const icon=document.createElement('button')
 icon.id='chartGuideBtn';icon.type='button';icon.textContent='ⓘ'
 icon.title='Chart guide · Entry & exit'
 icon.setAttribute('aria-label',icon.title);icon.setAttribute('aria-haspopup','dialog');icon.setAttribute('aria-controls','chartGuide')
 $('openChartTab').before(icon)
 const guide=document.createElement('dialog')
 guide.id='chartGuide';guide.lang='te';guide.setAttribute('aria-labelledby','cgName')
 guide.innerHTML=`<div class="intro"><h2 id="cgName">Chart guide</h2><button type="button" id="cgClose" aria-label="Close chart guide">×</button></div>
 <section><strong id="cgStock"></strong><div id="cgPlan"></div></section>
 <h3>మన strategyలో ఎలా ఉపయోగిస్తాం?</h3>
 <ul><li><b>Rally</b> ధర బలంగా పైకి కదలడం.</li>
 <li><b>Resistance</b> అమ్మకాల ఒత్తిడితో ధర ఆగే అవకాశం ఉన్న స్థాయి.</li>
 <li><b>Pivot</b> Breakout నిర్ధారణకు ధర దాటాల్సిన స్థాయి.</li>
 <li><b>Support</b> కొనుగోళ్లతో ధరకు మద్దతు లభించే అవకాశం ఉన్న స్థాయి.</li>
 <li><b>Retest</b> Breakout తర్వాత ధర మళ్లీ pivot దగ్గరకు వచ్చి, ఆ స్థాయి వద్ద లేదా పైన close అవ్వడం.</li></ul>
 <small>Model signals మాత్రమే. ఇవి broker orders కావు.</small>`
 const css=document.createElement('style')
 css.textContent=`
 #chartGuideBtn{font:700 20px/1 "Segoe UI Symbol",sans-serif;color:#1455a3;background:#edf5ff;border:1px solid #bfd8f4;width:33px;height:33px;border-radius:50%;padding:0}
 #chartGuideBtn:hover,#chartGuideBtn:focus-visible{color:white;background:#1656ac}
 #chartGuide{width:min(540px,94vw);max-height:88dvh;overflow:auto;padding:18px;border-radius:16px;color:#183451;background:white;font:15px/1.65 "Segoe UI","Nirmala UI",sans-serif}
 #chartGuide .intro{justify-content:space-between;margin-bottom:10px}
 #cgName{margin:0;font-size:19px}#cgClose{font-size:22px;line-height:1}
 #chartGuide section{padding:12px 14px;background:#edf6ff;border-radius:10px}
 #cgStock{color:#134998}#cgPlan{white-space:pre-line;margin-top:4px}
 #chartGuide h3{font-size:16px;margin:16px 0 6px}
 #chartGuide ul{padding:0;list-style:none;margin:0 0 12px}
 #chartGuide li{position:relative;padding:5px 0 5px 18px;--cg:#2263b5}
 #chartGuide li:first-child,#chartGuide li:last-child{--cg:#007862}
 #chartGuide li:nth-child(2){--cg:#8041b2}
 #chartGuide li::before{content:"";position:absolute;top:13px;left:0;width:9px;height:9px;border-radius:50%;background:var(--cg)}
 #chartGuide b{color:var(--cg);margin-right:6px}#chartGuide small{color:#455e77}
 `
 document.head.append(css);document.body.append(guide)
 $('cgClose').onclick=()=>guide.close()
 icon.onclick=()=>{
  const {title,plan}=read()
  $('cgStock').textContent=(chosen?chosen+' · ':'')+title
  $('cgPlan').textContent=plan
  guide.showModal()
 }
}
var dyDesk=installDhanayoga()
installChartGuide(()=>dyDesk.guide())
