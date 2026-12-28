package com.swinglens;

import java.nio.file.*;
import java.security.*;
import java.util.*;

/** CI-only fixture: exact packaged worker, ephemeral trust key, synthetic GitHub transport. */
final class UpdateFixtures {
 static void requireCI(){if(!"true".equals(System.getenv("GITHUB_ACTIONS")))throw new IllegalStateException("Fixture is restricted to CI");}
 static void prepare(Path state,Path jar)throws Exception{
  requireCI();
  var key=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
  Files.write(state.resolve("test-public.der"),key.getPublic().getEncoded());
  Path invalid=state.resolve("invalid-worker.bin");Files.write(invalid,new byte[]{1,2,3,4});
  ReleaseSigner.signWithKey(invalid,state.resolve("slots").resolve("9.1.0"),"9.1.0",key.getPrivate(),key.getPublic());
  ReleaseSigner.signWithKey(jar,state.resolve("fixture-feed"),"9.2.0",key.getPrivate(),key.getPublic());
  Files.delete(invalid);
  RunnerState.publish(state.resolve("java-active.json"),Map.of("current","9.1.0","floor","9.1.0"));
 }
 static Supervisor.UpdateSource source(Path state){
  requireCI();
  return (dir,key,floor)->{
   if(!Files.exists(state.resolve("fixture-feed-ready")))return false;
   Path feed=state.resolve("fixture-feed");var names=List.of(SignedRelease.MANIFEST,SignedRelease.SIG,SignedRelease.JAR);
   var assets=new ArrayList<Map<String,Object>>();
   for(int i=0;i<names.size();i++)assets.add(Map.of("name",names.get(i),"id",i+1,"size",Files.size(feed.resolve(names.get(i)))));
   byte[] listing=RunnerState.JSON.writeValueAsBytes(List.of(Map.of("tag_name","java-runner-v9.2.0","draft",false,"prerelease",false,"assets",assets)));
   var fake=new SignedRelease.Feed((suffix,max,isAsset)->{
    byte[] data;
    if(!isAsset&&"?per_page=30".equals(suffix))data=listing;
    else if(isAsset&&suffix.matches("/assets/[123]"))data=Files.readAllBytes(feed.resolve(names.get(Integer.parseInt(suffix.substring(8))-1)));
    else throw new IllegalArgumentException("Unexpected fixture request");
    if(data.length>max)throw new IllegalArgumentException("Oversized fixture");
    return data;
   });
   return fake.stage(dir,key,floor);
  };
 }
}
