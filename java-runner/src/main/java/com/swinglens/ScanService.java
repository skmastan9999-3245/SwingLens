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
  var client=System.getenv("FYERS_CLIENT_ID");var token=System.getenv("FYERS_ACCESS_TOKEN");
  FyersClient api=client!=null&&!client.isBlank()&&token!=null&&!token.isBlank()?new FyersClient(client,token):null;
  java.time.LocalDate syncedThrough=null;
  java.time.Instant nextSync=Instant.EPOCH;
  try(var pool=Executors.newFixedThreadPool(Math.max(1,Runtime.getRuntime().availableProcessors()))){
   while(!Thread.currentThread().isInterrupted()){
    try{
     var symbols=Files.readAllLines(symbolsFile).stream().map(String::strip).filter(s->s.startsWith("NSE:")).distinct().toList();
     var today=java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata"));
     var end=today.minusDays(1);
     String syncState=api==null?"credentials unavailable":"cached";
     if(api!=null&&!end.equals(syncedThrough)&&!Instant.now().isBefore(nextSync)){
      int completed=0;
      try{
       for(var symbol:symbols){
        var old=cache.read(symbol);
        var from=old.isEmpty()?end.minusYears(5):old.getLast().date().plusDays(1);
        if(!from.isAfter(end))HistorySync.sync(api,cache,symbol,from,end);
        completed++;
        publish(output,Map.of("state","syncing","generatedAt",Instant.now().toString(),"symbols",symbols.size(),"completed",completed));
       }
       syncedThrough=end;syncState="completed";
      }catch(InterruptedException e){throw e;}
      catch(Exception e){syncState="paused: "+e.getClass().getSimpleName();nextSync=Instant.now().plusSeconds(3600);}
     }
     var plans=new ArrayList<StrategySignals.Plan>();
     int covered=0;
     var tasks=new ArrayList<Callable<List<StrategySignals.Plan>>>();
     for(var symbol:symbols){var bars=cache.read(symbol);if(bars.size()>=55){covered++;tasks.add(()->StrategySignals.evaluate(symbol,bars));}}
     for(var result:pool.invokeAll(tasks))plans.addAll(result.get());
     publish(output,Map.of("state","ready","generatedAt",Instant.now().toString(),"symbols",symbols.size(),"symbolsWithHistory",covered,"plans",plans,"source","cached daily candles","historySync",syncState));
    }catch(InterruptedException e){Thread.currentThread().interrupt();break;}
    catch(Exception e){publish(output,Map.of("state","error","generatedAt",Instant.now().toString(),"errorType",e.getClass().getSimpleName()));}
    Thread.sleep(java.time.Duration.ofSeconds(intervalSeconds));
   }
  }
 }
}
