// Date jumps fetch an independent window. Do not draw a line across unloaded years.
const ChartHistory=(()=>{
 const day=86400000
 const shift=(d,n)=>new Date(Date.parse(d)+n*day).toISOString().slice(0,10)
 let legacy=null
 async function legacyDates(signal){
  if(legacy)return legacy
  const r=await fetch('https://api.github.com/repos/tilak999/NSE-Data-bank/git/trees/main?recursive=1',{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})
  if(!r.ok)throw Error('Older archive unavailable. Try FYERS or import CSV.')
  const found=[]
  for(const file of (await r.json()).tree||[]){
   const m=file.path.match(/^data\/sec_bhavdata_full_(\d{2})(\d{2})(\d{4})\.csv$/)
   if(m&&file.size>40000)found.push(m[3]+'-'+m[2]+'-'+m[1])
  }
  if(!found.length)throw Error('No earlier dates in this archive.')
  return legacy=found.sort()
 }
 const datesOnly=a=>[...new Set(a.filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)))].sort()
 async function read(s,end,signal,count,progress){
  const b=session
  if(b?.name==='FYERS'&&!b.ratePaused&&!b.controller.signal.aborted){
   const linked=AbortSignal.any([signal,b.controller.signal])
   try{
    progress('FYERS · loading through '+pretty(end))
    const result=await api('FYERS',{action:'history',token:b.token,app:b.app,id:s,endDay:end},linked,progress)
    linked.throwIfAborted()
    const bars=(result.bars||[]).filter(x=>x.date<=end&&x.date>=shift(end,-360))
    if(bars.length){verifyBroker(b);return {bars,source:'FYERS'}}
   }catch(e){
    linked.throwIfAborted()
    if(e.status===429)pauseQuota(b)
    if(e.status===401){b.unverified=true;paintBroker()}
   }
  }
  progress('Checking NSE archive…')
  let all=datesOnly(JSON.parse(await archiveFile('index.json',signal)).dates)
  const cutoff=all[0]
  if(all.filter(d=>d<=end).length<count){
   try{all=datesOnly([...all,...(await legacyDates(signal)).filter(d=>d<cutoff)])}
   catch(e){signal.throwIfAborted();if(end<cutoff)throw e}
  }
  const dates=all.filter(d=>d<=end).slice(-count)
  if(!dates.length||Date.parse(end)-Date.parse(dates.at(-1))>14*day)throw Error('No archive coverage near '+pretty(end)+'. Try FYERS or import CSV.')
  const raw=await readSessions(dates,signal,i=>{
   if(i%10===0||i===dates.length)progress('NSE archive · '+i+' / '+dates.length+' sessions')
  },[s],true,cutoff)
  const bars=[...(raw.get(s)?.values()||[])].filter(x=>x.date<=end).sort((a,b)=>a.date.localeCompare(b.date))
  if(!bars.length)throw Error('No EQ candles for '+s+' near '+pretty(end)+'. Check the listing date or symbol.')
  return {bars,source:'NSE archive'}
 }
 return {shift,read,legacyDates}
})()
