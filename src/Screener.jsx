import React,{useEffect,useMemo,useState,useCallback} from 'react'
import {prices,storage,symbolsOf,local} from './market.js'
import {footprint,historicalFootprints} from './footprints.js'
import {closedDay,shift} from './research.js'
import ResearchChart from './ResearchChart.jsx'
import LiveScanButton from './LiveScanButton.jsx'
import {avg,browserPlan,decodeRunnerHistory,fmt,groupPlans,indicators,reportStatus,rules,stockName,symbolPattern,validateReport,validateLiveReport} from './screenerModel.js'

const EMPTY=[]
const stamp=t=>t&&Number.isFinite(Date.parse(t))?new Date(t).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST':'—'
const numeric=n=>n===null||n===undefined||n===''?NaN:Number(n)
const direction=n=>Number.isFinite(n)?n>=0?'up':'down':''
const money=n=>Number.isFinite(n)?'₹'+fmt(n):'—'
const percent=n=>Number.isFinite(n)?(n>0?'+':'')+fmt(n)+'%':'—'
const compact=n=>Number.isFinite(n)?Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1}).format(n):'—'
const chartSourceName=s=>s?.source==='pc'?'PC daily cache':s?.source==='fyers'?'FYERS daily cache':'Browser daily cache'
const planKey=p=>p.strategy+'|'+p.entry+'|'+p.stop+'|'+p.target

function Spark({bars}){
  if(bars.length<2)return <span className="muted">—</span>
  const a=bars.slice(-20).map(v=>v.c),lo=Math.min(...a),hi=Math.max(...a)
  return <svg className="research-spark" width="56" height="22" viewBox="0 0 56 22" role="img" aria-label="Recent daily close trend">
    <polyline fill="none" stroke={a.at(-1)>=a[0]?'#087f73':'#c75162'} strokeWidth="1.5" points={a.map((v,i)=>i*56/(a.length-1)+','+(20-(v-lo)/(hi-lo||1)*18)).join(' ')}/>
  </svg>
}
function Stat({label,value,kind}){
  return <div className={kind?'research-stat '+kind:'research-stat'}><small>{label}</small><strong>{value}</strong></div>
}
function SetupChecklist({last,fp,study,active}){
  return <section className="research-checklist">
    <div className="research-section-title"><h3>Technical checklist {active?'· '+stockName(active):''}</h3><small>{last?last.date:'Completed daily candles'}</small></div>
    {last?<ul className="research-rules">
      {rules(last).map(([label,pass,value])=><li key={label}><span className={pass?'rule-result pass':'rule-result'}>{pass?'✓':'–'}</span><span>{label}</span><b>{value}</b></li>)}
    </ul>:<p className="muted">Load daily candles to calculate technical conditions.</p>}
    <details className="research-details">
      <summary>Technical footprint research {fp?' · '+fp.score+'/100':''}</summary>
      {fp?<><p>{fp.stage==='watch'?'Watch':fp.stage==='confirmed'?'Confirmed breakout':'Pre-breakout'} · {fp.date} · 55-day resistance {money(fp.resistance)}</p><ul className="research-rules">{Object.entries(fp.flags).map(([k,v])=><li key={k}><span className={v?'rule-result pass':'rule-result'}>{v?'✓':'–'}</span><span>{k.replace(/([A-Z])/g,' $1')}</span></li>)}</ul></>:<p>Need at least 201 valid completed daily candles.</p>}
      <p>Historical study: {study.total} non-overlapping samples; {study.winners} reached at least 10% from the next open to the close after 20 sessions. {study.total?'Observed hit rate '+fmt(100*study.winners/study.total)+'%.':'Insufficient samples.'}</p>
      <small>OHLCV-only study, not a predicted probability or a trading backtest. Corporate actions are unverified.</small>
    </details>
  </section>
}

export default function Screener({db,uid,quotes=[],watch=[],connected,onTab,runner}){
  const quoteRows=Array.isArray(quotes)?quotes:EMPTY,watchRows=Array.isArray(watch)?watch:EMPTY
  const [snapshot,setSnapshot]=useState(null),[runnerConnection,RC]=useState('checking'),[pollKey,poll]=useState(0)
  const [pcSeries,setPC]=useState({}),[browserSeries,setBrowser]=useState({})
  const [liveReport,setLiveReport]=useState(null),[liveReachable,LR]=useState(false)
  const [selected,setSelected]=useState(''),[selectedPlan,setSelectedPlan]=useState('')
  const [search,Q]=useState(''),[filter,F]=useState('all'),[strategy,G]=useState('all'),[sort,U]=useState('setups')
  const [days,D]=useState(60),[sourceMode,M]=useState('auto'),[historyStatus,HS]=useState({symbol:'',state:''})
  const [busy,B]=useState(''),[error,E]=useState(''),[custom,C]=useState(''),[now,N]=useState(Date.now())
  const report=snapshot?.report
  const source=snapshot?.source
  const plans=useMemo(()=>groupPlans(report?.plans||EMPTY),[report])
  const strategies=useMemo(()=>[...new Set((report?.plans||EMPTY).map(p=>p.strategy))].sort(),[report])
  const strategyFilter=strategies.includes(strategy)?strategy:'all'
  const historyFor=s=>sourceMode==='pc'?pcSeries[s]:sourceMode==='browser'?browserSeries[s]:pcSeries[s]||browserSeries[s]
  const baseSymbols=useMemo(()=>[...new Set([...watchRows,...quoteRows].map(v=>v.symbol).filter(s=>symbolPattern.test(s)))],[watchRows,quoteRows])
  const rows=useMemo(()=>{
    const quotesMap=new Map(quoteRows.map(q=>[q.symbol,q]))
    const names=[...new Set([...baseSymbols,...plans.keys(),...Object.keys(pcSeries),...Object.keys(browserSeries)])]
    return names.map(s=>{
      const record=sourceMode==='pc'?pcSeries[s]:sourceMode==='browser'?browserSeries[s]:pcSeries[s]||browserSeries[s]
      const b=record?.bars||EMPTY,v=b.at(-1),q=quotesMap.get(s),score=v?rules(v).filter(r=>r[1]).length:null
      const candidates=plans.get(s)||EMPTY
      const visiblePlans=strategyFilter==='all'?candidates:candidates.filter(p=>p.strategy===strategyFilter)
      const price=Number.isFinite(v?.c)?v.c:numeric(q?.ltp)
      const change=b.length>1?(v.c/b.at(-2).c-1)*100:numeric(q?.change_pct)
      return {s,b,v,record,score,fp:footprint(b),price,change,quote:q,
        candidates:visiblePlans,plan:visiblePlans[0],totalPlans:candidates.length,
        rv:Number.isFinite(visiblePlans[0]?.relativeVolume)?visiblePlans[0].relativeVolume:v?.rel}
    }).filter(r=>stockName(r.s).toLowerCase().includes(search.toLowerCase().trim())&&
      (strategyFilter==='all'||r.candidates.length>0)&&
      (filter==='all'||(filter==='setups'?r.candidates.length>0:filter==='strong'?r.score>=4:r.fp?.stage===filter)))
      .sort((a,b)=>{
        const n=sort==='name'?a.s.localeCompare(b.s):
          sort==='change'?(Number.isFinite(b.change)?b.change:-Infinity)-(Number.isFinite(a.change)?a.change:-Infinity):
          sort==='rr'?(b.plan?.rewardRisk??-1)-(a.plan?.rewardRisk??-1):
          sort==='score'?(b.fp?.score??-1)-(a.fp?.score??-1):
          sort==='volume'?(Number.isFinite(b.rv)?b.rv:-1)-(Number.isFinite(a.rv)?a.rv:-1):
          Number(Boolean(b.plan))-Number(Boolean(a.plan))||(Number.isFinite(b.rv)?b.rv:-1)-(Number.isFinite(a.rv)?a.rv:-1)||(b.score??-1)-(a.score??-1)
        return n||a.s.localeCompare(b.s)
      })
  },[baseSymbols,quoteRows,plans,pcSeries,browserSeries,search,filter,strategyFilter,sort,sourceMode])
  const active=rows.some(r=>r.s===selected)?selected:rows[0]?.s||''
  const row=rows.find(r=>r.s===active)
  const record=active?historyFor(active):null,bars=record?.bars||EMPTY,last=bars.at(-1)
  const candidates=row?.candidates||EMPTY
  const runnerPlan=candidates.find(p=>planKey(p)===selectedPlan)||candidates[0]
  const fallback=useMemo(()=>browserPlan(bars),[bars])
  const plan=runnerPlan||fallback
  const fp=row?.fp,study=useMemo(()=>historicalFootprints(bars),[bars])
  const runState=reportStatus(report,source,runnerConnection,now)
  const refreshLive=useCallback(()=>{RC('checking');poll(k=>k+1)},[])
  const candleAge=last?Math.max(0,(Date.parse(closedDay())-Date.parse(last.date))/86400000):null
  const historyOlder=candleAge>5
  const planDateMismatch=!!(runnerPlan?.date&&last&&runnerPlan.date!==last.date)
  useEffect(()=>{const id=setInterval(()=>N(Date.now()),30000);return()=>clearInterval(id)},[])
  useEffect(()=>{
    let alive=true,pending=false
    async function read(){
      if(pending)return
      pending=true
      if(!uid||!localStorage.getItem('runner:'+uid)){
        if(alive){RC('unpaired');LR(false)}
        pending=false;return
      }
      local(uid,'live-report').then(response=>{
        const next=validateLiveReport(response)
        if(alive){setLiveReport(next);LR(true)}
      }).catch(()=>{if(alive)LR(false)})
      try{
        const next=validateReport(await local(uid,'scan-report'))
        if(alive){
          RC('ready')
          setSnapshot(old=>old?.source==='import'?old:{report:next,source:'runner'})
        }
      }catch{
        if(alive)RC('unavailable')
      }finally{pending=false}
    }
    read();const timer=setInterval(read,60000)
    return()=>{alive=false;clearInterval(timer)}
  },[uid,pollKey])
  useEffect(()=>{
    if(!active||!uid)return
    let alive=true
    storage(uid,'daily:'+active).then(v=>{
      if(alive&&v?.bars?.length)setBrowser(s=>s[active]?.source==='fyers'?s:{...s,[active]:{bars:indicators(v.bars.filter(b=>b.date<=closedDay())),source:'browser'}})
    }).catch(()=>{})
    return()=>{alive=false}
  },[uid,active])
  // Fetch just the selected stock. No full-universe history transfer or broker calls.
  useEffect(()=>{
    if(!uid||!active||sourceMode==='browser'||!localStorage.getItem('runner:'+uid))return
    let alive=true
    HS({symbol:active,state:'loading'})
    const to=closedDay(),from=shift(to,-1100)
    local(uid,'history-symbol',{symbol:active,from,to}).then(payload=>{
      const b=decodeRunnerHistory(payload,active,from,to)
      if(alive){
        if(b.length)setPC(s=>({...s,[active]:{bars:b,source:'pc',zones:payload.zones,technical:payload.technical}}))
        HS({symbol:active,state:b.length?'ready':'empty'})
      }
    }).catch(()=>{if(alive)HS({symbol:active,state:'unavailable'})})
    return()=>{alive=false}
  },[uid,active,sourceMode,report?.generatedAt,pollKey])
  async function load(all){
    B('Loading FYERS daily candles…');E('')
    try{
      const list=custom.trim()?symbolsOf(custom):all?(baseSymbols.length?baseSymbols:active?[active]:[]):active?[active]:[]
      if(!list.length)throw Error('Enter an NSE symbol first.')
      if(list.length>100)throw Error('Load up to 100 symbols per FYERS research request.')
      const end=closedDay()
      const result=await prices(db,uid,list,shift(end,-1100),end,B,new AbortController().signal)
      setBrowser(s=>({...s,...Object.fromEntries(Object.entries(result.series).map(([k,v])=>[k,{bars:indicators(v),source:'fyers'}]))}))
      if(custom.trim()){Q('');F('all');G('all');setSelected(list[0]);setSelectedPlan('')}
      M('browser')
      if(result.skipped.length)E('No candles: '+result.skipped.map(stockName).join(', '))
    }catch(e){E(e.message)}finally{B('')}
  }
  async function importRunner(file){
    if(!file)return
    try{
      if(file.size>10000000)throw Error('Scan report too large.')
      const next=validateReport(JSON.parse(await file.text()))
      setSnapshot({report:next,source:'import'});E('');G('all');F('all');setSelectedPlan('')
    }catch(e){E(e.message)}
  }
  function choose(r){setSelected(r.s);setSelectedPlan('')}
  function csv(){
    const escaped=v=>'"'+(typeof v==='string'&&/^[=+@\-\t\r]/.test(v)?"'"+v:String(v??'')).replaceAll('"','""')+'"'
    const columns=['Symbol','Close or cached quote','Change %','RSI','Relative volume','Rule score','Footprint score','Strategy','Entry','Stop','Target','Reward/risk','Data date','Source']
    const lines=rows.flatMap(r=>(r.candidates.length?r.candidates:[null]).map(p=>[r.s,Number.isFinite(r.price)?r.price:'',Number.isFinite(r.change)?r.change:'',Number.isFinite(r.v?.rsi)?r.v.rsi:'',Number.isFinite(r.rv)?r.rv:'',r.score,r.fp?.score,p?.strategy,p?.entry,p?.stop,p?.target,p?.rewardRisk,r.v?.date||r.quote?.updated_at,r.record?chartSourceName(r.record):'Cached quote'].map(escaped).join(',')))
    const url=URL.createObjectURL(new Blob([[columns.join(','),...lines].join('\n')],{type:'text/csv'}))
    const a=document.createElement('a');a.href=url;a.download='swinglens-screener.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="screener research-terminal" data-working={busy||undefined}>
    <div className="research-topline">
      <div className="research-summary">
        <span className={'research-state '+runState.tone}><i/>{runState.label}</span>
        {report&&<><span><b>{report.symbolsWithHistory.toLocaleString('en-IN')}</b> / {report.symbols.toLocaleString('en-IN')} stocks with history</span><span><b>{report.plans.length.toLocaleString('en-IN')}</b> setups</span><small>Scan {stamp(report.generatedAt)}</small></>}
        {!report&&<small>{connected?'Select a stock or enter symbols to load daily data.':'Pair a runner or connect FYERS to load history.'}</small>}
      </div>
      <div className="research-actions">
        <LiveScanButton uid={uid} runner={runner} onRefresh={refreshLive} report={liveReport}/>
        <button type="button" className="outline" onClick={()=>{setSnapshot(old=>old?.source==='import'?null:old);RC('checking');poll(k=>k+1)}}>Refresh PC scan</button>
        <label className="research-import">Import scan<input type="file" accept=".json,application/json" onChange={e=>{importRunner(e.target.files?.[0]);e.target.value=''}}/></label>
        <button type="button" className="outline" onClick={()=>onTab('Strategies')}>Strategy guide</button>
      </div>
    </div>
    {error&&<p className="research-alert" role="alert">{error}</p>}
    {liveReport&&<section className="research-live" aria-label="Provisional live scanner">
      <div className="research-live-top">
        <h3>Provisional live scanner</h3>
        <span className={'research-state '+(!liveReachable||now-Date.parse(liveReport.generatedAt)>420000?'warning':liveReport.timestampVerified?'success':'muted')}><i/>{!liveReachable||now-Date.parse(liveReport.generatedAt)>420000?'Stale snapshot':liveReport.timestampVerified?liveReport.verifiedCount+' quote timestamps verified':'Exchange timestamp unverified'}</span>
        <small>{liveReport.complete===false?liveReport.processed+' / '+liveReport.symbols+' processed · ':''}{liveReport.quotes.length} quotes · {liveReport.plans.length} provisional setups · Received {stamp(liveReport.generatedAt)}</small>
      </div>
      <div className="research-live-scroll">
        {liveReport.plans.length?liveReport.plans.slice(0,8).map((p,i)=>{
          const q=liveReport.quotes.find(item=>item.symbol===p.symbol)
          return <div className="research-live-card" key={p.symbol+'|'+p.strategy+'|'+i}><strong>{stockName(p.symbol)}</strong><small>{p.strategy}</small><span>Quote <b>{money(q?.price)}</b> · Trigger <b>{money(p.entry)}</b></span><small>{q?.quoteAt&&liveReport.timestampVerified?'Exchange '+stamp(q.quoteAt):q?.receivedAt?'Received '+stamp(q.receivedAt):'Quote time unavailable'}</small></div>
        }):<small>No provisional setups in this snapshot.</small>}
      </div>
      <small>Intraday research only; the stock chart and trade plan below still use completed daily candles.</small>
    </section>}
    <div className="research-workspace">
      <div className="research-list">
        <div className="research-section-title"><h3>Stock screener</h3><small>{rows.length.toLocaleString('en-IN')} results</small></div>
        <div className="research-filters">
          <label className="search-field"><span>Search stocks</span><input aria-label="Search stocks" value={search} onChange={e=>Q(e.target.value)} placeholder="e.g. RELIANCE"/></label>
          <label><span>Setup</span><select aria-label="Setup" value={filter} onChange={e=>F(e.target.value)}><option value="all">All setups</option><option value="setups">Runner setups</option><option value="strong">4+ rules</option><option value="pre-breakout">Pre-breakout</option><option value="confirmed">Confirmed breakout</option><option value="watch">Technical watch</option></select></label>
          <label><span>Strategy</span><select aria-label="Strategy" value={strategyFilter} onChange={e=>G(e.target.value)}><option value="all">All strategies</option>{strategies.map(s=><option key={s}>{s}</option>)}</select></label>
          <label><span>Sort</span><select aria-label="Sort" value={sort} onChange={e=>U(e.target.value)}><option value="setups">Setups &amp; volume</option><option value="rr">Reward / risk</option><option value="volume">Relative volume</option><option value="score">Footprint score</option><option value="change">Daily change</option><option value="name">Stock name</option></select></label>
        </div>
        <div className="research-scroll">
          <table className="research-table">
            <thead><tr>{['Stock / setup','Close ₹','Change','20D trend','Rel vol','R:R','Rules'].map(h=><th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.length?rows.map(r=><tr key={r.s} className={r.s===active?'selected':''} onClick={()=>choose(r)}>
              <td><button type="button" className="research-stock-button" aria-current={r.s===active?'true':undefined} onClick={e=>{e.stopPropagation();choose(r)}}>
                <strong>{watchRows.some(w=>w.symbol===r.s)&&<span className="star">★ </span>}{stockName(r.s)}</strong>
                <small>{r.plan?r.plan.strategy+(r.candidates.length>1?' +'+(r.candidates.length-1):''):r.fp?.stage==='confirmed'?'Confirmed breakout':r.fp?.stage==='pre-breakout'?'Pre-breakout':r.v?r.record.source==='pc'?'PC history':'Daily history':'Cached quote'}</small>
              </button></td>
              <td>{fmt(r.price)}</td><td className={direction(r.change)}>{percent(r.change)}</td><td><Spark bars={r.b}/></td>
              <td>{fmt(r.rv,1)}{Number.isFinite(r.rv)?'×':''}</td><td>{r.plan?'1:'+fmt(r.plan.rewardRisk,1):'—'}</td><td>{r.score===null?'—':r.score+'/5'}</td>
            </tr>):<tr><td colSpan="7" className="research-no-rows">No matching stocks. Change the filters or load data below.</td></tr>}</tbody>
          </table>
        </div>
        <div className="research-list-footer"><small>Completed candles or latest cached quote · not live execution prices</small><button type="button" className="outline" disabled={!rows.length} onClick={csv}>Export CSV ↓</button></div>
        <div className="research-load">
          <div><strong>Load FYERS candles</strong><small>{busy||'FYERS history for selected or entered stocks'}</small></div>
          <input aria-label="Optional NSE symbols" placeholder="e.g. RELIANCE, CDSL" value={custom} onChange={e=>C(e.target.value)} disabled={!!busy}/>
          <button type="button" className="outline" disabled={!!busy||!connected||(!active&&!custom.trim())} onClick={()=>load(false)}>Selected</button>
          <button type="button" className="primary" disabled={!!busy||!connected||(!baseSymbols.length&&!active&&!custom.trim())} onClick={()=>load(true)}>Load data</button>
        </div>
        <SetupChecklist {...{last,fp,study,active}}/>
      </div>
      <div className="research-detail">
        <div className="research-chart-header">
          <div>
            <small>{active?active:'Daily research'}</small>
            <h2>{stockName(active)||'Select a stock'} <span>{money(row?.price)}</span></h2>
            {Number.isFinite(row?.change)&&<span className={direction(row.change)+' research-change'}>{percent(row.change)} · daily</span>}
          </div>
          <div className="research-chart-options">
            <label><span>Chart source</span><select aria-label="Chart source" value={sourceMode} onChange={e=>M(e.target.value)}><option value="auto">Auto (PC preferred)</option><option value="pc">PC cache</option><option value="browser">FYERS / browser</option></select></label>
            <div className="research-periods" aria-label="Chart period">{[20,40,60,120].map(d=><button key={d} type="button" aria-pressed={days===d} onClick={()=>D(d)}>{d}D</button>)}</div>
          </div>
        </div>
        <div className="research-chart-source">
          <span className={'research-state '+(historyOlder?'warning':record?'success':'muted')}><i/>{record?chartSourceName(record):'No candle history'}</span>
          {last&&<span>Last session <b>{last.date}</b>{historyOlder?' · history may be stale':''}</span>}
          {historyStatus.symbol===active&&sourceMode!=='browser'&&historyStatus.state==='loading'&&<span>Reading PC candles…</span>}
          {historyStatus.symbol===active&&sourceMode!=='browser'&&['unavailable','empty'].includes(historyStatus.state)&&<span>PC history {historyStatus.state==='empty'?'not found':'unavailable'}</span>}
          <button type="button" className="outline" onClick={()=>onTab('Fundamentals')}>Fundamentals</button>
        </div>
        <div className="research-plan">
          <div className="research-section-title">
            <h3>Trade plan</h3>
            {candidates.length>1?<label><span className="sr-only">Select trade strategy</span><select value={runnerPlan?planKey(runnerPlan):''} onChange={e=>setSelectedPlan(e.target.value)}>{candidates.map((p,i)=><option key={planKey(p)+'|'+i} value={planKey(p)}>{p.strategy}</option>)}</select></label>:<small>{plan?.strategy||'No qualifying setup'}</small>}
          </div>
          <div className="research-stats plan-stats">
            <Stat label="Entry" value={money(plan?.entry)} kind="entry"/>
            <Stat label="Stop loss" value={money(plan?.stop)} kind="stop"/>
            <Stat label="Target" value={money(plan?.target)} kind="target"/>
            <Stat label="Risk : reward" value={plan?'1 : '+fmt(plan.rewardRisk,2):'—'}/>
          </div>
          {plan&&<small className={runnerPlan&&(runState.tone==='warning'||planDateMismatch)?'plan-caption warning':'plan-caption'}>{runnerPlan?(source==='import'?'Imported runner plan':runState.label)+(runnerPlan.date?' · signal '+runnerPlan.date:''):(plan.date+' · Chart checklist')}{planDateMismatch?' · Chart date differs from signal.':''} · Research levels only; confirm current conditions.</small>}
        </div>
        <ResearchChart {...{bars,days,plan}} symbol={active} zones={record?.zones}/>
        {record?.technical?.status&&<small className="research-footnote">Long-term price research: {record.technical.status}{record.technical.qualifiesPriceScreen?' · price screen qualifies':''}{Number.isFinite(record.technical.yearReturn)?' · 1Y return '+percent(record.technical.yearReturn*100):''}</small>}
        <div className="research-stats volume-stats">
          <Stat label="Daily volume" value={compact(last?.v??runnerPlan?.volume)}/>
          <Stat label="Prior 20D avg" value={compact(bars.length>=21?avg(bars.slice(-21,-1).map(v=>v.v)):runnerPlan?.averageVolume20)}/>
          <Stat label="Relative volume" value={Number.isFinite(last?.rel??runnerPlan?.relativeVolume)?fmt(last?.rel??runnerPlan?.relativeVolume,2)+'×':'—'}/>
          <Stat label="RSI (14)" value={fmt(last?.rsi,1)}/>
        </div>
        <div className="research-stats session-stats">
          {[5,20].map(n=><Stat key={n} label={n+'D return'} value={bars.length>n?percent((last.c/bars.at(-n-1).c-1)*100):'—'}/>)}
          <Stat label="Prior 20D high" value={money(last?.high)}/>
          <Stat label="20D low" value={bars.length>=20?money(Math.min(...bars.slice(-20).map(v=>v.l))):'—'}/>
        </div>
        <small className="research-footnote">Chart and indicator calculations use completed daily candles. Cached or imported setups are not live trade recommendations.</small>
      </div>
    </div>
  </section>
}
