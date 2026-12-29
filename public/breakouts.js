'use strict'
let breaking=false,look=20,archived=[],collecting=null,radar=null,dirtyScan=false,alarm=false,onlyStrong=false,audioCtx=null
const baseHeaders=$('cols').innerHTML
const hits=new Map(),eligible=new Map(),events=[],seen=new Set(),lastState=new Map()
const actionLoad=fetch('https://raw.githubusercontent.com/SandeepMandhan/ekdost-nse-data/main/meta/corpactions.csv',{credentials:'omit',signal:AbortSignal.timeout(7500)}).then(r=>r.ok?r.text():'').then(captureActions).catch(()=>{})
const grouped=a=>a.length.toLocaleString('en-IN')
// A single tick must never silently narrow a market-wide view to the broker list.
let chosenScope='archive'
let yearRows=[],yearOrigin='',yearChecked=0
function breakScope(){
 if(chosenScope==='year'&&yearRows.length)return 'year'
 if(chosenScope==='scan'&&radar)return 'scan'
 if(chosenScope==='list'&&session)return 'list'
 if(archived.length&&(session||mode==='NSE archive'||chosenScope==='year'))return 'archive'
 return 'list'
}
function breakSource(){
 const scope=breakScope()
 return scope==='year'?yearOrigin:scope==='scan'?'FYERS · NSE scan':scope==='archive'?'NSE closes':session?session.name+' list':mode
}
function breakBase(){
 const scope=breakScope()
 if(scope==='scan')return [...hits.values()].filter(x=>radar.universe.has(x.s))
 if(scope==='year')return yearRows
 if(scope==='archive')return archived
 return rows
}
function setScope(scope){
 chosenScope=scope
 limit=50;selected='';$('q').value='';$('stocks').scrollTop=0
 render()
}
$('scopeNse').onclick=async()=>{
 if(!archived.length&&!(await ensureArchive()).length){report('NSE closes unavailable. Retry Refresh NSE in a moment.',true);return}
 if(breaking)setScope('archive')
}
$('scopeList').onclick=()=>setScope('list')
$('scopeScan').onclick=()=>setScope('scan')
function scopeControls(){
 const scope=breakScope()
 $('scope').hidden=!session
 $('scopeNse').textContent='NSE closes'+(archived.length?' · '+grouped(archived):collecting?' …':'')
 $('scopeList').textContent=(session?.name||'My')+' list · '+grouped(rows)
 $('scopeScan').hidden=!radar
 for(const [id,key] of [['scopeNse','archive'],['scopeList','list'],['scopeScan','scan']]){
  $(id).classList.toggle('on',scope===key)
  $(id).setAttribute('aria-pressed',String(scope===key))
 }
}
function breakDates(){return [...new Set(breakBase().map(x=>x.date))].sort()}
let active=null,contextData={index:new Map(),reports:new Map()}
function calc(x){
 if(x.planKey!==active||x.lastCandle!==x.a||x.context!==contextData){
  const f=active&&Lab.features(x.s,x.a,x.a.length-1,contextData)
  const hit=Lab.signal(f,active)
  const plan=hit&&hit.sl>0&&hit.sl<hit.entry?hit:null
  const raw=breakoutData(x,20)
  const level=plan?.level||raw.level,delta=100*(x.c/level-1)
  x.br={...raw,...plan,level,delta,holding:!!plan,strong:!!plan&&delta>=.25&&x.vol>=1.5&&raw.position>=75}
  x.planKey=active;x.lastCandle=x.a;x.context=contextData
 }
 return x.br
}
function activeName(){return active?Lab.rules[active.rule]:'Choose strategy in Backtest'}
function breakoutRows(){
 const q=$('q').value.trim().toUpperCase(),f=$('breakFilter').selectedIndex,k=$('breakSort').selectedIndex
 return breakBase().filter(x=>{
  if(!x.s.includes(q))return false
  const d=calc(x)
  return d.holding&&(!f||d.strong)
 }).sort((a,b)=>[b.change-a.change,(b.time||b.checked||0)-(a.time||a.checked||0),b.vol-a.vol,b.br.delta-a.br.delta][k])
}
function breakoutTable(){
 return shown.slice(0,limit).map(x=>'<tr tabindex="0" data-s="'+x.s+'" class="'+(x.s===selected?'sel':'')+'"><td><div class="bar">'+star(x.s)+'<b>'+x.s+'</b></div></td><td>'+fmt(x.c)+'</td><td>'+pct(x.change)+'</td><td>'+fmt(x.br.level)+'</td><td>'+pct(x.br.delta)+'</td><td class="volCell">'+x.vol.toFixed(2)+'×</td><td class="rsiCell">'+Math.round(x.br.position)+'%</td><td class="asof">'+(x.time||x.checked?clock(x.time||x.checked):shortDate(x.date))+'</td></tr>').join('')
}
function exportBreakouts(){
 download('Breakouts-strategy.csv',['Stock,Date,Price,ChangePct,Strategy,SL,Target,Resistance,AbovePct,RelVolume,RangePositionPct,Strong,Source,ObservedUTC',...shown.map(x=>[x.s.replace(/^-/,"'-"),x.date,x.c,x.change,activeName(),x.br.sl,x.br.target,x.br.level,x.br.delta,x.vol,x.br.position,x.br.strong,breakSource(),x.time||x.checked?new Date(x.time||x.checked).toISOString():''].join(','))].join('\n'))
}
function syncScanner(){
 $('grid').classList.toggle('break',breaking)
 $('breakouts').classList.toggle('on',breaking)
 $('scanner').hidden=!breaking
 for(const k of ['filter','sort'])$(k).hidden=breaking
 for(const k of ['breakFilter','breakSort'])$(k).hidden=!breaking
 $('cols').innerHTML=breaking?'<tr><th>Stock</th><th>Price ₹</th><th>Change</th><th>Pivot</th><th>Above</th><th class="volCell">Rel vol</th><th class="rsiCell" title="Price position in the session range">Range</th><th class="asof">As of</th></tr>':baseHeaders
 if(breaking){
  scopeControls()
  $('activeRule').textContent=activeName()+(active?' · '+active.volume+'× · '+active.rr+'R'+(active.stop==='fixed'?' · '+active.size+'% SL / '+Number((active.size*active.rr).toFixed(2))+'% target':' · variable SL'):'')
  $('pauseRule').hidden=!active
  $('startScan').disabled=!active
 }
 const set=breakBase(),num=set.reduce((a,x)=>a+Number(calc(x).holding),0)
 $('badge').hidden=!set.length;$('badge').textContent=num
 $('startScan').textContent=radar?'Stop scan':'Start NSE scan'
 $('alertSettings').textContent=alarm?'Alarm on':'Set alarm'
 const missing=active?.rule==='growthVcp'&&!contextData.reviews?.size?' · Import dated reviews in Backtest':active?.rule==='rs'&&!contextData.index.size?' · Load Nifty in Backtest':active?.rule==='growth'&&!contextData.reports.size?' · Import quarterly filings':''
 const summary=(breakScope()==='year'?'Close '+pretty(set[0].date)+' · ':'')+num+' matches · '+set.filter(x=>x.br.strong).length+' strong'+missing+(set.some(x=>x.time||x.checked)?' · Provisional':'')
 const scan=breakScope()==='scan'
 $('scanInfo').textContent=scan?grouped(set)+' / '+grouped(radar.ids)+' priced · '+summary:grouped(set)+' checked · '+summary
 if(radar&&!scan)$('scanInfo').textContent+=' · Scan active'
 $('scanInfo').title=scan?radar.speed+' · '+radar.pos+' of '+radar.ids.length+' requested this pass':'Counts before search. Intraday signals are provisional.'

}
$('breakouts').onclick=()=>{switchTab(false,false,true);if(session)ensureArchive()}
function restartDetection(){lastState.clear();for(const x of hits.values())lastState.set(x.s,onlyStrong?calc(x).strong:calc(x).holding)}
function signalTone(){
 if(!window.AudioContext)return
 audioCtx??=new AudioContext()
 audioCtx.resume().catch(()=>{})
 const osc=audioCtx.createOscillator(),amp=audioCtx.createGain(),t=audioCtx.currentTime
 osc.frequency.value=830;osc.frequency.exponentialRampToValueAtTime(1140,t+.11)
 amp.gain.setValueAtTime(.001,t);amp.gain.exponentialRampToValueAtTime(.1,t+.015);amp.gain.exponentialRampToValueAtTime(.001,t+.26)
 osc.connect(amp);amp.connect(audioCtx.destination);osc.start(t);osc.stop(t+.27)
}
let timer,beepAt=0
function notifyHit(x){
 const id=[x.date,x.s,JSON.stringify(active),onlyStrong].join('-')
 if(seen.has(id))return
 seen.add(id)
 const message=x.s+' · ₹'+fmt(x.c)+' above Pivot ₹'+fmt(x.br.level)+' · '+x.vol.toFixed(2)+'× volume'
 events.unshift({message,at:clock(Date.now()),s:x.s,strong:x.br.strong})
 if(events.length>150)events.pop()
 $('unread').hidden=false;$('unread').textContent=Math.min(99,Number($('unread').textContent)+1)
 $('toast').hidden=false;$('toast').textContent=message
 const close=document.createElement('button');close.textContent='×';close.onclick=()=>$('toast').hidden=true;$('toast').append(close)
 clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,7000)
 if(Date.now()-beepAt>2500){signalTone();beepAt=Date.now()}
}
function alerts(){
 $('unread').hidden=true;$('unread').textContent=''
 modal('Breakout alerts','<p>Active rule · '+activeName()+'. A sound and banner fire once per stock and rule per session in this tab.</p><label>Trigger<select id="kind"><option>Strategy match</option><option>Strong breakout only</option></select></label><p>Strong requires ≥0.25% above the high, ≥1.5× volume and top-quarter price. The first reading sets a baseline. Stocks already above it appear in the list silently.</p><button id="tone">Test sound</button><button id="arm" class="primary">'+(alarm?'Turn off alarm':'Enable sound & banners')+'</button><p>Start the NSE scan for broader coverage. Keep the tab open. Background tabs may slow down. Alerts use sampled quotes and can miss brief moves.</p><h3>Recent alerts · this tab</h3>'+(events.length?events.map(e=>'<div class="log">'+e.at+' IST · '+e.message+'</div>').join(''):'<p>No alerts yet.</p>'))
 $('arm').disabled=!active&&!alarm
 $('kind').selectedIndex=+onlyStrong
 $('kind').onchange=()=>{onlyStrong=!!$('kind').selectedIndex;restartDetection()}
 $('tone').onclick=signalTone
 $('arm').onclick=()=>{alarm=!alarm;restartDetection();if(alarm){signalTone();if(!breaking)switchTab(false,false,true)}clearDialog();render();if(alarm&&!radar)report('Alarm armed. Start the NSE scan for market-wide checks. Only connected symbols can alert without it.')}
}
$('bell').onclick=$('alertSettings').onclick=alerts
async function ensureArchive(force=false){
 if(!force&&archived.length&&Date.now()-received.archive<15*60000&&Date.parse(today())-Date.parse(archived[0].date)<=7*86400000)return archived
 if(collecting)return collecting
 const ctl=new AbortController()
 collecting=(async()=>{
  try{
   const dates=await archiveDates(ctl.signal)
   if(!archived.length||archived[0].date!==dates.at(-1)||force===true){
    const data=await readSessions(dates,ctl.signal)
    if(!archived.length||data[0].date>=archived[0].date)archived=data
   }
   received.archive=Date.now();updateFooter()
   return archived
  }catch{ctl.abort();return []}
  finally{collecting=null;if(breaking)render();else syncScanner()}
 })()
 return collecting
}
async function refreshNseView(){
 const broker=session
 $('refresh').disabled=true
 report('Checking for newer NSE closes…')
 const data=await ensureArchive(true)
 if(session!==broker)return
 if(!data.length){report('Could not refresh NSE closes. Previous data retained. Check the date.',true);showSource();return}
 if(breaking)setScope('archive')
 notice(data[0].date)
 showSource()
}
function stopRadar(clear=false){
 if(radar){clearTimeout(radar.timeout);radar=null}
 if(chosenScope==='scan')chosenScope='archive'
 eligible.clear()
 if(clear){hits.clear();lastState.clear()}
}
function streamIDs(b){return radar?.priority||(b.prime?(b.screenIDs||b.ids).slice(0,primeLimit):b.focusIds||(b.screenIDs||b.ids).slice(0,streamLimit))}
function acceptTick(id,bar,computed=null){
 if(!bar||bar.date!==today()||!session||session.market!=='open')return
 const old=hits.get(id)
 if(old?.time&&(!bar.time&&Date.now()-old.time<90000||bar.time<old.time))return
 const base=eligible.get(id)||session.byId.get(id)
 if(!base)return
 let x=computed
 if(!x){
  const raw=base.aFull.filter(v=>v.date<bar.date).slice(-99)
  if(raw.length<49||Date.parse(bar.date)-Date.parse(raw.at(-1).date)>7*86400000)return
  const a=normalizeBars(id,[...raw,bar])
  x={...analyse([id,a]),aFull:a,time:bar.time,checked:bar.checked}
 }
 hits.set(id,x);received.scan=Date.now();dirtyScan=true
 if(!alarm&&!radar)return
 const d=calc(x),now=onlyStrong?d.strong:d.holding
 if(alarm&&lastState.get(id)===false&&now)notifyHit(x)
 lastState.set(id,now)
}
function resetStream(){
 if(!session||session.name!=='FYERS'||session.market!=='open')return
 cancelRecovery(session);closeFeedSocket(session);startStream(session)
}
$('startScan').onclick=async()=>{
 if(radar){stopRadar(true);resetStream();if(session){if(session.prime)seedPrime(session);else rotateList(session)}render();report('Broad scan stopped. The connected list remains available.');return}
 if(!session||session.name!=='FYERS'){connectMenu('FYERS');return}
 const b=session
 if(b.ratePaused){report('FYERS requests are paused. Use Refresh quotes after your limit resets.',true);return}
 $('startScan').disabled=true
 try{
  const all=await ensureArchive()
  if(session!==b)return
  if(!all.length||Date.parse(today())-Date.parse(all[0].date)>7*86400000){report('NSE history missing or stale. Reload the site to refresh.',true);return}
  if(b.market!=='open')await refreshQuotes(b)
  if(session!==b)return
  if(b.market!=='open'){
   if(breaking)setScope('archive')
   report('Live NSE scan requires an open market. Showing '+grouped(all)+' eligible closes through '+pretty(all[0].date)+'.',true);return
  }
  modal('Scan NSE equities','<p>'+all.length+' EQ symbols with 60 archived daily bars through '+pretty(all[0].date)+'. Includes eligible funds. New listings and missing histories are excluded.</p>'+planControl('plan')+'<p id="cadence"></p><p>Selected symbols, watchlist stocks and those closest to their highs get streaming priority. Limits are shared with other FYERS apps. The scan stops on quota errors. Keep the site open.</p><label><input id="sound" type="checkbox"> Sound and banner on new strategy matches</label><button id="confirmScan" class="primary">Start scanning</button>')
  $('plan').value=b.prime?'prime':'standard'
  $('sound').checked=alarm
  $('plan').onchange=()=>{$('cadence').textContent=$('plan').selectedIndex?'Requests one stream for all eligible symbols, up to 5,000. No subscription is purchased.':'50 quotes every 12 seconds. One pass takes about '+Math.ceil(all.length/50*12/60)+' minutes plus network time. Brief moves may be missed. The feed is separate from a full-market tick stream.'}
  $('plan').onchange()
  $('confirmScan').onclick=()=>{
   if(b!==session||b.market!=='open'){error('Reconnect during market hours.');return}
   const prime=$('plan').selectedIndex===1
   alarm=$('sound').checked;if(alarm)signalTone()
   clearDialog()
   startBroad(b,all,prime)
  }
 }finally{$('startScan').disabled=false}
}
function startBroad(b,all,prime=false){
   const ordered=[...all].sort((a,b)=>Math.abs(calc(a).delta)-Math.abs(calc(b).delta))
   for(const x of all)eligible.set(x.s,x)
   for(const x of rows)eligible.set(x.s,x)
   const ids=ordered.map(x=>x.s),priority=[...new Set([...(b.focusIds||[]),...(b.screenIDs||b.ids),...[...saved].filter(s=>eligible.has(s)),...ids])].slice(0,prime?primeLimit:streamLimit)
   stopRotation(b);b.rotationStopped=false
   chosenScope='scan'
   radar={ids,universe:new Set(ids),priority,pos:0,speed:prime?'Prime requested':'Standard',prime}
   restartDetection();resetStream();render();batch(radar,b)
}
async function batch(r,b){
 if(r!==radar||b!==session)return
 if(r.pos>=r.ids.length)r.pos=0
 const size=r.prime?500:50
 const ids=r.ids.slice(r.pos,r.pos+size)
 try{
  const result=await api('FYERS',{action:'quotes',token:b.token,app:b.app,ids,prime:r.prime},b.controller.signal)
  if(r!==radar||b!==session)return
  if(result.market==='unknown')throw Error('Market status unavailable.')
  if(result.market!=='open'){
   stopRadar(true);await refreshQuotes(b);render();return
  }
  verifyBroker(b)
  for(const {id,bar} of result.quotes)if(applyBar(id,bar))needsPaint=true
  r.pos+=ids.length;lastCheck=Date.now()
  if(!dirtyScan)dirtyScan=true
  r.timeout=setTimeout(()=>batch(r,b),r.prime?16000:12000)
 }catch(e){
  if(r!==radar)return
  if(e.status===429){pauseQuota(b);render();return}
  if(!e.status||e.status>=500){
   r.timeout=setTimeout(()=>batch(r,b),30000)
   report('NSE scan interrupted. Retrying this batch in 30s.',true)
   return
  }
  stopRadar(true)
  if(e.status===401)disconnect()
  else {if(!e.status||e.status>=500)b.unverified=true;b.rotationStopped=b.large;resetStream()}
  report('NSE scan stopped. '+e.message,true);render()
 }
}
setInterval(()=>{if(dirtyScan&&!document.hidden){dirtyScan=false;if(breaking)render();else syncScanner()}},1800)
