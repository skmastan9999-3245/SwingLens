import sys,time,tempfile,os,json,unittest,asyncio
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from smart_universe import *
from datetime import timedelta
from unittest.mock import patch,AsyncMock
from strategies import eps_for,contiguous,backtest
class SmartTests(unittest.TestCase):
    def setUp(self):
        self.now=time.time()
        self.names=[f"ST{i:04}" for i in range(5000)]
    def fixture(self, names):
        return {"s":"ok","d":[{"n":f"NSE:{s}-EQ","s":"ok","v":{"lp":110+i/100,"high_price":113,"low_price":100,"prev_close_price":100,"volume":10000+i}} for i,s in enumerate(names)]}
    def test_master_exact(self):
        raw={f"NSE:{s}-EQ":{"tradeStatus":1} for s in self.names}
        raw.update({"NSE:DEAD-EQ":{"tradeStatus":0},"NSE:NIFTY-INDEX":{"tradeStatus":1}})
        self.assertEqual(len(master_symbols(raw)),5000)
        self.assertEqual(len(batches(self.names)),100)
        self.assertEqual(max(map(len,batches(self.names))),50)
    def test_5000_snapshot_and_priority(self):
        rows={}
        for batch in batches(self.names):
            rows.update(quote_rows(self.fixture(batch),set(batch),self.now))
        self.assertEqual(len(rows),5000)
        yesterday=datetime.fromtimestamp(self.now,IST).date()-timedelta(days=1)
        ranked=rank_quotes(rows,{self.names[-1]:[(yesterday,20)]},{self.names[-2]},self.now)
        self.assertEqual(ranked[0]["s"],self.names[-1])
        picks=select(ranked,[],["ST0000","ST0001"],{},self.now)
        self.assertEqual(len(set(picks)),100)
        self.assertIn(self.names[-1],picks)
        self.assertIn(self.names[-2],picks)
        fresh=select(list(reversed(ranked)),picks,["ST0000","ST0001"],dict.fromkeys(picks,self.now),self.now+600)
        self.assertEqual(set(picks),set(fresh))
        rotated=select(list(reversed(ranked)),picks,["ST0000","ST0001"],dict.fromkeys(picks,self.now),self.now+7000)
        self.assertLessEqual(len(set(rotated)-set(picks)),10)
        self.assertIn("ST0000",rotated)
        self.assertEqual(len(rank_quotes(rows,{},set(),self.now+901)),0)
    def test_budget_restart_and_pause(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"ledger.json"
            b=Budget(path,"2026-12-29")
            for _ in range(38*100):self.assertTrue(b.reserve("quotes"))
            for _ in range(40):self.assertTrue(b.reserve("screeners"))
            self.assertFalse(b.reserve("screeners"))
            b=Budget(path,"2026-12-29")
            self.assertEqual(b.state["quotes"],3800)
            for _ in range(200):self.assertTrue(b.reserve("quotes"))
            self.assertFalse(b.reserve("quotes"))
            b.pause();self.assertFalse(Budget(path,"2026-12-29").reserve("screeners"))
            self.assertTrue(Budget(path,"2026-12-30").reserve("quotes"))
    def test_quote_errors(self):
        r=self.fixture(["ST0001","ST0002"]);r["d"][1]["s"]="error"
        self.assertEqual(list(quote_rows(r,{"ST0001","ST0002"},self.now)),["ST0001"])
        self.assertEqual(quote_rows({"s":"error"},set(),self.now),{})
    def test_screener(self):
        conf={"s":"ok","data":{"universes":[{"id":"cs001","name":"All Stocks"}],"screeners_standard":[{"id":"high_volume_breakout","name":"High breakout","category":"Breakout with Volume","supported_params":["universe","timeframe"],"allowed_timeframes":["t0"]}]}}
        self.assertEqual(screener_spec(conf),{"screener_id":"high_volume_breakout","universe":"cs001","timeframe":"t0"})
        response={"s":"ok","data":{"last_update_time":int(self.now),"header":[{"unique_key":"symbolticker"}],"body":[["NSE:ST0001-EQ"],["BSE:ST0002-EQ"]]}}
        self.assertEqual(screener_symbols(response,self.now),{"ST0001"})
        self.assertEqual(screener_symbols(response,self.now+901),set())
    def test_rate_limit_fail_closed(self):
        async def check():
            with tempfile.TemporaryDirectory() as tmp:
                u=Universe({"symbols":["ST0000"]});u.budget=Budget(Path(tmp)/"q.json")
                with patch("smart_universe.SPACING",0):
                    self.assertIsNone(await u.call("quotes",lambda:{"code":429,"s":"error"}))
                    self.assertTrue(u.budget.state["paused"])
                    self.assertIsNone(await u.call("quotes",lambda:self.fail("must not send after rate limit")))
        asyncio.run(check())
    def test_no_cross_gap_signal(self):
        a=[dict(t=300*i,o=100,h=101,l=99,c=100,v=100) for i in range(31)]
        a[20].update(c=102,h=103,v=200);a[21].update(h=115)
        self.assertTrue(contiguous(a))
        self.assertEqual(len(backtest({"X":a},{},15,require_contiguous=True)),1)
        for b in a[15:]:b["t"]+=300
        self.assertFalse(contiguous(a))
        self.assertEqual(backtest({"X":a},{},15,require_contiguous=True),[])
    def test_stale_signal_and_rotation(self):
        import server
        with patch.object(server,"LIVE",True),patch.object(server,"MODE","fyers"),patch.object(server,"SMART",False):
            h=server.Hub()
            now=int(time.time())
            h.feed_state(["ST1"],"FYERS receiving ticks")
            h.apply(f"Q,ST1,{now},100,500,99")
            h.lens.update([dict(s="ST1",signal="2025-01-01",entry=None)])
            h.apply(f"Q,ST2,{now},800,500,99")
            def row():
                matches=h.snapshot()["lens"]["rows"]
                self.assertEqual([r["s"] for r in matches],["ST1"])
                return matches[0]
            self.assertTrue(row()["live"])
            self.assertEqual(row()["price"],100)
            h.feed_state([],"FYERS rotating shortlist")
            self.assertFalse(row()["live"])
            self.assertIsNone(row()["price"])
            h.feed_state(["ST1"],"FYERS receiving ticks")
            h.apply(f"Q,ST1,{now-61},100,500,99")
            self.assertFalse(row()["live"])
            self.assertIsNone(row()["price"])
    def test_push_latest_active_prices(self):
        import server
        async def check():
            with patch.object(server,'LIVE',True),patch.object(server,'MODE','fyers-smart'):
                h=server.Hub()
                with patch.object(server,'hub',h):
                    h.feed_state(['A','B'],'FYERS receiving ticks')
                    feed=server.frames(h)
                    self.assertIn('lens',json.loads(await anext(feed)))
                    now=int(time.time())
                    h.apply(f'Q,A,{now},100,1,100')
                    h.apply(f'Q,A,{now},102,2,100')
                    h.apply(f'Q,B,{now-100},99,1,100')
                    h.apply(f'Q,C,{now},101,1,100')
                    packet=json.loads(await asyncio.wait_for(anext(feed),.8))
                    self.assertEqual(packet['ticks'],[['A',now,102]])
                    await feed.aclose()
                    self.assertFalse(h.listeners)
        asyncio.run(check())
    def test_chart_pages_keep_strategy_history_intact(self):
        from ema20 import Lens
        from types import SimpleNamespace
        async def check():
            day=datetime.now(IST).replace(hour=0,minute=0,second=0,microsecond=0)
            def bar(n,c=101):
                return [str((day-timedelta(days=n)).date()),100,110,98,c,45]
            def wire(n,c=101):
                return [int((day-timedelta(days=n)).timestamp()),*bar(n,c)[1:]]
            data=[bar(344),bar(343)]
            req=AsyncMock(return_value={'s':'ok','candles':[wire(343),wire(344),wire(400),wire(400),wire(480)]})
            lens=SimpleNamespace(chart_archive={},chart_lock=asyncio.Lock(),api=SimpleNamespace(history=None),request=req)
            async def get(before,interval='D'):
                return await Lens.chart_history(lens,'TEST',data,interval,before)
            first=await get(data[0][0])
            self.assertEqual([b[:6] for b in first['bars']],[bar(480),bar(400),*data])
            self.assertEqual(data,[bar(344),bar(343)])
            self.assertEqual(first,await get(data[0][0]))
            self.assertEqual(first['bars'][0][0],(await get('','W'))['bars'][0][0])
            self.assertEqual(req.await_count,1)
            req.return_value={'s':'ok','candles':[wire(480,105),wire(600)]}
            bad=await get(bar(480)[0])
            self.assertTrue(bad['historyNote'])
            self.assertEqual(bad['bars'],first['bars'])
            req.return_value={'s':'ok','candles':[wire(480),wire(600)]}
            self.assertEqual((await get(bar(480)[0]))['bars'][0][:6],bar(600))
            data[0]=bar(344,103)
            self.assertEqual(len((await get(''))['bars']),2)
        asyncio.run(check())
    def test_chart_intervals_and_saved_marks(self):
        import server
        from ema20 import chart_bars
        from datetime import datetime
        start=int(datetime(2026,12,30,9,15,tzinfo=IST).timestamp())
        ticks=[[start+60*i,101,102+i,98,101+i,7] for i in range(6)]
        bars=chart_bars(ticks,'5')
        self.assertEqual(bars[0][:6],['2026-12-30 09:15',101,106,98,105,35])
        self.assertEqual(bars[1][0],'2026-12-30 09:20')
        self.assertEqual(len(chart_bars([['2026-12-28',100,110,95,104,10],['2026-12-29',104,111,99,108,14]],'W')),1)
        async def check():
            with tempfile.TemporaryDirectory() as dest,patch.object(server,'DATA',Path(dest)),patch.object(server,'MODE','fyers-smart'):
                source=server.Hub()
                source.lens.universe({'Small':['ABC'],'Mid':['XYZ']})
                with patch.object(server,'hub',source):
                    item={'type':'line','points':[['2026-12-28',100],['2026-12-29',103]],'color':'#443322'}
                    req=AsyncMock()
                    req.body.return_value=json.dumps({'version':0,'items':[item]}).encode()
                    self.assertEqual((await server.save_drawings(req,'ABC','D'))['version'],1)
                    self.assertEqual((await server.drawings('ABC','D'))['items'],[item])
                    self.assertFalse((await server.drawings('ABC','5'))['items'])
                    self.assertFalse((await server.drawings('XYZ','D'))['items'])
                    self.assertEqual((await server.save_drawings(req,'ABC','D')).status_code,409)
        asyncio.run(check())
    def test_prime_universe(self):
        async def check():
            u=Universe({"symbols":["ST0000"]},True)
            with patch("smart_universe.load_master",return_value=self.names+["TOO_MANY"]):
                await u.master()
            self.assertEqual(len(u.selected),5000)
            self.assertEqual(u.master_total,5001)
        asyncio.run(check())
if __name__=="__main__":unittest.main()
