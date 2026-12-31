"""Public NSE cash-market final bhavcopies. Never use intraday prices as history."""
import asyncio, csv, io, json, math, os, tempfile, time, zipfile
from pathlib import Path
from collections import Counter
from datetime import date, datetime, timedelta
import requests
from market_common import IST, SYMBOL

BASE='https://nsearchives.nseindia.com/content/cm/'
LIMIT=8_000_000

def parse(raw, day):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        files=[f for f in z.infolist() if f.filename.lower().endswith('.csv')]
        if len(files)!=1 or files[0].file_size>LIMIT:
            raise ValueError('Unexpected archive')
        body=z.read(files[0]).decode('utf-8-sig')
    out={}
    from nse_caps import SERIES
    for row in csv.DictReader(io.StringIO(body)):
        if row['SctySrs'].strip() not in SERIES:continue
        name=row['TckrSymb'].strip()
        if not SYMBOL.fullmatch(name):continue
        stamp=row['TradDt'].strip()
        if stamp!=day:
            try:stamp=datetime.strptime(stamp,'%d-%b-%Y').date().isoformat()
            except ValueError:raise ValueError('Unexpected report date') from None
            if stamp!=day:raise ValueError('Wrong trading date')
        try:
            o,h,l,c,v,prev=[float(row[k]) for k in ('OpnPric','HghPric','LwPric','ClsPric','TtlTradgVol','PrvsClsgPric')]
        except (TypeError,ValueError):continue
        if not (0<l<=min(o,c)<=max(o,c)<=h<math.inf and 0<v<math.inf and 0<prev<math.inf):continue
        if name in out and out[name]!=[day,o,h,l,c,v,prev]:raise ValueError('Conflicting equity symbol')
        out[name]=[day,o,h,l,c,v,prev]
    if not out:raise ValueError('No EQ data')
    return out

def bhav(day):
    url=BASE+'BhavCopy_NSE_CM_0_0_0_'+day.replace('-','')+'_F_0000.csv.zip'
    with requests.get(url,headers={'User-Agent':'Mozilla/5.0'},stream=True,allow_redirects=False,timeout=(4,12)) as res:
        if res.status_code==404:return {}
        if res.status_code!=200:raise ValueError('Archive unavailable')
        buf=bytearray()
        for part in res.iter_content(65536):
            buf.extend(part)
            if len(buf)>LIMIT:raise ValueError('Archive too large')
    rows=parse(buf,day)
    if len(rows)<500:raise ValueError('Incomplete NSE report')
    return rows

def press_prices(raw,day):
    from nse_caps import table,SERIES
    out={}
    for row in table(raw,date.fromisoformat(day),'pd'):
        name=row['SYMBOL'].strip()
        if row['SERIES'].strip() not in SERIES or not SYMBOL.fullmatch(name):continue
        try:o,h,l,c,v,prev=[float(row[k]) for k in ('OPEN_PRICE','HIGH_PRICE','LOW_PRICE','CLOSE_PRICE','NET_TRDQTY','PREV_CL_PR')]
        except (TypeError,ValueError):continue
        if not (0<l<=min(o,c)<=max(o,c)<=h<math.inf and 0<v<math.inf and 0<prev<math.inf):continue
        if name in out and out[name]!=[day,o,h,l,c,v,prev]:raise ValueError('Conflicting equity symbol')
        out[name]=[day,o,h,l,c,v,prev]
    if len(out)<500:raise ValueError('Incomplete NSE press report')
    return out

def download(day):
    from nse_caps import press
    try:
        rows=bhav(day)
        if rows:return rows
    except (requests.RequestException,ValueError,zipfile.BadZipFile,KeyError):pass
    raw=press(date.fromisoformat(day))
    return press_prices(raw,day) if raw else {}

def atomic(path, value):
    fd,name=tempfile.mkstemp(dir=path.parent,suffix='.tmp')
    try:
        with os.fdopen(fd,'w') as f:json.dump(value,f,separators=(',',':'))
        os.replace(name,path)
    finally:
        if os.path.exists(name):os.unlink(name)

def cutoff(now):
    return str(now.date() if now.hour*60+now.minute>=950 else now.date()-timedelta(days=1))

def merge(prior, reports, names, today):
    # Only append across a matching previous close. A gap, adjustment or new
    # listing needs a separate broker history fetch, never a mixed price series.
    first=str(today-timedelta(days=345))
    result={}
    for s in names:
        bars=[x for x in prior.get(s,[]) if first<=x[0]<=str(today)]
        for day,report in sorted(reports.items()):
            if bars and day<bars[-1][0]:continue
            row=report.get(s)
            if not row:break
            if bars and day==bars[-1][0]:
                if abs(bars[-1][4]-row[4])>.011:break
                bars[-1]=row[:6]
            else:
                if bars and abs(bars[-1][4]-row[6])>.011:break
                bars.append(row[:6])
        else:
            if bars and len(bars)>=100 and reports and bars[-1][0]==max(reports):
                result[s]=bars
    return result

class Exchange:
    def __init__(self, data):
        self.dir=data/'nse-eod-v2'
        self.lock=asyncio.Lock()
        self.missing={}
        self.retry=0

    async def read(self, day):
        self.dir.mkdir(exist_ok=True)
        path=self.dir/(day+'.json')
        if path.exists():
            try:
                rows=await asyncio.to_thread(lambda:json.loads(path.read_text()))
                if len(rows)>=500 and all(x[0]==day for x in rows.values()):return rows
            except (OSError,ValueError,TypeError,IndexError,AttributeError):pass
        if self.missing.get(day,0)>time.time():return {}
        if self.retry>time.time():raise ValueError('NSE retry pending')
        try:
            rows=await asyncio.to_thread(download,day)
            if rows:await asyncio.to_thread(atomic,path,rows)
            else:self.missing[day]=time.time()+900
            await asyncio.sleep(1)
            return rows
        except Exception:
            self.retry=time.time()+900
            raise

    async def refresh(self, prior, names, now, progress=None):
        last=date.fromisoformat(cutoff(now))
        counts=Counter(b[-1][0] for b in prior.values() if b and b[-1][0]<=str(last))
        common=max((d for d,n in counts.items() if n>.8*len(names)),default=None)
        # Reuse all existing sessions. A cold start reads the rolling window
        # newest first, including special weekend sessions when published.
        first=now.date()-timedelta(days=345)
        start=max(first,date.fromisoformat(common)) if common else first
        reports={}
        async with self.lock:
            for path in self.dir.glob('????-??-??.json'):
                if path.stem<str(first):path.unlink(missing_ok=True)
            calendar=set(Path(__file__).with_name('nse_sessions.txt').read_text().splitlines())
            dates=[str(last-timedelta(days=n)) for n in range((last-start).days+1)]
            dates=[d for d in dates if not '2022-01-01'<=d<='2026-12-31' or d in calendar]
            total=len(dates)
            # Keep requests bounded. Each validated report is checkpointed
            # separately, even if a neighbouring date needs broker fallback.
            for offset in range(0,total,3):
                batch=dates[offset:offset+3]
                if progress:progress(offset,total)
                results=await asyncio.gather(*(self.read(d) for d in batch),return_exceptions=True)
                for n,(day,rows) in enumerate(zip(batch,results),offset):
                    if isinstance(rows,BaseException):raise rows
                    if not rows:
                        if day in calendar:raise ValueError('Expected NSE session missing')
                        if not reports and n>=6:raise ValueError('NSE data not published')
                        continue
                    group={s:rows[s] for s in names if s in rows}
                    if len(group)<(.5 if reports else .8)*len(names):raise ValueError('Insufficient NSE coverage')
                    reports[day]=group
            if progress:progress(total,total)

        return reports

    async def warm(self, cache):
        # A pre-login task must never own the full cold-start backfill.
        try:
            async with self.lock:
                await self.read(cutoff(datetime.now(IST)))
        except Exception:pass
