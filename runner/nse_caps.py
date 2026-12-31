"""NSE daily full market capitalisation. Rank before applying the price-band filter."""
import csv, io, json, math, zipfile
from datetime import date, timedelta
import requests
from market_common import SYMBOL
from nse_daily import atomic, LIMIT

SERIES={'EQ','BE','BZ','SM','ST','SZ'}
MONTHS='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split()

def press(day):
    missing=False
    for host in ('archives','nsearchives'):
        url=f'https://{host}.nseindia.com/archives/equities/bhavcopy/pr/PR{day:%d%m%y}.zip'
        try:
            with requests.get(url,headers={'User-Agent':'Mozilla/5.0'},stream=True,timeout=(4,12),allow_redirects=False) as response:
                if response.status_code==404:
                    missing=True
                    continue
                if response.status_code!=200:continue
                raw=bytearray()
                for chunk in response.iter_content(65536):
                    raw.extend(chunk)
                    if len(raw)>LIMIT:raise ValueError('Oversized press file')
                if zipfile.is_zipfile(io.BytesIO(raw)):return raw
        except requests.RequestException:continue
    if missing:return None
    raise ValueError('NSE press file unavailable')

def table(raw,day,kind):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        info=next((i for i in archive.infolist() if i.filename.lower() in (f'{kind}{day:%d%m%Y}.csv',f'{kind}{day:%d%m%y}.csv')),None)
        if not info or info.file_size>LIMIT:raise ValueError('Missing or invalid daily file')
        reader=csv.DictReader(io.StringIO(archive.read(info).decode('utf-8-sig')))
        reader.fieldnames=[x.strip() for x in reader.fieldnames]
        yield from reader

def parse(raw,day):
    stamp=f'{day.day:02} {MONTHS[day.month-1]} {day.year}'
    stocks={}
    for row in table(raw,day,'mcap'):
        s=row['Symbol'].strip()
        series=row['Series'].strip()
        if series not in SERIES or not SYMBOL.fullmatch(s):continue
        if row['Trade Date'].strip().upper()!=stamp:raise ValueError('Market cap date mismatch')
        amount=float(row['Market Cap(Rs.)'])/10000000
        if not math.isfinite(amount) or amount<=0:continue
        if s in stocks and stocks[s]!=[amount,series]:raise ValueError('Duplicate NSE symbol')
        stocks[s]=[amount,series]
    return stocks

def select(stocks):
    groups={'Small':[],'Mid':[]}
    for rank,s in enumerate(sorted(stocks,key=lambda s:(-stocks[s][0],s)),1):
        amount,series=stocks[s]
        if not SYMBOL.fullmatch(s) or series not in SERIES or not 0<amount<math.inf:raise ValueError('Invalid equity')
        if rank>100 and 1500<=amount<75000:
            groups['Mid' if rank<=250 else 'Small'].append(s)
    for names in groups.values():names.sort()
    return groups

def load(data,through):
    path=data/'nse-full-cap.json'
    last=date.fromisoformat(through)
    while last.weekday()>4:last-=timedelta(days=1)
    try:cached=json.loads(path.read_text())
    except (OSError,ValueError):cached={}
    for offset in range(8):
        day=last-timedelta(days=offset)
        try:
            saved=cached.get('date')==str(day)
            if saved:stocks=cached['stocks']
            else:
                raw=press(day)
                if not raw:continue
                stocks=parse(raw,day)
            groups=select(stocks)
            if len(stocks)<2000 or len(groups['Small'])<400 or not groups['Mid']:raise ValueError('Incomplete cap data')
            if not saved:atomic(path,dict(date=str(day),stocks=stocks))
            return str(day),stocks,groups,day<last
        except (ValueError,KeyError,TypeError,AttributeError,zipfile.BadZipFile,csv.Error):
            if saved:cached={}
    raise ValueError('No recent NSE capitalisation report')
