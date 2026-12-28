package com.swinglens;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.MGF1ParameterSpec;
import java.time.*;
import java.util.*;
import javax.crypto.Cipher;
import javax.crypto.spec.*;

final class FyersHandoff {
 private final Clock clock;
 private final SecureRandom random=new SecureRandom();
 private final CredentialStore store;
 private Challenge pending;
 private Instant lastStart=Instant.EPOCH;
 private record Challenge(String id,KeyPair keys,Instant expires){}
 @FunctionalInterface interface CredentialStore{void save(byte[] raw)throws Exception;}
 FyersHandoff(Clock clock,CredentialStore store){this.clock=clock;this.store=store;}
 synchronized Map<String,Object> begin()throws Exception{
  Instant now=clock.instant();
  if(pending!=null&&now.isBefore(pending.expires())&&now.isBefore(lastStart.plusSeconds(3)))return response(pending);
  byte[] nonce=new byte[32];random.nextBytes(nonce);
  var generator=KeyPairGenerator.getInstance("RSA");generator.initialize(2048,random);
  pending=new Challenge(HexFormat.of().formatHex(nonce),generator.generateKeyPair(),now.plusSeconds(90));
  lastStart=now;Arrays.fill(nonce,(byte)0);return response(pending);
 }
 private Map<String,Object> response(Challenge c){return Map.of("version",1,"challenge",c.id(),"publicKey",Base64.getUrlEncoder().withoutPadding().encodeToString(c.keys().getPublic().getEncoded()),"expiresAt",c.expires().toString());}
 synchronized void accept(JsonNode envelope)throws Exception{
  if(envelope==null||!envelope.isObject()||envelope.path("version").asInt()!=1||pending==null||
    !pending.id().equals(envelope.path("challenge").asText()))throw new IllegalArgumentException("Invalid FYERS handoff");
  var c=pending;pending=null; // consume once, even when decrypt or write fails
  if(!clock.instant().isBefore(c.expires()))throw new IllegalArgumentException("Expired FYERS handoff");
  byte[] key=null,plain=null;
  try{
   byte[] wrapped=decode(envelope,"encryptedKey",256,256),iv=decode(envelope,"iv",12,12),data=decode(envelope,"ciphertext",17,8192);
   var rsa=Cipher.getInstance("RSA/ECB/OAEPPadding");
   rsa.init(Cipher.DECRYPT_MODE,c.keys().getPrivate(),new OAEPParameterSpec("SHA-256","MGF1",MGF1ParameterSpec.SHA256,PSource.PSpecified.DEFAULT));
   key=rsa.doFinal(wrapped);
   if(key.length!=32)throw new GeneralSecurityException("Wrong key size");
   var aes=Cipher.getInstance("AES/GCM/NoPadding");
   aes.init(Cipher.DECRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,iv));
   aes.updateAAD(("SwingLens-FYERS-v1|"+c.id()).getBytes(StandardCharsets.US_ASCII));
   plain=aes.doFinal(data);
   var parsed=RunnerState.JSON.readTree(plain);
   if(parsed==null||!parsed.isObject()||parsed.size()!=2||!parsed.path("clientId").isTextual()||!parsed.path("accessToken").isTextual())throw new IllegalArgumentException("Invalid FYERS credentials");
   String client=parsed.path("clientId").asText(),token=parsed.path("accessToken").asText();
   if(!client.matches("[A-Za-z0-9]{3,32}-[0-9]{3}")||token.isBlank()||token.length()>3500||token.matches("(?s).*\\s.*"))throw new IllegalArgumentException("Invalid FYERS credentials");
   store.save(plain);
  }catch(GeneralSecurityException e){throw new IllegalArgumentException("Invalid encrypted FYERS handoff");}
  finally{if(key!=null)Arrays.fill(key,(byte)0);if(plain!=null)Arrays.fill(plain,(byte)0);}
 }
 private static byte[] decode(JsonNode node,String name,int min,int max){
  String encoded=node.path(name).asText();
  if(encoded.length()>max*2||!encoded.matches("[A-Za-z0-9_-]+"))throw new IllegalArgumentException("Invalid encrypted FYERS handoff");
  byte[] decoded=Base64.getUrlDecoder().decode(encoded);
  if(decoded.length<min||decoded.length>max)throw new IllegalArgumentException("Invalid encrypted FYERS handoff");
  return decoded;
 }
}
