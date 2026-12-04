import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import { and, eq, inArray } from "drizzle-orm";
import * as S from "../../drizzle/schema";
import { appRouter } from "../routers";
import {
  database,
  hashPassword,
  newToken,
  SESSION_COOKIE,
  tokenHash,
} from "./auth";
import { isTestEnvironment, markTestRecord } from "./test-records";

const testUrl = new URL(parse(readFileSync(".env")).DATABASE_URL);
testUrl.pathname = "/gymflow_test";
if (
  !["127.0.0.1", "localhost"].includes(testUrl.hostname) ||
  testUrl.pathname !== "/gymflow_test"
)
  throw new Error(
    "Management tests require the isolated local gymflow_test database."
  );
process.env.DATABASE_URL = testUrl.toString();
const prefix = `MGMT-${Date.now()}-${newToken().slice(0, 6)}`;
let db: Awaited<ReturnType<typeof database>>;
let adminId: number;
let admin: ReturnType<typeof caller>;
const members: number[] = [];
const expenses: number[] = [];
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
async function fixture(label: string, designate = false) {
  const [{ id: memberId }] = await db
    .insert(S.gymMembers)
    .values({
      name: `${prefix} ${label}`,
      phone: `${Date.now()}${newToken().slice(0, 7)}`,
      joinedOn: "2026-01-10",
      firstDueOn: "2026-01-10",
      active: true,
    })
    .$returningId();
  members.push(memberId);
  const [{ id: accountId }] = await db
    .insert(S.gymAccounts)
    .values({
      name: `${prefix} ${label}`,
      login: `${prefix}-${label}@test.local`.toLowerCase(),
      role: "member",
      memberId,
      passwordHash: await hashPassword("ManagementTest123!"),
    })
    .$returningId();
  const token = newToken();
  await db.insert(S.gymSessions).values({
    tokenHash: tokenHash(token),
    accountId,
    expiresAt: new Date(Date.now() + 3600000),
  });
  const [{ id: chargeId }] = await db
    .insert(S.gymCharges)
    .values({
      memberId,
      chargeKey: "joining",
      kind: "joining",
      dueOn: "2026-01-10",
      amount: 250000,
    })
    .$returningId();
  const [{ id: paymentId }] = await db
    .insert(S.gymPayments)
    .values({
      memberId,
      receipt: `${prefix}-${label}`,
      amount: 250000,
      method: "Cash",
      note: "Fictional test receipt",
      paidAt: new Date("2026-01-10T04:30:00Z"),
      recordedBy: adminId,
    })
    .$returningId();
  await db
    .insert(S.gymAllocations)
    .values({ paymentId, chargeId, amount: 250000 });
  const [{ id: visitId }] = await db
    .insert(S.gymVisits)
    .values({
      memberId,
      checkIn: new Date("2026-01-10T12:40:00Z"),
      checkOut: new Date("2026-01-10T13:35:00Z"),
      openMemberId: null,
    })
    .$returningId();
  await db.insert(S.gymVisitCorrections).values({
    visitId,
    previousCheckOut: null,
    correctedCheckOut: new Date("2026-01-10T13:35:00Z"),
    reason: "Fictional missed checkout",
    correctedBy: adminId,
    correctedAt: new Date(),
  });
  const [{ id: weightId }] = await db
    .insert(S.gymWeights)
    .values({
      memberId,
      measuredOn: "2026-01-10",
      weekStart: "2026-01-05",
      kg: "75.00",
    })
    .$returningId();
  const [{ id: workoutId }] = await db
    .insert(S.gymWorkouts)
    .values({
      memberId,
      performedOn: "2026-01-10",
      exercise: "Fictional squat",
      sets: 3,
      reps: 5,
      weightKg: "50.00",
      note: "Private test note",
    })
    .$returningId();
  if (designate)
    await markTestRecord(
      db,
      "member",
      memberId,
      adminId,
      "Fictional integration fixture."
    );
  return {
    memberId,
    accountId,
    chargeId,
    paymentId,
    visitId,
    weightId,
    workoutId,
    token,
  };
}
async function previewMember(
  memberId: number,
  action: "delete" | "designate" = "delete"
) {
  return admin.gym.management.previewAction({
    entityType: "member",
    entityId: memberId,
    action,
  });
}
async function confirm(
  preview: Awaited<ReturnType<typeof previewMember>>,
  reason?: string
) {
  return admin.gym.management.confirmAction({
    token: preview.token,
    confirmName: preview.name,
    reason,
  });
}
async function receipt(paymentId: number) {
  return (
    await db.select().from(S.gymPayments).where(eq(S.gymPayments.id, paymentId))
  )[0];
}
beforeAll(async () => {
  if (!isTestEnvironment())
    throw new Error(
      "Refusing to create management fixtures outside isolation."
    );
  db = await database();
  const [{ id }] = await db
    .insert(S.gymAccounts)
    .values({
      name: `${prefix} owner`,
      role: "admin",
      login: `${prefix}-owner@test.local`.toLowerCase(),
      passwordHash: await hashPassword("ManagementTest123!"),
    })
    .$returningId();
  adminId = id;
  const token = newToken();
  await db.insert(S.gymSessions).values({
    tokenHash: tokenHash(token),
    accountId: adminId,
    expiresAt: new Date(Date.now() + 3600000),
  });
  admin = caller(token);
}, 30000);
afterAll(async () => {
  delete process.env.GYMFLOW_ISOLATED_TEST_ENV;
  vi.restoreAllMocks();
  if (!db || !admin) return;
  for (const memberId of members) {
    const [person] = await db
      .select()
      .from(S.gymMembers)
      .where(eq(S.gymMembers.id, memberId));
    if (person) await confirm(await previewMember(memberId));
  }
  if (expenses.length) {
    await db
      .delete(S.gymTestRecords)
      .where(
        and(
          eq(S.gymTestRecords.entityType, "expense"),
          inArray(S.gymTestRecords.entityId, expenses)
        )
      );
    await db.delete(S.gymExpenses).where(inArray(S.gymExpenses.id, expenses));
  }
  await db
    .delete(S.gymActionPreviews)
    .where(eq(S.gymActionPreviews.actorId, adminId));
  await db
    .delete(S.gymManagementAudit)
    .where(eq(S.gymManagementAudit.actorId, adminId));
  await db
    .delete(S.gymTestRecords)
    .where(eq(S.gymTestRecords.declaredBy, adminId));
  await db.delete(S.gymSessions).where(eq(S.gymSessions.accountId, adminId));
  await db.delete(S.gymAccounts).where(eq(S.gymAccounts.id, adminId));
}, 30000);

describe("Explicit and isolated test-record permissions", () => {
  it("requires administrator access and only trusts the canonical isolated database", async () => {
    await expect(caller().gym.management.memberMeta()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    const original = process.env.DATABASE_URL;
    try {
      process.env.DATABASE_URL = "mysql://user:pass@127.0.0.1/gymflow";
      expect(isTestEnvironment()).toBe(false);
      process.env.DATABASE_URL = "mysql://user:pass@192.168.137.1/gymflow_test";
      expect(isTestEnvironment()).toBe(false);
      process.env.DATABASE_URL = "mysql://user:pass@localhost/gymflow_test";
      expect(isTestEnvironment()).toBe(true);
      process.env.GYMFLOW_ISOLATED_TEST_ENV = "0";
      expect(isTestEnvironment()).toBe(false);
    } finally {
      process.env.DATABASE_URL = original;
      delete process.env.GYMFLOW_ISOLATED_TEST_ENV;
    }
  });
  it("protects undesignated profiles and receipts, then requires exact designation confirmation and reason", async () => {
    const a = await fixture("designation");
    const originalReceipt = await receipt(a.paymentId);
    process.env.GYMFLOW_ISOLATED_TEST_ENV = "0";
    try {
      const blocked = await previewMember(a.memberId);
      expect(blocked.allowed).toBe(false);
      expect(blocked.token).toBe("");
      await expect(
        admin.gym.management.updateTestEntry({
          entityType: "payment",
          entityId: a.paymentId,
          data: { amount: 100 },
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await receipt(a.paymentId)).toEqual(originalReceipt);
      const preview = await previewMember(a.memberId, "designate");
      expect(preview.counts.receipts).toBe(1);
      await expect(
        admin.gym.management.confirmAction({
          token: preview.token,
          confirmName: "wrong",
          reason: "Test",
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(confirm(preview)).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
      await confirm(preview, "Explicit fictional integration fixture.");
      expect((await previewMember(a.memberId)).allowed).toBe(true);
      await expect(
        caller(a.token).gym.management.memberRecords({ memberId: a.memberId })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    } finally {
      delete process.env.GYMFLOW_ISOLATED_TEST_ENV;
    }
  });
});

describe("Member operations preserve history and isolate deletion", () => {
  it("edits profile and future anchor without rewriting an existing due or paid receipt", async () => {
    const a = await fixture("edit");
    const before = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    const paid = await receipt(a.paymentId);
    await admin.gym.management.updateMember({
      memberId: a.memberId,
      name: `${prefix} Edited`,
      phone: "98765432109876543210",
      joinedOn: "2026-01-12",
      firstDueOn: "2026-01-31",
      login: `${prefix}-edited@test.local`,
      password: "ChangedPassword123!",
    });
    const after = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    expect(after.member.name).toBe(`${prefix} Edited`);
    expect(after.member.firstDueOn).toBe("2026-01-31");
    expect(after.entries.filter(e => e.entityType === "charge")).toEqual(
      before.entries
        .filter(e => e.entityType === "charge")
        .map(e => ({ ...e, label: `${prefix} Edited — charge #${e.entityId}` }))
    );
    expect(await receipt(a.paymentId)).toEqual(paid);
    expect(await caller(a.token).gym.session()).toBeNull();
  });
  it("archives and restores separately while retaining all history, blocking login/check-in/new dues", async () => {
    const a = await fixture("archive");
    const before = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    await admin.gym.management.archiveMember({ memberId: a.memberId });
    const archived = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    expect(archived.archived).toBe(true);
    expect(archived.member.active).toBe(false);
    expect(archived.entries).toEqual(before.entries);
    expect(await caller(a.token).gym.session()).toBeNull();
    await expect(
      admin.gym.checkIn({ memberId: a.memberId })
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller().gym.login({
        login: before.member.login,
        password: "ManagementTest123!",
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // No billing generator is invoked: it processes every active gym member.
    await admin.gym.management.restoreMember({ memberId: a.memberId });
    const restored = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    expect(restored.archived).toBe(false);
    expect(restored.member.active).toBe(true);
    expect(restored.entries).toEqual(before.entries);
  });
  it("deletes active test A without archiving or changing member B, their receipt or totals", async () => {
    const a = await fixture("delete-A", true),
      b = await fixture("delete-B", true);
    const beforeB = await admin.gym.profile({ memberId: b.memberId });
    const receiptB = await receipt(b.paymentId);
    const preview = await previewMember(a.memberId);
    expect(preview.allowed).toBe(true);
    expect(preview.counts).toMatchObject({
      profiles: 1,
      logins: 1,
      dues: 1,
      receipts: 1,
      allocations: 1,
      attendance: 1,
      checkoutCorrections: 1,
      weights: 1,
      workouts: 1,
      prs: 1,
    });
    await confirm(preview);
    await expect(
      admin.gym.management.memberRecords({ memberId: a.memberId })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      await db
        .select()
        .from(S.gymAccounts)
        .where(eq(S.gymAccounts.id, a.accountId))
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(S.gymSessions)
        .where(eq(S.gymSessions.accountId, a.accountId))
    ).toHaveLength(0);
    expect(await receipt(a.paymentId)).toBeUndefined();
    expect(await admin.gym.profile({ memberId: b.memberId })).toEqual(beforeB);
    expect(await receipt(b.paymentId)).toEqual(receiptB);
    await expect(confirm(preview)).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("rejects stale confirmations without removing records", async () => {
    const a = await fixture("stale", true);
    const preview = await previewMember(a.memberId);
    await db.insert(S.gymWorkouts).values({
      memberId: a.memberId,
      performedOn: "2026-01-11",
      exercise: "Fictional press",
      sets: 2,
      reps: 10,
      weightKg: "20.00",
      note: "After preview",
    });
    await expect(confirm(preview)).rejects.toMatchObject({ code: "CONFLICT" });
    const records = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    expect(records.counts.workouts).toBe(2);
    expect(records.counts.receipts).toBe(1);
  });
  it("rolls back every child deletion and confirmation consumption when the transaction fails", async () => {
    const a = await fixture("rollback", true);
    const before = await admin.gym.management.memberRecords({
      memberId: a.memberId,
    });
    const preview = await previewMember(a.memberId);
    const original = db.transaction.bind(db);
    const spy = vi.spyOn(db, "transaction").mockImplementation(((
      callback: any,
      config: any
    ) =>
      original(
        async tx =>
          callback(
            new Proxy(tx, {
              get(target, property) {
                if (property === "delete")
                  return (table: any) => {
                    if (table === S.gymMembers)
                      throw new Error("Injected final-delete failure");
                    return target.delete(table);
                  };
                const value = Reflect.get(target, property);
                return typeof value === "function" ? value.bind(target) : value;
              },
            })
          ),
        config
      )) as any);
    try {
      await expect(confirm(preview)).rejects.toThrow(
        "Injected final-delete failure"
      );
    } finally {
      spy.mockRestore();
    }
    expect(
      await admin.gym.management.memberRecords({ memberId: a.memberId })
    ).toEqual(before);
    await confirm(preview);
  });
  it("blocks cross-member financial links and preserves both profiles", async () => {
    const a = await fixture("cross-A", true),
      b = await fixture("cross-B", true);
    const [{ id: allocationId }] = await db
      .insert(S.gymAllocations)
      .values({ paymentId: a.paymentId, chargeId: b.chargeId, amount: 1 })
      .$returningId();
    try {
      expect((await previewMember(a.memberId)).allowed).toBe(false);
      expect((await previewMember(b.memberId)).allowed).toBe(false);
      expect(await receipt(a.paymentId)).toBeDefined();
      expect(await receipt(b.paymentId)).toBeDefined();
    } finally {
      await db
        .delete(S.gymAllocations)
        .where(eq(S.gymAllocations.id, allocationId));
    }
  });
});

describe("Individual test entry operations", () => {
  it("applies a surviving test advance after deleting one test receipt", async () => {
    const a = await fixture("advance", true);
    await admin.gym.management.updateTestEntry({
      entityType: "charge",
      entityId: a.chargeId,
      data: { amount: 10000 },
    });
    await admin.gym.management.updateTestEntry({
      entityType: "payment",
      entityId: a.paymentId,
      data: { amount: 10000 },
    });
    await db.insert(S.gymPayments).values({
      memberId: a.memberId,
      receipt: `${prefix}-advance-surviving`,
      amount: 5000,
      method: "Cash",
      note: "Fictional advance",
      paidAt: new Date("2026-01-11T04:30:00Z"),
      recordedBy: adminId,
    });
    const preview = await admin.gym.management.previewAction({
      entityType: "payment",
      entityId: a.paymentId,
      action: "delete",
    });
    await admin.gym.management.confirmAction({
      token: preview.token,
      confirmName: preview.name,
    });
    const profile = await admin.gym.profile({ memberId: a.memberId });
    expect(profile.fees.outstanding).toBe(5000);
    expect(profile.fees.credit).toBe(0);
  });
  it("edits test financial entries and recomputes balances without changing another member", async () => {
    const a = await fixture("entries-A", true),
      b = await fixture("entries-B", true);
    const beforeB = await admin.gym.profile({ memberId: b.memberId });
    await admin.gym.management.updateTestEntry({
      entityType: "payment",
      entityId: a.paymentId,
      data: {
        amount: 200000,
        paidAt: "2026-01-12T04:30:00Z",
        method: "UPI",
        note: "Edited fictional payment",
      },
    });
    expect(
      (await admin.gym.profile({ memberId: a.memberId })).fees.outstanding
    ).toBe(50000);
    await admin.gym.management.updateTestEntry({
      entityType: "charge",
      entityId: a.chargeId,
      data: { amount: 0, dueOn: "2026-01-12" },
    });
    expect(
      (await admin.gym.profile({ memberId: a.memberId })).fees.outstanding
    ).toBe(0);
    expect(
      (await admin.gym.profile({ memberId: a.memberId })).fees.credit
    ).toBe(200000);
    expect(await admin.gym.profile({ memberId: b.memberId })).toEqual(beforeB);
    const preview = await admin.gym.management.previewAction({
      entityType: "payment",
      entityId: a.paymentId,
      action: "delete",
    });
    await admin.gym.management.confirmAction({
      token: preview.token,
      confirmName: preview.name,
    });
    expect(await receipt(a.paymentId)).toBeUndefined();
    expect(
      (await admin.gym.profile({ memberId: a.memberId })).fees.credit
    ).toBe(0);
  });
  it("protects a paid live receipt when only its linked charge is designated test", async () => {
    const a = await fixture("protected-link");
    await markTestRecord(
      db,
      "charge",
      a.chargeId,
      adminId,
      "Only this charge is a fictional test entry."
    );
    const paid = await receipt(a.paymentId);
    process.env.GYMFLOW_ISOLATED_TEST_ENV = "0";
    try {
      const preview = await admin.gym.management.previewAction({
        entityType: "charge",
        entityId: a.chargeId,
        action: "delete",
      });
      expect(preview.allowed).toBe(false);
      await expect(
        admin.gym.management.updateTestEntry({
          entityType: "charge",
          entityId: a.chargeId,
          data: { amount: 100 },
        })
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(await receipt(a.paymentId)).toEqual(paid);
      expect(
        await db
          .select()
          .from(S.gymAllocations)
          .where(eq(S.gymAllocations.chargeId, a.chargeId))
      ).toHaveLength(1);
    } finally {
      delete process.env.GYMFLOW_ISOLATED_TEST_ENV;
    }
  });
  it("edits visits, weights and workouts and rejects duplicate weeks/open visits", async () => {
    const a = await fixture("fitness", true);
    await admin.gym.management.updateTestEntry({
      entityType: "visit",
      entityId: a.visitId,
      data: {
        checkIn: "2026-01-10T12:40:00Z",
        checkOut: "2026-01-10T13:35:00Z",
      },
    });
    await admin.gym.management.updateTestEntry({
      entityType: "weight",
      entityId: a.weightId,
      data: { measuredOn: "2026-01-11", kg: 74.25 },
    });
    await admin.gym.management.updateTestEntry({
      entityType: "workout",
      entityId: a.workoutId,
      data: {
        exercise: "Fictional squat",
        performedOn: "2026-01-11",
        sets: 4,
        reps: 6,
        weightKg: 55,
        note: "Edited test",
      },
    });
    const profile = await admin.gym.profile({ memberId: a.memberId });
    expect(profile.weights).toHaveLength(1);
    expect(Number(profile.weights[0].kg)).toBe(74.25);
    expect(profile.prs[0].weightKg).toBe(55);
    const [{ id: secondWeight }] = await db
      .insert(S.gymWeights)
      .values({
        memberId: a.memberId,
        measuredOn: "2026-01-17",
        weekStart: "2026-01-12",
        kg: "74.00",
      })
      .$returningId();
    await expect(
      admin.gym.management.updateTestEntry({
        entityType: "weight",
        entityId: secondWeight,
        data: { measuredOn: "2026-01-11" },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await db.insert(S.gymVisits).values({
      memberId: a.memberId,
      checkIn: new Date(),
      openMemberId: a.memberId,
    });
    await expect(
      admin.gym.management.updateTestEntry({
        entityType: "visit",
        entityId: a.visitId,
        data: { checkOut: null },
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const preview = await admin.gym.management.previewAction({
      entityType: "visit",
      entityId: a.visitId,
      action: "delete",
    });
    expect(preview.counts.checkoutCorrections).toBe(1);
    await admin.gym.management.confirmAction({
      token: preview.token,
      confirmName: preview.name,
    });
    expect(
      await db
        .select()
        .from(S.gymVisitCorrections)
        .where(eq(S.gymVisitCorrections.visitId, a.visitId))
    ).toHaveLength(0);
  });
  it("keeps normal weight and workout precision and ranges when an administrator edits test entries", async () => {
    const a = await fixture("normal-fitness-values", true);
    const member = caller(a.token);
    for (const values of [
      { kg: 74.25, weightKg: 40.25 },
      { kg: 450.25, weightKg: 1250.25 },
    ]) {
      // Create/update through the normal member workflow first. Management
      // must accept the same stored values when editing other entry details.
      await member.gym.saveWeight({ measuredOn: "2026-01-10", kg: values.kg });
      await member.gym.saveWorkout({
        id: a.workoutId,
        performedOn: "2026-01-10",
        exercise: "Fictional precision lift",
        sets: 3,
        reps: 5,
        weightKg: values.weightKg,
        note: "Saved through normal member workflow",
      });
      await admin.gym.management.updateTestEntry({
        entityType: "weight",
        entityId: a.weightId,
        data: { measuredOn: "2026-01-11", kg: values.kg },
      });
      await admin.gym.management.updateTestEntry({
        entityType: "workout",
        entityId: a.workoutId,
        data: {
          weightKg: values.weightKg,
          note: "Edited without changing the lift",
        },
      });
      const profile = await member.gym.profile({});
      expect(profile.weights).toHaveLength(1);
      expect(profile.weights[0]).toMatchObject({
        kg: values.kg.toFixed(2),
        measuredOn: "2026-01-11",
      });
      expect(profile.workouts).toHaveLength(1);
      expect(profile.workouts[0]).toMatchObject({
        weightKg: values.weightKg.toFixed(2),
        note: "Edited without changing the lift",
      });
      expect(profile.prs[0].weightKg).toBe(values.weightKg);
    }
  });

  it("edits and deletes an explicitly designated test expense using its own date, without fee changes", async () => {
    const [{ id: expenseId }] = await db
      .insert(S.gymExpenses)
      .values({
        amount: 10000,
        spentOn: "2026-01-01",
        category: "Test",
        description: "Fictional historical expense",
        method: "Cash",
        requestId: newToken(),
        recordedBy: adminId,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .$returningId();
    expenses.push(expenseId);
    await markTestRecord(
      db,
      "expense",
      expenseId,
      adminId,
      "Fictional integration expense."
    );
    process.env.GYMFLOW_ISOLATED_TEST_ENV = "0";
    try {
      await admin.gym.management.updateTestEntry({
        entityType: "expense",
        entityId: expenseId,
        data: {
          amount: 2147483647,
          spentOn: "2025-12-31",
          category: "Equipment",
          description: "Edited fictional expense",
          method: "Card",
        },
      });
      const [expense] = await db
        .select()
        .from(S.gymExpenses)
        .where(eq(S.gymExpenses.id, expenseId));
      expect(expense).toMatchObject({
        amount: 2147483647,
        spentOn: "2025-12-31",
        method: "Card",
      });
      await expect(
        admin.gym.management.updateTestEntry({
          entityType: "expense",
          entityId: expenseId,
          data: { spentOn: "2099-01-01" },
        })
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      const preview = await admin.gym.management.previewAction({
        entityType: "expense",
        entityId: expenseId,
        action: "delete",
      });
      await admin.gym.management.confirmAction({
        token: preview.token,
        confirmName: preview.name,
      });
      expect(
        await db
          .select()
          .from(S.gymExpenses)
          .where(eq(S.gymExpenses.id, expenseId))
      ).toHaveLength(0);
    } finally {
      delete process.env.GYMFLOW_ISOLATED_TEST_ENV;
    }
  });
});
