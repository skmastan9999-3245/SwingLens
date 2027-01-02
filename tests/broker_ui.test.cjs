const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const src=fs.readFileSync('runner/web/broker.js','utf8'),html=fs.readFileSync('runner/web/broker.html','utf8')
assert(!html.includes('Current access token'), 'manual token UI must not appear in daily login')
const ids={};for(const id of ['appId','appSecret','plan','begin','login','loginHint','complete','result','disconnect','brokerStatus','feedState','savedConnection','newApp','rememberRow','remember','vaultNote','savedSummary','secretFeedback','authFeedback','resume','usePrime','change','forget'])ids[id]={value:'',disabled:false,hidden:false,dataset:{},removeAttribute(name){delete this[name]}}
const window={};window.parent=window
const reqs=[]
const ctx={window,document:{getElementById(id){return ids[id]},querySelectorAll(){return [ids.begin,ids.complete,ids.disconnect]}},URL,AbortSignal,setInterval(){},fetch:async(path,opts)=>{reqs.push({path,body:opts.body&&JSON.parse(opts.body)})
 const value=path.endsWith('/status')?{mode:'replay',status:'demo'}:path.endsWith('/saved')?{available:true,saved:false}:path.endsWith('/start')?{login_url:'https://api-t1.fyers.in/api/v3/generate-authcode?state=fixture'}:path.endsWith('/complete')?{mode:'fyers-smart',state:'verified'}:{mode:'replay'}
 return {ok:true,json:async()=>value}
}}
vm.runInNewContext(src,ctx)
;(async()=>{
 assert(ids.complete.disabled&&ids.result.disabled)
 ids.appId.value='TEST-100';ids.plan.value='fyers-smart'
 await ids.begin.onclick();assert.match(ids.secretFeedback.textContent,/App Secret is required/);assert.equal(ids.secretFeedback.dataset.kind,'error');assert(!reqs.some(r=>r.path.endsWith('/start')))
 ids.appSecret.value='fixture-secret';ids.appSecret.oninput();assert.match(ids.secretFeedback.textContent,/Secret entered/)

 await ids.begin.onclick()
 assert.equal(ids.appSecret.value,'');assert.match(ids.secretFeedback.textContent,/Secret received securely/);assert.equal(ids.secretFeedback.dataset.kind,'success')
 assert.equal(ids.login.hidden,false);assert.equal(ids.complete.disabled,false)
 assert.equal(reqs.find(r=>r.path.endsWith('/start')).body.redirect,'https://trade.fyers.in/api-login/redirect-uri/index.html')
 ids.result.value='fixture-auth-code';await ids.complete.onclick()
 assert.equal(ids.complete.disabled,false);assert.match(ids.authFeedback.textContent,/Copy the entire/);assert(!reqs.some(r=>r.path.endsWith('/complete')))
 ids.result.value='https://trade.fyers.in/api-login/redirect-uri/index.html?auth_code=fixture&state=fixture';await ids.complete.onclick()
 assert(reqs.some(r=>r.path.endsWith('/complete')));assert(ids.complete.disabled);assert.equal(ids.result.value,'');assert.match(ids.authFeedback.textContent,/quote verified/)
 for(const file of ['index.html','runner.js','broker.html','notifications.html']){
  const page=fs.readFileSync('runner/web/'+file,'utf8')
  assert.doesNotMatch(page,/window[.]open[(]|Update the Windows runner/)
  for(const link of page.matchAll(/<a [^>]*target="_blank"[^>]*>/g))assert.match(link[0],/rel="noopener noreferrer"/)
  if(file!=='index.html')assert.doesNotMatch(page,/swinglens-hybrid:/)
 }
 const empty=fs.readFileSync('runner/web/index.html','utf8').split('<section id="empty"')[1].split('</section>')[0]
 assert.doesNotMatch(empty,/Download Windows runner|Start &amp; pair/)
 assert.match(html,/id="login"[^>]*target="_blank" rel="noopener noreferrer"/)
 assert.match(empty,/href="swinglens-hybrid:\/\/open"/)
 await ids.usePrime.onclick()
 assert(reqs.some(r=>r.path.endsWith('/start')&&r.body.use_saved&&r.body.mode==='fyers-prime'))
 const pending={...ctx,fetch:async()=>({ok:true,json:async()=>({pendingLogin:true})})}
 vm.runInNewContext(src,pending)
 await vm.runInNewContext('loadSaved()',pending)
 assert.equal(ids.complete.disabled,false)
 assert.match(ids.authFeedback.textContent,/finish this login/)
 console.log('Separate-tab login and pending FYERS login recovery passed')
 console.log('FYERS guided login UI: one URL input, correct order and local credential clearing passed')
})().catch(e=>{console.error(e);process.exitCode=1})

// Exercise model state independently of the browser or a broker account.
{
 const desk=fs.readFileSync('runner/web/runner.js','utf8')
 const scope={}
 for(const [a,b] of [['const rupees=', 'let local,session'],['function change(', 'function stamp('],['function tradeLevels(', 'function liveAlerts(']]){
  vm.runInNewContext(desk.slice(desk.indexOf(a),desk.indexOf(b)),scope)
 }
 const q={s:'ABC',live:true,price:110,preview:111}
 const plan={s:'ABC',entry:100,target:114,stop:93}
 assert.equal(scope.tradeLevels(q,null,null).estimate,true)
 assert.equal(scope.tradeLevels(q,{close:98},null).ref,98)
 assert.equal(scope.tradeLevels(q,plan,null).move,'+10.00%')
 assert.equal(scope.tradeLevels({...q,live:false},plan,null).move,'—')
 assert.equal(scope.tradeLevels({...q,live:false},null,null),null)
 const lens={coverage:[q],rows:[plan],liveEvents:[{s:'ABC',tick:100,price:109}],exits:[{s:'ABC',entry:100,price:93}]}
 assert.equal(scope.alertRows(lens,'').length,3)
 assert.equal(scope.alertRows(lens,'exit')[0].values[8],'-7.00%')
 assert.equal(scope.alertRows(lens,'preview')[0].values[4],'Ref ₹109.00')
 assert.equal(scope.alertRows(lens,'plan')[0].values[5],'₹114.00')
}

{
 const desk=fs.readFileSync('runner/web/runner.js','utf8')
 const page=fs.readFileSync('runner/web/index.html','utf8')
 const ids=new Set([...page.matchAll(/id="([^"]+)"/g)].map(m=>m[1]))
 // Include the tracker, scanner and guide templates mounted by the dashboard.
 for(const [,markup] of desk.matchAll(/\.innerHTML\s*=\s*`([\s\S]*?)`/g))
  for(const [,id] of markup.matchAll(/\bid="([^"]+)"/g))ids.add(id)
 for(const [,id] of desk.matchAll(/\$\('([^']+)'\)/g))assert(ids.has(id),'Missing control '+id)
 const scope={}
 vm.runInNewContext(desk.slice(desk.indexOf('function searchKey('),desk.indexOf('async function syncCatalog(')),scope)
 const tracked=[{s:'RELIANCE',live:true},{s:'ABC'}]
 const index=scope.stockIndex({'M&M':'Mahindra & Mahindra','RELIANCE':'Reliance Industries','RELIANCEPP':'Test','SBIN':'State Bank of India','BAJAJ-AUTO':'Bajaj Auto'})
 const find=s=>scope.findStocks(index,tracked,s)
 assert.equal(find('NSE:RELIANCE-EQ')[0],tracked[0])
 assert.equal(find('  reliance.ns ').length,2)
 assert.equal(find('state bank')[0].s,'SBIN')
 assert.equal(find('m&m')[0].s,'M&M')
 assert.equal(find('BAJAJ AUTO')[0].s,'BAJAJ-AUTO')
 assert.equal(find('abc')[0],tracked[1])
 assert.equal(find('NO_SUCH_COMPANY').length,0)
 const stage=[tracked[0],{s:'M&M'},{s:'OTHER',name:'Bajaj Parts'}]
 assert.equal(scope.filterList(stage,index,'state bank').length,0)
 assert.equal(scope.filterList(stage,index,'industries')[0],tracked[0])
 assert.equal(scope.filterList(stage,index,'m&m')[0],stage[1])
 assert.equal(scope.filterList(stage,index,'bajaj')[0],stage[2])
 assert.equal(scope.filterList(stage,index,''),stage)
}
{
 const desk=fs.readFileSync('runner/web/runner.js','utf8')
 const ctx={}
 for(const [start,end] of [['function patterns(', 'function focusTrade('],['function feedLabel(', 'function display(d)']]){
  vm.runInNewContext(desk.slice(desk.indexOf(start),desk.indexOf(end)),ctx)
 }
 const bars=Array.from({length:107},(_,j)=>{
  const p=j===106?147:100+Math.min(100,j)*.5
  return [String(j+1000),p,p+1,p-1,p,100]
 })
 let ema=100
 for(const b of bars){ema+=(b[4]-ema)*2/21;b.push(ema)}
 assert.equal(ctx.patterns(bars,'1105').length,0)
 assert.equal(ctx.patterns(bars,'1106').length,1)
 const trade={s:'TEST',signal:'1106',opened:'1107',entry:150}
 assert.equal(ctx.historyRows('TEST',bars,'1106',null,[],[])[0].pattern,true)
 assert.equal(ctx.historyRows('TEST',bars,'1106',null,[trade],[])[0],trade)
 const data={status:'FYERS reconnecting; awaiting fresh trades',now:Date.parse('2026-12-31T15:37:00+05:30')/1000,lens:{coverage:[]}}
 assert.match(ctx.feedLabel(data),/Outside regular hours/)
 assert.match(ctx.feedLabel({...data,now:data.now-3600}),/No recent trades/)
 assert.match(ctx.feedLabel({...data,status:'FYERS connection interrupted · reconnecting'}),/interrupted/)
}
{
 const desk=fs.readFileSync('runner/web/runner.js','utf8'),chart={}
 vm.runInNewContext(desk.slice(desk.indexOf('function nextSlot('),desk.indexOf('let manualRange=')),chart)
 assert.equal(chart.nextSlot('2027-01-01 15:25','5'),'2027-01-04 09:15')
 assert.equal(chart.nextSlot('2026-12-31','D'),'2027-01-01')
 assert.equal(chart.nextSlot('2027-01-31','M'),'2027-02-01')
 assert.equal(chart.chartWindow(1,90,20,0).empty,1)
 assert.equal(chart.chartWindow(300,80,20,0).empty,20)
 assert.equal(chart.chartWindow(300,80,20,25).empty,0)
 const values=chart.seriesValues(Array.from({length:200},(_,i)=>['',i,i,i,i,1]),false)
 assert.equal(values[198].ema200,null)
 assert.ok(values[199].ema200>values[199].sma200)
 assert.equal(values[198].sma200,null)
 assert.equal(values[199].sma200,99.5)
 assert.equal(values[199].rsi,100)
 for(const log of [true,false]){
  const scale=chart.priceTransform(50,500,log,450,1)
  assert(Math.abs(scale.price(scale.y(233))-233)<1e-8)
 }
}
{
 const src=fs.readFileSync('runner/web/runner.js','utf8'),app={}
 for(const [a,b] of [['function nextSlot(', 'let manualRange='],['function tileSymbols(', 'function drawTile('],['function compareVersion(', '// The hosted version']]){
  vm.runInNewContext(src.slice(src.indexOf(a),src.indexOf(b)),app)
 }
 assert(app.compareVersion('3.0.23','3.0.9')>0)
 const bars=Array.from({length:60},(_,i)=>['',i,i,i,i,10])
 const studies=app.seriesValues(bars,false,9,'SMA')
 assert.equal(studies[8].ma,4)
 assert.equal(studies[24].macd,null)
 assert.equal(studies[32].signal,null)
 assert.equal(studies[59].hist,studies[59].macd-studies[59].signal)
 assert.equal(app.nextSlot('2026-12-31','W'),'2027-01-04')
 assert.deepEqual([...app.tileSymbols([{s:'A'},{s:'B'},{s:'C'}],'A',['B'],['C','OLD'],4)],['C','A','B'])
 const menu={open:true,contains:t=>t==='inside',querySelector:()=>({contains:t=>t==='summary'})}
 const listeners={},target={document:{addEventListener:(n,f)=>listeners[n]=f},window:{addEventListener:(n,f)=>listeners[n]=f},runnerMenu:menu}
 vm.runInNewContext(src.slice(src.indexOf("document.addEventListener('pointerdown'"),src.indexOf("let published=")),target)
 listeners.pointerdown({target:'outside'});assert(!menu.open)
 menu.open=true;listeners.click({target:'inside'});assert(!menu.open)
 menu.open=true;listeners.blur();assert(!menu.open)
 console.log('Projection, MACD, custom moving averages, saved comparison layout and menu dismissal passed')
}
{
 const source=fs.readFileSync('scripts/dashboard-refresh.js','utf8')
 let clock=0,refresh,reloads=0,open=false,server='a'.repeat(24)
 const state={Date:{now:()=>clock},full:false,draft:null,drag:null,editing:null,selection:null,saving:false,savingPolicy:false,
   sending:false,book:{},latestReport:{},connected:true,local:{getItem:()=>true},
   session:{getItem(){return this.val},setItem(k,v){this.val=v}},location:{reload(){reloads++}},
   setInterval(fn){refresh=fn},document:{addEventListener(){},querySelector(q){return q.startsWith('meta')?{content:'a'.repeat(24)}:open}},
   AbortSignal,fetch:async()=>({ok:true,json:async()=>({build:server})})}
 vm.runInNewContext(source,state)
 ;(async()=>{
   clock=30000;await refresh();assert.equal(reloads,0)
   server='b'.repeat(24);open=true;await refresh();assert.equal(reloads,0)
   open=false;state.book.writing=true;await refresh();assert.equal(reloads,0)
   state.book.writing=false;state.latestReport.maintenanceBusy=true;await refresh();assert.equal(reloads,0)
   state.latestReport.maintenanceBusy=false;await refresh();await refresh();assert.equal(reloads,1)
   console.log('Idle refresh and unsaved edits, login, dialog and reload-loop protection passed')
 })().catch(e=>{console.error(e);process.exitCode=1})
}

require('./chart_update.test.cjs')
require('./options.test.cjs')
require('./automate_ui.test.cjs')
for(const mode of ['','1']){
 require('node:child_process').execFileSync(process.execPath,['tests/options_ui.test.cjs'],
  {env:{...process.env,GAMMA_ONLY:mode},stdio:'inherit'})
}
{
 const desk=fs.readFileSync('runner/web/runner.js','utf8'),g={}
 vm.runInNewContext(desk.slice(desk.indexOf('function geethaComplete('),desk.indexOf('function geethaLens(')),g)
 const done={asof:'2026-12-31',total:396,done:396,status:'Scan complete'}
 assert(g.geethaComplete(done))
 assert(!g.geethaComplete({...done,done:0,status:'Nifty or FYERS history unavailable · retrying'}))
 assert(!g.geethaComplete({...done,missing:1,complete:true}))
 assert(!g.geethaComplete({...done,complete:false}))
 assert.match(g.geethaMessage({status:'Nifty 50 pending'}),/Nifty 50/)
}
{
 const desk=fs.readFileSync('runner/web/runner.js','utf8'),ctx={}
 vm.runInNewContext(desk.slice(desk.indexOf('function verifiedTrades('),desk.indexOf('function showPast(')),ctx)
 const trade={s:'TEST',signal:'2024-01-01',opened:'2024-01-02',entry:100}
 assert.equal(ctx.verifiedTrades('TEST',[trade,trade,{s:'TEST',stage:'Ready'},{...trade,s:'OTHER'}]).length,1)
}

async function chartSwitchTest(){
 const desk=fs.readFileSync('runner/web/runner.js','utf8'),pending=[]
 const app={AbortController,AbortSignal,epoch:1,rawDesk:null,chosen:'A',connected:false,
  $:()=>({value:'D'}),intraday:()=>false,chartData:[],loading:false,fetched:0,chartError:'',
  api:(path,m,p,stream,signal)=>new Promise(resolve=>pending.push({path,signal,resolve}))}
 vm.runInNewContext(desk.slice(desk.indexOf('let paging=false'),desk.indexOf('function renderTicker(')),app)
 const first=app.loadChart('A')
 app.cancelChart();app.chosen='B'
 const second=app.loadChart('B')
 assert.equal(pending.length,2)
 assert(pending[0].signal.aborted)
 pending[0].resolve({bars:[['A']]});await first
 assert(app.loading);assert.equal(app.chartData.length,0)
 pending[1].resolve({bars:[['B']]});await second
 assert.equal(app.chartData[0][0],'B')
 app.cancelChart();app.fetched=0;app.chartData=[]
 await app.loadChart('B')
 assert.equal(pending.length,2);assert.equal(app.chartData[0][0],'B')
}
chartSwitchTest().catch(e=>{console.error(e);process.exitCode=1})
