// The selected list and the broker's socket subscription have separate limits.
const listLimit=name=>name==='FYERS'?5000:30
const streamLimit=100,primeLimit=5000,quoteLimit=50
function planControl(id){
 return '<label>FYERS data plan<select id="'+id+'"><option value="standard">Standard · 100 live symbols</option><option value="prime">Prime · Stream all (up to 5,000)</option></select></label><small>Choose Prime only with an active FYERS Prime subscription. This setting makes no purchase. Limits apply across all connections.</small>'
}
const primeSelected=()=>$('feedPlan')?.value==='prime'
function symbolList(text,name){
 return [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(Boolean).map(s=>
  name==='FYERS'&&s.startsWith('NSE:')?s.slice(4).replace(/-EQ$/,''):s))]
}
function validSymbols(list,name){
 return Array.isArray(list)&&list.length>0&&list.length<=listLimit(name)&&list.every(s=>typeof s==='string'&&/^[A-Z0-9&_.-]{1,35}$/.test(s))
}
function batches(ids,size=quoteLimit){
 const parts=[]
 for(let i=0;i<ids.length;i+=size)parts.push(ids.slice(i,i+size))
 return parts
}
function passEstimate(count){
 const sec=12*Math.ceil(count/quoteLimit)
 return sec<60?sec+'s':Math.floor(sec/60)+'m'+(sec%60?' '+sec%60+'s':'')
}
function picker(name){
 const fy=name==='FYERS'
 const actions=fy&&breaking?'<div class="matchPicker"><strong id="matchSummary"></strong><small id="matchSource"></small><button id="useMatches" class="plain">Use results</button></div>':''
 return (fy?planControl('feedPlan'):'')+actions+'<label class="saveChoice"><input type="checkbox" id="addPicked"> Also add these symbols to my watchlist</label>'+'<div class="symbolPicker"><div class="row"><label for="tickers">Your symbols · up to '+listLimit(name).toLocaleString('en-IN')+'</label><small id="tickerCount"></small></div>'+
 '<textarea id="tickers" spellcheck="false" rows="3" placeholder="CDSL, IOLCP, RELIANCE" aria-describedby="listHelp"></textarea>'+
 '<div class="bar">'+(fy&&breaking&&session?.name==='FYERS'?'<button id="useCurrent" class="plain">Current list</button>':'')+'<button id="useWatch" class="plain">Use watchlist</button>'+(fy?'<button id="useAll" class="plain">Add full NSE list</button>':'')+'<button id="emptyList" class="plain">Clear</button></div>'+
 '<small id="listHelp"></small></div>'
}
function readSymbols(name){
 const list=symbolList($('tickers').value,name)
 if(!validSymbols(list,name))throw Error('Enter 1–'+listLimit(name).toLocaleString('en-IN')+' valid NSE tickers separated by commas or new lines.')
 return list
}
function fillSymbols(name,list){
 const field=$('tickers'),max=listLimit(name),fy=name==='FYERS'
 if(fy)$('feedPlan').value=session?.prime?'prime':'standard'
 const show=()=>{
  const a=symbolList(field.value,name),n=a.length
  $('tickerCount').textContent=n.toLocaleString('en-IN')+' unique'
  $('tickerCount').className=n>max?'neg':''
  const more=Math.max(n-streamLimit,0)
  $('listHelp').textContent=n>max?'Remove '+(n-max)+' symbols to continue.':!fy?'Separate symbols with commas or new lines.':
   primeSelected()?'Requests one live feed for all '+n.toLocaleString('en-IN')+' eligible symbols. Prices change when trades arrive. Symbols missing daily history are excluded.':
   more?'Up to 100 streams. The selection and visible rows take priority. The other '+more.toLocaleString('en-IN')+' refresh in batches of 50, about '+passEstimate(more)+' per pass plus network time. Large lists use 60 NSE archive sessions. Missing histories are excluded.':
   'Standard streams up to 100 symbols. Paste tickers separated by commas or new lines.'+(n>44?' The initial daily history load may take a few minutes.':'')
 }
 const put=a=>{field.value=a.join(', ');field.scrollTop=0;show()}
 const box=$('addPicked')
 if(box)box.checked=typeof fav!=='undefined'&&fav
 if(typeof fav!=='undefined'&&fav)put(list??[...saved])
 else put(list?.length?list:saved.size?[...saved]:['CDSL','IOLCP','RELIANCE','HDFCBANK','INFY'])
 // Freeze the full filtered list at dialog open, including results beyond the first page.
 if(fy&&$('useMatches')){
  const matches=shown.map(x=>x.s)
  const filter=$('breakFilter').selectedOptions[0].textContent
  const dates=[...new Set(shown.map(x=>x.date))].sort()
  const date=dates.length?' · '+(dates.length>1?shortDate(dates[0])+' – ':'')+pretty(dates.at(-1)):''
  $('matchSummary').textContent=grouped(matches)+' results · '+activeName()+' · '+filter
  $('matchSource').textContent=breakSource()+date+' · '+grouped(breakBase())+' checked'
  $('useMatches').textContent='Use '+grouped(matches)+' results'
  $('useMatches').disabled=!matches.length||matches.length>max
  $('useMatches').onclick=()=>{put(matches);error('')}
  if($('useCurrent')){
   const current=session.requested||rows.map(x=>x.s)
   $('useCurrent').textContent='Current list ('+grouped(current)+')'
   $('useCurrent').onclick=()=>{put(current);error('')}
  }
  put(matches)
 }
 if(fy)$('feedPlan').onchange=show
 field.oninput=()=>{error('');show()}
 $('useWatch').onclick=()=>{
  if(!saved.size){error('Star a stock in the screener to create a watchlist.');return}
  error('');put([...saved])
 }
 $('emptyList').onclick=()=>{error('');put([]);field.focus()}
 if(fy&&archived.length)$('useAll').textContent='Add full NSE list ('+grouped(archived)+')'
 if(fy)$('useAll').onclick=async e=>{
  const button=e.currentTarget
  button.disabled=true;button.textContent='Loading NSE…'
  const all=await ensureArchive()
  if(field!==$('tickers'))return
  button.disabled=false;button.textContent='Add full NSE list'
  if(!all.length){error('NSE history unavailable. Retry or enter your symbols.');return}
  button.textContent='Add full NSE list ('+grouped(all)+')'
  if(box)box.checked=false
  const first=symbolList(field.value,name)
  put([...new Set([...first,...all.map(x=>x.s)])])
  error('')
 }
}

// Count the market-status call and quote call separately, including broad scans.
let dataTimes=[]
try{const times=JSON.parse(sessionStorage.getItem('sl.fyers.times')||'[]');if(Array.isArray(times))dataTimes=times.filter(Number.isFinite)}catch{}
function quotaDelay(times,now,units){
 const wait=(count,period)=>times.length+units>count?Math.max(0,times[times.length+units-count-1]+period-now):0
 return Math.max(wait(4,1100),wait(46,60500))
}
async function paceData(units,signal,note){
 for(;;){
  signal.throwIfAborted()
  const now=Date.now()
  dataTimes=dataTimes.filter(t=>t>now-60500&&t<=now)
  const delay=quotaDelay(dataTimes,now,units)
  if(!delay){
   for(let i=0;i<units;i++)dataTimes.push(now)
   try{sessionStorage.setItem('sl.fyers.times',JSON.stringify(dataTimes))}catch{}
   return
  }
  if(note&&delay>1000)note('Next FYERS batch in '+Math.ceil(delay/1000)+'s')
  await pause(Math.min(delay,1000))
 }
}
function largeListRows(symbols,history){
 const map=new Map(history.map(x=>[x.s,x])),good=[],missing=[]
 for(const s of symbols){
  const x=map.get(s)
  if(!x){missing.push(s);continue}
  good.push({...x,id:s})
 }
 return {good,missing}
}
async function getSnapshots(b){
 const priority=b.name==='FYERS'&&typeof FocusQuotes!=='undefined'
 if(priority&&b.market==='open')FocusQuotes.promote(b,FocusQuotes.visible(b))
 const idsFirst=priority?FocusQuotes.first(b):(b.screenIDs||b.ids).slice(0,streamLimit)
 if(priority&&!b.prime&&!b.stream&&!radar&&!b.rotation)b.focusIds=idsFirst
 const chunks=b.name==='FYERS'?batches(idsFirst):[(b.screenIDs||b.ids)]
 const quotes=[]
 let market
 for(const ids of chunks){
  const part=await api(b.name,{action:'quotes',token:b.token,ids,client:b.client,app:b.app},b.controller.signal)
  market=part.market
  if(b.name==='FYERS'&&market!=='open')return {market,quotes:[]}
  quotes.push(...part.quotes)
 }
 return {market,quotes}
}
function stopRotation(b){
 if(!b)return
 clearTimeout(b.rotation?.timer);b.rotation=null;b.primeFill=null
}
function rotateList(b){
 if(b!==session||b.name!=='FYERS'||b.market!=='open'||b.prime||(b.screenIDs||b.ids).length<=streamLimit||radar||b.rotation||b.ratePaused)return
 const streamed=new Set(streamIDs(b))
 const chunks=batches((b.screenIDs||b.ids).filter(id=>!streamed.has(id)))
 const job={index:0,chunks:chunks.length,timer:null,groups:chunks}
 b.rotation=job
 async function next(){
  const current=()=>session===b&&b.rotation===job&&!radar&&b.market==='open'
  if(!current())return
  if(navigator.onLine===false){job.timer=setTimeout(next,12000);return}
  try{
   const ids=chunks[job.index%chunks.length].slice()
   const result=await api('FYERS',{action:'quotes',token:b.token,ids,app:b.app},b.controller.signal)
   if(!current())return
   if(result.market==='unknown')throw Error('Market status unavailable.')
   if(result.market!=='open'){stopRotation(b);await refreshQuotes(b);return}
   let count=0
   for(const item of result.quotes)if(applyBar(item.id,item.bar))count++
   verifyBroker(b);lastCheck=Date.now()
   job.index=job.index%chunks.length+1
   job.timer=setTimeout(next,12000)
   if(count)needsPaint=true
   showSource()
  }catch(e){
   if(!current())return
   if(e.status===429){pauseQuota(b);return}
   if(!e.status||e.status>=500){
    job.timer=setTimeout(next,30000)
    report('List rotation paused. Retrying this batch in 30s.',true)
    return
   }
   stopRotation(b)
   if(e.status===401){disconnect();render()}
   else {b.rotationStopped=true;showSource()}
   report('List rotation stopped. '+e.message+' Use Refresh quotes to retry.',true)
  }
 }
 next()
}

// Prime streams all eligible names immediately. Fill quiet stocks once, without
// waiting for these requests to complete before opening the socket.
async function seedPrime(b){
 if(!b.prime||b.primeFill||radar||b.market!=='open'||b.ratePaused||b!==session)return
 const job=b.primeFill={}
 const current=()=>session===b&&b.primeFill===job&&!b.ratePaused&&!radar&&b.market==='open'
 try{
  const stale=(b.screenIDs||b.ids).filter(id=>{const x=b.byId.get(id);return !x.time&&!x.checked})
  for(const ids of batches(stale,500)){
   if(!current())return
   const result=await api('FYERS',{action:'quotes',token:b.token,app:b.app,ids,prime:true},b.controller.signal)
   if(!current())return
   if(result.market!=='open'){if(result.market==='closed')await refreshQuotes(b);return}
   for(const {id,bar} of result.quotes){
    const x=b.byId.get(id)
    if(x&&!x.time&&!x.checked&&applyBar(id,bar))needsPaint=true
   }
   lastCheck=Date.now()
  }
 }catch(e){
  if(!current())return
  if(e.status===401){disconnect();render();report('FYERS session expired. Reconnect for live prices.',true);return}
  if(e.status===429){pauseQuota(b);return}
  report('Some initial quotes are missing. Check the FYERS plan and each row’s timestamp.',true)
 }finally{if(b.primeFill===job)b.primeFill=null}
}
function stockLabel(t){
 if(session?.name!=='FYERS')return '<b>'+t.s+'</b>'
 const when=typeof FocusQuotes!=='undefined'?FocusQuotes.stamp(t):t.time?'Trade '+clock(t.time):t.checked?'Checked '+clock(t.checked):'Close '+shortDate(t.date)
 return '<span class="priceStamp '+(when.startsWith('Live ')?'fresh':when.startsWith('Snapshot ')?'snap':'')+'"><b>'+t.s+'</b><small>'+when+'</small></span>'
}
