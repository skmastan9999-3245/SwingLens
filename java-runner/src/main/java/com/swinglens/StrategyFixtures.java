package com.swinglens;

import java.time.LocalDate;
import java.util.*;

/** Offline deterministic fixtures. No external calls, credentials, or fabricated market results. */
public final class StrategyFixtures {
    private static final LocalDate START = LocalDate.of(2025, 1, 1);

    public static void main(String[] args) {
        run();
        System.out.println("Part 2 strategy and portfolio self-test passed");
    }

    public static void run() {
        var momentum = momentum(60);
        var signal = StrategySignals.evaluate("NSE:TEST-EQ", momentum);
        check(has(signal, StrategySignals.MOMENTUM), "momentum missing");
        var plan = signal.stream().filter(p -> p.strategy().equals(StrategySignals.MOMENTUM))
                .findFirst().orElseThrow();
        check(plan.trigger() > plan.stop() && plan.target() > plan.trigger()
                && plan.relativeVolume() == 3.0 && close(plan.rewardRisk(), 2), "momentum trade levels");
        var quiet = new ArrayList<>(momentum);
        var candle = quiet.getLast();
        quiet.set(quiet.size() - 1, new BreakoutScanner.Candle(candle.date(), candle.open(),
                candle.high(), candle.low(), candle.close(), 1000));
        check(!has(StrategySignals.evaluate("NSE:TEST-EQ", quiet), StrategySignals.MOMENTUM),
                "momentum must require volume");

        var pullback = trending(59, .5);
        pullback.add(candle(59, 126, 132, 122, 131, 1800));
        check(has(StrategySignals.evaluate("NSE:PULL-EQ", pullback), StrategySignals.PULLBACK),
                "EMA reclaim missing");
        var sweep = trending(59, .3);
        sweep.add(candle(59, 114, 118.3, 110, 117.5, 1800));
        check(has(StrategySignals.evaluate("NSE:SWEEP-EQ", sweep), StrategySignals.SWEEP),
                "liquidity sweep missing");
        var vcp = trending(40, .5);
        for (int i = 40; i < 50; i++) vcp.add(candle(i, 118, 124, 110, 119, 1400));
        for (int i = 50; i < 55; i++) vcp.add(candle(i, 119, 123, 115, 120, 1000));
        for (int i = 55; i < 60; i++) vcp.add(candle(i, 119.5, 121, 118, 120.5, 500));
        check(has(StrategySignals.evaluate("NSE:VCP-EQ", vcp), StrategySignals.VCP),
                "VCP watch missing");
        var stock = momentum(75);
        var benchmark = trending(75, .02);
        check(has(StrategySignals.evaluate("NSE:RS-EQ", stock, benchmark),
                StrategySignals.RELATIVE_STRENGTH), "benchmark-relative signal missing");
        check(!has(StrategySignals.evaluate("NSE:RS-EQ", stock), StrategySignals.RELATIVE_STRENGTH),
                "RS must not be fabricated without a benchmark");
        var incompleteIndex = new ArrayList<>(benchmark);
        incompleteIndex.remove(11); // Exact start alignment for stock session 74 minus 63.
        check(!has(StrategySignals.evaluate("NSE:RS-EQ", stock, incompleteIndex),
                StrategySignals.RELATIVE_STRENGTH), "RS must require exact benchmark dates");
        check(!has(StrategySignals.evaluate("NSE:RS-EQ", stock, trending(75, 4.0)),
                StrategySignals.RELATIVE_STRENGTH), "RS must require actual outperformance");

        var quality = new ArrayList<BreakoutScanner.Candle>();
        for (int i=0;i<220;i++) {
            double value=100+i*.25;
            quality.add(candle(i,value-.12,value+.1,value-.3,value,1_000_000));
        }
        quality.add(candle(220,154.9,156.2,154.6,156.0,2_000_000));
        check(has(StrategySignals.evaluate("NSE:QUALITY-EQ",quality),StrategySignals.QUALITY),"Quality breakout should qualify on strong liquidity and trend");
        var lowTurnover=quality.stream().map(b->new BreakoutScanner.Candle(b.date(),b.open(),b.high(),b.low(),b.close(),b.volume()/1000)).toList();
        check(!has(StrategySignals.evaluate("NSE:QUALITY-EQ",lowTurnover),StrategySignals.QUALITY),"Quality experiment must reject low turnover");
        var discontinuous = new ArrayList<>(momentum);
        discontinuous.add(candle(60, 295, 300, 290, 299, 5000));
        check(StrategySignals.evaluate("NSE:GAP-EQ", discontinuous).isEmpty(),
                "large unexplained gap must suspend signals");
        try {
            var unordered = new ArrayList<>(momentum);
            Collections.swap(unordered, 10, 11);
            StrategySignals.evaluate("NSE:BAD-EQ", unordered);
            throw new AssertionError("unordered candles accepted");
        } catch (IllegalArgumentException expected) { /* expected */ }

        var legacy = new ArrayList<>(momentum);
        legacy.add(candle(60, 165, 180, 150, 170, 1000));
        var original = Backtest.run("NSE:TEST-EQ", legacy, .05, 1.5, 10, .001);
        check(original.size() == 1 && original.getFirst().entry() == 165
                && original.getFirst().reason().equals("stop") && original.getFirst().netReturn() < -.05,
                "legacy backtest changed");

        var both = new ArrayList<>(momentum);
        both.add(candle(60, 165, 210, 150, 170, 1000));
        var oneSlot = new Backtest.Config(100_000, .01, .2, 1, 20, 20, 5, .02);
        var all = Backtest.portfolio(Map.of("NSE:BBB-EQ", both, "NSE:AAA-EQ", both),
                List.of(), START.plusDays(60), START.plusDays(60), oneSlot, Set.of(StrategySignals.MOMENTUM));
        check(all.trades().size() == 1 && all.skippedOrders() == 1, "capital/position cap not enforced");
        var trade = all.trades().getFirst();
        check(trade.symbol().equals("NSE:AAA-EQ") && trade.reason().equals("stop"),
                "tie-break or stop-first execution");
        check(trade.entryDate().equals(START.plusDays(60).toString())
                && trade.signalDate().equals(START.plusDays(59).toString()), "same-day lookahead");
        check(trade.quantity() > 0 && trade.entry() > 165 && trade.exit() < trade.stop()
                && trade.costs() > 0 && trade.netPnl() < 0 && all.maxDrawdown() > 0,
                "slippage, costs or drawdown");
        check(close(all.totalCosts(), trade.costs()) && close(all.finalEquity(), 100_000 + trade.netPnl())
                && all.perStrategy().getFirst().wins() == 0 && all.winRate() == 0.0,
                "portfolio accounting");
        check(all.curve().stream().allMatch(point -> point.cash() >= 0 && point.openPositions() <= 1),
                "negative cash or excess positions");

        var gap = new ArrayList<>(momentum);
        gap.add(candle(60, 170, 180, 168, 175, 1000));
        var refused = Backtest.runStrategies("NSE:TEST-EQ", gap, List.of(), START.plusDays(60),
                START.plusDays(60), oneSlot, Set.of(StrategySignals.MOMENTUM));
        check(refused.trades().isEmpty() && refused.skippedOrders() == 1,
                "excess entry gap should not fill");

        var stopGap = new ArrayList<>(momentum);
        stopGap.add(candle(60, 165, 167, 160, 166, 1000));
        stopGap.add(candle(61, 150, 152, 145, 151, 1000));
        var gapStop = Backtest.runStrategies("NSE:TEST-EQ", stopGap, List.of(), START.plusDays(60),
                START.plusDays(61), oneSlot, Set.of(StrategySignals.MOMENTUM));
        check(gapStop.trades().size() == 1 && gapStop.trades().getFirst().reason().equals("gap stop")
                && gapStop.trades().getFirst().exit() < 150, "stop gap unrealistic");

        var winners = new ArrayList<>(momentum);
        winners.add(candle(60, 165, 167, 160, 166, 1000));
        winners.add(candle(61, 200, 210, 190, 205, 1000));
        var won = Backtest.runStrategies("NSE:TEST-EQ", winners, List.of(), START.plusDays(60),
                START.plusDays(61), oneSlot, Set.of(StrategySignals.MOMENTUM));
        check(won.trades().size() == 1 && won.trades().getFirst().reason().equals("gap target")
                && won.trades().getFirst().exit() < 200 && won.winRate() == 1.0,
                "target gap execution");

        // Data appended AFTER the requested end date must not change any outcome.
        var after = new ArrayList<>(stopGap);
        after.add(candle(62, 150, 1000, 1, 600, 999_999));
        var repeat = Backtest.runStrategies("NSE:TEST-EQ", after, List.of(), START.plusDays(60),
                START.plusDays(61), oneSlot, Set.of(StrategySignals.MOMENTUM));
        check(repeat.equals(gapStop), "future candles changed past portfolio");

        // Historical studies should not liquidate a missing symbol at a guessed future price.
        var truncated = new ArrayList<>(momentum);
        truncated.add(candle(60, 165, 167, 160, 166, 1000));
        var calendarOnly = trending(62, .1);
        var stale = Backtest.portfolio(Map.of("NSE:TEST-EQ", truncated, "NSE:OTHER-EQ", calendarOnly),
                List.of(), START.plusDays(60), START.plusDays(61), oneSlot,
                Set.of(StrategySignals.MOMENTUM));
        check(stale.trades().isEmpty() && stale.openPositions().size() == 1
                && stale.openPositions().getFirst().stale(), "missing price was invented");

        // Explicit action normalization only: a future action cannot alter a past as-of series.
        var unadjusted = List.of(candle(0, 200, 204, 196, 202, 1000),
                candle(1, 100, 104, 98, 101, 2000));
        var split = new CorporateActions.Action(START.plusDays(1), 2, "test fixture");
        var normalized = CorporateActions.adjustRaw(unadjusted, List.of(split), START.plusDays(1));
        check(normalized.getFirst().close() == 101 && normalized.getFirst().volume() == 2000
                && normalized.getLast().equals(unadjusted.getLast()), "explicit split adjustment failed");
        check(CorporateActions.adjustRaw(unadjusted, List.of(split), START).getFirst()
                .equals(unadjusted.getFirst()), "future split leaked into earlier as-of");

        // Cached price-screen fields are descriptive and fundamentals require real input.
        var technical = TrendResearch.technical("NSE:TEST-EQ", trending(260, .5),
                List.of(), START.plusDays(259));
        check(technical.yearReturn() > 0 && technical.benchmarkRelativeReturn() == null
                && !technical.qualifiesPriceScreen(), "price-screen fields or turnover gate");
        var empty = TrendResearch.quarterly(List.of(), START.plusDays(800));
        check(empty.revenue() == null && empty.profitYoY() == null, "missing fundamentals fabricated");
        var priorQuarter = new TrendResearch.Quarter(START, START.plusDays(40), 100, 10,
                "INR", "crore", "fixture prior");
        var latestQuarter = new TrendResearch.Quarter(START.plusYears(1), START.plusYears(1).plusDays(40),
                125, 12, "INR", "crore", "fixture latest");
        var revised = new TrendResearch.Quarter(START.plusYears(1), START.plusYears(1).plusDays(90),
                150, 15, "INR", "crore", "fixture future revision");
        var comparable = TrendResearch.quarterly(List.of(priorQuarter, latestQuarter, revised),
                START.plusYears(1).plusDays(60));
        check(close(comparable.revenueYoY(), .25) && close(comparable.profitYoY(), .2),
                "report publication date or YoY comparison incorrect");

        // Confirm zones only once the right-hand pivot bars are actually available.
        var zoneBars = trending(18, 0);
        zoneBars.set(5, candle(5, 99, 103, 90, 101, 1000));
        zoneBars.set(11, candle(11, 103, 115, 97, 105, 1000));
        zoneBars.set(14, candle(14, 95, 97, 85, 88, 1000));
        var earlyZones = PriceZones.detect(zoneBars, START.plusDays(6), 20, 2, 2, 5);
        check(earlyZones.demand().isEmpty(), "future pivot confirmation leaked");
        var confirmedZones = PriceZones.detect(zoneBars, START.plusDays(7), 20, 2, 2, 5);
        check(confirmedZones.demand().stream().anyMatch(z -> z.low() == 90 && z.high() == 99
                && z.confirmedDate().equals(START.plusDays(7).toString()) && z.active()),
                "confirmed wick demand zone missing");
        var lateZones = PriceZones.detect(zoneBars, START.plusDays(17), 20, 2, 2, 5);
        check(lateZones.supply().stream().anyMatch(z -> z.low() == 105 && z.high() == 115)
                && lateZones.demand().stream().anyMatch(z -> z.low() == 90 && !z.active()
                && z.brokenOn().equals(START.plusDays(14).toString())), "supply or zone invalidation failed");

        // CAGR is shown only for a period of at least one calendar year.
        check(all.cagr() == null, "short sample misleadingly annualized");
        var longStudy = new ArrayList<>(both);
        for (int i = 61; i <= 425; i++) longStudy.add(candle(i, 170, 171, 169, 170, 1000));
        var annual = Backtest.runStrategies("NSE:TEST-EQ", longStudy, List.of(), START.plusDays(60),
                START.plusDays(425), oneSlot, Set.of(StrategySignals.MOMENTUM));
        check(annual.cagr() != null && close(annual.cagr(),
                Math.pow(annual.finalEquity() / annual.initialCapital(), 365.25 / 365) - 1),
                "CAGR calculation failed");

        // Holdout is physically excluded from candidate selection; choose once on training.
        var candidates = List.of(
                new StrategyValidation.Candidate("momentum", Set.of(StrategySignals.MOMENTUM), 20, .02),
                new StrategyValidation.Candidate("pullback", Set.of(StrategySignals.PULLBACK), 20, .02));
        var validation = StrategyValidation.evaluate(Map.of("NSE:TEST-EQ", longStudy), List.of(),
                START.plusDays(60), START.plusDays(60), START.plusDays(61), START.plusDays(65),
                oneSlot, candidates, 1);
        check("momentum".equals(validation.selectedId()) && validation.outOfSample() != null
                && validation.selectedTraining().trades().size() == 1, "train/holdout selection failed");
        var changedHoldout = new ArrayList<>(longStudy);
        changedHoldout.set(62, candle(62, 180, 195, 178, 190, 4000));
        var otherValidation = StrategyValidation.evaluate(Map.of("NSE:TEST-EQ", changedHoldout), List.of(),
                START.plusDays(60), START.plusDays(60), START.plusDays(61), START.plusDays(65),
                oneSlot, candidates, 1);
        check(validation.selectedId().equals(otherValidation.selectedId())
                && validation.trainingScores().equals(otherValidation.trainingScores()),
                "holdout data changed training selection");
        var insufficient = StrategyValidation.evaluate(Map.of("NSE:TEST-EQ", longStudy), List.of(),
                START.plusDays(60), START.plusDays(60), START.plusDays(61), START.plusDays(65),
                oneSlot, candidates, 2);
        check(insufficient.selectedId() == null && insufficient.outOfSample() == null,
                "holdout selected without sufficient training trades");
        try {
            StrategyValidation.evaluate(Map.of("NSE:TEST-EQ", longStudy), List.of(),
                    START.plusDays(60), START.plusDays(61), START.plusDays(61), START.plusDays(65),
                    oneSlot, candidates, 1);
            throw new AssertionError("overlapping train/holdout accepted");
        } catch (IllegalArgumentException expected) { /* expected */ }

        Thread.currentThread().interrupt();
        try {
            Backtest.portfolio(Map.of("NSE:TEST-EQ", both), List.of(), START.plusDays(60),
                    START.plusDays(60), oneSlot);
            throw new AssertionError("portfolio cancellation ignored");
        } catch (java.util.concurrent.CancellationException expected) {
            // expected
        } finally { Thread.interrupted(); }
    }

    private static boolean has(List<StrategySignals.Plan> signals, String strategy) {
        return signals.stream().anyMatch(p -> p.strategy().equals(strategy));
    }

    private static ArrayList<BreakoutScanner.Candle> trending(int size, double step) {
        var bars = new ArrayList<BreakoutScanner.Candle>();
        for (int i = 0; i < size; i++) {
            double p = 100 + i * step;
            bars.add(candle(i, p, p + 1, p - 1, p, 1000));
        }
        return bars;
    }

    private static ArrayList<BreakoutScanner.Candle> momentum(int size) {
        var bars = trending(size, 1);
        int i = size - 1;
        double p = 100 + i + 5;
        bars.set(i, candle(i, p, p + 1, p - 1, p, 3000));
        return bars;
    }

    private static BreakoutScanner.Candle candle(int i, double o, double h, double l, double c, long v) {
        return new BreakoutScanner.Candle(START.plusDays(i), o, h, l, c, v);
    }

    private static boolean close(double a, double b) {
        return Math.abs(a - b) <= 1e-8 * Math.max(1, Math.max(Math.abs(a), Math.abs(b)));
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
