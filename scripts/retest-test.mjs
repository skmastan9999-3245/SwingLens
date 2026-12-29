import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const source=n=>readFileSync('public/'+n+'.js','utf8')
const {Lab,yearTrades}=runInNewContext(source('research')+';'+source('year')+';({Lab,yearTrades})')
const ctx={reports:new Map(),index:new Map()}
const a=Array.from({length:54},(_,i)=>({date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),o:99,c:100,l:98,h:101,v:1e6}))
function candle(i,o,h,l,c,v=1e6){Object.assign(a[i],{o,h,l,c,v})}
candle(44,100,104,99,103)
candle(45,103,105,102.7,104)
candle(46,104,104.5,103,103.2)
candle(47,103,104,102.9,103.1)
candle(48,103,103.1,101.3,102)
candle(49,102,105,101.5,104.5,15e5)
candle(50,105,108,103,107)
candle(51,106,123,104,120)
const cfg={rule:'retest',volume:1.5,stop:'fixed',size:5,rr:2,slots:1,risk:10,cost:.2,slip:5,capital:1e7,days:5}
const feat=(bars=a)=>Lab.features('R',bars,49,ctx)
const first=feat()
assert.equal(Lab.features('R',a,48,ctx),null)
assert.equal(first.retestInfo.base,101)
assert.equal(first.retestInfo.breakDate,a[44].date)
assert.equal(first.retestInfo.touchDate,a[48].date)
assert.deepEqual(feat(a.slice(0,50)),first)
assert.equal(Lab.signal(first,cfg).level,103.1)
assert.equal(Lab.signal(first,{...cfg,volume:1.51}),null)
const change=(from,to,values)=>a.map((b,i)=>i>=from&&i<=to?{...b,...values}:b)
for(const bars of [
 change(44,48,{h:101,c:100,l:99,o:100}), // no break
 change(45,48,{h:105,c:104,l:103,o:104}), // no test
 change(47,47,{l:96,c:97}), // lost support
 change(49,49,{c:110,h:111}), // too extended
 change(49,49,{h:109}), // weak close
 change(49,49,{c:103,h:103}), // previous high not reclaimed
 change(0,48,{v:1e4}) // insufficient turnover
])assert.equal(Lab.signal(feat(bars),cfg),null)
for(const rr of [1,1.5,2,3,4,5,6,7,8,9,10]){
 const plan=Lab.signal(first,{...cfg,rr})
 assert.ok(Math.abs(plan.sl/plan.entry-.95)<1e-9)
 assert.ok(Math.abs(plan.target/plan.entry-1-.05*rr)<1e-9)
}
const t=yearTrades([{s:'R',a}],a[49].date,cfg,ctx).trades[0]
assert.equal(t.signal,a[49].date)
assert.equal(t.start,a[50].date)
assert.equal(t.entry,105*1.0005)
assert.equal(t.sl,t.entry*.95)
assert.ok(Math.abs(t.target/t.entry-1.10)<1e-9)
assert.equal(t.reason,'Target')
assert.ok(t.net<10&&t.net>9)
const html=readFileSync('app/screen.html','utf8')
assert.match(html,/value="fixed" selected/)
assert.match(html,/id="distance" type="number" value="5"/)
console.log('PASS · break before retest, liquidity, extension, trigger, signal isolation, next-open fills, every 5% risk ratio and costs')
const chart=source('chart')
const api=runInNewContext('let cursor=null,intervalMinutes=0;'+chart.slice(chart.indexOf('let pan='),chart.indexOf('function moveChart'))+';({endAt,windowIndex,recenter,offset:n=>{anchor=null;pan=n}})')
const dates=['2026-12-03','2026-12-04','2026-12-07','2026-12-08'].map(date=>({date}))
assert.equal(api.endAt(dates,'2026-12-06'),1)
api.offset(2)
assert.equal(api.windowIndex(dates),2)
assert.equal(api.windowIndex([...dates,{date:'2026-12-09'}]),2)
api.offset(999)
assert.equal(api.windowIndex(dates),1)
api.recenter()
assert.equal(api.windowIndex(dates),4)
console.log('PASS · previous session fallback, frozen chart during updates, earliest clamp and latest reset')
