const Portfolio=(()=>{
 const mode=k=>['seri','vcp','growthVcp'].includes(k)
 function note(){
  const key=$('quickRule').value,strict=key==='growthVcp',seri=key==='seri'
  $('portfolioDesk').hidden=!mode(key)
  if(!mode(key))return
  $('deskTitle').textContent=seri?'Seri Investment · weekly resistance':strict?'Growth + VCP · business and price checks':'VCP · technical comparison'
  $('deskGuide').textContent=seri?
   'Research model based on a sample of Seiri swing studies. Two weekly highs at least two weeks apart must be within 2% of the prior six-week high. First daily close above it this week, green candle in the top 35%, close > EMA20 > SMA50 and selected volume threshold. The main test uses your stop and reward. The portfolio also tests estimated exits from earlier posts. The 17 equity examples averaged 7.12% to SL and 14.25% to T1. These are distances from entry midpoints, not returns.':
   'Three consecutive 10-day ranges contract to below 10%, volume contracts in the last five days and price clears the 20-day high above EMA20 and SMA50. '+(strict?'SwingLens thresholds require sales and profit growth ≥15% YoY, positive operating cash, debt/equity 0–1, business and management checks and a catalyst. A separate cash simulation starts 50% large/mid and 50% small/micro/SME.':'Technical signals only. Company reviews and allocation groups are excluded.')
  $('seriDetails').hidden=!seri
  $('switchVcp').hidden=seri
  $('switchVcp').textContent=strict?'Technical VCP only':'Add business checks'
  $('reviewPanel').hidden=!strict
  $('reviewCount').textContent=(contextData.reviews?.size||0)+' companies'
 }
 const header='Symbol,AvailableDate,Cap,SalesYoY,ProfitYoY,DebtEquity,OperatingCashFlow,Business,Management,Catalyst'
 function parse(text){
  const [h,...lines]=text.trim().split(/\r?\n/)
  if(h.trim()!==header||!lines.length)throw Error('Use the CSV template and add at least one row.')
  const reviews=new Map()
  for(const [i,line] of lines.entries()){
   const fields=line.toLowerCase().split(',').map(x=>x.trim())
   const [symbol,date,cap,sales,profit,debt,cash,business,management,catalyst]=fields,s=symbol.toUpperCase()
   if(fields.length!==10||!/^[A-Z0-9&_.-]{1,35}$/.test(s)||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||
     !['large','mid','small','micro','sme'].includes(cap)||![sales,profit,debt,cash].every(x=>x&&Number.isFinite(+x))||
     ![business,management].every(k=>['yes','no'].includes(k))||!['expansion','listing','orders','product','earnings','none'].includes(catalyst)||reviews.get(s)?.some(x=>x.date===date))throw Error('Invalid or duplicate review on row '+(i+2))
   if(!reviews.has(s))reviews.set(s,[])
   reviews.get(s).push({date,cap,sales:+sales,profit:+profit,debt:+debt,cash:+cash,business,management,catalyst})
  }
  for(const a of reviews.values())a.sort((a,b)=>a.date.localeCompare(b.date))
  return reviews
 }
 function settings(){
  const fields=['bookCapital','bookSlots','bookRisk'].map(id=>$(id))
  if(!fields.every(e=>e.checkValidity()))throw Error('Check the cash portfolio settings.')
  const [capital,slots,risk]=fields.map(e=>Number(e.value))
  return {capital,slots,risk}
 }
 function collect(book,ds,start,cfg){
  const dates=ds.dates.filter(d=>d>=start)
  if(!dates.some(d=>Lab.signal(ds.book.get(d)[0].f,cfg)))return
  for(const d of dates){
   const {s,b,prev,f}=ds.book.get(d)[0]
   if(!book.has(d))book.set(d,[])
   book.get(d).push({s,b,prev,f:{date:d,review:f.review,atr:f.atr,low3:f.low3,swing:f.swing,pivot:f.pivot,seri:f.seri,c:f.c,v:f.v,checks:{[cfg.rule]:f.checks[cfg.rule]}}})
  }
 }
 function run(book,dates,cfg,config){
  for(const a of book.values())a.sort((a,b)=>a.s.localeCompare(b.s))
  const cases=[...new Set([cfg.rr,3,4])].map(rr=>({rr}))
  if(cfg.rule==='seri')cases.push({useMeans:true})
  return cases.map(test=>{
   const t=Lab.simulate({book},dates,{...cfg,...config,...test,split:cfg.rule==='growthVcp'})
   const label=test.useMeans?'Prior averages':'1:'+test.rr
   const months=new Map()
   for(const [i,d] of dates.entries()){
    const m=d.slice(0,7)
    if(!months.has(m))months.set(m,{month:m,start:i?t.curve[i-1]:config.capital,booked:0,closed:0})
    months.get(m).end=t.curve[i]
   }
   for(const f of t.trades){
    const row=months.get(f.end.slice(0,7));row.closed++;row.booked+=f.pnl
   }
   return {year:dates[0].slice(0,4),label,config,months:[...months.values()],ret:t.ret,dd:t.dd,n:t.trades.length,win:t.win,open:t.open,missing:t.missing}
  })
 }
 function report(j,table,rule){
  const c=j[0].config
  return '<section class="holdReport"><h3>Cash portfolio · separate from independent trades</h3><p>₹'+fmt(c.capital)+' · '+c.slots+' positions · '+c.risk+'% risk limit per position before gaps and costs · annual resets. '+(rule==='seri'?'Prior averages use only earlier observations, starting after three published calls. No entries before then. This test has a shorter opportunity window. ':'')+'Missing marks carry forward the previous close.</p>'+
   table(['Year','Exits','Closed','Win rate','Return','Max drawdown','Still open','Missing marks'],j.map(r=>[r.year,r.label,r.n,r.win===null?'—':fmt(r.win)+'%',pct(r.ret),fmt(r.dd)+'%',r.open,r.missing]))+
   '<details class="reportFold"><summary>Monthly booked P&amp;L and account value</summary>'+
   table(['Month','Exits','Closed','Realised ₹','Equity change ₹','End equity ₹','Month return'],j.flatMap(r=>r.months.map(m=>[m.month,r.label,m.closed,fmt(m.booked),fmt(m.end-m.start),fmt(m.end),pct(100*(m.end/m.start-1))])))+'</details></section>'
 }
 if(typeof document!=='undefined'){
  const fields=['studyEntry','studySL','studyT1'].map(id=>$(id))
  for(const field of fields)field.oninput=e=>{
   e.stopPropagation()
   const [entry,stop,target]=fields.map(x=>+x.value),avg=Lab.studyMean('2026-12-29')
   $('studyOutput').textContent=(!entry||fields.some(x=>!x.checkValidity())||stop>=entry||target&&target<=entry)?'Check input. SL must be below entry and T1 above.':
    (stop?'Published':'Estimated')+' SL ₹'+fmt(stop||entry*(1-avg.sl/100))+' · '+(target?'Published':'Estimated')+' T1 ₹'+fmt(target||entry*(1+avg.target/100))
  }
  $('switchVcp').onclick=()=>{const rule=$('quickRule');rule.value=rule.value==='growthVcp'?'vcp':'growthVcp';rule.dispatchEvent(new Event('input'))}
  $('reviewTemplate').onclick=()=>download('business-review.csv',header+'\n')
  $('reviewUpload').onchange=async e=>{
   const file=e.target.files[0];if(!file)return
   try{
    const reviews=parse(await file.text())
    contextData={...contextData,reviews}
    restartDetection();$('quickRule').dispatchEvent(new Event('input'))
    $('reviewStatus').textContent='Loaded '+reviews.size+' companies in this tab.'
   }catch(err){$('reviewStatus').textContent=err.message}
   e.target.value=''
  }
 }
 return {mode,note,settings,collect,run,report,parse,header}
})()
