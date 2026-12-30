package com.example.toiletadmin.analytics.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;

import com.example.toiletadmin.analytics.dto.ServiceAnalyticsReportResponse.SummaryMetrics;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

class ServiceAnalyticsServiceTest {

    private static final Instant NOW = Instant.parse("2026-09-16T03:00:00Z");

    @Test
    void reportsAWaitingStateUntilTheOwnedSchemaExists() {
        ServiceAnalyticsRepository repository = Mockito.mock(ServiceAnalyticsRepository.class);
        given(repository.schemaReady()).willReturn(false);

        var response = service(repository).report(AnalyticsDateRange.resolve("7d", null, null));

        assertThat(response.available()).isFalse();
        assertThat(response.status()).isEqualTo("NOT_CONFIGURED");
        assertThat(service(repository).status().configured()).isFalse();
    }

    @Test
    void assemblesDashboardMetricsFromOwnedDailyAggregates() {
        ServiceAnalyticsRepository repository = Mockito.mock(ServiceAnalyticsRepository.class);
        SummaryMetrics current = new SummaryMetrics(120, 32, 150, 410, 96, 45, .64, 83.5);
        SummaryMetrics previous = new SummaryMetrics(100, 20, 130, 350, 70, 31, .54, 72.0);
        given(repository.schemaReady()).willReturn(true);
        given(repository.summary(any(), any())).willReturn(current, previous);
        given(repository.trend(any(), any())).willReturn(List.of());
        given(repository.dimensions(anyString(), any(), any(), anyInt())).willReturn(List.of());
        given(repository.lastCalculatedAt()).willReturn(NOW.minusSeconds(300));

        var response = service(repository).report(AnalyticsDateRange.resolve("7d", null, null));

        assertThat(response.available()).isTrue();
        assertThat(response.status()).isEqualTo("UP");
        assertThat(response.data().current()).isEqualTo(current);
        assertThat(response.data().activeUsersChangePercent()).isEqualTo(20d);
        assertThat(response.data().trend()).hasSize(7);
    }

    @Test
    void isolatesAnalyticsQueryFailuresFromTheRestOfTheAdmin() {
        ServiceAnalyticsRepository repository = Mockito.mock(ServiceAnalyticsRepository.class);
        given(repository.schemaReady()).willThrow(new IllegalStateException("synthetic database outage"));

        var response = service(repository).report(AnalyticsDateRange.resolve("today", null, null));

        assertThat(response.available()).isFalse();
        assertThat(response.status()).isEqualTo("QUERY_ERROR");
    }

    @Test
    void exposesRetentionAndCorrectionWindows() {
        ServiceAnalyticsRepository repository = Mockito.mock(ServiceAnalyticsRepository.class);
        given(repository.schemaReady()).willReturn(true);
        given(repository.lastCalculatedAt()).willReturn(NOW.minusSeconds(60));
        given(repository.lastEventAt()).willReturn(NOW.minusSeconds(30));

        var status = service(repository).status();

        assertThat(status.status()).isEqualTo("UP");
        assertThat(status.rawEventRetentionDays()).isEqualTo(35);
        assertThat(status.correctionWindowDays()).isEqualTo(14);
    }

    @Test
    void overviewDailyQueryKeepsMissingDatesSeparateFromDaysWithNoVisits() {
        var source = new org.h2.jdbcx.JdbcDataSource();
        source.setURL("jdbc:h2:mem:" + java.util.UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1");
        var jdbc = new org.springframework.jdbc.core.JdbcTemplate(source);
        AnalyticsPreviewServer.createSchema(jdbc);
        for (int day : List.of(9, 10, 14, 16)) {
            jdbc.update("INSERT INTO service_analytics_daily_summary VALUES(?,?,?,?,?,?,?,?,?)",
                    java.time.LocalDate.of(2026, 9, day), day == 14 ? 0 : day, 3, 4, 7, 2, 8, 32, java.sql.Timestamp.from(NOW));
        }
        var days = new ServiceAnalyticsRepository(jdbc).overviewDays(
                java.time.LocalDate.parse("2026-09-10"), java.time.LocalDate.parse("2026-09-16"));
        assertThat(days).extracting(day -> day.date().getDayOfMonth()).containsExactly(10, 14, 16);
        assertThat(days.get(1).metrics().activeUsers()).isZero();
        assertThat(days.getLast().metrics()).isEqualTo(new SummaryMetrics(16, 3, 4, 7, 2, 8, .5, 2));
        assertThat(days.getLast().calculatedAt()).isEqualTo(NOW);
    }

    @Test
    void homeUsesSevenDailyRowsForTrendAndOnlyTodayForMetricsAndHighlights() {
        var repo = Mockito.mock(ServiceAnalyticsRepository.class);
        var day = NOW.atZone(java.time.ZoneId.of("Asia/Seoul")).toLocalDate();
        given(repo.schemaReady()).willReturn(true);
        given(repo.overviewDays(day.minusDays(6), day)).willReturn(java.util.stream.IntStream.rangeClosed(1, 7)
                .mapToObj(n -> new ServiceAnalyticsRepository.Day(day.minusDays(7 - n),
                        new SummaryMetrics(n * 10, 0, 0, n * 30, 0, 0, 0, 0), NOW)).toList());
        given(repo.realtime(NOW.minusSeconds(1800))).willReturn(
                com.example.toiletadmin.analytics.dto.ServiceAnalyticsReportResponse.RealtimeMetrics.empty());
        var service = service(repo);
        var result = service.overview();
        assertThat(result.data().current().activeUsers()).isEqualTo(70);
        assertThat(result.data().previous().activeUsers()).isEqualTo(60);
        assertThat(result.data().trend()).hasSize(7);
        assertThat(result.data().trend().getFirst().date()).isEqualTo(day.minusDays(6).toString());
        assertThat(result.data().realtime().activeUsers()).isZero();
        assertThat(service.overview()).isSameAs(result);
        Mockito.verify(repo).schemaReady();
        Mockito.verify(repo).overviewDays(day.minusDays(6), day);
        Mockito.verify(repo).realtime(NOW.minusSeconds(1800));
        Mockito.verify(repo).dimensions("PAGE", day, day, 1);
        Mockito.verify(repo).dimensions("CHANNEL", day, day, 1);
        Mockito.verifyNoMoreInteractions(repo);
    }

    @Test
    void realtimeFailureIsNotZeroAndDoesNotDiscardDailyDataOrPreventRetry() {
        var repo = Mockito.mock(ServiceAnalyticsRepository.class);
        var today = NOW.atZone(java.time.ZoneId.of("Asia/Seoul")).toLocalDate();
        given(repo.schemaReady()).willReturn(true);
        given(repo.overviewDays(any(), any())).willReturn(List.of(
                new ServiceAnalyticsRepository.Day(today, SummaryMetrics.empty(), NOW)));
        given(repo.realtime(any())).willThrow(new IllegalStateException()).willReturn(
                com.example.toiletadmin.analytics.dto.ServiceAnalyticsReportResponse.RealtimeMetrics.empty());
        var service = service(repo);
        var result = service.overview();
        assertThat(result.available()).isTrue();
        assertThat(result.data().trend()).hasSize(1);
        assertThat(result.data().activeUsersChangePercent()).isNull();
        assertThat(result.data().current().activeUsers()).isZero();
        assertThat(result.data().realtime()).isNull();
        assertThat(service.overview().data().realtime().activeUsers()).isZero();
    }

    @Test
    void missingDailyDataRemainsUnknownAndKoreanMidnightStartsANewPeriod() {
        var repo = Mockito.mock(ServiceAnalyticsRepository.class);
        var now = new java.util.concurrent.atomic.AtomicReference<>(Instant.parse("2026-09-16T14:59:59Z"));
        Clock clock = Mockito.mock(Clock.class);
        given(clock.instant()).willAnswer(call -> now.get());
        given(repo.schemaReady()).willReturn(true);
        given(repo.overviewDays(any(), any())).willReturn(List.of(
                new ServiceAnalyticsRepository.Day(java.time.LocalDate.parse("2026-09-16"), SummaryMetrics.empty(), now.get())));
        given(repo.realtime(any())).willReturn(
                com.example.toiletadmin.analytics.dto.ServiceAnalyticsReportResponse.RealtimeMetrics.empty());
        var service = new ServiceAnalyticsService(repo,clock);
        assertThat(service.overview().data().current()).isNotNull();
        now.set(now.get().plusSeconds(2));
        var nextDay = service.overview();
        assertThat(nextDay.status()).isEqualTo("WAITING_FOR_DATA");
        assertThat(nextDay.data().current()).isNull();
        assertThat(nextDay.data().previous()).isNotNull();
    }

    private ServiceAnalyticsService service(ServiceAnalyticsRepository repository) {
        return new ServiceAnalyticsService(repository, Clock.fixed(NOW, ZoneOffset.UTC));
    }
}
