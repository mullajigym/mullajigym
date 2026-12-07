import { parseNfcPath } from "./nfc-link";

export function attendanceAppLink(value: string, allowedOrigins: string[]) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return null;
    const custom =
      url.protocol === "mullajimember:" &&
      url.hostname === "attendance" &&
      !url.port;
    const path = custom
      ? "/attendance" + url.pathname
      : url.protocol === "https:" && allowedOrigins.includes(url.origin)
        ? url.pathname
        : "";
    return parseNfcPath(path);
  } catch {
    return null;
  }
}
