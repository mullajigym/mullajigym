import { expect, it } from "vitest";
import { attendanceAppLink } from "../shared/attendance-app-link";
const key = "a".repeat(64),
  origin = "https://mullajigym.pages.dev";
it("accepts the existing HTTPS gym tag and the app attendance scheme", () => {
  expect(
    attendanceAppLink(origin + "/attendance/tap/" + key, [origin])?.key
  ).toBe(key);
  expect(
    attendanceAppLink("mullajimember://attendance/tap/" + key, [origin])?.key
  ).toBe(key);
});
it("rejects foreign hosts, userinfo, injected queries, fragments and retired actions", () => {
  for (const url of [
    "https://foreign.example/attendance/tap/" + key,
    origin + "/attendance/tap/" + key + "?action=check-in",
    origin + "/attendance/tap/" + key + "#hidden",
    "https://user@mullajigym.pages.dev/attendance/tap/" + key,
    "http://mullajigym.pages.dev/attendance/tap/" + key,
    origin + "/attendance/tap/check-in/" + key,
  ])
    expect(attendanceAppLink(url, [origin])).toBeNull();
});
