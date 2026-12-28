import test from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,privateDecrypt,createDecipheriv,constants} from 'node:crypto'
import {handoffTarget,sealFyersSession} from '../server/fyersHandoff.js'
import handler from '../api/fyers.js'

const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicExponent:65537})
const key=publicKey.export({type:'spki',format:'der'}).toString('base64url')
const challenge='f'.repeat(64)
const uid='11111111-1111-1111-1111-111111111111'
const session={uid,app:'TESTAPP-100',token:'FIXTURE_ONLY_NOT_A_REAL_TOKEN'}
function open(e,privateK=privateKey){
  const aes=privateDecrypt({key:privateK,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},Buffer.from(e.encryptedKey,'base64url'))
  const encrypted=Buffer.from(e.ciphertext,'base64url')
  const decipher=createDecipheriv('aes-256-gcm',aes,Buffer.from(e.iv,'base64url'))
  decipher.setAAD(Buffer.from('SwingLens-FYERS-v1|'+e.challenge))
  decipher.setAuthTag(encrypted.subarray(-16))
  return JSON.parse(Buffer.concat([decipher.update(encrypted.subarray(0,-16)),decipher.final()]).toString('utf8'))
}
test('one-time runner public key envelope: decrypt, binding and tamper rejection',()=>{
  const target=handoffTarget(challenge,key)
  const e=sealFyersSession(target,session)
  assert.equal(e.version,1)
  assert.ok(!JSON.stringify(e).includes(session.token))
  assert.deepEqual(open(e),{clientId:session.app,accessToken:session.token})
  assert.notEqual(sealFyersSession(target,session).ciphertext,e.ciphertext)
  assert.throws(()=>open({...e,challenge:'a'.repeat(64)}))
  let bad=Buffer.from(e.ciphertext,'base64url');bad[0]^=1
  assert.throws(()=>open({...e,ciphertext:bad.toString('base64url')}))
  const other=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey
  assert.throws(()=>open(e,other))
  assert.throws(()=>handoffTarget('bad',key))
  assert.throws(()=>handoffTarget(challenge,'A'.repeat(900)))
  assert.throws(()=>sealFyersSession(target,{...session,token:'bad token'}))
})
test('gateway requires approved member, matching web session, origin and verified FYERS before sealing',async t=>{
  const base='https://fixture.supabase.co', origin='https://swinglens-two.vercel.app'
  const oldBase=process.env.VITE_SUPABASE_URL,oldKey=process.env.VITE_SUPABASE_PUBLISHABLE_KEY
  process.env.VITE_SUPABASE_URL=base;process.env.VITE_SUPABASE_PUBLISHABLE_KEY='fixture'
  let approved=true,valid=true,providerCalls=0
  const mock=t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(url===base+'/auth/v1/user')return Response.json({id:uid})
    if(url.startsWith(base+'/rest/v1/app_users'))return Response.json(approved?[{user_id:uid}]:[])
    assert.equal(url,'https://api-t1.fyers.in/data/quotes?symbols=NSE%3ARELIANCE-EQ')
    assert.equal(options.headers.Authorization,session.app+':'+session.token)
    providerCalls++
    return valid?Response.json({s:'ok',d:[{s:'ok',n:'NSE:RELIANCE-EQ',v:{lp:100}}]}):Response.json({s:'error',code:-16},{status:401})
  })
  async function request({cookie=session,requestOrigin=origin,body={action:'runner-handoff',challenge,publicKey:key},authorization='Bearer fixture'}={}){
    const req={method:'POST',headers:{host:'swinglens-two.vercel.app',origin:requestOrigin,authorization,'content-type':'application/json',cookie:'__Host-sl-fyers='+Buffer.from(JSON.stringify(cookie)).toString('base64url')},body}
    const result={headers:{}}
    const res={setHeader:(name,value)=>{result.headers[name]=value},status(code){result.code=code;return this},json(value){result.body=value;return value}}
    await handler(req,res);return result
  }
  try{
    let res=await request({requestOrigin:'https://attacker.invalid'});assert.equal(res.code,403)
    approved=false;res=await request();assert.equal(res.code,403);approved=true
    res=await request({cookie:{...session,uid:'22222222-2222-2222-2222-222222222222'}});assert.deepEqual(res.body,{connected:false})
    res=await request({body:{action:'runner-handoff',challenge,publicKey:'not-a-key'}});assert.equal(res.code,400)
    assert.equal(providerCalls,0)
    res=await request();assert.equal(res.code,200);assert.equal(res.body.connected,true)
    assert.deepEqual(open(res.body.envelope),{clientId:session.app,accessToken:session.token})
    assert.ok(!JSON.stringify(res).includes(session.token))
    assert.equal(res.headers['Cache-Control'],'private, no-store, max-age=0')
    valid=false;res=await request();assert.deepEqual(res.body,{connected:false,expired:true});assert.match(res.headers['Set-Cookie'],/Max-Age=0/)
    assert.equal(providerCalls,2)
  }finally{
    mock.mock.restore()
    if(oldBase===undefined)delete process.env.VITE_SUPABASE_URL;else process.env.VITE_SUPABASE_URL=oldBase
    if(oldKey===undefined)delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;else process.env.VITE_SUPABASE_PUBLISHABLE_KEY=oldKey
  }
})
