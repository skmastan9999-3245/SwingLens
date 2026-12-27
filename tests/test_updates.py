"""No network, production credentials, broker or Windows profile required."""
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import time
import unittest
from unittest.mock import Mock, patch
from datetime import datetime, timedelta
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

BASE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(BASE / "local_engine"), str(BASE / "installer")]
from bootstrap import Supervisor
from build import package
from release_verify import FILES, version_tuple
from update_slots import Slots, exclusive, APP, META, SIG
from update_feed import download, github_get
from managed_runner import snapshot, service_name
import engine


WORKER = """
import os,sys,pathlib
pathlib.Path(os.environ['SWINGLENS_READY']).write_text(
    str(os.getpid())+' '+os.environ['SWINGLENS_VERSION'],encoding='utf8')
sys.stdin.buffer.read(1)
"""


class Updates(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.key = Ed25519PrivateKey.generate()
        self.base = self.root / "base"
        self.release = self.root / "new"
        pub = self.make(self.base, "8.3.0")
        self.make(self.release, "8.3.1")
        self.slots = Slots(self.root, pub)
        self.runner = Supervisor(self.slots,self.base,grace=.05,timeout=5,poll=.01)
        self.addCleanup(self.runner.close)
        self.runner.start()
        self.assertTrue(self.runner.healthy("8.3.0"))

    def make(self, folder, version, source=WORKER, key=None):
        data = {f:b"" for f in FILES}
        data["__main__.py"] = source.encode()
        return package(folder, key or self.key, version, data)

    def fetch(self, path, key, floor, token):
        assets = [(self.release / name) for name in (META,SIG,APP)]

        def http(endpoint, limit, auth, binary=False):
            self.assertEqual(auth,"dummy")
            if binary:
                payload = assets[int(endpoint.split("/")[1])-1].read_bytes()
                self.assertLessEqual(len(payload),limit)
                return payload
            return json.dumps(dict(tag_name="runner-v8.3.1", draft=False, prerelease=False,
                              assets=[dict(id=i+1, name=f.name, size=f.stat().st_size)
                                      for i,f in enumerate(assets)]))
        return download(path,key,floor,token,http)

    def check(self):
        return self.runner.check(lambda:"dummy",self.fetch)

    def test_update_subprocess_and_recheck(self):
        old = self.runner.child
        self.assertTrue(self.check())
        self.assertIsNotNone(old.poll())
        self.assertEqual(self.slots.read(),dict(current="8.3.1",previous="8.3.0",floor="8.3.1",pending=False))
        running = self.runner.child
        self.assertIsNone(self.check())
        self.assertIs(running,self.runner.child)
        self.assertIsNone(running.poll())

    def test_startup_failure_rolls_back_and_cannot_replay(self):
        self.make(self.release, "8.3.1", "raise SystemExit(2)")
        self.assertFalse(self.check())
        self.assertTrue(self.runner.healthy("8.3.0"))
        self.assertEqual(self.slots.read()["current"], "8.3.0")
        self.assertIsNone(self.check())
        self.assertEqual(self.slots.read()["floor"], "8.3.1")

    def test_no_readiness_rolls_back(self):
        self.make(self.release, "8.3.1", "import sys; sys.stdin.buffer.read(1)")
        self.runner.timeout = .35
        self.assertFalse(self.check())
        self.assertEqual(self.slots.read()["current"],"8.3.0")

    def test_interrupted_activation(self):
        self.runner.close()
        self.slots.activate(self.slots.stage(self.release,"8.3.0"))
        self.runner.start()
        self.assertEqual(self.slots.read()["current"],"8.3.0")
        self.assertFalse(self.slots.read()["pending"])

    def test_corruption_wrong_key_and_outage_leave_child_alone(self):
        current = self.runner.child
        for name in (SIG, APP, META):
            file = self.release / name
            original = file.read_bytes()
            file.write_bytes(bytes([original[0]^1])+original[1:])
            self.assertIsNone(self.check())
            self.assertIs(current,self.runner.child)
            file.write_bytes(original)
        self.make(self.release,"8.3.1",key=Ed25519PrivateKey.generate())
        self.assertIsNone(self.check())
        self.runner.check(lambda:None)
        self.runner.check(lambda:"dummy",Mock(side_effect=TimeoutError))
        self.assertIs(current,self.runner.child)
        self.assertIsNone(current.poll())

    def test_slot_changed_after_staging(self):
        v = self.slots.stage(self.release,"8.3.0")
        (self.slots.folder / v / APP).write_bytes(b"changed")
        with self.assertRaises(ValueError):
            self.slots.activate(v)

    def test_wrong_tag(self):
        self.make(self.release,"8.3.2")
        self.assertIsNone(self.check())
        self.assertFalse((self.slots.folder / "8.3.2").exists())

    def test_exclusive_lock(self):
        with exclusive(self.root / "test.lock"):
            with self.assertRaises(OSError):
                with exclusive(self.root / "test.lock"):
                    self.fail("second supervisor acquired lock")

    def test_redirect_scope(self):
        with patch("http.client.HTTPSConnection") as conn:
            first, second = Mock(),Mock()
            conn.side_effect = [first,second]
            redirect = first.getresponse.return_value
            redirect.status = 302
            redirect.getheader.return_value = "https://release-assets.githubusercontent.com/item?sig=abc"
            response = second.getresponse.return_value
            response.status = 200
            response.getheader.return_value = "4"
            response.read1.side_effect = [b"data",b""]
            self.assertEqual(github_get("assets/1",4,"test",True),b"data")
            self.assertNotIn("Authorization",second.request.call_args.kwargs["headers"])
            conn.side_effect = [first]
            redirect.getheader.return_value = "https://untrusted.example/item"
            with self.assertRaises(ValueError):
                github_get("assets/1",4,"test",True)

    def test_real_bundle(self):
        package(self.release,self.key,"8.3.1")
        self.assertEqual(self.slots.stage(self.release,"8.3.0"),"8.3.1")
        for invalid in ("../bad","1.1","08.3.0","8.3.0-beta"):
            with self.assertRaises(ValueError):
                version_tuple(invalid)


class History(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name)
        old = engine.CACHE
        self.addCleanup(setattr,engine,"CACHE",old)
        engine.CACHE = self.path
        engine.init_cache()
        self.db = sqlite3.connect(self.path / "fyers_history.sqlite3")
        self.addCleanup(self.db.close)

    def test_bad_data_never_checkpoints_or_blocks_next_symbol(self):
        api = Mock()
        ts = int(datetime.combine(engine.last_close(datetime.now(engine.IST)),datetime.min.time(),engine.IST).timestamp())
        api.history.side_effect = [dict(s="error"), TimeoutError(),
             dict(s="ok",candles=[[ts,10,11,4,float("nan"),100]]),
             dict(s="ok",candles=[[ts,10,11,4,9,100]])]
        symbols = ["3BBLACKBIO","B","C","D"]
        self.assertEqual(engine.sync_history(api,symbols),3)
        self.assertEqual(engine.sync_history(api,symbols[:3]),0)
        self.assertEqual(api.history.call_count,4)
        self.assertEqual(self.db.execute("select symbol from candles").fetchall(),[("D",)])
        self.assertEqual(self.db.execute("select count(*) from sl_retry").fetchone()[0],3)

    def test_cooldown_persists(self):
        api = Mock()
        api.history.return_value = {"code":429}
        with self.assertRaises(engine.Throttled):
            engine.sync_history(engine.RateLimitedAPI(api),["A"])
        with self.assertRaises(engine.Throttled):
            engine.RateLimitedAPI(api).quotes({})
        api.quotes.assert_not_called()

    def test_sqlite_copy_and_v7_profile_are_read_only(self):
        p = self.path / "service.py"
        p.write_text("SERVICE='Test'\nraise Exception('do not import')",encoding="utf8")
        self.assertEqual(service_name(p),"Test")
        dest = self.path / "copy.sqlite3"
        src = self.path / "fyers_history.sqlite3"
        snapshot(src,dest)
        self.db.execute("insert into candles(symbol) values('A')")
        self.db.commit()
        snapshot(src,dest)
        db = sqlite3.connect(dest)
        self.addCleanup(db.close)
        self.assertEqual(db.execute("select count(*) from candles").fetchone()[0],0)
        self.assertEqual(self.db.execute("select count(*) from candles").fetchone()[0],1)

class BuildVersion(unittest.TestCase):
    def test_auto_release(self):
        from version import version
        self.assertEqual(version("8.3.0",21),"8.3.21")
        self.assertGreater(version_tuple(version("8.3.0",10)),version_tuple(version("8.3.0",9)))
        with self.assertRaises(ValueError):
            version("8.3.0",0)
