// Run the screen's own event handlers with synthetic candles and a sentinel broker.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createContext,runInContext} from 'node:vm'
const noop=()=>{}
const elements=new Map()
function element(id){
 if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',value:'',selectedIndex:0,selectedOptions:[{textContent:'Holding above'}],classList:{toggle:noop,remove:noop},style:{},setAttribute:noop,addEventListener:noop,insertAdjacentHTML:noop,replaceChildren:noop})
 return elements.get(id)
}
const dates=Array.from({length:120},(_,i)=>new Date(Date.UTC(2026,11,24-119+i)).toISOString().slice(0,10))
const archive=new Map(dates.map((d,i)=>[d.split('-').reverse().join(''),[
 'Symbol,Date,Open,High,Low,Close,Volume',
 'TEST,'+d+','+(i===49?'20,26,20,26,300':'20,22,19,21,100')
].join('\n')]))
let invalid=false
async function request(path){
 if(path.endsWith('corpactions.csv'))return new Response('')
 if(path.endsWith('index.json'))return Response.json({dates:invalid?[]:dates})
 const key=path.match(/_(\d{8})\.csv$/)?.[1]
 assert(archive.has(key),'Unexpected broker or archive call')
 return new Response(archive.get(key))
}
const original={name:'FYERS',controller:new AbortController(),verified:Date.now(),stream:{terminate(){assert.fail('Worker stopped')}},record:{id:'test'},requested:Array.from({length:7},(_,i)=>'SYM'+i)}
const sandbox=createContext({original,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,setInterval:noop,fetch:request,
 document:{createElement:()=>element('tag'),getElementById:element,querySelector:element,querySelectorAll:()=>[],addEventListener:noop},
 window:{addEventListener:noop},navigator:{onLine:true},localStorage:{getItem:noop},sessionStorage:{getItem:noop,removeItem:()=>assert.fail('Session forgotten')},location:{origin:'https://example.com'},detail:noop,expanded:false,cursor:null,shortDate:d=>d,resetMinutes:noop})
const run=s=>runInContext(s,sandbox)
for(const name of ['engine','research','app','lists','intraday','reconnect','breakouts','closing','market']){
 const code=await readFile('public/'+name+'.js','utf8')
 run(name==='market'?code.slice(0,code.lastIndexOf('const params=new URLSearchParams(location.search)')):code)
}
run(`
 const candles=Array.from({length:60},(_,i)=>({date:'2026-12-24',o:26,h:28,l:25,c:27,v:3965.25}))
 candles[24].h=35.79
 candles[42].date='2026-12-01';candles[42].h=30.50
 Object.assign(candles[59],{o:27.43,h:32.91,l:26.81,c:32.91,v:225044})
 const x={...analyse(['SUPREME',candles]),aFull:candles}
 const quiet={...analyse(['OTHER',candles.slice(0,-1)]),aFull:candles.slice(0,-1)}
 active={rule:'volume',volume:1.5,rr:2,stop:'atr',size:2}
 session=original;mode='FYERS';busy=false
 rows=original.requested.map(s=>({...x,s}))
 archived=Array.from({length:2464},(_,i)=>({...i<34?x:quiet,s:'SYM'+i}))
 received.archive=Date.now()
 const origRows=rows,origArchive=archived
 const activeRadar=radar={ids:['SYM1'],universe:new Set(['SYM1']),pos:1}
 hits.set('SYM1',rows[1]);alarm=true
 switchTab(false,false,true)
`)
assert.equal(run("calc(x).highDate"),'2026-12-01')
assert.equal(run("calc(x).delta.toFixed(2)"),'7.90')
assert.equal(run("x.vol.toFixed(2)"),'56.75')
assert(run("calc(x).strong&&calc(x).position===100"))
assert.equal(run('shown.length'),34)
assert.equal(run('breakBase().length'),2464)
run("fillSymbols('FYERS',original.requested)")
const size=()=>run("readSymbols('FYERS').length")
assert.equal(size(),34)
element('useCurrent').onclick()
assert.equal(size(),7)
element('useMatches').onclick()
assert.equal(size(),34)
await element('useAll').onclick({currentTarget:element('useAll')})
assert.equal(size(),2464)
element('scopeList').onclick()
assert.equal(run('shown.length'),7)
element('q').value='MISSING'
run('render()')
assert.equal(element('showList').hidden,true)
element('q').value='';run('render()')
assert.equal(run('shown.length'),7)
element('breakFilter').selectedIndex=0
element('scopeScan').onclick()
assert.equal(run('shown.length'),1)
await element('scopeNse').onclick()
element('breakFilter').selectedIndex=1
run('render()')
assert.equal(run('shown.length'),34)
run("fillSymbols('FYERS',original.requested)")
assert.equal(size(),34)
element('breakFilter').selectedIndex=0
run('render()')
function intact(){
 assert(run('session===original && !session.controller.signal.aborted && session.stream && radar===activeRadar && alarm && hits.size===1 && origRows===rows && origArchive===archived && loadID===0'))
 assert.equal(Number(element('badge').textContent),34)
}
for(const key of ['repeat','repeatStrong']){
 await element(key).onclick()
 assert.match(element('results').innerHTML,/Completed trades/)
 assert.match(element('results').innerHTML,/NSE replay · 1 eligible/)
 assert.equal(run('replayData.rows[0].aFull.length'),120)
 intact()
}
await element('run').onclick()
intact()
invalid=true
await element('repeat').onclick()
assert.match(element('results').textContent,/Replay unavailable/)
intact()
invalid=false
const pending=element('repeatStrong').onclick()
run('switchTab(false,false,true)')
await pending
assert(run('breaking && !testing && !replayPending'))
intact()
console.log('PASS · SUPREME thresholds, 34/2464 results, 7 FYERS symbols, full list, live scan, both replays, rerun, failure and cancel preserve the session.')

// Full market screen remains separate from the saved seven-symbol broker list.
run(`
 radar=null
 session={name:'FYERS',market:'closed',controller:new AbortController(),ids:rows.map(x=>x.s),byId:new Map(rows.map(x=>[x.s,x]))}
 archived.extra=[{...screenQuote('IPO',candles.slice(-1)),aFull:candles.slice(-1)}]
 attachScreen(session,archived)
 switchTab(false)
`)
assert.equal(run('rows.length'),7)
assert.equal(run('shown.length'),2465)
assert.equal(run('streamIDs(session).length'),100)
assert.equal(run('streamIDs({...session,prime:true}).length'),2465)
assert.equal(element('more').style.display,'none')
run("selected=shown[4].s;rowAnchor={s:selected,index:4};session.byId.get(selected).score=-2;render()")
assert(run("shown[4].s===selected && shown.filter(r=>r.s===selected).length===1"))
element('stocks').scrollTop=123000
element('stocks').onscroll()
assert.match(element('list').innerHTML,/data-s="IPO"/)
assert.doesNotMatch(element('list').innerHTML,/NaN|Infinity/)
element('releaseRow').onclick()
assert(run('shown.at(-1).s===selected'))
console.log('PASS · full market, short listings, virtual scrolling, stable selection and FYERS plan limits')
