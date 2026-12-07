import type { Item, Fact, Data } from "../shared/domain.ts";
import { Capacitor, CapacitorHttp } from "@capacitor/core";
export type State = {
  profile: Data;
  member: Data | null;
  club: Data;
  items: Item[];
  events: Fact[];
};
export const apiPrefix = "/api/member-app";
// Capacitor's directory fallback serves the root SPA; select the actual nested HTML.
export const clubRecordsHref = Capacitor.isNativePlatform()
  ? "/club-records/index.html?memberApp=1"
  : "/club-records/?memberApp=1";
let csrf = "";
export function setCsrf(value: string) {
  csrf = value;
}
export async function api(
  path: string,
  method = "GET",
  body?: unknown
): Promise<any> {
  if (Capacitor.isNativePlatform()) {
    const origin = import.meta.env.VITE_API_ORIGIN;
    if (!origin)
      throw new Error(
        "This native build needs its own member API address. Use the web preview until it is configured."
      );
    const response = await CapacitorHttp.request({
      url: origin + apiPrefix + path,
      method,
      connectTimeout: 20_000,
      readTimeout: 75_000,
      headers: {
        "Content-Type": "application/json",
        Origin: import.meta.env.VITE_APP_ORIGIN || origin,
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      ...(body === undefined ? {} : { data: body }),
    });
    const data =
      typeof response.data === "string"
        ? JSON.parse(response.data)
        : response.data;
    if (response.status === 401)
      dispatchEvent(new Event("mullaji-session-ended"));
    if (response.status >= 400)
      throw Object.assign(
        new Error(data.error || "Could not save. Try again when connected."),
        { status: response.status }
      );
    return data;
  }
  const response = await fetch(apiPrefix + path, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (response.status === 401)
    dispatchEvent(new Event("mullaji-session-ended"));
  if (!response.ok)
    throw Object.assign(
      new Error(
        data.error || "Could not connect. Your saved records are safe."
      ),
      { status: response.status }
    );
  return data;
}
