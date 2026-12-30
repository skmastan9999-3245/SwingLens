> Current Vercel and Windows worker instructions are in [EMA20.md](EMA20.md). The following describes the earlier application.

# SwingLens Hybrid V3

[Windows runner, GitHub signed releases and Vercel deployment](DEPLOYMENT-VERCEL.md)

# SwingLens V9.5

## Live prices and chart history

On **FYERS connected → FYERS data plan**, choose the subscription you already have. Choose **Use watchlist** or **Add full NSE list**, then **Load stocks and history**. The plan is a per-session request setting. It makes no purchase and is subject to FYERS accepting the subscriptions. This app does not verify your plan independently. See [FYERS WebSocket limits](https://support.fyers.in/portal/en/kb/articles/what-is-the-symbol-limit-for-the-data-websocket).

Prime requests all eligible symbols on one socket, up to 5,000. Standard uses up to 100 with dynamic priority for the chart and displayed rows, plus rotating snapshots. Requested counts do not confirm delivery. The live count covers requested symbols with a trade under 15 seconds old. A Live row has a trade under 15 seconds old. Snapshot time is the check time. Close shows the date of the last available daily history. Quiet stocks can remain unchanged. Browser scheduling and network latency affect display cadence.

During an open session the UI checks for updates every 500 ms. The 5m and 15m provisional candles use observed trades and volume changes since observation began. Completed candles come from history. **Daily → Chart year** or **Chart end date** loads an independent period using FYERS, with third-party NSE archive fallback. Availability varies by symbol and plan. **Latest** returns to the newest session. Chart history does not replace the active watchlist, backtest or alarm series.

Run `node scripts/live-history-test.mjs` for simulated streaming, subscription changes and historical request validation.

## Watchlist

Star symbols or use **Watchlist → Add stocks**. The watchlist and the FYERS feed are separate. In the broker picker, **Also add these symbols** starts checked on Watchlist. Adding the full NSE list clears that check so a market scan does not silently star every symbol. Watchlist edits merge by symbol. Missing prices remain visible as placeholders. **Load missing** opens a prefilled broker picker. Loading the list changes the active price universe.

The signed-in account has its own watchlist in D1. Opening the updated site on a legacy browser imports its previous stars once. On other devices, reopen Watchlist or focus the tab to refresh. Local changes queue during an outage. Only the account key, revision and symbols go to the watchlist table. No broker credentials go there. The old browser and its storage are needed to recover unshared stars. A link ending in #watch=BSE,SSWL opens a preview that requires the Add action.

Use Node 24 and the locked dependencies. For standalone use provide the ChatGPT authentication gateway and DB binding. Apply drizzle migrations before testing signed-in sync. The browser falls back to local stars in an unsigned preview. Run the tests with node scripts/watchlist-test.mjs and node scripts/seri-test.mjs in addition to the existing suites.

## Research

**Backtest → Seri Investment** tests a technical model inspired by the selected Seiri Investment swing studies. It is not an official rule set or a track record of channel calls. The channel includes weekly and daily charts, trendlines, retests and support levels. We sampled original charts and reviewed search previews. Truncation and image-only levels prevent exhaustive classification. No chat archive is bundled.

The model requires two weekly highs within 2% of the six-week maximum and separated by two or more weeks. The current week is excluded. A daily green candle must give the first close above resistance that week, close in the upper 35%, clear EMA20 above SMA50 and meet the selected relative volume threshold. The default is 1.5 times the preceding 20 sessions. It does not model every chart drawing or true lifetime highs. Estimates are separate from the default 5% stop. The dated sample uses 17 explicit Indian cash-equity entries, their entry midpoints, stop distances and first-target distances. For levels with a plus sign we used the published threshold. Post months are assigned to 2026 from the channel timeline. We excluded returns in updates, futures, US trades and ambiguous levels. Prior averages require at least three earlier examples. The estimator can keep a separately supplied SL or T1.

**Growth + VCP** is an interpretation of the video, using a dated CSV of business reviews and the existing technical VCP. Business thresholds are analyst choices. The browser rejects stale and same-day reviews. A strict run needs dated reviews. Technical VCP runs independently. The separate portfolio limits starting cash by category only in the strict mode. Both track realised and marked P&L monthly.

The reference runs in research/seri-comparison.csv used EkDost NSE history through December 28, 2026. The first eligible date for the prior-average variant was July 24. Positions may remain open on missing last dates and stale marks affect equity. Returns include modeled slippage and fees. Data quality, corporate actions, incomplete quotes, selection of trading rules after seeing the studies, and short history limit inference. The model was researched on the same year it was tested on. No out-of-sample performance is claimed.

# SwingLens V9.2 • VWAP

Choose Backtest → VWAP. A new session defaults to a 1:3 reward multiple and a fixed 5% initial stop. You can also select 1:4. The saved active strategy, if any, remains available. The VWAP results section contains both reference runs. A new VWAP backtest simulates 1:3 and 1:4 over 5, 9 and 21 sessions for the selected sample and settings. Each run maintains its own position in each stock. More than one stock may be held at once. The selected settings control the detailed trade log, CSV export and Check breakout stocks.

## Daily setup

- Compare the close at the end of the rally to the close ten sessions before it. The gain must be at least 8%.
- Take the next five sessions. The highest high divided by the lowest low, minus one, must be at most 8%. Mean volume over these five sessions may be at most 70% of mean volume during the ten rally sessions.
- Accumulate daily average price times volume from the first rally session through the fifth consolidation session and divide by their total volume. The last consolidation close must exceed this anchored VWAP. Missing daily averages use (high + low + close) / 3. The chart labels an estimated VWAP if any daily average is missing.
- The following candle must close above both the consolidation high and its own open. Volume must meet the selected multiple of mean volume in the preceding 20 sessions. The default is 1.5×. A live match can change before the session closes.
- In Screener, VWAP · consolidating shows eligible bases ending at the current candle, excluding stocks already triggering the breakout preset. VWAP · breakout 1.5× checks the previous five candles. The chart shades the base and shows the anchored VWAP in orange. Ordinary VWAP 20 and session VWAP remain separate indicators.
- Entry uses the next available open plus slippage. A fixed 5% stop allows 15% or 20% targets for the two ratios before costs. Gap exits use the opening price. Stops take priority when a daily candle spans both levels without a decisive open. No orders are sent.

See research/vwap-comparison.csv, research/README.md and scripts/vwap-test.mjs. Run all tests with the command in the release notes below. Earlier release descriptions document their original defaults.

---

# SwingLens V9.1 • Breakout retest and chart history

The V9.1 source includes the V9 holding-period controls and all browser, server, configuration and test files. Dependency versions are in package-lock.json. Generated dependencies, build outputs and broker credentials are excluded.

## Using this release

- In Backtest, select Breakout retest. A fresh test uses a fixed 5% stop from the filled entry price. 1R is the distance to the initial stop per share. 1:2 targets 10%, 1:3 targets 15%, and 1:10 targets 50%, before costs. Equity risk is a separate portfolio sizing parameter. An adverse gap can exceed the planned stop. Explicit ATR or swing stops use variable percentages. Saved reports retain their settings.
- The level is the high of the 20 sessions preceding the last five completed sessions. In that five-day window a close above the level must precede a later candle touching its half-ATR band, without a subsequent close more than one ATR below. ATR for this setup is the 14-day mean true range immediately before the window. The signal candle must close above its open, yesterday’s high and support, in the upper 35% of its range, at most 1.5 ATR above support. It requires close > EMA20 > SMA50, prior 20-session mean close × volume of at least ₹5 crore, and relative volume at or above the chosen threshold.
- Choose Check breakout stocks to activate the rule in Breakouts. The independent Screener filter uses 1.5× volume. Intraday scan signals are provisional. Orders are never placed.
- In Backtest, open 2026 comparison to see the fixed historical results in research/retest-comparison-2026.csv. A fresh retest backtest computes a new Momentum comparison from the same data and settings. The results are research measures, with no demonstrated positive expectancy.
- Use the chart date field to end the chart on an available date or the preceding session. Drag right or swipe, use the arrows to step a candle, or use Page Up and Page Down. + Older requests up to 60 earlier archive sessions for the selected stock. CSV and intraday charts use only available candles. Latest and End restore the newest view. Top quotes and summary cards remain current while chart OHLC follows the selected candle.

Run all tests with `for f in scripts/*-test.mjs; do node "$f" || exit 1; done`. The new tests include signal isolation, fill timing, all risk ratios, and navigation boundaries.

---

# SwingLens V9 • Exit research update

Open Backtest. Choose a strategy, From and Through dates, risk/reward and trailing rule. The date range applies to daily signals through the selected end date. Every signal enters at the next available open, including simulated slippage. There are no entries based on signals before the start date. Use Trade settings to adjust holding period, costs, slippage and stop. Backtest runs the selected rule, with a matched Momentum comparison for Breakout retest. Backtest & save all shares the same dated candles across all rules. Check breakout stocks always scans the latest available session separately.

The default source is a third-party NSE EQ archive. The date badge and results show actual coverage. Hybrid mode refreshes connected FYERS names and otherwise uses the archive. CSV mode requires loaded daily OHLCV. The universe may contain funds or companies with missing observations. Each symbol is tested independently after a 49-candle warm-up. Annual resets and early history endings can close trades. Equity histories, sector membership, corporate action adjustments and classifications may be incomplete. Ratios above 1R can be rare on a five-session horizon.

## Reading results

- Entries are actual simulated fills. A stock may have several entries. SL includes gap stops and raised stops, which can exit at a profit.
- Each ladder row shows the unique symbols and cumulative entries that reached a price level before the original stop. The observation runs up to the selected maximum hold or the available period end. It ignores the selected profit cap. Counts overlap. At a gap, the opening price is observed first. Otherwise a stop takes precedence over a high on an ambiguous candle.
- The comparison replays identical entries without a profit cap. It compares costs and slippage on five stop policies. Replays may overlap. A full backtest using the selected trail still applies its selected fixed target and can produce a different next entry.
- The ATR + 3-bar low rule uses 14-session mean true range. After the price gains one initial risk unit, the next session stop is the maximum of the existing stop, entry price, and the lower of the three-session low and highest high since entry minus twice ATR. It cannot fall. Breakeven refers to price before costs. This is a transparent heuristic, not a fitted or guaranteed profitable exit.
- Use ATR trail in the trade log for the daily stop path. Use Exit planner on a stock chart to enter an opening fill and initial stop on the same adjusted price scale. It displays a stop exit or a candidate stop for the next session. It does not submit orders.

## Storage and verification

The latest successful report per strategy is stored in IndexedDB on this device under this site origin. It includes results and settings. It does not sync across devices. Use Export all trades for longer retention. Missing benchmark or filing data skips the corresponding strategy and retains its earlier report. If browser storage is unavailable, results are held in this tab only.

Node.js 22.13 or newer. Run npm ci, npm run dev and npm run build. Run node scripts/year-test.mjs for date, batch and exit cases. Other test scripts cover the strategy engine, archive replay, broker mocks and feed recovery. Historical notes below describe prior versions.

---

# SwingLens v9 • Strategy research

Source update for the supplied v8 project. V9.1 uses the existing SwingLens hosting identity and the same /fyers-return redirect path. The older notes below document v8 and its legacy replay. This section supersedes its descriptions of the Breakouts tab, historical tests, financial data and charts.

## Run and inspect

Use Node 22.13+ and run npm ci, then npm run dev. Use npm run build for production. Run node scripts/research-test.mjs plus market-test.mjs, replay-test.mjs, feed-test.mjs and dates-test.mjs in scripts. Never enter broker credentials during local tests.

1. Open Backtest. Set History sessions to 252 and Through to 2026-12-24 to reproduce the recorded walk-forward run. Click Load NSE history. Select Walk forward, Compare all, Fixed parameters, then Run research. The regular 60-session feed only supports Full sample. A longer replay is kept separate from scanner history.
2. Review shows each independent portfolio, curve and CSV export. Activation is manual and requires a completed trade. No automatic validation or trading takes place. Activation stores the rule on this browser and resets alerts. Deactivate clears the rule. Reimport tab-only supplemental data as needed.
3. Breakouts shows only matches on the selected feed. FYERS quotes can change before close. Each row has its own as-of date. A chart reference uses the signal price. Simulation recomputes levels at the next open. Reconnect FYERS through the existing hosted flow. EkDost is a third-party archive of NSE files and may lag the exchange.
4. Drag right to inspect older candles, wheel to zoom, use Latest to reset. The Week button cycles to Month and Daily. Daily history loads earlier archive chunks where available. Intraday uses the loaded FYERS history. SMC overlays are daily and show recent zones, structure and active signals.

## Research evidence

The two CSV summaries in research/ record browser runs on archived EQ bars. Both used ₹500,000 per portfolio, five slots, 1% price risk, 1.5× prior volume, 2 ATR stop, 2R target, max five sessions, 0.20% round-trip fees and five basis points of slippage per side. No optimization. Each period begins flat. DD is maximum daily close equity drawdown. PF uses realized rupee gains divided by absolute losses. CAGR is withheld below a year. Sharpe uses 252 sessions and zero risk-free rate.

- holdout.csv used 120 sessions from 6 Jul through 24 Dec 2026, 2,124 complete stocks, and the last 30% after warm-up, 25 Nov through 24 Dec. Only Demand to supply was positive.
- walk-forward.csv used 252 sessions from 17 Dec 2025 through 24 Dec 2026 and 1,868 complete stocks. After 49 warm-up bars, the first 40% trained the first window. The three separate tests covered 2 Jul–26 Aug, 27 Aug–27 Oct and 28 Oct–24 Dec 2026. None was positive in all three. The shorter holdout overlaps the final window and is not independent confirmation.
- Nifty and growth lacked matched inputs for these runs. Both have synthetic tests. The optional FYERS benchmark adapter has only been mock tested. The built-in financial snapshots lack publication dates and are excluded. Use examples/quarterly.csv with figures available by each close. Each row includes precomputed growth and ratios. Reports expire after 180 days. Cash flow uses its sign. The growth ranking is exploratory and cannot predict multibaggers. No automatic filings feed.
- Selection requires full histories and may exclude delisted, illiquid and newer stocks. Missing bars can leave marked positions unclosed. Splits and bonus adjustments require recognized actions and a matching price discontinuity. Data may contain other unadjusted actions. No dividend reinvestment, exchange circuit limits, liquidity or tax-lot modeling. Costs are an estimate. Repeat with fresh unseen data before choosing a rule.

## Rule definitions and audit

v8 contained a five-check screener, high filters, fixed-hold backtests, broker feeds, charts, partial split normalization and snapshot financials. The new shared engine is public/research.js. All rules use a trailing 50-bar window. The signal needs a close above the prior 20-bar high, or a five-bar high for pullback, structure, sweep, block, gap and demand. The latter also clears tracked supply. The volume multiple is common. Momentum checks trend, 20-session appreciation and closing position. Volume checks closing position. Pullback checks intersection with the signal EMA. Contraction compares ranges. VCP checks three narrowing ten-bar ranges, final width and volume dry-up. Nifty checks date-matched return spread. Quality needs five of six factors with sales and earnings growth.

ISM was interpreted as ICT/SMC. These are testable approximations. Structure shift uses lower recent highs and lows plus bullish displacement. Sweep requires a recent undercut and reclaim. Blocks use a down candle before a five-bar break. Gaps use a three-candle imbalance. Demand and supply use local reversal bars. A retest must touch and close above the zone. These rules do not establish institutional activity.

Entry is at the next eligible open with slippage. Existing holdings consume cash before new entries. Alphabetical priority breaks ties. Stops take priority when both levels trade within one bar, with opening gaps filled at the open. Optional optimization uses only preceding training bars, varying reward and minimum volume around the inputs and requiring five training trades. Objective is net return minus maximum drawdown in percentage points. The user must decide whether a result warrants activation.

Concept references
- https://academy.kcmtrade.com/guides/smart-money-concepts
- https://www.chartmill.com/documentation/technical-analysis/chart-patterns/531-Volatility-Contraction-Pattern-VCP-How-to-Spot-and-Trade-It
- https://support.fyers.in/portal/en/kb/articles/how-can-i-get-historical-data-for-a-symbol-over-a-specific-date-range-using-the-history-api

---

# SwingLens

Private NSE market research. The default end-of-day source is the EkDost EQ archive. Recognized stock splits are normalized when prices still have the original scale. This is not a total-return history. Verify corporate actions, missing dates and outliers. Quarterly figures are dated Screener.in snapshots. Users can enter more in the Fundamentals panel. They are separate from technical filters and simulations.

Use Connect FYERS to register a non-trading app with the exact redirect URL displayed. Access requires a signed-in site user. After the initial authorization, the browser keeps an encrypted, time-limited record in session storage. A separate HttpOnly cookie contains the key. The session is scoped to the site user and app, expires by 06:30 IST and is cleared on Disconnect. The app secret is used for the exchange only. Reloading the same tab rechecks data access. Restart the broad scan and enable alarms again after reloading. Dhan snapshots are optional and require a DhanHQ data plan. Never log requests, broker responses, cookies, or callback query strings.

Run node scripts/bundle-market.mjs after changes to the browser socket worker. Run node scripts/market-test.mjs for simulated market, authorization, normalization, and trade checks. The Vinext build emits dist.


## Run the source locally

Use Node.js 22.13 or newer and npm. Open a terminal in the extracted project folder.

1. Run `npm ci` to install the locked dependencies.
2. Run `node scripts/market-test.mjs` for simulated tests without a broker account.
3. Run `npm run dev` and open the local address printed by the terminal.
4. Run `npm run build` to create a fresh production build.

The archive view requires internet access. The hosted version uses private ChatGPT identity headers for broker routes. Local development can use mock identity. Keep development local and use the private hosted site for an actual broker connection. Do not enter live broker credentials into a local test environment. The included hosting manifest identifies the existing site. Use a separate project configuration for an independent deployment.

The lower-left footer displays the build time and the time the displayed data was loaded, both in IST. The trading date appears next to the data source. Changing a chart setting, failing a request, or checking market status alone does not advance the data timestamp.


## Lists, chart intervals and connection recovery

Connect FYERS accepts up to 5,000 unique NSE tickers. Add full NSE list appends symbols with 60 complete sessions from the EkDost archive. Standard mode requests a Data Socket for up to 100 eligible symbols and cycles through the others in batches of 50 with 12 seconds between requests. Prices carry a per-row timestamp while rotating. Keep the tab open. A sampled scan may miss short-lived breakouts. The Dhan picker remains capped at 30.

Lists above 100 use the archive for daily history. Smaller ones request FYERS daily candles per stock. A per-tab queue spaces requests under the Standard per-second and per-minute limits. Other apps and tabs can consume the same allowance. A quota error pauses requests until manual refresh. Socket and temporary network interruptions trigger delayed retries using the existing authorization. Daily expiry still requires a new sign-in.

With FYERS connected, the selected chart accepts 5-minute or 15-minute candles and a one-session or five-session range. Times mark the start in IST. Session VWAP uses volume-weighted typical prices. Chart intervals do not change daily breakout rules. Run `node scripts/feed-test.mjs` to test batching, intervals and connection recovery with simulated data.


## Version 7 · Breakouts and backtests

NSE closes shows eligible daily histories with the archive session date. The FYERS list shows the broker symbols you loaded, and Live scan shows priced members of a running market-wide scan. Use All checked stocks to inspect non-matches. The chart shows when the prior high occurred. The chart range and breakout lookback are independent.

Opening the FYERS dialog from Breakouts copies all current filtered results into the symbol field, including results beyond the first page. Current list restores the existing selection. Add full NSE list appends the eligible archive symbols. The new selection takes effect when you load it. Changing the broker list restarts quote monitoring and ends an active broad scan. Watchlist stars are independent.

Historical replay has separate candles and cancellation. It leaves your selected symbols, FYERS connection, scanner and alarms in place. Replay uses completed sessions and the historical date range in the Backtest header. A historical signal does not confirm a current breakout. Run `node scripts/replay-test.mjs` to test list coverage and replay isolation using synthetic responses.

## Version 8 · Watchlist, dates and chart controls

Reloading FYERS stocks and history from Watchlist keeps the tab, search, filters, selected symbol and chart interval. A valid same-tab FYERS session can also restore this view after page reload. The chosen symbol must still belong to the loaded, filtered watchlist.

Click the active 5m or 15m button again, or choose Daily, to return to the last daily range. Daily charts show 40 sessions by default. Switching stocks keeps the selected 5D, 10D, 20D, 40D or 60D range when available. Saved one-session daily views reopen at 40D. The 1D option is available with 5m and 15m candles. Longer ranges than 5D return to Daily.

When FYERS reports a closed market, the app checks for newer completed daily bars on the selected broker row and visible watchlist rows that predate today. These requests share the existing rate limiter. Refresh quotes retries stale rows. Large lists still use the archive for the wider universe. Every dated row retains its last accepted daily data when newer history is unavailable. A mixed-date label identifies lists spanning multiple sessions.

The minute chart header displays the last completed chart candle and its start time in IST. Daily prices and signals keep their own session dates. A minute price never replaces the completed daily candle. The market-wide archive and historical replays stay separate. Run `node scripts/dates-test.mjs` to check the date and chart behavior with simulated data.
