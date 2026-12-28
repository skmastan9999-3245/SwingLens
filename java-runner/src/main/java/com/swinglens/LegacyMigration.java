package com.swinglens;

import java.nio.file.*;
import java.sql.*;
import java.util.*;

/** Snapshot only; V7/V8 files and credentials remain untouched. */
final class LegacyMigration {
 static void snapshot(Path source,Path target)throws Exception{
  if(Files.exists(target)||!Files.isRegularFile(source))return;
  Files.createDirectories(target.toAbsolutePath().getParent());
  var temp=Files.createTempDirectory(target.toAbsolutePath().getParent(),"migration-");
  var copy=temp.resolve("snapshot.sqlite3");
  try{
   try(var c=DriverManager.getConnection("jdbc:sqlite:"+source.toAbsolutePath().toUri()+"?mode=ro")){
    try(var s=c.createStatement()){s.execute("PRAGMA busy_timeout=20000");}
    try(var p=c.prepareStatement("VACUUM INTO ?")){p.setString(1,copy.toString());p.execute();}
   }
   try(var c=DriverManager.getConnection("jdbc:sqlite:"+copy.toAbsolutePath());var s=c.createStatement();var r=s.executeQuery("PRAGMA quick_check")){
    if(!r.next()||!"ok".equals(r.getString(1)))throw new IllegalStateException("Invalid legacy snapshot");
   }
   // No replacement: installer must never destroy an existing V9 cache.
   Files.move(copy,target);
  }finally{Files.deleteIfExists(copy);Files.deleteIfExists(temp);}
 }
 static void migrate(Path v7,Path v8,Path state)throws Exception{
  Files.createDirectories(state);
  for(String name:List.of("fyers_history.sqlite3","v82_budget.sqlite3")){
   Path source=v8.resolve("market").resolve(name);
   if(!Files.isRegularFile(source))source=v7.resolve(name);
   snapshot(source,state.resolve(name));
  }
  if(System.getProperty("os.name").startsWith("Windows")){
   for(String name:List.of("fyers.dpapi","release.dpapi")){
    Path old=v8.resolve(name),target=state.resolve(name);
    if(!Files.exists(target)&&Files.isRegularFile(old))try{
     FyersCredentials.load(old);Files.copy(old,target);
    }catch(Exception ignored){/* Exact-vault or manual credential migration can follow. */}
   }
  }
  var symbols=state.resolve("nse_symbols.txt");
  if(!Files.exists(symbols)){
   var names=Files.isRegularFile(v7.resolve("nse_symbols.txt"))?ScanService.symbols(v7.resolve("nse_symbols.txt")):List.<String>of();
   if(names.isEmpty()&&Files.isRegularFile(state.resolve("fyers_history.sqlite3"))){
    var list=new ArrayList<String>();
    try(var c=DriverManager.getConnection("jdbc:sqlite:"+state.resolve("fyers_history.sqlite3"));var s=c.createStatement();var r=s.executeQuery("SELECT DISTINCT symbol FROM candles WHERE symbol LIKE 'NSE:%' ORDER BY symbol")){while(r.next())list.add(r.getString(1));}
    names=list;
   }
   if(names.isEmpty())throw new IllegalStateException("Existing NSE symbol file required; retain V7 or supply nse_symbols.txt");
   Files.write(symbols,names,StandardOpenOption.CREATE_NEW);
  }
  new CandleCache(state.resolve("fyers_history.sqlite3")).initialize();
  if(ScanService.symbols(symbols).isEmpty())throw new IllegalStateException("Empty symbol universe");
  Path pair=state.resolve("browser.json");
  if(!Files.exists(pair)&&Files.isRegularFile(v8.resolve("browser.json"))){
   String key=RunnerState.JSON.readTree(v8.resolve("browser.json").toFile()).path("key").asText();
   if(key.matches("[a-f0-9]{64}"))RunnerState.publish(pair,Map.of("key",key));
  }
  if(!Files.exists(pair)){
   byte[] key=new byte[32];new java.security.SecureRandom().nextBytes(key);
   RunnerState.publish(pair,Map.of("key",HexFormat.of().formatHex(key)));
  }
 }
}
