package com.swinglens;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import com.fasterxml.jackson.databind.ObjectMapper;
public record FyersCredentials(String clientId,String accessToken){
 public FyersCredentials{
  if(clientId==null||clientId.isBlank()||accessToken==null||accessToken.isBlank())throw new IllegalArgumentException("Missing FYERS credentials");
 }
 @Override public String toString(){return "FyersCredentials[redacted]";}
 public static FyersCredentials load(Path file)throws Exception{
  if(!Files.isRegularFile(file)||Files.size(file)>65536)throw new IllegalStateException("Credential file unavailable");
  String script="$ErrorActionPreference='Stop'; $s=Get-Content -LiteralPath $env:SWINGLENS_CREDENTIAL_FILE -Raw | ConvertTo-SecureString; $p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Console]::Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($p))} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p)}";
  String root=System.getenv("SystemRoot");
  if(root==null)throw new IllegalStateException("Windows required");
  var pb=new ProcessBuilder(Path.of(root,"System32","WindowsPowerShell","v1.0","powershell.exe").toString(),"-NoProfile","-NonInteractive","-EncodedCommand",java.util.Base64.getEncoder().encodeToString(script.getBytes(StandardCharsets.UTF_16LE)));
  pb.environment().remove("PSModulePath");
  pb.environment().put("SWINGLENS_CREDENTIAL_FILE",file.toAbsolutePath().toString());
  pb.redirectError(ProcessBuilder.Redirect.DISCARD);
  var p=pb.start();
  try{
   var reader=java.util.concurrent.CompletableFuture.supplyAsync(()->{try{return p.getInputStream().readNBytes(16385);}catch(java.io.IOException e){throw new java.io.UncheckedIOException(e);}});
   if(!p.waitFor(15,TimeUnit.SECONDS)||p.exitValue()!=0)throw new IllegalStateException("Credential decryption failed");
   byte[] raw=reader.get(2,TimeUnit.SECONDS);
   try{
    if(raw.length>16384)throw new IllegalStateException("Credential size invalid");
    var node=new ObjectMapper().readTree(raw);
    return new FyersCredentials(node.path("clientId").asText(),node.path("accessToken").asText());
   }finally{java.util.Arrays.fill(raw,(byte)0);}
  }finally{if(p.isAlive())p.destroyForcibly();}
 }
 /** Protect validated JSON through current-user DPAPI; plaintext never enters a file or argv. */
 static void save(Path file,byte[] raw)throws Exception{
  if(raw.length==0||raw.length>8192)throw new IllegalArgumentException("Invalid credential payload");
  String root=System.getenv("SystemRoot");
  if(root==null)throw new IllegalStateException("Windows required");
  String script="$ErrorActionPreference='Stop'; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $payload=[Console]::In.ReadToEnd(); $s=ConvertTo-SecureString $payload -AsPlainText -Force; try{[Console]::Write(($s | ConvertFrom-SecureString))}finally{$s.Dispose();Remove-Variable payload -ErrorAction SilentlyContinue}";
  var pb=new ProcessBuilder(Path.of(root,"System32","WindowsPowerShell","v1.0","powershell.exe").toString(),"-NoProfile","-NonInteractive","-EncodedCommand",java.util.Base64.getEncoder().encodeToString(script.getBytes(StandardCharsets.UTF_16LE)));
  pb.environment().remove("PSModulePath");pb.redirectError(ProcessBuilder.Redirect.DISCARD);
  var p=pb.start();
  try{
   var reader=java.util.concurrent.CompletableFuture.supplyAsync(()->{try{return p.getInputStream().readNBytes(65537);}catch(java.io.IOException e){throw new java.io.UncheckedIOException(e);}});
   try(var in=p.getOutputStream()){in.write(raw);}
   if(!p.waitFor(15,TimeUnit.SECONDS)||p.exitValue()!=0)throw new IllegalStateException("Credential protection failed");
   byte[] cipher=reader.get(2,TimeUnit.SECONDS);
   try{
    if(cipher.length==0||cipher.length>65536||!new String(cipher,StandardCharsets.UTF_8).matches("[a-fA-F0-9]+"))throw new IllegalStateException("Credential protection failed");
    file=file.toAbsolutePath();Files.createDirectories(file.getParent());
    Path temp=Files.createTempFile(file.getParent(),"credential-",".tmp");
    try{Files.write(temp,cipher);Files.move(temp,file,StandardCopyOption.REPLACE_EXISTING,StandardCopyOption.ATOMIC_MOVE);}
    finally{Files.deleteIfExists(temp);}
   }finally{java.util.Arrays.fill(cipher,(byte)0);}
  }finally{if(p.isAlive())p.destroyForcibly();}
 }

}
