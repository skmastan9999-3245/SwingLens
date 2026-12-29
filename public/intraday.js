// A single trading session is a useful window only for intraday bars.
const dailySpans=[5,10,20,40,60]
const intradaySpans=[1,...dailySpans]
const dailySpan=days=>dailySpans.includes(days)?days:40
let intervalMinutes=0,dailyRange=40
const intradayCache=new Map()
const minuteKey=(s,m)=>s+':'+m
function resetMinutes(){
 if(intervalMinutes)range=dailyRange
 intervalMinutes=0;intradayCache.clear();cursor=null
}
function chooseRange(days){
 cursor=null
 if(days>5)intervalMinutes=0
 if(intervalMinutes)range=days
 else range=dailyRange=dailySpan(days)
 render()
}
function chooseInterval(m){
 if(m&&session?.name!=='FYERS'){
  if(picked)connectMenu('FYERS',[picked.s,...[...saved].filter(s=>s!==picked.s)].slice(0,5000))
  return
 }
 cursor=null
 if(!m||m===intervalMinutes){
  if(intervalMinutes)range=dailyRange
  intervalMinutes=0
 }else{
  if(!intervalMinutes)dailyRange=dailySpan(range)
  intervalMinutes=m
  if(range>5)range=1
 }
 render()
}
// A forming candle contains only observed trades. Broker history replaces it
// at the next boundary and stays the only source of completed intraday bars.
function rememberTrade(x,bar){
 if(!bar.time||bar.date!==today())return
 x.forming??={}
 for(const m of [5,15]){
  const span=m*60000,time=Math.floor(bar.time/span)*span
  const t=x.forming[m]
  if(t&&t.time>time)continue
  if(!t||t.time!==time){
   x.forming[m]={time,date:bar.date,o:bar.c,h:bar.c,l:bar.c,c:bar.c,v:0,baseline:bar.v,provisional:true,last:bar.time}
  }else{
   if(bar.time<t.last)continue
   t.c=bar.c;t.h=Math.max(t.h,bar.c);t.l=Math.min(t.l,bar.c);t.last=bar.time;t.v=Math.max(t.v,bar.v-t.baseline)
  }
 }
}
function chartSeries(x,m){
 const complete=intradayCache.get(minuteKey(x.s,m))?.series
 const partial=x.forming?.[m]
 if(!partial||session?.market!=='open'||!x.time||partial.date!==today()||
   Date.now()>=partial.time+m*60000||partial.time<=(complete?.bars.at(-1)?.time||0))return complete
 return minuteSeries([...(complete?.bars||[]),partial])
}
function chartMinute(x){
 if(!x||!intervalMinutes)return null
 return chartSeries(x,intervalMinutes)?.bars.at(-1)||null
}
function minuteStamp(bar){
 return shortDate(bar.date)+' '+(bar.provisional?clock(bar.last)+' forming':clock(bar.time).slice(0,5))+' IST'
}
function chartTabs(x){
 const chip=(text,attr,on,title)=>'<button '+attr+' aria-pressed="'+on+'" title="'+title+'" class="'+(on?'on':'')+'">'+text+'</button>'
 const intervals=[5,15,0].map(m=>chip(m?m+'m':'Daily','data-minutes="'+m+'"',intervalMinutes===m,m&&intervalMinutes===m?'Click again to return to Daily':m?(session?.name==='FYERS'?'Completed ':'Connect FYERS for ')+m+'-minute candles':'Daily candles')).join('')
 const days=(intervalMinutes?intradaySpans:dailySpans).filter(v=>v<=x.a.length).map(v=>chip(v+'D','data-days="'+v+'"',range===v,'Last '+v+' trading session'+(v===1?'':'s'))).join('')
 return '<div class="tabs chartTabs"><div class="tabs intervals" role="group" aria-label="Candle interval">'+intervals+'</div><div class="tabs periods" role="group" aria-label="Trading sessions shown">'+days+'</div></div>'
}
function minuteSeries(bars){
 const e=ema(bars.map(b=>b.c),20)
 let date='',value=0,volume=0
 const vw=bars.map(b=>{
  if(b.date!==date){date=b.date;value=0;volume=0}
  value+=b.v*(b.h+b.l+b.c)/3;volume+=b.v
  return volume?value/volume:null
 })
 return {bars,e,vw,dates:[...new Set(bars.map(b=>b.date))]}
}
function visibleBars(x){
 if(!intervalMinutes)return {a:x.a.slice(-range),e:x.e.slice(-range),vw:x.vw.slice(-range)}
 const series=chartSeries(x,intervalMinutes)
 if(!series)return null
 const {bars,e,vw,dates}=series
 const from=dates[Math.max(0,dates.length-range)]
 const i=bars.findIndex(b=>b.date>=from)
 return {a:bars.slice(i),e:e.slice(i),vw:vw.slice(i)}
}
function nextMinuteCheck(m,now){
 const span=m*60000
 return (Math.floor(now/span)+1)*span+6500
}
async function fetchMinutes(x,force=false){
 const b=session,m=intervalMinutes
 if(!m||!x||!b||b.ratePaused||b.name!=='FYERS'||testing)return
 const key=minuteKey(x.s,m),now=Date.now()
 let record=intradayCache.get(key)
 if(record?.pending||(!force&&record&&record.next>now))return
 const entry={pending:true,next:Infinity,series:record?.series,message:'Loading '+m+'m candles…'}
 intradayCache.set(key,entry)
 const current=()=>session===b&&intradayCache.get(key)===entry
 const visible=()=>current()&&!testing&&picked?.s===x.s&&intervalMinutes===m
 try{
  const result=await api('FYERS',{action:'history',resolution:m,app:b.app,token:b.token,id:x.s},b.controller.signal,msg=>{
   entry.message=msg;if(visible())draw()
  })
  if(!current())return
  if(!result.bars?.length)throw Error('No completed '+m+'m candles for this stock.')
  entry.series=minuteSeries(normalizeBars(x.s,result.bars))
  entry.message='';entry.next=nextMinuteCheck(m,Date.now())
  verifyBroker(b)
 }catch(e){
  if(!current())return
  if(e.status===401){disconnect();render();report('FYERS access ended. Reconnect to see intraday candles.',true);return}
  if(e.status===429)pauseQuota(b)
  entry.message=e.status===429?'FYERS request limit reached. Retry later.':'Could not load '+m+'m candles. Try again or select Daily.'
  entry.next=!e.status||e.status>=500?Date.now()+60000:Infinity
 }finally{
  entry.pending=false
  if(visible()){cursor=null;showSource();detail(picked)}
  if(intradayCache.size>18)for(const [k,v] of intradayCache){
   if(!v.pending&&k!==key&&k!==minuteKey(picked?.s,intervalMinutes))intradayCache.delete(k)
   if(intradayCache.size<=18)break
  }
 }
}
function minuteMessage(box,x){
 const record=intradayCache.get(minuteKey(x.s,intervalMinutes))
 box.textContent=''
 $('ohlc').textContent=intervalMinutes+'m · Closed candles · IST'
 const wrap=document.createElement('div');wrap.className='minuteNote'
 const label=document.createElement('span')
 label.textContent=record?.message||(session?.ratePaused?'Requests paused. Refresh quotes after the FYERS limit resets.':'Loading candles…')
 wrap.append(label)
 if(record&&!record.pending){
  const retry=document.createElement('button');retry.textContent='Retry'
  retry.onclick=e=>{e.stopPropagation();fetchMinutes(x,true);draw()}
  wrap.append(retry)
 }
 box.append(wrap)
}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-minutes]')
 if(btn)chooseInterval(+btn.dataset.minutes)
})
setInterval(()=>{
 if(!document.hidden&&!testing&&intervalMinutes&&picked&&session?.market==='open')fetchMinutes(picked)
},5000)
