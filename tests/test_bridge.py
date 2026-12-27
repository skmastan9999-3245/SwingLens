"""Exercise the real local HTTP server and an isolated Windows-style SQLite cache."""
from contextlib import closing
from datetime import date, datetime, timedelta
from http.client import HTTPConnection
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "local_engine"))
import engine
from pc_bridge import ORIGIN, serve, pair


class Bridge(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.server = serve(self.root, 0)
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.key = pair(self.root).split("=")[1]

    def send(self, payload, origin=ORIGIN, key=None, method="POST"):
        with closing(HTTPConnection("127.0.0.1", self.server.server_port, timeout=4)) as conn:
            conn.request(method, "/v1", json.dumps(payload),
                         {"Content-Type": "application/json", "Origin": origin,
                          "X-SwingLens": key if key is not None else self.key})
            res = conn.getresponse()
            self.assertEqual(res.getheader("Access-Control-Allow-Origin"), ORIGIN if origin==ORIGIN else None)
            raw = res.read()
            return res.status, json.loads(raw) if raw else None

    def test_pairing_scope_and_controls(self):
        self.assertEqual(self.send({}, method="OPTIONS")[0], 204)
        self.assertEqual(self.send({"action":"pause"}, origin="https://other.example")[0], 403)
        self.assertEqual(self.send({"action":"pause"}, key="")[0], 403)
        self.assertFalse((self.root / "pause").exists())
        self.assertEqual(self.send({"action":"unknown"})[0], 400)
        for action,paused in [("pause",True), ("resume",False), ("check",False)]:
            self.assertEqual(self.send({"action":action}), (200,{"ok":True}))
            self.assertEqual(self.send({"action":"status"})[1]["paused"], paused)
        self.assertTrue((self.root / "check").exists())
        pair(self.root)
        self.assertEqual(self.send({"action":"status"})[0], 403)

    def test_paginated_read_only_history(self):
        cache = self.root / "market"
        cache.mkdir()
        with patch.object(engine, "CACHE", cache):
            engine.init_cache()
        with closing(sqlite3.connect(cache / "fyers_history.sqlite3")) as db, db:
            db.executemany("INSERT INTO candles VALUES(?, '2026-04-01', 1, 3, 1, 2, 42)",
                           [(f"NSE:{i:02}-EQ",) for i in range(41)]+[("BSE:A",)])
        info=self.send({"action":"status"})[1]
        self.assertEqual((info["symbols"],info["candles"]),(41,41))
        request={"action":"history","from":"2026-01-01","to":"2026-06-30","page":0}
        first=self.send(request)[1]
        last=self.send({**request,"page":40})[1]
        self.assertEqual((first["count"],last["count"],last["total"]),(40,1,41))
        self.assertEqual(last["data"], {"NSE:40-EQ":[["2026-04-01",1,3,1,2,42]]})
        for bad in [{"page":-1},{"page":True},{"from":"invalid"},{"from":"2010-01-01"}]:
            self.assertEqual(self.send({**request,**bad})[0],400)

    def test_five_year_resume_and_incremental_refresh(self):
        api=Mock()
        windows=[]
        def respond(q):
            start, end = map(date.fromisoformat, [q["range_from"], q["range_to"]])
            windows.append((start,end))
            stamp=datetime.combine(end, datetime.min.time(), engine.IST).timestamp()
            return {"s":"ok", "candles":[[stamp,100,101,98,99,200]]}
        api.history.side_effect=respond
        day=date(2026,12,28)
        with patch.object(engine, "CACHE", self.root), patch.object(engine, "last_close", return_value=day) as clock:
            engine.init_cache()
            for _ in range(6):
                engine.sync_history(api,["NSE:A-EQ"])
            self.assertEqual(len(windows),5)
            self.assertTrue(all((b-a).days==364 for a,b in windows))
            self.assertEqual(windows[-1][0],day-timedelta(days=1824))
            self.assertTrue(all(windows[i][0]==windows[i+1][1]+timedelta(days=1) for i in range(4)))
            clock.return_value=day+timedelta(days=1)
            engine.sync_history(api,["NSE:A-EQ"])
            self.assertEqual(windows[-1],(day-timedelta(days=3),day+timedelta(days=1)))
