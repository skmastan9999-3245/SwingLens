package com.swinglens;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Daily, long-only research setups. Every signal uses closed candles only. */
public final class StrategySignals {
    private StrategySignals() {}

    public static final String MOMENTUM = "Momentum breakout";
    public static final String PULLBACK = "EMA pullback";
    public static final String VCP = "VCP contraction";
    public static final String SWEEP = "Liquidity sweep (ICT/SMC)";
    public static final String RELATIVE_STRENGTH = "Relative strength breakout";
    public static final String QUALITY = "Quality trend breakout (experimental)";
    public static final List<String> STRATEGIES =
            List.of(MOMENTUM, PULLBACK, VCP, SWEEP, RELATIVE_STRENGTH, QUALITY);

    // Preserve the V9 plan JSON contract and its accessors.
    public record Plan(String strategy, String symbol, double trigger, double stop, double target,
                       double rewardRisk, long volume, double averageVolume20, double relativeVolume) {}

    public static List<Plan> evaluate(String symbol, List<BreakoutScanner.Candle> bars) {
        return evaluate(symbol, bars, List.of());
    }

    /** A genuine benchmark (e.g. cached NIFTY 50 daily candles) is optional, never inferred. */
    public static List<Plan> evaluate(String symbol, List<BreakoutScanner.Candle> bars,
                                      List<BreakoutScanner.Candle> benchmark) {
        return prepare(symbol, bars, Benchmark.of(benchmark)).plansAt(bars.size() - 1);
    }

    /** Prepare a date index once so a whole historical replay has linear, bounded-window work. */
    static Series prepare(String symbol, List<BreakoutScanner.Candle> bars, Benchmark benchmark) {
        return new Series(symbol, bars, benchmark);
    }

    static final class Benchmark {
        private final Map<LocalDate, Double> closes;

        private Benchmark(Map<LocalDate, Double> closes) {
            this.closes = closes;
        }

        static Benchmark of(List<BreakoutScanner.Candle> candles) {
            Objects.requireNonNull(candles, "benchmark");
            Map<LocalDate, Double> values = new HashMap<>();
            LocalDate previous = null;
            for (var candle : candles) {
                if (previous != null && !candle.date().isAfter(previous))
                    throw new IllegalArgumentException("Benchmark dates must be strictly chronological");
                values.put(candle.date(), candle.close());
                previous = candle.date();
            }
            return new Benchmark(Map.copyOf(values));
        }

        boolean available() {
            return !closes.isEmpty();
        }

        /** Exact aligned dates; never forward-fill, use newer data, or compare positional indexes. */
        double excessReturn(BreakoutScanner.Candle before, BreakoutScanner.Candle now) {
            Double a = closes.get(before.date()), b = closes.get(now.date());
            if (a == null || b == null || a <= 0 || b <= 0) return Double.NaN;
            return (now.close() / before.close()) / (b / a) - 1.0;
        }
    }

    static final class Series {
        final String symbol;
        final List<BreakoutScanner.Candle> bars;
        private final Benchmark benchmark;
        private final double[] ema20, ema50, ema200;
        private final int[] reset;

        private Series(String symbol, List<BreakoutScanner.Candle> bars, Benchmark benchmark) {
            if (symbol == null || symbol.isBlank()) throw new IllegalArgumentException("Symbol required");
            this.symbol = symbol;
            this.bars = List.copyOf(bars);
            this.benchmark = Objects.requireNonNull(benchmark);
            int n = this.bars.size();
            ema20 = new double[n];
            ema50 = new double[n];
            ema200 = new double[n];
            reset = new int[n];
            for (int i = 0; i < n; i++) {
                var b = this.bars.get(i);
                if (i == 0) {
                    ema20[i] = ema50[i] = ema200[i] = b.close();
                    continue;
                }
                var prev = this.bars.get(i - 1);
                if (!b.date().isAfter(prev.date()))
                    throw new IllegalArgumentException("Candles must be strictly chronological");
                // Treat severe discontinuities as unresolved data/possible corporate actions.
                // This is a guardrail, not a split detector or a substitute for adjusted data.
                boolean discontinuity = Math.abs(b.open() / prev.close() - 1) > .35 ||
                        ChronoUnit.DAYS.between(prev.date(), b.date()) > 12;
                reset[i] = discontinuity ? i : reset[i - 1];
                if (discontinuity) {
                    ema20[i] = ema50[i] = ema200[i] = b.close();
                } else {
                    ema20[i] = ema20[i - 1] + (b.close() - ema20[i - 1]) * 2 / 21;
                    ema50[i] = ema50[i - 1] + (b.close() - ema50[i - 1]) * 2 / 51;
                    ema200[i] = ema200[i - 1] + (b.close() - ema200[i - 1]) * 2 / 201;
                }
            }
        }

        List<Plan> plansAt(int i) {
            if (i < 54 || i - reset[i] < 54) return List.of();
            var b = bars.get(i);
            var previous = bars.get(i - 1);
            double fast = ema20[i], slow = ema50[i];
            double average = averageVolume(i - 20, i);
            double rv = average > 0 ? b.volume() / average : 0;
            double resistance = high(i - 20, i);
            double support = low(i - 20, i);
            double recentLow = low(i - 4, i + 1);
            boolean trend = fast > slow;
            var out = new ArrayList<Plan>(STRATEGIES.size());

            // Compatible with the original momentum fixture and preceding-20-session resistance.
            if (trend && b.close() > fast && b.close() > resistance && rv >= 1.5) {
                add(out, MOMENTUM, i, b.high(), recentLow, average, rv);
            }

            // Buy-stop plan after a bullish reclaim of an established rising EMA20.
            if (trend && b.low() <= fast && b.close() > fast && b.close() > b.open()
                    && b.close() > previous.high() && previous.close() >= ema20[i - 1]
                    && rv >= 1.1) {
                add(out, PULLBACK, i, b.high(), recentLow, average, rv);
            }

            // Three sequential contractions (10, 5, 5 sessions) with declining recent volume.
            // This is a WATCH setup: entry occurs only if a following session triggers it.
            double wide = range(i - 19, i - 9);
            double middle = range(i - 9, i - 4);
            double narrow = range(i - 4, i + 1);
            double v15 = averageVolume(i - 19, i - 4), v5 = averageVolume(i - 4, i + 1);
            if (trend && b.close() > fast && wide > 0 && middle > 0 && narrow > 0
                    && middle <= wide * .8 && narrow <= middle * .7 && narrow <= .06
                    && v15 > 0 && v5 <= v15 * .7
                    && b.close() >= high(i - 54, i + 1) * .95) {
                add(out, VCP, i, high(i - 4, i + 1), recentLow, average, rv);
            }

            // Explicit OHLC proxy for sell-side liquidity sweep/reclaim; no claims about order
            // blocks, actual order-flow liquidity, institutional intent or intraday structure.
            double candleRange = b.high() - b.low();
            double lowerWick = Math.min(b.open(), b.close()) - b.low();
            if (trend && candleRange > 0 && b.low() < support && b.close() > support
                    && b.close() > b.open() && b.close() >= b.high() - candleRange / 3
                    && lowerWick >= candleRange * .25 && rv >= 1.25) {
                add(out, SWEEP, i, b.high(), b.low(), average, rv);
            }

            // A 63-session stock/benchmark ratio (true index-relative strength, not RSI).
            if (i >= 63 && i - reset[i] >= 63 && trend && b.close() > fast
                    && b.close() > resistance && rv >= 1.2) {
                var prior = bars.get(i - 63);
                double excess = benchmark.excessReturn(prior, b);
                if (b.close() / prior.close() - 1 >= .05 && excess >= .05)
                    add(out, RELATIVE_STRENGTH, i, b.high(), recentLow, average, rv);
            }
            // Experimental stricter liquidity/trend filter, not a profitable-return claim.
            // Keep the original five rules available for same-cost comparison.
            if (i - reset[i] >= 199 && i >= 55 && slow > ema200[i]
                    && slow > ema50[i - 1] && previous.close() > ema50[i - 1]
                    && b.close() > slow && b.close() > high(i - 55, i)
                    && b.close() / slow <= 1.12 && b.open() / previous.close() <= 1.03
                    && candleRange > 0 && b.close() >= b.high() - candleRange * .3
                    && rv >= 1.5 && (b.high() - recentLow) / b.high() <= .06) {
                double turnover = 0;
                for (int j = i - 20; j < i; j++) turnover += bars.get(j).close() * bars.get(j).volume() / 20;
                if (turnover >= 50_000_000) add(out, QUALITY, i, b.high(), recentLow, average, rv);
            }
            return List.copyOf(out);
        }

        private void add(List<Plan> out, String strategy, int i, double entry, double stop,
                         double average, double rv) {
            double distance = entry - stop;
            double target = entry + 2 * distance;
            if (stop > 0 && distance > 0 && distance / entry <= .10 && Double.isFinite(target)
                    && average > 0 && Double.isFinite(rv)) {
                out.add(new Plan(strategy, symbol, entry, stop, target, 2.0,
                        bars.get(i).volume(), average, rv));
            }
        }

        private double high(int start, int end) {
            double max = 0;
            for (int i = start; i < end; i++) max = Math.max(max, bars.get(i).high());
            return max;
        }

        private double low(int start, int end) {
            double min = Double.POSITIVE_INFINITY;
            for (int i = start; i < end; i++) min = Math.min(min, bars.get(i).low());
            return min;
        }

        private double range(int start, int end) {
            return high(start, end) / low(start, end) - 1;
        }

        private double averageVolume(int start, int end) {
            double total = 0;
            for (int i = start; i < end; i++) total += bars.get(i).volume();
            return total / (end - start);
        }
    }
}
