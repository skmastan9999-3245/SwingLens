package com.swinglens;

import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;

/** Official FYERS NSE capital-market symbol master, independent of broker credentials. */
final class SymbolUniverse {
 static final URI MASTER=URI.create("https://public.fyers.in/sym_details/NSE_CM.csv");
 static final int MAX=8*1024*1024;
 // CSV header order documented by FYERS: instrument type index 2, ticker index 9.
 static List<String> row(String line){
  var fields=new ArrayList<String>();var b=new StringBuilder();boolean quoted=false;
  for(int i=0;i<line.length();i++){
   char c=line.charAt(i);
   if(c=='"'){
    if(quoted&&i+1<line.length()&&line.charAt(i+1)=='"'){b.append('"');i++;}
    else quoted=!quoted;
   }else if(c==','&&!quoted){fields.add(b.toString().strip());b.setLength(0);}
   else b.append(c);
  }
  if(quoted)throw new IllegalArgumentException("Unterminated CSV cell");
  fields.add(b.toString().strip());return fields;
 }
 static List<String> parse(String csv){
  var symbols=new TreeSet<String>();
  for(var line:csv.split("\\R")){
   if(line.isBlank())continue;
   if(line.length()>4096)throw new IllegalArgumentException("Oversized symbol row");
   var cells=row(line);
   if(cells.size()<12)continue;
   String symbol=cells.get(9);
   // FYERS CM instrument type 0 is equity; exclude ETF, index, debt and derivative instruments.
   if("0".equals(cells.get(2))&&"10".equals(cells.get(10))&&symbol.matches("NSE:[A-Z0-9&._%-]{1,45}-[A-Z0-9]{1,5}")&&!symbol.endsWith("-INDEX"))symbols.add(symbol);
  }
  return List.copyOf(symbols);
 }
 static List<String> download()throws Exception{
  var http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build();
  var response=http.send(HttpRequest.newBuilder(MASTER).timeout(Duration.ofSeconds(25)).header("User-Agent","SwingLensV9").GET().build(),HttpResponse.BodyHandlers.ofInputStream());
  try(var stream=response.body()){
   if(response.statusCode()!=200||response.headers().firstValueAsLong("Content-Length").orElse(0)>MAX)throw new IOException("Symbol master unavailable");
   var task=new FutureTask<byte[]>(()->stream.readNBytes(MAX+1));Thread.ofVirtual().start(task);
   byte[] raw;try{raw=task.get(25,TimeUnit.SECONDS);}finally{task.cancel(true);}
   if(raw.length>MAX)throw new IOException("Oversized symbol master");
   var symbols=parse(new String(raw,StandardCharsets.UTF_8));
   if(symbols.size()<1000||symbols.size()>10000)throw new IOException("Unexpected universe size");
   return symbols;
  }
 }
 static void run(RunnerState state,Path file){
  if("true".equals(System.getenv("GITHUB_ACTIONS"))){state.universeSource="CI fixture";return;}
  while(!Thread.currentThread().isInterrupted()){
   long wait=900000;
   try{
    var old=ScanService.symbols(file);
    var meta=state.dir.resolve("symbol-master.json");
    if(!old.isEmpty()&&Files.isRegularFile(meta)){
     var data=RunnerState.JSON.readTree(meta.toFile());
     var updated=Instant.parse(data.path("updatedAt").asText());
     if(updated.isAfter(Instant.now().minus(Duration.ofHours(24)))&&!updated.isAfter(Instant.now())){
      state.universeSource="FYERS official equity master";state.universeUpdatedAt=updated.toString();Thread.sleep(wait);continue;
     }
    }
    state.universeSource=old.isEmpty()?"Waiting for FYERS symbol master":"Refreshing symbol master; existing universe retained";
    var symbols=download();
    // Reject suspicious truncation even when the minimum count is met.
    if(old.size()>1000&&symbols.size()<old.size()*.65)throw new IOException("Unexpected universe shrinkage");
    Path backup=state.dir.resolve("nse_symbols.pre-master.txt");
    if(!old.isEmpty()&&!Files.exists(backup))Files.copy(file,backup);
    Path temp=Files.createTempFile(file.toAbsolutePath().getParent(),"symbols-",".tmp");
    try{Files.write(temp,symbols,StandardCharsets.UTF_8);Files.move(temp,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);}
    finally{Files.deleteIfExists(temp);}
    state.universeUpdatedAt=Instant.now().toString();
    RunnerState.publish(meta,Map.of("updatedAt",state.universeUpdatedAt,"symbols",symbols.size(),"source",MASTER.toString()));
    state.universeSource="FYERS official equity master";
   }catch(InterruptedException e){Thread.currentThread().interrupt();return;}
   catch(Exception e){state.universeSource="Symbol master unavailable; existing universe retained";}
   try{Thread.sleep(wait);}catch(InterruptedException e){Thread.currentThread().interrupt();return;}
  }
 }
}
