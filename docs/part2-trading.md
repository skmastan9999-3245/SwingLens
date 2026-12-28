# V9 Part 2 — cached daily strategy and portfolio research

This is a research engine, not an order execution system, not a recommendation to buy, and
not a promise of investment returns. All setups use **completed daily OHLCV candles**.
A cached report may be stale. No live prices, market-wide tick coverage, fundamentals,
corporate actions or successful broker connectivity are inferred from a local fixture.

## Signal contract

`StrategySignals.evaluate(symbol, bars)` retains the original V9 plan JSON and Java getters:
`strategy, symbol, trigger, stop, target, rewardRisk, volume, averageVolume20, relativeVolume`.
The benchmark overload `evaluate(symbol, bars, benchmark)` enables actual index-relative
strength if the caller supplies a genuine broad-index closing-price history. There is no
benchmark substitute. A missing exact date means no relative-strength setup. The other
four strategies continue to work without a benchmark.

| Strategy key | Closed-candle rule | Buy stop and protective price |
| --- | --- | --- |
| Momentum breakout | Close exceeds prior 20-session high, EMA20 above EMA50, close above EMA20, volume at least 1.5 times prior 20-session mean | Today's high / last 5 sessions' low |
| EMA pullback | Established rising EMA regime, prior close at/above prior EMA20, current low touches EMA20, bullish reclaim above EMA20 and prior high, relative volume >=1.1 | Today's high / last 5 sessions' low |
| VCP contraction | Three consecutive price-range contractions across 10, 5 and 5 sessions (middle <=80% of first, last <=70% of middle and <=6% width), final 5-session volume <=70% of preceding 15, close above EMA20 and within 5% of 55-session high | Most recent 5-session high / last 5-session low; **watch**, not already filled |
| Liquidity sweep (ICT/SMC) | Daily low under prior 20-session support, bullish close reclaims support and is in upper third of range, lower wick >=25% of range, relative volume >=1.25, EMA20 above EMA50 | Today's high / sweep candle low |
| Relative strength breakout | Stock/benchmark price ratio improves >=5% over an exactly date-aligned 63-session interval, stock rises >=5%, resistance breakout, bullish trend, relative volume >=1.2 | Today's high / last 5 sessions' low |

Every plan requires a positive protective level and no more than 10% planned price risk.
The target is 2R from the trigger. Momentum, EMA, VCP, sweep and RS are separate,
potentially overlapping setup flags. The ICT/SMC rule is one transparent daily OHLC
liquidity-sweep proxy, **not** proof of actual liquidity, order blocks, market positioning,
institutional intent, fair value gaps or intraday structure. No arbitrary scores or win
probabilities are assigned. Gaps >35% or missing periods >12 calendar days reset indicators;
this is a data-quality heuristic, **not** authoritative corporate-action detection.

## Shared-capital strategy replay

```java
var cfg = Backtest.Config.defaults();
var result = Backtest.portfolio(
    histories,        // Map<String,List<BreakoutScanner.Candle>>; sorted cached dates
    benchmark,        // genuine daily index candles, or List.of() if missing
    LocalDate.parse("2025-01-01"),
    LocalDate.parse("2025-12-31"),
    cfg,
    Set.of(StrategySignals.MOMENTUM, StrategySignals.PULLBACK)
);
```

The overload without a strategy set runs all five strategies in one portfolio.
`Backtest.runStrategies(symbol, bars, benchmark, from, to, cfg, strategySet)` is the
single-symbol equivalent. The legacy `Backtest.run(...)` next-open percentage-stop
API is unchanged; the new portfolio API instead replays the **actual strategy plans**.

Config fields: initialCapital, riskFraction (fraction, 0.01 = 1%), maxPositionFraction,
maxPositions, maxSessions, feeBps and slippageBps (**per side**), maxEntryGapFraction.
Defaults: 100,000 capital units, 1% planned risk budget per entry, 20% cap per
position, up to 5 positions, 20 completed sessions holding period, 20 bps estimated
fees and 5 bps estimated slippage per side, 2% maximum opening gap above entry trigger.
These are editable research assumptions, not personalized risk recommendations or
actual broker fees. All percentage metrics are fractions (0.12 = 12%).

- Only a following session can fill a buy stop; untriggered orders expire and missing
  sessions invalidate the setup. Entry is max(next open, trigger), plus modeled slippage.
  Skip opening invalidations, excessive gaps, actual price risk >10%, and actual R:R <1.
  Preserve the original protective level and target rather than moving them after gaps.
- Shared cash, whole shares, no leverage/shorts, max positions, no repeated symbol
  while open. Orders use prior-close equity for sizing; entry reservations precede
  exits. Same-day stop and target overlap is resolved stop-first. For a stop gap,
  exit at opening price less modeled slippage; a target gap gets conservative
  target-limit execution. Time exits occur at close. Costs affect realized P&L and
  marked equity. Slippage represents execution friction, not an observed fill.
- At period end, sell simulated positions with an actual closing candle on the last
  session; otherwise keep an explicitly stale open position at its last cached mark.
  No future price is filled in. `maxDrawdown` is a positive loss fraction from modeled
  daily closing-equity peak. Win rate and profit factor are null when undefined.
- Strategy stats show signals, fills and realized results in the **shared** portfolio;
  they are not five independently capitalized strategy return series. Multiple
  strategies may compete for one symbol. Ranking uses known relative volume first,
  then symbol, then strategy order.
- The backtest avoids future strategy data and does bounded-window evaluation after
  one EMA pass. It includes explicit cancellation checks. Arrays of historical fills
  and daily equity can still be large; clients should bound date range and universe.
- Data gaps, survivorship bias (current universe vs point-in-time constituents),
  unverified corporate actions, fees/taxes, bid/ask spreads, partial fills, market
  impact, price bands and intraday order sequence remain limitations. Past simulated
  returns are not future probabilities; do not treat output as live fill evidence.

Result fields include start/end (actual ISO dates), source, benchmarkAvailable
(benchmark history was supplied, not complete coverage), eligibleSymbols, skippedOrders,
config, initialCapital, finalEquity, netReturn, maxDrawdown, winRate, profitFactor,
totalCosts (executed modeled fees/slippage), cagr (annualized return only for >=365 calendar days, otherwise null), trades, curve, perStrategy, openPositions.
The portfolio trade record has signal/entry/exit ISO dates, strategy/symbol, qty,
entry/stop/target/exit, netPnl/netReturn, costs and reason.

## Optional research inputs (do not fabricate)

`CorporateActions.adjustRaw(raw, explicitActions, asOf)` is opt-in. It normalizes
unadjusted OHLCV using source-labelled split/bonus share factors already verified by
the caller (2-for-1 split or 1-for-1 bonus => factor 2). It excludes future actions.
It does **not** verify these source labels, guess actions from gaps, process dividends
or assume FYERS bars are unadjusted. Do not apply it if source prices are adjusted.

`TrendResearch.technical(symbol, bars, benchmark, asOf)` computes descriptive
252/126-session price returns, proximity to annual high, daily traded-value proxy,
EMA50/EMA200, optional index-relative return and a transparent price-screen flag.
It needs 253 completed sessions. The price screen is **not** a multibagger forecast.

`TrendResearch.quarterly(quarters, asOf)` can compare reported revenue and profit
with the comparable prior-year quarter (same currency and units). It filters on
publication date to avoid lookahead, recognizes later reported revisions as of their
publication, and leaves growth null for missing data/nonpositive denominators.
No quarterly filing feed is configured in this implementation. Without actual
reported inputs, the status is "Quarterly fundamentals unavailable".

A real live/intraday scanner, verified corporate-action or fundamental data feed,
alert delivery, and on-user-PC execution against authenticated FYERS history remain
separate integration/validation gates. Do not label mock data or offline tests "live".

## Confirmed zones and chronological holdout

`PriceZones.detect(bars, asOf, lookback, left, right, maxPerSide)` returns supply and
demand wick zones from strict swing pivots **only after** the specified right-hand
confirmation candles have closed. A demand zone spans the pivot low to its body
low; a supply zone spans body high to pivot high. Touches are counted after
confirmation and a close beyond the outer extreme invalidates the zone. Results
include pivotDate, confirmedDate, low/high, post-confirmation touches, brokenOn,
and active. This proxy is not a measurement of actual resting orders or a complete
ICT/SMC methodology. Chart clients must distinguish active vs invalidated zones.

`StrategyValidation.evaluate(histories, benchmark, trainFrom, trainTo, testFrom,
testTo, baseConfig, candidates, minTrainingTrades)` compares a bounded set of
user-specified strategy subsets, hold periods and entry-gap thresholds with
identical cash/risk/cost assumptions. Each
`new StrategyValidation.Candidate(id, strategySet, maxSessions, maxEntryGapFraction)`
has predeclared parameters. The engine selects highest training net return
among candidates satisfying the minimum closed-trade count, with lower
drawdown then ID as deterministic tie-breaks. A disjoint later holdout is
evaluated **only once** using that selected candidate. Training rows are
physically filtered on trainTo; earlier rows are permitted as holdout indicator
warm-up, but cash and positions reset at holdout start. If trade count is
insufficient, selectedId and holdout are null, not a fake winning strategy.
Caps: 12 candidates, 200 symbols, 200,000 bars. This is a single chronological
out-of-sample validation, not statistical significance, repeated walk-forward
optimization, cross-validation, or proof of generalization; avoid tuning after
viewing holdout results.

## Offline fixture test

```bash
BUILD=$(mktemp -d)
java -m jdk.compiler/com.sun.tools.javac.Main -d "$BUILD" \
  java-runner/src/main/java/com/swinglens/{BreakoutScanner,StrategySignals,Backtest,StrategyFixtures,CorporateActions,TrendResearch,PriceZones,StrategyValidation}.java
java -cp "$BUILD" com.swinglens.StrategyFixtures
rm -rf "$BUILD"
```

Synthetic fixtures verify strategy detection/filters, the old backtest fixture,
benchmark alignment, corporate-action discontinuity guard, strict chronology, portfolio
cash/position constraints, deterministic ties, no future leakage, buy-stop gap rules,
same-day stop-first exits, actual gap-stop behavior, costs, realized/marked accounting,
missing-price handling, cancellation, explicit split normalization and dated quarterly
comparisons, confirmed/invalidation pivot zones, CAGR duration guard, chronological holdout
selection and no parameter selection on future data. They do not validate strategy profitability.
