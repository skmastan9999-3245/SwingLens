package com.swinglens;

import java.nio.file.*;
import java.time.*;
import java.util.*;

final class ResearchDataFixtures {
 static void check(boolean condition,String message){if(!condition)throw new IllegalStateException(message);}
 static void reject(Throwing task,String message)throws Exception{boolean rejected=false;try{task.run();}catch(Exception expected){rejected=true;}check(rejected,message);}
 @FunctionalInterface interface Throwing {void run()throws Exception;}
 static void run()throws Exception{
  Path dir=Files.createTempDirectory("swinglens-research-feed-fixture-");
  try{
   var json=RunnerState.JSON;
   var service=new ResearchData(dir);
   check(Boolean.FALSE.equals(service.status().get("configured")),"Default research feed must be unconfigured");
   reject(()->service.request(),"Unconfigured sync accepted");
   var c=json.readTree("{\"provider\":\"Authorized fixture\",\"endpoint\":\"https://research.example.invalid/v1/snapshot\",\"authenticated\":false}");
   var config=ResearchData.config(c);
   reject(()->ResearchData.config(json.readTree("{\"provider\":\"Fixture\",\"endpoint\":\"http://research.example.invalid/v1\",\"authenticated\":false}")),"HTTP provider accepted");
   reject(()->ResearchData.config(json.readTree("{\"provider\":\"Fixture\",\"endpoint\":\"https://research.example.invalid/v1?secret=foo\",\"authenticated\":false}")),"URL credentials accepted");
   RunnerState.publish(dir.resolve("research-feed.json"),c);
   var root=json.readTree("""
    {"schemaVersion":1,"provider":"Authorized fixture","filings":[
      {"symbol":"NSE:TEST-EQ","periodEnd":"2024-09-30","publishedAt":"2024-11-01","source":"Fixture prior","currency":"INR","units":"crore","revenue":100,"netProfit":20},
      {"symbol":"NSE:TEST-EQ","periodEnd":"2025-09-30","publishedAt":"2025-11-01","source":"Fixture current","currency":"INR","units":"crore","revenue":120,"netProfit":25},
      {"symbol":"NSE:TEST-EQ","periodEnd":"2025-09-30","publishedAt":"2025-12-01","source":"Fixture revised","currency":"INR","units":"crore","revenue":130,"netProfit":27}
    ],"corporateActions":[
      {"symbol":"NSE:TEST-EQ","type":"SPLIT","effectiveDate":"2025-12-02","publishedAt":"2025-10-01","source":"Fixture action","newSharesPerOldShare":2}
    ]}
    """);
   LocalDate today=LocalDate.now(ResearchData.IST);
   String now=Instant.now().toString();
   var snap=ResearchData.normalize(config,root,today,now);
   service.store(snap);
   @SuppressWarnings("unchecked") var f=(List<com.fasterxml.jackson.databind.node.ObjectNode>)service.filings("NSE:TEST-EQ",LocalDate.of(2025,11,1)).get("filings");
   check(f.size()==1,"Publication-day information leak");
   f=(List<com.fasterxml.jackson.databind.node.ObjectNode>)service.filings("NSE:TEST-EQ",LocalDate.of(2025,11,2)).get("filings");
   check(f.size()==2&&f.getFirst().path("revenue").asDouble()==120,"Point-in-time revision incorrect");
   var before=service.filings("NSE:TEST-EQ",LocalDate.of(2025,9,30));
   check(((Collection<?>)before.get("corporateActions")).isEmpty(),"Future action announcement leaked");
   var status=service.status();
   check(Boolean.TRUE.equals(status.get("configured"))&&Integer.valueOf(3).equals(status.get("filingCount"))&&Integer.valueOf(1).equals(status.get("actionCount")),"Feed status counts");
   check(!json.writeValueAsString(status).contains("research.example.invalid"),"Endpoint disclosed to browser");
   check(!Files.exists(dir.resolve("fyers_history.sqlite3")),"Research feed touched broker history");
   var rebuilt=new ResearchData(dir);
   check(Integer.valueOf(3).equals(rebuilt.status().get("filingCount")),"Cache not persistent");
   var conflict=root.deepCopy();
   ((com.fasterxml.jackson.databind.node.ObjectNode)conflict.path("filings").get(0)).put("revenue",101);
   ResearchData again=rebuilt;
   reject(()->again.store(ResearchData.normalize(config,conflict,today,now)),"Existing published revision overwritten");
   check(Integer.valueOf(3).equals(new ResearchData(dir).status().get("filingCount")),"Rejected update damaged cache");
   var invalid=root.deepCopy();
   ((com.fasterxml.jackson.databind.node.ObjectNode)invalid.path("filings").get(0)).put("publishedAt",today.plusDays(1).toString());
   reject(()->ResearchData.normalize(config,invalid,today,now),"Future publication accepted");
   ((com.fasterxml.jackson.databind.node.ObjectNode)c).put("provider","Other authorized source");
   RunnerState.publish(dir.resolve("research-feed.json"),c);
   check(Integer.valueOf(0).equals(rebuilt.status().get("filingCount")),"Previous provider data incorrectly shown");
   System.out.println("Research feed fixtures passed: strict HTTPS config, point-in-time revisions, action provenance, atomic cache, source isolation");
  }finally{try(var paths=Files.walk(dir)){for(var p:paths.sorted(Comparator.reverseOrder()).toList())Files.deleteIfExists(p);}}
 }
}
