// Share each end-of-day rule between finalized plans and historical tests.
export const strategies={
  breakout:{name:'Daily momentum breakout',label:'Resistance days',lookback:55,volume:1.5,stop:2,reward:2.5,hold:30,
    rule:'Close above the highest high of the preceding lookback period with a surge in volume.'},
  pullback:{name:'EMA pullback',label:'Pullback EMA days',lookback:20,volume:1.1,stop:1.5,reward:2,hold:15,
    rule:'After a close above the chosen EMA, price touches that average and recovers to close above both the EMA and the previous high.'},
  sweep:{name:'Liquidity sweep reversal',label:'Support days',lookback:20,volume:1.25,stop:2,reward:2,hold:12,
    rule:'Price undercuts the previous support low and closes back above it, with a bullish candle closing in the top third of its range.'},
  base:{name:'Tight base breakout',label:'Base days',lookback:30,volume:1.8,stop:1.75,reward:3,hold:40,
    rule:'Close above a base whose high is at most 12% above its low. The preceding five sessions must average less volume than the preceding 20.'},
  quality:{name:'Quality trend breakout (experimental)',label:'Resistance days',lookback:55,volume:1.5,stop:1.5,reward:2,hold:15,
    rule:'55-session resistance breakout above rising EMA50/200, prior close above EMA50, close in upper 30% of its range, and no excessive extension or gap. Validate separately before using.'}
}
export function preset(strategy,current){
  const {lookback,volume,stop,reward,hold}=strategies[strategy]
  return {...current,strategy,lookback,volume,stop,reward,hold}
}
export const defaults={strategy:'breakout',lookback:55, volume:1.5, stop:2, reward:2.5, hold:30, capital:100000, risk:1, costs:20}
export const iso=t=>new Date(t).toISOString().slice(0,10)
export const shift=(d,n)=>iso(Date.parse(d)+n*86400000)
export function closedDay(now=Date.now()){
  const ist=new Date(now+19800000)
  let d=shift(iso(ist),ist.getUTCHours()<16?-1:0)
  while([0,6].includes(new Date(d).getUTCDay())) d=shift(d,-1)
  return d
}
export function config(input){
  const p={...defaults,...input}
  if(!Object.hasOwn(strategies,p.strategy))throw Error('Select a supported strategy.')
  for(const [k,min,max,int] of [['lookback',20,120,1],['volume',1,10],['stop',1,5],['reward',1,6],['hold',1,120,1],['capital',1000,1e10],['risk',.1,5],['costs',0,200]]){
    if(!Number.isFinite(p[k])||p[k]<min||p[k]>max||(int&&!Number.isInteger(p[k])))throw Error('Check '+k+' ('+min+' to '+max+').')
  }
  return p
}
export function clean(rows,from,to){
  const out=new Map()
  for(const row of rows){
    if(!Array.isArray(row)||row.length!==6||row.some(x=>x===null||x==='')) throw Error('Incomplete candle')
    let [date,o,h,l,c,v]=row
    if(typeof date==='number')date=iso(date*1000+19800000)
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||iso(date)!==date)throw Error('Invalid price date')
    if(date<from||date>to)continue
    ;[o,h,l,c,v]=[o,h,l,c,v].map(Number)
    if(![o,h,l,c,v].every(Number.isFinite)||l<=0||v<0||l>Math.min(c,o)||h<Math.max(c,o))throw Error('Invalid OHLCV')
    out.set(date,{date,o,h,l,c,v})
  }
  return Array.from(out.values()).sort((a,b)=>a.date.localeCompare(b.date))
}
const money=n=>Math.round(n*100)/100
export function study(symbol,bars,input){
  const p=config(input)
  const plans=new Map()
  let fast=0,slow=0,atr=0,vol=0,turnover=0,reset=0,screen=null
  const highs=[],lows=[]
  let average=0,shortVolume=0
  for(let i=0;i<bars.length;i++){
    const b=bars[i],prev=bars[i-1]?.c??b.c
    // Pause after large discontinuities until a new trend has formed.
    if(i && (Math.abs(b.o/prev-1)>.35||Date.parse(b.date)-Date.parse(bars[i-1].date)>12*86400000))reset=i
    if(i===reset){average=fast=slow=b.c;atr=b.h-b.l}
    const priorAverage=average,priorFast=fast
    average+=(b.c-average)*2/(p.lookback+1)
    fast+=(b.c-fast)*2/51
    slow+=(b.c-slow)*2/201
    atr+=(Math.max(b.h-b.l,Math.abs(b.h-prev),Math.abs(b.l-prev))-atr)/14
    while(highs.length&&highs[0]<i-p.lookback)highs.shift()
    while(lows.length&&lows[0]<i-p.lookback)lows.shift()
    const high=bars[highs[0]]?.h,low=bars[lows[0]]?.l
    const level=p.strategy==='sweep'?low:p.strategy==='pullback'?average:high
    const rv=vol>0?b.v*20/vol:0
    const trend=i-reset>=199 && b.c>fast && fast>slow && turnover/20>=50000000
    const trigger=p.strategy==='pullback'?
      prev>priorAverage&&b.l<=average&&b.c>average&&b.c>bars[i-1]?.h:
      p.strategy==='sweep'?
      b.l<low&&b.c>low&&b.c>b.o&&b.c>=b.h-(b.h-b.l)/3:
      p.strategy==='base'?
      b.c>high&&high<=low*1.12&&shortVolume*4<vol:p.strategy==='quality'?
      b.c>high&&prev>priorFast&&fast>priorFast&&b.h>b.l&&b.c>=b.h-(b.h-b.l)*.3&&b.c/fast<=1.12&&b.o/prev<=1.03:b.c>high
    if(trend && trigger && rv>=p.volume && atr>0 && p.stop*atr/b.c<=(p.strategy==='quality'?.06:.10) && b.c>0){
      const entry=money(b.c),sl=money(entry-p.stop*atr),target=money(entry+p.reward*(entry-sl))
      if(entry>sl&&sl>0)plans.set(b.date,{symbol,date:b.date,entry,sl,target,level,rv})
    }
    while(highs.length&&bars[highs.at(-1)].h<=b.h)highs.pop()
    highs.push(i)
    while(lows.length&&bars[lows.at(-1)].l>=b.l)lows.pop()
    lows.push(i)
    shortVolume+=b.v-(bars[i-5]?.v??0)
    vol+=b.v-(bars[i-20]?.v??0)
    turnover+=b.c*b.v-(i>=20?bars[i-20].v*bars[i-20].c:0)
    if(i===bars.length-1&&i-reset>=252){
      const year=b.c/bars[i-252].c-1,half=b.c/bars[i-126].c-1
      const off=b.c/Math.max(...bars.slice(-252).map(x=>x.h))-1
      if(trend && year>=.4 && half>=.15 && off>=-.15)
        screen={symbol,date:b.date,close:b.c,year,half,off,turnover:turnover/20}
    }
  }
  return {plans,screen}
}

// Enter with a buy limit on the next session only. Reserve all capital before
// processing sales. Each date uses only the previous close for ranking and sizing.
export function simulate(series,input,start,end) {
  const portfolio=createSimulation(input,start,end)
  portfolio.add(series)
  return portfolio.finish()
}

// Keep just the bars needed for possible fills. A five-year NSE study can then
// process one batch at a time without holding every stock in browser memory.
export function createSimulation(input,start,end) {
  const p=config(input)
  if(!start||start>=end)throw Error('Choose a valid date range.')
  const fee=p.costs/10000
  let cash=p.capital,equity=cash,peak=cash,dd=0,eligible=0,skipped=0
  const positions=new Map(),trades=[],curve=[],latest=[],leaders=[],calendar=new Set(),events=new Map()
  const seen=new Set()
  function add(series){
    for(const [symbol,raw] of Object.entries(series)){
      if(seen.has(symbol))continue
      seen.add(symbol)
      const bars=raw.filter(x=>x.date<=end)
      if(!bars.length || bars.at(-1).date<start)continue
      const {plans,screen}=study(symbol,bars,p)
      if(bars.length>=200)eligible++
      if(screen)leaders.push(screen)
      const last=plans.get(bars.at(-1).date)
      if(last)latest.push(last)
      for(let i=0;i<bars.length;i++){
        const b=bars[i]
        if(b.date<start)continue
        calendar.add(b.date)
        const order=plans.get(bars[i-1]?.date)
        if(order){
          if(!events.has(b.date))events.set(b.date,[])
          events.get(b.date).push({order,i,window:bars.slice(i,i+p.hold)})
        }
      }
    }
  }
  function finish(){
    const dates=[...calendar].sort()
    if(!dates.length)throw Error('No daily prices in this period. Check the dates and data source.')
    if(!eligible)throw Error('At least 200 completed daily candles are needed for trend confirmation.')
    for(let n=0;n<dates.length;n++){
      const d=dates[n]
      const orders=events.get(d)||[]
      orders.sort((a,b)=>b.order.rv-a.order.rv||a.order.symbol.localeCompare(b.order.symbol))
      for(const {order:q,i,window} of orders){
        const b=window[0]
        if(n>0&&q.date!==dates[n-1] || Date.parse(d)-Date.parse(q.date)>7*86400000)continue
        if(positions.has(q.symbol)||b.o<=q.sl||b.l>q.entry)continue
        const entry=Math.min(q.entry,b.o)
        const qty=Math.floor(Math.min(equity*p.risk/100/(q.entry-q.sl+fee*(q.entry+q.sl)),
          Math.min(cash,equity/5)/(q.entry*(1+fee))))
        if(qty<1||positions.size>=5){skipped++;continue}
        const basis=qty*entry*(1+fee)
        cash-=basis
        positions.set(q.symbol,{...q,signal:q.date,opened:d,entry,basis,qty,i,window,held:0,mark:entry})
      }
      for(const [s,pos] of positions){
        const b=pos.window[pos.held]
        if(!b||b.date!==d)continue
        pos.i++;pos.held++;pos.mark=b.c
        let price,reason
        if(b.l<=pos.sl){price=Math.min(pos.sl,b.o);reason='Stop'}
        else if(b.h>=pos.target&&(pos.held>1||b.o<=pos.entry||b.c>=pos.target)){
          price=pos.target;reason='Target'
        }else if(pos.held>=p.hold || n===dates.length-1){
          price=b.c;reason=pos.held>=p.hold?'Time':'Period end'
        }
        if(reason){
          const net=pos.qty*price*(1-fee)
          cash+=net
          const {window,...trade}=pos
          trades.push({...trade,exit:price,closed:d,reason,pnl:net-pos.basis})
          positions.delete(s)
        }
      }
      equity=cash+[...positions.values()].reduce((t,v)=>t+v.qty*v.mark*(1-fee),0)
      peak=Math.max(peak,equity);dd=Math.min(dd,equity/peak-1)
      curve.push({date:d,equity})
    }
    const win=trades.filter(t=>t.pnl>0),loss=trades.filter(t=>t.pnl<0)
    const days=(Date.parse(dates.at(-1))-Date.parse(dates[0]))/86400000
    const sum=a=>a.reduce((t,v)=>t+v.pnl,0)
    return {start:dates[0],end:dates.at(-1),eligible,skipped,curve,latest:latest.filter(q=>q.date===dates.at(-1)),
      leaders:leaders.filter(q=>q.date===dates.at(-1)).sort((a,b)=>b.year-a.year),trades,
      equity,dd,open:positions.size,net:equity/p.capital-1,
      winRate:trades.length?win.length/trades.length:null,profitFactor:loss.length?sum(win)/-sum(loss):null,
      cagr:days>=365?(equity/p.capital)**(365.25/days)-1:null}
  }
  return {add,finish}
}
