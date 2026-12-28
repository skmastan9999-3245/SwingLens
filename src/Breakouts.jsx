import React,{useEffect,useMemo,useRef,useState,useCallback} from 'react'
import {local,prices} from './market.js'
import {closedDay,shift} from './research.js'
import {decodeRunnerHistory,fmt,indicators,stockName,validateLiveReport} from './screenerModel.js'
import ResearchChart from './ResearchChart.jsx'
import LiveScanButton from './LiveScanButton.jsx'

const number=v=>typeof v==='number'&&Number.isFinite(v)
const pct=v=>number(v)?(v>0?'+':'')+fmt(v)+'%':'—'
const time=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour12:false}):'—'
const recent=(q,now)=>q.verified===true&&q.quoteAt&&now-Date.parse(q.quoteAt)>=-30000&&now-Date.parse(q.quoteAt)<=600000
const safeCsv=v=>'"'+String(v??'').replace(/^[=+@]/,"'$&").replaceAll('"','""')+'"'
export default function Breakouts({db,uid,runner,connected,watch,onTab}){
 const [report,R]=useState(null),[error,E]=useState(''),[refresh,F]=useState(0),[period,P]=useState(1),[scope,S]=useState('all'),[order,O]=useState('gain'),[search,Q]=useState(''),[selected,A]=useState(''),[days,D]=useState(40),[record,B]=useState(null),[busy,Busy]=useState(false),[alarm,Alarm]=useState(false),[now,N]=useState(Date.now()),[expanded,Expand]=useState(false)
 const [alert,SetAlert]=useState('')
 const seen=useRef(new Set())
 const java=runner.pc?.protocol===9
 const readLive=useCallback(()=>F(k=>k+1),[])
 const quoteAge=report?now-Date.parse(report.generatedAt):Infinity
 const stale=quoteAge>900000||quoteAge< -30000||!java
 useEffect(()=>{const t=setInterval(()=>N(Date.now()),15000);return()=>clearInterval(t)},[])
 useEffect(()=>{
  if(!java){E('Connect Java V9 to receive FYERS quote snapshots.');return}
  if(['reauthorization required','credentials required'].includes(runner.pc?.broker)){R(null);E('PC FYERS authorization is required. Open FYERS to enable shared login on the paired runner.');return}
  let live=true,timer
  async function read(){
   try{const next=validateLiveReport(await local(uid,'live-report'));if(live){R(next);E('')}}
   catch(e){if(live)E(e.message+' The scanner publishes snapshots during market hours.')}
   finally{if(live)timer=setTimeout(read,15000)}
  }
  read();return()=>{live=false;clearTimeout(timer)}
 },[uid,java,refresh,runner.pc?.broker])
 const all=useMemo(()=>((report?.quotes||[]).map(q=>{
   const level=q['high'+period],above=number(level)&&level>0?(q.price/level-1)*100:null
   return {...q,level,above,fresh:recent(q,now)&&!stale}
 })),[report,period,now,stale])
 const rows=useMemo(()=>all.filter(q=>stockName(q.symbol).toLowerCase().includes(search.toLowerCase().trim())&&(scope==='all'||(scope==='received'?!q.fresh&&!stale&&number(q.above)&&q.above>=.25:scope==='above'?q.fresh&&number(q.above)&&q.above>=.25:q.fresh&&number(q.above)&&q.above>=0&&q.above<.25)))
  .sort((a,b)=>order==='volume'?(b.relativeVolume??-1)-(a.relativeVolume??-1):order==='above'?(b.above??-Infinity)-(a.above??-Infinity):(b.changePct??-Infinity)-(a.changePct??-Infinity)),[all,search,scope,order,stale])
 const active=rows.find(q=>q.symbol===selected)||rows[0],symbol=active?.symbol
 useEffect(()=>{
  if(!alarm){seen.current.clear();SetAlert('');return}
  if(stale)return
  const newOnes=all.filter(q=>q.fresh&&number(q.above)&&q.above>=.25&&q.relativeVolume>=1.5&&!seen.current.has(period+q.symbol))
  for(const q of newOnes)seen.current.add(period+q.symbol)
  if(newOnes.length)SetAlert(newOnes.length+' new '+period+'D breakout'+(newOnes.length===1?'':'s')+' · '+newOnes.slice(0,4).map(q=>stockName(q.symbol)).join(', '))
 },[all,alarm,period,stale])
 useEffect(()=>{
  B(null)
  if(!symbol||!java)return
  let live=true;const to=closedDay(),from=shift(to,-370)
  local(uid,'history-symbol',{symbol,from,to}).then(payload=>{if(live)B({symbol,bars:decodeRunnerHistory(payload,symbol,from,to),zones:payload.zones})}).catch(()=>{})
  return()=>{live=false}
 },[symbol,uid,java,refresh])
 const bars=useMemo(()=>{
  const old=record&&record.symbol===symbol?record.bars:[]
  if(!active?.fresh||!old.length||!active.session||old.at(-1).date>=active.session||![active.open,active.high,active.low,active.volume].every(number)||active.low>Math.min(active.open,active.price)||active.high<Math.max(active.open,active.price)||active.volume<0)return old
  return indicators([...old,{date:active.session,o:active.open,h:active.high,l:active.low,c:active.price,v:active.volume}])
 },[record,active,symbol])
 const plan=active?.fresh?(report?.plans||[]).find(p=>p.symbol===symbol):null
 async function load(){
  if(!symbol||!connected)return
  Busy(true);E('')
  try{const to=closedDay(),result=await prices(db,uid,[symbol],shift(to,-370),to,()=>{},new AbortController().signal);B({symbol,bars:indicators(result.series[symbol]||[])})}
  catch(e){E(e.message)}finally{Busy(false)}
 }
 async function toggleScan(){try{await local(uid,runner.pc?.paused?'resume':'pause');runner.refresh();F(k=>k+1)}catch(e){E(e.message)}}
 function exportRows(){
  const data=[['Stock','Price','Change %',period+'D high','Clearance %','Relative volume','Session range %','Exchange time','Verified'],...rows.map(q=>[q.symbol,q.price,q.changePct,q.level,q.above,q.relativeVolume,q.rangePercent,q.quoteAt,q.fresh])].map(row=>row.map(safeCsv).join(',')).join('\n')
  const url=URL.createObjectURL(new Blob([data],{type:'text/csv'})),a=document.createElement('a');a.href=url;a.download='swinglens-breakouts.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 return <section className={'breakout-terminal screener'+(expanded?' breakout-expanded':'')} data-working={busy||undefined}>
  <div className="breakout-tools"><span className={'research-state '+(stale?'warning':'success')}><i/>{stale?'No recent live snapshot':'FYERS · scan'}</span><small>{report?'Checked '+time(report.generatedAt)+' IST':'Waiting for Java V9'}</small><div className="toolbar-actions"><LiveScanButton uid={uid} runner={runner} onRefresh={readLive} report={report}/><button className="outline" onClick={()=>{runner.refresh();F(k=>k+1)}} title="Read the latest runner snapshot; provider requests remain rate limited">↻ Refresh quotes</button><button className="outline" onClick={()=>onTab('Runner Management')}>Runner</button><button className="action" onClick={load} disabled={!connected||!symbol||busy}>{busy?'Loading…':'Load data'}</button></div></div>
  <div className="breakout-scanbar"><div className="research-periods">{[1,5,20].map(n=><button key={n} aria-pressed={period===n} onClick={()=>P(n)}>{n}D high</button>)}</div><span>{report?report.quotes.length.toLocaleString('en-IN')+' / '+report.symbols.toLocaleString('en-IN')+' priced · '+report.verifiedCount+' verified'+(report.complete===false?' · '+report.processed+' processed (partial)':''):'No priced stocks'}</span><div className="toolbar-actions"><button className="outline" aria-pressed={alarm} onClick={()=>Alarm(v=>!v)}>Alarm {alarm?'on':'off'} · {period}D</button><button className="action" disabled={!java} onClick={toggleScan}>{runner.pc?.paused?'Resume scan':'Stop scan'}</button></div></div>
  {alert&&<div className="breakout-alert" role="status">{alert}</div>}{error&&<div className="breakout-message" role="status">{error} {java&&['reauthorization required','credentials required'].includes(runner.pc?.broker)&&<button className="outline" onClick={()=>onTab('FYERS')}>Connect PC FYERS</button>}</div>}
  <div className="breakout-grid">
   <section className="breakout-list">
    <div className="breakout-filters"><input aria-label="Search breakout stocks" placeholder="Search stocks" value={search} onChange={e=>Q(e.target.value)}/><select aria-label="Breakout filter" value={scope} onChange={e=>S(e.target.value)}><option value="above">Holding above</option><option value="near">Near breakout</option><option value="received">Received above · unverified</option><option value="all">All quotes</option></select><select aria-label="Breakout sort" value={order} onChange={e=>O(e.target.value)}><option value="gain">Top gainers</option><option value="above">Clearance</option><option value="volume">Relative volume</option></select></div>
    <div className="breakout-scroll"><table><thead><tr>{['Stock','Price ₹','Change',period+'D high','Above','Rel vol','Range','As of'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.length?rows.map(q=><tr key={q.symbol} className={symbol===q.symbol?'chosen':''} onClick={()=>A(q.symbol)}><td><button aria-current={symbol===q.symbol} onClick={()=>A(q.symbol)}>{watch?.some(w=>w.symbol===q.symbol)?'★ ':''}{stockName(q.symbol)}</button></td><td>{fmt(q.price)}</td><td className={q.changePct>=0?'up':'down'}>{pct(q.changePct)}</td><td>{fmt(q.level)}</td><td className={q.above>=0?'up':'down'}>{pct(q.above)}</td><td>{number(q.relativeVolume)?fmt(q.relativeVolume,2)+'×':'—'}</td><td>{number(q.rangePercent)?fmt(q.rangePercent,0)+'%':'—'}</td><td><small>{q.fresh?time(q.quoteAt):'Stale / unverified'}</small></td></tr>):<tr><td colSpan={8} className="breakout-empty">{stale?(java?'Waiting for verified live quotes from the connected Java Runner.':'Pair V9 and wait for a market snapshot.'):report?.quotes.length&&!report.verifiedCount?'FYERS returned quotes, but exchange timestamps are unverified. Select All quotes or Received above · unverified.':'No matching stocks. Select All quotes or change the filters.'}</td></tr>}</tbody></table></div>
    <div className="breakout-count"><span>{rows.length} of {all.length} stocks</span><button className="outline" disabled={!rows.length} onClick={exportRows}>↓ Export CSV</button></div>
   </section>
   <section className="breakout-chart">
    <div className="research-chart-header"><div><h2>{stockName(symbol)||'Select a stock'} <span>{number(active?.price)?'₹'+fmt(active.price):''}</span> <small className={active?.changePct>=0?'up':'down'}>{pct(active?.changePct)}</small></h2><small>{active?.fresh?'Provisional FYERS quote · '+time(active.quoteAt)+' IST':active?'Unverified or stale quote':'Java V9 live scanner'}</small></div><div className="research-periods">{[10,20,40,60].map(n=><button key={n} aria-pressed={days===n} onClick={()=>D(n)}>{n}D</button>)}<button aria-label="Toggle chart size" onClick={()=>Expand(v=>!v)}>⛶</button></div></div>
    <div className="breakout-plan"><span>{period}D high <b>{fmt(active?.level)}</b></span><span>Entry <b>{fmt(plan?.entry)}</b></span><span>SL <b>{fmt(plan?.stop)}</b></span><span>Target <b>{fmt(plan?.target)}</b></span></div>
    <ResearchChart bars={bars} days={days} symbol={symbol} zones={record?.zones} plan={plan} breakout={number(active?.level)?{label:period+'D high',value:active.level}:null} provisional={active?.fresh&&bars.at(-1)?.date===active.session}/>
    <div className="breakout-stats">{[[period+'D high',fmt(active?.level)],['Clearance',pct(active?.above)],['Rel vol',number(active?.relativeVolume)?fmt(active.relativeVolume,2)+'×':'—'],['Range',number(active?.rangePercent)?fmt(active.rangePercent,0)+'%':'—']].map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
    <div className="breakout-count"><small>Relative volume compares intraday volume with prior full-day average.</small><button className="outline" onClick={()=>onTab('Fundamentals')}>Fundamentals</button></div>
   </section>
  </div>
  <div className="breakout-footer">FYERS quote data is provisional. Only completed daily candles enter backtests. <span>Research only · No orders placed.</span></div>
 </section>
}
