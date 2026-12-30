# SwingLens · Small-cap EMA20

The Vercel build and paired private worker use one strategy. The Windows release excludes the legacy research desk and multi-strategy engines. Archived research and tests remain in the source repository.

1. Start the Windows runner. In older launchers stop the running worker, choose Simulated replay and click Run / auto-update. That starts the new worker idle. No simulated symbols are displayed.
2. Open the paired dashboard and select Connect FYERS. Use a read-only app and register the exact URL shown in the private setup. A saved Windows session is checked at startup. Daily sign-in and 2FA remain with FYERS. The app never accepts orders.
3. On a cold scan allow about 6–10 minutes for daily histories. Runner status, FYERS access, scan dates and fresh ticks are separate. Only active matching small caps are subscribed. A blank list is expected if no trades qualify. Standard is capped at 100 symbols. Closed sessions and stale feeds have no live price. An unavailable constituent list blocks new scans.

The current Nifty Smallcap 250 list comes from Nifty Indices. The growth industry whitelist in runner/growth.json uses the September 2026 broad tracker snapshot from github.com/prathmeshgupta/nifty-pit-universe, under runner/industry-license.txt. Review mappings after sector or ticker changes. This scanner applies today's membership to the last 30 completed sessions and does not reconstruct historical membership. At least 80% of the group is required for breadth. The other members must average a 20-session gain of at least 5% and more than half must be up. There is no sector boom, volume or correction filter.

A positive 20-session return and rising five-session EMA20 slope precede five sessions with at most 8% high/low spread and at most 3% absolute closing drift. A daily close crossing strictly below EMA20 qualifies. Next session open supplies the entry, with a 7% stop, 14% target and 30-session expiry. No estimated opening prices. Completed bars are scanned after 15:50 IST or on next startup. Current day OHLC is refreshed from FYERS. A matching plan disappears on stop, target or expiry. Model levels are independent signals, not actual fills or portfolio allocations. Gaps, stale history and corporate actions can change outcomes.

Run node scripts/build-vercel.mjs for the static frontend. Run python runner/tests/ema_check.py for local strategy fixtures. Keep the runner on localhost. An authorized Windows worker release is required for the hosted app to receive the new data.
