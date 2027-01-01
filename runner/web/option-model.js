'use strict'
// Five-minute timestamps denote bar opens. Only completed candles reach this model.
const OptionModel=(()=>{
 const rules=['Opening range','VWAP reversal','OI + price','EMA pullback','Liquidity sweep','Breakout retest','Multi-timeframe']
 const day=t=>Math.floor((t+19800)/86400)
 function regime(change,oi){
  if(!Number.isFinite(change)||!Number.isFinite(oi)||!change||!oi)return '—'
  return change>0?(oi>0?'Long buildup':'Short covering'):(oi>0?'Short buildup':'Long unwinding')
 }
 function nearest(rows,spot,side){
  const eligible=rows.filter(r=>r.side===side&&r.ltp>0&&r.volume>0&&r.ask>=r.bid&&r.bid>0&&(r.ask-r.bid)/r.ask<=.05)
  return eligible.sort((a,b)=>Math.abs(a.strike_price-spot)-Math.abs(b.strike_price-spot)||b.volume-a.volume)[0]
 }
 function series(under,premium,side,rule,mcx=false){
  const prices=new Map(premium.map(p=>[p[0],p])),out=[]
  let session=[],ema,vol=0,sum=0,prevVwap,quarter=[],last15,prev15
  const bull=side==='CE',d=bull?1:-1
  for(const bar of under){
   const [t,o,h,l,c,v]=bar,p=prices.get(t)
   if(!session.length||day(session[0][0])!==day(t)){
    session=[];vol=sum=0;prevVwap=last15=prev15=undefined;quarter=[]
   }
   const prev=session.at(-1),earlier=prev&&prices.get(prev[0])
   ema=ema==null?c:ema+(c-ema)*2/21
   sum+=(h+l+c)/3*v;vol+=v
   const vw=vol?sum/vol:null
   const recent=session.slice(-12)
   const high=Math.max(...recent.map(b=>b[2])),low=Math.min(...recent.map(b=>b[3]))
   const opening=session.slice(0,3)
   const boundary=b=>bull?Math.max(...b.map(x=>x[2])):Math.min(...b.map(x=>x[3]))
   const or=boundary(opening),level=boundary(session.slice(-13,-1))
   let signal=false
   if(prev&&t-prev[0]===300&&p&&earlier&&p[4]>earlier[4]&&p[5]>0&&d*(c-o)>0){
    switch(rule){
     case 0: signal=opening.length===3&&(opening[0][0]+19800)%86400===(mcx?540:555)*60&&opening[2][0]-opening[0][0]===600&&d*(prev[4]-or)<=0&&d*(c-or)>0;break
     case 1: signal=prevVwap>0&&vw>0&&d*(prev[4]-prevVwap)<=0&&d*(c-vw)>0;break
     case 2: signal=earlier[6]>0&&p[6]>earlier[6]&&d*(c-prev[4])>0;break
     case 3: signal=out.length>=19&&d*(prev[4]-ema)>0&&l<=ema&&h>=ema&&d*(c-ema)>0;break
     case 4: signal=recent.length===12&&(bull?l<low&&c>low:h>high&&c<high);break
     case 5: signal=session.length>=13&&d*(prev[4]-level)>0&&l<=level&&h>=level&&d*(c-level)>0;break
     case 6: signal=prev15!=null&&d*(last15-prev15)>0&&d*(c-ema)>0&&d*(c-(bull?prev[2]:prev[3]))>0;break
    }
   }
   if((t+19800)%900===0)quarter=[]
   quarter.push(bar)
   if(quarter.length===3&&t-quarter[0][0]===600&&(t+19800)%900===600){prev15=last15;last15=c}
   session.push(bar);prevVwap=vw
   out.push({t,p,signal,low:recent.length?low:null,high:recent.length?high:null,vw})
  }
  return out
 }
 function plan(price,cfg,loss=0){
  const {capital,risk,limit,lot,fee,slip,stop}=cfg
  if(![price,capital,risk,limit,lot,stop].every(x=>Number.isFinite(x)&&x>0)||!Number.isInteger(lot)||risk>100||stop>=100||![fee,slip].every(x=>Number.isFinite(x)&&x>=0)||slip>=100)return null
  const entry=price*(1+slip/100),r=entry*stop/100,sl=entry-r
  const budget=Math.min(capital*risk/100,limit-loss)-fee
  const lots=Math.floor(Math.min((capital-fee)/(entry*lot),budget/((entry-sl*(1-slip/100))*lot)))
  if(!Number.isSafeInteger(lots)||lots<1)return null
  return {entry,sl,target:entry+2*r,lots,qty:lots*lot,fee,slip,trail:cfg.trail,r}
 }
 const net=(a,x)=>(x*(1-a.slip/100)-a.entry)*a.qty-a.fee
 function step(a,open,high,low,close,exit=false){
  if(open<=a.sl)return [open,'Gap stop']
  if(open>=a.target)return [a.target,'Target']
  if(low<=a.sl)return [a.sl,'Stop']
  if(high>=a.target)return [a.target,'Target']
  if(exit)return [close,'Session end']
  if(a.trail)a.sl=Math.max(a.sl,high-a.r)
 }
 function replay(bars,cfg){
  const trades=[]
  let a,loss=0,equity=0,peak=0,drawdown=0,skipped=0
  for(let i=0;i<bars.length;i++){
   const {t,p}=bars[i],prior=bars[i-1],next=bars[i+1]
   if(!prior||day(prior.t)!==day(t))loss=0
   if(!p)continue
   if(!a&&prior?.signal&&t-prior.t===300&&day(prior.t)===day(t)){
    a=plan(p[1],{...cfg,capital:cfg.capital+equity},loss)
    if(a)a.t=t
    else skipped++
   }
   if(!a)continue
   const gap=next&&day(next.t)===day(t)&&(!next.p||next.t-t!==300)
   const result=step(a,...p.slice(1,5),!next||day(next.t)!==day(t)||gap)
   if(!result)continue
   const pnl=net(a,result[0])
   loss+=Math.max(0,-pnl);equity+=pnl;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity)
   trades.push({...a,end:t,exit:result[0]*(1-a.slip/100),reason:gap&&result[1]==='Session end'?'Data gap':result[1],pnl})
   a=null
  }
  return {trades,equity,drawdown,skipped}
 }
 // Paper heuristic. Greeks and spread are chain snapshots, prices are streaming.
 function gammaPlan({now,chain,row,expiry,spot,quote,samples,premium,history,cfg}){
  const mins=(now+19800)%86400/60,weekday=new Date((now+19800)*1000).getUTCDay()
  if(weekday%6===0||mins<575||mins>=900)return {why:'Entries 09:35–15:00 IST'}
  if(chain.root!=='NSE:NIFTY50-INDEX'||!expiry||expiry!==chain.expiries[0]?.id||
     !Number.isFinite(+expiry)||day(+expiry)<day(now)||day(+expiry)>day(now)+7)return {why:'Select nearest NIFTY expiry within 7 days'}
  if(!(now-chain.at>=0&&now-chain.at<=75))return {why:'Waiting for chain refresh'}
  if(![spot,quote].every(t=>t&&t[2]===false&&t[1]>0&&now>=t[0]&&now-t[0]<=5))return {why:'Waiting for fresh exchange timestamps'}
  const today=history.filter(h=>day(h.t)===day(now))
  if(today.some(h=>!Number.isFinite(h.pnl)))return {why:'Unresolved paper trade today'}
  const prior=today.filter(h=>h.gamma)
  if(prior.length>=2)return {why:'Two daily entries used'}
  if(prior.some(h=>now-h.t<300))return {why:'Five-minute cooldown'}
  const peers=chain.rows.filter(r=>r.side===row.side&&r.gamma>0)
  if(!(row.gamma>0)||peers.length<2)return {why:'Waiting for comparable FYERS gamma'}
  if(row.gamma<.8*Math.max(...peers.map(r=>r.gamma)))return {why:'Gamma below 80% of side peak'}
  if(Math.abs(row.strike_price/spot[1]-1)>.005)return {why:'Choose a strike within 0.5% of spot'}
  if(!(row.volume>0&&row.ask>=row.bid&&row.bid>0&&(row.ask-row.bid)/row.ask<=.02))return {why:'Waiting for volume and spread ≤2%'}
  const start=samples[0]
  if(!start||now-start[0]<60||now-start[0]>65)return {why:'Collecting 60s of paired ticks'}
  const move=(spot[1]/start[1]-1)*(row.side==='CE'?1:-1),rise=quote[1]/start[2]-1
  if(move<.001||rise<.10)return {why:'60s directional spot '+(move*100).toFixed(2)+'% · premium '+(rise*100).toFixed(1)+'% · need 0.1%, 10% and prior high break'}
  if(!Number.isSafeInteger(row.lot)||row.lot<=0)return {why:'Waiting for broker lot size'}
  const loss=today.reduce((a,h)=>a+Math.max(0,-h.pnl),0)
  const planOne=gammaLot(quote[1],row.lot,cfg,loss)
  if(!planOne)return {why:'One lot exceeds premium or risk budget'}
  if(!premium)return {candidate:true,rise,why:'Checking volume and prior high'}
  const bars=premium.slice(-4),end=Math.floor(now/300)*300
  if(bars.length!==4||!bars.every((b,i)=>b[0]===end-(4-i)*300&&b[5]>0))return {why:'Need four recent 5m premium bars'}
  const ratio=bars[3][5]*3/(bars[0][5]+bars[1][5]+bars[2][5])
  if(ratio<1.5)return {why:'Last closed volume '+ratio.toFixed(2)+'× · need 1.5×'}
  if(quote[1]<=bars[3][2])return {why:'Waiting for prior 5m high break'}
  return {why:'Gamma Blast',trade:{...planOne,lots:1,qty:row.lot,gamma:true,ratio,move,rise,greek:row.gamma}}
 }
 function gammaExit(a,t,x){
  const hit=step(a,x,x,x,x)
  if(hit)return hit
  if(day(t)!==day(a.t)||(t+19800)%86400>=915*60)return [x,'Time exit']
 }
 function gammaLot(price,lot,cfg,loss){
  if(!(cfg.risk>0&&cfg.risk<=100))return null
  const planOne=plan(price,{...cfg,lot,capital:Math.min(cfg.capital,10000),
   limit:Math.min(cfg.limit,1000,500+loss,cfg.capital*cfg.risk/100+loss),risk:100,stop:12,trail:false},loss)
  return planOne&&{...planOne,lots:1,qty:lot}
 }
 // Expiry-day replay. Index and option timestamps are minute opens.
 // Evaluate only completed bars and keep forward outcomes out of signal selection.
 function gammaReplay({under,legs,date},cfg){
  const byTime=rows=>new Map(rows.map(b=>[b[0],b]))
  const index=byTime(under),trades=[],events=[]
  const series=legs.map(r=>({...r,map:byTime(r.bars),five:new Map()}))
  let active,unresolved,skipped=0,missing=0,coverage=0
  const start=under[0][0],cut=start+360*60
  for(const leg of series){
   for(let t=start;t<cut;t+=300){
    const a=Array.from({length:5},(_,i)=>leg.map.get(t+i*60))
    if(a.every(Boolean))leg.five.set(t,[t,a[0][1],Math.max(...a.map(b=>b[2])),Math.min(...a.map(b=>b[3])),a[4][4],a.reduce((v,b)=>v+b[5],0)])
   }
  }
  const result=()=>({date,trades,events,skipped,missing,coverage,unresolved})
  for(let t=start+1200;t<=cut;t+=60){
   if(active){
    const bar=active.leg.map.get(t)
    if(!bar||!bar[5]){unresolved=active.s;break}
    const hit=t===cut?[bar[1],'Time exit']:step(active,...bar.slice(1,5))
    if(hit){
     const {leg,...a}=active
     trades.push({...a,end:t,pnl:net(a,hit[0]),exit:hit[0]*(1-a.slip/100),reason:hit[1]})
     active=null
    }
    continue
   }
   if(t>=start+345*60||trades.length>=2||t-(trades.at(-1)?.end??0)<300)continue
   const spot=index.get(t-60),prev=index.get(t-120)
   if(!spot||!prev){missing++;continue}
   const side=spot[4]>prev[4]?'CE':'PE'
   const peers=series.filter(r=>r.side===side&&r.map.get(t-60)?.[6]>0)
   if(peers.length<2){missing++;continue}
   coverage++
   const move=Math.abs(spot[4]/prev[4]-1)
   if(move<.001)continue
   const peak=Math.max(...peers.map(r=>r.map.get(t-60)[6])),candidates=[]
   for(const leg of peers){
    const b=leg.map.get(t-60),p=leg.map.get(t-120)
    if(!p||!p[5]||!b[5]||b[6]<.8*peak||Math.abs(leg.strike/spot[4]-1)>.005)continue
    const rise=b[4]/p[4]-1
    if(rise<.10)continue
    const end=t-t%300
    const a=[4,3,2,1].map(n=>leg.five.get(end-n*300))
    if(!a.every(x=>x?.[5]>0)||b[4]<=a[3][2])continue
    const ratio=3*a[3][5]/(a[0][5]+a[1][5]+a[2][5])
    if(ratio>=1.5)candidates.push({leg,ratio,rise,greek:b[6]})
   }
   const pick=candidates.sort((a,b)=>b.rise-a.rise)[0]
   if(!pick)continue
   const {leg,ratio,rise,greek}=pick,entry=leg.map.get(t)
   if(!entry||!entry[5]){missing++;continue}
   const loss=trades.reduce((sum,a)=>sum+Math.max(0,-a.pnl),0)
   const planOne=gammaLot(entry[1],cfg.lot,cfg,loss)
   if(!planOne){skipped++;continue}
   const a={...planOne,t,s:leg.s,side,date,ratio,rise,greek,move}
   events.push(a)
   const hit=step(a,...entry.slice(1,5))
   if(hit)trades.push({...a,end:t,pnl:net(a,hit[0]),exit:hit[0]*(1-a.slip/100),reason:hit[1]})
   else active={...a,leg}
  }
  // Outcomes describe the underlying premium even after an early simulated exit.
  for(const a of trades){
   const leg=series.find(r=>r.s===a.s)
   const next=Array.from({length:10},(_,i)=>leg.map.get(a.t+i*60))
   a.returns=[1,3,5,10].map(n=>next.slice(0,n).every(b=>b?.[5]>0)?100*(next[n-1][4]/a.entry-1):null)
   a.max10=a.returns[3]===null?null:100*(Math.max(...next.map(b=>b[2]))/a.entry-1)
  }
  return result()
 }
 function gammaStats(trades){
  let pnl=0,peak=0,dd=0
  for(const a of trades){pnl+=a.pnl;peak=Math.max(peak,pnl);dd=Math.max(dd,peak-pnl)}
  const mean=values=>values.length?values.reduce((a,v)=>a+v,0)/values.length:null
  return {count:trades.length,pnl,dd,win:mean(trades.map(a=>a.pnl>0?100:0)),
   returns:[0,1,2,3].map(i=>mean(trades.map(a=>a.returns[i]).filter(Number.isFinite)))}
 }
 return {gammaReplay,gammaStats,gammaPlan,gammaExit,rules,series,nearest,regime,plan,step,net,replay,day}
})()
