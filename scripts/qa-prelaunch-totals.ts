import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
const directory = ".local/prelaunch-qa",
  t = JSON.parse(readFileSync(`${directory}/target.json`, "utf8")),
  u = new URL(t.databaseUrl),
  phase = process.argv.includes("--before-delete") ? "before" : "after";
assert.equal(u.hostname, "127.0.0.1");
assert.equal(u.port, "3308");
assert.equal(u.pathname, `/${t.testDatabase}`);
assert.match(t.testDatabase, /^gymflow_qa_20261203_[a-f0-9]{8}$/);
const db = await mysql.createConnection({
  uri: t.databaseUrl,
  timezone: "Z",
  dateStrings: true,
});
try {
  const [[identity]]: any = await db.query(
    "SELECT DATABASE() db,(SELECT gym_name FROM gym_settings WHERE id=1) marker,(SELECT COUNT(*) FROM gym_members) members,(SELECT COUNT(*) FROM gym_accounts) accounts"
  );
  assert.equal(identity.db, t.testDatabase);
  assert.equal(identity.marker, t.marker);
  assert.equal(identity.members, phase === "before" ? 15 : 14);
  assert.equal(identity.accounts, phase === "before" ? 17 : 16);
  const [[totals]]: any = await db.query(
    `SELECT (SELECT COUNT(*) FROM gym_members) members,(SELECT COUNT(*) FROM gym_accounts) accounts,(SELECT COUNT(*) FROM gym_charges) charges,(SELECT COALESCE(SUM(amount),0) FROM gym_charges) billedPaise,(SELECT COUNT(*) FROM gym_payments) receipts,(SELECT COALESCE(SUM(amount),0) FROM gym_payments) receivedPaise,(SELECT COUNT(*) FROM gym_allocations) allocations,(SELECT COALESCE(SUM(amount),0) FROM gym_allocations) allocatedPaise,(SELECT COUNT(*) FROM gym_expenses) expenses,(SELECT COALESCE(SUM(amount),0) FROM gym_expenses) expensePaise,(SELECT COUNT(*) FROM gym_visits) visits,(SELECT COUNT(*) FROM gym_visits WHERE check_out IS NULL) openVisits,(SELECT COUNT(*) FROM gym_weights) weights,(SELECT COUNT(*) FROM gym_workouts) workouts,(SELECT COUNT(*) FROM gym_visit_corrections) checkoutCorrections,(SELECT COUNT(*) FROM gym_nfc_confirmations) nfcConfirmations`
  );
  for (const key of Object.keys(totals)) totals[key] = Number(totals[key]);
  const day = t.signupDay,
    month = day.slice(0, 7),
    [year, number] = month.split("-").map(Number),
    next = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
  const [[monthTotals]]: any = await db.execute(
    "SELECT COALESCE(SUM(amount),0) income,COUNT(*) receipts FROM gym_payments WHERE paid_at>=? AND paid_at<?",
    [
      new Date(`${month}-01T00:00:00+05:30`),
      new Date(`${next}-01T00:00:00+05:30`),
    ]
  );
  const [[due]]: any = await db.execute(
    "SELECT COALESCE(SUM(c.amount-COALESCE(a.paid,0)),0) AS outstanding FROM gym_charges c LEFT JOIN (SELECT charge_id,SUM(amount) paid FROM gym_allocations GROUP BY charge_id)a ON a.charge_id=c.id WHERE c.due_on<=?",
    [day]
  );
  totals.currentMonth = month;
  totals.currentIncomePaise = Number(monthTotals.income);
  totals.currentReceipts = Number(monthTotals.receipts);
  totals.currentOutstandingPaise = Number(due.outstanding);
  totals.totalUnpaidIssuedPaise = totals.billedPaise - totals.allocatedPaise;
  const otherIds = t.members
      .filter((m: any) => m.number !== 14)
      .map((m: any) => m.id),
    ids = otherIds.map(() => "?").join(","),
    snapshots: Record<string, any> = {};
  const selections: Record<string, string> = {
    members: `SELECT * FROM gym_members WHERE id IN (${ids}) ORDER BY id`,
    accounts: `SELECT * FROM gym_accounts WHERE member_id IN (${ids}) ORDER BY id`,
    charges: `SELECT * FROM gym_charges WHERE member_id IN (${ids}) ORDER BY id`,
    payments: `SELECT * FROM gym_payments WHERE member_id IN (${ids}) ORDER BY id`,
    allocations: `SELECT a.* FROM gym_allocations a JOIN gym_charges c ON c.id=a.charge_id WHERE c.member_id IN (${ids}) ORDER BY a.id`,
    visits: `SELECT * FROM gym_visits WHERE member_id IN (${ids}) ORDER BY id`,
    weights: `SELECT * FROM gym_weights WHERE member_id IN (${ids}) ORDER BY id`,
    workouts: `SELECT * FROM gym_workouts WHERE member_id IN (${ids}) ORDER BY id`,
    sessions: `SELECT s.* FROM gym_sessions s JOIN gym_accounts a ON a.id=s.account_id WHERE a.member_id IN (${ids}) ORDER BY s.token_hash`,
    nfcConfirmations: `SELECT * FROM gym_nfc_confirmations WHERE member_id IN (${ids}) ORDER BY token_hash`,
    archives: `SELECT * FROM gym_member_archives WHERE member_id IN (${ids}) ORDER BY member_id`,
    corrections: `SELECT c.* FROM gym_visit_corrections c JOIN gym_visits v ON v.id=c.visit_id WHERE v.member_id IN (${ids}) ORDER BY c.id`,
    designations: `SELECT * FROM gym_test_records WHERE entity_type='member' AND entity_id IN (${ids}) ORDER BY id`,
  };
  for (const [table, sql] of Object.entries(selections)) {
    const [rows]: any = await db.execute(sql, otherIds);
    snapshots[table] = {
      count: rows.length,
      hash: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    };
  }
  const [settings]: any = await db.query(
    "SELECT * FROM gym_settings ORDER BY id"
  );
  assert.equal(settings[0].joining_fee, 250000);
  assert.equal(settings[0].monthly_fee, 30000);
  const result: any = {
    phase,
    totals,
    other14: snapshots,
    settings: settings.map((s: any) => ({
      gymName: s.gym_name,
      joiningFee: s.joining_fee,
      monthlyFee: s.monthly_fee,
      openDays: s.open_days,
    })),
  };
  if (phase === "after") {
    assert.ok(existsSync(`${directory}/totals-before-delete.json`));
    const before = JSON.parse(
      readFileSync(`${directory}/totals-before-delete.json`, "utf8")
    );
    assert.deepEqual(
      snapshots,
      before.other14,
      "Deletion must leave all 14 other member records, accounts and sessions unchanged"
    );
    assert.deepEqual(result.settings, before.settings);
    result.other14Unchanged = true;
    result.delta = Object.fromEntries(
      Object.entries(totals)
        .filter(([, v]) => typeof v === "number")
        .map(([k, v]) => [k, (v as number) - before.totals[k]])
    );
    assert.equal(result.delta.receivedPaise, -250000);
    assert.equal(result.delta.currentIncomePaise, -250000);
    assert.equal(totals.openVisits, 0);
  }
  writeFileSync(
    `${directory}/totals-${phase}-delete.json`,
    JSON.stringify(result, null, 2)
  );
  console.log(
    JSON.stringify({
      phase,
      totals,
      other14Unchanged: result.other14Unchanged ?? "snapshot recorded",
    })
  );
} finally {
  await db.end();
}
