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
 $('optDesk').onclose();writer.close()
 console.log('Option desk simulation passed')
})()
