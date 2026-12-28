package com.swinglens;

import java.time.LocalDate;
import java.util.*;

/**
 * Bounded chronological train/holdout selection. Never searches on the holdout or changes
 * fee, slippage, capital or risk between candidates.
 */
public final class StrategyValidation {
    private StrategyValidation() {}

    public record Candidate(String id, Set<String> strategies, int maxSessions, double maxEntryGapFraction) {
        public Candidate {
            if (id == null || id.isBlank() || id.length() > 80 || strategies == null || strategies.isEmpty()
                    || !StrategySignals.STRATEGIES.containsAll(strategies) || maxSessions < 1
                    || maxSessions > 252 || !Double.isFinite(maxEntryGapFraction)
                    || maxEntryGapFraction < 0 || maxEntryGapFraction > .10)
                throw new IllegalArgumentException("Invalid optimization candidate");
            strategies = Set.copyOf(strategies);
        }
    }

    public record CandidateScore(String id, List<String> strategies, int maxSessions,
                                 double maxEntryGapFraction, int trainingTrades,
                                 double trainNetReturn, double trainMaxDrawdown, Double trainWinRate,
                                 boolean qualifies) {}
    public record Result(String trainStart, String trainEnd, String testStart, String testEnd,
                         String status, int minimumTrainingTrades, String selectedId,
                         List<CandidateScore> trainingScores,
                         Backtest.PortfolioResult selectedTraining, Backtest.PortfolioResult outOfSample) {}

    /**
     * Select highest realized/modelled training net return among candidates with enough closed
     * trades; tie-break on lower drawdown and id. Then test the selected candidate ONCE.
     * At most 12 candidates, 200 symbols, 200k bars; compare on identical cost assumptions.
     * This single chronological holdout is not cross-validation or repeated walk-forward.
     */
    public static Result evaluate(Map<String, List<BreakoutScanner.Candle>> histories,
                                  List<BreakoutScanner.Candle> benchmark,
                                  LocalDate trainFrom, LocalDate trainTo,
                                  LocalDate testFrom, LocalDate testTo,
                                  Backtest.Config base, List<Candidate> candidates, int minTrainingTrades) {
        Objects.requireNonNull(histories, "histories");
        Objects.requireNonNull(benchmark, "benchmark");
        Objects.requireNonNull(trainFrom, "train start");
        Objects.requireNonNull(trainTo, "train end");
        Objects.requireNonNull(testFrom, "test start");
        Objects.requireNonNull(testTo, "test end");
        Objects.requireNonNull(base, "base config");
        if (trainTo.isBefore(trainFrom) || testTo.isBefore(testFrom) || !trainTo.isBefore(testFrom))
            throw new IllegalArgumentException("Train and holdout dates must be strictly chronological and disjoint");
        if (candidates == null || candidates.isEmpty() || candidates.size() > 12
                || histories.isEmpty() || histories.size() > 200
                || minTrainingTrades < 1 || minTrainingTrades > 10_000)
            throw new IllegalArgumentException("Invalid optimization limits");
        long bars = benchmark.size();
        for (var history : histories.values()) bars += history.size();
        if (bars > 200_000) throw new IllegalArgumentException("Optimization capped at 200,000 bars");
        var ids = new HashSet<String>();
        for (var candidate : candidates) if (!ids.add(candidate.id()))
            throw new IllegalArgumentException("Duplicate candidate id");
        var scores = new ArrayList<CandidateScore>();
        Backtest.PortfolioResult best = null;
        Candidate selected = null;

        // Physically exclude rows published after trainTo from parameter selection; use earlier
        // observations as warm-up, never as pre-existing portfolio positions.
        var training = trim(histories, trainTo);
        var trainBenchmark = benchmark.stream().filter(c -> !c.date().isAfter(trainTo)).toList();
        for (var candidate : candidates) {
            if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException();
            var result = Backtest.portfolio(training, trainBenchmark, trainFrom, trainTo,
                    config(base, candidate), candidate.strategies());
            boolean qualifies = result.trades().size() >= minTrainingTrades;
            scores.add(new CandidateScore(candidate.id(),
                    StrategySignals.STRATEGIES.stream().filter(candidate.strategies()::contains).toList(),
                    candidate.maxSessions(), candidate.maxEntryGapFraction(), result.trades().size(),
                    result.netReturn(), result.maxDrawdown(), result.winRate(), qualifies));
            if (qualifies && (best == null || result.netReturn() > best.netReturn()
                    || (Double.compare(result.netReturn(), best.netReturn()) == 0
                    && (result.maxDrawdown() < best.maxDrawdown()
                    || (Double.compare(result.maxDrawdown(), best.maxDrawdown()) == 0
                    && candidate.id().compareTo(selected.id()) < 0))))) {
                best = result;
                selected = candidate;
            }
        }
        if (selected == null) return new Result(trainFrom.toString(), trainTo.toString(),
                testFrom.toString(), testTo.toString(), "Insufficient training trades; holdout not evaluated",
                minTrainingTrades, null, List.copyOf(scores), null, null);

        var testing = trim(histories, testTo);
        var testBenchmark = benchmark.stream().filter(c -> !c.date().isAfter(testTo)).toList();
        var holdout = Backtest.portfolio(testing, testBenchmark, testFrom, testTo,
                config(base, selected), selected.strategies());
        return new Result(trainFrom.toString(), trainTo.toString(), testFrom.toString(), testTo.toString(),
                "Chronological holdout evaluated once", minTrainingTrades, selected.id(),
                List.copyOf(scores), best, holdout);
    }

    private static Backtest.Config config(Backtest.Config b, Candidate c) {
        return new Backtest.Config(b.initialCapital(), b.riskFraction(), b.maxPositionFraction(),
                b.maxPositions(), c.maxSessions(), b.feeBps(), b.slippageBps(), c.maxEntryGapFraction());
    }

    private static Map<String, List<BreakoutScanner.Candle>> trim(
            Map<String, List<BreakoutScanner.Candle>> histories, LocalDate through) {
        var result = new TreeMap<String, List<BreakoutScanner.Candle>>();
        for (var entry : histories.entrySet())
            result.put(entry.getKey(), entry.getValue().stream()
                    .filter(c -> !c.date().isAfter(through)).toList());
        return result;
    }
}
