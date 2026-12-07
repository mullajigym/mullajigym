import { describe, expect, it, vi } from "vitest";
import { logSignInOutcome } from "./auth-diagnostics";

describe("private sign-in diagnostics", () => {
  it("logs only an outcome and server reference, without account or request data", () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const reference = "88888888-1111-4444-aaaa-222222222222";
      logSignInOutcome("password_rejected", reference);
      expect(log).toHaveBeenCalledWith(
        "[GymAuth]",
        JSON.stringify({
          event: "sign_in",
          outcome: "password_rejected",
          reference,
        })
      );
      logSignInOutcome("account_not_found", "PRIVATE-LOGIN-or-password");
      expect(log.mock.calls[1]).toEqual([
        "[GymAuth]",
        JSON.stringify({ event: "sign_in", outcome: "account_not_found" }),
      ]);
    } finally {
      log.mockRestore();
    }
  });
});
