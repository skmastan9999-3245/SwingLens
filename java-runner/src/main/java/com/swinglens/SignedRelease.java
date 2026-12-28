package com.swinglens;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/** V9-only signed update protocol. Never execute a download before signature and digest checks. */
final class SignedRelease {
 static final String REPO="skmastan9999-3245/SwingLens";
 static final String PREFIX="https://api.github.com/repos/"+REPO+"/releases";
 static final int MAX=64*1024*1024;
 static final String MANIFEST="java-v9-manifest.json",SIG="java-v9-manifest.sig",JAR="java-v9-worker.jar";
 static final String VERSION="9.0.0";
 private static final Set<String> STORAGE=Set.of("release-assets.githubusercontent.com","objects.githubusercontent.com");
 record Info(String version,long size,String sha256){}
 static int compare(String a,String b){
  for(int i=0;i<3;i++){int n=Integer.compare(parts(a)[i],parts(b)[i]);if(n!=0)return n;}return 0;
 }
 private static int[] parts(String v){
  if(!v.matches("9\\.(0|[1-9][0-9]{0,5})\\.(0|[1-9][0-9]{0,5})"))throw new IllegalArgumentException("Invalid V9 version");
  return Arrays.stream(v.split("\\.")).mapToInt(Integer::parseInt).toArray();
 }
 static PublicKey key(Path path)throws Exception{
  if(Files.size(path)>1024)throw new IllegalArgumentException("Invalid public key");
  return KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(Files.readAllBytes(path)));
 }
 static Info metadata(byte[] bytes,byte[] sig,PublicKey key)throws Exception{
  if(bytes.length>16384||sig.length!=64)throw new IllegalArgumentException("Invalid manifest size");
  var verifier=Signature.getInstance("Ed25519");verifier.initVerify(key);verifier.update(bytes);
  if(!verifier.verify(sig))throw new SignatureException("Manifest signature invalid");
  var node=RunnerState.JSON.copy().enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION).readTree(bytes);
  if(!node.isObject()||node.size()!=6||!"SwingLensJava".equals(node.path("product").asText())||!"windows-x64".equals(node.path("platform").asText())||
      !node.path("protocol").isIntegralNumber()||node.path("protocol").asInt()!=1||!node.path("size").isIntegralNumber())throw new IllegalArgumentException("Wrong manifest");
  var version=node.path("version").asText();parts(version);
  var digest=node.path("sha256").asText();long size=node.path("size").asLong();
  if(!digest.matches("[a-f0-9]{64}")||size<1||size>MAX)throw new IllegalArgumentException("Invalid artifact");
  return new Info(version,size,digest);
 }
 static Info verify(Path dir,PublicKey key)throws Exception{
  var manifest=dir.resolve(MANIFEST);var sig=dir.resolve(SIG);
  if(Files.size(manifest)>16384||Files.size(sig)!=64)throw new IllegalArgumentException("Invalid metadata size");
  var info=metadata(Files.readAllBytes(manifest),Files.readAllBytes(sig),key);
  var jar=dir.resolve(JAR);if(Files.size(jar)!=info.size)throw new IllegalArgumentException("Artifact size mismatch");
  var digest=MessageDigest.getInstance("SHA-256");
  try(var input=Files.newInputStream(jar)){byte[] buf=new byte[65536];int n;while((n=input.read(buf))!=-1)digest.update(buf,0,n);}
  if(!MessageDigest.isEqual(HexFormat.of().parseHex(info.sha256),digest.digest()))throw new SignatureException("Artifact hash mismatch");
  return info;
 }
 @FunctionalInterface interface Transport{byte[] get(String suffix,int max,boolean asset)throws Exception;}
 static final class Feed{
  private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build();
  private final String token;
  private final Transport fixture;
  Feed(String token){if(token==null||token.isBlank()||token.length()>4096||token.chars().anyMatch(Character::isWhitespace))throw new IllegalArgumentException("Feed token required");this.token=token;this.fixture=null;}
  Feed(Transport fixture){this.token=null;this.fixture=Objects.requireNonNull(fixture);}
  byte[] get(String suffix,int max,boolean asset)throws Exception{
   if(fixture!=null)return fixture.get(suffix,max,asset);
   URI uri=URI.create(PREFIX+suffix);
   for(int hop=0;hop<2;hop++){
    var builder=HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(30)).header("User-Agent","SwingLens-V9")
      .header("Accept",asset?"application/octet-stream":"application/vnd.github+json").GET();
    if(hop==0)builder.header("Authorization","Bearer "+token);
    var response=http.send(builder.build(),HttpResponse.BodyHandlers.ofInputStream());
    try(var body=response.body()){
     if(asset&&hop==0&&response.statusCode()==302){
      uri=URI.create(response.headers().firstValue("Location").orElseThrow());
      if(!"https".equals(uri.getScheme())||!STORAGE.contains(uri.getHost())||uri.getUserInfo()!=null||uri.getPort()!=-1||uri.getFragment()!=null)throw new SecurityException("Unexpected asset redirect");
      continue;
     }
     if(response.statusCode()!=200)throw new IOException("Release HTTP "+response.statusCode());
     if(response.headers().firstValueAsLong("Content-Length").orElse(0)>max)throw new IOException("Release too large");
     var reader=new FutureTask<byte[]>(()->body.readNBytes(max+1));Thread.ofVirtual().start(reader);
     try{byte[] raw=reader.get(90,TimeUnit.SECONDS);if(raw.length>max)throw new IOException("Release too large");return raw;}
     finally{reader.cancel(true);}
    }
   }
   throw new IOException("Unexpected release redirect");
  }
  boolean stage(Path dir,PublicKey key,String floor)throws Exception{
   var releases=RunnerState.JSON.readTree(get("?per_page=30",1024*1024,false));
   JsonNode selected=null;String version=floor;
   for(var release:releases){
    String tag=release.path("tag_name").asText();
    if(release.path("draft").asBoolean(true)||release.path("prerelease").asBoolean(true)||!tag.startsWith("java-runner-v"))continue;
    String candidate=tag.substring("java-runner-v".length());
    try{if(compare(candidate,version)>0){selected=release;version=candidate;}}catch(IllegalArgumentException ignored){}
   }
   if(selected==null)return false;
   byte[] raw=asset(selected,MANIFEST,16384),sig=asset(selected,SIG,64);
   var info=metadata(raw,sig,key);
   if(!version.equals(info.version))throw new SignatureException("Release version mismatch");
   Files.write(dir.resolve(MANIFEST),raw);Files.write(dir.resolve(SIG),sig);
   Files.write(dir.resolve(JAR),asset(selected,JAR,(int)info.size));
   verify(dir,key);return true;
  }
  private byte[] asset(JsonNode release,String name,int limit)throws Exception{
   JsonNode asset=null;
   for(var item:release.path("assets"))if(name.equals(item.path("name").asText())){if(asset!=null)throw new IOException("Duplicate release asset");asset=item;}
   if(asset==null||!asset.path("id").isIntegralNumber()||asset.path("id").asLong()<1||!asset.path("size").isIntegralNumber()||asset.path("size").asLong()<1||asset.path("size").asLong()>limit)throw new IOException("Missing or oversized asset");
   byte[] raw=get("/assets/"+asset.path("id").asLong(),limit,true);
   if(raw.length!=asset.path("size").asLong())throw new IOException("Truncated asset");return raw;
  }
 }
}
