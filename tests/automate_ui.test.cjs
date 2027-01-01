// Local ticket UI with synthetic DOM and transport. No outbound requests.
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
const symbol='NSE:NIFTY2710525000CE'
const calls=[],elements={}
const html=fs.readFileSync('runner/web/orders.html','utf8')
for(const [,id] of html.matchAll(/id="([^"]+)"/g))elements[id]={value:''}
const ctx={document:{getElementById:id=>elements[id],querySelector:()=>({})},
 location:{hash:'#'+encodeURIComponent(symbol)},AbortSignal,setInterval,clearInterval,clearTimeout,
 fetch:async(path,opts)=>{
  assert.equal(path,'/api/manual-orders')
  const q=JSON.parse(opts.body)
  calls.push(q.op)
  return {ok:true,json:async()=>{
   if(q.op==='status')return {connected:true,trading:false}
   if(q.op==='automate-review')return {ticket:'abc',ltp:100,order:{symbol,expiry:'05-01-2027',lots:1,qty:65,limit:99,ref:'example'}}
   if(q.op==='automate-confirm'&&q.phrase==='BUY '+symbol&&q.ticket==='abc')return {http:202,ref:'example'}
   throw Error('Unexpected request')
  }}
 }}
vm.runInNewContext(fs.readFileSync('runner/web/orders.js','utf8'),ctx)
setImmediate(async()=>{
 const e=elements
 assert(!e.automation.hidden && e.ticket.hidden)
 e.autoUrl.value='https://api-t2.fyers.in/example-only-not-real'
 e.autoSymbol.value=symbol
 e.autoLots.value='1'
 e.autoPrice.value='99'
 e.autoPrice.oninput()
 assert(e.autoReview.disabled)
 e.verified.checked=true
 e.verified.oninput()
 await e.autoReview.onclick()
 assert(!e.autoCheck.hidden)
 assert.equal(e.autoUrl.value,'')
 e.phrase.value='BUY'
 e.phrase.oninput()
 assert(e.fire.disabled)
 assert.deepEqual(calls,['status','automate-review'])
 e.phrase.value='BUY '+symbol
 e.phrase.oninput()
 await Promise.all([e.fire.onclick(),e.fire.onclick()])
 assert.match(e.outcomeTitle.textContent,/HTTP 202.*unverified/)
 assert(e.automation.hidden)
 assert.deepEqual(calls,['status','automate-review','automate-confirm'])
 console.log('Automate UI passed with mock DOM and transport')
})
