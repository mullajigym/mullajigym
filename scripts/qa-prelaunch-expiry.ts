import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
const t = JSON.parse(readFileSync(".local/prelaunch-qa/target.json", "utf8")),
  u = new URL(t.databaseUrl);
assert.equal(u.hostname, "127.0.0.1");
assert.equal(u.port, "3308");
assert.equal(u.pathname, `/${t.testDatabase}`);
assert.match(t.testDatabase, /^gymflow_qa_20261203_[a-f0-9]{8}$/);
process.env.DATABASE_URL = t.databaseUrl;
const db = await mysql.createConnection({ uri: t.databaseUrl, timezone: "Z" });
const { appRouter } = await import("../server/routers");
async function guard() {
  const [[r]]: any = await db.query(
    "SELECT DATABASE() db,(SELECT gym_name FROM gym_settings WHERE id=1) marker,(SELECT COUNT(*) FROM gym_members) members,(SELECT COUNT(*) FROM gym_accounts) accounts"
  );
  assert.equal(r.db, t.testDatabase);
  assert.equal(r.marker, t.marker);
  assert.equal(r.members, 15);
  assert.equal(r.accounts, 17);
}
async function mutate<T>(op: () => Promise<T>) {
  await guard();
  return op();
}
async function client(actor: any) {
  const req: any = {
    headers: {},
    protocol: "http",
    ip: t.runId,
    get: () => "127.0.0.1:3002",
  };
  const api = appRouter.createCaller({
    user: null,
    req,
    res: {
      cookie: (key: string, value: string) => {
        req.headers.cookie = `${key}=${value}`;
      },
      clearCookie() {},
    },
  } as any);
  await mutate(() =>
    api.gym.login({ login: actor.login, password: actor.password })
  );
  return api;
}
const RealDate = globalThis.Date;
let clock: number | undefined;
globalThis.Date = new Proxy(RealDate, {
  construct(c, a) {
    return Reflect.construct(c, a.length ? a : [clock ?? RealDate.now()]);
  },
  get(c, k) {
    return k === "now" ? () => clock ?? RealDate.now() : Reflect.get(c, k);
  },
  apply() {
    return new RealDate(clock ?? RealDate.now()).toString();
  },
}) as DateConstructor;
const results: any = { member: "M10", checks: [], passed: false };
try {
  await guard();
  const member = t.members.find((m: any) => m.number === 10),
    owner = await client(t.admin),
    api = await client(member),
    before = await api.gym.profile({});
  const cfg = await owner.gym.nfc.configuration();
  const key = cfg.checkInUrl!.split("/").at(-1)!;
  const pending = await mutate(() =>
    api.gym.nfc.prepare({ action: "check-in", key })
  );
  assert.ok(pending.token);
  clock = RealDate.now() + 6 * 60_000;
  await assert.rejects(
    mutate(() => api.gym.nfc.confirm({ token: pending.token! })),
    (e: any) => e.code === "CONFLICT"
  );
  assert.deepEqual((await api.gym.profile({})).visits, before.visits);
  results.checks.push({
    scenario: "M10 expired NFC confirmation",
    expected: "Six-minute-old confirmation rejected; no new visit",
    observed: "CONFLICT and attendance unchanged",
    status: "PASS",
  });
  clock = undefined;
  const rotatePending = await mutate(() =>
    api.gym.nfc.prepare({ action: "check-in", key })
  );
  const rotated = await mutate(() =>
    owner.gym.nfc.rotate({ action: "check-in" })
  );
  assert.notEqual(rotated.checkInUrl, cfg.checkInUrl);
  assert.equal(rotated.checkOutUrl, cfg.checkOutUrl);
  await assert.rejects(
    mutate(() => api.gym.nfc.confirm({ token: rotatePending.token! })),
    (e: any) => e.code === "FORBIDDEN"
  );
  await assert.rejects(
    mutate(() => api.gym.nfc.prepare({ action: "check-in", key })),
    (e: any) => e.code === "FORBIDDEN"
  );
  assert.deepEqual((await api.gym.profile({})).visits, before.visits);
  results.checks.push({
    scenario: "M10 tag rotation",
    expected:
      "Old URL and pending confirmation rejected; checkout tag unchanged",
    observed:
      "Both FORBIDDEN; separate checkout key unchanged; attendance unchanged",
    status: "PASS",
  });
  clock = RealDate.now() + 13 * 60 * 60_000;
  assert.equal(await api.gym.session(), null);
  await assert.rejects(
    mutate(() => api.gym.saveWeight({ measuredOn: t.signupDay, kg: 70 })),
    (e: any) => e.code === "UNAUTHORIZED"
  );
  results.checks.push({
    scenario: "M10 session expiry",
    expected:
      "After 13 hours the 12-hour session is unauthenticated and writes are rejected",
    observed: "Session null and UNAUTHORIZED without a weigh-in",
    status: "PASS",
  });
  results.passed = true;
} finally {
  globalThis.Date = RealDate;
  await db.end();
  writeFileSync(
    ".local/prelaunch-qa/expiry-results.json",
    JSON.stringify(results, null, 2)
  );
}
console.log(
  JSON.stringify({ passed: results.passed, checks: results.checks.length })
);
process.exit(0);
