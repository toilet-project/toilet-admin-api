package com.example.toiletadmin.cloudflare.controller;

import com.example.toiletadmin.cloudflare.dto.CloudflareUsageResponse;
import com.example.toiletadmin.cloudflare.service.CloudflareUsageService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/v1/cloudflare")
public class CloudflareUsageController {

    private final CloudflareUsageService cloudflareUsageService;

    @GetMapping(value = "/usage", params = {"view=home", "background=true"})
    public ResponseEntity<CloudflareUsageResponse.HomeUpdate> homeUpdate() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(cloudflareUsageService.getHomeUpdate());
    }

    @GetMapping(value = "/usage", params = "view=home")
    public ResponseEntity<CloudflareUsageResponse.HomeUsage> homeUsage() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(cloudflareUsageService.getHomeUsage());
    }

    @GetMapping("/usage")
    public ResponseEntity<CloudflareUsageResponse> usage() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(cloudflareUsageService.getUsage());
    }
}
