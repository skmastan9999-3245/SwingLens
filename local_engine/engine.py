"""SwingLens polling bridge. The managed launcher supplies isolated cache and vault settings."""
import os, json, time, sqlite3, math
from contextlib import closing
from pathlib import Path
from datetime import datetime, timezone, timedelta
from getpass import getpass
import pandas as pd

ROOT=Path(os.environ.get("SWINGLENS_V7_DIR",str(Path.home()/"Lense")))
CACHE=ROOT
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

class Throttled(RuntimeError):
    pass


class AuthRequired(RuntimeError):
    pass


def init_cache():
    with closing(sqlite3.connect(CACHE / "fyers_history.sqlite3", timeout=20)) as db, db:
        db.execute("""CREATE TABLE IF NOT EXISTS candles(
            symbol TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume INTEGER,
            PRIMARY KEY(symbol,date))""")
        db.execute("SELECT symbol,date,open,high,low,close,volume FROM candles LIMIT 0")
        db.execute("CREATE UNIQUE INDEX IF NOT EXISTS sl_symbol_date ON candles(symbol,date)")


class MarketData:
    """FYERS v3 market-data-only transport. Keep credentials on the original host."""
    def __init__(self, client, token):
        import requests
        self.http = requests.Session()
        self.http.trust_env = False
        auth = token if token.startswith(client + ":") else client + ":" + token
        self.http.headers["Authorization"] = auth

    def _request(self, endpoint, params):
        r = self.http.get("https://api-t1.fyers.in/data/" + endpoint, params=params,
                          timeout=(5,20), allow_redirects=False)
        if r.status_code in (401,403,429):
            return {"s":"error","code":r.status_code}
        if r.status_code != 200:
            raise OSError("FYERS data unavailable")
        return r.json()

    def history(self, params):
        return self._request("history", params)

    def quotes(self, params):
        return self._request("quotes", params)


class RateLimitedAPI:
    """Conservative local budget, shared across engine restarts; not broker quota discovery."""
    def __init__(self, api):
        self.api=api
    def call(self, method, payload):
        with closing(sqlite3.connect(CACHE/"v82_budget.sqlite3",timeout=30)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS requests(ts REAL)")
            db.execute("CREATE TABLE IF NOT EXISTS cooldown(id INTEGER PRIMARY KEY, until REAL)")
            db.execute("BEGIN IMMEDIATE")
            now=time.time()
            db.execute("DELETE FROM requests WHERE ts<?",(now-86400,))
            count,last=db.execute("SELECT COUNT(*),MAX(ts) FROM requests").fetchone()
            until=db.execute("SELECT until FROM cooldown WHERE id=1").fetchone()
            if count>=4000 or (until and until[0]>now): raise Throttled()
            if method == "history" and count >= 3600:
                raise Throttled()  # retain room for broker checks and scans
            if last is not None:
                if last > now + 5:
                    raise Throttled()
                time.sleep(max(0,1.6-(now-last)))
            db.execute("INSERT INTO requests VALUES(?)",(time.time(),))
            db.commit()
        response=getattr(self.api,method)(payload)
        if isinstance(response,dict):
            code=str(response.get("code",""))
            message=str(response.get("message","")).lower()
            if code in ("429","-429") or "rate limit" in message or "too many requests" in message:
                with closing(sqlite3.connect(CACHE/"v82_budget.sqlite3")) as db, db:
                    db.execute("INSERT OR REPLACE INTO cooldown VALUES(1,?)",(time.time()+300,))
                raise Throttled()
            if code in ("401","403","-8","-15","-16","-17") or "invalid token" in message:
                raise AuthRequired()
        return response
    def quotes(self,payload): return self.call("quotes",payload)
    def history(self,payload): return self.call("history",payload)

def last_close(now):
    day = now.date()
    if now.hour < 16:
        day -= timedelta(days=1)
    while day.weekday() > 4:
        day -= timedelta(days=1)
    return day


def sync_history(api, symbols, limit=20):
    """Cover a rolling five-year target, one <=365-day window per symbol per turn."""
    end = last_close(datetime.now(IST))
    target = end - timedelta(days=1824)
    failed = 0
    with closing(sqlite3.connect(CACHE / "fyers_history.sqlite3", timeout=20)) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS sl_span(symbol TEXT PRIMARY KEY, first TEXT, last TEXT)")
        db.execute("CREATE TABLE IF NOT EXISTS sl_retry(symbol TEXT PRIMARY KEY, retry_at REAL, attempts INTEGER)")
        spans = {s:(datetime.fromisoformat(a).date(),datetime.fromisoformat(b).date())
                 for s,a,b in db.execute("SELECT * FROM sl_span")}
        retry = {s:(t,n) for s,t,n in db.execute("SELECT * FROM sl_retry")}
        pending = []
        for symbol in symbols:
            if retry.get(symbol,(0,))[0] > time.time():
                continue
            if symbol not in spans:
                # Keep imported V7 bars. The first refresh also repairs holes in the last year.
                pending.append((0,0,symbol,end-timedelta(days=364),end))
                continue
            first,last = spans[symbol]
            if last < end:
                start = max(target,last-timedelta(days=3))
                pending.append((1,last.toordinal(),symbol,start,min(start+timedelta(days=364),end)))
            elif first > target:
                pending.append((2,-first.toordinal(),symbol,max(target,first-timedelta(days=365)),first-timedelta(days=1)))
        pending.sort()
        for priority,_,symbol,start,until in pending[:limit]:
            rows = {}
            try:
                result = api.history(dict(symbol=symbol, resolution="D", date_format="1",
                                          range_from=start.isoformat(), range_to=until.isoformat(), cont_flag="0"))
                if priority == 2 and isinstance(result,dict) and result.get("s") == "no_data":
                    # FYERS explicitly has no bars for this older interval, e.g. before listing.
                    db.execute("UPDATE sl_span SET first=? WHERE symbol=?", (start.isoformat(),symbol))
                    db.execute("DELETE FROM sl_retry WHERE symbol=?", (symbol,))
                    db.commit()
                    continue
                if not isinstance(result,dict) or result.get("s") != "ok":
                    raise ValueError("History unavailable")
                for candle in result["candles"]:
                    ts,o,h,low,c,v = map(float, candle)
                    day = datetime.fromtimestamp(ts, IST).date()
                    if (not start <= day <= until or not all(map(math.isfinite, (o,h,low,c,v)))
                            or not 0 < low <= min(o,c) <= max(o,c) <= h or not 0 <= v < 2**63):
                        raise ValueError("Invalid daily candle")
                    rows[day] = (symbol, day.isoformat(), o,h,low,c,int(v))
                if not rows:
                    raise ValueError("History empty")
            except (AuthRequired, Throttled, sqlite3.Error):
                raise
            except Exception:
                failed += 1
                tries = min(8, retry.get(symbol,(0,0))[1] + 1)
                db.execute("INSERT OR REPLACE INTO sl_retry VALUES(?,?,?)",
                           (symbol,time.time()+min(21600,300*2**(tries-1)),tries))
                db.commit()
                continue
            db.executemany("""INSERT INTO candles(symbol,date,open,high,low,close,volume)
                VALUES(?,?,?,?,?,?,?) ON CONFLICT(symbol,date) DO UPDATE SET open=excluded.open,
                high=excluded.high,low=excluded.low,close=excluded.close,volume=excluded.volume""", rows.values())
            db.execute("DELETE FROM sl_retry WHERE symbol=?", (symbol,))
            db.execute("""INSERT INTO sl_span VALUES(?,?,?) ON CONFLICT(symbol) DO UPDATE SET
                          first=min(first,excluded.first), last=max(last,excluded.last)""",
                       (symbol,start.isoformat(),until.isoformat()))
            db.commit()
    return failed


def main(managed=None):
    import requests
    prefs_path = ROOT / "swinglens_preferences.json"
    prefs = json.loads(prefs_path.read_text(encoding="utf-8-sig")) if prefs_path.exists() else {}
    symbols = sorted({s.strip() for s in (ROOT/"nse_symbols.txt").read_text(encoding="utf-8-sig").splitlines()
                      if s.strip().startswith("NSE:")})
    if not symbols:
        raise RuntimeError("Empty V7 symbol universe")
    if managed:
        keyring, url, service_name, ready, report, version = managed
        SERVICE = service_name(ROOT / "swinglens_fyers_data.py")
        client = prefs["client"]
        secret = keyring.get_password("SwingLens Cloud", url)
    else:
        import re
        import sys
        import keyring
        sys.path.insert(0,str(ROOT))
        from swinglens_fyers_data import SERVICE
        report, version = print, "8.2.1"
        client = prefs.get("client") or input("FYERS App ID: ").strip()
        url = os.environ.get("SWINGLENS_SUPABASE_URL") or input("Supabase project URL: ").strip()
        if not re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", url):
            raise ValueError("Invalid project URL")
        secret = (os.environ.get("SWINGLENS_SUPABASE_SECRET") or keyring.get_password("SwingLens Cloud",url)
                  or getpass("Supabase secret key (local only): ").strip())
    if not secret or not secret.startswith("sb_secret_"):
        raise ValueError("Missing saved cloud credential")
    if not managed:
        keyring.set_password("SwingLens Cloud",url,secret)
    http=requests.Session()
    http.trust_env = False
    http.headers.update({"apikey":secret,"Content-Type":"application/json","Prefer":"resolution=merge-duplicates,return=minimal"})
    def write(table,rows):
        if rows:
            res=http.post(url+"/rest/v1/"+table,json=rows,timeout=20,allow_redirects=False)
            if not 200 <= res.status_code < 300: raise RuntimeError("Database "+table+" HTTP "+str(res.status_code))
    def publish_signals(rows):
        today=datetime.now(IST).date().isoformat()
        with closing(sqlite3.connect((CACHE/"fyers_history.sqlite3").as_uri()+"?mode=ro",uri=True)) as db, db:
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
                res=http.get(url+"/rest/v1/breakout_signals",params=params,timeout=20,allow_redirects=False)
                res.raise_for_status()
                if not res.json(): write("breakout_signals",[dict(symbol=q["symbol"],signal_type="INTRADAY_BREAKOUT",timeframe="D",price=q["ltp"],breakout_level=float(last.high20),volume_ratio=float(last.relvol),status="NEW")])
    def heartbeat(connected,running,done=0,**extra):
        write("scanner_status",[dict(engine_id="local-engine",engine_version=version,fyers_connected=connected,scanner_running=running,total_symbols=len(symbols),scanned_symbols=done,live_subscriptions=0,last_heartbeat=stamp(),**extra)])
    def history(api, done=0):
        try:
            failed = sync_history(api,symbols,limit=10)
            issue = f"History retry scheduled for {failed} symbols" if failed else None
        except AuthRequired:
            raise
        except Throttled:
            issue = "History paused for request budget"
        except Exception as exc:
            issue = "History paused (" + type(exc).__name__ + ")"
        if issue:
            report(issue)
        heartbeat(True,False,done,error_message=issue)

    if managed:
        ready()
    synced = False
    last_probe = 0
    try:
        while True:
            try:
                if managed and (CACHE.parent / "pause").exists():
                    heartbeat(False, False, error_message="Scanner paused on PC")
                    last_probe = 0
                    time.sleep(10)
                    continue
                if not synced:
                    for i in range(0,len(symbols),250):
                        write("stocks",[dict(symbol=s,exchange="NSE",is_active=True) for s in symbols[i:i+250]])
                    report(f"Universe synchronized · {len(symbols)} symbols")
                    synced = True
                token=keyring.get_password(SERVICE,client)
                if not token: raise AuthRequired()
                api=RateLimitedAPI(MarketData(client, token))
                if time.monotonic() - last_probe > 90 or not last_probe:
                    last_probe = 0
                    probe=api.quotes({"symbols":"NSE:RELIANCE-EQ"})
                    if probe.get("s")!="ok" or not any(q.get("s")=="ok" for q in probe.get("d",[])): raise RuntimeError("FYERS quote verification failed")
                    last_probe = time.monotonic()
                heartbeat(True,False,error_message=None)
                now=datetime.now(IST)
                if now.weekday()>=5 or not (9,15)<=(now.hour,now.minute)<(15,30):
                    print("Outside weekday market window; bounded history synchronization")
                    history(api)
                    time.sleep(30); continue
                done=0
                for i in range(0,len(symbols),50):
                    if managed and (CACHE.parent / "pause").exists():
                        break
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
                if managed and (CACHE.parent / "pause").exists():
                    continue
                heartbeat(True,False,done,last_scan_at=stamp(),error_message=None)
                history(api, done)
                print("Quotes synchronized:",done)
                # Keep heartbeat fresh during cooldown. No streaming subscriptions.
                for _ in range(6):
                    if managed and (CACHE.parent / "pause").exists():
                        break
                    time.sleep(60)
                    probe=api.quotes({"symbols":"NSE:RELIANCE-EQ"})
                    if probe.get("s")!="ok" or not any(q.get("s")=="ok" for q in probe.get("d",[])): raise RuntimeError("FYERS verification failed")
                    heartbeat(True,False,done)
            except Throttled:
                last_probe = 0
                report("FYERS calls paused for rate limit or local budget")
                try: heartbeat(False,False,error_message="Request budget paused. Retrying automatically.")
                except Exception: pass
                time.sleep(60)
            except Exception as e:
                last_probe = 0
                report("Renew FYERS authorization in V7" if isinstance(e, AuthRequired) else "Engine error · "+type(e).__name__)
                try: heartbeat(False,False,error_message=type(e).__name__)
                except Exception: pass
                time.sleep(60)
    except KeyboardInterrupt:
        try: heartbeat(False,False,error_message="Stopped locally")
        except Exception: pass

if __name__=="__main__": main()
