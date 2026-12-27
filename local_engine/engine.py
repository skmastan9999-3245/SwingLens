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

class RateLimitedAPI:
    """Conservative local budget, shared across engine restarts; not broker quota discovery."""
    def __init__(self, api):
        self.api=api
    def call(self, method, payload):
        with sqlite3.connect(ROOT/"v82_budget.sqlite3",timeout=30) as db:
            db.execute("CREATE TABLE IF NOT EXISTS requests(ts REAL)")
            db.execute("BEGIN IMMEDIATE")
            now=time.time()
            db.execute("DELETE FROM requests WHERE ts<?",(now-86400,))
            count,last=db.execute("SELECT COUNT(*),MAX(ts) FROM requests").fetchone()
            if count>=4000: raise RuntimeError("Local daily request budget exhausted")
            if last is not None: time.sleep(max(0,3-(now-last)))
            db.execute("INSERT INTO requests VALUES(?)",(time.time(),))
            db.commit()
        return getattr(self.api,method)(payload)
    def quotes(self,payload): return self.call("quotes",payload)
    def history(self,payload): return self.call("history",payload)

def history_start(end,count,last):
    if count>=250 and last:
        return min(end,max(end-timedelta(days=400),datetime.fromisoformat(last).date()-timedelta(days=7)))
    return end-timedelta(days=400)

def sync_history(api,symbols,limit=20):
    """Refresh a bounded batch; persist completed requests across restarts."""
    today=datetime.now(IST).date()
    end=today-timedelta(days=1)
    start=end-timedelta(days=400)
    path=ROOT/"fyers_history.sqlite3"
    with sqlite3.connect(path,timeout=20) as db:
        db.execute("CREATE TABLE IF NOT EXISTS v82_history_sync(symbol TEXT PRIMARY KEY, checked TEXT NOT NULL)")
        checked=dict(db.execute("SELECT symbol,checked FROM v82_history_sync"))
        pending=sorted((s for s in symbols if checked.get(s)!=today.isoformat()),key=lambda s: (checked.get(s,""),s))
        for symbol in pending[:limit]:
            count,last=db.execute("SELECT COUNT(*),MAX(date) FROM candles WHERE symbol=?",(symbol,)).fetchone()
            start=history_start(end,count,last)
            response=api.history({"symbol":symbol,"resolution":"D","date_format":"1","range_from":start.isoformat(),"range_to":end.isoformat(),"cont_flag":"1"})
            if response.get("s")!="ok":
                print("History request unsuccessful:",symbol)
                db.execute("INSERT OR REPLACE INTO v82_history_sync VALUES(?,?)",(symbol,today.isoformat()))
                db.commit()
                break
            rows=[]
            for candle in response.get("candles",[]):
                if len(candle)!=6: continue
                ts,o,h,l,c,v=candle
                day=datetime.fromtimestamp(ts,IST).date()
                if day>=today or any(number(x) is None for x in (o,h,l,c,v)): continue
                if min(o,h,l,c)<=0 or v<0 or h<max(o,c,l) or l>min(o,c,h): continue
                rows.append((symbol,day.isoformat(),o,h,l,c,v))
            if rows:
                db.executemany("INSERT OR REPLACE INTO candles(symbol,date,open,high,low,close,volume) VALUES(?,?,?,?,?,?,?)",rows)
            db.execute("INSERT OR REPLACE INTO v82_history_sync VALUES(?,?)",(symbol,today.isoformat()))
            db.commit()
        print("History checked today:",db.execute("SELECT COUNT(*) FROM v82_history_sync WHERE checked=?",(today.isoformat(),)).fetchone()[0],"/",len(symbols))

def main():
    import sys
    sys.path.insert(0,str(ROOT))
    from swinglens_fyers_data import SERVICE
    prefs=json.loads((ROOT/"swinglens_preferences.json").read_text()) if (ROOT/"swinglens_preferences.json").exists() else {}
    client=prefs.get("client") or input("FYERS App ID: ").strip()
    symbols=sorted(set(s.strip() for s in (ROOT/"nse_symbols.txt").read_text().splitlines() if s.strip().startswith("NSE:")))
    if not symbols: raise RuntimeError("Empty V7 symbol universe")
    url=os.environ.get("SWINGLENS_SUPABASE_URL") or input("Supabase project URL: ").strip()
    if not url.startswith("https://") or not url.endswith(".supabase.co"): raise ValueError("Use the HTTPS Supabase project URL")
    secret=os.environ.get("SWINGLENS_SUPABASE_SECRET") or keyring.get_password("SwingLens Cloud",url) or getpass("Supabase secret key (local only): ").strip()
    if not secret.startswith("sb_secret_"): raise ValueError("Expected new Supabase secret key")
    keyring.set_password("SwingLens Cloud",url,secret)
    http=requests.Session()
    http.headers.update({"apikey":secret,"Content-Type":"application/json","Prefer":"resolution=merge-duplicates,return=minimal"})
    def write(table,rows):
        if rows:
            res=http.post(url+"/rest/v1/"+table,json=rows,timeout=20)
            if not res.ok: raise RuntimeError("Database "+table+" HTTP "+str(res.status_code))
    def publish_signals(rows):
        today=datetime.now(IST).date().isoformat()
        with sqlite3.connect((ROOT/"fyers_history.sqlite3").as_uri()+"?mode=ro",uri=True) as db:
            for q in rows:
                if not q["volume"] or not q["previous_close"]: continue
                d=pd.read_sql_query("SELECT date,open,high,low,close,volume FROM candles WHERE symbol=? AND date<? ORDER BY date DESC LIMIT 120",db,params=(q["symbol"],today)).iloc[::-1]
                if len(d)<50: continue
                # Skip stale or potentially unadjusted corporate-action history.
                if (datetime.fromisoformat(today)-datetime.fromisoformat(d.date.iloc[-1])).days>7 or abs(d.close.iloc[-1]/q["previous_close"]-1)>.02: continue
                d=pd.concat([d,pd.DataFrame([dict(date=today,close=q["ltp"],high=q["high_price"],low=q["low_price"],open=q["open_price"],volume=q["volume"])])],ignore_index=True)
                last=indicators(d).iloc[-1]
                if not last.breakout: continue
                params={"symbol":"eq."+q["symbol"],"signal_type":"eq.INTRADAY_BREAKOUT","detected_at":"gte."+today+"T00:00:00+05:30","select":"id","limit":1}
                res=http.get(url+"/rest/v1/breakout_signals",params=params,timeout=20)
                res.raise_for_status()
                if not res.json(): write("breakout_signals",[dict(symbol=q["symbol"],signal_type="INTRADAY_BREAKOUT",timeframe="D",price=q["ltp"],breakout_level=float(last.high20),volume_ratio=float(last.relvol),status="NEW")])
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
                api=RateLimitedAPI(fyersModel.FyersModel(client_id=client,token=token,is_async=False,log_path=""))
                probe=api.quotes({"symbols":"NSE:RELIANCE-EQ"})
                if probe.get("s")!="ok" or not any(q.get("s")=="ok" for q in probe.get("d",[])): raise RuntimeError("FYERS quote verification failed")
                heartbeat(True,False,error_message=None)
                now=datetime.now(IST)
                if now.weekday()>=5 or not (9,15)<=(now.hour,now.minute)<(15,30):
                    print("Outside weekday market window; bounded history synchronization")
                    sync_history(api,symbols,limit=10)
                    heartbeat(True,False,error_message=None)
                    time.sleep(60); continue
                done=0
                for i in range(0,len(symbols),50):
                    batch=symbols[i:i+50]
                    response=api.quotes({"symbols":",".join(batch)})
                    if response.get("s")!="ok": raise RuntimeError("FYERS batch failed")
                    rows=[]
                    for q in response.get("d",[]):
                        v=q.get("v",{}); s=q.get("n")
                        if q.get("s")!="ok" or s not in batch or number(v.get("lp")) is None: continue
                        vol=number(v.get("volume",v.get("vol_traded_today")))
                        rows.append(dict(symbol=s,ltp=number(v.get("lp")),open_price=number(v.get("open_price")),high_price=number(v.get("high_price")),low_price=number(v.get("low_price")),previous_close=number(v.get("prev_close_price")),change_pct=number(v.get("chp")),volume=int(vol) if vol is not None else None,updated_at=stamp()))
                    write("market_quotes",rows); done+=len(rows)
                    publish_signals(rows)
                    heartbeat(True,True,done,error_message=None)
                heartbeat(True,False,done,last_scan_at=stamp(),error_message=None)
                sync_history(api,symbols,limit=10)
                heartbeat(True,False,done)
                print("Quotes synchronized:",done)
                # Keep heartbeat fresh during cooldown. No streaming subscriptions.
                for _ in range(6):
                    time.sleep(60)
                    probe=api.quotes({"symbols":"NSE:RELIANCE-EQ"})
                    if probe.get("s")!="ok" or not any(q.get("s")=="ok" for q in probe.get("d",[])): raise RuntimeError("FYERS verification failed")
                    heartbeat(True,False,done)
            except Exception as e:
                print("Engine error:",type(e).__name__)
                try: heartbeat(False,False,error_message=type(e).__name__)
                except Exception: pass
                time.sleep(60)
    except KeyboardInterrupt:
        try: heartbeat(False,False,error_message="Stopped locally")
        except Exception: pass

if __name__=="__main__": main()
