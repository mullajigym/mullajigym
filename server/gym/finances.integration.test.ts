import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { and, eq } from "drizzle-orm";
import * as S from "../../drizzle/schema";
import { istDay } from "../../shared/gym";
import { appRouter } from "../routers";
import {
  database,
  hashPassword,
  newToken,
  SESSION_COOKIE,
  tokenHash,
} from "./auth";
import { istMonthRange } from "./finances";

const testUrl = new URL(parse(readFileSync(".env")).DATABASE_URL);
testUrl.pathname = "/gymflow_test";
if (
  !["localhost", "127.0.0.1"].includes(testUrl.hostname) ||
  testUrl.pathname !== "/gymflow_test"
) {
  throw new Error(
    "Finance integration tests require the isolated local test database."
  );
}
process.env.DATABASE_URL = testUrl.toString();
const prefix = `F${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
let db: Awaited<ReturnType<typeof database>>;
let admin: ReturnType<typeof caller>,
  desk: ReturnType<typeof caller>,
  member: ReturnType<typeof caller>;
let actorId: number;
let oldMonth: string, nextMonth: string, emptyMonth: string;
let multiAllocatedReceipt: number, boundaryReceipt: number;

function caller(token?: string) {
  return appRouter.createCaller({
    user: null,
    req: {
      headers: { cookie: token ? `${SESSION_COOKIE}=${token}` : "" },
      protocol: "http",
      ip: prefix,
      get: () => "127.0.0.1:3000",
    },
    res: { cookie() {}, clearCookie() {} },
  } as any);
}

async function account(
  role: "admin" | "frontdesk" | "member",
  memberId?: number
) {
  const [{ id }] = await db
    .insert(S.gymAccounts)
    .values({
      name: `${prefix} ${role}`,
      login: `${prefix}-${role}`,
      role,
      memberId,
      passwordHash: await hashPassword("FictionalFinanceTest123!"),
    })
    .$returningId();
  const token = newToken();
  await db
    .insert(S.gymSessions)
    .values({
      accountId: id,
      tokenHash: tokenHash(token),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
  return { id, api: caller(token) };
}

function shiftMonth(month: string, offset: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 15))
    .toISOString()
    .slice(0, 7);
}

beforeAll(async () => {
  const connection = await mysql.createConnection(testUrl.toString());
  try {
    await migrate(drizzle(connection), { migrationsFolder: "./drizzle" });
  } finally {
    await connection.end();
  }
  db = await database();
  // Find unused historical months so persistent test fixtures and other test
  // modules cannot change these aggregate expectations. No table is reset.
  const [payments, expenses] = await Promise.all([
    db.select({ paidAt: S.gymPayments.paidAt }).from(S.gymPayments),
    db.select({ spentOn: S.gymExpenses.spentOn }).from(S.gymExpenses),
  ]);
  const occupied = new Set([
    ...payments.map(row => istDay(row.paidAt).slice(0, 7)),
    ...expenses.map(row => row.spentOn.slice(0, 7)),
  ]);
  for (let offset = 0; offset < 2400; offset++) {
    const candidate = shiftMonth("1700-01", offset);
    if ([0, 1, 2].every(step => !occupied.has(shiftMonth(candidate, step)))) {
      oldMonth = candidate;
      nextMonth = shiftMonth(candidate, 1);
      emptyMonth = shiftMonth(candidate, 2);
      break;
    }
  }
  if (!oldMonth!) throw new Error("No empty isolated fixture month available.");
  const [{ id: memberA }] = await db
    .insert(S.gymMembers)
    .values({
      name: `${prefix} Fictional Member A`,
      phone: `${prefix}A`,
      joinedOn: `${oldMonth}-01`,
      firstDueOn: `${nextMonth}-01`,
    })
    .$returningId();
  const [{ id: memberB }] = await db
    .insert(S.gymMembers)
    .values({
      name: `${prefix} Fictional Archived Member B`,
      phone: `${prefix}B`,
      joinedOn: `${oldMonth}-01`,
      firstDueOn: `${nextMonth}-01`,
      active: false,
    })
    .$returningId();
  const owner = await account("admin");
  actorId = owner.id;
  admin = owner.api;
  desk = (await account("frontdesk")).api;
  member = (await account("member", memberA)).api;
  // Actual archived history remains in the ledger.
  await db
    .insert(S.gymMemberArchives)
    .values({
      memberId: memberB,
      archivedAt: new Date(),
      archivedBy: actorId,
      previousActive: true,
    });
  const chargeIds = await db
    .insert(S.gymCharges)
    .values([
      {
        memberId: memberA,
        chargeKey: "joining",
        kind: "joining",
        dueOn: `${oldMonth}-01`,
        amount: 10_000,
      },
      {
        memberId: memberA,
        chargeKey: `monthly:${nextMonth}`,
        kind: "monthly",
        dueOn: `${nextMonth}-01`,
        amount: 5_000,
      },
      {
        memberId: memberB,
        chargeKey: "joining",
        kind: "joining",
        dueOn: `${oldMonth}-01`,
        amount: 999_999,
      },
    ])
    .$returningId();
  const boundary = istMonthRange(oldMonth).end;
  const [{ id: first }] = await db
    .insert(S.gymPayments)
    .values({
      memberId: memberA,
      receipt: `${prefix}-split`,
      amount: 12_345,
      method: "UPI",
      note: "Fictional split receipt",
      paidAt: new Date(boundary.getTime() - 1),
      recordedBy: actorId,
    })
    .$returningId();
  multiAllocatedReceipt = first;
  await db.insert(S.gymAllocations).values([
    { paymentId: first, chargeId: chargeIds[0].id, amount: 10_000 },
    { paymentId: first, chargeId: chargeIds[1].id, amount: 2_345 },
  ]);
  const [{ id: second }] = await db
    .insert(S.gymPayments)
    .values({
      memberId: memberB,
      receipt: `${prefix}-boundary`,
      amount: 7_600,
      method: "Cash",
      note: "Fictional partial payment",
      paidAt: boundary,
      recordedBy: actorId,
    })
    .$returningId();
  boundaryReceipt = second;
  await db
    .insert(S.gymAllocations)
    .values({ paymentId: second, chargeId: chargeIds[2].id, amount: 7_600 });
}, 30_000);

describe("Income & Expenses live ledger", () => {
  it("uses the IST month boundary, counts a split receipt once, and excludes unpaid dues", async () => {
    const previous = await admin.gym.finances.summary({ month: oldMonth });
    const following = await admin.gym.finances.summary({ month: nextMonth });
    expect(previous.income).toBe(12_345);
    expect(previous.receiptCount).toBe(1);
    expect(previous.receipts.map(row => row.id)).toEqual([
      multiAllocatedReceipt,
    ]);
    expect(previous.ledger.filter(row => row.kind === "income")).toHaveLength(
      1
    );
    expect(previous.receipts[0].paidAt.toISOString()).toBe(
      new Date(istMonthRange(oldMonth).end.getTime() - 1).toISOString()
    );
    expect(following.income).toBe(7_600);
    expect(following.receipts.map(row => row.id)).toEqual([boundaryReceipt]);
    expect(following.receipts[0].memberName).toContain("Archived Member B");
    expect(following.ledger[0].occurredOn).toBe(`${nextMonth}-01`);
    expect(following.income).toBeLessThan(999_999);
  });

  it("persists past-dated INR expenses exactly once across sequential and simultaneous retries", async () => {
    const input = {
      amount: 12_301,
      spentOn: `${oldMonth}-15`,
      category: "Fictional category",
      description: "Fictional past expense",
      method: "Card" as const,
      requestId: `${prefix}-expense-one`,
      isTest: true,
    };
    const first = await admin.gym.finances.addExpense(input);
    expect(first.created).toBe(true);
    expect(await admin.gym.finances.addExpense(input)).toEqual({
      id: first.id,
      created: false,
    });
    await expect(
      admin.gym.finances.addExpense({ ...input, amount: 12_302 })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const [stored] = await db
      .select()
      .from(S.gymExpenses)
      .where(eq(S.gymExpenses.id, first.id));
    expect(stored).toMatchObject({
      amount: 12_301,
      spentOn: `${oldMonth}-15`,
      category: input.category,
      description: input.description,
      method: "Card",
      recordedBy: actorId,
    });
    expect(
      await db
        .select()
        .from(S.gymTestRecords)
        .where(
          and(
            eq(S.gymTestRecords.entityType, "expense"),
            eq(S.gymTestRecords.entityId, first.id)
          )
        )
    ).toHaveLength(1);
    const parallel = {
      ...input,
      amount: 44,
      description: "Fictional concurrent retry",
      requestId: `${prefix}-expense-parallel`,
    };
    const results = await Promise.all([
      admin.gym.finances.addExpense(parallel),
      admin.gym.finances.addExpense(parallel),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect(results.filter(row => row.created)).toHaveLength(1);
    expect(
      await db
        .select()
        .from(S.gymExpenses)
        .where(eq(S.gymExpenses.requestId, parallel.requestId))
    ).toHaveLength(1);
    const summary = await admin.gym.finances.summary({ month: oldMonth });
    expect(summary.income).toBe(12_345);
    expect(summary.expenses).toBe(12_345);
    expect(summary.totalSurplus).toBe(0);
    expect(summary.expenseCount).toBe(2);
    expect(summary.expenseRows.every(row => row.isTest && row.canModify)).toBe(
      true
    );
  });

  it("includes advance cash without creating a duplicate income copy", async () => {
    const [receipt] = await db
      .insert(S.gymPayments)
      .values({
        memberId: (
          await db
            .select()
            .from(S.gymPayments)
            .where(eq(S.gymPayments.id, multiAllocatedReceipt))
        )[0].memberId,
        receipt: `${prefix}-advance`,
        amount: 2_001,
        method: "Cash",
        note: "Fictional unallocated advance",
        paidAt: new Date(`${nextMonth}-10T12:00:00+05:30`),
        recordedBy: actorId,
      })
      .$returningId();
    const summary = await admin.gym.finances.summary({ month: nextMonth });
    expect(summary.income).toBe(9_601);
    expect(summary.receiptCount).toBe(2);
    expect(summary.receipts.filter(row => row.id === receipt.id)).toHaveLength(
      1
    );
  });

  it("shows zero totals and an empty ledger without sample data", async () => {
    const result = await admin.gym.finances.summary({ month: emptyMonth });
    expect(result).toMatchObject({
      income: 0,
      expenses: 0,
      totalSurplus: 0,
      receiptCount: 0,
      expenseCount: 0,
      receipts: [],
      expenseRows: [],
      ledger: [],
    });
  });

  it("rejects fractional paise, impossible dates, future expenses, and blank descriptions", async () => {
    const valid = {
      amount: 1,
      spentOn: `${oldMonth}-12`,
      category: "Fictional",
      description: "Validation fixture",
      method: "Cash" as const,
      requestId: `${prefix}-invalid`,
    };
    for (const change of [
      { amount: 0.1 },
      { amount: 0 },
      { spentOn: `${oldMonth.slice(0, 4)}-02-30` },
      { spentOn: istDay(new Date(Date.now() + 86_400_000)) },
      { description: " " },
    ]) {
      await expect(
        admin.gym.finances.addExpense({ ...valid, ...change })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(
      await db
        .select()
        .from(S.gymExpenses)
        .where(eq(S.gymExpenses.requestId, valid.requestId))
    ).toHaveLength(0);
  });

  it("allows only administrators to read finance summaries or add expenses", async () => {
    const expense = {
      amount: 1,
      spentOn: `${oldMonth}-12`,
      category: "Fictional",
      description: "Must not save",
      method: "Cash" as const,
      requestId: `${prefix}-denied`,
    };
    for (const [client, code] of [
      [caller(), "UNAUTHORIZED"],
      [desk, "FORBIDDEN"],
      [member, "FORBIDDEN"],
    ] as const) {
      await expect(
        client.gym.finances.summary({ month: oldMonth })
      ).rejects.toMatchObject({ code });
      await expect(
        client.gym.finances.addExpense(expense)
      ).rejects.toMatchObject({ code });
    }
    expect(
      await db
        .select()
        .from(S.gymExpenses)
        .where(eq(S.gymExpenses.requestId, expense.requestId))
    ).toHaveLength(0);
  });
});
