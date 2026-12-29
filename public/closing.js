// Reconcile visible broker rows with completed FYERS daily history after hours.
// Keep the archive, intraday series and historical replay independent.
function closeTargets(b){
 if(!b||b!==session||b.name!=='FYERS'||b.market!=='closed'||b.ratePaused||
    b.controller.signal.aborted||navigator.onLine===false||testing||document.hidden||
    (breaking&&breakScope()!=='list'))return []
 const active=b.byId.get(selected)
 const targets=new Set(active?[active]:[])
 if(fav)for(const row of shown.slice(0,limit))targets.add(row)
 const now=Date.now(),sessionDay=today(now)
 return [...targets].filter(x=>b.byId.get(x.s)===x&&x.date<sessionDay&&
  now-(b.dailyChecks?.get(x.s)||0)>300000)
}
function queueCloses(){
 const b=session
 if(!b||b.refreshing||b.closeJob||!closeTargets(b).length)return
 clearTimeout(b.closeTimer)
 b.closeTimer=setTimeout(()=>reconcileCloses(b),220)
}
async function reconcileCloses(b){
 if(b!==session||b.closeJob||b.refreshing)return
 const targets=closeTargets(b)
 if(!targets.length)return
 b.closeJob=true
 b.dailyChecks??=new Map()
 let changed=false,failed=false
 try{
  for(const row of targets){
   if(session!==b||b.refreshing||b.market!=='closed'||b.ratePaused||testing||document.hidden)break
   if(!closeTargets(b).includes(row))continue
   b.dailyChecks.set(row.s,Date.now())
   try{
    const result=await api('FYERS',{action:'history',app:b.app,token:b.token,id:row.id},b.controller.signal)
    if(b!==session||b.controller.signal.aborted||b.market!=='closed')return
    const data=normalizeBars(row.s,result.bars||[])
    const latest=data.at(-1)?.date
    if(data.length<50||latest<=row.date||latest>today())continue
    // Recompute all daily metrics together. A minute close is never a daily bar.
    Object.assign(row,analyse([row.s,data.slice(-100)]),{short:false,aFull:data,dailyProvider:'FYERS',time:null,checked:null})
    received.prices=received.history=lastCheck=Date.now()
    changed=true
    verifyBroker(b)
    if(row.s===selected&&!testing)render()
   }catch(e){
    if(b!==session||b.controller.signal.aborted)return
    if(e.status===401){disconnect();render();report('FYERS access expired. Sign in again.',true);return}
    if(e.status===429){pauseQuota(b);return}
    failed=true
    if(e.status!==404){
     for(const x of targets)b.dailyChecks.set(x.s,Date.now())
     break
    }
   }
  }
 }finally{
  b.closeJob=false
  if(session===b&&b.market==='closed'){
   if(changed&&!testing)render()
   if(failed&&!testing&&!b.ratePaused)report('Some daily candles could not be refreshed. Check each row date or retry Refresh quotes.',true)
   queueCloses()
  }
 }
}
