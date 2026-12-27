// Research thresholds, not calibrated probabilities. Inputs must use consistent units.
// Growth, ROCE and margin change are percentage points; debt/equity is a ratio.
const rules=[
 ['salesGrowth',15,x=>x>=20],
 ['profitGrowth',15,x=>x>=25],
 ['earningsAcceleration',15,x=>x>0],
 ['roce',15,x=>x>=18],
 ['debtEquity',10,x=>x>=0&&x<=.5],
 ['cashFlowToProfit',10,x=>x>=.8],
 ['marginChange',10,x=>x>0],
 ['promoterHoldingChange',5,x=>x>=0],
 ['institutionalHoldingChange',5,x=>x>0]
];
export function fundamentalScore(records,asOf){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(asOf))throw Error('Invalid as-of date');
 const available=records.filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.publishedAt)&&r.publishedAt<asOf&&r.periodEnd<=r.publishedAt).sort((a,b)=>b.periodEnd.localeCompare(a.periodEnd)||b.publishedAt.localeCompare(a.publishedAt));
 const r=available[0];
 if(!r)return {score:null,coverage:0,checks:[],reason:'No point-in-time fundamentals'};
 const checks=rules.map(([key,weight,test])=>({key,weight,available:Number.isFinite(r[key]),pass:Number.isFinite(r[key])?test(r[key]):null}));
 const coverage=checks.reduce((n,c)=>n+(c.available?c.weight:0),0);
 const points=checks.reduce((n,c)=>n+(c.pass?c.weight:0),0);
 return {score:coverage>=80?points:null,coverage,checks,periodEnd:r.periodEnd,publishedAt:r.publishedAt,reason:coverage<80?'Insufficient coverage':null};
}
export function combinedRadar(technical,fundamental){
 if(!Number.isFinite(technical?.score)||!Number.isFinite(fundamental?.score))return null;
 return Math.round(.4*technical.score+.6*fundamental.score);
}
