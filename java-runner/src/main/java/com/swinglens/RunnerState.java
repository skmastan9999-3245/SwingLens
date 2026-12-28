package com.swinglens;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;

final class RunnerState {
 static final ObjectMapper JSON=new ObjectMapper();
 final Path dir,report;
 final CandleCache cache;
 final ResearchData researchData;
 ResearchJobs research;
 volatile String live="not yet verified";
 volatile String universeSource="Local symbol cache",universeUpdatedAt="";
 volatile String liveAt="", nextLiveAt="";
 final java.util.concurrent.atomic.AtomicLong liveRequest=new java.util.concurrent.atomic.AtomicLong();
 volatile long liveCompleted;
 synchronized long requestLive(){
  long pending=liveRequest.get();
  return pending>liveCompleted?pending:liveRequest.incrementAndGet();
 }
 volatile String broker="unverified", sync="starting", scan="starting";
 volatile String version=System.getProperty("swinglens.version","9.0.0");
 volatile String heartbeat=Instant.now().toString();
 volatile String lastVerified="";
 volatile int total,covered;
 RunnerState(Path report,CandleCache cache) {
  this.report=report.toAbsolutePath();this.dir=this.report.getParent();this.cache=cache;this.researchData=new ResearchData(this.dir);
 }
 boolean paused(){return Files.exists(dir.resolve("pause"));}
 void pause(boolean value)throws Exception{
  if(value)Files.writeString(dir.resolve("pause"),"");else Files.deleteIfExists(dir.resolve("pause"));
 }
 static void publish(Path target,Object body)throws Exception{
  target=target.toAbsolutePath();Files.createDirectories(target.getParent());
  Path temp=Files.createTempFile(target.getParent(),"state-",".tmp");
  try{JSON.writeValue(temp.toFile(),body);Files.move(temp,target,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);}
  finally{Files.deleteIfExists(temp);}
 }
 Map<String,Object> status()throws Exception{
  var result=new HashMap<String,Object>(cache.stats());
  result.put("version",version);result.put("protocol",9);result.put("fyersHandoff",1);result.put("paused",paused());
  result.put("worker",sync);result.put("scanner",scan);result.put("broker",broker);
  result.put("lastVerified",lastVerified);result.put("researchEnabled",research!=null);result.put("live",live);result.put("liveAt",liveAt);result.put("heartbeat",heartbeat);result.put("universeSource",universeSource);result.put("universeUpdatedAt",universeUpdatedAt);result.put("total",total);result.put("covered",covered);
  String update="Signed update supervisor not configured";
  boolean enabled=Files.isRegularFile(dir.resolve("update-enabled"));
  Path file=dir.resolve("updates.json");
  if(Files.isRegularFile(file)&&Files.size(file)<65536)try{update=JSON.readTree(file.toFile()).path("message").asText(update);}catch(Exception ignored){}
  result.put("qualityStrategy",1);result.put("liveScanControl",1);result.put("liveRequest",liveRequest.get());result.put("liveCompleted",liveCompleted);result.put("nextLiveAt",nextLiveAt);
  result.put("updatesEnabled",enabled);result.put("message",update);
  return result;
 }
}
