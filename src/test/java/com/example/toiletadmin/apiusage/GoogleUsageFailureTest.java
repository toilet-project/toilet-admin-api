package com.example.toiletadmin.apiusage;

import static com.example.toiletadmin.apiusage.GoogleUsageFailure.Reason.*;
import static org.assertj.core.api.Assertions.assertThat;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

class GoogleUsageFailureTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test void monitoringBillingFailureWithoutErrorInfoNeverExposesTheOriginalMessage() {
        var error = mapper.readTree("""
                {"status":"PERMISSION_DENIED","message":"This API method requires billing to be enabled. Please enable billing on project #123456789 and retry."}
                """);
        var failure = new GoogleUsageFailure(GoogleUsageFailure.classify(403, error, false));
        assertThat(failure.code).isEqualTo("billing-disabled");
        assertThat(failure.getMessage()).contains("결제").doesNotContain("123456789", "billing");
        assertThat(failure.getCause()).isNull();
    }

    @Test void googleReasonsDistinguishDisabledApiAndQuotaFromGenericForbidden() {
        assertThat(GoogleUsageFailure.classify(403, mapper.readTree("""
                {"details":[{"reason":"SERVICE_DISABLED"}]}
                """), false)).isEqualTo(DISABLED);
        assertThat(GoogleUsageFailure.classify(403, mapper.readTree("""
                {"details":[{"reason":"BILLING_DISABLED"}]}
                """), false)).isEqualTo(BILLING);
        assertThat(GoogleUsageFailure.classify(403, mapper.readTree("""
                {"errors":[{"reason":"rateLimitExceeded"}]}
                """), false)).isEqualTo(QUOTA);
        assertThat(GoogleUsageFailure.classify(403, null, false)).isEqualTo(PERMISSION);
        assertThat(GoogleUsageFailure.classify(401, null, false)).isEqualTo(AUTH);
        assertThat(GoogleUsageFailure.classify(400, null, true)).isEqualTo(AUTH);
        assertThat(GoogleUsageFailure.classify(400, null, false)).isEqualTo(UPSTREAM);
        assertThat(GoogleUsageFailure.classify(429, null, true)).isEqualTo(QUOTA);
        assertThat(GoogleUsageFailure.classify(503, null, true)).isEqualTo(UPSTREAM);
    }
}
