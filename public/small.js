// Each rule has its own independent book. Only the next open can fill a signal.
async function smallStudy(signal,progress,out,table,getSectors,pages){
 progress('Reading small-cap membership and filing dates…')
 const [events,universe,industry,index]=await Promise.all([
  fetch('/small-events.json',{signal}).then(r=>r.json()),
  fetch('/api/smallcaps',{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])}).then(r=>r.json()).catch(()=>({})),
  getSectors(),archiveFile('index.json',signal,true)])
 const days=[...new Set(JSON.parse(index).dates)].filter(d=>d>='2024-12-09'&&d<='2026-12-28').sort()
 if(days.length<460)throw Error('Incomplete archive for the two-year study.')
 const full=Object.keys(universe).length>=240
 const names=full?Object.keys(universe):Object.keys(events)
 const symbols=[...new Set([...names,...industry.m.keys(),'NIFTYBEES'])]
 const raw=await readSessions(days,signal,n=>progress('Small caps · NSE daily files '+n+' / '+days.length,n,days.length),symbols,true)
 const series=new Map(),sectors=new Map([...industry.m,...Object.entries(universe)])
 for(const [s,m] of raw)series.set(s,normalizeBars(s,[...m.values()].sort((x,y)=>x.date.localeCompare(y.date))))
 const dates=new Map(days.map((d,i)=>[d,i]))
 const groups=new Map(),benchmark=new Map()
 for(const [s,a] of series){
  const name=sectors.get(s)
  if(!name&&s!=='NIFTYBEES')continue
  for(let i=20;i<a.length;i++){
   const d=a[i].date
   if(a[i-20].date!==days[dates.get(d)-20])continue
   const v=a[i].c/a[i-20].c
   if(s==='NIFTYBEES'){benchmark.set(d,v);continue}
   const k=name+d
   if(!groups.has(k))groups.set(k,[])
   groups.get(k).push([s,v])
  }
 }
 const labels=['Pre-earnings rally','Results pullback','RSI recovery','Delivery accumulation','Sector leader','EPS surprise','Gap reclaim','Pullback + higher close']
 const setups=labels.map(()=>[]),coverage=labels.map(()=>new Set())
 let tested=0,filings=0,notices=0,forecasts=0,delivery=0,skipped=0
 for(const s of names){
  const a=series.get(s)
  if(!a||a.length<32)continue
  tested++
  const add=(k,i,event='',until='')=>{
   if(!a[i]||a[i].date<'2025-01-01'||!a[i+1]||a[i+1].date!==days[dates.get(a[i].date)+1])return
   if(until&&a[i+1].date>=until)return
   setups[k].push({s,i,event,until})
  }
  for(const e of events[s]?.filings||[]){
   const j=a.findIndex(b=>b.date>=e.date),t=a.findIndex(b=>b.date>e.date)
   if(j<1||t<1||t+9>=a.length||a[t].date!==days.find(d=>d>e.date))continue
   filings++
   if(e.notice){
    notices++;coverage[0].add(s)
    for(let i=j-11;i<=j-6;i++){
     if(i<20||a[i].date<e.notice||dates.get(a[j].date)-dates.get(a[i].date)!==j-i)continue
     if(a[i].v>=1.5*mean(a.slice(i-20,i).map(b=>b.v))&&a[i].c>a[i-1].c){add(0,i,e.date,e.date);break}
    }
   }
   if(e.estimate>0){
    forecasts++;coverage[5].add(s)
    if(e.actual>=1.05*e.estimate)add(5,t-1,e.date)
   }
   if(!(e.growth>=10))continue
   for(const k of [1,6,7])coverage[k].add(s)
   let peak=a[t-1].c,armed=false,done=false,gap=false
   for(let i=t;i<t+10;i++){
    const b=a[i],p=a[i-1]
    peak=Math.max(peak,b.c)
    const dd=1-b.c/peak
    if(!gap&&b.o<=p.c*.98&&b.c>p.h){add(6,i,e.date);gap=true}
    if(dd>.15)done=true
    if(done)continue
    if(armed&&b.c>p.c){add(7,i,e.date);done=true}
    else if(!armed&&dd>=.05){add(1,i,e.date);armed=true}
   }
  }
  let up=0,down=0,rsi=50
  for(let i=1;i<a.length;i++){
   const b=a[i],p=a[i-1],change=b.c-p.c,prev=rsi
   up=(i<=14?up:up*13/14)+Math.max(change,0)/14
   down=(i<=14?down:down*13/14)+Math.max(-change,0)/14
   rsi=up+down?100*up/(up+down):50
   if(i<20||b.date<'2025-01-01'||a[i-20].date!==days[dates.get(b.date)-20])continue
   coverage[2].add(s)
   if(prev<30&&rsi>=30)add(2,i)
   const w=a.slice(i-20,i+1)
   if(w.every(b=>b.delivery>0)){
    delivery++;coverage[3].add(s)
    const last=w.slice(-3)
    if(mean(last.map(x=>x.delivery))>=1.5*mean(w.slice(0,-3).map(x=>x.delivery))&&
       Math.max(...last.map(x=>x.c))/Math.min(...last.map(x=>x.c))<=1.03&&b.c>p.c)add(3,i)
   }
   const g=groups.get(sectors.get(s)+b.date),base=benchmark.get(b.date)
   if(g?.length>=5&&base){
    coverage[4].add(s)
    if(b.c<=p.c||p.c>Math.max(...w.slice(0,-1).map(x=>x.c))*.95)continue
    const peers=g.filter(x=>x[0]!==s).map(x=>x[1]).sort((x,y)=>x-y)
    const median=(peers[Math.floor(peers.length/2)]+peers[Math.floor((peers.length-1)/2)])/2
    if(median>base&&b.c/w[0].c>median)add(4,i)
   }
  }
 }
 const rows=[]
 for(const target of [5,7.5,10])for(const [k,list] of setups.entries()){
  const busy=new Map()
  for(const {s,i,event,until} of list.sort((x,y)=>x.i-y.i)){
   if(busy.get(s)>i)continue
   const a=series.get(s),first=a[i+1],entry=first.o,stop=entry*.95,limit=entry*(1+target/100)
   const end=until?a.findIndex(x=>x.date>=until)-1:i+10
   if(!a[end]||dates.get(a[end].date)-dates.get(first.date)!==end-i-1){skipped++;continue}
   for(let j=i+1;j<=end;j++){
    const b=a[j]
    const exit=b.o<=stop||b.o>=limit?b.o:b.l<=stop?stop:b.h>=limit?limit:j===end?b.c:null
    if(exit===null)continue
    rows.push({k,target,s,event,signal:k===5?event:a[i].date,start:first.date,entry,stop,limit,end:b.date,exit,reason:exit<=stop?'SL':exit>=limit?'Target HIT':'Time',net:100*(exit/entry-1)-.30})
    busy.set(s,j);break
   }
  }
 }
 const fmt=x=>x===null?'—':(x>0?'+':'')+x.toFixed(2)+'%'
 const avg=t=>t.length?mean(t.map(x=>x.net)):null
 const count=(t,r)=>t.filter(x=>x.reason===r).length
 const summary=[]
 for(const [k,label] of labels.entries())for(const target of [5,7.5,10]){
  const t=rows.filter(x=>x.k===k&&x.target===target)
  summary.push([label,target+'%',coverage[k].size,new Set(t.map(x=>x.s)).size,t.length,count(t,'Target HIT'),count(t,'SL'),count(t,'Time'),t.length?(100*t.filter(x=>x.net>0).length/t.length).toFixed(1)+'%':'—',fmt(avg(t)),...['2025','2026'].map(y=>fmt(avg(t.filter(x=>x.start.startsWith(y)))))])
 }
 const head=['Setup','Target','Covered stocks','Traded','Entries','Target HIT','SL','Time','Win %','Mean net','2025','2026']
 const fields=['Setup','Target %','Stock','Filing','Signal','Entry date','Entry','SL','Target','Exit date','Exit','Outcome','Net %']
 const cells=x=>[labels[x.k],x.target,x.s,x.event,x.signal,x.start,x.entry.toFixed(2),x.stop.toFixed(2),x.limit.toFixed(2),x.end,x.exit.toFixed(2),x.reason,x.net.toFixed(4)]
 out.innerHTML='<section id="smallResult"><div class="row"><h2>Small-cap reversals</h2><button id="smallSave">Export trades</button><button id="smallSummary">Export comparison</button></div><p>Jan 2025 – '+days.at(-1)+' · '+tested+' / '+names.length+' stocks · '+(full?'Current Nifty Smallcap 250':'December 2026 Smallcap 250 sample · full index feed unavailable')+'</p><p>'+filings+' filings · '+notices+' with notice dates · '+forecasts+' with EPS pairs · '+delivery+' delivery windows · '+skipped+' incomplete windows across variants excluded</p><div class="row"><label>Target <select id="smallTarget"><option>10%</option><option>7.5%</option><option>5%</option></select></label><b>5% SL · 10 sessions max · 0.30% friction</b></div><div id="smallStats"></div><details><summary>Rules, sources and limitations</summary><p>Separate study with fixed settings. Signals at close, next open entry. Opening gaps fill at open. SL first on ambiguous bars. One position per stock per variant. Returns are per trade. Time exits use the last close. Missing inputs never count as losses.</p><ol>'+
 ['After meeting notice, enter 5–10 sessions before results on a rising close with ≥1.5× prior 20-day volume. Exit before results. Actual meeting dates used, rescheduling may bias results.',
 'PAT growth ≥10% YoY. Within ten sessions after filing, first close 5–15% below highest close since result day.',
 'Wilder RSI(14) crosses back above or to 30.',
 'Three-day mean delivered shares ≥1.5× previous 18-day mean, close range ≤3%, higher close. Buyer identity unknown.',
 '20-day return beats median of ≥4 industry peers, which beats NIFTYBEES. Prior close ≥5% below recent closing peak, then a higher close.',
 'Reported EPS ≥1.05× positive historical forecast. Next session after filing. Forecast snapshots may have been revised.',
 'PAT growth ≥10%, open ≥2% below prior close and close above prior high within ten sessions.',
 'Same pullback as rule 2, then first higher close within the window. A fall beyond 15% disqualifies the setup.'].map(r=>'<li>'+r+'</li>').join('')+
 '</ol><p>EkDost NSE daily data · '+industry.source+' · moizz filing dates may lag first release · NSE notices · Investing.com EPS pairs. Current membership and partial corporate action coverage can bias results. Year columns group by entry year. No independent validation.</p><a href="/small-events.json" target="_blank">Filing dates and sources</a></details><div class="row"><h3>Trades</h3><select id="smallFilter" aria-label="Setup"><option value="">All setups</option>'+labels.map((l,k)=>'<option value="'+k+'">'+l+'</option>').join('')+'</select></div><div id="smallTrades"></div></section>'
 const draw=()=>{
  const target=$('smallTarget').value,filter=$('smallFilter').value
  $('smallStats').innerHTML=table(head,summary.filter(r=>r[1]===target).map(r=>r.map((v,i)=>i>=9&&v!=='—'?'<strong style="color:'+(parseFloat(v)>0?'#047454':'#b92842')+'">'+v+'</strong>':v)))
  const t=rows.filter(x=>x.target+'%'===target&&(!filter||+filter===x.k)).sort((x,y)=>y.start.localeCompare(x.start))
  pages($('smallTrades'),t,table,fields,x=>cells(x))
 }
 $('smallFilter').onchange=$('smallTarget').onchange=draw
 $('smallSave').onclick=()=>download('Smallcap-trades.csv',[fields,...rows.map(cells)].map(r=>r.join(',')).join('\n'))
 $('smallSummary').onclick=()=>download('Smallcap-summary.csv',[head,...summary].map(r=>r.join(',')).join('\n'))
 draw()
}
