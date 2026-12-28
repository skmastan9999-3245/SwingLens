// Production Vite bundle, synthetic responses and a fresh local browser profile.
// All cloud and broker calls are mocked. No live account or secrets required.
import {preview} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const site=await preview({preview:{host:'127.0.0.1',port:4182,strictPort:true}})
const browser=await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']}:{})
const page=await browser.newPage()
page.setDefaultTimeout(15000)
const fixtureNow=new Date("2026-12-28T11:17:11+05:30")
await page.clock.setFixedTime(fixtureNow)
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
const uid='11111111-1111-1111-1111-111111111111'
const user={id:uid,email:'test@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}
let histories=0,checks=0,runnerChecks=0,runnerPaused=false,javaJob=false,v9Available=false,pcBroker='reauthorization required',loginId='fixture-login-1',sharedCount=0
const handoffChallenge='f'.repeat(64),handoffKey='A'.repeat(392)
const symbols=new Set()
const last='2026-12-25'
function candles(from,to){
  const bars=[]
  for(let ms=Date.parse(from);ms<=Date.parse(to);ms+=86400000){
    const dt=new Date(ms)
    if([0,6].includes(dt.getUTCDay()))continue
    const i=(ms-Date.parse('2024-01-01'))/86400000
    const c=100+i*.16
    const highVolume=i%31===0||dt.toISOString().slice(0,10)===last
    bars.push([ms/1000,c-.05,c+.08,c-.28,c,highVolume?3000000:1000000])
  }
  return bars
}
// Separate, deliberately synthetic quote fixture so the visual chart and live
// quote share the same scale. The historical strategy fixture remains unchanged.
function breakoutCandles(from,to){
  return candles(from,to).map((b,i)=>{
    const close=254+i*.35+Math.sin(i*.43)*7
    const open=close+Math.sin(i*1.9)*2.6
    return [b[0],open,Math.max(open,close)+1.8,Math.min(open,close)-1.7,close,Math.round(70000+Math.abs(Math.sin(i*.54))*65000+(i%13===0?55000:0))]
  })
}
const quoteFixture=Array.from({length:10},(_,i)=>{
  const price=290-i*4.2,level=price/(1+(3.6-i*.18)/100)
  return {symbol:'NSE:'+(i===0?'TEST':'DEMO'+i)+'-EQ',price,changePct:5.3-i*.4,volume:150000-i*2500,
    quoteAt:fixtureNow.toISOString(),receivedAt:fixtureNow.toISOString(),verified:true,session:'2026-12-28',
    open:price-3.4,high:price+1.4,low:price-6,high1:level-1,high5:level,high20:level+1,relativeVolume:i===0?2.1:1.4-i*.06,rangePercent:81-i*2}
})
const button=name=>page.getByRole('button',{name,exact:true})
try{
  await page.route('**/*',async route=>{
    const req=route.request()
    const url=new URL(req.url())
    const json=value=>route.fulfill({json:value,headers:{'Access-Control-Allow-Origin':'*'}})
    if(url.hostname==='swinglensfixture.supabase.co'){
      if(url.pathname==='/auth/v1/token')return json({access_token:'fixture',refresh_token:'fixture',token_type:'bearer',expires_in:3600,user})
      if(url.pathname==='/auth/v1/user')return json(user)
      if(url.pathname==='/rest/v1/app_users')return json([{user_id:uid}])
      return json([])
    }
    if(url.hostname!=='127.0.0.1')return route.abort()
    if(['48631','48639'].includes(url.port)){
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, X-SwingLens','Access-Control-Allow-Methods':'POST','Access-Control-Allow-Private-Network':'true'}})
      const action=req.postDataJSON().action
      if(url.port==='48639'&&!v9Available)return route.abort()
      if(url.port==='48631'){
        if(req.headers()['x-swinglens']!=='a'.repeat(64))return route.fulfill({status:403,headers:{'Access-Control-Allow-Origin':'*'}})
        assert.equal(action,'status','V9 action must never be routed to V8')
        return json({version:'8.3.6',paused:true})
      }
      assert.equal(req.headers()['x-swinglens'],'b'.repeat(64))
      if(action==='pause'||action==='resume'){runnerPaused=action==='pause';return json({ok:true})}
      if(action==='fyers-handoff-start')return json({version:1,challenge:handoffChallenge,publicKey:handoffKey,expiresAt:new Date(fixtureNow.getTime()+90000).toISOString()})
      if(action==='fyers-handoff-accept'){
        assert.deepEqual(req.postDataJSON().envelope,{version:1,challenge:handoffChallenge,encryptedKey:'cipherKey',iv:'cipherIv',ciphertext:'encryptedCredential'})
        pcBroker='connected';sharedCount++;return json({saved:true})
      }
      if(action==='live-report')return json({state:'ready',provisional:true,generatedAt:fixtureNow.toISOString(),symbols:12,symbolsWithHistory:10,timestampVerified:10,plans:[{symbol:'NSE:TEST-EQ',strategy:'Momentum breakout',trigger:288,stop:278,target:310}],quotes:quoteFixture})
      if(action==='history'){const {from,to,page}=req.postDataJSON();assert.equal(page,0);return json({total:2,count:2,data:{'NSE:GROWTH-EQ':candles(from,to).map((b,i)=>{const c=100*1.0025**i;return [b[0],c,c+1,c-1,c,1000000]}),'NSE:SHORT-EQ':candles(from,to).slice(-10)}})}
      if(action==='history-symbol')return json({symbol:req.postDataJSON().symbol,candles:breakoutCandles('2026-10-01','2026-12-25')})
      if(action==='scan-report')return json({state:'ready',generatedAt:fixtureNow.toISOString(),symbols:3,symbolsWithHistory:3,plans:[]})
      if(action==='status'){runnerChecks++;return json({protocol:9,version:'9.0.0',paused:runnerPaused,scanner:'ready',broker:pcBroker,fyersHandoff:1,heartbeat:fixtureNow.toISOString(),lastVerified:fixtureNow.toISOString(),symbols:3,candles:1234,covered:3,total:3,updatesEnabled:false,researchEnabled:true,message:'Unsigned fixture',worker:'history ready'})}
      if(action==='research-data-status'||action==='research-data-sync')return json({configured:true,provider:'Authorized fixture',state:'ready',loading:action==='research-data-sync',stale:false,retrievedAt:fixtureNow.toISOString(),nextManualSync:fixtureNow.toISOString(),filingCount:2,actionCount:1,symbols:['NSE:TEST-EQ']})
      if(action==='research-filings'){
        const {symbol,asOf}=req.postDataJSON()
        return json({symbol,asOf,provider:'Authorized fixture',retrievedAt:fixtureNow.toISOString(),priceBasis:'unverified',filings:[{symbol,periodEnd:'2025-09-30',publishedAt:'2025-11-01',source:'Authorized prior source',currency:'INR',units:'crore',revenue:100,netProfit:20},{symbol,periodEnd:'2026-09-30',publishedAt:'2026-11-01',source:'Authorized current source',currency:'INR',units:'crore',revenue:125,netProfit:25}],corporateActions:[{symbol,type:'SPLIT',effectiveDate:'2026-12-10',publishedAt:'2026-11-15',source:'Authorized action source',newSharesPerOldShare:2}]})
      }
      if(action==='backtest-start'){javaJob=true;return json({id:'fixture-job',state:'loading'})}
      if(action==='backtest-status')return json(javaJob?{id:'fixture-job',state:'complete',result:{finalEquity:112500,netReturn:.125,cagr:.125,maxDrawdown:.065,winRate:.5,totalCosts:500,eligibleSymbols:3,tradeCount:0,skippedOrders:0,benchmarkAvailable:true,curve:[{date:'2025-01-01',equity:100000},{date:'2026-01-01',equity:112500}],perStrategy:[],openPositions:[]}}:{id:'',state:'idle'})
      if(action==='backtest-trades')return json({offset:0,total:0,trades:[]})
      return json({})
    }
    if(url.pathname==='/api/fyers'){
      const body=req.postDataJSON()
      if(body.action==='status'){
        checks++
        return json({connected:true,verifiedAt:fixtureNow.toISOString(),loginId})
      }
      if(body.action==='runner-handoff'){
        assert.equal(body.challenge,handoffChallenge);assert.equal(body.publicKey,handoffKey)
        return json({connected:true,envelope:{version:1,challenge:handoffChallenge,encryptedKey:'cipherKey',iv:'cipherIv',ciphertext:'encryptedCredential'}})
      }
      histories++
      symbols.add(body.symbol)
      return json({connected:true,candles:candles(body.from,body.to)})
    }
    return route.continue()
  })
  await page.goto('http://127.0.0.1:4182/')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill('fixture')
  await button('Sign in').click()
  await button('FYERS · Connected').waitFor()
  await button('Strategies').click()
  await button('Test Daily momentum breakout').click()
  const selector=page.getByRole('combobox',{name:'Strategy',exact:true})
  await selector.waitFor()
  assert.equal(await selector.locator('option').count(),5)
  await page.getByLabel('From',{exact:true}).fill('2024-12-25')
  await page.getByLabel('Through',{exact:true}).fill(last)
  await page.getByLabel('Symbols',{exact:true}).fill('RELIANCE, CDSL, BEL')
  await button('Run backtest').click()
  await button('Use tested strategy').click({timeout:50000})
  assert.deepEqual([...symbols],['NSE:RELIANCE-EQ','NSE:CDSL-EQ','NSE:BEL-EQ'])
  assert.ok(histories>=9)
  await page.getByText('Active strategy · Buy plans',{exact:true}).waitFor()
  const rows=page.locator('.desk:visible tbody tr')
  assert.equal(await rows.count(),3)
  for(const row of await rows.all()){
    const cells=await row.locator('td').allTextContents()
    const [entry,sl,target]=cells.slice(1,4).map(s=>Number(s.replace(/[₹,]/g,'')))
    assert.ok(entry>sl&&target>entry)
  }
  const count=histories
  await page.reload()
  await button('FYERS · Connected').waitFor()
  await page.getByText('Active strategy · Buy plans',{exact:true}).waitFor()
  assert.ok(checks>=2)
  await button('Open backtest').click()
  await button('Active on this browser').waitFor()
  await page.getByLabel('Target · R',{exact:true}).fill('3')
  await button('Run backtest').click()
  await button('Use tested strategy').waitFor()
  assert.equal(histories,count)
  await button('Runner Management').click()
  const download=page.getByRole('link',{name:'Get V9 installer (test candidate) ↓'})
  await download.waitFor()
  assert.equal(await download.getAttribute('href'),'https://github.com/skmastan9999-3245/SwingLens/actions/workflows/java-runner.yml')
  await page.goto('http://127.0.0.1:4182/#runner='+'a'.repeat(64))
  await page.getByText('V8 connected — Java V9 not connected',{exact:true}).waitFor()
  assert.equal(await button('Pause scanner').count(),0)
  v9Available=true
  await page.goto('http://127.0.0.1:4182/#runner9='+'b'.repeat(64))
  await page.getByText('PAIRED HERE · JAVA V9',{exact:false}).waitFor()
  assert.ok(await page.getByText('9.0.0',{exact:true}).count())
  await button('Enable shared FYERS login').click()
  await page.getByText('Authorization saved securely on this PC. Waiting for runner verification.',{exact:true}).waitFor()
  assert.equal(sharedCount,1)
  assert.equal(pcBroker,'connected')
  // Next daily login: consent persists for this pairing, automatically resends
  // only the encrypted session if the PC needs reauthorization.
  loginId='fixture-login-2';pcBroker='reauthorization required'
  await page.reload()
  await page.getByText('Authorization saved securely on this PC. Waiting for runner verification.',{exact:true}).waitFor()
  assert.equal(sharedCount,2)
  assert.equal(pcBroker,'connected')
  await button('Pause scanner').click()
  await button('Resume scanner').waitFor()
  assert.equal(runnerPaused,true)
  await page.reload()
  await button('Resume scanner').waitFor()
  await button('Resume scanner').click()
  await button('Pause scanner').waitFor()
  assert.equal(runnerPaused,false)
  assert.ok(runnerChecks>=3)
  assert.equal(await button('Check for updates').isDisabled(),true)
  await page.getByRole('navigation').getByRole('button',{name:'Multibagger research',exact:true}).click()
  await button('Scan cached stocks').click()
  await page.getByText('1 match',{exact:true}).waitFor()
  await page.getByText('GROWTH',{exact:true}).waitFor()
  await page.getByRole('textbox',{name:'Search shortlist'}).fill('NONEXISTENT')
  await page.getByText('No matching shortlist symbols.',{exact:true}).waitFor()
  await page.getByRole('navigation').getByRole('button',{name:/Breakouts/}).click()
  await page.getByRole('button',{name:'TEST',exact:true}).waitFor()
  await page.getByRole('button',{name:'5D high',exact:true}).click()
  await page.getByRole('button',{name:'Alarm off · 5D',exact:true}).click()
  await page.getByText('1 new 5D breakout · TEST',{exact:true}).waitFor()
  await page.getByRole('img',{name:/Daily candlestick chart/}).waitFor()
  await page.setViewportSize({width:1536,height:864})
  await mkdir('test-artifacts',{recursive:true})
  await page.screenshot({path:'test-artifacts/v9-breakouts-fixture.png',fullPage:false})
  await page.getByRole('navigation').getByRole('button',{name:/Backtest/}).click()
  await page.getByText('Java portfolio research',{exact:true}).waitFor()
  await button('Run Java portfolio').click()
  await page.getByText('Final equity',{exact:true}).waitFor()
  assert.equal(javaJob,true)
  await page.getByRole('navigation').getByRole('button',{name:'Fundamentals',exact:true}).click()
  const filings=[{symbol:'NSE:TEST-EQ',periodEnd:'2025-09-30',publishedAt:'2025-11-01',source:'Fixture',currency:'INR',units:'crore',revenue:100,netProfit:20},{symbol:'NSE:TEST-EQ',periodEnd:'2026-09-30',publishedAt:'2026-11-01',source:'Fixture',currency:'INR',units:'crore',revenue:120,netProfit:25}]
  await page.getByLabel('Filing records (JSON)',{exact:true}).setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(filings))})
  await page.getByText('Comparable revenue YoY',{exact:true}).waitFor()
  assert.ok(await page.getByText('20%',{exact:true}).count())
  await page.getByRole('combobox',{name:'Research data source',exact:true}).selectOption('runner')
  await page.getByText('Authorized action source',{exact:true}).waitFor()
  assert.ok(await page.getByText('25%',{exact:true}).count())
  await button('Sync research feed').click()
  await page.getByText('Refresh queued on the paired PC.',{exact:true}).waitFor()
  await page.getByRole('combobox',{name:'Research data source',exact:true}).selectOption('manual')
  await page.getByText('20%',{exact:true}).waitFor()

  assert.deepEqual(errors,[])
  console.log('Passed production UI, four strategies, 3 symbols, planned levels, reload and cached rerun')
}catch(error){
  console.error(errors,await page.locator('[role="alert"]').allTextContents(),await page.locator('main').innerText({timeout:1500}).catch(()=>''))
  throw error
}finally{
  await browser.close()
  site.httpServer.close()
}
