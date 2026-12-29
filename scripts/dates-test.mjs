// Date alignment, independent resolutions, and watchlist restoration without an account.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createContext,runInContext} from 'node:vm'
const noop=()=>{},els=new Map(),listeners={},store=new Map()
function element(id){
 if(!els.has(id))els.set(id,{innerHTML:'',value:'',selectedIndex:0,style:{},classList:{toggle:noop,remove:noop,add:noop},append(x){this.children.push(x)},replaceChildren(...kids){this.children=kids},setAttribute:noop,addEventListener:noop,insertAdjacentHTML:noop})
 return els.get(id)
}
const base=Date.parse('2026-12-28T17:05:00+05:30')
class Clock extends Date{static now(){return base}}
const vm=createContext({Date:Clock,URLSearchParams,AbortController,AbortSignal,setTimeout:noop,clearTimeout:noop,setInterval:noop,fetch:async()=>new Response(''),
 document:{createElement:()=>({}),getElementById:element,querySelector:element,querySelectorAll:()=>[],addEventListener:noop},
 window:{addEventListener:(k,f)=>listeners[k]=f},navigator:{onLine:true},localStorage:{getItem:noop},
 sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},location:{origin:'https://example.com'},expanded:false,cursor:null,picked:null,shortDate:d=>d.slice(-2)+' Dec'})
const run=s=>runInContext(s,vm)
for(const name of ['engine','research','app','lists','intraday','reconnect','breakouts','closing','market']){
 const code=await readFile('public/'+name+'.js','utf8')
 run(name==='market'?code.slice(0,code.lastIndexOf('const params=new URLSearchParams(location.search)')):code)
}
run(`
 function detail(x){picked=x}
 const daily=(date,c)=>Array.from({length:60},(_,i)=>({date:today(Date.parse(date)-(59-i)*86400000),o:4251,h:4270,l:4200,c:i===59?c:4251,v:5000}))
 const a=daily('2026-12-24',4251)
 const make=s=>({...analyse([s,a]),aFull:a,id:s})
 archived=[make('BSE'),make('PARAS'),make('OTHER')]
 rows=archived.map(x=>({...x}))
 saved=new Set(['BSE','PARAS'])
 const calls=[]
 api=async(name,info)=>{
  calls.push(info.id)
  return {bars:info.id==='BSE'?daily('2026-12-28',4223.25):a}
 }
 session={name:'FYERS',market:'closed',large:true,controller:new AbortController(),app:'TEST-100',record:{id:'mock'},requested:rows.map(x=>x.s),byId:new Map(rows.map(x=>[x.s,x]))}
 mode='FYERS';busy=false
 switchTab(false,true);selected='BSE';render()
 chooseRange(20);chooseInterval(5)
`)
assert(run('range===1 && intervalMinutes===5'))
run('chooseInterval(5)')
assert(run('range===20 && !intervalMinutes'))
run('chooseRange(5);chooseRange(1)')
assert(run('range===40 && dailyRange===40 && !intervalMinutes'))
run("returnToView({...currentView(),range:1,dailyRange:1,minutes:0});selected='PARAS';render()")
assert(run("range===40 && !intervalMinutes && visibleBars(rows[1]).a.length===40"))
assert(!run("chartTabs(rows[1]).includes('data-days=\"1\"')"))
run("returnToView({...currentView(),range:1,dailyRange:1,minutes:15})")
assert(run("range===1 && intervalMinutes===15 && dailyRange===40"))
assert(run("chartTabs(rows[1]).includes('data-days=\"1\"')"))
run("chooseInterval(0);selected='BSE';render()")
assert(run("range===40 && !intervalMinutes"))
run('chooseRange(40);chooseInterval(15);chooseRange(5);chooseInterval(5);chooseInterval(15);chooseInterval(15)')
assert(run('range===40 && !intervalMinutes'))
run('chooseInterval(5);chooseRange(10);chooseInterval(15);chooseInterval(0)')
assert(run('range===10 && !intervalMinutes'))
run(`chooseInterval(5)
intradayCache.set('BSE:5',{series:minuteSeries([{date:'2026-12-28',time:Date.parse('2026-12-28T15:35:00+05:30'),o:4222,h:4225,l:4219,c:4222.50,v:13096}])})
render()`)
const title=()=>element('source').children.map(x=>x.textContent).join(' ')
assert.match(title(),/Daily · 24 Dec 2026/)
assert.match(title(),/BSE 5m · 28 Dec 15:35 IST/)
await run('reconcileCloses(session)')
assert(run("calls.join(',')==='BSE,PARAS'"))
assert(run("rows[0].c===4223.25 && rows[0].date==='2026-12-28' && chartMinute(rows[0]).c===4222.50"))
assert(run("archived[0].date==='2026-12-24'&&archived[0].c===4251"))
assert.match(title(),/Mixed dates/)
await run('reconcileCloses(session)')
assert.equal(run('calls.length'),2)
run("$('q').value='BSE';render()")
assert.match(title(),/Daily · 28 Dec 2026/)
run("const before=currentView();switchTab(false);resetMinutes();returnToView(before)")
assert(run("fav&&!breaking&&selected==='BSE'&&intervalMinutes===5&&range===1&&$('q').value==='BSE'"))
listeners.pagehide()
const saved=JSON.parse(store.get('swingFYERS4'))
assert.equal(saved.view.watch,true)
assert.equal(saved.view.selected,'BSE')
assert.equal(saved.view.minutes,5)
assert.equal(saved.view.dailyRange,10)
console.log('PASS · 24/28 Dec daily and minute dates, delayed close, archive separation, watchlist reload and interval toggles.')
