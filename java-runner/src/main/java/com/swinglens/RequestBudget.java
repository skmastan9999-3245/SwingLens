package com.swinglens;
import java.nio.file.Path;
import java.sql.*;
import java.time.Instant;
public final class RequestBudget {
 private final String url;
 public RequestBudget(Path path){url="jdbc:sqlite:"+path.toAbsolutePath();}
 private Connection connect() throws SQLException{
  var c=DriverManager.getConnection(url);
  try(var s=c.createStatement()){
   s.execute("PRAGMA busy_timeout=20000");
   // Retain V8's stricter aggregate budget and persisted cooldown without resetting the quota.
   s.execute("CREATE TABLE IF NOT EXISTS requests(ts REAL)");
   s.execute("CREATE TABLE IF NOT EXISTS cooldown(id INTEGER PRIMARY KEY, until REAL)");
  }catch(SQLException e){c.close();throw e;}
  return c;
 }
 public void reserve(boolean history)throws SQLException,InterruptedException{
  try(var c=connect();var s=c.createStatement()){
   s.execute("BEGIN IMMEDIATE");
   try{
    double now=System.currentTimeMillis()/1000.0;
    try(var p=c.prepareStatement("DELETE FROM requests WHERE ts<=?")){p.setDouble(1,now-86400);p.executeUpdate();}
    try(var rs=s.executeQuery("SELECT until FROM cooldown WHERE id=1")){if(rs.next()&&rs.getDouble(1)>now)throw new FyersClient.Throttled();}
    long count;double last;
    try(var rs=s.executeQuery("SELECT COUNT(*),COALESCE(MAX(ts),0) FROM requests")){rs.next();count=rs.getLong(1);last=rs.getDouble(2);}
    // Reserve at least 2,500 requests for quote sweeps and health probes.
    if(count>=(history?2000:4500)||last>now+5)throw new FyersClient.Throttled();
    long delay=(long)Math.ceil((last+1.6-now)*1000);if(delay>0)Thread.sleep(delay);
    try(var p=c.prepareStatement("INSERT INTO requests VALUES(?)")){p.setDouble(1,System.currentTimeMillis()/1000.0);p.executeUpdate();}
    s.execute("COMMIT");
   }catch(SQLException|RuntimeException|InterruptedException e){s.execute("ROLLBACK");throw e;}
  }
 }
 public void cooldown()throws SQLException{
  try(var c=connect();var p=c.prepareStatement("INSERT INTO cooldown VALUES(1,?) ON CONFLICT(id) DO UPDATE SET until=MAX(until,excluded.until)")){
   p.setLong(1,Instant.now().plusSeconds(300).getEpochSecond());p.executeUpdate();
  }
 }
}
