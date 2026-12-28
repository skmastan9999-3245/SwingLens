package com.swinglens;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Deterministic research simulations; never submits orders. */
public final class Backtest {
    private Backtest() {}

    // V9's original single-symbol API (next-session open, percentage stop) remains compatible.
    public record Trade(LocalDate entryDate, LocalDate exitDate, double entry, double stop,
                        double target, double exit, double netReturn, String reason) {}

    public static List<Trade> run(String symbol, List<BreakoutScanner.Candle> bars,
                                  double risk, double reward, int maxDays, double cost) {
        if (!Double.isFinite(risk) || risk <= 0 || risk >= 1 || !Double.isFinite(reward)
                || reward <= 0 || maxDays < 1 || !Double.isFinite(cost) || cost < 0 || cost >= 1)
            throw new IllegalArgumentException("Invalid parameters");
        var trades = new ArrayList<Trade>();
        for (int i = 49; i + 1 < bars.size(); i++) {
            if (!BreakoutScanner.evaluate(symbol, bars.subList(0, i + 1)).orElseThrow().breakout())
                continue;
            int start = i + 1, end = Math.min(start + maxDays - 1, bars.size() - 1);
            double entry = bars.get(start).open(), stop = entry * (1 - risk);
            double target = entry * (1 + risk * reward), exit = bars.get(end).close();
            int j = start;
            String reason = "time";
            for (; j <= end; j++) {
                var b = bars.get(j);
                if (b.open() <= stop) { exit = b.open(); reason = "gap stop"; break; }
                if (b.open() >= target) { exit = b.open(); reason = "gap target"; break; }
                if (b.low() <= stop) { exit = stop; reason = "stop"; break; }
                if (b.high() >= target) { exit = target; reason = "target"; break; }
            }
            int last = Math.min(j, end);
            if (j > end && end == bars.size() - 1 && end - start + 1 < maxDays)
                reason = "end of data";
            trades.add(new Trade(bars.get(start).date(), bars.get(last).date(), entry, stop,
                    target, exit, exit * (1 - cost) / (entry * (1 + cost)) - 1, reason));
            i = last - 1;
        }
        return List.copyOf(trades);
    }

    /** Percentages are fractions, costs are basis points PER SIDE; whole-share, unleveraged. */
    public record Config(double initialCapital, double riskFraction, double maxPositionFraction,
                         int maxPositions, int maxSessions, double feeBps, double slippageBps,
                         double maxEntryGapFraction) {
        public Config {
            if (!between(initialCapital, 1, 1e12) || !between(riskFraction, .0001, .10)
                    || !between(maxPositionFraction, .0001, 1) || maxPositions < 1
                    || maxPositions > 100 || maxSessions < 1 || maxSessions > 252
                    || !between(feeBps, 0, 1000) || !between(slippageBps, 0, 1000)
                    || !between(maxEntryGapFraction, 0, .10))
                throw new IllegalArgumentException("Invalid portfolio configuration");
            if (feeBps + slippageBps >= 2000)
                throw new IllegalArgumentException("Excessive estimated transaction costs");
        }

        public static Config defaults() {
            return new Config(100_000, .01, .20, 5, 20, 20, 5, .02);
        }

        private static boolean between(double value, double min, double max) {
            return Double.isFinite(value) && value >= min && value <= max;
        }
    }

    // ISO dates are strings for straightforward Jackson serialization without a date module.
    public record PortfolioTrade(String symbol, String strategy, String signalDate, String entryDate,
                                 String exitDate, long quantity, double entry, double stop,
                                 double target, double exit, double netPnl, double netReturn,
                                 double costs, String reason) {}
    public record EquityPoint(String date, double equity, double cash, int openPositions) {}
    public record OpenPosition(String symbol, String strategy, String signalDate, String entryDate,
                               String lastMarkedDate, long quantity, double entry, double stop,
                               double target, double lastClose, double estimatedLiquidationValue,
                               double unrealizedPnl, boolean stale) {}
    public record StrategyStat(String strategy, int signals, int filled, int closed, int wins,
                               int losses, Double winRate, Double profitFactor, double netPnl,
                               double costs) {}
    public record PortfolioResult(String start, String end, Config config, String source,
                                  boolean benchmarkAvailable, int eligibleSymbols, int skippedOrders,
                                  double initialCapital, double finalEquity, double netReturn, Double cagr,
                                  double maxDrawdown, Double winRate, Double profitFactor,
                                  double totalCosts, List<PortfolioTrade> trades, List<EquityPoint> curve,
                                  List<StrategyStat> perStrategy, List<OpenPosition> openPositions) {}

    /**
     * Test all supported setups in one cash-constrained, long-only portfolio.
     * Supply completed daily candles through the selected end date, including warm-up history.
     */
    public static PortfolioResult portfolio(Map<String, List<BreakoutScanner.Candle>> histories,
                                            List<BreakoutScanner.Candle> benchmark,
                                            LocalDate from, LocalDate to, Config config) {
        return portfolio(histories, benchmark, from, to, config,
                new LinkedHashSet<>(StrategySignals.STRATEGIES));
    }

    public static PortfolioResult runStrategies(String symbol, List<BreakoutScanner.Candle> bars,
                                                List<BreakoutScanner.Candle> benchmark,
                                                LocalDate from, LocalDate to, Config config,
                                                Set<String> strategies) {
        return portfolio(Map.of(symbol, bars), benchmark, from, to, config, strategies);
    }

    /** Select a subset of named strategies, sharing capital across all selected strategies. */
    public static PortfolioResult portfolio(Map<String, List<BreakoutScanner.Candle>> histories,
                                            List<BreakoutScanner.Candle> benchmark,
                                            LocalDate from, LocalDate to, Config config,
                                            Set<String> strategies) {
        Objects.requireNonNull(histories, "histories");
        Objects.requireNonNull(config, "config");
        Objects.requireNonNull(from, "from");
        Objects.requireNonNull(to, "to");
        if (to.isBefore(from) || ChronoUnit.DAYS.between(from, to) > 2400)
            throw new IllegalArgumentException("Invalid backtest period");
        if (strategies == null || strategies.isEmpty()
                || !StrategySignals.STRATEGIES.containsAll(strategies))
            throw new IllegalArgumentException("Unknown or empty strategy selection");
        var chosen = StrategySignals.STRATEGIES.stream().filter(strategies::contains).toList();
        var bench = StrategySignals.Benchmark.of(benchmark);
        var calendar = new TreeSet<LocalDate>();
        var orders = new TreeMap<LocalDate, List<Order>>();
        var stats = new LinkedHashMap<String, MutableStat>();
        for (String strategy : chosen) stats.put(strategy, new MutableStat(strategy));

        // Each symbol's EMAs are precomputed once. Plan evaluation uses bounded windows.
        // Hold only next-session orders, rather than materializing every symbol x date x strategy.
        int eligible = 0;
        for (var history : new TreeMap<>(histories).entrySet()) {
            if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException();
            var series = StrategySignals.prepare(history.getKey(), history.getValue(), bench);
            List<BreakoutScanner.Candle> bars = series.bars;
            boolean covered = false;
            for (int i = 0; i < bars.size(); i++) {
                if (i % 128 == 0 && Thread.currentThread().isInterrupted())
                    throw new java.util.concurrent.CancellationException();
                LocalDate date = bars.get(i).date();
                if (date.isAfter(to)) break;
                if (!date.isBefore(from.minusDays(7))) calendar.add(date);
                if (i >= 54 && !date.isBefore(from)) covered = true;
                if (i < 54 || i + 1 >= bars.size()) continue;
                LocalDate next = bars.get(i + 1).date();
                if (next.isBefore(from) || next.isAfter(to)) continue;
                for (var plan : series.plansAt(i)) {
                    if (!stats.containsKey(plan.strategy())) continue;
                    stats.get(plan.strategy()).signals++;
                    orders.computeIfAbsent(next, key -> new ArrayList<>())
                            .add(new Order(plan, date, bars, i + 1));
                }
            }
            if (covered) eligible++;
        }

        var dates = calendar.tailSet(from, true);
        if (dates.isEmpty()) throw new IllegalArgumentException("No cached candles in requested period");
        if (eligible == 0)
            throw new IllegalArgumentException("Need at least 55 completed daily candles including warm-up");

        double cash = config.initialCapital, equity = cash, peak = cash, drawdown = 0;
        double fee = config.feeBps / 10_000, slip = config.slippageBps / 10_000;
        double totalCosts = 0;
        int skipped = 0;
        var positions = new LinkedHashMap<String, Position>();
        var trades = new ArrayList<PortfolioTrade>();
        var curve = new ArrayList<EquityPoint>();
        LocalDate lastDate = dates.last();

        for (LocalDate date : dates) {
            if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException();
            final LocalDate preceding = calendar.lower(date);
            List<Order> candidates = orders.get(date);
            if (candidates != null) {
                // Share previous-close equity/cash; never finance morning entries from uncertain
                // same-day exits. Relative volume then symbol then configured strategy breaks ties.
                candidates.sort(Comparator
                        .comparingDouble((Order o) -> o.plan.relativeVolume()).reversed()
                        .thenComparing(o -> o.plan.symbol())
                        .thenComparingInt(o -> chosen.indexOf(o.plan.strategy())));
                for (var order : candidates) {
                    var plan = order.plan;
                    var b = order.bars.get(order.nextIndex);
                    if ((preceding != null && !preceding.equals(order.signalDate))
                            || ChronoUnit.DAYS.between(order.signalDate, date) > 7
                            || positions.containsKey(plan.symbol())
                            || positions.size() >= config.maxPositions
                            || b.open() <= plan.stop() || b.high() < plan.trigger()) {
                        skipped++;
                        continue;
                    }
                    // A buy stop can gap through. No fill at a price the day's range did not reach.
                    double rawEntry = Math.max(b.open(), plan.trigger());
                    double entry = rawEntry * (1 + slip);
                    // Preserve the plan's stop/target: don't inflate a target to hide a worse fill.
                    if (rawEntry > plan.trigger() * (1 + config.maxEntryGapFraction)
                            || entry >= plan.target() || (entry - plan.stop()) / entry > .10
                            || (plan.target() - entry) / (entry - plan.stop()) < 1) {
                        skipped++;
                        continue;
                    }
                    double unitBasis = entry * (1 + fee);
                    double unitStop = plan.stop() * (1 - slip) * (1 - fee);
                    double unitRisk = unitBasis - unitStop;
                    if (!(unitRisk > 0) || !Double.isFinite(unitBasis)) {
                        skipped++;
                        continue;
                    }
                    double maxQty = Math.min(equity * config.riskFraction / unitRisk,
                            Math.min(cash, equity * config.maxPositionFraction) / unitBasis);
                    long qty = (long) Math.floor(maxQty);
                    if (qty < 1 || !Double.isFinite(maxQty)) {
                        skipped++;
                        continue;
                    }
                    // Guard floating-point round-off: do not borrow even a fraction of a rupee.
                    if (qty * unitBasis > cash) qty--;
                    if (qty < 1) { skipped++; continue; }
                    var position = new Position(order, qty, entry, rawEntry, fee);
                    cash -= position.basis;
                    totalCosts += position.entryCosts;
                    stats.get(plan.strategy()).filled++;
                    stats.get(plan.strategy()).costs += position.entryCosts;
                    positions.put(plan.symbol(), position);
                }
            }

            // Daily bar touches both exits: adverse ordering is assumed, including fill day.
            // A gap below a stop receives the actual open, not the unavailable stop price.
            for (var iterator = positions.entrySet().iterator(); iterator.hasNext();) {
                var p = iterator.next().getValue();
                if (p.cursor >= p.order.bars.size()) continue;
                var b = p.order.bars.get(p.cursor);
                if (!b.date().equals(date)) continue; // Missing date: retain last known mark.
                p.cursor++;
                p.held++;
                p.lastMark = b.close();
                p.lastMarkedDate = date;
                double rawExit = Double.NaN;
                String reason = null;
                if (p.held > 1 && b.open() <= p.order.plan.stop()) {
                    rawExit = b.open(); reason = "gap stop";
                } else if (p.held > 1 && b.open() >= p.order.plan.target()) {
                    // Conservative limit execution: don't credit excess opening-price improvement.
                    rawExit = p.order.plan.target(); reason = "gap target";
                } else if (b.low() <= p.order.plan.stop()) {
                    rawExit = p.order.plan.stop(); reason = "stop";
                } else if (b.high() >= p.order.plan.target()) {
                    rawExit = p.order.plan.target(); reason = "target";
                } else if (p.held >= config.maxSessions || date.equals(lastDate)) {
                    rawExit = b.close(); reason = p.held >= config.maxSessions ? "time" : "period end";
                }
                if (reason != null) {
                    double exit = rawExit * (1 - slip);
                    double netProceeds = p.qty * exit * (1 - fee);
                    double exitCosts = p.qty * (rawExit - exit + exit * fee);
                    cash += netProceeds;
                    totalCosts += exitCosts;
                    double pnl = netProceeds - p.basis;
                    var plan = p.order.plan;
                    trades.add(new PortfolioTrade(plan.symbol(), plan.strategy(), p.order.signalDate.toString(),
                            p.entryDate.toString(), date.toString(), p.qty, p.entry, plan.stop(),
                            plan.target(), exit, pnl, pnl / p.basis, p.entryCosts + exitCosts, reason));
                    stats.get(plan.strategy()).close(pnl, exitCosts);
                    iterator.remove();
                }
            }

            equity = cash;
            for (Position p : positions.values())
                equity += p.qty * p.lastMark * (1 - slip) * (1 - fee);
            peak = Math.max(peak, equity);
            drawdown = Math.max(drawdown, 1 - equity / peak);
            curve.add(new EquityPoint(date.toString(), equity, cash, positions.size()));
        }

        var open = new ArrayList<OpenPosition>();
        for (Position p : positions.values()) {
            var plan = p.order.plan;
            double liquidation = p.qty * p.lastMark * (1 - slip) * (1 - fee);
            open.add(new OpenPosition(plan.symbol(), plan.strategy(), p.order.signalDate.toString(),
                    p.entryDate.toString(), p.lastMarkedDate.toString(), p.qty, p.entry, plan.stop(),
                    plan.target(), p.lastMark, liquidation, liquidation - p.basis,
                    !p.lastMarkedDate.equals(lastDate)));
        }
        int wins = 0;
        double gains = 0, losses = 0;
        for (var t : trades) {
            if (t.netPnl > 0) { wins++; gains += t.netPnl; }
            if (t.netPnl < 0) losses -= t.netPnl;
        }
        long elapsedDays = ChronoUnit.DAYS.between(dates.first(), lastDate);
        Double cagr = elapsedDays >= 365 && equity >= 0
                ? Math.pow(equity / config.initialCapital, 365.25 / elapsedDays) - 1 : null;
        return new PortfolioResult(dates.first().toString(), lastDate.toString(), config,
                "Cached completed daily candles; simulated fills", bench.available(), eligible, skipped,
                config.initialCapital, equity, equity / config.initialCapital - 1, cagr, drawdown,
                trades.isEmpty() ? null : (double) wins / trades.size(),
                losses > 0 ? gains / losses : null, totalCosts, List.copyOf(trades),
                List.copyOf(curve), stats.values().stream().map(MutableStat::freeze).toList(),
                List.copyOf(open));
    }

    private record Order(StrategySignals.Plan plan, LocalDate signalDate,
                         List<BreakoutScanner.Candle> bars, int nextIndex) {}

    private static final class Position {
        final Order order;
        final long qty;
        final double entry, basis, entryCosts;
        final LocalDate entryDate;
        int cursor, held;
        LocalDate lastMarkedDate;
        double lastMark;

        Position(Order order, long qty, double entry, double rawEntry, double fee) {
            this.order = order;
            this.qty = qty;
            this.entry = entry;
            this.basis = qty * entry * (1 + fee);
            this.entryCosts = qty * (entry - rawEntry + entry * fee);
            this.cursor = order.nextIndex;
            this.entryDate = order.bars.get(cursor).date();
            this.lastMarkedDate = entryDate;
            this.lastMark = entry;
        }
    }

    private static final class MutableStat {
        final String name;
        int signals, filled, closed, wins, losses;
        double gains, losing, pnl, costs;

        MutableStat(String name) { this.name = name; }

        void close(double net, double exitCosts) {
            closed++;
            pnl += net;
            costs += exitCosts;
            if (net > 0) { wins++; gains += net; }
            if (net < 0) { losses++; losing -= net; }
        }

        StrategyStat freeze() {
            return new StrategyStat(name, signals, filled, closed, wins, losses,
                    closed == 0 ? null : (double) wins / closed,
                    losing > 0 ? gains / losing : null, pnl, costs);
        }
    }
}
