import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, scryptSync } from "node:crypto";
import { Pool } from "pg";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw new Error("Fictional loopback attendance QA only.");
const pool = new Pool({ connectionString: url.toString() }),
  base = "http://localhost:4120",
  name = "attendance-qa-" + Date.now();
let a, b, tagKey, first, second, financial;
async function call(account, path, method = "GET", body) {
  const response = await fetch(base + "/api/member-app" + path, {
    method,
    headers: {
      Origin: base,
      "Content-Type": "application/json",
      ...(account
        ? { Cookie: account.cookie, "X-CSRF-Token": account.csrf }
        : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers
      .getSetCookie()
      .map(v => v.split(";")[0])
      .join("; "),
  };
}
async function fixture(suffix) {
  const member = (
    await pool.query(
      "INSERT INTO gym_members(name,phone,joined_on,first_due_on,active) VALUES($1,$2,current_date,current_date,true) RETURNING id",
      ["Fictional attendance " + suffix, "+91" + Date.now().toString().slice(-9) + (suffix === "a" ? "1" : "2")]
    )
  ).rows[0];
  const salt = randomBytes(16).toString("hex"),
    password = "Fictional-only-attendance!",
    hash =
      "scrypt:" + salt + ":" + scryptSync(password, salt, 64).toString("hex");
  const account = (
    await pool.query(
      "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES($1,$1,$2,'member',$3) RETURNING id",
      [name + suffix, hash, member.id]
    )
  ).rows[0];
  const login = await call(null, "/auth/login", "POST", {
    username: name + suffix,
    password,
  });
  assert.equal(login.status, 200);
  return {
    id: account.id,
    member: member.id,
    csrf: login.data.csrf,
    cookie: login.cookie,
  };
}
function event(extra = {}) {
  return {
    id: randomUUID(),
    action: "check-in",
    source: "MANUAL",
    recordedAt: new Date(Date.now() - 2 * 3600000).toISOString(),
    expectedLatestId: null,
    expectedOpenId: null,
    ...extra,
  };
}
const save = (account, value) =>
  call(account, "/club/attendance/events", "POST", value);
const totals = async () =>
  (
    await pool.query(
      "SELECT (SELECT COALESCE(sum(amount),0) FROM gym_charges)::text billed,(SELECT COALESCE(sum(amount),0) FROM gym_payments)::text paid,(SELECT count(*) FROM gym_allocations)::text allocations"
    )
  ).rows[0];
before(async () => {
  a = await fixture("a");
  b = await fixture("b");
  tagKey = (
    await pool.query("SELECT check_in_key FROM gym_attendance_tags WHERE id=1")
  ).rows[0].check_in_key;
  financial = await totals();
});
after(async () => pool.end());
test("manual offline arrival uploads automatically with its original captured time", async () => {
  first = event();
  const response = await save(a, first);
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.visit.checkIn, first.recordedAt);
  first.result = response.data;
});
test("lost-response retry returns same visit without inserting duplicates", async () => {
  const { result, ...value } = first,
    response = await save(a, value);
  assert.equal(response.status, 200);
  assert.equal(response.data.repeated, true);
  assert.equal(response.data.visit.id, result.visit.id);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM gym_visits WHERE member_id=$1",
        [a.member]
      )
    ).rows[0].n,
    1
  );
});
test("changed retry payload cannot mutate the recorded event", async () => {
  const { result, ...value } = first;
  assert.equal(
    (await save(a, { ...value, recordedAt: new Date().toISOString() })).status,
    409
  );
});
test("NFC offline departure links to the queued arrival and preserves time", async () => {
  second = event({
    action: "check-out",
    source: "NFC",
    tagKey,
    parentId: first.id,
    recordedAt: new Date(Date.now() - 3600000).toISOString(),
  });
  const response = await save(a, second);
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.visit.id, first.result.visit.id);
  assert.equal(response.data.visit.checkOut, second.recordedAt);
});
test("departure retries remain idempotent", async () => {
  const response = await save(a, second);
  assert.equal(response.status, 200);
  assert.equal(response.data.repeated, true);
});
test("account-selected identity and missing NFC proof are rejected", async () => {
  assert.equal((await save(a, event({ memberId: b.member }))).status, 400);
  assert.equal((await save(a, event({ source: "NFC" }))).status, 400);
});
test("cross-account parent cannot close someone else's attendance", async () => {
  assert.equal(
    (await save(b, event({ action: "check-out", parentId: first.id }))).status,
    409
  );
});
test("foreign and replaced tag keys are rejected", async () => {
  assert.equal(
    (await save(b, event({ source: "NFC", tagKey: "0".repeat(64) }))).status,
    409
  );
});
test("clock ahead and events beyond retention window require review", async () => {
  assert.equal(
    (
      await save(
        b,
        event({ recordedAt: new Date(Date.now() + 600000).toISOString() })
      )
    ).status,
    409
  );
  assert.equal(
    (
      await save(
        b,
        event({
          recordedAt: new Date(Date.now() - 32 * 86400000).toISOString(),
        })
      )
    ).status,
    409
  );
});
test("overlapping historical visits are not inserted", async () => {
  assert.equal(
    (await save(a, event({ expectedLatestId: first.result.visit.id }))).status,
    409
  );
});
test("concurrent manual/NFC arrivals record exactly one visit", async () => {
  const responses = await Promise.all([
    save(b, event()),
    save(b, event({ source: "NFC", tagKey })),
  ]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM gym_visits WHERE member_id=$1",
        [b.member]
      )
    ).rows[0].n,
    1
  );
});
test("inactive members and anonymous callers cannot upload attendance", async () => {
  await pool.query("UPDATE gym_members SET active=false WHERE id=$1", [
    b.member,
  ]);
  try {
    assert.equal((await save(b, event())).status, 403);
  } finally {
    await pool.query("UPDATE gym_members SET active=true WHERE id=$1", [
      b.member,
    ]);
  }
  assert.equal((await save(null, event())).status, 401);
});
test("member view labels capture source, keeps account isolation and preserves fee ledger", async () => {
  const state = await call(a, "/state");
  assert.equal(state.status, 200);
  assert.equal(state.data.club.visits.length, 1);
  assert.equal(state.data.club.visits[0].source, "NFC");
  assert.deepEqual(await totals(), financial);
});
