package com.mullajigym.member;

import java.net.URI;

final class AttendanceLinks {
    static boolean isAttendanceUrl(String value) {
        try {
            URI uri = new URI(value);
            boolean live = "https".equals(uri.getScheme()) && "mullajigym.pages.dev".equals(uri.getHost())
                    && (uri.getPort() == -1 || uri.getPort() == 443);
            boolean custom = "mullajimember".equals(uri.getScheme()) && "attendance".equals(uri.getHost())
                    && uri.getPort() == -1;
            return (live || custom) && uri.getRawUserInfo() == null && uri.getRawQuery() == null
                    && uri.getRawFragment() == null && uri.getRawPath() != null
                    && uri.getRawPath().matches("/tap/[a-f0-9]{64}|/attendance/tap/[a-f0-9]{64}")
                    && (live ? uri.getRawPath().startsWith("/attendance/") : uri.getRawPath().startsWith("/tap/"));
        } catch (Exception ignored) {
            return false;
        }
    }
    private AttendanceLinks() {}
}
