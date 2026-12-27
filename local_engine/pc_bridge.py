"""Consent-based, loopback-only access for the production SwingLens dashboard."""
import gzip
import json
import secrets
import sqlite3
import threading
from contextlib import closing
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from update_slots import atomic_json

ORIGIN = "https://swinglens-two.vercel.app"
PORT = 48631


def pair(root):
    token = secrets.token_hex(32)
    atomic_json(root / "browser.json", dict(key=token))
    return ORIGIN + "/#runner=" + token


def read(root, name, field):
    try:
        return json.loads((root / name).read_text(encoding="utf8"))[field]
    except (OSError, ValueError, KeyError):
        return None


def dispatch(root, payload):
    action = payload.get("action")
    if action in ("pause","resume","check"):
        if action == "check":
            (root / "check").touch()
        elif action == "pause":
            (root / "pause").touch()
        else:
            (root / "pause").unlink(missing_ok=True)
        return {"ok": True}
    if action not in ("status","history"):
        raise ValueError()
    path = root / "market" / "fyers_history.sqlite3"
    info = dict(version=read(root,"active.json","current"),paused=(root/"pause").exists(),
                message=read(root,"updates.json","message"), worker=read(root,"worker.json","message"))
    if not path.is_file() and action=="status":
        return info
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True,timeout=5)) as db:
        db.execute("PRAGMA query_only=ON")
        if action=="status":
            info["symbols"],info["candles"]=db.execute("SELECT count(distinct symbol),count(*) FROM candles WHERE symbol LIKE 'NSE:%'").fetchone()
            if db.execute("SELECT 1 FROM sqlite_master WHERE name='sl_retry'").fetchone():
                info["retry"]=db.execute("SELECT count(*) FROM sl_retry").fetchone()[0]
            return info
        start, end = (date.fromisoformat(payload[k]) for k in ("from","to"))
        offset = payload["page"]
        if not 0 <= (end-start).days <= 2400 or type(offset) is not int or not 0 <= offset <= 20000:
            raise ValueError()
        symbols = [r[0] for r in db.execute("SELECT DISTINCT symbol FROM candles WHERE symbol LIKE 'NSE:%' ORDER BY symbol")]
        data = {}
        for s in symbols[offset:offset+40]:
            data[s] = db.execute("""SELECT date,open,high,low,close,volume FROM candles
                   WHERE symbol=? AND date BETWEEN ? AND ? ORDER BY date LIMIT 2401""",
                   (s,start.isoformat(),end.isoformat())).fetchall()
        return dict(total=len(symbols), count=len(data), data=data)


def serve(root, port=PORT):
    class Handler(BaseHTTPRequestHandler):
        timeout = 5

        def log_message(self,*args):
            pass

        def allowed(self):
            return (self.path=="/v1" and self.headers.get("Origin")==ORIGIN and
                    self.headers.get("Host")==f"127.0.0.1:{self.server.server_port}")

        def reply(self, code, body=b""):
            self.send_response(code)
            if self.allowed():
                self.send_header("Access-Control-Allow-Origin", ORIGIN)
                self.send_header("Access-Control-Allow-Private-Network","true")
                self.send_header("Access-Control-Allow-Methods","POST")
                self.send_header("Access-Control-Allow-Headers","Content-Type, X-SwingLens")
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            if len(body)>16384 and "gzip" in self.headers.get("Accept-Encoding",""):
                body=gzip.compress(body,compresslevel=1)
                self.send_header("Content-Encoding","gzip")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)

        def do_OPTIONS(self):
            self.reply(204 if self.allowed() else 403)

        def do_POST(self):
            secret=read(root,"browser.json","key")
            if (not self.allowed() or not secret or
                    not secrets.compare_digest(self.headers.get("X-SwingLens","").encode(),secret.encode())):
                return self.reply(403)
            try:
                length=int(self.headers.get("Content-Length","0"))
                if not 0<length<=1024 or self.headers.get("Content-Type")!="application/json":
                    return self.reply(400)
                payload=json.loads(self.rfile.read(length))
                if not isinstance(payload,dict):
                    return self.reply(400)
                body=json.dumps(dispatch(root,payload),allow_nan=False,separators=(",",":")).encode()
            except (ValueError,KeyError,TypeError,OSError,sqlite3.Error):
                return self.reply(400)
            self.reply(200,body)

    server=ThreadingHTTPServer(("127.0.0.1",port),Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
