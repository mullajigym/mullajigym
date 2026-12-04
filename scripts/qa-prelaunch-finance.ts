// Benign finance workflow checks for the separately provisioned 15-member QA
// cohort. This runner never loads .env or creates/imports/resets any account.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { sql } from "drizzle-orm";
import { firstMonthlyDue, istDay, monthDue } from "../shared/gym";

if (!process.argv.includes("--run-isolated-finance")) {
  throw Error(
    "Pass --run-isolated-finance only after provisioning the 15-member QA target."
  );
}
const target = JSON.parse(
  readFileSync(".local/prelaunch-qa/target.json", "utf8")
);
const targetUrl = new URL(target.databaseUrl);
assert.ok(["127.0.0.1", "localhost"].includes(targetUrl.hostname));
assert.match(target.testDatabase, /^gymflow_qa_[a-z0-9_]+$/);
assert.equal(targetUrl.pathname, `/${target.testDatabase}`);
assert.equal(target.members.length, 15);
assert.equal(
  new Set(target.members.map((person: any) => person.number)).size,
  15
);
assert.ok(
  target.members.every((person: any) => /fictional/i.test(person.name))
);
process.env.DATABASE_URL = target.databaseUrl;
process.env.GYMFLOW_LOCAL_PREVIEW = "0";
const { appRouter } = await import("../server/routers");
const { database, SESSION_COOKIE } = await import("../server/gym/auth");
const db = await database();
const connection = await mysql.createConnection({
  uri: target.databaseUrl,
  timezone: "Z",
  dateStrings: true,
});
const RealDate = globalThis.Date;
let controlledTime: number | null = null;
let targetAssertions = 0;
let currentCheck: any = null;
const report: any = {
  phase: "finance",
  runId: target.runId,
  testDatabase: target.testDatabase,
  startedAt: new RealDate().toISOString(),
  checks: [],
  fixtureControls: [],
  passed: false,
};

function clock(instant: string | null) {
  controlledTime = instant === null ? null : RealDate.parse(instant);
  if (controlledTime === null) {
    globalThis.Date = RealDate;
    return;
  }
  class ControlledDate extends RealDate {
    constructor(...args: any[]) {
      if (!args.length) super(controlledTime!);
      else if (args.length === 1) super(args[0]);
      else
        super(
          args[0],
          args[1],
          args[2] ?? 1,
          args[3] ?? 0,
          args[4] ?? 0,
          args[5] ?? 0,
          args[6] ?? 0
        );
    }
    static now() {
      return controlledTime!;
    }
  }
  globalThis.Date = ControlledDate as DateConstructor;
}
async function assertTarget() {
  assert.equal(process.env.DATABASE_URL, target.databaseUrl);
  const [selected]: any = await connection.query(
    "SELECT DATABASE() AS selectedDatabase"
  );
  assert.equal(selected[0].selectedDatabase, target.testDatabase);
  const [poolSelected]: any = await db.execute(
    sql`SELECT DATABASE() AS selectedDatabase`
  );
  assert.equal(poolSelected[0].selectedDatabase, target.testDatabase);
  const [settings]: any = await connection.query(
    "SELECT gym_name FROM gym_settings WHERE id=1"
  );
  assert.equal(settings[0]?.gym_name, target.marker);
  const [members]: any = await connection.query(
    "SELECT id,name FROM gym_members ORDER BY id"
  );
  const [accounts]: any = await connection.query(
    "SELECT id,role,login,member_id FROM gym_accounts ORDER BY id"
  );
  assert.equal(members.length, 15);
  assert.equal(accounts.length, 17);
  assert.deepEqual(
    members.map((row: any) => row.id),
    target.members
      .map((person: any) => person.id)
      .sort((a: number, b: number) => a - b)
  );
  assert.ok(members.every((row: any) => /fictional/i.test(row.name)));
  assert.equal(accounts.filter((row: any) => row.role === "member").length, 15);
  assert.equal(
    accounts.find((row: any) => row.id === target.admin.id)?.role,
    "admin"
  );
  assert.equal(
    accounts.find((row: any) => row.id === target.desk.id)?.role,
    "frontdesk"
  );
  targetAssertions++;
}
async function mutate<T>(operation: () => Promise<T>): Promise<T> {
  await assertTarget();
  return operation();
}
function caller(token = "", cookies?: { name: string; value: string }[]) {
  return appRouter.createCaller({
    user: null,
    req: {
      headers: { cookie: token ? `${SESSION_COOKIE}=${token}` : "" },
      protocol: "http",
      ip: `finance-${target.runId}`,
      get: () => new URL(target.baseUrl).host,
    },
    res: {
      cookie(name: string, value: string) {
        cookies?.push({ name, value });
      },
      clearCookie() {},
    },
  } as any);
}
async function signIn(account: any) {
  const cookies: { name: string; value: string }[] = [];
  await mutate(() =>
    caller("", cookies).gym.login({
      login: account.login,
      password: account.password || target.password,
    })
  );
  const token = cookies.find(cookie => cookie.name === SESSION_COOKIE)?.value;
  assert.ok(token);
  const api = caller(token);
  assert.equal((await api.gym.session())?.id, account.id ?? account.accountId);
  return api;
}
async function check(
  member: string,
  scenario: string,
  expected: unknown,
  operation: () => Promise<unknown>
) {
  currentCheck = { member, scenario, expected };
  const observed = await operation();
  assert.deepEqual(observed, expected, scenario);
  report.checks.push({ ...currentCheck, observed, status: "Passed" });
  currentCheck = null;
}
function person(number: number) {
  const found = target.members.find((value: any) => value.number === number);
  assert.ok(found);
  return found;
}
async function profile(api: any, number: number) {
  return api.gym.profile({ memberId: person(number).id });
}
async function ledgerFingerprint() {
  const result: Record<string, string> = {};
  for (const table of ["gym_charges", "gym_payments", "gym_allocations"]) {
    const [rows] = await connection.query(
      `SELECT * FROM \`${table}\` ORDER BY id`
    );
    result[table] = createHash("sha256")
      .update(JSON.stringify(rows))
      .digest("hex");
  }
  return result;
}
async function tableTotals() {
  const [rows]: any = await connection.query(
    "SELECT (SELECT COUNT(*) FROM gym_members) AS members,(SELECT COUNT(*) FROM gym_accounts) AS accounts,(SELECT COUNT(*) FROM gym_charges) AS charges,(SELECT COALESCE(SUM(amount),0) FROM gym_charges) AS billedPaise,(SELECT COUNT(*) FROM gym_payments) AS receipts,(SELECT COALESCE(SUM(amount),0) FROM gym_payments) AS receivedPaise,(SELECT COALESCE(SUM(amount),0) FROM gym_allocations) AS allocatedPaise,(SELECT COUNT(*) FROM gym_expenses) AS expenses,(SELECT COALESCE(SUM(amount),0) FROM gym_expenses) AS expensePaise"
  );
  return Object.fromEntries(
    Object.entries(rows[0]).map(([key, value]) => [key, Number(value)])
  );
}

let admin: Awaited<ReturnType<typeof signIn>> | undefined;
let originalFees:
  | { joiningFee: number | null; monthlyFee: number | null }
  | undefined;
try {
  await assertTarget();
  report.before = await tableTotals();
  admin = await signIn(target.admin);
  const settings = await admin.gym.settings();
  originalFees = {
    joiningFee: settings.joiningFee,
    monthlyFee: settings.monthlyFee,
  };
  assert.deepEqual(originalFees, { joiningFee: 250000, monthlyFee: 30000 });
  assert.equal(istDay(), target.signupDay);

  await check(
    "M04",
    "Signup includes the first month and shows the next monthly date separately",
    {
      joiningCharges: 1,
      monthlyCharges: 0,
      dueNow: 250000,
      nextMonthly: firstMonthlyDue(person(4).joinedOn, person(4).firstDueOn),
    },
    async () => {
      const value = await profile(admin, 4);
      return {
        joiningCharges: value.fees.charges.filter(
          (row: any) => row.kind === "joining"
        ).length,
        monthlyCharges: value.fees.charges.filter(
          (row: any) => row.kind === "monthly"
        ).length,
        dueNow: value.fees.outstanding,
        nextMonthly: value.fees.nextMonthlyDueOn,
      };
    }
  );
  await mutate(() =>
    admin!.gym.recordPayment({
      memberId: person(4).id,
      amount: 250000,
      method: "UPI",
      note: `FICTIONAL QA M04 full joining ${target.runId}`,
    })
  );
  await check(
    "M04",
    "Paying the joining amount clears currently outstanding fees",
    { paid: 250000, dueNow: 0, credit: 0 },
    async () => {
      const value = await profile(admin, 4);
      return {
        paid: value.fees.totalPaid,
        dueNow: value.fees.outstanding,
        credit: value.fees.credit,
      };
    }
  );

  await mutate(() =>
    admin!.gym.recordPayment({
      memberId: person(5).id,
      amount: 100000,
      method: "Cash",
      note: `FICTIONAL QA M05 partial ${target.runId}`,
    })
  );
  await check(
    "M05",
    "A partial joining payment leaves the correct balance and receipt",
    { paid: 100000, dueNow: 150000, receipts: 1 },
    async () => {
      const value = await profile(admin, 5);
      return {
        paid: value.fees.totalPaid,
        dueNow: value.fees.outstanding,
        receipts: value.fees.payments.length,
      };
    }
  );
  await mutate(() =>
    admin!.gym.recordPayment({
      memberId: person(6).id,
      amount: 250000,
      method: "Bank transfer",
      note: `FICTIONAL QA M06 joining settled ${target.runId}`,
    })
  );
  await check(
    "M06",
    "The backdated member keeps an overdue monthly amount after joining is paid",
    {
      joiningRemaining: 0,
      monthlyRemaining: 30000,
      status: "Overdue",
      dueNow: 30000,
    },
    async () => {
      const value = await profile(admin, 6);
      return {
        joiningRemaining: value.fees.charges
          .filter((row: any) => row.kind === "joining")
          .reduce((sum: number, row: any) => sum + row.remaining, 0),
        monthlyRemaining: value.fees.charges
          .filter((row: any) => row.kind === "monthly")
          .reduce((sum: number, row: any) => sum + row.remaining, 0),
        status: value.fees.status,
        dueNow: value.fees.outstanding,
      };
    }
  );

  await mutate(() =>
    admin!.gym.recordPayment({
      memberId: person(7).id,
      amount: 250000,
      method: "UPI",
      note: `FICTIONAL QA M07 preserved receipt ${target.runId}`,
    })
  );
  const unchangedLedger = await ledgerFingerprint();
  await mutate(() =>
    admin!.gym.saveFees({ joiningFee: 300000, monthlyFee: 40000 })
  );
  await check(
    "M07",
    "Fee settings can change without rewriting existing dues, receipts or allocations",
    unchangedLedger,
    ledgerFingerprint
  );
  await mutate(() => admin!.gym.saveFees(originalFees!));
  await check(
    "M07",
    "Zero and unset settings remain distinct without changing issued financial records",
    {
      zero: { joiningFee: 0, monthlyFee: 0 },
      unset: { joiningFee: null, monthlyFee: null },
      unsetGeneration: "BAD_REQUEST",
      ledgerUnchanged: true,
    },
    async () => {
      await mutate(() => admin!.gym.saveFees({ joiningFee: 0, monthlyFee: 0 }));
      const zero = await admin!.gym.settings();
      await mutate(() =>
        admin!.gym.saveFees({ joiningFee: null, monthlyFee: null })
      );
      const unset = await admin!.gym.settings();
      let code = "";
      try {
        await mutate(() => admin!.gym.generateDues());
      } catch (error: any) {
        code = error.code;
      }
      await mutate(() => admin!.gym.saveFees(originalFees!));
      return {
        zero: { joiningFee: zero.joiningFee, monthlyFee: zero.monthlyFee },
        unset: { joiningFee: unset.joiningFee, monthlyFee: unset.monthlyFee },
        unsetGeneration: code,
        ledgerUnchanged:
          JSON.stringify(await ledgerFingerprint()) ===
          JSON.stringify(unchangedLedger),
      };
    }
  );

  const boundaryReceipts: any[] = [];
  for (const [amount, paidAt] of [
    [12001, "2001-01-31T18:29:59.999Z"],
    [3499, "2001-01-31T18:30:00.000Z"],
  ] as const) {
    const created = await mutate(() =>
      admin!.gym.recordPayment({
        memberId: person(8).id,
        amount,
        method: "UPI",
        note: `FICTIONAL QA M08 boundary ${paidAt} ${target.runId}`,
      })
    );
    const receipt = (await admin.gym.payments()).find(
      row => row.receipt === created.receipt
    )!;
    assert.equal(receipt.memberId, person(8).id);
    await mutate(() =>
      admin!.gym.management.updateTestEntry({
        entityType: "payment",
        entityId: receipt.id,
        data: { paidAt },
      })
    );
    boundaryReceipts.push({ id: receipt.id, amount, paidAt });
  }
  report.fixtureControls.push(
    "M08 receipts were created through Record Payment, then the owner test-entry editor set controlled historical timestamps immediately before/at an IST month boundary. No live ledger or imported receipt was used."
  );
  await check(
    "M08",
    "Cash income uses the IST half-open month boundary and excludes unpaid dues",
    {
      januaryIncome: 12001,
      januaryReceipts: 1,
      februaryIncome: 3499,
      februaryReceipts: 1,
      boundaryDate: "2001-02-01",
    },
    async () => {
      const january = await admin!.gym.finances.summary({ month: "2001-01" }),
        february = await admin!.gym.finances.summary({ month: "2001-02" });
      return {
        januaryIncome: january.income,
        januaryReceipts: january.receiptCount,
        februaryIncome: february.income,
        februaryReceipts: february.receiptCount,
        boundaryDate: february.ledger[0].occurredOn,
      };
    }
  );
  const expense = {
    amount: 12301,
    spentOn: "2001-01-15",
    category: "Fictional QA maintenance",
    description: "Fictional past expense — not a gym expense",
    method: "Card" as const,
    requestId: `${target.runId}-finance-expense`,
    isTest: true,
  };
  const expenseId = await mutate(() => admin!.gym.finances.addExpense(expense));
  const duplicateExpense = await mutate(() =>
    admin!.gym.finances.addExpense(expense)
  );
  assert.equal(duplicateExpense.id, expenseId.id);
  assert.equal(duplicateExpense.created, false);
  const parallelInput = {
    ...expense,
    amount: 44,
    description: "Fictional concurrent expense retry",
    requestId: `${target.runId}-finance-expense-parallel`,
  };
  const parallel = await Promise.all([
    mutate(() => admin!.gym.finances.addExpense(parallelInput)),
    mutate(() => admin!.gym.finances.addExpense(parallelInput)),
  ]);
  await check(
    "M08",
    "Past-dated INR expenses persist once and produce exact paise totals",
    {
      income: 12001,
      expenses: 12345,
      surplus: -344,
      expenseCount: 2,
      concurrentCreated: 1,
      oneConcurrentId: true,
    },
    async () => {
      const value = await admin!.gym.finances.summary({ month: "2001-01" });
      return {
        income: value.income,
        expenses: value.expenses,
        surplus: value.totalSurplus,
        expenseCount: value.expenseCount,
        concurrentCreated: parallel.filter(value => value.created).length,
        oneConcurrentId: parallel[0].id === parallel[1].id,
      };
    }
  );
  await check(
    "M08",
    "A month with no transactions has zeros and no sample ledger",
    { income: 0, expenses: 0, surplus: 0, ledger: [] },
    async () => {
      const value = await admin!.gym.finances.summary({ month: "1999-01" });
      return {
        income: value.income,
        expenses: value.expenses,
        surplus: value.totalSurplus,
        ledger: value.ledger,
      };
    }
  );

  await mutate(() =>
    admin!.gym.recordPayment({
      memberId: person(15).id,
      amount: 280000,
      method: "Cash",
      note: `FICTIONAL QA M15 advance ${target.runId}`,
    })
  );
  await check(
    "M15",
    "An advance payment is credited after the joining charge is covered",
    { paid: 280000, dueNow: 0, credit: 30000 },
    async () => {
      const value = await profile(admin, 15);
      return {
        paid: value.fees.totalPaid,
        dueNow: value.fees.outstanding,
        credit: value.fees.credit,
      };
    }
  );

  const nextDue = firstMonthlyDue(person(4).joinedOn, person(4).firstDueOn);
  clock(`${nextDue}T12:00:00+05:30`);
  admin = await signIn(target.admin);
  await mutate(() => admin!.gym.generateDues());
  await Promise.all([
    mutate(() => admin!.gym.generateDues()),
    mutate(() => admin!.gym.generateDues()),
  ]);
  await check(
    "M04",
    "The following month generates exactly one configurable monthly charge after repeated/concurrent runs",
    { monthlyCount: 1, amount: 30000, dueOn: nextDue, outstanding: 30000 },
    async () => {
      const value = await profile(admin, 4),
        monthly = value.fees.charges.filter(
          (row: any) => row.kind === "monthly"
        );
      return {
        monthlyCount: monthly.length,
        amount: monthly[0].amount,
        dueOn: monthly[0].dueOn,
        outstanding: value.fees.outstanding,
      };
    }
  );
  await check(
    "M15",
    "The next monthly due consumes advance credit without another receipt",
    { paid: 280000, dueNow: 0, credit: 0, allocations: 2, receipts: 1 },
    async () => {
      const value = await profile(admin, 15);
      return {
        paid: value.fees.totalPaid,
        dueNow: value.fees.outstanding,
        credit: value.fees.credit,
        allocations: value.fees.allocations.length,
        receipts: value.fees.payments.length,
      };
    }
  );
  report.fixtureControls.push(
    `Only this runner's in-process clock advanced to ${nextDue} IST for intended Generate Dues calls. All 15 active fictional members gained their next monthly due; the real test server and live app clocks were not changed.`
  );
  clock(null);
  admin = await signIn(target.admin);
  await check(
    "M08 / M15",
    "A receipt split across allocations counts once; unpaid future dues produce no income",
    {
      currentIncome: 1130000,
      currentReceipts: 5,
      uniqueReceipts: 5,
      futureIncome: 0,
    },
    async () => {
      const current = await admin!.gym.finances.summary({
          month: target.signupDay.slice(0, 7),
        }),
        future = await admin!.gym.finances.summary({
          month: nextDue.slice(0, 7),
        });
      return {
        currentIncome: current.income,
        currentReceipts: current.receiptCount,
        uniqueReceipts: new Set(current.receipts.map(row => row.id)).size,
        futureIncome: future.income,
      };
    }
  );
  await check(
    "All 15",
    "Independent SQL totals reconcile the fee/receipt/expense workflows",
    {
      members: 15,
      accounts: 17,
      charges: 31,
      billedPaise: 4230000,
      receipts: 7,
      receivedPaise: 1145500,
      allocatedPaise: 1145500,
      expenses: 2,
      expensePaise: 12345,
    },
    tableTotals
  );
  await assertTarget();
  report.after = await tableTotals();
  report.boundaryReceipts = boundaryReceipts;
  report.currentMonth = await admin.gym.finances.summary({
    month: target.signupDay.slice(0, 7),
  });
  report.passed = true;
} catch (error: any) {
  if (currentCheck)
    report.checks.push({
      ...currentCheck,
      status: "Failed",
      observed: error.message,
    });
  report.error = error.message;
  process.exitCode = 1;
} finally {
  clock(null);
  if (originalFees) {
    try {
      admin = await signIn(target.admin);
      const now = await admin.gym.settings();
      if (
        now.joiningFee !== originalFees.joiningFee ||
        now.monthlyFee !== originalFees.monthlyFee
      )
        await mutate(() => admin!.gym.saveFees(originalFees!));
      const restored = await admin.gym.settings();
      report.settingsRestored = {
        joiningFee: restored.joiningFee,
        monthlyFee: restored.monthlyFee,
      };
      assert.deepEqual(report.settingsRestored, originalFees);
    } catch (error: any) {
      report.restorationError = error.message;
      report.passed = false;
      process.exitCode = 1;
    }
  }
  report.targetAssertions = targetAssertions;
  report.finishedAt = new RealDate().toISOString();
  writeFileSync(
    ".local/prelaunch-qa/finance-results.json",
    JSON.stringify(report, null, 2)
  );
  await connection.end();
  console.log(
    JSON.stringify(
      {
        phase: report.phase,
        passed: report.passed,
        checks: report.checks.length,
        targetAssertions,
        totals: report.after,
        settingsRestored: report.settingsRestored,
        error: report.error,
        restorationError: report.restorationError,
      },
      null,
      2
    )
  );
}
process.exit(process.exitCode || 0);
