import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { and, eq } from "drizzle-orm";
import * as S from "../../drizzle/schema";
import { istDay, monthDue } from "../../shared/gym";
import { appRouter } from "../routers";
import {
  database,
  hashPassword,
  newToken,
  SESSION_COOKIE,
  tokenHash,
} from "./auth";

const base = parse(readFileSync(".env")).DATABASE_URL;
const testUrl = new URL(base);
testUrl.pathname = "/gymflow_test";
if (
  !["127.0.0.1", "localhost"].includes(testUrl.hostname) ||
  testUrl.pathname !== "/gymflow_test"
)
  throw new Error(
    "Integration tests require the isolated local test database."
  );
process.env.DATABASE_URL = testUrl.toString();
const prefix = `TEST-${Date.now()}`;
let db: Awaited<ReturnType<typeof database>>;
let memberA: number, memberB: number, adminId: number;
let admin: ReturnType<typeof caller>,
  desk: ReturnType<typeof caller>,
  a: ReturnType<typeof caller>,
  b: ReturnType<typeof caller>;
function caller(token?: string) {
  const cookies: { name: string; value: string }[] = [];
  const ctx = {
    user: null,
    req: {
      headers: { cookie: token ? `${SESSION_COOKIE}=${token}` : "" },
      protocol: "http",
      ip: prefix,
      get: () => "127.0.0.1:3000",
    },
    res: {
      cookie: (name: string, value: string) => cookies.push({ name, value }),
      clearCookie() {},
    },
  } as any;
  return { api: appRouter.createCaller(ctx), cookies };
}
async function account(
  role: "admin" | "frontdesk" | "member",
  name: string,
  memberId?: number
) {
  const [{ id }] = await db
    .insert(S.gymAccounts)
    .values({
      name,
      role,
      memberId,
      login: `${prefix}-${name}`.toLowerCase(),
      passwordHash: await hashPassword("TestPassword123!"),
    })
    .$returningId();
  const token = newToken();
  await db.insert(S.gymSessions).values({
    accountId: id,
    tokenHash: tokenHash(token),
    expiresAt: new Date(Date.now() + 86400000),
  });
  return { id, client: caller(token) };
}
beforeAll(async () => {
  const connection = await mysql.createConnection(testUrl.toString());
  try {
    await migrate(drizzle(connection), { migrationsFolder: "./drizzle" });
  } finally {
    await connection.end();
  }
  db = await database();
  await db
    .insert(S.gymSettings)
    .values({
      id: 1,
      gymName: "Integration Test Gym",
      joiningFee: null,
      monthlyFee: null,
    })
    .onDuplicateKeyUpdate({
      set: { joiningFee: null, monthlyFee: null, openDays: "0,1,2,3,4,5,6" },
    });
  const joinedOn = monthDue(istDay(), -1);
  const [{ id: idA }] = await db
    .insert(S.gymMembers)
    .values({
      name: `${prefix} A`,
      phone: `${prefix}A`,
      joinedOn,
      firstDueOn: istDay(),
    })
    .$returningId();
  const [{ id: idB }] = await db
    .insert(S.gymMembers)
    .values({
      name: `${prefix} B`,
      phone: `${prefix}B`,
      joinedOn,
      firstDueOn: istDay(),
    })
    .$returningId();
  memberA = idA;
  memberB = idB;
  const owner = await account("admin", "owner");
  adminId = owner.id;
  admin = owner.client;
  desk = (await account("frontdesk", "desk")).client;
  a = (await account("member", "a", memberA)).client;
  b = (await account("member", "b", memberB)).client;
}, 30000);
afterAll(() => {
  vi.useRealTimers();
});

describe("Gym permissions and private records", () => {
  it("requires sign-in and rejects cross-member and front-desk personal access", async () => {
    await expect(
      caller().api.gym.profile({ memberId: memberA })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      a.api.gym.profile({ memberId: memberB })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      desk.api.gym.profile({ memberId: memberA })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(a.api.gym.settings()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(desk.api.gym.payments()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(a.api.gym.members()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      a.api.gym.attendance({ month: istDay().slice(0, 7) })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      desk.api.gym.saveWeight({
        memberId: memberA,
        measuredOn: istDay(),
        kg: 70,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      a.api.gym.saveWeight({ memberId: memberB, measuredOn: istDay(), kg: 70 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      a.api.gym.saveWorkout({
        memberId: memberB,
        performedOn: istDay(),
        exercise: "Squat",
        sets: 3,
        reps: 5,
        weightKg: 50,
        note: "",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("keeps one weekly weight row when edited and lets only owner/member view it", async () => {
    await a.api.gym.saveWeight({ measuredOn: istDay(), kg: 71.5 });
    const before = await a.api.gym.profile({});
    await a.api.gym.saveWeight({ measuredOn: istDay(), kg: 72.1 });
    const after = await a.api.gym.profile({});
    expect(after.weights).toHaveLength(1);
    expect(after.weights[0].id).toBe(before.weights[0].id);
    expect(after.weights[0].kg).toBe("72.10");
    expect(
      (await admin.api.gym.profile({ memberId: memberA })).weights
    ).toEqual(after.weights);
    expect((await b.api.gym.profile({})).weights).toHaveLength(0);
  });
  it("derives PRs and rejects edits to another member workout", async () => {
    for (const [weightKg, reps] of [
      [50, 8],
      [50, 10],
      [60, 3],
    ])
      await a.api.gym.saveWorkout({
        performedOn: istDay(),
        exercise: "Bench press",
        sets: 3,
        reps,
        weightKg,
        note: "",
      });
    const profile = await a.api.gym.profile({});
    expect(profile.prs[0]).toMatchObject({ weightKg: 60, reps: 3 });
    const id = profile.workouts[0].id;
    await expect(
      b.api.gym.saveWorkout({
        id,
        performedOn: istDay(),
        exercise: "Bench press",
        sets: 3,
        reps: 99,
        weightKg: 999,
        note: "",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (await admin.api.gym.profile({ memberId: memberA })).workouts
    ).toHaveLength(3);
  });
  it("does not accept a forged administrator role at login and revokes logout sessions", async () => {
    const client = caller();
    await client.api.gym.login({
      login: `${prefix}-a`.toLowerCase(),
      password: "TestPassword123!",
      role: "admin",
    } as any);
    const token = client.cookies[0].value;
    const loggedIn = caller(token);
    expect((await loggedIn.api.gym.session())?.role).toBe("member");
    await expect(loggedIn.api.gym.settings()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await loggedIn.api.gym.logout();
    expect(await loggedIn.api.gym.session()).toBeNull();
  });
});
describe("Membership ledger", () => {
  it("allows only the administrator to set fees without changing gym details", async () => {
    const before = await admin.api.gym.settings();
    await expect(
      a.api.gym.saveFees({ joiningFee: 0, monthlyFee: 10000 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      desk.api.gym.saveFees({ joiningFee: 0, monthlyFee: 10000 })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await admin.api.gym.saveFees({ joiningFee: 0, monthlyFee: 10000 });
    const after = await admin.api.gym.settings();
    expect(after).toMatchObject({
      gymName: before.gymName,
      openDays: before.openDays,
      joiningFee: 0,
      monthlyFee: 10000,
    });
    await admin.api.gym.saveFees({
      joiningFee: before.joiningFee,
      monthlyFee: before.monthlyFee,
    });
  });
  it("starts unset; fee changes preserve dues and receipts, and joining charges are unique", async () => {
    expect(await admin.api.gym.settings()).toMatchObject({
      joiningFee: null,
      monthlyFee: null,
    });
    await admin.api.gym.saveSettings({
      gymName: "Test Gym",
      joiningFee: 20000,
      monthlyFee: 100000,
      openDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const result = await admin.api.gym.addMember({
      name: prefix + " Fees",
      phone: `999${Date.now()}`.slice(0, 20),
      joinedOn: istDay(),
      firstDueOn: istDay(),
      login: prefix + "-fees",
      password: "TestPassword123!",
    });
    await admin.api.gym.recordPayment({
      memberId: result.id,
      amount: 5000,
      method: "UPI",
      note: "Snapshot test",
    });
    const before = await admin.api.gym.profile({ memberId: result.id });
    expect(before.fees.outstanding).toBe(15000);
    expect(before.fees.charges).toHaveLength(1);
    expect(before.fees.firstMonthlyDueOn).toBe(monthDue(istDay(), 1));
    const dueRow = (await admin.api.gym.members()).find(
      person => person.id === result.id
    )!;
    expect(dueRow.joiningDue + dueRow.monthlyDue).toBe(15000);
    expect(dueRow.monthlyDue).toBe(0);
    expect(dueRow.nextMonthlyDueOn).toBe(monthDue(istDay(), 1));
    await admin.api.gym.saveSettings({
      gymName: "Test Gym",
      joiningFee: 40000,
      monthlyFee: 150000,
      openDays: [0, 1, 2, 3, 4, 5, 6],
    });
    const after = await admin.api.gym.profile({ memberId: result.id });
    expect(after.fees.charges).toEqual(before.fees.charges);
    expect(after.fees.payments).toEqual(before.fees.payments);
    await admin.api.gym.generateDues();
    await admin.api.gym.generateDues();
    const generated = await admin.api.gym.profile({ memberId: result.id });
    expect(generated.fees.charges).toHaveLength(1);
    expect(generated.fees.charges.find(c => c.kind === "joining")?.amount).toBe(
      20000
    );
    expect(generated.fees.charges.some(c => c.kind === "monthly")).toBe(false);
    expect(generated.fees.payments).toEqual(before.fees.payments);
  });
  it("allocates concurrent payments once and preserves advance credit", async () => {
    const snapshot = await admin.api.gym.profile({ memberId: memberB });
    const due = snapshot.fees.charges.reduce((sum, c) => sum + c.remaining, 0);
    await Promise.all(
      [1, 2].map(() =>
        admin.api.gym.recordPayment({
          memberId: memberB,
          amount: due,
          method: "Cash",
          note: "Concurrent payment test",
        })
      )
    );
    const profile = await admin.api.gym.profile({ memberId: memberB });
    expect(profile.fees.outstanding).toBe(0);
    expect(profile.fees.credit).toBe(due);
    expect(profile.fees.payments).toHaveLength(2);
    expect(profile.fees.allocations.reduce((sum, a) => sum + a.amount, 0)).toBe(
      due
    );
    const listed = (await admin.api.gym.members()).find(
      person => person.id === memberB
    );
    expect(listed?.nextDueOn).toBe(monthDue(istDay(), 1));
  });
});
let billingSequence = 0;
// The billing clock is intentionally fixed. Fixture identities must not depend
// on Date.now(), because prior runs remain in the isolated test database.
const billingRunKey = randomBytes(6).toString("hex");
const billingPhoneBase = BigInt(`0x${billingRunKey}`)
  .toString()
  .padStart(15, "0");
async function billingScenario(
  date: string,
  run: (api: ReturnType<typeof caller>["api"]) => Promise<void>
) {
  // Advancing the billing clock must not expire the isolated test session.
  // This fixture changes no production authentication settings or accounts.
  const token = newToken();
  await db.insert(S.gymSessions).values({
    accountId: adminId,
    tokenHash: tokenHash(token),
    expiresAt: new Date("2100-01-01T00:00:00Z"),
  });
  const api = caller(token).api;
  const original = await api.gym.settings();
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(date));
    await run(api);
  } finally {
    vi.useRealTimers();
    await api.gym.saveFees({
      joiningFee: original.joiningFee,
      monthlyFee: original.monthlyFee,
    });
    await db
      .delete(S.gymSessions)
      .where(eq(S.gymSessions.tokenHash, tokenHash(token)));
  }
}
async function addBillingMember(
  api: ReturnType<typeof caller>["api"],
  joinedOn: string,
  firstDueOn = joinedOn
) {
  billingSequence += 1;
  return api.gym.addMember({
    name: `${prefix} Billing ${billingSequence}`,
    phone: `98${billingPhoneBase}${String(billingSequence).padStart(3, "0")}`,
    joinedOn,
    firstDueOn,
    login: `${prefix}-billing-${billingRunKey}-${billingSequence}`,
    password: "TestPassword123!",
  });
}
describe("Joining fee includes the first month", () => {
  it("bills ₹2,500 at signup, leaves ₹0 after payment, and generates one ₹300 next month", async () => {
    await billingScenario("2026-12-03T10:00:00+05:30", async api => {
      await api.gym.saveFees({ joiningFee: 250000, monthlyFee: 30000 });
      const person = await addBillingMember(api, "2026-12-03");
      const signup = await api.gym.profile({ memberId: person.id });
      expect(signup.fees.outstanding).toBe(250000);
      expect(signup.fees.charges).toHaveLength(1);
      expect(signup.fees.charges[0]).toMatchObject({
        kind: "joining",
        amount: 250000,
        dueOn: "2026-12-03",
      });
      expect(signup.fees.firstMonthlyDueOn).toBe("2027-01-03");
      expect(signup.fees.nextMonthlyDueOn).toBe("2027-01-03");
      const listed = (await api.gym.members()).find(
        row => row.id === person.id
      )!;
      expect(listed).toMatchObject({
        outstanding: 250000,
        monthlyDue: 0,
        nextDueOn: "2026-12-03",
        nextMonthlyDueOn: "2027-01-03",
      });

      await api.gym.recordPayment({
        memberId: person.id,
        amount: 250000,
        method: "UPI",
        note: "Included-month signup test",
      });
      const paid = await api.gym.profile({ memberId: person.id });
      expect(paid.fees.outstanding).toBe(0);
      expect(paid.fees.credit).toBe(0);
      expect(paid.fees.status).toBe("Paid");
      const issuedReceipts = paid.fees.payments;
      await api.gym.generateDues();
      await api.gym.generateDues();
      expect(
        (await api.gym.profile({ memberId: person.id })).fees.charges
      ).toHaveLength(1);

      vi.setSystemTime(new Date("2027-01-02T23:59:59+05:30"));
      await api.gym.generateDues();
      expect(
        (await api.gym.profile({ memberId: person.id })).fees.charges
      ).toHaveLength(1);
      vi.setSystemTime(new Date("2027-01-03T00:00:00+05:30"));
      await Promise.all([api.gym.generateDues(), api.gym.generateDues()]);
      const nextMonth = await api.gym.profile({ memberId: person.id });
      const monthly = nextMonth.fees.charges.filter(
        charge => charge.kind === "monthly"
      );
      expect(monthly).toHaveLength(1);
      expect(monthly[0]).toMatchObject({
        amount: 30000,
        dueOn: "2027-01-03",
        chargeKey: "monthly:2027-01",
      });
      expect(nextMonth.fees.outstanding).toBe(30000);
      expect(nextMonth.fees.payments).toEqual(issuedReceipts);
      expect(
        nextMonth.fees.charges.find(charge => charge.kind === "joining")?.paid
      ).toBe(250000);
    });
  }, 30000);

  it("uses the editable joining amount without adding a signup monthly fee", async () => {
    await billingScenario("2026-12-15T10:00:00+05:30", async api => {
      await api.gym.saveFees({ joiningFee: 300000, monthlyFee: 30000 });
      const person = await addBillingMember(api, "2026-12-15");
      const signup = await api.gym.profile({ memberId: person.id });
      expect(signup.fees.charges).toHaveLength(1);
      expect(signup.fees.outstanding).toBe(300000);
      expect(signup.fees.nextMonthlyDueOn).toBe("2027-01-15");
      await api.gym.recordPayment({
        memberId: person.id,
        amount: 300000,
        method: "Cash",
        note: "Configured amount test",
      });
      expect(
        (await api.gym.profile({ memberId: person.id })).fees.outstanding
      ).toBe(0);
    });
  });

  it("keeps a January 31 anchor through February and March without drift", async () => {
    await billingScenario("2027-01-31T10:00:00+05:30", async api => {
      await api.gym.saveFees({ joiningFee: 250000, monthlyFee: 30000 });
      const person = await addBillingMember(api, "2027-01-31");
      const signup = await api.gym.profile({ memberId: person.id });
      expect(signup.person.firstDueOn).toBe("2027-01-31");
      expect(signup.fees.firstMonthlyDueOn).toBe("2027-02-28");
      expect(signup.fees.charges).toHaveLength(1);
      vi.setSystemTime(new Date("2027-02-28T00:00:00+05:30"));
      await api.gym.generateDues();
      await api.gym.recordPayment({
        memberId: person.id,
        amount: 280000,
        method: "Cash",
        note: "Joining and February test",
      });
      const february = await api.gym.profile({ memberId: person.id });
      expect(february.fees.outstanding).toBe(0);
      expect(february.fees.nextMonthlyDueOn).toBe("2027-03-31");
      vi.setSystemTime(new Date("2027-03-30T23:59:59+05:30"));
      await api.gym.generateDues();
      expect(
        (await api.gym.profile({ memberId: person.id })).fees.charges.filter(
          c => c.kind === "monthly"
        )
      ).toHaveLength(1);
      vi.setSystemTime(new Date("2027-03-31T00:00:00+05:30"));
      await api.gym.generateDues();
      await api.gym.generateDues();
      const march = await api.gym.profile({ memberId: person.id });
      expect(march.person.firstDueOn).toBe("2027-01-31");
      expect(
        march.fees.charges.filter(c => c.kind === "monthly").map(c => c.dueOn)
      ).toEqual(["2027-02-28", "2027-03-31"]);
      expect(march.fees.outstanding).toBe(30000);
      expect(march.fees.payments).toEqual(february.fees.payments);
    });
  }, 30000);

  it("does not rewrite previously issued legacy receipts or their billed charges", async () => {
    await billingScenario("2026-12-03T10:00:00+05:30", async api => {
      await api.gym.saveFees({ joiningFee: 250000, monthlyFee: 30000 });
      const person = await addBillingMember(api, "2026-12-03");
      // Simulate a historical charge issued before the first-month-included fix.
      await db.insert(S.gymCharges).values({
        memberId: person.id,
        kind: "monthly",
        chargeKey: "monthly:2026-12",
        dueOn: "2026-12-03",
        amount: 30000,
      });
      await api.gym.recordPayment({
        memberId: person.id,
        amount: 280000,
        method: "UPI",
        note: "Previously issued receipt fixture",
      });
      const before = await api.gym.profile({ memberId: person.id });
      await api.gym.saveFees({ joiningFee: 300000, monthlyFee: 40000 });
      await api.gym.generateDues();
      vi.setSystemTime(new Date("2027-01-03T00:00:00+05:30"));
      await api.gym.generateDues();
      const after = await api.gym.profile({ memberId: person.id });
      expect(after.fees.payments).toEqual(before.fees.payments);
      expect(after.fees.allocations).toEqual(before.fees.allocations);
      expect(
        after.fees.charges.filter(charge =>
          before.fees.charges.some(old => old.id === charge.id)
        )
      ).toEqual(before.fees.charges);
      expect(
        after.fees.charges.filter(
          charge => charge.chargeKey === "monthly:2027-01"
        )
      ).toHaveLength(1);
      expect(
        after.fees.charges.find(
          charge => charge.chargeKey === "monthly:2027-01"
        )?.amount
      ).toBe(40000);
    });
  }, 30000);
});
describe("Shared workout and PR records", () => {
  it("shares only exercise fields with members and front desk, keeping personal records private", async () => {
    const selectedMonth = istDay().slice(0, 7);
    const privateNote = `PRIVATE-NOTE-${prefix}`;
    await b.api.gym.saveWeight({ measuredOn: istDay(), kg: 77.71 });
    await admin.api.gym.setMemberActive({ memberId: memberB, active: false });
    await a.api.gym.saveWorkout({
      performedOn: monthDue(istDay(), -1),
      exercise: "Community test lift",
      sets: 2,
      reps: 4,
      weightKg: 88.5,
      note: privateNote,
    });
    await a.api.gym.saveWorkout({
      performedOn: istDay(),
      exercise: "Community test lift",
      sets: 3,
      reps: 10,
      weightKg: 80,
      note: privateNote,
    });

    const data = await b.api.gym.communityTraining({ month: selectedMonth });
    expect(Object.keys(data).sort()).toEqual(["month", "members"].sort());
    const sharedA = data.members.find(person => person.memberId === memberA)!;
    expect(sharedA.name).toBe(`${prefix} A`);
    expect(data.members.some(person => person.memberId === memberB)).toBe(true);
    expect(
      sharedA.prs.find(pr => pr.exercise === "Community test lift")
    ).toMatchObject({
      weightKg: 88.5,
      reps: 4,
      performedOn: monthDue(istDay(), -1),
    });
    expect(
      sharedA.workouts.find(log => log.exercise === "Community test lift")
    ).toMatchObject({
      performedOn: istDay(),
      weightKg: "80.00",
      reps: 10,
    });
    for (const person of data.members) {
      expect(Object.keys(person).sort()).toEqual(
        ["memberId", "name", "prs", "workouts"].sort()
      );
      for (const log of person.workouts) {
        expect(Object.keys(log).sort()).toEqual(
          ["id", "performedOn", "exercise", "sets", "reps", "weightKg"].sort()
        );
        expect(log.performedOn.startsWith(selectedMonth)).toBe(true);
      }
      for (const pr of person.prs)
        expect(Object.keys(pr).sort()).toEqual(
          ["exercise", "weightKg", "reps", "performedOn"].sort()
        );
    }
    expect(JSON.stringify(data)).not.toContain(privateNote);
    expect(
      await desk.api.gym.communityTraining({ month: selectedMonth })
    ).toEqual(data);
    expect(
      await admin.api.gym.communityTraining({ month: selectedMonth })
    ).toEqual(data);
    await expect(
      b.api.gym.profile({ memberId: memberA })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      desk.api.gym.profile({ memberId: memberB })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("rejects anonymous access to shared training", async () => {
    await expect(
      caller().api.gym.communityTraining({ month: istDay().slice(0, 7) })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("Attendance and shared leaderboard", () => {
  it("saves a 55-minute visit, rejects simultaneous open visits, and supports same-day return", async () => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - 1);
    const yesterday = date.toISOString().slice(0, 10);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(`${yesterday}T18:10:00+05:30`));
      await desk.api.gym.checkIn({ memberId: memberA });
      const duplicate = await Promise.allSettled([
        desk.api.gym.checkIn({ memberId: memberA }),
        admin.api.gym.checkIn({ memberId: memberA }),
      ]);
      expect(duplicate.every(result => result.status === "rejected")).toBe(
        true
      );
      const [open] = await db
        .select()
        .from(S.gymVisits)
        .where(eq(S.gymVisits.openMemberId, memberA));
      vi.setSystemTime(new Date(`${yesterday}T19:05:00+05:30`));
      const result = await desk.api.gym.checkOut({ visitId: open.id });
      expect(result.minutes).toBe(55);
      expect(
        (
          await db.select().from(S.gymVisits).where(eq(S.gymVisits.id, open.id))
        )[0].checkOut?.toISOString()
      ).toBe(new Date(`${yesterday}T19:05:00+05:30`).toISOString());
      vi.setSystemTime(new Date(`${yesterday}T19:10:00+05:30`));
      await desk.api.gym.checkIn({ memberId: memberA });
      expect(
        await db
          .select()
          .from(S.gymVisits)
          .where(eq(S.gymVisits.memberId, memberA))
      ).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it("saves administrator checkout correction reasons and previous values", async () => {
    const [visit] = await db
      .select()
      .from(S.gymVisits)
      .where(eq(S.gymVisits.openMemberId, memberA));
    const end = new Date(visit.checkIn.getTime() + 3600000).toISOString();
    await expect(
      desk.api.gym.correctCheckout({
        visitId: visit.id,
        checkOut: end,
        reason: "Missed checkout",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await admin.api.gym.correctCheckout({
      visitId: visit.id,
      checkOut: end,
      reason: "Member forgot checkout",
    });
    const audit = await db
      .select()
      .from(S.gymVisitCorrections)
      .where(eq(S.gymVisitCorrections.visitId, visit.id));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      reason: "Member forgot checkout",
      correctedBy: adminId,
      previousCheckOut: null,
    });
  });
  it("shares only attendance fields and counts multiple visits on one day once", async () => {
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const chosen = istDay(yesterday).slice(0, 7);
    const data = await a.api.gym.leaderboard({ month: chosen });
    const row = data.rows.find(row => row.memberId === memberA)!;
    expect(row.days).toBe(1);
    expect(Object.keys(row).sort()).toEqual(
      ["days", "eligible", "memberId", "name", "percentage", "rank"].sort()
    );
    expect(await desk.api.gym.leaderboard({ month: chosen })).toEqual(data);
    await expect(
      caller().api.gym.leaderboard({ month: chosen })
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
  it("enforces timestamp order directly at the database boundary", async () => {
    await expect(
      db.insert(S.gymVisits).values({
        memberId: memberB,
        checkIn: new Date("2026-11-01T12:00:00Z"),
        checkOut: new Date("2026-11-01T11:00:00Z"),
        openMemberId: null,
      })
    ).rejects.toBeDefined();
  });
});
