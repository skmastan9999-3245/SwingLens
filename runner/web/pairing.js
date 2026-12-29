'use strict'
// Same-origin browser pairing only. Never put this key in URLs or remote requests.
// The launcher-provided fragment is consumed once; subsequent tabs share a short-lived grant.
function createSwingLensPairing(local,session,clock=Date.now){
 const name='swinglens-browser-pair-v1',legacy='swinglens-bridge',ttl=12*60*60*1000
 const valid=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k)
 let transient=null
 const read=(s,k)=>{try{return s?.getItem(k)??null}catch{return null}}
 const write=(s,k,v)=>{try{if(!s)return false;s.setItem(k,v);return true}catch{return false}}
 const remove=(s,k)=>{try{s?.removeItem(k)}catch{}}
 function grant(k){
  if(!valid(k))return false
  const record={key:k,expires:clock()+ttl}
  transient=write(local,name,JSON.stringify(record))?null:record
  remove(session,legacy);return true
 }
 function get(){
  const raw=read(local,name)
  if(raw!==null){
   try{const r=JSON.parse(raw);return valid(r.key)&&Number.isFinite(r.expires)&&clock()<r.expires&&r.expires<=clock()+ttl?r.key:null}catch{return null}
  }
  return transient&&clock()<transient.expires?transient.key:null
 }
 function initialize(fragment){
  const key=/^#runner=([a-f0-9]{64})$/.exec(fragment)
  if(key){grant(key[1]);return true}
  // Migrate the previous version's explicitly paired session once; a forgotten/expired
  // grant is a tombstone, not permission to recover stale tokens from another old tab.
  if(read(local,name)===null&&valid(read(session,legacy)))grant(read(session,legacy))
  else remove(session,legacy)
  return false
 }
 function forget(){transient=null;write(local,name,JSON.stringify({key:null,expires:0}));remove(session,legacy)}
 return {initialize,get,forget}
}
