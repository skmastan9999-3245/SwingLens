// Only Dhan's public instrument list, profile check, daily bars and market snapshots.
// User authorization is passed per request. No session store, proxy URLs or order API.
const url='https://api.dhan.co/v2/'
const respond=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const fail=(error,status=400)=>respond({error},status)
const dateIST=ms=>new Date(ms+19800000).toISOString().slice(0,10)
const validID=id=>typeof id==='string' && /^[1-9][0-9]{0,8}$/.test(id)
const fields=line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(s=>s.replaceAll('"','').trim().toUpperCase())
async function instruments(endpoint,fetcher){
 const res=await fetcher(endpoint,{redirect:'error',signal:AbortSignal.timeout(20000)})
 if(!res.ok||!res.body)throw Error()
 const reader=res.body.getReader(), decoder=new TextDecoder()
 const index=new Map()
 let tail='',col=null
 try{
  while(true){
   const {done,value}=await reader.read()
   const lines=(tail+decoder.decode(value,{stream:!done})).split('\n')
   tail=done?'':lines.pop()
   if(tail.length>50000)throw Error()
   for(const line of lines){
    if(!line.trim())continue
    if(!col){
     const h=fields(line),find=(...a)=>h.findIndex(x=>a.includes(x))
     col=[find('SEM_EXM_EXCH_ID','EXCH_ID'),find('SEM_INSTRUMENT_NAME','INSTRUMENT'),find('SEM_SERIES','SERIES'),find('SEM_TRADING_SYMBOL','TRADING_SYMBOL','SYMBOL_NAME'),find('SEM_SMST_SECURITY_ID','SECURITY_ID')]
     if(col.includes(-1))throw Error()
     continue
    }
    if(!line.includes('EQUITY')||!line.includes('NSE'))continue
    const arr=fields(line),[ex,kind,series,s,id]=col.map(i=>arr[i])
    if(ex!=='NSE'||kind!=='EQUITY'||series!=='EQ'||!validID(id)||!s||!/^[A-Z0-9&_.-]{1,35}$/.test(s))continue
    index.set(s,index.has(s)&&index.get(s)!==id?null:id)
   }
   if(done)break
  }
 }finally{await reader.cancel().catch(()=>{})}
 if(!index.size)throw Error()
 return index
}
let directory
async function lookUp(symbols,fetcher){
 if(!directory||directory.expires<Date.now()){
   const values=await instruments(url+'instrument/NSE_EQ',fetcher)
    .catch(()=>instruments('https://images.dhan.co/api-data/api-scrip-master.csv',fetcher))
   directory={values,expires:Date.now()+1800000}
 }
 return symbols.map(s=>({s,id:directory.values.get(s)||null}))
}
export function bars(raw,now){
 const d=raw?.data||raw,out=new Map()
 if(!Array.isArray(d?.timestamp))return []
 for(let i=0;i<d.timestamp.length;i++){
  let ms=Number(d.timestamp[i])
  if(ms<1e11)ms*=1000
  if(!Number.isFinite(ms)||ms<1e12||ms>now)continue
  let date=dateIST(ms),o=+d.open?.[i],h=+d.high?.[i],l=+d.low?.[i],c=+d.close?.[i],v=+d.volume?.[i]
  // Drop the current unfinished candle. The screen can overlay a separately timed snapshot.
  if(date===dateIST(now)&&new Date(now+19800000).getUTCHours()<16)continue
  if(l>0&&v>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&isFinite(h+v))out.set(date,{date,o,h,l,c,v})
 }
 return [...out.values()].sort((x,y)=>x.date.localeCompare(y.date))
}
export function quote(q,now){
 if(!q)return
 let s=String(q.last_trade_time||'').trim()
 let time=/^\d{10}(\d{3})?$/.test(s)?+s*(s.length===10?1000:1):Date.parse(s.replace(' ','T')+(/Z$|[+-]\d\d:?\d\d$/.test(s)?'':'+05:30'))
 let o=+q.ohlc?.open,h=+q.ohlc?.high,l=+q.ohlc?.low,v=+q.volume,c=+q.last_price,avg=+q.average_price
 if(!Number.isFinite(time)||time<1e12||time>now+30000||!(v>0&&l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&isFinite(h+v)))return
 return {o,h,l,c,v,time,date:dateIST(time),avg:avg>=l&&avg<=h?avg:null}
}
export async function handle(req,identified,fetcher=fetch){
 if(!identified)return fail('Sign in to this private site and retry.',401)
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json'||req.headers.get('x-swinglens')!=='1')return fail('Use the private SwingLens app.',403)
 if(Number(req.headers.get('content-length'))>10000)return fail('Request too large.')
 const input=await req.json().catch(()=>null)
 if(!input)return fail('Invalid request.')
 const {action,token,symbols,id,ids,client}=input
 if(action==='resolve'){
  if(!Array.isArray(symbols)||!symbols.length||symbols.length>30||symbols.some(s=>typeof s!=='string'||!/^[A-Z0-9&_.-]{1,35}$/.test(s)))return fail('Use 1–30 NSE symbols.')
  try{return respond({mapping:await lookUp(symbols,fetcher)})}catch{return fail('Dhan symbol directory unavailable. Retry in a moment.',502)}
 }
 if(typeof token!=='string'||!/^[a-zA-Z0-9._~-]{20,6000}$/.test(token))return fail('Check your DhanHQ access token.')
 let path,payload,headers={'access-token':token,Accept:'application/json'}
 const now=Date.now()
 if(action==='verify')path='profile'
 else if(action==='history'&&validID(id)){
  path='charts/historical'
  payload={securityId:id,exchangeSegment:'NSE_EQ',instrument:'EQUITY',expiryCode:0,oi:false,fromDate:dateIST(now-2*366*86400000),toDate:dateIST(now+86400000)}
 }else if(action==='quotes'&&typeof client==='string'&&/^\d{1,20}$/.test(client)&&Array.isArray(ids)&&ids.length&&ids.length<=30&&ids.every(validID)){
  path='marketfeed/quote';headers['client-id']=client;payload={NSE_EQ:ids.map(Number)}
 }else return fail('Invalid data request.')
 if(payload)headers['Content-Type']='application/json'
 try{
  const r=await fetcher(url+path,{method:payload?'POST':'GET',headers,body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'})
  const d=await r.json().catch(()=>null)
  if(!r.ok||!d||d.status==='failure'){
   const code=String(d?.errorCode||d?.errorType||Object.keys(d?.data||{})[0]||'')
   if(['DH-902','806'].includes(code))return fail('Dhan Data API access is inactive. Check your plan in Dhan Web.',403)
   if(r.status===429||['DH-904','805'].includes(code))return fail('Dhan rate limit reached. Please wait and retry.',429)
   if(r.status===401||['DH-901','807','808','809'].includes(code))return fail('Dhan did not accept the token. Check expiry in Dhan Web.',401)
   if(r.status===403)return fail('Dhan denied access. Check the token and Data API plan.',403)
   return fail('Dhan could not return '+(action==='verify'?'account status':action)+'. Check Dhan Web and try again.',502)
  }
  if(action==='verify'){
   const p=d.data||d,clientId=String(p.dhanClientId??p.clientId??'')
   if(!/^\d{1,20}$/.test(clientId))return fail('Could not verify the Dhan client ID.',401)
   if(/^(inactive|expired|not subscribed|disabled)$/i.test(String(p.dataPlan).trim()))return fail('Dhan reports no active data plan. Check Data APIs in Dhan Web.',403)
   return respond({client:clientId})
  }
  if(action==='history')return respond({bars:bars(d,now)})
  return respond({quotes:ids.map(id=>({id,bar:quote(d.data?.NSE_EQ?.[id],Date.now())||null}))})
 }catch{return fail('Dhan could not be reached. Check the connection and retry.',502)}
}
