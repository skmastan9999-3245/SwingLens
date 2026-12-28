import {clean,closedDay,shift} from './research.js'

export async function broker(db, action, fields={}){
  const {data}=await db.auth.getSession()
  if(!data.session)throw Error('Sign in again.')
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

export async function local(uid,action,fields={}){
  const key=localStorage.getItem('runner:'+uid)
  if(!key)throw Error('Use Open dashboard in Windows Runner settings first.')
  const res=await fetch('http://127.0.0.1:48631/v1',{method:'POST',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json','X-SwingLens':key},credentials:'omit',
    body:JSON.stringify({action,...fields}),signal:AbortSignal.timeout(30000)})
  if(res.status===403)throw Error('Pair this browser again from SwingLens Runner on this PC.')
  if(res.status===409)throw Error(action==='check'?'Signed updates are not configured on this PC.':'This runner action is unavailable or busy.')
  if(!res.ok)throw Error('Local runner temporarily unavailable. Retry in a moment.')
  return res.json()
}
