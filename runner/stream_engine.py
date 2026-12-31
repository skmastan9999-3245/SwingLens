"""User-session streaming service. Owns both the FYERS socket and Java bars."""
import hmac
import json
import os
from pathlib import Path
import subprocess
import threading
import time

from broker_vault import daily_expiry, dpapi

PROTOCOL=2

def remember(data, info, token):
    # The ticket stores a Windows-user protected pipe capability, never a broker token.
    path=data/'stream-ticket.dpapi'
    tmp=path.with_suffix('.tmp')
    payload=dict(info=info,expires=daily_expiry(),binding=hmac.digest(token.encode(),info['key'].encode(),'sha256').hex())
    tmp.write_bytes(dpapi(json.dumps(payload).encode(),True))
    tmp.replace(path)

def recover(data,token):
    try:
        ticket=json.loads(dpapi((data/'stream-ticket.dpapi').read_bytes(),False))
        info=ticket['info']
        binding=hmac.digest(token.encode(),info['key'].encode(),'sha256').hex()
        if (time.time()<ticket['expires'] and info['protocol']==PROTOCOL
                and hmac.compare_digest(binding,ticket['binding'])):
            return info
    except (OSError,ValueError,TypeError,KeyError,AttributeError):
        pass
    return None

class Engine:
    def __init__(self,output,mode='fyers'):
        self.output=output
        self.lock=threading.Lock()
        env={k:v for k,v in os.environ.items() if k in
             ('PATH','JAVA_HOME','SystemRoot','SYSTEMROOT','TEMP','TMP','HOME','LANG','WINDIR','USERPROFILE','SystemDrive')}
        self.java=subprocess.Popen(['java','-cp',str(Path(__file__).resolve().parent/'build'),'Market',mode],
            env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))

    def pump(self):
        for line in self.java.stdout:
            self.output.write(line.decode('ascii'))

    def write(self,line):
        if line.startswith('DAY,'):
            self.output.write(line)
            return
        with self.lock:
            if line in ('CONNECTED\n','RESET\n'):
                self.output.write(line)
                line='RESET\n'
            self.java.stdin.write(line.encode('ascii'))
            self.java.stdin.flush()

    def close(self):
        self.java.stdin.close()
        try:self.java.wait(timeout=3)
        except subprocess.TimeoutExpired:
            self.java.kill()
            self.java.wait()
        self.java.stdout.close()

def run_engine(feed,names,output):
    engine=Engine(output)
    def watch_java():
        try:engine.pump()
        finally:os._exit(1)  # Parent observes EOF and retries with a fresh engine.
    threading.Thread(target=watch_java,daemon=True).start()
    feed(names,engine)
