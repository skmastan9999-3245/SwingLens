import {clean,shift} from './research.js'

export function priceProfile(symbol,bars){
  if(!bars.length)return null
  let reset=0,fast=bars[0].c,slow=fast
  for(let i=1;i<bars.length;i++){
    const b=bars[i],prev=bars[i-1]
    if(Math.abs(b.o/prev.c-1)>.35||Date.parse(b.date)-Date.parse(prev.date)>12*86400000){
      reset=i;fast=slow=b.c
    }else{
      fast+=(b.c-fast)*2/51
      slow+=(b.c-slow)*2/201
    }
  }
  const last=bars.at(-1),n=bars.length
  if(n-reset<253)return {symbol,date:last.date,sessions:n-reset,eligible:false}
  const year=last.c/bars[n-253].c-1,half=last.c/bars[n-127].c-1
  const off=last.c/Math.max(...bars.slice(-252).map(b=>b.h))-1
  const turnover=bars.slice(-20).reduce((sum,b)=>sum+b.c*b.v,0)/20
  return {symbol,date:last.date,sessions:n-reset,eligible:true,close:last.c,year,half,off,turnover,
    qualifies:year>=.4&&half>=.15&&off>=-.15&&last.c>fast&&fast>slow&&turnover>=50000000}
}

// Retain one profile per symbol, not the full NSE history in browser memory.
export function createGrowthScreen(to){
  const profiles=new Map()
  let invalid=0,empty=0
  const from=shift(to,-1100)
  function add(series,raw=true){
    for(const [symbol,data] of Object.entries(series)){
      if(!/^NSE:[A-Z0-9&._%-]{1,45}$/.test(symbol)||symbol.endsWith('-INDEX')||profiles.has(symbol))continue
      try{
        const bars=clean(raw?data:data.map(b=>[b.date,b.o,b.h,b.l,b.c,b.v]),from,to)
        const profile=priceProfile(symbol,bars)
        if(profile)profiles.set(symbol,profile)
        else {profiles.set(symbol,null);empty++}
      }catch{profiles.set(symbol,null);invalid++}
    }
  }
  function finish(){
    const values=[...profiles.values()].filter(Boolean)
    const date=values.map(p=>p.date).sort().at(-1)||null
    const same=values.filter(p=>p.date===date)
    const eligible=same.filter(p=>p.eligible)
    return {date,tested:profiles.size,eligible:eligible.length,older:values.length-same.length,
      insufficient:same.length-eligible.length,invalid,empty,rows:eligible.filter(p=>p.qualifies).sort((a,b)=>b.year-a.year)}
  }
  return {add,finish,from}
}
