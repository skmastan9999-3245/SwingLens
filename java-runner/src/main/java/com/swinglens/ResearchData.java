package com.swinglens;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Owner-configured normalized read-only HTTPS feed. No provider is assumed or scraped. */
final class ResearchData {
 static final int MAX_BYTES=16*1024*1024,MAX_FILINGS=50000,MAX_ACTIONS=20000;
 static final ZoneId IST=ZoneId.of("Asia/Kolkata");
 static final Set<String> METRICS=Set.of("revenue","netProfit","salesGrowth","profitGrowth","earningsAcceleration","roce","debtEquity","cashFlowToProfit","marginChange","promoterHoldingChange","institutionalHoldingChange");
 private static final com.fasterxml.jackson.databind.ObjectMapper JSON=RunnerState.JSON.copy().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION);
 record Config(String provider,URI endpoint,boolean authenticated,String identity){}
 record Snapshot(String identity,String provider,String retrievedAt,List<ObjectNode> filings,List<ObjectNode> actions){}
 private final Path dir;
 private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build();
 private final AtomicBoolean queued=new AtomicBoolean();
 private volatile Snapshot snapshot;
 private volatile String syncState="idle",lastAttempt="";
 private volatile Instant nextAttempt=Instant.EPOCH,manualAfter=Instant.EPOCH;
 private String lastIdentity="";
 ResearchData(Path dir){this.dir=dir;try{snapshot=loadCache();}catch(Exception ignored){syncState="Invalid cache; awaiting refresh";}}
 private static String text(JsonNode n,String field,int max){
  var v=n.path(field);
  if(!v.isTextual())throw new IllegalArgumentException("Missing "+field);
  String s=v.textValue().strip();
  if(s.isEmpty()||s.length()>max||s.chars().anyMatch(Character::isISOControl))throw new IllegalArgumentException("Invalid "+field);
  return s;
 }
 private static LocalDate date(JsonNode n,String field){
  String s=text(n,field,10);
  if(!s.matches("\\d{4}-\\d{2}-\\d{2}"))throw new IllegalArgumentException("Invalid "+field);
  return LocalDate.parse(s);
 }
 private static byte[] readBounded(Path file,int max)throws Exception{
  if(!Files.isRegularFile(file)||Files.size(file)>max)throw new IOException("Unavailable or oversized file");
  try(var in=Files.newInputStream(file)){byte[] bytes=in.readNBytes(max+1);if(bytes.length>max)throw new IOException("Oversized file");return bytes;}
 }
 static Config config(JsonNode n)throws Exception{
  String provider=text(n,"provider",100);
  URI uri=URI.create(text(n,"endpoint",2048));
  if(!"https".equalsIgnoreCase(uri.getScheme())||uri.getHost()==null||uri.getUserInfo()!=null||uri.getQuery()!=null||uri.getFragment()!=null||(uri.getPort()!=-1&&uri.getPort()!=443)||!uri.normalize().equals(uri))throw new IllegalArgumentException("Use a normalized HTTPS endpoint without credentials or query");
  if(!n.path("authenticated").isBoolean())throw new IllegalArgumentException("authenticated flag required");
  boolean auth=n.path("authenticated").asBoolean();
  String id=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest((provider+"\n"+uri+"\n"+auth).getBytes(StandardCharsets.UTF_8)));
  return new Config(provider,uri,auth,id);
 }
 private Config config()throws Exception{
  Path file=dir.resolve("research-feed.json");
  if(!Files.exists(file))return null;
  return config(JSON.readTree(readBounded(file,8192)));
 }
 private static String symbol(JsonNode n){
  String s=text(n,"symbol",49);
  if(!s.matches("NSE:[A-Z0-9&._%-]{1,45}")||s.endsWith("-INDEX"))throw new IllegalArgumentException("Invalid equity symbol");
  return s;
 }
 static ObjectNode filing(JsonNode n,LocalDate today){
  if(!n.isObject())throw new IllegalArgumentException("Invalid filing");
  String symbol=symbol(n),source=text(n,"source",500),currency=text(n,"currency",3),units=text(n,"units",32);
  if(!currency.matches("[A-Z]{3}"))throw new IllegalArgumentException("Invalid filing currency");
  LocalDate end=date(n,"periodEnd"),published=date(n,"publishedAt");
  if(published.isAfter(today)||end.isAfter(published)||end.isBefore(LocalDate.of(1990,1,1)))throw new IllegalArgumentException("Invalid filing publication date");
  ObjectNode result=JSON.createObjectNode().put("symbol",symbol).put("periodEnd",end.toString()).put("publishedAt",published.toString()).put("source",source).put("currency",currency).put("units",units);
  for(String m:METRICS){
   JsonNode v=n.path(m);
   if(v.isMissingNode()||v.isNull())continue;
   double value=v.asDouble(Double.NaN);
   if(!v.isNumber()||!Double.isFinite(value)||Math.abs(value)>1e15||("revenue".equals(m)&&value<0))throw new IllegalArgumentException("Invalid filing value");
   result.put(m,value);
  }
  return result;
 }
 static ObjectNode action(JsonNode n,LocalDate today){
  if(!n.isObject())throw new IllegalArgumentException("Invalid corporate action");
  String symbol=symbol(n),source=text(n,"source",500),type=text(n,"type",12);
  if(!Set.of("SPLIT","BONUS").contains(type))throw new IllegalArgumentException("Only split and bonus records supported");
  LocalDate effective=date(n,"effectiveDate"),published=date(n,"publishedAt");
  double ratio=n.path("newSharesPerOldShare").asDouble(Double.NaN);
  if(published.isAfter(today)||effective.isBefore(LocalDate.of(1990,1,1))||effective.isAfter(today.plusYears(2))||!n.path("newSharesPerOldShare").isNumber()||!Double.isFinite(ratio)||ratio<0.001||ratio>1000||ratio==1||("BONUS".equals(type)&&ratio<1))throw new IllegalArgumentException("Invalid action ratio or date");
  return JSON.createObjectNode().put("symbol",symbol).put("type",type).put("effectiveDate",effective.toString()).put("publishedAt",published.toString()).put("source",source).put("newSharesPerOldShare",ratio);
 }
 private static String key(ObjectNode n,boolean action){
  return action?n.path("symbol").asText()+"|"+n.path("type").asText()+"|"+n.path("effectiveDate").asText()+"|"+n.path("publishedAt").asText():
   n.path("symbol").asText()+"|"+n.path("periodEnd").asText()+"|"+n.path("publishedAt").asText();
 }
 private static List<ObjectNode> records(JsonNode source,boolean action,LocalDate today){
  int limit=action?MAX_ACTIONS:MAX_FILINGS;
  if(!source.isArray()||source.size()>limit)throw new IllegalArgumentException("Invalid research record count");
  var map=new TreeMap<String,ObjectNode>();
  for(var n:source){
   var r=action?action(n,today):filing(n,today);
   var prior=map.putIfAbsent(key(r,action),r);
   if(prior!=null&&!prior.equals(r))throw new IllegalArgumentException("Conflicting revision on the same publication date");
  }
  return List.copyOf(map.values());
 }
 static Snapshot normalize(Config config,JsonNode root,LocalDate today,String retrieved){
  if(!root.isObject()||!root.path("schemaVersion").isIntegralNumber()||root.path("schemaVersion").asInt()!=1||!config.provider().equals(text(root,"provider",100)))throw new IllegalArgumentException("Unexpected schema or provider");
  return new Snapshot(config.identity(),config.provider(),retrieved,records(root.path("filings"),false,today),records(root.path("corporateActions"),true,today));
 }
 private static List<ObjectNode> merge(List<ObjectNode> old,List<ObjectNode> fresh,boolean action){
  var result=new TreeMap<String,ObjectNode>();
  for(var n:old)result.put(key(n,action),n);
  for(var n:fresh){
   var existing=result.putIfAbsent(key(n,action),n);
   if(existing!=null&&!existing.equals(n))throw new IllegalArgumentException("Conflicting historical revision; require a new publication date");
  }
  if(result.size()>(action?MAX_ACTIONS:MAX_FILINGS))throw new IllegalArgumentException("Research cache count exceeded");
  return List.copyOf(result.values());
 }
 private Snapshot loadCache()throws Exception{
  Path file=dir.resolve("research-cache.json");
  if(!Files.exists(file))return null;
  var root=JSON.readTree(readBounded(file,MAX_BYTES));
  String identity=text(root,"identity",64),provider=text(root,"provider",100),retrieved=text(root,"retrievedAt",40);
  if(!identity.matches("[a-f0-9]{64}"))throw new IllegalArgumentException("Invalid cache source");
  if(Instant.parse(retrieved).isAfter(Instant.now().plusSeconds(30)))throw new IllegalArgumentException("Invalid cache time");
  if(!root.path("schemaVersion").isIntegralNumber()||root.path("schemaVersion").asInt()!=1)throw new IllegalArgumentException("Cache schema");
  LocalDate today=LocalDate.now(IST);
  return new Snapshot(identity,provider,retrieved,records(root.path("filings"),false,today),records(root.path("corporateActions"),true,today));
 }
 void store(Snapshot incoming)throws Exception{
  var old=snapshot;
  if(old!=null&&old.identity().equals(incoming.identity()))incoming=new Snapshot(incoming.identity(),incoming.provider(),incoming.retrievedAt(),merge(old.filings(),incoming.filings(),false),merge(old.actions(),incoming.actions(),true));
  var body=Map.of("schemaVersion",1,"identity",incoming.identity(),"provider",incoming.provider(),"retrievedAt",incoming.retrievedAt(),"filings",incoming.filings(),"corporateActions",incoming.actions());
  byte[] encoded=JSON.writeValueAsBytes(body);
  if(encoded.length>MAX_BYTES)throw new IOException("Research cache exceeds size limit");
  Files.createDirectories(dir);
  Path dest=dir.resolve("research-cache.json"),temp=Files.createTempFile(dir,"research-cache-",".tmp");
  try{Files.write(temp,encoded);Files.move(temp,dest,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);}
  finally{Files.deleteIfExists(temp);}
  snapshot=incoming;
 }
 private void fetch(Config config)throws Exception{
  var request=HttpRequest.newBuilder(config.endpoint()).timeout(Duration.ofSeconds(25)).header("Accept","application/json").header("User-Agent","SwingLensV9-research").GET();
  if(config.authenticated()){
   var credentials=FyersCredentials.load(dir.resolve("research-feed.dpapi"));
   if(!config.endpoint().toString().equals(credentials.clientId()))throw new IllegalArgumentException("Research feed authorization does not match endpoint");
   String token=credentials.accessToken();
   if(token.length()>2048||token.chars().anyMatch(Character::isWhitespace))throw new IllegalArgumentException("Invalid research token");
   request.header("Authorization","Bearer "+token);
  }
  var response=http.send(request.build(),HttpResponse.BodyHandlers.ofInputStream());
  try(var stream=response.body()){
   if(response.statusCode()!=200||!response.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT).startsWith("application/json")||response.headers().firstValueAsLong("Content-Length").orElse(0)>MAX_BYTES)throw new IOException("Feed unavailable");
   FutureTask<byte[]> read=new FutureTask<>(()->stream.readNBytes(MAX_BYTES+1));
   Thread.ofVirtual().start(read);
   byte[] bytes;
   try{bytes=read.get(25,TimeUnit.SECONDS);}finally{read.cancel(true);}
   if(bytes.length>MAX_BYTES)throw new IOException("Feed size exceeds limit");
   var parsed=normalize(config,JSON.readTree(bytes),LocalDate.now(IST),Instant.now().toString());
   var current=config();
   if(current==null||!current.identity().equals(config.identity()))throw new IOException("Source changed during refresh");
   store(parsed);
  }
 }
 private Snapshot current(Config c){var s=snapshot;return c!=null&&s!=null&&c.identity().equals(s.identity())?s:null;}
 Map<String,Object> status(){
  Config c=null;String state=syncState;
  try{c=config();}catch(Exception e){state="Invalid local feed configuration";}
  var s=current(c);
  var keys=new TreeSet<String>();
  if(s!=null){for(var n:s.filings())keys.add(n.path("symbol").asText());for(var n:s.actions())keys.add(n.path("symbol").asText());}
  boolean stale=s==null||Instant.parse(s.retrievedAt()).isBefore(Instant.now().minus(Duration.ofHours(36)));
  var out=new LinkedHashMap<String,Object>();
  out.put("configured",c!=null);out.put("provider",c==null?"":c.provider());out.put("state",state);out.put("loading","syncing".equals(syncState)||queued.get());out.put("stale",stale);out.put("retrievedAt",s==null?"":s.retrievedAt());out.put("lastAttempt",lastAttempt);out.put("nextManualSync",manualAfter.equals(Instant.EPOCH)?"":manualAfter.toString());
  out.put("filingCount",s==null?0:s.filings().size());out.put("actionCount",s==null?0:s.actions().size());out.put("symbols",keys.stream().limit(5000).toList());
  out.put("priceBasis","FYERS adjustment basis unverified; action data is informational only");return out;
 }
 Map<String,Object> request()throws Exception{
  if(config()==null)throw new IllegalArgumentException("Owner must configure a research feed locally first");
  if(!"syncing".equals(syncState)&&!Instant.now().isBefore(manualAfter))queued.set(true);
  return status();
 }
 Map<String,Object> filings(String symbol,LocalDate asOf)throws Exception{
  if(!symbol.matches("NSE:[A-Z0-9&._%-]{1,45}")||asOf.isAfter(LocalDate.now(IST))||asOf.isBefore(LocalDate.of(1990,1,1)))throw new IllegalArgumentException("Invalid symbol or date");
  var s=current(config());String cutoff=asOf.toString();
  if(s==null)return Map.of("symbol",symbol,"asOf",cutoff,"filings",List.of(),"corporateActions",List.of(),"priceBasis","unverified");
  // Publication dates are conservative: an item published on the as-of date is not assumed known at the open.
  List<ObjectNode> f=s.filings().stream().filter(n->symbol.equals(n.path("symbol").asText())&&n.path("publishedAt").asText().compareTo(cutoff)<0).sorted(Comparator.comparing((ObjectNode n)->n.path("periodEnd").asText()).thenComparing(n->n.path("publishedAt").asText()).reversed()).limit(2000).toList();
  var latestActions=new TreeMap<String,ObjectNode>();
  for(var n:s.actions())if(symbol.equals(n.path("symbol").asText())&&n.path("publishedAt").asText().compareTo(cutoff)<0){
   String key=n.path("type").asText()+"|"+n.path("effectiveDate").asText();
   latestActions.merge(key,n,(old,fresh)->old.path("publishedAt").asText().compareTo(fresh.path("publishedAt").asText())>=0?old:fresh);
  }
  return Map.of("symbol",symbol,"asOf",cutoff,"provider",s.provider(),"retrievedAt",s.retrievedAt(),"filings",f,"corporateActions",latestActions.values(),"priceBasis","unverified");
 }
 /** Dedicated low-frequency background refresh; no retries faster than 15 min on error. */
 void run(){
  while(!Thread.currentThread().isInterrupted()){
   try{
    Config c=config();
    if(c==null){syncState="not configured";queued.set(false);lastIdentity="";}
    else{
     boolean changed=!lastIdentity.equals(c.identity());
     if(changed||(!"syncing".equals(syncState)&&((queued.get()&&!Instant.now().isBefore(manualAfter))||Instant.now().isAfter(nextAttempt)))){
      queued.set(false);lastIdentity=c.identity();syncState="syncing";lastAttempt=Instant.now().toString();nextAttempt=Instant.now().plus(Duration.ofHours(6));manualAfter=Instant.now().plus(Duration.ofMinutes(5));
      try{fetch(c);syncState="ready";}catch(InterruptedException e){throw e;}catch(Exception e){syncState="Sync failed; last verified cache retained";nextAttempt=Instant.now().plus(Duration.ofMinutes(15));manualAfter=nextAttempt;}
     }
    }
    Thread.sleep(5000);
   }catch(InterruptedException e){Thread.currentThread().interrupt();return;}
   catch(Exception e){syncState="Invalid local feed configuration";queued.set(false);try{Thread.sleep(10000);}catch(InterruptedException interrupted){Thread.currentThread().interrupt();return;}}
  }
 }
}
