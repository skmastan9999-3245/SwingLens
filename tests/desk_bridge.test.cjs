const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm')
const src=fs.readFileSync('runner/web/bridge.js','utf8')
let clicks=[],listener,posted=[]
const ids={};for(const id of ['all','breakouts','watch','epsTab','bt'])ids[id]={click(){clicks.push(id)}}
const parent={postMessage(msg,origin){posted.push([msg.type,origin])}}
const window={parent,addEventListener(type,fn){if(type==='message')listener=fn}}
const document={documentElement:{dataset:{embedded:'true'}},getElementById(id){return ids[id]}}
vm.runInNewContext(src.slice(src.indexOf(';(()=>{')+1),{window,document,URLSearchParams,location:{search:'?embed=1&view=breakouts'}})
assert.deepEqual(clicks,['breakouts'])
assert.deepEqual(posted,[['swinglens-desk-ready','https://swinglens-two.vercel.app']])
listener({origin:'https://evil.example',source:parent,data:{type:'swinglens-desk-view',view:'eps'}})
listener({origin:'https://swinglens-two.vercel.app',source:{},data:{type:'swinglens-desk-view',view:'eps'}})
assert.deepEqual(clicks,['breakouts'])
listener({origin:'https://swinglens-two.vercel.app',source:parent,data:{type:'swinglens-desk-view',view:'eps'}})
listener({origin:'https://swinglens-two.vercel.app',source:parent,data:{type:'swinglens-desk-view',view:'bt;evil'}})
assert.deepEqual(clicks,['breakouts','epsTab'])
console.log('Embedded desk route and strict origin/source allowlist checks passed')
