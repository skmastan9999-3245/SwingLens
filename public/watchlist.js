// The broker universe, the focused row and the saved watchlist are independent.
// Persist only ticker edits. Replay local changes on the latest revision after conflicts.
const Watchlist=(()=>{
 const key='sl.watch.changes.v1',valid=s=>typeof s==='string'&&/^[A-Z0-9&_.-]{1,35}$/.test(s)
 const read=k=>{try{const a=JSON.parse(localStorage.getItem(k));return Array.isArray(a)?a:[]}catch{return []}}
 const edits=new Map(read(key).filter(x=>Array.isArray(x)&&valid(x[0])&&typeof x[1]==='boolean'))
 if(!localStorageSafe('sl.watch.migrated'))for(const s of saved)if(!edits.has(s))edits.set(s,true)
 function localStorageSafe(k){try{return localStorage.getItem(k)}catch{return null}}
 let syncing=false,state='Checking saved stocks…',durable=true
 function persist(){
  try{
   localStorage.setItem(key,JSON.stringify([...edits]))
   localStorage.setItem('stars',JSON.stringify([...saved]))
   localStorage.setItem('sl.watch.migrated','1')
   durable=true
  }catch{durable=false}
 }
 function merge(list,ops){
  const next=new Set(list.filter(valid))
  for(const [s,add] of ops)add?next.add(s):next.delete(s)
  return next
 }
 function status(){
  $('watchSync').textContent=saved.size+' saved · '+state
  $('retryWatch').hidden=state==='Synced'||syncing
 }
 async function request(payload){
  const r=await fetch('/api/watchlist',{method:'POST',headers:{'Content-Type':'application/json','X-SwingLens':'1'},
    body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(12000)})
  if(r.status===409)return null
  if(!r.ok)throw Error()
  const data=await r.json()
  if(!Number.isSafeInteger(data.revision))throw Error()
  return data
 }
 async function sync(){
  if(syncing)return
  syncing=true;state='Syncing…';status()
  try{
   let remote,attempt=0
   do{
    if(!remote){
     remote=await request({action:'load'})
     if(!Array.isArray(remote?.symbols)||!remote.symbols.every(valid))throw Error()
    }
    const batch=new Map(edits),next=merge(remote.symbols,batch)
    if(next.size>5000){state='Sync limit reached';return}
    if(batch.size){
     const res=await request({action:'save',revision:remote.revision,symbols:[...next]})
     if(!res){if(++attempt>4)throw Error();remote=null;continue}
     remote={revision:res.revision,symbols:[...next]}
     for(const [s,v] of batch)if(edits.get(s)===v)edits.delete(s)
    }
    saved=merge(remote.symbols,edits);persist()
   }while(!remote||edits.size)
   state='Synced'
  }catch{state=durable?'This browser · sync pending':'Tab only · sync unavailable'}
  finally{syncing=false;status();if(!testing)render();if(typeof FocusQuotes!=='undefined')FocusQuotes.queue()}
 }
 function change(list,add=true){
  if(!list.every(valid))throw Error('Check the ticker symbols.')
  const updates=list.map(s=>[s,add])
  if(merge([...saved],updates).size>5000)throw Error('Save up to 5,000 stocks.')
  for(const [s,value] of updates){edits.set(s,value);value?saved.add(s):saved.delete(s)}
  persist();sync()
 }
 function panel(prefill=[]){
  const current=session?.requested||[]
  const small=current.length>0&&current.length<=100
  modal('Add stocks to watchlist','<p>Paste NSE tickers or choose stocks from the current feed. Your existing stars stay saved. Only symbols sync across browsers signed into this SwingLens account.</p><label>Stocks<textarea id="watchInput" rows="3" placeholder="BSE, IOLCP, SSWL"></textarea></label><div class="bar"><button class="plain" id="useFeed">Use feed ('+current.length+')</button><small id="watchPreview"></small></div><button class="primary" id="saveWatch">Add to watchlist</button>')
  const field=$('watchInput'),show=()=>{
   const list=symbolList(field.value,'FYERS')
   $('watchPreview').textContent=list.length+' selected · '+list.filter(s=>!saved.has(s)).length+' new'
   $('saveWatch').disabled=!list.length
  }
  field.value=(prefill.length?prefill:small?current:[]).join(', ')
  $('useFeed').disabled=!current.length
  $('useFeed').onclick=()=>{field.value=current.join(', ');show()}
  field.oninput=show;show()
  $('saveWatch').onclick=()=>{
   const list=symbolList(field.value,'FYERS')
   if(!validSymbols(list,'FYERS'))return error('Enter valid NSE symbols, separated by spaces or commas.')
   try{change(list);clearDialog();switchTab(false,true);FocusQuotes.queue()}catch(e){error(e.message)}
  }
 }
 function paint(){
  $('watchBar').hidden=!fav
  if(!fav)return
  status()
  const loaded=new Set(rows.map(x=>x.s)),miss=[...saved].filter(s=>!loaded.has(s))
  const q=$('q').value.trim().toUpperCase(),subset=miss.filter(s=>s.includes(q))
  $('loadWatch').hidden=!miss.length
  $('loadWatch').textContent='Load missing ('+miss.length+')'
  $('count').textContent=Math.min(limit,shown.length+($('filter').selectedIndex?0:subset.length))+' shown · '+(saved.size-miss.length)+' priced · '+saved.size+' saved'
  if(!saved.size){
   $('list').innerHTML='<tr><td class="empty" colspan="7">Add stocks here or star them in the screener. A full NSE feed does not select favourites.</td></tr>'
  }else if(subset.length&&!$('filter').selectedIndex&&limit>=shown.length){
   if(!shown.length)$('list').innerHTML=''
   $('list').insertAdjacentHTML('beforeend',subset.slice(0,Math.max(0,limit-shown.length)).map(s=>'<tr><td><div class="bar">'+star(s)+'<b>'+s.replaceAll('&','&amp;')+'</b></div></td><td colspan="6" class="subtle">'+(busy?'Waiting for prices…':'No price in this feed · check ticker or load history')+'</td></tr>').join(''))
   $('more').style.display=limit<shown.length+subset.length?'flex':'none'
  }
 }
 $('addWatch').onclick=()=>panel()
 $('loadWatch').onclick=()=>connectMenu(session?.name||'FYERS',[...saved])
 $('retryWatch').onclick=sync
 $('watch').addEventListener('click',sync)
 window.addEventListener('online',sync)
 window.addEventListener('focus',sync)
 window.addEventListener('storage',e=>{if(e.key==='stars'&&!syncing)sync()})
 function restoreLink(){
  if(typeof pending!=='undefined'&&pending)return
  const tickers=symbolList(new URLSearchParams(location.hash.slice(1)).get('watch')||'','FYERS')
  if(validSymbols(tickers,'FYERS')){history.replaceState(null,'',location.pathname+location.search);switchTab(false,true);panel(tickers)}
 }
 window.addEventListener('DOMContentLoaded',()=>{persist();sync();restoreLink()})
 window.addEventListener('hashchange',restoreLink)
 return {sync,paint,change,merge,restoreLink}
})()
