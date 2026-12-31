"""Private five-year daily cache, separate from the active scan and stream."""
import asyncio, sqlite3, time
from datetime import date,datetime,timedelta
from contextlib import closing
from pathlib import Path
from market_common import IST
from nse_daily import cutoff,press_prices
from nse_caps import press

def window(end):
    try:return end.replace(year=end.year-5)+timedelta(days=1)
    except ValueError:return date(end.year-5,3,1)

class Archive:
    def __init__(self,root):
        self.path=root/'nse-five-year.sqlite3'
        self.status='5Y pending'

    def prepare(self):
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript('''
            PRAGMA journal_mode=WAL;
            CREATE TABLE IF NOT EXISTS sessions(day TEXT PRIMARY KEY, bars INTEGER, checked INTEGER);
            CREATE TABLE IF NOT EXISTS candles(symbol TEXT,day TEXT,open REAL,high REAL,low REAL,close REAL,volume INTEGER,previous REAL,PRIMARY KEY(symbol,day)) WITHOUT ROWID;
            ''')
            return {d:n for d,n,t in db.execute('SELECT * FROM sessions') if n or time.time()-t<86400}

    def store(self,day,rows):
        with closing(sqlite3.connect(self.path)) as db,db:
            if db.execute('SELECT 1 FROM sessions WHERE day=? AND bars>0',(day,)).fetchone():return
            db.executemany('INSERT INTO candles VALUES(?,?,?,?,?,?,?,?)',((s,*r) for s,r in rows.items()))
            db.execute('INSERT OR REPLACE INTO sessions VALUES(?,?,?)',(day,len(rows),int(time.time())))

    def older(self,s,anchor,floor):
        if not self.path.exists():return []
        with closing(sqlite3.connect(self.path,timeout=.5)) as db:
            bars=db.execute('SELECT day,open,high,low,close,volume,previous FROM candles WHERE symbol=? AND day BETWEEN ? AND ? ORDER BY day DESC',(s,str(floor),anchor[0])).fetchall()
        if not bars or list(bars[0][:6])!=anchor[:6]:return []
        # Stop where a price adjustment, missing trade or identifier change
        # would otherwise join two incompatible series on the chart.
        result=[]
        for newer,older in zip(bars,bars[1:]):
            if abs(older[4]-newer[6])>.011 or abs(newer[4]/older[4]-1)>.35:break
            result.append(list(older[:6]))
        return result[::-1]

    async def run(self,lens):
        calendar=set(Path(__file__).with_name('nse_sessions.txt').read_text().splitlines())
        while True:
            try:
                end=date.fromisoformat(cutoff(datetime.now(IST)))
                first=window(end)
                known=await asyncio.to_thread(self.prepare)
                count=sum(1 for d,n in known.items() if n and str(first)<=d<=str(end))
                failures=0
                for i in range((end-first).days+1):
                    d=end-timedelta(days=i)
                    if str(d) in known:continue
                    if '2022-01-01'<=str(d)<='2026-12-31' and str(d) not in calendar:continue
                    if not lens.ready:
                        await asyncio.sleep(10)
                        break
                    self.status=f'5Y NSE · {count} sessions · {d:%d-%m-%Y}'
                    raw=await asyncio.to_thread(press,d)
                    try:rows=await asyncio.to_thread(press_prices,raw,str(d)) if raw else {}
                    except (ValueError,KeyError,TypeError):
                        failures+=1
                        await asyncio.sleep(1)
                        continue
                    if rows or (i>7 and str(d) not in calendar):
                        await asyncio.to_thread(self.store,str(d),rows)
                    elif d.weekday()<5 or str(d) in calendar:failures+=1
                    count+=bool(rows)
                    await asyncio.sleep(1)
                else:
                    self.status=f'5Y NSE · {count} sessions'+(' · checking gaps' if failures else '')
                    await asyncio.sleep(900)
            except Exception:
                self.status='5Y NSE · retry in 5 min'
                await asyncio.sleep(300)
