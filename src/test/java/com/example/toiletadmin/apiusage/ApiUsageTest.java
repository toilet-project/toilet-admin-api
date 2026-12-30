package com.example.toiletadmin.apiusage;

import static com.example.toiletadmin.apiusage.UsageModels.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class ApiUsageTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final UsageCatalog catalog = new UsageCatalog(mapper);
    private final UsageSnapshotReader reader = mock(UsageSnapshotReader.class);
    private final GoogleUsageClient google = mock(GoogleUsageClient.class);
    private final NaverUsageClient naver = mock(NaverUsageClient.class);
    private final UsageHistoryStore history = mock(UsageHistoryStore.class);
    private final Instant now = Instant.parse("2026-09-16T07:00:00Z");
    ApiUsageTest() throws Exception {}
    private Metric metric(String id) { return catalog.get().services().stream().flatMap(s -> s.metrics().stream()).filter(m -> m.id().equals(id)).findFirst().orElseThrow(); }
    private ServiceUsage service(Report report,String id) { return report.services().stream().filter(s -> s.definition().id().equals(id)).findFirst().orElseThrow(); }
    private Snapshot sample(String month, Instant asOf, Map<String,Counter> metrics) { return new Snapshot(month,asOf,"test counter","test scope",metrics); }
    private ApiUsageService subject(Clock clock) { return new ApiUsageService(catalog,reader,google,naver,history,clock); }

    @Test void freeAllowanceAndGoogleVolumeTiers() {
        var price = metric("places-autocomplete");
        assertThat(UsagePricing.cost(price,10000,true)).isEqualByComparingTo("0");
        assertThat(UsagePricing.cost(price,100000,true)).isEqualByComparingTo("254.70");
        assertThat(UsagePricing.cost(price,200000,true)).isEqualByComparingTo("481.70");
        assertThat(UsagePricing.cost(price,5001000,true)).isEqualByComparingTo("5412.91");
        assertThat(UsagePricing.cost(price,200000,false)).isEqualByComparingTo("510");
        assertThat(UsagePricing.cost(metric("places-details"),11000,true)).isEqualByComparingTo("5");
    }
    @Test void translationCountsCharactersAndNegotiatedRatesStayUnknown() {
        assertThat(UsagePricing.cost(metric("translation-characters"),500000,true)).isEqualByComparingTo("0");
        assertThat(UsagePricing.cost(metric("translation-characters"),1500000,true)).isEqualByComparingTo("20");
        assertThat(UsagePricing.cost(metric("translation-characters"),1000000001,true)).isNull();
    }
    @Test void sdkFreeAndDailyKakaoQuote() {
        assertThat(UsagePricing.cost(metric("maps-sdk"),900000000,true)).isEqualByComparingTo("0");
        assertThat(UsagePricing.cost(metric("kakao-keyword"),100100,true)).isEqualByComparingTo("200");
        assertThat(UsagePricing.cost(metric("naver-map"),6001000,true)).isEqualByComparingTo("100");
        assertThatThrownBy(() -> UsagePricing.cost(metric("maps-sdk"),-1,true)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void projectionUsesObservedTimeAndHandlesLeapMonthAndDst() {
        assertThat(UsagePricing.project(1450,Instant.parse("2024-02-01T00:00:00Z"),Instant.parse("2024-03-01T00:00:00Z"),Instant.parse("2024-02-15T12:00:00Z"))).isEqualTo(2900L);
        assertThat(UsagePricing.project(15000,Instant.parse("2026-03-01T08:00:00Z"),Instant.parse("2026-04-01T07:00:00Z"),Instant.parse("2026-03-16T07:00:00Z"))).isEqualTo(31045L);
        assertThat(UsagePricing.project(100,now,now.plusSeconds(86400*30),now.plusSeconds(3600))).isNull();
    }
    @Test void missingConnectionsAreNeverPresentedAsZero() {
        var report = subject(Clock.fixed(now,ZoneOffset.UTC)).report();
        assertThat(report.services()).hasSize(5);
        assertThat(service(report,"naver").status()).isEqualTo("unconfigured");
        assertThat(service(report,"google-places").metrics()).allSatisfy(m -> { assertThat(m.used()).isNull(); assertThat(m.estimatedCost()).isNull(); });
        assertThat(report.services()).noneMatch(s -> s.definition().id().contains("public"));
    }
    @Test void consoleSnapshotsRemainReferencesWhileTranslationUsesAutomaticMonitoring() throws Exception {
        var kakaoReference = new Snapshot("2026-09",now,"카카오 콘솔 확인값","앱 전체",
                Map.of("kakao-keyword",new Counter(900,null)));
        var translationReference = new Snapshot("2026-09",now,"Google 결제 콘솔 확인값","청구 계정",
                Map.of("translation-characters",new Counter(900000,null),"translation-llm-input",new Counter(200000,null)));
        var automatic = new Snapshot("2026-09",now.minusSeconds(3600),"Google Cloud Monitoring","NMT 입력 문자",
                Map.of("translation-characters",new Counter(910000,null)));
        when(reader.read("kakao")).thenReturn(kakaoReference);
        when(reader.read("google-translation")).thenReturn(translationReference);
        when(google.read(argThat(s -> s.id().equals("google-translation")),any(),eq(now))).thenReturn(automatic);
        var report=subject(Clock.fixed(now,ZoneOffset.UTC)).report();
        var kakao=service(report,"kakao");
        assertThat(kakao.status()).isEqualTo("reference-only");
        assertThat(kakao.metrics()).allSatisfy(m -> assertThat(m.used()).isNull());
        assertThat(kakao.reference()).isEqualTo(kakaoReference);
        var translation=service(report,"google-translation");
        assertThat(translation.status()).isEqualTo("partial");
        assertThat(translation.metrics().getFirst().used()).isEqualTo(910000);
        assertThat(translation.metrics().get(1).used()).isNull();
        assertThat(translation.reference()).isEqualTo(translationReference);
    }
    @Test void kakaoMonthlyTotalsDoNotPretendDailyFreeAllowancesAreMonthly() throws Exception {
        when(reader.read("kakao")).thenReturn(sample("2026-09",now,Map.of("kakao-keyword",new Counter(900000,null))));
        var result = service(subject(Clock.fixed(now,ZoneOffset.UTC)).report(),"kakao");
        assertThat(result.status()).isEqualTo("partial");
        var value = result.metrics().get(1);
        assertThat(value.used()).isEqualTo(900000);
        assertThat(value.estimatedCost()).isNull();
        assertThat(value.projectedCost()).isNull();
    }
    @Test void verifiedDailyOverageCountsCanEstimateKakaoCosts() throws Exception {
        when(reader.read("kakao")).thenReturn(sample("2026-09",now,Map.of("kakao-keyword",new Counter(900000,1000L))));
        var value = service(subject(Clock.fixed(now,ZoneOffset.UTC)).report(),"kakao").metrics().get(1);
        assertThat(value.estimatedCost()).isEqualByComparingTo("2000");
    }
    @Test void snapshotValidationRejectsFuturePreviousMonthAndNegativeCounts() throws Exception {
        var definition = catalog.get().services().get(3);
        var start = Instant.parse("2026-09-01T07:00:00Z");
        assertThatThrownBy(() -> ApiUsageService.validate(sample("2026-08",now,Map.of("places-autocomplete",new Counter(1,null))),"2026-09",start,now,definition)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ApiUsageService.validate(sample("2026-09",now.plusSeconds(1),Map.of("places-autocomplete",new Counter(1,null))),"2026-09",start,now,definition)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ApiUsageService.validate(sample("2026-09",now,Map.of("places-autocomplete",new Counter(-1,null))),"2026-09",start,now,definition)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> ApiUsageService.validate(sample("2026-09",now,Map.of("places-autocomplete",new Counter(10,11L))),"2026-09",start,now,definition)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void cacheFallbackExpiresAtMonthBoundary() throws Exception {
        var clock = new MutableClock(now);
        when(reader.read("google-places")).thenReturn(sample("2026-09",now,Map.of("places-autocomplete",new Counter(200000,null),"places-details",new Counter(15000,null))));
        var subject = subject(clock);
        assertThat(service(subject.report(),"google-places").status()).isEqualTo("connected");
        assertThat(service(subject.report(),"google-places").metrics().getFirst().projected()).isEqualTo(400000L);
        verify(reader,times(1)).read("google-places");
        when(reader.read("google-places")).thenThrow(new IllegalStateException("secret must not appear"));
        clock.time = now.plusSeconds(600);
        var stale = service(subject.report(),"google-places");
        assertThat(stale.status()).isEqualTo("stale"); assertThat(stale.message()).doesNotContain("secret");
        clock.time = Instant.parse("2026-10-01T08:00:00Z");
        var nextMonth = service(subject.report(),"google-places");
        assertThat(nextMonth.status()).isEqualTo("error"); assertThat(nextMonth.metrics().getFirst().used()).isNull();
    }
    @Test void providersOverlapButConcurrentReportsShareOneOrderedResult() throws Exception {
        var subject = subject(Clock.fixed(now, ZoneOffset.UTC));
        var reading = new CountDownLatch(2);
        var release = new CountDownLatch(1);
        var secondStarted = new CountDownLatch(1);
        when(reader.read(anyString())).thenAnswer(call -> {
            String id = call.getArgument(0);
            if (id.equals("naver") || id.equals("google-maps")) {
                reading.countDown();
                if (!release.await(10, TimeUnit.SECONDS)) throw new AssertionError("Provider not released");
            }
            return null;
        });
        try (var callers = Executors.newFixedThreadPool(2)) {
            var first = callers.submit(subject::report);
            try {
                assertThat(reading.await(5, TimeUnit.SECONDS)).isTrue();
                var second = callers.submit(() -> {
                    secondStarted.countDown();
                    return subject.report();
                });
                assertThat(secondStarted.await(5, TimeUnit.SECONDS)).isTrue();
                release.countDown();
                var report = first.get(5, TimeUnit.SECONDS);
                assertThat(second.get(5, TimeUnit.SECONDS)).isSameAs(report);
                assertThat(report.services()).extracting(ServiceUsage::definition)
                        .containsExactlyElementsOf(catalog.get().services());
            } finally {
                release.countDown();
            }
        }
        for (var definition : catalog.get().services()) {
            if (definition.active()) verify(reader).read(definition.id());
        }
    }
    @Test void aFailedReadKeepsOnlyItsOwnPreviousValuesWhileOtherServicesRefresh() throws Exception {
        var clock = new MutableClock(now);
        var subject = subject(clock);
        when(reader.read("google-maps")).thenReturn(sample("2026-09", now, Map.of("maps-sdk", new Counter(12, null))))
                .thenThrow(new IllegalStateException("sensitive error"));
        when(reader.read("naver")).thenReturn(sample("2026-09", now, Map.of("naver-map", new Counter(7, null))))
                .thenReturn(sample("2026-09", now.plusSeconds(300), Map.of("naver-map", new Counter(9, null))));
        var first = subject.report();
        clock.time = now.plusSeconds(299);
        assertThat(subject.report()).isSameAs(first);
        clock.time = now.plusSeconds(300);
        var second = subject.report();
        assertThat(service(second,"google-maps").status()).isEqualTo("stale");
        assertThat(service(second,"google-maps").asOf()).isEqualTo(now);
        assertThat(service(second,"google-maps").lastSuccessfulAt()).isNull();
        assertThat(service(second,"google-maps").metrics().getFirst().used()).isEqualTo(12L);
        assertThat(service(second,"google-maps").message()).doesNotContain("sensitive");
        assertThat(service(second,"naver").asOf()).isEqualTo(clock.time);
        assertThat(service(second,"naver").metrics().stream()
                .filter(metric -> metric.definition().id().equals("naver-map")).findFirst().orElseThrow().used()).isEqualTo(9L);
    }
    @Test void evenAFreshReportExpiresAtEachProvidersLocalMonthBoundary() throws Exception {
        for (String id : List.of("naver", "google-maps")) {
            var midnight = Instant.parse(id.equals("naver") ? "2026-09-30T15:00:00Z" : "2026-10-01T07:00:00Z");
            var clock = new MutableClock(midnight.minusSeconds(2));
            var subject = subject(clock);
            String metric = id.equals("naver") ? "naver-map" : "maps-sdk";
            when(reader.read(id)).thenReturn(sample("2026-09", clock.time, Map.of(metric, new Counter(23, null))))
                    .thenThrow(new IllegalStateException());
            var first = subject.report();
            assertThat(service(first,id).periodEnd()).isEqualTo(midnight);
            clock.time = midnight.minusSeconds(1);
            assertThat(subject.report()).isSameAs(first);
            clock.time = midnight;
            var next = service(subject.report(),id);
            assertThat(next.periodStart()).isEqualTo(midnight);
            assertThat(next.status()).isEqualTo("error");
            assertThat(next.metrics()).allSatisfy(value -> assertThat(value.used()).isNull());
        }
    }
    @Test void emptyGoogleSeriesIsUnknownButObservedZeroIsZero() {
        var empty = mapper.readTree("{\"timeSeries\":[]}");
        assertThat(GoogleUsageClient.count(empty,now.minusSeconds(3600),now)).isNull();
        var zero = mapper.readTree("""
                {"timeSeries":[{"points":[{"interval":{"startTime":"2026-09-16T06:00:00Z","endTime":"2026-09-16T07:00:00Z"},"value":{"int64Value":"0"}}]}]}
                """);
        assertThat(GoogleUsageClient.count(zero,now.minusSeconds(3600),now)).isZero();
        assertThatThrownBy(() -> GoogleUsageClient.count(zero,now.minusSeconds(60),now)).isInstanceOf(IllegalArgumentException.class);
    }
    @Test void billingFailureReportsOnlyTheArchivedObservationAndCachesTheResult() throws Exception {
        var archived = new Snapshot("2026-08", Instant.parse("2026-09-01T07:00:00Z"),
                "Monitoring", "private-project-name", Map.of("maps-sdk", new Counter(120, null)));
        when(history.latest("google-maps", "2026-09")).thenReturn(archived);
        when(google.read(argThat(s -> s.id().equals("google-maps")), any(), any()))
                .thenThrow(new GoogleUsageFailure(GoogleUsageFailure.Reason.BILLING));
        var subject = subject(Clock.fixed(now, ZoneOffset.UTC));
        var report = subject.report();
        var maps = service(report, "google-maps");
        assertThat(maps.status()).isEqualTo("error");
        assertThat(maps.failureCode()).isEqualTo("billing-disabled");
        assertThat(maps.message()).contains("결제");
        assertThat(maps.asOf()).isNull();
        assertThat(maps.metrics().getFirst().used()).isNull();
        assertThat(maps.metrics().getFirst().projected()).isNull();
        assertThat(maps.lastObservation().month()).isEqualTo("2026-08");
        assertThat(maps.lastObservation().asOf()).isEqualTo(archived.asOf());
        assertThat(maps.lastObservation().metrics()).isEqualTo(archived.metrics());
        assertThat(maps.lastObservation().billing()).isNull();
        assertThat(maps.lastSuccessfulAt()).isNull();
        assertThat(mapper.writeValueAsString(report)).doesNotContain("private-project-name");
        assertThat(service(report, "google-places").lastObservation()).isNull();
        assertThat(subject.report()).isSameAs(report);
        verify(history).latest("google-maps", "2026-09");
        verifyNoMoreInteractions(history);
    }
    @Test void staleObservationKeepsTheSpecificReasonAndPrefersNewerSavedDataAsReference() throws Exception {
        var clock = new MutableClock(now);
        var cached = sample("2026-09", now, Map.of("maps-sdk", new Counter(10, null)));
        var saved = sample("2026-09", now.plusSeconds(3600), Map.of("maps-sdk", new Counter(25, null)));
        when(google.read(argThat(s -> s.id().equals("google-maps")), any(), any())).thenReturn(cached)
                .thenThrow(new GoogleUsageFailure(GoogleUsageFailure.Reason.PERMISSION)).thenReturn(saved);
        when(history.latest("google-maps", "2026-09")).thenReturn(saved);
        var subject = subject(clock);
        assertThat(service(subject.report(), "google-maps").failureCode()).isNull();
        clock.time = now.plusSeconds(8000);
        var failed = service(subject.report(), "google-maps");
        assertThat(failed.status()).isEqualTo("stale");
        assertThat(failed.failureCode()).isEqualTo("permission");
        assertThat(failed.message()).contains("권한");
        assertThat(failed.lastObservation().asOf()).isEqualTo(saved.asOf());
        assertThat(failed.lastObservation().metrics().get("maps-sdk").used()).isEqualTo(25);
        assertThat(failed.lastSuccessfulAt()).isNull();
        clock.time = clock.time.plusSeconds(300);
        var recovered = service(subject.report(), "google-maps");
        assertThat(recovered.status()).isEqualTo("connected");
        assertThat(recovered.failureCode()).isNull();
        assertThat(recovered.lastObservation()).isNull();
        assertThat(recovered.lastSuccessfulAt()).isNull();
    }
    @Test void lastSuccessfulAtBelongsToTheValidatedLiveReadAndNotItsCutoffOrCacheHit() throws Exception {
        var clock = new MutableClock(now);
        var cutoff = now.minusSeconds(3600);
        var completed = now.plusSeconds(2);
        var snapshot = sample("2026-09", cutoff, Map.of("maps-sdk", new Counter(0, null)));
        when(google.read(argThat(s -> s.id().equals("google-maps")), any(), any())).thenAnswer(call -> {
            clock.time = completed;
            return snapshot;
        }).thenThrow(new GoogleUsageFailure(GoogleUsageFailure.Reason.BILLING));
        var subject = subject(clock);
        var first = subject.report();
        assertThat(first.checkedAt()).isEqualTo(now);
        assertThat(service(first, "google-maps").lastSuccessfulAt()).isNull();
        clock.time = now.plusSeconds(200);
        assertThat(subject.report()).isSameAs(first);
        clock.time = now.plusSeconds(300);
        var failed = service(subject.report(), "google-maps");
        assertThat(failed.lastObservation().asOf()).isEqualTo(cutoff);
        assertThat(failed.lastSuccessfulAt()).isEqualTo(completed);
        assertThat(failed.lastObservation().metrics().get("maps-sdk").used()).isZero();
        clock.time = now.plusSeconds(600);
        assertThat(service(subject.report(), "google-maps").lastSuccessfulAt()).isEqualTo(completed);
    }
    @Test void invalidHistoryNeverOverridesTheFailureOrLeaksAnException() throws Exception {
        var clock = new MutableClock(now);
        var subject = subject(clock);
        when(google.read(argThat(s -> s.id().equals("google-maps")), any(), any()))
                .thenThrow(new GoogleUsageFailure(GoogleUsageFailure.Reason.DISABLED));
        var manual = new Snapshot("2026-09", now, "콘솔 확인값", "scope", Map.of("maps-sdk", new Counter(2, null)));
        when(history.latest("google-maps", "2026-09"))
                .thenReturn(manual, sample("2026-09", now, Map.of("places-details", new Counter(1, null))),
                        sample("2026-08", now, Map.of("maps-sdk", new Counter(1, null))))
                .thenThrow(new IllegalStateException("secret"));
        for (int i=0; i<4; i++) {
            var maps = service(subject.report(), "google-maps");
            assertThat(maps.failureCode()).isEqualTo("api-disabled");
            assertThat(maps.lastObservation()).isNull();
            assertThat(mapper.writeValueAsString(maps)).doesNotContain("secret");
            clock.time=clock.time.plusSeconds(300);
        }
    }
    @Test void missingCredentialsAreSanitizedAcrossTheSharedOauthRequest() {
        var client = new GoogleUsageClient(mapper, "test-cloud", "missing-secret-file.json", "", "", "", "", "");
        var subject = new ApiUsageService(catalog, reader, client, naver, history, Clock.fixed(now, ZoneOffset.UTC));
        var report = subject.report();
        for (String id : List.of("google-maps", "google-places")) {
            var failure = service(report, id);
            assertThat(failure.failureCode()).isEqualTo("authentication");
            assertThat(failure.message()).contains("인증");
        }
        assertThat(mapper.writeValueAsString(report)).doesNotContain("missing-secret-file", "test-cloud");
    }
    @Test void invalidAndUnknownEstimatesAreRejected() {
        var controller = new ApiUsageController(subject(Clock.fixed(now,ZoneOffset.UTC)));
        assertThat(controller.estimate("places-details",-1,true).getStatusCode().value()).isEqualTo(400);
        assertThat(controller.estimate("unknown",1,true).getStatusCode().value()).isEqualTo(400);
        assertThat(controller.estimate("places-details",1000000000001L,true).getStatusCode().value()).isEqualTo(400);
    }
    @Test void expiredManualMonthDoesNotBlockAutomaticCurrentMonthReads() throws Exception {
        when(reader.read("google-places")).thenReturn(sample("2026-08",now.minusSeconds(86400*30),Map.of("places-autocomplete",new Counter(100,null))));
        when(google.read(argThat(s->s.id().equals("google-places")),any(),eq(now))).thenReturn(sample("2026-09",now,Map.of("places-autocomplete",new Counter(5,null),"places-details",new Counter(5,null))));
        var result=service(subject(Clock.fixed(now,ZoneOffset.UTC)).report(),"google-places");
        assertThat(result.status()).isEqualTo("connected");
        assertThat(result.metrics().getFirst().used()).isEqualTo(5);
    }
    static class MutableClock extends Clock {
        Instant time; MutableClock(Instant time) { this.time = time; }
        public ZoneId getZone() { return ZoneOffset.UTC; }
        public Clock withZone(ZoneId zone) { return this; }
        public Instant instant() { return time; }
    }
}
