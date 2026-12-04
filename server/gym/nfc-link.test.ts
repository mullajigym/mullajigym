import { describe, expect, it } from "vitest";
import {
  attendanceDuration,
  nfcActionLabel,
  parseNfcPath,
} from "../../shared/nfc-link";

describe("NFC URL intent and duration labels", () => {
  const key = "a".repeat(64);
  it("recognizes only the exact single-tag local attendance path", () => {
    expect(parseNfcPath(`/attendance/tap/${key}`)).toEqual({ key });
    expect(nfcActionLabel("check-in")).toBe("Check In");
    expect(nfcActionLabel("check-out")).toBe("Check Out");
  });
  it("does not treat arbitrary redirects, IDs, queries or malformed links as attendance intents", () => {
    for (const path of [
      "/",
      "//example.com",
      "https://example.com/attendance/tap/" + key,
      `/attendance/tap/check-in/${key}`,
      `/attendance/tap/check-out/${key}`,
      `/attendance/tap/member-1/${key}`,
      `/attendance/tap/${key}/`,
      `/attendance/tap/${key}?memberId=1`,
      `/attendance/tap/${key}#return`,
      `/attendance/tap/${"a".repeat(63)}`,
      `/attendance/tap/${"g".repeat(64)}`,
    ]) {
      expect(parseNfcPath(path), path).toBeNull();
    }
  });
  it("shows completed time in hours and minutes, including the one-hour example", () => {
    expect(attendanceDuration(0)).toBe("0 minutes");
    expect(attendanceDuration(1)).toBe("1 minute");
    expect(attendanceDuration(55)).toBe("55 minutes");
    expect(attendanceDuration(60)).toBe("1 hour");
    expect(attendanceDuration(61)).toBe("1 hour 1 minute");
    expect(attendanceDuration(125)).toBe("2 hours 5 minutes");
  });
});
