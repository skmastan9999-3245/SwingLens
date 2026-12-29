'use strict'
// Independent trades across securities. A portfolio cap must never suppress another symbol.
// Re-evaluate one immutable fill without a profit cap. Stops take priority
// when an intraday high and low cannot be ordered from a daily bar.
function measurePath(t,bars,cfg,mode='off',book){
 const risk=t.entry-t.sl,fee=cfg.cost/200
 const trace=[]
 let stop=t.sl,peak=0,reason='End',price=0,end=''
 for(const b of bars){
  end=b.date
  if(mode==='adaptive')trace.push([end,b.c,stop])
  if(b.o<=stop){reason='Stop';price=b.o;break}
  peak=Math.max(peak,(b.o-t.entry)/risk)
  if(b.l<=stop){reason='Stop';price=stop;break}
  peak=Math.max(peak,(b.h-t.entry)/risk)
  price=b.c
  stop=Lab.nextStop(t,peak,mode,stop,book?.get(b.date)?.[0].f)
 }
 return {peak,stop,reason,end,price,trace:mode==='adaptive'?trace:undefined,net:100*(price*(1-cfg.slip/10000)*(1-fee)/(t.entry*(1+fee))-1)}
}
const trails={off:'Original SL',be:'Break even after 1R',step:'Lock 1R at 2R, then step',two:'Trail 2R behind after 2R',adaptive:'ATR + 3-bar low'}
const holdOptions=[5,9,21,'1m','2m','3m']
function holdConfig(key,custom){
 const months=String(key).endsWith('m')?Number(String(key).slice(0,-1)):0
 return {months,days:months?null:Number(key==='custom'||!key?custom:key)}
}
function holdLabel(c){
 return c.months?c.months+(c.months===1?' month':' months'):c.days+(c.days===1?' session':' sessions')
}
function accumulateHold(row,trades){
 for(const t of trades){
  row.n++;row.net+=t.net
  if(t.net>0)row.wins++
  row[exitLabel(t.reason)]++
 }
}
function vwapComparisons(){
 return [5,9,21].flatMap(days=>[3,4].map(rr=>({days,rr,n:0,wins:0,net:0,Target:0,SL:0,'Time exit':0,'Period end':0})))
}
// Re-run the position book for each target and holding period. A faster exit
// can release a symbol for another entry. Counting peaks would miss that.
function compareVWAP(rows,ds,dates,cfg,primary){
 for(const row of rows){
  const same=row.rr===cfg.rr&&!cfg.months&&row.days===cfg.days
  const trades=same?primary:Lab.simulate(ds,dates,{...cfg,rr:row.rr,months:0,days:row.days}).trades
  accumulateHold(row,trades)
 }
}
function enrichTrades(a,trades,cfg,book){
 const index=new Map(a.map((b,i)=>[b.date,i]))
 for(const t of trades){
  const start=index.get(t.start)
  let end=start+cfg.days
  if(cfg.months){
   const due=Lab.monthEndDate(t.start,cfg.months)
   end=start
   while(end<a.length&&a[end].date<due)end++
   end++
  }
  const bars=a.slice(start,end)
  t.paths=Object.keys(trails).map(mode=>measurePath(t,bars,cfg,mode,book))
  t.maxR=t.paths[0].peak
 }
 return trades
}
function reachSummary(trades){
 const unique=a=>new Set(a.map(t=>t.s)).size
 const stops=trades.filter(t=>/stop/i.test(t.reason))
 const levels=Array.from({length:10},(_,k)=>{
  const hit=trades.filter(t=>t.maxR+1e-9>=k+1)
  return {r:k+1,n:hit.length,stocks:unique(hit),next:hit.filter(t=>t.maxR+1e-9>=k+2).length}
 })
 return {stocks:unique(trades),stops:stops.length,stoppedStocks:unique(stops),raised:stops.filter(t=>t.liveSL>t.sl).length,levels}
}
function yearTrades(symbols,start,cfg,ctx,shared){
 const trades=[],bySymbol=[],available={count:0,inputs:0}
 for(const {s,a} of symbols){
  if(a.length<51||a.at(-1).date<start)continue
  available.count++
  const ds=shared||Lab.dataset([{s,a}],ctx)
  const dates=ds.dates.filter(d=>d>=start)
  if(dates.length<2)continue
  if(!dates.some(d=>{
   const f=ds.book.get(d)[0].f
   return cfg.rule==='rs'?f.rs!=null:cfg.rule==='growth'?!!f.q:cfg.rule==='growthVcp'?!!f.review:true
  }))continue
  available.inputs++
  const result=Lab.simulate(ds,dates,cfg)
  trades.push(...enrichTrades(a,result.trades,cfg,ds.book))
  bySymbol.push({s,count:result.trades.length})
 }
 return {trades,bySymbol,available}
}
function yearStats(a){
 const n=a.length,w=a.filter(t=>t.net>0),loss=a.filter(t=>t.net<0)
 const target=a.filter(t=>/target/i.test(t.reason)).length
 const avg=list=>list.length?list.reduce((s,t)=>s+t.net,0)/list.length:null
 return {n,w:w.length,target,win:n?100*w.length/n:null,avg:avg(a),payoff:w.length&&loss.length?avg(w)/-avg(loss):null}
}
if(typeof module!=='undefined')module.exports={yearTrades,yearStats}
if(typeof document!=='undefined')(()=>{
// Two non-overlapping historical windows. Ranking sees only the first window.
const SwingComparison=(()=>{
 const rules=Object.keys(Lab.rules).filter(k=>!['growth','growthVcp','rs'].includes(k))
 const levels=[[2,5],[3,5],[3,9],[5,15],[5,10]]
 const settings=rules.flatMap(rule=>[false,true].flatMap(filter=>levels.map(([sl,tp])=>({rule,filter,sl,tp}))))
 const stopSlip=.9995,buySlip=1.0005
 function record(r,a,i){
  if(i<r.next)return
  const entry=a[i].o*buySlip,stop=entry*(1-r.sl/100),target=entry*(1+r.tp/100)
  const last=Math.min(i+20,a.length-1)
  let price,hit='other',end=last,peak=entry
  for(let j=i;j<=last;j++){
   const b=a[j]
   if(b.o<=stop||b.l<=stop&&b.o<target)break
   peak=Math.max(peak,b.h)
  }
  for(let j=i;j<=last;j++){
   const b=a[j]
   price=b.c;end=j
   if(b.o<=stop){price=b.o;hit='stop';break}
   if(b.o>=target){price=b.o;hit='target';break}
   if(b.l<=stop){price=stop;hit='stop';break}
   if(b.h>=target){price=target;hit='target';break}
  }
  r.next=end+1
  const net=100*(price*stopSlip*.999/(entry*1.001)-1)
  if(!r.used)r.stocks++
  r.used=true;r.n++;r.sum+=net;r.wins+=+(net>0);r[hit]++
  for(const pct of [5,10,15,20])if(peak>=entry*(1+pct/100)){r[pct]++;if(!r.seen.has(pct)){r.unique[pct]++;r.seen.add(pct)}}
 }
 async function sample(days,begin,signal,progress){
  const map=await readSessions(days,signal,n=>progress('Loading NSE · '+days.at(-1).slice(0,4)+' · '+n+' / '+days.length,n,days.length),[],true)
  const bars=s=>normalizeBars(s,[...map.get(s).values()].sort((a,b)=>a.date.localeCompare(b.date)))
  if(!map.has('NIFTYBEES'))throw Error('NIFTYBEES is missing from the archive.')
  const etf=bars('NIFTYBEES'),index=new Map(etf.map(x=>[x.date,x.c])),ctx={index,reports:new Map()}
  const up=new Set(etf.filter((b,i)=>i>=49&&b.c>etf.slice(i-49,i+1).reduce((t,v)=>t+v.c,0)/50).map(b=>b.date))
  const rows=settings.map(x=>({...x,n:0,sum:0,wins:0,target:0,stop:0,other:0,stocks:0,5:0,10:0,15:0,20:0,unique:{5:0,10:0,15:0,20:0}}))
  let tested=0,j=0
  for(const s of map.keys()){
   if(++j%40===0){progress('Comparing '+begin.slice(0,4)+' · '+j+' / '+map.size,j,map.size);await pause(0)}
   signal.throwIfAborted()
   if(s==='NIFTYBEES')continue
   const a=bars(s)
   if(a.length<51||a.at(-2).date<begin)continue
   tested++
   for(const r of rows){r.next=0;r.used=false;r.seen=new Set()}
   for(let i=49;i<a.length-1;i++){
    if(a[i].date<begin)continue
    const f=Lab.features(s,a,i,ctx)
    if(!f||f.v<1.5)continue
    const confirmed=up.has(f.date)&&f.rs>0
    for(let k=0;k<rules.length;k++){
     if(!Lab.signal(f,{rule:rules[k],volume:1.5,stop:'fixed',size:5,rr:2}))continue
     const offset=k*levels.length*2
     for(let m=offset;m<offset+levels.length*(confirmed?2:1);m++)record(rows[m],a,i+1)
    }
   }
  }
  for(const r of rows){r.avg=r.n?r.sum/r.n:null;r.win=r.n?100*r.wins/r.n:null}
  return {rows,tested,begin,end:days.at(-1)}
 }
 const enough=r=>r.n>=100&&r.stocks>=50
 const pct=n=>n==null?'—':n.toFixed(2)+'%'
 async function run(signal,progress,out,table){
  const dates=[...new Set(JSON.parse(await archiveFile('index.json',signal,true)).dates.filter(d=>d<='2026-12-28'))].sort()
  const sampleYear=async start=>{
   const i=dates.findIndex(d=>d>=start)
   if(i<49)throw Error('Missing warm-up history for '+start)
   return sample(dates.slice(i-50<0?0:i-50).filter(d=>d.slice(0,4)<=start.slice(0,4)),dates[i],signal,progress)
  }
  const train=await sampleYear('2025-03-03')
  const order=train.rows.map((r,i)=>i).sort((a,b)=>+enough(train.rows[b])-+enough(train.rows[a])||(train.rows[b].avg??-Infinity)-(train.rows[a].avg??-Infinity))
  const best=order[0]
  const valid=await sampleYear('2026-01-01')
  const data=order.map(i=>{
   const a=train.rows[i],b=valid.rows[i]
   return [Lab.rules[a.rule],a.filter?'Trend + RS':'Base',a.sl+'%',a.tp+'%',a.stocks,a.n,pct(a.avg),b.stocks,b.n,pct(b.win),pct(b.avg),b.target,b.stop,b.other,...[5,10,15,20].map(p=>b.unique[p]+' / '+b[p])]
  })
  const heads=['Setup','Filter','SL','Target','25 stocks','25 trades','25 net','26 stocks','26 trades','26 win','26 net','Target hits','Stops','Other','5%','10%','15%','20%']
  const y=valid.rows[best],x=train.rows[best]
  const count=train.rows.filter((a,i)=>enough(a)&&enough(valid.rows[i])&&a.avg>=5&&valid.rows[i].avg>=5).length
  const range=t=>t.begin+' – '+t.end+' · '+t.tested+' symbols'
  out.innerHTML='<section><div class="row"><h2>5% mean net return study</h2><button id="gridExport">Export comparison</button></div><p>'+range(train)+' | '+range(valid)+'</p><h3>'+count+' of '+data.length+' reached 5% in both periods with ≥100 trades and ≥50 stocks each</h3><p>2025 leader · '+data[0].slice(0,4).join(' · ')+' · '+pct(x.avg)+' → '+pct(y.avg)+' in 2026</p><p>Ranked on 2025 results, eligible samples first. 2026 high-water columns show distinct symbols / trades reaching each gain before SL or 21 sessions, ignoring the profit cap. They are not realized returns.</p>'+table(heads,data)+'<p>Fixed study dates and settings, independent of controls above. NSE EQ archive · NIFTYBEES excluded. Volume ≥1.5×. Filter requires ETF above its 50-session average and positive relative strength over 20 sessions. Daily signal, next open entry, one position per stock, 21 sessions maximum, initial SL first on ambiguous bars, 0.20% round trip plus 5 bps per side. Other exits include period end. Periods reset independently. Signals overlap. Prior analysis, missing bars and corporate actions may bias results.</p></section>'
  $('gridExport').onclick=()=>download('SwingLens-Comparison.csv',[heads,...data].map(r=>r.join(',')).join('\n'))
 }
 return {run}
})()
;

 const val=k=>$(k).value,num=k=>+val(k),out=$('yearOutput')
 const rule=$('quickRule'),feed=$('quickFeed'),run=$('runYear'),check=$('findNow'),cancel=$('cancelYear')
 const esc=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 const preset=()=>val('periodYear')==='5'?String(+today().slice(0,4)-5)+today().slice(4):today().slice(0,4)+'-01-01'
 const year=()=>val('periodYear')==='custom'?val('fromYear'):preset()
 const through=()=>val('periodYear')==='custom'?val('toYear'):today()
 function setDates(){
  if(val('periodYear')!=='custom'){$('fromYear').value=preset();$('toYear').value=today()}
  $('fromYear').max=$('toYear').max=today()
 }
 setDates()
 const tick=()=>new Promise(r=>setTimeout(r,0))
 const table=(labels,data)=>'<div class="scroll"><table><thead><tr>'+labels.map(l=>'<th>'+l+'</th>').join('')+'</tr></thead><tbody>'+data.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
 for(const [k,v] of Object.entries(Lab.rules))rule.add(new Option(v,k))
 if(active){rule.value=active.rule;if([...$('quickRR').options].some(o=>+o.value===active.rr))$('quickRR').value=active.rr}
 const settings=['rv','stopKind','distance','days','cost','slip']
 for(const id of settings){
  const label=$(id).parentElement.cloneNode(true)
  label.querySelector('input,select').id='y'+id
  $('quickSettings').append(label)
 }
 let current=null,cache=null,legacyBefore='',olderDates=null
 async function previousDates(signal){
  if(olderDates)return olderDates
  const r=await fetch('https://api.github.com/repos/tilak999/NSE-Data-bank/git/trees/main?recursive=1',{credentials:'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])})
  if(!r.ok)throw Error('Older archive unavailable. Use Load data → CSV for longer history.')
  const tree=(await r.json()).tree
  const found=[]
  for(const file of tree){
   const m=file.path.match(/^data\/sec_bhavdata_full_(\d{2})(\d{2})(\d{4})\.csv$/)
   if(m&&file.size>40000)found.push(m[3]+'-'+m[2]+'-'+m[1])
  }
  if(!found.length)throw Error('Missing archive dates')
  return olderDates=found
 }
 function selectedHold(){return holdConfig(val('quickHold'),num('ydays'))}
 function restoreHold(c){
  $('quickHold').value=c.months?c.months+'m':holdOptions.includes(+c.days)?String(c.days):'custom'
  $('ydays').value=c.days||5
 }
 function note(){
  if(typeof Portfolio!=='undefined')Portfolio.note()
  const fixed=val('ystopKind')==='fixed',sl=num('ydistance')
  for(const opt of $('quickRR').options||[]){
   const rate=Number((sl*(+opt.value)).toFixed(2))
   opt.textContent='1 : '+opt.value+(fixed&&sl>0?' · '+sl+'% SL / '+rate+'% target':fixed?' · Set SL %':' · variable SL')
  }
  $('ydays').parentElement.hidden=val('quickHold')!=='custom'
  $('yearLabel').textContent=(year()?pretty(year()):'Start')+' – '+(through()?pretty(through()):'End')
  const field=$('ydistance').parentElement
  if(field?.firstChild){
   field.firstChild.textContent=val('ystopKind')==='fixed'?'Initial SL (%)':'ATR multiple'
   field.hidden=val('ystopKind')==='swing'
  }
  $('yearBadge').textContent=val('periodYear')==='5'?'Last 5 years':val('periodYear')==='custom'?'Custom dates':'Year to date'
  const isVWAP=rule.value==='vwap'
  $('retestGuide').hidden=!isVWAP&&rule.value!=='retest'
  $('retestGuide').textContent=(isVWAP?Lab.vwapGuide:Lab.retestGuide)+' Minimum volume '+num('yrv')+'× the prior 20-session average. '+(isVWAP?'Backtest compares 1:3 and 1:4 over 5, 9 and 21 sessions.':'Backtest includes a comparison with Momentum breakout.')
  const risk=val('ystopKind')==='fixed'?'1R = '+fmt(num('ydistance'))+'% of entry. Target +'+fmt(num('ydistance')*num('quickRR'))+'% before costs. ':'1R = entry minus the initial stop. Risk % varies by trade. '
  $('quickNote').textContent=risk+(val('periodYear')==='5'?'Large download · annual resets · coverage depends on archive availability. ':'')+(feed.value==='csv'?'Uses current CSV only. Load data → Import historical CSV.':feed.value==='hybrid'?'NSE universe plus FYERS daily history for connected stocks. Live scans use FYERS during market hours.':'EkDost NSE archive · latest published close, possibly delayed.')+' '+(val('ystopKind')==='fixed'?'Fixed stop':val('ystopKind')==='swing'?'SL at five-bar low':num('ydistance')+' ATR stop · Risk varies by stock')+' · '+holdLabel(selectedHold())+' max · '+num('ycost')+'% costs · '+num('yslip')+' bps slippage per side.'+(rule.value==='growth'?' Import dated filings in Advanced research.':rule.value==='rs'?' Requires Nifty 50 closes from FYERS or CSV.':'')
 }
 function lock(b){run.disabled=$('smallRun').disabled=$('stageRun').disabled=$('gridRun').disabled=$('patternRun').disabled=$('compareHold').disabled=check.disabled=$('allYear').disabled=b;cancel.hidden=!b}
 function end(){current?.abort();current=null;lock(false)}
 cancel.onclick=()=>{end();out.textContent='Cancelled.'}
 for(const el of [rule,feed,$('quickHold'),$('periodYear'),$('fromYear'),$('toYear'),$('trailYear'),$('quickRR'),...['quickSettings','bookCapital','bookSlots','bookRisk'].map(id=>$(id))])el.addEventListener('input',e=>{
  if(el===$('periodYear'))setDates()
  if(el===$('quickHold')&&val('quickHold')==='custom')$('paramsYear').open=true
  if(el===$('fromYear')||el===$('toYear'))$('periodYear').value='custom'
  e.stopPropagation();end();out.replaceChildren();note()
 })
 note()
 function config(){
  for(const key of settings.filter(k=>k!=='days'||val('quickHold')==='custom'))if(!val('y'+key)||!$('y'+key).checkValidity())throw Error('Check the values in Trade settings.')
  return {rule:rule.value,trail:val('trailYear')||'off',volume:num('yrv'),stop:val('ystopKind'),size:num('ydistance'),rr:num('quickRR'),...selectedHold(),cost:num('ycost'),slip:num('yslip'),capital:10000000,risk:10,slots:1}
 }
 // A small labeled fallback lets the sector view work when the constituent file is offline.
 async function sectors(){
  try{
   const m=new Map(Object.entries(await (await fetch('/api/sectors',{signal:AbortSignal.timeout(9000)})).json()))
   if(m.size>=100)return {m,source:'Nifty 500 industry classifications, current membership'}
  }catch{}
  const m=new Map()
  for(const [name,tickers] of Object.entries({
   Banks:'HDFCBANK ICICIBANK KOTAKBANK SBIN AXISBANK INDUSINDBK BANKBARODA PNB CANBK FEDERALBNK IDFCFIRSTB BANDHANBNK YESBANK UNIONBANK BANKINDIA AUBANK',
   'IT services':'TCS INFY WIPRO TECHM HCLTECH LTIM MPHASIS COFORGE PERSISTENT OFSS LTM',
   Auto:'MARUTI M&M EICHERMOT HEROMOTOCO BAJAJ-AUTO TVSMOTOR ASHOKLEY TMPV TMCV',
   Pharma:'SUNPHARMA CIPLA DRREDDY DIVISLAB LUPIN AUROPHARMA ZYDUSLIFE TORNTPHARM BIOCON ALKEM GLENMARK',
   FMCG:'HINDUNILVR NESTLEIND ITC BRITANNIA DABUR MARICO COLPAL GODREJCP TATACONSUM VBL',
   Metals:'TATASTEEL JSWSTEEL HINDALCO VEDL SAIL NMDC NATIONALUM HINDZINC JINDALSTEL',
   Energy:'ONGC RELIANCE IOC BPCL HINDPETRO GAIL OIL PETRONET',
   Power:'NTPC POWERGRID TATAPOWER ADANIPOWER NHPC JSWENERGY SJVN',
   Realty:'DLF GODREJPROP OBEROIRLTY PRESTIGE PHOENIXLTD BRIGADE SOBHA',
   Cement:'ULTRACEMCO AMBUJACEM ACC SHREECEM DALBHARAT RAMCOCEM'
  }))for(const symbol of tickers.split(' '))m.set(symbol,name)
  return {m,source:'Selected sector examples · local symbol list'}
 }
 function progress(label,n,total){
  out.innerHTML='<section><p>'+esc(label)+'</p><progress '+(total?'value="'+n+'" max="'+total+'"':'')+'></progress></section>'
 }
 async function loadHistory(signal,scan,dates,live=false,begin=year()){
  const first=dates.findIndex(d=>d>=begin)
  if(!scan&&first<0)throw Error('No archive sessions for this year yet.')
  const days=dates.slice(scan?-60:Math.max(0,first-50))
  const last=days.at(-1)
  if(feed.value==='csv'){
   const data=rows.map(x=>({s:x.s,a:x.aFull.filter(b=>b.date>=days[0]&&b.date<=last)})).filter(x=>x.a.length)
   return {data,last,added:0,missed:0}
  }
  if(days.length<50)throw Error('Not enough history to warm up the strategy.')
  const key=days[0]+'-'+last+'-'+days.length
  if(!cache||cache.last!==last||cache.key!==key&&!scan){
   const map=await readSessions(days,signal,n=>progress(last.slice(0,4)+' · Loading NSE sessions · '+n+' / '+days.length,n,days.length),[],true,legacyBefore)
   signal.throwIfAborted()
   const data=new Map()
   for(const [s,m] of map){
    const a=normalizeBars(s,[...m.values()].sort((a,b)=>a.date.localeCompare(b.date)))
    data.set(s,a)
   }
   cache={key,last,data}
  }
  const stocks=new Map(cache.data)
  let added=0,missed=0
  if(feed.value==='hybrid'&&!live&&(scan||last.slice(0,4)===today().slice(0,4))){
   const b=session
   if(b?.name!=='FYERS'||b.ratePaused)throw Error('Connect FYERS and resume data access, or select NSE archive.')
   const ids=[...new Set(b.ids)]
   for(const [i,id] of ids.entries()){
    signal.throwIfAborted()
    if(session!==b)throw Error('FYERS session changed. Retry.')
    progress('Updating FYERS daily candles · '+(i+1)+' / '+ids.length,i+1,ids.length)
    try{
     const response=await api('FYERS',{action:'history',token:b.token,app:b.app,id},signal,t=>progress(t))
     if(!response.bars?.length){missed++;continue}
     const bars=response.bars.filter(x=>x.date>=days[0]&&x.date<=(scan?today():through()))
     if(!bars.length){missed++;continue}
     const prior=(stocks.get(id)||[]).filter(x=>x.date<bars[0].date)
     const merged=normalizeBars(id,[...prior,...bars])
     if(merged.at(-1).date<(stocks.get(id)?.at(-1)?.date||'')){missed++;continue}
     stocks.set(id,merged);added++
    }catch(e){
     signal.throwIfAborted()
     if(e.status===429||e.status===401)throw Error('FYERS quota or session unavailable. Retry using NSE archive.')
     missed++
    }
   }
  }
  signal.throwIfAborted()
  return {data:Array.from(stocks,([s,a])=>({s,a})),last,added,missed}
 }
 const memory=new Map()
 let dbPromise
 function storage(){
  if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
   const req=indexedDB.open('SwingLensResults',1)
   req.onupgradeneeded=()=>req.result.createObjectStore('latest',{keyPath:'id'})
   req.onsuccess=()=>resolve(req.result)
   req.onerror=()=>reject(req.error)
   req.onblocked=()=>reject(Error('Storage blocked'))
  })
  return dbPromise
 }
 async function records(){
  const db=await storage()
  return new Promise((resolve,reject)=>{
   const req=db.transaction('latest').objectStore('latest').getAll()
   req.onsuccess=()=>resolve(req.result)
   req.onerror=()=>reject(req.error)
  })
 }
 async function saveReports(list){
  for(const r of list)memory.set(r.id,r)
  try{
   const db=await storage()
   await new Promise((resolve,reject)=>{
    const tx=db.transaction('latest','readwrite')
    tx.oncomplete=resolve;tx.onabort=tx.onerror=reject
    for(const r of list)tx.objectStore('latest').put(r)
   })
   return true
  }catch{return false}
 }
 function showSaved(){
  const list=[...memory.values()].sort((a,b)=>b.time-a.time)
  $('savedRuns').innerHTML=list.length?table(['Strategy','Tested dates','Max hold','RR','Trail','Stocks','Entries','SL hits','Win rate','Net / trade','Report'],list.map(r=>{
   const st=yearStats(r.trades),x=reachSummary(r.trades)
   return [Lab.rules[r.id],r.history.first+' – '+r.history.latest,holdLabel(r.cfg),'1:'+r.cfg.rr,trails[r.cfg.trail],x.stocks,st.n,x.stops,st.n?fmt(st.win)+'%':'—',st.n?pct(st.avg):'—','<button data-saved="'+r.id+'">Open</button>']
  })):'<p>No saved reports yet.</p>'
  $('savedRuns').querySelectorAll?.('[data-saved]').forEach(button=>button.onclick=()=>{
   if(current)return
   const r=memory.get(button.dataset.saved),c=r.cfg
   rule.value=c.rule;feed.value=r.history.feed;$('periodYear').value='custom'
   $('fromYear').value=r.history.start;$('toYear').value=r.history.until
   $('quickRR').value=String(c.rr);$('trailYear').value=c.trail
   for(const [id,k] of Object.entries({rv:'volume',stopKind:'stop',distance:'size',days:'days',cost:'cost',slip:'slip'}))$('y'+id).value=c[k]
   restoreHold(c);note();$('savedPanel').open=false
   renderReport(r.trades,r.available,r.history,c,r.sector)
   out.scrollIntoView({block:'start'})
  })
 }
 if(typeof indexedDB!=='undefined')records().then(list=>{
  for(const r of list)if(!memory.has(r.id)&&Object.hasOwn(Lab.rules,r.id))memory.set(r.id,r)
  showSaved()
 }).catch(()=>{$('saveNote').textContent='Local storage unavailable. Export results before closing this tab.'})
 function pathsPanel(trades,cfg){
  const x=reachSummary(trades),n=trades.length
  const rows=x.levels.map(l=>['1 : '+l.r,l.stocks,l.n,fmt(100*l.n/n)+'%',l.r===10||!l.n?'—':fmt(100*l.next/l.n)+'%'])
  const comparison=Object.values(trails).map((label,i)=>{
   const a=trades.map(t=>t.paths[i])
   return [label,a.filter(t=>t.reason==='Stop').length,fmt(100*a.filter(t=>t.net>0).length/n)+'%',pct(a.reduce((s,t)=>s+t.net,0)/n)]
  })
  return '<section class="rrGrid"><div><h3>How far did each entry move?</h3><p>1R = entry minus initial stop. Each row counts all entries reaching at least that level. Stocks are counted once per row.</p>'+
   table(['Level','Stocks','Entries','Reached','Next R'],rows)+
   '<p>Next R shows the share reaching the next level after this one. Rows overlap. Do not add them together.</p></div>'+
   '<div><h3>Trailing stop comparison</h3><p>Same entries, no fixed profit target. Stops rise from the next session. Compare mean returns after costs.</p>'+
   table(['Stop rule','SL exits','Win rate','Mean net'],comparison)+
   '<p>Break even moves the stop to entry after 1R, before costs. Step locks 1R after 2R, 2R after 3R and so on. The 2R trail follows the highest high once 2R is reached.</p><p><b>ATR + 3-bar low</b> moves to entry after 1R. It then trails at the lower of the three-session low and peak minus 2 ATR, without loosening. Select a stock above to inspect its daily stops.</p>'+
   '<p>Both tables replay each entry for up to '+holdLabel(cfg)+' or the available period. The ladder keeps the original stop and ignores early profit exits. Opening gaps count first. If a daily candle touches both levels, the stop takes precedence. Replays may overlap.</p></div></section>'
 }
 function renderReport(trades,available,history,cfg,sector){
  const st=yearStats(trades),x=reachSummary(trades)
  const count=n=>n.toLocaleString('en-IN')
  const blocks=[['Trades',count(st.n),count(x.stocks)+' stocks'],['Win rate',st.n?fmt(st.win)+'%':'—',count(st.w)+' net winners'],['Target',count(st.target),'1 : '+cfg.rr+' reward'],['SL',count(x.stops),count(x.stoppedStocks)+' stocks'],['Avg. net / trade',st.n?pct(st.avg):'—','After costs']]
  const source=history.feed==='csv'?'CSV':history.feed==='hybrid'?'NSE + FYERS':'NSE archive'
  const dates=pretty(history.first)+' – '+pretty(history.latest)
  const missing=history.latest<history.until?' · Data ends before '+pretty(history.until):''
  const details='<details class="reportFold"><summary>Exit breakdown &amp; test settings</summary><p>'+count(available.inputs)+' of '+count(history.total)+' symbols tested · '+count(history.total-available.count)+' with short histories · '+count(available.count-available.inputs)+' missing dates or inputs. '+(history.warmup<49?'Partial warm-up. ':'')+(history.feed==='hybrid'?history.added+' FYERS updates · '+history.missed+' unavailable. ':'')+'</p><p>Target hit rate '+(st.n?fmt(st.target*100/st.n)+'%':'—')+' · Realized payoff '+(st.payoff==null?'—':fmt(st.payoff)+'×')+' · Original SL '+count(x.stops-x.raised)+' · Raised SL '+count(x.raised)+' · Time exit '+count(trades.filter(t=>t.reason==='Time').length)+' · Period end '+count(trades.filter(t=>t.reason==='Period end').length)+'</p><p>'+trails[cfg.trail]+' · '+(cfg.stop==='swing'?'5-bar low':cfg.size+(cfg.stop==='fixed'?'% stop':' ATR stop'))+' · '+holdLabel(cfg)+' maximum. One independent position per symbol. Tests reset annually and close on the last available candle. Gaps count toward the level crossed. Raised stops can exit in profit.</p></details>'
  out.innerHTML='<section class="reportTop"><div class="yearTitle"><h2>'+Lab.rules[cfg.rule]+'</h2><small>'+dates+missing+'</small></div><div id="yearMetrics">'+blocks.map(([label,v,desc])=>'<div><small>'+label+'</small><b>'+v+'</b><small>'+desc+'</small></div>').join('')+'</div><small>'+source+' · '+count(available.inputs)+' symbols tested · '+(cfg.stop==='fixed'?cfg.size+'% SL / '+fmt(cfg.size*cfg.rr)+'% target':cfg.stop==='swing'?'5-bar low SL':cfg.size+' ATR SL')+' · '+trails[cfg.trail]+' · '+holdLabel(cfg)+' max</small></section>'
  if(history.journals?.length)out.innerHTML+=Portfolio.report(history.journals,table,cfg.rule)
  if(history.ratios){
   const ratioRows=history.ratios.map(t=>[
    '1 : '+t.rr+(cfg.stop==='fixed'?' · '+Number((cfg.size*t.rr).toFixed(2))+'%':''),
    t.days+' sessions',count(t.n),t.n?fmt(100*t.wins/t.n)+'%':'—',count(t.Target),count(t.SL),count(t['Time exit']),count(t['Period end']),t.n?pct(t.net/t.n):'—'])
   out.innerHTML+='<section class="holdReport vwapTable"><h3>'+Lab.rules[cfg.rule]+' · 1:3 vs 1:4</h3>'+
    '<p>Each row uses its own entries and exits. Win rate counts all positive returns after costs. Target hits count only exits at or above target before slippage.</p>'+
    table(['Ratio / target','Max hold','Trades','Win rate','Target hits','Stops','Time exit','Period end','Mean net / trade'],ratioRows)+
    '<p>Next available open · '+cfg.cost+'% round trip · '+cfg.slip+' bps per side. Last available close used at period end. Stocks can overlap. The detailed log follows your selected settings.</p></section>'
  }
  if(history.benchmark){
   out.innerHTML+='<section class="holdReport"><h3>Same dates and trade settings</h3>'+
    table(['Strategy','Trades','Win rate','Targets','Avg. net / trade'],history.benchmark.map(t=>
     [Lab.rules[t.id],count(t.n),t.n?fmt(t.win)+'%':'—',count(t.target),t.n?pct(t.avg):'—']))+
    '<p>Independent trades at the next available open · '+cfg.cost+'% round trip · '+cfg.slip+' bps slippage per side. The mean is per trade. Positions can overlap across symbols.</p></section>'
  }
  if(history.patternRows){
   out.innerHTML+='<section class="holdReport"><h3>Swing patterns · '+history.patternScope+'</h3><p>'+count(available.inputs)+' symbols tested · '+holdLabel(cfg)+' · 1 : '+cfg.rr+' · '+cfg.volume+'× volume'+(history.patternMissing.length?' · Not tested '+esc(history.patternMissing.join(', ')):'')+'</p>'+
   table(['Daily model','Stocks','Trades','Win rate','Target','Day 1 hits','SL','Time','Period end','Mean net'],history.patternRows.map(r=>[Lab.rules[r.id],r.stocks,r.n,r.n?fmt(r.win)+'%':'—',r.target,r.day1,r.stops,r.time,r.n-r.stops-r.time-r.target,r.n?pct(r.avg):'—']))+
   '<p>Day 1 is included in Target. A win means a positive net exit. Setups can overlap. Open individual logs in Saved backtests.</p></section>'
  }
  if(history.comparison){
   out.innerHTML+='<section class="holdReport"><h3>Holding period comparison</h3><p>Each row runs independently. Earlier exits can allow new entries. The trade log uses '+holdLabel(cfg)+'.</p>'+
    table(['Max hold','Trades','Win rate','Target','SL','Time exit','Period end','Avg. net / trade'],history.comparison.map(row=>{
     const name=holdLabel(row)
     return [name===holdLabel(cfg)?'<b>'+name+' ✓</b>':name,count(row.n),row.n?fmt(100*row.wins/row.n)+'%':'—',count(row.Target),count(row.SL),count(row['Time exit']),count(row['Period end']),row.n?pct(row.net/row.n):'—']
    }))+'<p>Entry counts as session 1. Calendar months use the same day or month end, then the next available close if closed. SL and target take priority. Annual resets and data cutoffs can end trades early.</p></section>'
  }
  if(!st.n){out.innerHTML+='<section>No closed trades matched this strategy.</section>'+details;return}
  out.innerHTML+='<section class="tradePanel"><div class="yearTitle"><h3>Trades</h3><select aria-label="Filter trades by outcome" id="tradeOutcome"><option value="">All outcomes</option><option value="levels">Target + SL only</option><option value="Target">Target HIT</option><option value="day1">Target HIT · Day 1</option><option>SL</option><option>Time exit</option><option>Period end</option></select><button id="exportYear">Export all trades</button></div><div id="yearLog"></div></section>'+details+'<details class="reportFold"><summary>1R–10R levels &amp; trailing stop comparison</summary>'+pathsPanel(trades,cfg)+'</details>'
  trades.sort((a,b)=>b.end.localeCompare(a.end))
  let visible=trades
  const drawLog=()=>renderTradePages($('yearLog'),visible,table,['Stock ↗','Entry date','Entry ₹','Initial SL ₹','Target ₹','Exit ₹','Outcome','Net %'],(t,i)=>{
   const outcome=exitLabel(t.reason)
   const color=outcome==='Target'?'hit':outcome==='SL'?'stopped':'expired'
   return ['<button class="tradeStock" title="View ATR trail and trade details" aria-label="'+esc(t.s)+' ATR trail" data-trace="'+i+'">'+esc(t.s)+' ↗</button>',pretty(t.start),fmt(t.entry),fmt(t.sl),fmt(t.target),fmt(t.exit),'<span class="resultChip '+color+'">'+tradeOutcomeLabel(t)+'</span>',pct(t.net)]
  })
  drawLog()
  $('tradeOutcome').oninput=e=>e.stopPropagation()
  $('tradeOutcome').onchange=e=>{
   visible=e.target.value?trades.filter(t=>e.target.value==="day1"?tradeOutcomeLabel(t)==="Target HIT · Day 1":e.target.value==="levels"?["Target","SL"].includes(exitLabel(t.reason)):exitLabel(t.reason)===e.target.value):trades
   drawLog()
  }
  $('yearLog').onclick=e=>{
   const btn=e.target.closest('[data-trace]')
   if(!btn)return
   const t=visible[+btn.dataset.trace]
   modal(t.s+' · ATR + 3-bar low',pathView(t,t.paths[4]))
  }
  $('exportYear').onclick=()=>download('SwingLens-'+cfg.rule+'-'+history.start+'-'+history.until+'.csv',['Strategy,Symbol,Sector,Signal,Start,Entry,Stop,Target,RR,End,Exit,Reason,NetPercent,Trail,ExitStop,MaxR,AdaptiveExitDate,AdaptiveSL,AdaptiveNetPct,Outcome',...trades.map(t=>[cfg.rule,t.s.replace(/^-/,"'-"),'"'+(sector.m.get(t.s)||'Unmapped').replaceAll('"','""').replace(/^[=+@-]/,"'")+'"',t.signal,t.start,t.entry,t.sl,t.target,cfg.rr,t.end,t.exit,t.reason,t.net,cfg.trail,t.liveSL,t.maxR,t.paths[4].end,t.paths[4].stop,t.paths[4].net,tradeOutcomeLabel(t)].join(','))].join('\n'))
 }
 async function execute(scan,batch=false,compare=false,study=false){
  end()
  const keep=scan?[...out.childNodes]:[]
  const controller=current=new AbortController(),signal=controller.signal
  lock(true)
  try{
   const cfg=config(),start=scan?preset():year(),until=scan?today():through(),broker=session
   const subset=study?new Set(val('patternSymbols').trim().toUpperCase().split(/[\s,;]+/).filter(Boolean)):null
   if(study)cfg.rule='studyHigh'
   if(!scan&&(!start||!until||start>until||until>today()))throw Error('Choose valid dates in order through today.')
   if(feed.value==='hybrid'&&broker?.name!=='FYERS')throw Error('Select NSE archive or connect FYERS first.')
   if(!batch&&cfg.rule==='growthVcp'&&!contextData.reviews?.size)throw Error('Load dated business reviews first or choose Technical VCP only.')
   if(!batch&&cfg.rule==='growth'&&!contextData.reports.size)throw Error('Open Advanced research → Benchmark, quarterly filings & rule guide and import dated results first.')
   if(!batch&&cfg.rule==='rs'&&!contextData.index.size){
    if(broker?.name==='FYERS')await $('niftyPull').onclick()
    if(!contextData.index.size)throw Error('Import Nifty 50 closes under Advanced research or connect FYERS.')
   }
   const ctx=contextData
   progress('Checking NSE archive dates…')
   if(feed.value==='csv'&&mode!=='CSV')throw Error('Load a historical CSV first via Load data.')
   const calendar=feed.value==='csv'?rows.flatMap(x=>x.aFull.map(b=>b.date)):JSON.parse(await archiveFile('index.json',signal,true)).dates
   const dates=[...new Set(calendar.filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&d<=until))].sort()
   legacyBefore=''
   if(!scan&&feed.value!=='csv'&&(!dates.length||start<dates[0])){
    const boundary=dates[0]||'9999-12-31'
    progress('Checking older NSE sessions…')
    try{
     const extra=await previousDates(signal)
     dates.unshift(...[...new Set(extra.filter(d=>d<boundary&&d<=until))].sort())
     legacyBefore=boundary
    }catch{signal.throwIfAborted()}
   }
   const first=dates.findIndex(d=>d>=start)
   if(!dates.length||!scan&&first<0)throw Error('No published candles for this period.')
   $('yearLabel').textContent=pretty(start)+' – '+pretty(dates.at(-1))+' · Archive starts '+pretty(dates[0])+' · '+(dates.length-first)+' sessions'
   const useLive=scan&&feed.value==='hybrid'&&broker?.name==='FYERS'
   if(useLive)await refreshQuotes(broker)
   signal.throwIfAborted()
   const live=useLive&&broker===session&&broker.market==='open'
   if(scan){
    const history=await loadHistory(signal,true,dates,live)
    signal.throwIfAborted()
    const latest=history.data.reduce((d,x)=>x.a.at(-1).date>d?x.a.at(-1).date:d,'')
    const floor=dates.at(-60)
    const eligibleRows=history.data.filter(x=>x.a.length>=50&&x.a.at(-50).date>=(floor||dates[0])&&x.a.at(-1).date===latest).map(({s,a})=>({...analyse([s,a.slice(-100)]),aFull:a}))
    if(!eligibleRows.length)throw Error('No eligible symbols on the latest date.')
    if(live&&Date.parse(today())-Date.parse(latest)>7*86400000)throw Error('The daily archive is too old to support live signals.')
    if(useLive&&session!==broker)throw Error('FYERS connection changed. Retry.')
    if(cfg.rule==='rs'&&!ctx.index.has(live?today():latest))throw Error('Nifty 50 needs a matching close on the signal date. Update the benchmark after close.')
    if(cfg.rule==='growthVcp'&&!eligibleRows.some(x=>Lab.reviewAt(ctx,x.s,live?today():latest)))throw Error('No current business reviews for this universe. Import dated reviews.')
    if(cfg.rule==='growth'&&!eligibleRows.some(x=>Lab.factors(ctx,x.s,live?today():latest)))throw Error('No matching recent filings. Import updated results.')
    active=cfg;onlyStrong=false;alarm=false;$('breakFilter').selectedIndex=0
    localStorage.setItem('sl-rule9',JSON.stringify(cfg))
    yearRows=eligibleRows;yearChecked=Date.now();yearOrigin=feed.value==='csv'?'CSV':useLive?'NSE + FYERS closes':'NSE archive'
    chosenScope='year';restartDetection()
    if(live&&!radar)startBroad(broker,eligibleRows)
    if(live)chosenScope='scan'
    switchTab(false,false,true)
    out.replaceChildren(...keep)
    report(live?'FYERS · sampled live scan in progress. Signals are provisional.':'Latest available close · '+pretty(latest)+' · '+eligibleRows.length+' eligible symbols · No live quotes')
    return
   }
   if(val('periodYear')==='5'&&first<49&&dates[first]>start){
    const field=$('ydistance').parentElement
  if(field?.firstChild){
   field.firstChild.textContent=val('ystopKind')==='fixed'?'Initial SL (%)':'ATR multiple'
   field.hidden=val('ystopKind')==='swing'
  }
  $('yearBadge').textContent='Partial history'
   }
   const comparison=compare?holdOptions.map(k=>({...holdConfig(k),n:0,wins:0,net:0,Target:0,SL:0,'Time exit':0,'Period end':0})):null
   const ratios=batch||['vwap','seri'].includes(cfg.rule)?vwapComparisons():null
   const journals=[],cash=!batch&&typeof Portfolio!=='undefined'&&Portfolio.mode(cfg.rule)?Portfolio.settings():null
   const seriRatios=cfg.rule==='seri'||batch?vwapComparisons():null
   const classified=sectors(),all=new Set(),eligibleSet=new Set()
   const pair=cfg.rule==='retest'&&!batch
   const runs=(study?Object.keys(Lab.rules).filter(k=>k.startsWith('study')):batch?Object.keys(Lab.rules):pair?['retest','momentum']:[cfg.rule]).map(id=>({id,cfg:{...cfg,rule:id},tested:new Set(),trades:[]}))
   let lastHistory,added=0,missed=0
   const periods=[...new Set(dates.slice(first).map(d=>d.slice(0,4)))]
   for(const [idx,y] of periods.entries()){
    const periodStart=y===start.slice(0,4)?start:y+'-01-01'
    const days=dates.filter(d=>d.slice(0,4)<=y)
    if(days.length<50)continue
    const history=await loadHistory(signal,false,days,false,periodStart)
    const pool=new Map()
    lastHistory=history;added+=history.added;missed+=history.missed
    for(let j=0;j<history.data.length;j+=16){
     signal.throwIfAborted()
     progress(y+' · '+(batch?'All strategies':'Testing')+' · '+Math.min(j+16,history.data.length)+' / '+history.data.length+' symbols',idx*history.data.length+j,periods.length*history.data.length)
     await tick()
     signal.throwIfAborted()
     for(const item of history.data.slice(j,j+16)){
      if(subset?.size&&!subset.has(item.s))continue
      if(item.a.at(-1).date<periodStart)continue
      all.add(item.s)
      if(item.a.length<51)continue
      eligibleSet.add(item.s)
      const ds=Lab.dataset([item],ctx)
      if(cash)Portfolio.collect(pool,ds,periodStart,cfg)
      for(const r of runs){
       const res=yearTrades([item],periodStart,r.cfg,ctx,ds)
       if(res.available.inputs)r.tested.add(item.s)
       r.trades.push(...res.trades)
       if(r.id==='seri'&&seriRatios&&res.available.inputs)compareVWAP(seriRatios,ds,ds.dates.filter(d=>d>=periodStart),r.cfg,res.trades)
       if(r.id==='vwap'&&ratios&&res.available.inputs){
        compareVWAP(ratios,ds,ds.dates.filter(d=>d>=periodStart),r.cfg,res.trades)
       }
       if(comparison&&r.id===cfg.rule&&res.available.inputs){
        const window=ds.dates.filter(d=>d>=periodStart)
        for(const row of comparison){
         const {days,months}=row
         const fills=holdLabel(row)===holdLabel(cfg)?res.trades:Lab.simulate(ds,window,{...cfg,days,months}).trades
         accumulateHold(row,fills)
        }
       }
      }
     }
    }
    if(cash){
     const calendar=days.filter(d=>d>=periodStart)
     if(calendar.length)journals.push(...Portfolio.run(pool,calendar,cfg,cash))
    }
   }
   if(!lastHistory)throw Error("Insufficient candle history.")
   const sector=await classified
   signal.throwIfAborted()
   const history={journals,comparison,total:all.size,added,missed,first:dates[first],warmup:first,start,until,feed:feed.value,legacy:!!legacyBefore,last:lastHistory.last,latest:lastHistory.data.reduce((d,x)=>x.a.at(-1).date>d?x.a.at(-1).date:d,lastHistory.last)}
   // Store summary numbers with the retest run. Leave a separately saved momentum run untouched.
   const benchmark=runs.filter(r=>['retest','momentum'].includes(r.id)).map(r=>({id:r.id,...yearStats(r.trades)}))
   const list=runs.filter(r=>!pair||r.id==='retest').filter(r=>r.tested.size).map(({id,cfg,tested,trades})=>({id,cfg,trades,available:{count:eligibleSet.size,inputs:tested.size},history,sector,time:Date.now()}))
   const seriRun=list.find(r=>r.id==='seri')
   if(seriRun)seriRun.history={...history,ratios:seriRatios}
   const vwapRun=list.find(r=>r.id==='vwap')
   if(vwapRun)vwapRun.history={...history,ratios}
   const retest=list.find(r=>r.id==='retest')
   if(retest&&benchmark.length===2)retest.history={...history,benchmark}
   const skipped=runs.filter(r=>!r.tested.size).map(r=>Lab.rules[r.id])
   if(!list.length)throw Error('No eligible symbols with sufficient dates or matching strategy inputs. Check benchmark and filing coverage.')
   if(study){
    history.patternRows=runs.map(r=>{
     const t=r.trades
     return {id:r.id,...yearStats(t),stocks:new Set(t.map(v=>v.s)).size,stops:t.filter(v=>/stop/i.test(v.reason)).length,
      day1:t.filter(v=>v.age===1&&/target/i.test(v.reason)).length,time:t.filter(v=>v.reason==='Time').length}
    })
    history.patternMissing=[...subset].filter(s=>!runs[0].tested.has(s))
    history.patternScope=subset.size?'Selected symbols':'All available symbols'
   }
   const persisted=await saveReports(list)
   signal.throwIfAborted()
   showSaved()
   const notice=(persisted?'Saved '+list.length+' report(s) in this browser.':'Session only. Browser storage unavailable. Export before closing.')+(skipped.length?' Skipped for missing inputs or coverage · '+skipped.join(', ')+'. Older saves retained.':'')
   $('saveNote').textContent=notice
   $('savedPanel').open=batch
   const r=list.find(x=>x.id===cfg.rule)||list[0]
   rule.value=r.id
   if(r.id!==cfg.rule)note()
   renderReport(r.trades,r.available,r.history,r.cfg,sector)
   if(!persisted||skipped.length)out.insertAdjacentHTML?.('afterbegin','<p>'+notice+'</p>')
  }catch(e){if(!signal.aborted){controller.abort();out.innerHTML='<section>'+esc(e.message||'Could not load archive. Retry.')+'</section>'}}
  finally{if(current===controller)end()}
 }
 // Long-hold research. Only prior completed weeks and public filings are eligible.
 let stageCache=null
 async function stageStudy(signal){
  const sector=await sectors()
  if(!stageCache){
   const days=[...new Set(JSON.parse(await archiveFile('index.json',signal,true)).dates)].filter(d=>d>='2024-12-09'&&d<='2026-12-28').sort()
   const raw=await readSessions(days,signal,n=>progress('Weekly study · NSE daily files '+n+' / '+days.length,n,days.length),[],true)
   const series=new Map()
   for(const [s,m] of raw)series.set(s,normalizeBars(s,[...m.values()].sort((a,b)=>a.date.localeCompare(b.date))))
   stageCache={days,series}
  }
  const {days,series}=stageCache
  const index=new Map(series.get('NIFTYBEES')?.map(b=>[b.date,b.c]))
  if(!index.size)throw Error('NIFTYBEES history unavailable')
  const wk=d=>Math.floor((Date.parse(d)/86400000+3)/7)
  const weeks=days.map(wk),byDay=new Map(days.map((d,i)=>[d,i]))
  const groups=new Map()
  for(const [s,name] of sector.m){
   const a=series.get(s)
   if(!a)continue
   const prices=new Map(a.map(b=>[b.date,b.c]))
   if(!groups.has(name))groups.set(name,new Map())
   const g=groups.get(name)
   for(let i=63;i<days.length;i++){
    const d=days[i],v=prices.get(d)/prices.get(days[i-63])
    if(!Number.isFinite(v))continue
    if(!g.has(d))g.set(d,[])
    g.get(d).push([s,v])
   }
  }
  const signals=[]
  let tested=0,iteration=0
  for(const [s,a] of series){
   if(++iteration%80===0){progress('Building weekly bars · '+iteration+' / '+series.size,iteration,series.size);await tick();signal.throwIfAborted()}
   if(s==='NIFTYBEES'||a.length<130)continue
   const w=[]
   let counted=false
   for(let i=0;i<a.length-1;i++){
    const b=a[i],day=byDay.get(b.date),id=weeks[day]
    if(w.at(-1)?.id!==id)w.push({id,h:0,v:0})
    const last=w.at(-1)
    last.h=Math.max(last.h,b.h);last.v+=b.v;last.c=b.c
    if(weeks[day+1]===id||w.length<34||w.at(-34).id!==id-33||i<63)continue
    const start=a[i+1].date
    if(start<'2025-08-11'||start>'2026-09-28'||start!==days[day+1])continue
    if(!counted){counted=true;tested++}
    const avg=(list,key)=>list.reduce((n,t)=>n+t[key],0)/list.length
    const sma=avg(w.slice(-30),'c')
    if(b.c<=sma||sma<=avg(w.slice(-34,-4),'c')||b.c<=Math.max(...w.slice(-13,-1).map(t=>t.h)))continue
    let up=0,down=0,value=0
    for(let k=i-19;k<=i;k++){
     value+=a[k].c*a[k].v
     if(a[k].c>a[k-1].c)up+=a[k].v
     if(a[k].c<a[k-1].c)down+=a[k].v
    }
    if(value/20<5e7)continue
    const vol=last.v>=1.5*avg(w.slice(-11,-1),'v')&&up>1.2*down
    const peers=(groups.get(sector.m.get(s))?.get(b.date)||[]).filter(t=>t[0]!==s).map(t=>t[1]).sort((x,y)=>x-y)
    const n=peers.length
    const strong=n>=4&&(peers[Math.floor((n-1)/2)]+peers[Math.floor(n/2)])/2>index.get(b.date)/index.get(days[day-63])
    const filing=contextData.reports.get(s)?.findLast(r=>r.date<b.date&&Date.parse(b.date)-Date.parse(r.date)<=120*86400000)
    const earnings=filing?filing.profit>=15:null
    signals.push({s,a,i:i+1,date:b.date,start,vol,strong,mapped:n>=4,earnings})
   }
  }
  function replay(q,months,capped){
   const {s,a,i,start}=q
   const entry=a[i].o*1.0005,stop=entry*.95,target=capped?entry*1.15:Infinity,due=Lab.monthEndDate(start,months)
   let reason='Last bar',exit,end
   for(let j=i;j<a.length;j++){
    const b=a[j];end=b.date;exit=b.c
    if(b.o<=stop||b.o>=target){exit=b.o;reason=b.o<=stop?'SL':'Target';break}
    if(b.l<=stop){exit=stop;reason='SL';break}
    if(b.h>=target){exit=target;reason='Target';break}
    if(end>=due){reason='Time';break}
   }
   return {end,reason,net:100*(exit*.9995*.999/(entry*1.001)-1)}
  }
  const filters={'Stage 2':q=>true,'Volume':q=>q.vol,'Sector':q=>q.strong,'Sector + volume':q=>q.vol&&q.strong,'Earnings + both':q=>q.vol&&q.strong&&q.earnings}
  const rows=[],csv=[['Filter','Months','Target','Symbol','Signal','Entry','Exit','Outcome','NetPct','SectorMapped','Earnings15']]
  for(const [label,accept] of Object.entries(filters))for(const months of [2,3])for(const cap of [true,false]){
   const trades=[],busy=new Map()
   for(const q of signals){
    if(!accept(q)||busy.get(q.s)>=q.start)continue
    const r=replay(q,months,cap)
    busy.set(q.s,r.end)
    trades.push({...r,s:q.s,start:q.start})
    csv.push([label,months,cap?15:'Open',q.s.replace(/^-/,"'-"),q.date,q.start,r.end,r.reason,r.net.toFixed(5),+q.mapped,q.earnings??'NA'])
   }
   const n=trades.length
   const mean=a=>a.length?pct(a.reduce((v,t)=>v+t.net,0)/a.length):'—'
   rows.push([label,months,cap?'15%':'Open',new Set(trades.map(t=>t.s)).size,n,n?fmt(100*trades.filter(t=>t.net>0).length/n)+'%':'—',mean(trades),mean(trades.filter(t=>t.start<'2026')),mean(trades.filter(t=>t.start>='2026')),trades.filter(t=>t.reason==='SL').length,trades.filter(t=>t.reason==='Last bar').length])
  }
  const both=signals.filter(q=>q.strong&&q.vol)
  out.innerHTML='<section><div class="row"><h2>Weekly Stage 2 study</h2><button id="stageExport">Export weekly trades</button></div><p>'+tested+' eligible symbols · '+signals.length+' signals · '+signals.filter(q=>q.mapped).length+' sector mapped · '+both.length+' with sector and volume · '+both.filter(q=>q.earnings!=null).length+' with dated earnings. '+esc(sector.source)+'.</p>'+table(['Filter','Months','Target','Stocks','Trades','Wins','Mean net','2025','2026','SL','Last bar'],rows)+'<p>Fixed entry window 11 Aug 2025 – 28 Sep 2026. Archive ends '+days.at(-1)+'. Weekly close above a rising 30-week average and prior 12 highs. Minimum ₹5 crore average daily turnover. Volume requires 1.5× the previous 10-week average and 20-session up/down volume above 1.2. Sector median 63-session return of at least four peers must beat NIFTYBEES. Import dated filings for profit growth ≥15% YoY. Missing earnings excluded from earnings row.</p><p>Next session open, fixed 5% stop, with or without 15% target. Calendar months. One trade per stock at a time. 0.20% costs and 5 bps per side. Gaps fill at open and ambiguous candles stop first. Years by entry. Current sector membership and incomplete histories can bias returns.</p></section>'
  $('stageExport').onclick=()=>download('SwingLens-Stage2.csv',csv.map(r=>r.join(',')).join('\n'))
 }
 $("smallRun").textContent="Small-cap reversals · 8 setups"
 $('smallRun').onclick=async()=>{
  end();const controller=current=new AbortController();lock(true)
  try{out.textContent='Preparing study…';out.scrollIntoView({block:'center'});await smallStudy(controller.signal,progress,out,table,sectors,renderTradePages)}
  catch(e){if(!controller.signal.aborted)out.textContent=e.message||'Small-cap study unavailable'}
  finally{if(current===controller)end()}
 }
 $('stageRun').onclick=async()=>{
  end();const controller=current=new AbortController();lock(true)
  try{progress('Reading sector classifications…');await stageStudy(controller.signal)}
  catch(e){if(!controller.signal.aborted)out.textContent=e.message||'Archive unavailable'}
  finally{if(current===controller)end()}
 }
 $('gridRun').onclick=async()=>{
  end();const controller=current=new AbortController();lock(true)
  try{await SwingComparison.run(controller.signal,progress,out,table)}
  catch(e){if(!controller.signal.aborted)out.textContent=e.message||'Archive unavailable.'}
  finally{if(current===controller)end()}
 }
 $('patternRun').onclick=()=>{rule.value='studyHigh';note();return execute(false,false,false,true)}
 $('compareHold').onclick=()=>execute(false,false,true)
 $('allYear').onclick=()=>execute(false,true)
 run.onclick=()=>execute(false);check.onclick=()=>execute(true)
 const refresh=$('refresh').onclick
 $('refresh').onclick=()=>{
  if(breaking&&breakScope()==='year'&&yearOrigin!=='CSV'&&active){
   const selectedRule=active
   $('trailYear').value=active.trail||'off'
   rule.value=active.rule
   feed.value=yearOrigin==='NSE archive'?'nse':'hybrid'
   $('quickRR').value=String(active.rr)
   for(const [id,k] of Object.entries({rv:'volume',stopKind:'stop',distance:'size',days:'days',cost:'cost',slip:'slip'}))$('y'+id).value=selectedRule[k]
   restoreHold(active);note();switchTab(true);return execute(true)
  }
  return refresh()
 }
 for(const id of ['all','watch','breakouts'])$(id).addEventListener('click',()=>{if(current)cancel.click()})
})()

// The line for each session is fixed before the open. The next stop is
// calculated from the completed candle only.
function tradeOutcomeLabel(t){
 const label=exitLabel(t.reason)
 if(label!=='Target')return label
 const day=t.age||(t.start&&t.start===t.end?1:0)
 return 'Target HIT'+(day?' · Day '+day:'')
}
function exitLabel(reason){
 if(/target/i.test(reason))return 'Target'
 if(/stop/i.test(reason))return 'SL'
 return reason==='Time'?'Time exit':'Period end'
}
function pathView(t,path,planner=false){
 const rows=path.trace
 if(!rows?.length)return '<p>No daily bars for this entry.</p>'
 const levels=rows.flatMap(r=>r.slice(1,3)),low=Math.min(...levels,t.sl),high=Math.max(...levels,t.entry,path.stop)
 const pad=Math.max((high-low)*.1,high*.001,.01),lo=low-pad,hi=high+pad
 const y=v=>12+146*(hi-v)/(hi-lo),n=rows.length
 const left=Math.max(75,fmt(hi).length*8+20),width=560-left
 const px=i=>left+(i+.5)*width/n
 const date=d=>pretty(d).replace(/,? \d{4}$/,'')
 let svg='<svg viewBox="0 0 575 190" role="img" aria-label="Daily close and trailing stop in rupees">'
 for(let i=0;i<=3;i++){
  const v=hi-(hi-lo)*i/3
  svg+='<path d="M'+left+' '+y(v)+'H560" stroke="#e1e8f3"/><text x="'+(left-9)+'" y="'+(y(v)+4)+'" text-anchor="end">₹'+fmt(v)+'</text>'
 }
 const steps=rows.map((r,i)=>(i?'V':'M'+left+' ')+y(r[2])+'H'+(left+(i+1)*width/n)).join(' ')
 svg+='<path d="'+steps+'" stroke="#bd6506" stroke-width="2.5" fill="none"/><polyline points="'+rows.map((r,i)=>px(i)+','+y(r[1])).join(' ')+'" fill="none" stroke="#2466ce" stroke-width="2.5"/>'
 rows.forEach(([d,c,sl],i)=>{
  if(n<=30)svg+='<circle cx="'+px(i)+'" cy="'+y(c)+'" r="3.6" fill="#2466ce"><title>'+d+' · Close ₹'+fmt(c)+' · SL ₹'+fmt(sl)+'</title></circle>'
  if(n<=6||i===0||i===n-1||i===Math.floor(n/2))svg+='<text x="'+Math.min(541,Math.max(left+20,px(i)))+'" y="181" text-anchor="middle">'+date(d)+'</text>'
 })
 const last=rows.at(-1),stopped=path.reason==='Stop'
 const status=stopped?'SL hit at ₹'+fmt(path.price):planner?'Next SL ₹'+fmt(path.stop):'Last active SL ₹'+fmt(last[2])
 const actual=planner?'':'<div class="actualExit"><b>'+tradeOutcomeLabel(t)+' · ₹'+fmt(t.exit)+'</b> on '+pretty(t.end)+' · Net '+pct(t.net)+'<br><small>Signal '+pretty(t.signal)+' · Planned risk '+fmt(100*(t.entry-t.sl)/t.entry)+'% · Exit SL ₹'+fmt(t.liveSL)+' · Max '+fmt(t.maxR)+'R</small></div>'
 const info=[['Entry',t.entry],['Initial SL',t.sl],['Risk per share',t.entry-t.sl]]
 return '<div class="trailView">'+actual+'<div class="trailFacts">'+info.map(([k,v])=>'<div><small>'+k+'</small><strong>₹'+fmt(v)+'</strong></div>').join('')+'</div><h3>ATR replay · No fixed target</h3><div class="trailStatus"><b>'+status+'</b><small>'+pretty(path.end)+'</small></div><div class="trailLegend"><span>● Close</span><span>━ Active SL</span></div>'+svg+'</svg><div class="scroll"><table><thead><tr><th>Session</th><th>Close ₹</th><th>Active SL ₹</th><th>SL change ₹</th></tr></thead><tbody>'+rows.map(([d,c,s],i)=>{
  const diff=i?s-rows[i-1][2]:0
  return '<tr><td>'+pretty(d)+'</td><td>'+fmt(c)+'</td><td><b>'+fmt(s)+'</b></td><td>'+(diff>0?'<span class="pos">+'+fmt(diff)+'</span>':'—')+'</td></tr>'
 }).join('')+'</tbody></table></div><details><summary>How the stop moves</summary><p>After a gain of 1R, the stop rises to at least the entry price. It follows the lower of the three-session low and peak minus twice ATR. It never falls. Changes take effect next session.</p></details></div>'
}
function exitPlanner(x){
 const a=(x.aFull||x.a).filter(b=>b.date<today()||b.date===today()&&new Date(Date.now()+19800000).getUTCHours()>=16)
 if(a.length<50)return modal('Exit planner','<p>Load at least 50 completed daily candles.</p>')
 const options=a.slice(49).reverse().map(b=>'<option value="'+b.date+'">'+pretty(b.date)+'</option>').join('')
 modal(x.s+' · Exit planner','<p>Use a session-open entry on the same adjusted price scale as the chart. This uses completed daily candles through '+pretty(a.at(-1).date)+'.</p><label>Entry date<select id="exitDay">'+options+'</select></label><label>Entry price ₹<input type="number" step="any" id="exitEntry"></label><label>Initial stop ₹ (default 5% below entry)<input type="number" step="any" id="exitSL"></label><button class="primary" id="previewTrail">Calculate trailing stop</button><div id="exitView"></div>')
 const book=Lab.dataset([{s:x.s,a}],contextData).book
 function resetPrices(){
  const {b}=book.get($('exitDay').value)[0]
  $('exitEntry').value=b.o.toFixed(2)
  $('exitSL').value=Math.max(.01,b.o*.95).toFixed(2)
  $('exitView').innerHTML=''
 }
 $('exitEntry').oninput=()=>{
  $('exitSL').value=+$('exitEntry').value>0?(+$('exitEntry').value*.95).toFixed(2):''
  $('exitView').innerHTML=''
 }
 $('exitDay').onchange=resetPrices;resetPrices()
 $('previewTrail').onclick=()=>{
  const t={entry:+$('exitEntry').value,sl:+$('exitSL').value}
  if(!(t.sl>0&&t.entry>t.sl)){ $('exitView').textContent='Set a positive stop below entry.';return }
  const bars=a.filter(b=>b.date>=$('exitDay').value)
  const path=measurePath(t,bars,{cost:0,slip:0},'adaptive',book)
  $('exitView').innerHTML=pathView(t,path,true)
 }
}

// The index passed to row() always addresses the full, ordered trade list.
function renderTradePages(host,trades,table,head,row){
 const count=trades.length, size=200, pages=Math.ceil(count/size)
 const fmtCount=n=>n.toLocaleString('en-IN')
 let page=1,all=false,revision=0
 function draw(){
  const rev=++revision
  const start=all?0:(page-1)*size,end=all?count:Math.min(count,start+size)
  const build=(from,to)=>trades.slice(from,to).map((trade,i)=>row(trade,from+i))
  const nav=count<=size?'':'<div class="tradeControls">'+
   (all?'':'<button data-go="first" '+(page===1?'disabled':'')+'>First</button><button data-go="prev" '+(page===1?'disabled':'')+'>Previous</button>'+
   '<label>Page <select aria-label="Trade page">'+Array.from({length:pages},(_,i)=>'<option '+(i+1===page?'selected':'')+'>'+(i+1)+'</option>').join('')+'</select> of '+pages+'</label>'+
   '<button data-go="next" '+(page===pages?'disabled':'')+'>Next</button><button data-go="last" '+(page===pages?'disabled':'')+'>Last</button>')+
   '<button data-go="toggle">'+(all?'Use pages':'Show all')+'</button></div>'
  const firstEnd=Math.min(start+size,end)
  host.innerHTML='<div class="tradePager"><span role="status">'+(count?fmtCount(start+1)+'–'+fmtCount(end)+' of '+fmtCount(count)+' trades':'No trades')+'</span>'+nav+'</div>'+table(head,build(start,firstEnd))
  if(count<=size)return
  const controls=host.querySelector('.tradeControls')
  controls.onclick=e=>{
   const go=e.target.dataset.go
   if(!go)return
   if(go==='toggle')all=!all
   else page={first:1,prev:page-1,next:page+1,last:pages}[go]
   draw()
  }
  controls.oninput=e=>e.stopPropagation()
  controls.onchange=e=>{page=Number(e.target.value);draw()}
  if(all){
   const body=host.querySelector('tbody'),status=host.querySelector('[role="status"]')
   let pos=firstEnd
   function append(){
    if(rev!==revision||!body.isConnected)return
    const next=Math.min(pos+size,end)
    body.insertAdjacentHTML('beforeend',build(pos,next).map(cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join(''))
    pos=next
    status.textContent=pos===end?'All '+fmtCount(count)+' trades':'Loading '+fmtCount(pos)+' of '+fmtCount(count)+' trades…'
    if(pos<end)requestAnimationFrame(append)
   }
   requestAnimationFrame(append)
  }
 }
 draw()
}
