import React,{useEffect,useRef,useState} from 'react'
import {local,prices,storage,symbolsOf} from './market.js'
import {closedDay,shift} from './research.js'
import {createGrowthScreen} from './growthScreen.js'
import {fmt,stockName} from './screenerModel.js'

const pct=n=>Number.isFinite(n)?fmt(n*100)+'%':'—'
export default function GrowthScanner({uid,db,runner,connected,onTab}){
 const java=runner?.pc?.protocol===9
 const [source,S]=useState('pc'),[symbols,U]=useState(''),[search,Q]=useState(''),[result,R]=useState(null)
 const [progress,P]=useState(''),[error,E]=useState('')
 const ctrl=useRef(null)
 useEffect(()=>{
  let active=true
  storage(uid,'growth-screen').then(value=>{if(active&&!ctrl.current)R(value||null)}).catch(()=>{})
  return ()=>{active=false;ctrl.current?.abort()}
 },[uid])
 async function scan(event){
  event.preventDefault()
  if(ctrl.current)return
  const task=new AbortController();ctrl.current=task
  const {signal}=task
  E('');P('Starting scan…');Q('')
  try{
   const to=closedDay(),screen=createGrowthScreen(to)
   let total=0
   if(source==='pc'){
    for(let offset=0;;){
     signal.throwIfAborted()
     const page=await local(uid,'history',{from:screen.from,to,page:offset})
     signal.throwIfAborted()
     if(!Number.isInteger(page.total)||page.total<0||page.total>20000||!Number.isInteger(page.count)||page.count<0||page.count>40||
       !page.data||typeof page.data!=='object'||Object.keys(page.data).length!==page.count)throw Error('Invalid PC history page.')
     total=page.total
     screen.add(page.data)
     offset+=page.count
     P('Analysing cached stocks · '+offset+' / '+total)
     if(offset>=total||!page.count)break
     await new Promise(resolve=>setTimeout(resolve,0))
    }
   }else{
    const list=symbolsOf(symbols).filter(s=>!s.endsWith('-INDEX'))
    if(!list.length||list.length>100)throw Error('Enter 1–100 NSE stock symbols.')
    total=list.length
    for(let i=0;i<total;i+=25){
     const batch=list.slice(i,i+25)
     const data=await prices(db,uid,batch,shift(to,-760),to,msg=>P('FYERS · '+(i?i+' done · ':'')+msg),signal)
     screen.add({...Object.fromEntries(data.skipped.map(s=>[s,[]])),...data.series},false)
    }
   }
   signal.throwIfAborted()
   const output={...screen.finish(),source,total,through:to,generatedAt:new Date().toISOString()}
   R(output)
   try{await storage(uid,'growth-screen',output)}catch{E('Scan finished, but the browser could not save the shortlist.')}
  }catch(e){E(signal.aborted?'Scan cancelled. Previous results retained.':e.message)}
  finally{ctrl.current=null;P('')}
 }
 const rows=(result?.rows||[]).filter(r=>stockName(r.symbol).toLowerCase().includes(search.trim().toLowerCase()))
 return <section className="panel desk" data-working={progress||undefined}>
   <h3>Long-term momentum shortlist</h3>
   <p>Scan completed daily candles independently of backtests. Criteria: 12-month return ≥40%, 6-month return ≥15%, within 15% of annual high, close above EMA50 and EMA200, average traded value ≥₹5 crore. Price-based research, not a forecast of doubling.</p>
   <form onSubmit={scan}>
    <div className="bar wrap">
     <label>Scan source<select aria-label="Multibagger source" value={source} onChange={e=>S(e.target.value)} disabled={!!progress}><option value="pc">Java V9 · all cached stocks</option><option value="fyers">FYERS · selected symbols</option></select></label>
     {source==='fyers'&&<label className="grow">NSE symbols<input aria-label="Multibagger NSE symbols" value={symbols} onChange={e=>U(e.target.value)} placeholder="RELIANCE, CDSL, BEL" disabled={!!progress} required/></label>}
     <button className="action" disabled={!!progress||(source==='pc'?!java:!connected||!symbols.trim())}>{progress?'Scanning…':source==='pc'?'Scan cached stocks':'Load & scan FYERS'}</button>
     {progress&&<button type="button" className="outline" onClick={()=>ctrl.current?.abort()}>Cancel scan</button>}
    </div>
    {source==='pc'&&!java&&<p>Connect Java V9, or choose FYERS selected symbols.</p>}
    {progress&&<p role="status">{progress}</p>}
    {error&&<p role="alert">{error}</p>}
   </form>
   {result?<><div className="bar wrap"><label className="grow">Search shortlist<input aria-label="Search shortlist" value={search} onChange={e=>Q(e.target.value)} placeholder="Search stock"/></label><strong>{rows.length} {rows.length===1?'match':'matches'}</strong></div>
    <p className={result.date!==closedDay()?'warn':'note'}>{result.date?'Completed data through '+result.date:'No completed history'} · {result.source==='pc'?'PC cache':'FYERS selected'} · {result.tested} stocks tested · {result.eligible} with sufficient history on that date · {result.older} older · {result.insufficient} insufficient · {result.invalid} invalid · {result.empty} empty.</p>
    <div className="scroll"><table><thead><tr>{['Symbol','Close','12 months','6 months','From high','Avg turnover (Cr)'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.symbol}><td><b>{stockName(r.symbol)}</b></td><td>₹{fmt(r.close)}</td><td>{pct(r.year)}</td><td>{pct(r.half)}</td><td>{pct(r.off)}</td><td>{fmt(r.turnover/1e7)}</td></tr>)}</tbody></table></div>
    {!rows.length&&<p>{search?'No matching shortlist symbols.':result.eligible?'No stocks met all rules on the latest available session.':'No stocks have 253 uninterrupted completed sessions on the latest date. Allow history sync to continue.'}</p>}
    <small>Scanned {new Date(result.generatedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. Quarterly fundamentals and verified corporate-action adjustments are separate data requirements.</small>
   </>:<p>Choose a source and scan to load a new shortlist. Historical backtest reports are not used as scan results.</p>}
   <div className="bar"><button className="outline" onClick={()=>onTab('Backtest')}>Open backtest</button></div>
 </section>
}
