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
 return {rules,series,nearest,regime,plan,step,net,replay,day}
})()
