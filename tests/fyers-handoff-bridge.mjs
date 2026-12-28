// Windows isolated CI only. Cross-language gateway ciphertext -> real installed Java bridge.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {handoffTarget,sealFyersSession} from '../server/fyersHandoff.js'
if(process.env.GITHUB_ACTIONS!=='true')throw Error('Isolated CI fixture only')
const state=process.argv[2]
const pair=JSON.parse(await readFile(join(state,'browser.json'),'utf8')).key
async function post(action,fields={},key=pair){
  const res=await fetch('http://127.0.0.1:48639/v1',{method:'POST',headers:{Origin:'https://swinglens-two.vercel.app','Content-Type':'application/json','X-SwingLens':key},body:JSON.stringify({action,...fields}),signal:AbortSignal.timeout(20000)})
  return {status:res.status,body:res.ok?await res.json():null}
}
assert.equal((await post('pause')).status,200)
assert.equal((await post('fyers-handoff-start',{},'bad')).status,403)
const start=await post('fyers-handoff-start')
assert.equal(start.status,200)
assert.equal(start.body.version,1)
const target=handoffTarget(start.body.challenge,start.body.publicKey)
const envelope=sealFyersSession(target,{app:'TESTAPP-100',token:'CROSS_LANGUAGE_FIXTURE_ONLY'})
assert.equal((await post('fyers-handoff-accept',{envelope})).body?.saved,true)
assert.equal((await post('fyers-handoff-accept',{envelope})).status,400)
assert.ok(!(await readFile(join(state,'fyers.dpapi'),'utf8')).includes('CROSS_LANGUAGE_FIXTURE_ONLY'))
console.log('Real installed Java bridge accepted Node-encrypted FYERS fixture and rejected unauthenticated/replayed handoff')
