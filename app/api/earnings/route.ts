import {env} from 'cloudflare:workers'

type Entry={s:string,date:string,quarter:string,actual:number,estimate:number|null}
type Report={checked:number,items:Entry[]}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const iso=(t:number)=>new Date(t+19800000).toISOString().slice(0,10)
const valid=(s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&iso(Date.parse(s))===s
const numeric=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null
async function read(key:string):Promise<Report>{
 const now=Date.now(),from=iso(now-29*86400000),to=iso(now)
 const query=new URLSearchParams({from,to,fmt:'json',api_token:key})
 const r=await fetch('https://eodhd.com/api/calendar/earnings?'+query,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000)})
 if(!r.ok)throw Error('feed')
 const body=await r.json() as {earnings?:Array<Record<string,unknown>>}
 if(!Array.isArray(body.earnings))throw Error('format')
 const unique=new Map<string,Entry>()
 for(const e of body.earnings){
  const m=/^([A-Z0-9][A-Z0-9&._-]{0,34})\.NSE$/.exec(String(e.code))
  const date=String(e.report_date),quarter=String(e.date),actual=numeric(e.actual),estimate=numeric(e.estimate)
  if(!m||e.currency!=='INR'||actual===null||!valid(date)||!valid(quarter)||date<from||date>to||quarter>date)continue
  unique.set(m[1]+':'+quarter,{s:m[1],date,quarter,actual,estimate})
 }
 return {checked:Date.now(),items:[...unique.values()]}
}
let shared:Promise<Report>|undefined,expires=0
export async function POST(request:Request){
 if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('x-swinglens')!=='1'||request.headers.get('sec-fetch-site')==='cross-site'||!request.headers.get('content-type')?.startsWith('application/json'))return reply({},403)
 const body=await request.json().catch(()=>null) as {token?:string}|null
 if(!body||typeof body.token!=='string'||body.token.length>256)return reply({},400)
 const key=body.token.trim()
 const site=(env as Cloudflare.Env & {EODHD_API_TOKEN?:string}).EODHD_API_TOKEN
 if(!site&&!key)return reply({state:'offline'})
 try{
  if(key)return reply(await read(key))
  if(!shared||Date.now()>expires){expires=Date.now()+900000;shared=read(site!).catch(e=>{shared=undefined;throw e})}
  return reply(await shared)
 }catch{return reply({state:'unavailable'},502)}
}
