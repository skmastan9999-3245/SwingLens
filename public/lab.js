'use strict'
;(()=>{
 const value=id=>$(id).value,number=id=>+value(id)
 const pause=()=>new Promise(r=>setTimeout(r,0))
 const pctLab=v=>v==null?'—':pct(v)
 const decimal=v=>v==null?'—':fmt(v)
 const table=(head,body)=>'<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
 for(const [id,name] of Object.entries(Lab.rules))$('strategy').add(new Option(name,id))
 $('guide').textContent='Every rule requires a close above a prior pivot and the selected volume multiple vs the prior 20 sessions. Pullback, structure, sweep, block, gap and zone use a five-session trigger. Breakout retest uses a fixed 20-session level and the previous high. VWAP uses the consolidation high. Seri Investment uses repeated highs in six completed weeks. Growth + VCP requires dated business reviews. Other strategies use 20. Growth requires sales and profit up at least 15% YoY and five of six quality checks. Relative strength compares 20-session returns. Provisional quotes can reverse before close. '+Lab.retestGuide+' '+Lab.vwapGuide+' Daily VWAP uses reported average prices when available and (high + low + close) / 3 otherwise.'
 function activate(cfg){
  active=cfg;alarm=false;onlyStrong=false;$('breakFilter').selectedIndex=0;restartDetection()
  if(cfg)localStorage.setItem('sl-rule9',JSON.stringify(cfg))
  else localStorage.removeItem('sl-rule9')
  switchTab(false,false,true)
  if(session)ensureArchive()
 }
 try{
  const savedRule=JSON.parse(localStorage.getItem('sl-rule9'))
  if(savedRule&&Object.hasOwn(Lab.rules,savedRule.rule)&&['atr','fixed','swing'].includes(savedRule.stop)&&['volume','size','rr'].every(k=>Number.isFinite(savedRule[k])))active=savedRule
 }catch{}
 $('activeRule').onclick=()=>{switchTab(true);if(active)$('strategy').value=active.rule}
 $('pauseRule').onclick=()=>activate(null)
 function coverage(){
  $('coverage').textContent=contextData.index.size+' benchmark dates · '+contextData.reports.size+' reporting symbols'
  const ranked=[]
  for(const {s,a,date} of rows){
   const f=Lab.features(s,a,a.length-1,contextData)
   if(!f?.q)continue
   const q=f.q
   const strength=100*(f.c/a.at(-21).c-1)
   ranked.push({s,date,q,strength,rank:q.score+Number(strength>0)+Number(f.c>f.pivot)})
  }
  ranked.sort((a,b)=>b.rank-a.rank||b.strength-a.strength)
  $('qualityRanks').innerHTML=ranked.length?'<h3>Growth candidates · loaded stocks</h3><p>Six quality checks plus positive 20-session momentum and a pivot break. Research ranking only.</p>'+table(['Stock','As of','Filed','Sales YoY','Profit YoY','Quality','Momentum','Score'],ranked.map(({s,date,q,strength,rank})=>[s,date,q.date,pct(q.sales),pct(q.profit),q.score+'/6',pct(strength),rank+'/8'])):''
 }
 $('niftyPull').onclick=async()=>{
  const b=session
  if(b?.name!=='FYERS'){ $('coverage').textContent='Connect FYERS or import a Nifty CSV.';return }
  $('niftyPull').disabled=true
  try{
   const {bars}=await api('FYERS',{action:'history',benchmark:true,id:'NIFTY50',app:b.app,token:b.token},b.controller.signal,t=>$('coverage').textContent=t)
   if(session!==b||!bars?.length)throw Error()
   contextData={...contextData,index:new Map([...contextData.index,...bars.map(x=>[x.date,x.c])])}
   clearTest();restartDetection();render();coverage()
  }catch{$('coverage').textContent='Nifty history unavailable. Retry or import CSV.'}
  finally{$('niftyPull').disabled=false}
 }
 for(const id of ['bench','filings'])$(id).onchange=async()=>{
  const file=$(id).files[0];if(!file)return
  try{
   const lines=(await file.text()).trim().split(/\r?\n/).slice(1),entries=new Map()
   if(!lines.length)throw Error()
   for(const line of lines){
    const a=line.split(',').map(x=>x.trim().replace(/^"|"$/g,''))
    const s=id==='filings'?a.shift():null,date=a.shift()
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||new Date(date).toISOString().slice(0,10)!==date||a.some(v=>!v||!Number.isFinite(+v)))throw Error()
    if(s===null){
     if(a.length!==1||+a[0]<=0||entries.has(date))throw Error()
     entries.set(date,+a[0])
    }else{
     if(a.length!==6||!/^[A-Z0-9&._-]{1,35}$/.test(s))throw Error()
     const [sales,profit,roe,roce,debt,cash]=a.map(Number)
     if(!entries.has(s))entries.set(s,[])
     if(entries.get(s).some(r=>r.date===date))throw Error()
     entries.get(s).push({date,sales,profit,roe,roce,debt,cash})
    }
   }
   if(id==='filings')for(const a of entries.values())a.sort((a,b)=>a.date.localeCompare(b.date))
   contextData={...contextData,[id==='bench'?'index':'reports']:entries}
   clearTest();restartDetection();render();coverage()
  }catch{$('coverage').textContent='Invalid or duplicate CSV row. Check the format above.'}
  $(id).value=''
 }
 $('historyLoad').onclick=async()=>{
  clearTest()
  const result=$('results'),key=job,controller=new AbortController()
  if(!$('depth').checkValidity()||!number('depth')){result.textContent='Enter 60–1000 sessions.';return}
  replayPending=controller
  try{
   result.textContent='Reading archive calendar…'
   const dates=await archiveDates(controller.signal,number('depth'),value('until'))
   const data=await readSessions(dates,controller.signal,n=>{if(key===job)result.textContent='NSE history · '+n+' / '+dates.length})
   if(key!==job)return
   replayData={rows:data,dates,at:Date.now()}
   $('replayOption').hidden=false;$('replayOption').textContent='Replay · '+dates.length+' sessions'
   $('universe').value='replay';showSource()
   result.textContent=data.length+' complete histories · '+dates[0]+' – '+dates.at(-1)+'. Ready to test.'
  }catch{if(key===job)result.textContent='Archive unavailable or incomplete. Check the end date or load CSV.'}
  finally{if(job===key){controller.abort();replayPending=null}}
 }
 function describe(cfg){return cfg.volume+'× · '+cfg.rr+'R · '+(cfg.stop==='swing'?'5-bar low':cfg.size+(cfg.stop==='fixed'?'%':' ATR'))}
 function review(r){
  const {cfg,test:t}=r
  const line=t.curve,lo=Math.min(...line),hi=Math.max(...line)
  const points=line.map((v,i)=>i*760/(line.length-1)+','+(96-(v-lo)*90/(hi-lo||1))).join(' ')
  const area=$('review')
  area.innerHTML='<div class="row"><h3>'+Lab.rules[cfg.rule]+' · '+describe(cfg)+'</h3><button class="primary" id="useRule">Activate for scan</button></div>'+
  '<p>Equity ₹'+fmt(line[0])+' → ₹'+fmt(line.at(-1))+' · Drawdown '+fmt(t.dd)+'% · Longest losing streak '+t.worst+' · '+t.open+' unclosed · '+t.missing+' missing marks</p>'+
  '<svg viewBox="0 0 760 105" preserveAspectRatio="none" style="width:100%;height:110px"><polyline points="'+points+'" stroke="#3458de" stroke-width="2" fill="none"/></svg>'+
  '<div class="row"><h3>Trade log</h3><button id="csvLog">Export all trades</button></div>'+
  '<div id="portfolioLog"></div>'
  renderTradePages($('portfolioLog'),[...t.trades].reverse(),table,['Stock','Signal','Entry date','Qty','Entry','SL','Target','Exit date','Exit','Reason','P&L ₹','Net'],a=>[a.s,a.signal,a.start,a.qty,fmt(a.entry),fmt(a.sl),fmt(a.target),a.end,fmt(a.exit),a.reason,fmt(a.pnl),pct(a.net)])
  $('useRule').disabled=!t.trades.length
  $('useRule').onclick=()=>activate(cfg)
  $('csvLog').disabled=!t.trades.length
  $('csvLog').onclick=()=>download('SwingLens-'+cfg.rule+'.csv',['Strategy,Symbol,Signal,Start,Qty,Entry,SL,Target,End,Exit,Reason,PnL,NetPct',...t.trades.map(a=>[cfg.rule,a.s.replace(/^-/,"'-"),a.signal,a.start,a.qty,a.entry,a.sl,a.target,a.end,a.exit,a.reason,a.pnl,a.net].join(','))].join('\n'))
  area.scrollIntoView({block:'nearest'})
 }
 $('compareLab').onclick=async()=>{
  clearTest()
  const key=job,out=$('results'),validation=value('validation'),opt=value('opt')==='on'
  try{
   for(const id of ['rv','distance','reward','capital','risk','slots','days','cost','slip']){
    if(!value(id)||!$(id).checkValidity())throw Error('Check the numeric inputs and allowed ranges.')
   }
   if(opt&&validation==='full')throw Error('Choose holdout or walk forward to optimize on training data.')
   const base={volume:number('rv'),size:number('distance'),stop:value('stopKind'),rr:number('reward'),capital:number('capital'),risk:number('risk'),slots:number('slots'),days:number('days'),cost:number('cost'),slip:number('slip')}
   const rules=value('strategy')==='all'?Object.keys(Lab.rules):[value('strategy')]
   const broad=value('universe')==='archive',replayed=viewingReplay()
   if(broad&&!archived.length)await ensureArchive()
   if(key!==job)return
   const input=(replayed?replayed.rows:broad?archived:rows).filter(x=>$('universe').selectedIndex!==1||saved.has(x.s))
   const ctx=contextData,book=new Map()
   for(let j=0;j<input.length;j+=32){
    out.textContent='Building daily signals · '+j+' / '+input.length
    await pause();if(key!==job)return
    const part=Lab.dataset(input.slice(j,j+32).map(x=>({s:x.s,a:x.aFull||x.a})),ctx)
    for(const [date,items] of part.book){
     if(!book.has(date))book.set(date,[])
     book.get(date).push(...items)
    }
   }
   const dates=[...book.keys()].sort(),N=dates.length
   if(N<(validation==='full'?2:30))throw Error('Load at least '+(validation==='full'?51:79)+' sessions. The default NSE archive has 60.')
   for(const items of book.values())items.sort((a,b)=>a.s.localeCompare(b.s))
   const cuts=validation==='full'?[0,N]:validation==='split'?[Math.floor(.7*N),N]:[.4,.6,.8,1].map(x=>Math.floor(x*N))
   const results=[],skipped=[]
   let matchedIndex=0,matchedReports=0
   for(const batch of book.values())for(const {f} of batch){
    if(f.rs!=null)matchedIndex++
    if(f.q)matchedReports++
   }
   for(const rule of rules){
    if(rule==='growthVcp'&&!ctx.reviews?.size||rule==='rs'&&!matchedIndex||rule==='growth'&&!matchedReports){skipped.push(Lab.rules[rule]);continue}
    for(let i=1;i<cuts.length;i++){
     const trainDates=dates.slice(0,cuts[i-1]),testDates=dates.slice(cuts[i-1],cuts[i])
     let cfg={...base,rule,split:rule==='growthVcp'},train=null
     const grid=opt?[...new Set([base.rr,1.5,3])].flatMap(rr=>[...new Set([base.volume,1,2])].map(volume=>({...cfg,rr,volume}))):[cfg]
     out.textContent='Testing '+Lab.rules[rule]+' · period '+i
     await pause();if(key!==job)return
     if(trainDates.length)for(const c of grid){
      const fit=Lab.simulate({book},trainDates,c)
      if(opt&&fit.trades.length<5)continue
      if(!train||fit.ret-fit.dd>train.ret-train.dd){train=fit;cfg=c}
     }
     if(opt&&!train){skipped.push(rule+' fold '+i+' (<5 training trades)');continue}
     results.push({cfg,train,test:Lab.simulate({book},testDates,cfg),period:testDates[0]+' – '+testDates.at(-1)})
    }
   }
   out.innerHTML='<p>'+input.length+' symbols · '+dates[0]+' – '+dates.at(-1)+' after warm-up · '+matchedIndex+' stock-days with benchmark · '+matchedReports+' with filings · '+(validation==='full'?'In sample only':'Independent test portfolios, reset at each boundary')+'</p>'+
   (skipped.length?'<p>Skipped for missing inputs or insufficient trades · '+skipped.join(', ')+'</p>':'')+
   table(['Strategy','Test dates','Parameters','Train return','Trades','Win rate','Net return','Max DD','PF','CAGR','Sharpe','Inspect'],results.map(({cfg,train,test:t,period},i)=>[Lab.rules[cfg.rule],period,describe(cfg),pctLab(train?.ret),t.trades.length,pctLab(t.win),pct(t.ret),fmt(t.dd)+'%',decimal(t.pf),pctLab(t.cagr),decimal(t.sharpe),'<button data-review="'+i+'">Review</button>']))+
   '<p>Stop first on ambiguous candles. Time exits at close. Alphabetical fills within cash limits. CAGR requires a year. Optimization maximizes training return minus drawdown. Missing sessions, incomplete corporate actions, selection bias and short windows can distort results.</p><div id="review"></div>'
   out.querySelectorAll('[data-review]').forEach(btn=>btn.onclick=()=>review(results[+btn.dataset.review]))
  }catch(e){if(job===key)out.textContent=e.message}
 }
})()
