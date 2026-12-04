// Benign regression through intended app procedures, restricted to a local test DB.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { Pool } from "pg";
import { appRouter } from "../server/routers";
import { newToken, tokenHash, SESSION_COOKIE } from "../server/gym/auth";
import { closeDb } from "../server/postgres/db";
import { istDay, monthDue, weekStart } from "../shared/gym";
const url = new URL(process.env.PG_TEST_DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5439" ||
  url.pathname !== "/gymflow_hosting_test"
)
  throw Error("Refused non-isolated PostgreSQL test target.");
process.env.DATABASE_URL = url.toString();
process.env.APP_ORIGIN = "http://127.0.0.1:3004";
process.env.GYMFLOW_ISOLATED_TEST_ENV = "0";
const pool = new Pool({ connectionString: url.toString(), max: 3 });
const checks: string[] = [];
const pass = (s: string) => {
  checks.push(s);
  console.log("PASS " + s);
};
async function target() {
  const {
    rows: [x],
  } = await pool.query(
    "SELECT current_database() db,inet_server_addr() host,inet_server_port() port,(SELECT gym_name FROM gym_settings WHERE id=1) marker"
  );
  assert.equal(x.db, "gymflow_hosting_test");
  assert.equal(x.host, "127.0.0.1");
  assert.equal(x.port, 5439);
  assert.equal(x.marker, "FICTIONAL HOSTING QA ONLY");
}
function caller(token?: string, origin = "http://127.0.0.1:3004") {
  const cookies: { name: string; value: string }[] = [];
  return {
    cookies,
    api: appRouter.createCaller({
      user: null,
      req: {
        headers: { cookie: token ? `${SESSION_COOKIE}=${token}` : "", origin },
        secure: false,
        protocol: "http",
        ip: "hosting-fictional-qa",
        get: () => "127.0.0.1:3004",
      },
      res: {
        cookie: (name: string, value: string) => cookies.push({ name, value }),
        clearCookie() {},
      },
    } as any).gym,
  };
}
async function actor(id: number) {
  const token = newToken();
  await target();
  await pool.query(
    "INSERT INTO gym_sessions (token_hash,account_id,expires_at) VALUES ($1,$2,'2099-01-01T00:00:00Z')",
    [tokenHash(token), id]
  );
  return caller(token).api;
}
const NativeDate = Date;
async function at<T>(when: string, fn: () => Promise<T>): Promise<T> {
  const millis = NativeDate.parse(when);
  class Clock extends NativeDate {
    constructor(...args: any[]) {
      if (!args.length) super(millis);
      else super(...(args as [any]));
    }
    static now() {
      return millis;
    }
  }
  globalThis.Date = Clock as DateConstructor;
  try {
    return await fn();
  } finally {
    globalThis.Date = NativeDate;
  }
}
try {
  await target();
  pass(
    "Database identity, loopback port and fictional marker asserted before mutations"
  );
  const { rows: staff } = await pool.query(
    "SELECT id,role FROM gym_accounts WHERE member_id IS NULL"
  );
  const admin = await actor(staff.find(x => x.role === "admin")!.id),
    desk = await actor(staff.find(x => x.role === "frontdesk")!.id);
  const { rows: oldMembers } = await pool.query(
    "SELECT id,name FROM gym_members"
  );
  if (oldMembers.some(m => !m.name.startsWith("FICTIONAL Hosting ")))
    throw Error("Unexpected records in QA database; refusing fixture cleanup.");
  for (const m of oldMembers) {
    await target();
    const preview = await admin.management.previewAction({
      entityType: "member",
      entityId: m.id,
      action: "delete",
    });
    assert(preview.allowed);
    await admin.management.confirmAction({
      token: preview.token,
      confirmName: preview.name,
    });
  }
  const { rows: oldExpenses } = await pool.query(
    "SELECT id,description FROM gym_expenses"
  );
  for (const e of oldExpenses) {
    assert.equal(e.description, "Fictional expense for boundary regression");
    await target();
    const preview = await admin.management.previewAction({
      entityType: "expense",
      entityId: e.id,
      action: "delete",
    });
    assert(preview.allowed);
    await admin.management.confirmAction({
      token: preview.token,
      confirmName: preview.name,
    });
  }
  const today = istDay(),
    month = today.slice(0, 7),
    next = monthDue(today, 1),
    prefix = randomBytes(4).toString("hex"),
    password = "Fictional!" + randomBytes(10).toString("hex");
  await target();
  await admin.saveFees({ joiningFee: 250000, monthlyFee: 30000 });
  const a = await admin.addMember({
    name: `FICTIONAL Hosting A ${prefix}`,
    phone:
      "99000" + parseInt(prefix, 16).toString().padStart(10, "0").slice(0, 10),
    joinedOn: today,
    firstDueOn: today,
    login: `fictional-a-${prefix}@example.invalid`,
    password,
    isTest: true,
  });
  const b = await admin.addMember({
    name: `FICTIONAL Hosting B ${prefix}`,
    phone:
      "98000" + parseInt(prefix, 16).toString().padStart(10, "0").slice(0, 10),
    joinedOn: today,
    firstDueOn: today,
    login: `fictional-b-${prefix}@example.invalid`,
    password,
    isTest: true,
  });
  const { rows: accounts } = await pool.query(
    "SELECT id,member_id,login FROM gym_accounts WHERE member_id=ANY($1::int[])",
    [[a.id, b.id]]
  );
  const aa = accounts.find(x => x.member_id === a.id)!,
    bb = accounts.find(x => x.member_id === b.id)!;
  const memberA = await actor(aa.id),
    memberB = await actor(bb.id);
  const login = caller();
  await login.api.login({ login: bb.login, password });
  assert(login.cookies.some(x => x.name === SESSION_COOKIE));
  await assert.rejects(desk.settings());
  await assert.rejects(memberB.members());
  await assert.rejects(memberB.profile({ memberId: a.id }));
  pass(
    "Admin, front desk and two marked fictional members; temporary login and role/private access"
  );
  let p = await admin.profile({ memberId: a.id });
  assert.equal(p.fees.outstanding, 250000);
  assert.equal(p.fees.charges.length, 1);
  assert.equal(p.fees.nextMonthlyDueOn, next);
  await target();
  await admin.recordPayment({
    memberId: a.id,
    amount: 250000,
    method: "Cash",
    note: "FICTIONAL signup",
  });
  p = await admin.profile({ memberId: a.id });
  assert.equal(p.fees.outstanding, 0);
  const receiptBefore = JSON.stringify(p.fees.payments),
    chargesBefore = JSON.stringify(p.fees.charges);
  await at(`${next}T12:00:00+05:30`, async () => {
    await Promise.all([admin.generateDues(), admin.generateDues()]);
    const x = await admin.profile({ memberId: a.id });
    assert.equal(x.fees.charges.filter(c => c.kind === "monthly").length, 1);
    assert.equal(x.fees.outstanding, 30000);
  });
  await admin.saveFees({ joiningFee: 300000, monthlyFee: 40000 });
  p = await admin.profile({ memberId: a.id });
  assert.equal(JSON.stringify(p.fees.payments), receiptBefore);
  assert.equal(
    JSON.stringify(p.fees.charges.filter(c => c.kind === "joining")),
    chargesBefore
  );
  await admin.saveFees({ joiningFee: 250000, monthlyFee: 30000 });
  pass(
    "Joining includes first month; paid signup clears balance; one next-month due; fee changes preserve receipts and dues"
  );
  await target();
  const config = await admin.nfc.configure({
    origin: "https://fictional-gym.example",
  });
  const key = new URL(config.attendanceUrl!).pathname.split("/").at(-1)!;
  const prep = await memberA.nfc.prepare({ key });
  assert.equal(prep.validAction, "check-in");
  assert.equal(
    (
      await pool.query(
        "SELECT COUNT(*)::int n FROM gym_visits WHERE member_id=$1",
        [a.id]
      )
    ).rows[0].n,
    0
  );
  const simultaneous = await Promise.all([
    memberA.nfc.confirm({ token: prep.token, action: "check-in" }),
    memberA.nfc.confirm({ token: prep.token, action: "check-in" }),
  ]);
  assert.equal(simultaneous[0].visitId, simultaneous[1].visitId);
  const checkIn = simultaneous[0].start;
  await at(
    new NativeDate(checkIn.getTime() + 55 * 60000).toISOString(),
    async () => {
      const out = await memberA.nfc.prepare({ key });
      assert.equal(out.validAction, "check-out");
      const done = await memberA.nfc.confirm({
        token: out.token,
        action: "check-out",
      });
      assert.equal(done.minutes, 55);
    }
  );
  const stale = await memberA.nfc.prepare({ key });
  await desk.checkIn({ memberId: a.id });
  await assert.rejects(
    memberA.nfc.confirm({ token: stale.token, action: "check-in" })
  );
  const {
    rows: [open],
  } = await pool.query(
    "SELECT id FROM gym_visits WHERE member_id=$1 AND check_out IS NULL",
    [a.id]
  );
  await desk.checkOut({ visitId: open.id });
  pass(
    "Single-tag preparation creates no visit; native row locks protect concurrent confirmation; 55-minute checkout; stale action rejected; desk fallback works"
  );
  await memberB.saveWeight({ measuredOn: today, kg: 72.25 });
  await memberB.saveWeight({ measuredOn: today, kg: 72.5 });
  assert.equal((await memberB.profile({})).weights.length, 1);
  const monday = weekStart(today),
    prev = monthDue(today, 0);
  const before = new NativeDate(`${monday}T12:00:00Z`);
  before.setUTCDate(before.getUTCDate() - 7);
  for (const w of [
    { performedOn: before.toISOString().slice(0, 10), weightKg: 50, reps: 8 },
    { performedOn: monday, weightKg: 55, reps: 10 },
  ])
    await memberB.saveWorkout({
      ...w,
      exercise: "Bench press",
      sets: 3,
      note: "Fictional private note",
    });
  const progress = await memberB.progress.report({
    view: "weekly",
    week: monday,
  });
  assert.equal(progress.exercises[0].percentChange, 37.5);
  await assert.rejects(desk.progress.report({ view: "weekly", week: monday }));
  assert.equal(
    (await memberA.progress.report({ view: "weekly", week: monday })).exercises
      .length,
    0
  );
  await admin.attendance({ month });
  await memberB.leaderboard({ month });
  await memberB.communityTraining({ month });
  pass(
    "PostgreSQL weekly weight upsert, +37.5% private progress, PR/leaderboard queries and IST visit-month SQL"
  );
  await target();
  await at("2026-01-31T23:59:59.999+05:30", () =>
    admin.recordPayment({
      memberId: b.id,
      amount: 12001,
      method: "UPI",
      note: "FICTIONAL IST January boundary",
    })
  );
  await at("2026-02-01T00:00:00+05:30", () =>
    admin.recordPayment({
      memberId: b.id,
      amount: 3499,
      method: "UPI",
      note: "FICTIONAL IST February boundary",
    })
  );
  const expense = {
    amount: 12345,
    spentOn: "2026-01-31",
    category: "Fictional QA",
    description: "Fictional expense for boundary regression",
    method: "Cash" as const,
    requestId: `hosting-expense-${prefix}`,
    isTest: true,
  };
  const ex = await admin.finances.addExpense(expense);
  const ex2 = await admin.finances.addExpense(expense);
  assert.equal(ex.id, ex2.id);
  const jan = await admin.finances.summary({ month: "2026-01" }),
    feb = await admin.finances.summary({ month: "2026-02" });
  assert.equal(jan.income, 12001);
  assert.equal(feb.income, 3499);
  assert.equal(jan.expenses, 12345);
  assert.equal(jan.totalSurplus, -344);
  pass(
    "Receipts counted once by IST payment month; partial balances, INR expenses and idempotent expense save"
  );
  const bBefore = JSON.stringify(await memberB.profile({}));
  await admin.management.archiveMember({ memberId: a.id });
  await admin.management.restoreMember({ memberId: a.id });
  const deletion = await admin.management.previewAction({
    entityType: "member",
    entityId: a.id,
    action: "delete",
  });
  assert(deletion.allowed);
  await admin.management.confirmAction({
    token: deletion.token,
    confirmName: deletion.name,
  });
  assert.equal(
    (
      await pool.query("SELECT COUNT(*)::int n FROM gym_members WHERE id=$1", [
        a.id,
      ])
    ).rows[0].n,
    0
  );
  assert.equal(JSON.stringify(await memberB.profile({})), bBefore);
  pass(
    "Archive/restore and atomic marked-test-member deletion preserve the other member and financial history"
  );
  const empty = await admin.finances.summary({ month: "2020-01" });
  assert.equal(empty.income, 0);
  assert.equal(empty.expenses, 0);
  assert.equal(empty.ledger.length, 0);
  pass("Empty ledger and zero totals");
  await assert.rejects(
    caller(undefined, "https://other.example").api.login({
      login: bb.login,
      password,
    })
  );
  pass("Unexpected frontend mutation origin rejected");
  writeFileSync(
    ".local/hosting-qa/member-preview.json",
    JSON.stringify({ login: bb.login, password, memberId: b.id }, null, 2)
  );
  writeFileSync(
    ".local/hosting-qa/regression-result.json",
    JSON.stringify(
      { checks, fictionalMembersRemaining: 1, liveMySqlAccessed: false },
      null,
      2
    )
  );
} finally {
  await pool.end();
  await closeDb();
}
