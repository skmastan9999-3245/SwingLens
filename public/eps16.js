'use strict';
(()=>{
 const el=id=>document.getElementById('eps'+id)
 const state={feed:[],files:[],sample:[]}
 let token='',folder=null,manual=new Map(),disk=new Map(),loading=false,mode='feed',active=false,request=0,lastFeed=0,calc,visible=[],tested=[]
 const now=()=>new Date(Date.now()+19800000).toISOString().slice(0,10)
 const valid=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
 const clock=t=>new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST'
 const pct=x=>(x>0?'+':'')+x.toFixed(2)+'%'
 const delta=x=>x.estimate>0?(x.actual/x.estimate-1)*100:null
 const text=(k,v)=>el(k).textContent=v
 const missing=v=>v==null?'—':v.toFixed(2)
 const stats=()=>mode==='feed'?'EODHD · NSE · last 30 days':mode==='files'?'Private CSV · this tab only':'Historical sample · saved forecast pairs only'
 function resetReport(){
  calc?.abort();calc=null;el('Sim').textContent='Backtest matches';tested=[];el('Result').hidden=true
 }
 function draw(){
  resetReport()
  const q=el('Search').value.trim().toUpperCase(),threshold=el('Min').value,age=+el('Age').value
  const eligible=state[mode].filter(x=>x.s.includes(q)&&(!age||Date.parse(now())-Date.parse(x.date)<age*86400000))
  visible=eligible.filter(x=>threshold==='all'||delta(x)!=null&&delta(x)>=Number(threshold)-1e-9)
   .sort((a,b)=>b.date.localeCompare(a.date)||(delta(b)??-Infinity)-(delta(a)??-Infinity))
  text('Count',new Set(visible.map(x=>x.s)).size+' stocks · '+visible.length+' reports')
  text('Info',stats()+' · '+eligible.filter(x=>x.estimate>0).length+' of '+eligible.length+' reports have a positive estimate')
  const host=el('Rows');host.replaceChildren()
  for(const x of visible){
   const row=host.insertRow(),v=delta(x);row.dataset.actual=x.actual;row.dataset.estimate=x.estimate??''
   for(const cell of [x.s,x.date,x.quarter||'—',missing(x.estimate),missing(x.actual),v==null?'—':pct(v)])row.insertCell().textContent=cell
   if(v!=null)row.cells[5].className=v>=0?'gain':'miss'
   const button=document.createElement('button');button.textContent='View chart'
   button.onclick=()=>{
    if(!screenRows().some(r=>r.s===x.s)){text('Info',x.s+' is not in the currently loaded chart universe.');return}
    $('all').click();$('q').value=x.s;selected=x.s;render()
    if(innerWidth<=900)$('detail').scrollIntoView()
   }
   row.insertCell().append(button)
  }
  if(!visible.length){const c=host.insertRow().insertCell();c.colSpan=7;c.textContent=eligible.length?'No matches for this threshold. Try All actuals.':'No reports loaded for these filters.'}
  el('Sim').disabled=!visible.some(x=>delta(x)!=null)
  el('Export').disabled=!visible.length
 }
 function csv(row){return [row.s,row.date,row.quarter||'',row.estimate??'',row.actual,delta(row)?.toFixed(4)??'']}
 el('Export').onclick=()=>download('SwingLens-EPS.csv',[['Symbol','Reported','Quarter','Estimate','Actual','SurprisePct'],...visible.map(csv)].map(x=>x.join(',')).join('\n'))
 async function refresh(){
  const id=++request,source=mode
  if(mode==='files'){if(folder)await scan();else combine();return}
  text('Status','Checking '+stats()+'…');el('Sync').disabled=true
  try{
   if(source==='sample'){
    const r=await fetch('/small-events.json')
    if(!r.ok)throw Error()
    const obj=await r.json()
    if(request!==id)return
    state.sample=Object.entries(obj).flatMap(([s,o])=>o.filings.filter(e=>e.estimate>0&&Number.isFinite(e.actual)).map(e=>({...e,s})))
    text('Status','Historical only · Investing.com earnings pairs · not live alerts')
   }else{
    const r=await fetch('/api/earnings',{method:'POST',headers:{'Content-Type':'application/json','X-SwingLens':'1'},body:JSON.stringify({token}),cache:'no-store',signal:AbortSignal.timeout(22000)})
    if(!r.ok)throw Error()
    const data=await r.json()
    if(request!==id)return
    if(data.state==='offline'){
     text('Status','Live feed not connected. Connect EODHD or choose Screener CSV.');el('Connect').open=true;state.feed=[]
    }else{
     if(!Array.isArray(data.items))throw Error()
     lastFeed=Date.now();state.feed=data.items
     text('Status','Feed checked '+clock(data.checked)+' · 15 min refresh while open · publication may lag'+(!data.items.length?' · No NSE/INR reports returned. Check coverage.':''))
     el('Connect').open=false
    }
   }
  }catch{
   if(id!==request)return
   state[source]=[];lastFeed=0
   text('Status',source==='sample'?'Historical file unavailable.':'Feed unavailable. Check the token and calendar access. No live matches displayed.')
   if(source==='feed')el('Connect').open=true
  }finally{if(id===request){el('Sync').disabled=false;draw()}}
 }
 function change(){
  mode=el('Mode').value;request++;el('Sync').disabled=false
  el('Local').hidden=mode!=='files';el('Connect').hidden=mode!=='feed'
  el('Age').value=mode==='feed'?'30':'0'
  if(mode!=='files')stop()
  draw();refresh()
 }
 el('Mode').onchange=change
 el('Sync').onclick=refresh
 el('Link').onclick=()=>{token=el('Key').value.trim();el('Key').value='';lastFeed=0;state.feed=[];draw();refresh()}
 el('Off').onclick=()=>{token='';el('Key').value='';state.feed=[];lastFeed=0;refresh()}
 for(const k of ['Age','Min','Search'])el(k).oninput=draw
 el('Tab').onclick=()=>{
  active=true;document.body.classList.add('epsOpen');el('Desk').hidden=false;el('Tab').classList.add('on')
  change()
 }
 for(const id of ['all','watch','breakouts','bt'])$(id).addEventListener('click',()=>{
  if(!active)return
  active=false;request++;stop();resetReport();document.body.classList.remove('epsOpen');el('Desk').hidden=true;el('Tab').classList.remove('on')
 })
 function build(){
  const floor=Number(el('Floor').value),ceil=Number(el('Ceil').value),forecast=el('Build').value==='forecast'
  const ok=Number.isFinite(floor)&&floor>=0&&(!ceil||ceil>floor)
  const query=['Market Capitalization > '+floor,...(ceil?['Market Capitalization < '+ceil]:[]),...(forecast?['Expected quarterly EPS > 0']:[])].join(' AND ')
  text('Query',ok?query:'Enter a valid market cap range.')
  el('Copy').disabled=!ok;el('Send').hidden=!ok
  el('Send').href='https://www.screener.in/screen/raw/?'+new URLSearchParams({sort:'',order:'',page:'1',query})
  el('Type').value=el('Build').value
 }
 for(const id of ['Build','Floor','Ceil'])el(id).oninput=build
 build()
 el('Copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('Query').textContent);text('Message','Query copied.')}catch{text('Message','Select the displayed query and copy it manually.')}}
 // Handle quoted fields, escaped quotes, BOM and CRLF.
 function parse(data){
  const list=[];let row=[],field='',quote=false
  for(let i=0;i<data.length;i++){
   const c=data[i]
   if(c==='"'){if(quote&&data[i+1]==='"'){field+='"';i++}else quote=!quote}
   else if(!quote&&(c===','||c==='\n')){row.push(field.trim());field='';if(c==='\n'){list.push(row);row=[]}}
   else field+=c
  }
  if(quote)throw Error('Unclosed quote in CSV.')
  if(field||row.length)list.push([...row,field.trim()])
  return list
 }
 async function read(file,kind,quarter,day){
  if(!valid(quarter)||!valid(day)||day>now()||!/(03-31|06-30|09-30|12-31)$/.test(quarter))throw Error('Set the quarter end and a valid snapshot or report date.')
  if(file.size>8000000)throw Error('Select a CSV smaller than 8 MB.')
  const rows=parse(await file.text()),h=(rows.shift()||[]).map(v=>v.toLowerCase().replace(/[^a-z]/g,''))
  const col=(...names)=>h.findIndex(v=>names.includes(v))
  const fc=kind==='forecast',symbol=col('nsecode','nsesymbol','symbol','nse'),value=fc?col('expectedquarterlyeps','expectedquarterlyepsrs','estimate','expectedeps'):col('epslatestquarter','epslatestquarterrs','actualeps','actual','epsqtrrs','epsqtr')
  const dt=fc?col('snapshotdate','forecastdate'):col('resultdate','reportdate','reported'),qd=col('quarterend','periodend')
  if(symbol<0||value<0)throw Error('Include NSE Code and '+(fc?'Expected quarterly EPS':'EPS latest quarter')+' in the export.')
  const items=[]
  for(const a of rows){
   const s=a[symbol]?.toUpperCase(),v=a[value]?.replace(/,/g,''),date=dt>=0?a[dt]:day
   if(!/^[A-Z0-9][A-Z0-9&._-]{0,34}$/.test(s||'')||!v||!Number.isFinite(+v))continue
   if(qd>=0&&a[qd]!==quarter)continue
   if(!valid(date)||date>now()||(!fc&&date<quarter))continue
   items.push({kind,s,quarter,date,value:Number(v)})
  }
  if(!items.length)throw Error('No valid rows. Check the NSE symbols, EPS values and ISO dates.')
  return items
 }
 function combine(){
  const series=new Map()
  for(const file of [...manual.values(),...disk.values()])for(const x of file){
   const k=x.s+':'+x.quarter
   if(!series.has(k))series.set(k,{actual:[],forecast:[]})
   series.get(k)[x.kind].push(x)
  }
  const list=[];let conflicts=0
  for(const pair of series.values()){
   const a=pair.actual.sort((a,b)=>a.date.localeCompare(b.date))[0]
   if(!a)continue
   const f=pair.forecast.filter(x=>x.date<a.date).sort((a,b)=>b.date.localeCompare(a.date))[0]
   if(pair.actual.some(x=>x.value!==a.value)||f&&pair.forecast.some(x=>x.date===f.date&&x.value!==f.value)){conflicts++;continue}
   list.push({s:a.s,quarter:a.quarter,date:a.date,actual:a.value,estimate:f?.value??null})
  }
  const changed=JSON.stringify(list)!==JSON.stringify(state.files)
  state.files=list
  if(mode==='files'){
   text('Status',(folder?'Watching folder · ':'Manual CSV · ')+(manual.size+disk.size)+' files · '+series.size+' stock quarters · '+conflicts+' conflicts skipped · checked '+clock(Date.now()))
   if(changed)draw()
  }
 }
 el('Pick').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  try{const a=await read(file,el('Type').value,el('Quarter').value,el('Date').value)
   manual.set([a[0].kind,a[0].quarter,a[0].date,file.name].join(':'),a);text('Message',a.length+' rows loaded.');combine()
  }catch(err){text('Message',err.message)}finally{e.target.value=''}
 }
 function stop(){folder=null;el('Stop').hidden=true}
 async function scan(){
  const dir=folder
  if(!dir||loading)return
  loading=true
  try{
   const next=new Map();let errors=0
   for await(const [name,handle] of dir.entries()){
    if(dir!==folder)return
    const m=/^(forecast|actual)-(\d{4}-\d\d-\d\d)-(\d{4}-\d\d-\d\d)\.csv$/i.exec(name)
    if(!m||handle.kind!=='file')continue
    try{next.set(name,await read(await handle.getFile(),m[1].toLowerCase(),m[2],m[3]))}catch{errors++}
   }
   if(dir!==folder)return
   disk=next;text('Message',errors?errors+' files skipped. Check columns and dates.':disk.size?'Folder synced.':'No matching files. Check file names.');combine()
  }catch{if(dir===folder){stop();disk.clear();combine();text('Message','Folder unavailable. Select it again.')}}finally{loading=false}
 }
 el('Watch').onclick=async()=>{
  try{folder=await window.showDirectoryPicker({mode:'read'});el('Stop').hidden=false;scan()}
  catch(e){if(e.name!=='AbortError')text('Message','Folder access unavailable. Use manual import or open directly in desktop Chrome or Edge.')}
 }
 el('Stop').onclick=()=>{stop();combine();text('Message','Watching stopped. Imported data retained for this tab.')}
 el('Clear').onclick=()=>{stop();manual.clear();disk.clear();text('Message','Imports cleared.');combine()}
 setInterval(()=>{if(!active||document.hidden)return
  if(mode==='files')scan()
  if(mode==='feed'&&lastFeed&&Date.now()-lastFeed>=900000&&!el('Sync').disabled)refresh()
 },60000)
 el('Sim').onclick=async()=>{
  if(calc){resetReport();el('Sim').textContent='Backtest matches';return}
  const ctl=calc=new AbortController(),signal=ctl.signal
  el('Sim').textContent='Cancel backtest';el('Result').hidden=false
  try{
   const events=visible.filter(x=>delta(x)!=null).sort((a,b)=>a.date.localeCompare(b.date))
   text('Result','Checking NSE calendar…')
   const all=[...new Set(JSON.parse(await archiveFile('index.json',signal,true)).dates)].filter(d=>d<=now()).sort()
   const windows=[],dates=new Set()
   for(const x of events){
    if(!all.length||x.date<all[0])continue
    const i=all.findIndex(d=>d>x.date)
    if(i<0||i+10>all.length)continue
    const days=all.slice(i,i+10)
    if(Date.parse(days[0])-Date.parse(x.date)>7*86400000||Date.parse(days[9])-Date.parse(days[0])>22*86400000)continue
    windows.push({x,days});days.forEach(d=>dates.add(d))
   }
   if(!dates.size){text('Result','No complete ten-session window yet. Latest archive close '+(all.at(-1)||'unavailable')+'.');return}
   const raw=await readSessions([...dates].sort(),signal,n=>{if(!signal.aborted)text('Result','NSE daily files · '+n+' / '+dates.size)},[...new Set(events.map(x=>x.s))],true)
   signal.throwIfAborted()
   const busy=new Map(),trades=[]
   for(const {x,days} of windows){
    if(busy.get(x.s)>=days[0])continue
    const bars=days.map(d=>raw.get(x.s)?.get(d))
    if(!bars.every(Boolean))continue
    const a=normalizeBars(x.s,bars),entry=a[0].o,sl=entry*.95,tp=entry*1.10
    for(const b of a){
     const price=b.o<=sl||b.o>=tp?b.o:b.l<=sl?sl:b.h>=tp?tp:b===a.at(-1)?b.c:null
     if(price===null)continue
     const net=(price/entry-1)*100-.30,reason=price>=tp?'Target HIT':price<=sl?'SL':'Time'
     trades.push({x,start:days[0],entry,sl,tp,end:b.date,price,reason,net})
     busy.set(x.s,b.date);break
    }
   }
   tested=trades
   const n=trades.length,count=r=>trades.filter(t=>t.reason===r).length
   text('Result',n+' entries · '+count('Target HIT')+' target · '+count('SL')+' SL · '+count('Time')+' time · '+(events.length-n)+' missing, incomplete or overlapping · '+(n?'Win '+pct(100*trades.filter(t=>t.net>0).length/n)+' · Mean net '+pct(mean(trades.map(t=>t.net))):'No completed trades'))
   const p=document.createElement('p')
   p.textContent='Next session open · 5% stop · 10% target · 10 sessions · 0.30% costs · gaps at open, SL first if ambiguous. Only matched positive estimates. Historical vendor forecasts may be revised. Results depend on supplied dates and corporate action coverage.'
   el('Result').append(p)
   if(n){
    const button=document.createElement('button');button.textContent='Export backtest trades'
    button.onclick=()=>download('EPS-trades.csv',[['Symbol','Reported','Quarter','Estimate','Actual','SurprisePct','EntryDate','Entry','Stop','Target','ExitDate','Exit','Outcome','NetPct'],...tested.map(t=>[...csv(t.x),t.start,t.entry,t.sl,t.tp,t.end,t.price,t.reason,t.net.toFixed(4)])].map(row=>row.join(',')).join('\n'))
    el('Result').append(button)
   }
  }catch(e){if(!signal.aborted)text('Result','NSE history unavailable. Retry the backtest.')}
  finally{if(calc===ctl){calc=null;el('Sim').textContent='Backtest matches'}}
 }
 if(location.pathname==='/desk')el('Mode').value='files';if(location.hash==='#eps')el('Tab').click()
})()
