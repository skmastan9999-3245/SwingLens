(()=>{
 const button=document.createElement('button')
 button.textContent='Send EPS pairs to private runner'
 $('epsExport').after(button)
 button.onclick=async()=>{
  const values=Array.from($('epsRows').rows).filter(r=>r.cells.length===7).map(r=>[r.cells[0].textContent,r.cells[1].textContent,'',r.dataset.estimate,r.dataset.actual])
   .filter(r=>Number(r[3])>0&&Number.isFinite(Number(r[4]))).map(r=>({symbol:r[0],reported:r[1],estimate:Number(r[3]),actual:Number(r[4])}))
  if(!values.length){button.textContent='No paired reports displayed';return}
  if($('epsMode').value!=='files'){button.textContent='Use Screener CSV for runner import';return}
  try{
   const res=await fetch('/api/pairs',{method:'POST',headers:{'content-type':'application/json','x-swinglens':'1'},body:JSON.stringify(values)})
   const data=await res.json()
   button.textContent=res.ok?data.count+' saved locally':data.error
  }catch{button.textContent='Local import failed'}
 }
})()
;(()=>{
 const parentOrigin='https://swinglens-two.vercel.app'
 if(window.parent===window||document.documentElement.dataset.embedded!=='true')return
 const views={screener:'all',breakouts:'breakouts',watchlist:'watch',eps:'epsTab',backtest:'bt',alerts:'bell'}
 function select(view){const id=views[view];if(id)document.getElementById(id)?.click()}
 window.addEventListener('message',event=>{
  if(event.origin!==parentOrigin||event.source!==window.parent||event.data?.type!=='swinglens-desk-view')return
  select(event.data.view)
 })
 const initial=new URLSearchParams(location.search).get('view')
 if(initial)select(initial)
 window.parent.postMessage({type:'swinglens-desk-ready'},parentOrigin)
})()
