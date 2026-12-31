"""Keep one FYERS socket across verified worker replacements. No disk credentials."""
import asyncio,collections,os,secrets,sys,threading,time,json,subprocess
from multiprocessing.connection import Listener,Client
from multiprocessing import AuthenticationError


# The runner passes a fresh random capability over stdin and the DPAPI handoff.
# Use byte messages only (never unpickle IPC input). No browser-facing service.
LEASE=180
MAX_FRAMES=120000
class Buffer:
    def __init__(self):
        self.q=collections.deque(maxlen=MAX_FRAMES)
        self.ready=threading.Condition()
        self.gap=False
    def write(self,line):
        with self.ready:
            if len(self.q)==MAX_FRAMES:self.gap=True
            self.q.append(line.encode('ascii'))
            self.ready.notify()
    def read(self):
        with self.ready:
            if not self.q:self.ready.wait(.1)
            prefix=b'GAP\n' if self.gap else b''
            self.gap=False
            return prefix+b''.join(self.q.popleft() for _ in range(min(512,len(self.q))))

def address(key):
    return r'\\.\pipe\swinglens-feed-'+key[:24] if os.name=='nt' else ('127.0.0.1',0)

def serve(listener,buffer,terminate=os._exit,expiry=float('inf')):
    deadline=time.monotonic()+30
    def watchdog():
        while time.monotonic()<deadline and time.time()<expiry:time.sleep(1)
        terminate(0)
    threading.Thread(target=watchdog,daemon=True).start()
    while True:
        try:
            with listener.accept() as conn:
                while True:
                    command=conn.recv_bytes(16)
                    if command==b'STOP':
                        conn.send_bytes(b'OK');return
                    if command==b'HOLD':
                        deadline=time.monotonic()+LEASE
                        conn.send_bytes(b'OK');break
                    if command!=b'READ':break
                    deadline=time.monotonic()+LEASE
                    conn.send_bytes(buffer.read())
        except (EOFError,OSError,AuthenticationError):continue

def run(feed,engine=False):
    from broker_vault import daily_expiry
    config=json.loads(sys.stdin.buffer.readline())
    key=config['key']
    with Listener(address(key),authkey=bytes.fromhex(key)) as server:
        buf=Buffer()
        print(json.dumps(server.address),flush=True)
        def supervise():
            try:serve(server,buf,expiry=daily_expiry() if engine else float('inf'))
            finally:os._exit(0)
        threading.Thread(target=supervise,daemon=True).start()
        if engine:
            from stream_engine import run_engine
            run_engine(feed,config['names'],buf)
        else:feed(config['names'],buf)

def connect(info):
    key=info['key']
    addr=address(key) if os.name=='nt' else ('127.0.0.1',info['port'])
    return Client(addr,authkey=bytes.fromhex(key))

def spawn(script,data,names):
    key=secrets.token_hex(32)
    child=subprocess.Popen([sys.executable,str(script),'--relay'],cwd=data,stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    try:
        child.stdin.write(json.dumps(dict(key=key,names=names)).encode()+b'\n')
        child.stdin.close()
        addr=json.loads(child.stdout.readline())
        child.stdout.close()
        info=dict(key=key,names=names,port=0 if os.name=='nt' else addr[1])
        conn=connect(info)
        threading.Thread(target=child.wait,daemon=True).start()
        return info,conn
    except BaseException:
        child.kill();child.wait();raise

class Link:
    def __init__(self):
        self.info=None
        self.hold=False
        self.lock=threading.Lock()
        self.conn=None
        self.frames=collections.deque()
        self.data=None
        self.resumed=False
        self.gaps=0
    def attach(self,script,data,names):
        with self.lock:
            from stream_engine import PROTOCOL,remember
            self.data=data if script.name=='feeds.py' else None
            self.resumed=False
            self.gaps=0
            if self.info:
                compatible=self.info.get('protocol')==PROTOCOL and set(names)==set(self.info['names'])
                try:
                    self.conn=connect(self.info)
                    if compatible:
                        self.resumed=True
                        return True
                    self.command(b'STOP')
                except (OSError,EOFError,AuthenticationError):pass
                finally:
                    if self.conn and not compatible:self.conn.close();self.conn=None
                self.info=None
            self.info,self.conn=spawn(script,data,names)
            self.info['protocol']=PROTOCOL
            if self.data:
                try:remember(data,self.info,os.environ['FYERS_ACCESS_TOKEN'])
                except (ValueError,OSError,KeyError):pass
            return False
    def command(self,cmd):
        self.conn.send_bytes(cmd)
        if not self.conn.poll(4):raise ConnectionError("Feed bridge timeout")
        return self.conn.recv_bytes(1024*1024)
    def batch(self):
        with self.lock:
            return self.command(b'READ') if self.conn else b''
    async def readline(self):
        while not self.frames:
            self.frames.extend((await asyncio.to_thread(self.batch)).splitlines(keepends=True))
            if not self.frames:return b'IDLE\n'
        return self.frames.popleft()
    def close(self):
        with self.lock:
            self.frames.clear()
            if self.conn:
                try:self.command(b'HOLD' if self.hold else b'STOP')
                except (EOFError,OSError):pass
                finally:self.conn.close();self.conn=None
            if not self.hold:
                self.info=None
                self.resumed=False
                if self.data:
                    try:(self.data/'stream-ticket.dpapi').unlink(missing_ok=True)
                    except OSError:pass
