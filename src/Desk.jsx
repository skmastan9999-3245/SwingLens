import React,{useState,useEffect,useRef} from 'react'
import JavaPortfolio from './JavaPortfolio.jsx'
import GrowthScanner from './GrowthScanner.jsx'
import {broker,local,prices,storage,symbolsOf,shareFyersSession} from './market.js'
import {startStudy} from './simulation.worker.js'
import {config,defaults,closedDay,shift,preset,strategies} from './research.js'

const fmt=(n,d=2)=>n==null?'—':n.toLocaleString('en-IN',{maximumFractionDigits:d,minimumFractionDigits:d})
const cash=n=>n==null?'—':'₹'+fmt(n)
const pct=n=>n==null?'—':fmt(n*100)+'%'
const repo='https://github.com/skmastan9999-3245/SwingLens'
const callback='https://swinglens-two.vercel.app/api/fyers'
const fields=[
 ['lookback','Breakout days'],['volume','Volume multiple'],['stop','Stop · ATR'],['reward','Target · R'],
 ['hold','Max sessions'],['capital','Capital (₹)'],['risk','Risk per trade (%)'],['costs','Costs per side (bps)']
]
const title=s=>s.replace(/^NSE:/,'').replace(/-EQ$/,'')
const Pair=({name,value})=><div className="pair"><small>{name}</small><strong>{value??'—'}</strong></div>
export function useBroker(db,uid){
  const [state,set]=useState({label:'Checking'})
  const [retry,refresh]=useState(0)
  useEffect(()=>{
    if(!uid)return
    let active=true,timer
    set({label:'Checking'})
    async function check(){
      try{
        const data=await broker(db,'status')
        if(active)set({...data,label:data.connected?'Connected':data.expired?'Login expired':'Connect'})
      }catch(e){if(active)set({label:'Recheck',error:e.message})}
      if(active)timer=setTimeout(check,300000)
    }
    check()
    return ()=>{active=false;clearTimeout(timer)}
  },[uid,retry])
  return {...state,check:()=>refresh(x=>x+1)}
}


export function useFyersHandoff(db,uid,connection,runner){
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[revision,change]=useState(0)
  const inflight=useRef(false),attempted=useRef('')
  const pair=uid?localStorage.getItem('runner:'+uid):null
  const storageKey='fyersHandoff:'+uid
  const enabled=Boolean(uid&&pair&&localStorage.getItem(storageKey)===pair)
  const capable=runner.pc?.protocol===9&&runner.pc?.fyersHandoff===1
  const needs=['reauthorization required','credentials required'].includes(runner.pc?.broker)
  const loginId=connection.loginId||connection.verifiedAt||''
  async function sync(){
    if(!uid||!capable||!connection.connected||inflight.current)return
    inflight.current=true;setBusy(true);setMessage('Sending encrypted FYERS authorization to the paired PC…')
    attempted.current=uid+'|'+pair+'|'+loginId
    try{
      await shareFyersSession(db,uid)
      setMessage('Authorization saved securely on this PC. Waiting for runner verification.')
      runner.refresh()
    }catch(e){setMessage(e.message)}
    finally{inflight.current=false;setBusy(false)}
  }
  function enable(){
    if(!uid||!pair||!capable)return
    localStorage.setItem(storageKey,pair);change(k=>k+1)
    if(connection.connected)sync()
  }
  function disable(){
    if(uid)localStorage.removeItem(storageKey)
    change(k=>k+1);setMessage('Automatic shared login disabled. Previously saved PC authorization remains until expiry.')
  }
  useEffect(()=>{
    if(enabled&&capable&&connection.connected&&needs&&loginId&&!runner.pc?.paused&&attempted.current!==uid+'|'+pair+'|'+loginId)sync()
  },[enabled,capable,connection.connected,needs,loginId,uid,pair,runner.pc?.paused,revision])
  return {busy,message,enabled,capable,sync,enable,disable}
}
function SharedFyersLogin({state,runner,handoff}){
  const pc=runner.pc
  const java=pc?.protocol===9
  return <div className="stack shared-fyers">
    <h3>FYERS login for Java Runner</h3>
    <p>PC FYERS: <strong>{java?pc.broker:'Java V9 not connected'}</strong></p>
    {!java?<p>Pair Java V9 from the Windows Start menu to enable shared login.</p>:!handoff.capable?<p>Install the latest V9 candidate once to support encrypted shared login. Your cache and pairing are retained.</p>:<>
      <p>{handoff.enabled?'Shared login enabled. When you authorize FYERS here each trading day, the paired PC receives authorization automatically when needed.':'Enable once to share this browser’s market-data authorization securely with this paired PC. Future daily FYERS logins will sync automatically.'}</p>
      <div className="bar">{handoff.enabled?<><button className="primary" disabled={handoff.busy||!state.connected} onClick={handoff.sync}>{handoff.busy?'Syncing FYERS…':'Sync FYERS to PC now'}</button><button className="outline" disabled={handoff.busy} onClick={handoff.disable}>Disable shared login</button></>:<button className="primary" disabled={handoff.busy} onClick={handoff.enable}>Enable shared FYERS login</button>}</div>
      {handoff.message&&<p role="status">{handoff.message}</p>}
    </>}
  </div>
}
export function BrokerPanel({db,state,runner,handoff}){
  const [busy,wait]=useState(false)
  const [error,fail]=useState(new URLSearchParams(location.search).get('broker')==='failed'?'Authorization failed or timed out. Check your registered callback and try again.':'')
  async function connect(event){
    event.preventDefault()
    const form=event.currentTarget
    wait(true);fail('')
    try{
      const app=form.elements.app.value.trim()
      const raw=new TextEncoder().encode(app+':'+form.elements.secret.value.trim())
      form.elements.secret.value=''
      const bytes=await crypto.subtle.digest('SHA-256',raw)
      raw.fill(0)
      const hash=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
      const {url}=await broker(db,'connect',{app,hash})
      if(new URL(url).origin!=='https://api-t1.fyers.in')throw Error('Authorization unavailable.')
      location.assign(url)
    }catch(e){fail(e.message);wait(false)}
  }
  useEffect(()=>{
    const reset=()=>wait(false)
    window.addEventListener('pageshow',reset)
    return ()=>window.removeEventListener('pageshow',reset)
  },[])
  return <div className="two">
    <div className="box">
      <small>MARKET DATA · THIS BROWSER</small>
      <h2>FYERS {state.connected?'connected':'authorization'}</h2>
      {state.connected?<><p>Last verified {new Date(state.verifiedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST. Refreshing this page rechecks the session.</p>
        <button className="outline" onClick={async()=>{try{await broker(db,'disconnect');state.check()}catch(e){fail(e.message)}}}>Disconnect this browser</button></>:
        <form className="stack" onSubmit={connect}>
          <label>App ID<input required name="app" autoComplete="off" placeholder="Full ID for your web app, including its suffix"/></label>
          <label>App secret<input required name="secret" type="password" autoComplete="off" placeholder="Used for this authorization"/></label>
          <button disabled={busy} className="primary">{busy?'Opening FYERS…':'Connect FYERS ↗'}</button>
        </form>}
      <button onClick={state.check}>Check connection</button>
      {state.connected&&<p className="good">Ready to backtest. Select <b>Backtest → FYERS + browser cache</b>. The PC runner is optional for this data source.</p>}
      {(error||state.error)&&<p role="alert">{error||state.error}</p>}
      <SharedFyersLogin state={state} runner={runner} handoff={handoff}/>
    </div>
    <div className="box soft">
      <h3>Set up the web app once</h3>
      <p>Open the <a target="_blank" rel="noreferrer" href="https://fyers.in/web/api-dashboard/user-apps">FYERS API Dashboard ↗</a>. Choose <b>Create non-trading app</b> for SwingLens. Use this same market-data authorization for the paired Java Runner.</p>
      <p>Paste this exact Redirect URL into FYERS without an extra slash or query string.</p>
      <code>{callback}</code><button className="outline" onClick={e=>{const b=e.currentTarget;navigator.clipboard.writeText(callback).then(()=>b.textContent='Copied').catch(()=>b.textContent='Select the URL to copy')}}>Copy Redirect URL</button>
      <p>Use the ID and secret belonging to that same app. If FYERS shows <b>redirectUrl mismatch</b>, compare the saved URL and App ID, then start a new login here.</p>
      <p>Complete login and 2FA at FYERS. The app secret is hashed locally. SwingLens exchanges the authorization code on its server and keeps the broker session in a secure HTTP-only cookie. FYERS requires fresh authorization after 6:30 am IST each day.</p>
      <p>The paired Java Runner uses the encrypted authorization only for research data. No orders are placed. Manual Windows FYERS credentials remain available as a fallback.</p>
    </div>
  </div>
}
export function useRunnerStatus(uid){
  const [pc,set]=useState(),[retry,refresh]=useState(0),[issue,setIssue]=useState('')
  const paired=!!uid&&!!localStorage.getItem('runner:'+uid)
  useEffect(()=>{
    if(!paired){set(undefined);setIssue('');return}
    let live=true,timer
    async function read(){
      try{const result=await local(uid,'status');if(live){set(result);setIssue('')}}
      catch(e){if(live){set(null);setIssue(e.message)}}
      finally{if(live)timer=setTimeout(read,15000)}
    }
    read()
    return ()=>{live=false;clearTimeout(timer)}
  },[paired,uid,retry])
  return {pc,paired,issue,refresh:()=>refresh(x=>x+1)}
}
export function RunnerPanel({uid,engine,fresh,stamp,runner,connection,handoff}){
  const {pc,paired,issue,refresh}=runner
  const [msg,say]=useState('')
  const java=pc?.protocol===9
  const legacy=pc&&!java
  async function send(action){
    try{await local(uid,action);say('Request received on this PC.');refresh()}
    catch(e){say(e.message)}
  }
  function forget(){
    localStorage.removeItem('runner:'+uid);localStorage.removeItem('runnerProtocol:'+uid);localStorage.removeItem('fyersHandoff:'+uid)
    say('Browser pairing removed. Open SwingLens V9 - Pair dashboard from Windows Start.');refresh()
  }
  return <div className="two">
    <div className="box">
      <small>WINDOWS · {java?'PAIRED HERE · JAVA V9':legacy?'LEGACY V8 DETECTED':paired?'PAIRING SAVED · OFFLINE':'NOT PAIRED'}</small>
      <h2>Java V9 Runner</h2>
      <p className={java?'good':'offline'}>{java?'Connected to this PC':legacy?'V8 connected — Java V9 not connected':'Java V9 not connected'}</p>
      <div className="facts">
        <Pair name="Version" value={java?pc.version:null}/>
        <Pair name="Scanner" value={java?(pc.paused?'Paused':pc.scanner):'Not connected'}/>
        <Pair name="Last scan coverage" value={java?fmt(pc.covered,0)+' / '+fmt(pc.total,0):null}/>
        <Pair name="Cached symbols" value={java?pc.symbols:null}/>
        <Pair name="Candles" value={java?fmt(pc.candles,0):null}/>
        <Pair name="History retries" value={java?pc.retry:null}/>
        {java&&<><Pair name="PC FYERS" value={pc.broker}/><Pair name="Quote scan" value={pc.live}/><Pair name="Last broker verification" value={stamp(pc.lastVerified)}/><Pair name="Local bridge" value={'127.0.0.1:'+pc.bridgePort}/><Pair name="NSE universe" value={pc.universeSource}/></>}
      </div>
      {java?<><p>Last heartbeat · {stamp(pc.heartbeat)} IST</p><p>{pc.message}</p><p>{pc.worker}</p><div className="bar">
        <button className="outline" onClick={()=>send(pc.paused?'resume':'pause')}>{pc.paused?'Resume':'Pause'} scanner</button>
        <button className="outline" disabled={!pc.updatesEnabled} onClick={()=>send('check')}>Check for updates</button>
      </div></>:<>
        {(legacy||engine?.engine_version)&&<p>Legacy V8 version: {pc?.version||engine?.engine_version}. Its cloud heartbeat is historical and does not indicate a V9 connection.</p>}
        <p role="status">{issue||'Install Java V9, then use its Windows Start menu pairing shortcut.'}</p>
      </>}
      <div className="bar"><button className="outline" onClick={refresh}>Check V9 connection</button>{paired&&<button className="outline" onClick={forget}>Reset browser pairing</button>}</div>
      {msg&&<p role="status">{msg}</p>}
      <SharedFyersLogin state={connection} runner={runner} handoff={handoff}/>
    </div>
    <div className="box soft">
      <small>WINDOWS X64 · JAVA 21</small>
      <h3>{java?'V9 automatic worker updates':'Install and pair Java V9'}</h3>
      <p>{java?(pc.updatesEnabled?'V9 checks its signed private release channel at startup and every five minutes.':'This candidate has no production update trust key. Signed automatic updates are disabled until the trusted bootstrap is released.'):'The verified worker ZIP is only a JAR. Do not install SwingLensSetup.exe (V8). V9 needs SwingLensJavaSetup.exe, which includes Java, Windows startup, cache migration and pairing.'}</p>
      <div className="bar">
        <a className="action" href={repo+'/actions/workflows/java-runner.yml'} target="_blank" rel="noreferrer">Get V9 installer (test candidate) ↓</a>
        <a className="outline" href={repo+'/releases'} target="_blank" rel="noreferrer">Signed release channel ↗</a>
      </div>
      <details open={!java}>
        <summary>Pair this Windows PC</summary>
        <p>1. Sign in to GitHub, open the latest successful Java Runner V9 integration run, download the installer artifact and extract <b>SwingLensJavaSetup.exe</b>. CI candidates are unsigned; they are not a signed production release.</p>
        <p>2. Install once on your Windows PC. Existing V7/V8 cache is retained. Use Start → <b>SwingLens V9 - Pair dashboard</b> to start the worker and open this site; allow browser local network access if prompted.</p>
        <p>3. If the old V8 still appears, reset browser pairing above and open the V9 shortcut again. The V9 bridge uses 127.0.0.1:48639; older V9 builds may still use 48631.</p>
        <p>4. Enable shared FYERS login above to use the website’s daily authorization on this PC. The Windows FYERS credentials shortcut remains a manual fallback. Signed auto-updates also require a trusted release and read-only release access.</p>
        <a href={repo+'/blob/main/java-runner/README.md'} target="_blank" rel="noreferrer">Java V9 installation and recovery guide ↗</a>
      </details>
    </div>
  </div>
}

function Chart({curve,base}){
  const values=[base,...curve.map(r=>r.equity)]
  const max=Math.max(...values),min=Math.min(...values),span=max-min||1
  const y=n=>max===min?70:12+118*(max-n)/span
  const line=values.map((v,i)=>[i*760/(values.length-1),y(v)].join(',')).join(' ')
  return <div className="chart">
    <div className="spread"><b>Portfolio value</b><span>{cash(min)} – {cash(max)}</span></div>
    <svg viewBox="0 0 760 142" role="img" aria-label="Portfolio equity across the test period" preserveAspectRatio="none">
      {[12,51,90,130].map(v=><path key={v} d={'M0 '+v+'h760'} stroke="#e7edf2"/>)}
      <path d={'M0 '+y(base)+'h760'} stroke="#8d9bb0" strokeDasharray="5 4"/>
      <polyline fill="none" stroke={values.at(-1)>=base?'#007a63':'#ba3a30'} strokeWidth="2.5" points={line}/>
    </svg>
    <div className="spread"><span>{curve[0].date}</span><span>{curve.at(-1).date}</span></div>
  </div>
}
function Results({run,activate,selected}){
  const {output:o,settings:p}=run
  const [filter,F]=useState('')
  const trades=o.trades.filter(t=>t.symbol.includes(filter.toUpperCase()))
  return <>
    <div className="spread wrap"><h2>Backtest results</h2>
      <button className="action" disabled={!o.trades.length||selected} onClick={()=>activate(run)}>{selected?'Active on this browser':'Use tested strategy'}</button></div>
    <p><b>{strategies[p.strategy||'breakout'].name}</b> · {run.source} · {o.start} to {o.end} · {o.eligible} eligible of {run.total} requested · {p.lookback} days · {p.volume}× volume · {p.stop} ATR · {p.reward}R · {p.hold} sessions · {cash(p.capital)} · {p.risk}% risk · {p.costs} bps per side</p>
    <div className="facts wide">
      <Pair name="Ending value" value={cash(o.equity)}/><Pair name="Net return" value={pct(o.net)}/>
      <Pair name="Max drawdown" value={pct(o.dd)}/><Pair name="CAGR" value={pct(o.cagr)}/>
      <Pair name="Completed trades" value={o.trades.length}/><Pair name="Win rate" value={pct(o.winRate)}/>
      <Pair name="Profit factor" value={o.profitFactor===null?'—':fmt(o.profitFactor)}/><Pair name="Skipped for capital" value={o.skipped}/>
    </div>
    <Chart curve={o.curve} base={p.capital}/>
    {o.open>0&&<p role="alert">{o.open} open positions lack a final price. Equity uses their last close less costs.</p>}
    {run.skipped?.length>0&&<p>Missing prices · {run.skipped.join(', ')}</p>}
    <details open><summary>Trade history · {trades.length}</summary>
      <input aria-label="Filter trades by symbol" placeholder="Filter by symbol" value={filter} onChange={e=>F(e.target.value)}/>
      <div className="scroll"><table><thead><tr>{['Symbol','Signal','Buy date','Entry','SL','Target','Qty','Exit date','Exit','Reason','Net P&L'].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{trades.map(t=><tr key={t.symbol+t.opened}><td>{title(t.symbol)}</td><td>{t.signal}</td><td>{t.opened}</td><td>{cash(t.entry)}</td><td>{cash(t.sl)}</td><td>{cash(t.target)}</td><td>{t.qty}</td><td>{t.closed}</td><td>{cash(t.exit)}</td><td>{t.reason}</td><td>{cash(t.pnl)}</td></tr>)}</tbody></table></div>
      {!trades.length&&<p>No completed trades for this selection.</p>}
    </details>
    <p className="note">Hypothetical results. Coverage varies by listing date. Current symbols can introduce survivorship bias. Splits, dividends, historical membership, liquidity at execution and exact taxes are unverified. Test a separate period before choosing settings.</p>
  </>
}

function Scan({tab,active,run}){
  const growth=tab==='Multibagger research'
  const shown=growth?run:active
  if(!shown)return <p>{growth?'Run a backtest with at least 253 daily candles to screen your symbols.':'Run a backtest and choose Use tested strategy to display buy plans here.'}</p>
  const output=shown.output
  const rows=growth?output.leaders:output.latest
  const stale=output.end!==closedDay()
  return <>
    <h3>{growth?'Long-term momentum shortlist':'Active strategy · Buy plans'}</h3>
    <p>{growth?'At least 40% over 252 sessions and 15% over 126, within 15% of the annual high, bullish EMA trend and ₹5 crore average turnover. Price-based leads for further research. No forecast of doubling.':
      'Next-session buy limit at the signal close. Skip an opening at or below the stop. Orders expire after one session.'}</p>
    <p className={stale?'warn':'note'}>{stale?'Historical snapshot only · ':''}{output.end} · {output.eligible} eligible symbols · {growth?'Last completed study':strategies[shown.settings.strategy||'breakout'].name+' · '+shown.settings.lookback+' days / '+shown.settings.reward+'R'}</p>
    <div className="scroll"><table><thead><tr>{(growth?['Symbol','Close','12 months','6 months','From high','Avg turnover (Cr)']:['Symbol','Entry','Stop-loss','Target','Risk/share','Volume']).map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>
      {rows.map(q=><tr key={q.symbol}><td><b>{title(q.symbol)}</b></td>{(growth?[cash(q.close),pct(q.year),pct(q.half),pct(q.off),fmt(q.turnover/1e7)]:
        [cash(q.entry),cash(q.sl),cash(q.target),cash(q.entry-q.sl),fmt(q.rv)+'×']).map((v,i)=><td key={i}>{v}</td>)}</tr>)}
    </tbody></table></div>
    {!rows.length&&<p>No matches on this date in the tested universe.</p>}
  </>
}

export function Research({uid,tab,db,watch,onTab,runner,connected}){
  const [params,set]=useState(defaults),[symbols,choose]=useState('RELIANCE, CDSL, BEL')
  const [from,A]=useState(shift(closedDay(),-730)),[to,B]=useState(closedDay())
  const [source,S]=useState('FYERS'),[progress,P]=useState(''),[error,E]=useState('')
  const [run,R]=useState(),[active,U]=useState(),[loaded,L]=useState(false)
  const task=useRef(null)
  useEffect(()=>{
    let live=true
    Promise.all(['report','active'].map(k=>storage(uid,k))).then(([r,a])=>{
      if(!live)return
      R(r);U(a);L(true)
      if(r){set({...defaults,...r.settings});A(r.from);B(r.to);choose(r.symbols);S(r.source)}
    }).catch(e=>E(e.message))
    return ()=>{live=false;task.current?.abort()}
  },[uid])
  const latestDay=closedDay(),attempted=useRef('')
  const refreshing=useRef(false)
  useEffect(()=>{
    if(tab!=='Breakout scanner'||!loaded||!active||active.output.end>=latestDay||task.current)return
    const key=active.id+':'+latestDay
    if(attempted.current===key)return
    attempted.current=key
    test(null,active)
  },[tab,loaded,active,latestDay])
  async function test(event,saved){
    event?.preventDefault()
    if(task.current)return
    const ctrl=new AbortController()
    task.current=ctrl
    refreshing.current=!!saved
    const signal=ctrl.signal
    try{
      E('');P('Loading saved prices…')
      const request=saved||{source,symbols,from,to,settings:params}
      const settings=config(request.settings)
      const first=saved&&request.from<shift(latestDay,-1824)?shift(latestDay,-1824):request.from
      const last=saved?latestDay:request.to
      if(!first||!last||first>=last||last>latestDay)throw Error('Select a past period ending on a completed session.')
      const warmup=shift(first,-340)
      if(request.source==='Runner'&&shift(warmup,2400)<last)throw Error('Choose up to five years of cached history.')
      let skipped=[],total=0
      const portfolio=startStudy(settings,first,last,signal)
      if(request.source==='Runner'){
        let page=0
        do{
          signal.throwIfAborted()
          const response=await local(uid,'history',{page,from:warmup,to:last})
          total=response.total
          await portfolio.add(response.data,warmup,last)
          page+=response.count
          P('Testing PC cache · '+page+' / '+total)
          if(page>=total||!response.count)break
        }while(true)
      }else{
        const names=symbolsOf(request.symbols)
        total=names.length
        for(let i=0;i<total;i+=40){
          const block=names.slice(i,i+40)
          const pricesData=await prices(db,uid,block,first,last,msg=>P(total>40?(i+' of '+total+' done · '+msg):msg),signal)
          await portfolio.add(pricesData.series)
          skipped.push(...pricesData.skipped)
        }
      }
      P('Calculating portfolio returns…')
      const output=await portfolio.finish()
      signal.throwIfAborted()
      const report={id:saved?saved.id:crypto.randomUUID(),source:request.source,settings,symbols:request.symbols,from:first,to:last,total,skipped,output}
      if(!saved){
        await storage(uid,'report',report)
        R(report)
      }
      if(saved||(active&&JSON.stringify(active.settings)===JSON.stringify(settings)&&active.symbols===symbols&&active.source===source&&to===latestDay)){
        if(saved&&output.end<saved.output.end)throw Error('Saved plans are newer than the available data. Check history synchronization.')
        await storage(uid,'active',report);U(report)
      }
    }catch(e){E(signal.aborted?'Stopped. Downloaded prices have been saved.':e.message)}
    finally{task.current=null;P('')}
  }
  async function activate(report){
    try{await storage(uid,'active',report);U(report);onTab('Breakout scanner')}catch(e){E(e.message)}
  }
  const strategy=strategies[params.strategy]
  return <>
    {tab==='Strategies'&&<section className="panel desk">
      <div className="spread wrap"><h2>Choose a swing strategy</h2><small>LONG ONLY · DAILY CLOSE</small></div>
      <p>Test a rule on your symbols, review the trades, then choose <b>Use tested strategy</b> to show entries, stops and targets on the scanner. Changing a preset preserves your capital, costs and risk settings.</p>
      {active&&<p className="good">Active · {strategies[active.settings.strategy||'breakout'].name} · Last prices {active.output.end}</p>}
      <div className="two">{Object.entries(strategies).map(([key,x])=><article className="box" key={key}>
        <small>{x.lookback} DAYS · {x.volume}× VOLUME</small><h3>{x.name}</h3>
        <p>{x.rule}</p>
        <p>Stop {x.stop} ATR · Target {x.reward}R · Up to {x.hold} sessions</p>
        <button className="action" disabled={!loaded||!!progress} onClick={()=>{set(preset(key,params));onTab('Backtest')}}>Test {x.name}</button>
      </article>)}</div>
      <p>These are research rules. Negative results are retained. The experimental quality filter is a new hypothesis, not a proven improvement. Validate on an independent period with transaction costs before using.</p>
    </section>}
    {tab==='Multibagger research'&&<GrowthScanner {...{uid,db,runner,connected,onTab}}/>}
    {tab==='Breakout scanner'&&<section className="panel desk"><Scan tab={tab} active={active} run={run}/>
      {tab==='Breakout scanner'&&active&&<>
        <p className="note">Opening the scanner checks for a new completed day using the selected strategy and its original source. Your saved backtest stays unchanged.</p>
        {progress&&<p role="status">{progress} <button type="button" onClick={()=>task.current?.abort()}>Cancel</button></p>}
        {refreshing.current&&error&&<p role="alert">{error}</p>}
        <button className="action" disabled={!!progress} onClick={()=>test(null,active)}>Refresh buy plans</button>{' '}
      </>}
      <button className="outline" onClick={()=>onTab('Backtest')}>Open backtest</button></section>}
    {tab==='Backtest'&&runner?.pc?.researchEnabled&&<JavaPortfolio uid={uid} runner={runner}/>}
    <section hidden={tab!=='Backtest'} className="panel desk">
      <div className="spread wrap"><h2>Strategy backtest</h2><small>LONG ONLY · NSE</small></div>
      <div className="formgrid"><label>Strategy<select aria-label="Strategy" value={params.strategy} disabled={!loaded||!!progress} onChange={e=>set(preset(e.target.value,params))}>
        {Object.entries(strategies).map(([key,item])=><option key={key} value={key}>{item.name}</option>)}</select></label></div>
      <p>{strategy.rule} All strategies require close &gt; EMA 50 &gt; EMA 200 and at least ₹5 crore average daily turnover. Volume is compared with the previous 20 sessions. Stops use a 14-session ATR with a 10% distance cap.</p>
      <form onSubmit={test}>
        <fieldset disabled={!!progress}>
          <div className="formgrid">
            <label>Data source<select value={source} onChange={e=>S(e.target.value)}><option value="FYERS">FYERS + browser cache</option><option value="Runner">Paired PC · all cached stocks</option></select></label>
            <label>From<input type="date" required min={source==='FYERS'?shift(closedDay(),-1824):undefined} value={from} onChange={e=>A(e.target.value)}/></label>
            <label>Through<input type="date" max={closedDay()} required value={to} onChange={e=>B(e.target.value)}/></label>
          </div>
          {source==='FYERS'&&<div className="bar"><label className="grow">Symbols<input value={symbols} required onChange={e=>choose(e.target.value)}/></label>
            {!!watch?.length&&<button type="button" className="outline" onClick={()=>choose(watch.map(w=>w.symbol).join(', '))}>Use watchlist</button>}</div>}
          <div className="formgrid rules">{fields.map(([k,label])=><label key={k}>{k==='lookback'?strategy.label:label}<input required type="number" step="any" min="0" value={params[k]} onChange={e=>set({...params,[k]:e.target.value===''?'':Number(e.target.value)})}/></label>)}</div>
          <details><summary>Execution and risk assumptions</summary>
            <p>Buy limit at the completed signal close, valid next session only. Skip gaps below the stop. A stop takes priority on ambiguous days, including gaps through the stop. No same-day target on a late fill unless the close confirms it. Mark holdings daily, charge costs on both sides and liquidate at the period end where a price exists. Rank by relative volume, up to five positions and 20% of portfolio per position. Risk is a sizing input. Gaps can exceed it.</p>
            <p>Daily FYERS data is cached on this browser. The first 200 bars are needed for trend confirmation. An additional 340 calendar days are requested where available. Use the paired runner to test the PC cache without further FYERS calls.</p>
          </details>
          <button className="action" disabled={!loaded}>Run backtest</button>
        </fieldset>
        {progress&&<div role="status" data-working="true">{progress} <button type="button" onClick={()=>task.current?.abort()}>Cancel</button></div>}
        {error&&<p role="alert">{error}</p>}
      </form>
      {run&&<Results run={run} activate={activate} selected={active?.id===run.id}/>}
    </section>
  </>
}
