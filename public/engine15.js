const mean=a=>a.reduce((x,y)=>x+y,0)/a.length
function ema(a,n){
 let m=mean(a.slice(0,n))
 return a.map((x,i)=>i<n-1?null:i===n-1?m:m+=(x-m)*2/(n+1))
}
function analyse([s,a]){
 const b=a.at(-1),c=b.c,p=a.map(x=>x.c),e=ema(p,20),slow=ema(p,50).at(-1),fast=e.at(-1)
 const vw=a.map((_,i)=>{if(i<19)return null
 const w=a.slice(i-19,i+1)
 return mean(w.map(x=>x.v*(x.avg||(x.h+x.l+x.c)/3)))/mean(w.map(x=>x.v))})
 let d=p.slice(1).map((x,i)=>x-p[i]),wilder=t=>t.slice(14).reduce((m,x)=>(13*m+x)/14,mean(t.slice(0,14)))
 let up=wilder(d.map(x=>Math.max(0,x))),down=wilder(d.map(x=>Math.max(0,-x))),r=up+down?100*up/(up+down):50
 const prev=a.slice(-21,-1),vol=b.v/mean(prev.map(x=>x.v)),high=Math.max(...prev.map(x=>x.h)),v=vw.at(-1)
 let tests=[c>fast&&fast>slow,c>v,r>=50&&r<=70,vol>=1.5,c>high],score=tests.filter(Boolean).length
 return {s,a,c,e,vw,fast,slow,r,vol,high,v,tests,score,change:100*(c/p.at(-2)-1),turn:mean(prev.map(x=>x.c*x.v))/1e7,date:b.date}
}
function parseCSV(raw,map,fallback='',restrict=null){
 const lines=raw.trim().split(/\r?\n/),split=l=>l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(t=>t.replace(/[",]/g,'').trim())
 let h=split(lines.shift()).map(t=>t.toUpperCase().replace(/[^A-Z]/g,'')),idx=(...keys)=>h.findIndex(k=>keys.includes(k))
 let S=idx('SYMBOL','TICKER','TCKRSYMB'),D=idx('DATE','DATEOFTRADE','TIMESTAMP','TRADDT','DATETIME'),O=idx('OPEN','OPENPRICE','OPNPRIC'),H=idx('HIGH','HIGHPRICE','HGHPRIC'),L=idx('LOW','LOWPRICE','LWPRIC'),C=idx('CLOSE','CLOSEPRICE','CLSPRIC'),V=idx('VOLUME','TTLTRDQNTY','TOTTRDQTY','TTLTRADGVOL','TOTALTRADEDQUANTITY'),A=idx('AVGPRICE','VWAP'),T=idx('SERIES','SCTYSRS'),delivery=idx('DELIVQTY','DELIVERABLEQUANTITY')
 if(Math.min(D,O,H,L,C,V)<0)throw Error('Check the CSV headers against the template.')
 let skipped=0
 for(let line of lines){
 if(restrict&&S===0&&!restrict.has(line.split(',',1)[0].trim().replaceAll('"','').toUpperCase()))continue
 let f=split(line)
 if(T>=0&&f[T]!=='EQ')continue
 let s=(f[S]||fallback).toUpperCase(),dt=(f[D]||'').split('T00:')[0],m=dt.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
 if(m)dt=m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')
 let time=Date.parse(dt+' UTC');if(!isFinite(time))time=Date.parse(dt)
 let o=+f[O],h=+f[H],l=+f[L],c=+f[C],v=+f[V],avg=+f[A]
 if(!/^[A-Z0-9&._-]{1,35}$/.test(s)||!isFinite(time)||!(v>0&&l>0&&h>=Math.max(o,c)&&l<=Math.min(o,c)&&isFinite(h+v))){skipped++;continue}
 let date=new Date(time).toISOString().slice(0,10)
 if(!map.has(s))map.set(s,new Map())
 map.get(s).set(date,{date,o,h,l,c,v,delivery:+f[delivery]>0?+f[delivery]:null,avg:avg>=l&&avg<=h?avg:null})
 }
 return skipped
}
function prepare(map){
 let rows=Array.from(map,([s,m])=>[s,[...m.values()].sort((x,y)=>x.date.localeCompare(y.date))]).filter(x=>x[1].length>=50)
 if(!rows.length)throw Error('No symbol has 50 valid daily candles. Check dates, headers and volume.')
 return rows.map(([s,a])=>[s,normalizeBars(s,a)]).map(([s,a])=>({...analyse([s,a.slice(-100)]),aFull:a}))
}
if(typeof module!=='undefined')module.exports={parseCSV,prepare,analyse}
function backtest(rows,min,days,cost,rule="score",n=20){
 let trades=[]
 for(let {a,s} of rows){
 for(let i=49;i+1+days<a.length;i++){
 if(rule!=="score"&&a[i].c<=Math.max(...a.slice(i-n,i).map(b=>b.h)))continue
 let x=analyse([s,a.slice(Math.max(0,i-99),i+1)])
 if(rule==="strong"?!breakoutData(x,n).strong:rule==="break"?!breakoutData(x,n).holding:x.score<min)continue
 let entry=a[i+1],exit=a[i+1+days]
 trades.push({s,signal:a[i].date,score:x.score,start:entry.date,end:exit.date,buy:entry.o,sell:exit.o,net:(exit.o/entry.o-1)*100-cost})
 i+=days
 }}
 return trades.sort((a,b)=>b.end.localeCompare(a.end,undefined,{numeric:true}))
}
if(typeof module!=='undefined')module.exports.backtest=backtest

// Prices and trading volumes should represent the same share unit on both sides of an ex-date.
const changes=new Map([['KMEW',new Map([['2025-12-22',2],['2026-11-06',5]])]])
function captureActions(csv){
 for(const line of csv.split(/\r?\n/)){
  const [s,day,subject]=line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(v=>v.replaceAll('"','').trim())
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!subject||/demerger/i.test(subject))continue
  const bonus=/bonus/i.test(subject)&&subject.match(/(\d+)\s*[:/]\s*(\d+)/)
  if(!bonus&&!/split|sub.?division|consolidation/i.test(subject))continue
  const m=bonus||subject.match(/from\s*(?:rs\.?|re\.?|₹|inr)?\s*(\d+(?:\.\d+)?)[^0-9]*?\bto\s*(?:rs\.?|re\.?|₹|inr)?\s*(\d+(?:\.\d+)?)/i)
  if(!m)continue
  const f=(bonus?1:0)+(+m[1]/+m[2])
  if(!(f>=.01&&f<=100)||f===1)continue
  if(!changes.has(s))changes.set(s,new Map())
  if(!changes.get(s).has(day))changes.get(s).set(day,f)
 }
}
function normalizeBars(s,source){
 const actions=changes.get(s)
 if(!actions||!source.length)return source
 let a=source
 for(let [day,f] of [...actions].sort((a,b)=>b[0].localeCompare(a[0]))){
  if(a.at(-1).date<day||a[0].date>=day)continue
  const i=a.findIndex(x=>x.date>=day)
  const ratio=a[i-1].c/a[i].o
  if(Math.abs(Math.log(ratio/f))>.30||Math.abs(Math.log(ratio/f))>=Math.abs(Math.log(ratio)))continue
  a=a.map((b,j)=>j<i?{...b,o:b.o/f,h:b.h/f,l:b.l/f,c:b.c/f,v:b.v*f,delivery:b.delivery?b.delivery*f:null,avg:b.avg?b.avg/f:null,adjusted:[...(b.adjusted||[]),{day,f}]}:b)
 }
 return a
}
function levelInfo(a,n){
 const prev=a.slice(-n-1,-1),last=a.at(-1)
 const level=Math.max(...prev.map(b=>b.h)),delta=100*(last.c/level-1)
 const highDate=prev.findLast(b=>b.h===level)?.date
 return {level,highDate,delta,holding:last.c>level,crossed:last.h>level,near:last.h<=level&&delta>=-2}
}
function breakoutData(x,n=20){
 const info=levelInfo(x.a,n),last=x.a.at(-1)
 const position=last.h>last.l?100*(x.c-last.l)/(last.h-last.l):0
 const strong=info.delta>=.25-1e-9&&x.vol>=1.5&&position>=75
 return {...info,position,strong}
}
