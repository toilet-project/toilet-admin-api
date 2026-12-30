package com.example.toiletadmin.operations.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;

import com.example.toiletadmin.sync.model.BatchSyncHistory;
import com.example.toiletadmin.sync.model.BatchSyncStatus;
import com.example.toiletadmin.sync.repository.BatchSyncHistoryRepository;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.time.LocalDateTime;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.springframework.jdbc.core.JdbcTemplate;

class OperationsStatusServiceTest {
    private HttpServer server;

    private OperationsStatusService service(HttpHandler handler) throws IOException {
        var jdbc = mock(JdbcTemplate.class);
        given(jdbc.queryForObject("select 1", Integer.class)).willReturn(1);
        var history = mock(BatchSyncHistory.class);
        given(history.getCompletedAt()).willReturn(LocalDateTime.now().minusHours(1));
        given(history.getStatus()).willReturn(BatchSyncStatus.SUCCESS);
        var repository = mock(BatchSyncHistoryRepository.class);
        given(repository.findFirstByOrderByCompletedAtDesc()).willReturn(Optional.of(history));
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/health", handler);
        server.start();
        return new OperationsStatusService(jdbc, repository,
                "http://127.0.0.1:" + server.getAddress().getPort() + "/api/health");
    }

    @AfterEach
    void stopServer() {
        if (server != null) server.stop(0);
    }

    @Test
    @Timeout(12)
    void slowPublicProbeLeavesOtherChecksAvailableAndDoesNotReportAnOutage() throws IOException {
        var release = new CountDownLatch(1);
        var service = service(exchange -> {
            try (exchange) {
                release.await(8, TimeUnit.SECONDS);
                exchange.sendResponseHeaders(200, -1);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        });
        try {
            var result = service.getStatus();
            assertThat(result.publicApi().status()).isEqualTo("UNKNOWN");
            assertThat(result.publicApi().message()).contains("응답 지연");
            assertThat(result.admin().status()).isEqualTo("UP");
            assertThat(result.database().status()).isEqualTo("UP");
            assertThat(result.batch().status()).isEqualTo("UP");
            assertThat(result.disk()).isNotNull();
        } finally {
            release.countDown();
        }
    }

    @Test
    void httpErrorsAreStillReportedAndRecoveryIsNotCached() throws IOException {
        var status = new AtomicInteger(503);
        var service = service(exchange -> {
            try (exchange) {
                exchange.sendResponseHeaders(status.get(), -1);
            }
        });
        assertThat(service.getStatus().publicApi().status()).isEqualTo("DOWN");
        status.set(200);
        assertThat(service.getStatus().publicApi().status()).isEqualTo("UP");
    }
}
