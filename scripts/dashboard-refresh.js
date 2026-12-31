// A hosted-only change need not wait for a new Windows worker.
;(() => {
 const built=document.querySelector('meta[name="swinglens-build"]')?.content
 if(!built)return
 let lastAction=Date.now(),checking=false
 for(const event of ['pointerdown','keydown','wheel','input']){
  document.addEventListener(event,()=>{lastAction=Date.now()},{capture:true,passive:true})
 }
 function idle(){
  return !document.hidden && Date.now()-lastAction>15000 &&
    !document.querySelector('dialog[open],details[open],input:focus,select:focus,textarea:focus') &&
    !full && !draft && !drag && !editing && !selection && !saving && !savingPolicy && !sending &&
    !book?.writing && !book?.failed && !latestReport?.maintenanceBusy &&
    (!connected||!!local?.getItem('swinglens-browser-pair-v1'))
 }
 async function refresh(){
  if(checking)return
  checking=true
  try{
   if(!idle())return
   const response=await fetch('/runner-version.json',{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(5000)})
   if(!response.ok)return
   const {build}=await response.json()
   if(!/^[a-f0-9]{24}$/.test(build)||built===build||!idle())return
   if(session?.getItem('swinglens-reload')===build)return
   session?.setItem('swinglens-reload',build)
   location.reload()
  }catch{}finally{checking=false}
 }
 setInterval(refresh,60000)
})()
