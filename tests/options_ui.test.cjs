const fs=require('fs'),vm=require('vm'),assert=require('assert/strict')
const html=fs.readFileSync('runner/web/index.html','utf8')
function element(){
 return {clientWidth:450,clientHeight:260,getContext(){return {fillText(){},setTransform(){},clearRect(){},fillRect(){}}},value:'',children:[],cells:[],style:{},classList:{toggle(){}},showModal(){this.open=true},add(){},
 insertRow(){const r=element();this.children.push(r);return r},insertCell(){const c=element();this.cells.push(c);return c},
 append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c}}
}
assert.match(fs.readFileSync('runner/web/style.css','utf8'),/#optDesk canvas\{[^}]*position:static/)
const elems=Object.fromEntries([...html.matchAll(/id="(op\w+)"/g)].map(a=>[a[1],element()]))
const $=k=>elems[k]
for(const id of ['opReplay','opJournal']){
 assert.match(html,new RegExp('<section id="'+id+'">'))
}
assert.match(html,/<option value="5">Last 5<\/option><option value="10">Last 10<\/option>/)
for(const [id,v] of Object.entries({Rule:2,Market:'NIFTY',Side:'CE',Capital:100000,Limit:2000,RiskPct:1,Stop:15,Slip:.25,Fee:60,Days:5}))$('op'+id).value=v
let hold,releaseBars,loop,delay=0,push=false,writer
const data={devicePixelRatio:1,AbortController,TextDecoderStream,setTimeout,clearTimeout,$,text:(k,v)=>$(k).textContent=v,local:{getItem(){},setItem(){}},displayDate:String,time:String,drawTile(){},receiveAlert:()=>false,
 document:{createElement:element},Option:class{},ResizeObserver:class{observe(){}},setInterval:f=>loop=f}
 const now=Math.floor(Date.now()/1000)
 const api=async(path,method,q)=>{
 if(q.op==='stream')return new ReadableStream({start(c){writer=c}})
 if(q.op==='ticks')return {now,forming:{'NSE:NIFTY270125000CE':[now-now%300,90,93,87,92]},ticks:{NIFTY:[now,25001.05,true],'NSE:NIFTY270125000CE':[now-delay,92]}}
 if(q.op==='bars'){
 if(q.part==='premium'&&hold)await new Promise(resolve=>releaseBars=resolve)
 const under=Array.from({length:24},(_,i)=>[now-7205+i*300,100,101,99,100,500,50+i])
 under.at(-1)[4]=101
 const premium=under.map((r,i)=>[r[0],82,95,80,70+i,400,10+i])
 return {under,premium}
 }
 return {splitBars:true,at:now,push,stream:true,root:'NIFTY',spot:25000,call:200,put:340,expiries:[{id:'1799145000',date:'05-01-2027'}],rows:[{s:'NSE:NIFTY270125000CE',side:'CE',ltp:90,bid:90,ask:91,volume:240,lot:50,oi:800,oich:120,strike_price:25000}]}
}
data.api=api
vm.createContext(data)
for(const s of ['option-model','options'])vm.runInContext(fs.readFileSync('runner/web/'+s+'.js','utf8'),data)
const flush=()=>new Promise(r=>setImmediate(r))
;(async()=>{
 // A fully simulated desk checks that only the paper journal is touched.
 const testGamma=async()=>{
 const base=Date.UTC(2027,0,1,5,0)/1000
 let clock=base,ltp=60,record
 data.Date=class extends Date{static now(){return clock*1000}}
 data.local={getItem:()=>record,setItem:(k,v)=>{record=v}}
 $("opFee").onchange()
 const symbol='NSE:NIFTY2710525000CE',root='NSE:NIFTY50-INDEX'
 data.api=async(path,method,q)=>{
  assert.equal(path,'/api/options')
  if(q.op==='ticks')return {now:clock,ticks:{[root]:[clock,ltp===60?25000:25035,false],[symbol]:[clock,ltp,false],other:[clock,60,false]}}
  if(q.op==='bars'){
   const bars=[1,1,1,2].map((v,i)=>[base-(4-i)*300,55,65,50,60,v])
   return {under:bars,premium:bars}
  }
  assert.equal(q.op,'chain')
  const r={s:symbol,side:'CE',ltp:60,bid:59,ask:60,volume:200,lot:50,strike_price:25000,gamma:.002}
  return {root,at:base,stream:true,spot:25000,expiries:[{id:String(base+4*86400)}],rows:[{...r,s:'other'}, {...r,strike_price:25050}]}
 }
 $('opExpiry').value=''
 $('opTab').onclick();await flush();loop();await flush()
 $('opGamma').onclick();await flush()
 assert.equal($('opLive').hidden,true)
 for(let i=0;i<=60;i+=3){
  clock=base+i
  if(i===60)ltp=70
  loop();await flush()
 }
 assert.equal($('opExit').disabled,true)
 clock++;loop();await flush()
 assert.equal(JSON.parse(record).position.s,symbol)
 assert.match($('opPosition').textContent,/Net P&L/)
 assert.equal(JSON.parse(record).position.qty,50)
 ltp=95;clock++;loop();await flush()
 assert.equal(JSON.parse(record).history[0].reason,'Target')
 assert.equal(JSON.parse(record).history[0].gamma,true)
 $('opGamma').onclick()

 }
 if(process.env.GAMMA_ONLY){await testGamma();console.log('Gamma paper lifecycle passed');return}
 hold=true;delay=60
 $('opTab').onclick();await flush()
 $("opU").onpointermove({offsetX:1})
 assert.match($('opULabel').textContent,/Closed/)
 $("opU").onpointerleave()
 assert.match($('opPLabel').textContent,/Loading/)
 assert.equal($('opBuy').disabled,true)
 releaseBars();await flush()
 assert.doesNotMatch($('opSignal').textContent,/Waiting|Loading|Est. entry/)
 $('opAuto').onclick()
 assert.match($('opPLabel').textContent,/Cached/)
 await flush();hold=false;releaseBars();await flush()
 loop();await flush()
 assert.equal($('opBuy').disabled,true)
 delay=0;loop();await flush();assert.equal($('opBuy').disabled,false)
 assert.match($('opPrice').textContent,/Forming/)
 assert.match($('opSpot').textContent,/Received/)
 assert.match($('opULabel').textContent,/25,001.05/)
 assert.match($('opPLabel').textContent,/C 92.00/)
 $('opP').onpointermove({offsetX:1})
 assert.match($('opPLabel').textContent,/Closed/)
 $('opP').onpointerleave()
 $('opBuy').onclick()
 assert.equal($('opExit').disabled,false)
 $('opExit').onclick()
 assert.equal($('opLog').children.length,1)
 await $('opRun').onclick()
 assert.equal($('opResults').children[0].children.length,8)
 push=true
 $('opRefresh').onclick()
 await flush()
 const payload=JSON.stringify(await api('','',{op:'ticks'}))+'\n'
 writer.enqueue(Buffer.from(payload.slice(0,7)))
 writer.enqueue(Buffer.from(payload.slice(7)))
 await flush()
 assert.match($('opStatus').textContent,/tick age/)
 $('opEarlyLot').value=75;$('opLateLot').value=65
 await $('opDemo').onclick()
 assert.match($('opProgress').textContent,/Complete.*Synthetic demo/)
 assert.equal($('opSummary').hidden,false)
 assert.equal($('opCount').textContent,'2')
 assert.equal($('opWin').textContent,'50%')
 assert.match($('opNet').textContent,/₹/)
 assert.match($('opDD').textContent,/₹/)
 assert.equal($('opReport').children[2].children[1].children[1].textContent,2)
 $('opNext').onclick()
 assert.match($('opEvent').textContent,/BUY/)
 $('opMinute').value=26;$('opMinute').oninput()
 assert.match($('opEvent').textContent,/Target/)
 assert.equal($('opLog').children.length,1)
 // Exercise all 60 sessions and re-run without downloading unchanged contracts.
 const dates=Array.from({length:60},(_,i)=>new Date(Date.UTC(2026,11,22-7*i)).toISOString().slice(0,10))
 let legs=0
 data.api=async(path,method,q)=>{
  if(q.op==='gamma-dates')return {dates}
  const start=Date.parse(q.date+'T03:45:00Z')/1000
  const bars=Array.from({length:375},(_,i)=>[start+i*60,100,101,99,100,20,.002])
  if(q.op==='gamma-session')return {under:bars,legs:Array.from({length:6},(_,i)=>({s:'N'+i,side:i<3?'CE':'PE',strike:100}))}
  assert.equal(q.op,'gamma-leg');legs++;return {bars}
 }
 for(const count of [1,5,10,30,60]){
  $('opSessions').value=count;await $('opHistory').onclick()
  assert.match($('opProgress').textContent,/Complete/)
  assert.equal($('opSession').children.length,count)
  assert.equal(legs,6*count)
 }
 assert.equal($('opLog').children.length,1)
 // Reproduce a far-only expiry, a missing contract and Stop mid-request.
 const log=[]
 let stall=true
 data.api=async(path,method,q,stream,signal)=>{
  log.push(q.symbol||q.op)
  if(q.op==='gamma-dates')return {dates:['2026-12-31','2026-12-29']}
  const start=Date.parse(q.date+'T03:45:00Z')/1000
  const under=Array.from({length:375},(_,i)=>[start+i*60,25260,25265,25255,25260+i/100,0])
  if(q.op==='gamma-session')return {under,legs:[0,1,2].map(i=>({s:q.date+'-'+i,side:'CE',strike:(q.date==='2026-12-31'?29000:25200)+i*50}))}
  if(stall&&q.symbol.endsWith('-1'))return new Promise((_,reject)=>{
   signal.addEventListener('abort',()=>reject(Error('abort')))
  })
  return {bars:q.symbol.endsWith('-0')?[]:under.map(b=>[...b.slice(0,5),100,.001])}
 }
 $('opSessions').value=1
 const pending=$('opHistory').onclick()
 await flush()
 assert.match($('opProgress').textContent,/2\/3/)
 $('opCancel').onclick()
 await pending
 assert.match($('opProgress').textContent,/Stopped/)
 assert.equal($('opHistory').disabled,false)
 stall=false
 await $('opHistory').onclick()
 assert.match($('opProgress').textContent,/1\/1 sessions.*1 skipped/)
 assert.equal(log.filter(s=>s==='2026-12-29-0').length,1)
 assert(!log.some(s=>s.startsWith('2026-12-31-')))
 assert.equal($('opLeg').children.length,2)
 assert.doesNotMatch($('opEvent').textContent,/Premium missing/)
 data.latestReport={lens:{dataBudget:{mode:'Prime',used:4200,cap:43000,expiredLeft:null}}}
 data.api=async()=>({error:'Daily data budget reached. Retry tomorrow.'})
 await $('opHistory').onclick()
 assert.match($('opBudget').textContent,/Prime.*4,200.*43,000/)
 assert.match($('opReport').textContent,/Update Runner/)
 assert.equal($('opSummary').hidden,true)
 assert.equal($('opHistory').disabled,false)
 $('optDesk').onclose();writer.close()
 console.log('Option desk simulation passed')
})()
