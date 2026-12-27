package com.swinglens;
import java.time.LocalDate;
import java.util.*;
public final class Backtest {
 public record Trade(LocalDate entryDate,LocalDate exitDate,double entry,double stop,double target,double exit,double netReturn,String reason){}
 public static List<Trade> run(String symbol,List<BreakoutScanner.Candle> bars,double risk,double reward,int maxDays,double cost){
  if(!Double.isFinite(risk)||risk<=0||risk>=1||!Double.isFinite(reward)||reward<=0||maxDays<1||!Double.isFinite(cost)||cost<0||cost>=1)throw new IllegalArgumentException("Invalid parameters");
  var trades=new ArrayList<Trade>();
  for(int i=49;i+1<bars.size();i++){
   if(!BreakoutScanner.evaluate(symbol,bars.subList(0,i+1)).orElseThrow().breakout())continue;
   int start=i+1,end=Math.min(start+maxDays-1,bars.size()-1);
   double entry=bars.get(start).open(),stop=entry*(1-risk),target=entry*(1+risk*reward),exit=bars.get(end).close();
   int j=start;String reason="time";
   for(;j<=end;j++){
    var b=bars.get(j);
    if(b.open()<=stop){exit=b.open();reason="gap stop";break;}
    if(b.open()>=target){exit=b.open();reason="gap target";break;}
    if(b.low()<=stop){exit=stop;reason="stop";break;}
    if(b.high()>=target){exit=target;reason="target";break;}
   }
   int last=Math.min(j,end);
   if(j>end&&end==bars.size()-1&&end-start+1<maxDays)reason="end of data";
   trades.add(new Trade(bars.get(start).date(),bars.get(last).date(),entry,stop,target,exit,exit*(1-cost)/(entry*(1+cost))-1,reason));
   i=last-1;
  }
  return List.copyOf(trades);
 }
}