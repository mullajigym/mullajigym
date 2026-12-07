import { Capacitor, CapacitorHttp } from "@capacitor/core";

export const gymApiUrl = Capacitor.isNativePlatform()
  ? import.meta.env.VITE_API_ORIGIN + "/api/trpc"
  : "/api/trpc";

/** The retained club workspace uses the same native cookie jar as member sign-in. */
export async function gymFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  if (!Capacitor.isNativePlatform())
    return globalThis.fetch(input, { ...init, credentials: "include" });
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url
  );
  if (
    url.origin !== import.meta.env.VITE_API_ORIGIN ||
    url.protocol !== "https:"
  )
    throw new Error("This app only connects to the configured gym service.");
  const headers = new Headers(init?.headers);
  headers.set("Origin", import.meta.env.VITE_APP_ORIGIN || url.origin);
  const response = await CapacitorHttp.request({
    url: url.href,
    method: init?.method || "GET",
    headers: Object.fromEntries(headers),
    ...(typeof init?.body === "string" ? { data: JSON.parse(init.body) } : {}),
    connectTimeout: 20_000,
    readTimeout: 75_000,
  });
  return new Response(
    response.status === 204
      ? null
      : typeof response.data === "string"
        ? response.data
        : JSON.stringify(response.data),
    {
      status: response.status,
      headers: response.headers,
    }
  );
}
