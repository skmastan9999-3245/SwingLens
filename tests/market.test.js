import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clean,closedDay,config,shift,study,simulate} from '../src/research.js'
import {symbolsOf} from '../src/market.js'
import handler from '../api/fyers.js'
const bars = Array.from({length:265},(_,i)=>{
  const c=100+i*.35
  return {date:shift('2024-01-01',i),o:c-.1,h:c+.2,l:c-.2,c,v:i===260?2100000:1000000}
})
const date=i=>bars[i].date
const signal=study('A',bars,{}).plans.get(date(260))
function sample(){
  const x=structuredClone(bars)
  for(const b of x.slice(261)){
    b.o=signal.entry;b.c=signal.entry;b.h=b.o+.1;b.l=b.o-.1
  }
  return x
}
const run=(x,p={})=>simulate({A:x},p,date(200),date(264))

test('FYERS symbols and India close cutoff',()=>{
  assert.deepEqual(symbolsOf('M&M, nse:cdsl-eq CDSL'),['NSE:M&M-EQ','NSE:CDSL-EQ'])
  assert.equal(closedDay(Date.parse('2026-12-28T02:00:00+05:30')),'2026-12-25')
  assert.equal(closedDay(Date.parse('2026-12-28T16:01:00+05:30')),'2026-12-28')
  assert.throws(()=>config({risk:NaN}))
  assert.throws(()=>clean([[date(0),1,3,-1,2,1]],date(0),date(2)))
})
test('same levels for final signal and next-session simulated trade',()=>{
  assert.deepEqual(study('A',bars.slice(0,261),{}).plans.get(date(260)),signal)
  const report=run(sample())
  assert.equal(report.trades.length,1)
  const t=report.trades[0]
  assert.equal(t.opened,date(261));assert.equal(t.entry,signal.entry)
  assert.equal(t.sl,signal.sl);assert.equal(t.target,signal.target)
  assert.ok(t.pnl<0);assert.ok(t.target>t.entry&&t.entry>t.sl)
  assert.equal(run(sample(),{volume:3}).trades.length,0)
  assert.equal(run(sample(),{costs:0}).trades[0].pnl,0)
})
test('skip gaps below stop, charge bad gaps and resolve daily ambiguity conservatively',()=>{
  const x=sample()
  x[261].o=signal.sl-5;x[261].l=signal.sl-5
  assert.equal(run(x).trades.length,0)
  const y=sample()
  y[262].l=y[262].o=signal.sl-9;y[262].h=signal.target
  assert.equal(run(y).trades[0].exit,signal.sl-9)
  y[262].o=signal.entry
  assert.equal(run(y).trades[0].reason,'Stop')
  y[262].l=signal.entry
  assert.equal(run(y).trades[0].reason,'Target')
})
test('portfolio cap and long-term screen',()=>{
  const series=Object.fromEntries(Array.from({length:8},(_,i)=>[String(i),sample()]))
  const r=simulate(series,{},date(200),date(264))
  assert.equal(r.trades.length,5);assert.equal(r.skipped,3)
  assert.ok(r.trades.reduce((v,t)=>v+t.basis,0)<=100000)
  assert.equal(r.leaders.length,8)
  assert.equal(simulate(series,{},date(200),date(260)).latest.length,8)
})
const origin='https://swinglens-two.vercel.app'
const uid='11111111-1111-1111-1111-111111111111'
function req(body,cookie='',query=null){
  return {method:query?'GET':'POST',query,body,headers:{origin,host:'swinglens-two.vercel.app',cookie,
    'content-type':'application/json',authorization:'Bearer fake'}}
}
async function call(r){
  const out={headers:{},setHeader(k,v){this.headers[k]=v},status(code){this.code=code;return this},json(value){this.value=value},end(){}}
  await handler(r,out)
  return out
}
test('approved OAuth, redirect validation, page reload verification, expiry and logout',async t=>{
  process.env.VITE_SUPABASE_URL='https://local-test.supabase.co'.replace('-','')
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY='public-test'
  let expired=false,owner=uid,allowed=true
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    if(url.endsWith('/auth/v1/user'))return Response.json({id:owner})
    if(url.includes('/rest/v1/app_users'))return Response.json(allowed?[{user_id:owner}]:[])
    if(url.endsWith('/validate-authcode'))return Response.json({access_token:'private-fixture'})
    if(url.includes('/data/quotes')){
      assert.equal(init.headers.Authorization,'EXAMPLE-100:private-fixture')
      return Response.json(expired?{code:-16}:{s:'ok',d:[{s:'ok',n:'NSE:RELIANCE-EQ',v:{lp:100}}]})
    }
    throw Error('Unexpected endpoint')
  })
  const start=await call(req({action:'connect',app:'EXAMPLE-100',hash:'a'.repeat(64)}))
  const login=new URL(start.value.url)
  assert.equal(login.origin,'https://api-t1.fyers.in')
  assert.deepEqual(login.searchParams.getAll('redirect_uri'),[origin+'/api/fyers'])
  assert.equal(login.searchParams.get('client_id'),'EXAMPLE-100')
  const state=new URL(start.value.url).searchParams.get('state')
  const flow=start.headers['Set-Cookie'].split(';')[0]
  const bad=await call(req({},flow,{state:'wrong',auth_code:'fake'}))
  assert.match(bad.headers.Location,/failed/)
  const ok=await call(req({},flow,{state,auth_code:'fake'}))
  assert.match(ok.headers.Location,/verified/)
  const session=ok.headers['Set-Cookie'][1]
  assert.match(session,/HttpOnly; Secure; SameSite=Strict/)
  const saved=session.split(';')[0]
  for(let i=0;i<2;i++){
    const status=await call(req({action:'status'},saved))
    assert.equal(status.value.connected,true)
    assert.ok(!JSON.stringify(status.value).includes('private-fixture'))
  }
  owner=uid.replaceAll('1','2')
  assert.equal((await call(req({action:'status'},saved))).value.connected,false)
  owner=uid;allowed=false
  assert.equal((await call(req({action:'status'},saved))).code,403)
  allowed=true;expired=true
  assert.equal((await call(req({action:'status'},saved))).value.expired,true)
  assert.match((await call(req({action:'disconnect'},saved))).headers['Set-Cookie'][0],/Max-Age=0/)
  const cross=req({action:'status'},saved)
  cross.headers.origin='https://elsewhere.invalid'
  assert.equal((await call(cross)).code,403)
})

test('first-release setup keeps its script pinned and cannot make network requests',async()=>{
  const {readFile}=await import('node:fs/promises')
  const {createHash}=await import('node:crypto')
  const page=await readFile(new URL('../public/release-setup.html',import.meta.url),'utf8')
  const script=page.split('<script>')[1].split('</script>')[0].replaceAll('\r\n','\n')
  assert.ok(page.includes("script-src 'sha256-"+createHash('sha256').update(script).digest('base64')+"'"))
  assert.match(page,/connect-src 'none'/)
  assert.doesNotMatch(script,/fetch|Storage|sendBeacon|console|XMLHttpRequest/)
})

test('PC batches match a single portfolio with no duplicate entries or future bars in trade history',async()=>{
  const {createSimulation}=await import('../src/research.js')
  const batch=createSimulation({},date(200),date(264))
  batch.add({A:sample(),B:sample()})
  batch.add({B:sample(),C:sample()})
  const expected=simulate({A:sample(),B:sample(),C:sample()},{},date(200),date(264))
  assert.deepEqual(batch.finish(),expected)
  assert.ok(expected.trades.every(t=>!('window' in t)))
})

test('inline calculation supports both histories without a Worker, and cancels',async()=>{
  const {startStudy}=await import('../src/simulation.worker.js')
  const ctrl=new AbortController()
  const p=startStudy({},date(200),date(264),ctrl.signal)
  await p.add({A:sample()})
  const rows=sample().map(({date,o,h,l,c,v})=>[date,o,h,l,c,v])
  await p.add({B:rows},date(0),date(264))
  assert.deepEqual(await p.finish(),simulate({A:sample(),B:sample()},{},date(200),date(264)))
  ctrl.abort()
  await assert.rejects(p.add({C:sample()}),{name:'AbortError'})
})

test('each preset has a distinct trigger and preserves custom capital and risk',async()=>{
  const {preset}=await import('../src/research.js')
  const rule=key=>preset(key,{capital:45555,risk:0.7})
  const fires=(key,x)=>study('A',x,rule(key)).plans.has(date(260))
  assert.equal(rule('base').capital,45555)
  assert.equal(rule('sweep').risk,0.7)
  assert.ok(fires('breakout',bars))
  for(const key of ['pullback','sweep','base'])assert.ok(!fires(key,bars))
  const dip=sample()
  dip[260].l-=4
  assert.ok(fires('pullback',dip))
  const sweep=sample()
  sweep[260].l-=8
  sweep[260].c-=1
  sweep[260].o-=2
  assert.ok(fires('sweep',sweep))
  assert.ok(!fires('breakout',sweep))
  const base=sample()
  for(let n=255;n<260;n++)base[n].v/=2
  assert.ok(fires('base',base))
  assert.throws(()=>config({strategy:'missing'}))
})

test('experimental quality rules reject overextended or gapped signals and preserve honest returns',async()=>{
  const {preset}=await import('../src/research.js')
  const rule=preset('quality',{})
  const quality=bars.slice(0,261).map(b=>({...b}))
  quality.at(-1).h=quality.at(-1).c+.01
  assert.ok(study('A',quality,rule).plans.has(date(260)))
  const gapped=structuredClone(quality)
  gapped.at(-1).o=gapped.at(-2).c*1.04
  gapped.at(-1).h=gapped.at(-1).o+.1
  assert.equal(study('A',gapped,rule).plans.has(date(260)),false)
})
