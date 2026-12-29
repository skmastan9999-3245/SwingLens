"""Private FYERS universe discovery; snapshots are never passed to the candle engine."""
import asyncio, collections, json, math, os, re, time, urllib.request
from datetime import datetime
from pathlib import Path
from strategies import IST, SYMBOL, eps_for
from feeds import DATA, symbols

MASTER = "https://public.fyers.in/sym_details/NSE_CM_sym_master.json"
QUOTE_LIMIT, SCREEN_LIMIT, MAX_UNIVERSE, LIVE_STANDARD = 4000, 40, 5000, 100
BATCH, PERIOD, SPACING = 50, 600, 2.1

def normal_session(now=None):
    now = now or datetime.now(IST)
    return now.weekday() < 5 and 555 <= now.hour*60+now.minute < 930

def bare(ticker):
    if not isinstance(ticker,str) or not ticker.startswith("NSE:") or not ticker.endswith("-EQ"): return None
    s=ticker[4:-3]
    return s if SYMBOL.fullmatch(s) else None

def master_symbols(raw):
    if not isinstance(raw,dict): raise ValueError("Unexpected master format")
    names=[]
    for ticker, row in raw.items():
        s=bare(ticker)
        if s and isinstance(row,dict) and str(row.get("tradeStatus"))=="1":
            names.append(s)
    if not names: raise ValueError("No active NSE EQ symbols found")
    return sorted(set(names))

def load_master():
    with urllib.request.urlopen(MASTER,timeout=30) as r:
        return master_symbols(json.load(r))

def batches(names):
    return [names[i:i+BATCH] for i in range(0,len(names),BATCH)]

class Budget:
    """Count attempted calls before sending; survive application restart. No retries on 429."""
    def __init__(self,path,day=None):
        self.path=Path(path)
        self.day=day or datetime.now(IST).date().isoformat()
        self.state=dict(day=self.day,quotes=0,screeners=0,paused=False)
        if self.path.exists():
            state=json.loads(self.path.read_text())
            if state.get("day")==self.day:
                if not all(isinstance(state.get(x),int) and state[x]>=0 for x in ("quotes","screeners")): raise ValueError("Invalid quota ledger")
                self.state=state
    def save(self):
        temp=self.path.with_suffix(".tmp")
        temp.write_text(json.dumps(self.state))
        temp.replace(self.path)
    def reserve(self,kind):
        if self.state.get("paused"):return False
        limit={"quotes":QUOTE_LIMIT,"screeners":SCREEN_LIMIT}[kind]
        if self.state[kind]>=limit:return False
        self.state[kind]+=1
        self.save()
        return True
    def pause(self):
        self.state["paused"]=True
        self.save()

def quote_rows(response, requested, now):
    if not isinstance(response,dict) or response.get("s")!="ok":return {}
    out={}
    for item in response.get("d",[]):
        try:
            name=bare(item["n"]);v=item["v"]
            if name not in requested or item["s"]!="ok":continue
            price,hi,lo,prev,vol=(float(v[k]) for k in ("lp","high_price","low_price","prev_close_price","volume"))
            if not all(map(math.isfinite,(price,hi,lo,prev,vol))) or min(price,hi,lo,prev)<=0 or vol<=0 or hi<lo:continue
            # tt is not documented as an exchange last-trade timestamp. Do not label a REST snapshot live.
            out[name]=dict(s=name,price=price,high=hi,low=lo,prev=prev,volume=vol,
                change=round(100*(price/prev-1),2),asof=int(now),source="FYERS quote snapshot")
        except (KeyError,TypeError,ValueError,OverflowError):continue
    return out

def rank_quotes(rows, reports, screener, now, threshold=15):
    """Heuristic discovery only; not a trade signal or a validated strategy."""
    ranked=[]
    for s,r in rows.items():
        if now-r["asof"]>900:continue
        p=r["price"];near=max(0,100*(r["high"]/p-1));bounce=max(0,100*(p/r["low"]-1))
        eps=eps_for(reports,s,now);reasons=[];score=0.0
        if eps is not None and eps>=threshold:score+=35+min(eps,100)/10;reasons.append("EPS candidate")
        if s in screener:score+=20;reasons.append("FYERS screener")
        if near<=2:score+=12-4*near;reasons.append("Near session high")
        if bounce>=3:score+=min(12,bounce);reasons.append("Session recovery")
        if r["change"]>0:score+=min(10,r["change"])
        score+=min(12,math.log10(max(1,p*r["volume"])))
        ranked.append({**r,"score":round(score,2),"eps":eps,"reason":", ".join(reasons) or "Market activity"})
    return sorted(ranked,key=lambda r:(-r["score"],r["s"]))

def select(ranked, previous, pins, joined, now, limit=100, min_hold=6600, rotate=10):
    """Pin manual symbols, allow warmup, and limit churn; never exceed capacity."""
    pins=list(dict.fromkeys(pins))[:limit]
    prev=list(dict.fromkeys(previous))[:limit]
    ranks=[r["s"] for r in ranked]
    candidates=[s for s in ranks if s not in pins]
    target=list(pins)
    # Retain warming candidates; they need 21 complete five-minute bars.
    retained=[s for s in prev if s not in pins and now-joined.get(s,now)<min_hold]
    for s in retained:
        if len(target)<limit:target.append(s)
    # Keep most prior members; rotate up to 10 per complete sweep after warmup.
    eligible=[s for s in prev if s not in target]
    eligible.sort(key=lambda s:ranks.index(s) if s in ranks else len(ranks))
    old_to_keep=max(0,min(len(eligible),limit-len(target)-rotate))
    target+=eligible[:old_to_keep]
    for s in candidates+eligible:
        if s not in target and len(target)<limit:target.append(s)
    return target

def screener_spec(response):
    """Choose a real breakout-with-volume screener from the documented config, never guess its ID."""
    data=response.get("data",{}) if response.get("s")=="ok" else {}
    universe=next((u["id"] for u in data.get("universes",[]) if u.get("name","").lower()=="all stocks"),None)
    if not universe:return None
    for category in ("Breakout with Volume","Fresh Breakouts","Near Breakouts"):
        for c in data.get("screeners_standard",[]):
            if c.get("category")!=category or "universe" not in c.get("supported_params",[]):continue
            name=(c.get("name","")+" "+c.get("conditions","")).lower()
            if "low" in name or "bearish" in name or "sell" in name:continue
            p={"screener_id":c["id"],"universe":universe}
            if "timeframe" in c.get("supported_params",[]) and "t0" in c.get("allowed_timeframes",[]):p["timeframe"]="t0"
            return p
    return None

def screener_symbols(response,now):
    if response.get("s")!="ok":return set()
    d=response.get("data",{})
    try:
        if not 0<=now-int(d["last_update_time"])<=900:return set()
        i=next(i for i,h in enumerate(d["header"]) if h["unique_key"]=="symbolticker")
        return {s for r in d["body"] if (s:=bare(r[i]))}
    except (KeyError,IndexError,TypeError,ValueError,StopIteration):return set()

class Universe:
    def __init__(self,cfg,prime=False):
        self.cfg=cfg;self.prime=prime;self.pins=symbols(cfg)
        self.names=[];self.selected=[];self.joined={};self.rows={};self.ranked=[]
        self.status="Waiting for instrument master";self.screener_status="Not started";self.last_scan=0;self.last_change=0
        self.budget=None;self.day=None;self.screen_set=set();self.spec=None;self.screen_at=0
        self.master_total=0
    def info(self):
        return dict(enabled=True,plan="Prime" if self.prime else "Standard",status=self.status,
          universe=len(self.names),master_total=self.master_total,observed=len(self.rows),selected=list(self.selected),
          last_scan=self.last_scan,quote_requests=self.budget.state["quotes"] if self.budget else 0,
          screener_requests=self.budget.state["screeners"] if self.budget else 0,
          screener_status=self.screener_status,paused=bool(self.budget and self.budget.state.get("paused")))
    def refresh_selection(self,new,now):
        self.joined={s:self.joined.get(s,now) for s in new}
        if set(new)!=set(self.selected):
            self.selected=list(new);self.last_change=now
    async def master(self):
        allnames=await asyncio.to_thread(load_master);self.master_total=len(allnames)
        self.pins=[s for s in self.pins if s in allnames]
        self.names=list(dict.fromkeys(self.pins+allnames))[:MAX_UNIVERSE]
        self.refresh_selection(self.names if self.prime else self.pins[:LIVE_STANDARD],time.time())
        self.status="Prime live universe selected" if self.prime else "Waiting for broad snapshot scan"
    async def call(self,kind,fn,*args,**kwargs):
        await asyncio.sleep(SPACING)
        if not self.budget.reserve(kind):return None
        try:r=await asyncio.to_thread(fn,*args,**kwargs)
        except Exception as e:
            self.status="REST request failed; waiting for next sweep"
            return None
        if not isinstance(r,dict):return None
        if str(r.get("code")) in ("429","-429","401","-16","403"):
            self.budget.pause();self.status="REST paused: rate limit or authentication; check broker access"
            return None
        return r
    async def run(self,report_getter):
        while not self.names:
            try:await self.master()
            except Exception:
                self.status="Instrument master unavailable; retry in 60s";await asyncio.sleep(60)
        if self.prime:
            self.screener_status="Not needed in full-live mode"
            return
        from fyers_apiv3 import fyersModel
        app,token=os.environ["FYERS_ACCESS_TOKEN"].split(":",1)
        api=fyersModel.FyersModel(client_id=app,token=token,is_async=False,log_path=str(DATA))
        while True:
            now=time.time();dt=datetime.fromtimestamp(now,IST);day=dt.date().isoformat()
            if day!=self.day:
                self.budget=Budget(DATA/"smart-quota.json",day);self.day=day;self.rows={};self.ranked=[];self.spec=None;self.screen_set=set();self.screen_at=0
            if not normal_session(dt):
                self.status="Outside normal NSE session; snapshots paused";await asyncio.sleep(15);continue
            if self.budget.state.get("paused") or self.budget.state["quotes"]>=QUOTE_LIMIT:
                self.status="Daily REST budget paused/exhausted; live shortlist retained";await asyncio.sleep(60);continue
            started=time.monotonic()
            self.status="Scanning broad market quotes"
            if callable(getattr(api,"screeners_config",None)) and callable(getattr(api,"screeners_standard",None)):
                if self.spec is None and self.budget.state["screeners"]<2:
                    conf=await self.call("screeners",api.screeners_config)
                    self.spec=screener_spec(conf or {})
                if self.spec and time.time()-self.screen_at>=PERIOD:
                    result=await self.call("screeners",api.screeners_standard,data=self.spec)
                    self.screen_at=time.time();self.screen_set=screener_symbols(result or {},self.screen_at)
                    self.screener_status="Updated breakout shortlist" if result and result.get("s")=="ok" else "Screener unavailable; quote ranking continues"
                elif not self.spec:self.screener_status="No compatible screener; quote ranking continues"
            else:self.screener_status="SDK lacks screeners; quote ranking continues"
            fresh={}
            for batch in batches(self.names):
                if not normal_session() or self.budget.state.get("paused") or self.budget.state["quotes"]>=QUOTE_LIMIT:break
                resp=await self.call("quotes",api.quotes,data={"symbols":",".join("NSE:"+s+"-EQ" for s in batch)})
                if resp:fresh.update(quote_rows(resp,set(batch),time.time()))
            now=time.time()
            self.rows={s:r for s,r in self.rows.items() if now-r["asof"]<=900};self.rows.update(fresh)
            self.ranked=rank_quotes(self.rows,report_getter(),self.screen_set if now-self.screen_at<=900 else set(),now,float(self.cfg.get("eps_threshold",15)))
            if fresh:
                new=select(self.ranked,self.selected,self.pins,self.joined,now)
                self.refresh_selection(new,now);self.last_scan=int(now)
                self.status=f"Snapshot sweep: {len(fresh)}/{len(self.names)} symbols returned; live shortlist {len(self.selected)}/100"
            else:self.status="No valid fresh quote responses; live shortlist retained"
            await asyncio.sleep(max(10,PERIOD-(time.monotonic()-started)))
