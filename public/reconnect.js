// Keep a valid session and its subscriptions on transport failures. A stopped or
// replaced session must never be restarted by callbacks from its old worker.
function cancelRecovery(b){
 if(!b)return
 clearTimeout(b.retryTimer)
 b.retryTimer=null
 b.recovering=false
}
function closeFeedSocket(b){
 if(!b)return
 clearTimeout(b.openTimer)
 b.openTimer=null
 b.stream?.terminate()
 b.stream=null
 if(b===session){lastStream=0;needsPaint=false}
}
function recoveryDelay(attempt){
 return Math.min(120000,2000*2**Math.min(6,attempt))
}
function resetRecovery(b){
 cancelRecovery(b)
 b.failures=0
 b.unverified=false
}
function recoverFeed(b,reason){
 if(!b||b!==session||b.name!=='FYERS'||b.controller.signal.aborted||b.ratePaused)return
 if(b.record?.expires<=Date.now()){expireFeed();return}
 if(b.retryTimer)return
 b.recovering=true
 if(navigator.onLine===false){
  feed='Offline'
  b.unverified=true
  report('Offline. FYERS will reconnect when your network returns.',true);showSource()
  return
 }
 const delay=recoveryDelay(b.failures||0)
 b.failures=(b.failures||0)+1
 feed='Reconnecting'
 b.retryTimer=setTimeout(async()=>{
  b.retryTimer=null
  if(session!==b||b.controller.signal.aborted||b.ratePaused)return
  if(b.refreshing||navigator.onLine===false){recoverFeed(b,reason);return}
  await refreshQuotes(b)
 },delay)
 report(reason+' Retrying in '+Math.round(delay/1000)+'s. Previous prices retained.',true)
 showSource()
}
function pauseQuota(b){
 if(session!==b)return
 b.ratePaused=true
 cancelRecovery(b);stopRotation(b)
 if(radar)stopRadar(true)
 if(!b.stream)feed='Requests paused'
 showSource()
 report('FYERS request limit reached. Check your allowance and use Refresh quotes after the limit resets.',true)
}
function resumeFeed(){
 const b=session
 if(!b||b.name!=='FYERS'||b.ratePaused||navigator.onLine===false)return
 expireFeed()
 if(session!==b)return
 if(b.recovering||b.unverified||(b.market==='open'&&(!b.stream||Date.now()-(lastStream||b.connectedAt||0)>120000))){
  if(b.refreshing)return
  cancelRecovery(b)
  if(b.stream&&Date.now()-(lastStream||b.connectedAt||0)>120000)closeFeedSocket(b)
  refreshQuotes(b)
 }
}
window.addEventListener('offline',()=>{
 const b=session
 if(!b)return
 b.unverified=true
 if(b.name!=='FYERS'){paintBroker();return}
 cancelRecovery(b);closeFeedSocket(b)
 recoverFeed(b,'Offline.')
})
window.addEventListener('online',()=>{if(session?.name==='FYERS')resumeFeed();else if(session)refreshQuotes(session)})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumeFeed()})
