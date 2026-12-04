import test from "node:test";
import assert from "node:assert/strict";
import worker from "./cloudflare-worker.mjs";
test("Pages serves static files and NFC SPA paths without API access", async () => {
  const env = {
    ASSETS: {
      fetch: async req =>
        new URL(req.url).pathname === "/"
          ? new Response("APP")
          : new Response("missing", { status: 404 }),
    },
  };
  const r = await worker.fetch(
    new Request("https://gym.example/attendance/tap/fictional", {
      headers: { accept: "text/html" },
    }),
    env
  );
  assert.equal(await r.text(), "APP");
});
test("Pages fails closed without a valid HTTPS API origin", async () => {
  for (const API_ORIGIN of [
    undefined,
    "http://unsafe.example",
    "https://gym.example",
    "https://api.example/path",
    "https://user:password@api.example",
  ])
    assert.equal(
      (
        await worker.fetch(new Request("https://gym.example/api/trpc/gym.me"), {
          API_ORIGIN,
        })
      ).status,
      503
    );
});
test("Pages rejects foreign mutation origins without forwarding", async () => {
  assert.equal(
    (
      await worker.fetch(
        new Request("https://gym.example/api/trpc/gym.login", {
          method: "POST",
          headers: { Origin: "https://other.example" },
        }),
        { API_ORIGIN: "https://api.example" }
      )
    ).status,
    403
  );
});
test("Pages forwards cookies and returns uncached host-only secure session cookies", async () => {
  const original = globalThis.fetch;
  let actual;
  globalThis.fetch = async req => {
    actual = req;
    return new Response("ok", {
      headers: {
        "Set-Cookie":
          "gymflow_session=fictional; Path=/; HttpOnly; Secure; SameSite=Strict",
        "Cache-Control": "public,max-age=999",
      },
    });
  };
  try {
    const result = await worker.fetch(
      new Request("https://gym.example/api/trpc/gym.me?batch=1", {
        headers: { Cookie: "gymflow_session=fictional" },
      }),
      { API_ORIGIN: "https://api.example" }
    );
    assert.equal(actual.url, "https://api.example/api/trpc/gym.me?batch=1");
    assert.equal(actual.headers.get("Cookie"), "gymflow_session=fictional");
    assert.match(
      result.headers.get("Set-Cookie"),
      /HttpOnly; Secure; SameSite=Strict/
    );
    assert.equal(result.headers.get("Cache-Control"), "no-store");
  } finally {
    globalThis.fetch = original;
  }
});
test("Pages forwards same-origin mutation JSON without changing it", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async req => {
    assert.equal(req.method, "POST");
    assert.equal(req.headers.get("Origin"), "https://gym.example");
    assert.equal(await req.text(), '{"json":{"fictional":true}}');
    return new Response("ok");
  };
  try {
    const result = await worker.fetch(
      new Request("https://gym.example/api/trpc/gym.login", {
        method: "POST",
        headers: {
          Origin: "https://gym.example",
          "Content-Type": "application/json",
        },
        body: '{"json":{"fictional":true}}',
      }),
      { API_ORIGIN: "https://api.example" }
    );
    assert.equal(result.status, 200);
  } finally {
    globalThis.fetch = original;
  }
});
