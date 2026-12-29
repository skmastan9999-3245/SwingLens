// Latest five available quarters per company. Rounded source figures, reviewed 27 Dec 2026.
const quarterly={"KMEW":{"consolidated":true,"rows":[["Sep 2025",50,12,1.04],["Dec 2025",90,33,2.49],["Mar 2026",68,24,2.14],["Jun 2026",115,63,5.02],["Sep 2026",71,22,1.52]]},
"ASTRAMICRO":{"consolidated":true,"rows":[["Sep 2025",215,24,2.52],["Dec 2025",260,47,4.93],["Mar 2026",488,106,11.16],["Jun 2026",177,12,1.3],["Sep 2026",263,51,5.38]]},
"IOLCP":{"consolidated":true,"rows":[["Sep 2025",568,30,1.02],["Dec 2025",580,21,0.7],["Mar 2026",619,53,1.81],["Jun 2026",756,64,2.19],["Sep 2026",795,65,2.22]]},
"CDSL":{"consolidated":true,"rows":[["Sep 2025",319,140,6.71],["Dec 2025",304,133,6.38],["Mar 2026",263,80,3.84],["Jun 2026",293,118,5.62],["Sep 2026",394,173,8.32]]},
"HDFCBANK":{"consolidated":true,"rows":[["Sep 2025",86994,20364,12.76],["Dec 2025",87067,20691,12.87],["Mar 2026",87182,21074,13.22],["Jun 2026",90575,20383,12.5],["Sep 2026",95132,21537,13.43]]},
"INFY":{"consolidated":true,"rows":[["Sep 2025",44490,7375,17.73],["Dec 2025",45479,6666,16.41],["Mar 2026",46402,8509,20.96],["Jun 2026",48211,7775,19.15],["Sep 2026",49244,7838,19.28]]},
"RELIANCE":{"consolidated":true,"rows":[["Sep 2025",254623,22092,13.42],["Dec 2025",264905,22290,13.78],["Mar 2026",294059,20589,12.54],["Jun 2026",309468,23196,15.48],["Sep 2026",330601,29550,18.88]]},
"KANOHAR":{"consolidated":false,"rows":[["Jun 2025",67,11,1.53],["Sep 2025",98,19,2.59],["Mar 2026",299,63,8.41],["Jun 2026",137,27,3.67],["Sep 2026",209,54,6.8]]},
"TCPLPACK":{"consolidated":false,"rows":[["Sep 2025",438,28,31.13],["Dec 2025",453,25,27.42],["Mar 2026",436,21,23.26],["Jun 2026",474,38,41.35],["Sep 2026",540,45,49.55]]},
"CGVAK":{"consolidated":true,"rows":[["Sep 2025",18.28,3.46,6.85],["Dec 2025",18.65,3.24,6.42],["Mar 2026",19.01,-0.02,-0.04],["Jun 2026",18,1.94,3.84],["Sep 2026",19.74,3.23,6.4]]},
"HCG":{"consolidated":true,"rows":[["Sep 2025",646.85,20.66,1.15],["Dec 2025",633.07,-7.9,-0.66],["Mar 2026",652.33,4.04,0.15],["Jun 2026",695.1,16.46,0.92],["Sep 2026",731.8,9.25,0.32]]},
"JUBLINGREA":{"consolidated":true,"rows":[["Sep 2025",1121,69,4.36],["Dec 2025",1051,47,2.94],["Mar 2026",1179,86,5.43],["Jun 2026",1300,106,6.64],["Sep 2026",1394,111,7]]},
"PANACEABIO":{"consolidated":true,"rows":[["Sep 2025",141,-14,-2.27],["Dec 2025",165,4,0.65],["Mar 2026",167,-1,0.08],["Jun 2026",200,2,0.38],["Sep 2026",190,12,1.89]]},
"TRUALT":{"consolidated":true,"rows":[["Sep 2025",115,-38,-4.42],["Dec 2025",713,69,8.08],["Mar 2026",596,69,7.91],["Jun 2026",627,59,6.66],["Sep 2026",811,35,4.04]]},
"FINEORG":{"consolidated":true,"rows":[["Sep 2025",597,109,35.4],["Dec 2025",555,74,24.11],["Mar 2026",625,117,38.32],["Jun 2026",694,138,45.06],["Sep 2026",729,152,49.62]]},
"BBL":{"consolidated":false,"rows":[["Sep 2025",473,28,24.98],["Dec 2025",568,25,21.83],["Mar 2026",767,39,34.77],["Jun 2026",547,20,17.37],["Sep 2026",736,46,40.73]]},
"AVROIND":{"consolidated":true,"rows":[["Sep 2025",20.9,1.21,0.09],["Dec 2025",24.91,1.36,0.1],["Mar 2026",27.16,0.98,0.07],["Jun 2026",25.34,0.69,0.05],["Sep 2026",29.52,1.36,0.1]]},
"LINCOLN":{"consolidated":true,"rows":[["Sep 2025",163,20,9.98],["Dec 2025",166,29,14.28],["Mar 2026",187,12,5.81],["Jun 2026",177,36,18.09],["Sep 2026",191,20,10.2]]},
"BELRISE":{"consolidated":true,"rows":[["Sep 2025",2354,133,1.49],["Dec 2025",2341,122,1.37],["Mar 2026",2553,130,1.46],["Jun 2026",2546,122,1.37],["Sep 2026",2746,167,1.72]]},
"KSCL":{"consolidated":true,"rows":[["Sep 2025",218.9,-16.2,-3],["Dec 2025",210.21,12.68,2.53],["Mar 2026",107.11,-27.81,-5.41],["Jun 2026",742.5,279.84,54.4],["Sep 2026",244.14,-8.78,-1.71]]},
"DIAMONDYD":{"consolidated":true,"rows":[["Dec 2022",426.45,5.25,2.24],["Mar 2023",386.63,21.61,9.21],["Sep 2025",431.89,4.64,1.94],["Jun 2026",492.5,2.47,1.03],["Sep 2026",543.93,-2.75,-1.15]]},
"NRAIL":{"consolidated":false,"rows":[["Sep 2025",525,-1,-0.86],["Dec 2025",563,14,8.48],["Mar 2026",605,14,8.34],["Jun 2026",647,35,20.55],["Sep 2026",669,31,18.18]]},
"SUPREME":{"consolidated":false,"rows":[["Sep 2025",0.1,0.38,0.1],["Dec 2025",1.3,0.27,0.07],["Mar 2026",2.25,-0.02,-0.01],["Jun 2026",2.22,0.4,0.1],["Sep 2026",2.28,0.69,0.18]]},
"TCS":{"consolidated":true,"rows":[["Sep 2025",65799,12131,33.37],["Dec 2025",67087,10720,29.45],["Mar 2026",70698,13784,37.92],["Jun 2026",72275,13420,36.9],["Sep 2026",73188,13934,38.37]]},
"ITC":{"consolidated":true,"rows":[["Sep 2025",19502,5187,4.09],["Dec 2025",20047,5018,3.94],["Mar 2026",17825,5470,4.3],["Jun 2026",19114,4509,3.51],["Sep 2026",20269,4229,3.33]]},
"HCLTECH":{"consolidated":true,"rows":[["Sep 2025",31942,4236,15.61],["Dec 2025",33872,4082,15.02],["Mar 2026",33981,4490,16.54],["Jun 2026",34579,4626,17.04],["Sep 2026",35620,5132,18.91]]},
"AXISBANK":{"consolidated":true,"rows":[["Sep 2025",32310,5567,17.82],["Dec 2025",33709,7060,22.58],["Mar 2026",34171,7642,24.46],["Jun 2026",35542,7670,24.54],["Sep 2026",38087,7666,24.74]]},
"SBIN":{"consolidated":true,"rows":[["Sep 2025",127903,21861,22.9],["Dec 2025",130386,22176,23.09],["Mar 2026",131080,20508,21.28],["Jun 2026",136240,25121,26.12],["Sep 2026",141073,26218,27.47]]},
"ICICIBANK":{"consolidated":true,"rows":[["Sep 2025",48181,14318,18.7],["Dec 2025",48364,13481,17.53],["Mar 2026",49594,15681,20.61],["Jun 2026",52241,16276,21.52],["Sep 2026",55992,17389,22.75]]},
"INDOCO":{"consolidated":true,"rows":[["Sep 2025",485,-9,-0.86],["Dec 2025",445,-29,-3.23],["Mar 2026",476,-24,-2.34],["Jun 2026",468,65,7.04],["Sep 2026",520,19,1.99]]},
"REGAAL":{"consolidated":false,"rows":[["Sep 2025",320,17,1.63],["Dec 2025",323,13,1.29],["Mar 2026",245,17,1.61],["Jun 2026",202,13,1.3],["Sep 2026",317,23,2.25]]},
"SYMBIOTEC":{"consolidated":true,"rows":[["Jun 2025",203,30,4.77],["Sep 2025",196,19,3.06],["Mar 2026",245,28,4.39],["Jun 2026",218,14,2.24],["Sep 2026",280,52,8.05]]},
"VIVIANA":{"consolidated":true,"rows":[["Sep 2025",59,6,5.51],["Dec 2025",118,8,7.81],["Mar 2026",323,36,35.55],["Jun 2026",72,6,5.95],["Sep 2026",117,12,12.29]]}}
const manualQuarters=new Map()
const quarters=['Mar','Jun','Sep','Dec']
function quarterIndex(d){
 const [m,y]=d.split(' ')
 return Number(y)*4+quarters.indexOf(m)
}
function financialTable(series){
 const a=series.rows,last=a.at(-1),id=quarterIndex(last[0])
 const growth=(metric,offset)=>{
  const base=a.find(row=>quarterIndex(row[0])===id-offset)?.[metric]
  return base>0?pct(100*(last[metric]/base-1)):'—'
 }
 const format=(r,i)=>i===4?(r[1]>0?(100*r[2]/r[1]).toFixed(1)+'%':'—'):fmt(r[i])
 const cols=['Quarter','Revenue','Net profit','EPS ₹','Net margin']
 return '<p><span class="tag">'+(series.consolidated?'Consolidated':'Standalone')+'</span> &nbsp;Through '+last[0]+' · ₹ crore except EPS</p>'+
 '<div class="finStats">'+[1,2,3].map(i=>'<div><small>'+cols[i]+'</small><b>₹'+format(last,i)+'</b><small>'+growth(i,4)+' YoY</small><small>'+growth(i,1)+' QoQ</small></div>').join('')+'</div>'+
 '<div class="scroll"><table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+[...a].reverse().map(row=>'<tr><td>'+row[0]+'</td>'+[1,2,3,4].map(i=>'<td>'+format(row,i)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
 '<p class="subtle">'+(series.user?'Your data · This tab only.':'Screener.in snapshot · Checked 27 Dec 2026. Figures are rounded and do not update automatically.')+' Growth uses matching quarters. A missing or nonpositive base shows —. EPS uses the source share basis. Verify splits and exceptional items with the filing.</p>'
}
function showFinancials(s){
 const report=Lab.factors(contextData,s,today())
 const quality=report?'<p>Filed '+report.date+' · Quality '+report.score+'/6 · Sales '+report.sales+'% YoY · Earnings '+report.profit+'% YoY · ROE '+report.roe+'% · ROCE '+report.roce+'% · D/E '+report.debt+' · Operating cash '+report.cash+'</p>':'<p>Import dated results in Backtest for quality scoring. Snapshots are excluded from historical tests.</p>'
 const series=manualQuarters.get(s)||quarterly[s]
 const base='https://www.screener.in/company/'+encodeURIComponent(s)+'/'
 const links='<div class="finLinks"><a target="_blank" rel="noopener noreferrer" href="'+base+(quarterly[s]?.consolidated?'consolidated/':'')+'#quarters">Screener.in results ↗</a><a target="_blank" rel="noopener noreferrer" href="https://www.nseindia.in/companies-listing/corporate-integrated-filing?integratedType=integratedfilingfinancials&symbol='+encodeURIComponent(s)+'">NSE filings ↗</a></div>'
 modal(s+' · Fundamentals','<section id="financial"><h3>Quarterly results</h3>'+quality+(series?financialTable(series):'<p>No saved results for '+s+'. Check the reporting company on Screener.in or search NSE filings using the symbol. You can enter the figures here for comparison.</p>')+links+
 '<details><summary>Enter quarterly figures for '+s+'</summary><p>Paste from a spreadsheet, one quarter per line. Use commas or tabs to separate quarter, revenue in ₹ crore, net profit in ₹ crore and EPS in ₹. Omit thousands separators. Use a consistent reporting basis.</p><label>Reporting basis<select id="basis"><option>Consolidated</option><option>Standalone</option></select></label><label>Quarter, revenue, net profit, EPS<textarea id="numbers" rows="4" placeholder="Sep 2026, 100, 12, 1.50"></textarea></label><button class="primary" id="compare">Compare quarters</button></details>'+(series?.user?'<button id="removeSeries" class="plain">Clear entered figures</button>':'')+'<p class="subtle">For review only. Quarterly results do not affect technical scores or historical simulations.</p></section>')
 if($('removeSeries'))$('removeSeries').onclick=()=>{manualQuarters.delete(s);showFinancials(s)}
 $('compare').onclick=()=>{
  const lines=$('numbers').value.trim().split(/\r?\n/)
  const rows=[]
  for(const line of lines){
   const [d,...v]=line.split(/[,\t]/).map(s=>s.trim())
   if(!/^(Mar|Jun|Sep|Dec) (19|20)\d{2}$/.test(d)||rows.some(r=>r[0]===d)||v.length!==3||v.some(s=>!/^[-+]?\d{1,12}(\.\d{1,6})?$/.test(s))||lines.length>20){error('Use up to 20 distinct quarters and three numbers per line. Example — Sep 2026, 100, 12, 1.50');return}
   rows.push([d,...v.map(Number)])
  }
  rows.sort((a,b)=>quarterIndex(a[0])-quarterIndex(b[0]))
  manualQuarters.set(s,{rows,consolidated:!$('basis').selectedIndex,user:true});showFinancials(s)
 }
}
