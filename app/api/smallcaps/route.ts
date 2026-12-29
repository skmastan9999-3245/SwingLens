// Only symbol and sector are returned. Missing or malformed classifications stay unmapped.
export async function GET(){
 try {
  const res=await fetch('https://www.niftyindices.com/IndexConstituent/ind_niftysmallcap250list.csv',{signal:AbortSignal.timeout(7000)})
  if(!res.ok)throw Error()
  const lines=(await res.text()).trim().split(/\r?\n/)
  const fields=(s:string)=>s.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(v=>v.replaceAll('"','').trim())
  const head=fields(lines.shift()||'')
  const sym=head.indexOf('Symbol'),sector=head.indexOf('Industry')
  const data:Record<string,string>={}
  for(const line of lines){
   const a=fields(line)
   if(/^[A-Z0-9&._-]{1,35}$/.test(a[sym]||'')&&a[sector]?.length<100)data[a[sym]]=a[sector]
  }
  if(Object.keys(data).length<240)throw Error()
  return Response.json(data,{headers:{'Cache-Control':'public, max-age=86400'}})
 }catch{return Response.json({})}
}
