import {footprint} from './footprints.js';
import {fundamentalScore,combinedRadar} from './fundamentalScore.js';
// Inputs: symbol-keyed chronological, corporate-action-adjusted daily bars
// and original point-in-time quarterly records. No external fetch here.
export function rankRadar(series,fundamentals,asOf){
 return Object.entries(series).map(([symbol,bars])=>{
 const past=bars.filter(b=>b.date<=asOf);
 const technical=footprint(past);
 const fundamental=fundamentalScore(fundamentals[symbol]||[],asOf);
 return {symbol,technical,fundamental,score:combinedRadar(technical,fundamental)};
 }).sort((a,b)=>(b.score??-1)-(a.score??-1));
}
export function multibaggerStudy(series,fundamentals,{start,end,horizon=252,minScore=75}){
 if(!start||!end||start>=end||!Number.isInteger(horizon)||horizon<1)throw Error('Invalid study window');
 const rows=[];
 for(const [symbol,bars] of Object.entries(series)){
 for(let i=200;i+horizon<bars.length;i++){
 const date=bars[i].date;
 if(date<start||bars[i+horizon].date>end)continue;
 const technical=footprint(bars,i),fundamental=fundamentalScore(fundamentals[symbol]||[],date);
 const score=combinedRadar(technical,fundamental);
 if(score===null||score<minScore)continue;
 const entry=bars[i+1].o,exit=bars[i+horizon].c;
 if(!Number.isFinite(entry)||entry<=0||!Number.isFinite(exit)||exit<=0)continue;
 const multiple=exit/entry;
 rows.push({symbol,date,score,entry,exit,multiple});
 i+=horizon;
 }
 }
 return {rows,total:rows.length,double:rows.filter(r=>r.multiple>=2).length,triple:rows.filter(r=>r.multiple>=3).length,quintuple:rows.filter(r=>r.multiple>=5).length};
}
