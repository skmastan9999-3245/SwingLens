package com.swinglens;
import java.nio.file.Path;
import java.sql.*;
import java.time.LocalDate;
import java.util.*;
public final class CandleCache {
 private final String url;
 public CandleCache(Path file){url="jdbc:sqlite:"+file.toAbsolutePath();}
 private Connection connect() throws SQLException {
  var c=DriverManager.getConnection(url);
  try(var s=c.createStatement()){s.execute("PRAGMA busy_timeout=20000");}catch(SQLException e){c.close();throw e;}
  return c;
 }
 public void initialize() throws SQLException {
  try(var c=connect();var s=c.createStatement()){s.execute("PRAGMA journal_mode=WAL");s.execute("CREATE TABLE IF NOT EXISTS candles(symbol TEXT,date TEXT,open REAL,high REAL,low REAL,close REAL,volume INTEGER,PRIMARY KEY(symbol,date))");s.execute("CREATE UNIQUE INDEX IF NOT EXISTS sl_symbol_date ON candles(symbol,date)");}
 }
 public List<BreakoutScanner.Candle> read(String symbol) throws SQLException {
  var bars=new ArrayList<BreakoutScanner.Candle>();
  try(var c=connect();var p=c.prepareStatement("SELECT date,open,high,low,close,volume FROM candles WHERE symbol=? ORDER BY date")){
   p.setString(1,symbol);
   try(var rs=p.executeQuery()){while(rs.next())bars.add(new BreakoutScanner.Candle(LocalDate.parse(rs.getString(1)),rs.getDouble(2),rs.getDouble(3),rs.getDouble(4),rs.getDouble(5),rs.getLong(6)));}
  }
  return List.copyOf(bars);
 }
 public List<BreakoutScanner.Candle> readRange(String symbol,LocalDate from,LocalDate to)throws SQLException{
  var result=new ArrayList<BreakoutScanner.Candle>();
  try(var c=connect();var p=c.prepareStatement("SELECT date,open,high,low,close,volume FROM candles WHERE symbol=? AND date BETWEEN ? AND ? ORDER BY date")){
   p.setString(1,symbol);p.setString(2,from.toString());p.setString(3,to.toString());
   try(var r=p.executeQuery()){while(r.next())result.add(new BreakoutScanner.Candle(LocalDate.parse(r.getString(1)),r.getDouble(2),r.getDouble(3),r.getDouble(4),r.getDouble(5),r.getLong(6)));}
  }
  return List.copyOf(result);
 }
 public Map<String,Object> stats() throws SQLException {
  try(var c=connect();var s=c.createStatement();var r=s.executeQuery("SELECT COUNT(DISTINCT symbol),COUNT(*) FROM candles WHERE symbol LIKE 'NSE:%'")){
   r.next();return Map.of("symbols",r.getLong(1),"candles",r.getLong(2));
  }
 }
 public Map<String,Object> historySymbol(String symbol,LocalDate from,LocalDate to)throws SQLException{
  if(!symbol.matches("NSE:[A-Z0-9&._%-]{1,45}")||to.isBefore(from)||to.isAfter(from.plusDays(2400)))throw new IllegalArgumentException("Invalid symbol or history range");
  var result=new ArrayList<List<Object>>();
  try(var c=connect();var p=c.prepareStatement("SELECT date,open,high,low,close,volume FROM candles WHERE symbol=? AND date BETWEEN ? AND ? ORDER BY date LIMIT 2401")){
   p.setString(1,symbol);p.setString(2,from.toString());p.setString(3,to.toString());
   try(var r=p.executeQuery()){while(r.next())result.add(List.of(r.getString(1),r.getDouble(2),r.getDouble(3),r.getDouble(4),r.getDouble(5),r.getLong(6)));}
  }
  var bars=readRange(symbol,from,to);
  return Map.of("symbol",symbol,"candles",result,"zones",PriceZones.detect(bars,to,120,3,3,5),"technical",TrendResearch.technical(symbol,bars,readRange(ScanService.BENCHMARK,from,to),to));
 }
 public Map<String,Object> history(LocalDate from,LocalDate to,int offset) throws SQLException {
  if(offset<0||offset>20000||to.isBefore(from)||to.isAfter(from.plusDays(2400)))throw new IllegalArgumentException("Invalid history range");
  var result=new LinkedHashMap<String,List<List<Object>>>();
  try(var c=connect()){
   c.setAutoCommit(false);
   long total;
   try(var s=c.createStatement();var r=s.executeQuery("SELECT COUNT(DISTINCT symbol) FROM candles WHERE symbol LIKE 'NSE:%'")){r.next();total=r.getLong(1);}
   try(var p=c.prepareStatement("SELECT DISTINCT symbol FROM candles WHERE symbol LIKE 'NSE:%' ORDER BY symbol LIMIT 40 OFFSET ?")){
    p.setInt(1,offset);
    try(var r=p.executeQuery()){while(r.next())result.put(r.getString(1),new ArrayList<>());}
   }
   try(var p=c.prepareStatement("SELECT date,open,high,low,close,volume FROM candles WHERE symbol=? AND date BETWEEN ? AND ? ORDER BY date LIMIT 2401")){
    for(var entry:result.entrySet()){
     p.setString(1,entry.getKey());p.setString(2,from.toString());p.setString(3,to.toString());
     try(var r=p.executeQuery()){while(r.next())entry.getValue().add(List.of(r.getString(1),r.getDouble(2),r.getDouble(3),r.getDouble(4),r.getDouble(5),r.getLong(6)));}
    }
   }
   c.commit();return Map.of("total",total,"count",result.size(),"data",result);
  }
 }
 public void write(String symbol,List<BreakoutScanner.Candle> bars) throws SQLException {
  try(var c=connect()){
   c.setAutoCommit(false);
   try(var p=c.prepareStatement("INSERT INTO candles(symbol,date,open,high,low,close,volume) VALUES(?,?,?,?,?,?,?) ON CONFLICT(symbol,date) DO UPDATE SET open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume")){
    for(var b:bars){p.setString(1,symbol);p.setString(2,b.date().toString());p.setDouble(3,b.open());p.setDouble(4,b.high());p.setDouble(5,b.low());p.setDouble(6,b.close());p.setLong(7,b.volume());p.addBatch();}
    p.executeBatch();c.commit();
   }catch(SQLException e){c.rollback();throw e;}
  }
 }
}