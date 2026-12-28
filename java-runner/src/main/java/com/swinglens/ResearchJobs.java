package com.swinglens;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import java.util.concurrent.CancellationException;

/** One bounded, cancelable portfolio research job per local worker. No broker calls. */
final class ResearchJobs {
 private final CandleCache cache;
 private final Path symbols,activeMarker;
 private volatile String id="",phase="idle",message="";
 private volatile int done,total;
 private volatile Backtest.PortfolioResult result;
 private volatile StrategyValidation.Result validationResult;
 private Thread worker;
 ResearchJobs(CandleCache cache,Path symbols){this.cache=cache;this.symbols=symbols;this.activeMarker=symbols.toAbsolutePath().resolveSibling("research-active");}
 synchronized Map<String,Object> start(JsonNode request){
  if(worker!=null&&worker.isAlive())throw new IllegalStateException("Research already running");
  var from=LocalDate.parse(request.path("from").asText());var to=LocalDate.parse(request.path("to").asText());
  var today=LocalDate.now(ZoneId.of("Asia/Kolkata"));
  if(!to.isBefore(today)||to.isBefore(from)||to.isAfter(from.plusDays(1825))||from.isBefore(today.minusYears(6)))throw new IllegalArgumentException("Use completed dates, maximum five years");
  var defaults=Backtest.Config.defaults();var c=request.path("config");
  var config=new Backtest.Config(num(c,"initialCapital",defaults.initialCapital()),num(c,"riskFraction",defaults.riskFraction()),num(c,"maxPositionFraction",defaults.maxPositionFraction()),
   integer(c,"maxPositions",defaults.maxPositions()),integer(c,"maxSessions",defaults.maxSessions()),num(c,"feeBps",defaults.feeBps()),num(c,"slippageBps",defaults.slippageBps()),num(c,"maxEntryGapFraction",defaults.maxEntryGapFraction()));
  var selection=new LinkedHashSet<String>();var requested=request.path("strategies");
  if(requested.isMissingNode())selection.addAll(StrategySignals.STRATEGIES);
  else{
   if(!requested.isArray()||requested.isEmpty()||requested.size()>StrategySignals.STRATEGIES.size())throw new IllegalArgumentException("Select a strategy");
   for(var name:requested){if(!name.isTextual()||!StrategySignals.STRATEGIES.contains(name.asText()))throw new IllegalArgumentException("Invalid strategy");selection.add(name.asText());}
  }
  boolean validate="validation".equals(request.path("mode").asText());
  LocalDate split=validate?LocalDate.parse(request.path("trainingEnd").asText()):from;
  Set<String> validationSymbols=new LinkedHashSet<>();
  if(validate){
   if(!split.isAfter(from)||!split.isBefore(to))throw new IllegalArgumentException("Validation requires disjoint chronological dates");
   var symbolList=request.path("symbols");
   if(!symbolList.isArray()||symbolList.isEmpty()||symbolList.size()>30)throw new IllegalArgumentException("Choose 1-30 validation symbols");
   for(var symbol:symbolList){
    if(!symbol.isTextual()||!symbol.asText().matches("NSE:[A-Z0-9&._%-]{1,45}")||symbol.asText().endsWith("-INDEX"))throw new IllegalArgumentException("Invalid validation symbol");
    validationSymbols.add(symbol.asText());
   }
  }
  try{java.nio.file.Files.writeString(activeMarker,"");}catch(java.io.IOException e){throw new IllegalStateException("Research job marker unavailable");}
  id=UUID.randomUUID().toString();phase="loading";message="Reading cached completed candles";result=null;validationResult=null;done=0;total=0;
  worker=Thread.ofVirtual().start(()->{
   try{
    var names=ScanService.symbols(symbols).stream().filter(s->!s.endsWith("-INDEX")&&(!validate||validationSymbols.contains(s))).toList();
    if(names.size()>5000)throw new IllegalArgumentException("Universe too large");
    total=names.size();var data=new LinkedHashMap<String,List<BreakoutScanner.Candle>>();
    var benchmark=cache.readRange(ScanService.BENCHMARK,from.minusDays(400),to);
    for(String symbol:names){
     if(Thread.currentThread().isInterrupted())throw new CancellationException();
     var bars=cache.readRange(symbol,from.minusDays(400),to);if(!bars.isEmpty())data.put(symbol,bars);done++;
    }
    if(data.isEmpty())throw new IllegalStateException("No cached history for period");
    phase="calculating";message=validate?"Selecting on training dates; testing once on holdout":"Simulating shared capital portfolio";
    if(validate){
     var candidates=new ArrayList<StrategyValidation.Candidate>();
     for(String strategy:selection)for(int hold:List.of(10,20))candidates.add(new StrategyValidation.Candidate(strategy+" / "+hold+"D",Set.of(strategy),hold,config.maxEntryGapFraction()));
     var computed=StrategyValidation.evaluate(data,benchmark,from,split,split.plusDays(1),to,config,candidates,5);
     if(Thread.currentThread().isInterrupted())throw new CancellationException();validationResult=computed;
    }else{
     var computed=Backtest.portfolio(data,benchmark,from,to,config,selection);
     if(Thread.currentThread().isInterrupted())throw new CancellationException();result=computed;
    }
    message="Complete";phase="complete";
   }catch(CancellationException e){phase="cancelled";message="Cancelled";}
   catch(Exception e){if(Thread.currentThread().isInterrupted()){phase="cancelled";message="Cancelled";}else{phase="failed";message="Research failed ("+e.getClass().getSimpleName()+")";}}
   finally{try{java.nio.file.Files.deleteIfExists(activeMarker);}catch(Exception ignored){}}
  });
  return Map.of("id",id,"state",phase);
 }
 private static double num(JsonNode node,String key,double fallback){
  if(!node.has(key))return fallback;
  if(!node.path(key).isNumber())throw new IllegalArgumentException("Invalid configuration");
  return node.path(key).doubleValue();
 }
 private static int integer(JsonNode node,String key,int fallback){
  if(!node.has(key))return fallback;
  if(!node.path(key).isIntegralNumber()||!node.path(key).canConvertToInt())throw new IllegalArgumentException("Invalid configuration");
  return node.path(key).intValue();
 }
 synchronized Map<String,Object> status(String requested){
  if(!requested.isEmpty()&&!id.equals(requested))throw new IllegalArgumentException("Unknown job");
  var out=new LinkedHashMap<String,Object>();out.put("id",id);out.put("state",phase);out.put("message",message);out.put("done",done);out.put("total",total);
  var current=result;
  if("complete".equals(phase)&&current!=null){
   ObjectNode view=RunnerState.JSON.valueToTree(current);view.remove("trades");
   view.put("tradeCount",current.trades().size());out.put("result",view);
  }
  var validated=validationResult;
  if("complete".equals(phase)&&validated!=null){
   ObjectNode view=RunnerState.JSON.valueToTree(validated);
   for(String field:List.of("selectedTraining","outOfSample"))if(view.path(field) instanceof ObjectNode p){
    p.remove("trades");p.remove("curve");p.remove("openPositions");
   }
   out.put("validation",view);
  }
  return out;
 }
 synchronized Map<String,Object> trades(String requested,int offset){
  if(!id.equals(requested)||!"complete".equals(phase)||result==null||offset<0||offset>result.trades().size())throw new IllegalArgumentException("Invalid result page");
  var all=result.trades();return Map.of("total",all.size(),"offset",offset,"trades",all.subList(offset,Math.min(all.size(),offset+250)));
 }
 synchronized Map<String,Object> cancel(String requested){
  if(!id.equals(requested)||worker==null)throw new IllegalArgumentException("Unknown job");
  if(worker.isAlive())worker.interrupt();return Map.of("ok",true);
 }
}
