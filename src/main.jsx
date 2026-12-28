import Screener from './Screener.jsx'
import Breakouts from './Breakouts.jsx'
import FundamentalsPanel from './FundamentalsPanel.jsx'
import {useBroker, useRunnerStatus, useFyersHandoff, BrokerPanel, RunnerPanel, Research} from './Desk.jsx'
import {broker} from './market.js'
function capturePairing(){
  const match=/^#runner(9?)=([a-f0-9]{64})$/.exec(location.hash)
  if(!match)return false
  sessionStorage.setItem('pending-runner',match[2])
  sessionStorage.setItem('pending-runner-protocol',match[1]?'9':'legacy')
  history.replaceState(null,'',location.pathname+location.search)
  return true
}
const paired=capturePairing()
import React,{useState,useEffect} from 'react';import{createRoot}from'react-dom/client';import{createClient}from'@supabase/supabase-js';import './style.css';
const url=import.meta.env.VITE_SUPABASE_URL,key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;let db=null;try{if(url&&key)db=createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true}})}catch{}
const tabs=['Overview','Breakout scanner','Watchlist','Strategies','Backtest','Multibagger research','FYERS','Fundamentals','Runner Management','System'];
const stamp=x=>x?new Date(x).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}):'Unavailable';
function App(){const [session,S]=useState(undefined),[approved,A]=useState(null),[email,E]=useState(''),[password,P]=useState(''),[error,Err]=useState(''),[busy,B]=useState(false),[tab,changeTab]=useState(()=>{const t=sessionStorage.getItem('lastTab');return paired?'Runner Management':new URLSearchParams(location.search).has('broker')?'FYERS':tabs.includes(t)?t:'Overview'}),[data,D]=useState(null),[online,O]=useState(false),[now,N]=useState(Date.now());
useEffect(()=>{if(!db){S(null);return}let active=true;const {data:{subscription}}=db.auth.onAuthStateChange((_event,s)=>{if(active)S(s)});db.auth.getSession().then(({data,error})=>{if(active){S(data.session);if(error)Err(error.message)}});return()=>{active=false;subscription.unsubscribe()}},[]);
const uid=session?.user?.id;
const connection=useBroker(db,approved===true?uid:null)
const runner=useRunnerStatus(approved===true?uid:null)
const handoff=useFyersHandoff(db,approved===true?uid:null,connection,runner)
function T(value){sessionStorage.setItem('lastTab',value);changeTab(value)}
useEffect(()=>{
  if(approved!==true||!uid)return
  if(new URLSearchParams(location.search).get('broker')==='verified'){
    history.replaceState(null,'',location.pathname)
    T('FYERS')
  }
  function applyPairing(){
    capturePairing()
    const pending=sessionStorage.getItem('pending-runner')
    if(pending){localStorage.setItem('runner:'+uid,pending);localStorage.setItem('runnerProtocol:'+uid,sessionStorage.getItem('pending-runner-protocol')||'legacy');sessionStorage.removeItem('pending-runner');sessionStorage.removeItem('pending-runner-protocol');runner.refresh();T('Runner Management')}
  }
  applyPairing()
  window.addEventListener('hashchange',applyPairing)
  const refresh=async()=>{
    if(document.hidden||document.querySelector('[data-working]')||document.querySelector('input[type=password]')?.value||document.activeElement.matches('input,select,textarea'))return
    try{
      const r=await fetch('/revision.json',{cache:'no-store'})
      const {revision}=await r.json()
      if(revision&&revision!==__BUILD__&&sessionStorage.getItem('reloadRevision')!==revision){
        sessionStorage.setItem('reloadRevision',revision)
        location.reload()
      }
    }catch{}
  }
  const timer=setInterval(refresh,90000)
  return ()=>{clearInterval(timer);window.removeEventListener('hashchange',applyPairing)}
},[approved,uid])

useEffect(()=>{A(null);D(null);O(false);Err('');if(!uid)return;let active=true;let timer;async function refresh(){try{const member=await db.from('app_users').select('user_id').eq('user_id',uid).maybeSingle();if(!active)return;if(member.error)throw member.error;if(!member.data){A(false);D(null);O(false);return}A(true);const results=await Promise.all([db.from('scanner_status').select('*').eq('engine_id','local-engine').maybeSingle(),db.from('stocks').select('symbol',{count:'exact',head:true}),db.from('market_quotes').select('*').order('updated_at',{ascending:false}).limit(100),db.from('breakout_signals').select('*',{count:'exact'}).order('detected_at',{ascending:false}).limit(100),db.from('watchlist').select('*').eq('user_id',uid)]);if(!active)return;const bad=results.find(x=>x.error);if(bad)throw bad.error;D({engine:results[0].data,total:results[1].count,quotes:results[2].data,signals:results[3].data,signalCount:results[3].count,watch:results[4].data});O(true);Err('')}catch(e){if(active){O(false);Err(e.message||'Database request failed')}}finally{if(active)timer=setTimeout(refresh,15000)}}refresh();return()=>{active=false;clearTimeout(timer)}},[uid]);
useEffect(()=>{const t=setInterval(()=>N(Date.now()),1000);return()=>clearInterval(t)},[]);
async function login(e){e.preventDefault();B(true);Err('');try{const {error}=await db.auth.signInWithPassword({email,password});if(error)Err(error.message);else P('')}catch(e){Err(e.message)}finally{B(false)}}
async function logout(){try{await broker(db,'disconnect')}catch{} localStorage.removeItem('runner:'+uid);localStorage.removeItem('runnerProtocol:'+uid);localStorage.removeItem('fyersHandoff:'+uid);sessionStorage.removeItem('lastTab');const {error}=await db.auth.signOut();if(error)Err(error.message);else{D(null);A(null);O(false)}}
if(!db)return <div className="login"><h1>SwingLens</h1><p>Missing or invalid Supabase configuration. Check production environment variables.</p></div>;
if(session===undefined)return <div className="login">Checking session…</div>;
if(!session)return <form className="login" onSubmit={login}><h1>◈ SwingLens</h1><p>Private NSE research · V9</p><label>Email<input type="email" autoComplete="username" required value={email} onChange={e=>E(e.target.value)}/></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>P(e.target.value)}/></label><button className="primary" disabled={busy}>{busy?'Signing in…':'Sign in'}</button>{error&&<p role="alert">{error}</p>}</form>;
if(approved!==true)return <div className="login"><h1>SwingLens</h1><p>{approved===false?'Account not approved.':'Checking account access…'}</p>{error&&<p role="alert">{error}</p>}<button className="primary" onClick={logout}>Sign out</button></div>;
const engine=data?.engine,age=now-Date.parse(engine?.last_heartbeat),fresh=online&&Number.isFinite(age)&&age>=-30000&&age<120000,fyers=fresh&&engine?.fyers_connected===true;
const java=runner.pc?.protocol===9,pc=runner.pc
const pcBroker=java?(pc.broker==='connected'&&now-Date.parse(pc.lastVerified)<180000?'Verified':pc.broker==='connected'?'Verification stale':pc.broker):fresh&&fyers?'Verified':pc?'V8 legacy · V9 required':'Awaiting Java V9'
const pcScanner=java?(now-Date.parse(pc.heartbeat)<180000?pc.scanner:'Heartbeat stale'):pc?'V8 legacy only':'No V9 heartbeat'
const rows=tab==='Breakout scanner'?data?.signals:tab==='Watchlist'?data?.watch:data?.quotes;const columns=tab==='Breakout scanner'?['symbol','price','breakout_level','volume_ratio','status','detected_at']:tab==='Watchlist'?['symbol','notes','created_at']:['symbol','ltp','change_pct','volume','updated_at'];
return <div className="shell"><aside><h2>◈ SwingLens</h2><small>NSE RESEARCH · V9</small><nav>{tabs.map(t=><button key={t} className={tab===t?'active':''} onClick={()=>T(t)}>{t==='Overview'?'▦ Screener':t==='Breakout scanner'?'↗ Breakouts':t==='Watchlist'?'☆ Watchlist':t==='Backtest'?'⌁ Backtest':t}</button>)}</nav><button onClick={logout}>Sign out</button><footer>Last market update: {stamp(engine?.last_scan_at)} IST<br/>Cloud · {__BUILD__.slice(0,7)}{java&&<> · Runner {pc.version}</>}</footer></aside><main><header><div><small>SWING TRADING / {tab.toUpperCase()}</small><h1>{tab}</h1></div><div className="statuses"><span className={online?'good':'offline'}>● Database {online?'connected':'unavailable'}</span><button className={java?'good':'offline'} onClick={()=>T('Runner Management')}>Java V9 · {java?'Connected':'Not connected'}</button><button className={connection.connected?'good':'offline'} onClick={()=>T('FYERS')}>FYERS · {connection.label}</button></div></header>{error&&<p role="alert">{error} — displayed data may be stale.</p>}{tab==='Overview'?<Screener db={db} uid={uid} quotes={data?.quotes} watch={data?.watch} connected={connection.connected} runner={runner} onTab={T}/>:tab==='Breakout scanner'?<><Breakouts db={db} uid={uid} runner={runner} connected={connection.connected} watch={data?.watch} onTab={T}/><Research key={uid} tab={tab} uid={uid} db={db} watch={data?.watch} onTab={T} runner={runner} connected={connection.connected}/></>:<><section className="metrics">{[['Market universe',data?.total],['Recorded signals',data?.signalCount],['PC broker',pcBroker],['PC scanner',pcScanner]].map(([a,b])=><article key={a}><small>{a}</small><h2>{b??'—'}</h2></article>)}</section><Research key={uid} tab={tab} uid={uid} db={db} watch={data?.watch} onTab={T} runner={runner} connected={connection.connected}/>
{tab!=='Backtest'&&tab!=='Strategies'&&tab!=='Multibagger research'&&<section className="panel">
<h2>{tab==='Overview'?'Market overview':tab==='Breakout scanner'?'PC scanner · Provisional signals':tab}</h2>
{tab==='Runner Management'?<RunnerPanel engine={engine} uid={uid} fresh={fresh} stamp={stamp} runner={runner} connection={connection} handoff={handoff}/>:
tab==='FYERS'?<BrokerPanel db={db} state={connection} runner={runner} handoff={handoff}/>:
tab==='System'?<p>Dashboard build {__BUILD__.slice(0,7)} · Last heartbeat {stamp(engine?.last_heartbeat)} IST · Engine {engine?.engine_version??'unknown'}</p>:
tab==='Fundamentals'?<FundamentalsPanel uid={uid}/>:
<><p>{online?'Latest available records (up to 100 quotes or signals).':'Database unavailable; records may be stale.'}</p><table><thead><tr>{columns.map(c=><th key={c}>{c.replaceAll('_',' ')}</th>)}</tr></thead><tbody>{rows?.length?rows.map((r,i)=><tr key={r.id??r.symbol??i}>{columns.map(c=><td key={c}>{c.endsWith('_at')?stamp(r[c]):r[c]??'—'}</td>)}</tr>):<tr><td colSpan={columns.length}>No records available.</td></tr>}</tbody></table></>}</section>}</>}<p className="note">Research only · No orders are placed.</p></main></div>}
createRoot(document.getElementById('root')).render(<App/>);