package com.mullajigym.member;

import org.junit.Test;
import static org.junit.Assert.*;

public class AttendanceLinksTest {
    private final String key = new String(new char[64]).replace('\0', 'a');
    @Test public void acceptsExistingLiveTagAndLegacyAppLink() {
        assertTrue(AttendanceLinks.isAttendanceUrl("https://mullajigym.pages.dev/attendance/tap/" + key));
        assertTrue(AttendanceLinks.isAttendanceUrl("mullajimember://attendance/tap/" + key));
    }
    @Test public void rejectsForeignOrMalformedAttendanceLinks() {
        String[] invalid = {
            "https://mullajigym.pages.dev.evil.invalid/attendance/tap/" + key,
            "http://mullajigym.pages.dev/attendance/tap/" + key,
            "https://user@mullajigym.pages.dev/attendance/tap/" + key,
            "https://mullajigym.pages.dev/attendance/tap/" + key + "?action=check-in",
            "https://mullajigym.pages.dev/attendance/tap/check-in/" + key,
            "https://mullajigym.pages.dev:8443/attendance/tap/" + key,
            "https://mullajigym.pages.dev/attendance/tap/short",
            "mullajimember://foreign/tap/" + key,
            "https://mullajigym.pages.dev/attendance/tap/%61" + key.substring(1)
        };
        for (String value : invalid) assertFalse(value, AttendanceLinks.isAttendanceUrl(value));
    }
}
