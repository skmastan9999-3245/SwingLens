import {seal,openRecord,validId,removeKey} from './fyers-resume.mjs'
import { bars,quote } from './dhan.mjs'
const root='https://api-t1.fyers.in/'
const dateIST=ms=>new Date(ms+19800000).toISOString().slice(0,10)
const valid=t=>typeof t==='string'&&/^[a-zA-Z0-9._~-]{15,6000}$/.test(t)
const symbol=s=>typeof s==='string'&&/^[A-Z0-9&_.-]{1,35}$/.test(s)
const appId=a=>typeof a==='string'&&/^[A-Za-z0-9_-]{5,60}-[0-9]{2,4}$/.test(a)
const reply=(data,status=200,cookie='')=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...(cookie?{'Set-Cookie':cookie}:{})}})
const fail=(error,status=400)=>reply({error},status)
const stateCookie=(key,ttl)=>'__Host-swingstate='+key+'; HttpOnly; Path=/; Secure; Max-Age='+ttl+'; SameSite=Lax'
// Preserve distinct candles within an IST session and exclude the unfinished bar.
export function intradayBars(candles,minutes,now){
 const series=new Map()
 for(const point of Array.isArray(candles)?candles:[]){
  if(!Array.isArray(point)||point.length<6)continue
  let [time,o,h,l,c,v]=point.map(Number)
  if(time<1e11)time*=1000
  if(!Number.isFinite(time)||time<now-22*86400000||time+minutes*60000>now)continue
  if(!(l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c)&&v>=0&&Number.isFinite(h+v)))continue
  series.set(time,{time,date:dateIST(time),o,h,l,c,v})
 }
 return [...series.values()].sort((a,b)=>a.time-b.time)
}
export async function fyers(req,user,fetcher=fetch){
 if(!user)return fail('Sign in to SwingLens and retry.',401)
 const origin=new URL(req.url).origin
 if(req.method!=='POST'||req.headers.get('origin')!==origin||req.headers.get('content-type')!=='application/json'||req.headers.get('x-swinglens')!=='1')return fail('Use this private site to connect.',403)
 if(Number(req.headers.get('content-length'))>12000)return fail('Request too large.')
 const input=await req.json().catch(()=>null)
 if(!input||!appId(input.app))return fail('Enter the full FYERS App ID, including its numeric suffix.')
 const {action,app,token,id,ids,state,code,secret}=input
 const now=Date.now()
 if(action==='forget'&&validId(input.id))return reply({ok:true},200,removeKey(input.id))
 if(action==='resume'){
  const value=await openRecord(req.headers.get('cookie'),input.record,user,app,now)
  if(!value||!valid(value.token))return fail('Your FYERS session has ended. Please sign in again.',401)
  return reply(value)
 }
 if(action==='start'){
  const nonce=crypto.randomUUID().replaceAll('-','')
  const params=new URLSearchParams({client_id:app,redirect_uri:origin+'/fyers-return',response_type:'code',state:nonce,nonce:crypto.randomUUID()})
  return reply({url:root+'api/v3/generate-authcode?'+params,state:nonce},200,stateCookie(nonce+'.'+app,600))
 }
 let path,headers={Accept:'application/json'},body
 if(action==='exchange'){
  if(typeof state!=='string'||!/^[a-f0-9]{32}$/.test(state)||!req.headers.get('cookie')?.split(/;\s*/).includes('__Host-swingstate='+state+'.'+app))return fail('Login expired or state did not match. Start FYERS sign-in again.',403)
  if(!valid(code)||typeof secret!=='string'||secret.length<4||secret.length>256)return fail('Check the FYERS App Secret or sign in again.')
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(app+':'+secret))
  const appIdHash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
  body=JSON.stringify({grant_type:'authorization_code',appIdHash,code})
  path='api/v3/validate-authcode';headers['Content-Type']='application/json'
 }else{
  if(!valid(token))return fail('Please sign in to FYERS again.',401)
  headers.Authorization=app+':'+token
  if(action==='quotes'&&Array.isArray(ids)&&ids.length&&ids.length<=(input.prime===true?500:50)&&ids.every(symbol)){
   const symbols=ids.map(s=>'NSE:'+s+'-EQ')
   if(ids.length>50){path='data/quotes';body=JSON.stringify({symbols});headers['Content-Type']='application/json'}
   else path='data/quotes?'+new URLSearchParams({symbols:symbols.join(',')})
  }else if(action==='history'&&symbol(id)){
   const resolution=String(input.resolution??'D')
   if(!['D','5','15'].includes(resolution))return fail('Choose 5m, 15m or daily candles.')
   const lastDay=input.endDay??dateIST(now)
   if(typeof lastDay!=='string'||!/^\d{4}-\d\d-\d\d$/.test(lastDay)||!Number.isFinite(Date.parse(lastDay))||
      new Date(lastDay).toISOString().slice(0,10)!==lastDay||lastDay<'2002-01-01'||lastDay>dateIST(now)||
      input.endDay!==undefined&&(resolution!=='D'||input.benchmark===true))return fail('Choose a valid daily chart date through today.')
   const dates=resolution==='D'?{date_format:'1',range_from:new Date(Date.parse(lastDay)-360*86400000).toISOString().slice(0,10),range_to:lastDay}:
    {date_format:'0',range_from:String(Math.floor(now/1000)-21*86400),range_to:String(Math.floor(now/60000)*60-1)}
   path='data/history?'+new URLSearchParams({symbol:input.benchmark===true?'NSE:NIFTY50-INDEX':'NSE:'+id+'-EQ',resolution,...dates,cont_flag:'0'})
  }else return fail('Check the NSE symbols and your plan limits.')
 }
 try{
  // FYERS quotes expose today's date even when they repeat a prior session.
  // Only create an intraday candle if the NSE cash segment is trading.
  if(action==='quotes'){
   const statusResponse=await fetcher(root+'data/marketStatus',{headers,redirect:'error',signal:AbortSignal.timeout(7000)})
   const status=await statusResponse.json().catch(()=>null)
   if(statusResponse.status===429||[429,-429,-360].includes(+status?.code))return fail('FYERS data limit reached. Wait a minute before trying again.',429)
   if(statusResponse.status===401||[-8,-15,-16,-17].includes(+status?.code))return fail('Please sign in to FYERS again.',401)
   const market=statusResponse.ok&&Array.isArray(status?.marketStatus)?status.marketStatus.find(m=>Number(m.exchange)===10&&Number(m.segment)===10&&m.market_type==='NORMAL'):null
   if(market?.status!=='OPEN')return reply({quotes:[],market:market?.status?'closed':'unknown'})
  }
  const r=await fetcher(root+path,{method:body?'POST':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(15000)})
  const d=await r.json().catch(()=>null)
  if(!r.ok||d?.s!=='ok'){
   if(r.status===429||[429,-429,-360].includes(+d?.code))return fail('FYERS data limit reached. Wait a minute before trying again.',429)
   if(action==='exchange')return fail('FYERS could not verify the app. Check its secret and sign in again.',401)
   if(r.status===401||[-8,-15,-16,-17].includes(+d?.code))return fail('FYERS session expired or invalid. Sign in again.',401)
   if(+d?.code===-300||d?.s==='no_data')return fail('No history for this symbol.',404)
   return fail('FYERS could not return market data. Check access in your API dashboard and retry.',502)
  }
  if(action==='exchange'){
   if(!valid(d.access_token))return fail('FYERS did not return a usable access token.',502)
   const {record,header}=await seal(d.access_token,user,app,now)
  const out=reply({token:d.access_token,record},200,stateCookie('',0))
  out.headers.append('Set-Cookie',header)
  return out
  }
  if(action==='history'){
   if(['5','15'].includes(String(input.resolution)))return reply({bars:intradayBars(d.candles,Number(input.resolution),now)})
   if(!Array.isArray(d.candles))return fail('No history for this symbol.',404)
   if(input.benchmark===true){
    const closes=d.candles.filter(row=>Array.isArray(row)&&Number.isFinite(row[0])&&row[0]>0&&row[0]<=now/1000&&Number.isFinite(row[4])&&row[4]>0)
      .map(row=>({date:dateIST(row[0]*1000),c:row[4]}))
      .filter(row=>row.date<dateIST(now)||new Date(now+19800000).getUTCHours()>=16)
    return reply({bars:closes})
   }
   const cols=['timestamp','open','high','low','close','volume']
   return reply({bars:bars(Object.fromEntries(cols.map((k,i)=>[k,d.candles.map(c=>c[i])])),now)})
  }
  const quotes=ids.map(id=>{
   const v=d.d?.find(x=>x.n==='NSE:'+id+'-EQ'&&x.s==='ok')?.v
   const bar=v?quote({last_trade_time:v.tt,last_price:v.lp,ohlc:{open:v.open_price,high:v.high_price,low:v.low_price},volume:v.volume,average_price:v.atp},Date.now()):null
   // FYERS tt can be the session date rather than a precise tick time.
   if(bar?.date!==dateIST(now))return {id,bar:null}
   if(bar){delete bar.time;bar.checked=Date.now()}
   return {id,bar:bar||null}
  })
  return reply({quotes,market:'open'})
 }catch{return fail('FYERS did not respond. Please try again.',502)}
}
