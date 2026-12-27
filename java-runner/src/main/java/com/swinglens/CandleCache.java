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
  try(var c=connect();var s=c.createStatement()){s.execute("CREATE TABLE IF NOT EXISTS candles(symbol TEXT,date TEXT,open REAL,high REAL,low REAL,close REAL,volume INTEGER,PRIMARY KEY(symbol,date))");s.execute("CREATE UNIQUE INDEX IF NOT EXISTS sl_symbol_date ON candles(symbol,date)");}
 }
 public List<BreakoutScanner.Candle> read(String symbol) throws SQLException {
  var bars=new ArrayList<BreakoutScanner.Candle>();
  try(var c=connect();var p=c.prepareStatement("SELECT date,open,high,low,close,volume FROM candles WHERE symbol=? ORDER BY date")){
   p.setString(1,symbol);
   try(var rs=p.executeQuery()){while(rs.next())bars.add(new BreakoutScanner.Candle(LocalDate.parse(rs.getString(1)),rs.getDouble(2),rs.getDouble(3),rs.getDouble(4),rs.getDouble(5),rs.getLong(6)));}
  }
  return List.copyOf(bars);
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