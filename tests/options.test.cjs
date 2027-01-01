const assert=require('node:assert/strict')
const m=require('vm').runInNewContext(require('fs').readFileSync('runner/web/option-model.js','utf8')+'\nOptionModel')
const cfg={capital:100000,risk:1,limit:2000,stop:10,lot:50,fee:0,slip:0}
assert.equal(m.plan(100,cfg).qty,100)
assert.equal(m.plan(100,cfg,1600),null)
assert.equal(m.plan(100,{...cfg,lot:0}),null)
assert.equal(m.plan(100,{...cfg,fee:50,slip:.1}).lots,1)
const a=m.plan(100,{...cfg,trail:true})
assert.equal(m.step(a,100,115,92,110),undefined)
assert.equal(a.sl,105)
assert.deepEqual(Array.from(m.step(a,87,95,80,90)),[87,'Gap stop'])
assert.equal(m.regime(-1,-1),'Long unwinding')
assert.equal(m.regime(1,null),'—')
const contract={side:'PE',ltp:60,bid:59,ask:60,volume:200,strike_price:101}
assert.equal(m.nearest([contract,{...contract,strike_price:100,bid:50}],100,'PE'),contract)
const t=Date.UTC(2026,9,5,3,45)/1000
const b=Array.from({length:16},(_,i)=>[t+300*i,100,102,99,101,500,500])
b[3]=[t+900,101,107,100,105,800,600]
const p=b.map((r,i)=>[r[0],80,96,75,80+i,400,10+i])
p[4]=[t+1200,100,130,85,90,100,18]
const events=m.series(b,p,'CE',0)
assert.equal(events[3].signal,true)
assert.equal(m.series(b,p,'PE',0)[3].signal,false)
assert.equal(m.series(b,p,'CE',2)[3].signal,true)
assert.equal(m.series(b,p.map(r=>r.slice(0,6)),'CE',2)[3].signal,false)
for(let i=0;i<7;i++)assert.deepEqual(m.series(b,p,'CE',i).slice(0,8),m.series(b.slice(0,8),p.slice(0,8),'CE',i))
const result=m.replay(events,cfg)
assert.equal(result.trades[0].entry,100)
assert.equal(result.trades[0].reason,'Stop')
assert.equal(result.equity,-1000)
assert.equal(result.drawdown,1000)
assert.equal(m.replay(m.series(b,p.filter((_,i)=>i!==4),'CE',0),cfg).trades.length,0)
console.log('Option model passed')

const now=Date.UTC(2027,0,1,5,0)/1000,expiry=String(now+3*86400)
const row={...contract,side:'CE',gamma:.002,lot:50,strike_price:25000}
const args={now,expiry,row,quote:[now,70,false],spot:[now,25030,false],
 chain:{root:'NSE:NIFTY50-INDEX',at:now,expiries:[{id:expiry}],rows:[row,{...row,gamma:.0021}]},
 samples:[[now-60,25000,60]],premium:[1,1,1,2].map((v,i)=>[now-(4-i)*300,55,65,50,60,v]),
 history:[],cfg:{...cfg,limit:1500}}
const blast=m.gammaPlan(args).trade
assert.equal(blast.qty,50)
assert.equal(m.gammaPlan({...args,row:{...row,lot:60}}).trade,undefined)
assert.equal(m.gammaPlan({...args,history:[{t:now-600,pnl:-600}]}).trade,undefined)
assert.equal(blast.sl,61.6)
assert.equal(m.gammaExit(blast,now,58)[1],'Gap stop')
assert.equal(m.gammaExit(blast,now,92)[1],'Target')
assert.equal(m.gammaExit({...blast,t:now},now+285*60,68)[1],'Time exit')
for(const override of [{quote:[now-6,70,false]},{spot:[now,25030,true]},{row:{...row,gamma:null}},
 {row:{...row,lot:200}},{history:[{gamma:true,t:now-10,pnl:2}]},{history:[{t:now,pnl:-1450}]},
 {history:[1,2].map(i=>({t:now-i*400,gamma:true,pnl:1}))},{premium:[]},{samples:[]}])
 assert.equal(m.gammaPlan({...args,...override}).trade,undefined)
const pe={...row,side:'PE'}
assert(m.gammaPlan({...args,spot:[now,24970,false],row:pe,chain:{...args.chain,rows:[pe,pe]}}).trade)
console.log('Gamma paper filters, limits and exits passed')

// 09:36 closes through the prior 5m high. Entry must wait until 09:37.
const start56=Date.UTC(2026,11,29,3,45)/1000
const session={date:'2026-12-29',under:[],legs:[25000,25050].map(strike=>({strike,side:'CE',s:String(strike),bars:[]}))}
for(let i=0;i<40;i++){
 const t=start56+i*60,x=i<21?25000:25035
 session.under.push([t,x,x,x,x,0])
 for(const leg of session.legs){
  const c=i<21?60:i===21?70:72
  leg.bars.push([t,c,c+1,c-1,c,i>=15&&i<20?200:100,leg.strike===25000?.002:.001])
 }
}
const testReplay=()=>m.gammaReplay(session,cfg)
const opt=session.legs[0].bars
assert.equal(testReplay().unresolved,'25000')
opt[25][2]=100
const replayed=testReplay().trades[0]
assert.equal(replayed.entry,72)
assert.equal(replayed.t,start56+22*60)
assert.equal(replayed.reason,'Target')
assert.equal(replayed.returns[0],0)
assert(replayed.max10>38)
opt[25][3]=50
assert.equal(testReplay().trades[0].reason,'Stop')
opt[25][5]=0
assert.equal(testReplay().trades.length,0)
assert.equal(testReplay().unresolved,'25000')
opt[21][6]=null
assert.equal(testReplay().events.length,0)
assert.equal(m.gammaStats([{pnl:100,returns:[]},{pnl:-80,returns:[]}]).dd,80)
console.log('Gamma history gaps, next open, stop-first and outcomes passed')
