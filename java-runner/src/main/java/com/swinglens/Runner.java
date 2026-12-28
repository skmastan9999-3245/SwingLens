package com.swinglens;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
public final class Runner {
 public static void main(String[] args) throws Exception {
  if (args.length == 1 && args[0].equals("--self-test")) {
   try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
    if (pool.submit(() -> 42).get() != 42) throw new IllegalStateException("Executor failed");
   }
   var bars=new ArrayList<BreakoutScanner.Candle>();
   for(int i=0;i<60;i++){
    double p=100+i+(i==59?5:0);
    bars.add(new BreakoutScanner.Candle(LocalDate.of(2025,1,1).plusDays(i),p,p+1,p-1,p,i==59?3000:1000));
   }
   if(BreakoutScanner.scan(Map.of("NSE:TEST-EQ",bars)).size()!=1) throw new IllegalStateException("Breakout fixture failed");
   var quiet=new ArrayList<>(bars);
   var b=quiet.getLast();
   quiet.set(59,new BreakoutScanner.Candle(b.date(),b.open(),b.high(),b.low(),b.close(),1000));
   if(!BreakoutScanner.scan(Map.of("NSE:TEST-EQ",quiet)).isEmpty()) throw new IllegalStateException("Volume filter failed");
   var fixture=new ArrayList<>(bars);
   fixture.add(new BreakoutScanner.Candle(LocalDate.of(2025,1,1).plusDays(60),165,180,150,170,1000));
   var trades=Backtest.run("NSE:TEST-EQ",fixture,0.05,1.5,10,0.001);
   if(trades.size()!=1 || !trades.getFirst().reason().equals("stop") || trades.getFirst().entry()!=165 || trades.getFirst().netReturn()>=-0.05) throw new IllegalStateException("Backtest execution fixture failed");
   var plans=StrategySignals.evaluate("NSE:TEST-EQ",bars);
   if(plans.stream().noneMatch(p->p.strategy().equals("Momentum breakout")&&p.trigger()>p.stop()&&p.target()>p.trigger()&&p.relativeVolume()==3.0)) throw new IllegalStateException("Trade plan fixture failed");
   var temp=java.nio.file.Files.createTempDirectory("swinglens-cache-test");
   var db=temp.resolve("candles.db");
   try{
    var cache=new CandleCache(db);
    cache.initialize();
    cache.write("NSE:TEST-EQ",bars);
    cache.write("NSE:TEST-EQ",bars);
    if(!cache.read("NSE:TEST-EQ").equals(bars)||!cache.read("NSE:OTHER-EQ").isEmpty())throw new IllegalStateException("SQLite round-trip or upsert failed");
   }finally{java.nio.file.Files.deleteIfExists(db);java.nio.file.Files.deleteIfExists(temp);}
   if(System.getProperty("os.name").startsWith("Windows")){
    var encrypted=java.nio.file.Files.createTempFile("swinglens-dpapi-test",".txt");
    try{
     var pb=new ProcessBuilder(java.nio.file.Path.of(System.getenv("SystemRoot"),"System32","WindowsPowerShell","v1.0","powershell.exe").toString(),"-NoProfile","-NonInteractive","-EncodedCommand",java.util.Base64.getEncoder().encodeToString(("$ErrorActionPreference='Stop'; $payload=@{clientId='TEST-ID';accessToken='TEST-TOKEN'} | ConvertTo-Json -Compress; $s=ConvertTo-SecureString $payload -AsPlainText -Force; [IO.File]::WriteAllText($env:SWINGLENS_TEST_FILE,($s | ConvertFrom-SecureString))").getBytes(java.nio.charset.StandardCharsets.UTF_16LE)));
     pb.environment().put("SWINGLENS_TEST_FILE",encrypted.toString());
     pb.environment().remove("PSModulePath");
     pb.redirectErrorStream(true);
     var process=pb.start();
     if(!process.waitFor(30,TimeUnit.SECONDS)){process.destroyForcibly();throw new IllegalStateException("DPAPI fixture timeout");}
     if(process.exitValue()!=0)throw new IllegalStateException("DPAPI fixture encryption failed: exit "+process.exitValue()+"; "+new String(process.getInputStream().readNBytes(4096),java.nio.charset.StandardCharsets.UTF_8));
     if(!FyersCredentials.load(encrypted).equals(new FyersCredentials("TEST-ID","TEST-TOKEN")))throw new IllegalStateException("DPAPI round trip failed");
     java.nio.file.Files.writeString(encrypted,"invalid");
     boolean rejected=false;
     try{FyersCredentials.load(encrypted);}catch(Exception expected){rejected=true;}
     if(!rejected)throw new IllegalStateException("Invalid credential accepted");
    }finally{java.nio.file.Files.deleteIfExists(encrypted);}
   }
   IntegrationFixtures.run();
   StrategyFixtures.run();
   System.out.println("Java runtime, scanner, trade plans, SQLite and backtest self-test passed"); return;
  }
  if(args.length==5 && args[0].equals("--sign-release")){ReleaseSigner.sign(java.nio.file.Path.of(args[1]),java.nio.file.Path.of(args[2]),args[3],java.nio.file.Path.of(args[4]));return;}
  if(args.length==2 && args[0].equals("--generate-release-identity")){ReleaseSigner.generate(java.nio.file.Path.of(args[1]));return;}
  if(args.length==4 && args[0].equals("--verify-release")){ReleaseSigner.verify(java.nio.file.Path.of(args[1]),java.nio.file.Path.of(args[2]),args[3]);return;}
  if(args.length==3 && args[0].equals("--fixture-update-prepare")){UpdateFixtures.prepare(java.nio.file.Path.of(args[1]),java.nio.file.Path.of(args[2]));return;}
  if(args.length==4 && args[0].equals("--fixture-supervise")){
   var state=java.nio.file.Path.of(args[1]);new Supervisor(state,java.nio.file.Path.of(args[2]),java.nio.file.Path.of(args[3]),UpdateFixtures.source(state)).run();return;
  }
  if(args.length==2 && args[0].equals("--fixture-bad-update")){IntegrationFixtures.prepareBadUpdate(java.nio.file.Path.of(args[1]));return;}
  if(args.length==4 && args[0].equals("--supervise")){
   new Supervisor(java.nio.file.Path.of(args[1]),java.nio.file.Path.of(args[2]),java.nio.file.Path.of(args[3])).run();return;
  }
  if(args.length==4 && args[0].equals("--migrate")){
   LegacyMigration.migrate(java.nio.file.Path.of(args[1]),java.nio.file.Path.of(args[2]),java.nio.file.Path.of(args[3]));return;
  }
  if(args.length==2 && args[0].equals("--pair")){
   var file=java.nio.file.Path.of(args[1]).toAbsolutePath();
   java.nio.file.Files.createDirectories(file.getParent());
   byte[] bytes=new byte[32];new java.security.SecureRandom().nextBytes(bytes);
   String key=java.util.HexFormat.of().formatHex(bytes);
   if(java.nio.file.Files.isRegularFile(file)){
    String existing=new com.fasterxml.jackson.databind.ObjectMapper().readTree(file.toFile()).path("key").asText();
    if(existing.matches("[a-f0-9]{64}"))key=existing;
   }
   var temp=java.nio.file.Files.createTempFile(file.getParent(),"pair-",".tmp");
   try{
    new com.fasterxml.jackson.databind.ObjectMapper().writeValue(temp.toFile(),Map.of("key",key));
    java.nio.file.Files.move(temp,file,java.nio.file.StandardCopyOption.ATOMIC_MOVE,java.nio.file.StandardCopyOption.REPLACE_EXISTING);
   }finally{java.nio.file.Files.deleteIfExists(temp);}
   java.awt.Desktop.getDesktop().browse(java.net.URI.create("https://swinglens-two.vercel.app/#runner9="+key));
   return;
  }
  if(args.length==6 && args[0].equals("--serve")){
   var report=java.nio.file.Path.of(args[3]);
   var pairing=java.nio.file.Path.of(args[4]);
   int interval=Integer.parseInt(args[5]);
   if(interval<60)throw new IllegalArgumentException("Minimum scan interval is 60 seconds");
   if(!java.nio.file.Files.isRegularFile(pairing))throw new IllegalStateException("Browser pairing file required");
   var cache=new CandleCache(java.nio.file.Path.of(args[1]));cache.initialize();
   var state=new RunnerState(report,cache);
   state.research=new ResearchJobs(cache,java.nio.file.Path.of(args[2]));
   ScanBridge bridge=null;
   for(int attempt=0;attempt<15;attempt++){
    try{bridge=ScanBridge.run(state,pairing,48639);break;}
    catch(java.net.BindException e){if(attempt==14)throw e;Thread.sleep(1000);}
   }
   final var liveBridge=java.util.Objects.requireNonNull(bridge);
   String marker=System.getenv("SWINGLENS_PARENT_READY");
   if(marker!=null){
    Thread.ofVirtual().start(()->{try{System.in.read();}catch(java.io.IOException ignored){}finally{System.exit(0);}});
    java.nio.file.Files.writeString(java.nio.file.Path.of(marker),ProcessHandle.current().pid()+" "+state.version,java.nio.file.StandardOpenOption.CREATE_NEW);
   }
   var worker=Thread.currentThread();
   var hook=new Thread(()->{worker.interrupt();liveBridge.close();});
   Runtime.getRuntime().addShutdownHook(hook);
   try{ScanService.run(state,java.nio.file.Path.of(args[2]),interval);}
   finally{liveBridge.close();try{Runtime.getRuntime().removeShutdownHook(hook);}catch(IllegalStateException ignored){}}
   return;
  }
  if(args.length==5 && args[0].equals("--scan-service")){
   ScanService.run(java.nio.file.Path.of(args[1]),java.nio.file.Path.of(args[2]),java.nio.file.Path.of(args[3]),Integer.parseInt(args[4]));
   return;
  }
  if(args.length==4 && args[0].equals("--sync-cache")){
   var cache=new CandleCache(java.nio.file.Path.of(args[1]));
   cache.initialize();
   var symbols=java.nio.file.Files.readAllLines(java.nio.file.Path.of(args[2])).stream().map(String::strip).filter(s->s.startsWith("NSE:")).distinct().toList();
   var end=LocalDate.parse(args[3]);
   if(!end.isBefore(LocalDate.now(java.time.ZoneId.of("Asia/Kolkata"))))throw new IllegalArgumentException("Use a completed historical date");
   var api=new FyersClient(System.getenv("FYERS_CLIENT_ID"),System.getenv("FYERS_ACCESS_TOKEN"),java.nio.file.Path.of(args[1]).toAbsolutePath().resolveSibling("v82_budget.sqlite3"));
   int done=0,total=0;
   for(var symbol:symbols){
    var existing=cache.read(symbol);
    var from=existing.isEmpty()?end.minusYears(5):existing.getLast().date().minusDays(7);
    if(!from.isAfter(end))total+=HistorySync.sync(api,cache,symbol,from,end);
    done++;
    System.out.println(new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(Map.of("completed",done,"symbols",symbols.size(),"candlesFetched",total,"symbol",symbol)));
   }
   return;
  }
  if(args.length==3 && args[0].equals("--scan-cache")){
   var cache=new CandleCache(java.nio.file.Path.of(args[1]));
   var symbols=java.nio.file.Files.readAllLines(java.nio.file.Path.of(args[2])).stream().map(String::strip).filter(s->s.startsWith("NSE:")).distinct().toList();
   var histories=new TreeMap<String,List<BreakoutScanner.Candle>>();
   for(var symbol:symbols)histories.put(symbol,cache.read(symbol));
   var plans=new ArrayList<StrategySignals.Plan>();
   var benchmark=cache.read(ScanService.BENCHMARK);
   try(var pool=Executors.newFixedThreadPool(Math.max(1,Runtime.getRuntime().availableProcessors()))){
    var tasks=histories.entrySet().stream().<Callable<List<StrategySignals.Plan>>>map(item->()->StrategySignals.evaluate(item.getKey(),item.getValue(),benchmark)).toList();
    for(var result:pool.invokeAll(tasks))plans.addAll(result.get());
   }
   var json=new com.fasterxml.jackson.databind.ObjectMapper();
   System.out.println(json.writeValueAsString(Map.of("symbols",symbols.size(),"symbolsWithHistory",histories.values().stream().filter(v->v.size()>=55).count(),"generatedAt",java.time.Instant.now().toString(),"plans",plans)));
   return;
  }
  System.err.println("Use --self-test or --scan-cache <database> <symbols-file>. or --sync-cache <database> <symbols-file> <completed-date> using FYERS_CLIENT_ID and FYERS_ACCESS_TOKEN environment variables. Live service not configured.");
  System.exit(2);
 }
}