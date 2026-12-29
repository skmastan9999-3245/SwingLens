'use strict'
const clock=ms=>new Date(ms).toLocaleTimeString('en-GB',{timeZone:'Asia/Kolkata'})
const today=(ms=Date.now())=>new Date(ms+19800000).toISOString().slice(0,10)
const pretty=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
// A build time stays fixed across refreshes. A data time moves only on an accepted update.
const received={history:0,prices:0,archive:0,scan:0}
function istStamp(ms,withDate=true){
 return (withDate?pretty(today(ms))+' · ':'')+clock(ms)+' IST'
}
function updateFooter(){
 const stamp=viewingReplay()?replayData.at:breaking&&breakScope()==='scan'?received.scan:
  breaking&&breakScope()==='archive'||testing&&$('universe').value==='archive'?received.archive:
  testing?received.history:received.prices
 $('dataStamp').hidden=!stamp
 if(!stamp)return
 const time=$('dataTime'),iso=new Date(stamp).toISOString()
 if(time.dateTime!==iso){
  time.dateTime=iso
  time.textContent=istStamp(stamp,today(stamp)!==today())
  time.title=istStamp(stamp)
 }
}
const builtAt=Date.parse($('appTime').dateTime)
$('appTime').textContent=Number.isFinite(builtAt)?istStamp(builtAt):'Unavailable'
$('universe').addEventListener('change',updateFooter)
const root='https://raw.githubusercontent.com/SandeepMandhan/ekdost-nse-data/main/bhav/'
const pause=n=>new Promise(done=>setTimeout(done,n))
const callback=location.origin+'/fyers-return'
let archiveAbort=null, pending=null, credential=null, lastStream=0, needsPaint=false
const report=(text,warning=false)=>{$('msg').className=warning?'':'info';$('msg').textContent=text}
const error=text=>{$('status').textContent=text}
function paintBroker(){
 const btn=$('broker'),ok=!!session&&!session.unverified&&!session.recovering&&navigator.onLine!==false
 const name=session?.name||'FYERS'
 btn.classList.toggle('connected',ok)
 btn.innerHTML=icon('broker')+(ok?name+' connected':session?.recovering?(navigator.onLine===false?'FYERS offline':'Reconnecting…'):session?'Check '+name:'Connect FYERS')
 btn.title=ok?'Connected for market data · Last verified '+clock(session.verified)+' IST · Click to manage':session?'Connection unconfirmed. Refresh quotes to check.':name+' disconnected · Click to connect'
 btn.setAttribute('aria-description',btn.title)
}
function verifyBroker(b){
 if(b!==session)return
 b.verified=Date.now();b.unverified=false;paintBroker()
}
function showSource(){
 updateFooter()
 const replay=viewingReplay()
 const broad=testing&&$('universe').value==='archive'
 const archiveView=broad||breaking&&breakScope()==='archive'
 const visibleRows=broad?archived:!testing&&!breaking?shown:rows
 const dates=replay?replay.dates:breaking?breakDates():[...new Set(visibleRows.map(x=>testing?x.aFull.at(-1).date:x.date))].sort()
 const first=dates[0],last=dates.at(-1)
 let live=!testing&&session?.stream&&Date.now()-lastStream<90000&&rows.some(x=>x.time&&Date.now()-x.time<90000)
 const historical=mode==='NSE archive'
 const name=replay?'NSE replay':breaking?breakSource():broad||historical?'NSE end of day':mode
 const tag=document.createElement('span')
 tag.className='tag'+(live&&!breaking?' tick':last&&last!==today()?' delay':'')
 tag.textContent=name
 const span=document.createElement('span')
 const watchInfo=typeof FocusQuotes!=='undefined'?FocusQuotes.describe(session):''
 const when=dates.length?(first===last?pretty(last):pretty(first)+' – '+pretty(last)+' · Mixed dates'):(busy?'Checking latest session…':!testing&&fav&&!saved.size?'Choose stocks':!testing&&fav&&!$('q').value&&!$('filter').selectedIndex?'Prices unavailable':'No matching rows')
 const daily=!testing&&!archiveView&&session?.name==='FYERS'&&session.market==='closed'
 const minute=!testing&&intervalMinutes?chartMinute(shown.find(x=>x.s===selected)):null
 const checked=breaking&&breakScope()==='year'?yearChecked:replay?replay.at:archiveView?received.archive:breaking&&breakScope()==='scan'?received.scan:lastCheck
 span.textContent=(daily&&dates.length?'Daily · ':'')+when+(replay?' · Historical':archiveView&&last&&last!==today()?' · Historical closes':testing?' · Daily close':breaking?'':watchInfo?' · '+watchInfo:live?' · Streaming':historical?' · Daily close':feed?' · '+feed:'')+(checked?' · Checked '+clock(checked)+' IST':'')
 $('source').replaceChildren(tag,span)
 if(minute){
  const label=document.createElement('span')
  label.className='chartDate'
  label.textContent=selected+' '+intervalMinutes+'m · '+minuteStamp(minute)
  $('source').append(label)
 }
 if(watchInfo)span.title='Live counts requested symbols with trades in the last 15 seconds. Snapshot and close prices are separate.'
 if(session?.rotation&&!breaking&&!testing)span.textContent+=' · Batch '+session.rotation.index+'/'+session.rotation.chunks
 if(!testing&&!breaking&&session?.rotationStopped)span.textContent+=' · Rotation paused'
 if((session?.large||session?.screenRows)&&!testing&&(!breaking||breakScope()==='list')){
  const fromBroker=visibleRows.filter(x=>x.dailyProvider==='FYERS').length
  tag.textContent=fromBroker&&fromBroker===visibleRows.length?'FYERS':fromBroker?'FYERS + NSE':'FYERS · NSE history'
 }
 $('refresh').disabled=busy||!!session?.refreshing||!!(archiveView&&collecting)
 $('refresh').textContent=busy?'Loading…':breaking&&session&&archiveView?'Refresh NSE':session?'Refresh quotes':mode==='CSV'?'Reload CSV':'Refresh'
 paintBroker()
 $('run').disabled=!!replayPending||running||(!replay&&!broad&&(busy||!rows.length))
}
const storedFeed='swingFYERS4'
function currentView(){
 return {watch:fav,breakouts:breaking,selected,range,dailyRange,minutes:intervalMinutes,
  search:$('q').value,filter:$('filter').selectedIndex,sort:$('sort').selectedIndex}
}
function returnToView(view){
 const watch=view?.watch===true,breakTab=!watch&&view?.breakouts===true
 chosenScope=breakTab?'list':'archive'
 if(view&&intradaySpans.includes(view.range)){
  intervalMinutes=session.name==='FYERS'&&view.range<=5&&[5,15].includes(view.minutes)?view.minutes:0
  // Earlier saved sessions could restore Daily + 1D on every stock.
  dailyRange=dailySpan(intervalMinutes?view.dailyRange:view.range)
  range=intervalMinutes?view.range:dailyRange
 }
 if(watch){
  breaking=false;fav=true;testing=false;expanded=false
  $('test').hidden=true;$('grid').hidden=false;$('bt').classList.remove('on')
  selected=typeof view.selected==='string'?view.selected:''
  $('q').value=typeof view.search==='string'?view.search:''
  $('filter').selectedIndex=[0,1,2,3,4,5].includes(view.filter)?view.filter:0
  $('sort').selectedIndex=[0,1,2,3].includes(view.sort)?view.sort:0
  render()
 }else switchTab(false,false,breakTab)
}
function saveFeed(b,symbols){
 if(b.name!=='FYERS'||!b.record)return
 try{sessionStorage.setItem(storedFeed,JSON.stringify({app:b.app,record:b.record,symbols,prime:b.prime===true,view:currentView()}))}
 catch{report('Storage unavailable. Sign in again after a reload.',true)}
}
function forgetFeed(b){
 if(!b?.record)return
 try{sessionStorage.removeItem(storedFeed)}catch{}
 api('FYERS',{action:'forget',app:b.app,id:b.record.id},new AbortController().signal).catch(()=>{})
}
function disconnect(forget=true){
 if(forget)forgetFeed(session)
 resetMinutes();stopRotation(session);stopRadar(true)
 if(session){clearTimeout(session.closeTimer);cancelRecovery(session);closeFeedSocket(session);session.controller.abort();session.token='';session=null}
 paintBroker();lastStream=0;needsPaint=false;feed=mode==='FYERS'||mode==='Dhan'?'Disconnected · frozen':''
}
function replaceData(a,m,forget=true,paint=true){
 ++loadID;archiveAbort?.abort();disconnect(forget);rows=a;mode=m;clearTest();busy=false;lastCheck=Date.now();received.prices=received.history=lastCheck;feed='';if(paint)reset()
}
function clearDialog(){if($('modal').open)$('modal').close();$('body').replaceChildren();credential=null}
$('dismiss').onclick=()=>clearDialog()
$('modal').addEventListener('cancel',()=>{credential=null;$('body').replaceChildren()})
$('modal').addEventListener('close',()=>{
 if($('modal').open)return
 if(pending){pending.abort();pending=null}
 $('body').replaceChildren();credential=null
})
// Readers have no feed or UI side effects. Each consumer owns its cancellation signal.
async function archiveFile(file,signal,check=false){
 for(let retry=0;retry<2;retry++){
  try{
   const r=await fetch(root+file,{cache:check?'no-store':'default',signal:AbortSignal.any([signal,AbortSignal.timeout(16000)]),credentials:'omit'})
   if(!r.ok)throw Error()
   return await r.text()
  }catch(e){if(retry||signal.aborted)throw e;await pause(750)}
 }
}
async function archiveDates(signal,periods=60,end=''){
 const all=JSON.parse(await archiveFile('index.json',signal,true)).dates
 const dates=[...new Set(all.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=(end||today())))].sort().slice(-periods)
 if(dates.length!==periods||(end&&dates.at(-1)!==end))throw Error('Incomplete dates')
 return dates
}
async function readSessions(dates,signal,progress=()=>{},symbols=[],raw=false,legacyBefore=""){
 const latest=dates.at(-1),map=new Map()
 let pointer=0,count=0
 async function next(){
  while(pointer<dates.length){
   signal.throwIfAborted()
   const day=dates[pointer++]
   const name='sec_bhavdata_full_'+day.split('-').reverse().join('')+'.csv'
   let csv
   if(day<legacyBefore){
    const res=await fetch('https://raw.githubusercontent.com/tilak999/NSE-Data-bank/main/data/'+name,{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])})
    if(!res.ok)throw Error('Older daily file unavailable for '+day+'. Retry or use CSV.')
    csv=await res.text()
    if(!/SYMBOL/i.test(csv.slice(0,500)))throw Error('Invalid archive for '+day)
   }else csv=await archiveFile(name,signal,day===latest)
   signal.throwIfAborted()
   parseCSV(csv,map,'',symbols.length?new Set(symbols):null)
   progress(++count)
  }
 }
 await Promise.all(Array.from({length:6},()=>next()))
 if(symbols.length)for(const s of map.keys())if(!symbols.includes(s))map.delete(s)
 await actionLoad
 signal.throwIfAborted()
 if(raw)return map
 const data=prepare(map).filter(x=>x.date===latest&&x.aFull.length===dates.length&&x.aFull[0].date===dates[0])
 if(!data.length)throw Error('No complete histories')
 // Keep the complete-history universe for research. Include shorter listings on the screener.
 data.extra=[]
 for(const [s,m] of map){
  if(!m.has(latest)||m.size===dates.length)continue
  const a=normalizeBars(s,[...m.values()].sort((a,b)=>a.date.localeCompare(b.date)))
  data.extra.push({...screenQuote(s,a),aFull:a})
 }
 return data
}
function screenQuote(s,a){
 const x=analyse([s,a])
 return a.length>=50?{...x,short:false}:{...x,short:true,tests:[],score:-1,vol:0,turn:0}
}
// The screener shares broker rows but never changes the user's saved symbol list or backtest universe.
function attachScreen(b,data){
 if(b!==session||b.name!=='FYERS'||!data.length||b.screenArchive===data)return
 const pool=new Map(rows.map(x=>[x.s,x]))
 for(const item of [...data,...(data.extra||[])]){
  if(pool.has(item.s))continue
  const prev=b.byId.get(item.s)
  pool.set(item.s,prev&&prev.date>=item.date?prev:{...item,id:item.s,dailyProvider:'NSE'})
 }
 b.byId=pool;b.screenArchive=data;b.screenRows=[...pool.values()];b.screenIDs=[...pool.keys()]
 if(b.market==='open'&&!radar){
  stopRotation(b)
  if(b.stream)resetStream()
  if(b.prime)seedPrime(b);else if(!b.rotationStopped)rotateList(b)
 }
}
$('liveMode').onchange=()=>{
 const b=session
 if(b?.name!=='FYERS')return
 if(radar){$('liveMode').value=b.prime?'prime':'standard';report('Stop the active breakout scan before changing the data plan.',true);return}
 b.prime=$('liveMode').value==='prime'
 stopRotation(b);b.rotationStopped=false;b.focusIds=null;saveFeed(b,b.requested)
 if(b.market==='open'){resetStream();if(b.prime)seedPrime(b);else rotateList(b)}
 render()
}
async function scan(auto=false){
 const my=++loadID
 archiveAbort?.abort()
 const ctl=archiveAbort=new AbortController()
 busy=true;showSource();report('Checking the latest NSE equity file…')
 try{
  const dates=await archiveDates(ctl.signal)
  if(my!==loadID)return
  const latest=dates.at(-1)
  if(auto&&rows.length&&mode==='NSE archive'&&rows[0].date===latest){
   lastCheck=Date.now();notice(latest);return
  }
  const result=await readSessions(dates,ctl.signal,count=>{
   report('Loading NSE closes through '+pretty(latest)+' · '+count+' of '+dates.length+' sessions')
  })
  if(my!==loadID)return
  const keep=fav,sel=selected,search=$('q').value,filter=$('filter').selectedIndex,sort=$('sort').selectedIndex
  archived=result;received.archive=Date.now()
  replaceData(result,'NSE archive')
  fav=keep;selected=sel;$('q').value=search;$('filter').selectedIndex=filter;$('sort').selectedIndex=sort;render()
  notice(latest)
 }catch(e){
  if(my!==loadID)return
  ctl.abort()
  report('Could not refresh the NSE archive. '+(rows.length?'Previous results retained. Check the dates. ':'')+'Retry, connect your broker or load a CSV.',true)
 }finally{
  if(my===loadID){busy=false;showSource();if(!rows.length)render()}
 }
}
function notice(d){
 const age=Math.floor((Date.parse(today())-Date.parse(d))/86400000)
 report((age>3?'Check for newer data. ':'')+'EkDost archive · EQ closes through '+pretty(d)+' · May be delayed.',age>3)
}
function loadMenu(){
 modal('Market data',`<h3>Connect a broker</h3><p>Load daily history by NSE symbol and check current prices. No order access in SwingLens.</p>
 <button class="primary" id="fyPick">Connect FYERS · Free Standard plan</button>
 <button id="dhanPick">Connect Dhan · Data API plan</button>
 <h3>NSE daily closes</h3><p>60 sessions from the <a href="https://github.com/SandeepMandhan/ekdost-nse-data" target="_blank" rel="noopener">EkDost mirror</a>. Published after market close. Recognized splits are adjusted. Other actions and delays may affect results.</p><button id="archive">Load latest NSE session</button>
 <h3>Import historical CSV</h3><p>Include Symbol, Date (YYYY-MM-DD), Open, High, Low, Close and Volume. Use adjusted prices and at least 50 bars per stock. For single-stock files, the ticker can be the filename.</p>
 <input type="file" id="files" multiple accept=".csv"><button id="template">Download CSV header</button>
 <p class="subtle">Importing a CSV or changing brokers disconnects the active feed. Refreshing this tab restores a valid FYERS session.</p>`)
 $('fyPick').onclick=()=>connectMenu('FYERS')
 $('dhanPick').onclick=()=>connectMenu('Dhan')
 if(session)$('archive').textContent='Refresh NSE closes in Breakouts'
 $('archive').onclick=()=>{
  clearDialog()
  if(!session){scan();return}
  switchTab(false,false,true);refreshNseView()
 }
 $('template').onclick=()=>download('daily.csv','Symbol,Date,Open,High,Low,Close,Volume\n')
 $('files').onchange=async e=>{
  const map=new Map();let n=0
  try{
   for(const f of e.target.files)n+=parseCSV(await f.text(),map,f.name.slice(0,-4))
   if(!e.target.isConnected)return
   await actionLoad;const a=prepare(map)
   clearDialog();replaceData(a,'CSV')
   report(n+' invalid rows and '+(map.size-a.length)+' short histories excluded. Check dates before use.')
  }catch(e){error(e.message)}
 }
}
$('data').onclick=loadMenu
$('refresh').onclick=()=>{
 if(breaking&&session&&breakScope()==='archive')return refreshNseView()
 if(session){session.dailyChecks?.clear();session.rotationStopped=false;session.ratePaused=false;cancelRecovery(session);refreshQuotes(session);if(intervalMinutes&&!testing&&picked)fetchMinutes(picked,true)}
 else if(mode==='CSV')loadMenu()
 else scan()
}
$('broker').onclick=()=>connectMenu(session?.name||'FYERS')
async function api(name,values,signal,note){
 if(name==='FYERS'&&['history','quotes'].includes(values.action))await paceData(values.action==='quotes'?2:1,signal,note)
 let r,d
 try{
  r=await fetch(name==='FYERS'?'/api/fyers':'/api/dhan',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'content-type':'application/json','x-swinglens':'1'},body:JSON.stringify(values),signal:AbortSignal.any([signal,AbortSignal.timeout(45000)]),redirect:'error'})
  d=await r.json()
 }catch{throw Error('Connection interrupted. Refresh SwingLens and retry.')}
 if(!r.ok){const e=Error(d.error||'Broker data unavailable.');e.status=r.status;throw e}
 return d
}
function action(button,fn){
 $(button).onclick=async e=>{
  const btn=e.currentTarget
  error('');btn.disabled=true
  const ctrl=new AbortController()
  pending?.abort();pending=ctrl
  try{await fn(ctrl)}catch(e){if(!ctrl.signal.aborted){
   if(button==='reload'&&e.status===401){disconnect();clearDialog();render();report(e.message,true)}
   else error(e.message)
  }}
  finally{if(pending===ctrl)pending=null;btn.disabled=false}
 }
}
function connectMenu(name,initial=null){
 if(pending){pending.abort();pending=null;if(!rows.length)scan()}
 const fy=name==='FYERS'
 const active=session?.name===name
 if(active){
  modal(name+' market data',`<p>${session.unverified||navigator.onLine===false?'Connection unconfirmed. Close this window and refresh quotes to check.':'Connected for market data only.'} ${fy&&breaking?'Results are prefilled. Loading replaces your symbol list and stops any active scan. Your watchlist stays saved.':'Disconnecting clears access in this tab. Your broker session is managed by '+name+'.'}</p>${picker(name)}
   <button class="primary" id="reload">Load stocks and history</button><button id="stop">Disconnect ${name}</button>`)
  fillSymbols(name,initial??(fav?[...saved]:session.requested||rows.map(x=>x.s)))
  action('reload',ctrl=>{
   if(!session||session.name!==name)throw Error('Session ended. Sign in again.')
   return startData({...session,prime:fy&&primeSelected(),stream:null},readSymbols(name),ctrl,{...currentView(),savePicked:$('addPicked').checked})
  })
  $('stop').onclick=()=>{clearDialog();disconnect();render();report('Disconnected. Displayed prices are frozen until you reload a data source.',true)}
  return
 }
 if(fy){
  modal('Connect FYERS',`<p>Select your existing FYERS plan. SwingLens only requests market data.</p>
  <div class="hint"><p>In the <a href="https://fyers.in/web/api-dashboard/user-apps" target="_blank" rel="noopener">FYERS API Dashboard</a>, create a <b>non-trading app</b> named SwingLens. Use this exact redirect URL.</p>
  <div class="address" id="redirect"></div><button class="plain" id="copy">Copy redirect URL</button></div>
  <label>FYERS App ID<input type="text" id="appid" autocomplete="off" placeholder="Full ID with numeric suffix"></label>
  ${picker(name)}<button id="login" class="primary">Continue to FYERS</button>
  <p class="subtle">Sign in on FYERS. Enter the app secret on return for the server to exchange the code. SwingLens restores this session on refresh until you disconnect or FYERS access expires.</p>
  <button class="plain" id="other">Use Dhan instead</button>`)
  $('redirect').textContent=callback
  $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(callback);$('copy').textContent='Copied'}catch{error('Select the address above and copy it manually.')}}
  fillSymbols(name,initial)
  $('other').onclick=()=>connectMenu('Dhan')
  action('login',async ctrl=>{
   let app=$('appid').value.trim(),symbols=readSymbols(name)
   if(!/^[A-Za-z0-9_-]{5,60}-[0-9]{2,4}$/.test(app))throw Error('Use your full FYERS App ID with the suffix, not your login ID.')
   error('Starting FYERS sign-in…')
   let d=await api('FYERS',{action:'start',app},ctrl.signal)
   if(ctrl.signal.aborted||new URL(d.url).origin!=='https://api-t1.fyers.in')return
   sessionStorage.setItem('swingLogin',JSON.stringify({app,symbols,prime:primeSelected(),state:d.state,at:Date.now(),view:{...currentView(),savePicked:$('addPicked').checked}}))
   location.assign(d.url)
  })
 }else{
  modal('Connect Dhan',`<p>Use an active paid Dhan Data API plan. In <a href="https://web.dhan.co" target="_blank" rel="noopener">Dhan Web</a>, open Profile and DhanHQ Trading APIs. Free charts are available separately on <a href="https://tv.dhan.co" target="_blank" rel="noopener">Dhan TradingView</a>.</p>
  ${picker(name)}<label>DhanHQ access token<input type="password" autocomplete="off" id="token"></label>
  <p class="subtle">This token may have wider permissions. The private server forwards it only to Dhan for profile validation, history and quote snapshots. No orders. No saved token.</p>
  <button class="primary" id="loadDhan">Load Dhan data</button><button class="plain" id="other">Use FYERS instead</button>`)
  fillSymbols(name,initial);$('other').onclick=()=>connectMenu('FYERS')
  action('loadDhan',async ctrl=>{
   const symbols=readSymbols(name),token=$('token').value.trim()
   if(!token)throw Error('Enter your DhanHQ access token.')
   $('token').value=''
   error('Checking Dhan data access…')
   const {client}=await api(name,{action:'verify',token},ctrl.signal)
   await startData({name,token,client},symbols,ctrl,{...currentView(),savePicked:$('addPicked').checked})
  })
 }
}
function finishLogin(params){
 const prev=JSON.parse(sessionStorage.getItem('swingLogin')||'null')
 sessionStorage.removeItem('swingLogin')
 const code=params.get('auth_code'),state=params.get('state')
 if(!prev||!validSymbols(prev.symbols,'FYERS')||!state||prev.state!==state||Date.now()-prev.at>600000||!code){
  connectMenu('FYERS');error('Sign-in cancelled or expired. Start again from this tab.');return
 }
 credential={app:prev.app,state,code}
 modal('Finish FYERS connection',`<p>Use the App Secret from the non-trading app you registered. Never enter a password, PIN or OTP here.</p>
 <label>FYERS App Secret<input id="secret" type="password" autocomplete="off"></label>
 <p class="subtle">The private server uses the secret once to complete the exchange. The app secret is never saved. An encrypted session in this tab and a separate protected cookie allow reconnection until 6:30 am IST or earlier expiry. Disconnect clears it.</p>
 <button class="primary" id="finish">Load FYERS data</button><button class="plain" id="restart">Restart login</button>`)
 $('restart').onclick=()=>{credential=null;connectMenu('FYERS')}
 let broker
 action('finish',async ctrl=>{
  if(!broker){
   const secret=$('secret').value.trim()
   if(!secret)throw Error('Enter the non-trading App Secret.')
   $('secret').value='';error('Completing sign-in…')
   const {token,record}=await api('FYERS',{action:'exchange',...credential,secret},ctrl.signal)
   if(ctrl.signal.aborted)return
   broker={name:'FYERS',app:prev.app,prime:prev.prime===true,token,record};credential=null
   $('secret').parentElement.hidden=true;$('finish').textContent='Retry market data'
  }
  await startData(broker,prev.symbols,ctrl,prev.view||{breakouts:!!prev.fromBreakouts})
 })
}
async function startData(b,symbols,ctrl,view=currentView()){
 const signal=ctrl.signal
 if(!validSymbols(symbols,b.name))throw Error('Check the NSE symbol list and retry.')
 const progress=t=>$('modal').open?error(t):report(t)
 const large=b.name==='FYERS'&&symbols.length>streamLimit
 let good=[],missing=[]
 if(large){
  progress('Loading 60 NSE sessions for '+symbols.length.toLocaleString('en-IN')+' symbols…')
  const all=await ensureArchive()
  if(signal.aborted)return
  if(!all.length||Date.parse(today())-Date.parse(all[0].date)>7*86400000)throw Error('The NSE archive is unavailable or stale. Retry later or use up to 100 symbols for FYERS history.')
  const subset=largeListRows(symbols,all)
  good=subset.good;missing=subset.missing
  if(good.length){
   progress('Checking FYERS data access…')
   const probe=await api('FYERS',{action:'quotes',token:b.token,ids:[good[0].id],app:b.app},signal,progress)
   if(probe.market==='unknown')throw Error('Could not confirm the FYERS session. Retry in a moment.')
  }
 }else{
 const pairs=b.name==='FYERS'?symbols.map(s=>({s,id:s})):(await api(b.name,{action:'resolve',symbols},signal)).mapping
 for(let {s,id} of pairs){
  if(signal.aborted)return
  if(!id){missing.push(s);continue}
  const label='Loading '+s+' · '+(good.length+missing.length+1)+' of '+pairs.length
  progress(label)
  try{
   let {bars}=await api(b.name,{action:'history',token:b.token,app:b.app,id},signal,t=>progress(label+' · '+t))
   await actionLoad;bars=normalizeBars(s,bars||[])
   if(!bars||bars.length<50)missing.push(s)
   else good.push({...analyse([s,bars.slice(-100)]),aFull:bars,id})
  }catch(e){if(e.status===404){missing.push(s)}else throw e}
  await pause(270)
 }
 }
 if(signal.aborted)return
 if(!good.length)throw Error('No matching NSE equities with 50 completed sessions. Check your symbols and data access.')
 if(view?.savePicked){
  Watchlist.change(symbols)
  view={...view,search:'',filter:0}
 }
 pending=null;clearDialog();replaceData(good,b.name,!b.record||session?.record?.id!==b.record.id,false)
 session={verified:Date.now(),prime:b.name==='FYERS'&&b.prime===true,record:b.record,name:b.name,app:b.app,client:b.client,token:b.token,controller:ctrl,ids:good.map(x=>x.id),byId:new Map(good.map(x=>[x.id,x])),requested:symbols,missing,large}
 if(!large)session.dailyChecks=new Map(good.map(x=>[x.s,Date.now()]))
 feed='Daily candles'
 returnToView(view)
 saveFeed(session,symbols)
 await refreshQuotes(session)
 if(session?.name==='FYERS'&&session.controller===ctrl){
  const live=session,data=await ensureArchive()
  if(live!==session)return
  if(!data.length){report('NSE archive unavailable. Showing connected stocks only.',true);return}
  attachScreen(live,data);render()
 }
}
function applyBar(id,bar){
 const x=session?.byId.get(id)
 if(!bar)return false
 if(!x){
  if(session?.name==='FYERS'&&session.market==='open'&&radar)acceptTick(id,bar)
  return false
 }
 if(session?.name==='FYERS'&&(session.market!=='open'||bar.date!==today()||(!bar.time&&x.time&&Date.now()-x.time<90000)))return false
 if(bar.date<x.date||bar.date>today()||(bar.time&&x.time&&bar.time<x.time))return false
 if(bar.checked&&x.checked&&bar.checked<x.checked)return false
 const prev=x.aFull.filter(a=>a.date<bar.date)
 if(!x.short&&prev.length<49)return false
 if(prev.length&&Date.parse(bar.date)-Date.parse(prev.at(-1).date)>7*86400000)return false
 // Keep completed close and historical test series unchanged outside the session.
 if(!bar.time&&bar.date===x.aFull.at(-1).date)return false
 const incoming=screenQuote(x.s,normalizeBars(x.s,[...prev.slice(-99),bar]))
 if(bar.time&&session.name==='FYERS'&&typeof rememberTrade==='function')rememberTrade(x,bar)
 Object.assign(x,incoming,{time:bar.time,checked:bar.checked})
 if(session.name==='FYERS'&&!x.short)acceptTick(id,bar,x)
 received.prices=Date.now()
 return true
}
function brokerNote(b,text,bad=false){
 report((b.missing.length?'Excluded '+b.missing.slice(0,4).join(', ')+(b.missing.length>4?' and '+(b.missing.length-4)+' more':'')+'. ':'')+text,bad||b.missing.length>0)
}
async function refreshQuotes(b){
 if(!b||b!==session||b.refreshing||b.ratePaused)return
 b.refreshing=true
 $('refresh').disabled=true
 const gen=loadID
 try{
  const {quotes,market}=await getSnapshots(b)
  if(session!==b||gen!==loadID)return
  if(market==='unknown'){
   b.unverified=true;recoverFeed(b,'FYERS market status unavailable.');return
  }
  verifyBroker(b)
  cancelRecovery(b)
  if(b.name==='FYERS'&&market!=='open'){
   closeFeedSocket(b);resetRecovery(b)
   const closed=market==='closed'
   b.market=market;stopRotation(b);stopRadar(true)
   b.closeChecked=false
   lastCheck=Date.now()
   feed=closed?'Market closed':'Session unconfirmed'
   const closingRows=b.screenRows||rows
   const hadIntraday=closingRows.some(x=>x.time||x.checked)
   for(const x of closingRows){
    if(x.time||x.checked)Object.assign(x,screenQuote(x.s,x.aFull.slice(-100)),{time:null,checked:null})
   }
   if(hadIntraday)received.prices=received.history
   render()
   brokerNote(b,closed?'FYERS connected. Changes use the last two completed sessions. Use Refresh quotes when the market opens.':'FYERS session status unavailable. Showing completed daily candles.',!closed)
   if(hadIntraday){b.checkCloses=true;b.dailyChecks?.clear()}
   if((b.large||b.screenRows)&&closed&&closingRows.some(x=>x.date!==today())&&new Date(Date.now()+19800000).getUTCHours()>=16){
    const fresh=await ensureArchive('index')
    if(session!==b||gen!==loadID)return
    attachScreen(b,fresh)
    const map=new Map(fresh.map(x=>[x.s,x]))
    let changed=false
    for(const x of rows){const latest=map.get(x.s);if(latest&&latest.date>x.date){Object.assign(x,latest,{dailyProvider:'NSE'});changed=true}}
    if(changed){received.prices=received.history=Date.now();if(!viewingReplay()&&!replayPending)clearTest();render()}
   }
   if(!b.large&&b.checkCloses&&closed&&new Date(Date.now()+19800000).getUTCHours()>=16){
    let updated=false
    for(const x of rows){
     if(session!==b||gen!==loadID)return
     let {bars}=await api(b.name,{action:'history',token:b.token,app:b.app,id:x.id},b.controller.signal)
     if(session!==b||gen!==loadID)return
     b.dailyChecks?.set(x.s,Date.now())
     bars=normalizeBars(x.s,bars||[])
     if(bars?.length>=50&&bars.at(-1).date>x.date){
      Object.assign(x,analyse([x.s,bars.slice(-100)]),{aFull:bars});updated=true
     }
     await pause(270)
    }
    if(updated){received.prices=received.history=Date.now();if(!viewingReplay()&&!replayPending)clearTest();render()}
    b.checkCloses=rows.some(x=>x.date!==today())
   }
   return
  }
  b.market=market
  let used=0
  for(const {id,bar} of quotes)if(applyBar(id,bar))used++
  lastCheck=Date.now()
  feed=used?'Snapshot':'Daily closes'
  brokerNote(b,used?used+' quote updates applied. Other rows show the last daily close.':'Showing completed daily candles. No newer quotes available.')
  if(b.name==='FYERS'&&market==='open'){
   if(!b.stream)startStream(b)
   else if(lastStream&&Date.now()-lastStream<90000)resetRecovery(b)
   if(intervalMinutes&&picked&&!testing)fetchMinutes(picked)
  }
  if(b.prime)seedPrime(b)
  else if(!b.rotationStopped)rotateList(b)
  render()
 }catch(e){
  if(session!==b)return
  if(e.status===401){disconnect();render()}
  else if(b.name==='FYERS'&&e.status===429){pauseQuota(b);return}
  else if(!e.status||e.status>=500){
   b.unverified=true
   if(b.name==='FYERS'){recoverFeed(b,'FYERS temporarily unavailable.');return}
  }
  brokerNote(b,e.message+' Previous prices retained.',true)
 }finally{b.refreshing=false;showSource();if(b.market==='closed')queueCloses()}
}
function startStream(b){
 if(!b||session!==b||b.stream||b.market!=='open'||b.ratePaused||b.controller.signal.aborted)return
 if(navigator.onLine===false){recoverFeed(b,'Offline.');return}
 let worker
 try{worker=new Worker('/quotes-worker.js?v=7')}catch{recoverFeed(b,'Stream unavailable.');return}
 b.stream=worker;b.connectedAt=Date.now()
 const current=()=>session===b&&b.stream===worker
 function stop(kind='stopped'){
  if(!current())return
  closeFeedSocket(b)
  if(kind==='quota'||kind==='limit'){
   pauseQuota(b)
   if(kind==='limit'||b.prime)report('FYERS did not accept the requested stream. Check the plan and other open connections, then reload symbols.',true)
   return
  }
  recoverFeed(b,'FYERS stream interrupted.')
 }
 b.openTimer=setTimeout(()=>stop(),30000)
 worker.onerror=()=>stop()
 worker.onmessage=({data})=>{
  if(!current())return
  if(data.status==='stopped'||data.status==='quota'||data.status==='limit')return stop(data.status)
  clearTimeout(b.openTimer);b.openTimer=null
  if(data.status==='waiting'){
   b.connectedAt=Date.now();feed='Awaiting trades';showSource();return
  }
  if(data.bar||data.ticks){
   const updates=data.ticks||[data]
   if(!updates.length)return
   if(b.failures||b.recovering)resetRecovery(b)
   if(Date.now()-b.verified>60000)verifyBroker(b)
   b.connectedAt=Date.now()
   let changed=false
   for(const t of updates)if(applyBar(t.id,t.bar))changed=true
   if(changed){
    lastStream=Date.now();needsPaint=true
    if(!b.notedAt||Date.now()-b.notedAt>30000){
     b.notedAt=Date.now()
     brokerNote(b,'FYERS · Intraday scores are provisional. Only completed daily candles enter the backtest.')
    }
   }
  }
 }
 worker.postMessage({app:b.app,token:b.token,ids:streamIDs(b)})
}
setInterval(()=>{
 if(!session||document.hidden)return
 if(session.name==='FYERS'&&session.market==='open'&&!session.refreshing&&Date.now()-lastCheck>60000){
  const ist=new Date(Date.now()+19800000)
  if(ist.getUTCHours()*60+ist.getUTCMinutes()>=930&&!session.closeChecked){
   session.closeChecked=true;refreshQuotes(session)
  }
 }
 if(session.market==='open'&&session.stream&&!session.refreshing&&!session.recovering&&!session.ratePaused&&Date.now()-session.connectedAt>150000){
  closeFeedSocket(session);recoverFeed(session,'No recent stream data.');return
 }
 if(session.market==='open'&&!testing&&Date.now()-(session.lastPaint||0)>5000)needsPaint=true
 if(needsPaint){
  if(document.activeElement?.matches?.('#chartDate,#chartYear')||$('plot')?.matches?.(':active'))return
  needsPaint=false;session.lastPaint=Date.now();render()
 }
 else if(lastStream&&Date.now()-lastStream>90000){
  lastStream=0;feed='No recent trades';brokerNote(session,'Latest prices retained. No recent trade received.',true);showSource()
 }
},500)
function expireFeed(){
 if(session?.record&&Date.now()>=session.record.expires){
  disconnect();render();report('FYERS access ended. Sign in again to refresh market data.',true)
 }
}
setInterval(expireFeed,5000)
function recheckBroker(){
 expireFeed()
 if(session?.name==='FYERS'&&!session.ratePaused&&!session.recovering&&!document.hidden&&!busy&&!radar&&!session.rotation&&!session.rotationStopped&&!session.refreshing&&navigator.onLine!==false&&Date.now()-Math.max(session.verified,session.attempt||0)>300000){
  session.attempt=Date.now();refreshQuotes(session)
 }
}
setInterval(recheckBroker,60000)
function revisit(){
 recheckBroker()
 if(document.hidden||busy||testing||session||mode!=='NSE archive'||$('modal').open)return
 if(Date.now()-lastCheck>1800000)scan(true)
}
document.addEventListener('visibilitychange',revisit)
setInterval(revisit,300000)
window.addEventListener('pagehide',()=>{
 if(session?.name==='FYERS')saveFeed(session,session.requested)
 pending?.abort();disconnect(false);clearDialog()
})
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
let restoreAttempts=0
async function startPage(params){
 let cached
 try{cached=JSON.parse(sessionStorage.getItem(storedFeed)||'null')}catch{}
 const search=params.get('symbol')
 if(cached?.record&&!params.has('fyers')){
  const ctrl=new AbortController()
  const my=++loadID
  pending=ctrl
  report('Reconnecting to FYERS…')
  $('broker').textContent='Checking FYERS…';$('broker').disabled=true
  try{
   const {record,app,symbols}=cached
   if(!validSymbols(symbols,'FYERS'))throw Error('Invalid saved stock list.')
   const result=await api('FYERS',{action:'resume',app,record},ctrl.signal)
   if(ctrl.signal.aborted||my!==loadID)return
   await startData({name:'FYERS',app,prime:cached.prime===true,record:{...record,expires:result.expires},token:result.token},symbols,ctrl,params.has('breakouts')?{breakouts:true}:cached.view||currentView())
   return
  }catch(e){
   if(ctrl.signal.aborted||my!==loadID)return
   if(e.status===401)forgetFeed(cached)
   else if((!e.status||e.status>=500)&&!params.has('fyers')){
    const retry=restoreAttempts++
    if(retry<4){
     const delay=recoveryDelay(retry)
     report('FYERS unavailable. Reconnecting in '+delay/1000+'s…',true)
     setTimeout(()=>{if(my===loadID&&!session&&!pending&&!$('modal').open)startPage(params)},delay)
     return
    }
   }
   if(pending===ctrl)pending=null
   await scan()
   if(!session)report(e.status===401?'FYERS session expired or unavailable. Connect FYERS to sign in again.':'Could not restore FYERS. Reload to retry or connect again.',true)
   return
  }finally{if(pending===ctrl)pending=null;$('broker').disabled=false;paintBroker();if(typeof Watchlist!=='undefined')Watchlist.restoreLink()}
 }
 const initialLoad=scan()
 if(search&&/^[A-Za-z0-9&_.-]{1,35}$/.test(search))$('q').value=search
 if(params.has('fyers'))connectMenu('FYERS')
 await initialLoad
}
const params=new URLSearchParams(location.search)
if(location.pathname==='/fyers-return'||params.has('auth_code')){
 history.replaceState(null,'','/')
 render();scan();finishLogin(params)
}else{
 render()
 if(params.has('breakouts'))switchTab(false,false,true)
 if(params.has('backtest')){
  history.replaceState(null,'','/')
  startPage(params).then(()=>{if(!busy&&!testing&&!$('modal').open)replay(params)})
 }else startPage(params)
}
