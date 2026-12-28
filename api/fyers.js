// Vercel market-data gateway. Never send broker credentials to Supabase or app JS.
import {randomBytes,createHash} from 'node:crypto'
import {handoffTarget,sealFyersSession} from '../server/fyersHandoff.js'

const origin = 'https://swinglens-two.vercel.app'
const upstream = 'https://api-t1.fyers.in'
const flow = '__Host-sl-flow', session = '__Host-sl-fyers'
const clientPattern = /^[A-Za-z0-9]{3,32}-[0-9]{3}$/
const symbolPattern = /^NSE:[A-Z0-9&._%-]{1,45}$/
const invalid = [-8, -15, -16, -17]
function cookie(name, value, ttl, policy='Strict') {
  const data = value ? Buffer.from(JSON.stringify(value)).toString('base64url') : ''
  if (data.length > 3900) throw Error('Too large')
  return name+'='+data+'; Max-Age='+ttl+'; Path=/; HttpOnly; Secure; SameSite='+policy
}
function read(req, name) {
  try {
    const part = (req.headers.cookie || '').split(/;\s*/).find(p=>p.startsWith(name+'='))
    return JSON.parse(Buffer.from(part.slice(name.length+1),'base64url').toString())
  } catch { return null }
}
function timed(url, init={}) {
  return fetch(url,{...init, redirect:'error',cache:'no-store',signal:AbortSignal.timeout(14000)})
}
async function member(req) {
  const base = process.env.VITE_SUPABASE_URL
  const apikey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  const authorization = req.headers.authorization || ''
  if (!/^Bearer [\w.-]+$/.test(authorization) || !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) || !apikey) return
  const headers = {apikey,authorization}
  const profile = await timed(base+'/auth/v1/user',{headers})
  if (!profile.ok) return
  const {id} = await profile.json()
  if (!/^[a-f0-9-]{36}$/i.test(id)) return
  const record = await timed(base+'/rest/v1/app_users?select=user_id&user_id=eq.'+id+'&limit=1',{headers})
  if (record.ok && (await record.json())[0]?.user_id === id) return id
}
async function callback(req,res) {
  const pending = read(req,flow)
  const clear = cookie(flow,null,0,'Lax')
  res.setHeader('Set-Cookie',clear)
  let result = 'failed'
  try {
    const {auth_code,state} = req.query
    if (typeof auth_code !== 'string' || !auth_code || auth_code.length > 6000 ||
        !pending || typeof state !== 'string' || !state || state !== pending.state ||
        !(pending.expires > Date.now()) || !clientPattern.test(pending.app)) throw Error()
    const response = await timed(upstream+'/api/v3/validate-authcode',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({grant_type:'authorization_code',appIdHash:pending.hash,code:auth_code})
    })
    const token = (await response.json()).access_token
    if (!response.ok || typeof token !== 'string' || !token || /\s/.test(token)) throw Error()
    res.setHeader('Set-Cookie',[clear,cookie(session,{uid:pending.uid,app:pending.app,token,loginId:randomBytes(16).toString('hex')},86400)])
    result = 'verified'
  } catch { /* Never echo provider responses, codes, tokens or URLs. */ }
  res.statusCode = 303
  res.setHeader('Location',origin+'/?broker='+result)
  res.end()
}
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  res.setHeader('Referrer-Policy','no-referrer')
  const send = (status, body)=>res.status(status).json(body)
  if (req.headers.host !== new URL(origin).host) return send(403,{error:'Use the production SwingLens address.'})
  if (req.method==='GET') return callback(req,res)
  if (req.method!=='POST' || req.headers.origin!==origin ||
      !/^application\/json(\s*;|$)/i.test(req.headers['content-type']||'')) return send(403,{error:'Invalid origin'})
  const {action,app,hash,symbol,from,to,challenge,publicKey} = req.body || {}
  try {
    if (action==='disconnect') {
      res.setHeader('Set-Cookie',[cookie(session,null,0),cookie(flow,null,0,'Lax')])
      return send(200,{connected:false})
    }
    const uid=await member(req)
    if (!uid) return send(403,{error:'Sign in to an approved SwingLens account.'})
    if (action==='connect') {
      if (typeof app!=='string'||!clientPattern.test(app)||!/^([a-f0-9]{64})$/.test(hash))
        return send(400,{error:'Check the FYERS App ID and secret.'})
      const state=randomBytes(32).toString('hex')
      const query=new URLSearchParams({client_id:app,redirect_uri:origin+'/api/fyers',response_type:'code',state})
      res.setHeader('Set-Cookie',cookie(flow,{state,app,hash,uid,expires:Date.now()+600000},600,'Lax'))
      return send(200,{url:upstream+'/api/v3/generate-authcode?'+query})
    }
    const saved=read(req,session)
    if (!saved || saved.uid!==uid || !clientPattern.test(saved.app) || !saved.token)
      return send(200,{connected:false})
    let path,target
    if(action==='runner-handoff'){
      // Only the authenticated approved member's own session can be sent, and
      // only as an authenticated ciphertext for the supplied ephemeral key.
      try{target=handoffTarget(challenge,publicKey)}catch{return send(400,{error:'Invalid V9 runner challenge.'})}
      path='quotes?symbols=NSE%3ARELIANCE-EQ'
    }else if (action==='status') path='quotes?symbols=NSE%3ARELIANCE-EQ'
    else if (action==='history' && typeof symbol==='string' && symbolPattern.test(symbol) &&
             [from,to].every(s=>typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s)) &&
             Date.parse(to)>=Date.parse(from) && Date.parse(to)-Date.parse(from)<=364*86400000) {
      path='history?'+new URLSearchParams({symbol,resolution:'D',date_format:'1',range_from:from,range_to:to,cont_flag:'0'})
    } else return send(400,{error:'Invalid market data request.'})
    const response=await timed(upstream+'/data/'+path,{headers:{Authorization:saved.app+':'+saved.token}})
    const data=await response.json().catch(()=>({}))
    if (response.status===401 || invalid.includes(Number(data.code))) {
      res.setHeader('Set-Cookie',cookie(session,null,0))
      return send(200,{connected:false,expired:true})
    }
    if (response.status===429 || Math.abs(Number(data.code))===429)
      return send(429,{error:'FYERS rate limit reached. Synchronization paused.'})
    if (action==='history' && data.s==='no_data') return send(200,{connected:true,candles:[]})
    if (!response.ok || data.s!=='ok') return send(502,{error:'FYERS could not verify this request.'})
    if (action==='history' && Array.isArray(data.candles)) return send(200,{connected:true,candles:data.candles})
    if ((action==='status'||action==='runner-handoff') && data.d?.some(q=>q.s==='ok' && q.n==='NSE:RELIANCE-EQ' && Number(q.v?.lp)>0)){
      if(action==='runner-handoff')return send(200,{connected:true,envelope:sealFyersSession(target,saved)})
      return send(200,{connected:true,verifiedAt:new Date().toISOString(),loginId:/^[a-f0-9]{32}$/.test(saved.loginId||'')?saved.loginId:createHash('sha256').update(saved.app+':'+saved.token).digest('hex').slice(0,32)})
    }
    return send(502,{error:'FYERS returned no valid market data.'})
  } catch {return send(503,{error:'Connection temporarily unavailable. Retry shortly.'})}
}
