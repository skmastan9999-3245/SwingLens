package com.swinglens;

import java.time.LocalDate;
import java.util.*;

/** Confirmed daily pivot-wick zones, not measured resting orders or actual order flow. */
public final class PriceZones {
    private PriceZones() {}

    public record Zone(String side, double low, double high, String pivotDate, String confirmedDate,
                       int touchesAfterConfirmation, String lastTouchDate, String brokenOn,
                       boolean active) {}
    public record Result(String asOf, String status, List<Zone> demand, List<Zone> supply) {}

    /**
     * Strict pivot low/high with observed left+right neighbors. Only bars up to asOf are used.
     * Wick defines the zone; a subsequent close beyond its extreme invalidates it. Return most
     * recent zones (active and invalidated) up to maxPerSide.
     */
    public static Result detect(List<BreakoutScanner.Candle> history, LocalDate asOf,
                                int lookback, int left, int right, int maxPerSide) {
        Objects.requireNonNull(history, "history");
        Objects.requireNonNull(asOf, "as-of date");
        if (lookback < 10 || lookback > 252 || left < 1 || left > 10 || right < 1
                || right > 10 || maxPerSide < 1 || maxPerSide > 30)
            throw new IllegalArgumentException("Invalid pivot zone parameters");
        var bars = new ArrayList<BreakoutScanner.Candle>();
        LocalDate previous = null;
        for (var b : history) {
            if (previous != null && !b.date().isAfter(previous))
                throw new IllegalArgumentException("Candles must be strictly chronological");
            if (b.date().isAfter(asOf)) break;
            bars.add(b);
            previous = b.date();
        }
        int n = bars.size();
        if (n < left + right + 1)
            return new Result(n == 0 ? null : bars.getLast().date().toString(),
                    "Insufficient completed candles", List.of(), List.of());
        var demand = new ArrayList<Zone>();
        var supply = new ArrayList<Zone>();
        for (int i = n - right - 1; i >= Math.max(left, n - lookback); i--) {
            var b = bars.get(i);
            boolean pivotLow = true, pivotHigh = true;
            for (int j = i - left; j <= i + right; j++) {
                if (j == i) continue;
                if (bars.get(j).low() <= b.low()) pivotLow = false;
                if (bars.get(j).high() >= b.high()) pivotHigh = false;
            }
            double bodyLow = Math.min(b.open(), b.close()), bodyHigh = Math.max(b.open(), b.close());
            if (pivotLow && bodyLow > b.low() && demand.size() < maxPerSide)
                demand.add(zone(bars, i, right, true, b.low(), bodyLow));
            if (pivotHigh && bodyHigh < b.high() && supply.size() < maxPerSide)
                supply.add(zone(bars, i, right, false, bodyHigh, b.high()));
            if (demand.size() == maxPerSide && supply.size() == maxPerSide) break;
        }
        return new Result(bars.getLast().date().toString(), "Confirmed daily pivot-wick proxy",
                List.copyOf(demand), List.copyOf(supply));
    }

    private static Zone zone(List<BreakoutScanner.Candle> bars, int pivot, int right,
                             boolean demand, double low, double high) {
        String broken = null, lastTouch = null;
        int touches = 0;
        for (int i = pivot + right + 1; i < bars.size(); i++) {
            var b = bars.get(i);
            if (demand ? b.close() < low : b.close() > high) {
                broken = b.date().toString();
                break;
            }
            if (b.low() <= high && b.high() >= low) {
                touches++;
                lastTouch = b.date().toString();
            }
        }
        return new Zone(demand ? "demand" : "supply", low, high, bars.get(pivot).date().toString(),
                bars.get(pivot + right).date().toString(), touches, lastTouch, broken, broken == null);
    }
}
