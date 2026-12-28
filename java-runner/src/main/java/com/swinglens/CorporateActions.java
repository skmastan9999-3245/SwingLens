package com.swinglens;

import java.time.LocalDate;
import java.util.*;

/** Opt-in normalization of explicitly supplied split/bonus data. Never guesses from a price gap. */
public final class CorporateActions {
    private CorporateActions() {}

    /** Number of post-action shares per pre-action share; 2:1 split or 1:1 bonus => 2. */
    public record Action(LocalDate effectiveDate, double newSharesPerOldShare, String source) {
        public Action {
            Objects.requireNonNull(effectiveDate, "effective date");
            if (!Double.isFinite(newSharesPerOldShare) || newSharesPerOldShare <= 0
                    || newSharesPerOldShare == 1 || source == null || source.isBlank())
                throw new IllegalArgumentException("Explicit action ratio and provenance required");
        }
    }

    /**
     * Caller must have verified candles are UNADJUSTED and action provenance is trustworthy.
     * Adjust pre-effective-date OHLC/volume to the share basis known on asOf; do not double-adjust.
     * Dividends, rights, mergers and cash distributions are intentionally not modeled.
     */
    public static List<BreakoutScanner.Candle> adjustRaw(List<BreakoutScanner.Candle> raw,
                                                       List<Action> actions, LocalDate asOf) {
        Objects.requireNonNull(raw, "raw candles");
        Objects.requireNonNull(actions, "actions");
        Objects.requireNonNull(asOf, "as-of date");
        var sorted = new ArrayList<>(actions);
        sorted.sort(Comparator.comparing(Action::effectiveDate));
        for (int i = 1; i < sorted.size(); i++) {
            if (sorted.get(i - 1).effectiveDate.equals(sorted.get(i).effectiveDate))
                throw new IllegalArgumentException("Combine verified same-date actions into one ratio");
        }
        LocalDate prev = null;
        var result = new ArrayList<BreakoutScanner.Candle>();
        for (var candle : raw) {
            if (prev != null && !candle.date().isAfter(prev))
                throw new IllegalArgumentException("Candles must be strictly chronological");
            prev = candle.date();
            if (candle.date().isAfter(asOf)) continue;
            double factor = 1;
            for (Action action : sorted) {
                if (action.effectiveDate().isAfter(candle.date()) && !action.effectiveDate().isAfter(asOf))
                    factor *= action.newSharesPerOldShare();
            }
            double volume = candle.volume() * factor;
            if (!(factor > 0) || !Double.isFinite(factor) || !Double.isFinite(volume)
                    || volume >= Long.MAX_VALUE)
                throw new IllegalArgumentException("Adjustment exceeds numeric range");
            result.add(new BreakoutScanner.Candle(candle.date(), candle.open() / factor,
                    candle.high() / factor, candle.low() / factor, candle.close() / factor,
                    Math.round(volume)));
        }
        return List.copyOf(result);
    }
}
