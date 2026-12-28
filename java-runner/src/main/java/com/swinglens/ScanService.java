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
  try(var pool=Executors.newFixedThreadPool(Math.max(1,Runtime.getRuntime().availableProcessors()))){
   while(!Thread.currentThread().isInterrupted()){
    try{
     var symbols=Files.readAllLines(symbolsFile).stream().map(String::strip).filter(s->s.startsWith("NSE:")).distinct().toList();
     var plans=new ArrayList<StrategySignals.Plan>();
     int covered=0;
     var tasks=new ArrayList<Callable<List<StrategySignals.Plan>>>();
     for(var symbol:symbols){var bars=cache.read(symbol);if(bars.size()>=55){covered++;tasks.add(()->StrategySignals.evaluate(symbol,bars));}}
     for(var result:pool.invokeAll(tasks))plans.addAll(result.get());
     publish(output,Map.of("state","ready","generatedAt",Instant.now().toString(),"symbols",symbols.size(),"symbolsWithHistory",covered,"plans",plans,"source","cached daily candles"));
    }catch(InterruptedException e){Thread.currentThread().interrupt();break;}
    catch(Exception e){publish(output,Map.of("state","error","generatedAt",Instant.now().toString(),"errorType",e.getClass().getSimpleName()));}
    Thread.sleep(java.time.Duration.ofSeconds(intervalSeconds));
   }
  }
 }
}
