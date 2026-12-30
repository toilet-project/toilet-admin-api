package com.example.toiletadmin.apiusage;

import java.util.Locale;
import tools.jackson.databind.JsonNode;

/** Only the allowlisted reason survives a failed Google request, never its payload or credentials. */
final class GoogleUsageFailure extends RuntimeException {
    enum Reason {
        BILLING("billing-disabled", "사용량 조회 프로젝트의 Google Cloud 결제가 중지되었습니다. 결제 계정 상태를 확인해 주세요."),
        AUTH("authentication", "Google 인증에 실패했습니다. 사용량 조회용 서비스 계정 설정을 확인해 주세요."),
        PERMISSION("permission", "Google 사용량 조회가 거부되었습니다. 프로젝트의 모니터링 조회 권한을 확인해 주세요."),
        DISABLED("api-disabled", "사용량 조회에 필요한 Google API가 꺼져 있습니다. API 사용 설정을 확인해 주세요."),
        QUOTA("quota", "Google 사용량 조회 한도에 도달했습니다. 잠시 후 다시 확인해 주세요."),
        UPSTREAM("upstream", "Google 사용량 조회를 완료하지 못했습니다. 잠시 후 다시 확인해 주세요.");

        final String code;
        final String message;

        Reason(String code, String message) {
            this.code = code;
            this.message = message;
        }
    }

    final String code;

    GoogleUsageFailure(Reason reason) {
        super(reason.message);
        this.code = reason.code;
    }

    static Reason classify(int status, JsonNode error, boolean oauth) {
        if (status == 429) return Reason.QUOTA;
        if (status >= 500 || status == 408) return Reason.UPSTREAM;
        if (status == 401 || (oauth && (status == 400 || status == 403))) return Reason.AUTH;
        if (error != null) {
            for (String field : new String[]{"details", "errors"}) {
                for (JsonNode detail : error.path(field)) {
                    String reason = detail.path("reason").asText("").replace("_", "").toLowerCase(Locale.ROOT);
                    switch (reason) {
                        case "billingdisabled", "billingnotactive", "projectbillingnotenabled" -> { return Reason.BILLING; }
                        case "servicedisabled", "accessnotconfigured" -> { return Reason.DISABLED; }
                        case "ratelimitexceeded", "userratelimitexceeded", "quotaexceeded", "dailylimitexceeded" -> { return Reason.QUOTA; }
                        case "autherror", "accesstokenexpired", "credentialsinvalid" -> { return Reason.AUTH; }
                    }
                }
            }
            // Monitoring can return PERMISSION_DENIED without ErrorInfo for a disabled billing account.
            String message = error.path("message").asText("").toLowerCase(Locale.ROOT);
            if (status == 403 && (message.contains("requires billing to be enabled")
                    || message.contains("billing is disabled"))) return Reason.BILLING;
            String rpcStatus = error.path("status").asText("");
            if ("RESOURCE_EXHAUSTED".equals(rpcStatus)) return Reason.QUOTA;
            if ("UNAUTHENTICATED".equals(rpcStatus)) return Reason.AUTH;
            if ("PERMISSION_DENIED".equals(rpcStatus)) return Reason.PERMISSION;
        }
        return status == 403 ? Reason.PERMISSION : Reason.UPSTREAM;
    }
}
