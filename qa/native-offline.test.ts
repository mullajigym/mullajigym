import { expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { connectionUnavailable } from "../shared/connectivity";
import {
  attendanceAccessUntil,
  denyOfflineAttendance,
  unlockSavedAttendance,
} from "../member-client/src/attendanceOffline";

it("connection failures can use saved attendance while authentication denials cannot", () => {
  for (const status of [undefined, 0, 408, 500, 502, 503, 504])
    expect(connectionUnavailable({ status })).toBe(true);
  for (const status of [400, 401, 403, 404, 409, 429])
    expect(connectionUnavailable({ status })).toBe(false);
});
it("offline eligibility remains bounded by the original online verification", () => {
  const value = {
    user: {},
    visits: [],
    active: true,
    verifiedAt: 100,
    queue: [],
  };
  expect(attendanceAccessUntil(value)).toBe(100 + 12 * 3600000);
  expect(
    attendanceAccessUntil({ ...value, offlineUntil: 100 + 86400000 })
  ).toBe(100 + 86400000);
  expect(
    attendanceAccessUntil({ ...value, offlineUntil: 100 + 90 * 86400000 })
  ).toBe(100 + 30 * 86400000);
});
it("a known removed membership blocks offline unlock without erasing pending records", async () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => values.get(k) || null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  });
  vi.stubGlobal("dispatchEvent", vi.fn());
  try {
    denyOfflineAttendance("42");
    expect(await unlockSavedAttendance("42", Date.now() + 86400000)).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
function worker() {
  const handlers = new Map<string, any>(),
    put = vi.fn(),
    match = vi.fn(),
    fetch = vi.fn(),
    open = vi.fn(async () => ({ put, match, addAll: vi.fn() }));
  vm.runInNewContext(
    readFileSync(
      new URL("../member-client/public/sw.js", import.meta.url),
      "utf8"
    ),
    {
      URL,
      Response,
      fetch,
      caches: { open, keys: async () => [] },
      self: {
        location: { origin: "https://mullajigym.pages.dev" },
        addEventListener: (name: string, run: any) => handlers.set(name, run),
      },
    }
  );
  const request = (path: string, mode = "navigate") => {
    let result: Promise<Response> | undefined;
    handlers.get("fetch")({
      request: {
        url: "https://mullajigym.pages.dev" + path,
        method: "GET",
        mode,
      },
      respondWith: (value: Promise<Response>) => (result = value),
    });
    return result;
  };
  return { request, put, match, fetch, open };
}
it("offline staff navigation redirects to the public attendance shell without caching staff pages", async () => {
  const w = worker();
  w.fetch.mockRejectedValue(new Error("offline"));
  const response = await w.request("/club-records/");
  expect(response?.status).toBe(302);
  expect(response?.headers.get("location")).toBe(
    "https://mullajigym.pages.dev/#/attendance"
  );
  expect(w.open).not.toHaveBeenCalled();
  expect(w.put).not.toHaveBeenCalled();
});
it("a server outage can reopen the cached public shell but never caches private API responses", async () => {
  const w = worker();
  w.fetch.mockResolvedValue(new Response("unavailable", { status: 503 }));
  w.match.mockResolvedValue(new Response("cached public shell"));
  expect(await (await w.request("/"))?.text()).toBe("cached public shell");
  expect(w.put).not.toHaveBeenCalled();
  expect(w.request("/api/member-app/state", "cors")).toBeUndefined();
});
