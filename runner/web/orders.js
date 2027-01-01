'use strict'
const el=id=>document.getElementById(id),show=(id,yes)=>el(id).hidden=!yes
const put=(id,t)=>el(id).textContent=t
const symbol=decodeURIComponent(location.hash.slice(1))
let autoReady=false,finished=false
let busy=false,preview=null,timer,tag='',ready=false
function reset(){
 clearTimeout(timer)
 preview=null
 show('preview',false)
 show('automation',autoReady && !finished)
 show('ticket',ready && !!symbol && !finished)
 el('word').value=''
 el('confirm').disabled=true
}
async function request(data){
 const response=await fetch('/api/manual-orders',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
  headers:{'Content-Type':'application/json','X-SwingLens':'1'},body:JSON.stringify(data),signal:AbortSignal.timeout(30000)})
 if(!response.ok)throw Error()
 const r=await response.json()
 if(r.error)throw new Error(r.error)
 return r
}
async function run(fn){
 if(busy)return
 busy=true
 document.querySelector('main').inert=true
 put('status','Checking FYERS…')
 try{await fn()}catch(e){
  put('status',(e.name==='Error' && e.message?e.message+' ':'')+'Check the FYERS order book before another request. Nothing will retry automatically.')
 }finally{busy=false;document.querySelector('main').inert=false}
}
function table(id,headers,rows){
 const t=document.createElement('table')
 for(const cells of [headers,...rows]){
  const tr=t.insertRow()
  for(const value of cells){
   const cell=document.createElement(cells===headers?'th':'td')
   cell.append(value??'—')
   tr.append(cell)
  }
 }
 el(id).replaceChildren(rows.length?t:'No options to display.')
}
async function refresh(op='book'){
 const r=await request({op,tag})
 tag=r.unresolved
 show('warning',!!tag)
 put('unknown','Unconfirmed request '+tag+'. Verify in FYERS. New orders are blocked until matched.')
 table('positions',['Contract','Product','Net qty','LTP','P&L ₹'],r.positions.map(p=>[p.symbol,p.productType,p.netQty,p.ltp,p.pl]))
 table('orders',['ID','Contract','Side','Filled / Qty','Status','Price',''],r.orders.map(o=>{
  let control=''
  if(+o.status===6 && o.productType==='INTRADAY' && /^(1:)?SwingLens/.test(o.orderTag)){
   control=document.createElement('button')
   control.textContent='Review cancel'
   control.onclick=()=>review({action:'cancel',symbol:o.symbol,id:String(o.id)})
  }
  return [o.id,o.symbol,+o.side===1?'Buy':'Sell',o.filledQty+' / '+o.qty,
    ({1:'Cancelled',2:'Filled',4:'In transit',5:'Rejected',6:'Pending'})[o.status]??o.status,o.tradedPrice||o.limitPrice,control]
 }))
 put('status','Book refreshed at '+new Date().toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})+' IST')
}
function review(q){
 run(async()=>{
  reset()
  const {ticket,order:o,ltp}=await request({op:'review',...q})
  const word=o.id?'CANCEL':o.side===1?'BUY':'SELL'
  preview={ticket,word}
  put('details',word+' · '+o.symbol+(o.id?' · Order '+o.id:' · '+q.lots+' lots · Qty '+o.qty+' · INTRADAY DAY'))
  put('terms',o.id?'Only the remaining unfilled quantity can be cancelled.':
   (o.type===2?'Market with price protection':(o.type===4?'Trigger ₹'+o.stopPrice+' · ':'')+'Limit ₹'+o.limitPrice)+
   ' · Last ₹'+ltp+(o.symbol.startsWith('MCX:')?'':' · Estimated premium ₹'+(o.qty*(o.limitPrice||ltp)).toFixed(2)+' before fees')+
   '. Execution is not guaranteed. No automatic stop or target.')
  put('instruction','Verify your registered static IP and account. Type '+word+' to confirm.')
  show('automation',false);show('preview',true);show('ticket',false)
  put('status','Review only. No request sent to trade.')
  timer=setTimeout(()=>{reset();put('status','Review expired.')},30000)
 })
}
el('kind').onchange=()=>{show('limitBox',el('kind').value!=='2');show('triggerBox',el('kind').value==='4')}
el('review').onclick=()=>review({action:el('action').value,symbol,lots:Number(el('lots').value),
 type:Number(el('kind').value),limit:el('limit').value,trigger:el('trigger').value})
el('word').oninput=()=>el('confirm').disabled=el('word').value!==preview?.word
el('discard').onclick=()=>{reset();put('status','Discarded.')}
el('confirm').onclick=()=>run(async()=>{
 if(!preview || el('word').value!==preview.word)return
 const {ticket}=preview
 reset()
 put('status','Sending once. Do not resubmit.')
 const r=await request({op:'confirm',ticket,confirm:true})
 let msg='FYERS acknowledged '+r.id+'. Check the book for final status.'
 try{await refresh()}catch{msg+=' Refresh failed. Check FYERS directly.'}
 put('status',msg)
})
el('refresh').onclick=()=>run(()=>refresh())
el('resolve').onclick=()=>run(()=>refresh('reconcile'))
put('symbol',symbol)
run(async()=>{
 const s=await request({op:'status'})
 autoReady=!!s.connected && /^(NSE|BSE):[A-Z0-9&_.-]+(CE|PE)$/.test(symbol)
 ready=s.trading && s.connected
 put('session',ready?'Trading session · Windows runner':s.connected?'Data-only connection':'Daily login required')
 show('setup',!ready);show('account',ready)
 reset()
 put('status','')
 if(ready)await refresh()
})

put('selected',symbol)
let draft=null,countdown
function validateAutomation(){
 el('autoReview').disabled=!(el('verified').checked && el('autoUrl').value.trim() &&
  el('autoSymbol').value.trim()===symbol && Number.isInteger(+el('autoLots').value) &&
  +el('autoLots').value>0 && +el('autoPrice').value>0)
}
for(const field of ['autoSymbol','autoPrice','autoLots','autoUrl','verified']){
 el(field).oninput=()=>{
  if(field!=='verified')el('verified').checked=false
  validateAutomation()
 }
}
function clearDraft(){
 clearInterval(countdown)
 draft=null
 el('phrase').value=''
 el('fire').disabled=true
 show('autoCheck',false)
 show('setup',!ready)
 show('account',ready)
 reset()
}
el('autoReview').onclick=()=>run(async()=>{
 if(el('autoReview').disabled||finished||!autoReady)return
 const q={op:'automate-review',symbol,action:'BUY',url:el('autoUrl').value.trim(),
  lots:+el('autoLots').value,limit:el('autoPrice').value,verified:el('verified').checked,
  workflowSymbol:el('autoSymbol').value.trim()}
 el('verified').checked=false
 validateAutomation()
 const {ticket,order:o,ltp}=await request(q)
 el('autoUrl').value=''
 draft={ticket,phrase:'BUY '+o.symbol,until:Date.now()+30000}
 for(const id of ['automation','ticket','setup','account'])show(id,false)
 show('autoCheck',true)
 put('expected','BUY · '+o.symbol+' · Expiry '+o.expiry)
 put('cost',o.lots+' lots · Qty '+o.qty+' · Limit ₹'+o.limit+' · Last ₹'+ltp+
  ' · Expected premium ₹'+(o.qty*o.limit).toFixed(2)+' before fees · Workflow ref '+o.ref)
 put('phraseLabel','Type '+draft.phrase+' to send the trigger')
 put('status','Review only. Nothing sent.')
 put('seconds','30s')
 countdown=setInterval(()=>{
  const left=Math.ceil((draft.until-Date.now())/1000)
  if(left<=0){clearDraft();put('status','Review expired. Nothing sent.');return}
  put('seconds',left+'s')
 },250)
})
el('phrase').oninput=()=>el('fire').disabled=!draft||el('phrase').value!==draft.phrase
el('abort').onclick=()=>run(async()=>{
 if(!draft)return
 const {ticket}=draft
 clearDraft()
 await request({op:'automate-discard',ticket})
 put('status','Discarded. Nothing sent.')
})
el('fire').onclick=()=>run(async()=>{
 if(!draft||finished||Date.now()>=draft.until||el('phrase').value!==draft.phrase)return
 const {ticket,phrase}=draft
 finished=true
 clearDraft()
 show('account',false);show('setup',false);show('outcome',true)
 put('status','')
 put('outcomeTitle','Sending once…')
 put('outcomeNote','Do not resubmit. Check Activity and Orders in FYERS. A webhook response does not confirm a fill.')
 try{
  const r=await request({op:'automate-confirm',ticket,phrase,confirm:true})
  put('outcomeTitle',r.http?'Webhook HTTP '+r.http+' · '+r.ref+' · Order unverified':'Delivery unknown · '+r.ref)
 }catch(e){
  put('outcomeTitle','No confirmed delivery')
  throw e
 }
})
