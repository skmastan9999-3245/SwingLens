package com.swinglens;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.spec.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import javax.crypto.Cipher;
import javax.crypto.spec.*;

final class FyersHandoffFixtures{
 static void run()throws Exception{
  var fixture="{\"clientId\":\"TESTAPP-100\",\"accessToken\":\"FIXTURE_ONLY_NOT_REAL\"}";
  var saved=new AtomicReference<String>();
  var now=new AtomicReference<>(Instant.parse("2026-12-28T06:00:00Z"));
  Clock clock=new Clock(){
   public ZoneId getZone(){return ZoneOffset.UTC;}
   public Clock withZone(ZoneId ignored){return this;}
   public Instant instant(){return now.get();}
  };
  var acceptor=new FyersHandoff(clock,raw->saved.set(new String(raw,StandardCharsets.UTF_8)));
  var first=acceptor.begin();
  var invalid=envelope(first,fixture);
  var bytes=Base64.getUrlDecoder().decode(invalid.path("ciphertext").asText());bytes[0]^=1;
  invalid.put("ciphertext",Base64.getUrlEncoder().withoutPadding().encodeToString(bytes));
  reject(()->acceptor.accept(invalid),"Tampered handoff accepted");
  IntegrationFixtures.check(saved.get()==null,"Invalid handoff changed credential store");
  var next=acceptor.begin();
  var valid=envelope(next,fixture);
  acceptor.accept(valid);
  IntegrationFixtures.check(fixture.equals(saved.get()),"Valid handoff did not preserve credentials");
  reject(()->acceptor.accept(valid),"Handoff replay accepted");
  var expired=envelope(acceptor.begin(),fixture);
  now.set(now.get().plusSeconds(91));
  reject(()->acceptor.accept(expired),"Expired handoff accepted");
  if(System.getProperty("os.name").startsWith("Windows")){
   Path dir=Files.createTempDirectory("v9-fyers-handoff-");
   Path file=dir.resolve("fyers.dpapi");
   try{
    var dpapi=new FyersHandoff(Clock.systemUTC(),raw->FyersCredentials.save(file,raw));
    var incoming=envelope(dpapi.begin(),fixture);
    dpapi.accept(incoming);
    IntegrationFixtures.check(FyersCredentials.load(file).equals(new FyersCredentials("TESTAPP-100","FIXTURE_ONLY_NOT_REAL")),"DPAPI stored credential handoff round trip failed");
    IntegrationFixtures.check(!Files.readString(file).contains("FIXTURE_ONLY_NOT_REAL"),"Plaintext credential on disk");
    var old=Files.readAllBytes(file);
    var bad=envelope(dpapi.begin(),"{\"clientId\":\"BAD\",\"accessToken\":\"test\"}");
    reject(()->dpapi.accept(bad),"Invalid credential accepted");
    IntegrationFixtures.check(Arrays.equals(old,Files.readAllBytes(file)),"Rejected credentials replaced DPAPI data");
   }finally{Files.deleteIfExists(file);Files.deleteIfExists(dir);}
  }
  System.out.println("FYERS encrypted handoff: valid, tamper, replay, expiration and Windows DPAPI storage fixture passed");
 }
 static com.fasterxml.jackson.databind.node.ObjectNode envelope(Map<String,Object> info,String fixture)throws Exception{
  String challenge=(String)info.get("challenge");
  var key=KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(Base64.getUrlDecoder().decode((String)info.get("publicKey"))));
  byte[] aesKey=new byte[32],iv=new byte[12];var random=new SecureRandom();random.nextBytes(aesKey);random.nextBytes(iv);
  var aes=Cipher.getInstance("AES/GCM/NoPadding");aes.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(aesKey,"AES"),new GCMParameterSpec(128,iv));
  aes.updateAAD(("SwingLens-FYERS-v1|"+challenge).getBytes(StandardCharsets.US_ASCII));
  var cipher=aes.doFinal(fixture.getBytes(StandardCharsets.UTF_8));
  var rsa=Cipher.getInstance("RSA/ECB/OAEPPadding");rsa.init(Cipher.ENCRYPT_MODE,key,new OAEPParameterSpec("SHA-256","MGF1",MGF1ParameterSpec.SHA256,PSource.PSpecified.DEFAULT));
  var b64=Base64.getUrlEncoder().withoutPadding();
  var result=RunnerState.JSON.createObjectNode();result.put("version",1);result.put("challenge",challenge);result.put("encryptedKey",b64.encodeToString(rsa.doFinal(aesKey)));result.put("iv",b64.encodeToString(iv));result.put("ciphertext",b64.encodeToString(cipher));
  Arrays.fill(aesKey,(byte)0);return result;
 }
 @FunctionalInterface interface Attempt{void run()throws Exception;}
 private static void reject(Attempt action,String message)throws Exception{
  try{action.run();}catch(IllegalArgumentException expected){return;}throw new IllegalStateException(message);
 }
}
