package com.swinglens;
import com.fasterxml.jackson.databind.*;
import java.time.*;
import java.util.*;
public final class HistorySync {
 private static final ObjectMapper JSON=new ObjectMapper();
 public static List<BreakoutScanner.Candle> parse(String body) throws Exception {
  JsonNode root=JSON.readTree(body);
  if(root==null)throw new IllegalStateException("Empty FYERS history response");
  if("no_data".equals(root.path("s").asText()))return List.of();
  if(!"ok".equals(root.path("s").asText()))throw new IllegalStateException("FYERS history not successful");
  JsonNode rows=root.path("candles");
  if(!rows.isArray())throw new IllegalStateException("Missing candles");
  var result=new TreeMap<LocalDate,BreakoutScanner.Candle>();
  for(var row:rows){
   if(!row.isArray()||row.size()<6||!row.get(0).isIntegralNumber()||!row.get(5).isIntegralNumber())throw new IllegalArgumentException("Invalid candle");
   for(int i=1;i<=4;i++)if(!row.get(i).isNumber())throw new IllegalArgumentException("Invalid OHLC");
   var date=Instant.ofEpochSecond(row.get(0).longValue()).atZone(ZoneId.of("Asia/Kolkata")).toLocalDate();
   result.put(date,new BreakoutScanner.Candle(date,row.get(1).doubleValue(),row.get(2).doubleValue(),row.get(3).doubleValue(),row.get(4).doubleValue(),row.get(5).longValue()));
  }
  return List.copyOf(result.values());
 }
 public static int sync(FyersClient api,CandleCache cache,String symbol,LocalDate from,LocalDate to) throws Exception {
  if(to.isBefore(from))throw new IllegalArgumentException("Invalid date range");
  int count=0;
  for(var start=from;!start.isAfter(to);){
   var end=start.plusDays(364);if(end.isAfter(to))end=to;
   var bars=parse(api.history(symbol,start,end));
   if(bars.stream().anyMatch(b->b.date().isBefore(from)||b.date().isAfter(to)))throw new IllegalStateException("History outside requested range");
   if(!bars.isEmpty())cache.write(symbol,bars);count+=bars.size();start=end.plusDays(1);
  }
  return count;
 }
}