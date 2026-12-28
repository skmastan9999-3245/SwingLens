package com.swinglens;

import java.nio.file.*;
import java.nio.channels.*;
import java.security.PublicKey;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;

/** Stable launcher; only the worker jar changes. Active version is committed after readiness. */
final class Supervisor {
 final Path state,bundled,slots;
 final PublicKey key;
 @FunctionalInterface interface UpdateSource{boolean stage(Path dir,PublicKey key,String floor)throws Exception;}
 private final UpdateSource fixture;
 private Process worker;
 private Path marker;
 private String active=SignedRelease.VERSION,floor=SignedRelease.VERSION;
 Supervisor(Path state,Path bundled,Path keyPath)throws Exception{this(state,bundled,keyPath,null);}
 Supervisor(Path state,Path bundled,Path keyPath,UpdateSource fixture)throws Exception{
  this.fixture=fixture;
  this.state=state.toAbsolutePath();this.bundled=bundled.toAbsolutePath();slots=this.state.resolve("slots");
  Files.createDirectories(slots);
  key=Files.isRegularFile(keyPath)?SignedRelease.key(keyPath):null;
 }
 private void status(String message){
  try{RunnerState.publish(state.resolve("updates.json"),Map.of("message",message,"at",Instant.now().toString()));}catch(Exception ignored){}
  diagnostic(message);
 }
 private void diagnostic(String message){
  try{
   var path=state.resolve("java-supervisor.log");
   if(Files.exists(path)&&Files.size(path)>500000)Files.move(path,state.resolve("java-supervisor.log.old"),StandardCopyOption.REPLACE_EXISTING);
   Files.writeString(path,Instant.now()+" "+message+System.lineSeparator(),StandardOpenOption.CREATE,StandardOpenOption.APPEND);
  }catch(Exception ignored){}
 }
 private void journal()throws Exception{RunnerState.publish(state.resolve("java-active.json"),Map.of("current",active,"floor",floor));}
 private Path artifact(String version)throws Exception{
  if(version.equals(SignedRelease.VERSION))return bundled;
  if(key==null)throw new SecurityException("No update trust anchor");
  var dir=slots.resolve(version);
  if(!version.equals(SignedRelease.verify(dir,key).version()))throw new SecurityException("Slot version mismatch");
  return dir.resolve(SignedRelease.JAR);
 }
 private void recover()throws Exception{
  var file=state.resolve("java-active.json");
  if(Files.isRegularFile(file)){
   var saved=RunnerState.JSON.readTree(file.toFile());String candidate=saved.path("current").asText(),savedFloor=saved.path("floor").asText();
   if(SignedRelease.compare(savedFloor,SignedRelease.VERSION)>=0)floor=savedFloor;
   try{if(SignedRelease.compare(candidate,floor)<=0){artifact(candidate);active=candidate;}}catch(Exception ignored){active=SignedRelease.VERSION;}
  }
  journal();
 }
 private boolean launch(String version)throws Exception{
  Path jar=artifact(version);
  Files.deleteIfExists(state.resolve("research-active"));
  marker=state.resolve("ready-"+UUID.randomUUID());
  String javaExe=Path.of(System.getProperty("java.home"),"bin",System.getProperty("os.name").startsWith("Windows")?"java.exe":"java").toString();
  var pb=new ProcessBuilder(javaExe,"-Dswinglens.version="+version,"-jar",jar.toString(),"--serve",
    state.resolve("fyers_history.sqlite3").toString(),state.resolve("nse_symbols.txt").toString(),
    state.resolve("scan-report.json").toString(),state.resolve("browser.json").toString(),"60");
  pb.environment().put("SWINGLENS_PARENT_READY",marker.toString());
  pb.redirectOutput(ProcessBuilder.Redirect.DISCARD);pb.redirectError(state.resolve("java-worker-startup.log").toFile());
  worker=pb.start();diagnostic("Launching worker "+version+" pid="+worker.pid());
  long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);
  while(worker.isAlive()&&System.nanoTime()<deadline){
   if(Files.isRegularFile(marker)&&Files.readString(marker).equals(worker.pid()+" "+version)){
    Thread.sleep(3000);boolean alive=worker.isAlive();
    diagnostic("Readiness "+(alive?"confirmed":"lost")+" for "+version);
    if(alive)RunnerState.publish(state.resolve("worker-confirmed.json"),Map.of("pid",worker.pid(),"version",version));
    return alive;
   }
   Thread.sleep(250);
  }
  diagnostic("Worker startup failed: "+(worker.isAlive()?"timeout":"exit="+worker.exitValue()));
  return false;
 }
 private synchronized void stop(){
  if(worker!=null){
   try{worker.getOutputStream().close();if(!worker.waitFor(5,TimeUnit.SECONDS)){worker.destroy();if(!worker.waitFor(5,TimeUnit.SECONDS))worker.destroyForcibly().waitFor(5,TimeUnit.SECONDS);}}
   catch(Exception e){worker.destroyForcibly();}
   worker=null;
  }
  if(marker!=null)try{Files.deleteIfExists(marker);}catch(Exception ignored){}
  try{Files.deleteIfExists(state.resolve("worker-confirmed.json"));}catch(Exception ignored){}
 }
 private void check()throws Exception{
  if(Files.exists(state.resolve("research-active"))){status("Update deferred while portfolio backtest is running");return;}
  if(key==null){status("Signed update key not provisioned; installed worker retained");return;}
  var credentials=state.resolve("release.dpapi");
  if(fixture==null&&!Files.isRegularFile(credentials)){status("Private release access not configured; installed worker retained");return;}
  Path temp=Files.createTempDirectory(slots,"download-");
  try{
   boolean staged=fixture!=null?fixture.stage(temp,key,floor):new SignedRelease.Feed(FyersCredentials.load(credentials).accessToken()).stage(temp,key,floor);
   if(!staged){status("No newer signed V9 release");return;}
   if(Files.exists(state.resolve("research-active"))){status("Update deferred while portfolio backtest is running");return;}
   var version=SignedRelease.verify(temp,key).version();Path dest=slots.resolve(version);
   if(!Files.exists(dest))Files.move(temp,dest,StandardCopyOption.ATOMIC_MOVE);
   if(!version.equals(SignedRelease.verify(dest,key).version()))throw new SecurityException("Staged version mismatch");
   // Persist anti-replay floor before switching; active remains last known good on interruption.
   floor=version;journal();String old=active;
   stop();
   try{
    if(!launch(version))throw new IllegalStateException("Readiness failed");
    active=version;journal();status("Running verified V9 update "+version);
   }catch(Exception e){
    stop();active=old;journal();
    if(!launch(old))throw new IllegalStateException("Rollback startup failed");
    status("Rolled back unsuccessful update "+version+" to "+old);
   }
  }finally{if(Files.exists(temp)){try(var stream=Files.list(temp)){for(var path:stream.toList())Files.deleteIfExists(path);}Files.deleteIfExists(temp);}}
 }
 void run()throws Exception{
  try(var lockFile=FileChannel.open(state.resolve("supervisor.lock"),StandardOpenOption.CREATE,StandardOpenOption.WRITE);var lock=lockFile.tryLock()){
   if(lock==null)throw new IllegalStateException("V9 supervisor already running");
   var hook=new Thread(this::stop);Runtime.getRuntime().addShutdownHook(hook);
   try{
    recover();
    if(key!=null)Files.writeString(state.resolve("update-enabled"),"");else Files.deleteIfExists(state.resolve("update-enabled"));
    int delay=5;
    while(!Files.exists(state.resolve("stop"))){
     try{if(launch(active))break;}
     catch(Exception e){diagnostic("Startup failed: "+e.getClass().getSimpleName());}
     stop();
     if(!active.equals(SignedRelease.VERSION)){active=SignedRelease.VERSION;journal();continue;}
     status("Bundled worker not ready; retrying in "+delay+" seconds");
     Thread.sleep(delay*1000L);delay=Math.min(300,delay*2);
    }
    long started=System.nanoTime(),nextCheck=started;delay=5;
    while(!Thread.currentThread().isInterrupted()&&!Files.exists(state.resolve("stop"))){
     if(worker==null||!worker.isAlive()){
      stop();status("Worker stopped; restarting in "+delay+" seconds");
      Thread.sleep(delay*1000L);
      // Early crash after activation: fall back to bundled image; keep anti-replay floor.
      if(System.nanoTime()-started<TimeUnit.MINUTES.toNanos(5)&&!active.equals(SignedRelease.VERSION)){active=SignedRelease.VERSION;journal();}
      try{if(!launch(active)){stop();delay=Math.min(300,delay*2);continue;}}
      catch(Exception e){diagnostic("Restart failed: "+e.getClass().getSimpleName());stop();delay=Math.min(300,delay*2);continue;}
      started=System.nanoTime();delay=Math.min(300,delay*2);
     }
     if(System.nanoTime()-started>TimeUnit.MINUTES.toNanos(5))delay=5;
     boolean requested=Files.deleteIfExists(state.resolve("check"));
     if(System.nanoTime()>=nextCheck||requested){
      nextCheck=System.nanoTime()+TimeUnit.MINUTES.toNanos(5);
      try{check();}catch(Exception e){status("Update check failed ("+e.getClass().getSimpleName()+"); installed version retained");}
     }
     Thread.sleep(1000);
    }
   }finally{stop();try{Runtime.getRuntime().removeShutdownHook(hook);}catch(IllegalStateException ignored){}}
  }
 }
}
