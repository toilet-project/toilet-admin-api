package com.example.toiletadmin.analytics.service;

import com.example.toiletadmin.analytics.dto.AnalyticsExploreResponse;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.h2.jdbcx.JdbcDataSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.PreparedStatementCreator;
import org.springframework.jdbc.core.RowMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * Opt-in, synthetic H2 comparison. Run analyticsPreviewClasspath, then run this main on
 * build/analytics-preview-classpath.txt with Java 21, -Xmx320m and -Duser.timezone=UTC.
 * A fresh service per sample measures the first overview and the extra acquisition work
 * in the same visit. The JVM and database are warm. No HTTP, JSON or fixture timing.
 */
public final class AnalyticsFirstLoadBenchmark {
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-30T03:30:00Z"), ZoneOffset.UTC);
    private static final int WARMUPS = 2;
    private static final JsonMapper JSON = JsonMapper.builder().findAndAddModules().build();

    // Same prepared aggregate calls as AnalyticsExploreCostTest. Excludes schema and timestamp lookups.
    private static final class CountingJdbc extends JdbcTemplate {
        private final AtomicInteger aggregates = new AtomicInteger();

        CountingJdbc(DataSource source) { super(source); }

        @Override public <T> List<T> query(PreparedStatementCreator statement, RowMapper<T> mapper) {
            aggregates.incrementAndGet();
            return super.query(statement, mapper);
        }
    }

    private record Sample(AnalyticsExploreResponse result, long nanos, int queries) {}

    public static void main(String[] args) throws Exception {
        int runs = args.length == 0 ? 5 : Integer.parseInt(args[0]);
        if (runs < 1 || runs > 25 || runs % 2 == 0) throw new IllegalArgumentException("Use an odd run count from 1 to 25");
        var ds = new JdbcDataSource();
        ds.setURL("jdbc:h2:mem:first_load;MODE=MySQL");
        try (var keepAlive = ds.getConnection()) {
            var jdbc = new CountingJdbc(ds);
            AnalyticsPreviewServer.createSchema(jdbc);
            AnalyticsPreviewServer.seed(jdbc, CLOCK);
            // Keep complete sessions from a fixed subset of the generated cities. The
            // original 30-day session-clue SQL exceeds its 8s timeout on full H2 data.
            jdbc.update("DELETE FROM service_analytics_event WHERE city_name NOT IN "
                    + "('검증 도시 1','검증 도시 2','검증 도시 3','검증 도시 4')");
            System.out.printf("SYNTHETIC_H2 events=%d warmups=%d runs=%d%n",
                    jdbc.queryForObject("SELECT COUNT(*) FROM service_analytics_event", Integer.class), WARMUPS, runs);
            for (String range : List.of("7d", "30d")) benchmark(jdbc, range, runs);
        }
    }

    private static void benchmark(CountingJdbc jdbc, String range, int runs) throws Exception {
        var overview = new Sample[runs];
        var acquisition = new Sample[runs];
        for (int i = -WARMUPS; i < runs; i++) {
            var summaries = new ServiceAnalyticsRepository(jdbc) {
                @Override public boolean schemaReady() { return true; }
            };
            var service = new AnalyticsExploreService(new AnalyticsExploreRepository(jdbc), summaries, CLOCK);
            Sample first = measure(jdbc, service, range, "overview");
            Sample next = measure(jdbc, service, range, "acquisition");
            if (!first.result().detailed() || first.result().current().sessions() == 0
                    || !next.result().entryClues().available() || !first.result().current().equals(next.result().current())) {
                throw new IllegalStateException("Expected populated overview and matching acquisition for " + range);
            }
            if (i >= 0) {
                overview[i] = first;
                acquisition[i] = next;
            }
        }
        report(range, "overview", overview);
        report(range, "acquisition", acquisition);
    }

    private static Sample measure(CountingJdbc jdbc, AnalyticsExploreService service, String range, String view) {
        jdbc.aggregates.set(0);
        long start = System.nanoTime();
        var result = service.explore(range, null, null, Map.of(), true, view);
        return new Sample(result, System.nanoTime() - start, jdbc.aggregates.get());
    }

    private static void report(String range, String view, Sample[] samples) throws Exception {
        Sample first = samples[0];
        for (Sample sample : samples) {
            if (!sample.result().equals(first.result()) || sample.queries() != first.queries()) {
                throw new IllegalStateException("Inconsistent output or query count for " + range + " " + view);
            }
        }
        long median = Arrays.stream(samples).mapToLong(Sample::nanos).sorted().toArray()[samples.length / 2];
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(JSON.writeValueAsBytes(first.result()));
        System.out.printf(Locale.ROOT, "%s %s medianMs=%.1f aggregateSql=%d sha256=%s%n",
                range, view, median / 1e6, first.queries(), HexFormat.of().formatHex(digest));
    }
}
