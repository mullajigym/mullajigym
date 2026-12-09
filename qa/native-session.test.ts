import { expect, it } from "vitest";
import {
  sessionDuration,
  normalSessionMs,
  rememberedSessionMs,
} from "../shared/session-policy";
it("each supported account can opt into remembering its own phone", () => {
  for (const role of ["member", "admin", "frontdesk"]) {
    expect(sessionDuration(true, role)).toBe(rememberedSessionMs);
    expect(sessionDuration(false, role)).toBe(normalSessionMs);
  }
  for (const role of ["front_desk", "unknown"])
    expect(sessionDuration(true, role)).toBe(12 * 3600000);
});
