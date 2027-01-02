"""On-demand daily breakout research. Read-only public filings, isolated from FYERS."""
import asyncio,csv,io,json,math,time
from datetime import date,datetime,timedelta
from statistics import median
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET
import requests
from ema20 import GROWTH
from nse_daily import atomic
from feeds import DATA

def iso(value):
    text=str(value or '').strip()
    for fmt,n in [('%Y-%m-%d',10),('%d-%b-%Y',11),('%d-%m-%Y',10),('%d/%m/%Y',10)]:
        try:return datetime.strptime(text[:n],fmt).date().isoformat()
        except ValueError:continue
    return ''

def eligible(rows,symbol,day):
    found={}
    for r in rows:
        if not isinstance(r,dict):continue
        # NSE field casing and underscore placement vary between filing responses.
        normalized={k.replace('_','').lower():v for k,v in r.items() if isinstance(k,str)}
        r={k:normalized.get(k.replace('_','').lower()) for k in
           ('symbol','qe_Date','toDate','broadcast_Date','filingDate','revised_Date','consolidated','xbrl','xbrlFile')}
        if str(r.get('symbol') or '').strip().upper()!=symbol:continue
        quarter=iso(r.get('qe_Date') or r.get('toDate'))
        filed=iso(r.get('broadcast_Date') or r.get('filingDate'))
        if not filed:continue
        if r.get('revised_Date') not in (None,'','-','NA') and not iso(r['revised_Date']):continue
        filed=max(filed,iso(r.get('revised_Date')))
        # Date-only disclosures on the signal day might have arrived after close.
        if not quarter or not quarter<=filed<day:continue
        kind=str(r.get('consolidated') or '').strip().capitalize()
        if kind not in ('Consolidated','Standalone'):continue
        url=r.get('xbrl') or r.get('xbrlFile') or ''
        if not isinstance(url,str):continue
        url=url.strip()
        u=urlsplit(url)
        if u.scheme!='https' or u.netloc not in ('nsearchives.nseindia.com','archives.nseindia.com'):continue
        key=(quarter,kind)
        if key not in found or filed>found[key]['filed']:
            found[key]=dict(quarter=quarter,filed=filed,basis=kind,url=url)
    if not found:return []
    last=max(k[0] for k in found)
    if (date.fromisoformat(day)-date.fromisoformat(last)).days>185:return []
    basis='Consolidated' if (last,'Consolidated') in found else 'Standalone'
    return [found[k] for k in sorted(found,reverse=True) if k[1]==basis][:5]

TAGS={
 'sales':('RevenueFromOperations','RevenueFromOperationsNet','IncomeFromOperations'),
 'pat':('ProfitLossForPeriod','ProfitLossForThePeriod','ProfitLoss','ProfitLossForPeriodFromContinuingOperations'),
 'eps':('BasicEarningsLossPerShareFromContinuingAndDiscontinuedOperations','BasicEarningsLossPerShareFromContinuingOperations','BasicEarningsPerShare','BasicEPS'),
 'equity':('Equity','EquityAttributableToOwnersOfParent'),
 'assets':('Assets','TotalAssets'),
 'liabilities':('CurrentLiabilities','TotalCurrentLiabilities'),
 'pbt':('ProfitBeforeTax','ProfitLossBeforeTax'),
 'interest':('FinanceCosts','FinanceCost')
}
def facts(raw):
    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():raise ValueError('Unexpected XML')
    root=ET.fromstring(raw)
    local=lambda e:e.tag.split('}')[-1]
    contexts={};units={};values={}
    for c in root:
        if local(c)=='unit':
            units[c.get('id')]='/'.join((n.text or '').split(':')[-1].upper() for n in c.iter() if local(n)=='measure')
        if local(c)!='context' or any(local(n) in ('explicitMember','typedMember') for n in c.iter()):continue
        d={local(n):iso(n.text) for n in c.iter() if local(n) in ('startDate','endDate','instant')}
        if d.get('instant'):contexts[c.get('id')]=(d['instant'],'instant')
        elif d.get('startDate') and d.get('endDate'):
            days=(date.fromisoformat(d['endDate'])-date.fromisoformat(d['startDate'])).days
            if 83<=days<=97:contexts[c.get('id')]=(d['endDate'],'quarter')
    for node in root:
        ctx=contexts.get(node.get('contextRef'))
        if not ctx:continue
        unit=units.get(node.get('unitRef'),'')
        try:v=float(node.text)
        except (TypeError,ValueError):continue
        if not math.isfinite(v) or abs(v)>1e19:continue
        for key,tags in TAGS.items():
            if local(node) not in tags:continue
            if (ctx[1]=='instant')!=(key in ('assets','liabilities','equity')):continue
            if unit!='INR' and not (key=='eps' and unit.startswith('INR/')):continue
            item=values.setdefault(ctx[0],{})
            rank=tags.index(local(node))
            if key not in item or rank<item[key][0]:item[key]=(rank,v)
    return {day:{k:v for k,(_,v) in data.items()} for day,data in values.items()}

def growth(a,b):
    if a is None or b is None or b<=0:return None
    return round(100*(a/b-1),2)

def metrics(data,quarter,price):
    end=date.fromisoformat(quarter)
    def prior(n):
        month=end.year*12+end.month-1-3*n
        return next((r for k,r in data.items() if k.startswith(f'{month//12}-{month%12+1:02}-')), {})
    q,prev,year=prior(0),prior(1),prior(4)
    result=dict(eps=q.get('eps'),salesYoY=growth(q.get('sales'),year.get('sales')),
                profitYoY=growth(q.get('pat'),year.get('pat')),salesQoQ=growth(q.get('sales'),prev.get('sales')),
                profitQoQ=growth(q.get('pat'),prev.get('pat')))
    def total(key):
        rows=[prior(i) for i in range(4)]
        if all(key in r for r in rows):return sum(r[key] for r in rows)
    eps,pat,pbt,interest=map(total,['eps','pat','pbt','interest'])
    if eps and eps>0 and price:result['pe']=round(price/eps,2)
    if pat is not None and min(q.get('equity',0),year.get('equity',0))>0:
        result['roe']=round(200*pat/(q['equity']+year['equity']),2)
    if pbt is not None and interest is not None and all('assets' in r and 'liabilities' in r for r in (q,year)):
        capital=[r['assets']-r['liabilities'] for r in (q,year)]
        if min(capital)>0:result['roce']=round(200*(pbt+interest)/sum(capital),2)
    if result['salesYoY'] is not None and result['profitYoY'] is not None:
        result['score']=sum(25 for check in (result['salesYoY']>0,result['profitYoY']>0,
                                  result['salesYoY']>=10,result['profitYoY']>=15) if check)
    return result

def sectors(history,groups,day):
    # Compare like-for-like dates. Exclude the candidate from its peer group.
    from collections import Counter,defaultdict
    counts=Counter(b[0] for rows in history.values() for b in rows[-25:] if b[0]<=day)
    dates=sorted(k for k,v in counts.items() if v>=max(1,len(history)//2))
    if len(dates)<21 or dates[-1]!=day:return {}
    returns={};peers=defaultdict(dict)
    for s,rows in history.items():
        closes={b[0]:b[4] for b in rows[-25:]}
        if day not in closes or not closes.get(dates[-21]):continue
        returns[s]=100*(closes[day]/closes[dates[-21]]-1)
        if groups.get(s):peers[groups[s]][s]=returns[s]
    if not returns:return {}
    benchmark=median(returns.values());result={}
    for s in returns:
        industry=groups.get(s)
        values=[r for sym,r in peers[industry].items() if s!=sym]
        if len(values)<3:continue
        move=median(values)
        result[s]=dict(group=industry,peers=len(values),move=round(move,2),market=round(benchmark,2),
                       strong=move>max(0,benchmark))
    return result

def get(session,url,params=None):
    with session.get(url,params=params,stream=True,timeout=(4,12),allow_redirects=False) as response:
        if response.status_code!=200:raise ValueError('Source unavailable')
        body=bytearray()
        for part in response.iter_content(65536):
            body.extend(part)
            if len(body)>8000000:raise ValueError('Oversized data')
        return bytes(body)

def classifications(client):
    labels=dict(GROWTH)
    try:
        raw=get(client,'https://www.niftyindices.com/IndexConstituent/ind_niftytotalmarket_list.csv')
        for row in csv.DictReader(io.StringIO(raw.decode('utf-8-sig'))):
            if row.get('Symbol') and row.get('Industry'):labels[row['Symbol'].strip()]=row['Industry'].strip()
    except (ValueError,requests.RequestException,csv.Error):pass
    return labels

def fetch(client,s,day,price):
    raw=get(client,'https://www.nseindia.in/api/integrated-filing-results',
        dict(index='equities',symbol=s,period_ended='all',type='Integrated Filing- Financials',page=1,size=40))
    filings=eligible(json.loads(raw)['data'],s,day)
    if not filings:return {}
    data={}
    for i,report in enumerate(filings):
        if i and all(k in data.get(report['quarter'],{}) for k in ('eps','sales','pat','interest','pbt')) and i<4:continue
        time.sleep(.55)
        try:values=facts(get(client,report['url']))
        except (requests.RequestException,ET.ParseError,ValueError):
            if not i:raise
            continue
        for stamp,fields in values.items():
            if stamp<=report['quarter']:
                for key,value in fields.items():data.setdefault(stamp,{}).setdefault(key,value)
    return dict(**filings[0],**metrics(data,filings[0]['quarter'],price))

async def enrich(lens,state):
    # Current shortlist only. Never use today's fundamentals in historical replay.
    day=state['asof'];research=state['research']
    items=[r for r in state['rows']+state['watching'] if r['stage'] in ('Breakout','Retest','Breakout Soon')]
    research.update(total=len(items),status='Checking sectors')
    client=requests.Session()
    client.headers.update({'User-Agent':'Mozilla/5.0','Accept':'*/*'})
    path=DATA/'strength-v1.json'
    try:
        try:cache=json.loads(path.read_text())
        except (OSError,ValueError):cache={}
        if cache.get('day')!=day:cache=dict(day=day,results={})
        saved=cache['results']
        labels=await asyncio.to_thread(classifications,client)
        try:
            await asyncio.to_thread(get,client,'https://www.nseindia.in/companies-listing/corporate-integrated-filing')
        except (requests.RequestException,ValueError):pass
        prices={s:v[-25:] for s,v in lens.hist.items() if s in lens.caps}
        sector=await asyncio.to_thread(sectors,prices,labels,day)
        research['status']='Checking NSE results'
        failures=0
        for p in items:
            if lens.breakout is not state:return
            s=p['s']
            info=dict(sector=sector.get(s),group=labels.get(s),financial=saved.get(s,{}))
            research['stocks'][s]=info
            if s not in saved and failures<3:
                try:
                    close=next((r[4] for r in reversed(prices.get(s,[])) if r[0]==day),None)
                    report=await asyncio.to_thread(fetch,client,s,day,close)
                    if report:
                        saved[s]=info['financial']=report
                        await asyncio.to_thread(atomic,path,cache)
                    failures=0
                except (ValueError,KeyError,TypeError,OSError,ET.ParseError,requests.RequestException):
                    failures+=1
                await asyncio.sleep(.7)
            score=info['financial'].get('score')
            info['pass']=bool(score==100 and info['sector'] and info['sector']['strong'])
            research['done']+=1
        research['status']='NSE unavailable · cached results only' if failures>=3 else 'Checked'
    except Exception:
        research['status']='Research unavailable'
    finally:
        client.close()
        research['busy']=False
        research['retry']=time.monotonic()+1800

def snapshot(lens,state):
    if not state.get('complete') or state.get('busy'):return state
    r=state.get('research',{})
    if not r or (not r.get('busy') and time.monotonic()>=r.get('retry',0)):
        state['research']=dict(status='Preparing',done=0,total=0,busy=True,stocks={})
        lens.research_task=asyncio.create_task(enrich(lens,state))
    return state
