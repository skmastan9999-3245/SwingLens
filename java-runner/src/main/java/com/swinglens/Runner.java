package com.swinglens;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
public final class Runner {
 public static void main(String[] args) throws Exception {
  if (args.length == 1 && args[0].equals("--self-test")) {
   try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
    if (pool.submit(() -> 42).get() != 42) throw new IllegalStateException("Executor failed");
   }
   var bars=new ArrayList<BreakoutScanner.Candle>();
   for(int i=0;i<60;i++){
    double p=100+i+(i==59?5:0);
    bars.add(new BreakoutScanner.Candle(LocalDate.of(2025,1,1).plusDays(i),p,p+1,p-1,p,i==59?3000:1000));
   }
   if(BreakoutScanner.scan(Map.of("NSE:TEST-EQ",bars)).size()!=1) throw new IllegalStateException("Breakout fixture failed");
   var quiet=new ArrayList<>(bars);
   var b=quiet.getLast();
   quiet.set(59,new BreakoutScanner.Candle(b.date(),b.open(),b.high(),b.low(),b.close(),1000));
   if(!BreakoutScanner.scan(Map.of("NSE:TEST-EQ",quiet)).isEmpty()) throw new IllegalStateException("Volume filter failed");
   System.out.println("Java runtime and scanner self-test passed"); return;
  }
  System.err.println("V9 prototype: live service not configured. Use --self-test.");
  System.exit(2);
 }
}