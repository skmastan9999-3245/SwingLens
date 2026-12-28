package com.swinglens;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;

public final class ScanService {
 static final String BENCHMARK="NSE:NIFTY50-INDEX";
 // Budget a complete NSE sweep inside Standard data API limits; never create artificial data.
 static long quoteInterval(int symbols){return 60L*Math.max(5,(375L*((symbols+49)/50)+1999)/2000);}
 static List<String> symbols(Path file)throws Exception{
  return Files.readAllLines(file).stream().map(s->s.replace("\uFEFF","").strip()).filter(s->s.matches("NSE:[A-Z0-9&._%-]{1,45}")).distinct().toList();
 }
 private static void probe(RunnerState state,FyersClient api)throws Exception{
  var quote=RunnerState.JSON.readTree(api.quotes("NSE:RELIANCE-EQ"));
  for(var q:quote.path("d"))if("ok".equals(q.path("s").asText())&&"NSE:RELIANCE-EQ".equals(q.path("n").asText())&&q.path("v").path("lp").asDouble()>0){
   state.broker="connected";state.lastVerified=Instant.now().toString();return;
  }
  throw new IllegalStateException("Quote not verified");
 }
 private static void sync(RunnerState state,Path file){
  FyersCredentials previous=null,rejected=null;
  FyersClient api=null;
  LocalDate syncedThrough=null;
  Instant nextProbe=Instant.EPOCH,nextLive=Instant.EPOCH;
  long credentialStamp=Long.MIN_VALUE;
  var credentialFile=state.dir.resolve("fyers.dpapi");
  while(!Thread.currentThread().isInterrupted()){
   try{
    if(state.paused()){state.sync="paused";state.broker="paused";nextProbe=Instant.EPOCH;Thread.sleep(3000);continue;}
    if(symbols(file).isEmpty()){state.sync="waiting for official NSE universe";Thread.sleep(10000);continue;}
    long stamp=Files.isRegularFile(credentialFile)?Files.getLastModifiedTime(credentialFile).toMillis():-1;
    if(previous==null||stamp!=credentialStamp){
     try{
      previous=stamp==-1?new FyersCredentials(System.getenv("FYERS_CLIENT_ID"),System.getenv("FYERS_ACCESS_TOKEN")):FyersCredentials.load(credentialFile);
      credentialStamp=stamp;
      api=new FyersClient(previous.clientId(),previous.accessToken(),state.dir.resolve("v82_budget.sqlite3"));
      syncedThrough=null;nextProbe=Instant.EPOCH;nextLive=Instant.EPOCH;
     }catch(Exception e){previous=null;state.broker="credentials required";state.sync="cached data available";Thread.sleep(10000);continue;}
    }
    if(previous.equals(rejected)){state.broker="reauthorization required";state.sync="waiting for new FYERS token";Thread.sleep(10000);continue;}
    if(Instant.now().isAfter(nextProbe)){
     probe(state,api);nextProbe=Instant.now().plusSeconds(90);
    }
    if(LiveQuoteScanner.marketWindow(Instant.now())&&Instant.now().isAfter(nextLive)){
     LiveQuoteScanner.run(state,api,symbols(file));nextLive=Instant.now().plusSeconds(quoteInterval(symbols(file).size()));state.nextLiveAt=nextLive.toString();
    }else if(!LiveQuoteScanner.marketWindow(Instant.now()))state.live="outside scheduled market window; last report retained";
    var end=LocalDate.now(ZoneId.of("Asia/Kolkata")).minusDays(1);
    while(end.getDayOfWeek().getValue()>5)end=end.minusDays(1);
    if(!end.equals(syncedThrough)){
     var symbols=new ArrayList<>(symbols(file));if(!symbols.contains(BENCHMARK))symbols.add(0,BENCHMARK);int completed=0,failed=0;
     for(var symbol:symbols){
      if(Thread.currentThread().isInterrupted())return;
      if(state.paused()||credentialStamp!=(Files.isRegularFile(credentialFile)?Files.getLastModifiedTime(credentialFile).toMillis():-1))break;
      state.sync="syncing "+completed+"/"+symbols.size()+" · "+failed+" retries";
      try{
       var old=state.cache.read(symbol);
       var from=old.isEmpty()?end.minusYears(5):old.getLast().date().plusDays(1);
       if(!from.isAfter(end))HistorySync.sync(api,state.cache,symbol,from,end);
       if(Instant.now().isAfter(nextProbe)){probe(state,api);nextProbe=Instant.now().plusSeconds(90);}
       if(LiveQuoteScanner.marketWindow(Instant.now())&&Instant.now().isAfter(nextLive)){
        LiveQuoteScanner.run(state,api,symbols(file));nextLive=Instant.now().plusSeconds(quoteInterval(symbols(file).size()));state.nextLiveAt=nextLive.toString();
       }
      }catch(FyersClient.AuthRequired|FyersClient.Throttled e){throw e;}
      catch(InterruptedException e){throw e;}
      catch(Exception e){failed++;}
      completed++;
     }
     if(completed==symbols.size()){
      if(failed==0)syncedThrough=end;
      state.sync="history "+(completed-failed)+"/"+symbols.size()+" · "+failed+" retries";
     }
    }
    Thread.sleep(syncedThrough!=null?10000:30000);
   }catch(FyersClient.AuthRequired e){rejected=previous;state.broker="reauthorization required";state.sync="waiting for new FYERS token";}
   catch(FyersClient.Throttled e){state.broker="rate limited";state.sync="budget or provider cooldown";if(!sleep(30000))return;}
   catch(InterruptedException e){Thread.currentThread().interrupt();return;}
   catch(Exception e){state.broker="unverified";state.sync="temporary data error; retrying";nextProbe=Instant.EPOCH;if(!sleep(30000))return;}
  }
 }
 private static boolean sleep(long ms){try{Thread.sleep(ms);return true;}catch(InterruptedException e){Thread.currentThread().interrupt();return false;}}
 public static void run(Path database,Path symbolsFile,Path output,int intervalSeconds)throws Exception{
  var cache=new CandleCache(database);cache.initialize();run(new RunnerState(output,cache),symbolsFile,intervalSeconds);
 }
 static void run(RunnerState state,Path symbolsFile,int intervalSeconds)throws Exception{
  if(intervalSeconds<60)throw new IllegalArgumentException("Minimum scan interval is 60 seconds");
  var sync=Thread.ofVirtual().start(()->sync(state,symbolsFile));
  var researchSync=Thread.ofVirtual().start(state.researchData::run);
  var universeSync=Thread.ofVirtual().start(()->SymbolUniverse.run(state,symbolsFile));
  try(var pool=Executors.newFixedThreadPool(Math.max(1,Math.min(8,Runtime.getRuntime().availableProcessors())))){
   while(!Thread.currentThread().isInterrupted()){
    state.heartbeat=Instant.now().toString();
    if(state.paused()){state.scan="paused";if(!sleep(3000))break;continue;}
    try{
     var symbols=symbols(symbolsFile).stream().filter(s->!s.endsWith("-INDEX")).toList();
     var benchmark=state.cache.read(BENCHMARK);
     var plans=new ArrayList<StrategySignals.Plan>();
     var tasks=new ArrayList<Callable<List<StrategySignals.Plan>>>();
     for(var symbol:symbols)tasks.add(()->{var bars=state.cache.read(symbol);return bars.size()<55?null:StrategySignals.evaluate(symbol,bars,benchmark);});
     int covered=0,invalid=0;
     for(var result:pool.invokeAll(tasks)){
      try{var rows=result.get();if(rows!=null){covered++;plans.addAll(rows);}}catch(ExecutionException e){invalid++;}
     }
     state.total=symbols.size();state.covered=covered;
     state.scan=symbols.isEmpty()?"waiting for symbol master":"ready";
     RunnerState.publish(state.report,Map.of("state","ready","generatedAt",Instant.now().toString(),"symbols",symbols.size(),"symbolsWithHistory",covered,"invalidSymbols",invalid,"plans",plans,"source","cached daily candles","historySync",state.sync,"benchmarkAvailable",!benchmark.isEmpty()));
    }catch(InterruptedException e){Thread.currentThread().interrupt();break;}
    catch(Exception e){state.scan="error";RunnerState.publish(state.report,Map.of("state","error","generatedAt",Instant.now().toString(),"errorType",e.getClass().getSimpleName()));}
    for(int i=0;i<intervalSeconds;i+=3){if(state.paused()||!sleep(3000))break;state.heartbeat=Instant.now().toString();}
   }
  }finally{sync.interrupt();researchSync.interrupt();universeSync.interrupt();}
 }
}
