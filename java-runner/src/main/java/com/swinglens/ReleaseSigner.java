package com.swinglens;

import java.nio.file.*;
import java.security.*;
import java.security.spec.PKCS8EncodedKeySpec;
import java.util.*;

/** Manual release preparation: verify a separately provisioned key pair before creating assets. */
final class ReleaseSigner {
 static void sign(Path jar,Path output,String version,Path publicKey)throws Exception{
  if(SignedRelease.compare(version,SignedRelease.VERSION)<0)throw new IllegalArgumentException("Invalid release version");
  long size=Files.size(jar);
  if(size<1||size>SignedRelease.MAX)throw new IllegalArgumentException("Worker size invalid");
  String encoded=System.getenv("SWINGLENS_V9_SIGNING_PKCS8_B64");
  if(encoded==null||encoded.isBlank())throw new IllegalStateException("V9 signing identity not configured");
  byte[] privateBytes=Base64.getDecoder().decode(encoded);
  try{
   var key=KeyFactory.getInstance("Ed25519").generatePrivate(new PKCS8EncodedKeySpec(privateBytes));
   signWithKey(jar,output,version,key,SignedRelease.key(publicKey));
  }finally{Arrays.fill(privateBytes,(byte)0);}
 }
 static void signWithKey(Path jar,Path output,String version,PrivateKey privateKey,PublicKey publicKey)throws Exception{
  if(SignedRelease.compare(version,SignedRelease.VERSION)<0)throw new IllegalArgumentException("Invalid version");
  long size=Files.size(jar);if(size<1||size>SignedRelease.MAX)throw new IllegalArgumentException("Worker size invalid");
  byte[] raw=RunnerState.JSON.writeValueAsBytes(Map.of("product","SwingLensJava","platform","windows-x64","protocol",1,"version",version,"size",size,
   "sha256",HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(jar)))));
  var signer=Signature.getInstance("Ed25519");signer.initSign(privateKey);signer.update(raw);byte[] sig=signer.sign();
  SignedRelease.metadata(raw,sig,publicKey);
  Files.createDirectories(output);
  Files.copy(jar,output.resolve(SignedRelease.JAR));
  Files.write(output.resolve(SignedRelease.MANIFEST),raw,StandardOpenOption.CREATE_NEW);
  Files.write(output.resolve(SignedRelease.SIG),sig,StandardOpenOption.CREATE_NEW);
  SignedRelease.verify(output,publicKey);
 }
 static void verify(Path dir,Path pub,String expected)throws Exception{
  var info=SignedRelease.verify(dir,SignedRelease.key(pub));
  if(!info.version().equals(expected))throw new SignatureException("Unexpected version");
  System.out.println("Verified signed V9 worker "+info.version()+" SHA-256 "+info.sha256());
 }
 // Run only by release owner in a locally ACL-restricted, empty directory.
 static void generate(Path output)throws Exception{
  if(!Files.isDirectory(output))throw new IllegalArgumentException("Use an existing protected directory");
  try(var stream=Files.list(output)){if(stream.findAny().isPresent())throw new IllegalArgumentException("Release identity directory must be empty");}
  KeyPair key=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
  byte[] privateBytes=key.getPrivate().getEncoded();
  try{
   Files.writeString(output.resolve("private-pkcs8.b64"),Base64.getEncoder().encodeToString(privateBytes),StandardOpenOption.CREATE_NEW);
   Files.writeString(output.resolve("public-x509.b64"),Base64.getEncoder().encodeToString(key.getPublic().getEncoded()),StandardOpenOption.CREATE_NEW);
   Files.write(output.resolve("release-v9.pub"),key.getPublic().getEncoded(),StandardOpenOption.CREATE_NEW);
   System.out.println("Release identity generated locally. Keep the private file secret.");
  }finally{Arrays.fill(privateBytes,(byte)0);}
 }
}
