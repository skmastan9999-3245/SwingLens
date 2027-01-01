import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** A single writer owns each symbol. The line protocol carries quotes (Q),
 * completed OHLCV bars (B) and connection state (S), never credentials. */
public final class Market {
    static final ZoneOffset IST=ZoneOffset.ofHoursMinutes(5,30);
    static final int[] SIZES={1,5,15};
    static final Map<String,Instrument> state=new HashMap<>();
    static final Map<Long,String> ids=new LinkedHashMap<>();
    static final PrintWriter output=new PrintWriter(new BufferedWriter(new OutputStreamWriter(System.out,StandardCharsets.UTF_8),65536));
    static boolean live;
    static long discarded;
    static synchronized void status(String s){output.println("S,"+s);output.flush();}
    static class Bar {
        long start, volume;
        int size;
        double o,h,l,c;
        boolean partial;
        Bar(long start,int size,double price,boolean partial){
            this.start=start;this.size=size;o=h=l=c=price;this.partial=partial;
        }
        void add(double price,long v){c=price;h=Math.max(h,c);l=Math.min(l,c);volume+=v;}
        void emit(String s){output.println("B,"+s+","+size+","+start+","+o+","+h+","+l+","+c+","+volume+","+(partial?1:0));}
    }
    static class Instrument {
        long last,vol,day=-1;
        double price,open;
        boolean dirty,reset=true;
        final Bar[] bars=new Bar[3];
        final long[] closed=new long[3];
        void close(String s,long time){
            for(int i=0;i<3;i++){
                Bar b=bars[i];
                if(b!=null && time>=b.start+b.size*60L){
                    b.emit(s); closed[i]=b.start+b.size*60L;bars[i]=null;
                }
            }
        }
        void update(String s,long time,double p,long v){
            long d=(time+19800)/86400, start=d*86400-19800+33300;
            if(time<start||time>=start+22500||time<last||time<closed[0]||
               (live && (time>Instant.now().getEpochSecond()+2||time<Instant.now().getEpochSecond()-180))||
               (d==day && v<vol)||p<=0||!Double.isFinite(p)||v<0){discarded++;return;}
            if(time==last&&p==price&&v==vol)return;
            close(s,time);
            boolean first=day!=d||reset;
            long delta=first?0:v-vol;
            if(d!=day)open=p;
            for(int i=0;i<3;i++){
                int n=SIZES[i];long base=start+(time-start)/(60*n)*(60*n);
                if(bars[i]==null)bars[i]=new Bar(base,n,p,first);
                if(first)bars[i].partial=true;
                bars[i].add(p,delta);
            }
            last=time;price=p;vol=v;day=d;dirty=true;reset=false;
        }
    }
    static synchronized void tick(String s,long t,double p,long v){
        if(!s.matches("[A-Z0-9][A-Z0-9&._-]{0,34}"))return;
        state.computeIfAbsent(s,k->new Instrument()).update(s,t,p,v);
    }
    static synchronized void drain(long now){
        state.forEach((s,a)->{
            if(now>0)a.close(s,now);
            if(a.dirty){
                output.println("Q,"+s+","+a.last+","+a.price+","+a.vol+","+a.open);
                a.dirty=false;
            }
        });
        output.flush();
        if(output.checkError())System.exit(0);
    }
    static synchronized void interrupted(){
        for(Instrument x:state.values()){
            x.reset=true;
            for(Bar b:x.bars)if(b!=null)b.partial=true;
        }
    }
    // NSE cash instruments only, Kite full-mode packets in network byte order.
    static void decode(byte[] bytes){
        if(bytes.length<2)return;
        ByteBuffer b=ByteBuffer.wrap(bytes);
        int count=Short.toUnsignedInt(b.getShort());
        for(int i=0;i<count&&b.remaining()>=2;i++){
            int len=Short.toUnsignedInt(b.getShort()),at=b.position();
            if(b.remaining()<len)return;
            if(len==184){
                String s=ids.get(Integer.toUnsignedLong(b.getInt(at)));
                if(s!=null)tick(s,Integer.toUnsignedLong(b.getInt(at+44)),b.getInt(at+4)/100.0,Integer.toUnsignedLong(b.getInt(at+16)));
            }
            b.position(at+len);
        }
    }
    static class Socket implements WebSocket.Listener {
        final CountDownLatch done=new CountDownLatch(1);
        final ByteArrayOutputStream frame=new ByteArrayOutputStream();
        volatile long seen=System.nanoTime();
        volatile boolean rejected=false;
        public void onOpen(WebSocket ws){
            String parts=ids.keySet().toString();
            ws.sendText("{\"a\":\"subscribe\",\"v\":"+parts+"}",true)
              .thenCompose(w->w.sendText("{\"a\":\"mode\",\"v\":[\"full\","+parts+"]}",true))
              .whenComplete((w,e)->{if(e!=null)done.countDown();});
            status("Kite connected - waiting for trades");ws.request(1);
        }
        public CompletionStage<?> onBinary(WebSocket w,ByteBuffer b,boolean last){
            seen=System.nanoTime();
            if(frame.size()+b.remaining()>4000000){done.countDown();return null;}
            byte[] x=new byte[b.remaining()];b.get(x);frame.writeBytes(x);
            if(last){decode(frame.toByteArray());frame.reset();}
            w.request(1);return null;
        }
        public CompletionStage<?> onText(WebSocket w,CharSequence s,boolean last){
            if(s.toString().replace(" ","").contains("\"type\":\"error\"")){rejected=true;done.countDown();}
            w.request(1);return null;
        }
        public void onError(WebSocket w,Throwable t){done.countDown();}
        public CompletionStage<?> onClose(WebSocket w,int code,String reason){done.countDown();return null;}
    }
    static String enc(String key){return URLEncoder.encode(System.getenv(key),StandardCharsets.UTF_8);}
    static void kite(String path)throws Exception{
        for(String line:Files.readAllLines(Path.of(path))){
            String[] p=line.split(",");
            ids.put(Long.parseLong(p[0]),p[1]);
        }
        if(ids.isEmpty()||ids.size()>3000)throw new IllegalArgumentException("Select 1 to 3000 NSE equity instruments");
        HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(12)).build();
        URI uri=URI.create("wss://ws.kite.trade?api_key="+enc("KITE_API_KEY")+"&access_token="+enc("KITE_ACCESS_TOKEN"));
        int wait=1;
        while(true){
            Socket listener=new Socket();WebSocket ws=null;
            long began=System.nanoTime();
            try{
                ws=http.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(15)).buildAsync(uri,listener).get(20,TimeUnit.SECONDS);
                while(!listener.done.await(5,TimeUnit.SECONDS))if(System.nanoTime()-listener.seen>45000000000L)break;
            }catch(ExecutionException e){
                if(e.getCause() instanceof WebSocketHandshakeException h&&Set.of(401,403).contains(h.getResponse().statusCode()))listener.rejected=true;
            }catch(TimeoutException ignored){}
            finally{if(ws!=null)ws.abort();interrupted();}
            if(listener.rejected){status("Kite refused connection - check subscription and renew token");return;}
            if(System.nanoTime()-began>60000000000L)wait=1;
            status("Kite disconnected - reconnect in "+wait+"s");Thread.sleep(1000L*wait);wait=Math.min(60,2*wait);
        }
    }
    public static void main(String[] args)throws Exception{
        live=!args[0].equals("replay")&&!args[0].equals("csv");
        ScheduledExecutorService timer=Executors.newSingleThreadScheduledExecutor();
        long periodMs=live?50:100;
        timer.scheduleAtFixedRate(()->drain(live?Instant.now().getEpochSecond()-3:0),periodMs,periodMs,TimeUnit.MILLISECONDS);
        try{
            if(args[0].equals("kite")){kite(args[1]);return;}
            var in=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
            String line;
            while((line=in.readLine())!=null){
                if(line.equals("RESET")){interrupted();continue;}
                if(line.startsWith("FLUSH,")){drain(Long.parseLong(line.substring(6)));continue;}
                String[] x=line.split(",");
                if(x.length!=4)continue;
                try{tick(x[0],Long.parseLong(x[1]),Double.parseDouble(x[2]),Long.parseLong(x[3]));}
                catch(NumberFormatException ignored){discarded++;}
            }
            drain(0);
        }finally{timer.shutdownNow();}
    }
}
