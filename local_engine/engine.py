"""SwingLens V8.2 initial polling bridge. Run on the V7 Windows laptop."""
import os, json, time, sqlite3, math
from pathlib import Path
from datetime import datetime, timezone, timedelta
from getpass import getpass
import requests
import keyring
import pandas as pd
from fyers_apiv3 import fyersModel

ROOT=Path(os.environ.get("SWINGLENS_V7_DIR",str(Path.home()/"Lense")))
IST=timezone(timedelta(hours=5,minutes=30))
def stamp(): return datetime.now(timezone.utc).isoformat()
def number(x):
    try:
        n=float(x)
        return n if math.isfinite(n) else None
    except (ValueError,TypeError): return None

def indicators(d):
    d=d.copy()
    d["ema20"]=d.close.ewm(span=20,adjust=False,min_periods=20).mean()
    d["ema50"]=d.close.ewm(span=50,adjust=False,min_periods=50).mean()
    d["high20"]=d.high.shift().rolling(20).max()
    d["relvol"]=d.volume/d.volume.shift().rolling(20).mean().replace(0,float("nan"))
    d["breakout"]=(d.close>d.high20)&(d.relvol>=1.5)&(d.close>d.ema20)&(d.ema20>d.ema50)
    return d

def main():
    import sys
    sys.path.insert(0,str(ROOT))
    from swinglens_fyers_data import SERVICE
    prefs=json.loads((ROOT/"swinglens_preferences.json").read_text())
    client=prefs["client"]
    symbols=sorted(set(s.strip() for s in (ROOT/"nse_symbols.txt").read_text().splitlines() if s.strip().startswith("NSE:")))
    if not symbols: raise RuntimeError("Empty V7 symbol universe")
    url=os.environ.get("SWINGLENS_SUPABASE_URL") or input("Supabase project URL: ").strip()
    if not url.startswith("https://") or not url.endswith(".supabase.co"): raise ValueError("Use the HTTPS Supabase project URL")
    secret=os.environ.get("SWINGLENS_SUPABASE_SECRET") or getpass("Supabase secret key (local only): ").strip()
    if not secret.startswith("sb_secret_"): raise ValueError("Expected new Supabase secret key")
    http=requests.Session()
    http.headers.update({"apikey":secret,"Content-Type":"application/json","Prefer":"resolution=merge-duplicates,return=minimal"})
    def write(table,rows):
        if rows:
            res=http.post(url+"/rest/v1/"+table,json=rows,timeout=20)
            if not res.ok: raise RuntimeError("Database "+table+" HTTP "+str(res.status_code))
    def heartbeat(connected,running,done=0,**extra):
        write("scanner_status",[dict(engine_id="local-engine",engine_version="8.2.0",fyers_connected=connected,scanner_running=running,total_symbols=len(symbols),scanned_symbols=done,live_subscriptions=0,last_heartbeat=stamp(),**extra)])
    for i in range(0,len(symbols),250):
        write("stocks",[dict(symbol=s,exchange="NSE",is_active=True) for s in symbols[i:i+250]])
    print("Universe synchronized:",len(symbols))
    try:
        while True:
            try:
                token=keyring.get_password(SERVICE,client)
                if not token: raise RuntimeError("Authenticate using V7 first")
                api=fyersModel.FyersModel(client_id=client,token=token,is_async=False,log_path="")
                probe=api.quotes({"symbols":"NSE:RELIANCE-EQ"})
                if probe.get("s")!="ok" or not any(q.get("s")=="ok" for q in probe.get("d",[])): raise RuntimeError("FYERS quote verification failed")
                heartbeat(True,False,error_message=None)
                now=datetime.now(IST)
                if now.weekday()>=5 or not (9,15)<=(now.hour,now.minute)<(15,30):
                    print("Outside weekday market window; heartbeat only")
                    time.sleep(60); continue
                done=0
                for i in range(0,len(symbols),50):
                    time.sleep(3)
                    batch=symbols[i:i+50]
                    response=api.quotes({"symbols":",".join(batch)})
                    if response.get("s")!="ok": raise RuntimeError("FYERS batch failed")
                    rows=[]
                    for q in response.get("d",[]):
                        v=q.get("v",{}); s=q.get("n")
                        if q.get("s")!="ok" or s not in batch or number(v.get("lp")) is None: continue
                        vol=number(v.get("volume"))
                        rows.append(dict(symbol=s,ltp=number(v.get("lp")),open_price=number(v.get("open_price")),high_price=number(v.get("high_price")),low_price=number(v.get("low_price")),previous_close=number(v.get("prev_close_price")),change_pct=number(v.get("chp")),volume=int(vol) if vol is not None else None,updated_at=stamp()))
                    write("market_quotes",rows); done+=len(rows)
                    heartbeat(True,True,done,error_message=None)
                heartbeat(True,False,done,last_scan_at=stamp(),error_message=None)
                print("Quotes synchronized:",done)
                # Keep heartbeat fresh during cooldown. No streaming subscriptions.
                for _ in range(6):
                    time.sleep(60); heartbeat(True,False,done)
            except Exception as e:
                print("Engine error:",type(e).__name__)
                try: heartbeat(False,False,error_message=type(e).__name__)
                except Exception: pass
                time.sleep(60)
    except KeyboardInterrupt:
        try: heartbeat(False,False,error_message="Stopped locally")
        except Exception: pass

if __name__=="__main__": main()
