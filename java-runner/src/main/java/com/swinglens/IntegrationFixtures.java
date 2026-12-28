package com.swinglens;

import java.nio.file.*;
import java.net.*;
import java.net.http.*;
import java.time.LocalDate;
import java.security.*;
import java.util.*;

final class IntegrationFixtures {
 static void check(boolean value,String message){if(!value)throw new IllegalStateException(message);}
 static void run()throws Exception{
  ResearchDataFixtures.run();
  FyersHandoffFixtures.run();
  check(SymbolUniverse.parse("101,\"Example, Ltd\",0,1,0.05,ISIN,session,0,0,NSE:TEST-EQ,10,10\n102,Example ETF,9,1,0.05,ISIN,session,0,0,NSE:ETF-EQ,10,10").equals(List.of("NSE:TEST-EQ")),"Official symbol master parser");
  check(ScanService.quoteInterval(2843)>=600&&ScanService.quoteInterval(50)==300,"Quote cadence budget");
  Path root=Files.createTempDirectory("swinglens-integration-");
  try{
   Path v7=Files.createDirectories(root.resolve("legacy")),v8=Files.createDirectories(root.resolve("v8")),state=root.resolve("state");
   var legacy=new CandleCache(v7.resolve("fyers_history.sqlite3"));legacy.initialize();
   var bars=List.of(new BreakoutScanner.Candle(LocalDate.of(2025,1,2),100,105,95,103,1000));
   legacy.write("NSE:TEST-EQ",bars);
   Files.writeString(v7.resolve("nse_symbols.txt"),"NSE:TEST-EQ\n");
   var oldBudget=new RequestBudget(v7.resolve("v82_budget.sqlite3"));oldBudget.reserve(true);oldBudget.cooldown();
   RunnerState.publish(v8.resolve("browser.json"),Map.of("key","a".repeat(64)));
   LegacyMigration.migrate(v7,v8,state);
   String v9Key=RunnerState.JSON.readTree(state.resolve("browser.json").toFile()).path("key").asText();
   check(v9Key.matches("[a-f0-9]{64}")&&!v9Key.equals("a".repeat(64)),"V9 must use an independent pairing key");
   var cache=new CandleCache(state.resolve("fyers_history.sqlite3"));check(cache.read("NSE:TEST-EQ").equals(bars),"Legacy history migration");
   boolean limited=false;try{new RequestBudget(state.resolve("v82_budget.sqlite3")).reserve(true);}catch(FyersClient.Throttled e){limited=true;}
   check(limited,"Legacy cooldown not preserved");
   legacy.write("NSE:ADDED-EQ",bars);
   LegacyMigration.migrate(v7,v8,state);
   check(cache.read("NSE:ADDED-EQ").isEmpty(),"Migration overwrote existing data");
   check(RunnerState.JSON.readTree(state.resolve("browser.json").toFile()).path("key").asText().equals(v9Key),"Existing V9 pairing lost");
   var runner=new RunnerState(state.resolve("scan-report.json"),cache);
   RunnerState.publish(runner.report,Map.of("state","ready","plans",List.of()));
   runner.research=new ResearchJobs(cache,state.resolve("nse_symbols.txt"));
   Path pair=state.resolve("browser.json");String token=RunnerState.JSON.readTree(pair.toFile()).path("key").asText();
   try(var bridge=ScanBridge.run(runner,pair,0)){
    var url=URI.create("http://127.0.0.1:"+bridge.port()+"/v1");
    var http=HttpClient.newHttpClient();
    String origin="https://swinglens-two.vercel.app";
    check(post(http,url,"https://example.org",token,"{\"action\":\"status\"}").statusCode()==403,"Foreign origin accepted");
    check(post(http,url,origin,"bad","{\"action\":\"status\"}").statusCode()==403,"Wrong key accepted");
    var status=post(http,url,origin,token,"{\"action\":\"status\"}");
    check(status.statusCode()==200&&RunnerState.JSON.readTree(status.body()).path("candles").asInt()==1,"Status failed");
    var begin=post(http,url,origin,token,"{\"action\":\"fyers-handoff-start\"}");
    check(begin.statusCode()==200&&RunnerState.JSON.readTree(begin.body()).path("version").asInt()==1,"Paired FYERS handoff challenge failed");
    check(post(http,url,origin,"bad","{\"action\":\"fyers-handoff-start\"}").statusCode()==403,"Unpaired handoff accepted");
    if(System.getProperty("os.name").startsWith("Windows")){
     var info=RunnerState.JSON.convertValue(RunnerState.JSON.readTree(begin.body()),new com.fasterxml.jackson.core.type.TypeReference<Map<String,Object>>(){});
     var body=RunnerState.JSON.writeValueAsString(Map.of("action","fyers-handoff-accept","envelope",FyersHandoffFixtures.envelope(info,"{\"clientId\":\"TESTAPP-100\",\"accessToken\":\"BRIDGE_FIXTURE_ONLY\"}")));
     check(post(http,url,origin,token,body).statusCode()==200,"Paired encrypted token handoff failed");
     check(FyersCredentials.load(state.resolve("fyers.dpapi")).equals(new FyersCredentials("TESTAPP-100","BRIDGE_FIXTURE_ONLY")),"Actual bridge DPAPI handoff did not persist");
     check(post(http,url,origin,token,body).statusCode()==400,"Bridge handoff replay accepted");
    }
    var researchStatus=post(http,url,origin,token,"{\"action\":\"research-data-status\"}");
    check(researchStatus.statusCode()==200&&!RunnerState.JSON.readTree(researchStatus.body()).path("configured").asBoolean(),"Research feed status failed");
    check(post(http,url,origin,token,"{\"action\":\"research-data-sync\"}").statusCode()==400,"Unconfigured research sync accepted");
    check(post(http,url,origin,token,"{\"action\":\"research-filings\",\"symbol\":\"NSE:TEST-EQ\",\"asOf\":\"2025-01-03\"}").statusCode()==200,"Research query failed");
    check(post(http,url,origin,token,"{\"action\":\"pause\"}").statusCode()==200&&runner.paused(),"Pause failed");
    check(post(http,url,origin,token,"{\"action\":\"resume\"}").statusCode()==200&&!runner.paused(),"Resume failed");
    check(post(http,url,origin,token,"{\"action\":\"check\"}").statusCode()==409,"Unsigned updater exposed");
    Files.writeString(state.resolve("update-enabled"),"");
    check(post(http,url,origin,token,"{\"action\":\"check\"}").statusCode()==200&&Files.isRegularFile(state.resolve("check")),"Check failed");
    var history=post(http,url,origin,token,"{\"action\":\"history\",\"page\":0,\"from\":\"2025-01-01\",\"to\":\"2025-01-04\"}");
    check(history.statusCode()==200&&RunnerState.JSON.readTree(history.body()).path("data").path("NSE:TEST-EQ").size()==1,"History failed");
    check(post(http,url,origin,token,"{\"action\":\"history\",\"page\":-1,\"from\":\"2025-01-01\",\"to\":\"2025-01-04\"}").statusCode()==400,"Invalid paging accepted");
    var one=post(http,url,origin,token,"{\"action\":\"history-symbol\",\"symbol\":\"NSE:TEST-EQ\",\"from\":\"2025-01-01\",\"to\":\"2025-01-04\"}");
    check(one.statusCode()==200&&RunnerState.JSON.readTree(one.body()).path("candles").size()==1,"Single-symbol history failed");
    check(post(http,url,origin,token,"{\"action\":\"scan-report\"}").statusCode()==200,"Report failed");
    var series=new ArrayList<BreakoutScanner.Candle>();
    var day=LocalDate.of(2025,1,1);
    for(int i=0;i<70;i++){double p=100+i;series.add(new BreakoutScanner.Candle(day.plusDays(i),p,p+1,p-1,p,i==59?3000:1000));}
    cache.write("NSE:TEST-EQ",series);
    var launched=post(http,url,origin,token,"{\"action\":\"backtest-start\",\"from\":\"2025-02-01\",\"to\":\"2025-03-12\"}");
    check(launched.statusCode()==200,"Backtest launch failed");
    String id=RunnerState.JSON.readTree(launched.body()).path("id").asText();
    com.fasterxml.jackson.databind.JsonNode job=null;
    for(int i=0;i<50;i++){
     job=RunnerState.JSON.readTree(post(http,url,origin,token,"{\"action\":\"backtest-status\",\"id\":\""+id+"\"}").body());
     if("complete".equals(job.path("state").asText()))break;
     Thread.sleep(100);
    }
    check(job!=null&&"complete".equals(job.path("state").asText())&&job.path("result").path("eligibleSymbols").asInt()==1,"Portfolio job not complete");
    check(post(http,url,origin,token,"{\"action\":\"backtest-trades\",\"id\":\""+id+"\",\"offset\":0}").statusCode()==200,"Portfolio trades page failed");
    // A separate bounded holdout job must not select on the test period.
    for(int i=0;i<20&&Files.exists(state.resolve("research-active"));i++)Thread.sleep(50);
    var validation=post(http,url,origin,token,"{\"action\":\"backtest-start\",\"mode\":\"validation\",\"from\":\"2025-02-01\",\"trainingEnd\":\"2025-03-05\",\"to\":\"2025-03-12\",\"symbols\":[\"NSE:TEST-EQ\"]}");
    check(validation.statusCode()==200,"Validation job launch failed");
    String validationId=RunnerState.JSON.readTree(validation.body()).path("id").asText();
    for(int i=0;i<50;i++){
     job=RunnerState.JSON.readTree(post(http,url,origin,token,"{\"action\":\"backtest-status\",\"id\":\""+validationId+"\"}").body());
     if("complete".equals(job.path("state").asText()))break;
     Thread.sleep(100);
    }
    check("complete".equals(job.path("state").asText())&&job.path("validation").path("trainingScores").size()==12,"Holdout job failed");
    check(runner.requestLive()==1&&runner.requestLive()==1,"Live refresh requests must coalesce");
    runner.liveCompleted=1;
    check(runner.requestLive()==2,"Later live refresh request not queued");
    var now=java.time.Instant.parse("2025-01-02T05:00:00Z");
    check(LiveQuoteScanner.providerTime(RunnerState.JSON.readTree("{\"tt\":\"1735794000\"}")).equals(java.time.Instant.ofEpochSecond(1735794000)),"String provider timestamp");
    check(LiveQuoteScanner.providerTime(RunnerState.JSON.readTree("{\"tt\":1735794000.5}")).equals(java.time.Instant.ofEpochMilli(1735794000500L)),"Decimal provider timestamp");
    check(LiveQuoteScanner.providerTime(RunnerState.JSON.readTree("{\"tt\":0}"))==null,"Invalid quote timestamp accepted");
    check(LiveQuoteScanner.marketWindow(now)&&LiveQuoteScanner.fresh(now,now.minusSeconds(30))&&!LiveQuoteScanner.fresh(now,now.minusSeconds(3600))&&!LiveQuoteScanner.fresh(now,null),"Quote freshness guard failed");

   }
   Path signed=Files.createDirectories(root.resolve("signed"));
   var keys=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
   Files.write(signed.resolve(SignedRelease.JAR),new byte[]{1,2,3,4});
   var raw=RunnerState.JSON.writeValueAsBytes(Map.of("product","SwingLensJava","platform","windows-x64","protocol",1,"version","9.1.0","size",4,"sha256",HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(new byte[]{1,2,3,4}))));
   var signer=Signature.getInstance("Ed25519");signer.initSign(keys.getPrivate());signer.update(raw);
   Files.write(signed.resolve(SignedRelease.MANIFEST),raw);Files.write(signed.resolve(SignedRelease.SIG),signer.sign());
   check(SignedRelease.verify(signed,keys.getPublic()).version().equals("9.1.0"),"Signed release validation failed");
   check(SignedRelease.compare("9.1.0","9.0.9")>0,"Version ordering");
   Files.write(signed.resolve(SignedRelease.JAR),new byte[]{4,3,2,1});
   boolean rejected=false;try{SignedRelease.verify(signed,keys.getPublic());}catch(SignatureException e){rejected=true;}
   check(rejected,"Tampered worker accepted");
   rejected=false;try{SignedRelease.verify(signed,KeyPairGenerator.getInstance("Ed25519").generateKeyPair().getPublic());}catch(SignatureException e){rejected=true;}
   check(rejected,"Wrong signing key accepted");
   System.out.println("Integration fixtures passed: cache migration, budget cooldown, authenticated bridge, history, controls, and signed release tamper rejection");
  }finally{try(var paths=Files.walk(root)){for(Path path:paths.sorted(Comparator.reverseOrder()).toList())Files.deleteIfExists(path);}}
 }
 private static HttpResponse<String> post(HttpClient http,URI uri,String origin,String token,String body)throws Exception{
  return http.send(HttpRequest.newBuilder(uri).timeout(java.time.Duration.ofSeconds(10)).header("Origin",origin).header("Content-Type","application/json").header("X-SwingLens",token).POST(HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());
 }
 // Test-only key/manifest creation; no release trust key or production secret.
 static void prepareBadUpdate(Path state)throws Exception{
  var key=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
  Files.write(state.resolve("test-public.der"),key.getPublic().getEncoded());
  var dir=Files.createDirectories(state.resolve("slots").resolve("9.1.0"));
  byte[] payload={1,2,3,4};Files.write(dir.resolve(SignedRelease.JAR),payload);
  byte[] manifest=RunnerState.JSON.writeValueAsBytes(Map.of("product","SwingLensJava","platform","windows-x64","protocol",1,"version","9.1.0","size",payload.length,"sha256",HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(payload))));
  var sig=Signature.getInstance("Ed25519");sig.initSign(key.getPrivate());sig.update(manifest);
  Files.write(dir.resolve(SignedRelease.MANIFEST),manifest);Files.write(dir.resolve(SignedRelease.SIG),sig.sign());
  RunnerState.publish(state.resolve("java-active.json"),Map.of("current","9.1.0","floor","9.1.0"));
 }
}
