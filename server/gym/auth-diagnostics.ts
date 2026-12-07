type SignInOutcome =
  | "account_not_found"
  | "password_rejected"
  | "membership_archived"
  | "session_created";

/** Server-only diagnostics. Never accept or log an account or request payload. */
export function logSignInOutcome(outcome: SignInOutcome, requestId?: string) {
  console.info(
    "[GymAuth]",
    JSON.stringify({
      event: "sign_in",
      outcome,
      ...(requestId && /^[0-9a-f-]{36}$/.test(requestId)
        ? { reference: requestId }
        : {}),
    })
  );
}
