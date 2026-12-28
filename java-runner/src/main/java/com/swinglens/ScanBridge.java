package com.swinglens;
import com.sun.net.httpserver.*;
import java.net.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.util.Map;
import java.util.concurrent.*;
import java.util.zip.GZIPOutputStream;
import java.io.ByteArrayOutputStream;

public final class ScanBridge implements AutoCloseable {
 private static final String ORIGIN="https://swinglens-two.vercel.app";
 private final HttpServer server;
 private final ExecutorService executor=Executors.newVirtualThreadPerTaskExecutor();
 private final Semaphore requests=new Semaphore(8);
 private final java.util.concurrent.atomic.AtomicBoolean closed=new java.util.concurrent.atomic.AtomicBoolean();
 private ScanBridge(RunnerState state,Path pairing,int port)throws Exception{
  var handoff=new FyersHandoff(java.time.Clock.systemUTC(),raw->FyersCredentials.save(state.dir.resolve("fyers.dpapi"),raw));
  server=HttpServer.create(new InetSocketAddress("127.0.0.1",port),16);
  server.setExecutor(executor);
  server.createContext("/v1",x->{
   try(x){
    var h=x.getRequestHeaders();
    if(!"/v1".equals(x.getRequestURI().toString())||!ORIGIN.equals(h.getFirst("Origin"))||!("127.0.0.1:"+server.getAddress().getPort()).equals(h.getFirst("Host"))){x.sendResponseHeaders(403,-1);return;}
    var out=x.getResponseHeaders();
    out.set("Access-Control-Allow-Origin",ORIGIN);out.set("Access-Control-Allow-Private-Network","true");out.set("Access-Control-Allow-Methods","POST");out.set("Access-Control-Allow-Headers","Content-Type, X-SwingLens");out.set("Cache-Control","no-store");
    if("OPTIONS".equals(x.getRequestMethod())){x.sendResponseHeaders(204,-1);return;}
    if(!"POST".equals(x.getRequestMethod())||!"application/json".equals(h.getFirst("Content-Type"))){x.sendResponseHeaders(400,-1);return;}
    String key=RunnerState.JSON.readTree(pairing.toFile()).path("key").asText(),provided=h.getFirst("X-SwingLens");
    if(!key.matches("[a-f0-9]{64}")||provided==null||!MessageDigest.isEqual(key.getBytes(StandardCharsets.UTF_8),provided.getBytes(StandardCharsets.UTF_8))){x.sendResponseHeaders(403,-1);return;}
    if(!requests.tryAcquire()){x.sendResponseHeaders(429,-1);return;}
    try{
     byte[] request=x.getRequestBody().readNBytes(12289);
     if(request.length==0||request.length>12288){x.sendResponseHeaders(400,-1);return;}
     var payload=RunnerState.JSON.readTree(request);
     if(payload==null||!payload.isObject()){x.sendResponseHeaders(400,-1);return;}
     String action=payload.path("action").asText();
     if(request.length>1024&&!"fyers-handoff-accept".equals(action)){x.sendResponseHeaders(400,-1);return;}
     byte[] body;
     switch(action){
      case "fyers-handoff-start" -> body=RunnerState.JSON.writeValueAsBytes(handoff.begin());
      case "fyers-handoff-accept" -> {
       handoff.accept(payload.path("envelope"));
       body=RunnerState.JSON.writeValueAsBytes(Map.of("saved",true));
      }
      case "status" -> body=RunnerState.JSON.writeValueAsBytes(state.status());
      case "pause","resume" -> {state.pause("pause".equals(payload.path("action").asText()));body=RunnerState.JSON.writeValueAsBytes(Map.of("ok",true));}
      case "check" -> {
       if(!Files.isRegularFile(state.dir.resolve("update-enabled"))){x.sendResponseHeaders(409,-1);return;}
       Files.writeString(state.dir.resolve("check"),"");body=RunnerState.JSON.writeValueAsBytes(Map.of("ok",true));
      }
      case "history" -> {
       if(!payload.path("page").isIntegralNumber()||!payload.path("page").canConvertToInt())throw new IllegalArgumentException();
       body=RunnerState.JSON.writeValueAsBytes(state.cache.history(LocalDate.parse(payload.path("from").asText()),LocalDate.parse(payload.path("to").asText()),payload.path("page").intValue()));
      }
      case "backtest-start","backtest-status","backtest-cancel","backtest-trades" -> {
       if(state.research==null){x.sendResponseHeaders(409,-1);return;}
       String job=payload.path("id").asText();
       Object result=switch(payload.path("action").asText()){
        case "backtest-start" -> state.research.start(payload);
        case "backtest-status" -> state.research.status(job);
        case "backtest-cancel" -> state.research.cancel(job);
        default -> {
         if(!payload.path("offset").isIntegralNumber()||!payload.path("offset").canConvertToInt())throw new IllegalArgumentException();
         yield state.research.trades(job,payload.path("offset").asInt());
        }
       };
       body=RunnerState.JSON.writeValueAsBytes(result);
      }
      case "research-data-status" -> body=RunnerState.JSON.writeValueAsBytes(state.researchData.status());
      case "research-data-sync" -> body=RunnerState.JSON.writeValueAsBytes(state.researchData.request());
      case "research-filings" -> body=RunnerState.JSON.writeValueAsBytes(state.researchData.filings(payload.path("symbol").asText(),LocalDate.parse(payload.path("asOf").asText())));
      case "scan-live" -> {
       if(state.paused()||!"connected".equals(state.broker)||!LiveQuoteScanner.marketWindow(java.time.Instant.now())){x.sendResponseHeaders(409,-1);return;}
       body=RunnerState.JSON.writeValueAsBytes(Map.of("queued",true,"requestId",state.requestLive(),"nextAllowedAt",state.nextLiveAt));
      }
      case "live-report" -> {
       Path live=state.dir.resolve("live-report.json");
       if(!Files.isRegularFile(live)||Files.size(live)>10000000){x.sendResponseHeaders(503,-1);return;}
       body=Files.readAllBytes(live);
      }
      case "history-symbol" -> body=RunnerState.JSON.writeValueAsBytes(state.cache.historySymbol(payload.path("symbol").asText(),LocalDate.parse(payload.path("from").asText()),LocalDate.parse(payload.path("to").asText())));
      case "scan-report" -> {
       if(!Files.isRegularFile(state.report)||Files.size(state.report)>10000000){x.sendResponseHeaders(503,-1);return;}
       body=Files.readAllBytes(state.report);
      }
      default -> {x.sendResponseHeaders(400,-1);return;}
     }
     if(body.length>20000000){x.sendResponseHeaders(413,-1);return;}
     out.set("Content-Type","application/json");
     if(body.length>16384&&String.valueOf(h.getFirst("Accept-Encoding")).contains("gzip")){
      var bytes=new ByteArrayOutputStream();try(var gz=new GZIPOutputStream(bytes)){gz.write(body);}body=bytes.toByteArray();out.set("Content-Encoding","gzip");
     }
     x.sendResponseHeaders(200,body.length);x.getResponseBody().write(body);
    }catch(IllegalArgumentException|java.time.DateTimeException|com.fasterxml.jackson.core.JsonProcessingException e){x.sendResponseHeaders(400,-1);}
    catch(Exception e){x.sendResponseHeaders(503,-1);}
    finally{requests.release();}
   }catch(Exception e){x.close();}
  });
  server.start();
 }
 static ScanBridge run(RunnerState state,Path pairing,int port)throws Exception{return new ScanBridge(state,pairing,port);}
 public int port(){return server.getAddress().getPort();}
 public void close(){if(closed.compareAndSet(false,true)){server.stop(0);executor.shutdownNow();}}
}
