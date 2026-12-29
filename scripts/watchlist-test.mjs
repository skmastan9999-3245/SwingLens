// Exercise the actual authenticated handler against the migration in SQLite.
import {DatabaseSync} from 'node:sqlite'
import {readdirSync,readFileSync} from 'node:fs'
import {createContext,runInContext} from 'node:vm'
import {stripTypeScriptTypes} from 'node:module'
import {drizzle} from 'drizzle-orm/sqlite-proxy'
import {eq,and} from 'drizzle-orm'
import {text,sqliteTable,integer} from 'drizzle-orm/sqlite-core'
import assert from 'node:assert/strict'
const read=f=>readFileSync(f,'utf8')
const sql=new DatabaseSync(':memory:')
for(const file of readdirSync('drizzle').filter(x=>x.endsWith('.sql')).sort())sql.exec(read('drizzle/'+file))
const db=drizzle(async(query,params)=>{
 const stmt=sql.prepare(query);stmt.setReturnArrays(true)
 return {rows:stmt.all(...params)}
})
const source=read('db/schema.ts')+'\n'+read('app/api/watchlist/route.ts')
const code=stripTypeScriptTypes(source.replace(/^import .*$/gm,'').replace(/^export /gm,''))+'\n;POST'
const handler=userId=>runInContext(code,createContext({URL,Response,text,integer,eq,and,sqliteTable,getDb:()=>db,getChatGPTUser:()=>({userId})}))
const post=(run,body)=>run(new Request('https://example.org/api/watchlist',{method:'POST',headers:{'x-swinglens':'1','Content-Type':'application/json',origin:'https://example.org'},body}))
const call=(run,x)=>post(run,JSON.stringify(x))
const load=async run=>(await call(run,{action:'load'})).json()
const a=handler('a'),b=handler('b')
assert.equal((await call(handler(null),{action:'load'})).status,401)
assert.equal((await call(a,{action:'save',symbols:['<invalid>'],revision:0})).status,400)
const mockBrowser=(old=[])=>{
 const storage=new Map([['stars',JSON.stringify(old)]]),noop=()=>{},els={},listeners={}
 const context=createContext({setTimeout,AbortSignal,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},window:{addEventListener:(k,f)=>listeners[k]=f},
  fetch:async(_,o)=>post(a,o.body),saved:new Set(old),$:id=>els[id]??={addEventListener:noop},testing:false,render:noop})
 const client=runInContext(read('public/watchlist.js')+'\n;Watchlist',context)
 return {client,context,storage,els}
}
const edge=mockBrowser(['BSE','MCX']),chrome=mockBrowser()
await edge.client.sync();await chrome.client.sync()
assert.equal(chrome.els.watchSync.textContent,'2 saved · Synced')
assert.deepEqual([...(await load(b)).symbols],[])
assert.equal((await call(a,{action:'save',symbols:[],revision:0})).status,409)
await Promise.all([edge.client.change(['TCS']),chrome.client.change(['SSWL'])])
const settle=async env=>{for(let i=0;i<100&&env.els.watchSync.textContent.includes('Syncing');i++)await new Promise(r=>setImmediate(r))}
await Promise.all([edge,chrome].map(settle))
assert.deepEqual((await load(a)).symbols.sort(),['BSE','MCX','SSWL','TCS'])
chrome.client.change(['BSE'],false);await settle(chrome)
await edge.client.sync()
assert.deepEqual([...edge.context.saved].sort(),['MCX','SSWL','TCS'])
const original=edge.context.fetch
edge.context.fetch=async()=>{throw Error('offline')}
edge.client.change(['IOLCP']);await settle(edge)
assert.match(edge.els.watchSync.textContent,/pending/)
edge.context.fetch=original;await edge.client.sync();await chrome.client.sync()
assert(chrome.context.saved.has('IOLCP'))
assert.equal((await load(b)).symbols.length,0)
console.log('PASS · authenticated sync, legacy migration, isolation, conflict replay, add/remove, offline recovery')
