import test from 'node:test'
import assert from 'node:assert/strict'
import {createGrowthScreen,priceProfile} from '../src/growthScreen.js'
import {shift} from '../src/research.js'
const bars=Array.from({length:300},(_,i)=>{
 const c=100+i*.4
 return {date:shift('2025-01-01',i),o:c,h:c+1,l:c-1,c,v:1000000}
})
test('independent growth scan qualifies only latest-date sufficiently liquid uninterrupted equity history',()=>{
 const end=bars.at(-1).date,screen=createGrowthScreen(end)
 screen.add({'NSE:QUALIFY-EQ':bars,'NSE:OLDER-EQ':bars.slice(0,-1),'NSE:SHORT-EQ':bars.slice(-20),'NSE:NIFTY50-INDEX':bars},false)
 screen.add({'NSE:QUALIFY-EQ':bars,'NSE:EMPTY-EQ':[]},false)
 const r=screen.finish()
 assert.equal(r.tested,4);assert.equal(r.eligible,1);assert.equal(r.older,1);assert.equal(r.insufficient,1)
 assert.equal(r.empty,1);assert.deepEqual(r.rows.map(r=>r.symbol),['NSE:QUALIFY-EQ'])
})
test('discontinuity prevents false qualification; low liquidity fails',()=>{
 const broken=bars.map((b,i)=>i===250?{...b,o:b.o*2,h:b.h*2}:b)
 assert.equal(priceProfile('NSE:TEST-EQ',broken).eligible,false)
 assert.equal(priceProfile('NSE:LOW-EQ',bars.map(b=>({...b,v:10}))).qualifies,false)
})
