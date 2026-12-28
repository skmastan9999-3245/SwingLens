package com.swinglens;
import com.sun.net.httpserver.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.concurrent.Executors;
public final class ScanBridge {
 private static final String ORIGIN="https://swinglens-two.vercel.app";
 public static HttpServer run(Path report,Path pairing)throws Exception{
  var json=new ObjectMapper();
  var server=HttpServer.create(new InetSocketAddress("127.0.0.1",48631),16);
  server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
  server.createContext("/v1",x->{
   try(x){
    var h=x.getRequestHeaders();
    if(!"/v1".equals(x.getRequestURI().toString())||!ORIGIN.equals(h.getFirst("Origin"))||!"127.0.0.1:48631".equals(h.getFirst("Host"))){x.sendResponseHeaders(403,-1);return;}
    var out=x.getResponseHeaders();
    out.set("Access-Control-Allow-Origin",ORIGIN);out.set("Access-Control-Allow-Private-Network","true");out.set("Access-Control-Allow-Methods","POST");out.set("Access-Control-Allow-Headers","Content-Type, X-SwingLens");out.set("Cache-Control","no-store");
    if("OPTIONS".equals(x.getRequestMethod())){x.sendResponseHeaders(204,-1);return;}
    if(!"POST".equals(x.getRequestMethod())||!"application/json".equals(h.getFirst("Content-Type"))){x.sendResponseHeaders(400,-1);return;}
    String key=json.readTree(pairing.toFile()).path("key").asText(),provided=h.getFirst("X-SwingLens");
    if(!key.matches("[a-f0-9]{64}")||provided==null||!MessageDigest.isEqual(key.getBytes(StandardCharsets.UTF_8),provided.getBytes(StandardCharsets.UTF_8))){x.sendResponseHeaders(403,-1);return;}
    byte[] request=x.getRequestBody().readNBytes(1025);
    if(request.length>1024||!"scan-report".equals(json.readTree(request).path("action").asText())){x.sendResponseHeaders(400,-1);return;}
    if(!Files.isRegularFile(report)||Files.size(report)>10000000){x.sendResponseHeaders(503,-1);return;}
    byte[] body=Files.readAllBytes(report);
    if(body.length>10000000){x.sendResponseHeaders(503,-1);return;}
    out.set("Content-Type","application/json");x.sendResponseHeaders(200,body.length);x.getResponseBody().write(body);
   }catch(Exception e){x.close();}
  });
  server.start();
  return server;
 }
}
