"""Local-only manual option tickets. Never called by strategies or alerts."""
import asyncio
import secrets
import time
from decimal import Decimal, InvalidOperation
from options_desk import OPTION, master, tick_sizes

class Blocked(Exception):
    pass

def require(ok,reason):
    if not ok:raise Blocked(reason)

def broker_rows(reply,key):
    require(isinstance(reply,dict) and reply.get('s')=='ok' and isinstance(reply.get(key),list),
            'Could not verify '+key+' with FYERS. Check permissions and login.')
    return reply[key]

def live_app(identity):
    return bool(identity and identity.endswith('-200'))

def price(raw,tick):
    try:
        v=Decimal(str(raw))
        require(v.is_finite() and 0<v<=10000000 and v.as_tuple().exponent>=-6 and tick>0 and v%tick==0,
                'Use a positive price in steps of '+str(tick))
        return float(v)
    except (InvalidOperation,ValueError,TypeError):raise Blocked('Invalid price or tick size.')

class Tickets:
    def __init__(self,folder,clock=time.time):
        self.clock=clock
        self.pending=None
        self.lock=asyncio.Lock()
        self.marker=folder/'unconfirmed-order.txt'
        self.last=-100

    async def book(self,api):
        return broker_rows(await asyncio.to_thread(api.orderbook),'orderBook')

    async def positions(self,api):
        return broker_rows(await asyncio.to_thread(api.positions),'netPositions')

    async def snapshot(self,api):
        orders=await self.book(api)
        positions=await self.positions(api)
        def select(rows,fields):
            return [{k:r.get(k) for k in fields.split()} for r in rows if OPTION.fullmatch(str(r.get('symbol','')))]
        return dict(orders=select(orders,'id symbol qty filledQty status side productType limitPrice tradedPrice orderTag'),
                    positions=select(positions,'symbol productType netQty pl avgPrice ltp'),
                    unresolved=self.marker.read_text() if self.marker.exists() else '')

    async def validate(self,api,item,desk):
        symbol=item['symbol']
        book=await self.book(api)
        if 'id' in item:
            require(any(str(o.get('id'))==item['id'] and o.get('symbol')==symbol and
                        int(o.get('status',0))==6 and o.get('productType')=='INTRADAY' and
                        str(o.get('orderTag','')).removeprefix('1:').startswith('SwingLens') for o in book),
                    'This SwingLens order is no longer pending.')
            return
        require(not self.marker.exists(),'Reconcile the previous request with the FYERS order book first.')
        require(not any(o.get('symbol')==symbol and int(o.get('status',0)) not in (1,2,5) for o in book),
                'A working order already exists for this contract. Review it in FYERS.')
        positions=await self.positions(api)
        net=sum(int(p['netQty']) for p in positions if p.get('symbol')==symbol and p.get('productType')=='INTRADAY')
        require(net>=0 and (item['side']==1 or net>=item['qty']),'Sell is limited to your open intraday long quantity.')
        tick=desk.ticks.get(symbol)
        require(tick and -2<=self.clock()-tick[0]<=5 and tick[1]>0,'Fresh premium required. Keep the selected option streaming.')
        if item['type']==4:
            require((item['stopPrice']-tick[1])*item['side']>=0,'The trigger is on the wrong side of the latest price.')
        return tick[1]

    async def review(self,api,q,desk):
        self.pending=None
        s=q.get('symbol')
        require(isinstance(s,str) and OPTION.fullmatch(s),'Select an option from the chain.')
        if q.get('action')=='cancel':
            require(isinstance(q.get('id'),str) and q['id'],'Missing order ID')
            item=dict(symbol=s,id=q['id'])
        else:
            require(q.get('action') in ('BUY','SELL'),'Choose Buy or Sell.')
            segment={'NSE':'NSE_FO','BSE':'BSE_FO','MCX':'MCX_COM'}[s.split(':')[0]]
            instruments=await asyncio.to_thread(master,segment)
            expiry,lot=instruments.get(s,(0,0))
            require(expiry>self.clock() and lot>0 and s in tick_sizes,'Contract metadata unavailable or expired.')
            lots=q.get('lots')
            require(type(lots) is int and 1<=lots<=100000,'Use positive whole lots.')
            side=1 if q['action']=='BUY' else -1
            kind=q.get('type')
            require(type(kind) is int and kind in (1,2,4),'Unsupported order type.')
            step=Decimal(tick_sizes[s])
            limit=price(q.get('limit'),step) if kind!=2 else 0
            stop=price(q.get('trigger'),step) if kind==4 else 0
            require(kind!=4 or side*(limit-stop)>0,'Buy limit must exceed trigger. Sell limit must be below trigger.')
            item=dict(symbol=s,qty=lots if segment=='MCX_COM' else lots*lot,side=side,type=kind,
                      productType='INTRADAY',limitPrice=limit,stopPrice=stop,validity='DAY',
                      disclosedQty=0,offlineOrder=False,isSliceOrder=False,orderTag='SwingLens'+secrets.token_hex(5))
        ltp=await self.validate(api,item,desk)
        nonce=secrets.token_urlsafe(24)
        self.pending=(api,nonce,self.clock()+30,item)
        return dict(ticket=nonce,order=item,ltp=ltp)

    async def confirm(self,api,q,desk):
        ticket=self.pending
        require(ticket and ticket[0] is api and ticket[1]==q.get('ticket') and q.get('confirm') is True,
                'Review the order again. No valid confirmation.')
        self.pending=None
        _,_,until,item=ticket
        require(self.clock()<until and self.clock()-self.last>=1,'Review again before sending.')
        await self.validate(api,item,desk)
        require(self.clock()<until,'Review expired. Nothing sent.')
        self.last=self.clock()
        cancel='id' in item
        if not cancel:
            with self.marker.open('x') as f:f.write(item['orderTag'])
        try:
            if cancel:r=await asyncio.to_thread(api.cancel_order,data={'id':item['id']})
            else:r=await asyncio.to_thread(api.place_order,data=item)
            if str(r.get('code'))=='201':raise ValueError()
            if r.get('s')=='error' and int(r.get('code',0))<0:
                if not cancel:self.marker.unlink()
                return {'error':'FYERS rejected the request. Check the FYERS order book, IP and permissions.'}
            if r.get('s')!='ok' or (not cancel and not r.get('id')):raise ValueError()
            if not cancel:self.marker.unlink()
            return dict(id=str(r.get('id') or item.get('id')),accepted=True)
        except Exception:
            raise Blocked('Outcome unknown. Check FYERS before any further order. Do not resend.') from None

    async def handle(self,api,q,desk):
        op=q.get('op')
        if op=='book':return await self.snapshot(api)
        if op=='review':return await self.review(api,q,desk)
        if op=='confirm':return await self.confirm(api,q,desk)
        if op=='reconcile':
            require(self.marker.exists() and self.marker.read_text()==q.get('tag'),'Review the unresolved order again.')
            book=await self.book(api)
            require(any(str(o.get('orderTag','')).removeprefix('1:')==q['tag'] for o in book),
                    'No matching order yet. Confirm with FYERS before further trades.')
            self.marker.unlink()
            return await self.snapshot(api)
        raise Blocked('Unknown request.')
