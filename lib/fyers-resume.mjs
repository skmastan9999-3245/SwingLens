// The encrypted record is scoped to the signed-in site user and FYERS app.
// The corresponding key is delivered only as a short-lived HttpOnly cookie.
const text=new TextEncoder()
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const cookieName=id=>'__Host-sl-'+id
const cookie=(id,value,seconds)=>cookieName(id)+'='+value+'; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age='+seconds
export const validId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
export const removeKey=id=>cookie(id,'',0)
export function expiresAt(now){
 // FYERS resets daily at 06:30 IST (01:00 UTC).
 return (Math.floor((now-3600000)/86400000)+1)*86400000+3600000
}
const bind=(id,user,app,iv)=>({name:'AES-GCM',iv,additionalData:text.encode(JSON.stringify([id,user,app]))})
export async function seal(token,user,app,now){
 const id=crypto.randomUUID().replaceAll('-','')
 const raw=crypto.getRandomValues(new Uint8Array(32)),iv=crypto.getRandomValues(new Uint8Array(12))
 const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt'])
 const expires=expiresAt(now)
 const data=await crypto.subtle.encrypt(bind(id,user,app,iv),key,text.encode(JSON.stringify({token,expires})))
 return {record:{id,iv:encode(iv),data:encode(data),expires},header:cookie(id,encode(raw),Math.ceil((expires-now)/1000))}
}
export async function openRecord(cookies,record,user,app,now){
 if(!record||!validId(record.id)||typeof record.data!=='string'||record.data.length>9000||typeof record.iv!=='string'||record.iv.length!==16)return null
 const prefix=cookieName(record.id)+'='
 const raw=cookies?.split(/;\s*/).find(v=>v.startsWith(prefix))?.slice(prefix.length)
 if(!raw)return null
 try{
  const key=await crypto.subtle.importKey('raw',decode(raw),'AES-GCM',false,['decrypt'])
  const data=await crypto.subtle.decrypt(bind(record.id,user,app,decode(record.iv)),key,decode(record.data))
  const value=JSON.parse(new TextDecoder().decode(data))
  return value.expires>now?value:null
 }catch{return null}
}
