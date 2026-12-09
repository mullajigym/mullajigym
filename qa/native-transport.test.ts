import { beforeEach, describe, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => ({ native: true, request: vi.fn() }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => bridge.native },
  CapacitorHttp: { request: bridge.request },
}));
import { gymFetch } from "../client/src/lib/gymFetch";
import { api, setCsrf } from "../member-client/src/api";
import nativeConfig from "../capacitor.config";
beforeEach(() => {
  vi.stubEnv("VITE_API_ORIGIN", "https://mullajigym.pages.dev");
  vi.stubEnv("VITE_APP_ORIGIN", "https://mullajigym.pages.dev");
  bridge.native = true;
  bridge.request.mockReset();
  setCsrf("");
});
describe("bundled native transport", () => {
  it("disables SDK request and cookie logging in the phone build", () => {
    expect(nativeConfig.loggingBehavior).toBe("none");
  });
  it("member sign-in uses the live HTTPS host and original origin guard", async () => {
    bridge.request.mockResolvedValue({
      status: 200,
      data: { user: { id: "fictional" }, csrf: "fixture" },
      headers: {},
    });
    const value = await api("/auth/login", "POST", {
      username: "fictional",
      password: "Fictional-only",
    });
    expect(value.user.id).toBe("fictional");
    expect(bridge.request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://mullajigym.pages.dev/api/member-app/auth/login",
        headers: expect.objectContaining({
          Origin: "https://mullajigym.pages.dev",
        }),
        readTimeout: 75000,
      })
    );
  });
  it("retained club requests share native HTTP, preserve batched JSON and propagate CSRF", async () => {
    bridge.request.mockResolvedValue({
      status: 200,
      data: [{ result: { data: { json: true } } }],
      headers: { "content-type": "application/json" },
    });
    const response = await gymFetch(
      "https://mullajigym.pages.dev/api/trpc/gym.session?batch=1",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 0: { json: null } }),
      }
    );
    expect(await response.json()).toEqual([
      { result: { data: { json: true } } },
    ]);
    expect(bridge.request.mock.calls[0][0].data).toEqual({ 0: { json: null } });
    setCsrf("fictional-csrf");
    await api("/items", "POST", {});
    expect(bridge.request.mock.lastCall?.[0].headers["X-CSRF-Token"]).toBe(
      "fictional-csrf"
    );
  });
  it("rejects accidental foreign or cleartext club API destinations", async () => {
    await expect(
      gymFetch("http://mullajigym.pages.dev/api/trpc")
    ).rejects.toThrow();
    await expect(
      gymFetch("https://foreign.example/api/trpc")
    ).rejects.toThrow();
    expect(bridge.request).not.toHaveBeenCalled();
  });
  it("keeps the normal website on browser cookie transport", async () => {
    bridge.native = false;
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    try {
      await gymFetch("/api/trpc");
      expect(fetch).toHaveBeenCalledWith("/api/trpc", {
        credentials: "include",
      });
      expect(bridge.request).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
