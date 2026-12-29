Object.assign(icons,{expand:'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',collapse:'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5',bell:'M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3zM10 21h4M12 2v1',bt:'M4 4v16h16M8 15l4-5 3 2 5-7',breakouts:'M3 18l6-7 4 4L21 5m-6 0h6v6M3 6h5'})
for(let k of ['bt','breakouts','bell'])$(k).insertAdjacentHTML('afterbegin',icon(k))
let picked=null,expanded=false,overlays=[true,true,true],cursor=null
const shortDate=d=>pretty(d).slice(0,-5)
const volumeLabel=n=>n>=1e7?(n/1e7).toFixed(2)+' Cr':n>=1e5?(n/1e5).toFixed(2)+' L':Math.round(n).toLocaleString('en-IN')
const statusIcon=ok=>'<span role="img" aria-label="'+(ok?'Passed':'Not met')+'">'+(ok?icon('yes'):icon('no').replace('<svg','<svg class="miss"'))+'</span>'
function breakdown(x){
 const d=calc(x)
 const fields=[
  ['Pivot','₹'+fmt(d.level),true,active.volume+'× min vol'],
  ['Reference','₹'+fmt(d.entry),true,'Next open fill'],
  ['Stop','₹'+fmt(d.sl),true,'1R = '+fmt(100*(d.entry-d.sl)/d.entry)+'%'],
  ['Target','₹'+fmt(d.target),true,active.rr+'R = '+fmt(100*(d.target-d.entry)/d.entry)+'%']
 ]
 return '<div class="signals breakdown">'+fields.map(([label,num,ok,rule])=>'<div class="signal"><small>'+statusIcon(ok)+label+'</small><b>'+num+'</b><em>'+rule+'</em></div>').join('')+'</div>'
}
function checks(x){
 const labels=['Price > EMA 20 > EMA 50','Price above VWAP 20','RSI (14) between 50 and 70','Relative volume ≥ 1.5×','Above prior 20-day high']
 const values=[fmt(x.fast)+' / '+fmt(x.slow),'₹'+fmt(x.v),x.r.toFixed(1),x.vol.toFixed(2)+'×','₹'+fmt(x.high)]
 return '<div class="checks"><div class="row"><h3>Setup checklist <small>'+x.s+'</small></h3>'+score(x.score)+'</div>'+labels.map((label,i)=>'<div class="row check"><div class="bar">'+statusIcon(x.tests[i])+label+'</div><strong>'+values[i]+'</strong></div>').join('')+'</div>'
}
function signals(x){
 if(breaking)return breakdown(x)
 const values=[fmt(x.fast),'₹'+fmt(x.v),x.r.toFixed(1),x.vol.toFixed(2)+'×','₹'+fmt(x.high)]
 const hints=['EMA 50 · '+fmt(x.slow),'Price above','50 to 70','≥ 1.5×','Price above']
 return '<div class="signals">'+['EMA 20','VWAP 20','RSI 14','Rel vol','20D high'].map((k,i)=>'<div class="signal"><small>'+statusIcon(x.tests[i])+k+'</small><b>'+values[i]+'</b><em>'+hints[i]+'</em></div>').join('')+'</div>'
}
function metrics(x){
 const p=n=>pct(100*(x.c/x.a.at(-1-n).c-1))
 return '<div class="summary">'+['5D return','20D return','20D high','20D low'].map((k,i)=>'<div class="signal"><small>'+k+'</small><b>'+[p(5),p(20),'₹'+fmt(x.high),'₹'+fmt(Math.min(...x.a.slice(-21,-1).map(b=>b.l)))][i]+'</b></div>').join('')+'</div>'
}
let pan=0,zoom=0,period='Daily',zones=false,historyStatus='',historyBusy=false,older=[]
let historyController=null,anchor=null,historyPage=null
let priceBand=null,chartTools=false,priceDrag=null
function priceDialog(){
 const box=$('plot'),symbol=picked.s
 modal(symbol+' · Price range','<p>Drag the right price axis to zoom. Double-click it to fit candles.</p><label>Low ₹<input id="floorPrice" type="number" min="0" step="any"></label><label>High ₹<input id="ceilingPrice" type="number" min="0" step="any"></label><button id="applyBand" class="primary">Apply range</button><button id="resetBand">Auto fit</button>')
 $('floorPrice').value=box.dataset.lo||''
 $('ceilingPrice').value=box.dataset.hi||''
 $('resetBand').onclick=()=>{priceBand=null;clearDialog();draw()}
 $('applyBand').onclick=()=>{
  const low=$('floorPrice').valueAsNumber,high=$('ceilingPrice').valueAsNumber
  if(!(Number.isFinite(high)&&low>=0&&high-low>=.001))return error('Enter a high above the low.')
  if(picked?.s===symbol)priceBand={low,high}
  clearDialog();draw()
 }
}
function recenter(){
 priceBand=null;priceDrag=null
 historyController?.abort();historyController=null;historyBusy=false
 pan=zoom=0;cursor=anchor=null;historyStatus='';historyPage=null
}
function barKey(b){return intervalMinutes?b.time:b.date}
function endAt(bars,date){return bars.findLastIndex(b=>b.date<=date)}
function windowIndex(bars){
 if(anchor!==null){
  const i=bars.findLastIndex(b=>barKey(b)<=anchor)
  if(i>=0)pan=bars.length-i-1
 }
 pan=Math.max(0,Math.min(pan,bars.length-1))
 anchor=pan?barKey(bars[bars.length-1-pan]):null
 return bars.length-pan
}
function moveChart(amount){
 if(historyBusy)return
 historyStatus=''
 const v=picked&&windowBars(picked)
 if(!v)return
 if(amount<0&&historyPage&&!pan)return jumpDate(picked,ChartHistory.shift(v.bars.at(-1).date,1),true)
 if(amount>0&&v.start+v.a.length<=amount&&canExtend())return moreHistory(picked,v.first,amount)
 anchor=cursor=null;pan+=amount;draw()
}
function canExtend(){
 return !intervalMinutes&&mode!=='CSV'&&!(breaking&&breakScope()==='year'&&yearOrigin==='CSV')
}
function navigation(v){
 const date=$('chartDate'),last=v.a.at(-1)
 const remote=canExtend(),year=$('chartYear')
 date.min=remote?'2002-01-01':v.bars[0].date
 date.max=remote?picked.a.at(-1).date:v.bars.at(-1).date
 const lo=+date.min.slice(0,4),hi=+date.max.slice(0,4)
 year.hidden=!!intervalMinutes
 if(year.dataset.bounds!==lo+'-'+hi){
  year.dataset.bounds=lo+'-'+hi
  year.replaceChildren()
  for(let i=hi;i>=lo;i--)year.add(new Option(String(i),String(i)))
 }
 year.value=last.date.slice(0,4)
 const historic=pan>0||!!historyPage
 $('chartStatus').textContent=historyStatus||(!historyPage?'':historyPage.source+' · Historical candles · latest quote above')
 $('chartStatus').hidden=!$('chartStatus').textContent
 if(document.activeElement!==date)date.value=last.date
 $('earlier').disabled=historyBusy||(!canExtend()&&v.a.length+v.start<=1)
 $('later').disabled=!historic||historyBusy
 $('extend').hidden=!canExtend()
 $('extend').disabled=historyBusy
 $('extend').textContent=historyBusy?'Loading…':'+ Older'
 $('chartDates').textContent=(historic?'History · ':'')+shortDate(v.a[0].date)+' – '+pretty(last.date)
 $('chartNav').classList.toggle('past',historic)
 $('chartNav').hidden=false
}
function groupBars(a){
 if(period==='Daily')return a
 const out=[]
 let prev=''
 for(const b of a){
  const dt=new Date(b.date)
  dt.setUTCDate(dt.getUTCDate()-(dt.getUTCDay()+6)%7)
  const k=period==='Week'?dt.toISOString().slice(0,10):b.date.slice(0,7)
  if(k!==prev)out.push({...b,avg:null})
  else{
   let t=out.at(-1)
   t.h=Math.max(t.h,b.h);t.l=Math.min(t.l,b.l);t.v+=b.v;t.date=b.date;t.c=b.c
  }
  prev=k
 }
 return out
}
function historyProgress(ctrl,text){
 if(ctrl!==historyController||ctrl.signal.aborted)return
 historyStatus=text
 const note=$('chartStatus')
 if(note){note.textContent=text;note.hidden=false}
}
async function jumpDate(x,date,forward=false){
 if(!x||x.s!==picked?.s)return
 const v=windowBars(x)
 if(!v)return
 historyController?.abort();historyController=null;historyBusy=false;historyStatus=''
 const latest=x.a.at(-1).date
 if(!intervalMinutes&&date>=latest){recenter();draw();return}
 const i=endAt(v.bars,date)
 if(!canExtend()||(!forward&&i>=0&&date<=v.bars.at(-1).date&&(i>=Math.min(range-1,19)||v.first===date&&historyPage))){
  if(i>=0){anchor=barKey(v.bars[i]);cursor=null;pan=v.bars.length-i-1}
  draw();return
 }
 const ctrl=historyController=new AbortController(),signal=ctrl.signal
 historyBusy=true;cursor=null;draw()
 try{
  let end=date
  if(forward){
   const through=ChartHistory.shift(date,21)
   end=through<latest?through:latest
  }
  const {bars,source}=await ChartHistory.read(x.s,end,signal,Math.min(300,Math.max(110,(zoom||range)+50)),msg=>historyProgress(ctrl,msg))
  if(signal.aborted||x.s!==picked?.s||ctrl!==historyController)return
  const at=forward?bars.findIndex(b=>b.date>=date):endAt(bars,date)
  if(at<0||!forward&&Date.parse(date)-Date.parse(bars[at].date)>14*86400000)throw Error('No trading session for '+x.s+' near '+pretty(date)+'. Check listing history.')
  if(bars[at].date>=latest){recenter();draw();return}
  const raw=forward&&period!=='Daily'?bars.slice(0,at+1):bars
  historyPage={raw,source}
  anchor=bars[at].date;cursor=null;pan=0
  historyStatus=date!==anchor&&!forward?source+' · Requested '+pretty(date)+' · showing prior session · latest quote above':''
 }catch(e){
  if(!signal.aborted)historyStatus='Chart unchanged. '+(e.message||'Earlier data unavailable.')
 }finally{if(ctrl===historyController){historyBusy=false;historyController=null;draw()}}
}
async function moreHistory(x,first,amount=0){
 if(historyBusy||!canExtend())return
 const ctrl=historyController=new AbortController()
 historyBusy=true;historyStatus='Loading older sessions…';draw()
 try{
  const end=ChartHistory.shift(first,-1)
  const {bars,source}=await ChartHistory.read(x.s,end,ctrl.signal,60,msg=>historyProgress(ctrl,msg))
  if(ctrl.signal.aborted||picked?.s!==x.s||ctrl!==historyController)return
  if(!bars.length||Date.parse(end)-Date.parse(bars.at(-1).date)>14*86400000)throw Error('No nearby earlier sessions for '+x.s)
  if(historyPage)historyPage.raw=[...bars,...historyPage.raw]
  else older=[...bars,...older]
  historyStatus=source+' · Earlier sessions loaded'
  if(amount&&!intervalMinutes){anchor=cursor=null;pan+=Math.min(amount,bars.length+Math.max(0,+$('plot').dataset.start||0))}
 }catch(e){if(!ctrl.signal.aborted)historyStatus=e.message||'Older history unavailable'}
 finally{if(ctrl===historyController){historyBusy=false;historyController=null;draw()}}
}
function windowBars(x){
 const intr=intervalMinutes&&chartSeries(x,intervalMinutes)
 if(intervalMinutes&&!intr)return null
 const full=x.aFull||x.a
 const earlier=full.filter(b=>b.date<x.a[0].date)
 const raw=historyPage?normalizeBars(x.s,historyPage.raw):normalizeBars(x.s,[...older.filter(b=>b.date<full[0].date),...earlier,...x.a])
 const bars=intr?intr.bars:groupBars(raw)
 if(!bars.length)return null
 const span=zoom||(intr?visibleBars(x).a.length:range)
 const end=windowIndex(bars),start=Math.max(0,end-span)
 const a=bars.slice(start,end)
 const e=intr?intr.e:ema(bars.map(b=>b.c),20)
 const vw=intr?intr.vw:bars.map((b,i)=>{
  if(i<19)return null
  const w=bars.slice(i-19,i+1)
  return mean(w.map(t=>t.v*(t.avg||(t.h+t.l+t.c)/3)))/mean(w.map(t=>t.v))
 })
 return {a,e:e.slice(start,end),vw:vw.slice(start,end),start,bars,first:raw[0].date}
}
function detail(x){
 if(priceDrag&&picked?.s===x?.s)return
 if(x?.s!==picked?.s||x&&picked&&x.aFull!==picked.aFull&&x!==picked&&!breaking){recenter();older=[]}

 if(x?.s!==picked?.s)cursor=null
 picked=x
 const short=!!x&&shown.length<=Math.max(2,Math.min(6,Math.floor((innerHeight-425)/44)))
 $('grid').classList.toggle('short',short)
 $('grid').classList.toggle('big',expanded&&!!x)
 const mobile=innerWidth<=900
 $('leftChecks').innerHTML=x&&!x.short&&short&&!mobile&&!expanded?checks(x):''
 if(!x){$('detail').innerHTML='<p class="empty">'+(busy?'Reading daily candles…':'Select a matching stock to see its chart.')+'</p>';return}
 const minute=chartMinute(x)
 const last=minute||x
 const dailyTime=session?.name==='FYERS'&&typeof FocusQuotes!=='undefined'?FocusQuotes.stamp(x):x.time?clock(x.time)+' IST':x.checked?'Snapshot '+clock(x.checked):pretty(x.date)
 const priceTime=minute?intervalMinutes+'m · '+minuteStamp(minute):intervalMinutes?'Daily · '+dailyTime:dailyTime
 // Only compare a minute candle with a known previous close for that same session.
 const change=minute?(minute.date===x.date&&x.a.length>1?pct(100*(minute.c/x.a.at(-2).c-1)):''):Number.isFinite(x.change)?pct(x.change):''
 const adj=x.aFull?.find(b=>b.adjusted)?.adjusted?.filter(o=>o.day>=x.a[0].date).at(0)
 const note=adj?'<span class="tag" title="Earlier prices divided and volume multiplied by '+adj.f+'">Split adjusted · '+adj.f+'× '+shortDate(adj.day)+'</span>':''
 const n=breaking?look:20
 const d=breaking?calc(x):chartLevel(x,n)
 const legend=['EMA 20',intervalMinutes?'Session VWAP':'VWAP 20',(breaking?'Pivot ':n+'D high ')+(d.level?'₹'+fmt(d.level):'unavailable')].map((s,i)=>'<button class="'+(!overlays[i]?'off':'')+'" data-overlay="'+i+'" aria-pressed="'+overlays[i]+'"><i style="background:'+['#366be3','#df9317','#9271cb'][i]+'"></i>'+s+'</button>').join('')
 $('detail').innerHTML='<div class="detailTop"><div class="instrument"><h2>'+x.s+'</h2>'+star(x.s)+'<span class="price">₹'+fmt(last.c)+'</span>'+change+'</div>'+chartTabs(x)+'<div class="chartActions"><button id="axisSettings" title="Set low and high prices">₹ Range</button><button id="chartTools" aria-expanded="'+chartTools+'">'+(chartTools?'Hide tools':'Tools')+'</button><button class="expand" id="expand"  title="'+(expanded?'Restore split view':'Expand chart')+'">'+icon(expanded?'collapse':'expand')+'</button></div></div><div class="key">'+legend+(intervalMinutes?'':note)+'<button id="cycle">'+(intervalMinutes?'Daily':period==='Daily'?'Week':period==='Week'?'Month':'Daily')+'</button><button id="zones">'+(zones?'Hide SMC':'SMC')+'</button><button id="exitPlanner">Exit planner</button><button id="fundamentals">Fundamentals</button><small>Latest · '+priceTime+'</small></div><div id="chartNav" hidden><button id="earlier" aria-label="Previous candle" title="Previous candle">‹</button><select id="chartYear" aria-label="Chart year" title="Last trading session of year"></select><input type="date" id="chartDate" aria-label="Chart end date" title="Show bars through this date"><button id="later" aria-label="Next candle" title="Next candle">›</button><span id="chartDates"></span><button id="extend" title="Load earlier trading sessions">+ Older</button><button id="latest">Latest</button></div><small id="chartStatus" role="status" hidden></small><div id="ohlc"></div><div tabindex="0" id="plot" role="img" aria-label="'+x.s+' '+(intervalMinutes?intervalMinutes+' minute':'daily')+' chart. Use left and right arrows to inspect candles."></div>'+(x.short?'<p class="shortNote">Under 50 candles · Score unavailable</p>':breaking?breakdown(x):mobile?checks(x):short&&!expanded?metrics(x):signals(x))
 $('detail').classList.toggle('compactChart',!chartTools)
 $('chartTools').onclick=()=>{chartTools=!chartTools;detail(x)}
 $('axisSettings').onclick=priceDialog
 $('exitPlanner').onclick=()=>exitPlanner(x)
 $('fundamentals').onclick=()=>showFinancials(x.s)
 if(intervalMinutes)fetchMinutes(x)
 const plot=$('plot')
 observer.disconnect();observer.observe(plot)
 $('expand').onclick=()=>{expanded=!expanded;detail(x)}
 $('cycle').onclick=()=>{period=$('cycle').textContent;const page=historyPage;recenter();historyPage=page;if(intervalMinutes){intervalMinutes=0;range=dailyRange}detail(x)}
 $('zones').onclick=()=>{zones=!zones;detail(x)}
 $('latest').onclick=()=>{recenter();detail(x)}
 $('earlier').onclick=()=>moveChart(1)
 $('later').onclick=()=>moveChart(-1)
 $('extend').onclick=()=>{const v=windowBars(x);if(v)moreHistory(x,v.first,v.start+Math.min(30,v.a.length))}
 $('chartDate').onchange=e=>{
  const input=e.target,d=input.value
  input.blur()
  if(!d||!input.validity.valid){draw();return}
  jumpDate(x,d)
 }
 $('chartYear').onchange=e=>{
  const year=e.target.value,last=x.a.at(-1).date
  e.target.blur()
  jumpDate(x,year===last.slice(0,4)?last:year+'-12-31')
 }
 let drag=null
 const axis=e=>e.clientX-plot.getBoundingClientRect().left>=+plot.dataset.axis
 plot.ondblclick=e=>{if(axis(e)){priceBand=null;draw()}}
 plot.onpointerdown=e=>{
  if(axis(e)){
   const high=+plot.dataset.hi,low=+plot.dataset.lo
   priceDrag={start:e.clientY,mid:(high+low)/2,span:high-low};plot.setPointerCapture(e.pointerId);return
  }
  drag=[e.clientX,pan,+plot.dataset.dx];plot.setPointerCapture(e.pointerId)}
 plot.onlostpointercapture=()=>{drag=null;priceDrag=null}
 plot.onpointermove=e=>{
  plot.style.cursor=priceDrag||axis(e)?'ns-resize':'grab'
  if(priceDrag){
   const {start,mid,span}=priceDrag
   const half=Math.max(.001,span*Math.exp((e.clientY-start)/155)/2)
   priceBand={low:Math.max(0,mid-half),high:mid+half};cursor=null;draw();return
  }
  if(!drag){if(e.pointerType!=='touch')inspect(e.clientX);return}
  const dx=drag[2]
  if(!dx)return
  anchor=null;pan=drag[1]+Math.round((e.clientX-drag[0])/dx);cursor=null;draw()
  if(!intervalMinutes&&+plot.dataset.start<3&&e.clientX>drag[0])moreHistory(x,plot.dataset.first)
 }
 plot.onwheel=e=>{
  if(!plot.dataset.bars)return
  e.preventDefault()
  const old=+plot.dataset.bars
  zoom=Math.max(3,Math.min(500,Math.round(old*(e.deltaY>0?1.25:.8))))
  anchor=null;pan+=Math.round((old-zoom)*(1-e.offsetX/plot.clientWidth));cursor=null;draw()
 }
 plot.ondblclick=()=>{recenter();draw()}
 plot.onclick=e=>inspect(e.clientX)
 plot.onpointerleave=()=>{cursor=null;draw()}
 plot.onkeydown=e=>{
  if(!['ArrowLeft','ArrowRight','PageUp','PageDown','End'].includes(e.key))return
  e.preventDefault()
  if(e.key==='End'){recenter();draw();return}
  if(e.key.startsWith('Page')){moveChart((e.key==='PageUp'?1:-1)*(+plot.dataset.bars||1));return}
  const last=(+plot.dataset.bars||1)-1,step=e.key==='ArrowLeft'?-1:1
  const dest=(cursor??last)+step
  if(dest<0||dest>last){moveChart(-step);cursor=dest<0?0:Math.max(0,+plot.dataset.bars-1)}
  else cursor=dest
  draw()
 }
 draw()
}
function chartLevel(x,n){
 if(x.a.length<=n)return {level:null}
 const minute=chartMinute(x)
 if(!minute||minute.date===x.date)return levelInfo(x.a,n)
 const prev=x.a.filter(bar=>bar.date<minute.date)
 return prev.length>=n?levelInfo([...prev,minute],n):{level:null}
}
function inspect(left){
 const v=$('plot'),rect=v.getBoundingClientRect()
 if(!v.dataset.bars)return
 const i=Math.min(+v.dataset.bars-1,Math.max(0,Math.floor((left-rect.left)/Number(v.dataset.dx))))
 if(i!==cursor){cursor=i;draw()}
}
const observer=new ResizeObserver(()=>draw())
function draw(){
 const box=$('plot'),x=picked
 if(!box||!x||!box.clientWidth)return
 const view=windowBars(x)
 if(!view){$('chartNav').hidden=true;minuteMessage(box,x);return}
 navigation(view)
 const w=box.clientWidth,h=box.clientHeight,a=view.a,n=a.length
 const historical=pan>0||!!historyPage
 const daily=!intervalMinutes&&period==='Daily'
 const retestFilter=!breaking&&$('filter').selectedIndex===6
 const vwapFilterMode=!breaking&&[7,8].includes($('filter').selectedIndex)
 const customFilter=!breaking&&[9,10].includes($('filter').selectedIndex)
 const markerRule=customFilter?{...vwapPreset,rule:$('filter').selectedIndex===9?'seri':'growthVcp'}:vwapFilterMode?vwapPreset:retestFilter?retestPreset:active
 const vwapMode=markerRule?.rule==='vwap'&&daily&&(vwapFilterMode||breaking)
 const pendingBase=vwapFilterMode&&$('filter').selectedIndex===8
 const retestLevel=markerRule?.rule==='retest'&&daily&&(breaking||retestFilter)
 const asOf=view.start+n-1
 const vwEnd=asOf-(pendingBase?0:1)
 const setup=vwapMode?Lab.vwapBase(view.bars,vwEnd):null
 const fired=setup&&!pendingBase&&Lab.signal(Lab.features(x.s,view.bars,asOf,contextData),markerRule)
 const info=retestLevel?Lab.features(x.s,view.bars,asOf,contextData)?.retestInfo:null
 // Never use today's pivot or current trade plan on a historical window.
 const seriMode=markerRule?.rule==='seri'&&daily&&(breaking||customFilter)
 const ser=seriMode?Lab.features(x.s,view.bars,asOf,contextData):null
 const level=seriMode?ser?.seri:vwapMode?setup?.level:retestLevel?info?.level:historical?(daily&&asOf>=20?levelInfo(view.bars.slice(asOf-20,asOf+1),20).level:null):breaking?calc(x).level:chartLevel(x,20).level
 const legend=$('detail').querySelector('[data-overlay="2"]')
 const vwLegend=$('detail').querySelector('[data-overlay="1"]')
 if(vwLegend)vwLegend.lastChild.textContent=setup?'Rally VWAP':intervalMinutes?'Session VWAP':'VWAP 20'
 if(legend)legend.lastChild.textContent=(seriMode?'6W resistance ':vwapMode?'Base high ':retestLevel?'Trigger ':breaking&&!historical?'Pivot ':'20D high ')+(level?'₹'+fmt(level):'—')
 box.dataset.start=view.start;box.dataset.first=view.first
 const plan=breaking&&!historical&&daily?calc(x):seriMode?Lab.signal(ser,markerRule):null
 const latest=a.at(-1),close=latest.c
 box.dataset.bars=n
 const vwSeries=setup?a.map((_,i)=>setup.line[view.start+i-vwEnd+14]??null):view.vw
 const series=[view.e,vwSeries],lineValues=series.flatMap((s,i)=>overlays[i]?s.filter(Boolean):[])
 if(plan)lineValues.push(plan.sl,plan.target,plan.entry)
 // Keep distant daily pivots from compressing an intraday chart.
 const highs=Math.max(...a.map(b=>b.h)),lows=Math.min(...a.map(b=>b.l))
 const gap=Math.max(highs-lows,highs*.002)
 const nearby=[...lineValues,...(overlays[2]&&level?[level]:[])].filter(v=>!intervalMinutes||v>=lows-gap*.15&&v<=highs+gap*.15)
 const hi=priceBand?.high??Math.max(highs,...nearby)+gap*.04
 const lo=priceBand?.low??Math.max(0,Math.min(lows,...nearby)-gap*.04)
 box.dataset.hi=hi.toFixed(4);box.dataset.lo=lo.toFixed(4)
 $('axisSettings').textContent=priceBand?'₹ Manual':'₹ Range'
 const top=12,bottom=Math.floor(h*.82)-10,base=h-26
 const pad=Math.max(hi-lo,.000001),y=v=>top+(bottom-top)*(hi-v)/pad
 const width=w-Math.max(61,fmt(hi).length*7+16),dx=width/n,maxV=Math.max(1,...a.map(b=>b.v)),z=i=>dx*(i+.5)
 box.dataset.dx=dx;box.dataset.axis=width
 let svg='<svg viewBox="0 0 '+w+' '+h+'" font-size="12" fill="#63758c" aria-hidden="true">'
 const line=(x1,y1,x2,y2,color,extra='')=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+'" stroke="'+color+'" '+extra+'/>'
 const text=(x,y,v,more='')=>'<text x="'+x+'" y="'+y+'" '+more+'>'+v+'</text>'
 const rect=(x,y,w,h,c,opt='')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'" '+opt+'/>'
 const ticks=Math.max(2,Math.floor((bottom-top)/55))
 for(let i=0;i<=ticks;i++){
  const val=hi-pad*i/ticks,yy=y(val)
  svg+=line(0,yy,width,yy,'#e7edf4')
  if(Math.abs(yy-y(close))>18)svg+=text(width+8,yy+4,val.toFixed(hi>1000?0:hi>100?1:2))
 }
 const skip=Math.max(1,Math.ceil(n/Math.max(3,width/87)))
 let lastLabel=-Infinity
 const multi=intervalMinutes&&a[0].date!==latest.date
 for(let i=0;i<n;i++){
  if(multi?(i&&a[i-1].date===a[i].date):i%skip!==0)continue
  const px=multi?i*dx:z(i)
  svg+=line(px,4,px,base,multi?'#d1dae5':'#f0f3f8')
  const labelX=Math.min(width-20,Math.max(20,px))
  if(labelX-lastLabel<45)continue
  svg+=text(labelX,base+19,intervalMinutes&&!multi?clock(a[i].time).slice(0,5):shortDate(a[i].date),'text-anchor="middle"')
  lastLabel=labelX
 }
 if(setup&&overlays[2]){
  const start=Math.max(0,vwEnd-4-view.start)*dx,end=(vwEnd+1-view.start)*dx
  if(end>start){
   const upper=Math.max(top,y(setup.level)),lower=Math.min(bottom,y(setup.floor))
   if(lower>upper)svg+=rect(start,upper,end-start,lower-upper,'#7455df','opacity=".12"')
   svg+=rect(start,bottom+8,end-start,base-bottom-8,'#7455df','opacity=".07"')
  }
 }
 svg+=line(0,base,width,base,'#e2e8ef')
 svg+='<defs><clipPath id="priceClip"><rect width="'+w+'" height="'+(bottom+4)+'"/></clipPath></defs><g clip-path="url(#priceClip)">'
 let volumes=''
 a.forEach((b,i)=>{
  const c=b.o<=b.c?'#03977c':'#df5861',v=Math.max(1,b.v/maxV*(base-bottom-16))
  const bw=Math.max(.55,Math.min(34,dx*.64))
  svg+=line(z(i),y(b.h),z(i),y(b.l),c,'stroke-width="1.15"')+rect(z(i)-bw/2,y(Math.max(b.o,b.c)),bw,Math.max(1.5,Math.abs(y(b.o)-y(b.c))),c);volumes+=rect(z(i)-bw/2,base-v,bw,v,c,'opacity=".38"')
 })
 series.forEach((lineSeries,j)=>{
  if(!overlays[j])return
  const color=j?'#df9317':'#366be3'
  if(n===1&&lineSeries[0]){svg+=line(0,y(lineSeries[0]),width,y(lineSeries[0]),color);return}
  let points=''
  lineSeries.forEach((v,i)=>{
   if(!v)return
   const restart=!points||(j===1&&intervalMinutes&&a[i-1]?.date!==a[i].date)
   points+=(restart?'M':'L')+z(i)+' '+y(v)
  })
  if(points)svg+='<path d="'+points+'" stroke="'+color+'" fill="none" stroke-width="1.7" stroke-linejoin="round"/>'
 })
 if(overlays[2]&&level)svg+=line(0,y(level),width,y(level),'#9271cb','stroke-width="1.3" stroke-dasharray="6 4"')
 if(plan)for(const [v,col,key] of [[plan.target,'#07866e','T'],[plan.sl,'#cf4958','SL'],[plan.entry,'#3458de','Ref']]){
  svg+=line(0,y(v),width,y(v),col,'stroke-dasharray="4 4"')+text(4,y(v)-3,key+' '+fmt(v),'fill="'+col+'"')
 }
 if(!intervalMinutes&&period==='Daily'&&(zones||markerRule)){
  const f=Lab.features(x.s,view.bars,view.start+n-1,contextData)
  if(zones&&f)for(const [k,col] of [['demand','#008a70'],['supply','#db5249'],['gap','#7751b5'],['block','#2673cc']]){
   const t=f[k];if(!t||t.h<lo||t.l>hi)continue
   const start=Math.max(0,a.findIndex(b=>b.date>=t.date))*dx
   svg+=rect(start,y(Math.min(t.h,hi)),width-start,y(Math.max(t.l,lo))-y(Math.min(t.h,hi)),col,'opacity=".12"')+text(start+3,y(Math.min(t.h,hi))+11,k,'fill="'+col+'"')
  }
  a.forEach((b,i)=>{
   const t=Lab.features(x.s,view.bars,view.start+i,contextData)
   if(!t)return
   if(Lab.signal(t,markerRule))svg+=text(z(i),y(b.l)+13,'▲','fill="#008a70" text-anchor="middle"')
   if(zones&&b.c>t.minor&&dx>12)svg+=text(z(i),y(b.h)-4,t.shift?'CHoCH':b.c>t.pivot?'BOS':'','font-size="9" text-anchor="middle"')
  })
 }
 let c=close>=(view.bars[asOf-1]?.c??latest.o)?'#07866e':'#cf4958'
 svg+=line(0,y(close),width,y(close),c,'stroke-dasharray="2 3"')+rect(width,y(close)-10,w-width,20,c,'rx="3"')+text(width+(w-width)/2,y(close)+4,fmt(close),'fill="white" text-anchor="middle"')
 const index=Math.max(0,Math.min(n-1,cursor??n-1)),b=a[index]
 if(cursor!==null){
  svg+=line(z(index),2,z(index),base,'#596b83','stroke-dasharray="3 3"')+line(0,y(b.c),width,y(b.c),'#94a4ba','stroke-dasharray="3 3"')+'<circle cx="'+z(index)+'" cy="'+y(b.c)+'" r="4" fill="#235eb1" stroke="white"/>'
 }
 box.innerHTML=svg+'</g>'+volumes+'</svg>'
 const stamp=(intervalMinutes?'':period+' · ')+(intervalMinutes?shortDate(b.date):pretty(b.date))+(intervalMinutes?' '+clock(b.time).slice(0,5)+' IST':'')
 $('ohlc').innerHTML='<span>'+stamp+'</span>'+['O','H','L','C','Vol'].map((k,i)=>'<span>'+k+' <b>'+[fmt(b.o),fmt(b.h),fmt(b.l),fmt(b.c),volumeLabel(b.v)][i]+'</b></span>').join('')
 if(b.provisional){
  const info=document.createElement('small')
  info.textContent='Forming · partial';info.title='Observed ticks only · '+clock(b.last)+' IST'
  $('ohlc').append(info)
 }
 if(setup){
  const note=document.createElement('small')
  note.textContent=(pendingBase?'Consolidating':fired?(x.time&&!historical?'Provisional breakout':'Breakout'):'Base only')+' · Rally +'+fmt(setup.gain)+'% · Range '+fmt(setup.range)+'% · Volume −'+fmt(100-setup.dry)+'% · '+(setup.approx?'Est. ':'')+'VWAP ₹'+fmt(setup.anchored)
  note.title='Rally starts '+pretty(setup.rallyStart)+'. Consolidation runs from '+pretty(setup.baseStart)+' to '+pretty(setup.baseEnd)+'. Volume compares five base bars with ten rally bars. VWAP ends before the breakout.'
  $('ohlc').append(note)
 }
 if(seriMode&&ser){
  const note=document.createElement('small'),avg=Lab.studyMean(ser.date)
  note.textContent='Seri model · '+(ser.seri?'Resistance ₹'+fmt(ser.seri):'No confirmed level')+(avg?' · Est. from '+avg.n+' earlier studies at close · SL ₹'+fmt(ser.c*(1-avg.sl/100))+' · T1 ₹'+fmt(ser.c*(1+avg.target/100)):' · Fewer than 3 earlier studies')
  $('ohlc').append(note)
 }
 if(info&&Lab.signal(Lab.features(x.s,view.bars,asOf,contextData),markerRule)){
  const note=document.createElement('small')
  note.textContent='Break '+shortDate(info.breakDate)+' · Retest '+shortDate(info.touchDate)+' · Support ₹'+fmt(info.base)
  $('ohlc').append(note)
 }
 if(intervalMinutes){
  const state=intradayCache.get(minuteKey(x.s,intervalMinutes))
  const note=document.createElement('small')
  note.className='chartStatus'
  note.textContent=(state?.message||intervalMinutes+'m close · '+minuteStamp(latest))+'  |  Daily signals · '+shortDate(x.date)+' · ₹'+fmt(x.c)
  if(latest.date!==x.date)note.classList.add('differentDate')
  if(state?.message)box.prepend(note)
  else $('ohlc').title=note.textContent
 }
}
const sep=$('split')
function splitWidth(p){
 if(p==null)$('grid').style.removeProperty('--size')
 else $('grid').style.setProperty('--size',Math.max(35,Math.min(64,p))+'%')
}
sep.onpointerdown=e=>{sep.setPointerCapture(e.pointerId);document.body.style.userSelect='none'}
sep.onpointermove=e=>{if(sep.hasPointerCapture(e.pointerId))splitWidth(e.clientX/innerWidth*100)}
sep.onlostpointercapture=()=>document.body.style.userSelect=''
sep.ondblclick=()=>splitWidth(null)
sep.onkeydown=e=>{if(e.key.startsWith('Arrow'))splitWidth(sep.offsetLeft/innerWidth*100+(e.key==='ArrowLeft'?-2:2))}
document.addEventListener('click',e=>{
 const btn=e.target.closest('[data-overlay]')
 if(btn&&picked){const i=+btn.dataset.overlay;overlays[i]=!overlays[i];detail(picked)}
})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&expanded&&!$('modal').open){expanded=false;detail(picked)}})
matchMedia('(max-width:900px)').addEventListener('change',()=>{if(!testing)detail(picked)})

document.addEventListener('click',e=>{if(e.target.closest('[data-days],[data-minutes]')){recenter();period='Daily'}},true)
