import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const read=n=>readFileSync('public/'+n+'.js','utf8')
const api=runInNewContext(read('research')+';'+read('year')+';({yearTrades,yearStats})')
const cfg={rule:'volume',rr:2,volume:1.5,stop:'fixed',size:5,slots:1,risk:10,cost:.2,slip:5,capital:1e7,days:5}
const ctx={reports:new Map(),index:new Map()}
const a=Array.from({length:58},(_,i)=>({date:new Date(Date.UTC(2026,0,i-48)).toISOString().slice(0,10),o:99,c:100,l:98,h:101,v:100}))
Object.assign(a[49],{o:100,h:111,c:110,v:300})
Object.assign(a[50],{o:110,h:125,l:108,c:119})
const stocks=Array.from({length:12},(_,i)=>({s:'SYM'+i,a}))
const run=api.yearTrades(stocks,'2026-01-01',cfg,ctx)
assert.equal(run.trades.length,12)
assert.equal(api.yearStats(run.trades).target,12)
assert.equal(api.yearTrades(stocks,'2026-01-02',cfg,ctx).trades.length,0)
const sample=[{s:'X',net:4,reason:'Gap target',end:'2026-03-31'},{s:'X',net:-2,reason:'Stop',end:'2026-04-01'},{s:'Z',net:1,reason:'Time',end:'2026-10-01'}]
assert.equal(api.yearStats(sample.slice(0,2)).win,50)
assert.equal(api.yearStats(sample.slice(0,2)).payoff,2)
assert.equal(api.yearStats(sample).target,1)
assert.equal(api.yearStats([]).win,null)
console.log('PASS · Jan boundary, independent 12-symbol fills, stop/target outcomes, payoff and win rate')
// Exercise the quick UI against two mock date catalogs and a year-at-a-time candle reader.
const elements=new Map()
function $(id){
 if(!elements.has(id))elements.set(id,{value:'',innerHTML:'',addEventListener(){},checkValidity:()=>true,append(){},add(){},parentElement:{cloneNode:()=>({querySelector:()=>({})})}})
 return elements.get(id)
}
for(const [id,value] of Object.entries({quickRule:'volume',quickFeed:'nse',periodYear:'5',quickRR:2,yrv:1.5,ystopKind:'fixed',ydistance:5,ydays:5,ycost:.2,yslip:5}))$(id).value=String(value)
const days=Array.from({length:1950},(_,i)=>new Date(Date.UTC(2021,8,1+i)).toISOString().slice(0,10)).filter(d=>d<='2026-12-28')
const calls=[]
const ui={$,...ctx,contextData:ctx,document:{},active:null,session:null,Option:class{},today:()=>'2026-12-28',pretty:d=>d,AbortController,AbortSignal,setTimeout,fmt:String,pct:String,normalizeBars:(s,a)=>a,
 archiveFile:async()=>JSON.stringify({dates:days.filter(d=>d>='2024-12-09')}),
 fetch:async url=>({ok:true,json:async()=>url.startsWith('https')?{tree:days.filter(d=>d<'2024-12-09').map(d=>({path:'data/sec_bhavdata_full_'+d.split('-').reverse().join('')+'.csv',size:150000}))}:{}}),
 readSessions:async dates=>{
 calls.push(dates.at(-1))
 const bars=dates.map((date,i)=>[date,{...a[i%58],date}])
 return new Map([['ITC',new Map(bars)]])
 }}
runInNewContext(read('research')+';'+read('year'),ui)
await $('runYear').onclick()
assert.equal(calls.length,6)
assert.match($('yearOutput').innerHTML,/2021-12-28 – 2026-12-28/)
assert.doesNotMatch($('yearOutput').innerHTML,/Quarterly returns by sector/)
assert.match($('yearOutput').innerHTML,/Export all trades/)
console.log('PASS · 5-year synthetic archive, annual windows, quick results rendering')
const trail=runInNewContext(read('research')+';'+read('year')+';({measurePath,reachSummary,Lab})')
const entry={entry:100,sl:90}
const day=(date,o,h,l,c)=>({date,o,h,l,c})
const frame=[day('2026-01-01',100,121,98,120),day('2026-01-02',120,133,115,131),day('2026-01-03',108,145,86,93)]
const data=new Map(frame.map((b,i)=>[b.date,[{f:{low3:[98,116,86][i],atr:6}}]]))
const dynamic=trail.measurePath(entry,frame,cfg,'adaptive',data)
assert.deepEqual(Array.from(dynamic.trace,x=>x[2]),[90,100,116])
assert.equal(dynamic.price,108)
assert.equal(dynamic.reason,'Stop')
assert.equal(dynamic.peak,3.3)
assert.equal(trail.Lab.nextStop(entry,1.5,'adaptive',116,{atr:10,low3:98}),116)
const both=trail.measurePath(entry,[day('2026-01-01',100,215,88,135)],cfg)
assert.equal(both.peak,0)
const gap=trail.measurePath(entry,[day('2026-01-01',203,215,88,135)],cfg)
assert.equal(gap.peak,10.3)
const hits=trail.reachSummary([{...entry,s:'S',maxR:10.3,reason:'Target'},{...entry,s:'S',maxR:2,reason:'Gap stop',liveSL:100}])
assert.equal(hits.stocks,1);assert.equal(hits.stops,1);assert.equal(hits.raised,1)
assert.equal(hits.levels[1].n,2);assert.equal(hits.levels[1].stocks,1);assert.equal(hits.levels[9].n,1)
$('periodYear').value='custom';$('fromYear').value='2026-01-01';$('toYear').value='2026-04-30'
await $('allYear').onclick()
assert.equal(calls.at(-1),'2026-04-30')
assert.match($('saveNote').textContent,/Skipped/)
assert.match($('savedRuns').innerHTML,/Momentum breakout/)
assert.match($('savedRuns').innerHTML,/Demand to supply/)
assert.match($('yearOutput').innerHTML,/ATR \+ 3-bar low/)
console.log('PASS · target ladder, trailing gaps, same-bar priority, stop ratchet, custom dates and batch reports')
const {exitLabel,pathView}=runInNewContext(read('year')+';({exitLabel,pathView})',{fmt:String,pretty:String,pct:String})
assert.deepEqual(['Target','Gap target','Stop','Gap stop','Time','Period end'].map(exitLabel),['Target','Target','SL','SL','Time exit','Period end'])
assert.ok($('yearOutput').innerHTML.indexOf('id="yearLog"')<$('yearOutput').innerHTML.indexOf('Trailing stop comparison'))
assert.doesNotMatch($('yearLog').innerHTML,/Exit plan|Signal|Max R/)
assert.match($('yearOutput').innerHTML,/Target \+ SL only/)
const popup=pathView({...entry,end:'2026-01-03',reason:'Gap stop',exit:108,net:8,signal:'2025-12-31',liveSL:116,maxR:3.3},dynamic)
assert.match(popup,/SL hit at ₹108/)
assert.match(popup,/Active SL ₹/)
assert.doesNotMatch(popup,/NaN|undefined/)
console.log('PASS · compact trade log, outcome labels and ATR stop detail')
for(const entryPrice of [100,250,5000]){
 const plan=trail.Lab.signal({c:entryPrice,checks:{volume:true},pivot:1,v:3},{rule:'volume',stop:'fixed',volume:1,size:2,rr:2})
 assert.equal(plan.sl,entryPrice*.98)
 assert.equal(plan.target,entryPrice*1.04)
 for(const mode of ['off','be','step','two','adaptive']){
  assert.equal(trail.Lab.nextStop(plan,.98,mode,plan.sl,{low3:entryPrice,atr:1}),plan.sl)
  assert.ok(trail.Lab.nextStop(plan,3,mode,plan.sl,{low3:entryPrice,atr:1})>=plan.sl)
 }
}
console.log('PASS · fixed 2% SL and 4% target at 1:2, unchanged stop below 1R')

// Trading sessions skip weekends. Calendar deadlines clamp at month end.
const {Lab,holdConfig}=runInNewContext(read('research')+';'+read('year')+';({Lab,holdConfig})')
assert.equal(Lab.monthEndDate('2024-01-31',1),'2024-02-29')
assert.equal(Lab.monthEndDate('2026-01-31',1),'2026-02-28')
assert.equal(Lab.monthEndDate('2026-11-30',3),'2027-02-28')
const dates=Array.from({length:105},(_,i)=>new Date(Date.UTC(2026,0,29+i)))
 .filter(d=>![0,6].includes(d.getUTCDay())).map(d=>d.toISOString().slice(0,10))
const book=new Map(dates.map((date,i)=>[date,[{s:'A',prev:dates[i-1],b:day(date,100,101,99,100),
 f:i?null:{date,c:100,pivot:95,v:3,checks:{volume:true}}}]]))
const simulate=(key,range=dates)=>Lab.simulate({book},range,{...cfg,...holdConfig(key),slip:0}).trades[0]
for(const n of [5,9,21])assert.equal(simulate(n).end,dates[n])
for(const [key,end] of [['1m','2026-03-02'],['2m','2026-03-30'],['3m','2026-04-30']]){
 const t=simulate(key)
 assert.equal(t.end,end)
 assert.equal(t.reason,'Time')
}
assert.equal(simulate('3m',dates.slice(0,25)).reason,'Period end')
book.get('2026-03-02')[0].b.h=115
assert.equal(simulate('1m').reason,'Target')
book.get('2026-03-02')[0].b.l=90
assert.equal(simulate('1m').reason,'Stop')
$('quickHold').value='2m'
await $('compareHold').onclick()
const report=$('yearOutput').innerHTML
assert.match(report,/Holding period comparison/)
for(const name of ['5 sessions','9 sessions','21 sessions','1 month','2 months ✓','3 months'])assert.ok(report.includes(name),name)
assert.doesNotMatch(report,/NaN|null sessions|undefined sessions/)
console.log('PASS · six holding windows, holiday rollover, expiry priority and comparison')
const outcome=runInNewContext(read('year')+';tradeOutcomeLabel')
assert.equal(outcome(run.trades[0]),'Target HIT · Day 1')
assert.equal(outcome({reason:'Gap target',age:2}),'Target HIT · Day 2')
assert.equal(outcome({reason:'Stop',age:1}),'SL')
assert.equal(outcome({reason:'Time',age:1}),'Time exit')
console.log('PASS · day-one target, gap, stop and time exit labels')
