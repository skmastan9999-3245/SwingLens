import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const {Lab,Portfolio,holdConfig}=runInNewContext(['research','portfolio','year'].map(f=>readFileSync('public/'+f+'.js','utf8')).join('\n;')+';({Lab,Portfolio,holdConfig})')
const bars=Array.from({length:90},(_,i)=>new Date(Date.UTC(2026,9,i+1))).filter(d=>d.getUTCDay()%6).slice(0,56).map((d,i)=>({date:d.toISOString().slice(0,10),o:90+i/6,c:90.1+i/6,l:89+i/6,h:100,v:2000}))
Object.assign(bars[49],{o:99,c:104,l:98,h:105,v:4100})
Object.assign(bars[50],{o:105,h:106,l:98,c:102,v:1000})
const ctx={reports:new Map(),index:new Map()},cfg={rule:'seri',stop:'fixed',size:5,rr:3,volume:1.5,slip:0,cost:.2,risk:1,days:5,capital:1000000,slots:10}
const f=Lab.features('X',bars,49,ctx)
const hit=Lab.signal(f,cfg)
assert.equal(hit.level,100);assert.equal(hit.target,119.60000000000001)
assert(!Lab.signal(f,{...cfg,volume:3}))
assert.equal(Lab.studyMean('2026-07-23'),null)
assert.equal(Lab.studyMean('2026-07-24').n,3)
assert.equal(Lab.studyMean('2026-12-10').n,16)
assert.equal(Lab.studyMean('2026-12-11').sl.toFixed(2),'7.12')
assert.equal(Lab.studyMean('2026-12-11').target.toFixed(2),'14.25')
assert.equal(holdConfig('12m').months,12)
const late=structuredClone(bars);late[50].h=1200
assert.deepEqual(Lab.features('X',late,49,ctx),f)
const ds=Lab.dataset([{s:'X',a:bars}],ctx),pool=new Map()
Portfolio.collect(pool,ds,ds.dates[0],cfg)
const j=Portfolio.run(pool,ds.dates,cfg,cfg)
assert.equal(j.length,3);assert.equal(j[0].n,1);assert(j[0].ret<0)
const line='X,2026-11-01,mid,20,19,0.4,1,yes,yes,orders'
const reviews=Portfolio.parse(Portfolio.header+'\n'+line)
assert.throws(()=>Portfolio.parse(Portfolio.header+'\n'+line+'\n'+line))
assert.equal(Lab.reviewAt({reviews},'X','2026-11-01'),null)
assert.equal(Lab.reviewAt({reviews},'X','2027-06-01'),null)
assert(Lab.approved(Lab.reviewAt({reviews},'X','2026-11-02')))
assert(!Lab.approved({...reviews.get('X')[0],cash:0}))
const review=reviews.get('X')[0],f0={...f,review,checks:{growthVcp:true}}
const fake=new Map([...ds.book].map(([d,v])=>[d,v.map(r=>({...r,f:d===f.date?f0:r.f}))]))
let result=Lab.simulate({book:fake},ds.dates,{...cfg,slots:1,risk:10,split:true,rule:'growthVcp'})
assert.equal(result.wallets[1],500000);assert(result.trades[0].paid<=500000)
console.log('PASS · Seri trigger, sample dates, average levels, portfolio, dated reviews, capital split and twelve months')
