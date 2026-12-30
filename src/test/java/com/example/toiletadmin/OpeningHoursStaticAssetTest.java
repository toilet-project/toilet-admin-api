package com.example.toiletadmin;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

class OpeningHoursStaticAssetTest {
    @Test
    void reviewWorkspaceExposesSourceDecisionScheduleAndNavigation() throws Exception {
        String html = resource("/static/opening-hours.html");
        String home = resource("/static/index.html");
        String script = resource("/static/opening-hours.js");
        String shell = resource("/static/admin-shell.js");
        String reports = resource("/static/reports.html");
        String editor = resource("/static/opening-hours-editor.js");
        String editorStyles = resource("/static/opening-hours-editor.css");

        assertThat(html)
                .contains("개방시간 유형 검토")
                .contains("공공데이터 원문")
                .contains("rel=\"stylesheet\" href=\"/opening-hours.css")
                .contains("/opening-hours-editor.js")
                .contains("/opening-hours-editor.css");
        assertThat(reports)
                .contains("/opening-hours-editor.js")
                .contains("/opening-hours-editor.css");
        assertThat(editor).contains("data-day", "startTime", "endTime", "holidayPolicy");
        assertThat(editorStyles).contains(".hours-editor");
        assertThat(script)
                .contains("/api/admin/v1/opening-hours/patterns")
                .contains("protectedCount")
                .contains("일괄 적용 대상")
                .contains("OpeningHoursEditor.markup")
                .contains("OpeningHoursEditor.read")
                .contains("method:'PUT'");
        assertThat(shell)
                .contains("'/opening-hours.html','개방시간 검토'")
                .contains("'/opening-hours'")
                .contains("link[rel=\"stylesheet\"][href]")
                .contains("pageStyles(nextDocument, destination)")
                .contains("loadRouteStyles(nextDocument, destination)")
                .contains("activateStyles()");
        assertThat(home)
                .contains("href=\"/opening-hours.html\"")
                .contains("id=\"icon-clock\"");
    }

    private String resource(String path) throws Exception {
        try (var stream = getClass().getResourceAsStream(path)) {
            assertThat(stream).isNotNull();
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
