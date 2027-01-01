'use strict'
const openOptions=(()=>{
 const m=OptionModel,el=id=>$('op'+id),desk=$('optDesk'),put=(id,v)=>text('op'+id,v)
 const value=id=>el(id).value,f=x=>Number.isFinite(x)?x.toLocaleString('en-IN',{maximumFractionDigits:2}):'—'
 const stamp=t=>displayDate(new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' '))
 const call=(q,signal)=>api('/api/options','POST',q,undefined,signal).then(r=>{if(r.error)throw Error(r.error);return r})
 const message=e=>e.status?'Update the Windows runner and check pairing.':e.message
 let chain,row,bars,signal,position,history=[],quote,context,serial=0,busy=false,checking=false,ready=false
 let barFailures=0,pending=false,chainDue=0,barDue=0,heartbeat=0,storageOK=false
 const settings=['Capital','RiskPct','Limit','Stop','Fee','Slip','Trail','Rule']
 m.rules.forEach((v,i)=>el('Rule').add(new Option(v,i)))
 const key='swinglens-options-sim-v1'
 try{
  const saved=JSON.parse(local.getItem(key)||'{}')
  position=saved.position;history=saved.history||[]
  for(const id of settings)if(saved[id]!=null)el(id)[id==='Trail'?'checked':'value']=saved[id]
 }catch{}
 const windows=new Map(),retry=new Map()
 let armed=false,gammaStatus='',savedState,shortlisted
 function stopGamma(){
  armed=false;shortlisted=null;windows.clear();retry.clear();gammaStatus=''
 }
 el('Gamma').onclick=()=>{
  if(armed)stopGamma()
  else if(!position&&row&&chain&&storageOK&&desk.open){
   if(name()!=='NIFTY'||context.expiry!==chain.expiries[0]?.id){
    put('GammaState','Select NIFTY and nearest expiry first');return
   }
   armed=true;windows.clear();retry.clear();gammaStatus='Waiting for fresh paired ticks'
  }
  if(chain)list()
  render()
 }
 function gammaTick(now,ticks){
  if(!armed||position||!desk.open)return
  const spot=ticks[chain.root]
  const valid=t=>t&&t[2]===false&&now>=t[0]&&now-t[0]<=5
  if(!storageOK||!valid(spot)){
   gammaStatus='Waiting for fresh exchange ticks';return
  }
  const candidates=[]
  const cfg=config()
  let current
  for(const contract of chain.rows){
   const tick=ticks[contract.s]
   if(!valid(tick))continue
   const samples=windows.get(contract.s)||[]
   if(samples.length&&(now<samples.at(-1)[0]||now-samples.at(-1)[0]>6))samples.length=0
   if(samples.at(-1)?.[0]!==now)samples.push([now,spot[1],tick[1]])
   while(samples.length>1&&samples[1][0]<=now-60)samples.shift()
   windows.set(contract.s,samples)
   const args={now,chain,row:contract,expiry:context.expiry,spot,quote:tick,samples,history,cfg}
   const check=m.gammaPlan(args)
   if(row.s===contract.s)current=check
   if(check.candidate)candidates.push({args,rise:check.rise})
  }
  gammaStatus='Scanning CE + PE · '+(current?.why||'Waiting for fresh premium')
  if(busy||checking||!candidates.length)return
  candidates.sort((a,b)=>b.rise-a.rise)
  const selected=candidates.find(c=>c.args.row.s===row.s)
  let result
  if(selected&&verified&&fresh()&&!loading&&!cachedParts.size&&!barError&&bars){
   result=m.gammaPlan({...selected.args,premium:bars.premium})
   gammaStatus=result.why
  }
  if(!result?.trade){
   // Load only a shortlisted contract. Recheck it on a subsequent fresh frame.
   const next=candidates.find(c=>c.args.row.s!==row.s&&!(retry.get(c.args.row.s)>now))
   if(next){
    const target=next.args.row
    shortlisted={symbol:target.s,tick:next.args.quote}
    retry.set(target.s,now+30)
    gammaStatus='Checking 5m volume · '+target.s
    el('Side').value=target.side
    pick(target)
   }
   return
  }
  // A strike change immediately resubscribes and can replay the shortlisting tick.
  if(shortlisted?.symbol===row.s&&quote[0]===shortlisted.tick[0]&&quote[1]===shortlisted.tick[1]){
   gammaStatus='Confirming with next premium tick';return
  }
  shortlisted=null
  try{
   if(local.getItem(key)!==savedState)throw Error()
  }catch{
   stopGamma();gammaStatus='Paper journal changed · reload before starting';storageOK=false;return
  }
  position={...result.trade,s:row.s,market:'NIFTY',...context,t:quote[0],bar:bars.premium.at(-1)[0]}
  persist()
  if(!storageOK){position=null;stopGamma();return}
  windows.clear();retry.clear()
  notify('Gamma Blast paper entry',quote[0],row.s+' · ₹'+f(position.entry)+' · SL ₹'+f(position.sl)+' · Target ₹'+f(position.target))
  list()
 }
 function persist(){
  const saved={position,history}
  for(const id of settings)saved[id]=el(id)[id==='Trail'?'checked':'value']
  try{const next=JSON.stringify(saved);local.setItem(key,next);savedState=next;storageOK=true}catch{storageOK=false;put('Status','Storage unavailable · paper trading paused')}
 }
 const config=()=>({capital:+value('Capital'),risk:+value('RiskPct'),limit:+value('Limit'),stop:+value('Stop'),lot:+value('Lot'),fee:+value('Fee'),slip:+value('Slip'),trail:el('Trail').checked})
 const mcx=()=>['NATURALGAS','CRUDEOIL'].includes(value('Market'))
 const name=()=>value('Market')==='NSE stock'?value('Name').trim().toUpperCase():value('Market')
 function journal(){
  el('Log').replaceChildren()
  const today=history.filter(h=>m.day(h.t)===m.day(Date.now()/1000)&&Number.isFinite(h.pnl))
  const total=today.reduce((sum,h)=>sum+h.pnl,0)
  put('Today','Today · '+today.length+' closed · ₹'+f(total))
  el('Today').className=total<0?'red':total>0?'green':''
  for(const h of history.slice(0,100)){
   const line=document.createElement('div'),name=document.createElement('b')
   const move=document.createElement('span'),detail=document.createElement('small')
   name.textContent=h.s+' × '+h.qty
   move.textContent=h.pnl==null?'Unresolved':'₹'+f(h.pnl)
   move.className=h.pnl==null?'':h.pnl<0?'red':'green'
   detail.textContent=stamp(h.t)+(h.gamma?' · Gamma Blast':'')+' · '+f(h.entry)+' → '+f(h.exit)+' · '+h.reason
   line.append(name,move,detail);el('Log').append(line)
  }
  if(!history.length)put('Log','Your completed paper trades will appear here.')
 }
 function notify(kind,t,body){
  const id=['opt',row.s,kind,t,value('Rule')].join('/')
  if(!receiveAlert(id,row.s,'options',kind,body,Math.floor(Date.now()/1000)))return
  saveAlert({...inbox.get(id),market:value('Market'),name:context.name,expiry:context.expiry})
  refreshInbox()
  if(desktop)try{new Notification(row.s+' · '+kind,{body,tag:id})}catch{}
 }
 const money=new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
 const priceText=x=>Number.isFinite(x)?money.format(x):'—'
 const cursor={}
 // Display-only preview, isolated by exact broker symbol. Never feed this to the model.
 let cachedParts=new Set(),loading=false,barError=''
 const previews=new Map()
 const previewKey='swinglens:5m:preview'
 try{
  for(const [s,rows] of JSON.parse(session.getItem(previewKey)||'[]')){
   if(Array.isArray(rows)&&rows.length&&rows.every(b=>Array.isArray(b)&&b.length>=5&&b.slice(0,5).every(Number.isFinite)))previews.set(s,rows)
  }
 }catch{}
 function rememberBars(symbol,rows){
  previews.delete(symbol);previews.set(symbol,rows.slice(-52))
  while(previews.size>24)previews.delete(previews.keys().next().value)
  try{session.setItem(previewKey,JSON.stringify([...previews]))}catch{}
 }
 function outside(){
  const now=new Date(Date.now()+19800000),mins=now.getUTCHours()*60+now.getUTCMinutes()
  return !mcx()&&(now.getUTCDay()%6===0||mins<555||mins>=930)
 }
 function chart(id,rows,forming){
  const g=el(id),w=g.clientWidth,h=g.clientHeight
  const data=rows.slice(-52),last=data.at(-1)
  const selected=cursor[id]==null?last:data[Math.floor(cursor[id]*data.length)]||last
  put(id+'Label',selected?stamp(selected[0])+'  '+(selected===last&&forming?'Partial':id.endsWith('Replay')?'Closed':cachedParts.has(id==='U'?'under':'premium')?'Cached':selected===previousBar[chain?.root]||selected===previousBar[row?.s]?'Unconfirmed':'Closed')+'   O '+priceText(selected[1])+'   H '+priceText(selected[2])+'   L '+priceText(selected[3])+'   C '+priceText(selected[4]):barError?'History unavailable':loading?'Loading 5m history…':'Select a strike')
  if(!last){g.width=1;return}
  if(!(w>120&&h>80))return
  const d=devicePixelRatio||1,ctx=g.getContext('2d')
  if(g.width!==Math.round(w*d)||g.height!==Math.round(h*d)){g.width=Math.round(w*d);g.height=Math.round(h*d)}
  ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h)
  const lo=Math.min(...data.map(b=>b[3])),hi=Math.max(...data.map(b=>b[2]))
  const span=Math.max(.05,hi-lo),mid=(hi+lo)/2
  const end=w-76,step=end/data.length,x=i=>(i+.5)*step,y=p=>(h-22)/2+(mid-p)*(h-54)/span
  const ink=typeof slChartInk==='undefined'?{font:'bold 12px "Segoe UI", sans-serif',axis:'#374861'}:slChartInk
  ctx.font=ink.font;ctx.textBaseline='middle'
  for(let i=0;i<=4;i++){
   const price=mid+span*(.5-i/4),py=y(price)
   ctx.fillStyle='#e8edf4';ctx.fillRect(0,py,end,1)
   if(Math.abs(py-y(last[4]))>16){ctx.fillStyle=ink.axis;ctx.fillText(priceText(price),end+5,py,69)}
  }
  data.forEach(([t,o,high,low,c],i)=>{
   const px=x(i),cw=Math.max(1,Math.min(12,step*.68))
   ctx.fillStyle=c>=o?'#089981':'#ef5350'
   ctx.fillRect(px-.5,y(high),1,Math.max(1,y(low)-y(high)))
   ctx.fillRect(px-cw/2,Math.min(y(o),y(c)),cw,Math.max(1,Math.abs(y(o)-y(c))))
   if(!i||i===data.length-1||i%Math.ceil(70/step)===0&&px<end-60){
    ctx.fillStyle=ink.axis;ctx.fillText(stamp(t).slice(-5),Math.max(0,px-15),h-10)
   }
  })
  const py=y(last[4])
  ctx.fillStyle=forming?'#1265b3':'#51647c'
  for(let i=0;i<end;i+=6)ctx.fillRect(i,py,3,1)
  ctx.fillRect(end,py-9,76,18);ctx.fillStyle='white';ctx.fillText(priceText(last[4]),end+5,py,69)
  if(cursor[id]!=null){ctx.fillStyle='#51647c';ctx.fillRect(x(data.indexOf(selected)),0,1,h-22)}
  g.onpointermove=e=>{cursor[id]=Math.min(.999,Math.max(0,e.offsetX/end));id.endsWith("Replay")?frame():charts()}
  g.onpointerleave=()=>{delete cursor[id];id.endsWith("Replay")?frame():charts()}
 }
 let partial={},previousBar={},lastTicks={},verified=false
 function charts(){
  if(!desk.open)return
  const draw=(id,series=[],symbol)=>{
   const data=series.slice(-52)
   const prev=previousBar[symbol],bar=partial[symbol]
   if(prev&&prev[0]>(data.at(-1)?.[0]??0))data.push(prev)
   if(bar&&bar[0]>(data.at(-1)?.[0]??0))data.push(bar)
   chart(id,data,bar&&data.at(-1)===bar)
  }
  draw('U',bars?.under,chain?.root)
  draw('P',bars?.premium,row?.s)
  if(partial[row?.s])put('Price','5m premium · Forming · ₹'+priceText(partial[row.s][4]))
  else if(bars)put('Price',bars.premium.length?'5m · '+(cachedParts.has('premium')?'Cached ':'Last closed ')+stamp(bars.premium.at(-1)[0]):loading?'Loading premium…':'Premium unavailable')
 }
 new ResizeObserver(charts).observe(el('U'))
 function stats(){
  if(!row)return
  const r=row
  put('Stats',['Snapshot '+time(chain.at),m.regime(r.ltpch,r.oich),'Bid '+f(r.bid),'Ask '+f(r.ask),'IV '+f(r.iv),...['delta','gamma','theta','vega'].map(k=>k+' '+(r[k]?.toFixed(4)??'—'))].join('   ·   '))
 }
 function list(){
  el('Rows').replaceChildren()
  for(const r of chain.rows.filter(r=>r.side===value('Side')).sort((a,b)=>a.strike_price-b.strike_price)){
   const tr=el('Rows').insertRow(),button=document.createElement('button')
   button.textContent=f(r.strike_price);button.disabled=!!position||armed
   button.onclick=()=>pick(r)
   tr.classList.toggle('active',r.s===row?.s)
   tr.insertCell().append(button)
   for(const k of ['ltp','oi','oich','volume','iv'])tr.insertCell().textContent=f(r[k])
   r.cell=tr.cells[1];r.last=null;r.current=null
  }
  stats()
 }
 function chooseAuto(){
  if(!chain||position||armed)return
  const auto=m.nearest(chain.rows,chain.spot,value('Side'))
  pick(auto)
  if(!auto)put('Status','No liquid ATM match · choose a strike manually')
 }
 function resetBars(){
  checking?.abort?.()
  checking=false;verified=false;heartbeat=0;barFailures=0
 }
 function pick(r){
  if(position&&position.s!==r?.s)return
  const under=previews.get(chain.root)||[],premium=previews.get(r?.s)||[]
  loading=!!r;barError=''
  cachedParts=new Set(['under','premium'])
  resetBars();disconnect();partial={};previousBar={};lastTicks={};retryAt=0;serial++
  row=r;quote=signal=null;bars=r?{under,premium}:null;ready=false;barDue=0
  el('Lot').value=r?.lot||''
  put('Results','');put('Stats','');put('Under','Underlying · 5m');put('Price','Premium · 5m')
  if(!r)put('Contract','Choose a strike')
  charts();list();render()
  if(row)cycle()
 }
 function clear(){
  resetBars();disconnect();partial={};previousBar={};lastTicks={};retryAt=0;serial++;chain=row=quote=bars=signal=context=null;ready=false;barDue=chainDue=0
  el('Rows').replaceChildren()
  for(const id of ['Stats','Spot','PCR','Time','Results','Contract','Signal','Position'])put(id,'')
  el('Buy').disabled=el('Exit').disabled=true
  charts()
 }
 async function load(preferred){
  if(busy){pending=preferred||true;return}
  if(!name()){put('Status','Enter an NSE F&O ticker and press Refresh');return}
  busy=true
  const id=serial,q={name:name(),expiry:value('Expiry')}
  chainDue=Date.now()+60000
  put('Status','Loading chain…')
  try{
   const data=await call({...q,op:'chain'})
   if(id!==serial)return
   chain=data;context={...q,expiry:q.expiry||data.expiries[0].id}
   el('Expiry').replaceChildren(...data.expiries.map(e=>new Option(e.date,e.id)))
   el('Expiry').value=context.expiry
   if(!value('Expiry'))throw Error('Expired selection. Choose another expiry.')
   put('Spot',data.root+'  ₹'+f(data.spot))
   put('PCR','PCR '+f(data.call>0&&data.put!=null?data.put/data.call:null))
   put('Time','Chain '+stamp(data.at)+' IST')
   put('Status',data.stream?'Waiting for ticks':'Chain snapshots only')
   const target=preferred||position?.s||row?.s
   const r=data.rows.find(x=>x.s===target)
   if(r){
    el('Side').value=r.side
    if(row?.s===r.s){row=r;if(!value('Lot')&&row.lot)el('Lot').value=row.lot;list();cycle()}
    else pick(r)
   }else if(target){
    if(!position){stopGamma();pick(null)}
    else{quote=null;list()}
    put('Status','Strike outside current chain · no substitution')
   }else chooseAuto()
  }catch(e){if(id===serial){put('Status',message(e));quote=null;ready=false;render()}}
  finally{busy=false;if(pending){const s=pending;pending=false;load(s===true?null:s)}}
 }
 function evaluate(){
  if(!bars||!row||cachedParts.size||barError)return
  const all=m.series(bars.under,bars.premium,row.side,+value('Rule'),mcx())
  signal=all.at(-1)
  const b=signal
  put('Under','5m · Support '+f(b?.low)+' · Resistance '+f(b?.high))
  put('Price','5m premium · '+(bars.premium.length?stamp(bars.premium.at(-1)[0]):'Unavailable'))
  charts()
 }
 async function refreshBars(force=false){
  if(!row||!context||checking)return
  const ctl=checking=new AbortController()
  const timeout=setTimeout(()=>ctl.abort(),45000)
  const id=serial,req={...context,symbol:row.s,op:'bars',refresh:force}
  const parts=armed?['premium','under']:['under','premium'],errors=[]
  loading=true;barError='';barDue=Date.now()+60000
  const accept=(data,part)=>{
   if(serial!==id)return
   const rows=data[part]
   if(!rows?.length){errors.push('No '+part+' candles');return}
   if(!bars)bars={under:[],premium:[]}
   bars[part]=rows
   if(data.lot&&!value('Lot'))el('Lot').value=data.lot
   const symbol=part==='under'?chain.root:row.s
   rememberBars(symbol,rows)
   cachedParts.delete(part)
   charts()
   render()
  }
  try{
   if(chain.splitBars){
    await Promise.all(parts.map(async part=>{
     try{accept(await call({...req,part},ctl.signal),part)}
     catch(e){errors.push(message(e))}
    }))
   }else{
    const data=await call(req,ctl.signal)
    for(const part of parts)accept(data,part)
   }
   if(id!==serial)return
   if(errors.length)throw Error(errors[0])
   evaluate()
   const now=Date.now()
   barDue=(Math.floor(now/300000)+1)*300000+2500
   if(outside()&&!fresh())barDue=now+900000
   else if(!signal?.p||signal.t<Math.floor(now/300000)*300-300){
    barDue=Math.min(barDue,now+Math.min(35000,5000*2**Math.min(barFailures++,3)))
   }else barFailures=0
  }catch(e){
   if(id===serial){signal=null;barError=message(e)
    barDue=Date.now()+(outside()||/budget|limit|denied/i.test(barError)?60000:Math.min(60000,5000*2**Math.min(barFailures++,4)))}
  }finally{
   clearTimeout(timeout)
   if(checking===ctl){
    checking=false
    if(id===serial){loading=false;charts();render()}
   }
  }
 }
 function fresh(){
  const age=Date.now()/1000-quote?.[0]
  return verified&&age>=-2&&age<=5&&Date.now()-heartbeat<4000
 }
 function budget(){
  const today=m.day(Date.now()/1000)
  return history.reduce((sum,h)=>sum+(m.day(h.t)===today?Math.max(0,-h.pnl):0),0)
 }
 function render(){
  const gamma=armed||position?.gamma
  for(const id of ['Market','Name','Side','Expiry','Auto','Rule','Limit'])el(id).disabled=!!position||armed
  for(const id of ['Capital','RiskPct','Stop','Fee','Slip','Trail','Lot'])el(id).disabled=!!gamma||running
  for(const id of ['EarlyLot','LateLot','Sessions'])el(id).disabled=running
  const usage=typeof latestReport==='undefined'?null:latestReport?.lens?.dataBudget
  el('Budget').hidden=!usage
  if(usage){
   const hint=usage.mode+' · Runner requests today '+f(usage.used)+' / '+f(usage.cap)+
    (usage.expiredLeft==null?'':' · Expired intraday calls left '+usage.expiredLeft)+' · Local limits reset at midnight IST'
   if(el('Budget').textContent!==hint)put('Budget',hint)
  }
  const blocked=!!position||armed
  el('Demo').disabled=el('History').disabled=running||blocked
  if(blocked)put('Duration',position?'Available after paper exit':'Stop paper auto to backtest')
  else if(!running)durationHint()
  el('Gamma').disabled=running||!armed&&(!!position||!row||!storageOK)
  put('Gamma',armed?'Stop paper auto':'Start paper auto')
  put('GammaState',position?.gamma?'Gamma Blast · Monitoring paper exit':gammaStatus||'NIFTY · nearest expiry · scan CE + PE')
  el('Test').hidden=!!gamma||running
  const live=fresh(),price=quote?.[1]??row?.ltp
  const plan=position||m.plan(price,config(),budget())
  const age=Date.now()/1000-signal?.t
  const used=history.some(h=>h.s===row?.s&&h.bar===signal?.t)
  ready=!!(!loading&&!barError&&!cachedParts.size&&!used&&live&&row&&signal?.signal&&age>=300&&age<600&&quote[0]>=signal.t+300)
  const missing=+value('Rule')===1&&!signal?.vw?'No underlying volume':+value('Rule')===2&&!signal?.p?.[6]?'No contract OI':null
  if(el('Live')){el('Live').hidden=running||!!gamma||!row || (typeof installedVersion==='string' && installedVersion && compareVersion(installedVersion,'3.0.52')<0);el('Live').href='http://127.0.0.1:8765/orders#'+encodeURIComponent(row?.s||'')}
  if(row)put('Contract',row.s+'  ₹'+priceText(price)+(live?' · Live '+time(quote[0]):quote?' · Last '+time(quote[0]):' · Snapshot'))
  const state=position?'Paper open':!row?'Select a strike':barError?barError+' · Refresh to retry':loading?(cachedParts.size&&bars&&(bars.under.length||bars.premium.length)?'Updating 5m history':'Loading 5m history'):!live&&outside()?'Outside regular hours · Last prices · Entry paused':!bars?'History unavailable':!signal?.p?'Missing aligned bars':missing||(used?'Signal already traded':!live?'Charts loaded · Premium stale · Entry paused':age>=600?'Waiting for recent close':ready?'Signal confirmed':'No signal')
  put('Signal',state+(!position&&(!live||loading||barError)?'':row&&plan?'   ·   '+(position?'Entry':'Est. entry')+' ₹'+f(plan.entry)+'   ·   SL ₹'+f(plan.sl)+'   ·   2R ₹'+f(plan.target)+'   ·   '+plan.lots+' lots':row?' · Check multiplier, capital and loss budget':''))
  put('Position',position?position.s+(live?' · Net P&L ₹'+f(m.net(position,price)):' · Monitoring paused'):'Daily loss used ₹'+f(budget()))
  if(armed&&!position)put('Signal','Paper auto · 1 lot · ₹10,000 cap · SL 12% · target 24% · ₹500 planned risk · 2/day · loss limit ₹1,000 or lower')
  el('Buy').disabled=running||!!gamma||!ready||!!position||!plan||!storageOK
  el('Exit').disabled=!position||!live
  el('Discard').hidden=!position||live
  if(!gamma&&ready&&plan&&!position)notify('Setup',signal.t,m.rules[+value('Rule')]+' · '+el('Signal').textContent)
 }
 function finish(price,reason){
  const a=position,t=quote[0],pnl=m.net(a,price)
  history.unshift({t,gamma:!!a.gamma,bar:a.bar,s:a.s,entry:a.entry,qty:a.qty,exit:price*(1-a.slip/100),reason,pnl})
  if(a.gamma&&armed)gammaStatus='Waiting for next setup'
  position=null;persist();journal();notify(reason,t,'Paper exit · net ₹'+f(pnl));list();render()
 }
 el('Buy').onclick=()=>{
  render()
  if(el('Buy').disabled)return
  position={...m.plan(quote[1],config(),budget()),s:row.s,market:value('Market'),...context,t:quote[0],bar:signal.t}
  persist();notify('Paper entry',quote[0],el('Signal').textContent);list();render()
 }
 el('Discard').onclick=()=>{
  if(!position||fresh()||!confirm('Abandon this paper position without a fill? Its P&L will remain unresolved.'))return
  history.unshift({gamma:!!position.gamma,t:Math.floor(Date.now()/1000),s:position.s,entry:position.entry,qty:position.qty,reason:'Unresolved',pnl:null})
  position=null;persist();journal();render();if(chain)list()
 }
 el('Exit').onclick=()=>{if(position&&fresh())finish(quote[1],'Manual')}
 let ticking=false,channel=null,retryAt=0
 function disconnect(){
  channel?.abort();channel=null
 }
 desk.onclose=()=>{cancelRun();stopPlay();stopGamma();if(!position)disconnect()}
 function receive({ticks,now,forming={},lots}){
  if(lots){
   for(const r of chain.rows){
    const size=lots[r.s]
    if(Number.isSafeInteger(size)&&size>0)r.lot=size
   }
   if(row.lot&&!value('Lot'))el('Lot').value=row.lot
  }
  heartbeat=Date.now()
  now=Math.max(now,Math.floor(heartbeat/1000))
  for(const s of Object.keys(ticks)){
   const tick=ticks[s]
   if(tick[0]>now+2||!(tick[1]>0)||tick[0]<lastTicks[s]?.[0])delete ticks[s]
  }
  verified=!!ticks[row.s]&&now-ticks[row.s][0]<=5
  ticks=lastTicks={...lastTicks,...ticks}
  quote=ticks[row.s]
  for(const r of chain.rows)if(r.cell){
   const tick=ticks[r.s],current=tick&&now-tick[0]<=5&&now>=tick[0]-2
   const price=tick?.[1]??r.ltp
   if(r.last!==price||r.current!==current){
    r.last=price;r.current=current
    r.cell.textContent=priceText(price)
    r.cell.style.color=current?'#007b63':''
   }
  }
  const spot=ticks[chain.root],liveSpot=spot&&now-spot[0]<=5
  put('Spot',chain.root+'  ₹'+priceText(spot?.[1]??chain.spot)+(spot?' · '+(liveSpot?(spot[2]?'Received ':'Live '):'Last ')+time(spot[0]):' · Snapshot '+time(chain.at)))
  const active={}
  for(const s of [chain.root,row.s]){
   const tick=ticks[s],prev=partial[s]
   if(!tick||now-tick[0]>5)continue
   const start=Math.floor(tick[0]/300)*300,p=tick[1]
   if(start!==Math.floor(now/300)*300)continue
   const bar=forming[s]?.[0]===start?forming[s]:prev?.[0]===start?prev:null
   if(prev&&prev[0]<start)previousBar[s]=prev
   active[s]=bar?[start,bar[1],Math.max(bar[2],p),Math.min(bar[3],p),p]:[start,p,p,p,p]
  }
  const changed=[row.s,chain.root].some(s=>String(active[s])!==String(partial[s]))
  partial=active
  if(changed)charts()
  if(!busy)put('Status',!fresh()&&outside()?'Outside regular hours · IST':fresh()?'Premium · tick age '+Math.max(0,now-quote[0])+'s':'No fresh premium · entry paused')
  if(position&&fresh()&&quote[0]>=position.t&&(!position.gamma||quote[2]===false&&quote[0]<=now)){
   const x=quote[1],before=position.sl,res=position.gamma?m.gammaExit(position,quote[0],x):m.step(position,x,x,x,x)
   if(res)finish(res[0],res[1])
   else if(position.sl!==before)persist()
  }else if(!position)gammaTick(now,ticks)
  render()
 }
 async function subscribe(id){
  const ctl=channel=new AbortController()
  let timer
  try{
   timer=setTimeout(()=>ctl.abort(),6000)
   const body=await api('/api/options','POST',{op:'stream',symbol:row.s,root:chain.root},ctl.signal)
   const reader=body.pipeThrough(new TextDecoderStream()).getReader()
   let buffer=''
   while(channel===ctl&&id===serial){
    const {done,value}=await reader.read()
    if(done||channel!==ctl||id!==serial)break
    clearTimeout(timer);timer=setTimeout(()=>ctl.abort(),6000)
    buffer+=value
    const frames=buffer.split('\n')
    buffer=frames.pop()
    for(const frame of frames)if(frame&&id===serial)receive(JSON.parse(frame))
   }
  }catch(e){
   if(channel===ctl)put('Status','Feed interrupted · reconnecting')
  }finally{
   clearTimeout(timer)
   if(channel===ctl){disconnect();retryAt=Date.now()+1500}
  }
 }
 async function cycle(){
  if(!desk.open&&!position){stopGamma();disconnect();return}
  const defer=running&&outside()&&!position&&!armed
  if(!defer&&chain&&Date.now()>chainDue&&!busy)load()
  if(!row){render();return}
  if(fresh()&&barDue>Date.now()+300000)barDue=0
  if(!defer&&Date.now()>barDue&&!checking)refreshBars()
  if(heartbeat&&Date.now()-heartbeat>=4000){
   windows.clear();retry.clear();if(armed)gammaStatus='Feed stale · entry paused'
   verified=false
   heartbeat=0;partial={};charts()
   put('Spot',chain.root+' · Feed stale')
   put('Status','Feed stale · awaiting fresh ticks')
   for(const r of chain.rows)if(r.cell){r.current=false;r.cell.style.color=''}
  }
  render()
  if(!chain.stream||channel)return
  const id=serial
  if(chain.push&&Date.now()>=retryAt){subscribe(id);return}
  if(ticking===id)return
  ticking=id
  try{
   const frame=await call({op:'ticks',symbol:row.s,root:chain.root})
   if(id===serial)receive(frame)
  }catch(e){if(id===serial){quote=null;put('Status',message(e))}}
  finally{if(ticking===id)ticking=false;render()}
 }
 function reset(){
  if(position)return
  el('Name').hidden=value('Market')!=='NSE stock'
  el('Future').hidden=!mcx()
  el('Expiry').replaceChildren(new Option('Nearest expiry',''))
  clear()
  load()
 }
 el('Refresh').onclick=()=>{if(!position&&context&&name()!==context.name)reset();else{if(row&&!checking)refreshBars(true);load()}}
 el('Market').onchange=el('Name').onchange=reset
 el('Expiry').onchange=()=>{clear();load()}
 el('Side').onchange=el('Auto').onclick=chooseAuto
 el('Settings').onclick=()=>el('Risk').hidden=!el('Risk').hidden
 for(const id of [...settings,'Lot'])el(id).onchange=()=>{persist();put('Results','');evaluate();render()}
 el('Close').onclick=()=>desk.close()
 function resultTable(head,lines,target=el('Results')){
  const table=document.createElement('table')
  for(const a of [head,...lines]){
   const tr=table.insertRow()
   for(const v of a){const cell=document.createElement(a===head?'th':'td');cell.textContent=v;tr.append(cell)}
  }
  target.append(table)
 }
 el('Run').onclick=async()=>{
  const old=value('Old').trim().toUpperCase(),symbol=old||row?.s,cfg=config(),id=serial
  if(!symbol||!context||!Number.isInteger(cfg.lot)||cfg.lot<=0||old&&!value('Date')){put('Results','Choose a contract, verify lot size and set an end date for expired contracts.');return}
  el('Run').disabled=true;put('Results','Matching 5-minute candles…')
  try{
   const data=await call({...context,op:'bars',symbol,days:+value('Days'),end:old?value('Date'):'',future:value('Future').trim().toUpperCase()})
   if(serial!==id)return
   const {under,premium}=data,side=symbol.slice(-2),lines=[]
   const times=new Set(premium.map(p=>p[0])),matched=under.filter(b=>times.has(b[0]))
   if(matched.length<4)throw Error('Insufficient matching candles. No estimate.')
   put('Results',symbol+' · '+stamp(matched[0][0])+' – '+stamp(matched.at(-1)[0])+' · '+matched.length+'/'+under.length+' aligned bars · multiplier '+cfg.lot)
   let selected=[]
   for(const [i,title] of m.rules.entries()){
    const unsupported=i===1&&!matched.some(b=>b[5]>0)||i===2&&!premium.some(b=>b[6]>0)
    const {trades,equity,drawdown,skipped}=m.replay(m.series(under,premium,side,i,mcx()),cfg)
    const count=trades.length
    lines.push(unsupported?[title,'No data','—','—','—','—','—']:[title,count,count?f(100*trades.filter(t=>t.pnl>0).length/count):'—',f(equity),f(equity/cfg.capital*100),f(drawdown),skipped])
    if(i===+value('Rule'))selected=trades
   }
   resultTable(['Rule','Trades','Win %','Net ₹','Net %','DD ₹','Skipped'],lines)
   if(selected.length)resultTable([m.rules[+value('Rule')],'Entry','Exit bar','Exit','Reason','Net ₹'],selected.map(t=>[stamp(t.t),f(t.entry),stamp(t.end),f(t.exit),t.reason,f(t.pnl)]))
  }catch(e){if(id===serial)put('Results',message(e))}
  finally{el('Run').disabled=false}
 }
 // Historical sessions never enter the live quote, order or paper journal paths.
 const historyCache=new Map()
 let inflight
 let sessions=[],running=false,cancelled=false,playTimer,source=''
 const stopPlay=()=>{if(playTimer)clearInterval(playTimer);playTimer=null;put('Play','Play')}
 const selectedSession=()=>sessions[+value('Session')]
 function frame(){
  const d=selectedSession()
  if(!d)return
  const t=d.under[+value('Minute')][0],leg=d.legs[+value('Leg')]
  const visible=rows=>rows.filter(b=>b[0]<=t)
  const p=visible(leg.bars),last=p.at(-1)
  chart('IndexReplay',visible(d.under))
  chart('LegReplay',last?.[0]===t?p:[])
  if(last?.[0]!==t)put('LegReplayLabel','No premium candle at this minute')
  const a=d.events.find(a=>a.s===leg.s&&a.t<=t&&!(d.trades.find(b=>b.t===a.t)?.end<t))
  const exit=d.trades.find(a=>a.s===leg.s&&a.end===t)
  const state=d.unresolved===leg.s&&a&&!last?.[5]?'Unresolved':exit?'Exit · '+exit.reason+' ₹'+f(exit.exit)+' · Net ₹'+f(exit.pnl):a?'BUY ₹'+f(a.entry)+' · SL '+f(a.sl)+' · target '+f(a.target):'Watching'
  put('Event',source+' · '+stamp(t)+' IST · γ '+fGamma(last?.[0]===t?last[6]:null)+' · '+(last?.[0]===t?state:'Premium missing'))
 }
 const fGamma=x=>Number.isFinite(x)?x.toFixed(6):'—'
 function selectSession(){
  stopPlay()
  const d=selectedSession()
  if(!d)return
  el('Leg').replaceChildren(...d.legs.map((a,i)=>new Option(a.s,i)))
  el('Leg').value='0'
  el('Next').disabled=!d.events.length
  put('Next',d.events.length?'Next trade':'No entries')
  el('Minute').max=d.under.length-1
  const first=d.legs[0].bars.find(b=>b[6]>0)||d.legs[0].bars[0]
  el('Minute').value=Math.max(0,d.under.findIndex(b=>b[0]>=first[0]))
  frame()
 }
 el('Session').onchange=selectSession
 el('Leg').onchange=el('Minute').oninput=frame
 el('Play').onclick=()=>{
  if(playTimer){stopPlay();return}
  const slider=el('Minute')
  if(+slider.value>=+slider.max)slider.value=0
  put('Play','Pause')
  playTimer=setInterval(()=>{
   if(!desk.open||el('Player').hidden||+slider.value>=+slider.max){stopPlay();return}
   slider.value=+slider.value+1;frame()
  },+value('Speed')||250)
 }
 el('Speed').onchange=()=>{if(playTimer){stopPlay();el('Play').onclick()}}
 el('Next').onclick=()=>{
  stopPlay()
  const d=selectedSession(),t=d.under[+value('Minute')][0]
  const a=d.events.find(a=>a.t>t)||d.events[0]
  if(!a){put('Event','No entries this session');return}
  el('Leg').value=d.legs.findIndex(r=>r.s===a.s)
  el('Minute').value=d.under.findIndex(b=>b[0]>=a.t)
  frame()
 }
 function report(cfg){
  const target=el('Report')
  target.replaceChildren()
  const table=(head,lines)=>resultTable(head,lines,target)
  const trades=sessions.flatMap(d=>d.trades).sort((a,b)=>a.t-b.t)
  const textLine=v=>{const p=document.createElement('p');p.textContent=v;target.append(p)}
  const stats=m.gammaStats(trades)
  el('Summary').hidden=false
  put('Count',String(stats.count));put('Net',stats.count?'₹'+f(stats.pnl):'—')
  el('Net').className=stats.pnl<0?'red':stats.pnl>0?'green':''
  put('Win',stats.count?f(stats.win)+'%':'—')
  put('DD',stats.count?'₹'+f(stats.dd):'—')
  const unresolved=sessions.filter(d=>d.unresolved).length
  textLine(source+' · '+sessions.length+' loaded · '+unresolved+' unresolved · '+sessions.reduce((v,d)=>v+d.skipped,0)+' budget skips · ₹'+cfg.fee+' cost/trade · '+cfg.slip+'% slip/side')
  const groups=['All','CE','PE','09:35–11','11–13','13–15']
  const splits=[trades,...['CE','PE'].map(side=>trades.filter(a=>a.side===side)),
   ...[[575,660],[660,780],[780,900]].map(([lo,hi])=>trades.filter(a=>{
    const t=(a.t+19800)%86400/60;return t>=lo&&t<hi
   }))]
  if(trades.length){
   textLine('Closed trades only · average premium change from simulated entry to 1/3/5/10 minute close, including after exit. DD uses realized net P&L.')
   table(['Group','Trades','Win %','Net ₹','DD ₹','1m %','3m %','5m %','10m %'],splits.map((rows,i)=>{
    const a=m.gammaStats(rows)
    return [groups[i],a.count,f(a.win),f(a.pnl),f(a.dd),...a.returns.map(f)]
   }))
   const timed=splits.slice(3).map((rows,i)=>({...m.gammaStats(rows),name:groups[i+3]})).filter(r=>r.count)
   const best=timed.sort((a,b)=>b.pnl/b.count-a.pnl/a.count)[0]
   if(best&&timed.length>1)textLine('Highest sample average net per trade · '+best.name+' IST · ₹'+f(best.pnl/best.count)+' across '+best.count+' trades')
   const highs=trades.filter(a=>a.max10!=null)
   textLine('Peak premium gain within 10 minutes · '+[10,20,30,50,100].map(v=>v+'% ↑ '+highs.filter(a=>a.max10>=v-1e-9).length+'/'+highs.length).join(' · '))
   table(['Trade · IST','Strike','Qty','Gamma','Vol ×','Buy ₹','Exit bar','Exit ₹','Reason','Net ₹'],trades.map(a=>[stamp(a.t),a.s,a.qty,fGamma(a.greek),f(a.ratio),f(a.entry),stamp(a.end),f(a.exit),a.reason,f(a.pnl)]))
  }else textLine('No completed trades. Check gamma coverage and budget.')
  if(source!=='Synthetic demo'){
   const dates=new Set(sessions.map(d=>d.date))
   const live=history.filter(h=>h.gamma&&Number.isFinite(h.pnl)&&dates.has(new Date((h.t+19800)*1000).toISOString().slice(0,10)))
   textLine('Browser paper journal on these expiry dates · '+live.length+' closed Gamma trades · ₹'+f(live.reduce((v,h)=>v+h.pnl,0))+' net')
  }
  table(['Expiry','Legs with γ','Scanned min','Missing min','Trades','Open data gap'],sessions.map(d=>[d.date,d.legs.filter(r=>r.bars.some(b=>b[6]>0)).length,d.coverage,d.missing,d.trades.length,d.unresolved||'—']))
  el('Player').hidden=!sessions.length
  if(!sessions.length)return
  el('Session').replaceChildren(...sessions.map((d,i)=>new Option(d.date+' · '+d.trades.length+' trades',i)))
  el('Session').value=String(Math.max(0,sessions.findIndex(d=>d.events.length)))
  selectSession()
 }
 function demoSession(){
  const start=Date.UTC(2026,11,29,3,45)/1000
  const under=[],legs=['CE','PE'].flatMap(side=>[24950,25000,25050].map(strike=>({side,strike,s:'Demo '+strike+side,bars:[]})))
  for(let i=0;i<75;i++){
   const t=start+i*60,x=i<21?25000:i<46?25036:24990
   under.push([t,under.at(-1)?.[4]||x,x+50,x-50,x,0])
   for(const r of legs){
    const j=i-(r.side==='CE'?21:46)
    const c=j<0?35:j===0?42:r.side==='CE'?Math.min(60,42+j*2):Math.max(27,42-j*2)
    const o=r.bars.at(-1)?.[4]||35
    r.bars.push([t,o,Math.max(o,c)+1,Math.min(o,c)-1,c,j>=-6&&j<0?300:100,r.strike===25000?.002:.001])
   }
  }
  return {date:'2026-12-29',under,legs}
 }
 function cancelRun(){
  cancelled=true
  inflight?.abort()
 }
 el('Cancel').onclick=cancelRun
 async function runHistory(demo){
  if(running||armed||position)return
  const cfg=config(),early=+value('EarlyLot'),late=+value('LateLot')
  if(![early,late].every(x=>Number.isSafeInteger(x)&&x>0)||!(cfg.capital>0&&cfg.risk>0&&cfg.risk<=100&&cfg.limit>0&&cfg.fee>=0&&cfg.slip>=0&&cfg.slip<100)){
   put('Progress','Verify lots and risk settings');return
  }
  stopPlay();running=true;cancelled=false;sessions=[]
  source=demo?'Synthetic demo':'FYERS 1m approximation'
  el('Summary').hidden=el('Report').hidden=el('Player').hidden=true
  el('Report').replaceChildren()
  put('Duration',demo?'Simulated data':'Stop anytime. Run again to resume.')
  el('History').disabled=el('Demo').disabled=true;el('Cancel').hidden=false
  render()
  let status='',stage='',timer,started=Date.now(),timedOut=false
  const count=demo?1:+value('Sessions'),skips=[]
  const meter=el('Meter')
  meter.max=count;meter.value=0;meter.hidden=demo
  function progress(){
   const sec=Math.floor((Date.now()-started)/1000)
   const phase=typeof latestReport==='undefined'?'':latestReport?.lens?.dataBudget?.replayPhase
   put('Progress',sessions.length+'/'+count+' loaded · '+skips.length+' skipped · '+stage+(phase?' · '+phase:'')+' · '+Math.floor(sec/60)+'m '+sec%60+'s')
   timer=setTimeout(progress,1000)
  }
  async function request(q,label){
   if(cancelled)throw Error('Stopped')
   stage=label
   clearTimeout(timer);progress()
   const ctl=inflight=new AbortController()
   const limit=setTimeout(()=>{timedOut=true;ctl.abort()},45000)
   try{
    const data=await call(q,ctl.signal)
    if(cancelled||timedOut)throw Error('Interrupted')
    return data
   }finally{clearTimeout(limit);inflight=null}
  }
  try{
   // Keep a few extra dates for expiries without tradable near-money history.
   const dates=demo?['2026-12-29']:(await request({op:'gamma-dates',count:count+Math.min(12,Math.ceil(count/5)+1)},'Loading NIFTY expiries')).dates
   for(const date of dates){
    if(cancelled||sessions.length>=count)break
    let d=historyCache.get(date)
    if(demo)d=demoSession()
    else if(!d){
     d=await request({op:'gamma-session',date},date+' · Index and strike lookup')
     // Also protect browsers still connected to a 3.0.56 runner.
     d.legs=d.legs.filter(r=>Math.abs(r.strike/d.under[0]?.[1]-1)<=.01)
     if(!d.under.length||!['CE','PE'].some(side=>d.legs.filter(r=>r.side===side).length>=2)){
      skips.push(date+' · No comparable near-ATM strikes');continue
     }
     if(historyCache.size>=72)historyCache.delete(historyCache.keys().next().value)
     historyCache.set(date,d)
    }
    if(!demo)for(const [i,r] of d.legs.entries()){
     if(r.bars)continue
     const part=await request({op:'gamma-leg',date,symbol:r.s},date+' · '+(i+1)+'/'+d.legs.length+' · '+r.s)
     r.bars=part.bars
    }
    if(cancelled)break
    const legs=d.legs.filter(r=>r.bars.some(b=>b[6]>0))
    if(!legs.length){skips.push(date+' · No premium with gamma');historyCache.delete(date);continue}
    const lot=date<='2025-12-30'?early:late
    const result=m.gammaReplay({...d,legs,date},{...cfg,lot})
    if(!result.coverage){skips.push(date+' · No aligned gamma peers');historyCache.delete(date);continue}
    sessions.push({...d,legs,...result})
    meter.value=sessions.length
   }
   status=cancelled?'Stopped':sessions.length!==count?'Partial coverage':!demo&&sessions.some(d=>d.unresolved||d.missing||d.legs.length<6)?'Loaded with gaps':'Complete'
  }catch(e){status=cancelled?'Stopped':timedOut?'Timed out · '+stage+' · Run again to resume':'Incomplete · '+stage+' · '+message(e)}
  finally{
   clearTimeout(timer);meter.hidden=true
   running=false;el('History').disabled=el('Demo').disabled=false;el('Cancel').hidden=true
   put('Progress',status+' · '+sessions.length+'/'+count+' sessions · '+source+(skips.length?' · '+skips.length+' skipped · '+skips.slice(0,2).join(' · '):''))
   el('Report').hidden=false
   if(sessions.length)report(cfg)
   else if(/daily data budget|expired intraday budget/i.test(status)){
    put('Report',status.includes('Retry tomorrow')?'Update Runner to 3.0.59 or later for plan-specific limits. Try demo uses no historical requests.':'Try demo now, or run again after the daily reset. No historical results were calculated.')
   }
   else if(/timed out|still pending/i.test(status))put('Report','No new requests are being started. Retry when the pending call clears. If it stays stuck, restart the Runner before retrying.')
   else put('Report',cancelled?'Run again to resume.':'No usable sessions. Check FYERS history access or try demo.')
   render()
  }
 }
 function durationHint(){
  const count=+value('Sessions')
  const hint=count>1?'Allow several minutes · up to '+count*6+' contract requests':'Try demo for an instant example'
  if(el('Duration').textContent!==hint)put('Duration',hint)
 }
 el('Sessions').onchange=durationHint
 el('History').onclick=()=>runHistory(false)
 el('Demo').onclick=()=>runHistory(true)
 function open(a){
  desk.showModal();journal();if(!el('Player').hidden)frame()
  if(!position){stopGamma();if(chain)list()}
  const target=position||a
  if(target){
   el('Market').value=target.market;el('Name').value=target.name
   el('Name').hidden=target.market!=='NSE stock';el('Future').hidden=!mcx()
   el('Expiry').replaceChildren(new Option('Saved expiry',target.expiry))
   if(!position)clear()
  }
  load(target?.s)
  if(row)cycle()
  charts();render()
 }
 el('Tab').onclick=()=>open()
 persist()
 if(position){
  el('Market').value=position.market;el('Name').value=position.name
  el('Expiry').replaceChildren(new Option('Saved expiry',position.expiry))
 }
 setInterval(()=>{if(position&&!chain&&!busy&&Date.now()>chainDue)load(position.s);cycle()},1000)
 return open
})()
