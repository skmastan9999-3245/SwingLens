import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const queue=[]
const mount=runInNewContext(readFileSync('public/year15.js','utf8')+';renderTradePages',{requestAnimationFrame:f=>queue.push(f)})
const trades=Array.from({length:4387},(_,i)=>'Stock'+i)
const controls={},status={},body={isConnected:true,insertAdjacentHTML(_,html){this.html+=html}}
const host={querySelector:q=>q==='tbody'?body:q==='.tradeControls'?controls:status}
const table=(_,rows)=>{body.html=rows.map(([v])=>'<tr><td>'+v+'</td></tr>').join('');return body.html}
const row=(v,i)=>[v+'-'+i]
const click=go=>controls.onclick({target:{dataset:{go}}})
const flush=()=>{while(queue.length)queue.shift()()}
mount(host,trades,table,[],row)
assert.match(host.innerHTML,/1–200 of 4,387/)
click('next')
assert.match(body.html,/^<tr><td>Stock200-200</)
click('last')
assert.match(host.innerHTML,/4,201–4,387/)
assert.equal(body.html.match(/<tr>/g).length,187)
click('prev')
assert.match(body.html,/Stock4000-4000/)
click('first')
controls.onchange({target:{value:'12'}})
assert.match(body.html,/Stock2200-2200/)
click('toggle');flush()
assert.equal(body.html.match(/<tr>/g).length,4387)
assert.match(body.html,/Stock4386-4386/)
click('toggle')
assert.match(host.innerHTML,/2,201–2,400/)
click('toggle');click('toggle');flush()
assert.equal(body.html.match(/<tr>/g).length,200)
mount(host,trades.slice(0,200),table,[],row)
assert.doesNotMatch(host.innerHTML,/Show all/)
mount(host,[],table,[],row)
assert.match(host.innerHTML,/No trades/)
console.log('PASS · 4,387 rows, page navigation, trace indices, show all, cancel, empty and single-page results')
