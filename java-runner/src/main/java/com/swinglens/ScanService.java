package com.swinglens;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import com.fasterxml.jackson.databind.ObjectMapper;
public final class ScanService {
 private static final ObjectMapper JSON=new ObjectMapper();
 private static void publish(Path file,Map<String,Object> status)throws Exception{
  Path target=file.toAbsolutePath();
  Files.createDirectories(target.getParent());
  Path temp=Files.createTempFile(target.getParent(),"scan-",".tmp");
  try{JSON.writeValue(temp.toFile(),status);Files.move(temp,target,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);}
  finally{Files.deleteIfExists(temp);}
 }
 public static void run(Path database,Path symbolsFile,Path output,int intervalSeconds)throws Exception{
  if(intervalSeconds<60)throw new IllegalArgumentException("Minimum scan interval is 60 seconds");
  var cache=new CandleCache(database);cache.initialize();
  var credentialFile=output.toAbsolutePath().resolveSibling("fyers.dpapi");
  var syncState=new java.util.concurrent.atomic.AtomicReference<String>("waiting for credentials");
  Thread sync=Thread.ofVirtual().start(()->{
   FyersCredentials previous=null;
   FyersClient api=null;
   java.time.LocalDate syncedThrough=null;
   while(!Thread.currentThread().isInterrupted()){
    try{
     FyersCredentials current;
     try{
      if(Files.isRegularFile(credentialFile))current=FyersCredentials.load(credentialFile);
      else current=new FyersCredentials(System.getenv("FYERS_CLIENT_ID"),System.getenv("FYERS_ACCESS_TOKEN"));
     }catch(Exception e){
      syncState.set("credentials unavailable");
      Thread.sleep(java.time.Duration.ofMinutes(1));continue;
     }
     if(!current.equals(previous)){
      api=new FyersClient(current.clientId(),current.accessToken());
      previous=current;syncedThrough=null;
     }
     var end=java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).minusDays(1);
     if(!end.equals(syncedThrough)){
      var symbols=Files.readAllLines(symbolsFile).stream().map(String::strip).filter(s->s.startsWith("NSE:")).distinct().toList();
      int completed=0;
      for(var symbol:symbols){
       if(Thread.currentThread().isInterrupted())return;
       syncState.set("syncing "+completed+"/"+symbols.size());
       var old=cache.read(symbol);
       var from=old.isEmpty()?end.minusYears(5):old.getLast().date().plusDays(1);
       if(!from.isAfter(end))HistorySync.sync(api,cache,symbol,from,end);
       completed++;
      }
      syncedThrough=end;syncState.set("completed "+completed+"/"+symbols.size());
     }
     Thread.sleep(java.time.Duration.ofMinutes(5));
    }catch(InterruptedException e){Thread.currentThread().interrupt();return;}
    catch(Exception e){
     syncState.set("paused: "+e.getClass().getSimpleName());
     try{Thread.sleep(java.time.Duration.ofHours(1));}catch(InterruptedException stop){Thread.currentThread().interrupt();return;}
    }
   }
  });
  try(var pool=Executors.newFixedThreadPool(Math.max(1,Runtime.getRuntime().availableProcessors()))){
   while(!Thread.currentThread().isInterrupted()){
    try{
     var symbols=Files.readAllLines(symbolsFile).stream().map(String::strip).filter(s->s.startsWith("NSE:")).distinct().toList();
     var plans=new ArrayList<StrategySignals.Plan>();
     int covered=0;
     var tasks=new ArrayList<Callable<List<StrategySignals.Plan>>>();
     for(var symbol:symbols){var bars=cache.read(symbol);if(bars.size()>=55){covered++;tasks.add(()->StrategySignals.evaluate(symbol,bars));}}
     for(var result:pool.invokeAll(tasks))plans.addAll(result.get());
     publish(output,Map.of("state","ready","generatedAt",Instant.now().toString(),"symbols",symbols.size(),"symbolsWithHistory",covered,"plans",plans,"source","cached daily candles","historySync",syncState.get()));
    }catch(InterruptedException e){Thread.currentThread().interrupt();break;}
    catch(Exception e){publish(output,Map.of("state","error","generatedAt",Instant.now().toString(),"errorType",e.getClass().getSimpleName()));}
    Thread.sleep(java.time.Duration.ofSeconds(intervalSeconds));
   }
  }finally{if(sync!=null)sync.interrupt();}
 }
}
