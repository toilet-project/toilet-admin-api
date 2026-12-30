package com.example.toiletadmin.translation;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TranslationReviewService {
    public record Summary(long review, long pending, long total) {}
    public record Language(String locale, String status, boolean hasName, boolean hasAddress, boolean manual) {}
    public record Item(long toiletId, String name, String roadAddress, String jibunAddress,
                       String state, String reasonCode, String reasonLabel, String observedLabel,
                       long attempts, List<Language> locales) {}
    public record Report(Summary summary, int page, int size, long total, long totalPages, List<Item> items) {}

    private static final List<String> LOCALES = List.of("en", "ja", "zh-cn", "zh-tw", "zh-hk");
    private static final Map<String, String> LANG = Map.of(
            "EN", "영어", "JA", "일본어", "CN", "중국어 간체", "TW", "대만 번체", "HK", "홍콩 번체");
    private static final Map<String, String> FIELD = Map.of("NAME", "이름", "ADDR", "주소", "OUTPUT", "결과");
    private static final Map<String, String> ISSUE = Map.of(
            "NUMBERS", "숫자 불일치", "UNSAFE", "허용되지 않은 문자", "EMPTY", "빈 값",
            "LENGTH", "길이 초과", "FIELD_COUNT", "항목 수 불일치", "SCRIPT", "언어 표기 확인",
            "LOCAL", "현지 표기 확인", "UNKNOWN", "검증 필요");
    private static final Map<String, String> REVIEW = Map.of(
            "REVIEW", "이전 검토 · 원인 미기록", "RETRY", "재시도 소진",
            "EN_ADDR_EMPTY", "공식 영문 주소 결과 없음", "EN_ADDR_AMBIGUOUS", "영문 주소 후보 중복",
            "EN_ADDR_MISMATCH", "주소 원문 불일치", "EN_ADDR_NUMBER", "영문 주소 번호 불일치",
            "EN_ADDR_DETAIL", "상세 주소 확인 필요", "EN_ADDR_UNKNOWN", "영문 주소 미확정",
            "KO_NAME_EMPTY", "한국어 이름 누락", "MANUAL_CONFLICT", "수동 검수값 확인 필요");
    private static final Map<String, String> PENDING = Map.of(
            "AUTO_ADDR_V2", "주소 자동 보완 대기", "LIMIT", "사용 한도 대기", "RETRY", "재시도 대기",
            "EN_ADDR_EMPTY", "영문 주소 결과 없음 · 7일 후 한 번 재확인");
    private static final String FROM = """
            FROM facility_translation_queue q JOIN toilet t ON t.toilet_id=q.toilet_id
            WHERE t.visibility_status='VISIBLE' AND q.state IN ('REVIEW','READY','WAITING')
            """;
    private static final String SEARCH = """
            AND (t.toilet_id=? OR t.name LIKE ? ESCAPE '!' OR t.road_address LIKE ? ESCAPE '!'
                 OR t.jibun_address LIKE ? ESCAPE '!')
            """;

    private final JdbcTemplate jdbc;

    public TranslationReviewService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true, timeout = 5)
    public Report report(String queue, String q, int page, int size) {
        if (queue == null || !Set.of("ALL", "REVIEW", "PENDING").contains(queue)
                || q == null || q.length() > 100 || q.chars().anyMatch(Character::isISOControl)
                || page < 0 || page > 100_000 || size < 1 || size > 50) {
            throw new IllegalArgumentException();
        }
        String source = FROM;
        var params = new ArrayList<Object>();
        String search = q.strip();
        if (!search.isEmpty()) {
            source += SEARCH;
            String literal = "%" + search.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
            long id = facilityId(search);
            params.addAll(List.of(id, literal, literal, literal));
        }
        Summary counts = jdbc.queryForObject("""
                SELECT COUNT(*), COUNT(CASE WHEN q.state='REVIEW' THEN 1 END)
                """ + source, (r, n) -> new Summary(r.getLong(2), r.getLong(1) - r.getLong(2), r.getLong(1)),
                params.toArray());
        long total = switch (queue) {
            case "REVIEW" -> counts.review();
            case "PENDING" -> counts.pending();
            default -> counts.total();
        };
        source += switch (queue) {
            case "REVIEW" -> " AND q.state='REVIEW' ";
            case "PENDING" -> " AND q.state IN ('READY','WAITING') ";
            default -> "";
        };
        long offset = (long) page * size;
        if (offset >= total) return new Report(counts, page, size, total, (total + size - 1) / size, List.of());

        // Page by facility before joining the five languages. Do not load translated text.
        String sql = """
                SELECT p.*, tr.locale, tr.manual_override, tr.address_translation_status,
                       tr.source_hash=ko.source_hash AS matches_source,
                       ko.name AS ko_name, ko.road_address AS ko_road, ko.jibun_address AS ko_jibun,
                       NULLIF(TRIM(tr.name),'') IS NOT NULL AS has_name,
                       (NULLIF(TRIM(tr.road_address),'') IS NOT NULL OR
                        NULLIF(TRIM(tr.jibun_address),'') IS NOT NULL) AS has_address
                FROM (
                  SELECT t.toilet_id,t.name,t.road_address,t.jibun_address,q.state,q.last_error,q.attempts
                """ + source + """
                  ORDER BY CASE WHEN q.state='REVIEW' THEN 0 ELSE 1 END, t.toilet_id
                  LIMIT ? OFFSET ?
                ) p
                LEFT JOIN toilet_translation ko ON ko.toilet_id=p.toilet_id AND ko.locale='ko'
                LEFT JOIN toilet_translation tr ON tr.toilet_id=p.toilet_id
                     AND tr.locale IN ('en','ja','zh-cn','zh-tw','zh-hk')
                ORDER BY CASE WHEN p.state='REVIEW' THEN 0 ELSE 1 END, p.toilet_id
                """;
        params.add(size);
        params.add(offset);
        Map<Long, Facility> rows = new LinkedHashMap<>();
        jdbc.query(sql, (RowCallbackHandler) r -> {
            long id = r.getLong("toilet_id");
            Facility row = rows.get(id);
            if (row == null) {
                row = new Facility(id, r.getString("name"), r.getString("road_address"), r.getString("jibun_address"),
                        r.getString("state"), r.getString("last_error"), r.getLong("attempts"), new HashMap<>());
                rows.put(id, row);
            }
            row.add(r);
        }, params.toArray());
        return new Report(counts, page, size, total, (total + size - 1) / size,
                rows.values().stream().map(Facility::item).toList());
    }

    private static long facilityId(String search) {
        if (!search.matches("[1-9][0-9]{0,18}")) return -1;
        try {
            return Long.parseLong(search);
        } catch (NumberFormatException outsideSignedLong) {
            return -1;
        }
    }

    private record Facility(long id, String name, String road, String jibun, String state, String error,
                            long attempts, Map<String, Language> languages) {
        void add(ResultSet r) throws SQLException {
            String locale = r.getString("locale");
            if (locale == null) return;
            boolean current = r.getBoolean("matches_source") && Objects.equals(name, r.getString("ko_name"))
                    && Objects.equals(road, r.getString("ko_road")) && Objects.equals(jibun, r.getString("ko_jibun"));
            boolean hasName = r.getBoolean("has_name");
            boolean hasAddress = r.getBoolean("has_address");
            String status = !current ? "STALE" : !hasName ? "INCOMPLETE" : !hasAddress ? "NAME_ONLY"
                    : "TRANSLATED".equals(r.getString("address_translation_status")) ? "COMPLETE" : "INCOMPLETE";
            languages.put(locale, new Language(locale, status, hasName, hasAddress, r.getBoolean("manual_override")));
        }

        Item item() {
            List<Language> list = LOCALES.stream().map(locale -> languages.getOrDefault(locale,
                    new Language(locale, "MISSING", false, false, false))).toList();
            Reason reason = reason(state, error);
            return new Item(id, name, road, jibun, state, reason.code, reason.label, observed(list), attempts, list);
        }
    }

    private static String observed(List<Language> list) {
        List<String> labels = new ArrayList<>();
        if ("NAME_ONLY".equals(list.getFirst().status())) labels.add("영문 주소 미확정");
        for (String status : List.of("MISSING", "NAME_ONLY", "STALE", "INCOMPLETE")) {
            long count = list.stream().filter(it -> status.equals(it.status())).count();
            if (count == 0) continue;
            labels.add(switch (status) {
                case "MISSING" -> "언어 누락 " + count + "개";
                case "NAME_ONLY" -> "이름만 등록 " + count + "개";
                case "STALE" -> "이전 원문 " + count + "개";
                default -> "미완료 " + count + "개";
            });
        }
        return labels.isEmpty() ? "5개 언어 이름·주소 등록" : String.join(" · ", labels);
    }

    private record Reason(String code, String label) {}

    // Never return free-form error text, internal tokens or unexpected codes.
    private static Reason reason(String state, String error) {
        if (!"REVIEW".equals(state)) {
            if (error != null && PENDING.containsKey(error)) return new Reason(error, PENDING.get(error));
            return "READY".equals(state) ? new Reason("READY", "처리 대기") : new Reason("WAITING", "처리 대기");
        }
        if ("REVIEW_UNKNOWN".equals(error)) return new Reason("REVIEW_UNKNOWN", "검토 사유 미확인");
        if (error != null && REVIEW.containsKey(error)) return new Reason(error, REVIEW.get(error));
        if (error != null) {
            String[] parts = error.split("_", 3);
            if (parts.length == 3 && LANG.containsKey(parts[0]) && FIELD.containsKey(parts[1])
                    && ISSUE.containsKey(parts[2])) {
                return new Reason(error, LANG.get(parts[0]) + " " + FIELD.get(parts[1]) + " " + ISSUE.get(parts[2]));
            }
        }
        return new Reason("UNKNOWN", "검토 사유 미확인");
    }
}
