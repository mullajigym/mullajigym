import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Pool } from "pg";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw Error("Fictional loopback sign-in QA only");
const pool = new Pool({ connectionString: url.toString() }),
  origin = "http://localhost:4120";
const hash = value => createHash("sha256").update(value).digest("hex");
function jar() {
  return { cookies: new Map(), csrf: "" };
}
async function request(j, path, method = "GET", body) {
  const r = await fetch(origin + "/api/member-app" + path, {
    method,
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      Cookie: [...j.cookies].map(([k, v]) => k + "=" + v).join("; "),
      "X-CSRF-Token": j.csrf,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const cookie of r.headers.getSetCookie()) {
    const pair = cookie.split(";")[0],
      n = pair.indexOf("=");
    j.cookies.set(pair.slice(0, n), pair.slice(n + 1));
  }
  const data = await r.json();
  if (data.csrf) j.csrf = data.csrf;
  return { status: r.status, data, headers: r.headers };
}
async function login(rememberDevice, username = "integration-member") {
  const j = jar(),
    r = await request(j, "/auth/login", "POST", {
      username,
      password: "Fictional-Mullaji!2026",
      ...(rememberDevice === undefined ? {} : { rememberDevice }),
    });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { j, r };
}
async function ttl(j) {
  return Number(
    (
      await pool.query(
        "SELECT extract(epoch FROM expires_at-now()) seconds FROM gym_sessions WHERE token_hash=$1",
        [hash(j.cookies.get("gymflow_session"))]
      )
    ).rows[0].seconds
  );
}
before(async () => {
  const bad = (
    await pool.query(
      "SELECT 1 FROM gym_accounts WHERE name NOT LIKE 'Fictional %' AND name NOT LIKE 'attendance-qa-%' LIMIT 1"
    )
  ).rowCount;
  if (bad) throw Error("Refusing non-fictional fixtures");
});
after(async () => pool.end());
test("remembered member sign-in persists for thirty days and restores through a fresh cookie jar", async () => {
  const { j, r } = await login(true);
  assert.ok(r.headers.getSetCookie().some(c => c.includes("Max-Age=2592000")));
  assert.ok((await ttl(j)) > 29 * 86400);
  const reopened = jar();
  reopened.cookies = new Map(j.cookies);
  const restored = await request(reopened, "/auth/me");
  assert.equal(restored.status, 200);
  assert.equal(restored.data.user.id, r.data.user.id);
});
test("declining remember keeps twelve hours for members and staff", async () => {
  for (const [choice, who] of [
    [false, "integration-member"],
    [undefined, "integration-member"],
    [false, "integration-owner"],
  ]) {
    const { j } = await login(choice, who);
    const remaining = await ttl(j);
    assert.ok(
      remaining <= 12 * 3600 + 5 && remaining > 11 * 3600,
      `${who}: ${remaining} seconds`
    );
  }
});
test("staff remembered device sign-in preserves roles without exposing personal member data", async () => {
  for (const [username, role] of [
    ["integration-owner", "admin"],
    ["integration-desk", "frontdesk"],
  ]) {
    const { j, r } = await login(true, username);
    assert.ok((await ttl(j)) > 29 * 86400);
    const enabled = await request(j, "/security/device", "POST", {});
    assert.equal(enabled.status, 200, JSON.stringify(enabled.data));
    assert.equal(enabled.data.accountId, r.data.user.id);
    const restored = jar();
    const value = await request(restored, "/auth/device", "POST", {
      token: enabled.data.token,
      stagedRotation: true,
    });
    assert.equal(value.status, 200, JSON.stringify(value.data));
    assert.equal(value.data.user.role, role);
    assert.equal(value.data.user.id, r.data.user.id);
    assert.equal((await request(restored, "/state")).status, 403);
    await request(restored, "/security/quick-signin", "DELETE");
  }
});
test("device enrollment returns its authenticated member identity", async () => {
  const { j, r } = await login(true);
  const enabled = await request(j, "/security/device", "POST", {});
  assert.equal(enabled.status, 200);
  assert.equal(enabled.data.accountId, r.data.user.id);
  await request(j, "/security/device/revoke", "POST", {
    token: enabled.data.token,
  });
});
test("lost rotation responses permit a bounded retry and acknowledgement revokes the old token", async () => {
  const { j } = await login(true);
  const enabled = await request(j, "/security/device", "POST", {});
  const token = enabled.data.token;
  const lost = await request(jar(), "/auth/device", "POST", {
    token,
    stagedRotation: true,
  });
  assert.equal(lost.status, 200, JSON.stringify(lost.data));
  const before = (
    await pool.query(
      "SELECT expires_at FROM gym_member_app_devices WHERE token_hash=$1",
      [hash(token)]
    )
  ).rows[0].expires_at;
  assert.ok(+before - Date.now() <= 181000 && +before > Date.now());
  const fresh = jar(),
    retry = await request(fresh, "/auth/device", "POST", {
      token,
      stagedRotation: true,
    });
  assert.equal(retry.status, 200);
  const after = (
    await pool.query(
      "SELECT expires_at FROM gym_member_app_devices WHERE token_hash=$1",
      [hash(token)]
    )
  ).rows[0].expires_at;
  assert.ok(+after <= +before);
  assert.ok((await ttl(fresh)) > 29 * 86400);
  assert.equal(
    (await request(fresh, "/security/device/revoke", "POST", { token })).status,
    200
  );
  assert.equal(
    (
      await request(jar(), "/auth/device", "POST", {
        token,
        stagedRotation: true,
      })
    ).status,
    401
  );
  const resumed = await request(jar(), "/auth/device", "POST", {
    token: retry.data.deviceToken,
  });
  assert.equal(resumed.status, 200);
  await request(fresh, "/security/quick-signin", "DELETE");
});
test("logout revokes a remembered cookie instead of leaving a thirty-day active session", async () => {
  const { j } = await login(true),
    reopened = jar();
  reopened.cookies = new Map(j.cookies);
  assert.equal((await request(j, "/auth/logout", "POST", {})).status, 200);
  assert.equal((await request(reopened, "/auth/me")).status, 401);
});
