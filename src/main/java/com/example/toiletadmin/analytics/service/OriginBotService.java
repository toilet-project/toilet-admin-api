package com.example.toiletadmin.analytics.service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.attribute.BasicFileAttributes;
import java.nio.file.attribute.FileTime;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Reads an allowlisted, read-only export. Never reads access logs or queries Cloudflare. */
@Service
public class OriginBotService {
    private static final Set<String> BOTS = Set.of("Googlebot", "Naver Yeti", "Bingbot", "Applebot", "Baiduspider", "Naver Ads-Naver",
            "Naver Blueno", "Claude-SearchBot", "ClaudeBot", "Claude-User", "GPTBot", "OAI-SearchBot",
            "ChatGPT-User", "Meta-ExternalAgent", "Facebook Preview", "AhrefsBot", "AhrefsSiteAudit", "Other bot");
    private static final Set<String> DECLARED_ONLY = Set.of("Baiduspider", "AhrefsBot", "AhrefsSiteAudit");
    private static final Set<String> PATHS = Set.of("home", "toilet_detail", "regions", "sitemap", "robots",
            "toilets_api", "analytics_api", "auth_api", "admin", "assets", "other");
    private static final Set<String> VERIFICATION = Set.of("verified", "declared", "unmatched");
    private static final int MAX_BYTES = 12_000_000;
    private static final int MAX_WINDOWS = 4;
    private final String directory;
    private final Clock clock;
    private final JsonMapper mapper = JsonMapper.builder().build();

    @Autowired
    public OriginBotService(@Value("${operations.origin-bots-directory:}") String directory) {
        this(directory, Clock.systemUTC());
    }
    OriginBotService(String directory, Clock clock) { this.directory = directory; this.clock = clock; }

    public record Row(String day, String hour, String bot, String verification, String path, int status,
                      long count, String first, String last) {}
    public record Report(String status, String message, String from, String to, String generatedAt,
                         String startedAt, boolean partial, List<Row> rows) {}

    public Report report(String range, String from, String to) {
        var query = AnalyticsExploreQuery.resolve(range, from, to, Map.of(), clock);
        if (directory.isBlank()) return empty("DISABLED", "미니 PC 봇 접근 수집기가 아직 연결되지 않았습니다. 0건을 뜻하지 않습니다.", query);
        try {
            Snapshot snapshot = currentSnapshot();
            Instant generated = snapshot.generated;
            Instant started = snapshot.started;
            Instant now = clock.instant();
            long age = Duration.between(generated, now).getSeconds();
            boolean partial = snapshot.incomplete || started.isAfter(query.start())
                    || query.from().isBefore(now.atZone(AnalyticsExploreQuery.SEOUL).toLocalDate().minusDays(34));
            boolean stale = age < -60 || age > 180;
            return new Report(stale ? "STALE" : "OK", stale ? "최근 수집이 지연됐습니다. 마지막 수집 기록을 표시합니다."
                    : "미니 PC Nginx에 도착한 요청만 집계합니다. 방문자 수·페이지뷰와 다른 지표입니다.",
                    query.from().toString(), query.to().toString(), generated.toString(), started.toString(), partial, snapshot.select(query.from(), query.to()));
        } catch (Exception ignored) {
            return empty("UNAVAILABLE", "봇 접근 기록을 읽지 못했습니다. 기록 없음이나 봇 0건으로 해석하지 마세요.", query);
        }
    }

    // The collector publishes by atomic rename. Check both sides of a load so a
    // rotation cannot publish the contents of one file under another file's key.
    private record Version(Object key, FileTime created, FileTime modified, long size) {
        static Version read(Path path) throws IOException {
            var attrs = Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
            if (!attrs.isRegularFile() || attrs.size() > MAX_BYTES || !Files.isReadable(path)) {
                throw new IOException("Unreadable origin bot export");
            }
            return new Version(attrs.fileKey(), attrs.creationTime(), attrs.lastModifiedTime(), attrs.size());
        }
    }
    private Version version;
    private Snapshot cached;

    synchronized Snapshot currentSnapshot() throws Exception {
        Path file = Path.of(directory).resolve("origin-bots.json");
        try {
            Version before = Version.read(file);
            if (before.equals(version)) return cached;
            for (int attempt = 0; attempt < 2; attempt++) {
                Snapshot parsed = validate(loadExport());
                Version after = Version.read(file);
                if (after.equals(before)) {
                    version = after;
                    cached = parsed;
                    return parsed;
                }
                before = after;
            }
            throw new IOException("Origin bot export changed during read");
        } catch (Exception error) {
            version = null;
            cached = null;
            throw error;
        }
    }

    private record Window(LocalDate from, LocalDate to) {}
    private record Day(LocalDate date, List<Row> rows) {}

    // Keep only immutable, allowlisted DTOs. Consecutive groups also preserve the
    // input order of older exports which were not sorted by day.
    static final class Snapshot {
        private final Instant generated;
        private final Instant started;
        private final boolean incomplete;
        private final List<Day> days;
        private final LinkedHashMap<Window, List<Row>> windows = new LinkedHashMap<>(8, .75f, true);

        private Snapshot(Instant generated, Instant started, boolean incomplete, List<Day> days) {
            this.generated = generated;
            this.started = started;
            this.incomplete = incomplete;
            this.days = List.copyOf(days);
        }

        private synchronized List<Row> select(LocalDate from, LocalDate to) {
            var key = new Window(from, to);
            var hit = windows.get(key);
            if (hit != null) return hit;
            var rows = new ArrayList<Row>();
            for (Day group : days) {
                if (!group.date().isBefore(from) && !group.date().isAfter(to)) rows.addAll(group.rows());
            }
            var result = List.copyOf(rows);
            if (windows.size() >= MAX_WINDOWS) windows.pollFirstEntry();
            windows.put(key, result);
            return result;
        }
    }

    // Rows are ordered by hour. Reuse a bucket only for the same two input
    // strings so an inconsistent KST date is still rejected on every row.
    private record Bucket(String rawDay, String rawHour, LocalDate day, Instant hour, Instant end,
                          String dayLabel, String hourLabel) {
        static Bucket parse(String rawDay, String rawHour) {
            var hour = Instant.parse(rawHour);
            var day = LocalDate.parse(rawDay);
            if (!day.equals(hour.atZone(AnalyticsExploreQuery.SEOUL).toLocalDate())) throw new IllegalArgumentException();
            return new Bucket(rawDay, rawHour, day, hour, hour.plusSeconds(3600), day.toString(), hour.toString());
        }
    }

    static Snapshot validate(JsonNode data) {
        if (data.path("schema").asInt() != 1 || !data.path("source").asText().equals("origin-nginx")
                || data.path("retentionDays").asInt() != 35 || !data.path("rows").isArray()
                || data.path("rows").size() > 50000) throw new IllegalArgumentException();
        Instant generated = Instant.parse(data.path("generatedAt").asText());
        Instant started = Instant.parse(data.path("startedAt").asText());
        boolean incomplete = data.path("truncated").asBoolean() || data.path("progress").path("backlog").asBoolean()
                || data.path("progress").path("malformed").asLong() > 0 || !data.path("coverageWarning").asText().isEmpty();
        var days = new ArrayList<Day>();
        var rows = new ArrayList<Row>();
        LocalDate currentDay = null;
        Instant latest = generated.plusSeconds(60);
        Bucket bucket = null;
        for (JsonNode row : data.path("rows")) {
            // Construct a DTO: unexpected fields, including IP/UA/URL, can never leak through.
            String bot = row.path("bot").asText(), verification = row.path("verification").asText(), path = row.path("path").asText();
            String rawDay = row.path("day").asText(), rawHour = row.path("hour").asText();
            if (bucket == null || !bucket.rawDay().equals(rawDay) || !bucket.rawHour().equals(rawHour)) {
                bucket = Bucket.parse(rawDay, rawHour);
            }
            LocalDate day = bucket.day();
            Instant first = Instant.parse(row.path("first").asText()), last = Instant.parse(row.path("last").asText());
            int status = row.path("status").asInt(); long count = row.path("count").asLong();
            if (!BOTS.contains(bot) || !VERIFICATION.contains(verification) || !PATHS.contains(path)
                    || status < 1 || status > 5 || count < 1 || count > 1_000_000_000L
                    || first.isAfter(last) || first.isBefore(bucket.hour()) || !last.isBefore(bucket.end())
                    || last.isAfter(latest)) throw new IllegalArgumentException();
            if (DECLARED_ONLY.contains(bot)) verification = "declared";
            if (!day.equals(currentDay)) {
                if (currentDay != null) days.add(new Day(currentDay, List.copyOf(rows)));
                rows.clear();
                currentDay = day;
            }
            rows.add(new Row(bucket.dayLabel(), bucket.hourLabel(), bot, verification, path, status, count, first.toString(), last.toString()));
        }
        if (currentDay != null) days.add(new Day(currentDay, List.copyOf(rows)));
        return new Snapshot(generated, started, incomplete, days);
    }

    protected JsonNode loadExport() throws Exception {
        Path file = Path.of(directory).resolve("origin-bots.json");
        try (var input = Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS)) {
            byte[] bytes = input.readNBytes(MAX_BYTES + 1);
            if (bytes.length > MAX_BYTES) throw new IllegalArgumentException();
            return mapper.readTree(bytes);
        }
    }
    private Report empty(String status, String message, AnalyticsExploreQuery q) {
        return new Report(status, message, q.from().toString(), q.to().toString(), null, null, true, List.of());
    }
}
