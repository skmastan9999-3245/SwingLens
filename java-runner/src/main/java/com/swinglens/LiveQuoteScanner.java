package com.swinglens;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.*;
import java.util.*;

/** Bounded read-only quotes. Intraday research is separate from completed daily history. */
final class LiveQuoteScanner {
 static final ZoneId IST=ZoneId.of("Asia/Kolkata");
 record Quote(String symbol,double price,Double changePct,Long volume,String receivedAt,String quoteAt,
              boolean verified,String session,Double open,Double high,Double low,Double high1,Double high5,Double high20,Double relativeVolume,Double rangePercent){}
 static Double finite(double v){return Double.isFinite(v)&&v>0?v:null;}
 static Double priorHigh(List<BreakoutScanner.Candle> bars,int n){return bars.size()<n?null:bars.subList(bars.size()-n,bars.size()).stream().mapToDouble(BreakoutScanner.Candle::high).max().orElseThrow();}
 static boolean marketWindow(Instant at){
  var now=at.atZone(IST);return now.getDayOfWeek().getValue()<=5&&!now.toLocalTime().isBefore(LocalTime.of(9,15))&&now.toLocalTime().isBefore(LocalTime.of(15,30));
 }
 static Instant providerTime(JsonNode value){
  for(String key:List.of("tt","last_traded_time","timestamp")){
   var node=value.path(key);
   // Some provider JSON serializers encode epoch values as numeric strings or decimals.
   // Never substitute the receipt time for a missing exchange timestamp.
   if(node.isNumber()||(node.isTextual()&&node.asText().matches("[0-9]{10,13}(\\.[0-9]{1,6})?"))){
    try{
     double n=Double.parseDouble(node.asText());
     if(Double.isFinite(n)&&n>=1_000_000_000_000d&&n<10_000_000_000_000d)return Instant.ofEpochMilli((long)n);
     if(Double.isFinite(n)&&n>=1_000_000_000d&&n<10_000_000_000d)return Instant.ofEpochMilli((long)(n*1000));
    }catch(NumberFormatException|DateTimeException ignored){}
   }
  }
  return null;
 }
 static boolean fresh(Instant received,Instant provider){
  return provider!=null&&provider.atZone(IST).toLocalDate().equals(received.atZone(IST).toLocalDate())&&!provider.isAfter(received.plusSeconds(30))&&!provider.isBefore(received.minusSeconds(600));
 }
 static void run(RunnerState state,FyersClient api,List<String> symbols)throws Exception{
  var selected=symbols.stream().filter(s->!s.endsWith("-INDEX")).toList();
  var quotes=new ArrayList<Quote>();var plans=new ArrayList<StrategySignals.Plan>();
  var benchmark=state.cache.read(ScanService.BENCHMARK);
  long requestId=state.liveRequest.get();
  int verified=0,covered=0,processed=0;
  for(int offset=0;offset<selected.size();offset+=50){
   if(state.paused()||Thread.currentThread().isInterrupted()||!marketWindow(Instant.now()))break;
   var batch=selected.subList(offset,Math.min(selected.size(),offset+50));
   var payload=RunnerState.JSON.readTree(api.quotes(String.join(",",batch)));
   Instant received=Instant.now();
   for(var q:payload.path("d")){
    String symbol=q.path("n").asText();if(!batch.contains(symbol)||!"ok".equals(q.path("s").asText()))continue;
    var value=q.path("v");double price=value.path("lp").asDouble(Double.NaN),change=value.path("chp").asDouble(Double.NaN);
    if(!Double.isFinite(price)||price<=0)continue;
    long volume=value.path("volume").asLong(value.path("vol_traded_today").asLong(-1));
    Instant time=providerTime(value);
    boolean isFresh=fresh(received,time);
    var date=received.atZone(IST).toLocalDate();
    Double open=finite(value.path("open_price").asDouble(Double.NaN)),high=finite(value.path("high_price").asDouble(Double.NaN)),low=finite(value.path("low_price").asDouble(Double.NaN));
    Double h1=null,h5=null,h20=null,rv=null,range=null;
    if(isFresh)verified++;
    // The received quote can be compared to cached levels when prior close agrees.
    // Only a fresh exchange timestamp can create an actionable provisional plan.
    {
     double prior=value.path("prev_close_price").asDouble(Double.NaN);
     try{
      var old=state.cache.read(symbol).stream().filter(b->b.date().isBefore(date)).toList();
      boolean comparable=!old.isEmpty()&&!old.getLast().date().isBefore(date.minusDays(7))&&Double.isFinite(prior)&&prior>0&&Math.abs(old.getLast().close()/prior-1)<=.02;
      if(comparable){
       h1=priorHigh(old,1);h5=priorHigh(old,5);h20=priorHigh(old,20);
       if(old.size()>=20&&volume>=0){
        double avg=old.subList(old.size()-20,old.size()).stream().mapToLong(BreakoutScanner.Candle::volume).average().orElse(0);
        if(avg>0)rv=volume/avg;
       }
       if(high!=null&&low!=null&&high>low&&price>=low&&price<=high)range=100*(price-low)/(high-low);
       if(isFresh&&old.size()>=55&&volume>=0&&open!=null&&high!=null&&low!=null){
        var bars=new ArrayList<>(old);
        bars.add(new BreakoutScanner.Candle(date,open,high,low,price,volume));
        covered++;plans.addAll(StrategySignals.evaluate(symbol,bars,benchmark));
       }
      }
     }catch(IllegalArgumentException ignored){}
    }
    quotes.add(new Quote(symbol,price,Double.isFinite(change)?change:null,volume<0?null:volume,received.toString(),time==null?"":time.toString(),
     isFresh,date.toString(),open,high,low,h1,h5,h20,rv,range));
   }
   processed=Math.min(offset+50,selected.size());
   state.live="quote batches "+processed+"/"+selected.size();
   // Publish every batch so the UI sees real partial progress, not an empty page
   // until the entire NSE sweep finishes.
   publish(state,selected.size(),verified,covered,processed,quotes,plans,requestId,false);
  }
  boolean complete=processed==selected.size();
  state.live="received "+quotes.size()+" / "+selected.size()+"; fresh timestamps "+verified+(complete?"":"; partial scan");
  publish(state,selected.size(),verified,covered,processed,quotes,plans,requestId,complete);
  if(complete)state.liveCompleted=requestId;
 }
 private static void publish(RunnerState state,int symbols,int verified,int covered,int processed,List<Quote> quotes,List<StrategySignals.Plan> plans,long requestId,boolean complete)throws Exception{
  state.liveAt=Instant.now().toString();
  var report=new LinkedHashMap<String,Object>();
  report.put("state","ready");report.put("source","FYERS quote snapshots; intraday research is provisional");report.put("generatedAt",state.liveAt);
  report.put("symbols",symbols);report.put("symbolsWithHistory",covered);report.put("timestampVerified",verified);report.put("quotes",quotes);report.put("plans",plans);
  report.put("provisional",true);report.put("processed",processed);report.put("complete",complete);report.put("requestId",requestId);
  RunnerState.publish(state.dir.resolve("live-report.json"),report);
 }
}
