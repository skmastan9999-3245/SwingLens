'use strict'
const openOptions=(()=>{
 const m=OptionModel,el=id=>$('op'+id),desk=$('optDesk'),put=(id,v)=>text('op'+id,v)
 const value=id=>el(id).value,f=x=>Number.isFinite(x)?x.toLocaleString('en-IN',{maximumFractionDigits:2}):'—'
 const stamp=t=>displayDate(new Date((t+19800)*1000).toISOString().slice(0,16).replace('T',' '))
 const call=q=>api('/api/options','POST',q).then(r=>{if(r.error)throw Error(r.error);return r})
 const message=e=>e.status?'Update the Windows runner and check pairing.':e.message
 let chain,row,bars,signal,position,history=[],quote,context,serial=0,busy=false,checking=false,ready=false
 let pending=false,chainDue=0,barDue=0,heartbeat=0,storageOK=false
 const settings=['Capital','RiskPct','Limit','Stop','Fee','Slip','Trail','Rule']
 m.rules.forEach((v,i)=>el('Rule').add(new Option(v,i)))
 const key='swinglens-options-sim-v1'
 try{
  const saved=JSON.parse(local.getItem(key)||'{}')
  position=saved.position;history=saved.history||[]
  for(const id of settings)if(saved[id]!=null)el(id)[id==='Trail'?'checked':'value']=saved[id]
 }catch{}
 function persist(){
  const saved={position,history}
  for(const id of settings)saved[id]=el(id)[id==='Trail'?'checked':'value']
  try{local.setItem(key,JSON.stringify(saved));storageOK=true}catch{storageOK=false;put('Status','Storage unavailable · paper trading paused')}
 }
 const config=()=>({capital:+value('Capital'),risk:+value('RiskPct'),limit:+value('Limit'),stop:+value('Stop'),lot:+value('Lot'),fee:+value('Fee'),slip:+value('Slip'),trail:el('Trail').checked})
 const mcx=()=>['NATURALGAS','CRUDEOIL'].includes(value('Market'))
 const name=()=>value('Market')==='NSE stock'?value('Name').trim().toUpperCase():value('Market')
 function journal(){
  el('Log').replaceChildren()
  for(const h of history.slice(0,100)){
   const line=document.createElement('div')
   line.textContent=stamp(h.t)+' · '+h.s+' × '+h.qty+' · '+f(h.entry)+' → '+f(h.exit)+' · '+h.reason+' · ₹'+f(h.pnl)
   el('Log').append(line)
  }
  if(!history.length)put('Log','No completed paper trades on this browser.')
 }
 function notify(kind,t,body){
  const id=['opt',row.s,kind,t,value('Rule')].join('/')
  if(!receiveAlert(id,row.s,'options',kind,body,Math.floor(Date.now()/1000)))return
  saveAlert({...inbox.get(id),market:value('Market'),name:context.name,expiry:context.expiry})
  refreshInbox()
  if(desktop)try{new Notification(row.s+' · '+kind,{body,tag:id})}catch{}
 }
 function chart(id,rows){
  const g=el(id),data=rows.slice(-52).map(b=>[stamp(b[0]).slice(-5),...b.slice(1)])
  if(!data.length){g.width=1;return}
  drawTile(g,data)
 }
 let partial={}
 function charts(){
  if(!desk.open)return
  // Partial bars come only from observed ticks and never enter signal history.
  const draw=(id,series=[],bar)=>{
   const forming=bar&&(!series.length||bar[0]>series.at(-1)[0])
   chart(id,forming?[...series.slice(-51),bar]:series)
   const g=el(id)
   if(forming){
    const ctx=g.getContext('2d')
    ctx.fillStyle='#1264ad';ctx.font='11px sans-serif'
    ctx.fillText('Forming · '+stamp(bar[0]).slice(-5),6,13)
   }
  }
  draw('U',bars?.under,partial[chain?.root])
  draw('P',bars?.premium,partial[row?.s])
  if(partial[row?.s])put('Price','5m premium · Forming · ₹'+f(partial[row.s][4]))
  else if(bars)put('Price','5m · Last closed '+(bars.premium.length?stamp(bars.premium.at(-1)[0]):'Unavailable'))
 }
 new ResizeObserver(charts).observe(el('U'))
 function stats(){
  if(!row)return
  const r=row
  put('Stats',[m.regime(r.ltpch,r.oich),'Bid '+f(r.bid),'Ask '+f(r.ask),'IV '+f(r.iv),...['delta','gamma','theta','vega'].map(k=>k+' '+(r[k]?.toFixed(4)??'—'))].join('   ·   '))
 }
 function list(){
  el('Rows').replaceChildren()
  for(const r of chain.rows.filter(r=>r.side===value('Side')).sort((a,b)=>a.strike_price-b.strike_price)){
   const tr=el('Rows').insertRow(),button=document.createElement('button')
   button.textContent=f(r.strike_price);button.disabled=!!position
   button.onclick=()=>pick(r)
   tr.classList.toggle('active',r.s===row?.s)
   tr.insertCell().append(button)
   for(const k of ['ltp','oi','oich','volume','iv'])tr.insertCell().textContent=f(r[k])
   r.cell=tr.cells[1]
  }
  stats()
 }
 function chooseAuto(){
  if(!chain||position)return
  const auto=m.nearest(chain.rows,chain.spot,value('Side'))
  pick(auto)
  if(!auto)put('Status','No liquid ATM match · choose a strike manually')
 }
 function pick(r){
  if(position&&position.s!==r?.s)return
  const under=bars?.under
  disconnect();partial={};retryAt=0;serial++
  row=r;quote=signal=null;bars=under?{under,premium:[]}:null;ready=false;barDue=0
  el('Lot').value=r?.lot||''
  put('Results','');put('Stats','');put('Under','Underlying · 5m');put('Price','Premium · 5m')
  if(!r)put('Contract','Choose a strike')
  charts();list();render()
  if(row)cycle()
 }
 function clear(){
  disconnect();partial={};retryAt=0;serial++;chain=row=quote=bars=signal=context=null;ready=false;barDue=chainDue=0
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
    if(row?.s===r.s){row=r;list();cycle()}
    else pick(r)
   }else if(target){
    if(!position)pick(null)
    else{quote=null;list()}
    put('Status','Strike outside current chain · no substitution')
   }else chooseAuto()
  }catch(e){if(id===serial){put('Status',message(e));quote=null;ready=false;render()}}
  finally{busy=false;if(pending){const s=pending;pending=false;load(s===true?null:s)}}
 }
 function evaluate(){
  if(!bars||!row)return
  const all=m.series(bars.under,bars.premium,row.side,+value('Rule'),mcx())
  signal=all.at(-1)
  const b=signal
  put('Under','5m · Support '+f(b?.low)+' · Resistance '+f(b?.high))
  put('Price','5m premium · '+(bars.premium.length?stamp(bars.premium.at(-1)[0]):'Unavailable'))
  charts()
 }
 async function refreshBars(){
  if(!row||!context||checking)return
  checking=true
  const id=serial
  barDue=Date.now()+60000
  try{
   const data=await call({...context,symbol:row.s,op:'bars'})
   if(id!==serial)return
   bars=data;evaluate()
   barDue=(Math.floor(Date.now()/300000)+1)*300000+2500
   if(!signal?.p||signal.t<Math.floor(Date.now()/300000)*300-300)barDue=Math.min(barDue,Date.now()+95000)
  }catch(e){if(id===serial){signal=null;put('Price',message(e))}}
  finally{checking=false;if(id!==serial&&row&&(desk.open||position))refreshBars()}
 }
 function fresh(){
  const age=Date.now()/1000-quote?.[0]
  return age>=-2&&age<=15&&Date.now()-heartbeat<5000
 }
 function budget(){
  const today=m.day(Date.now()/1000)
  return history.reduce((sum,h)=>sum+(m.day(h.t)===today?Math.max(0,-h.pnl):0),0)
 }
 function render(){
  for(const id of ['Market','Name','Side','Expiry','Auto','Rule','Limit'])el(id).disabled=!!position
  const live=fresh(),price=live?quote[1]:row?.ltp
  const plan=position||m.plan(price,config(),budget())
  const age=Date.now()/1000-signal?.t
  const used=history.some(h=>h.s===row?.s&&h.bar===signal?.t)
  ready=!!(!used&&live&&row&&signal?.signal&&age>=300&&age<600&&quote[0]>=signal.t+300)
  const missing=+value('Rule')===1&&!signal?.vw?'No underlying volume':+value('Rule')===2&&!signal?.p?.[6]?'No contract OI':null
  if(row)put('Contract',row.s+'  ₹'+f(price)+(live?' · Live '+time(quote[0]):' · Snapshot'))
  const state=position?'Paper open':!row?'Select a strike':!bars?'Waiting for 5m history':!signal?.p?'Missing aligned bars':missing||(used?'Signal already traded':!live?'Waiting for fresh premium':age>=600?'Waiting for recent close':ready?'Signal confirmed':'No signal')
  put('Signal',state+(row&&plan?'   ·   '+(position?'Entry':'Est. entry')+' ₹'+f(plan.entry)+'   ·   SL ₹'+f(plan.sl)+'   ·   2R ₹'+f(plan.target)+'   ·   '+plan.lots+' lots':row?' · Check multiplier, capital and loss budget':''))
  put('Position',position?position.s+(live?' · Net P&L ₹'+f(m.net(position,price)):' · Monitoring paused'):'Daily loss used ₹'+f(budget()))
  el('Buy').disabled=!ready||!!position||!plan||!storageOK
  el('Exit').disabled=!position||!live
  el('Discard').hidden=!position||live
  if(ready&&plan&&!position)notify('Setup',signal.t,m.rules[+value('Rule')]+' · '+el('Signal').textContent)
 }
 function finish(price,reason){
  const a=position,t=quote[0],pnl=m.net(a,price)
  history.unshift({t,bar:a.bar,s:a.s,entry:a.entry,qty:a.qty,exit:price*(1-a.slip/100),reason,pnl})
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
  history.unshift({t:Math.floor(Date.now()/1000),s:position.s,entry:position.entry,qty:position.qty,reason:'Unresolved',pnl:null})
  position=null;persist();journal();render();if(chain)list()
 }
 el('Exit').onclick=()=>{if(position&&fresh())finish(quote[1],'Manual')}
 let ticking=false,channel=null,retryAt=0
 function disconnect(){
  channel?.abort();channel=null
 }
 desk.onclose=()=>{if(!position)disconnect()}
 function receive({ticks,now,forming={}}){
  heartbeat=Date.now();quote=ticks[row.s]
  for(const r of chain.rows)if(r.cell){
   const tick=ticks[r.s],current=tick&&now-tick[0]<=15&&now>=tick[0]-2
   const price=current?tick[1]:r.ltp
   if(r.last!==price||r.current!==current){
    r.last=price;r.current=current
    r.cell.textContent=f(price)
    r.cell.style.color=current?'#007b63':''
   }
  }
  const spot=ticks[chain.root],liveSpot=spot&&now-spot[0]<=15&&now>=spot[0]-2
  put('Spot',chain.root+'  ₹'+f(liveSpot?spot[1]:chain.spot)+(liveSpot?' · Live':' · Snapshot'))
  const active={}
  for(const s of [chain.root,row.s]){
   const bar=forming[s]
   if(bar&&bar[0]===Math.floor(now/300)*300&&now-ticks[s]?.[0]<=15)active[s]=bar
  }
  if(Object.keys(active).length||Object.keys(partial).length){
   const changed=[row.s,chain.root].some(s=>String(active[s])!==String(partial[s]))
   partial=active
   if(changed)charts()
  }
  if(!busy)put('Status',fresh()?'Live · tick age '+Math.max(0,now-quote[0])+'s':'No recent tick · snapshot')
  if(position&&fresh()&&quote[0]>=position.t){
   const x=quote[1],before=position.sl,res=m.step(position,x,x,x,x)
   if(res)finish(res[0],res[1])
   else if(position.sl!==before)persist()
  }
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
    for(const frame of frames)if(frame)receive(JSON.parse(frame))
   }
  }catch(e){
   if(channel===ctl)put('Status','Feed interrupted · reconnecting')
  }finally{
   clearTimeout(timer)
   if(channel===ctl){disconnect();retryAt=Date.now()+5000}
  }
 }
 async function cycle(){
  if(!desk.open&&!position){disconnect();return}
  if(chain&&Date.now()>chainDue&&!busy)load()
  if(!row){render();return}
  if(Date.now()>barDue&&!checking)refreshBars()
  if(!fresh()&&Object.keys(partial).length&&Date.now()-heartbeat>5000){partial={};charts()}
  render()
  if(ticking||!chain.stream||channel)return
  const id=serial
  if(chain.push&&Date.now()>=retryAt){subscribe(id);return}
  ticking=true
  try{
   const frame=await call({op:'ticks',symbol:row.s})
   if(id===serial)receive(frame)
  }catch(e){if(id===serial){quote=null;put('Status',message(e))}}
  finally{ticking=false;render()}
 }
 function reset(){
  if(position)return
  el('Name').hidden=value('Market')!=='NSE stock'
  el('Future').hidden=!mcx()
  el('Expiry').replaceChildren(new Option('Nearest expiry',''))
  clear()
  load()
 }
 el('Refresh').onclick=()=>{if(!position&&context&&name()!==context.name)reset();else load()}
 el('Market').onchange=el('Name').onchange=reset
 el('Expiry').onchange=()=>{clear();load()}
 el('Side').onchange=el('Auto').onclick=chooseAuto
 el('Settings').onclick=()=>el('Risk').hidden=!el('Risk').hidden
 for(const id of [...settings,'Lot'])el(id).onchange=()=>{persist();put('Results','');evaluate();render()}
 el('Close').onclick=()=>desk.close()
 function resultTable(head,lines){
  const table=document.createElement('table')
  for(const a of [head,...lines]){
   const tr=table.insertRow()
   for(const v of a){const cell=document.createElement(a===head?'th':'td');cell.textContent=v;tr.append(cell)}
  }
  el('Results').append(table)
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
 function open(a){
  desk.showModal();journal()
  const target=position||a
  if(target){
   el('Market').value=target.market;el('Name').value=target.name
   el('Name').hidden=target.market!=='NSE stock';el('Future').hidden=!mcx()
   el('Expiry').replaceChildren(new Option('Saved expiry',target.expiry))
   if(!position)clear()
  }
  load(target?.s)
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
