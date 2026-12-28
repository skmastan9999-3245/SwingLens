package com.swinglens;
import java.net.*;
import java.net.http.*;
import java.time.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
public final class FyersClient {
 private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
 public static final class AuthRequired extends IllegalStateException {}
 public static final class Throttled extends IllegalStateException {}
 private final String auth;
 private final RequestBudget budget;
 private long nextNanos=System.nanoTime();
 private Instant cooldown=Instant.EPOCH;
 public FyersClient(String client,String token){
  this(client,token,java.nio.file.Path.of(System.getProperty("user.home"),".swinglens-fyers-budget.db"));
 }
 public FyersClient(String client,String token,java.nio.file.Path budgetFile){
  budget=new RequestBudget(budgetFile);
  if(client==null||client.isBlank()||token==null||token.isBlank())throw new IllegalArgumentException("Missing FYERS credentials");
  auth=token.startsWith(client+":")?token:client+":"+token;
 }
 private synchronized void pace() throws InterruptedException {
  if(Instant.now().isBefore(cooldown))throw new Throttled();
  long delay=nextNanos-System.nanoTime();
  if(delay>0)Thread.sleep(Duration.ofNanos(delay));
  nextNanos=System.nanoTime()+1_600_000_000L;
 }
 public String history(String symbol,LocalDate from,LocalDate to) throws Exception {
  if(!symbol.startsWith("NSE:")||to.isBefore(from)||to.isAfter(from.plusDays(364)))throw new IllegalArgumentException("Invalid history range");
  return request("history",Map.of("symbol",symbol,"resolution","D","date_format","1","range_from",from.toString(),"range_to",to.toString(),"cont_flag","0"));
 }
 public String quotes(String symbols) throws Exception {return request("quotes",Map.of("symbols",symbols));}
 private synchronized String request(String endpoint,Map<String,String> params) throws Exception {
  pace();
  budget.reserve(endpoint.equals("history"));
  var query=new StringJoiner("&");
  params.forEach((k,v)->query.add(URLEncoder.encode(k,StandardCharsets.UTF_8)+"="+URLEncoder.encode(v,StandardCharsets.UTF_8)));
  var req=HttpRequest.newBuilder(URI.create("https://api-t1.fyers.in/data/"+endpoint+"?"+query)).timeout(Duration.ofSeconds(25)).header("Authorization",auth).GET().build();
  var response=http.send(req,HttpResponse.BodyHandlers.ofString());
  if(response.statusCode()==429){synchronized(this){cooldown=Instant.now().plusSeconds(300);}budget.cooldown();throw new Throttled();}
  if(response.statusCode()==401||response.statusCode()==403)throw new AuthRequired();
  if(response.statusCode()!=200)throw new IllegalStateException("FYERS HTTP "+response.statusCode());
  var body=new com.fasterxml.jackson.databind.ObjectMapper().readTree(response.body());
  if(body==null)throw new IllegalStateException("Empty FYERS response");
  int code=body.path("code").asInt(0);
  if(code==429||code==-429){cooldown=Instant.now().plusSeconds(300);budget.cooldown();throw new Throttled();}
  if(Set.of(-8,-15,-16,-17,401,403).contains(code))throw new AuthRequired();
  if(!Set.of("ok","no_data").contains(body.path("s").asText()))throw new IllegalStateException("FYERS API rejected request");
  return response.body();
 }
}