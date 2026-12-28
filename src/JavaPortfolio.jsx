import React,{useEffect,useState} from 'react'
import {local,symbolsOf} from './market.js'
import {closedDay,shift} from './research.js'

const names=['Momentum breakout','EMA pullback','VCP contraction','Liquidity sweep (ICT/SMC)','Relative strength breakout']
const amount=n=>Number.isFinite(n)?'₹'+n.toLocaleString('en-IN',{maximumFractionDigits:0}):'—'
const pct=n=>Number.isFinite(n)?(100*n).toFixed(2)+'%':'—'
const waiting=s=>s==='loading'||s==='calculating'
export default function JavaPortfolio({uid,runner}){
 const [from,F]=useState(shift(closedDay(),-730)),[to,T]=useState(shift(closedDay(),-1))
 const [capital,C]=useState(100000),[risk,R]=useState(1),[positions,P]=useState(5),[fee,E]=useState(20),[slip,L]=useState(5)
 const [mode,M]=useState('portfolio'),[trainEnd,H]=useState(shift(closedDay(),-365)),[universe,U]=useState('RELIANCE, CDSL, BEL')
 const availableNames=runner?.pc?.qualityStrategy===1?[...names,'Quality trend breakout (experimental)']:names
 const [strategies,S]=useState(names),[job,J]=useState(null),[error,X]=useState(''),[page,G]=useState(null),[busy,B]=useState(false)
 useEffect(()=>{
  let active=true,timer
  async function poll(){
   try{const next=await local(uid,'backtest-status');if(active)J(next)}
   catch(e){if(active)X(e.message)}
   finally{if(active)timer=setTimeout(poll,1500)}
  }
  poll();return()=>{active=false;clearTimeout(timer)}
 },[uid])
 useEffect(()=>{if(job?.state==='complete'&&job.result&&job.id!==page?.id)loadTrades(0)},[job?.state,job?.id])
 async function loadTrades(offset){
  try{const data=await local(uid,'backtest-trades',{id:job.id,offset});G({...data,id:job.id})}
  catch(e){X(e.message)}
 }
 async function run(e){
  e.preventDefault();X('');B(true);G(null)
  try{
   const next=await local(uid,'backtest-start',{from,to,strategies:strategies.filter(name=>availableNames.includes(name)),mode,...(mode==='validation'?{trainingEnd:trainEnd,symbols:symbolsOf(universe)}:{}),config:{initialCapital:+capital,riskFraction:+risk/100,maxPositions:+positions,feeBps:+fee,slippageBps:+slip}})
   J(next)
  }catch(e){X(e.message)}finally{B(false)}
 }
 const result=job?.result
 const running=waiting(job?.state)||busy
 const curve=result?.curve||[]
 const values=curve.map(v=>v.equity),lo=values.length?Math.min(...values):0,hi=values.length?Math.max(...values):1
 const points=curve.map((v,i)=>[(i/Math.max(1,curve.length-1))*760,138-(v.equity-lo)/Math.max(1,hi-lo)*125].join(',')).join(' ')
 return <section className="panel desk" data-working={running||undefined}>
  <div className="spread wrap"><h2>Java portfolio research</h2><small>PAIRED PC · COMPLETED CANDLES · ALL STRATEGIES</small></div>
  <p>Runs the shared-capital simulation directly on your Windows runner using the existing SQLite cache. No new FYERS requests. Historical results are not predicted returns.</p>
  <form onSubmit={run}>
   <fieldset disabled={running}>
    <div className="formgrid">
     <label>Java research mode<select value={mode} onChange={e=>M(e.target.value)}><option value="portfolio">All selected strategies portfolio</option><option value="validation">Optimize + chronological holdout</option></select></label>
     <label>Java start date<input required type="date" value={from} onChange={e=>F(e.target.value)}/></label>
     <label>Java end date<input required type="date" max={shift(closedDay(),-1)} value={to} onChange={e=>T(e.target.value)}/></label>
     <label>Java capital (₹)<input required type="number" min="1" value={capital} onChange={e=>C(e.target.value)}/></label>
     <label>Java risk per trade (%)<input required type="number" min=".01" max="10" step=".01" value={risk} onChange={e=>R(e.target.value)}/></label>
     <label>Java maximum positions<input required type="number" min="1" max="100" value={positions} onChange={e=>P(e.target.value)}/></label>
     <label>Fees per side (bps)<input required type="number" min="0" max="1000" value={fee} onChange={e=>E(e.target.value)}/></label>
     <label>Slippage per side (bps)<input required type="number" min="0" max="1000" value={slip} onChange={e=>L(e.target.value)}/></label>
    </div>
    {mode==='validation'&&<div className="formgrid"><label>Training end date<input type="date" required value={trainEnd} onChange={e=>H(e.target.value)}/></label><label>Validation stocks (1–30)<input required value={universe} onChange={e=>U(e.target.value)}/></label><p>Candidate holding periods: 10 and 20 sessions. Rank on training only (minimum 5 closed trades), test selected candidate once on later dates.</p></div>}
    <div className="bar wrap">{availableNames.map(name=><label key={name}><input type="checkbox" checked={strategies.includes(name)} onChange={e=>S(v=>e.target.checked?[...v,name]:v.filter(x=>x!==name))}/> {name}</label>)}</div>
    <button className="action" disabled={!strategies.length}>Run Java portfolio</button>
   </fieldset>
  </form>
  {running&&<p role="status">{job?.message||'Starting…'} {job?.total>0&&job?.state==='loading'?job.done+' / '+job.total:''} <button className="outline" onClick={async()=>{try{await local(uid,'backtest-cancel',{id:job.id})}catch(e){X(e.message)}}} disabled={!job?.id}>Cancel Java research</button></p>}
  {error&&<p role="alert">{error}</p>}
  {job?.state==='failed'&&<p role="alert">{job.message}</p>}
  {job?.validation&&<>
   <h3>Chronological holdout</h3><p>{job.validation.status} · selected {job.validation.selectedId||'none'} · train {job.validation.trainStart} to {job.validation.trainEnd} · test {job.validation.testStart} to {job.validation.testEnd}</p>
   <div className="stock-scroll"><table><thead><tr>{['Training candidate','Closed trades','Training return','Training drawdown','Qualified'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{job.validation.trainingScores?.map(x=><tr key={x.id}><td>{x.id}</td><td>{x.trainingTrades}</td><td>{pct(x.trainNetReturn)}</td><td>{pct(x.trainMaxDrawdown)}</td><td>{x.qualifies?'Yes':'No'}</td></tr>)}</tbody></table></div>
   {job.validation.outOfSample&&<div className="metrics">{[['Holdout net return',pct(job.validation.outOfSample.netReturn)],['Holdout drawdown',pct(job.validation.outOfSample.maxDrawdown)],['Holdout win rate',pct(job.validation.outOfSample.winRate)]].map(([n,v])=><article key={n}><small>{n}</small><h2>{v}</h2></article>)}</div>}
   <small>Single train/holdout evaluation; not a guarantee of robustness or future profitability. A non-positive holdout is not evidence of improvement.</small>
  </>}
  {result&&<>
   <div className="metrics">{[['Final equity',amount(result.finalEquity)],['Net return',pct(result.netReturn)],['CAGR',pct(result.cagr)],['Max drawdown',pct(result.maxDrawdown)],['Win rate',pct(result.winRate)],['Transaction costs',amount(result.totalCosts)]].map(([name,value])=><article key={name}><small>{name}</small><h2>{value}</h2></article>)}</div>
   {Number.isFinite(result.netReturn)&&result.netReturn<=0&&<p className="warn">This backtest produced non-positive net return. Compare alternative strategies in Optimize + chronological holdout mode; do not assume a different rule will be profitable.</p>}
   <p>{result.eligibleSymbols} eligible symbols · {result.tradeCount} closed trades · {result.skippedOrders} skipped orders · Nifty benchmark {result.benchmarkAvailable?'available':'unavailable'}. {result.openPositions?.length||0} positions open at end.</p>
   {curve.length>0&&<div className="chart"><svg viewBox="0 0 760 150" role="img" aria-label="Java historical portfolio equity curve"><path d="M0 140 H760" stroke="currentColor" opacity=".25"/><polyline points={points} fill="none" stroke="#0b9384" strokeWidth="2"/></svg><div className="spread"><small>{curve[0].date} · {amount(curve[0].equity)}</small><small>{curve.at(-1).date} · {amount(curve.at(-1).equity)}</small></div></div>}
   <div className="stock-scroll"><table><thead><tr>{['Strategy','Signals','Filled','Closed','Win rate','Net P&L'].map(n=><th key={n}>{n}</th>)}</tr></thead><tbody>{result.perStrategy?.map(s=><tr key={s.strategy}><td>{s.strategy}</td><td>{s.signals}</td><td>{s.filled}</td><td>{s.closed}</td><td>{pct(s.winRate)}</td><td>{amount(s.netPnl)}</td></tr>)}</tbody></table></div>
   <details><summary>Trade history · {result.tradeCount}</summary>{page?.id===job.id&&<><div className="stock-scroll"><table><thead><tr>{['Stock','Strategy','Entry date','Entry','SL','Target','Exit','Net P&L','Reason'].map(n=><th key={n}>{n}</th>)}</tr></thead><tbody>{page.trades.map((t,i)=><tr key={i}><td>{t.symbol}</td><td>{t.strategy}</td><td>{t.entryDate}</td><td>{amount(t.entry)}</td><td>{amount(t.stop)}</td><td>{amount(t.target)}</td><td>{amount(t.exit)}</td><td>{amount(t.netPnl)}</td><td>{t.reason}</td></tr>)}</tbody></table></div><div className="bar"><button disabled={!page.offset} onClick={()=>loadTrades(Math.max(0,page.offset-250))}>Previous</button><small>{Math.min(page.offset+250,page.total)} / {page.total}</small><button disabled={page.offset+250>=page.total} onClick={()=>loadTrades(page.offset+250)}>Next</button></div></>}</details>
   <p className="note">No leverage. Historical fills use daily OHLC, conservative gap/stop rules and configured costs. Corporate actions require verified adjustment inputs; unverified histories are not evidence of future performance.</p>
  </>}
 </section>
}
