import sys,time,tempfile,os,json,unittest,asyncio
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from smart_universe import *
from datetime import timedelta
from unittest.mock import patch,AsyncMock
from strategies import eps_for,contiguous,backtest
class SmartTests(unittest.TestCase):
    def test_vali_corrections(self):
        import vali
        b=[[str(i+100),105,110,100,106,500000] for i in range(40)]
        b[18]=['118',110,120,105,116,500000]
        b[25]=['125',125,150,123,148,500000]
        for i in range(26,39):
            b[i]=[str(100+i),132,138,128,135,500000]
        b[-1]=['139',125,128,121,123,500000]
        def scan():
            return vali.corrections({'X':b+[['140',70,90,55,75,500000]]},'139')
        p=scan()[0]['p']
        self.assertEqual((p['stage'],p['trigger']),('Swing high retest',120))
        self.assertNotIn('entry',p)
        b[-1]=['139',104,108,98,103,500000]
        self.assertEqual(scan()[0]['p']['stage'],'Support sweep')
        b[-1][4]=99
        self.assertFalse(scan())
        b[-1][4]=103
        b[-1][3]=80
        self.assertFalse(scan())

    def test_vali_closed_ema(self):
        import vali
        b=[[str(i),100,101,99,100,10] for i in range(205)]
        self.assertIsNone(vali.ema_context(b[:19]))
        self.assertEqual(vali.ema_context(b[:199])['trend'],'200 unavailable')
        b[-2][4]=95
        self.assertEqual(vali.ema_context(b[:-1])['event']['name'],'EMA20 crossed below 50')
        b[-1][4]=110
        e=vali.ema_context(b)
        self.assertEqual(e['trend'],'20 > 50 > 200')
        self.assertEqual(e['event']['name'],'EMA20 crossed above 50')
        self.assertEqual(vali.ema_context(b[-30:])['event']['name'],'EMA20 reclaim')
        self.assertIsNone(vali.ema_context(b+[[str(i),110,110,110,110,1] for i in range(11)])['event'])

    def test_fakeout_warnings(self):
        import fakeouts as f
        from types import SimpleNamespace
        bars=[[str(i),100,102,98,100,100] for i in range(30)]
        last=['30',102,106,97,99,200]
        sweep=f.detect(bars+[last])
        self.assertEqual(sweep['kind'],'Resistance sweep')
        self.assertEqual(sweep['level'],102)
        self.assertIsNone(f.detect(bars+[['30',100,106,99,105,100]]))
        self.assertEqual(f.detect(bars+[['30',98,103,95,102,100]])['kind'],'Support sweep reclaimed')
        self.assertEqual(f.detect(bars+[['30',100,106,99,105,100],['31',105,105,99,100,120]])['kind'],'Failed breakout')
        self.assertEqual(f.detect(bars+[['30',100,101,94,95,100],['31',95,101,95,100,120]])['kind'],'Breakdown reclaimed')
        trend=[[str(i),113,115,112,114,100] for i in range(30)]
        trend[10][3]=100
        trend[20][3]=105
        trend[-1]=['29',111,112,106,107,120]
        self.assertEqual(f.detect(trend+[['30',109,110,105,106,120]])['kind'],'Trendline rejection')
        plan=dict(s='A',entry=100,opened='20')
        state=dict(asof='29',generation=1,rows=[plan])
        lens=SimpleNamespace(ready=True,last='29',geetha_generation=1,rows=[plan],geetha=state,breakout=state,
                             vali_feed=dict(state,rows=[dict(s='A',p=plan)]),
                             fakeout_state=((1,'29'),{},dict(A=sweep)))
        self.assertFalse(f.snapshot(lens,{},'30',True))
        quotes=dict(A=dict(live=True,price=99))
        self.assertFalse(f.snapshot(lens,quotes,'30',False))
        hit=f.snapshot(lens,quotes,'30',True)['A']
        self.assertTrue(hit['provisional'])
        self.assertEqual([mode for mode,opened in hit['plans']],['ema','geetha','breakout','vali'])
        self.assertEqual(plan,dict(s='A',entry=100,opened='20'))
        lens.geetha_generation+=1
        self.assertFalse(f.snapshot(lens,quotes,'30',True))

    def test_vali_cycle(self):
        import vali
        rows=[]
        def bar(h,l,c):
            rows.append([f'{len(rows):04}',c,h,l,c,1000000])
        for _ in range(210):bar(101,99,100)
        for high in (130,140,150,160):
            bar(high,high-6,high-1)
            for _ in range(5):bar(high-1,high-8,high-3)
        for _ in range(70):bar(125,116,120)
        bar(162,153,159)
        for _ in range(4):bar(159,154,156)
        self.assertFalse(list(vali.bases(rows,1)))
        bar(159,154,156)
        p=list(vali.bases(rows,1))[0][1]
        self.assertEqual((p['baseNo'],p['stage'],p['trigger']),(5,'Watching',154))
        phases=vali.structure(rows,p['day'],p['peakDay'],p['run'][0][0])
        self.assertEqual([z['number'] for z in phases[0]['bases']],[1,2,3,4,5])
        for _ in range(2):bar(108,100,104)
        bar(130,107,126)
        for _ in range(5):bar(128,121,125)
        self.assertEqual(list(vali.bases(rows,1))[0][1]['baseNo'],1)

        snap = vali.chart_cycles(rows, rows[-1][0], lambda d: None)
        self.assertEqual([z['number'] for z in snap['zones']], [1,2,3,4,5,1])
        self.assertEqual(snap['resets'], [[rows[-7][0],104]])
        self.assertFalse(snap['trades'])

    def test_vali_phase_history(self):
        import vali
        rows=[]
        def add(o,h,l,c,v=1000000):
            rows.append([str(len(rows)).zfill(3),o,h,l,c,v])
        for i in range(40):add(100,101,99,100)
        add(101,130,100,129,2000000)
        for i in range(5):add(127,129,122,128)
        add(123,126,120,125)
        add(123,125,121,124)
        add(125,140,124,138,3000000)
        for i in range(5):add(138,139,133,137)
        add(133,136,132,134)
        add(134,138,133,137)
        add(138,167,137,165,3000000)
        add(165,166,159,161)
        filing=dict(quarter='001',filed='010',eps=1,salesYoY=10,profitYoY=15)
        snap=vali.chart_cycles(rows,'056',lambda d:filing)
        self.assertEqual(snap['zones'][0]['reversal'],'048')
        self.assertEqual(snap['trades'][0]['ended'],'056')
        self.assertEqual(snap['trades'][0]['entry'],123)
        self.assertFalse(vali.chart_cycles(rows,'055',lambda d:filing)['trades'])
        self.assertFalse(vali.chart_cycles(rows,'056',lambda d:dict(filing,filed=d))['trades'])
        legs=vali.structure(rows,'054','048','039')
        self.assertEqual(legs,vali.structure(rows[:55],'054','048','039'))
        zones=legs[0]['bases']
        self.assertEqual([(z['number'],z['low'],z['high']) for z in zones],[(1,122,130),(2,133,140)])
        self.assertEqual(zones[0]['end'],'045')
        self.assertEqual(zones[0]['sweep'],'046')
        self.assertEqual(legs[0]['early']['level'],101)
        self.assertFalse(vali.early_break(rows,41))
        self.assertEqual(vali.candidates({'A':rows},'057')[1][0]['_prior'],[('046','056')])
        for i in range(7):add(130,132,120,128)
        add(128,155,125,151,3e6)
        add(152,153,138,140)
        phases=vali.structure(rows,'066','065')
        self.assertEqual([x['name'] for x in phases],['Rally','Correction','Recovery','Pullback'])
        self.assertTrue(phases[1]['zone'])
        for leg in phases:
            for d,v in leg['points']:
                self.assertIn(v,rows[int(d)][2:4])

    def test_vali_late_quote_does_not_exit(self):
        import server
        with patch.object(server,'LIVE',True),patch.object(server,'MODE','fyers'):
            h=server.Hub()
            h.feed_state(['TEST'],'FYERS receiving ticks')
            h.lens.rows=[dict(s='TEST',signal='2025-01-01',opened='2025-01-02',entry=100,stop=92,target=135)]
            with patch.object(h.lens,'record_exit') as exit:
                now=int(time.time())
                h.apply(f'Q,TEST,{now-90},89,10,100')
                exit.assert_not_called()
                h.apply(f'Q,TEST,{now},89,10,100')
                exit.assert_called_once()

    def test_vali_monitor(self):
        import vali
        from types import SimpleNamespace
        from datetime import date
        rows=[]
        def add(o,h,l,c,v=1000000):
            rows.append([(date(2026,1,1)+timedelta(days=len(rows))).isoformat(),o,h,l,c,v])
        for _ in range(40):add(100,101,99,100)
        add(101,130,100,129)
        rally=vali.candidates(dict(A=rows),rows[-1][0])[1][0]['p']
        self.assertEqual(rally['stage'],'Rally')
        self.assertNotIn('entry',rally)
        for _ in range(5):add(127,129,122,128)
        self.assertEqual(vali.candidates(dict(A=rows),rows[-1][0])[1][0]['p']['baseNo'],1)
        add(121,126,120,124)
        day=rows[-1][0]
        add(123,125,122,124)
        add(124,129,123,128)
        checked,items=vali.candidates(dict(A=rows,B=rows[:42]),day)
        self.assertEqual(checked,1)
        p=items[0]['p']
        self.assertEqual((p['stage'],p['baseNo'],p['trigger']),('Sweep',1,122))
        self.assertNotIn('entry',p)
        self.assertNotIn('reversalDay',vali.replay(rows[:-1],46,p))
        t=vali.replay(rows,46,p)
        self.assertEqual(t['reversalDay'],rows[-1][0])
        self.assertEqual(t['entry'],123)
        self.assertAlmostEqual(t['stop'],113.16)
        self.assertAlmostEqual(t['target'],166.05)
        f=dict(quarter='2025-12-31',filed='2026-02-01',eps=1,salesYoY=10,profitYoY=15)
        self.assertFalse(vali.eligible(dict(f,filed=day),day))
        async def run():
            lens=SimpleNamespace(ready=True,last=rows[-1][0],geetha_generation=1,
                                 caps=['A','B','C'],hist=dict(A=rows,B=rows,C=rows))
            lookup=AsyncMock(side_effect=[dict(financial=f),dict(financial=dict(f,eps=0)),dict(financial={})])
            task=asyncio.create_task(vali.monitor(lens,lookup))
            try:
                for _ in range(100):
                    if getattr(lens,'vali_feed',{}).get('done')==3:break
                    await asyncio.sleep(.01)
                self.assertEqual(lens.vali_feed['checked'],3)
                previews=lens.vali_feed['technical']
                self.assertEqual([r['p']['watchOnly'] for r in previews],['Quality filter failed','Financial data unavailable'])
                for row in previews:
                    self.assertNotIn('entry',row['p'])
                    self.assertNotIn('target',row['p'])
                    self.assertEqual(row['p']['trigger'],122)
                self.assertEqual([r['s'] for r in lens.vali_feed['rows']],['A'])
            finally:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)
        asyncio.run(run())
        add(124,170,111,125)
        self.assertEqual(vali.replay(rows,46,p)['reason'],'SL hit')

    def test_interactive_option_reads(self):
        import ema20 as e
        from unittest.mock import Mock
        async def exercise():
            prime=e.Lens(True)
            prime.replay_api=Mock()
            prime.replay_api.history.return_value={'s':'ok'}
            async with prime.lock:
                result=await asyncio.wait_for(prime.option_read('history',{'symbol':'TEST'}),2)
            self.assertEqual(result['s'],'ok')
            self.assertEqual(prime.data_budget()['used'],1)
            prime.data_cap=1
            with self.assertRaises(e.Pause):await prime.option_read('optionchain',{})
            prime.replay_api.optionchain.assert_not_called()
            with self.assertRaises(ValueError):await prime.option_read('place_order',{})
        with tempfile.TemporaryDirectory() as folder,patch.object(e,'DATA',Path(folder)):
            asyncio.run(exercise())

    def test_replay_lane(self):
        import ema20 as e,threading
        from unittest.mock import Mock
        async def exercise():
            prime=e.Lens(True)
            # Hold the scanner exactly as a slow quote call would.
            async with prime.lock:
                r=await asyncio.wait_for(prime.request(lambda data:{'s':'ok'},{},replay=True),2)
                self.assertEqual(r['s'],'ok')
            release=threading.Event()
            def slow(data):
                release.wait(3)
                return {'code':-429}
            prime.replay_timeout=.6
            try:
                with self.assertRaisesRegex(e.Pause,'Waiting for FYERS timed out'):
                    await prime.request(slow,{},replay=True)
                api=Mock()
                with self.assertRaisesRegex(e.Pause,'still pending'):
                    await prime.request(api,{},replay=True)
                api.assert_not_called()
            finally:release.set()
            with self.assertRaisesRegex(e.Pause,'rate limit'):await prime.replay_job
            self.assertEqual(prime.data_budget()['used'],2)
            self.assertGreater(prime.paused,time.time())
            standard=e.Lens(False)
            standard.replay_timeout=.05
            async with standard.lock:
                with self.assertRaisesRegex(e.Pause,'Waiting for Runner timed out'):
                    await standard.request(api,{},replay=True)
            await asyncio.sleep(.01)
            api.assert_not_called()
        with tempfile.TemporaryDirectory() as folder,patch.object(e,'DATA',Path(folder)):
            asyncio.run(exercise())

    def test_plan_data_budget_and_gamma_reserve(self):
        import ema20 as e
        from unittest.mock import Mock
        async def exercise(folder):
            quota=folder/'ema-budget.json'
            today=str(e.datetime.now(e.IST).date())
            quota.write_text(json.dumps(dict(date=today,count=4200)))
            api=Mock(return_value={'s':'ok'})
            standard=e.Lens(False)
            with self.assertRaises(e.Pause):await standard.request(api,{})
            api.assert_not_called()
            await standard.request(api,{},replay=True)
            self.assertEqual(standard.data_budget()['used'],4201)
            for _ in range(10):await standard.request(api,{},replay=True,expired=True)
            with self.assertRaises(e.Pause):await e.Lens(False).request(api,{},replay=True,expired=True)
            self.assertEqual(standard.data_budget()['expiredLeft'],0)
            prime=e.Lens(True)
            await prime.request(api,{},replay=True,expired=True)
            self.assertEqual(prime.data_budget()['used'],4212)
            self.assertEqual(prime.data_budget()['mode'],'Prime')
            quota.write_text(json.dumps(dict(date=today,count=42000)))
            with self.assertRaises(e.Pause):await prime.request(api,{})
            await prime.request(api,{},replay=True)
            quota.write_text(json.dumps(dict(date=today,count=43000)))
            with self.assertRaises(e.Pause):await prime.request(api,{},replay=True)
            quota.write_text(json.dumps(dict(date='2001-01-01',count=43000,expired=10)))
            api.return_value={'code':-429}
            with self.assertRaises(e.Pause):await prime.request(api,{},replay=True)
            self.assertEqual(prime.data_budget()['used'],1)
            api.reset_mock()
            with self.assertRaises(e.Pause):await prime.request(api,{},replay=True)
            api.assert_not_called()
        with tempfile.TemporaryDirectory() as folder,patch.object(e,'DATA',Path(folder)),patch('asyncio.sleep',new_callable=AsyncMock):
            asyncio.run(exercise(Path(folder)))

    def test_declining_pullback(self):
        import breakout
        bars=[[str(i),100,102,99,101,1000] for i in range(12)]
        bars.extend([[str(i+12),h-2,h,h-5,h-3,v] for i,(h,v) in enumerate(
            [(115,1200),(130,3000),(126,300),(124,300),(122,300),(120,300)])])
        line=breakout.pullback('TEST','Small',bars)
        self.assertEqual(line['pivot'],117.5)
        self.assertIsNone(line['lines'][0][2])
        for v,stage in [(300,'Price Break'),(5000,'Breakout')]:
            p=breakout.setup('TEST','Small',bars+[['18',117,120,116,119,v]])
            self.assertEqual(p['pivot'],line['pivot'])
            self.assertEqual(p['stage'],stage)
        bars[-1][5]=10000
        self.assertIsNone(breakout.pullback('TEST','Small',bars))

    def test_live_breakout_journal(self):
        import breakout
        from datetime import datetime,date
        from market_common import IST
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as folder:
            journal=breakout.LiveJournal(Path(folder)/'live.json')
            rows=[[str(date(2026,1,1)+timedelta(days=i)),99,100,98,99,100] for i in range(100)]
            rows[-1][4]=99.8
            rows[-1][0]='2026-12-31'
            async def ready():
                lens=SimpleNamespace(ready=True,last='2026-12-31',geetha_generation=1,
                    caps={'ABC':'Small','MISS':'Small'},hist={'ABC':rows},breakout_live=journal)
                state=breakout.snapshot(lens)
                await lens.breakout_task
                self.assertEqual(state['missing'],1)
                self.assertEqual(state['watching'][0]['stage'],'Breakout Soon')
                self.assertEqual(lens.breakout_triggers['ABC'][0]['kind'],'Tight range')
                t=datetime(2027,1,1,10,30,tzinfo=IST).timestamp()
                breakout.observe(lens,'ABC',t,101,300,t+61)
                self.assertFalse(journal.events)
                breakout.observe(lens,'ABC',t,100,100,t)
                self.assertFalse(journal.events)
                breakout.observe(lens,'ABC',t+1,101,300,t+1)
                self.assertEqual(journal.events['ABC']['tick'],t+1)
                self.assertEqual(journal.events['ABC']['volume'],3)
                self.assertNotIn('signal',journal.events['ABC'])
                breakout.observe(lens,'ABC',t+2,99,400,t+2)
                breakout.observe(lens,'ABC',t+3,102,500,t+3)
                self.assertEqual(journal.events['ABC']['close'],101)
                # Reconciliation and restart preserve observation without turning it into entry.
                lens.last='2027-01-01'
                lens.geetha_generation+=1
                rows.append(['2027-01-01',99,102,98,101.9,140])
                state=breakout.snapshot(lens)
                await lens.breakout_task
                self.assertEqual(state['rows'][0]['stage'],'Breakout')
                await journal.flush()
                restored=breakout.LiveJournal(journal.path)
                self.assertEqual(restored.events,journal.events)
                closed=datetime(2027,1,1,19,41,tzinfo=IST).timestamp()
                self.assertIsNone(restored.session(closed))
                self.assertEqual(restored.day,'2027-01-01')
                monday=datetime(2027,1,4,9,15,tzinfo=IST).timestamp()
                self.assertEqual(restored.session(monday),'2027-01-04')
                self.assertFalse(restored.events)
                await restored.flush()
            asyncio.run(ready())

    def test_closed_session_crossings_without_live_ticks(self):
        import breakout
        from types import SimpleNamespace
        prior=[[f'2026-12-{i:02}',99,100,98,99,100] for i in range(1,21)]
        day='2026-12-21'
        histories={'TOUCH':prior+[[day,99,104,96,98,180]],'EQUAL':prior+[[day,99,100,96,98,180]],
                   'CONFIRM':prior+[[day,99,102,98,101.9,140]],'STALE':prior,
                   'SHORT':prior[-7:]+[[day,99,105,96,98,180]],
                   'GAP':prior[:-1]+[[day,99,105,96,98,180]]}
        async def check():
            lens=SimpleNamespace(ready=True,last=day,geetha_generation=1,
                caps={s:'Small' for s in histories},hist=histories)
            state=breakout.snapshot(lens)
            await lens.breakout_task
            self.assertEqual(state['missing'],2)
            self.assertEqual({p['s']:p['reason'] for p in state['historyProblems']},
                {'STALE':'Stale close','SHORT':'Fewer than 16 candles'})
            recovered={p['s']:p for p in state['closedCrossings']}
            self.assertEqual(set(recovered),{'TOUCH','CONFIRM'})
            failed=recovered['TOUCH']
            self.assertEqual((failed['pivot'],failed['sessionHigh'],failed['close'],failed['volume']),(100,104,98,1.8))
            self.assertEqual(failed['evidence'],'daily-high')
            self.assertNotIn('tick',failed)
            self.assertNotIn('entry',failed)
            self.assertNotIn('signal',failed)
            self.assertEqual(state['rows'][0]['s'],'CONFIRM')
            self.assertEqual(state['rows'][0]['stage'],'Breakout')
            # Rebuild from completed history, including after restart.
            lens.geetha_generation+=1
            state=breakout.snapshot(lens)
            await lens.breakout_task
            self.assertEqual({p['s'] for p in state['closedCrossings']},{'TOUCH','CONFIRM'})
        asyncio.run(check())

    def test_period_breakout_at_close_only(self):
        from datetime import date
        from period_replay import calculate
        for tf in ('W','M'):
            def day(i):
                return date(2022,1,3)+timedelta(weeks=i) if tf=='W' else date(2022+i//12,i%12+1,1)
            rows=[[str(day(i)),99,100,98,99,100] for i in range(35)]
            rows.append([str(day(35)),99,102,98,101.9,155])
            def calc(now):
                return calculate('ABC','Mid',rows,tf,str(now),now,'breakout',{})
            forming=calc(day(35))
            self.assertEqual(len(forming['bars']),35)
            self.assertFalse(any(r.get('signal') for r in forming['records']))
            ready=calc(day(36))
            self.assertEqual(ready['active']['stage'],'Breakout')
            self.assertNotIn('entry',ready['active'])
            rows.append([str(day(36)),101,102,97,98,100])
            exit=next(x for x in calc(day(37))['records'] if x.get('entry'))
            self.assertEqual(exit['entry'],101)
            self.assertEqual(exit['day'],str(day(36)))
            self.assertEqual(exit['stop'],98)
        source=[['2026-12-28',10,13,9,11,50],['2026-12-31',11,14,10,13,70],['2027-01-01',13,16,12,15,100]]
        x=calculate('A','Mid',source,'M','2026-12-31',date(2027,1,1),'breakout',{})
        self.assertEqual(x['bars'][0][:6],['2026-12-28',10,14,9,13,120])
        self.assertEqual(len(x['bars']),1)
        self.assertFalse(calculate('A','Mid',source,'W','2026-12-31',date(2027,1,1),'geetha',{})['bars'])

    def test_quarterly_facts_and_sector(self):
        import strength as f
        row=dict(symbol='TEST',qe_Date='30-Sep-2026',broadcast_Date='15-Nov-2026 12:00:00',
                 xbrl='https://nsearchives.nseindia.com/filing.xml',consolidated='Consolidated')
        self.assertFalse(f.eligible([row],'TEST','2026-11-15'))
        self.assertFalse(f.eligible([dict(row,revised_Date='18-Nov-2026')],'TEST','2026-11-17'))
        self.assertTrue(f.eligible([row],'TEST','2026-11-16'))
        variant=dict(symbol='TEST',qeDate='30-Sep-2026',broadcastDate='15-Nov-2026',
                     xbrl_file=row['xbrl'],consolidated='CONSOLIDATED ')
        self.assertTrue(f.eligible([variant],'TEST','2026-11-16'))
        self.assertFalse(f.eligible([dict(variant,revisedDate='18-Nov-2026')],'TEST','2026-11-17'))
        self.assertFalse(f.eligible([dict(row,xbrl='https://example.com/bad')],'TEST','2026-11-16'))
        xml=b"""<xbrl><unit id="r"><measure>iso4217:INR</measure></unit>
          <context id="q"><period><startDate>2026-07-01</startDate><endDate>2026-09-30</endDate></period></context>
          <context id="y"><period><startDate>2026-04-01</startDate><endDate>2026-09-30</endDate></period></context>
          <RevenueFromOperations contextRef="q" unitRef="r">110</RevenueFromOperations>
          <RevenueFromOperations contextRef="y" unitRef="r">510</RevenueFromOperations>
          <ProfitLossForPeriod contextRef="q" unitRef="r">23</ProfitLossForPeriod></xbrl>"""
        data=f.facts(xml)
        self.assertEqual(data['2026-09-30']['sales'],110)
        self.assertNotIn('score',f.metrics(data,'2026-09-30',100))
        data['2025-09-30']=dict(sales=100,pat=20)
        self.assertEqual(f.metrics(data,'2026-09-30',100)['score'],100)
        data['2025-09-30']['pat']=-20
        self.assertNotIn('score',f.metrics(data,'2026-09-30',100))
        h={s:[[f'2026-12-{i:02}',0,0,0,100+(i-1)*int(s in 'ABCD')] for i in range(1,22)] for s in 'ABCDEFGHI'}
        r=f.sectors(h,{s:'Pharma' for s in 'ABCD'},'2026-12-21')
        self.assertEqual(r['A']['peers'],3)
        self.assertTrue(r['A']['strong'])
        self.assertNotIn('E',r)

    def test_replay_warmup_matches_anchor(self):
        from types import SimpleNamespace
        from unittest.mock import Mock
        from geetha import prior_sessions
        anchor=['2026-01-01',10,11,9,10,100]
        warm=[['2025-01-01',9,10,8,9,200]]
        older=Mock(return_value=warm)
        lens=SimpleNamespace(archive=SimpleNamespace(older=older))
        for _ in range(2):
            self.assertEqual(asyncio.run(prior_sessions(lens,'TEST',anchor)),warm)
        self.assertEqual(older.call_count,1)
        older.return_value=[]
        self.assertEqual(asyncio.run(prior_sessions(lens,'TEST',anchor[:-1]+[200])),[])
        self.assertEqual(older.call_count,2)

    def test_breakout_stocks_daily_and_replay(self):
        import breakout
        from datetime import date,timedelta
        rows=[]
        def add(o,h,l,c,v=100):
            rows.append([str(date(2025,1,1)+timedelta(days=len(rows))),o,h,l,c,v])
        for i in range(100):add(99,100,98,99)
        add(99,100,98,99.8)
        soon=breakout.replay('ABC','Small',rows)[0]
        self.assertEqual(soon['stage'],'Breakout Soon')
        self.assertNotIn('entry',soon)
        add(99,102,98,101.9,139)
        self.assertIsNone(breakout.setup('ABC','Small',rows))
        rows[-1][-1]=140
        trigger=breakout.replay('ABC','Small',rows)[0]
        self.assertEqual(trigger['pivot'],100)
        self.assertEqual(trigger['stage'],'Breakout')
        self.assertNotIn('entry',trigger)
        add(101,104,100,103)
        add(103,105,100,104)
        plan=breakout.replay('ABC','Small',rows,False)[0]
        self.assertEqual(plan['stage'],'Retest')
        self.assertEqual((plan['entry'],plan['stop'],plan['target']),(101,98,107))
        self.assertEqual(plan,breakout.replay('ABC','Small',rows)[0])
        add(101,102,96,97)
        for _ in range(130):add(99,100,98,99)
        events=breakout.replay('ABC','Small',rows)[1]
        event=next(p for p in events if p.get('opened'))
        self.assertEqual(event['price'],98)
        self.assertEqual(event['signal'],trigger['signal'])
        self.assertEqual(event['day'],rows[104][0])
        self.assertTrue(all(r['review']>=r['asof'] for r in events))

    def test_breakout_scan_uses_closed_bars(self):
        import breakout
        from types import SimpleNamespace
        async def check():
            rows=[[f'2026-01-{i:02}',99,100,98,99,100] for i in range(1,21)]
            rows.append(['2026-01-21',99,103,98,102,200])
            lens=SimpleNamespace(ready=True,last='2026-01-20',geetha_generation=1,
                caps={'TEST':'Mid','MISS':'Small'},hist={'TEST':rows})
            state=breakout.snapshot(lens)
            await lens.breakout_task
            self.assertTrue(state['complete'])
            self.assertEqual(state['missing'],1)
            self.assertEqual(state['rows'],[])
            lens.last='2026-01-21'
            state=breakout.snapshot(lens)
            await lens.breakout_task
            self.assertEqual(state['rows'][0]['s'],'TEST')
            rows.append(['2026-01-22',101,104,100,102,120])
            lens.geetha_generation+=1
            state=breakout.snapshot(lens)
            await lens.breakout_task
            plan=state['rows'][0]
            self.assertEqual((plan['entry'],plan['stop'],plan['target'],plan['third']),(101,98,107,110))
            from ema20 import Lens
            from market_common import IST
            import datetime
            lens.sessions={'Mid':lens.last}
            lens.selected=['TEST']
            lens.rows=[]
            stamp=datetime.datetime(2026,1,22,12,tzinfo=IST).timestamp()
            Lens.daily_tick(lens,'TEST',stamp,101,108,99,107,200)
            self.assertEqual(plan['partial'],'2026-01-22')
            for _ in range(2):Lens.daily_tick(lens,'TEST',stamp,101,108,97,98,250)
            self.assertEqual(state['rows'],[])
            self.assertEqual([e['price'] for e in state['exits']],[98])
            rows[-1]=['2026-01-22',105,106,104,105,100]
            lens.geetha_generation+=1
            state=breakout.snapshot(lens)
            await lens.breakout_task
            self.assertFalse(state['rows'] or state['exits'])
        asyncio.run(check())

    def test_ema_archive_peers_and_exit(self):
        from ema20 import archive_replay
        from nse_archive import Archive
        from datetime import date,timedelta
        members=['TEST']+[f'PEER{i}' for i in range(9)]
        with tempfile.TemporaryDirectory() as tmp:
            archive=Archive(Path(tmp))
            archive.prepare()
            bars=[]
            for i in range(130):
                d=str(date(2025,1,1)+timedelta(days=i))
                v=100+i
                bars.append([d,v,v+2,v-1,v,100])
                archive.store(d,{s:[d,v,v+2,v-1,v,100,v-1] for s in members[1:]})
            with patch('ema20.setup',side_effect=lambda b,e,i:i==100):
                events=archive_replay(archive,'TEST',members,bars,'2026-01-01')
                self.assertEqual(len(events),1)
                self.assertEqual(events[0]['opened'],bars[101][0])
                self.assertEqual(events[0]['reason'],'Target')
                self.assertEqual(archive_replay(archive,'TEST',members+['NO1','NO2'],bars,'2026-01-01'),[])

    def test_engine_across_worker_restart(self):
        from stream_bridge import Link
        with tempfile.TemporaryDirectory() as tmp:
            fake=Path(tmp)/'feed_fixture.py'
            fake.write_text("import sys,time,os\nsys.path.insert(0,"+repr(str(Path(__file__).resolve().parents[1]))+")\n"+"""
from stream_bridge import run
def feed(names,engine):
    while True:
        engine.write(f'DAY,TEST,{int(time.time())},100,109,98,102,{engine.java.pid}\\n')
        time.sleep(.05)
run(feed,engine=True)
""")
            def pid(link):
                for _ in range(60):
                    for line in link.batch().splitlines():
                        if line.startswith(b'DAY,TEST,'):return int(line.split(b',')[-1])
                self.fail('Engine did not emit frames')
            one=Link()
            two=Link()
            try:
                one.attach(fake,Path.cwd(),['TEST'])
                first=pid(one)
                two.info=one.info
                one.hold=True
                one.close()
                self.assertTrue(two.attach(fake,Path.cwd(),['TEST']))
                self.assertEqual(pid(two),first)
            finally:
                one.close()
                two.close()
    def test_engine_tickets_and_scope(self):
        import stream_engine as engine
        with tempfile.TemporaryDirectory() as tmp, patch.object(engine,'dpapi',lambda b,protect:b):
            data=Path(tmp)
            info=dict(key='a'*64,protocol=engine.PROTOCOL,names=['TEST'])
            engine.remember(data,info,'mock-a')
            self.assertNotIn(b'mock-a',(data/'stream-ticket.dpapi').read_bytes())
            self.assertIsNone(engine.recover(data,'mock-b'))
            self.assertEqual(engine.recover(data,'mock-a'),info)
            with patch.object(engine.time,'time',return_value=time.time()+86401):
                self.assertIsNone(engine.recover(data,'mock-a'))

    def test_independent_java_candle(self):
        from stream_bridge import Buffer
        from stream_engine import Engine
        import threading
        out=Buffer()
        engine=Engine(out,'replay')
        pump=threading.Thread(target=engine.pump,daemon=True)
        pump.start()
        try:
            from datetime import datetime
            from market_common import IST
            t=int(datetime(2026,12,31,9,15,tzinfo=IST).timestamp())
            engine.write(f'TEST,{t},101,100\n')
            engine.write(f'TEST,{t+4},104,120\n')
            engine.write(f'FLUSH,{t+61}\n')
            frames=b''
            for _ in range(50):
                frames+=out.read()
                if b'B,TEST,1,' in frames:break
            self.assertIn(f'B,TEST,1,{t},101.0,104.0,101.0,104.0,20,1'.encode(),frames)
            self.assertIn(b'Q,TEST,',frames)
        finally:
            engine.close()
            pump.join(2)

    def test_cold_chart_without_scan(self):
        import server
        from types import SimpleNamespace
        async def check():
            rows=[['2026-12-31',10,12,9,11,100]]
            lens=SimpleNamespace(known=lambda s:True,hist={},caps={'TEST':'Small'},api=object(),
                chart_lock=asyncio.Lock(),extra_history={},history=AsyncMock(return_value=rows),
                chart_history=AsyncMock(return_value={'bars':rows}))
            with patch.object(server,'hub',SimpleNamespace(lens=lens)):
                for _ in range(2):
                    self.assertEqual((await server.daily_chart('TEST'))['bars'],rows)
            lens.history.assert_awaited_once()
            self.assertEqual(lens.hist,{})
        asyncio.run(check())

    def test_warm_never_locks_full_history(self):
        from nse_daily import Exchange
        with tempfile.TemporaryDirectory() as tmp:
            svc=Exchange(Path(tmp))
            svc.read=AsyncMock(return_value={})
            svc.refresh=AsyncMock()
            cache=Path(tmp)/'cache'
            cache.write_text(json.dumps(dict(groups={'Small':['OLD']},hist={'OLD':[['2025-02-01']]})))
            asyncio.run(svc.warm(cache))
            svc.read.assert_awaited_once()
            svc.refresh.assert_not_awaited()

    def test_archive_report_fallback(self):
        import nse_archive as a, zipfile
        day=a.date(2025,3,28)
        with patch.object(a,'press',side_effect=zipfile.BadZipFile()),patch.object(a,'bhav',return_value={'TEST':[]}) as fallback:
            self.assertIn('TEST',a.report(day))
            fallback.assert_called_once_with(str(day))

    def test_archive_resumes_past_gap(self):
        import nse_archive as a
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as tmp:
            cache=a.Archive(Path(tmp))
            d='2026-12-29'
            cache.prepare()
            cache.store(d,{'TEST':[d,1,2,1,2,1,1]})
            async def pause(seconds):
                if seconds==900:raise asyncio.CancelledError
            row=['2026-12-30',1,2,1,2,10,2]
            with patch.object(a,'cutoff',return_value='2026-12-31'),patch.object(a,'window',return_value=a.date(2026,12,29)),patch.object(a,'report',side_effect=[ValueError(),{'TEST':row}]) as fetch,patch.object(a.asyncio,'sleep',side_effect=pause):
                with self.assertRaises(asyncio.CancelledError):
                    asyncio.run(cache.run(SimpleNamespace(ready=True)))
                self.assertEqual(fetch.call_count,2)
                self.assertIn('2/3 sessions',cache.status)
                self.assertEqual(cache.prepare(),{d:1,row[0]:1})

    def test_press_exact_duplicates_only(self):
        import nse_daily as daily,io,zipfile
        def prices(close):
            raw=io.BytesIO()
            with zipfile.ZipFile(raw,'w') as z:
                z.writestr('pd280325.csv','SYMBOL,SERIES,OPEN_PRICE,HIGH_PRICE,LOW_PRICE,CLOSE_PRICE,NET_TRDQTY,PREV_CL_PR\n'+
                           ''.join(f'S{i},EQ,1,3,1,2,10,1\n' for i in range(500))+f'S0,EQ,1,3,1,{close},10,1\n')
            return daily.press_prices(raw.getvalue(),'2025-03-28')
        self.assertEqual(len(prices(2)),500)
        with self.assertRaisesRegex(ValueError,'Conflicting'):prices(3)

    def test_five_year_cache(self):
        import datetime
        from nse_archive import Archive,window
        self.assertEqual(str(window(datetime.date(2026,12,31))),'2022-01-01')
        with tempfile.TemporaryDirectory() as tmp:
            cache=Archive(Path(tmp))
            self.assertEqual(cache.prepare(),{})
            for d in ('2026-01-30','2026-02-01','2026-02-02'):
                row=[d,100,105,99,101,1000,101]
                cache.store(d,{'TEST':row})
            cache.store(d,{'TEST':[d,1,2,1,1,1,1]})
            self.assertEqual(len(cache.prepare()),3)
            self.assertEqual(len(cache.older('TEST',row[:6],'2022-01-01')),2)
            self.assertFalse(cache.older('TEST',[d,1,2,1,1,1],'2022-01-01'))
    def test_market_cap_scope(self):
        from nse_caps import select,parse
        import io,zipfile,datetime
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,'w') as z:
            z.writestr('mcap31122026.csv','Trade Date,Symbol,Series,Market Cap(Rs.)  \n31 DEC 2026,LOW,BE,15000000000\n31 DEC 2026,TRUST,IV,20000000000\n')
        stocks=parse(raw.getvalue(),datetime.date(2026,12,31))
        self.assertEqual(stocks,{'LOW':[1500,'BE']})
        stocks.update({f'B{i}':[70000,'EQ'] for i in range(100)})
        stocks.update(HIGH=[75000,'EQ'],OUT=[1499.99,'EQ'],SME=[1700,'SM'])
        groups=select(stocks)
        self.assertEqual(len(groups['Mid']),3)
        self.assertIn('LOW',groups['Mid'])
        self.assertIn('SME',groups['Mid'])
        self.assertNotIn('HIGH',groups['Mid'])
        stocks.update({f'C{i}':[80000,'EQ'] for i in range(250)})
        self.assertIn('LOW',select(stocks)['Small'])
    def setUp(self):
        self.now=time.time()
        self.names=[f"ST{i:04}" for i in range(5000)]
    def fixture(self, names):
        return {"s":"ok","d":[{"n":f"NSE:{s}-EQ","s":"ok","v":{"lp":110+i/100,"high_price":113,"low_price":100,"prev_close_price":100,"volume":10000+i}} for i,s in enumerate(names)]}
    def test_independent_feed_retains_buffer(self):
        from stream_bridge import Link
        with tempfile.TemporaryDirectory() as tmp:
            fake=Path(tmp)/'fixture.py'
            fake.write_text("import sys,time,os\nsys.path.insert(0,"+repr(str(Path(__file__).resolve().parents[1]))+")\nfrom stream_bridge import run\ndef emit(names,pipe):\n i=0\n while True:\n  pipe.write(f'{os.getpid()},{i}\\n');i+=1;time.sleep(.01)\nrun(emit)\n")
            old=Link()
            self.assertFalse(old.attach(fake,Path.cwd(),['TEST']))
            first=old.batch().splitlines()
            self.assertTrue(first)
            pid,seq=first[-1].split(b',')
            info=old.info
            old.hold=True;old.close()
            time.sleep(.15)
            new=Link();new.info=info
            try:
                self.assertTrue(new.attach(fake,Path.cwd(),['TEST']))
                buffered=new.batch().splitlines()
                self.assertGreater(len(buffered),1)
                for i,frame in enumerate(buffered,1):
                    self.assertEqual(frame,pid+b','+str(int(seq)+i).encode())
            finally:new.close()
    def test_scan_cache(self):
        from scan_cache import ScanCache,signature
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'scan.sqlite3'
            key=signature('v1',[1,2])
            cache=ScanCache(path)
            cache.write('x',key,[{'price':10}])
            cache.read('x',key)[0]['price']=20
            self.assertEqual(cache.read('x',key)[0]['price'],10)
            self.assertEqual(ScanCache(path).read('x',key)[0]['price'],10)
            self.assertIsNone(ScanCache(path).read('x',signature('v1',[1,3])))
            path.write_bytes(b'invalid')
            self.assertIsNone(ScanCache(path).read('x',key))
    def test_same_session_cache_with_peer_changes(self):
        from ema20 import Lens
        from scan_cache import ScanCache
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'cache.db'
            def lens():
                l=Lens(True)
                l.scans=ScanCache(path)
                l.universe({'Mid':['A','B'],'Small':['C']})
                l.hist={s:[['2026-12-31',1,2,1,2,100]] for s in l.names}
                return l
            now=datetime(2026,12,31).date()
            with patch('ema20.scan',return_value=([],str(now))) as scan:
                lens().evaluate(str(now),now)
                self.assertEqual(scan.call_count,2)
                restart=lens()
                restart.evaluate(str(now),now)
                self.assertEqual(scan.call_count,2)
                self.assertEqual(restart.restored,3)
                restart.hist['B'][0][4]=1
                restart.evaluate(str(now),now)
                self.assertEqual(scan.call_count,3)
                self.assertEqual(restart.restored,1)

    def test_market_guard(self):
        import server
        with patch.object(server,'MODE','fyers-prime'),patch.object(server,'datetime') as clock:
            for hour,minute,expected in [(9,0,True),(12,1,True),(15,49,True),(15,50,False),(8,59,False)]:
                clock.now.return_value=datetime(2026,12,31,hour,minute,tzinfo=IST)
                self.assertEqual(server.market_guard(),expected)

    def test_market_restart_needs_explicit_approval(self):
        import server
        from unittest.mock import Mock
        offer=dict(id='a'*32,version='3.0.37',later=False)
        async def decide(**kw):
            req=Mock(json=AsyncMock(return_value=dict(offer,accept=True,**kw)))
            return await server.decide_update(req)
        with patch.object(server,'market_guard',return_value=True),patch.object(server,'update_offer',return_value=offer),patch.object(server,'updates') as policy:
            policy.prepare=AsyncMock()
            self.assertTrue(server.maintenance_busy())
            for opt in ({},{'marketRestart':'true'}):
                self.assertIn(b'busy',asyncio.run(decide(**opt)).body)
            with patch.object(server.broker_lock,'locked',return_value=True):
                self.assertIn(b'busy',asyncio.run(decide(marketRestart=True)).body)
            policy.respond.assert_not_called()
            self.assertTrue(asyncio.run(decide(marketRestart=True))['ok'])
            policy.respond.assert_called_once_with(offer,True)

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
    def test_geetha_benchmark_recovery(self):
        import geetha
        from types import SimpleNamespace
        from ema20 import Pause
        end=datetime(2026,12,31,tzinfo=IST)
        dates=[end-timedelta(days=i) for i in range(359,-1,-1)]
        rows=[[int(d.timestamp()),1,1,1,'120.5',0] for d in dates]
        bars=[[str(d.date()),10,10,10,10,100] for d in dates]
        def result(c):return dict(s='ok',candles=c)
        with tempfile.TemporaryDirectory() as folder:
            lens=SimpleNamespace(cache=Path(folder)/'stocks.json',api=SimpleNamespace(history=None),
                last=str(end.date()),ready=True,caps={'ABC':'Mid'},hist={'ABC':bars})
            def run():
                state=dict(asof=lens.last,done=0,busy=True,missing=0,complete=False,rows=[],exits=[],watching=[])
                asyncio.run(geetha.run(lens,state))
                return state
            lens.request=AsyncMock(side_effect=[result(rows[:-1]),result(rows[-181:]),result(rows[:-181])])
            first=run()
            self.assertTrue(first['complete'],first)
            self.assertEqual(lens.request.await_count,3)
            self.assertEqual(lens.geetha_market[lens.last],120.5)
            lens.request=AsyncMock(side_effect=Pause('Daily data budget reached.'))
            restored=run()
            self.assertIn('cached',restored['benchmark'])
            self.assertEqual(restored['reused'],1)
            lens.request.assert_not_awaited()
            lens.last='2027-01-01'
            denied=run()
            self.assertIn('budget',denied['status'])
            self.assertEqual(lens.request.await_count,1)
            self.assertFalse(denied['complete'])
            lens.request=AsyncMock(return_value=result(rows))
            unavailable=run()
            self.assertIn('last close 2026-12-31',unavailable['status'])
            self.assertEqual(unavailable['done'],0)
            self.assertIn('retry',unavailable)
            lens.last=str(end.date())
            lens.caps={'BAD':'Small','ABC':'Mid'}
            lens.hist['BAD']=[r[:5]+[0] for r in bars]
            lens.hist['BAD'][-1][2]=None
            lens.hist['BAD'][-1][3]=0
            partial=run()
            self.assertEqual(partial['done'],2)
            self.assertEqual(partial['missing'],1)

    def test_geetha_lifecycle(self):
        from geetha import scan,manage,trend,base,breakout,forming
        bars=[];market={}
        def add(c,hi,lo,vol=100,o=None):
            i=len(bars)
            day=str((datetime(2025,1,1)+timedelta(days=i)).date())
            market[day]=1000+i*.2
            bars.append([day,c-.1 if o is None else o,hi,lo,c,vol])
        for i in range(380):
            c=50+i*.1
            add(c,c+1,c-1)
        for i in range(16):
            c=89+i*1.8
            add(c,c+1,c-1)
        self.assertEqual(forming(bars)['stage'],'Rally')
        for v in [(117,120,114,180),(109,117,107,140),(106,110,104,130),(111,113,105,120),
                  (113,115,109,90),(110,114,108,80),(113,115,110,70),(114,116,112,60),
                  (115,116,113,40),(114,116,113,45),(115,116,114,38),(115,116,114,35)]:
            add(*v,o=v[0]+.2)
        self.assertEqual(forming(bars)['stage'],'Consolidation')
        self.assertIsNone(trend(bars,{}))
        self.assertIsNone(trend(bars[-220:],market))
        self.assertIsNone(trend(bars,{d:2000-v for d,v in market.items()}))
        def now():return scan('TEST','Small',bars,market)
        waiting=now()[1]
        self.assertEqual(waiting['stage'],'Ready')
        self.assertEqual(waiting['pivot'],116)
        self.assertEqual(len(waiting['waves']),3)
        self.assertIsNone(base(bars[:-1]+[bars[-1][:5]+[300]]))
        add(118,118.2,115,180,115)
        self.assertFalse(breakout(bars[-1][:5]+[50],waiting))
        pending=now()[0]
        self.assertEqual(pending['stage'],'Breakout')
        self.assertNotIn('entry',pending)
        self.assertIsNone(manage(pending,[['gap',130,140,125,135,50]]))
        add(119,120,117,140,118)
        active=now()[0]
        self.assertEqual(active['entry'],118)
        self.assertEqual(active['target'],130)
        add(130,131,118,140,119)
        half=now()[0]
        self.assertEqual(half['partial'],bars[-1][0])
        self.assertEqual(half['stop'],118)
        from geetha import replay
        records=replay('TEST','Small',bars,market)
        self.assertEqual({p['stage'] for p in records},{'Rally','Consolidation','Ready','Breakout'})
        self.assertTrue(all(p.get('signal',p['review'])<=p['review'] for p in records))
        self.assertTrue(all('entry' not in p for p in records if p['stage']!='Breakout'))
        add(124,125,116,80,121)
        self.assertEqual(now()[2][0]['reason'],'Trailing stop')
        for i in range(130):add(119,120,117,100)
        historic=replay('TEST','Small',bars,market)
        for stage in ('Rally','Consolidation','Ready'):
            self.assertTrue(any(t['stage']==stage and t['review']<bars[-120][0] for t in historic))
        self.assertEqual([t for t in historic if t.get('opened')==active['opened']][0]['trail'],half['trail'])
        self.assertTrue(any(t.get('opened')==active['opened'] and t.get('reason')=='Trailing stop' for t in historic))
        from geetha import update_day
        from types import SimpleNamespace
        lens=SimpleNamespace(ready=True,last=pending['signal'],geetha=dict(asof=pending['signal'],rows=[dict(pending)],exits=[]))
        update_day(lens,'TEST',[active['opened'],118,120,117,119,140])
        self.assertEqual(lens.geetha['rows'][0]['target'],130)
        update_day(lens,'TEST',[active['opened'],118,131,117,129,145])
        self.assertEqual(lens.geetha['rows'][0]['partial'],active['opened'])
        update_day(lens,'TEST',[active['opened'],118,131,111,112,200])
        self.assertFalse(lens.geetha['rows'])
        self.assertEqual(lens.geetha['exits'][0]['reason'],'Stop')
        stopped=manage(pending,[['gap',118,140,100,115,90]])
        self.assertEqual(stopped['reason'],'Stop')
        self.assertFalse(stopped['partial'])
        self.assertEqual(manage(pending,[['day',118,120,114,115,80]])['reason'],'Failed breakout')
        self.assertEqual(manage(pending,[['day',118,120,117,118,90]]*3)['reason'],'No follow-through')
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
            lens=SimpleNamespace(ticker=lambda s:'NSE:'+s+'-EQ',chart_archive={},chart_lock=asyncio.Lock(),api=SimpleNamespace(history=None),request=req)
            async def get(before,interval='D'):
                return await Lens.chart_history(lens,'TEST',data,interval,before)
            async with lens.chart_lock:
                self.assertEqual([b[:6] for b in (await asyncio.wait_for(get(''),.5))['bars']],data)
            first=await get(data[0][0])
            async with lens.chart_lock:
                self.assertEqual((await asyncio.wait_for(get(''),.5))['bars'],first['bars'])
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
