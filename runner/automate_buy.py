"""One-shot, local, manually confirmed FYERS Automate triggers.
The destination workflow controls execution. Never send a simulated order payload.
"""
import asyncio
import json
import math
import secrets
import time
from datetime import datetime
from pathlib import Path

from fyers_alerts import target, send, hook_key
from manual_orders import Blocked, require, price
from market_common import IST
from options_desk import OPTION, master, tick_sizes
from decimal import Decimal


class BuyTrigger:
    def __init__(self, data, alerts, clock=time.time, post=send):
        self.folder = Path(data) / 'automate-buy'
        self.alerts = alerts
        self.clock = clock
        self.post = post
        self.pending = None

    def check_url(self, url):
        try:
            path = target(url)
            require(len(path) >= 16 and '#' not in url, 'Paste the complete private Simple Webhook URL.')
        except ValueError:
            raise Blocked('Use an HTTPS Simple Webhook from api-t2.fyers.in.') from None
        key = hook_key(url)
        require(not self.alerts.busy and (not self.alerts.url or hook_key(self.alerts.url) != key)
                and not (self.folder / ('alert-' + key)).exists(),
                'Use a separate workflow. Never reuse a notification URL.')
        record = self.folder / key
        require(not record.exists(), 'Already attempted on this PC. Check FYERS Activity and Orders. Do not retry.')
        return record

    def quote(self, desk, symbol, expiry):
        now = self.clock()
        dt = datetime.fromtimestamp(now, IST)
        require(dt.weekday() < 5 and 555 <= dt.hour * 60 + dt.minute < 930 and now < expiry,
                'Live review requires an unexpired contract during regular trading hours.')
        tick = desk.ticks.get(symbol)
        require(symbol in desk.symbols and tick and len(tick) >= 3 and
                tick[2] is False and -1 <= now - tick[0] <= 5 and
                math.isfinite(tick[1]) and tick[1] > 0,
                'Keep the selected option streaming. A fresh trade within 5 seconds is required.')
        return tick[1]

    async def handle(self, api, q, desk):
        op = q.get('op')
        if op == 'automate-review':
            self.pending = None
            symbol = q.get('symbol')
            require(isinstance(symbol, str) and OPTION.fullmatch(symbol) and
                    symbol.startswith(('NSE:', 'BSE:')) and symbol == q.get('workflowSymbol'),
                    'Match the full NSE or BSE option symbol, including expiry, strike and CE/PE.')
            require(q.get('verified') is True and q.get('action') == 'BUY',
                    'Verify a single fixed intraday limit BUY with no other actions.')
            url = q.get('url')
            self.check_url(url)
            segment = symbol[:3] + '_FO'
            contracts = await asyncio.to_thread(master, segment)
            expiry, lot = contracts.get(symbol, (0, 0))
            require(lot > 0 and symbol in tick_sizes, 'FYERS contract details unavailable.')
            lots = q.get('lots')
            require(type(lots) is int and 1 <= lots <= 100000, 'Enter whole lots.')
            limit = price(q.get('limit'), Decimal(tick_sizes[symbol]))
            ltp = self.quote(desk, symbol, expiry)
            order = dict(symbol=symbol, lots=lots, qty=lots*lot, limit=limit,
                         expiry=datetime.fromtimestamp(expiry, IST).strftime('%d-%m-%Y'),
                         ref=hook_key(url)[:10])
            nonce = secrets.token_urlsafe(24)
            self.pending = (api, nonce, self.clock()+30, order, expiry, url)
            asyncio.get_running_loop().call_later(31, self.clear, nonce)
            return dict(ticket=nonce, order=order, ltp=ltp)
        require(op in ('automate-confirm', 'automate-discard'), 'Unknown action.')
        saved = self.pending
        require(saved and saved[0] is api and saved[1] == q.get('ticket'), 'Review expired or replaced.')
        self.pending = None
        if op == 'automate-discard':
            return dict(discarded=True)
        _, _, until, order, expiry, url = saved
        require(self.clock() < until and q.get('confirm') is True and
                q.get('phrase') == 'BUY ' + order['symbol'], 'Review again. Nothing sent.')
        record = self.check_url(url)
        self.quote(desk, order['symbol'], expiry)
        # Reserve before any network I/O, including on timeout, cancellation or restart.
        self.folder.mkdir(exist_ok=True)
        with record.open('x', encoding='utf-8') as f:
            json.dump(dict(at=self.clock(), expected=order), f)
        try:
            status = await asyncio.to_thread(self.post, url)
        except Exception:
            status = None
        return dict(http=status, ref=order['ref'])

    def clear(self, nonce):
        if self.pending and self.pending[1] == nonce:
            self.pending = None
