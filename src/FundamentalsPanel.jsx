import React,{useEffect,useMemo,useState} from 'react'
import {storage} from './market.js'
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
export default function FundamentalsPanel({uid}){
 const [data,D]=useState([]),[asOf,A]=useState(closedDay()),[selected,S]=useState(''),[error,E]=useState('')
 useEffect(()=>{let live=true;storage(uid,'fundamentals:v9').then(x=>{if(live&&Array.isArray(x))D(x)}).catch(e=>E(e.message));return()=>{live=false}},[uid])
 const names=useMemo(()=>[...new Set(data.map(r=>r.symbol))].sort(),[data])
 const active=names.includes(selected)?selected:names[0]
 const profile=useMemo(()=>summarize(data.filter(r=>r.symbol===active),asOf),[data,active,asOf])
 async function upload(file){
  if(!file)return
  E('')
  try{if(file.size>2*1024*1024)throw Error('File exceeds 2 MB.')
   const next=normalize(JSON.parse(await file.text()));await storage(uid,'fundamentals:v9',next);D(next)
  }catch(e){E(e.message)}
 }
 return <div className="box">
  <h2>Quarterly results and fundamental scoring</h2>
  <p>Import verified, point-in-time filings. No automatic company filing feed is connected. Imported data is saved in this browser; missing fields are not estimated.</p>
  <div className="formgrid"><label>Filing records (JSON)<input type="file" accept=".json,application/json" onChange={e=>upload(e.target.files?.[0])}/></label><label>As-of date<input required type="date" value={asOf} max={closedDay()} onChange={e=>A(e.target.value)}/></label><label>Company<select value={active||''} onChange={e=>S(e.target.value)}><option value="">No selected company</option>{names.map(s=><option key={s}>{s}</option>)}</select></label></div>
  {error&&<p role="alert">{error}</p>}
  {profile?<><p>{profile.latest.periodEnd} · published {profile.latest.publishedAt} · {profile.latest.currency} {profile.latest.units}</p><div className="facts">
   { [['Revenue',fmt(profile.latest.revenue)],['Net profit',fmt(profile.latest.netProfit)],['Comparable revenue YoY',percent(profile.prior?profile.derived.salesGrowth:null)],['Comparable profit YoY',percent(profile.prior?profile.derived.profitGrowth:null)],['Fundamental score',profile.score.score===null?'Insufficient coverage':profile.score.score+'/100'],['Data coverage',profile.score.coverage+'%']].map(([label,value])=><div className="pair" key={label}><small>{label}</small><strong>{value}</strong></div>)}
  </div><p>Source: {profile.latest.source}</p>{profile.prior&&<p>Prior comparable quarter: {profile.prior.periodEnd} · {profile.prior.source}</p>}
  <table><thead><tr><th>Criterion</th><th>Recorded value</th><th>Check</th></tr></thead><tbody>{profile.score.checks.map(c=><tr key={c.key}><td>{c.key.replace(/([A-Z])/g,' $1')}</td><td>{fmt(profile.derived[c.key])}</td><td>{!c.available?'Missing':c.pass?'Pass':'Not met'}</td></tr>)}</tbody></table></>:<p>No published filings for the selected date. Fundamental score unavailable.</p>}
  <details><summary>Import format</summary><p>Use an array of filing objects with symbol, periodEnd, publishedAt, source, currency and units; optional numeric revenue, netProfit, salesGrowth, profitGrowth, earningsAcceleration, roce, debtEquity, cashFlowToProfit, marginChange, promoterHoldingChange and institutionalHoldingChange. Growth, ROCE and margin change use percentages; ratios use decimal values. Include comparable prior-year quarter for derived YoY.</p></details>
 </div>
}
