import React,{useEffect,useMemo,useState} from 'react'
import {storage,local} from './market.js'
import {fundamentalScore} from './fundamentalScore.js'
import {closedDay} from './research.js'

const symbols=/^NSE:[A-Z0-9&._%-]{1,45}$/
const dateFormat=/^\d{4}-\d{2}-\d{2}$/
const fmt=n=>Number.isFinite(n)?n.toLocaleString('en-IN',{maximumFractionDigits:2}):'—'
const percent=n=>Number.isFinite(n)?fmt(n)+'%':'—'
const fields=['revenue','netProfit','salesGrowth','profitGrowth','earningsAcceleration','roce','debtEquity','cashFlowToProfit','marginChange','promoterHoldingChange','institutionalHoldingChange']
function normalize(records){
 if(!Array.isArray(records)||records.length>10000)throw Error('Import a JSON array of up to 10,000 filing records.')
 return records.map(r=>{
  if(!r||!symbols.test(r.symbol)||!dateFormat.test(r.periodEnd)||!dateFormat.test(r.publishedAt)||r.periodEnd>r.publishedAt||
     !Number.isFinite(Date.parse(r.periodEnd))||!Number.isFinite(Date.parse(r.publishedAt))||typeof r.source!=='string'||!r.source.trim()||r.source.length>1000||
     typeof r.currency!=='string'||!r.currency.trim()||typeof r.units!=='string'||!r.units.trim())throw Error('Every filing needs its symbol, reporting/publication dates, currency, units and source.')
  const out={symbol:r.symbol,periodEnd:r.periodEnd,publishedAt:r.publishedAt,source:r.source,currency:r.currency,units:r.units}
  for(const field of fields)if(r[field]!==null&&r[field]!==undefined){if(!Number.isFinite(r[field]))throw Error('Filing values must be numbers.');out[field]=r[field]}
  if(Number.isFinite(out.revenue)&&out.revenue<0)throw Error('Revenue must be nonnegative.')
  return out
 })
}
function summarize(records,asOf){
 const available=records.filter(r=>r.publishedAt<asOf).sort((a,b)=>b.periodEnd.localeCompare(a.periodEnd)||b.publishedAt.localeCompare(a.publishedAt))
 const latest=available[0];if(!latest)return null
 const wanted=new Date(latest.periodEnd+'T00:00:00Z');wanted.setUTCFullYear(wanted.getUTCFullYear()-1)
 const prior=available.filter(x=>x.currency===latest.currency&&x.units===latest.units&&Math.abs(Date.parse(x.periodEnd)-wanted.valueOf())<=15*86400000).sort((a,b)=>Math.abs(Date.parse(a.periodEnd)-wanted.valueOf())-Math.abs(Date.parse(b.periodEnd)-wanted.valueOf())||b.publishedAt.localeCompare(a.publishedAt))[0]
 const growth=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&b>0?100*(a/b-1):null
 const derived={...latest,salesGrowth:growth(latest.revenue,prior?.revenue)??latest.salesGrowth,profitGrowth:growth(latest.netProfit,prior?.netProfit)??latest.profitGrowth}
 return {latest,prior,derived,score:fundamentalScore([derived],asOf)}
}
const stamp=s=>s&&Number.isFinite(Date.parse(s))?new Date(s).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':'Not available'
export default function FundamentalsPanel({uid}){
 const [data,D]=useState([]),[asOf,A]=useState(closedDay()),[selected,S]=useState(''),[error,E]=useState('')
 const [status,Status]=useState(null),[source,Source]=useState('manual'),[remote,Remote]=useState(null),[loading,Loading]=useState(false),[notice,Notice]=useState(''),[refresh,Refresh]=useState(0)
 useEffect(()=>{let live=true;storage(uid,'fundamentals:v9').then(x=>{if(live&&Array.isArray(x))D(x)}).catch(e=>E(e.message));return()=>{live=false}},[uid])
 useEffect(()=>{
  let alive=true,timer
  async function read(){
   try{const next=await local(uid,'research-data-status');if(alive)Status(next)}catch{if(alive)Status(null)}
   finally{if(alive)timer=setTimeout(read,15000)}
  }
  read();return()=>{alive=false;clearTimeout(timer)}
 },[uid,refresh])
 const usingRunner=source==='runner'
 const names=useMemo(()=>usingRunner?(Array.isArray(status?.symbols)?status.symbols.filter(s=>symbols.test(s)):[]):[...new Set(data.map(r=>r.symbol))].sort(),[usingRunner,data,status?.symbols])
 const active=names.includes(selected)?selected:names[0]
 useEffect(()=>{
  Remote(null);Loading(false)
  if(!usingRunner||!active||!dateFormat.test(asOf)||!status?.configured)return
  let alive=true
  Loading(true)
  local(uid,'research-filings',{symbol:active,asOf}).then(payload=>{
   if(!alive)return
   if(payload?.symbol!==active||payload.asOf!==asOf)throw Error('Unexpected research snapshot.')
   const filings=normalize(payload.filings||[]).filter(r=>r.symbol===active&&r.publishedAt<asOf)
   const actions=Array.isArray(payload.corporateActions)?payload.corporateActions.filter(r=>r.symbol===active&&['SPLIT','BONUS'].includes(r.type)&&dateFormat.test(r.effectiveDate)&&dateFormat.test(r.publishedAt)&&r.publishedAt<asOf&&Number.isFinite(r.newSharesPerOldShare)&&r.newSharesPerOldShare>0&&typeof r.source==='string'):[]
   Remote({symbol:active,asOf,filings,actions,provider:payload.provider,retrievedAt:payload.retrievedAt})
  }).catch(e=>{if(alive)E(e.message)}).finally(()=>{if(alive)Loading(false)})
  return()=>{alive=false}
 },[uid,usingRunner,active,asOf,status?.configured,status?.retrievedAt,refresh])
 const rows=usingRunner?(remote?.symbol===active&&remote?.asOf===asOf?remote.filings:[]):data
 const profile=useMemo(()=>summarize(rows.filter(r=>r.symbol===active),asOf),[rows,active,asOf])
 async function upload(file){
  if(!file)return
  E('')
  try{if(file.size>2*1024*1024)throw Error('File exceeds 2 MB.')
   const next=normalize(JSON.parse(await file.text()));await storage(uid,'fundamentals:v9',next);D(next);Source('manual')
  }catch(e){E(e.message)}
 }
 async function sync(){
  E('');Notice('')
  try{
   const next=await local(uid,'research-data-sync');Status(next)
   Notice(next.loading?'Refresh queued on the paired PC.':'Refresh not queued; provider cooldown or configuration applies.')
   Refresh(n=>n+1)
  }catch(e){E(e.message)}
 }
 return <div className="box">
  <h2>Quarterly results and fundamental scoring</h2>
  <p>Choose the authorized research feed or verified manual filings. The runner never estimates unavailable values.</p>
  <div className="facts"><div className="pair"><small>Automatic source</small><strong>{status?.configured?status.provider:'Not configured'}</strong></div><div className="pair"><small>Runner feed status</small><strong>{status?.configured?(status.loading?'Syncing':status.stale?'Stale or unavailable':status.state):'Manual import available'}</strong></div><div className="pair"><small>Last accepted snapshot</small><strong>{stamp(status?.retrievedAt)}</strong></div><div className="pair"><small>Snapshot counts</small><strong>{status?.filingCount??0} filings · {status?.actionCount??0} actions</strong></div></div>
  {!status?.configured&&<p>On your Windows PC, open Start → <b>SwingLens V9 - Research feed</b> and configure your authorized normalized HTTPS source. A licensed provider or owner-managed adapter is required. No provider is connected by default.</p>}
  {status?.configured&&<div className="bar"><button className="outline" onClick={sync} disabled={status.loading}>Sync research feed</button><small>{status.state} · Next manual refresh {stamp(status.nextManualSync)}</small></div>}
  {notice&&<p role="status">{notice}</p>}
  <div className="formgrid"><label>Research data source<select aria-label="Research data source" value={source} onChange={e=>{Source(e.target.value);S('');E('')}}><option value="manual">Manual browser filings</option><option value="runner" disabled={!status?.configured}>Authorized runner feed</option></select></label><label>Filing records (JSON)<input type="file" accept=".json,application/json" onChange={e=>upload(e.target.files?.[0])}/></label><label>As-of date<input required type="date" value={asOf} max={closedDay()} onChange={e=>A(e.target.value)}/></label><label>Company<select value={active||''} onChange={e=>S(e.target.value)}><option value="">No selected company</option>{names.map(s=><option key={s}>{s}</option>)}</select></label></div>
  {error&&<p role="alert">{error}</p>}
  {usingRunner&&<p>{loading?'Reading point-in-time filings…':remote?.provider?'Provider: '+remote.provider+' · retrieved '+stamp(remote.retrievedAt):'Waiting for a verified feed snapshot.'}{status?.stale?' · Snapshot may be stale.':''}</p>}
  {profile?<><p>{profile.latest.periodEnd} · published {profile.latest.publishedAt} · {profile.latest.currency} {profile.latest.units}</p><div className="facts">
   { [['Revenue',fmt(profile.latest.revenue)],['Net profit',fmt(profile.latest.netProfit)],['Comparable revenue YoY',percent(profile.prior?profile.derived.salesGrowth:null)],['Comparable profit YoY',percent(profile.prior?profile.derived.profitGrowth:null)],['Fundamental score',profile.score.score===null?'Insufficient coverage':profile.score.score+'/100'],['Data coverage',profile.score.coverage+'%']].map(([label,value])=><div className="pair" key={label}><small>{label}</small><strong>{value}</strong></div>)}
  </div><p>Source: {profile.latest.source}</p>{profile.prior&&<p>Prior comparable quarter: {profile.prior.periodEnd} · {profile.prior.source}</p>}
  <table><thead><tr><th>Criterion</th><th>Recorded value</th><th>Check</th></tr></thead><tbody>{profile.score.checks.map(c=><tr key={c.key}><td>{c.key.replace(/([A-Z])/g,' $1')}</td><td>{fmt(profile.derived[c.key])}</td><td>{!c.available?'Missing':c.pass?'Pass':'Not met'}</td></tr>)}</tbody></table></>:<p>No published filings for the selected date. Fundamental score unavailable.</p>}
  <h3>Published split / bonus actions</h3>
  {usingRunner&&remote?.actions?.length?<div className="scroll"><table><thead><tr><th>Action</th><th>Effective date</th><th>Publication date</th><th>New shares / old share</th><th>Source</th></tr></thead><tbody>{remote.actions.map(r=><tr key={r.type+r.effectiveDate}><td>{r.type}</td><td>{r.effectiveDate} {r.effectiveDate>asOf?'(announced)':''}</td><td>{r.publishedAt}</td><td>{fmt(r.newSharesPerOldShare)}×</td><td>{r.source}</td></tr>)}</tbody></table></div>:<p>No action records for the selected source and date.</p>}
  <p><b>Price adjustment safeguard:</b> FYERS historical candle adjustment basis is not verified. Split and bonus records are informational; no automatic price adjustment or change to backtest data is made.</p>
  <details><summary>Manual import format</summary><p>Use an array of filing objects with symbol, periodEnd, publishedAt, source, currency and units; optional numeric revenue, netProfit, salesGrowth, profitGrowth, earningsAcceleration, roce, debtEquity, cashFlowToProfit, marginChange, promoterHoldingChange and institutionalHoldingChange. Growth, ROCE and margin change use percentages; ratios use decimal values. Include comparable prior-year quarter for derived YoY.</p></details>
 </div>
}
