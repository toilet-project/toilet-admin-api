package com.example.toiletadmin.monitoring;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import io.micrometer.core.instrument.Metrics;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

class UsageTimingsTest {
    @Test void observesFailuresAndCacheHitsWithoutLabelingPayloads() {
        var registry = new SimpleMeterRegistry();
        Metrics.addRegistry(registry);
        try {
            var value = UsageTimings.measure("cost", "WORKERS", () -> "private response");
            assertThat(value).isEqualTo("private response");
            assertThatThrownBy(() -> UsageTimings.measure("cost", "WORKERS", () -> {
                throw new IllegalArgumentException("private error");
            })).isInstanceOf(IllegalArgumentException.class);
            assertThat(registry.get("admin.usage.load").tags("group","cost","source","WORKERS").timer().count())
                    .isEqualTo(2);
            UsageTimings.cache("cloudflare", "home", true);
            UsageTimings.cache("cloudflare", "home", false);
            for (String result : new String[]{"hit", "miss"}) {
                assertThat(registry.get("admin.usage.cache").tags("group","cloudflare","source","home","result",result)
                        .counter().count()).isEqualTo(1);
            }
            assertThat(registry.getMeters()).allMatch(meter -> !meter.getId().toString().contains("private"));
        } finally {
            Metrics.removeRegistry(registry);
            registry.close();
        }
    }
}
