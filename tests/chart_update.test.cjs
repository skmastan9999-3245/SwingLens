const vm=require('vm'),fs=require('fs'),assert=require('node:assert/strict')
const html=fs.readFileSync('runner/web/index.html','utf8'),elements={}
const graphics=new Proxy({measureText:v=>({width:10}),createLinearGradient:()=>({addColorStop(){}})},{get:(t,k)=>t[k]||(()=>{})})
const graph={style:{},setPointerCapture(){},getContext:()=>graphics,clientWidth:1000,clientHeight:600}
function el(){return {
 set innerHTML(markup){for(const [,id] of markup.matchAll(/id="(.*?)"/g))elements[id]=el()},
 append(...nodes){this.children.push(...nodes);for(const n of nodes)if(n.id)elements[n.id]=n},
 before(n){this.append(n)},after(n){this.append(n)},prepend(n){this.append(n)},querySelectorAll(){return []},
 checked:false,value:'',style:{},options:[],children:[],dataset:{},setAttribute(){},classList:{toggle(){},remove(){}},close(){this.open=false},showModal(){this.open=true},removeAttribute(){},addEventListener(){},querySelector:()=>graph,replaceChildren(){},getBoundingClientRect(){return {}}}}
for(const [,id] of html.matchAll(/id="(.*?)"/g))elements[id]=el()
elements.menu.dataset.published='3.0.23'
const window={addEventListener(){}}
const calls=[]
const data={structuredClone,window,document:{createElement:el,head:el(),getElementById(id){assert(elements[id],id);return elements[id]},querySelector(q){return q==='#tracking aside'?el():null},addEventListener(){},body:el()},location:{origin:'https://swinglens-two.vercel.app',hash:'#runner='+'c'.repeat(64)},history:{replaceState(){}},ResizeObserver:class{observe(){}},setInterval(){},AbortSignal,devicePixelRatio:1,fetch:async(path,opts)=>{calls.push([path,JSON.parse(opts.body)]);return {ok:true,json:async()=>({ok:true,enabled:true,version:2})}}}
vm.createContext(data)
for(const filename of ['pairing','runner'])vm.runInContext(fs.readFileSync('runner/web/'+filename+'.js','utf8').replace(/\npoll\(\)\s*/,'\n'),data)
data.location.pathname='/'
const link=data.chartLink('M&M','W','breakout','priceBreak')
assert.equal(link,'https://swinglens-two.vercel.app/#chart=M%26M/W/breakout/priceBreak')
assert.deepEqual({...data.readChartLink(new URL(link).hash)},{symbol:'M&M',tf:'W',strategy:'breakout',stage:'priceBreak'})
assert.equal(data.readChartLink('#chart=BAD%2F/W/breakout/market'),null)
assert.equal(data.readChartLink('#chart=ABC/D/ema/strengthTab'),null)
{
 const state=new Map()
 elements.expandList.setAttribute=(k,v)=>state.set(k,v)
 elements.expandList.getAttribute=k=>state.get(k)
 elements.market.textContent='Tracked 450'
 elements.listFind.value='ABC'
 elements.expandList.onclick()
 assert.equal(state.get('aria-pressed'),'true')
 assert.equal(elements.listFind.placeholder,'Search Tracked…')
 elements.expandList.onclick()
 assert.equal(state.get('aria-pressed'),'false')
 assert.equal(elements.listFind.value,'ABC')
 elements.listFind.value=''
 let opened
 data.document.createElement=tag=>({click(){opened=this}})
 elements.tf.value='M'
 data.openChartTab('EMIL')
 assert.equal(opened.target,'_blank')
 assert.equal(opened.rel,'noopener noreferrer')
 assert.equal(new URL(opened.href).hash,'#chart=EMIL/M/ema/market')
 delete data.document.createElement
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const run=s=>vm.runInContext(s,data)
;(async()=>{
 assert.doesNotMatch(html.split('<details id="menu"')[1].split('</details>')[0],/href=|download|review/i)
 const offer={id:'e'.repeat(32),version:'3.0.23',later:false}
 for(const [price,color] of [[555.85,'red'],[570,'green'],[563.3,'']]){
  data.renderTicker({s:'BLACKBUCK',price,prev:563.3})
  assert.equal(elements.tickerName.textContent,'BLACKBUCK')
  assert.equal(elements.tickerName.className,'green')
  assert.equal(elements.tickerQuote.className,color)
 }
 data.renderTicker(null)
 assert.equal(elements.tickerQuote.textContent,'')
 assert.equal(elements.tickerName.className,'')
 const ready={version:'3.0.22',strategy:'ema20-small-v1',status:'Ready',lens:null}
 data.display(ready)
 assert.equal(elements.firstInstall.hidden,true)
 assert.equal(elements.checkRelease.textContent,'Update')
 await elements.checkRelease.onclick()
 data.display({...ready,updateOffer:{...offer,version:'3.0.24'}})
 assert.equal(calls.length,0,'a different version requires new approval')
 data.display(ready)
 await elements.approve.onclick()
 await elements.later.onclick()
 data.display({...ready,updateOffer:offer})
 assert.equal(calls.length,0)
 data.display(ready)
 await elements.approve.onclick()
 data.display({...ready,maintenanceBusy:true,updateOffer:offer})
 assert.equal(calls.length,0)
 data.display({...ready,updateOffer:offer})
 await elements.approve.onclick()
 await flush()
 assert.deepEqual(calls,[['http://127.0.0.1:8765/api/control/update',{id:offer.id,version:offer.version,accept:true}]])
 data.display(ready)
 assert.match(elements.offer.textContent,/Updating/)
 data.offline('Runner unavailable')
 assert.equal(elements.repair.hidden,true)
 data.display({...ready,version:offer.version})
 assert.equal(elements.upgrade.hidden,true)
 data.display({...ready,version:offer.version,updateOffer:{...offer,version:'3.0.24',later:true}})
 await elements.checkRelease.onclick()
 await flush()
 assert.equal(calls.length,2)
 assert.equal(calls.at(-1)[1].version,'3.0.24')
 data.display({...ready,version:'3.0.24'})
 const guarded={...ready,version:'3.0.24',marketGuard:true,autoUpdates:true,updateOffer:{...offer,version:'3.0.25'}}
 data.display(guarded)
 assert.equal(elements.marketInstaller.hidden,false)
 data.display({...guarded,manualMarketUpdate:true})
 assert.equal(elements.approve.hidden,false)
 data.confirm=()=>false
 await elements.approve.onclick()
 assert.equal(calls.length,2)
 data.confirm=()=>true
 await elements.approve.onclick()
 await flush()
 assert.equal(calls.at(-1)[1].marketRestart,true)
 data.display({...ready,version:'3.0.25'})
 // Initial pending status must not suppress discovery. Retries never approve a different release.
 elements.versionNote.textContent=''
 const pending={...ready,version:'3.0.25',releaseCheck:{pending:true,checked:0,result:''}}
 run("published='3.0.26'")
 data.display(pending)
 await elements.approve.onclick()
 assert.match(calls.at(-1)[0],/control\/check$/)
 const beforeRetry=calls.length
 data.display(pending)
 assert.equal(calls.length,beforeRetry)
 run('sending.lastCheck-=36000;sending.started-=36000')
 data.display(pending)
 assert.equal(calls.length,beforeRetry+1)
 assert.match(elements.offer.textContent,/Rechecking/)
 run('sending.started-=55000')
 data.display({...pending,releaseCheck:{checked:1,result:'failed',pending:false}})
 assert.match(elements.offer.textContent,/could not fetch/)
 assert.equal(elements.approve.textContent,'Retry')
 assert.equal(elements.marketInstaller.hidden,false)
 assert.match(elements.marketInstaller.href,/hybrid-v3[.]0[.]26$/)
 await elements.approve.onclick()
 await elements.later.onclick()
 data.display({...pending,updateOffer:{...offer,version:'3.0.26'}})
 assert.match(calls.at(-1)[0],/control\/check$/)
 // The current tab can finish discovery without another dashboard frame.
 data.display(pending)
 await elements.approve.onclick()
 const originalFetch=data.fetch
 data.fetch=async(path,opts)=>{
  if(path.endsWith('/api/runner?desk=1&update=1'))return {ok:true,json:async()=>({...pending,updateOffer:{...offer,version:'3.0.26'}})}
  return originalFetch(path,opts)
 }
 await data.refreshUpdateStatus()
 await flush()
 assert.match(calls.at(-1)[0],/control\/update$/)
 assert.equal(calls.at(-1)[1].version,'3.0.26')
 data.fetch=originalFetch
 data.display({...ready,version:'3.0.26'})
 elements.tf.value='D';elements.tool.value='pan';elements.showInk.checked=true;elements.future.value='20'
 data.fixture=Array.from({length:120},(_,i)=>[new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),100+i,102+i,99+i,101+i,400,100+i])
 assert.match(html,/value="10" selected>10%/)
 graph.clientWidth=1420
 elements.latest.click=()=>elements.latest.onclick()
 run("resetView();current={s:'TEST',bars:fixture};width=22;manualRange=[100,120]")
 elements.fitView.onclick()
 run("current={s:'TEST',bars:fixture};draw()")
 assert.equal(run('geometry.a.length'),65)
 assert.equal(run('geometry.slots'),72)
 assert.equal(run('manualRange'),null)
 assert.equal(elements.future.value,'10')
 assert.deepEqual(Array.from(data.chartBounds([100,110],[30,100,110,300],false,false)),[98,112])
 assert.deepEqual(Array.from(data.chartBounds([100,110],[30,100,110,300],false,true)),[30,300])
 const [lo,hi]=data.chartBounds([100,110],[0,100,110,300],true,false)
 assert(lo>90&&lo<=100&&hi>=110&&hi<120)
 // Desktop stock pane grows from ~399 to 576 CSS px at 125% display scaling.
 const spacing=[]
 for(const w of [1137,960]){
  graph.clientWidth=w
  run("resetView();current={s:'TEST',bars:fixture};draw()")
  spacing.push((w-88)/run('geometry.slots'))
  assert.equal(run('geometry.a.at(-1)[0]'),data.fixture.at(-1)[0])
 }
 assert(Math.abs(spacing[0]-spacing[1])<0.5)
 graph.clientWidth=1000;elements.future.value='20'
 run('resetView()')
 assert.equal(run('width'),46)
 assert.equal(elements.future.value,'20')
 run(`width=75;current={s:'TEST',bars:fixture};book={key:'/api/drawings',version:1,undo:[],redo:[],items:[
 {type:'line',color:'#1657aa',points:[[fixture[55][0],155],[fixture[95][0],195]]},
 {type:'level',color:'#1657aa',points:[[fixture[65][0],166]]}]};draw()`)
 const [[x,y,x2,y2]]=run('geometry.shapes[0].lines')
 const event={pointerId:1,offsetX:(x+x2)/2,offsetY:(y+y2)/2}
 const tips=[],backgrounds=[]
 graphics.fillRect=(x,y,w,h)=>{if(h===16||h===49)backgrounds.push(graphics.fillStyle)}
 graphics.fillText=s=>tips.push(s)
 elements.ema.checked=true
 graph.onpointermove(event)
 assert(tips.some(t=>t.startsWith('EMA 20  ₹175.00')))
 assert(tips.some(t=>t.startsWith('Trendline  ₹175.00')))
 assert.equal(backgrounds.at(-1),run('slChartInk.paper'))
 tips.length=0
 elements.ema.checked=false
 graph.onpointermove(event)
 assert(!tips.some(t=>t.startsWith('EMA 20  ₹')))
 tips.length=0
 graph.onpointerleave()
 assert(!tips.some(t=>t.startsWith('Trendline  ₹')))
 assert.equal(data.nearSegment(5,7,0,0,10,0,6),undefined)
 assert.equal(data.nearSegment(4,20,0,0,0,30,6).gap,4)
 graph.onpointerdown(event);graph.onpointerup(event)
 assert.equal(elements.inkMenu.hidden,false)
 elements.inkEdit.onclick()
 elements.inkColor.value='#aa1111';elements.inkColor.oninput()
 elements.inkSave.onclick();await flush()
 assert.equal(run('book.items[0].color'),'#aa1111')
 graph.onpointerdown(event);graph.onpointerup(event)
 elements.inkDelete.onclick();await flush()
 assert.equal(run('book.items.length'),1)
 assert.equal(run('book.items[0].type'),'level')
 elements.undo.onclick();await flush()
 assert.equal(run('book.items.length'),2)
 data.prompt=()=> 'Test note'
 for(const tool of ['line','ray','level','date','box','fib','measure','pen','note']){
  elements.tool.value=tool
  elements.tool.onchange()
  for(let n=0;n<2;n++){
   const to={...event,offsetX:event.offsetX+40,offsetY:event.offsetY+20+n*10}
   graph.onpointerdown(event);graph.onpointermove(to);graph.onpointerup(to);await flush()
   assert.equal(elements.tool.value,tool)
   assert.equal(run('book.items.length'),3+n)
   assert.equal(run('book.items.at(-1).type'),tool)
  }
  elements.undo.onclick();await flush()
  elements.undo.onclick();await flush()
 }
 elements.tool.value='pan';elements.tool.onchange()
 elements.lockInk.checked=true;graph.onpointerdown(event);graph.onpointerup(event)
 assert.equal(elements.inkMenu.hidden,true)
 let count=0
 data.fetch=async path=>{
  count++
  assert.match(path,/symbol=TEST&interval=D&before=2026-01-01$/)
  return {ok:true,json:async()=>({bars:[...data.fixture.map(b=>[b[0].replace('2026','2025'),...b.slice(1)]),...data.fixture],more:true})}
 }
 run("chosen='TEST';chartData=fixture;offset=45;paint=()=>{current.bars=chartData;draw()};draw()")
 const start={pointerId:1,offsetX:50,offsetY:90},end={...start,offsetX:300}
 graph.onpointerdown(start);graph.onpointermove(end);graph.onpointerup(end)
 await flush()
 assert.equal(count,1)
 assert.equal(run('chartData.length'),240)
 assert.match(run('geometry.a[0][0]'),/^2025-/)
 assert.equal(run('width'),75)
 assert.equal(run("displayDate('2026-07-14')"),'14-07-2026')
 assert.equal(run("chartTime('2026-07-14 09:15')"),'14-07-2026 09:15 IST')
 const labels=[]
 graphics.fillText=s=>labels.push(s)
 elements.marks.checked=true
 run("manualRange=[275,457];draw()")
 assert.equal(run('manualRange'),null)
 assert.match(elements.ohlc.textContent,/^\d{2}-\d{2}-\d{4}/)
 run("pastTrades=[{s:'TEST',signal:chartData[60][0],opened:chartData[61][0],entry:161,price:185,day:chartData[85][0]}];offset=115;draw()")
 assert(labels.some(s=>s.startsWith('Past Entry')))
 assert(labels.some(s=>s.startsWith('Past Exit')))
 assert(labels.some(s=>s.startsWith('Past SL')))
 assert(labels.some(s=>s.startsWith('Past Target')))
 labels.length=0
 run(`pastTrades.push({s:'TEST',signal:chartData[88][0],opened:chartData[89][0],entry:189,price:197,day:chartData[107][0],reason:'Time exit'})
 draw()`)
 assert.equal(labels.filter(s=>s.startsWith('Past Entry')).length,2)
 assert.equal(labels.filter(s=>s.startsWith('Past Exit')).length,2)
 run('hover=6+(93-geometry.first+.5)*geometry.step;draw()')
 assert.equal(elements.tradeReview.hidden,false)
 assert.match(elements.tradeReview.textContent,/Time exit/)
 assert.match(elements.tradeReview.textContent,/19 bars/)
 assert.equal(run("JSON.stringify(stopSegments({geetha:true,support:91,trail:[['a',98],['b',104]]},2,6,new Map([['a',3],['b',6]])))"),'[[2,3,91],[4,6,98]]')
 run('hover=-1;draw()')
 assert.equal(elements.tradeReview.hidden,true)
 for(const state of [false,true,false,true]){
  elements.marks.checked=state
  run('manualRange=[275,457]')
  elements.marks.onchange()
  assert.equal(run('manualRange'),null)
  assert(run('geometry.a.some(b=>b[4]>=geometry.price(geometry.base)&&b[4]<=geometry.price(0))'))
 }
 console.log('Date, stale price scale, historical overlays and level toggles passed')
 elements.breakoutTab.onclick()
 elements.showVolume.checked=false
 elements.showVolume.onchange()
 assert.equal(elements.vol.checked,false)
 elements.vol.checked=true
 elements.vol.onchange()
 assert.equal(elements.showVolume.checked,true)
 run(`rawDesk={now:Date.parse('2027-01-01T06:00:00Z')/1000};scanG={asof:'2026-12-31'}`)
 assert.equal(run(`livePullback({tick:rawDesk.now,live:true,price:110,trigger:{pivot:100,lines:[]}}).stage`),'Live Breakout')
 for(const [live,price] of [[false,110],[true,100]]){
  assert.equal(run(`livePullback({tick:rawDesk.now,live:${live},price:${price},trigger:{pivot:100,lines:[]}})`),undefined)
 }
 // A saved observation remains selectable alongside the same stock's
 // daily confirmed breakout, even when market is closed and no tick is fresh.
 run(`rawDesk={now:Date.parse('2027-01-01T14:11:00Z')/1000};scanG={asof:'2027-01-01',rows:[{s:'TEST',stage:'Breakout',signal:'2027-01-01',pivot:100}]};
  selectG=false;nextG=Infinity;
  globalThis.journalLens=geethaLens({asof:'2027-01-01',ready:true,coverage:[{s:'TEST',live:false,price:101}],
    breakoutLive:{liveDay:'2027-01-01',liveEvents:[{s:'TEST',stage:'Live Breakout',pivot:100,asof:'2027-01-01',tick:1798779600,close:101}]}})`)
 assert.equal(run("stageSetup(journalLens.coverage[0],'liveBreak').stage"),'Live Breakout')
 assert.equal(run("stageSetup(journalLens.coverage[0],'preview').stage"),'Breakout')
 assert.equal(run('journalLens.liveEvents.length'),1)
 run(`globalThis.recovered={s:'TEST',stage:'Live Breakout',evidence:'daily-high',asof:'2027-01-01',pivot:100,sessionHigh:105,close:98};
  scanG.closedCrossings=[recovered];globalThis.eodLens=geethaLens({asof:'2027-01-01',ready:true,
    coverage:[{s:'TEST',live:false,price:98}],breakoutLive:{liveDay:'',liveEvents:[]}})`)
 assert.equal(run("stageSetup(eodLens.coverage[0],'liveBreak').evidence"),'daily-high')
 assert.equal(run('eodLens.liveEvents[0].tick'),undefined)
 assert.equal(run("stageSetup(eodLens.coverage[0],'preview').stage"),'Breakout')
 assert.equal(run("sessionBreakouts(scanG,{liveDay:'2027-01-04',liveEvents:[]}).records.length"),0)
 assert.equal(run("sessionBreakouts(scanG,{liveDay:'2027-01-01',liveEvents:[{s:'TEST',asof:'2027-01-01',tick:123}]}).records[0].tick"),123)
 run('nextG=0')
 run('rawDesk=null;scanG=null')
 assert.equal(elements.strategy.value,'breakout')
 assert.equal(run('scanPath()'),'/api/breakout')
 assert.equal(run('stages.saved'),'Breakout Soon')
 assert.equal(run('stages.matches'),'Retest')
 run("watch=['M&M'];directory=stockIndex({'M&M':'Mahindra'});syncDirectoryPrices({directoryTicks:[['M&M',1700000000,510]]});tab='watchTab';renderTabs()")
 assert.equal(run('inWatch()&&watchRows()[0].price'),510)
 assert.equal(elements.watchTab.hidden,false)
 run("tab='saved';watch=[];directory.clear()")
 assert.equal(run('inWatch()'),false)
 labels.length=0
 run(`chartData=fixture;current={s:'TEST',bars:fixture}
 pastBases=[{s:'TEST',breakout:true,stage:'Breakout Soon',kind:'Cup & handle',start:[fixture[10][0],110],peak:[fixture[100][0],200],
   pivot:200,asof:fixture[101][0],support:193,boxHigh:200,box:fixture[96][0],tight:4,volume:2,
   curves:[[fixture[10][0],110,fixture[40][0],140,fixture[95][0],195]],lines:[]}]
 offset=0;width=120;draw()`)
 assert(labels.some(s=>s==='Cup & handle'))
 assert(labels.some(s=>s.startsWith('Resistance ')))
 assert(labels.some(s=>s.startsWith('Vol 2.0')))
 for(const tf of ['W','M']){
  elements.tf.value=tf
  elements.patternScope.value='native'
  labels.length=0;run('draw()')
  assert(labels.includes('Cup & handle'))
  assert.equal(run('nativePeriod()'),true)
  elements.patternScope.value='daily'
  assert.equal(run('nativePeriod()'),false)
 }
 assert.equal(run("bucket('2026-12-28','W')===bucket('2027-01-01','W')"),true)
 assert.equal(run("bucket('2026-12-28','M')===bucket('2027-01-01','M')"),false)
 elements.tf.value='D'
 run(`universe=[{s:'A',setup:{stage:'Breakout',signal:'2026-11-10'}},{s:'B',setup:{stage:'Breakout Soon'}},{s:'C',setup:{stage:'Base'}}]
  scanG={research:{stocks:{A:{pass:true,sector:{},financial:{score:100}}}}}`)
 elements.strengthFilter.value='confirmed'
 assert.equal(run("candidates().map(r=>r.s).join()"),'A')
 elements.strengthFilter.value='unknown'
 assert.equal(run("candidates().map(r=>r.s).join()"),'B')
 run('universe=[];scanG=null')
 elements.strategy.value='ema';elements.strategy.onchange()
 assert.equal(run('pastBases.length'),0)
 assert.equal(run('breakout'),false)
 run(`geetha=true;breakout=false;rawDesk={lens:{asof:fixture[119][0],coverage:[{s:'TEST',price:100,prev:90}]}};
   universe=[{...rawDesk.lens.coverage[0],dayVolume:98765432}];renderCoverage=()=>{};chosen='TEST';
   chartData=structuredClone(fixture);$('tf').value='D'
   paint=()=>liveBar({...universe[0],bars:chartData})
   updateTicks([['TEST',Date.parse(fixture[119][0]+'T06:00:00Z')/1000,225]])`)
 assert.equal(run("chartData.at(-1)[5]"),98765432)
 assert.equal(run("chartData.at(-1)[4]"),225)
 assert.equal(run("chartData.at(-1)[2]"),225)
 assert.equal(run("rawDesk.lens.coverage[0].price"),225)
 assert.equal(run("universe[0].live"),true)
 run("updateTicks([['TEST',1,3]])")
 assert.equal(run("universe[0].price"),225)
 assert.equal(run("shownMove({source:'Stale',lastPrice:102,price:null,prev:100})"),'+2.00%')
 assert.equal(run("shownPrice({source:'Waiting',lastPrice:102,price:null})"),null)
 assert.equal(run(`(()=>{
   const pos=new Map(fixture.map((r,i)=>[r[0],i]))
   const p=(l,h,r)=>({start:[fixture[l][0],100],peak:[fixture[h][0],125],asof:fixture[r][0],stage:'Consolidation'})
   const now=p(63,91,110)
   const picks=visibleBases([p(1,12,24),p(60,84,101),now],pos,120,now)
   return picks.length===2&&picks[0].p===now&&picks[1].lo===1
 })()`),true)
 assert.equal(run(`(()=>{
   const bars=structuredClone(fixture)
   bars[30][2]=150
   const early=priceOutlines(bars,bars[34][0])
   const late=priceOutlines(bars,bars[40][0])
   return !early.length&&late.length===1&&late[0].priceOnly&&!late[0].signal&&late[0].asof===bars[40][0]
 })()`),true)
 console.log('Streamed price, daily candle, non-overlapping history and price-only cutoff passed')
 console.log('Drag at left boundary added earlier candles in one request, preserving zoom')
 console.log('Single-click update, version binding, cancellation, busy/reconnect, drawing hit, edit, delete and undo passed')
})().catch(e=>{console.error(e);process.exitCode=1})

// Inbox receipts are independent of desktop notification permission.
{
 const storage=new Map()
 data.testStorage={setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)}
 run("local=testStorage;earlierAlert('exit:GICRE:2026-12-20');refreshInbox()")
 assert.equal(run("inboxView('all').length"),1)
 assert.equal(run("inboxView('unread').length"),0)
 const add="receiveAlert('id','SUDEEPHRM','breakout','Entry','Entry ₹1,600',1800000000)"
 assert.equal(run(add),true)
 assert.equal(run(add),false)
 run("refreshInbox();$('readAll').onclick()")
 assert.equal(run("inboxView('read').length"),1)
 run("inbox.clear();restoreAlert(inboxPrefix+'id',local.getItem(inboxPrefix+'id'))")
 assert.equal(run("inboxView('read')[0].s"),'SUDEEPHRM')
 run("setRead(inbox.get('id'),false);refreshInbox()")
 assert.equal(elements.alertCount.textContent,1)
 run('inbox.clear();local=window.localStorage;refreshInbox()')
}

{
 const setup={breakout:true,stage:'Live Breakout',pivot:100,support:95}
 const v=data.tradeLevels({setup})
 assert.equal(v.preview,true)
 assert.deepEqual([v.ref,v.maxEntry,v.target,v.third,v.stop],[100,103,110,115,95])
 assert.equal(data.tradeLevels({setup:{...setup,stage:'Price Break'}}),null)
 assert.equal(data.tradeLevels({setup:{...setup,support:100}}),null)
 assert.equal(data.tradeLevels({setup:{...setup,signal:'2026-12-31',stage:'Breakout'}}).preview,false)
 assert.equal(data.tradeLevels({setup:{...setup,entry:102,stage:'Breakout',target:116}}).target,116)
}

// Exercise stage changes against real list rendering with an isolated dashboard.
{
 const ids=Object.fromEntries(Object.keys(elements).map(id=>[id,el()]))
 for(const element of Object.values(ids))element.querySelector=()=>({...graph})
 const root=ids.all
 root.parentNode={}
 root.replaceChildren=(...rows)=>{root.children=rows;root.firstChild=rows[0]}
 root.querySelector=()=>null
 ids.stagePicker.options=Array.from(html.split('id="stagePicker"')[1].split('</select>')[0].matchAll(/option value="(.*?)"/g),m=>({value:m[1]}))
 const doc={...data.document,querySelector:q=>q==='#tracking aside'?el():({...graph}),getElementById:id=>ids[id],createElement(){
  const row=el(),pick=el()
  row.firstChild=el();row.lastChild=pick
  pick.firstChild={firstChild:el(),lastChild:el()};pick.children=[pick.firstChild,el(),el()];pick.lastChild=pick.children[2]
  return row
 }}
 const desk=vm.createContext({...data,document:doc,location:{origin:'http://127.0.0.1:8765',hash:'#chart=ABC/D/breakout/market'}})
 const execute=s=>vm.runInContext(s,desk)
 for(const file of ['pairing','runner'])execute(fs.readFileSync('runner/web/'+file+'.js','utf8').replace(/\npoll\(\)\s*/,'\n'))
 execute(`paint=()=>{};scanReady=true;universe=Array.from({length:51},(_,i)=>({s:'STOCK'+i,price:100,setup:{stage:i?'Price Break':'Base',kind:'Test'}}));renderTabs()`)
 assert.equal(ids.stagePicker.options.length,8)
 assert.equal(ids.stagePicker.options[5].textContent,'Price Break 50')
 assert.equal(ids.stageTabs.hidden,true)
 ids.stagePicker.value='priceBreak';ids.stagePicker.onchange()
 assert.equal(root.children.length,50)
 assert.equal(execute('chosen'),'STOCK1')
 ids.listFind.value='stock50';ids.listFind.oninput()
 assert.equal(root.children.length,1)
 assert.equal(root.firstChild.dataset.s,'STOCK50')
 assert.equal(ids.listCount.textContent,'1 / 50')
 ids.stagePicker.value='market';ids.stagePicker.onchange()
 assert.equal(ids.listFind.value,'')
 assert.equal(root.firstChild.dataset.s,'STOCK0')
 console.log('Breakout dropdown, row counts, scoped search and stage switch passed')
}

// Vali: support must predate the sweep. Model trades start only after approval.
{
 const bars=Array.from({length:80},(_,i)=>[new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10),100,101,99,100,1e6])
 bars[12][3]=10
 bars[62][2]=130
 bars[79].splice(1,4,99,101,97,100)
 const setup=data.valiSetup(bars,79)
 assert.equal(setup.trigger,99)
 assert.equal(setup.floor,97)
 assert.equal(setup.bars,10)
 assert(setup.rise>=7)
 const legs=bars.map(r=>r.slice())
 legs[22][2]=160
 legs[50][3]=98
 legs[62][2]=135
 const recovered=data.valiSetup(legs,79)
 assert.equal(recovered.run[1][0],legs[22][0])
 assert.equal(recovered.peakDay,legs[62][0])
 assert.equal(recovered.rise,15)
 legs[22][2]=200
 legs[62][2]=120
 assert.equal(data.valiSetup(legs,79),null)
 assert.equal(data.valiSetup(bars,79,'short').bars,5)
 assert(!data.valiOpen(setup,['',106,108,101]))
 const both=bars.concat([['2026-11-21',100,136,90,100,1e6]])
 const approved=new Map([[setup.day,{}]])
 assert.equal(data.valiReplay(both,.08,126,.35,new Map()).log.length,0)
 const trade=data.valiReplay(both,.08,126,.35,approved).log[0]
 assert.equal(trade.reason,'SL hit')
 assert.equal(trade.fill,92)
 bars[79][4]=98
 assert.equal(data.valiSetup(bars,79),null)
 const bounce=bars.concat([['2026-11-21',98,101,98,100,1e6]])
 assert.equal(data.valiSetup(bounce,80,'bounce').floor,97)
}

// Vali numbers only completed bases, keeping support fixed before a retest.
{
 const bars=[]
 function add(o,h,l,c,v=1e6){
  bars.push([new Date(Date.UTC(2025,0,bars.length+1)).toISOString().slice(0,10),o,h,l,c,v])
 }
 for(let i=0;i<40;i++)add(100,101,99,100)
 add(101,130,100,129)
 for(let n=1;n<=5;n++){
  const peak=120+n*10,level=peak-8
  for(let j=0;j<5;j++)add(peak-3,peak-1,level,peak-2)
  const watch=data.valiBases(bars).get(bars.length-1)
  assert.equal(watch.baseNo,n)
  assert.equal(watch.stage,'Watching')
  assert(!data.valiOpen(watch,['',level,peak,level]))
  add(level+2,peak-1,level,level+1)
  const idx=bars.length-1
  assert.equal(data.valiBases(bars).get(idx).stage,'Near support')
  add(peak-1,peak+10,peak-2,peak+8,3e6)
  const signals=data.valiBases(bars)
  assert.equal(signals.get(idx).trigger,level)
  const breakout=signals.get(idx+1)
  assert.equal(breakout.stage,'Breakout')
  assert.equal(breakout.baseNo,n)
  assert(data.valiOpen(breakout,['',peak+1,peak+2,peak]))
  assert(!data.valiOpen(breakout,['',peak*1.04,peak*1.05,peak]))
 }
 bars.splice(47)
 add(121,126,120,124)
 const sweep=data.valiBases(bars).get(47)
 assert.equal(sweep.stage,'Sweep')
 assert.equal(sweep.trigger,122)
 add(123,125,121,124)
 assert.equal(data.valiReplay(bars,.08,126,.35,new Map(),'sequence').last,null)
 const approved=new Map([[sweep.day,{}]])
 const t=data.valiReplay(bars,.08,126,.35,approved,'sequence').last
 assert.equal(t.entry,123)
 assert.equal(t.baseNo,1)
 assert.equal(t.route,'Sweep')
 // A long correction must preserve the consumed base until a new one forms.
 const saved=bars.length
 for(let j=0;j<68;j++)add(102,107,100,105)
 add(126,132,125,129)
 for(let j=0;j<4;j++)add(128,129,124,127)
 assert(!data.valiBases(bars).has(bars.length-1))
 add(128,129,124,127)
 const recovered=data.valiBases(bars).get(bars.length-1)
 assert.equal(recovered.baseNo,2)
 assert.equal(recovered.stage,'Watching')
 assert(!data.valiOpen(recovered,['',125,130,124]))
 bars.splice(saved)
 add(120,123,85,90)
 add(90,91,85,89)
 add(90,115,90,114)
 for(let j=0;j<5;j++)add(110,114,108,111)
 assert.equal(data.valiBases(bars).get(bars.length-1).baseNo,1)
 console.log('Vali numbered bases, proximity, sweep, gap, filing gate and reset passed')
}

// A sweep can lead to a separate breakout and retest without a second fill.
{
 const t={vali:true,stage:'Sweep',day:'2026-05-21',trigger:100,bars:5,pivot:110}
 assert.equal(data.valiChartPlan({...t,stage:'Near support'}),null)
 assert.equal(data.valiChartPlan(t).est,true)
 const bars=Array.from({length:21},(_,i)=>['2026-05-'+String(i+1).padStart(2,'0'),100,102,98,101,1e6])
 Object.assign(t,{entry:102,opened:'2026-05-22',stage:'Open',stop:93.84,target:137.7})
 const levels=data.valiChartPlan(t)
 assert.equal(levels.day,t.opened)
 assert.equal(levels.est,false)
 assert.equal(levels.target,137.7)
 assert.equal(levels.stop,93.84)
 function step(day,o,h,l,c,v){
  bars.push([day,o,h,l,c,v])
  data.valiMilestones(t,bars,bars.length-1)
 }
 step('2026-05-22',102,113,101,111,1e6)
 assert(!t.breakoutDay)
 step('2026-05-25',109,115,108,114,2e6)
 assert.equal(t.breakoutDay,'2026-05-25')
 assert(!t.retest)
 step('2026-05-26',111,113,108,109,1e6)
 assert(!t.retest)
 step('2026-05-27',110,114,109,112,1e6)
 step('2026-05-28',110,115,110,113,1e6)
 assert.equal(t.retest,'2026-05-27')
 assert.equal(t.entry,102)
}
