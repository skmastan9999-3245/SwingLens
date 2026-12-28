import {clean,closedDay,shift} from './research.js'

export async function broker(db, action, fields={},expectedUid){
  const {data}=await db.auth.getSession()
  if(!data.session||(expectedUid&&data.session.user?.id!==expectedUid))throw Error('Sign in to the paired SwingLens account again.')
  const response=await fetch('/api/fyers',{method:'POST',headers:{'Content-Type':'application/json',
    Authorization:'Bearer '+data.session.access_token},credentials:'same-origin',redirect:'error',
    cache:'no-store',body:JSON.stringify({action,...fields}),signal:AbortSignal.timeout(25000)})
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('FYERS gateway unavailable.')
  const body=await response.json()
  if(!response.ok)throw Error(body.error||'FYERS unavailable.')
  return body
}

export function storage(uid,key,value){
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open('swinglens-history',1)
    db.onupgradeneeded=()=>db.result.createObjectStore('cache')
    db.onerror=()=>reject(Error('Browser storage unavailable.'))
    db.onsuccess=()=>{
      const tx=db.result.transaction('cache',value===undefined?'readonly':'readwrite')
      const table=tx.objectStore('cache')
      const row=uid+'|'+key
      const op=value===undefined?table.get(row):value===null?table.delete(row):table.put(value,row)
      tx.oncomplete=()=>{db.result.close();resolve(op.result)}
      tx.onabort=()=>{db.result.close();reject(Error('Cannot save local research data. Check available storage.'))}
    }
  })
}
export function symbolsOf(str){
  const symbols=[...new Set(str.toUpperCase().split(/[\s,]+/).filter(Boolean).map(t=>{
    const name=t.replace(/^NSE:/,'')
    return 'NSE:'+name+(/-(EQ|BE|BZ|SM|ST|RR|IV|IN|BL|INDEX)$/.test(name)?'':'-EQ')
  }))]
  if(!symbols.length||symbols.some(s=>!/^NSE:[A-Z0-9&._%-]{1,45}$/.test(s))) throw Error('Enter NSE symbols separated by commas.')
  return symbols
}

let after=0
export async function prices(db,uid,symbols,from,to,onProgress,signal){
  const result={}, skipped=[]
  const end=closedDay()
  if(to>end || from>to || from<shift(end,-1824))throw Error('Choose completed sessions within five years.')
  const first=shift(from,-340)<shift(end,-1824)?shift(end,-1824):shift(from,-340)
  for(const [i,s] of symbols.entries()){
    signal.throwIfAborted()
    onProgress((i+1)+' / '+symbols.length+' · '+s)
    const k='daily:'+s
    let cached=await storage(uid,k) || {bars:[],ranges:[]}
    const pending=[]
    for(let d=first;d<=to;){
      const hit=cached.ranges.find(([a,b])=>a<=d&&b>=d)
      if(hit){d=shift(hit[1],1);continue}
      const next=cached.ranges.map(r=>r[0]).filter(a=>a>d).sort()[0]
      const last=[shift(d,364),to,next?shift(next,-1):to].sort()[0]
      pending.push([d,last])
      d=shift(last,1)
    }
    for(const [a,b] of pending){
      signal.throwIfAborted()
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,after-Date.now())))
      signal.throwIfAborted()
      after=Date.now()+2000
      const payload=await broker(db,'history',{symbol:s,from:a,to:b})
      if(!payload.connected)throw Error('Connect FYERS to fetch missing daily candles. Previously saved prices are retained.')
      const candles=clean(payload.candles,a,b)
      if(candles.length){
        const byDay=new Map([...cached.bars,...candles].map(bar=>[bar.date,bar]))
        cached={bars:[...byDay.values()].sort((x,y)=>x.date.localeCompare(y.date)),ranges:[...cached.ranges,[a,b]]}
        await storage(uid,k,cached)
      }
    }
    if(!cached.bars.length)skipped.push(s)
    else result[s]=cached.bars.filter(b=>b.date>=first&&b.date<=to)
  }
  return {series:result,skipped}
}

// V9 has its own loopback port. Older V9 installs are discovered on 48631
// only after authenticated status identifies protocol 9. Legacy requests remain
// possible for a deliberately paired V8 profile, never a V9 pairing.
const runnerRoutes=new Map()
const v9Only=new Set(['scan-report','live-report','scan-live','history-symbol','backtest-start','backtest-status','backtest-trades','backtest-cancel','research-data-status','research-data-sync','research-filings','fyers-handoff-start','fyers-handoff-accept'])
async function runnerRequest(port,key,action,fields={},timeout=30000){
  let res
  try{
    res=await fetch('http://127.0.0.1:'+port+'/v1',{method:'POST',cache:'no-store',redirect:'error',
      headers:{'Content-Type':'application/json','X-SwingLens':key},credentials:'omit',
      body:JSON.stringify({action,...fields}),signal:AbortSignal.timeout(timeout)})
  }catch{throw Error('Local runner unreachable. Start V9 and allow local network access in your browser.')}
  if(res.status===403)throw Error('Pair this browser again using SwingLens V9 - Pair dashboard.')
  if(res.status===503&&action==='live-report')throw Error('No live quote snapshot is available yet.')
  if(res.status===400&&action.startsWith('fyers-handoff-'))throw Error('PC FYERS session transfer was rejected. Try again.')
  if(res.status===409)throw Error(action==='check'?'Signed updates are not configured on this PC.':action==='scan-live'?'Live scan requires an unpaused runner, connected FYERS and market hours.':'This runner action is unavailable or busy.')
  if(!res.ok)throw Error('Local runner temporarily unavailable. Retry in a moment.')
  return res.json()
}
async function discoverRunner(uid,key,wantsV9){
  let issue
  for(const port of wantsV9?[48639]:[48639,48631]){
    try{
      const status=await runnerRequest(port,key,'status',{},3500)
      const java=status?.protocol===9&&/^9\.\d+\.\d+$/.test(status.version||'')
      const legacy=port===48631&&/^8\./.test(status?.version||'')
      if(!java&&!legacy)throw Error('Unrecognized local runner protocol.')
      if(legacy&&wantsV9)throw Error('Only the old V8 runner responded. Install and pair Java V9.')
      runnerRoutes.set(uid,{port,key,wantsV9,java})
      return {...status,bridgePort:port}
    }catch(e){issue=e.message}
  }
  runnerRoutes.delete(uid)
  throw Error(issue||'Java V9 not connected.')
}
export async function local(uid,action,fields={}){
  const key=localStorage.getItem('runner:'+uid)
  if(!/^[a-f0-9]{64}$/.test(key||''))throw Error('Open SwingLens V9 - Pair dashboard from the Windows Start menu first.')
  const wantsV9=localStorage.getItem('runnerProtocol:'+uid)==='9'
  if(action==='status')return discoverRunner(uid,key,wantsV9)
  let route=runnerRoutes.get(uid)
  if(!route||route.key!==key||route.wantsV9!==wantsV9){
    await discoverRunner(uid,key,wantsV9)
    route=runnerRoutes.get(uid)
  }
  if(!route.java&&v9Only.has(action))throw Error('This feature requires Java V9. Install and pair V9 first.')
  try{return await runnerRequest(route.port,key,action,fields)}
  catch(e){runnerRoutes.delete(uid);throw e} // do not replay a side-effecting POST on another port
}

// No plaintext FYERS credential is exposed to JavaScript. Only the server's
// ciphertext for the short-lived runner key crosses the paired loopback bridge.
export async function shareFyersSession(db,uid){
  const pair=localStorage.getItem('runner:'+uid)
  async function sameAccountAndPair(){
    const {data}=await db.auth.getSession()
    if(data.session?.user?.id!==uid||!pair||localStorage.getItem('runner:'+uid)!==pair)throw Error('Account or runner pairing changed. Start again.')
  }
  await sameAccountAndPair()
  const challenge=await local(uid,'fyers-handoff-start')
  if(challenge?.version!==1||!(/^[a-f0-9]{64}$/).test(challenge.challenge||'')||
     typeof challenge.publicKey!=='string'||challenge.publicKey.length>800||!Number.isFinite(Date.parse(challenge.expiresAt))||
     Date.parse(challenge.expiresAt)<=Date.now())throw Error('Update Java V9 to enable shared FYERS login.')
  const response=await broker(db,'runner-handoff',{challenge:challenge.challenge,publicKey:challenge.publicKey},uid)
  if(!response.connected)throw Error('FYERS login expired. Connect FYERS again.')
  const envelope=response.envelope
  if(envelope?.version!==1||envelope.challenge!==challenge.challenge||!['encryptedKey','iv','ciphertext'].every(k=>typeof envelope[k]==='string'&&/^[a-zA-Z0-9_-]+$/.test(envelope[k]))||envelope.ciphertext.length>12000)throw Error('Invalid encrypted FYERS response.')
  await sameAccountAndPair()
  const saved=await local(uid,'fyers-handoff-accept',{envelope})
  if(saved?.saved!==true)throw Error('PC did not confirm encrypted credential storage.')
  return true
}
