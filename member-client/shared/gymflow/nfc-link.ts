export type NfcAction = "check-in" | "check-out";

// Only this same-origin path carries an attendance intent through sign-in.
// No return URL, member ID, timestamp, or arbitrary redirect is accepted.
export function parseNfcPath(pathname: string): { key: string } | null {
  const match = /^\/attendance\/tap\/([a-f0-9]{64})$/.exec(pathname);
  return match ? { key: match[1] } : null;
}

export function nfcActionLabel(action: NfcAction) {
  return action === "check-in" ? "Check In" : "Check Out";
}

export function attendanceDuration(minutes: number) {
  const whole = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  if (!hours) return `${whole} ${whole === 1 ? "minute" : "minutes"}`;
  return `${hours} ${hours === 1 ? "hour" : "hours"}${rest ? ` ${rest} ${rest === 1 ? "minute" : "minutes"}` : ""}`;
}
