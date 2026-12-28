package com.swinglens;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
public final class BreakoutScanner {
 public record Candle(LocalDate date,double open,double high,double low,double close,long volume) {
  public Candle { Objects.requireNonNull(date); if (!Double.isFinite(open)||!Double.isFinite(high)||!Double.isFinite(low)||!Double.isFinite(close)||low<=0||high<Math.max(open,close)||low>Math.min(open,close)||volume<0) throw new IllegalArgumentException("Invalid candle"); }
 }
 public record Signal(String symbol,LocalDate date,double close,double resistance,double relativeVolume,double ema20,double ema50,boolean breakout) {}
 public static Optional<Signal> evaluate(String symbol,List<Candle> bars) {
  if(bars.size()<50) return Optional.empty();
  double e20=bars.getFirst().close(),e50=e20,high=0,volume=0;
  for(int i=1;i<bars.size();i++){
   Candle b=bars.get(i);
   if(!b.date().isAfter(bars.get(i-1).date())) throw new IllegalArgumentException("Candles must be strictly chronological");
   e20+=(b.close()-e20)*2/21; e50+=(b.close()-e50)*2/51;
  }
  for(int i=bars.size()-21;i<bars.size()-1;i++){high=Math.max(high,bars.get(i).high());volume+=bars.get(i).volume();}
  Candle b=bars.getLast(); double rv=volume>0?b.volume()/(volume/20):0;
  return Optional.of(new Signal(symbol,b.date(),b.close(),high,rv,e20,e50,b.close()>high&&rv>=1.5&&b.close()>e20&&e20>e50));
 }
 public static List<Signal> scan(Map<String,List<Candle>> histories) throws InterruptedException,ExecutionException {
  try(var pool=Executors.newFixedThreadPool(Math.max(1,Runtime.getRuntime().availableProcessors()))){
   var tasks=new ArrayList<Callable<Optional<Signal>>>();
   histories.forEach((symbol,bars)->tasks.add(()->evaluate(symbol,bars)));
   var result=new ArrayList<Signal>();
   for(var future:pool.invokeAll(tasks)) future.get().filter(Signal::breakout).ifPresent(result::add);
   result.sort(Comparator.comparingDouble(Signal::relativeVolume).reversed().thenComparing(Signal::symbol));
   return List.copyOf(result);
  }
 }
}