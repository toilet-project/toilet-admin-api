package com.example.toiletadmin.translation;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class TranslationReviewTest {
    private static final String PATH = "/api/admin/v1/translation-review";
    private JdbcTemplate jdbc;
    private TranslationReviewService service;
    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:translation_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("""
                CREATE TABLE toilet(toilet_id BIGINT PRIMARY KEY, name VARCHAR(200), road_address VARCHAR(255),
                                    jibun_address VARCHAR(255), visibility_status VARCHAR(20));
                CREATE TABLE facility_translation_queue(toilet_id BIGINT PRIMARY KEY, state VARCHAR(16),
                               last_error VARCHAR(32), attempts INT, token VARCHAR(64) DEFAULT 'secret-job-token');
                CREATE TABLE toilet_translation(toilet_id BIGINT, locale VARCHAR(12), source_hash VARCHAR(64),
                               name VARCHAR(200), road_address VARCHAR(255), jibun_address VARCHAR(255),
                               address_translation_status VARCHAR(24), manual_override BOOLEAN,
                               PRIMARY KEY(toilet_id,locale));
                INSERT INTO toilet VALUES
                    (11,'하천%_공원','서울길 1',NULL,'VISIBLE'),
                    (12,'다른 공원',NULL,'부산동 3','VISIBLE'),
                    (13,'secret-facility',NULL,NULL,'HIDDEN'),
                    (14,'체육관',NULL,NULL,'VISIBLE'),
                    (15,'학교',NULL,NULL,'VISIBLE'),
                    (16,'도서관',NULL,NULL,'VISIBLE'),
                    (17,'완료 시설',NULL,NULL,'VISIBLE');
                INSERT INTO facility_translation_queue(toilet_id,state,last_error,attempts) VALUES
                    (11,'REVIEW','REVIEW',1),(12,'WAITING','AUTO_ADDR_V2',0),(13,'REVIEW','REVIEW',0),
                    (14,'REVIEW','JA_OUTPUT_FIELD_COUNT',2),(15,'READY','RETRY',1),(16,'REVIEW','private-error',1);
                INSERT INTO toilet_translation VALUES
                    (11,'ko','private-hash','하천%_공원','서울길 1',NULL,'SOURCE',FALSE),
                    (11,'en','private-hash','private-name',NULL,NULL,'NO_RESULT',FALSE),
                    (11,'zh-cn','old','old name','old address',NULL,'TRANSLATED',TRUE),
                    (11,'zh-tw','private-hash','value','translated address',NULL,'TRANSLATED',FALSE),
                    (11,'zh-hk','private-hash',' ',NULL,NULL,'NO_RESULT',FALSE);
                """);
        service = new TranslationReviewService(jdbc);
        mvc = MockMvcBuilders.standaloneSetup(new TranslationReviewController(service)).build();
    }

    @Test
    void visibleOnlyAndPageByFacilityBeforeLanguageJoin() {
        var report = service.report("ALL", "", 0, 1);
        assertEquals(new TranslationReviewService.Summary(3, 2, 5), report.summary());
        assertEquals(5, report.totalPages());
        var item = report.items().getFirst();
        assertEquals(11L, item.toiletId());
        assertEquals("REVIEW", item.reasonCode());
        assertTrue(item.reasonLabel().contains("미기록"));
        assertTrue(item.observedLabel().contains("영문 주소 미확정"));
        assertEquals(List.of("NAME_ONLY", "MISSING", "STALE", "COMPLETE", "INCOMPLETE"),
                item.locales().stream().map(TranslationReviewService.Language::status).toList());
        assertTrue(item.locales().get(2).manual());
        var next = service.report("REVIEW", "", 1, 1);
        assertEquals(14L, next.items().getFirst().toiletId());
        assertEquals("일본어 결과 항목 수 불일치", next.items().getFirst().reasonLabel());
        assertEquals(3, next.total());
        assertTrue(service.report("ALL", "secret", 0, 20).items().isEmpty());
        assertEquals(0, service.report("ALL", "완료 시설", 0, 20).total());
        assertEquals(0, service.report("PENDING", "", 2, 2).items().size());
    }

    @Test
    void separatesObservedStatusFromReasonAndPreservesLiteralSearch() {
        var pending = service.report("PENDING", "공원", 0, 20);
        assertEquals(new TranslationReviewService.Summary(1, 1, 2), pending.summary());
        assertEquals(1, pending.total());
        assertEquals("AUTO_ADDR_V2", pending.items().getFirst().reasonCode());
        for (String term : List.of("하천", "%", "_", "%_", "서울길", "11")) {
            assertEquals(11, service.report("ALL", term, 0, 5).items().getFirst().toiletId());
            assertEquals(1, service.report("ALL", term, 0, 5).total());
        }
        assertEquals(12, service.report("PENDING", "부산동", 0, 5).items().getFirst().toiletId());
        assertEquals(0, service.report("ALL", "' OR 1=1 --", 0, 20).total());
        assertEquals("재시도 대기", service.report("PENDING", "15", 0, 20).items().getFirst().reasonLabel());
        jdbc.update("UPDATE facility_translation_queue SET state='REVIEW' WHERE toilet_id=15");
        assertEquals("재시도 소진", service.report("REVIEW", "15", 0, 20).items().getFirst().reasonLabel());
        jdbc.update("UPDATE toilet SET name='이름 변경' WHERE toilet_id=11");
        assertEquals("STALE", service.report("ALL", "11", 0, 1).items().getFirst().locales().getFirst().status());
    }

    @Test
    void officialAddressRecheckIsDifferentFromFinalReview() {
        jdbc.update("UPDATE facility_translation_queue SET last_error='EN_ADDR_EMPTY' WHERE toilet_id=12");
        var waiting = service.report("PENDING", "12", 0, 1).items().getFirst();
        assertEquals("EN_ADDR_EMPTY", waiting.reasonCode());
        assertEquals("영문 주소 결과 없음 · 7일 후 한 번 재확인", waiting.reasonLabel());
        jdbc.update("UPDATE facility_translation_queue SET state='REVIEW' WHERE toilet_id=12");
        assertEquals("공식 영문 주소 결과 없음", service.report("REVIEW", "12", 0, 1).items().getFirst().reasonLabel());
        jdbc.update("UPDATE facility_translation_queue SET last_error='REVIEW_UNKNOWN' WHERE toilet_id=12");
        var review = service.report("REVIEW", "12", 0, 1).items().getFirst();
        assertEquals("REVIEW_UNKNOWN", review.reasonCode());
        assertEquals("검토 사유 미확인", review.reasonLabel());
    }

    @Test
    void knownCodesOnlyAndNoSecretsOrWrites() throws Exception {
        var response = mvc.perform(get(PATH)).andReturn().getResponse();
        assertEquals(200, response.getStatus());
        assertEquals("no-store", response.getHeader("Cache-Control"));
        String body = response.getContentAsString();
        assertFalse(body.contains("private-"));
        assertFalse(body.contains("secret-"));
        assertTrue(body.contains("UNKNOWN"));
        assertEquals(405, mvc.perform(post(PATH)).andReturn().getResponse().getStatus());
        assertEquals(6, jdbc.queryForObject("SELECT COUNT(*) FROM facility_translation_queue", Integer.class));
        for (String code : List.of("EN_ADDR_NUMBER", "EN_ADDR_MISMATCH", "EN_ADDR_DETAIL",
                "MANUAL_CONFLICT", "KO_NAME_EMPTY", "CN_NAME_SCRIPT", "TW_ADDR_NUMBERS", "HK_OUTPUT_LOCAL")) {
            jdbc.update("UPDATE facility_translation_queue SET last_error=? WHERE toilet_id=11", code);
            assertEquals(code, service.report("REVIEW", "11", 0, 1).items().getFirst().reasonCode());
        }
    }

    @Test
    void boundedQueryAndNoFakeZeroOnMissingAccess() throws Exception {
        for (String[] pair : List.of(new String[]{"queue", "OTHER"}, new String[]{"q", "a".repeat(101)},
                new String[]{"size", "0"}, new String[]{"size", "51"}, new String[]{"page", "-1"},
                new String[]{"page", "x"}, new String[]{"page", "100001"})) {
            assertEquals(400, mvc.perform(get(PATH).param(pair[0], pair[1])).andReturn().getResponse().getStatus());
        }
        jdbc.execute("DROP TABLE facility_translation_queue");
        var response = mvc.perform(get(PATH)).andReturn().getResponse();
        assertEquals(503, response.getStatus());
        assertEquals("no-store", response.getHeader("Cache-Control"));
        assertTrue(response.getContentAsString().isEmpty());
    }
}
