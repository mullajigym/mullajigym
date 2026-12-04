import type { Request } from "express";
export function appOrigin() {
  const configured = process.env.APP_ORIGIN;
  if (!configured) return null;
  const url = new URL(configured);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (!local && url.protocol !== "https:") ||
    !["https:", "http:"].includes(url.protocol)
  )
    throw new Error(
      "APP_ORIGIN must be the frontend HTTPS origin without a path."
    );
  return url.origin;
}
export function allowedMutationOrigin(req: Request) {
  const origin = req.headers.origin;
  return (
    !origin ||
    origin === (appOrigin() || `${req.protocol}://${req.get("host")}`)
  );
}
