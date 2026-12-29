import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const Lab=runInNewContext(readFileSync('public/research.js','utf8')+';Lab')
const a=Array.from({length:54},(_,i)=>({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),o:99,c:100,l:98,h:101,v:100}))
Object.assign(a[49],{o:100,c:110,h:111,l:99,v:300})
Object.assign(a[50],{o:111,c:111,h:113,l:110})
Object.assign(a[51],{o:90,c:90,h:91,l:89})
const ctx={index:new Map([[a[29].date,100],[a[49].date,101]]),reports:new Map([['A',[{date:a[49].date,sales:20,profit:30,roe:18,roce:22,cash:10,debt:.3}]]])}
const cfg={rule:'volume',rr:2,volume:1.5,stop:'fixed',size:5,slots:1,risk:1,cost:.2,slip:5,capital:100000,days:5}
assert.equal(Lab.factors(ctx,'A',a[48].date),null)
const f=Lab.features('A',a,49,ctx)
assert.equal(f.q.score,6)
assert.ok(f.rs>0)
assert.ok(Lab.signal(f,{...cfg,rule:'growth'}))
assert.ok(Lab.signal(f,{...cfg,rule:'rs'}))
assert.equal(Lab.signal(f,cfg).level,101)
assert.equal(Lab.signal(f,null),null)
assert.equal(Lab.signal(f,{...cfg,volume:4}),null)
function test(){
 const ds=Lab.dataset(['B','A'].map(s=>({s,a})),ctx)
 assert.equal(Lab.simulate(ds,ds.dates.slice(1),cfg).trades.length,0)
 return Lab.simulate(ds,ds.dates,cfg)
}
const result=test()
assert.equal(result.trades.length,1)
const [t]=result.trades
assert.equal(t.s,'A')
assert.equal(t.start,a[50].date)
assert.equal(t.reason,'Gap stop')
assert.ok(t.exit<90&&t.entry>111&&t.pnl<0)
assert.ok(Math.abs(result.curve.at(-1)-cfg.capital-t.pnl)<1e-6)
a[50].h=140;a[50].l=85
assert.equal(test().trades[0].reason,'Stop')
assert.deepEqual(Lab.features('A',a,49,ctx),f)
const engine=runInNewContext(readFileSync('public/engine15.js','utf8')+';({captureActions,normalizeBars})')
engine.captureActions('AB,2025-01-02,Bonus 1:2')
const bars=engine.normalizeBars('AB',[{date:'2025-01-01',o:150,h:150,l:150,c:150,v:100},{date:'2025-01-02',o:100,c:100}])
assert.equal(bars[0].c,100)
assert.equal(bars[0].v,150)
assert.equal(engine.normalizeBars('AB',bars)[0].c,100)
console.log('PASS · signal timing, benchmark, filings, volume, portfolio limits, costs, gaps, ambiguous bars, holdout isolation and bonus normalization.')
