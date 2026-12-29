const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const ids={},noop=()=>{},ctx2d=new Proxy({},{get:(obj,k)=>obj[k]||noop,set:(obj,k,v)=>(obj[k]=v,true)})
function el(id){return ids[id]??=( {textContent:'',value:'',hidden:false,checked:false,className:'',rows:[],classList:{add:noop,remove:noop,toggle:noop,contains:()=>false},replaceChildren(){this.rows=[]},insertRow(){const r={dataset:{},cells:[],classList:{add:noop},insertCell(){const c={textContent:''};this.cells.push(c);return c}};this.rows.push(r);return r},getContext:()=>ctx2d,clientWidth:600,clientHeight:400} )}
let stream
class SSE{constructor(){stream=this}}
const delayed=[]
const fetch=path=>new Promise(resolve=>delayed.push({path,resolve}))
const context={document:{getElementById:el,querySelectorAll:()=>[],body:{classList:{add:noop}}},location:{origin:'http://127.0.0.1:8765'},EventSource:SSE,ResizeObserver:class{observe(){}},devicePixelRatio:1,fetch,setInterval:noop}
vm.runInNewContext(fs.readFileSync('runner/web/runner.js','utf8'),context)
function snap(mode,quotes,alerts=[]){stream.onmessage({data:JSON.stringify({mode,quotes,alerts,now:1798561200,last:0,scanned:0,bus:'Local pipe',db:'SQLite',status:'waiting',eps:'none',universe:false})})}
;(async()=>{
 snap('replay',[{s:'SIM01',price:108.77,change:8.88,t:1736156400,rv:1,fresh:true}])
 assert.equal(el('symbol').textContent,'SIM01');assert.match(el('price').textContent,/108.77/)
 const prior=delayed.shift();assert.match(prior.path,/SIM01/)
 snap('fyers-smart',[])
 assert.equal(el('symbol').textContent,'Select a stock');assert.equal(el('price').textContent,'');assert.equal(el('clock').textContent,'No market trade yet');assert.equal(el('size').textContent,0)
 prior.resolve({ok:true,json:async()=>[{t:1736156400,o:100,h:110,l:90,c:105,v:100}]})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(el('ohlc').textContent,'Waiting for first completed bar')
 snap('fyers-smart',[{s:'SBIN',price:800,change:1,t:1798561200,rv:1,fresh:true}])
 assert.equal(el('symbol').textContent,'SBIN');assert.match(el('price').textContent,/800/)
 const live=delayed.shift();assert.match(live.path,/SBIN/)
 snap('replay',[])
 assert.equal(el('price').textContent,'');assert.equal(el('symbol').textContent,'Select a stock')
 live.resolve({ok:true,json:async()=>[{t:1798561200,o:790,h:810,l:780,c:800,v:100}]})
 await new Promise(resolve=>setImmediate(resolve));assert.equal(el('ohlc').textContent,'Waiting for first completed bar')
 console.log('Mode transition invalidates stale quotes, chart responses, and selected symbols')
})().catch(e=>{console.error(e);process.exitCode=1})
