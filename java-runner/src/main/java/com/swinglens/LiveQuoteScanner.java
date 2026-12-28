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
   if(node.isIntegralNumber()){
    long n=node.asLong();try{if(n>1000000000000L)return Instant.ofEpochMilli(n);if(n>1000000000L)return Instant.ofEpochSecond(n);}catch(DateTimeException ignored){}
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
  int verified=0,covered=0;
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
    if(isFresh){
     verified++;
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
       if(old.size()>=55&&volume>=0&&open!=null&&high!=null&&low!=null){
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
   state.live="quote batches "+Math.min(offset+50,selected.size())+"/"+selected.size();
  }
  state.liveAt=Instant.now().toString();state.live="received "+quotes.size()+" / "+selected.size()+"; fresh timestamps "+verified;
  RunnerState.publish(state.dir.resolve("live-report.json"),Map.of("state","ready","source","FYERS quote snapshots; intraday research is provisional","generatedAt",state.liveAt,"symbols",selected.size(),"symbolsWithHistory",covered,"timestampVerified",verified,"quotes",quotes,"plans",plans,"provisional",true));
 }
}
