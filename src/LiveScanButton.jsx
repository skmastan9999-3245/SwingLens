import React,{useState,useEffect} from 'react'
import {local} from './market.js'
const time=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'}):''
export default function LiveScanButton({uid,runner,onRefresh,report}){
 const [request,R]=useState(null),[busy,B]=useState(false),[error,E]=useState('')
 const pc=runner?.pc,java=pc?.protocol===9,capable=pc?.liveScanControl===1
 const completed=!!request&&report?.complete===true&&report.requestId>=request.requestId
 useEffect(()=>{if(request&&!completed&&java){const t=setInterval(onRefresh,10000);return ()=>clearInterval(t)}},[request,completed,java,onRefresh])
 async function scan(){
  E('');B(true)
  try{
   if(capable){
    const response=await local(uid,'scan-live')
    if(response?.queued!==true||!Number.isInteger(response.requestId)||response.requestId<1)throw Error('Runner did not confirm live scan request.')
    R(response)
   }
   await onRefresh()
  }catch(e){E(e.message)}finally{B(false)}
 }
 return <div className="bar wrap">
  <button className="primary" disabled={!java||busy||!!pc?.paused||(capable&&pc?.broker!=='connected')||(!!request&&!completed)} onClick={scan}>{busy?'Requesting…':request&&!completed?'Scan queued…':capable?'Scan live now':'Refresh live scan'}</button>
  {request&&!completed&&<small role="status">Queued within FYERS rate limits{time(request.nextAllowedAt)?' · scheduled around '+time(request.nextAllowedAt)+' IST':''}. {report?.requestId>=request.requestId&&report.complete===false?report.processed+' / '+report.symbols+' processed.':''}</small>}
  {completed&&<small role="status">Requested scan complete.</small>}
  {!capable&&java&&<small title="Current Runner fetches automatically. Refresh reads the latest report.">Background scan active</small>}
  {error&&<small role="alert">{error}</small>}
 </div>
}
