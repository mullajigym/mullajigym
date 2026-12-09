import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { randomUUID, randomBytes, scryptSync } from "node:crypto";
import { writeFile } from "node:fs/promises";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw Error("Fictional loopback policy QA only");
const pool = new Pool({ connectionString: url.toString() }),
  base = "http://localhost:4120";
after(async () => {
  if (process.env.POLICY_UI_FIXTURES_PATH)
    await writeFile(
      process.env.POLICY_UI_FIXTURES_PATH,
      JSON.stringify(await Promise.all([fixture(), fixture(), fixture()]))
    );
  await pool.end();
});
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
    cookies: response.headers.getSetCookie(),
  };
}
async function fixture() {
  const login = "attendance-qa-policy-" + randomUUID(),
    password = "Fictional-Policy!2026",
    salt = randomBytes(16).toString("hex");
  const phone = String(
    7000000000 +
      (Number.parseInt(randomBytes(4).toString("hex"), 16) % 1000000000)
  );
  const member = (
    await pool.query(
      "INSERT INTO gym_members(name,phone,joined_on,first_due_on,active) VALUES($1,$2,current_date,current_date,true) RETURNING id",
      ["Fictional " + login, phone]
    )
  ).rows[0];
  await pool.query(
    "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES($1,$2,$3,'member',$4)",
    [
      "Fictional " + login,
      login,
      "scrypt:" + salt + ":" + scryptSync(password, salt, 64).toString("hex"),
      member.id,
    ]
  );
  const auth = await call(null, "/auth/login", "POST", {
    username: login,
    password,
  });
  assert.equal(auth.status, 200);
  return {
    login,
    password,
    member: member.id,
    csrf: auth.data.csrf,
    cookie: auth.cookies.map(c => c.split(";")[0]).join("; "),
  };
}
const iso = n => new Date(n).toISOString();
const event = (at = Date.now(), extra = {}) => ({
  id: randomUUID(),
  source: "MANUAL",
  action: "check-in",
  recordedAt: iso(at),
  expectedOpenId: null,
  expectedLatestId: null,
  autoCheckoutMinutes: 90,
  ...extra,
});
const save = (a, e) => call(a, "/club/attendance/events", "POST", e);
const assertOK = r => assert.equal(r.status, 200, JSON.stringify(r.data));
test("server closes a persisted overdue visit at exactly ninety minutes, without another phone action", async () => {
  const a = await fixture(),
    arrival = event(Date.now() - 91 * 60000),
    checkIn = await save(a, arrival);
  assertOK(checkIn);
  const due = iso(Date.parse(arrival.recordedAt) + 90 * 60000);
  const state = await call(a, "/state");
  assertOK(state);
  assert.equal(state.data.club.visits[0].checkOut, due);
  assert.equal(state.data.club.visits[0].automaticCheckout, true);
  const auto = {
    id: randomUUID(),
    source: "AUTO",
    action: "check-out",
    recordedAt: due,
    expectedOpenId: null,
    expectedLatestId: null,
    parentId: arrival.id,
  };
  assertOK(await save(a, auto));
  const repeated = await save(a, auto);
  assertOK(repeated);
  assert.equal(repeated.data.repeated, true);
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int n FROM gym_visits WHERE member_id=$1",
        [a.member]
      )
    ).rows[0].n,
    1
  );
  assert.equal(
    (
      await save(
        a,
        event(Date.now(), { expectedLatestId: checkIn.data.visit.id })
      )
    ).status,
    409
  );
});
test("a genuine earlier offline checkout supersedes only this visit's automatic deadline", async () => {
  const a = await fixture(),
    arrival = event(Date.now() - 95 * 60000);
  assertOK(await save(a, arrival));
  assertOK(await call(a, "/state"));
  const early = {
    id: randomUUID(),
    source: "MANUAL",
    action: "check-out",
    recordedAt: iso(Date.parse(arrival.recordedAt) + 20 * 60000),
    expectedOpenId: null,
    expectedLatestId: null,
    parentId: arrival.id,
  };
  const checked = await save(a, early);
  assertOK(checked);
  assert.equal(checked.data.visit.checkOut, early.recordedAt);
  const auto = {
    ...early,
    id: randomUUID(),
    source: "AUTO",
    recordedAt: iso(Date.parse(arrival.recordedAt) + 90 * 60000),
  };
  const repeat = await save(a, auto);
  assertOK(repeat);
  assert.equal(repeat.data.visit.checkOut, early.recordedAt);
  assert.equal(
    (await call(a, "/state")).data.club.visits[0].automaticCheckout,
    false
  );
});
test("forged automatic times and another member's parent cannot close a visit", async () => {
  const a = await fixture(),
    b = await fixture(),
    arrival = event(Date.now() - 5 * 60000);
  assertOK(await save(a, arrival));
  const forged = {
    id: randomUUID(),
    source: "AUTO",
    action: "check-out",
    recordedAt: iso(Date.now()),
    expectedOpenId: null,
    expectedLatestId: null,
    parentId: arrival.id,
  };
  assert.equal((await save(a, forged)).status, 409);
  assert.equal((await save(b, forged)).status, 409);
  assert.equal((await call(a, "/state")).data.club.visits[0].checkOut, null);
});
test("an offline checkout cannot overwrite an administrator-confirmed correction", async () => {
  const a = await fixture(),
    arrival = event(Date.now() - 95 * 60000);
  assertOK(await save(a, arrival));
  const state = await call(a, "/state");
  assertOK(state);
  const visit = state.data.club.visits[0],
    actor = (
      await pool.query(
        "SELECT id FROM gym_accounts WHERE login='integration-owner' AND role='admin'"
      )
    ).rows[0];
  await pool.query(
    "INSERT INTO gym_visit_corrections(visit_id,previous_check_out,corrected_check_out,reason,corrected_by,corrected_at) VALUES($1,$2,$2,'Fictional administrator confirmed departure',$3,now())",
    [visit.id, visit.checkOut, actor.id]
  );
  const early = {
    id: randomUUID(),
    source: "MANUAL",
    action: "check-out",
    recordedAt: iso(Date.parse(arrival.recordedAt) + 20 * 60000),
    expectedOpenId: null,
    expectedLatestId: null,
    parentId: arrival.id,
  };
  assert.equal((await save(a, early)).status, 409);
  assert.equal(
    (await call(a, "/state")).data.club.visits[0].checkOut,
    visit.checkOut
  );
});
test("daily limit survives sign-out/new sessions and still permits the next India-calendar day", async () => {
  const a = await fixture(),
    yesterday = event(Date.now() - 86400000 - 95 * 60000);
  assertOK(await save(a, yesterday));
  assertOK(await call(a, "/state"));
  const prior = (await call(a, "/state")).data.club.visits[0];
  const today = await save(
    a,
    event(Date.now() - 3 * 60000, { expectedLatestId: prior.id })
  );
  assertOK(today);
  const out = {
    id: randomUUID(),
    source: "MANUAL",
    action: "check-out",
    recordedAt: iso(Date.now()),
    expectedLatestId: today.data.visit.id,
    expectedOpenId: today.data.visit.id,
  };
  assertOK(await save(a, out));
  const r = await save(
    a,
    event(Date.now(), { expectedLatestId: today.data.visit.id })
  );
  assert.equal(r.status, 409);
  assert.match(r.data.error, /already recorded today/i);
});
test("old open visits are not retroactively auto-closed", async () => {
  const a = await fixture();
  const visit = (
    await pool.query(
      "INSERT INTO gym_visits(member_id,check_in,open_member_id) VALUES($1,now()-interval '4 hours',$1) RETURNING id",
      [a.member]
    )
  ).rows[0];
  const state = await call(a, "/state");
  assertOK(state);
  assert.equal(state.data.club.visits[0].id, visit.id);
  assert.equal(state.data.club.visits[0].checkOut, null);
  assert.equal(state.data.club.visits[0].autoCheckoutAt, undefined);
});
test("older APK check-ins also receive the server policy without a new client flag", async () => {
  const a = await fixture(),
    arrival = event(Date.now() - 91 * 60000);
  delete arrival.autoCheckoutMinutes;
  assertOK(await save(a, arrival));
  const state = await call(a, "/state");
  assertOK(state);
  assert.equal(
    state.data.club.visits[0].checkOut,
    iso(Date.parse(arrival.recordedAt) + 90 * 60000)
  );
});
test("the retained NFC engine schedules ninety minutes and rejects a second session today", async () => {
  const a = await fixture(),
    key = (
      await pool.query(
        "SELECT check_in_key FROM gym_attendance_tags WHERE id=1"
      )
    ).rows[0].check_in_key;
  const prepared = await call(a, "/club/nfc/prepare", "POST", { key });
  assertOK(prepared);
  assertOK(
    await call(a, "/club/nfc/confirm", "POST", {
      token: prepared.data.token,
      action: "check-in",
    })
  );
  const state = await call(a, "/state");
  assertOK(state);
  const visit = state.data.club.visits[0];
  assert.equal(
    visit.autoCheckoutAt,
    iso(Date.parse(visit.checkIn) + 90 * 60000)
  );
  const out = await call(a, "/club/nfc/prepare", "POST", { key });
  assert.equal(out.data.action, "check-out");
  assertOK(
    await call(a, "/club/nfc/confirm", "POST", {
      token: out.data.token,
      action: "check-out",
    })
  );
  const again = await call(a, "/club/nfc/prepare", "POST", { key });
  assertOK(again);
  assert.equal(
    (
      await call(a, "/club/nfc/confirm", "POST", {
        token: again.data.token,
        action: "check-in",
      })
    ).status,
    409
  );
});
