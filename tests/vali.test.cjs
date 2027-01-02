const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict')
const src=fs.readFileSync('runner/web/runner.js','utf8')
const elements={}
function element(){
 return {dataset:{},children:[],value:'',classList:{toggle(){},remove(){}},
  after(...nodes){for(const n of nodes)elements[n.id]=n},prepend(n){this.after(n)},
  set innerHTML(html){for(const [,id] of html.matchAll(/id="(.*?)"/g))elements[id]=element()},
  replaceChildren(...nodes){this.children=nodes},append(n){this.children.push(n)},
  setAttribute(){},addEventListener(){},querySelectorAll(){return []}}
}
const $=id=>elements[id]??=element(),alerts=new Map()
const b=[]
function add(o,h,l,c){b.push([new Date(Date.UTC(2026,0,b.length+1)).toISOString().slice(0,10),o,h,l,c,1e6])}
for(let i=0;i<40;i++)add(100,101,99,100)
add(101,130,100,129)
for(let i=0;i<5;i++)add(127,129,122,128)
add(121,126,120,124)
const feed={revision:'one',done:2,checked:2,total:2,reviews:2,missing:0}
const env={URLSearchParams,$,text:(id,t)=>$(id).textContent=t,displayDate:String,fmt:String,Option:class{},book:null,
 document:{head:element(),createElement:element,querySelector:element,body:element()},
 epoch:1,connected:true,expandStocks(){},desktop:false,refreshInbox(){},
 receiveAlert(id,...args){if(alerts.has(id))return false;alerts.set(id,args);return true},
 ctx:new Proxy({},{get:(t,k)=>t[k]||(()=>{})}),slChartInk:{},choose(s){env.chosen=s},draw(){},resetView(){},paint(){},
 breakout:false,openingWidth:()=>44,chosen:'',current:null,api:async()=>feed,rawDesk:{lens:{ready:true}}}
vm.runInNewContext(src.slice(src.indexOf('function valiBases'),src.indexOf('function dyGuideText'))+'\nvar desk=installDhanayoga()',env)
function pattern(i){
 $('valiPatterns').value=['rally','sequence','base','short','bounce','early','correction'][i]
 $('valiPatterns').onchange()
}
const sweep=env.valiBases(b).get(46)
add(123,125,122,124)
add(124,129,123,128)
const reversal=env.valiReplay(b,.08,126,.35,new Map([[sweep.day,{}]]),'sequence').last
assert.equal(reversal.reversalDay,b[48][0])
feed.asof=env.rawDesk.lens.asof=b[48][0]
feed.rows=[{s:'SWP',p:{...sweep,day:feed.asof,sweepDay:feed.asof},close:124},{s:'REV',p:{...reversal,baseNo:2},close:128}]
env.desk.refresh()
setImmediate(async()=>{
 assert.equal(alerts.size,2)
 $('valiRange').value='1'
 $('valiBtn').onclick()
 assert.equal($('valiBtn').textContent,'Vali');assert.equal($('dyTitle').textContent,'Vali')
 for(const [i,s] of [[1,'SWP'],[2,'REV']]){
  $('dyStage').value=i===1?'Sweep':'Sweep → Reversal';$('dyStage').onchange()
  assert.equal($('dyList').children.length,1)
  assert.equal(env.chosen,s)
  assert.equal(env.width,44)
 }
 const tags=[]
 env.desk.overlay(new Map(b.map((r,i)=>[r[0],i])),x=>x*5,y=>y,500,400,tags,b)
 for(const name of ['Sweep','Reversal','Entry','Target','SL'])assert(tags.some(([t])=>t.startsWith(name)),name)
 $('valiBases').children[1].onclick()
 assert.equal($('dyList').children.length,0)
 assert.equal($('valiPatterns').children.length,7)
 assert.equal($('valiBases').children.length,4)
 assert($('valiMore').hidden)
 const zones=[1,2,3,4,5,6,7,8,9].map((number,i)=>({number,start:b[i*4][0],end:b[i*4+3][0],low:99,high:101}))
 feed.technical=[4,9].map(baseNo=>({s:'BASE'+baseNo,close:124,p:{...sweep,baseNo,kind:'Base '+baseNo,watchOnly:'Checking filings',structure:[{name:'Rally',points:[[b[0][0],99],[b[2][0],101]],change:.02,bases:zones}]}}))
 pattern(0);pattern(1)
 assert.equal($('valiMore').hidden,false)
 assert.equal($('valiMore').children.length,3)
 $('valiMore').value='9';$('valiMore').onchange()
 assert.equal($('dyList').children.length,1)
 assert.equal(env.chosen,'BASE9')
 const zoneTags=[]
 env.desk.overlay(new Map(b.map((r,i)=>[r[0],i])),x=>x*10,y=>y,500,400,zoneTags,b)
 for(let i=1;i<=9;i++)assert(zoneTags.some(([label])=>label.startsWith('Base '+i)))
 assert(!zoneTags.some(([label])=>/^(Entry|SL|Target)/.test(label)))
 // Historical Base 9 must coexist with active Base 9. Pan off the
 // rectangle and still show its sweep, reversal and completed paper exit.
 const originalApi=env.api
 let calls=0
 env.rawDesk.lens.valiCycles=true
 env.current={s:'BASE9',bars:b}
 env.api=async path=>{
  calls++
  assert.match(path,/cycles=true/)
  return {symbol:'BASE9',day:sweep.day,resets:[[b[18][0],100]],
   zones:[{number:9,peak:b[3][0],start:b[4][0],end:b[9][0],high:101,low:99,
    run:[[b[0][0],80],[b[3][0],101]],sweep:b[11][0],reversal:b[13][0]}],
   trades:[{day:b[11][0],opened:b[12][0],ended:b[16][0],entry:100,stop:92,target:135,fill:92,reason:'SL hit'}]}
 }
 function pan(first){
  const labels=[]
  env.desk.overlay(new Map(b.map((r,i)=>[r[0],i-first])),x=>x*10,y=>y,500,400,labels,b.slice(first))
  return labels.map(t=>t[0])
 }
 pan(0)
 await Promise.resolve();await Promise.resolve()
 assert(pan(0).includes('Past Base 9'))
 const oldTags=pan(10)
 assert(!oldTags.includes('Past Base 9'))
 for(const name of ['Cycle reset','Sweep','Reversal','Past Entry','Past SL','Past Target','Past Exit'])
  assert(oldTags.some(t=>t.startsWith(name)),name)
 assert.equal(calls,1)
 env.api=originalApi;env.rawDesk.lens.valiCycles=false;env.current=null
 feed.technical=[{s:'WATCH',close:129,p:{...sweep,watchOnly:'Financial data unavailable'}}]
 assert.equal(env.valiChartPlan(feed.technical[0].p),null)
 pattern(0)
 pattern(1)
 $('valiBases').children[0].onclick()
 $('dyStage').value='Watch only';$('dyStage').onchange()
 assert.equal(env.chosen,'WATCH')
 assert.match($('levels').textContent,/No entry/)
 const row=$('dyList').children[0]
 assert.equal(row.children.length,4)
 assert(!row.children.some(c=>c.textContent.includes('Financial data unavailable')))
 assert.match(row.title,/Financial data unavailable/)
 assert.match($('dyDetail').textContent,/Financial data unavailable/)
 const painted=[]
 env.current={s:'WATCH'}
 env.ctx.measureText=t=>({width:t.length*6})
 env.ctx.fillText=(...args)=>painted.push(args)
 env.desk.card(700,320,[{l:0,r:350,t:0,b:320}])
 assert(painted.some(([t,x])=>t.includes('Financial data unavailable')&&x>350))
 painted.length=0
 env.desk.card(700,320,[{l:0,r:700,t:0,b:320}])
 assert.equal(painted.length,0)
 env.current={s:'OTHER'}
 env.desk.card(700,320,[])
 assert.equal(painted.length,0)
 console.log('Compact watch rows, clear chart area, crowded chart and symbol changes passed')
 feed.corrections=['Support sweep','Swing high retest'].map((stage,i)=>({s:'DIP'+i,close:124,p:{day:feed.asof,stage,kind:stage,trigger:120,correction:true,vali:true,watchOnly:'Checking filings',rise:.50,depth:.20}}))
 pattern(6)
 assert.equal($('dyList').children.length,2)
 $('dyStage').value='Swing high retest';$('dyStage').onchange()
 assert.equal(env.chosen,'DIP1')
 assert.equal(env.valiChartPlan(feed.corrections[1].p),null)
 feed.early=[{s:'EARLY',p:{day:feed.asof,stage:'Early breakout',kind:'20-session high',vali:true,watchOnly:'Technical breakout',rv:2,early:{level:101,day:feed.asof,origin:b[38][0],close:128,rv:2}},close:128}]
 pattern(5)
 assert.equal(env.chosen,'EARLY')
 assert.match($('levels').textContent,/Early breakout/)
 assert.equal(env.valiChartPlan(feed.early[0].p),null)
 env.current=null
 const earlyTags=[]
 env.desk.overlay(new Map(b.map((r,i)=>[r[0],i])),x=>x*5,y=>y,500,400,earlyTags,b)
 assert(earlyTags.some(([name])=>name==='Early breakout 101'))
 feed.rows.push({s:'RISE',close:129,p:{vali:true,stage:'Rally',rise:.30,depth:0,peak:130,bars:1,day:feed.asof}})
 pattern(0)
 assert.equal(env.chosen,'RISE')
 assert.equal($('dyList').children.length,1)
 assert.match($('levels').textContent,/Watch only/)
 assert.equal(alerts.size,2)
 $('dyClose').onclick()
 assert(!env.desk.active())
 console.log('Vali background alerts, base filters, sweep and reversal tabs and drawings passed')
})

{
 const split={setPointerCapture(){}},pane={offsetWidth:576},canvas={clientWidth:960}
 let css='',saved=''
 const host={clientWidth:1536,style:{
  setProperty(k,v){css=v;pane.offsetWidth=parseFloat(v);canvas.clientWidth=1536-pane.offsetWidth},
  removeProperty(){css='';pane.offsetWidth=576;canvas.clientWidth=960},
  getPropertyValue(){return css}
 }}
 const ui={canvas,width:44,current:{bars:Array(500)},ResizeObserver:class{observe(){}},
  $:id=>({stockDivider:split,tracking:host,stockPane:pane})[id],
  local:{getItem:()=>saved,setItem:(k,v)=>saved=v,removeItem:()=>saved=''}}
 vm.runInNewContext(src.slice(src.indexOf('function stockDivider()'),src.indexOf('\nstockDivider()')+15),ui)
 const pointer=clientX=>({clientX,button:0,pointerId:3})
 split.onpointerdown(pointer(576));split.onpointermove(pointer(400));split.onpointerup(pointer(400))
 assert.equal(saved,'400');assert.equal(ui.width,53)
 split.onpointerdown(pointer(400));split.onpointermove(pointer(1500))
 assert.equal(pane.offsetWidth,916)
 split.onpointercancel(pointer(1500))
 assert.equal(pane.offsetWidth,400)
 split.ondblclick()
 assert.equal(saved,'');assert.equal(pane.offsetWidth,576);assert.equal(ui.width,44)
 console.log('Stock pane drag, chart density, resize limits, cancellation and reset passed')
}

// Exercise all three non-numbered tabs with the real request builder.
setImmediate(async()=>{
 const rows=Array.from({length:81},(_,i)=>[new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10),100,101,99,100,1e6])
 rows[12][3]=10;rows[62][2]=130
 const bounce=structuredClone(rows)
 rows[80].splice(1,4,99,101,97,100)
 bounce[79].splice(1,4,99,101,97,98);bounce[80].splice(1,4,98,101,98,100)
 const day=rows[80][0],calls=[]
 Object.assign(env,{base:'https://example.org',hosted:false,AbortSignal,candleCache:new Map(),
  rawDesk:{lens:{ready:true,asof:day,coverage:['A','B'].map(s=>({s,cap:'Small',history:true}))}},
  fetch:async(url,opts)=>{
   const req=new Request(url,opts),params=new URL(url).searchParams,s=params.get('symbol')
   if(url.includes('/api/chart'))return {ok:true,json:()=>({bars:s==='A'?rows:bounce})}
   if(params.has('feed'))return {ok:true,json:()=>({waiting:true})}
   calls.push(s)
   return {ok:true,json:()=>({symbol:s,day,financial:{}})}
  }})
 vm.runInNewContext(src.slice(src.indexOf('async function api('),src.indexOf("\n$('forget').onclick"))+src.slice(src.indexOf('function dyBars('),src.indexOf('function valiBases')),env)
 $('valiBtn').onclick()
 for(const [i,s] of [[2,'A'],[3,'A'],[4,'B']]){
  pattern(i)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(env.chosen,s)
  assert.equal($('dyList').children.length,1)
  assert.match($('levels').textContent,/Financial data unavailable/)
  assert.equal(calls.at(-1),s)
 }
 assert.deepEqual(calls,['A','A','B'])
 console.log('10-bar, 5-bar and low reversal GET requests and missing filing previews passed')
})

{
 const review=vm.runInNewContext(src.slice(src.indexOf('function riskReviews'),src.indexOf('function track(l,now)'))+';riskReviews',{fmt:String})
 const hit={day:'2026-12-31',level:100,bearish:true,kind:'Resistance sweep',plans:[['ema','2026-12-25']]}
 const local=new Map([['TEST',[['D','2026-12-27'],['W','2027-01-01']]]])
 const rows=review({TEST:hit},local)
 assert.equal(rows.length,2)
 assert.equal(rows[0].id,review({TEST:hit},local)[0].id)
 assert.notEqual(rows[0].id,review({TEST:{...hit,provisional:true}},local)[0].id)
 assert.equal(review({TEST:{...hit,bearish:false}},local).length,0)
 assert.equal(review({TEST:{...hit,plans:[]}}).length,0)
 console.log('Risk alert scope, idempotent keys, live and daily states passed')
}
