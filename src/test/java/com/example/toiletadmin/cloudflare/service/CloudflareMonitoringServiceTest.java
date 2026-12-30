package com.example.toiletadmin.cloudflare.service;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import com.example.toiletadmin.cloudflare.dto.CloudflareMonitoringResponse.ObjectHealth;
import com.example.toiletadmin.cloudflare.service.CloudflareAnalyticsClient.Dataset;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.JsonNode;

class CloudflareMonitoringServiceTest {
    private final ObjectMapper json=new ObjectMapper();
    private final Instant start=Instant.parse("2026-09-29T06:00:00Z"),end=start.plusSeconds(86400);
    @Test void comparesOnlyCompletedHoursAndKeepsR2FailuresSeparateFromBilling() throws Exception {
        JsonNode rows=json.readTree("""
          [
           {"dimensions":{"datetimeHour":"2026-09-29T05:00:00Z","actionType":"PutObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":90}},
           {"dimensions":{"datetimeHour":"2026-09-30T04:00:00Z","actionType":"PutObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":10}},
           {"dimensions":{"datetimeHour":"2026-09-30T05:00:00Z","actionType":"PutObject","storageClass":"Standard","responseStatusCode":200},"sum":{"requests":30}},
           {"dimensions":{"datetimeHour":"2026-09-30T05:00:00Z","actionType":"PutObject","storageClass":"Standard","responseStatusCode":403},"sum":{"requests":5}},
           {"dimensions":{"datetimeHour":"2026-09-30T05:00:00Z","actionType":"GetObject","storageClass":"Standard","responseStatusCode":404},"sum":{"requests":7}},
           {"dimensions":{"datetimeHour":"2026-09-30T05:00:00Z","actionType":"GetObject","storageClass":"Standard","responseStatusCode":503},"sum":{"requests":2}}
          ]
          """);
        var r=CloudflareMonitoringService.r2(rows,start,end);
        assertThat(r.hours()).hasSize(24);
        assertThat(r.puts24h()).isEqualTo(45);
        assertThat(r.previousPuts24h()).isEqualTo(90);
        assertThat(r.lastHourPuts()).isEqualTo(35);
        assertThat(r.previousHourPuts()).isEqualTo(10);
        assertThat(r.hours().getLast().classA()).isEqualTo(30);
        assertThat(r.getMissing()).isEqualTo(7);
        assertThat(r.serverErrors()).isEqualTo(2);
        assertThatThrownBy(()->CloudflareMonitoringService.r2(rows,end,end.plusSeconds(86400))).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void samplingDifferencesDoNotInventNegativeRemainders() throws Exception {
        Map<String,JsonNode> rows=new HashMap<>();
        for(String key:CloudflareAnalyticsClient.CACHE_PREFIXES.keySet())rows.put(key,json.readTree("[]"));
        rows.put("body",json.readTree("[{\"dimensions\":{\"responseStatusCode\":200},\"sum\":{\"requests\":101}}]"));
        rows.put("total",json.readTree("[{\"dimensions\":{\"responseStatusCode\":200},\"sum\":{\"requests\":100}}]"));
        var r=CloudflareMonitoringService.writes(rows,"test-cache");
        assertThat(r.categories().getLast().requests()).isNull();
        assertThat(r.total()).isEqualTo(100);
    }
    @Test void cpuQuantilesAreConvertedAndD1CountsAllQueries() throws Exception {
        var workers=CloudflareMonitoringService.workers(json.readTree("""
          [{"dimensions":{"scriptName":"web"},"sum":{"requests":100,"errors":2,"cpuTimeUs":1000000},"quantiles":{"cpuTimeP95":8000,"requestDurationP95":250000}}]
          """));
        assertThat(workers.getFirst().cpuMs()).isEqualTo(1000);
        assertThat(workers.getFirst().cpuP95Ms()).isEqualTo(8);
        assertThat(workers.getFirst().responseP95Ms()).isEqualTo(250);
        var d1=CloudflareMonitoringService.databases(json.readTree("""
          [{"dimensions":{"databaseId":"db"},"sum":{"readQueries":3,"writeQueries":2,"rowsRead":20,"rowsWritten":4},"quantiles":{"queryBatchTimeMsP95":12}}]
          """));
        assertThat(d1.getFirst().queries()).isEqualTo(5);
        assertThat(d1.getFirst().queryP95Ms()).isEqualTo(12);
    }
    @Test void cdnHitAndBotClassificationAreNotInferredFromDynamicTraffic() throws Exception {
        var r=CloudflareMonitoringService.traffic(json.readTree("""
          [
           {"count":80,"dimensions":{"cacheStatus":"dynamic","verifiedBotCategory":"","edgeResponseStatus":200,"originResponseStatus":200}},
           {"count":20,"dimensions":{"cacheStatus":"hit","verifiedBotCategory":"Search Engine Crawler","edgeResponseStatus":200,"originResponseStatus":0}},
           {"count":3,"dimensions":{"cacheStatus":"miss","verifiedBotCategory":"","edgeResponseStatus":503,"originResponseStatus":503}}
          ]
          """),"example.test");
        assertThat(r.requests()).isEqualTo(103);
        assertThat(r.cdnHits()).isEqualTo(20);
        assertThat(r.verifiedBots()).isEqualTo(20);
        assertThat(r.edgeErrors()).isEqualTo(3);
        assertThat(r.originErrors()).isEqualTo(3);
    }
    @Test void storageUsesLatestBeforeBoundaryAndKeepsMissingHistoryUnknown() throws Exception {
        var r=CloudflareMonitoringService.storage(json.readTree("""
          [
           {"dimensions":{"databaseId":"db","datetime":"2026-09-28T08:00:00Z"},"max":{"databaseSizeBytes":10}},
           {"dimensions":{"databaseId":"db","datetime":"2026-09-29T05:00:00Z"},"max":{"databaseSizeBytes":20}},
           {"dimensions":{"databaseId":"db","datetime":"2026-09-30T05:00:00Z"},"max":{"databaseSizeBytes":30}},
           {"dimensions":{"databaseId":"new-db","datetime":"2026-09-30T05:00:00Z"},"max":{"databaseSizeBytes":12}}
          ]
          """),start);
        assertThat(r.getFirst().previousBytes()).isEqualTo(20);
        assertThat(r.getFirst().bytes()).isEqualTo(30);
        assertThat(r.getLast().previousBytes()).isNull();
    }
    @Test void cachesReadOnlyQueriesAndIsolatesMissingPermissions() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        when(client.queryMonitor(any(),any(),any())).thenReturn(json.readTree("[]"));
        when(client.queryDataset(any(),any(),any())).thenReturn(json.readTree("[]"));
        when(client.queryTraffic(anyString(),any(),any())).thenThrow(new IllegalStateException("private provider error"));
        when(client.queryCacheWrites(anyString(),any(),any())).thenReturn(null);
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",Clock.fixed(end.plusSeconds(1800),ZoneOffset.UTC));
        var r=svc.getMonitoring();
        assertThat(r.end()).isEqualTo(end);
        assertThat(r.start()).isEqualTo(start);
        assertThat(r.status()).isEqualTo("PARTIAL");
        assertThat(r.sections().get("traffic").data()).isNull();
        assertThat(r.sections().get("r2").status()).isEqualTo("OK");
        assertThat(json.writeValueAsString(r)).doesNotContain("private provider error");
        assertThat(svc.getMonitoring()).isSameAs(r);
        verify(client,times(3)).queryMonitor(any(),any(),any());
        verify(client,times(3)).queryDataset(any(),any(),any());
    }
    @Test void objectInputsOverlapAndStayInTheirOwnRoles() {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        var bothStarted = new CountDownLatch(2);
        when(client.queryDataset(any(),eq(start),eq(end))).thenAnswer(call -> {
            bothStarted.countDown();
            if (!bothStarted.await(5,TimeUnit.SECONDS)) throw new AssertionError("Serial queries");
            return call.getArgument(0) == Dataset.DO_REQUESTS
                    ? json.readTree("""
                      [{"sum":{"requests":50,"errors":2}}]
                      """)
                    : json.readTree("""
                      [{"sum":{"exceededCpuErrors":3,"exceededMemoryErrors":4,"fatalInternalErrors":5}}]
                      """);
        });
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",Clock.fixed(end.plusSeconds(1800),ZoneOffset.UTC));
        var result=svc.getSection("objects");
        assertThat(result.sections().get("objects").data()).isEqualTo(new ObjectHealth(50,2,3,4,5));
        assertThat(svc.getSection("objects")).isSameAs(result);
        verify(client).queryDataset(Dataset.DO_REQUESTS,start,end);
        verify(client).queryDataset(Dataset.DO_TIME,start,end);
    }
    @Test void oneObjectFailureCancelsTheOtherReadAndKeepsOtherPanelsAvailable() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        var started = new CountDownLatch(1);
        var interrupted = new CountDownLatch(1);
        when(client.queryDataset(Dataset.DO_REQUESTS,start,end)).thenAnswer(call -> {
            started.countDown();
            try { new CountDownLatch(1).await(5,TimeUnit.SECONDS); }
            catch (InterruptedException ex) { interrupted.countDown(); throw ex; }
            return json.readTree("[]");
        });
        when(client.queryDataset(Dataset.DO_TIME,start,end)).thenAnswer(call -> {
            if (!started.await(5,TimeUnit.SECONDS)) throw new AssertionError("Peer did not start");
            throw new IllegalStateException("private failure");
        });
        when(client.queryMonitor(any(),any(),any())).thenReturn(json.readTree("[]"));
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",Clock.fixed(end.plusSeconds(1800),ZoneOffset.UTC));
        var result=svc.getMonitoring();
        assertThat(interrupted.getCount()).isZero();
        assertThat(result.sections().get("objects").status()).isEqualTo("UNAVAILABLE");
        assertThat(result.sections().get("objects").data()).isNull();
        assertThat(result.sections().get("r2").status()).isEqualTo("OK");
        assertThat(json.writeValueAsString(result)).doesNotContain("private failure");
    }
    @Test void aggregateExpiresWhenItsFirstCachedPanelExpires() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        when(client.queryTraffic(anyString(),any(),any())).thenReturn(json.readTree("[]")).thenThrow(new IllegalStateException());
        var clock=mock(Clock.class);
        var first=end.plusSeconds(1800);
        when(clock.instant()).thenReturn(first,first.plusSeconds(299),first.plusSeconds(300));
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",clock);
        assertThat(svc.getSection("traffic").status()).isEqualTo("OK");
        var report=svc.getMonitoring();
        assertThat(report.checkedAt()).isEqualTo(first);
        assertThat(report.sections().get("traffic").status()).isEqualTo("OK");
        assertThat(svc.getMonitoring().sections().get("traffic").status()).isEqualTo("UNAVAILABLE");
        verify(client,times(2)).queryTraffic("example.test",start,end);
        verify(client,times(3)).queryMonitor(any(),any(),any());
    }
    @Test void aggregateChangesWindowAtQuarterPastAndLateOldReadCannotReplaceNewPanel() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        when(client.queryTraffic(anyString(),any(),any())).thenReturn(json.readTree("[]"));
        var clock=mock(Clock.class);
        var before=end.plusSeconds(4499);
        var after=before.plusSeconds(1);
        when(clock.instant()).thenReturn(before,after,after,before,after);
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",clock);
        assertThat(svc.getMonitoring().end()).isEqualTo(end);
        var newest=svc.getSection("traffic");
        assertThat(newest.end()).isEqualTo(end.plusSeconds(3600));
        var report=svc.getMonitoring();
        assertThat(report.end()).isEqualTo(newest.end());
        assertThat(report.sections().get("traffic")).isSameAs(newest.sections().get("traffic"));
        assertThat(svc.getSection("traffic").end()).isEqualTo(end);
        assertThat(svc.getSection("traffic")).isSameAs(newest);
        verify(client).queryTraffic("example.test",start.plusSeconds(3600),end.plusSeconds(3600));
    }
    @Test void disabledOrMalformedDataNeverBecomesHealthyZero() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        var r=new CloudflareMonitoringService(client,false,300,"example.test","bucket",Clock.systemUTC()).getMonitoring();
        assertThat(r.status()).isEqualTo("UNAVAILABLE");
        assertThat(r.sections().values()).allMatch(s->s.data()==null);
        verifyNoInteractions(client);
        assertThatThrownBy(()->CloudflareMonitoringService.workers(json.readTree("[{\"sum\":{}}]"))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(()->CloudflareMonitoringService.num(json.readTree("-1"))).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void slowSectionDoesNotBlockOthersAndConcurrentReadersReuseTheSameCache() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        var entered=new CountDownLatch(1);
        var release=new CountDownLatch(1);
        when(client.queryTraffic(anyString(),any(),any())).thenAnswer(invocation->{
            entered.countDown();
            if (!release.await(5,TimeUnit.SECONDS)) throw new IllegalStateException("Test provider timeout");
            return json.readTree("[]");
        });
        when(client.queryMonitor(any(),any(),any())).thenReturn(json.readTree("[]"));
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",Clock.fixed(end.plusSeconds(1800),ZoneOffset.UTC));
        try(var executor=Executors.newVirtualThreadPerTaskExecutor()) {
            var slow=executor.submit(()->svc.getSection("traffic"));
            assertThat(entered.await(2,TimeUnit.SECONDS)).isTrue();
            try {
                var first=executor.submit(()->svc.getSection("r2"));
                var second=executor.submit(()->svc.getSection("r2"));
                var result=first.get(2,TimeUnit.SECONDS);
                assertThat(result.sections()).containsOnlyKeys("r2");
                assertThat(result.status()).isEqualTo("OK");
                assertThat(second.get(2,TimeUnit.SECONDS)).isSameAs(result);
                assertThat(slow.isDone()).isFalse();
                verify(client,times(1)).queryMonitor(any(),any(),any());
                assertThatThrownBy(()->svc.getSection("invalid")).isInstanceOf(IllegalArgumentException.class);
            } finally {release.countDown();}
            assertThat(slow.get(2,TimeUnit.SECONDS).status()).isEqualTo("OK");
        }
    }
    @Test void olderWorkflowListsNeverReplaceNewerConfirmedRuns() throws Exception {
        var client=mock(CloudflareAnalyticsClient.class);
        when(client.isConfigured()).thenReturn(true);
        var fresh=json.readTree("""
          [{"id":12,"status":"completed","conclusion":"success","created_at":"2026-09-30T06:00:00Z","updated_at":"2026-09-30T06:05:00Z"}]
          """);
        var older=json.readTree("""
          [{"id":11,"status":"completed","conclusion":"success","created_at":"2026-09-29T06:00:00Z","updated_at":"2026-09-29T06:05:00Z"}]
          """);
        var newerFailure=json.readTree("""
          [{"id":13,"status":"completed","conclusion":"failure","created_at":"2026-09-30T07:00:00Z","updated_at":"2026-09-30T07:05:00Z"}]
          """);
        when(client.queryRefreshRuns()).thenReturn(fresh,older,older,newerFailure);
        var clock=mock(Clock.class);
        when(clock.instant()).thenReturn(end.plusSeconds(1800),end.plusSeconds(2101),end.plusSeconds(2402),end.plusSeconds(2703));
        var svc=new CloudflareMonitoringService(client,true,300,"example.test","bucket",clock);
        assertThat(svc.getMonitoring().sections().get("refresh").status()).isEqualTo("OK");
        var stale=svc.getMonitoring().sections().get("refresh");
        assertThat(stale.status()).isEqualTo("UNAVAILABLE");
        assertThat(stale.data()).isNull();
        assertThat(svc.getMonitoring().sections().get("refresh").status()).isEqualTo("UNAVAILABLE");
        var recovered=svc.getMonitoring().sections().get("refresh");
        assertThat(recovered.status()).isEqualTo("OK");
        assertThat(((com.example.toiletadmin.cloudflare.dto.CloudflareMonitoringResponse.RefreshHealth)recovered.data()).runs().getFirst().conclusion()).isEqualTo("failure");
    }
    @Test void workflowUsesLatestRunAndDoesNotTrustProviderLinks() throws Exception {
        var r=CloudflareMonitoringService.refreshRuns(json.readTree("""
          [
           {"id":11,"status":"completed","conclusion":"success","created_at":"2026-09-29T06:00:00Z","updated_at":"2026-09-29T06:05:00Z","html_url":"https://untrusted.invalid"},
           {"id":12,"status":"completed","conclusion":"failure","created_at":"2026-09-30T06:00:00Z","updated_at":"2026-09-30T06:05:00Z"}
          ]
          """));
        assertThat(r.runs().getFirst().conclusion()).isEqualTo("failure");
        assertThat(r.runs().getFirst().url()).isEqualTo("https://github.com/toilet-project/toilet-web/actions/runs/12");
        assertThat(r.lastSuccessAt()).isEqualTo(Instant.parse("2026-09-29T06:05:00Z"));
    }
}
