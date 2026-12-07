import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../hosting/cloudflare-worker.mjs";

const assets = {
  fetch: async request => new Response(new URL(request.url).pathname),
};
const request = (path, accept = "text/html") =>
  new Request("https://mullajigym.pages.dev" + path, { headers: { accept } });
test("root member frontend and existing one-tag attendance links retain their URLs", async () => {
  for (const path of ["/", "/attendance/tap/" + "a".repeat(64)])
    assert.equal(
      await (await worker.fetch(request(path), { ASSETS: assets })).text(),
      path
    );
});
test("retained staff workspace has an explicit nested SPA fallback", async () => {
  for (const path of [
    "/club-records",
    "/club-records/",
    "/club-records/attendance/tap/" + "a".repeat(64),
  ])
    assert.equal(
      await (await worker.fetch(request(path), { ASSETS: assets })).text(),
      "/club-records/index.html"
    );
});
test("retired two-tag links keep the original no-action guidance screen", async () => {
  assert.equal(
    await (
      await worker.fetch(
        request("/attendance/tap/check-in/" + "a".repeat(64)),
        { ASSETS: assets }
      )
    ).text(),
    "/club-records/index.html"
  );
});
test("original and new hashed assets stay independent from SPA HTML", async () => {
  for (const path of ["/assets/new.js", "/club-records/assets/original.js"])
    assert.equal(
      await (
        await worker.fetch(request(path, "*/*"), { ASSETS: assets })
      ).text(),
      path
    );
});
test("an absent, same-origin or non-HTTPS backend cannot proxy requests", async () => {
  for (const API_ORIGIN of [
    undefined,
    "http://backend.example",
    "https://mullajigym.pages.dev",
  ])
    assert.equal(
      (
        await worker.fetch(request("/api/member-app/health"), {
          ASSETS: assets,
          API_ORIGIN,
        })
      ).status,
      503
    );
});
test("cross-origin writes are rejected before reaching the backend", async () => {
  const req = new Request(
    "https://mullajigym.pages.dev/api/member-app/items/water",
    { method: "POST", headers: { origin: "https://evil.example" } }
  );
  assert.equal(
    (
      await worker.fetch(req, {
        API_ORIGIN: "https://evolix-gymflow-api.onrender.com",
      })
    ).status,
    403
  );
});
