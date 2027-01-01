"""One optional, notification-only Simple Webhook after a completed daily scan."""
import asyncio
import http.client
import hashlib
import os
import sys
import tempfile
import time
from datetime import datetime
from urllib.parse import urlsplit

from broker_vault import dpapi
from market_common import IST

HOST = 'api-t2.fyers.in'


def target(url):
    if not isinstance(url, str) or not 1 <= len(url) <= 4096:
        raise ValueError()
    if not url.isascii() or any(ord(c) < 33 or ord(c) > 126 for c in url) or '\\' in url:
        raise ValueError()
    p = urlsplit(url)
    if (p.scheme != 'https' or p.netloc != HOST or p.fragment or not p.path.strip('/')
            or p.path.startswith('//') or '..' in p.path.split('/')):
        raise ValueError()
    return p.path + ('?' + p.query if p.query else '')


def hook_key(url):
    return hashlib.sha256(target(url).encode('ascii')).hexdigest()


def send(url):
    path = target(url)
    connection = http.client.HTTPSConnection(HOST, timeout=12)
    try:
        connection.request('POST', path, body=b'')
        return connection.getresponse().status
    finally:
        connection.close()


def eligible(hub, mode, now):
    day = now.date().isoformat()
    cutoff = now.replace(hour=15, minute=50, second=0, microsecond=0)
    if (now.weekday() >= 5 or now < cutoff or mode not in ('fyers-prime', 'fyers-smart')
            or hub.error or now.timestamp() >= hub.expires):
        return False
    lens = hub.lens
    if (not lens or not lens.ready or lens.error or lens.unavailable
            or lens.status != 'Daily scan complete'
            or lens.sessions != {'Small': day, 'Mid': day}
            or not cutoff.timestamp() <= lens.checked <= now.timestamp()):
        return False
    return any(r['signal'] == day and r['entry'] is None and r['cap'] in lens.sessions
               and 0 < r['close'] < r['ema'] for r in lens.rows)


def reserve_and_send(directory, day, url, post=send):
    # Use the old companion's per-PC journal so migration cannot duplicate a send.
    directory.mkdir(exist_ok=True)
    path = directory / (day + '.txt')
    try:
        with path.open('x', encoding='ascii') as f:
            f.write('Reserved')
    except FileExistsError:
        return 'Already attempted today. Check FYERS Activity.'
    try:
        code = post(url)
        result = (f'FYERS returned HTTP {code}. Check Activity for delivery.'
                  if 200 <= code < 300 else f'FYERS returned HTTP {code}. No repeat today.')
    except Exception:
        result = 'Delivery uncertain. Check FYERS Activity. No repeat today.'
    path.write_text(result, encoding='ascii')
    return result


class Notifications:
    def __init__(self, data):
        self.path = data / 'fyers-notifications.dpapi'
        self.journal = data.parent / 'ema20-alert-status'
        self.url = ''
        self.saved = self.busy = False
        self.next_test = 0
        self.day = ''
        self.result = ''
        self.available = sys.platform == 'win32'
        if self.path.exists() and self.available:
            try:
                value = dpapi(self.path.read_bytes(), False).decode('ascii')
                target(value)
                self.url, self.saved = value, True
            except Exception:
                self.result = 'Could not unlock the saved URL. Replace or remove it.'

    def view(self):
        return dict(enabled=bool(self.url), configured=self.path.exists(), saved=self.saved, available=self.available,
                    busy=self.busy, day=self.day, result=self.result)

    def reserve_alert(self, url):
        folder = self.path.parent / 'automate-buy'
        folder.mkdir(exist_ok=True)
        key = hook_key(url)
        if (folder / key).exists():
            raise ValueError('Trading workflow cannot be used for notifications.')
        (folder / ('alert-' + key)).touch()

    def configure(self, body):
        if self.busy:
            raise ValueError('Delivery in progress. Try again shortly.')
        if not isinstance(body, dict):
            raise ValueError('Invalid alert settings.')
        if body.get('enabled') is False:
            self.url = ''
            self.saved = False
            self.path.unlink(missing_ok=True)
            if not self.day:
                self.result = ''
            return
        if body.get('enabled') is not True or body.get('confirmed') is not True:
            raise ValueError('Confirm that this workflow contains notification actions only.')
        url = body.get('url')
        try:
            target(url)
        except (TypeError, ValueError):
            raise ValueError('Copy the Simple Webhook URL from Configure in FYERS Automate.') from None
        self.reserve_alert(url)
        save = body.get('remember') is True
        if save:
            if not self.available:
                raise ValueError('Saving requires Windows. Clear Remember for this session only.')
            data = dpapi(url.encode('ascii'), True)
            fd, tmp = tempfile.mkstemp(dir=self.path.parent)
            try:
                with os.fdopen(fd,'wb') as f:
                    f.write(data)
                os.replace(tmp, self.path)
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)
        else:
            self.path.unlink(missing_ok=True)
        self.url, self.saved = url, save
        if not self.day:
            self.result = ''

    async def test_once(self, body, post=send):
        # A pasted test URL never becomes a scheduled destination.
        if self.busy or time.monotonic() < self.next_test:
            return 'Wait a minute and check FYERS Activity before another test.'
        if body.get('confirmed') is not True or body.get('op') != 'test' or 'enabled' in body:
            raise ValueError()
        url = body.get('url')
        target(url)
        if self.url == url:
            return 'Use a separate test workflow. This URL is already enabled for daily alerts.'
        self.reserve_alert(url)
        self.busy = True
        self.next_test = time.monotonic() + 60
        try:
            code = await asyncio.to_thread(post, url)
            if 200 <= code < 300:
                return f'FYERS returned HTTP {code}. Verify the notification on your phone and in Activity.'
            return f'FYERS returned HTTP {code}. Check the URL and workflow in FYERS. No automatic retry.'
        except Exception:
            return 'Test delivery uncertain. Check FYERS Activity. No automatic retry.'
        finally:
            self.busy = False

    async def check(self, hub, mode, now, post=send):
        day = now.date().isoformat()
        if not self.url or self.busy or self.day == day or not eligible(hub, mode, now):
            return
        self.busy = True
        try:
            self.result = await asyncio.to_thread(reserve_and_send,self.journal,day,self.url,post)
            self.day = day
        finally:
            self.busy = False
