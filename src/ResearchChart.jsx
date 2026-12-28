import React,{useEffect,useMemo,useState} from 'react'
import {fmt} from './screenerModel.js'

const colors={up:'#087f73',down:'#c75162',e20:'#366bcc',e50:'#92714c',vwap:'#d19c2b',entry:'#2864bc',stop:'#c75162',target:'#087f73'}
const shortVolume=n=>Number.isFinite(n)?Intl.NumberFormat('en-IN',{notation:'compact',maximumFractionDigits:1}).format(n):'—'
const W=900,H=420,X0=14,X1=794,TOP=20,BOTTOM=268,VTOP=302,VBOTTOM=382

export default function ResearchChart({bars,days,plan,symbol,zones,breakout,provisional}){
  const b=useMemo(()=>bars.slice(-days),[bars,days])
  const [hover,setHover]=useState(null)
  const [layers,L]=useState({e20:true,e50:false,vwap:true,plan:true,zones:false})
  useEffect(()=>{setHover(null)},[symbol,days,bars])
  const levels=[...(plan&&layers.plan?[['Entry',plan.entry,colors.entry],['SL',plan.stop,colors.stop],['Target',plan.target,colors.target]]:[]),...(breakout&&Number.isFinite(breakout.value)?[[breakout.label,breakout.value,'#8b79bd']]:[])]
  const activeLayers=['e20','e50','vwap'].filter(k=>layers[k])
  const zoneRows=[...(Array.isArray(zones?.demand)?zones.demand:[]),...(Array.isArray(zones?.supply)?zones.supply:[])].filter(z=>z?.active&&['demand','supply'].includes(z.side?.toLowerCase())&&Number.isFinite(z.low)&&Number.isFinite(z.high)&&0<z.low&&z.low<z.high)
  const plottedZones=layers.zones?zoneRows:[]

  const values=b.flatMap(item=>[item.h,item.l,...activeLayers.map(k=>item[k])].filter(Number.isFinite)).concat(levels.map(l=>l[1])).concat(plottedZones.flatMap(z=>[z.low,z.high]))
  const hiRaw=values.length?Math.max(...values):1,loRaw=values.length?Math.min(...values):0
  const pad=Math.max((hiRaw-loRaw)*.055,Math.abs(hiRaw)*.001,.01)
  const hi=hiRaw+pad,lo=Math.max(0,loRaw-pad)
  const y=v=>TOP+(hi-v)/(hi-lo||1)*(BOTTOM-TOP)
  const step=(X1-X0)/(b.length||1),x=i=>X0+step*(i+.5)
  const mv=Math.max(1,...b.map(v=>v.v))
  const i=Math.min(b.length-1,Math.max(0,hover??b.length-1)),current=b[i]
  const series=[['e20','EMA 20'],['e50','EMA 50'],['vwap','VWAP 20'],['plan','Plan levels'],['zones','Demand / supply']]
  function move(e){
    const rect=e.currentTarget.getBoundingClientRect()
    if(!rect.width)return
    const px=(e.clientX-rect.left)*W/rect.width
    setHover(Math.max(0,Math.min(b.length-1,Math.floor((px-X0)/step))))
  }
  function key(e){
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'||e.key==='Home'||e.key==='End'){
      e.preventDefault()
      setHover(e.key==='Home'?0:e.key==='End'?b.length-1:Math.min(b.length-1,Math.max(0,i+(e.key==='ArrowLeft'?-1:1))))
    }
  }
  // Separate label positions when levels are close; exact horizontal lines retain the actual price.
  const levelLabels=levels.map(([label,v,col])=>({label,v,col,y:y(v)})).sort((a,b)=>a.y-b.y)
  let previous=TOP-18
  for(const label of levelLabels){label.labelY=Math.max(label.y,previous+18);previous=label.labelY}
  if(levelLabels.at(-1)?.labelY>BOTTOM){
    const shift=levelLabels.at(-1).labelY-BOTTOM
    for(const label of levelLabels)label.labelY-=shift
  }
  if(!b.length)return <div className="research-empty-chart">No completed candles for this selection.<small>Use PC history or load FYERS daily candles.</small></div>
  return <div className="research-chart">
    <div className="research-chart-tools">
      {series.map(([id,label])=><button key={id} type="button" aria-pressed={layers[id]} className={layers[id]?'chart-layer active':'chart-layer'} disabled={(id==='plan'&&!plan)||(id==='zones'&&!zoneRows.length)} onClick={()=>L(p=>({...p,[id]:!p[id]}))}>
        <span style={{background:colors[id]||'#64748b'}}/>{label}
      </button>)}
      <small>{provisional?'Last candle provisional':'Daily candles'}</small>
    </div>
    <div className="research-ohlc" aria-live="polite">
      <strong>{current.date}</strong>
      <span>O <b>{fmt(current.o)}</b></span><span>H <b>{fmt(current.h)}</b></span>
      <span>L <b>{fmt(current.l)}</b></span><span>C <b>{fmt(current.c)}</b></span>
      <span>Vol <b>{shortVolume(current.v)}</b></span>
    </div>
    <svg className="research-candle-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily candlestick chart with separate volume bars. Use left and right arrows to inspect candles." tabIndex="0" onPointerMove={move} onPointerLeave={()=>setHover(null)} onKeyDown={key}>
      <rect x={X0} y={TOP} width={X1-X0} height={BOTTOM-TOP} fill="#fff"/>
      {Array.from({length:6},(_,j)=>{
        const value=hi-(hi-lo)*j/5,py=y(value)
        return <g key={j}><line x1={X0} x2={X1} y1={py} y2={py} stroke="#e7edf3"/><text x={X1+10} y={py+4} fill="#64758c" fontSize="11">{fmt(value)}</text></g>
      })}
      {plottedZones.map((z,j)=>{
        const color=z.side.toLowerCase()==='demand'?'#087f73':'#c75162'
        const start=Math.max(0,b.findIndex(v=>v.date>=z.confirmedDate))
        return <g key={j}><rect x={Math.max(X0,x(start)-step/2)} y={y(z.high)} width={Math.max(0,X1-x(start)+step/2)} height={Math.max(1,y(z.low)-y(z.high))} fill={color} opacity=".10"/><text x={X0+5} y={y(z.high)+10} fontSize="9" fill={color}>{z.side}</text></g>
      })}
      {b.map((v,j)=>{
        const color=v.c>=v.o?colors.up:colors.down
        const width=Math.max(1,Math.min(step*.66,20))
        return <g key={v.date}>
          <line x1={x(j)} x2={x(j)} y1={y(v.h)} y2={y(v.l)} stroke={color} strokeWidth="1.2"/>
          <rect x={x(j)-width/2} y={Math.min(y(v.o),y(v.c))} width={width} height={Math.max(1,Math.abs(y(v.o)-y(v.c)))} fill={color} rx=".5"/>
          <rect x={x(j)-width/2} y={VBOTTOM-v.v/mv*(VBOTTOM-VTOP-8)} width={width} height={v.v/mv*(VBOTTOM-VTOP-8)} fill={color} opacity=".52"/>
          {j%Math.ceil(b.length/7)===0&&<text x={x(j)} y="406" fontSize="10" textAnchor="middle" fill="#64758c">{v.date.slice(5)}</text>}
        </g>
      })}
      {activeLayers.map(k=><polyline key={k} fill="none" stroke={colors[k]} strokeWidth="1.55" points={b.map((v,j)=>Number.isFinite(v[k])?x(j)+','+y(v[k]):'').filter(Boolean).join(' ')}/>)}
      {levels.map(([label,value,color])=><line key={label} x1={X0} x2={X1} y1={y(value)} y2={y(value)} stroke={color} strokeWidth="1.2" strokeDasharray="5 4"/>)}
      {levelLabels.map(({label,v,col,y:py,labelY})=><g key={label}><path d={`M ${X1-102} ${py} L ${X1-93} ${labelY}`} stroke={col} fill="none"/><rect x={X1-93} y={labelY-8} width="92" height="16" rx="3" fill="#fdfefe" stroke={col}/><text x={X1-88} y={labelY+4} fontSize="10" fill={col}>{label} {fmt(v)}</text></g>)}
      <line x1={X0} x2={X1} y1={VTOP} y2={VTOP} stroke="#dce4ec"/>
      <line x1={X0} x2={X1} y1={VBOTTOM} y2={VBOTTOM} stroke="#dce4ec"/>
      <text x={X0+4} y={VTOP-7} fill="#64758c" fontSize="10">VOLUME</text>
      <text x={X1+10} y={VTOP+8} fill="#64758c" fontSize="11">{shortVolume(mv)}</text>
      <text x={X1+10} y={VBOTTOM} fill="#64758c" fontSize="11">0</text>
      {hover!==null&&<g pointerEvents="none">
        <line x1={x(i)} x2={x(i)} y1={TOP} y2={VBOTTOM} stroke="#748da8" strokeDasharray="4 4"/>
        <line x1={X0} x2={X1} y1={y(current.c)} y2={y(current.c)} stroke="#748da8" strokeDasharray="4 4"/>
        <circle cx={x(i)} cy={y(current.c)} r="3.2" fill="#1e3c5d"/>
      </g>}
    </svg>
  </div>
}
