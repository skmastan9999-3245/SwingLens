const $=id=>document.getElementById(id),icons={all:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',watch:'M12 2l3 6.6 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4L7 14.6l-5-5 7-1z',broker:'M2 12h5l3-8 4 16 3-8h5',rules:'M12 11v5m0-9v.3 M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0',data:'M3 12v8h18v-8M12 15V3M6 9l6-6 6 6',exportBtn:'M3 15v5h18v-5M12 15V3M6 9l6 6 6-6',q:'M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0',yes:'M4 12l5 5L20 6',no:'M5 12h14'}
function icon(k,fill=false){return '<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="'+(fill?'currentColor':'none')+'"><path d="'+icons[k]+'"/></svg>'}
for(let k of Object.keys(icons).slice(0,6))$(k).insertAdjacentHTML('afterbegin',icon(k))
$('q').insertAdjacentHTML('beforebegin',icon('q'))
let rows=[],mode='NSE archive',saved=new Set((()=>{try{const v=JSON.parse(localStorage.getItem('stars'));if(Array.isArray(v))return v.filter(s=>typeof s==='string'&&/^[A-Z0-9&_.-]{1,35}$/.test(s))}catch{}return []})()),fav=false,selected='',limit=50,range=40,shown=[],feed='',busy=true,session=null,loadID=0,lastCheck=0
const fmt=n=>n.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}),pct=x=>'<span class="'+(x>=0?'pos':'neg')+'">'+(x>=0?'+':'')+x.toFixed(2)+'%</span>',star=s=>'<button class="plain star '+(saved.has(s)?'saved':'')+'" data-star="'+s+'" aria-label="Toggle '+s+' in watchlist">'+icon('watch',saved.has(s))+'</button>'
function score(n){return '<span class="score"><span class="meter">'+Array.from({length:5},(_,i)=>'<i style="background:'+(i<n?(n>=4?'#10a67d':'#8296b8'):'')+'"></i>').join('')+'</span>'+n+'/5</span>'}
function spark(a){
 let p=a.slice(-20).map(x=>x.c),l=Math.min(...p),h=Math.max(...p),color=p.at(-1)>=p[0]?'#0ba680':'#de5962'
 let d=p.map((x,i)=>i*4+','+(27-24*(x-l)/(h-l||1))).join(' ')
 return '<svg width="78" height="28" viewBox="0 0 78 30"><polygon points="0,30 '+d+' 76,30" fill="'+color+'" opacity=".08"/><polyline points="'+d+'" stroke="'+color+'" fill="none" stroke-width="1.7"/></svg>'
}
// This preset is independent of the rule activated for broker alerts.
const retestPreset={rule:'retest',volume:1.5,stop:'fixed',size:5,rr:2}
const vwapPreset={rule:'vwap',volume:1.5,stop:'fixed',size:5,rr:3}
const vwapCache=new WeakMap()
function vwapFilter(x,waiting){
 if(!vwapCache.has(x.a)){
  const f=Lab.features(x.s,x.a,x.a.length-1,contextData)
  vwapCache.set(x.a,{signal:!!Lab.signal(f,vwapPreset),base:!!Lab.vwapBase(x.a)})
 }
 const test=vwapCache.get(x.a)
 return waiting?test.base&&!test.signal:test.signal
}
const retestCache=new WeakMap()
function matchesRetest(x){
 if(!retestCache.has(x.a))retestCache.set(x.a,!!Lab.signal(Lab.features(x.s,x.a,x.a.length-1,contextData),retestPreset))
 return retestCache.get(x.a)
}
function presetHit(x,rule){
 const features=Lab.features(x.s,x.a,x.a.length-1,contextData)
 return !!Lab.signal(features,{...vwapPreset,rule})
}
// Keep the selected symbol at its clicked index when a new daily bar changes its rank.
let rowAnchor=null,windowStart=-1
function screenRows(){
 if(session?.name==='FYERS'&&session.screenRows)return session.screenRows
 return rows.extra?rows.concat(rows.extra):rows
}
function screenRow(t){return '<tr tabindex="0" data-s="'+t.s+'" class="'+(t.s===selected?'sel':'')+'"><td><div class="bar">'+star(t.s)+stockLabel(t)+'</div></td><td>'+fmt(t.c)+'</td><td>'+(Number.isFinite(t.change)?pct(t.change):'—')+'</td><td class="spark">'+spark(t.a)+'</td><td class="volCell">'+(t.short?'—':t.vol.toFixed(2)+'×')+'</td><td class="rsiCell">'+(t.short?'—':t.r.toFixed(1))+'</td><td>'+(t.short?'—':score(t.score))+'</td></tr>'}
const rowHeight=50
function paintStocks(scrollOnly=false){
 const box=$('stocks'),virtual=!breaking&&!fav&&shown.length>100
 const start=virtual?Math.min(Math.max(0,shown.length-40),Math.max(0,Math.floor((box.scrollTop||0)/rowHeight)-12)):0
 if(scrollOnly&&(!virtual||windowStart===start))return
 windowStart=start
 const end=virtual?Math.min(shown.length,start+Math.max(40,Math.ceil((box.clientHeight||0)/rowHeight)+25)):fav?limit:shown.length
 const spacer=n=>n>0?'<tr aria-hidden="true"><td colspan="7" style="height:'+n*rowHeight+'px;padding:0;border:0"></td></tr>':''
 box.classList.toggle('windowed',virtual)
 $('list').innerHTML=(breaking?breakoutTable():spacer(start)+shown.slice(start,end).map(screenRow).join('')+(virtual?spacer(shown.length-end):''))||'<tr><td colspan="7" class="empty">'+(breaking?(busy?'Loading market data…':active?'No matching breakouts. Check strategy inputs, search and data dates.':'Choose a strategy in Backtest, review its trades and activate it here.'):!rows.length?(busy?'Loading NSE daily prices…':'No prices loaded. Choose a data source or refresh.'):fav&&!saved.size?'Star a stock in the screener to save it here.':'No stocks match these filters.')+'</td></tr>'
}
$('stocks').onscroll=()=>paintStocks(true)
$('releaseRow').onclick=()=>{rowAnchor=null;render()}
function render(){
 let f=$('filter').selectedIndex,k=$('sort').selectedIndex
 syncScanner()
 if(breaking)shown=breakoutRows()
 else {
 const base=screenRows()
 const q=$('q').value.trim().toUpperCase()
 shown=base.filter(x=>(!fav||saved.has(x.s))&&x.s.includes(q)&&[true,x.score>=4,x.tests[4],x.tests[1],x.tests[3],x.turn>=10,f===6&&matchesRetest(x),f===7&&vwapFilter(x,false),f===8&&vwapFilter(x,true),f===9&&presetHit(x,'seri'),f===10&&presetHit(x,'growthVcp')][f]).sort((a,b)=>[b.score-a.score||b.vol-a.vol,b.change-a.change,b.vol-a.vol,a.s.localeCompare(b.s)][k])
 if(rowAnchor&&rowAnchor.s===selected&&!fav&&selected.includes(q)){
  const i=shown.findIndex(t=>t.s===selected)
  const match=i>=0?shown.splice(i,1)[0]:base.find(t=>t.s===selected)
  if(match)shown.splice(rowAnchor.index,0,match)
  else rowAnchor=null
 }
 }
 $('releaseRow').hidden=!rowAnchor||breaking||fav
 $('liveMode').hidden=testing||breaking||fav||session?.name!=='FYERS'
 $('liveMode').value=session?.prime?'prime':'standard'
 let x=shown.find(t=>t.s===selected)||shown[0];selected=x?.s||''
 if(x&&!intervalMinutes&&(range===1||x.a.length<range))range=dailyRange=40
 paintStocks()
 $('heading').textContent=breaking?'Breakouts':fav?'Watchlist':'Swing screener'
 $('all').classList.toggle('on',!fav&&!breaking&&!testing);$('watch').classList.toggle('on',fav)
 $('count').textContent=(breaking||fav?Math.min(limit,shown.length)+' of ':'')+shown.length+' stocks'
 const showList=false
 $('showList').hidden=!showList
 if(showList)$('showList').textContent='Show all '+grouped(rows)
 $('more').style.display=(breaking||fav)&&limit<shown.length?'flex':'none'
 $('exportBtn').disabled=!shown.length
 if(typeof Watchlist!=='undefined')Watchlist.paint()
 showSource()
 if(typeof testing!=='undefined'&&testing){$('heading').textContent='Backtest';$('all').classList.remove('on');return} detail(x)
 queueCloses()
}
function reset(){rowAnchor=null;limit=50;selected='';$('q').value='';$('filter').selectedIndex=0;$('sort').selectedIndex=0;document.querySelector('#stocks').scrollTop=0;render()}
$('all').onclick=()=>{fav=false;reset()};$('watch').onclick=()=>{fav=true;reset()}
$('showList').onclick=()=>{
 switchTab(false)
}
$('more').onclick=()=>{limit+=50;render()}
for(let k of ['filter','q','sort','breakFilter','breakSort'])$(k).oninput=()=>{rowAnchor=null;limit=50;selected='';document.querySelector('#stocks').scrollTop=0;render()}
document.addEventListener('click',e=>{
 let b=e.target.closest('[data-star]'),r=e.target.closest('[data-s]'),n=e.target.closest('[data-days]')
 if(b){clearTest();let s=b.dataset.star;try{Watchlist.change([s],!saved.has(s));render()}catch(err){report(err.message,true)}}
 else if(r){selected=r.dataset.s;rowAnchor=breaking||fav?null:{s:selected,index:shown.findIndex(t=>t.s===selected)};render();if(innerWidth<=900)$('detail').scrollIntoView({behavior:'smooth'})}
 else if(n)chooseRange(+n.dataset.days)
})
$('list').onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='TR')e.target.click()}
function download(name,data){let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
$('exportBtn').onclick=()=>breaking?exportBreakouts():download('SwingLens-'+mode+'.csv',['Source,Symbol,Date,Price,ChangePct,EMA20,EMA50,VWAP20,RSI14,RelVol,PriorHigh,Checks,LastTradeUTC',...shown.map(x=>[x.time||x.checked?mode+' snapshot':mode,x.s.replace(/^-/,"'-"),x.date,...[x.c,x.change,x.fast,x.slow,x.v,x.r,x.vol,x.high].map((v,i)=>Number.isFinite(v)&&(!x.short||i<2)?v.toFixed(3):""),x.short?"":x.score,x.time?new Date(x.time).toISOString():''].join(','))].join('\n'))
function modal(t,h){$('title').textContent=t;$('body').innerHTML=h;$('status').textContent='';$('modal').showModal()}
$('rules').onclick=()=>modal('How the indicators work','<h3>Chart intervals</h3><p>5m and 15m use completed FYERS history. The forming candle includes only trades observed while streaming. Its open, range, volume and indicators are provisional. Rows marked Live have a stream trade within 15 seconds. Snapshot is the last quote check. Live counts requested symbols with trades in the last 15 seconds. Requested counts symbols sent to the socket and does not confirm broker acceptance. Close is a dated historical price. Times show candle starts in IST. Session VWAP weights each candle’s typical price by its volume and resets on each trading day. EMA 20 uses the last 20-bar smoothing period. Setup checks, breakout alerts and backtests use daily data. The chart high uses prior sessions relative to the latest displayed session. Click a selected 5m or 15m button again to return to the previous daily range. Daily charts default to 40 sessions and keep your chosen multi-day range when you switch stocks. Choose 5m or 15m for a 1D view. The chart shows a forming candle while fresh ticks arrive. Daily charts support year and date selection where history is available. Latest returns to the current session. The table and signals use their own dated daily data.</p><h3>Breakouts</h3><p>NSE closes checks the full eligible archive. My list checks your loaded broker symbols. Start NSE scan samples current prices during market hours. Select All checked stocks to see non-matches too.</p><p>The purple line marks the highest high of the previous 1, 5 or 20 completed sessions. Holding above means price exceeds that level. Fell back means the high crossed it but price returned to or below it. Within 2% means price is near the level without crossing today.</p><p><b>Strong breakout</b> requires price ≥0.25% above the level, relative volume ≥1.5× and price in the top 25% of the day’s range. Range position = (price − low) / (high − low). A flat bar cannot qualify. During trading, readings are provisional and volume is cumulative.</p><h3>Setup score</h3><p>Each passing check adds one point out of five. The sparkline shows 20 daily closes. Change compares the price with the prior close. A 5/5 score is not a win probability. These thresholds are research defaults, and can be tested in the Backtest tab.</p><h3>Trend and participation</h3><p>Price must exceed the 20-day exponential average, which must exceed the 50-day average. The second check compares price with rolling 20-session VWAP. We weight daily average prices by volume, using (high + low + close) / 3 if unavailable.</p><h3>Momentum and breakout</h3><p>Wilder RSI (14) must be 50–70 inclusive. Volume must reach 1.5 times the previous 20-session average. Price must clear the highest high of those prior 20 sessions.</p><p>Turnover uses prior 20-day average close × volume in ₹ crore. Indicators use up to 100 bars. We adjust recognized splits when pre-split prices are on the old scale. Missing sessions, unrecognized actions and bonus issues can distort signals. Intraday scores are provisional.</p>')
var testing=false,job=0,running=false
let replayData=null,replayPending=null
function viewingReplay(){return testing&&$('universe').value==='replay'&&replayData}
function switchTab(t,w=false,b=false){
 if(!t&&replayPending)clearTest()
 if(t&&breaking){
  $('universe').selectedIndex=session&&breakScope()!=='list'?2:0
  $('method').value=$('breakFilter').selectedIndex===1?'strong':'break'
  $('testLook').value=look;clearTest()
 }
 breaking=b;expanded=false;cursor=null
 testing=t;fav=w;$('test').hidden=!t;document.querySelector('.grid').hidden=t
 $('bt').classList.toggle('on',t);reset()
 if(t){$('all').classList.remove('on');$('heading').textContent='Backtest'}
}
$('all').onclick=()=>switchTab(false);$('watch').onclick=()=>switchTab(false,true)
$('bt').onclick=()=>switchTab(true)
function clearTest(){replayPending?.abort();replayPending=null;job++;running=false;$('threshold').hidden=$('method').value!=='score';$('testLookLabel').hidden=!$('threshold').hidden;$('run').disabled=false;$('results').innerHTML='<p>Choose a universe and run research. For validation load longer history above. The first 49 sessions warm up the indicators.</p>'}
clearTest()
$('test').oninput=()=>{clearTest();showSource()}
$('run').onclick=async()=>{
 clearTest()
 const broad=$('universe').value==='archive'
 const replaySet=viewingReplay()
 const source=replaySet?'NSE replay':broad?'NSE archive':mode
 if(broad&&!archived.length){
  $('results').textContent='Loading 60 daily sessions for NSE equities…'
  const key=job
  await ensureArchive()
  if(key!==job)return
 }
 let rule=$('method').value,n=+$('testLook').value,ruleName=rule==='score'?$('minimum').value+'+ checks':n+'D '+(rule==='strong'?'strong breakout':'breakout');let key=job,min=+$('minimum').value,d=+$('days').value,c=+$('cost').value,result=$('results'),data=(replaySet?replaySet.rows:broad?archived:rows).filter(x=>$('universe').selectedIndex!==1||saved.has(x.s)).map(x=>({s:x.s,a:x.original||x.aFull||x.a})).filter(x=>x.a.length>=51+d)
 if(!$('days').value||!Number.isInteger(d)||d<1||d>250||!$('cost').value||c<0||c>10){result.textContent='Enter 1–250 whole sessions and costs from 0 to 10%.';return}
 if(!data.length){result.textContent='No eligible stocks. Check your watchlist or load at least '+(51+d)+' daily bars per stock.';return}
 let trades=[];running=true;$('run').disabled=true
 for(let i=0;i<data.length;i+=20){
 result.textContent='Testing '+(i+1)+' of '+data.length+' stocks…'
 await new Promise(r=>setTimeout(r,0));if(job!==key)return
 trades.push(...backtest(data.slice(i,i+20),min,d,c,rule,n))
 }
 running=false;$('run').disabled=false;trades.sort((a,b)=>b.end.localeCompare(a.end,undefined,{numeric:true}))
 let dates=data.flatMap(x=>[x.a[0].date,x.a.at(-1).date]).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}))
 result.innerHTML='<p>'+source+' · '+data.length+' eligible stocks · '+dates[0]+' – '+dates.at(-1)+' (including 50-bar warm-up) · '+ruleName+' · '+d+' sessions · '+c+'% cost</p>'
 if(!trades.length){result.innerHTML+='<p class="empty">No completed trades matched. Try more history or a lower minimum.</p>';return}
 let net=trades.map(x=>x.net),wins=net.filter(n=>n>0),loss=net.filter(n=>n<0)
 result.innerHTML+='<div class="stats">'+['Completed trades','Win rate','Mean net / trade','Worst trade','Profit factor'].map((v,i)=>'<div><small>'+v+'</small><strong>'+[net.length,(100*wins.length/net.length).toFixed(1)+'%',pct(mean(net)),pct(net.reduce((a,b)=>Math.min(a,b))),loss.length?(wins.reduce((a,b)=>a+b,0)/-loss.reduce((a,b)=>a+b,0)).toFixed(2):'—'][i]+'</strong></div>').join('')+'</div><p>Each trade has equal weight. Positions may overlap across symbols. Exit at the open '+d+' sessions after entry. Cost is subtracted once from each return. Open trades are excluded. Profit factor divides total positive returns by absolute losses.</p><p>These are trade statistics, not a portfolio return. Selection bias, missing dates, splits, slippage and short histories can distort results.</p><div class="row foot"><h3>Trade log</h3><button id="log">Export trades</button></div><div class="scroll"><table><thead><tr>'+['Stock','Signal','Setup score','Entry','Open ₹','Exit','Open ₹','Net return'].map(k=>'<th>'+k+'</th>').join('')+'</tr></thead><tbody id="trades"></tbody></table></div><button id="next" class="plain">Show more</button>'
 let page=0
 function add(){let part=trades.slice(page,page+100);page+=100;$('trades').insertAdjacentHTML('beforeend',part.map(t=>'<tr>'+[t.s,t.signal,t.score+'/5',t.start,fmt(t.buy),t.end,fmt(t.sell),pct(t.net)].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join(''));$('next').hidden=page>=trades.length}
 add();$('next').onclick=add
 $('log').onclick=()=>download('SwingLens-'+source+'-backtest.csv',['Source,Rule,Symbol,Signal,Score,Entry,Exit,Buy,Sell,NetPercent,CostPercent',...trades.map(t=>[source,ruleName,t.s.replace(/^-/,"'-"),t.signal,t.score,t.start,t.end,t.buy,t.sell,t.net,c].join(','))].join('\n'))
}
async function replay(params){
 let number=(k,def,lo,hi)=>{let v=Number(params.get(k));return Number.isInteger(v)&&v>=lo&&v<=hi?v:def}
 let end=params.get('end')||''
 let symbols=(params.get('symbols')||'').toUpperCase().split(',').filter(Boolean)
 let cost=Number(params.get('cost')??.2)
 if(!testing)switchTab(true)
 clearTest()
 if((end&&!/^\d{4}-\d{2}-\d{2}$/.test(end))||symbols.some(s=>!/^[A-Z0-9&_.-]+$/.test(s))){$('results').textContent='Invalid backtest link.';return}
 const run={look:[1,5,20].includes(+params.get('look'))?+params.get('look'):20,rule:['strong','break'].includes(params.get('rule'))?params.get('rule'):'score',min:number('min',4,1,5),hold:number('hold',5,1,250),cost:cost>=0&&cost<=10?cost:.2,end,sessions:number('sessions',60,51,300),symbols}
 const controller=new AbortController()
 replayPending=controller
 const key=job
 const result=$('results')
 result.textContent='Checking NSE replay history…'
 showSource()
 try{
  const dates=await archiveDates(controller.signal,run.sessions,run.end)
  const data=await readSessions(dates,controller.signal,(count)=>{
   if(job===key)result.textContent='Loading replay · '+count+' of '+dates.length+' sessions…'
  },run.symbols)
  if(job!==key||controller.signal.aborted)return
  replayData={rows:data,dates,at:Date.now()}
  replayPending=null
  $('replayOption').hidden=false
  $('replayOption').textContent='Replay · '+dates.length+' sessions'
  $('universe').value='replay'
  $('method').value=run.rule;$('testLook').value=run.look
  $('minimum').value=run.min;$('days').value=run.hold;$('cost').value=run.cost
  showSource()
  await $('run').onclick()
 }catch{
  if(job!==key)return
  controller.abort()
  replayPending=null
  result.textContent='Replay unavailable. Check the dates and symbols or retry. Your market data is unchanged.'
  showSource()
 }
}
$('repeat').onclick=()=>replay(new URLSearchParams('end=2026-12-24&sessions=120&rule=break'))
$('repeatStrong').onclick=()=>replay(new URLSearchParams('end=2026-12-24&sessions=120&rule=strong'))
