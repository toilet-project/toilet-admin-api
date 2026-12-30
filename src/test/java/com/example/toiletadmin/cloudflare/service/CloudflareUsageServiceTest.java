package com.example.toiletadmin.cloudflare.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import com.example.toiletadmin.cloudflare.dto.CloudflareUsageResponse;
import com.example.toiletadmin.cloudflare.service.CloudflareAnalyticsClient.Dataset;
import java.time.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.JsonNode;

class CloudflareUsageServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final Instant now = Instant.parse("2026-09-30T06:00:00Z");
    private CloudflareUsageService service(CloudflareAnalyticsClient client, Clock clock) {
        return new CloudflareUsageService(client, true, 30, "Workers Paid", 29, 10_000_000,
                25_000_000_000L, 10_000_000_000L, "https://dash.cloudflare.com/", clock);
    }
    private CloudflareAnalyticsClient client() throws Exception {
        var client = mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        when(client.queryDataset(any(), any(), any())).thenReturn(json.readTree("[]"));
        when(client.queryDataset(eq(Dataset.WORKERS), any(), any())).thenReturn(json.readTree("""
                [{"dimensions":{"scriptName":"web"},"sum":{"requests":18420,"cpuTimeUs":30000001000,"errors":2}}]
                """));
        when(client.queryDataset(eq(Dataset.D1), any(), any())).thenReturn(json.readTree("""
                [{"dimensions":{"databaseId":"db"},"sum":{"rowsRead":620000,"rowsWritten":50000001}}]
                """));
        when(client.queryDataset(eq(Dataset.R2_STORAGE), any(), any())).thenReturn(json.readTree("""
                [
                  {"dimensions":{"bucketName":"cache","storageClass":"Standard","datetime":"2026-09-30T05:00:00Z"},"max":{"payloadSize":800000000,"metadataSize":100}},
                  {"dimensions":{"bucketName":"cache","storageClass":"Standard","datetime":"2026-09-29T00:00:00Z"},"max":{"payloadSize":100000000,"metadataSize":0}},
                  {"dimensions":{"bucketName":"cache","storageClass":"InfrequentAccess","datetime":"2026-09-30T05:00:00Z"},"max":{"payloadSize":0,"metadataSize":0}}
                ]
                """));
        return client;
    }
    private CloudflareUsageResponse.CostMetric metric(CloudflareUsageResponse response, String id) {
        return response.metrics().stream().filter(m -> m.id().equals(id)).findFirst().orElseThrow();
    }

    @Test void coldBackgroundReturnsImmediatelyAndAllCallersShareOneHomeLoad() throws Exception {
        var client = client();
        var svc = service(client, Clock.fixed(now, ZoneOffset.UTC));
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        when(client.queryDataset(eq(Dataset.R2),any(),any())).thenAnswer(i -> {
            started.countDown();
            if (!release.await(8, TimeUnit.SECONDS)) throw new AssertionError("home timeout");
            return json.readTree("[]");
        });
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            try {
                var cold = executor.submit(svc::getHomeUpdate).get(3,TimeUnit.SECONDS);
                assertThat(cold.refreshing()).isTrue();
                assertThat(cold.stale()).isFalse();
                assertThat(cold.usage().available()).isFalse();
                assertThat(cold.usage().checkedAt()).isNull();
                assertThat(cold.usage().metrics()).isEmpty();
                assertThat(started.await(3,TimeUnit.SECONDS)).isTrue();
                var home = executor.submit(svc::getHomeUsage);
                var detail = executor.submit(svc::getUsage);
                for (int i = 0; i < 5; i++) {
                    assertThat(executor.submit(svc::getHomeUpdate).get(3,TimeUnit.SECONDS)).isEqualTo(cold);
                }
                assertThat(home.isDone()).isFalse();
                release.countDown();
                var loaded = home.get(3,TimeUnit.SECONDS);
                assertThat(loaded.available()).isTrue();
                assertThat(detail.get(3,TimeUnit.SECONDS).checkedAt()).isEqualTo(loaded.checkedAt());
                assertThat(svc.getHomeUpdate()).isEqualTo(new CloudflareUsageResponse.HomeUpdate(loaded,false,false));
                for (var dataset : Dataset.values()) verify(client).queryDataset(eq(dataset),any(),any());
            } finally { release.countDown(); }
        }
    }

    @Test void expiredHomeShowsOnlyRecentValuesAndFailureIsNotPresentedAsFresh() throws Exception {
        var clock = mock(Clock.class);
        var time = new AtomicReference<>(now);
        when(clock.instant()).thenAnswer(i -> time.get());
        var client = client();
        var svc = service(client, clock);
        var first = svc.getHomeUsage();
        var release = new CountDownLatch(1);
        when(client.queryDataset(any(),any(),any())).thenAnswer(i -> {
            if (!release.await(8, TimeUnit.SECONDS)) throw new AssertionError("home timeout");
            throw new IllegalStateException("offline");
        });
        try {
            time.set(now.plusSeconds(30));
            var pending = svc.getHomeUpdate();
            assertThat(pending.refreshing()).isTrue();
            assertThat(pending.stale()).isTrue();
            assertThat(pending.usage().checkedAt()).isEqualTo(now);
            assertThat(pending.usage().metrics()).isEqualTo(first.metrics());
        } finally { release.countDown(); }
        var failed = svc.getHomeUsage();
        assertThat(failed.available()).isFalse();
        assertThat(failed.lastSuccessfulAt()).isEqualTo(now);
        assertThat(failed.metrics()).allMatch(m -> m.used() == null);
        assertThat(svc.getHomeUpdate()).isEqualTo(new CloudflareUsageResponse.HomeUpdate(failed,false,false));
        verify(client,times(6)).queryDataset(any(),any(),any());
    }

    @Test void noPreviewAfterFifteenMinutesOrAcrossABillingBoundary() throws Exception {
        var clock = mock(Clock.class);
        var before = Instant.parse("2026-09-28T23:59:50Z");
        var time = new AtomicReference<>(before.minusSeconds(900));
        when(clock.instant()).thenAnswer(i -> time.get());
        var client = client();
        var svc = service(client, clock);
        svc.getHomeUsage();
        time.set(before);
        var tooOld = svc.getHomeUpdate();
        assertThat(tooOld.refreshing()).isTrue();
        assertThat(tooOld.stale()).isFalse();
        assertThat(tooOld.usage().metrics()).isEmpty();
        assertThat(svc.getHomeUsage().checkedAt()).isEqualTo(before);
        time.set(before.plusSeconds(11));
        var next = svc.getHomeUpdate();
        assertThat(next.usage().usagePeriodStart()).isEqualTo(Instant.parse("2026-09-29T00:00:00Z"));
        assertThat(next.usage().metrics()).isEmpty();
        assertThat(next.usage().lastSuccessfulAt()).isNull();
        assertThat(next.stale()).isFalse();
        assertThat(next.refreshing()).isFalse();
        verify(client,times(6)).queryDataset(any(),any(),any());
    }

    @Test void unconfiguredHomeDoesNotStartARefresh() throws Exception {
        var client = client();
        when(client.isConfigured()).thenReturn(false);
        var update = service(client, Clock.fixed(now, ZoneOffset.UTC)).getHomeUpdate();
        assertThat(update.refreshing()).isFalse();
        assertThat(update.usage().available()).isFalse();
        verify(client,never()).queryDataset(any(),any(),any());
    }

    @Test void homeLoadsOnlyThreeDatasetsAndDetailSharesTheOriginalWindowAndExpiry() throws Exception {
        Clock clock = mock(Clock.class);
        var time = new AtomicReference<>(now.plusSeconds(50));
        when(clock.instant()).thenAnswer(invocation -> time.get());
        var client = client();
        when(client.queryDataset(eq(Dataset.D1_STORAGE), any(), any())).thenReturn(json.readTree("""
                [{"dimensions":{"databaseId":"db","datetime":"2026-09-30T05:00:00Z"},"max":{"databaseSizeBytes":456}}]
                """));
        var svc = service(client, clock);
        var home = svc.getHomeUsage();
        assertThat(svc.getHomeUsage()).isSameAs(home);
        assertThat(home.available()).isTrue();
        assertThat(home.metrics()).extracting("id").containsExactlyInAnyOrder("r2-a","r2-b","workers-cpu","d1-write");
        assertThat(json.writeValueAsString(home)).doesNotContain("costSummary", "resources", "r2Operations", "dashboardUrl", "estimatedOverageUsd");
        verify(client, times(3)).queryDataset(any(), any(), any());
        for (Dataset dataset : new Dataset[]{Dataset.R2, Dataset.D1, Dataset.WORKERS}) {
            verify(client).queryDataset(eq(dataset), any(), eq(now.minusSeconds(900)));
        }
        time.set(now.plusSeconds(70)); // another minute, same 30-second test TTL
        var detail = svc.getUsage();
        assertThat(detail.resources()).anyMatch(r -> r.name().equals("db") && r.rowsWritten() == 50000001d && r.storageBytes() == 456d);
        assertThat(detail.checkedAt()).isEqualTo(home.checkedAt());
        assertThat(svc.getHomeUsage()).isSameAs(home);
        assertThat(svc.getUsage()).isSameAs(detail);
        verify(client,times(7)).queryDataset(any(),any(),eq(now.minusSeconds(900)));
        for (var source : Dataset.values()) verify(client).queryDataset(eq(source),any(),any());
        time.set(now.plusSeconds(80));
        assertThat(svc.getUsage().checkedAt()).isEqualTo(time.get());
        assertThat(svc.getHomeUsage().checkedAt()).isEqualTo(time.get());
        verify(client,times(14)).queryDataset(any(),any(),any());
    }

    @Test void homeAndDetailPreserveFailuresWithoutPricingStaleValuesOrMixingBillingCycles() throws Exception {
        var client = client();
        Clock clock = mock(Clock.class);
        var time = new AtomicReference<>(Instant.parse("2026-09-28T23:59:25Z"));
        when(clock.instant()).thenAnswer(invocation -> time.get());
        var svc = service(client, clock);
        var first = svc.getUsage();
        when(client.queryDataset(any(),any(),any())).thenThrow(new IllegalStateException("offline"));
        time.set(time.get().plusSeconds(31));
        var home = svc.getHomeUsage();
        assertThat(home.available()).isFalse();
        assertThat(home.lastSuccessfulAt()).isEqualTo(first.checkedAt());
        assertThat(home.metrics()).allMatch(m -> m.used() == null);
        var detail = svc.getUsage();
        assertThat(metric(detail,"r2-storage").status()).isEqualTo("STALE");
        assertThat(metric(detail,"workers-cpu").status()).isEqualTo("STALE");
        assertThat(detail.costSummary().observedSubtotalUsd()).isNull();
        time.set(Instant.parse("2026-09-29T00:00:01Z"));
        var next = svc.getHomeUsage();
        assertThat(next.lastSuccessfulAt()).isNull();
        assertThat(next.metrics()).allMatch(m -> m.used() == null && !m.status().equals("STALE"));
        assertThat(svc.getUsage().metrics()).allMatch(m -> m.used() == null);
    }

    @Test void cachedHomeDoesNotWaitForDetailAndConcurrentDetailRequestsShareOneFetch() throws Exception {
        var client = client();
        var svc = service(client, Clock.fixed(now, ZoneOffset.UTC));
        var home = svc.getHomeUsage();
        var arrived = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        when(client.queryDataset(eq(Dataset.DO_TIME),any(),any())).thenAnswer(i -> {
            arrived.countDown();
            if (!release.await(8, TimeUnit.SECONDS)) throw new AssertionError("detail timeout");
            return json.readTree("[]");
        });
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(svc::getUsage);
            try {
                assertThat(arrived.await(3,TimeUnit.SECONDS)).isTrue();
                var second = executor.submit(svc::getUsage);
                assertThat(executor.submit(svc::getHomeUsage).get(3,TimeUnit.SECONDS)).isSameAs(home);
                release.countDown();
                assertThat(second.get(3,TimeUnit.SECONDS)).isSameAs(first.get(3,TimeUnit.SECONDS));
                verify(client,times(7)).queryDataset(any(),any(),any());
            } finally { release.countDown(); }
        }
    }

    @Test void includesCpuWritesAndR2ClassABWithoutTreatingStorageAsMonthlyCost() throws Exception {
        var client = client();
        when(client.queryDataset(eq(Dataset.R2), any(), any())).thenReturn(json.readTree("""
                [
                 {"dimensions":{"actionType":"PutObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":1000001}},
                 {"dimensions":{"actionType":"GetObject","storageClass":"Standard","responseStatusCode":404},"sum":{"requests":10000001}},
                 {"dimensions":{"actionType":"DeleteObjects","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":200}},
                 {"dimensions":{"actionType":"PutObject","storageClass":"Standard","responseStatusCode":403},"sum":{"requests":600}}
                ]
                """));
        var service = service(client, Clock.fixed(now, ZoneOffset.UTC));
        var result = service.getUsage();
        assertThat(metric(result,"r2-a").used()).isEqualTo(1000001);
        assertThat(metric(result,"r2-a").estimatedOverageUsd()).isEqualTo(4.5);
        assertThat(metric(result,"r2-b").estimatedOverageUsd()).isEqualTo(.36);
        assertThat(metric(result,"workers-cpu").used()).isEqualTo(30_000_001);
        assertThat(metric(result,"d1-write").used()).isEqualTo(50_000_001);
        assertThat(metric(result,"r2-storage").used()).isEqualTo(800_000_100d);
        assertThat(metric(result,"r2-storage").estimatedOverageUsd()).isNull();
        assertThat(metric(result,"workers-logs").used()).isNull();
        assertThat(result.status()).isEqualTo("WARN");
        assertThat(service.getUsage()).isSameAs(result);
        verify(client,times(7)).queryDataset(any(),any(),any());
        assertThat(result.measurementEnd()).isEqualTo(now.minusSeconds(900));
    }
    @Test void missingDatasetStaysUnknownWhileOtherServicesRemainVisible() throws Exception {
        var client = client();
        when(client.queryDataset(eq(Dataset.R2), any(), any())).thenThrow(new IllegalStateException("private upstream details"));
        var result = service(client, Clock.fixed(now, ZoneOffset.UTC)).getUsage();
        assertThat(result.available()).isTrue();
        assertThat(metric(result,"r2-a").used()).isNull();
        assertThat(metric(result,"r2-a").estimatedOverageUsd()).isNull();
        assertThat(metric(result,"d1-read").used()).isEqualTo(620000);
        assertThat(json.writeValueAsString(result)).doesNotContain("private upstream details");
    }
    @Test void staleValuesAreExcludedFromCostAndNeverCrossBillingCycles() throws Exception {
        var client = client();
        var time = new AtomicReference<>(Instant.parse("2026-09-28T23:59:00Z"));
        Clock clock = mock(Clock.class);
        when(clock.instant()).thenAnswer(invocation -> time.get());
        var service = service(client, clock);
        assertThat(metric(service.getUsage(),"workers-requests").used()).isEqualTo(18420);
        when(client.queryDataset(any(),any(),any())).thenThrow(new IllegalStateException("offline"));
        time.set(time.get().plusSeconds(31));
        var stale = service.getUsage();
        assertThat(metric(stale,"workers-requests").status()).isEqualTo("STALE");
        assertThat(metric(stale,"workers-requests").estimatedOverageUsd()).isNull();
        assertThat(stale.costSummary().observedSubtotalUsd()).isNull();
        time.set(Instant.parse("2026-09-29T00:20:00Z"));
        var nextMonth = service.getUsage();
        assertThat(metric(nextMonth,"workers-requests").used()).isNull();
        assertThat(nextMonth.usagePeriodStart()).isEqualTo(Instant.parse("2026-09-29T00:00:00Z"));
    }
    @Test void disabledIntegrationDoesNotReportZeroUsage() {
        var result = service(mock(CloudflareAnalyticsClient.class), Clock.fixed(now, ZoneOffset.UTC)).getUsage();
        assertThat(result.available()).isFalse();
        assertThat(result.metrics()).allMatch(m -> m.used() == null);
        assertThat(result.costSummary().observedSubtotalUsd()).isNull();
    }
    @Test void incompleteNumericFieldsAreNotZero() throws Exception {
        assertThat(CloudflareUsageService.sum(json.readTree("[{\"sum\":{}}]"),"requests")).isNull();
        assertThat(CloudflareUsageService.sum(json.readTree("[{\"sum\":{\"requests\":-1}}]"),"requests")).isNull();
        assertThat(CloudflareUsageService.sum(json.readTree("[]"),"requests")).isZero();
    }
    @Test void resourceBreakdownIncludesIdleStorageAndAllBucketOperations() throws Exception {
        var client = client();
        when(client.queryDataset(eq(Dataset.R2), any(), any())).thenReturn(json.readTree("""
                [
                  {"dimensions":{"bucketName":"cache","actionType":"PutObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":20}},
                  {"dimensions":{"bucketName":"cache","actionType":"GetObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":30}},
                  {"dimensions":{"bucketName":"removed","actionType":"DeleteObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":1}}
                ]
                """));
        when(client.queryDataset(eq(Dataset.D1_STORAGE), any(), any())).thenReturn(json.readTree("""
                [{"dimensions":{"databaseId":"idle-db","datetime":"2026-09-30T04:00:00Z"},"max":{"databaseSizeBytes":12345}}]
                """));
        var result = service(client, Clock.fixed(now, ZoneOffset.UTC)).getUsage();
        assertThat(result.resources()).anyMatch(r -> r.name().equals("cache · Standard") && r.requests() == 50);
        assertThat(result.resources()).anyMatch(r -> r.name().equals("removed · Standard") && r.requests() == 1 && r.storageBytes() == null);
        assertThat(result.resources()).anyMatch(r -> r.name().equals("idle-db") && r.storageBytes() == 12345);
        assertThat(metric(result,"r2-a").used()).isEqualTo(20);
        assertThat(metric(result,"r2-b").used()).isEqualTo(30);
        assertThat(metric(result,"r2-storage").measuredAt()).isEqualTo(Instant.parse("2026-09-30T05:00:00Z"));
    }
    @Test void rejectsPartialErrorsAndDisabledOrTruncatedProviderResults() throws Exception {
        var start = now.minusSeconds(3600);
        assertThatThrownBy(() -> CloudflareAnalyticsClient.validate(json.readTree("""
                {"errors":[{"message":"access denied"}],"data":{}}
                """),start,now)).isInstanceOf(IllegalStateException.class);
        for (String capability : new String[]{
                "{\"enabled\":false,\"maxDuration\":2764800,\"notOlderThan\":7776000,\"maxPageSize\":10000}",
                "{\"enabled\":true,\"maxDuration\":60,\"notOlderThan\":7776000,\"maxPageSize\":10000}",
                "{\"enabled\":true,\"maxDuration\":2764800,\"notOlderThan\":60,\"maxPageSize\":10000}",
                "{\"enabled\":true,\"maxDuration\":2764800,\"notOlderThan\":7776000,\"maxPageSize\":0}"}) {
            JsonNode root = json.readTree("{\"data\":{\"viewer\":{\"accounts\":[{\"settings\":{\"capability\":"+capability+"},\"rows\":[]}]}}}");
            assertThatThrownBy(() -> CloudflareAnalyticsClient.validate(root,start,now)).isInstanceOf(IllegalStateException.class);
        }
    }
}
