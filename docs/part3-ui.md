# V9 research dashboard

The Overview / Screener uses the paired local runner without additional market-provider calls. It validates the scan report, groups trade plans by symbol, and requests the selected instrument's completed OHLCV candles using the authenticated loopback action:

```json
{"action":"history-symbol","symbol":"NSE:EXAMPLE-EQ","from":"2024-01-01","to":"2026-12-24"}
```

The response is `{"symbol":"NSE:EXAMPLE-EQ","candles":[["2026-12-24",100,110,98,105,42000]]}` (illustrative values only). The token used by the existing paired-runner connection stays in that connection. The UI never sends market-provider credentials or the pairing token to another service.

- Runner scan results are selectable and filterable by strategy, setup type, reward/risk, relative volume, price change and name. Selecting a symbol shows its available plans and selectable strategy, with the entry, stop, and target lines calculated by the runner.
- Candlesticks, EMA 20/50, 20-session VWAP, separate volume bars, keyboard/pointer crosshair and period selection use actual local or browser-cache candles; no generated fallback series.
- The chart identifies PC, FYERS/browser, and unavailable or older data. A scan older than three minutes or from an unreachable runner is marked stale. Imported scan files are identified as snapshots, not live scans. If an optional plan signal date differs from the final chart date, the UI identifies the mismatch.
- Existing explicit FYERS loading remains available and the source selector allows intentional fallback without automatically fetching the entire runner universe from FYERS.
- The technical checklist, experimental footprint study, CSV export, and Strategies/Fundamentals navigation are retained.
- Only authenticated runner history/scan data and selected daily broker requests are shown, never orders or guarantees. Legacy runners lacking the selected-symbol action show the history as unavailable; use FYERS/browser mode or update to the V9 runner.
- On a small viewport the workspace stacks vertically while the stock grid scrolls horizontally inside its panel.
- When the paired runner supports `live-report`, a separate provisional scanner strip shows up to eight reported live setups with quote/trigger levels and verification/receipt timestamps. It is not mixed with the completed-session chart, and no artificial alerts or browser notifications are generated.
