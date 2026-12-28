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
   var raw=RunnerState.JSON.writeValueAsBytes(Map.of("product","SwingLensJava","platform","windows-x64","protocol",1,"version",version,"size",size,
    "sha256",HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(jar)))));
   var signer=Signature.getInstance("Ed25519");signer.initSign(key);signer.update(raw);byte[] sig=signer.sign();
   SignedRelease.metadata(raw,sig,SignedRelease.key(publicKey));
   Files.createDirectories(output);
   Files.copy(jar,output.resolve(SignedRelease.JAR));
   Files.write(output.resolve(SignedRelease.MANIFEST),raw,StandardOpenOption.CREATE_NEW);
   Files.write(output.resolve(SignedRelease.SIG),sig,StandardOpenOption.CREATE_NEW);
   SignedRelease.verify(output,SignedRelease.key(publicKey));
  }finally{Arrays.fill(privateBytes,(byte)0);}
 }
}
