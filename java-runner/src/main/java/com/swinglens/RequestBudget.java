package com.swinglens;
import java.nio.file.Path;
import java.sql.*;
import java.time.Instant;
public final class RequestBudget {
 private final String url;
 public RequestBudget(Path path){url="jdbc:sqlite:"+path.toAbsolutePath();}
 public void reserve(boolean history) throws SQLException {
  try(var c=DriverManager.getConnection(url);var s=c.createStatement()){
   s.execute("PRAGMA busy_timeout=20000");
   s.execute("CREATE TABLE IF NOT EXISTS request_budget(ts INTEGER NOT NULL, history INTEGER NOT NULL)");
   s.execute("BEGIN IMMEDIATE");
   try{
    long now=Instant.now().getEpochSecond();
    try(var p=c.prepareStatement("DELETE FROM request_budget WHERE ts<=?")){p.setLong(1,now-86400);p.executeUpdate();}
    try(var rs=s.executeQuery("SELECT COUNT(*),COALESCE(SUM(history),0) FROM request_budget")){
     rs.next();if(rs.getLong(1)>=4000||(history&&rs.getLong(2)>=3600))throw new SQLException("Local FYERS request budget exhausted");
    }
    try(var p=c.prepareStatement("INSERT INTO request_budget VALUES(?,?)")){p.setLong(1,now);p.setInt(2,history?1:0);p.executeUpdate();}
    s.execute("COMMIT");
   }catch(SQLException|RuntimeException e){s.execute("ROLLBACK");throw e;}
  }
 }
}
