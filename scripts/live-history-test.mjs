// Network-free fixtures for the full market feed, focus changes and historical charts.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createContext,runInContext} from 'node:vm'
import {fyers} from '../lib/fyers.mjs'
const read=file=>readFileSync(file,'utf8')
const js=name=>read('public/'+name+'.js')
const noop=()=>{}
const now=Date.parse('2026-12-29T12:21:13+05:30')
class Clock extends Date{static now(){return now}}
const all=Array.from({length:2466},(_,i)=>'SYM'+i)
const socketOps=[],requests=[]
const rows=all.map(s=>({s,date:'2026-12-28'}))
const b={name:'FYERS',ids:all,market:'open',controller:new AbortController(),byId:new Map(rows.map(x=>[x.s,x])),stream:{postMessage:m=>socketOps.push(m)}}
const state={session:b,shown:rows.slice(1400,1450),limit:50,selected:all.at(-1),radar:null,breaking:false,testing:false,
 Date:Clock,navigator:{onLine:true},document:{addEventListener:noop},$:()=>({addEventListener:noop}),setInterval:noop,setTimeout:noop,clearTimeout:noop,
 sessionStorage:{getItem:noop},AbortSignal,AbortController,today:()=> '2026-12-29',clock:t=>String(t),shortDate:d=>d,
 verifyBroker:noop,showSource:noop,report:noop,needsPaint:false,lastCheck:0,received:{},
 api:async(_,p)=>{requests.push(p);return {market:'open',quotes:[]}}}
const ctx=createContext(state),run=s=>runInContext(s,ctx)
const breaks=js('breakouts'),market=js('market')
for(const source of [js('engine'),js('lists'),js('intraday'),breaks.slice(breaks.indexOf('function streamIDs'),breaks.indexOf('function acceptTick')),js('priority')])run(source)
run('rotateList(session)')
assert.equal(b.rotation.groups.length,48)
await run('FocusQuotes.update(session)')
assert.equal(socketOps.length,1)
assert.equal(socketOps[0].ids.length,100)
assert.equal(socketOps[0].ids[0],all.at(-1))
assert.equal(requests.at(-1).ids[0],all.at(-1))
assert.equal(requests.at(-1).ids.length,50)
assert.equal(new Set([...b.focusIds,...b.rotation.groups.flat()]).size,2466)
state.shown=rows.slice(900,950)
state.selected='SYM2216'
await run('getSnapshots(session)')
assert.equal(requests.at(-2).ids[0],state.selected)
assert.equal(requests.at(-1).ids.length,50)
assert.equal(new Set([...b.focusIds,...b.rotation.groups.flat()]).size,2466)
run('stopRotation(session)')
b.prime=true
run('rotateList(session)')
assert(!b.rotation)
assert.equal(run('streamIDs(session).length'),2466)
assert.equal(run('new Set(streamIDs(session)).size'),2466)
const before=socketOps.length
run('FocusQuotes.promote(session,FocusQuotes.visible(session))')
assert.equal(before,socketOps.length)
requests.length=0
await run('seedPrime(session)')
assert.equal(requests.length,5)
assert(requests.every(x=>x.prime&&x.ids.length<=500))
assert.equal(new Set(requests.flatMap(x=>x.ids)).size,2466)
assert.equal(run('streamIDs({prime:true,ids:Array(5001).fill(1)}).length'),5000)
console.log('PASS · 2,466 symbols, selection outside first 100, scrolling, complete rotation, Prime coverage and cap')
const tickSource=read('lib/stream.mjs').split('\n').slice(1).join('\n')
async function newFeed(ids){
 const callbacks={},ops=[],out=[]
 let timer
 const socket={on:(k,f)=>callbacks[k]=f,mode:noop,connect:noop,subscribe:s=>ops.push(['add',...s]),unsubscribe:s=>ops.push(['drop',...s])}
 const self={postMessage:m=>out.push(m),close:noop}
 const worker=createContext({Date:Clock,DataSocket:{getInstance:()=>socket},self,setTimeout:f=>{timer=f;return 1},clearTimeout:noop})
 runInContext(tickSource,worker)
 self.onmessage({data:{ids,app:'EXAMPLE-100',token:'local-example-only'}})
 await callbacks.connect()
 return {callbacks,ops,out,send:v=>callbacks.message(v),flush:()=>timer?.(),change:next=>self.onmessage({data:{action:'subscribe',ids:next}})}
}
const sample=id=>({symbol:'NSE:'+id+'-EQ',open_price:90,high_price:120,low_price:88,ltp:99,vol_traded_today:500,last_traded_time:now/1000-2})
const standard=await newFeed(all.slice(0,100))
standard.change(b.focusIds)
await new Promise(r=>setImmediate(r))
assert.deepEqual(standard.ops.map(a=>a[0]),['add','drop','add'])
assert.equal(standard.ops[1].length,standard.ops[2].length)
standard.send(sample('SYM2450'));standard.flush()
assert(!standard.out.some(v=>v.ticks))
const feed=await newFeed(all)
assert.equal(feed.ops.length,1)
assert.equal(feed.ops[0].length,2467)
feed.send(all.map(sample))
feed.flush()
assert.equal(new Set(feed.out.flatMap(p=>(p.ticks||[]).map(t=>t.id))).size,2466)
feed.out.length=0
const id=all.at(-1),symbol=sample(id).symbol
feed.send([{symbol,ltp:100,last_traded_time:now-1000,vol_traded_today:510},{symbol,ltp:98,last_traded_time:now/1000,vol_traded_today:530},{symbol,ltp:101,last_traded_time:now/1000-5},{symbol,foo:1}])
feed.flush()
const ticks=feed.out.flatMap(t=>t.ticks)
assert.deepEqual(ticks.map(t=>t.bar.c),[100,98])
assert.equal(ticks[0].bar.o,90)
const x=b.byId.get(id)
x.aFull=Array.from({length:60},(_,i)=>({date:new Date(Date.parse('2026-12-28')-86400000*(59-i)).toISOString().slice(0,10),o:90,h:101,l:89,c:95,v:1100}))
const completed=JSON.stringify(x.aFull)
state.x=x;state.acceptTick=noop
run(market.slice(market.indexOf('function applyBar('),market.indexOf('function brokerNote(')))
for(const t of ticks){
 state.bar=t.bar
 assert(run('applyBar(x.s,bar)'))
}
assert.equal(x.c,98)
assert.equal(x.a.at(-1).date,'2026-12-29')
assert.equal(x.a.at(-1).c,98)
assert.equal(JSON.stringify(x.aFull),completed)
assert.equal(run("applyBar(x.s,{...bar,time:0,checked:Date.now(),c:80})"),false)
assert.equal(run("applyBar('UNLOADED',bar)"),false)
for(const m of [5,15]){
 const t=run('intervalMinutes='+m+';chartMinute(x)')
 assert(t.provisional)
 assert.deepEqual([t.o,t.h,t.l,t.c,t.v],[100,100,98,98,20])
}
assert.match(run('FocusQuotes.stamp(x)'),/^Live /)
assert.match(run('FocusQuotes.describe(session)'),/Prime · 1 live \/ 2,466 requested/)
assert(!run('FocusQuotes.describe(session)').includes('2,466 live'))
assert.match(run('FocusQuotes.stamp(x,Date.now()+15001)'),/^Last trade /)
assert.match(run('FocusQuotes.stamp({date:today(),checked:Date.now()})'),/^Snapshot /)
assert.match(run('FocusQuotes.stamp({date:"2026-12-28"})'),/^Close /)
feed.send({code:-360})
assert.equal(feed.out.at(-1).status,'quota')
console.log('PASS · mock full socket, partial updates, timestamps, OHLCV, 5m/15m forming candles and completed-bar isolation')
let called
const testDate=endDay=>fyers(new Request('https://local.example/api/fyers',{method:'POST',headers:{origin:'https://local.example','content-type':'application/json','x-swinglens':'1'},body:JSON.stringify({action:'history',token:'local-placeholder-token',app:'EXAMPLE-100',id:'RELIGARE',endDay})}),true,url=>{called=new URL(url);return Response.json({s:'ok',candles:[[Date.parse('2022-12-30')/1000,100,105,95,101,20]]})})
assert.equal((await (await testDate('2022-12-31')).json()).bars[0].date,'2022-12-30')
assert.equal(called.searchParams.get('range_to'),'2022-12-31')
assert.equal(called.searchParams.get('range_from'),'2022-01-05')
for(const d of ['2022-02-30','2099-12-31','invalid','2001-11-10'])assert.equal((await testDate(d)).status,400)
console.log('PASS · daily history range, invalid dates and future dates')
