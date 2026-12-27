// Experimental OHLCV-only research. Scores are not probabilities.
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const high=a=>Math.max(...a.map(b=>b.h));
const low=a=>Math.min(...a.map(b=>b.l));
const range=a=>(high(a)-low(a))/low(a);
const ema=(a,n)=>a.reduce((v,b)=>v+(b.c-v)*2/(n+1),a[0].c);
export function footprint(bars,i=bars.length-1){
 if(i<200||i>=bars.length)return null;
 const hist=bars.slice(i-200,i),b=bars[i],p=hist.slice(-20),recent=p.slice(-5),older=p.slice(0,15);
 if([...hist,b].some(x=>![x.o,x.h,x.l,x.c,x.v].every(Number.isFinite)||x.l<=0||x.c<=0||x.v<0))return null;
 if(hist.some((x,j)=>j&&Math.abs(x.o/hist[j-1].c-1)>.35)||Math.abs(b.o/hist.at(-1).c-1)>.35)return null;
 const resistance=high(hist.slice(-55)),volume=mean(p.map(x=>x.v)),rv=volume?b.v/volume:0;
 const dry=mean(older.map(x=>x.v))>0?mean(recent.map(x=>x.v))/mean(older.map(x=>x.v)):null;
 const contraction=range(recent)<range(older)*.6;
 const trend=b.c>ema([...hist,b],50)&&ema([...hist,b],50)>ema([...hist,b],200);
 const near=b.c>=resistance*.95&&b.c<=resistance;
 const breakout=b.c>resistance&&rv>=1.5;
 const liquid=mean(p.map(x=>x.c*x.v))>=5e7;
 const flags={trend,contraction,volumeDryUp:dry!==null&&dry<.7,nearResistance:near,volumeExpansion:rv>=1.5,breakout,liquid};
 const score=20*Number(trend)+20*Number(contraction)+15*Number(flags.volumeDryUp)+15*Number(near||breakout)+20*Number(flags.volumeExpansion)+10*Number(liquid);
 return {date:b.date,score,flags,resistance,relativeVolume:rv,volumeDryUpRatio:dry,stage:liquid&&trend&&breakout?'confirmed':liquid&&trend&&near&&contraction?'pre-breakout':'watch'};
}
// Sample non-overlapping forward windows, including unsuccessful candidates.
// Outcomes use future prices only for labels, never for feature extraction.
export function historicalFootprints(bars,{horizon=20,threshold=.1,start='',end='9999-12-31'}={}){
 if(!Number.isInteger(horizon)||horizon<1||!Number.isFinite(threshold)||threshold<=0)throw Error('Invalid study settings');
 const rows=[];
 for(let i=200;i+horizon<bars.length;i++){
  if(bars[i].date<start||bars[i+horizon].date>end)continue;
  const f=footprint(bars,i);if(!f||f.stage==='watch')continue;
  const future=bars.slice(i+1,i+horizon+1),entry=future[0].o;
  if(!Number.isFinite(entry)||entry<=0||future.some((b,j)=>Math.abs(b.o/(j?future[j-1].c:bars[i].c)-1)>.35))continue;
  const ret=future.at(-1).c/entry-1;
  rows.push({...f,entry,return:ret,maxUpside:high(future)/entry-1,maxAdverse:low(future)/entry-1,success:ret>=threshold});
  i+=horizon;
 }
 return {horizon,threshold,rows,total:rows.length,winners:rows.filter(x=>x.success).length};
}
