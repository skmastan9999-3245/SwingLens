import assert from 'node:assert/strict'
import {fyers} from '../lib/fyers.mjs'
import {handle} from '../lib/dhan.mjs'
const origin='https://private.example'
const request=(input,cookie='')=>new Request(origin+'/api/fyers',{method:'POST',headers:{'content-type':'application/json',origin,'x-swinglens':'1',cookie},body:JSON.stringify(input)})
const app='TESTAPP-100',token='test-only-placeholder-token'
const start=await fyers(request({action:'start',app}),true)
const cookie=start.headers.get('set-cookie').split(';')[0]
const {url,state}=await start.json()
assert.equal(new URL(url).searchParams.get('redirect_uri'),origin+'/fyers-return')
const exchange={action:'exchange',state,app,secret:'test-only',code:'mock-code-placeholder'}
let response=await fyers(request(exchange,cookie),true,(url,init)=>{
 assert.equal(url,'https://api-t1.fyers.in/api/v3/validate-authcode')
 assert(!init.body.includes(exchange.secret))
 return Response.json({s:'ok',access_token:token})
})
const authorized=await response.json()
assert.equal(authorized.token,token)
const record=authorized.record
const saved=response.headers.getSetCookie().find(x=>x.startsWith('__Host-sl-'))
assert(saved.includes('HttpOnly')&&saved.includes('Secure')&&saved.includes('SameSite=Strict'))
assert(!JSON.stringify(record).includes(token))
const restored=await fyers(request({action:'resume',app,record},saved.split(';')[0]),true)
assert.equal((await restored.json()).token,token)
const ended=await fyers(request({action:'forget',id:record.id,app}),true)
assert(ended.headers.get('set-cookie').includes('Max-Age=0'))
assert.equal((await fyers(request({action:'resume',app,record}),true)).status,401)
const {expiresAt,openRecord}=await import('../lib/fyers-resume.mjs')
assert.equal(expiresAt(Date.parse('2026-12-27T16:01:20+05:30')),Date.parse('2026-12-28T06:30:00+05:30'))
assert.equal(await openRecord(saved,record,true,app,record.expires),null)
console.log('Simulated FYERS reload, expiry and disconnect passed.')
const ts=Math.floor((Date.now()-86400000*4)/1000)
const read=await fyers(request({action:'history',app,token,id:'M&M'}),true,(url)=>{
 assert.equal(new URL(url).searchParams.get('symbol'),'NSE:M&M-EQ')
 return Response.json({s:'ok',candles:[[ts,102,108,99,107,1000]]})
})
assert.equal((await read.json()).bars[0].c,107)
const snapshot=await fyers(request({action:'quotes',app,token,ids:['CDSL']}),true,url=>url.endsWith('/marketStatus')?Response.json({s:'ok',marketStatus:[{exchange:10,segment:10,market_type:'NORMAL',status:'OPEN'}]}):Response.json({s:'ok',d:[{n:'NSE:CDSL-EQ',s:'ok',v:{tt:Math.floor(Date.now()/1000),open_price:110,high_price:115,low_price:102,lp:111,volume:5000}}]}))
assert.equal((await snapshot.json()).quotes[0].bar.c,111)
const dhan=await handle(request({action:'history',id:'1333',token}),true,()=>Response.json({timestamp:[ts],open:[10],low:[9],high:[12],close:[11],volume:[800]}))
assert.equal((await dhan.json()).bars[0].o,10)
console.log('Simulated exchange, history and snapshot checks passed.')

for(const status of ['POSTCLOSE_CLOSED','CLOSED','PREOPEN',null]){
 const response=await fyers(request({action:'quotes',app,token,ids:['CDSL']}),true,url=>{
  assert(url.endsWith('/marketStatus'))
  return Response.json({marketStatus:[{exchange:10,segment:11,market_type:'NORMAL',status:'OPEN'},{exchange:10,segment:10,market_type:'NORMAL',status}]})
 })
 const data=await response.json()
 assert.deepEqual(data.quotes,[])
 assert.equal(data.market,status?'closed':'unknown')
}
console.log('Closed and pre-market checks passed')
const many=Array.from({length:80},(_,i)=>'N'+i)
const batch=await fyers(request({action:'quotes',ids:many,app,token,prime:true}),true,(url,init)=>{
 if(url.endsWith('marketStatus'))return Response.json({marketStatus:[{exchange:10,segment:10,market_type:'NORMAL',status:'OPEN'}]})
 assert.equal(init.method,'POST')
 assert.equal(JSON.parse(init.body).symbols.length,80)
 return Response.json({s:'ok',d:[]})
})
assert.equal(batch.status,200)
assert.equal((await fyers(request({action:'quotes',ids:many,app,token}),true)).status,400)
assert.equal((await fyers(request({action:'quotes',ids:['CDSL'],app,token}),true,()=>Response.json({code:-429}))).status,429)

const {readFile}=await import('node:fs/promises')
const {runInNewContext}=await import('node:vm')
const market={}
runInNewContext(await readFile('public/engine15.js','utf8'),market)
const {normalizeBars,analyse,backtest,breakoutData}=market
const bar=(date,c)=>({date,c,o:c,h:c,l:c,v:100,avg:c})
const kmew=normalizeBars('KMEW',[bar('2026-11-05',3000),bar('2026-11-06',600)])
assert.equal(kmew[0].c,600)
assert.equal(kmew[0].v,500)
assert.equal(normalizeBars('KMEW',kmew)[0].c,600)
const a=Array.from({length:56},(_,i)=>bar(new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),100))
a[49]={...a[49],h:100.5,c:100.25,v:150,l:99.5}
a[50].o=101
a[55].o=107
const signal=analyse(['EXAMPLE',a.slice(0,50)])
assert.equal(breakoutData(signal).level,100)
assert.equal(breakoutData(signal).strong,true)
assert.equal(breakoutData({...signal,vol:1.49}).strong,false)
const trades=()=>backtest([{s:'EXAMPLE',a}],5,5,.2,'strong',20)
assert.equal(trades().length,1)
assert.equal(trades()[0].buy,101)
assert.equal(trades()[0].sell,107)
assert(Math.abs(trades()[0].net-((107/101-1)*100-.2))<.000001)
a[49].c=100
assert.equal(trades().length,0)
console.log('Quote limits, split, breakout thresholds and next-open fills passed.')
const index=await fyers(request({action:'history',id:'NIFTY50',app,token,benchmark:true}),true,url=>{
 assert.equal(new URL(url).searchParams.get('symbol'),'NSE:NIFTY50-INDEX')
 return Response.json({s:'ok',candles:[[1704067200,10,12,9,11,0]]})
})
assert.deepEqual((await index.json()).bars,[{date:'2024-01-01',c:11}])
