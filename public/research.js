// Pure close-of-bar signals. Identical fixed warm-up for realtime and historical data.
const Lab=(()=>{
 const rules={
 vwap:'VWAP',seri:'Seri Investment',growthVcp:'Growth + VCP',retest:'Breakout retest',momentum:'Momentum breakout',volume:'Volume breakout',pull:'EMA pullback',tight:'Volatility contraction',vcp:'VCP • three stages',
 structure:'ICT / SMC • structure shift',sweep:'Liquidity sweep',block:'Order block retest',gap:'Fair value gap retest',zone:'Demand to supply',rs:'Nifty relative strength',growth:'Growth + quality breakout',
  weekDaily:'Weekly breakout + daily entry',studyHigh:'Swing · 49-day high',studyEma:'Swing · EMA 9/20 resistance',
  studyCup:'Swing · Cup and handle',studyRound:'Swing · Rounding base',
  studySupport:'Swing · Support bounce',studyTrend:'Swing · Falling resistance'
 }
 const vwapGuide='VWAP · 10-session rally ≥ 8%. Next 5 sessions have a high-to-low range ≤ 8% and average volume ≤ 70% of the rally average. The last consolidation close must exceed VWAP anchored at the start of the rally. A green daily candle must close above the five-session high.'
 // end is inclusive. The breakout bar is never part of the base or its VWAP.
 function vwapBase(a,end=a.length-1){
  if(end<15||end>=a.length)return null
  const before=a[end-15].c,top=a[end-5].c
  if(!(before>0&&top>=before*1.08-1e-9))return null
  const base=a.slice(end-4,end+1),floor=low(base),level=high(base)
  if(!(floor>0&&level<=floor*1.08+1e-9))return null
  const rally=a.slice(end-14,end-4),rallyVol=meanOf(rally,'v'),quietVol=meanOf(base,'v')
  if(!(rallyVol>0&&quietVol>0&&quietVol<=rallyVol*.70+1e-9))return null
  let value=0,volume=0,approx=false
  const line=[]
  for(let i=end-14;i<=end;i++){
   const b=a[i],hasAvg=Number.isFinite(b.avg)&&b.avg>=b.l&&b.avg<=b.h
   if(!(b.v>0))return null
   if(!hasAvg)approx=true
   value+=b.v*(hasAvg?b.avg:(b.h+b.l+b.c)/3)
   volume+=b.v
   line.push(value/volume)
  }
  const anchored=line.at(-1)
  if(!(a[end].c>anchored))return null
  return {level,floor,anchored,line,approx,rallyStart:rally[0].date,baseStart:base[0].date,baseEnd:base.at(-1).date,
    gain:100*(top/before-1),range:100*(level/floor-1),dry:100*quietVol/rallyVol}
 }
 const retestGuide='Breakout retest · Freeze the previous 20-session high before a five-session window. A close above it must be followed on a later day by a retest within 0.5 ATR. Reject closes over 1 ATR below support. Today must close green in the top 35%, above support and yesterday’s high, within 1.5 ATR of support. Require close > EMA20 > SMA50 and prior 20-day average traded value ≥ ₹5 Cr.'
 // The resistance and volatility scale are known before the first possible break.
 function retestSetup(w,recent,b,p,trend,pos,prev){
  if(!trend||pos<.65||b.c<=b.o||b.c<=p.h)return null
  const base=high(w.slice(24,44))
  if(b.c<=base||prev.reduce((sum,x)=>sum+x.v*x.c,0)<20*5e7)return null
  const atr=w.slice(30,44).reduce((sum,x,i)=>sum+Math.max(x.h-x.l,Math.abs(x.h-w[29+i].c),Math.abs(x.l-w[29+i].c)),0)/14
  if(!(atr>0)||b.c>base+1.5*atr)return null
  const at=recent.findIndex(x=>x.c>base)
  if(at<0||at===4)return null
  const after=recent.slice(at+1)
  if(after.some(x=>x.c<base-atr))return null
  const touch=after.findLast(x=>x.l<=base+.5*atr&&x.h>=base-.5*atr)
  if(!touch)return null
  return {base,level:Math.max(p.h,base),breakDate:recent[at].date,touchDate:touch.date}
 }
 const meanOf=(a,k)=>a.reduce((t,b)=>t+b[k],0)/a.length
 const high=a=>Math.max(...a.map(b=>b.h)),low=a=>Math.min(...a.map(b=>b.l))
 const width=a=>high(a)/low(a)-1
 function factors(ctx,s,date){
  const q=ctx.reports.get(s)?.findLast(r=>r.date<=date)
  if(!q||Date.parse(date)-Date.parse(q.date)>180*86400000)return null
  return {...q,score:[q.sales>=15,q.profit>=15,q.roe>=15,q.roce>=15,q.debt<=1,q.cash>0].filter(Boolean).length}
 }
 // Historical distances from entry midpoints. Exclude same-day and future posts.
 const sample=[["2026-07-17", 10.0189036, 20.9829868], ["2026-07-21", 5.5045872, 13.7614679], ["2026-07-23", 8.8757396, 20.7100592], ["2026-07-27", 6.4709141, 12.4542936], ["2026-07-31", 7.8153846, 16.9230769], ["2026-08-04", 11.5492958, 25.3521127], ["2026-08-31", 8.496732, 18.3006536], ["2026-08-31", 4.8395062, 10.1234568], ["2026-09-03", 6.6985646, 12.4401914], ["2026-09-07", 6.3529412, 6.6666667], ["2026-09-21", 7.125, 18.75], ["2026-10-05", 6.3013699, 12.3287671], ["2026-11-09", 8.1761006, 9.8532495], ["2026-11-17", 5.4510921, 9.97151], ["2026-11-18", 6.2906725, 10.1952278], ["2026-12-09", 6.4864865, 11.8918919], ["2026-12-10", 4.5774648, 11.6197183]]
 function studyMean(day){
  let sumSL=0,sumTarget=0,n=0
  for(const [posted,sl,t1] of sample)if(posted<day){sumSL+=sl;sumTarget+=t1;n++}
  return n>=3?{n,sl:sumSL/n,target:sumTarget/n}:null
 }
 const weeks=new Map()
 function week(date){
  if(!weeks.has(date))weeks.set(date,Math.floor((Date.parse(date)/86400000+3)/7))
  return weeks.get(date)
 }
 // Six prior calendar weeks, never the incomplete breakout week.
 function resistance(w){
  const current=week(w[49].date),highs=Array(6).fill(0)
  for(let i=48;i>=0;i--){
   const age=current-week(w[i].date)
   if(age>6)break
   if(age>0)highs[age-1]=Math.max(highs[age-1],w[i].h)
  }
  if(!highs.every(h=>h>0))return null
  const level=Math.max(...highs),near=h=>h>=level*.98
  return highs.findLastIndex(near)-highs.findIndex(near)>=2?level:null
 }
 function reviewAt(ctx,s,date){
  const r=ctx.reviews?.get(s)?.findLast(x=>x.date<date)
  return r&&Date.parse(date)-Date.parse(r.date)<=180*86400000?r:null
 }
 function approved(r){
  return !!r&&['large','mid','small','micro','sme'].includes(r.cap)&&r.sales>=15&&r.profit>=15&&r.cash>0&&r.debt>=0&&r.debt<=1&&r.business==='yes'&&r.management==='yes'&&['expansion','listing','orders','product','earnings'].includes(r.catalyst)
 }
 function features(s,a,i,ctx){
  if(i<49)return null
  const w=a.slice(i-49,i+1),b=w[49],p=w[48],prev=w.slice(29,49),recent=prev.slice(-5)
  const pivot=high(prev),minor=high(recent),v=b.v/meanOf(prev,'v'),pos=(b.c-b.l)/(b.h-b.l||1)
  const fast=w.slice(20).reduce((e,x)=>e+(x.c-e)*2/21,meanOf(w.slice(0,20),'c'))
  const trend=b.c>fast&&fast>meanOf(w,'c')
  const atr=w.slice(-14).reduce((t,x,j)=>t+Math.max(x.h-x.l,Math.abs(x.h-w[35+j].c),Math.abs(x.l-w[35+j].c)),0)/14
  const slices=[w.slice(19,29),prev.slice(0,10),prev.slice(-10)]
  const [u,m,l]=slices.map(width)
  const dry=meanOf(recent,'v')<meanOf(prev,'v')
  let swept=false,block=null,gap=null,demand=null,supply=null
  for(let j=30;j<49;j++){
   const x=w[j],y=w[j-1],z=w[j-2],floor=low(w.slice(j-10,j))
   if(j>=44&&x.l<floor&&x.c>floor)swept=true
   if(block&&x.l<block.l)block=null
   if(gap&&x.l<=gap.l)gap=null
   if(demand&&x.l<demand.l)demand=null
   if(supply&&x.c>supply.h)supply=null
   if(x.l>z.h&&y.c>y.o)gap={l:z.h,h:x.l,date:x.date}
   if(y.c<y.o&&x.c>high(w.slice(j-5,j)))block={l:y.l,h:y.o,date:y.date}
   if(y.l<=z.l&&x.l>y.l&&x.c>y.h)demand={l:y.l,h:Math.max(y.c,y.o),date:y.date}
   if(y.h>=z.h&&x.h<y.h&&x.c<y.l)supply={l:Math.min(y.o,y.c),h:y.h,date:y.date}
  }
  const retest=z=>!!z&&b.l<=z.h&&b.l>=z.l&&b.c>z.h
  const bench=ctx.index.get(b.date),base=ctx.index.get(w[29].date)
  const rs=bench&&base?100*(b.c/w[29].c-bench/base):null
  const q=factors(ctx,s,b.date)
  const shift=high(recent)<high(prev.slice(0,15))&&low(recent)<low(prev.slice(0,15))
  const vwapInfo=vwapBase(w,48)
  const retestInfo=retestSetup(w,recent,b,p,trend,pos,prev)
  const review=reviewAt(ctx,s,b.date)
  const seri=trend&&b.c>b.o&&pos>=.65?resistance(w):null
  // Daily approximations using only completed bars through the signal.
  const green=b.c>b.o&&pos>=.65
  const ema9=w.slice(9).reduce((e,x)=>e+(x.c-e)*.2,meanOf(w.slice(0,9),'c'))
  const left=high(w.slice(0,10)),trough=low(w.slice(10,30)),rim=high(w.slice(30,44))
  const handle=w.slice(44,49),neck=Math.max(left,rim,high(handle))
  const baseFloor=low(w.slice(19,44))
  const firstPeak=high(prev.slice(0,10)),secondPeak=high(prev.slice(10,15))
  const currentWeek=week(b.date)
  let weeklyLevel=0,weeklyHigh=0,weeklyClose=0
  const seenWeeks=new Set()
  for(let j=48;j>=0;j--){
   const age=currentWeek-week(w[j].date)
   if(age>7)break
   if(age===1){weeklyClose||=w[j].c;weeklyHigh=Math.max(weeklyHigh,w[j].h)}
   if(age>=2){seenWeeks.add(age);weeklyLevel=Math.max(weeklyLevel,w[j].h)}
  }
  const studyLevels={weekDaily:weeklyHigh,studyHigh:high(w.slice(0,49)),studyEma:pivot,studyCup:neck,
   studyRound:high(w.slice(0,49)),studySupport:minor,studyTrend:minor}
  const checks={
   weekDaily:green&&seenWeeks.size===6&&weeklyClose>weeklyLevel&&p.c<=weeklyHigh,
   studyHigh:green&&trend,
   studyEma:green&&b.c>ema9&&ema9>fast&&firstPeak>=pivot*.98&&high(prev.slice(-8))>=pivot*.98,
   studyCup:green&&trough<left*.9&&rim>=left*.95&&rim<=left*1.05&&low(handle)>trough+.5*(rim-trough)&&low(handle)<rim*.98,
   studyRound:green&&trough<left*.9&&low(w.slice(0,10))>trough*1.03&&low(w.slice(30,49))>trough*1.03&&meanOf(recent,'c')>meanOf(prev.slice(0,10),'c'),
   studySupport:green&&low(recent)>=baseFloor*.98&&low(recent)<=baseFloor*1.02&&b.c>fast,
   studyTrend:green&&firstPeak>secondPeak&&secondPeak>minor&&b.c>fast,
   seri:!!seri&&p.c<=seri&&b.c>seri&&!w.slice(0,-1).some(z=>week(z.date)===week(b.date)&&z.c>seri),
   growthVcp:trend&&u>m&&m>l&&l<.1&&dry&&approved(review),
   vwap:!!vwapInfo&&b.c>b.o,
   retest:!!retestInfo,
   momentum:trend&&b.c>1.05*w[29].c&&pos>=.7,volume:pos>=.65,
   pull:trend&&recent.some(x=>x.l<=fast&&x.h>=fast),
   tight:trend&&width(recent)<.6*width(prev.slice(0,10)),
   vcp:trend&&u>m&&m>l&&l<.1&&dry,
   structure:shift&&b.c-b.o>atr&&pos>=.7,sweep:swept,
   block:retest(block),gap:retest(gap),zone:!!supply&&retest(demand),
   rs:trend&&rs!==null&&rs>0,growth:trend&&q?.score>=5&&q.sales>=15&&q.profit>=15
  }
  return {s,date:b.date,c:b.c,studyLevels,seri,review,vwapInfo,retestInfo,v,pos,atr,minor,pivot,low3:low(w.slice(-3)),checks,block,gap,demand,supply,rs,q,shift,swept,swing:low(recent)}
 }
 function signal(f,cfg){
  if(!f||!cfg||!f.checks[cfg.rule])return null
  const level=f.studyLevels?.[cfg.rule]??(cfg.rule==='seri'?f.seri:cfg.rule==='vwap'?f.vwapInfo.level:cfg.rule==='retest'?f.retestInfo.level:['pull','structure','sweep','block','gap','zone'].includes(cfg.rule)?Math.max(f.minor,cfg.rule==='zone'?f.supply.h:0):f.pivot)
  if(!(f.c>level&&f.v>=cfg.volume&&Number.isFinite(f.v)))return null
  if(cfg.useMeans&&cfg.rule==='seri'&&!studyMean(f.date))return null
  return {level,...plan(f,cfg,f.c)}
 }
 function plan(f,cfg,entry){
  if(cfg.rule==='seri'&&cfg.useMeans){
   const mean=studyMean(f.date)
   return mean?{entry,sl:entry*(1-mean.sl/100),target:entry*(1+mean.target/100),samples:mean.n}:null
  }
  const sl=cfg.stop==='swing'?f.swing:cfg.stop==='fixed'?entry*(1-cfg.size/100):entry-cfg.size*f.atr
  return {entry,sl,target:entry+(entry-sl)*cfg.rr}
 }
 function dataset(rows,ctx){
  const book=new Map()
  for(const {s,a} of rows)for(let i=49;i<a.length;i++){
   const b=a[i]
   if(!book.has(b.date))book.set(b.date,[])
   book.get(b.date).push({s,b,prev:a[i-1].date,f:features(s,a,i,ctx)})
  }
  for(const r of book.values())r.sort((a,b)=>a.s.localeCompare(b.s))
  return {book,dates:[...book.keys()].sort()}
 }
 function nextStop(t,peak,mode,current,f){
  if(mode==='adaptive'&&peak>=1-1e-9&&f){
   const top=t.entry+peak*(t.entry-t.sl)
   return Math.max(current,t.entry,Math.min(f.low3,top-2*f.atr))
  }
  const units=Math.floor(peak+1e-9)
  if(mode==='be'&&units>=1)return Math.max(current,t.entry)
  if(units>=2&&(mode==='step'||mode==='two')){
   const lock=mode==='step'?units-1:peak-2
   return Math.max(current,t.entry+lock*(t.entry-t.sl))
  }
  return current
 }
 // Clamp to the destination month end, then wait for the next available bar.
 function monthEndDate(entry,months){
  const [year,month,day]=entry.split('-').map(Number)
  const last=new Date(Date.UTC(year,month+months,0))
  last.setUTCDate(Math.min(day,last.getUTCDate()))
  return last.toISOString().slice(0,10)
 }
 function simulate({book},dates,cfg){
  const open=new Map(),trades=[],curve=[],fee=cfg.cost/200,slip=cfg.slip/10000
  const split=cfg.split&&cfg.rule==='growthVcp'
  const wallets=split?[cfg.capital/2,cfg.capital/2]:[cfg.capital]
  let cash=cfg.capital,peak=cash,dd=0,equity=cash,pending=new Map(),streak=0,worst=0,missing=0
  for(const date of dates){
   const batch=book.get(date)||[]
   for(const {s,b,prev} of batch){
    const f=pending.get(s)
    if(!f||prev!==f.date||open.has(s)||open.size>=cfg.slots)continue
    const planNow=plan(f,cfg,b.o*(1+slip)),{entry,sl}=planNow
    if(sl<=0||sl>=entry)continue
    const bucket=split&&!['large','mid'].includes(f.review.cap)?1:0
    const qty=Math.floor(Math.min(wallets[bucket]/(entry*(1+fee)),equity/cfg.slots/(entry*(1+fee)),equity*cfg.risk/100/(entry-sl)))
    if(qty<1)continue
    const paid=entry*qty*(1+fee)
    cash-=paid;wallets[bucket]-=paid
    open.set(s,{s,bucket,reviewed:f.review?.date,signal:f.date,start:date,due:cfg.months?monthEndDate(date,cfg.months):null,qty,paid,...planNow,liveSL:sl,peak:0,age:0})
   }
   pending=new Map()
   for(const {s,b,f} of batch){
    const t=open.get(s)
    if(t){
     t.mark=b.c;t.last=date;t.age++
     const reason=b.o<=t.liveSL?'Gap stop':b.o>=t.target?'Gap target':b.l<=t.liveSL?'Stop':b.h>=t.target?'Target':(t.due?date>=t.due:t.age>=cfg.days)?'Time':date===dates.at(-1)?'Period end':''
     if(!reason){
      t.peak=Math.max(t.peak,(b.h-t.entry)/(t.entry-t.sl))
      t.liveSL=nextStop(t,t.peak,cfg.trail,t.liveSL,f)
     }
     if(reason){
      const exit=(reason.startsWith('Gap')?b.o:reason==='Stop'?t.liveSL:reason==='Target'?t.target:b.c)*(1-slip)
      const proceeds=exit*t.qty*(1-fee),pnl=proceeds-t.paid
      cash+=proceeds;wallets[t.bucket]+=proceeds;open.delete(s)
      trades.push({...t,end:date,exit,pnl,net:100*pnl/t.paid,reason})
      streak=pnl<0?streak+1:0;worst=Math.max(worst,streak)
     }
    }
    if(!open.has(s)&&signal(f,cfg))pending.set(s,f)
   }
   equity=cash
   for(const t of open.values()){equity+=t.mark*t.qty;if(t.last!==date)missing++}
   peak=Math.max(peak,equity);dd=Math.max(dd,100*(1-equity/peak));curve.push(equity)
  }
  const wins=trades.filter(t=>t.pnl>0),loss=-trades.reduce((v,t)=>v+Math.min(t.pnl,0),0)
  const span=(Date.parse(dates.at(-1))-Date.parse(dates[0]))/86400000
  const returns=curve.slice(1).map((v,i)=>v/curve[i]-1),avg=returns.reduce((a,b)=>a+b,0)/returns.length
  const sd=Math.sqrt(returns.reduce((a,b)=>a+(b-avg)**2,0)/(returns.length-1))
  return {trades,wallets,curve,dd,worst,missing,open:open.size,ret:100*(equity/cfg.capital-1),win:trades.length?100*wins.length/trades.length:null,pf:loss?wins.reduce((v,t)=>v+t.pnl,0)/loss:null,cagr:span>=365?100*((equity/cfg.capital)**(365.25/span)-1):null,sharpe:sd?Math.sqrt(252)*avg/sd:null}
 }
 return {rules,approved,reviewAt,studyMean,resistance,vwapGuide,vwapBase,retestGuide,features,factors,signal,dataset,simulate,nextStop,monthEndDate}
})()
if(typeof module!=='undefined')module.exports=Lab
