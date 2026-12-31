# SwingLens · Small & mid-cap EMA20

The Vercel build and paired private worker use one strategy. The Windows release excludes the legacy research desk and multi-strategy engines. Archived research and tests remain in the source repository.

1. Start the Windows runner. In older launchers stop the running worker, choose Simulated replay and click Run / auto-update. That starts the new worker idle. No simulated symbols are displayed.
2. Open the paired dashboard and select Connect FYERS. Use a read-only app and register the exact URL shown in the private setup. A saved Windows session is checked at startup. Daily sign-in and 2FA remain with FYERS. The app never accepts orders.
3. Allow about 10–15 minutes for a cold scan. Standard requests up to 100 streams, prioritizing starred stocks, then matches and filling remaining slots from both groups. Other symbols use batches of 50 snapshots roughly once a minute during weekday trading hours, subject to available data and request limits. Prime requests both lists on one socket. Select only your existing plan in FYERS setup. Changing the selector does not buy a plan.
4. Choose stocks in Coverage to save current index members on this computer. A subscription change may briefly reconnect FYERS. Expand Coverage for prices and source timestamps. Keep the paired dashboard open for in-page alerts and optional desktop notifications. A pending signal on the latest completed session or an active entry opened today can alert once per browser, including on reconnect. Exited plans are not replayed.

The current Nifty Smallcap 250 and Nifty Midcap 150 lists come from Nifty Indices. Peer returns are calculated separately for each index. The growth industry whitelist in runner/growth.json uses the September 2026 broad tracker snapshot from github.com/prathmeshgupta/nifty-pit-universe, under runner/industry-license.txt. Review mappings after sector or ticker changes. This scanner applies today's membership to the last 30 completed sessions and does not reconstruct historical membership. At least 80% of the group is required for breadth. The other members must average a 20-session gain of at least 5% and more than half must be up. There is no sector boom, volume or correction filter.

A positive 20-session return and rising five-session EMA20 slope precede five sessions with at most 8% high/low spread and at most 3% absolute closing drift. A daily close crossing strictly below EMA20 qualifies. Next session open supplies the entry, with a 7% stop, 14% target and 30-session expiry. No estimated opening prices. Completed bars are scanned after 15:50 IST or on next startup. Current day OHLC is refreshed from FYERS. A matching plan disappears on stop, target or expiry. Model levels are independent signals, not actual fills or portfolio allocations. Gaps, stale history and corporate actions can change outcomes.

Run node scripts/build-vercel.mjs for the static frontend. Run python runner/tests/ema_check.py for local strategy fixtures. Keep the runner on localhost. An authorized Windows worker release is required for the hosted app to receive the new data.

## Data and exits

The installed worker keeps ema20-watch.json and ema20-dual.json under %LOCALAPPDATA%\SwingLensHybrid\data. The historical cache covers a rolling 345 calendar days. At the 15:50 IST cutoff or on restart, the worker fetches missing days with a ten-day overlap. A changed overlapping candle or missing overlap triggers a full refetch. Monday cutoff changes also refresh the window. The app does not reconcile candles with official exchange files. No worker sync runs while the PC is off. Review the last completed dates for both groups.

The exit panel shows model outcomes for recent setups and observed exits during this run. A gap can change the model exit. When a daily bar touches both levels, the daily replay assumes the stop came first. The list is reconstructed from recent history on restart and is not an account ledger.
