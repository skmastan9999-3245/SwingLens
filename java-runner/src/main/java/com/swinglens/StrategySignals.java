package com.swinglens;
import java.util.*;
public final class StrategySignals {
 public record Plan(String strategy,String symbol,double trigger,double stop,double target,double rewardRisk,long volume,double averageVolume20,double relativeVolume){}
 private static double ema(List<BreakoutScanner.Candle> bars,int period){double e=bars.getFirst().close();for(var b:bars)e+=(b.close()-e)*2/(period+1);return e;}
 private static double high(List<BreakoutScanner.Candle> bars){return bars.stream().mapToDouble(BreakoutScanner.Candle::high).max().orElseThrow();}
 private static double low(List<BreakoutScanner.Candle> bars){return bars.stream().mapToDouble(BreakoutScanner.Candle::low).min().orElseThrow();}
 private static void add(List<Plan> out,String name,String symbol,double entry,double stop,List<BreakoutScanner.Candle> bars){if(stop>0&&entry>stop&&(entry-stop)/entry<=0.10){int n=bars.size();double avg=bars.subList(n-21,n-1).stream().mapToLong(BreakoutScanner.Candle::volume).average().orElse(0);long vol=bars.getLast().volume();out.add(new Plan(name,symbol,entry,stop,entry+2*(entry-stop),2,vol,avg,avg>0?vol/avg:0));}}
 public static List<Plan> evaluate(String symbol,List<BreakoutScanner.Candle> bars){
  if(bars.size()<55)return List.of();
  var base=BreakoutScanner.evaluate(symbol,bars).orElseThrow();
  int n=bars.size();var b=bars.getLast();double e20=ema(bars,20),e50=ema(bars,50);
  var recent=bars.subList(n-5,n);var prior=bars.subList(n-20,n-5);
  var out=new ArrayList<Plan>();
  if(base.breakout())add(out,"Momentum breakout",symbol,b.high(),low(recent),bars);
  if(e20>e50&&b.low()<=e20&&b.close()>e20&&b.close()>b.open())add(out,"EMA pullback",symbol,b.high(),low(recent),bars);
  double narrow=high(recent)-low(recent),wide=high(prior)-low(prior);
  double v5=recent.stream().mapToLong(BreakoutScanner.Candle::volume).average().orElse(0),v15=prior.stream().mapToLong(BreakoutScanner.Candle::volume).average().orElse(0);
  if(e20>e50&&b.close()>e20&&wide>0&&narrow<=wide*0.6&&v15>0&&v5<=v15*0.7)add(out,"Contraction watch",symbol,high(recent),low(recent),bars);
  return List.copyOf(out);
 }
}