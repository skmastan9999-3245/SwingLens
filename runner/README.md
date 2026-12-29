# SwingLens private runner

Use the files in the root of the extracted package. The existing web app source is included. Node and a web hosting account are unnecessary for the local dashboard.

## First run

On Windows install Python 3.11 or 3.12 and JDK 17 or 21 on PATH. Run start-all.bat from the extracted folder. On Linux or macOS run ./start-all.sh. The launchers make a local Python environment, install dependencies, compile Java and serve http://127.0.0.1:8765. The app needs internet for the initial install. The default synthetic replay can run offline afterwards. Stop with Ctrl+C. Start only one instance.

The Java program builds bars aligned to 09:15 IST. It consumes ticks, accumulates volume changes and sends each dirty symbol's latest quote up to four times per second. Candle events are separate. Python stores candle and alert batches and streams a dashboard snapshot every second. The local profile uses process pipes and SQLite. The Docker profile inserts a Redis stream between the Java output reader and the strategy consumer, and uses PostgreSQL. Redis is a transient queue, not a replay archive. The app stores bars and alerts rather than every raw tick.

## Data sources

The default starts in replay mode. 24 fictitious SIM symbols warm up for 125 simulated minutes and then advance approximately one minute per real second. The simulated calendar skips weekends only. This is for functionality, not performance claims.

The first run creates runner/settings.json. Edit symbols there using bare NSE equity codes. To change mode temporarily on Windows, run choose-feed.bat and enter the mode number. For other systems, after first start use runner/.venv/bin/python runner/launch.py --choose. For unattended launch provide SWING_MODE and the required credentials in the process environment. Never use a broker password, PIN, API secret or shared credentials. No login automation or order API is included. Use only market data you are entitled to access. Do not expose this private server on a public address.

- kite uses KITE_API_KEY and KITE_ACCESS_TOKEN obtained through your own authorised Kite Connect login. Requires market data entitlement. The startup instrument master maps 1–3,000 exact cash symbols. One full-mode WebSocket is used. Connection retries use backoff. Renew expired tokens through your broker and restart. See https://kite.trade/docs/connect/v3/websocket/ and https://kite.trade/docs/connect/v3/market-quotes/.
- fyers uses FYERS_ACCESS_TOKEN in app_id:access_token format. The official Python SDK receives SymbolUpdate events and forwards stock ticks to Java. The interactive chooser installs the optional package. For environment launch, install runner/requirements-fyers.txt in the virtual environment first. Choose symbols within your plan. SDK log files may be written to runner/data. Treat this directory as private. See https://pypi.org/project/fyers-apiv3/.
- csv reads runner/data/ticks.csv sorted by epoch seconds. Use the examples header. Volume means cumulative traded shares for that day. Change speed in the settings file to accelerate. It retains the final partial bar as unfinished. The csv and replay histories each reset on starting that same mode. Live bar history persists by broker. The live in-memory signal windows restart on launch.
- replay is independent of commercial data. For predictable results, do not mix replay symbols with real symbol codes.

Use only normal trading hours 09:15–15:30 IST. The code does not model special sessions, holidays, exchange outages or exact auction fills. The first bar per interval is marked partial. The runner discards ticks for closed minutes, older times, and volume reversals within the session. After detected interruptions the first bar is incomplete. A quiet instrument has no synthetic candles. No automatic missing-tick backfill. Check stale labels, especially for thinly traded stocks. Prices are based on observed trades. Session change is relative to the first observed tick in the process, not the official previous close.

## Dashboard and analysis

The watchlist supports search, signal filters, and 100-row expansion. Click a symbol or alert for the chart. Drag the chart horizontally, use the wheel or +/- for zoom, and choose Latest to reset. The chart shows up to 400 completed bars per interval, volume and EMA 20. Faded bars are partial. The dashboard shows the latest 120 alert events, and the database retains earlier events.

The Screener link opens the bundled SwingLens desk at /desk. Its original daily chart archive is separate and requires internet. Its cloud broker login, accounts, cloud watchlist sync, live earnings provider and cloud sector APIs are not hosted locally. Use the runner for broker data. The EPS scanner opens /desk#eps in private file mode. Import same-quarter forecast and actual snapshots with a prior forecast date as instructed, then click Send EPS pairs to private runner to merge displayed matches into data/earnings.csv. Another option is to supply that file directly using examples/earnings.csv headings. The file is checked every second. Dates are ISO. Supply estimates actually known before the announcement. Historical forecast revisions and missing rows may bias results. A report is eligible only from the following calendar day for up to 30 days. Synthetic replay ignores earnings.

Signals use closed 5-minute candles. The first signal needs 21 nonpartial bars. A signal is a research observation. Reference levels use the signal close. Backtest entries use the following open.
- Volume breakout requires close above the last 20 highs and volume at least 1.5 times their average.
- Pullback recovery requires prior close 5–15% below the prior 20-bar peak, then a close above the prior high.
- Gap reclaim requires an open at least 2% below the previous close and a close above the prior high.
- RSI recovery uses a simple rolling 14-change RSI crossing back to 30 or higher.
- EPS momentum requires a qualifying EPS surprise, a close above the previous high and at least 1.2 times average volume. The initial surprise threshold is 15%, editable in settings.json.

The original eight small-cap studies remain in the bundled SwingLens desk. The five local runner rules are a separate model. No AI prediction or live sector ranking is used.

## Backtests

Recorded 5m reads saved completed bars from the selected feed. For daily data put adjusted daily OHLCV in runner/data/daily.csv using the header in examples/daily.csv. Examples are not loaded automatically. At least 31 bars per stock are needed. Ten observed bars must be available after the signal. Missing periods are not reconstructed. Stops are 5% below entry, targets 10% above. Opening gaps fill at open, otherwise stop first when ambiguous. Time exits use the tenth close. Round-trip friction is 0.30 percentage points. One position per rule per symbol, no shared capital cap. The percentages represent per-trade means, not portfolio performance. Export trades saves the last run. No live broker testing or profitability validation is implied.

## Optional Docker stack

Install Docker with Compose. In the project root create runner/data and set SWING_DB_PASSWORD to a unique long random alphanumeric value in the shell. Keep it for future starts with that volume. Run docker compose up --build. Open http://127.0.0.1:8765. The Compose configuration reads runner/settings.example.json for symbols. It defaults to replay, overridden by SWING_MODE. Credentials can be set in the current shell. The host port is loopback only. Redis and PostgreSQL have no published ports. Stop with docker compose down. Keep database volumes private. Do not use this profile on an untrusted shared machine.

## Reproducible checks

Run these in runner with its Python environment active and the normal server stopped.

    java -m jdk.compiler/com.sun.tools.javac.Main -d build java/Market.java tests/MarketTest.java
    java -ea -cp build MarketTest
    python tests/check.py
    python tests/throughput.py

The integration check starts a temporary isolated copy, replays synthetic data and exercises local HTTP, SSE, EPS import and backtests. The throughput benchmark feeds a finite Java process and then parses its output in Python, without database, web browser or broker. It is not a latency guarantee.

## Smart Universe / Prime (new)

In Windows, stop the previous terminal with Ctrl+C, then open **choose-feed.bat** in the new extracted copy. Choose 5 for FYERS Standard Smart or 6 for FYERS Prime. Enter an active FYERS app_id:access_token locally. Do not send a token to anyone or expose the local web server. Prime option requires an actual eligible subscription; it does not unlock or bypass broker limits. Options 1–4 remain available.

**Standard Smart:** Uses the official FYERS downloaded NSE capital market JSON master, active EQ series only, capped at 5,000 available symbols. Every normal trading-session sweep requests up to 50 symbols at once, one call every 2.1 seconds or slower, at a 10-minute start-to-start interval. 5,000 names need 100 requests/sweep; up to 38 sweeps in a 375-minute session means ~3,800 requests. Separate local budgets cap quotes at 4,000 attempts and screeners at 40 attempts per IST date, with a persistent quota ledger. A detected rate-limit/auth error pauses REST for the date. The provider limits apply across the account: other apps can consume capacity; do not run concurrent copies. The scanner attempts an all-stocks breakout screener discovered from the official config; if the SDK or filter is unavailable, it uses quote ranking only. Snapshot retrieval time is not a last trade timestamp. No REST quote is fed as a tick or fabricated candle.

The shortlist pins the manual symbols in settings.json, then ranks snapshots by dated EPS import (research only), official screener matches, session-high proximity, recovery and market activity. Ranking is not a validated return prediction. The scanner holds newly added symbols for 110 minutes to allow 21 complete 5m bars, limits churn to 10 replacements per sweep after warmup, and maintains at most 100 intended live subscriptions. On rotation, the old socket attempts official unsubscribe, closes before starting another, and marks in-progress bars incomplete. Disconnected/retired/stale values are labelled and suppressed from active signals; alert history remains visible. Fresh symbols need time to build live candles; no missing-data reconstruction.

**Prime:** Downloads the same active NSE EQ universe and subscribes to up to 5,000 available symbols in one feed; the actual number of eligible EQ symbols may be lower. No REST snapshot sweep is required. The service still depends on your plan, broker permission, market hours, network and machine capacity. Actual live performance is unverified. Quotes are not guaranteed to update for every stock each second. The runner uses normal NSE hours and does not model holidays or special sessions. Keep the data on your private PC only. No order placement.

Dashboard separates quote snapshots and live ticks, with source, last trade, fetched time, intended vs fresh subscriptions, and request budget. Use the separate original Screener desk for daily historical research. EPS estimates still require dated imported data. Existing research results do not prove profitability.

Official docs:
- https://support.fyers.in/portal/en/kb/articles/what-are-the-fyers-api-rate-limits-for-standard-and-prime-plans
- https://fyers.in/api-docs/v3/api/market-data/quotes/
- https://fyers.in/api-docs/v3/api/market-data/screeners/config
- https://fyers.in/api-docs/v3/api/market-data/screeners/standard-screeners
- https://fyers.in/api-docs/v3/api/market-information/symbol-master/symbol-master-json/
- https://fyers.in/api-docs/v3/api/websockets/data-socket/overview/data-socket-unsubscribe-and-connection-management

New offline fixture test: `python tests/smart_check.py` (5,000 mocked symbols, 50-per-batch parsing, request cap persistence, 429 pause, warmup/rotation, screeners and Prime cap). This is not a broker live test.
