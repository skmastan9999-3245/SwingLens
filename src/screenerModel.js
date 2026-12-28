import {clean} from './research.js'

export const fmt=(n,digits=2)=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('en-IN',{maximumFractionDigits:digits,minimumFractionDigits:digits}):'—'
export const stockName=s=>typeof s==='string'?s.replace(/^NSE:/,'').replace(/-EQ$/,''):''
export const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:NaN
export const symbolPattern=/^NSE:[A-Z0-9&._%-]{1,45}$/

export function indicators(bars){
  let e20,e50,g,l
  return bars.map((b,i)=>{
    e20=i?e20+(b.c-e20)*2/21:b.c
    e50=i?e50+(b.c-e50)*2/51:b.c
    const d=i?b.c-bars[i-1].c:0
    if(i===14){
      const ds=bars.slice(1,15).map((v,j)=>v.c-bars[j].c)
      g=avg(ds.map(v=>Math.max(v,0)))
      l=avg(ds.map(v=>Math.max(-v,0)))
    }else if(i>14){
      g=(g*13+Math.max(d,0))/14
      l=(l*13+Math.max(-d,0))/14
    }
    const p=bars.slice(Math.max(0,i-20),i)
    const w=bars.slice(Math.max(0,i-19),i+1)
    const vol=w.reduce((sum,v)=>sum+v.v,0)
    const priorVol=avg(p.map(v=>v.v))
    return {...b,e20,e50,
      vwap:vol?w.reduce((sum,v)=>sum+(v.h+v.l+v.c)/3*v.v,0)/vol:NaN,
      high:p.length===20?Math.max(...p.map(v=>v.h)):NaN,
      rel:p.length===20&&priorVol>0?b.v/priorVol:NaN,
      rsi:i<14?NaN:l===0?(g===0?50:100):100-100/(1+g/l)
    }
  })
}

export function rules(x){
  return x?[
    ['Price > EMA 20 > EMA 50',x.c>x.e20&&x.e20>x.e50,fmt(x.e20)+' / '+fmt(x.e50)],
    ['Price above VWAP 20',x.c>x.vwap,fmt(x.vwap)],
    ['RSI (14) between 50 and 70',x.rsi>=50&&x.rsi<=70,fmt(x.rsi)],
    ['Relative volume ≥ 1.5×',x.rel>=1.5,fmt(x.rel)+'×'],
    ['Above prior 20-day high',x.c>x.high,fmt(x.high)]
  ]:[]
}

export function browserPlan(bars){
  const b=bars.at(-1)
  if(bars.length<55)return null
  const entry=b.h,stop=Math.min(...bars.slice(-5).map(v=>v.l))
  return b.c>b.high&&b.rel>=1.5&&b.c>b.e20&&b.e20>b.e50&&stop>0&&entry>stop&&(entry-stop)/entry<=.1
    ?{strategy:'Daily momentum checklist',entry,stop,target:entry+2*(entry-stop),rewardRisk:2,date:b.date,source:'browser checklist'}
    :null
}

export function validateReport(report){
  if(!report||report.state!=='ready'||!Array.isArray(report.plans)||report.plans.length>50000||
     !Number.isFinite(Date.parse(report.generatedAt))||
     !Number.isInteger(report.symbols)||report.symbols<0||
     !Number.isInteger(report.symbolsWithHistory)||report.symbolsWithHistory<0||report.symbolsWithHistory>report.symbols)
    throw Error('Invalid runner scan report.')
  const plans=report.plans.map(p=>{
    if(!p||!symbolPattern.test(p.symbol)||typeof p.strategy!=='string'||!p.strategy.trim()||p.strategy.length>120||
       ![p.trigger,p.stop,p.target].every(Number.isFinite)||!(0<p.stop&&p.stop<p.trigger&&p.trigger<p.target))
      throw Error('Invalid trade plan in runner report.')
    const date=[p.date,p.asOf,p.signalDate].find(value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value))
    return {...p,date,entry:p.trigger,rewardRisk:(p.target-p.trigger)/(p.trigger-p.stop),source:'runner'}
  })
  return {...report,plans}
}
export function groupPlans(plans){
  const grouped=new Map()
  for(const p of plans){
    if(!grouped.has(p.symbol))grouped.set(p.symbol,[])
    grouped.get(p.symbol).push(p)
  }
  for(const ps of grouped.values())
    ps.sort((a,b)=>(b.relativeVolume??-1)-(a.relativeVolume??-1)||b.rewardRisk-a.rewardRisk||a.strategy.localeCompare(b.strategy))
  return grouped
}
export function decodeRunnerHistory(payload,symbol,from,to){
  if(!payload||payload.symbol!==symbol||!Array.isArray(payload.candles))throw Error('PC returned invalid selected-stock history.')
  return indicators(clean(payload.candles,from,to))
}
export function reportStatus(report,source,connection,now){
  if(!report)return {label:connection==='checking'?'Checking PC…':connection==='unpaired'?'PC not paired':'PC scan unavailable',tone:'muted'}
  const age=now-Date.parse(report.generatedAt)
  if(source==='import')return {label:'Imported snapshot',tone:'muted'}
  if(age< -30000||age>180000||connection!=='ready')return {label:'Stale PC snapshot',tone:'warning'}
  return {label:'PC scan received',tone:'success'}
}

export function validateLiveReport(payload){
  if(!payload||payload.provisional!==true||!Array.isArray(payload.quotes)||payload.quotes.length>25000)
    throw Error('Invalid provisional market report.')
  const report=validateReport(payload)
  const quotes=payload.quotes.filter(q=>q&&symbolPattern.test(q.symbol)&&Number.isFinite(q.price)&&q.price>0)
  const verifiedCount=Number.isInteger(payload.timestampVerified)?Math.min(quotes.length,Math.max(0,payload.timestampVerified)):payload.timestampVerified===true?quotes.length:0
  return {...report,quotes,timestampVerified:verifiedCount>0,verifiedCount}
}
