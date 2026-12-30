package com.example.toiletadmin.cloudflare.controller;

import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.example.toiletadmin.cloudflare.dto.CloudflareUsageResponse;
import com.example.toiletadmin.cloudflare.dto.CloudflareUsageResponse.UsageMetric;
import com.example.toiletadmin.cloudflare.service.CloudflareUsageService;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

@WebMvcTest(CloudflareUsageController.class)
class CloudflareUsageControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private CloudflareUsageService cloudflareUsageService;

    @Test
    void onlyOptInHomeRequestsReceiveTheFlatBackgroundUpdate() throws Exception {
        Instant now = Instant.parse("2026-09-14T00:00:00Z");
        var home = new CloudflareUsageResponse.HomeUsage(true, "Workers Paid", now, now, now, now,
                "갱신 중", java.util.List.of(new CloudflareUsageResponse.HomeMetric("r2-a","R2 Class A", 11d, 100d, "OK")));
        given(cloudflareUsageService.getHomeUpdate()).willReturn(new CloudflareUsageResponse.HomeUpdate(home, true, true));

        mockMvc.perform(get("/api/admin/v1/cloudflare/usage").param("view","home").param("background","true"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.refreshing").value(true))
                .andExpect(jsonPath("$.stale").value(true))
                .andExpect(jsonPath("$.checkedAt").value(now.toString()))
                .andExpect(jsonPath("$.metrics[0].used").value(11))
                .andExpect(jsonPath("$.usage").doesNotExist())
                .andExpect(jsonPath("$.costSummary").doesNotExist());
        org.mockito.Mockito.verify(cloudflareUsageService, org.mockito.Mockito.never()).getHomeUsage();
        org.mockito.Mockito.verify(cloudflareUsageService, org.mockito.Mockito.never()).getUsage();
    }

    @Test
    void homeViewDoesNotLoadOrReturnTheAccountBill() throws Exception {
        Instant now = Instant.parse("2026-09-14T00:00:00Z");
        given(cloudflareUsageService.getHomeUsage()).willReturn(new CloudflareUsageResponse.HomeUsage(
                true, "Workers Paid", now, now, now, now, "OK",
                java.util.List.of(new CloudflareUsageResponse.HomeMetric("r2-a","R2 Class A", 11d, 100d, "OK"))));
        mockMvc.perform(get("/api/admin/v1/cloudflare/usage").param("view","home"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.metrics[0].used").value(11))
                .andExpect(jsonPath("$.refreshing").doesNotExist())
                .andExpect(jsonPath("$.stale").doesNotExist())
                .andExpect(jsonPath("$.costSummary").doesNotExist())
                .andExpect(jsonPath("$.resources").doesNotExist());
        org.mockito.Mockito.verify(cloudflareUsageService, org.mockito.Mockito.never()).getUsage();
    }

    @Test
    void returnsUsageMetricsWithoutExposingCredentials() throws Exception {
        Instant checkedAt = Instant.parse("2026-09-13T01:30:00Z");
        given(cloudflareUsageService.getUsage()).willReturn(new CloudflareUsageResponse(
                true, "UP", "Workers Paid", checkedAt, checkedAt,
                Instant.parse("2026-08-29T00:00:00Z"), Instant.parse("2026-09-28T00:00:00Z"),
                "https://dash.cloudflare.com/",
                UsageMetric.of(18_420, 10_000_000, "requests"),
                UsageMetric.of(620_000, 25_000_000_000L, "rows"),
                UsageMetric.of(800_000_000, 10_000_000_000L, "bytes"),
                "정상"
        ));

        mockMvc.perform(get("/api/admin/v1/cloudflare/usage"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.available").value(true))
                .andExpect(jsonPath("$.planLabel").value("Workers Paid"))
                .andExpect(jsonPath("$.lastSuccessfulAt").value("2026-09-13T01:30:00Z"))
                .andExpect(jsonPath("$.usagePeriodStart").value("2026-08-29T00:00:00Z"))
                .andExpect(jsonPath("$.workersRequests.used").value(18420))
                .andExpect(jsonPath("$.d1RowsRead.limit").value(25000000000L))
                .andExpect(jsonPath("$.r2StorageBytes.unit").value("bytes"));
    }
}
