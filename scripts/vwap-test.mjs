import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const read=name=>readFileSync('public/'+name+'.js','utf8')
const {Lab,yearTrades,vwapComparisons,compareVWAP}=runInNewContext(read('research')+';'+read('year')+';({Lab,yearTrades,vwapComparisons,compareVWAP})')
const ctx={reports:new Map(),index:new Map()}
const cfg={rule:'vwap',rr:3,stop:'fixed',size:5,volume:1.5,days:5,months:0,trail:'off',cost:.2,slip:5,risk:10,slots:1,capital:1e7}
const bars=Array.from({length:73},(_,i)=>({date:new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10),o:99,c:100,l:98,h:101,avg:100,v:1000}))
const set=(i,c,v,avg=c)=>Object.assign(bars[i],{o:c-0.5,c,v,avg,l:c-1,h:c+1})
for(let i=34;i<=43;i++)set(i,101+i-34,1000)
for(let i=44;i<=48;i++)set(i,110,700)
set(49,112,1800)
set(50,113,1800)
set(51,131,1800)
set(52,102,1200)
const f=(a=bars)=>Lab.features('TEST',a,49,ctx)
const change=(i,patch)=>bars.map((b,j)=>i===j?{...b,...patch}:b)
assert.equal(Lab.rules.vwap,'VWAP')
assert.equal(Lab.vwapBase(bars,14),null)
assert.equal(Lab.vwapBase(bars,48).level,111)
const setup=f().vwapInfo
assert.equal(setup.rallyStart,bars[34].date)
assert.equal(setup.baseStart,bars[44].date)
assert.equal(setup.baseEnd,bars[48].date)
assert.equal(setup.dry,70)
assert.equal(setup.line.length,15)
assert.ok(Math.abs(setup.anchored-(105.5*10+110*3.5)/13.5)<1e-8)
assert.equal(setup.approx,false)
assert.equal(f(change(34,{avg:null})).vwapInfo.approx,true)
assert.equal(Lab.signal(f(),cfg).level,111)
assert.deepEqual(f(),f(bars.slice(0,50)))
assert.deepEqual(f().vwapInfo,f(change(49,{h:500,v:1e9})).vwapInfo)
for(const bad of [
 change(33,{c:105}), // weak rally
 change(44,{v:701}), // too much volume
 change(45,{h:121}), // range too wide
 change(48,{l:104,c:105,o:105,avg:105}), // under anchored VWAP
 change(49,{o:110,c:111}), // only touched high
 change(49,{o:112.5}), // red
 change(49,{v:1300}) // no expansion
])assert.equal(Lab.signal(f(bad),cfg),null)
const ds=Lab.dataset([{s:'TEST',a:bars}],ctx)
const trades=yearTrades([{s:'TEST',a:bars}],bars[49].date,cfg,ctx,ds).trades
assert.equal(trades[0].start,bars[50].date)
assert.equal(trades[0].entry,bars[50].o*1.0005)
assert.equal(trades[0].reason,'Gap target')
assert.ok(Math.abs(trades[0].target/trades[0].entry-1.15)<1e-9)
const t4=Lab.simulate(ds,ds.dates,{...cfg,rr:4}).trades[0]
assert.ok(Math.abs(t4.target/t4.entry-1.20)<1e-9)
assert.equal(t4.reason,'Gap stop')
assert.ok(t4.net< -5)
const rows=vwapComparisons()
compareVWAP(rows,ds,ds.dates,cfg,trades)
assert.equal(rows.length,6)
for(const r of rows){
 const replay=Lab.simulate(ds,ds.dates,{...cfg,days:r.days,rr:r.rr}).trades
 assert.equal(r.n,replay.length)
 assert.equal(r.n,r.SL+r.Target+r['Time exit']+r['Period end'])
 assert.equal(r.net,replay.reduce((sum,t)=>sum+t.net,0))
 assert.equal(r.Target,r.rr===3?1:0)
 assert.equal(r.SL,r.rr===4?1:0)
}
const ambig=change(50,{l:100,h:145})
assert.equal(yearTrades([{s:'TEST',a:ambig}],bars[49].date,cfg,ctx).trades[0].reason,'Stop')
console.log('PASS · VWAP anchor, dry volume, boundaries, future isolation, six independent runs, target vs gap loss, same-day stop priority')
