package com.example.toiletadmin.analytics.service;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.toiletadmin.analytics.controller.ServiceAnalyticsController;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

class OriginBotServiceTest {
    @TempDir Path directory;
    private final Clock clock = Clock.fixed(Instant.parse("2026-09-24T03:00:00Z"),ZoneOffset.UTC);
    private final String fixture = """
      {"schema":1,"source":"origin-nginx","generatedAt":"2026-09-24T03:00:00Z",
       "startedAt":"2026-09-24T02:00:00Z","retentionDays":35,"coverageWarning":"","truncated":false,
       "progress":{"malformed":0,"backlog":false},"rawIp":"SHOULD_NOT_LEAK",
       "rows":[{"day":"2026-09-24","hour":"2026-09-24T02:00:00Z","bot":"Naver Yeti",
       "verification":"verified","path":"toilets_api","status":2,"count":23,
       "first":"2026-09-24T02:01:00Z","last":"2026-09-24T02:59:00Z","url":"SHOULD_NOT_LEAK"}]}
      """;
    private OriginBotService service(String data) throws Exception {
        Files.writeString(directory.resolve("origin-bots.json"),data);
        return new OriginBotService(directory.toString(),clock);
    }
    @Test void aggregatesAreSeparateAndUnknownFieldsCannotLeak() throws Exception {
        var report = service(fixture).report("today",null,null);
        assertThat(report.status()).isEqualTo("OK");
        assertThat(report.partial()).isTrue();
        assertThat(report.rows()).hasSize(1);
        assertThat(report.rows().getFirst().count()).isEqualTo(23);
        assertThat(report.toString()).doesNotContain("SHOULD_NOT_LEAK");
    }
    @Test void dateRangeAndUnconnectedAreNotMisrepresentedAsZero() throws Exception {
        assertThat(service(fixture).report("yesterday",null,null).rows()).isEmpty();
        assertThat(new OriginBotService("",clock).report("7d",null,null).status()).isEqualTo("DISABLED");
        assertThatThrownBy(() -> service(fixture).report("custom","2026-09-25","2026-09-25")).isInstanceOf(ResponseStatusException.class);
    }
    @Test void brokenOrUntrustedExportIsUnavailable() throws Exception {
        assertThat(service(fixture.replace("Naver Yeti","<script>bad</script>")).report("today",null,null).status()).isEqualTo("UNAVAILABLE");
        assertThat(service(fixture.replace("toilets_api","/private/member/123")).report("today",null,null).status()).isEqualTo("UNAVAILABLE");
        assertThat(service("{}").report("today",null,null).status()).isEqualTo("UNAVAILABLE");
    }
    @Test void oldCollectionIsExplicitlyStale() throws Exception {
        String old = fixture.replace("2026-09-24T03:00:00Z","2026-09-24T02:59:00Z");
        Files.writeString(directory.resolve("origin-bots.json"),old);
        var later = new OriginBotService(directory.toString(),Clock.fixed(Instant.parse("2026-09-24T04:00:00Z"),ZoneOffset.UTC));
        assertThat(later.report("today",null,null).status()).isEqualTo("STALE");
    }
    @Test void baiduNameIsAcceptedButNeverPresentedAsOfficiallyVerified() throws Exception {
        for (String state : new String[]{"declared", "verified", "unmatched"}) {
            var report = service(fixture.replace("Naver Yeti", "Baiduspider")
                    .replace("\"verified\"", "\"" + state + "\"")).report("today", null, null);
            assertThat(report.status()).isEqualTo("OK");
            assertThat(report.rows()).hasSize(1);
            assertThat(report.rows().getFirst().bot()).isEqualTo("Baiduspider");
            assertThat(report.rows().getFirst().verification()).isEqualTo("declared");
            assertThat(report.rows().getFirst().count()).isEqualTo(23);
            assertThat(report.toString()).doesNotContain("SHOULD_NOT_LEAK");
        }
    }
    @Test void appleNameAndVerificationStateAreAcceptedWithoutRawFields() throws Exception {
        for (String state : new String[]{"declared", "verified", "unmatched"}) {
            String data = fixture.replace("Naver Yeti", "Applebot")
                    .replace("\"verified\"", "\"" + state + "\"");
            var report = service(data).report("today", null, null);
            assertThat(report.status()).isEqualTo("OK");
            assertThat(report.rows()).hasSize(1);
            assertThat(report.rows().getFirst().bot()).isEqualTo("Applebot");
            assertThat(report.rows().getFirst().verification()).isEqualTo(state);
            assertThat(report.rows().getFirst().count()).isEqualTo(23);
            assertThat(report.toString()).doesNotContain("SHOULD_NOT_LEAK");
        }
        assertThat(service(fixture.replace("Naver Yeti", "Other bot"))
                .report("today", null, null).rows().getFirst().bot()).isEqualTo("Other bot");
    }
    @Test void ahrefsNamesAreAcceptedAsDeclarationsForCurrentAndHistoricalQueries() throws Exception {
        for (String name : new String[]{"AhrefsBot", "AhrefsSiteAudit"}) {
            for (String state : new String[]{"declared", "verified", "unmatched"}) {
                var report = service(fixture.replace("Naver Yeti", name)
                        .replace("\"verified\"", "\"" + state + "\""))
                        .report("custom", "2026-09-24", "2026-09-24");
                assertThat(report.status()).isEqualTo("OK");
                assertThat(report.rows()).hasSize(1);
                assertThat(report.rows().getFirst().bot()).isEqualTo(name);
                assertThat(report.rows().getFirst().verification()).isEqualTo("declared");
                assertThat(report.rows().getFirst().count()).isEqualTo(23);
                assertThat(report.toString()).doesNotContain("SHOULD_NOT_LEAK");
            }
        }
    }
    private class CountingReader extends OriginBotService {
        private final AtomicInteger reads = new AtomicInteger();
        CountingReader(Clock time) { super(directory.toString(), time); }
        @Override protected JsonNode loadExport() throws Exception {
            reads.incrementAndGet();
            return super.loadExport();
        }
    }

    private void publish(String json, int sequence) throws Exception {
        var pending = Files.writeString(directory.resolve("pending.json"), json);
        Files.setLastModifiedTime(pending, FileTime.from(clock.instant().plusSeconds(sequence)));
        Files.move(pending, directory.resolve("origin-bots.json"),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
    }

    @Test void sharesValidatedExportAcrossRangesAndPreservesInputOrderAndCoverage() throws Exception {
        String row = fixture.substring(fixture.indexOf("[{") + 1, fixture.indexOf("]}"));
        String yesterday = row.replace("2026-09-24", "2026-09-23").replace(":23,", ":11,");
        publish(fixture.replace(row, row + "," + yesterday + "," + row.replace(":23,", ":31,"))
                .replace("2026-09-24T02:00:00Z\",\"retentionDays", "2026-09-23T15:00:00Z\",\"retentionDays"), 0);
        var reader = new CountingReader(clock);
        var today = reader.report("today", null, null);
        assertThat(today.partial()).isFalse();
        assertThat(today.rows()).extracting(OriginBotService.Row::count).containsExactly(23L, 31L);
        assertThat(reader.report("yesterday", null, null).rows()).extracting(OriginBotService.Row::count).containsExactly(11L);
        assertThat(reader.report("7d", null, null).partial()).isTrue();
        assertThat(reader.report("30d", null, null).rows()).extracting(OriginBotService.Row::count)
                .containsExactly(23L, 11L, 31L);
        assertThat(reader.report("custom", "2026-09-24", "2026-09-24").rows()).isSameAs(today.rows());
        assertThatThrownBy(today.rows()::clear).isInstanceOf(UnsupportedOperationException.class);
        assertThat(reader.reads.get()).isOne();
        assertThatThrownBy(() -> reader.report("custom", "2026-09-24", "2026-09-25"))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test void evictsOnlyTheLeastRecentlyUsedDateWindow() throws Exception {
        publish(fixture, 0);
        var reader = new CountingReader(clock);
        var today = reader.report("today", null, null).rows();
        var week = reader.report("7d", null, null).rows();
        reader.report("30d", null, null);
        reader.report("yesterday", null, null);
        assertThat(reader.report("today", null, null).rows()).isSameAs(today);
        reader.report("custom", "2026-09-22", "2026-09-24");
        assertThat(reader.report("today", null, null).rows()).isSameAs(today);
        assertThat(reader.report("7d", null, null).rows()).isEqualTo(week).isNotSameAs(week);
        assertThat(reader.reads.get()).isOne();
    }

    @Test void applicationCacheDoesNotEnableBrowserCachingOrExposeUntrustedFields() throws Exception {
        publish(fixture, 0);
        var reader = new CountingReader(clock);
        var mvc = MockMvcBuilders.standaloneSetup(new ServiceAnalyticsController(null, null, reader, null)).build();
        String url = "/api/admin/v1/service-analytics/origin-bots";
        for (String range : new String[]{"today", "7d", "today"}) {
            mvc.perform(get(url).param("range", range))
                    .andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control", "no-store"))
                    .andExpect(jsonPath("$.rows[0].count").value(23))
                    .andExpect(jsonPath("$.rows[0].url").doesNotExist())
                    .andExpect(jsonPath("$.rawIp").doesNotExist());
        }
        assertThat(reader.reads.get()).isOne();
        publish("{}", 1);
        mvc.perform(get(url).param("range", "today"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.status").value("UNAVAILABLE"))
                .andExpect(jsonPath("$.rows").isEmpty());
    }

    @Test void invalidatesOnReplacementFailureDeletionAndRecovery() throws Exception {
        publish(fixture, 0);
        var reader = new CountingReader(clock);
        assertThat(reader.report("today", null, null).rows().getFirst().count()).isEqualTo(23);
        publish(fixture.replace(":23,", ":42,"), 1);
        assertThat(reader.report("today", null, null).rows().getFirst().count()).isEqualTo(42);
        assertThat(reader.reads.get()).isEqualTo(2);
        publish(fixture.replace("toilets_api", "unsafe"), 2);
        var broken = reader.report("today", null, null);
        assertThat(broken.status()).isEqualTo("UNAVAILABLE");
        assertThat(broken.rows()).isEmpty();
        publish(fixture, 3);
        assertThat(reader.report("today", null, null).status()).isEqualTo("OK");
        Files.delete(directory.resolve("origin-bots.json"));
        assertThat(reader.report("today", null, null).status()).isEqualTo("UNAVAILABLE");
        publish(fixture, 4);
        assertThat(reader.report("today", null, null).rows()).hasSize(1);
    }

    @Test void rechecksTimeAndKstDayEvenWithoutFileChanges() throws Exception {
        publish(fixture, 0);
        var time = org.mockito.Mockito.mock(Clock.class);
        org.mockito.Mockito.when(time.instant()).thenReturn(clock.instant());
        var reader = new CountingReader(time);
        assertThat(reader.report("today", null, null).status()).isEqualTo("OK");
        org.mockito.Mockito.when(time.instant()).thenReturn(clock.instant().plusSeconds(181));
        assertThat(reader.report("today", null, null).status()).isEqualTo("STALE");
        org.mockito.Mockito.when(time.instant()).thenReturn(Instant.parse("2026-09-24T15:00:00Z"));
        assertThat(reader.report("today", null, null).rows()).isEmpty();
        assertThat(reader.report("yesterday", null, null).rows()).hasSize(1);
        assertThat(reader.reads.get()).isOne();
    }

    @Test void concurrentReadersParseEachRevisionOnlyOnce() throws Exception {
        var reader = new CountingReader(clock);
        try (var pool = Executors.newFixedThreadPool(8)) {
            for (int generation = 0; generation < 2; generation++) {
                long expected = 23 + generation;
                publish(fixture.replace(":23,", ":" + expected + ","), generation);
                var start = new CountDownLatch(1);
                var reports = new ArrayList<Future<OriginBotService.Report>>();
                for (int i = 0; i < 8; i++) {
                    String range = i % 2 == 0 ? "today" : "30d";
                    reports.add(pool.submit(() -> { start.await(); return reader.report(range, null, null); }));
                }
                start.countDown();
                for (var report : reports) {
                    assertThat(report.get(5, TimeUnit.SECONDS).rows().getFirst().count()).isEqualTo(expected);
                }
                assertThat(reader.reads.get()).isEqualTo(generation + 1);
            }
        }
    }

    @Test void retriesIfPublisherRotatesDuringRead() throws Exception {
        publish(fixture, 0);
        var reader = new OriginBotService(directory.toString(), clock) {
            int reads;
            @Override protected JsonNode loadExport() throws Exception {
                var data = super.loadExport();
                if (++reads == 1) publish(fixture.replace(":23,", ":57,"), 1);
                return data;
            }
        };
        assertThat(reader.report("today", null, null).rows().getFirst().count()).isEqualTo(57);
        assertThat(reader.report("7d", null, null).rows().getFirst().count()).isEqualTo(57);
        assertThat(reader.reads).isEqualTo(2);
    }

    @Test void repeatedHourStillChecksEachKstDayAndTimeBoundary() throws Exception {
        String row = fixture.substring(fixture.indexOf("[{") + 1, fixture.indexOf("]}"));
        for (String bad : new String[]{row.replace("\"day\":\"2026-09-24\"", "\"day\":\"2026-09-23\""),
                row.replace("02:59:00Z", "03:00:00Z")}) {
            assertThat(service(fixture.replace(row, row + "," + bad)).report("yesterday", null, null).status())
                    .isEqualTo("UNAVAILABLE");
        }
    }
}
