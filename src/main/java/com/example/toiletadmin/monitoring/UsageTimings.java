package com.example.toiletadmin.monitoring;

import io.micrometer.core.instrument.Metrics;
import java.util.function.Supplier;

/** Only caller-owned service IDs, dataset names and validated section keys may be used as tags. */
public final class UsageTimings {
    private UsageTimings() {}

    public static <T> T measure(String group, String source, Supplier<T> action) {
        return Metrics.timer("admin.usage.load", "group", group, "source", source).record(action);
    }

    public static void cache(String group, String source, boolean hit) {
        Metrics.counter("admin.usage.cache", "group", group, "source", source,
                "result", hit ? "hit" : "miss").increment();
    }
}
