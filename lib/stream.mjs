import {DataSocket} from 'fyers-web-sdk-v3/HSM/datasocket.min.js'
let choose=null
self.onmessage=({data})=>{
 if(data.action==='subscribe'){choose?.(data.ids);return}
 const {app,token,ids}=data
 const socket=DataSocket.getInstance(app+':'+token)
 const symbols=ids.map(id=>'NSE:'+id+'-EQ')
 const lookup=new Set(symbols),last=new Map()
 // Amortize worker messages without discarding intra-candle highs or lows.
 let buffer=[],timer=null,ended=false
 const flush=()=>{
  clearTimeout(timer);timer=null
  const ticks=buffer.filter(t=>lookup.has('NSE:'+t.id+'-EQ'))
  buffer=[]
  if(ticks.length)self.postMessage({ticks})
 }
 const limited=e=>/(symbol|subscription).{0,40}(limit|exceed|maximum)|(maximum|limit|exceed).{0,40}(symbol|subscription)/i.test(String(e?.message||e?.msg||e||''))
 const end=err=>{
  if(ended)return
  ended=true;clearTimeout(timer)
  self.postMessage({status:limited(err)?'limit':[429,-429,-360].includes(Number(err?.code))?'quota':'stopped'})
  self.close()
 }
 let online=false,wanted=symbols,changing=false
 async function change(){
  if(changing||!online)return
  changing=true
  try{
   let target
   do{
    target=wanted
    const next=new Set(target)
    const drop=[...lookup].filter(s=>!next.has(s)),add=target.filter(s=>!lookup.has(s))
    if(drop.length)await socket.unsubscribe(drop,false,1)
    for(const s of drop){lookup.delete(s);last.delete(s)}
    if(add.length)await socket.subscribe(add,false,1)
    for(const s of add)lookup.add(s)
   }while(wanted!==target)
  }catch(e){end(e)}
  finally{changing=false}
 }
 choose=next=>{
  if(!Array.isArray(next)||!next.length||next.length>symbols.length)return
  wanted=[...new Set(next.map(id=>'NSE:'+id+'-EQ'))]
  change()
 }
 socket.on('connect',async()=>{
  try{
   await socket.subscribe(symbols,false,1)
   socket.mode(socket.FullMode,1)
   online=true;self.postMessage({status:'waiting'});change()
  }catch(e){end(e)}
 })
 socket.on('message',m=>{
  for(let v of Array.isArray(m)?m:[m]){
   if([429,-429,-360].includes(+v?.code)||!v?.symbol&&limited(v))return end(v)
   if(!lookup.has(v?.symbol))continue
   // Some messages contain only changed fields. Do not timestamp an old price
   // from a heartbeat, and do not combine different trading sessions.
   const before=last.get(v.symbol)
   if(!v.ltp&&!v.last_traded_time)continue
   const raw=Number(v.last_traded_time||before?.last_traded_time),time=raw<1e11?raw*1000:raw
   const date=new Date(time+19800000)
   if(!Number.isFinite(time)||time<Date.now()-120000||time>Date.now()+30000||before&&before.ms>time)continue
   const day=date.toISOString().slice(0,10)
   if(day!==new Date(Date.now()+19800000).toISOString().slice(0,10))continue
   v={...(before?.day===day?before:{}),...v,day,ms:time}
   last.set(v.symbol,v)
   const o=+v.open_price,h=+v.high_price,l=+v.low_price,c=+v.ltp,avg=+v.avg_trade_price,vol=+v.vol_traded_today
   if(!Number.isFinite(time)||time<Date.now()-120000||time>Date.now()+30000||!(l>0&&vIsOK(o,h,l,c,vol)))continue
   if(before?.ms===time&&+before.ltp===c&&+before.vol_traded_today===vol&&+before.high_price===h&&+before.low_price===l&&+before.open_price===o)continue
   buffer.push({id:v.symbol.slice(4,-3),bar:{date:day,o,h,l,c,v:vol,avg:avg>=l&&avg<=h?avg:null,time}})
   if(buffer.length>=256)flush()
   else timer??=setTimeout(flush,80)
  }
 })
 socket.on('error',end);socket.on('close',end)
 socket.connect()
}
function vIsOK(o,h,l,c,v){return h>=Math.max(o,c)&&l<=Math.min(o,c)&&v>0&&isFinite(h+v)}
