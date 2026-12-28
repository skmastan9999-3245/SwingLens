// Production Vite bundle, synthetic responses and a fresh local browser profile.
// All cloud and broker calls are mocked. No live account or secrets required.
import {preview} from 'vite'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'

const site=await preview({preview:{host:'127.0.0.1',port:4182,strictPort:true}})
const browser=await chromium.launch(process.env.PLAYWRIGHT_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH,args:['--no-sandbox']}:{})
const page=await browser.newPage()
page.setDefaultTimeout(15000)
await page.clock.setFixedTime(new Date("2026-12-28T02:41:00+05:30"))
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
const uid='11111111-1111-1111-1111-111111111111'
const user={id:uid,email:'test@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{}}
let histories=0,checks=0,runnerChecks=0,runnerPaused=false,javaJob=false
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
    if(url.port==='48631'){
      if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, X-SwingLens','Access-Control-Allow-Methods':'POST','Access-Control-Allow-Private-Network':'true'}})
      assert.equal(req.headers()['x-swinglens'],'a'.repeat(64))
      const action=req.postDataJSON().action
      if(action==='pause'||action==='resume'){runnerPaused=action==='pause';return json({ok:true})}
      if(action==='scan-report')return json({state:'ready',generatedAt:new Date().toISOString(),symbols:3,symbolsWithHistory:3,plans:[]})
      if(action==='status'){runnerChecks++;return json({protocol:9,version:'9.0.0',paused:runnerPaused,scanner:'ready',broker:'connected',heartbeat:new Date().toISOString(),lastVerified:new Date().toISOString(),symbols:3,candles:1234,covered:3,total:3,updatesEnabled:false,researchEnabled:true,message:'Unsigned fixture',worker:'history ready'})}
      if(action==='backtest-start'){javaJob=true;return json({id:'fixture-job',state:'loading'})}
      if(action==='backtest-status')return json(javaJob?{id:'fixture-job',state:'complete',result:{finalEquity:112500,netReturn:.125,cagr:.125,maxDrawdown:.065,winRate:.5,totalCosts:500,eligibleSymbols:3,tradeCount:0,skippedOrders:0,benchmarkAvailable:true,curve:[{date:'2025-01-01',equity:100000},{date:'2026-01-01',equity:112500}],perStrategy:[],openPositions:[]}}:{id:'',state:'idle'})
      if(action==='backtest-trades')return json({offset:0,total:0,trades:[]})
      return json({})
    }
    if(url.pathname==='/api/fyers'){
      const body=req.postDataJSON()
      if(body.action==='status'){
        checks++
        return json({connected:true,verifiedAt:new Date().toISOString()})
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
  assert.equal(await selector.locator('option').count(),4)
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
  const download=page.getByRole('link',{name:'Download Windows installer ↓'})
  await download.waitFor()
  assert.equal(await download.getAttribute('href'),'https://github.com/skmastan9999-3245/SwingLens/releases/latest/download/SwingLensSetup.exe')
  await page.goto('http://127.0.0.1:4182/#runner='+'a'.repeat(64))
  await page.getByText('PAIRED HERE',{exact:false}).waitFor()
  assert.ok(await page.getByText('9.0.0',{exact:true}).count())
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
  assert.deepEqual(errors,[])
  console.log('Passed production UI, four strategies, 3 symbols, planned levels, reload and cached rerun')
}catch(error){
  console.error(errors,await page.locator('[role="alert"]').allTextContents(),await page.locator('main').innerText({timeout:1500}).catch(()=>''))
  throw error
}finally{
  await browser.close()
  site.httpServer.close()
}
