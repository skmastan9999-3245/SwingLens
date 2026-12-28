package com.swinglens;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** A descriptive price-growth screen and optional reported fundamentals, not a multibagger forecast. */
public final class TrendResearch {
    private TrendResearch() {}

    public record TechnicalProfile(String symbol, String asOf, String status, int sessions,
                                   Double close, Double yearReturn, Double halfYearReturn,
                                   Double belowYearHigh, Double avgTurnover20,
                                   Double ema50, Double ema200, Double benchmarkRelativeReturn,
                                   boolean qualifiesPriceScreen) {}

    /**
     * Requires 253 completed sessions through asOf; EMAs use available uninterrupted history. Thresholds are heuristics:
     * >=40% trailing 252-session return, >=15% trailing 126-session return, within 15% of
     * 252-session high, EMA50 > EMA200 and close > EMA50; daily traded-value proxy >= 5 crore
     * (currency units, intended for INR NSE data). Not a valuation or expected-return estimate.
     */
    public static TechnicalProfile technical(String symbol, List<BreakoutScanner.Candle> candles,
                                             List<BreakoutScanner.Candle> benchmark, LocalDate asOf) {
        if (symbol == null || symbol.isBlank()) throw new IllegalArgumentException("Symbol required");
        Objects.requireNonNull(candles, "candles");
        Objects.requireNonNull(asOf, "as-of date");
        var index = StrategySignals.Benchmark.of(benchmark);
        var bars = new ArrayList<BreakoutScanner.Candle>();
        LocalDate previous = null;
        int reset = 0;
        for (var b : candles) {
            if (previous != null && !b.date().isAfter(previous))
                throw new IllegalArgumentException("Candles must be strictly chronological");
            if (b.date().isAfter(asOf)) break;
            if (!bars.isEmpty()) {
                var p = bars.getLast();
                if (Math.abs(b.open() / p.close() - 1) > .35
                        || ChronoUnit.DAYS.between(p.date(), b.date()) > 12) reset = bars.size();
            }
            bars.add(b);
            previous = b.date();
        }
        int n = bars.size(), available = n - reset;
        if (available < 253) {
            String reason = reset > 0 ? "Insufficient history after unresolved discontinuity"
                    : "Need 253 completed sessions";
            return new TechnicalProfile(symbol, n == 0 ? null : bars.getLast().date().toString(),
                    reason, available, n == 0 ? null : bars.getLast().close(),
                    null, null, null, null, null, null, null, false);
        }
        var last = bars.getLast();
        var yearStart = bars.get(n - 253);
        double year = last.close() / yearStart.close() - 1;
        double half = last.close() / bars.get(n - 127).close() - 1;
        double high = 0, turnover = 0, fast = bars.get(reset).close(), slow = fast;
        for (int i = reset; i < n; i++) {
            var b = bars.get(i);
            fast += (b.close() - fast) * 2 / 51;
            slow += (b.close() - slow) * 2 / 201;
            if (i >= n - 252) high = Math.max(high, b.high());
            if (i >= n - 20) turnover += b.close() * b.volume() / 20;
        }
        double belowHigh = last.close() / high - 1;
        double excess = index.excessReturn(yearStart, last);
        boolean qualifies = year >= .40 && half >= .15 && belowHigh >= -.15
                && fast > slow && last.close() > fast && turnover >= 50_000_000;
        return new TechnicalProfile(symbol, last.date().toString(), "Price and volume only",
                available, last.close(), year, half, belowHigh, turnover, fast, slow,
                Double.isFinite(excess) ? excess : null, qualifies);
    }

    /** Reported quarterly values in identical, explicit units/currency; caller verifies source. */
    public record Quarter(LocalDate periodEnd, LocalDate publishedOn, double revenue,
                          double netProfit, String currency, String units, String source) {
        public Quarter {
            Objects.requireNonNull(periodEnd, "quarter end");
            Objects.requireNonNull(publishedOn, "publication date");
            if (publishedOn.isBefore(periodEnd) || !Double.isFinite(revenue) || revenue < 0
                    || !Double.isFinite(netProfit) || currency == null || currency.isBlank()
                    || units == null || units.isBlank() || source == null || source.isBlank())
                throw new IllegalArgumentException("Published quarterly values and provenance required");
        }
    }

    public record QuarterlyComparison(String status, String asOf, String periodEnd,
                                      String priorPeriodEnd, String currency, String units,
                                      Double revenue, Double priorRevenue, Double revenueYoY,
                                      Double profit, Double priorProfit, Double profitYoY,
                                      Double profitChange, String source, String priorSource) {}

    /** Uses only filings published by asOf; accepts restatements effective on their published date. */
    public static QuarterlyComparison quarterly(List<Quarter> reported, LocalDate asOf) {
        Objects.requireNonNull(reported, "reported quarters");
        Objects.requireNonNull(asOf, "as-of date");
        var byPeriod = new TreeMap<LocalDate, Quarter>();
        for (Quarter quarter : reported) {
            if (quarter.publishedOn().isAfter(asOf)) continue;
            Quarter old = byPeriod.get(quarter.periodEnd());
            if (old == null || quarter.publishedOn().isAfter(old.publishedOn())) {
                byPeriod.put(quarter.periodEnd(), quarter);
            } else if (quarter.publishedOn().equals(old.publishedOn()) && !quarter.equals(old)) {
                throw new IllegalArgumentException("Conflicting filings with same period/publication date");
            }
        }
        if (byPeriod.isEmpty()) return new QuarterlyComparison("Quarterly fundamentals unavailable",
                asOf.toString(), null, null, null, null, null, null, null, null, null,
                null, null, null, null);
        Quarter latest = byPeriod.lastEntry().getValue();
        Quarter prior = null;
        long best = Long.MAX_VALUE;
        LocalDate wanted = latest.periodEnd().minusYears(1);
        for (Quarter item : byPeriod.values()) {
            long delta = Math.abs(ChronoUnit.DAYS.between(wanted, item.periodEnd()));
            if (delta <= 15 && delta < best && item.currency().equals(latest.currency())
                    && item.units().equals(latest.units())) {
                prior = item;
                best = delta;
            }
        }
        Double revenueYoY = prior != null && prior.revenue() > 0
                ? growth(latest.revenue(), prior.revenue()) : null;
        // A negative or zero prior profit makes a percent change misleading.
        Double profitYoY = prior != null && prior.netProfit() > 0
                ? growth(latest.netProfit(), prior.netProfit()) : null;
        String status = prior == null ? "Comparable prior-year quarter unavailable"
                : prior.netProfit() <= 0 ? "Profit growth % unavailable: non-positive prior profit"
                : "Comparable reported quarter";
        return new QuarterlyComparison(status, asOf.toString(), latest.periodEnd().toString(),
                prior == null ? null : prior.periodEnd().toString(), latest.currency(), latest.units(),
                latest.revenue(), prior == null ? null : prior.revenue(), revenueYoY,
                latest.netProfit(), prior == null ? null : prior.netProfit(), profitYoY,
                prior == null ? null : latest.netProfit() - prior.netProfit(), latest.source(),
                prior == null ? null : prior.source());
    }

    private static Double growth(double current, double prior) {
        double change = current / prior - 1;
        return Double.isFinite(change) ? change : null;
    }
}
