package com.example.toiletadmin.analytics.service;

import static org.assertj.core.api.Assertions.*;
import com.example.toiletadmin.analytics.dto.AnalyticsExploreResponse.*;
import java.time.*;
import java.util.*;
import java.sql.Timestamp;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;

class AnalyticsExploreRepositoryTest {
    private JdbcTemplate jdbc;
    private AnalyticsExploreRepository repository;
    private static final Clock CLOCK=Clock.fixed(Instant.parse("2026-09-24T03:30:00Z"),ZoneOffset.UTC);
    @BeforeEach void setup(){
        var ds=new JdbcDataSource();ds.setURL("jdbc:h2:mem:"+UUID.randomUUID()+";MODE=MySQL;DB_CLOSE_DELAY=-1");jdbc=new JdbcTemplate(ds);
        jdbc.execute("""
            CREATE TABLE service_analytics_event(event_id BIGINT AUTO_INCREMENT PRIMARY KEY,
             occurred_at TIMESTAMP,occurred_date DATE,event_name VARCHAR(40),page_key VARCHAR(120),
             channel_key VARCHAR(40),source_key VARCHAR(80),device_type VARCHAR(20),os_family VARCHAR(30),
             browser_family VARCHAR(30),country_code VARCHAR(2),city_name VARCHAR(80),visitor_hash BINARY(32),
             session_hash BINARY(32),engagement_seconds INTEGER,result_count_bucket VARCHAR(16),event_detail VARCHAR(40),
             success_status BOOLEAN,key_event BOOLEAN)
            """);repository=new AnalyticsExploreRepository(jdbc);
    }
    private void event(String at,String name,int visitor,int session,String source,String page,String detail,Boolean success,int engagement){
        var instant=Instant.parse(at);byte[] v=new byte[32],s=new byte[32];v[0]=(byte)visitor;s[0]=(byte)session;
        jdbc.update("INSERT INTO service_analytics_event(occurred_at,occurred_date,event_name,page_key,channel_key,source_key,device_type,os_family,browser_family,country_code,city_name,visitor_hash,session_hash,engagement_seconds,result_count_bucket,event_detail,success_status,key_event) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                Timestamp.from(instant),java.sql.Date.valueOf(instant.atZone(ZoneId.of("Asia/Seoul")).toLocalDate()),name,page,"none".equals(source)?"Direct":"Organic Search",source,"mobile","iOS","Safari","KR","Seoul",v,s,engagement,"0",detail,success,false);
    }
    private AnalyticsExploreQuery query(String range,Map<String,String> filters){return AnalyticsExploreQuery.resolve(range,null,null,filters,CLOCK);}
    @Test void unattributedCohortsKeepLegacyUnknownAndExcludeKnownSourcesAndBots(){
        for(int i=1;i<=3;i++) {
            event("2026-09-24T01:00:00Z","session_start",i,i,i==3?"naver":"none","/regions","",null,0);
            event("2026-09-24T01:01:00Z","page_view",i,i,i==3?"naver":"none","/regions","",null,0);
            event("2026-09-24T01:02:00Z","toilet_detail_open",i,i,i==3?"naver":"none","/regions","",null,0);
            event("2026-09-24T01:03:00Z","toilet_search",i,i,i==3?"naver":"none","/regions","",true,10);
        }
        // Duplicate starts must not double-count visits or activity.
        event("2026-09-24T01:04:00Z","session_start",1,1,"none","/regions","",null,0);
        var legacy=repository.entryClues(query("today",Map.of()));
        assertThat(legacy.evidenceAvailable()).isFalse();
        assertThat(legacy.rows()).hasSize(1);
        assertThat(legacy.review().totalSessions()).isEqualTo(3);
        var row=legacy.rows().getFirst();
        assertThat(row.entry()).isEqualTo("UNRECORDED");assertThat(row.navigation()).isEqualTo("UNKNOWN");
        assertThat(row.sessions()).isEqualTo(2);assertThat(row.views()).isEqualTo(2);
        assertThat(row.withDetail()).isEqualTo(2);assertThat(row.withSearch()).isEqualTo(2);
        assertThat(row.engagementSeconds()).isEqualTo(20);
        assertThat(repository.entryClues(query("today",Map.of("source","naver"))).review().totalSessions()).isOne();
        assertThat(repository.entryClues(query("today",Map.of("source","naver"))).rows()).isEmpty();
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN traffic_class VARCHAR(16) DEFAULT 'UNFLAGGED'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN acquisition_evidence VARCHAR(24) DEFAULT 'UNRECORDED'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN entry_navigation VARCHAR(16) DEFAULT 'UNKNOWN'");
        jdbc.update("UPDATE service_analytics_event SET traffic_class='BOT' WHERE event_id BETWEEN 5 AND 8");
        jdbc.update("UPDATE service_analytics_event SET acquisition_evidence='NO_REFERRER',entry_navigation='RELOAD' WHERE event_id<=4 OR event_id=13");
        assertThat(repository.entryEvidenceAvailable()).isTrue();
        var q=query("today",Map.of("unattributed","true","entry","NO_REFERRER","navigation","RELOAD","browser","Safari","os","iOS","landing","/regions")).withEntryEvidence(true).withBotClassification(true);
        assertThat(q.previous().entryEvidenceAvailable()).isTrue();
        assertThat(q.includingBots().entryEvidenceAvailable()).isTrue();
        var filtered=repository.entryClues(q).rows().getFirst();
        assertThat(filtered.sessions()).isOne();assertThat(filtered.views()).isOne();
        assertThat(repository.daily(q).getFirst().metrics().sessions()).isEqualTo(filtered.sessions());
        var bots=query("today",Map.of()).withEntryEvidence(true).withBotClassification(true);
        assertThat(repository.entryClues(bots).review().totalSessions()).isEqualTo(2);
        assertThat(repository.entryClues(bots.includingBots()).review().totalSessions()).isEqualTo(3);
        assertThat(repository.entryClues(query("today",Map.of("browser","' OR 1=1 --")))).extracting(EntryClues::rows).asList().isEmpty();
    }
    @Test void sessionReviewUsesEachSessionBeforeGroupingAndPreservesSignalsAndCoverage(){
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN traffic_class VARCHAR(16) DEFAULT 'UNFLAGGED'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context VARCHAR(24) DEFAULT 'BROWSER'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context_evidence VARCHAR(16) DEFAULT 'REQUEST_UA'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN acquisition_evidence VARCHAR(24) DEFAULT 'NO_REFERRER'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN entry_navigation VARCHAR(16) DEFAULT 'NAVIGATE'");
        for(int i=1;i<=13;i++) {
            if(i==12) continue; // An orphan page_view is reported, never invented as a started session.
            event("2026-09-24T01:00:00Z","session_start",i,i,"none","/regions","",null,0);
            if(i!=4 && i!=10) event("2026-09-24T01:00:01Z","page_view",i,i,"none","/regions","",null,0);
        }
        event("2026-09-24T01:00:02Z","engagement",2,2,"none","/regions","",null,8);
        event("2026-09-24T01:00:02Z","toilet_search",3,3,"none","/regions","",true,0);
        event("2026-09-24T01:00:02Z","toilet_search",4,4,"none","/regions","",true,0); // No page view does not mean no actions.
        for(int i:List.of(5,11))event("2026-09-24T01:00:02Z","page_view",i,i,"none","/regions","",null,0);
        event("2026-09-24T01:00:03Z","session_start",1,1,"none","/regions","",null,0);
        event("2026-09-24T01:00:04Z","page_view",12,12,"none","/regions","",null,0);
        jdbc.update("UPDATE service_analytics_event SET client_context='KAKAOTALK' WHERE session_hash=?",hash(6));
        jdbc.update("UPDATE service_analytics_event SET entry_navigation='RELOAD' WHERE session_hash=?",hash(7));
        jdbc.update("UPDATE service_analytics_event SET traffic_class='BOT' WHERE session_hash=?",hash(8));
        jdbc.update("UPDATE service_analytics_event SET traffic_class='LEGACY' WHERE session_hash=?",hash(9));
        jdbc.update("UPDATE service_analytics_event SET traffic_class='BOT' WHERE session_hash=? AND event_name='page_view'",hash(13));
        var q=query("today",Map.of()).withBotClassification(true).withClientContext(true).withEntryEvidence(true).includingBots();
        var result=repository.entryClues(q);
        assertThat(result.review().totalSessions()).isEqualTo(12);
        assertThat(result.review().displayedSessions()).isEqualTo(12);
        assertThat(result.review().eventsWithoutStart()).isOne();
        Map<String,Long> counts=new HashMap<>();result.review().categories().forEach(r->counts.put(r.key(),r.sessions()));
        assertThat(counts).containsEntry("PASSIVE_SINGLE_VIEW",1L).containsEntry("TIMED_SINGLE_VIEW",1L)
                .containsEntry("OBSERVED_ACTIVITY",1L).containsEntry("APP_CONTEXT",1L).containsEntry("REENTRY",1L)
                .containsEntry("BOT_SIGNAL",1L).containsEntry("LEGACY_OR_MIXED",2L)
                .containsEntry("NO_PAGE_VIEW",2L).containsEntry("OTHER_UNFLAGGED",2L);
        assertThat(counts.values().stream().mapToLong(Long::longValue).sum()).isEqualTo(12);
        assertThat(result.review().rows()).anySatisfy(r->{assertThat(r.review()).isEqualTo("LEGACY_OR_MIXED");assertThat(r.traffic()).isEqualTo("MIXED");});
        assertThat(result.review().rows()).anySatisfy(r->{assertThat(r.review()).isEqualTo("NO_PAGE_VIEW");assertThat(r.withSearch()).isOne();});
        assertThat(repository.entryClues(query("today",Map.of()).withBotClassification(true).withClientContext(true).withEntryEvidence(true)).review().totalSessions()).isEqualTo(11);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM service_analytics_event WHERE traffic_class='BOT'",Long.class)).isEqualTo(3);
    }
    private static byte[] hash(int id){byte[] hash=new byte[32];hash[0]=(byte)id;return hash;}
    @Test void sessionReviewTotalsCoverRowsBeyondCapAndZeroStartPeriods(){
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN traffic_class VARCHAR(16) DEFAULT 'UNFLAGGED'");
        var q=query("today",Map.of()).withBotClassification(true);
        event("2026-09-24T01:00:00Z","page_view",120,120,"naver","/","",null,0);
        var empty=repository.entryClues(q);
        assertThat(empty.rows()).isEmpty();assertThat(empty.review().totalSessions()).isZero();
        assertThat(empty.review().eventsWithoutStart()).isOne();
        for(int i=1;i<=101;i++) {
            event("2026-09-24T01:00:00Z","session_start",i,i,"naver","/","",null,0);
            event("2026-09-24T01:00:01Z","page_view",i,i,"naver","/","",null,0);
            jdbc.update("UPDATE service_analytics_event SET os_family=? WHERE session_hash=?","OS-"+i,hash(i));
        }
        var result=repository.entryClues(q);
        assertThat(result.rows()).isEmpty();assertThat(result.truncated()).isFalse();
        assertThat(result.review().rows()).hasSize(100);assertThat(result.review().truncated()).isTrue();
        assertThat(result.review().totalSessions()).isEqualTo(101);
        assertThat(result.review().displayedSessions()).isEqualTo(100);
        assertThat(result.review().categories().stream().mapToLong(ReviewCount::sessions).sum()).isEqualTo(101);
        assertThat(repository.daily(q).getFirst().metrics().sessions()).isEqualTo(result.review().totalSessions());
        event("2026-09-24T01:00:00Z","session_start",111,111,"none","/","",null,0);
        event("2026-09-24T01:00:01Z","page_view",111,111,"none","/","",null,0);
        var independent=repository.entryClues(q);
        assertThat(independent.rows()).hasSize(1);assertThat(independent.truncated()).isFalse();
        assertThat(independent.review().rows()).hasSize(100);assertThat(independent.review().truncated()).isTrue();
        for(int i=121;i<=220;i++) {
            event("2026-09-24T01:00:00Z","session_start",i,i,"none","/","",null,0);
            event("2026-09-24T01:00:01Z","page_view",i,i,"none","/","",null,0);
            jdbc.update("UPDATE service_analytics_event SET os_family=? WHERE session_hash=?","Direct-"+i,hash(i));
        }
        var both=repository.entryClues(q);
        assertThat(both.rows()).hasSize(100);assertThat(both.truncated()).isTrue();
        assertThat(both.review().rows()).hasSize(100);assertThat(both.review().truncated()).isTrue();
        assertThat(both.review().totalSessions()).isEqualTo(202);
    }
    @Test void legacyCluesKeepUnknownOnlyAndOriginalGroupingWhileReviewIsAdditive(){
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN traffic_class VARCHAR(16) DEFAULT 'UNFLAGGED'");
        var q=query("today",Map.of()).withBotClassification(true);
        for(int i=1;i<=4;i++) {
            event("2026-09-24T01:00:00Z","session_start",i,i,i==4?"naver":"none","/","",null,0);
            event("2026-09-24T01:00:01Z","page_view",i,i,i==4?"naver":"none","/","",null,0);
        }
        event("2026-09-24T01:00:02Z","engagement",2,2,"none","/","",null,8);
        event("2026-09-24T01:00:02Z","toilet_search",3,3,"none","/","",true,0);
        var result=repository.entryClues(q);
        assertThat(result.rows()).hasSize(1);assertThat(result.rows().getFirst().sessions()).isEqualTo(3);
        assertThat(result.rows().getFirst().views()).isEqualTo(3);assertThat(result.rows().getFirst().withSearch()).isOne();
        assertThat(result.review().totalSessions()).isEqualTo(4);assertThat(result.review().rows()).hasSize(4);
        assertThat(result.review().rows()).anyMatch(row->row.source().equals("naver"));
    }
    @Test void clientContextIsIndependentOfReferrerAndWorksBeforeAndAfterMigration(){
        event("2026-09-24T01:00:00Z","session_start",1,1,"none","/","",null,0);
        event("2026-09-24T01:01:00Z","toilet_detail_open",1,1,"none","/","",null,0);
        event("2026-09-24T01:02:00Z","session_start",2,2,"naver","/","",null,0);
        assertThat(repository.clientContextAvailable()).isFalse();
        assertThat(repository.dimension("client",query("today",Map.of()))).extracting(Row::key).containsExactly("UNKNOWN");
        assertThat(repository.dimension("evidence",query("today",Map.of()))).extracting(Row::key).containsExactly("UNCLASSIFIED");
        assertThat(repository.daily(query("today",Map.of("client","KAKAOTALK")))).isEmpty();
        assertThat(repository.dimension("source",query("today",Map.of()))).extracting(Row::key).containsExactlyInAnyOrder("none","naver");
        assertThat(repository.dimension("channel",query("today",Map.of()))).extracting(Row::key).containsExactlyInAnyOrder("Direct","Organic Search");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context VARCHAR(24) DEFAULT 'UNKNOWN'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context_evidence VARCHAR(16) DEFAULT 'UNCLASSIFIED'");
        assertThat(repository.clientContextAvailable()).isTrue();
        jdbc.update("UPDATE service_analytics_event SET client_context='KAKAOTALK',client_context_evidence='LOG_UA' WHERE event_id<=2");
        var q=query("today",Map.of("client","KAKAOTALK")).withClientContext(true);
        assertThat(q.previous().clientContextAvailable()).isTrue();
        assertThat(q.includingBots().clientContextAvailable()).isTrue();
        assertThat(repository.dimension("source",q)).extracting(Row::key).containsExactly("unattributed:KAKAOTALK");
        assertThat(repository.dimension("client",q).getFirst().metrics().sessions()).isEqualTo(1);
        assertThat(repository.dimension("client",q).getFirst().metrics().events()).isEqualTo(2);
        assertThat(repository.dimension("evidence",q)).extracting(Row::key).containsExactly("LOG_UA");
        assertThat(repository.daily(query("today",Map.of("client","' OR 1=1 --")).withClientContext(true))).isEmpty();
        assertThat(repository.daily(query("today",Map.of("evidence","LOG_UA")).withClientContext(true)).getFirst().metrics().events()).isEqualTo(2);
    }
    @Test void acquisitionSplitsOnlySupportedAppEvidenceWithNoKnownSourceOrCampaign(){
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context VARCHAR(24) DEFAULT 'UNKNOWN'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context_evidence VARCHAR(16) DEFAULT 'UNCLASSIFIED'");
        for(int i=1;i<=9;i++)event("2026-09-24T01:00:00Z","session_start",i,i,i==3?"naver":"none","/","",null,0);
        jdbc.update("UPDATE service_analytics_event SET client_context='KAKAOTALK',client_context_evidence='LOG_UA' WHERE event_id IN (1,3,4,5)");
        jdbc.update("UPDATE service_analytics_event SET client_context='LINE',client_context_evidence='REQUEST_UA' WHERE event_id=2");
        jdbc.update("UPDATE service_analytics_event SET client_context_evidence='UNCLASSIFIED' WHERE event_id=4");
        jdbc.update("UPDATE service_analytics_event SET channel_key='Campaign' WHERE event_id=5");
        jdbc.update("UPDATE service_analytics_event SET client_context='BROWSER',client_context_evidence='REQUEST_UA' WHERE event_id=6");
        jdbc.update("UPDATE service_analytics_event SET client_context='FAKE_APP',client_context_evidence='REQUEST_UA' WHERE event_id=7");
        jdbc.update("UPDATE service_analytics_event SET client_context='IOS_WEBVIEW',client_context_evidence='REQUEST_UA' WHERE event_id=8");
        var q=query("today",Map.of()).withClientContext(true);
        var sources=repository.dimension("source",q);
        var channels=repository.dimension("channel",q);
        assertThat(sources).extracting(Row::key).containsExactlyInAnyOrder("none","naver","unattributed:KAKAOTALK","unattributed:LINE","unattributed:IOS_WEBVIEW");
        assertThat(channels).extracting(Row::key).containsExactlyInAnyOrder("Direct","Organic Search","Campaign","unattributed:KAKAOTALK","unattributed:LINE","unattributed:IOS_WEBVIEW");
        assertThat(sources.stream().mapToLong(r->r.metrics().sessions()).sum()).isEqualTo(9);
        assertThat(channels.stream().mapToLong(r->r.metrics().sessions()).sum()).isEqualTo(9);
        assertThat(repository.dailySummary(q).unattributed()).isEqualTo(8); // App context never turns into a confirmed referrer.
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM service_analytics_event WHERE source_key='none'",Long.class)).isEqualTo(8);
        assertThat(repository.daily(query("today",Map.of("source","none")).withClientContext(true)).getFirst().metrics().sessions()).isEqualTo(5);
        assertThat(repository.daily(query("today",Map.of("source","unattributed:FAKE_APP")).withClientContext(true))).isEmpty();
    }
    @Test void appAcquisitionFiltersMatchRowsAcrossComparisonBotExclusionAndBehavior(){
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context VARCHAR(24) DEFAULT 'KAKAOTALK'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN client_context_evidence VARCHAR(16) DEFAULT 'LOG_UA'");
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN traffic_class VARCHAR(16) DEFAULT 'UNFLAGGED'");
        event("2026-09-23T01:00:00Z","session_start",1,1,"none","/","",null,0);
        event("2026-09-24T01:00:00Z","session_start",2,2,"none","/","",null,0);
        event("2026-09-24T01:01:00Z","page_view",2,2,"none","/toilet/:id","",null,0);
        event("2026-09-24T01:02:00Z","report_start",2,2,"none","/","",null,0);
        event("2026-09-24T01:03:00Z","report_submit",2,2,"none","/","",true,0);
        event("2026-09-24T01:04:00Z","session_start",3,3,"none","/","",null,0);
        event("2026-09-24T01:05:00Z","session_start",4,4,"naver","/","",null,0);
        jdbc.update("UPDATE service_analytics_event SET traffic_class='BOT' WHERE event_id=6");
        var filters=Map.of("source","unattributed:KAKAOTALK","channel","unattributed:KAKAOTALK");
        var q=query("today",filters).withClientContext(true).withBotClassification(true);
        assertThat(repository.daily(q).getFirst().metrics().sessions()).isEqualTo(1);
        assertThat(repository.daily(q).getFirst().metrics().events()).isEqualTo(4);
        assertThat(repository.daily(q.previous()).getFirst().metrics().sessions()).isEqualTo(1);
        assertThat(repository.daily(q.includingBots()).getFirst().metrics().sessions()).isEqualTo(2);
        assertThat(repository.dimension("source",q)).extracting(Row::key).containsExactly("unattributed:KAKAOTALK");
        assertThat(repository.dimension("channel",q)).extracting(Row::key).containsExactly("unattributed:KAKAOTALK");
        assertThat(repository.hourly(q).getFirst().metrics().sessions()).isEqualTo(1);
        assertThat(repository.flows(q).get(1).steps()).extracting(Step::sessions).containsExactly(1L,1L);
        assertThat(repository.trafficCoverage(q)).containsExactly(1,4,0);
        assertThat(repository.daily(query("today",Map.of("source","unattributed:KAKAOTALK' OR 1=1 --")).withClientContext(true))).isEmpty();
    }
    @Test void firstObservedAndFirstUnattributedStartsCanDifferWithinOneSession() {
        event("2026-09-24T01:00:00Z","session_start",1,1,"naver","/known","",null,0);
        event("2026-09-24T01:01:00Z","session_start",1,1,"none","/unknown","",null,0);
        event("2026-09-24T01:02:00Z","session_start",1,1,"none","/later","",null,0);
        var clues = repository.entryClues(query("today", Map.of()));
        assertThat(clues.rows()).singleElement().satisfies(row -> assertThat(row.landing()).isEqualTo("/unknown"));
        assertThat(clues.review().rows()).singleElement().satisfies(row -> {
            assertThat(row.landing()).isEqualTo("/known");
            assertThat(row.source()).isEqualTo("naver");
        });
    }

    @Test void qualityCountsDistinctSessionsPerDayEvenWhenASessionSpansMidnight() {
        event("2026-09-23T14:59:00Z","session_start",1,1,"none","/other","",null,0);
        event("2026-09-23T15:00:00Z","session_start",1,1,"none","/other","",null,0);
        event("2026-09-23T15:01:00Z","session_start",1,1,"none","/other","",null,0);
        event("2026-09-23T15:02:00Z","page_view",1,1,"none","/other","",null,0);
        jdbc.update("UPDATE service_analytics_event SET channel_key='Internal'");
        var query = query("7d", Map.of());
        assertThat(repository.dailySummary(query)).isEqualTo(
                new AnalyticsExploreRepository.DailySummary(repository.daily(query), 1, 2, 2, 1));
        assertThat(repository.dailySummary(query("7d", Map.of("source", "naver")))).isEqualTo(
                new AnalyticsExploreRepository.DailySummary(List.of(), 0, 0, 0, 0));
    }

    @Test void sessionStartsAndVisitorDaysAreNotEventCounts(){
        event("2026-09-23T01:00:00Z","session_start",1,1,"naver","/","",null,0);
        event("2026-09-24T01:00:00Z","session_start",1,2,"naver","/","",null,0);
        event("2026-09-24T01:01:00Z","page_view",1,2,"naver","/","",null,0);
        event("2026-09-24T01:02:00Z","engagement",1,2,"naver","/","",null,20);
        var days=repository.daily(query("7d",Map.of()));
        assertThat(days).hasSize(2);assertThat(days.stream().mapToLong(p->p.metrics().visitors()).sum()).isEqualTo(2);
        var row=repository.dimension("source",query("today",Map.of())).getFirst();
        assertThat(row.metrics().sessions()).isEqualTo(1);assertThat(row.metrics().events()).isEqualTo(3);
        assertThat(row.metrics().engagementSeconds()).isEqualTo(20);
        assertThat(repository.dimension("page",query("today",Map.of())).getFirst().metrics().views()).isEqualTo(1);
    }
    @Test void filtersAreBoundParametersAndHourCutoffIsKoreanLocalTime(){
        event("2026-09-24T01:00:00Z","page_view",1,1,"naver","/","",null,0);
        event("2026-09-24T04:00:00Z","page_view",2,2,"google","/","",null,0);
        var points=repository.hourly(query("today",Map.of("source","naver")));
        assertThat(points).hasSize(1);assertThat(points.getFirst().key()).isEqualTo("10:00");
        assertThat(repository.daily(query("today",Map.of("source","' OR 1=1 --")))).isEmpty();
        assertThat(repository.daily(query("today",Map.of())).getFirst().metrics().views()).isEqualTo(1);
    }
    @Test void funnelRequiresSameSessionOrderAndExplicitSuccess(){
        event("2026-09-24T01:00:00Z","report_submit",1,1,"naver","/","",true,0);
        event("2026-09-24T01:01:00Z","report_start",1,1,"naver","/","",null,0);
        event("2026-09-24T01:02:00Z","report_submit",1,1,"naver","/","",false,0);
        event("2026-09-24T01:03:00Z","report_start",2,2,"naver","/","",null,0);
        event("2026-09-24T01:04:00Z","report_submit",2,2,"naver","/","",true,0);
        event("2026-09-24T01:05:00Z","report_submit",3,3,"naver","/","",true,0);
        var flow=repository.flows(query("today",Map.of())).get(1);
        assertThat(flow.steps()).extracting(Step::sessions).containsExactly(2L,1L);
        var eventRow=repository.dimension("event",query("today",Map.of())).stream().filter(r->r.key().equals("report_submit")).findFirst().orElseThrow();
        assertThat(eventRow.metrics().successes()).isEqualTo(3);assertThat(eventRow.metrics().failures()).isEqualTo(1);
    }
    @Test void yesterdayComparisonStopsAtTheSameTimeAndRangeIsValidated(){
        var q=query("today",Map.of());assertThat(q.previousUntil()).isEqualTo(Instant.parse("2026-09-23T03:30:00Z"));
        assertThatThrownBy(()->query("invalid",Map.of())).hasMessageContaining("400");
        assertThatThrownBy(()->query("today",Map.of("password","x"))).hasMessageContaining("400");
        assertThatThrownBy(()->AnalyticsExploreQuery.resolve("custom","2026-09-25","2026-09-25",Map.of(),CLOCK)).hasMessageContaining("400");
    }
    @Test void visitedPageFilterIncludesItsSessionAcquisitionAndLaterBehavior(){
        event("2026-09-24T01:00:00Z","session_start",1,1,"naver","/","",null,0);
        event("2026-09-24T01:01:00Z","page_view",1,1,"naver","/toilet/:id","",null,0);
        event("2026-09-24T01:02:00Z","report_start",1,1,"naver","/","",null,0);
        event("2026-09-24T01:03:00Z","report_submit",1,1,"naver","/","",true,0);
        event("2026-09-24T01:04:00Z","session_start",2,2,"google","/","",null,0);
        var query=query("today",Map.of("page","/toilet/:id"));
        var metrics=repository.daily(query).getFirst().metrics();
        assertThat(metrics.sessions()).isEqualTo(1);assertThat(metrics.events()).isEqualTo(4);
        assertThat(repository.dimension("source",query)).extracting(Row::key).containsExactly("naver");
        assertThat(repository.flows(query).get(1).steps()).extracting(Step::sessions).containsExactly(1L,1L);
    }
    @Test void duplicateStartQualityDoesNotInflateAcquisition(){
        event("2026-09-24T01:00:00Z","session_start",1,1,"none","/other","",null,0);
        event("2026-09-24T01:01:00Z","session_start",1,1,"none","/other","",null,0);
        event("2026-09-24T01:02:00Z","page_view",1,1,"none","/other","",null,0);
        var q = query("today",Map.of());
        assertThat(repository.dailySummary(q))
                .isEqualTo(new AnalyticsExploreRepository.DailySummary(repository.daily(q),1,1,0,1));
    }
    @Test void botExclusionAppliesToMetricsDimensionsFlowsPageSessionsAndRealtime(){
        assertThat(repository.botClassificationAvailable()).isFalse();
        jdbc.execute("ALTER TABLE service_analytics_event ADD COLUMN traffic_class VARCHAR(16) NOT NULL DEFAULT 'LEGACY'");
        assertThat(repository.botClassificationAvailable()).isTrue();
        for(int i=1;i<=3;i++) {
            event("2026-09-24T01:00:00Z","session_start",i,i,"none","/","",null,0);
            event("2026-09-24T01:01:00Z","page_view",i,i,"none","/toilet/:id","",null,0);
            event("2026-09-24T01:02:00Z","report_start",i,i,"none","/","",null,0);
            event("2026-09-24T01:03:00Z","report_submit",i,i,"none","/","",true,0);
        }
        jdbc.update("UPDATE service_analytics_event SET traffic_class='BOT' WHERE event_id>8");
        jdbc.update("UPDATE service_analytics_event SET traffic_class='UNFLAGGED' WHERE event_id<=4");
        var q=query("today",Map.of("page","/toilet/:id")).withBotClassification(true);
        assertThat(repository.daily(q).getFirst().metrics().views()).isEqualTo(2);
        assertThat(repository.daily(q.includingBots()).getFirst().metrics().views()).isEqualTo(3);
        assertThat(repository.dimension("source",q).getFirst().metrics().sessions()).isEqualTo(2);
        assertThat(repository.flows(q).get(1).steps()).extracting(Step::sessions).containsExactly(2L,2L);
        assertThat(repository.flows(q.includingBots()).get(1).steps()).extracting(Step::sessions).containsExactly(3L,3L);
        assertThat(repository.trafficCoverage(q)).containsExactly(4,4,4);
        assertThat(repository.hourly(q).getFirst().metrics().visitors()).isEqualTo(2);
        assertThat(repository.dailySummary(q).unattributed()).isEqualTo(2);
        var summaries=new ServiceAnalyticsRepository(jdbc);
        assertThat(summaries.realtime(Instant.parse("2026-09-24T00:00:00Z")).views()).isEqualTo(2);
        assertThat(summaries.realtime(Instant.parse("2026-09-24T00:00:00Z"),false).views()).isEqualTo(3);
        // A bot-only page must not qualify other rows sharing the same (untrusted) session.
        jdbc.update("UPDATE service_analytics_event SET traffic_class='BOT' WHERE event_name='page_view'");
        assertThat(repository.daily(q)).isEmpty();
        assertThat(repository.daily(q.includingBots())).isNotEmpty();
    }
}
