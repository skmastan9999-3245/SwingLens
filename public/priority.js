// Keep broker universe order intact. Shift subscriptions only on user navigation.
const FocusQuotes=(()=>{
 let debounce,offset=0
 const usable=b=>b&&session===b&&b.name==='FYERS'&&b.market==='open'&&!b.ratePaused&&!b.recovering&&!testing&&!document.hidden&&navigator.onLine!==false
 function visible(b){
  if(testing||breaking||!b.byId)return []
  const start=Math.min(Math.max(0,shown.length-1),offset)
  return [...new Set([selected,...shown.slice(start,Math.min(fav?limit:shown.length,start+quoteLimit)).map(x=>x.s)])].filter(s=>b.byId.has(s)).slice(0,quoteLimit)
 }
 function first(b){
  const pinned=visible(b)
  return [...new Set([...pinned,...(b.focusIds||[]),...(b.screenIDs||b.ids)])].slice(0,streamLimit)
 }
 function promote(b,pinned){
  if(!pinned.length||(radar?radar.prime:b.prime))return
  const before=streamIDs(b),next=[...new Set([...pinned,...before])].slice(0,streamLimit)
  if(next.length===before.length&&next.every(id=>before.includes(id)))return
  if(radar)radar.priority=next
  else{
   b.focusIds=next
   // Swap in displaced subscriptions at the same place in the background pass.
   const displaced=before.filter(id=>!next.includes(id))
   if(b.rotation?.groups)for(const group of b.rotation.groups){
    for(let i=0;i<group.length;i++)if(next.includes(group[i]))group[i]=displaced.shift()
   }
  }
  b.stream?.postMessage({action:'subscribe',ids:next})
 }
 function age(x,now=Date.now()){
  return now-(x.time||x.checked||0)
 }
 function stamp(x,now=Date.now()){
  if(!x)return ''
  if(!x.time&&!x.checked)return 'Close '+shortDate(x.date)
  const recent=age(x,now)<90000&&x.date===today(now)
  if(x.time)return (recent&&session?.market==='open'&&session?.stream&&age(x,now)<15000?'Live ':'Last trade ')+clock(x.time)
  return (recent?'Snapshot ':'Last check ')+clock(x.checked)
 }
 function describe(b){
  if(breaking||!usable(b))return ''
  const now=Date.now(),day=today(now)
  const ids=b.stream?streamIDs(b):[]
  const subscribed=ids.length
  const ticks=ids.reduce((n,id)=>{
   const x=b.byId.get(id)||radar&&hits.get(id)
   return n+Number(!!x?.time&&x.date===day&&age(x,now)<15000)
  },0)
  const mode=(radar?radar.prime:b.prime)?'Prime':'Standard'
  return mode+' · '+(subscribed?ticks.toLocaleString('en-IN')+' live / '+subscribed.toLocaleString('en-IN')+' requested':'Stream offline')+' · '+(selected?selected+' '+(stamp(b.byId.get(selected))||'No quote'):'No selection')
 }
 async function update(b,force=false){
  if(!usable(b)||breaking||b.refreshing||b.focusBusy||b.controller.signal.aborted)return
  const pinned=visible(b)
  if(!pinned.length)return
  promote(b,pinned)
  const now=Date.now()
  b.requestedAt??=new Map()
  const ids=pinned.filter(id=>{
   const x=b.byId.get(id)
   return (force||age(x,now)>=15000)&&now-(b.requestedAt.get(id)||0)>=(force?3000:15000)
  })
  if(!ids.length)return
  for(const id of ids)b.requestedAt.set(id,now)
  b.focusBusy=true;showSource()
  try{
   const result=await api('FYERS',{action:'quotes',token:b.token,app:b.app,ids},b.controller.signal)
   if(b!==session||b.market!=='open'||b.controller.signal.aborted||b.ratePaused)return
   if(result.market==='closed'){await refreshQuotes(b);return}
   if(result.market!=='open')throw Error('No market confirmation.')
   let changed=false
   for(const item of result.quotes)if(applyBar(item.id,item.bar))changed=true
   verifyBroker(b);lastCheck=Date.now()
   if(changed)needsPaint=true
   const x=b.byId.get(selected)
   if(!breaking&&x&&ids.includes(x.s)&&!x.time&&!x.checked)report('FYERS has no current quote for '+x.s+'. Showing the dated close.',true)
  }catch(e){
   if(b!==session||b.controller.signal.aborted)return
   if(e.status===429){pauseQuota(b);return}
   if(e.status===401){disconnect();render();report('FYERS session expired. Reconnect for live data.',true);return}
   report('Priority quote unavailable. Retaining time-stamped prices and retrying.',true)
  }finally{
   b.focusBusy=false
   if(session===b){showSource();if(b.focusAgain){b.focusAgain=false;queue(false)}}
  }
 }
 function queue(reset=true){
  if(reset)offset=0
  clearTimeout(debounce)
  if(breaking||!session)return
  debounce=setTimeout(()=>{
   const b=session
   if(b?.focusBusy){b.focusAgain=true;return}
   update(b)
  },280)
 }
 const pane=$('stocks')
 pane.addEventListener('scroll',()=>{
  if(breaking||testing)return
  const row=$('list').querySelector('tr[data-s]')
  if(!row?.offsetHeight)return
  const n=Math.floor(pane.scrollTop/row.offsetHeight)
  if(n!==offset){offset=n;queue(false)}
 },{passive:true})
 for(const key of ['watch','all','more'])$(key).addEventListener('click',()=>queue(key==='watch'))
 for(const key of ['q','sort','filter'])$(key).addEventListener('input',()=>queue())
 document.addEventListener('click',e=>{if(!breaking&&!testing&&e.target.closest('tr[data-s]'))queue(false)})
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)queue(false)})
 setInterval(()=>{if(usable(session)&&!breaking)update(session)},15000)
 return {visible,first,promote,queue,update,stamp,describe}
})()
