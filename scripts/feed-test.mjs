// No accounts or network. Exercise broker data and worker lifecycle with synthetic responses.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createContext,runInContext} from 'node:vm'
import {fyers,intradayBars} from '../lib/fyers.mjs'
const now=Date.now(),token='local-fixture-only-12345',app='EXAMPLE-100'
const id='EXAMPLE'
for(const resolution of [5,15]){
 const t=Math.floor(now/(resolution*60000))*resolution*60
 const candle=time=>[time,10,13,9,11,333]
 const candles=[candle(t),candle(t-resolution*60),candle(t-resolution*120),candle(t-resolution*60)]
 const data=intradayBars(candles,resolution,now)
 assert.equal(data.length,2)
 assert(data[0].time<data[1].time)
 const req=new Request('https://local.example/api/fyers',{method:'POST',headers:{'content-type':'application/json',origin:'https://local.example','x-swinglens':'1'},body:JSON.stringify({action:'history',token,app,id,resolution})})
 let called
 const r=await fyers(req,true,url=>{called=new URL(url);return Response.json({s:'ok',candles})})
 assert.equal(called.searchParams.get('resolution'),String(resolution))
 assert.equal(called.searchParams.get('date_format'),'0')
 assert.deepEqual((await r.json()).bars,data)
}
const noop=()=>{},read=async n=>readFile('public/'+n+'.js','utf8')
const events={},timers=new Map(),workers=[]
let seq=0
class TestWorker{
 constructor(){workers.push(this)}
 postMessage(data){this.ids=data.ids}
 terminate(){this.dead=true}
}
const b={ids:Array.from({length:500},(_,i)=>'S'+i),name:'FYERS',market:'open',controller:new AbortController(),verified:now,missing:[]}
const inputs=[],state={session:b,navigator:{onLine:true},window:{addEventListener:(name,cb)=>events[name]=cb},document:{addEventListener:noop},Worker:TestWorker,sessionStorage:{getItem:()=>null},setInterval:noop,clearTimeout:id=>timers.delete(id),setTimeout:(cb,ms)=>{timers.set(++seq,{cb,ms});return seq},clock:noop,render:noop,brokerNote:noop,report:noop,showSource:noop,paintBroker:noop,verifyBroker:noop,expireFeed:noop,applyBar:()=>true,stopRadar:noop,radar:null,testing:false,feed:'',lastCheck:0,lastStream:0,needsPaint:false,loadID:1,streamIDs:b=>b.ids.slice(0,100),$:()=>({}),api:async(name,{ids})=>{inputs.push(ids);return {market:'open',quotes:ids.map(id=>({id,bar:{}}))}}}
const vm=createContext(state)
const run=code=>runInContext(code,vm)
for(const n of ['engine','lists','intraday','reconnect'])run(await read(n))
const src=await read('market')
run(src.slice(src.indexOf('async function refreshQuotes('),src.indexOf('setInterval(()=>{',src.indexOf('function startStream('))))
assert.equal(run("symbolList('infy, INFY NSE:TCS-EQ, M&M','FYERS').join(',')"),'INFY,TCS,M&M')
assert(run("validSymbols(session.ids,'FYERS')"))
assert(!run("validSymbols(session.ids,'Dhan')"))
assert(!run("validSymbols(Array(5001).fill('ABC'),'FYERS')"))
assert(run("validSymbols(Array.from({length:5000},(_,i)=>'S'+i),'FYERS')"))
assert.equal(run("batches(session.ids.slice(streamLimit)).length"),8)
assert.equal(run("quotaDelay(Array(46).fill(100),1000,1)"),59600)
assert.equal(run("largeListRows(['S1','S3','S2'],[{s:'S2'},{s:'S1'}]).good.map(x=>x.s).join(',')"),'S1,S2')
await run('refreshQuotes(session)')
await new Promise(resolve=>setImmediate(resolve))
assert.equal(workers[0].ids.length,100)
for(let i=1;i<8;i++)await timers.get(b.rotation.timer).cb()
assert.equal(inputs.length,10)
assert(inputs.every(a=>a.length===50))
assert.deepEqual([...inputs.flat()],b.ids)
const first=workers[0]
first.onerror()
assert(first.dead&&b.recovering)
let retry=timers.get(b.retryTimer)
assert.equal(retry.ms,2000)
await retry.cb()
assert.equal(workers.length,2)
assert.deepEqual(workers[1].ids,first.ids)
workers[1].onmessage({data:{id:'S1',bar:{}}})
assert.equal(b.failures,0)
state.navigator.onLine=false;events.offline()
assert(workers[1].dead)
state.navigator.onLine=true;events.online()
await new Promise(resolve=>setImmediate(resolve))
assert.equal(workers.length,3)
workers[2].onmessage({data:{status:'quota'}})
assert(b.ratePaused&&!b.retryTimer)
assert(!b.rotation)
const sample=[]
for(const day of ['2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-28','2026-12-29']){
 for(let i=0;i<25;i++)sample.push({date:day,h:10+i,c:10+i,l:10+i,v:10})
}
state.sample=sample
run("intervalMinutes=15;intradayCache.set('TEST:15',{series:minuteSeries(sample)});var range=1")
assert.equal(run("visibleBars({s:'TEST'}).a.length"),25)
assert.equal(run("visibleBars({s:'TEST'}).vw[0]"),10)
run("range=5")
assert.equal(run("visibleBars({s:'TEST'}).a.length"),125)
console.log('PASS · 500 symbols, 100 subscriptions, eight extra batches, pacing, retries, network recovery, quota pause, 5m/15m and 1D/5D.')
