import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import * as S from "../../drizzle/schema";
import { istDay, personalRecords, weekStart } from "../../shared/gym";
import { router } from "../_core/trpc";
import { database, hashPassword, newToken, tokenHash } from "./auth";
import { administrator } from "./procedures";
import { memberAppGraph } from "../member-app/management";
import {
  isTestEnvironment,
  isTestRecord,
  markTestRecord,
  type TestEntity,
} from "./test-records";

const entityType = z.enum([
  "member",
  "charge",
  "payment",
  "visit",
  "weight",
  "workout",
  "expense",
]);
const id = z.number().int().positive();
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(value => {
    const date = new Date(`${value}T12:00:00Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  }, "Choose a valid date.");
const instant = z.string().datetime({ offset: true });
const amount = z.number().int().min(0).max(2147483647);
const method = z.enum(["Cash", "UPI", "Bank transfer", "Card", "Other"]);
const tables = {
  member: S.gymMembers,
  charge: S.gymCharges,
  payment: S.gymPayments,
  visit: S.gymVisits,
  weight: S.gymWeights,
  workout: S.gymWorkouts,
  expense: S.gymExpenses,
};
const error = (
  message: string,
  code: "BAD_REQUEST" | "FORBIDDEN" | "CONFLICT" | "NOT_FOUND" = "BAD_REQUEST"
): never => {
  throw new TRPCError({ code, message });
};
async function rows(
  tx: any,
  table: any,
  condition: any,
  lock = false
): Promise<any[]> {
  let query = tx.select().from(table).where(condition);
  if (table.id) query = query.orderBy(asc(table.id));
  else if (table.tokenHash) query = query.orderBy(asc(table.tokenHash));
  if (lock) query = query.for("update");
  return query;
}
async function byIds(
  tx: any,
  table: any,
  field: any,
  ids: number[],
  lock = false
) {
  return ids.length ? rows(tx, table, inArray(field, ids), lock) : [];
}
function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
async function audit(
  tx: any,
  actorId: number,
  action: string,
  kind: TestEntity,
  entityId: number,
  details: unknown
) {
  await tx.insert(S.gymManagementAudit).values({
    actorId,
    action,
    entityType: kind,
    entityId,
    details: JSON.stringify(details),
    createdAt: new Date(),
  });
}

// Both ends of every allocation are inspected. Never hide or remove a foreign
// member's link just to make a deletion succeed.
async function memberGraph(tx: any, memberId: number, lock = false) {
  const [person] = await rows(
    tx,
    S.gymMembers,
    eq(S.gymMembers.id, memberId),
    lock
  );
  if (!person) return error("Member not found.", "NOT_FOUND");
  const charges = await rows(
    tx,
    S.gymCharges,
    eq(S.gymCharges.memberId, memberId),
    lock
  );
  const payments = await rows(
    tx,
    S.gymPayments,
    eq(S.gymPayments.memberId, memberId),
    lock
  );
  const visits = await rows(
    tx,
    S.gymVisits,
    eq(S.gymVisits.memberId, memberId),
    lock
  );
  const weights = await rows(
    tx,
    S.gymWeights,
    eq(S.gymWeights.memberId, memberId),
    lock
  );
  const workouts = await rows(
    tx,
    S.gymWorkouts,
    eq(S.gymWorkouts.memberId, memberId),
    lock
  );
  const accounts = await rows(
    tx,
    S.gymAccounts,
    eq(S.gymAccounts.memberId, memberId),
    lock
  );
  const accountIds = accounts.map(a => a.id);
  const sessions = await byIds(
    tx,
    S.gymSessions,
    S.gymSessions.accountId,
    accountIds,
    lock
  );
  const nfcConfirmations = await rows(
    tx,
    S.gymNfcConfirmations,
    eq(S.gymNfcConfirmations.memberId, memberId),
    lock
  );
  const corrections = await byIds(
    tx,
    S.gymVisitCorrections,
    S.gymVisitCorrections.visitId,
    visits.map(v => v.id),
    lock
  );
  const chargeIds = charges.map(c => c.id),
    paymentIds = payments.map(p => p.id);
  const allocationConditions = [
    chargeIds.length && inArray(S.gymAllocations.chargeId, chargeIds),
    paymentIds.length && inArray(S.gymAllocations.paymentId, paymentIds),
  ].filter(Boolean);
  const allocations = allocationConditions.length
    ? await rows(
        tx,
        S.gymAllocations,
        or(...(allocationConditions as any[])),
        lock
      )
    : [];
  const foreignLinks = allocations.filter(
    a => !chargeIds.includes(a.chargeId) || !paymentIds.includes(a.paymentId)
  );
  const archives = await rows(
    tx,
    S.gymMemberArchives,
    eq(S.gymMemberArchives.memberId, memberId),
    lock
  );
  const identities: { kind: TestEntity; ids: number[] }[] = [
    { kind: "member", ids: [memberId] },
    { kind: "charge", ids: chargeIds },
    { kind: "payment", ids: paymentIds },
    { kind: "visit", ids: visits.map(v => v.id) },
    { kind: "weight", ids: weights.map(w => w.id) },
    { kind: "workout", ids: workouts.map(w => w.id) },
  ];
  const classifications: any[] = [];
  for (const item of identities)
    if (item.ids.length)
      classifications.push(
        ...(await rows(
          tx,
          S.gymTestRecords,
          and(
            eq(S.gymTestRecords.entityType, item.kind),
            inArray(S.gymTestRecords.entityId, item.ids)
          ),
          lock
        ))
      );
  // A member account should never have recorded other people's payments or
  // administrative activity. Existing foreign references must remain intact.
  const accountReferences: any[] = [];
  if (accountIds.length) {
    const nfcAccountReferences = await byIds(
      tx,
      S.gymNfcConfirmations,
      S.gymNfcConfirmations.accountId,
      accountIds,
      lock
    );
    accountReferences.push(
      ...nfcAccountReferences.filter(row => row.memberId !== memberId)
    );
    for (const [table, field, own] of [
      [S.gymPayments, S.gymPayments.recordedBy, paymentIds],
      [S.gymExpenses, S.gymExpenses.recordedBy, []],
      [
        S.gymVisitCorrections,
        S.gymVisitCorrections.correctedBy,
        corrections.map(c => c.id),
      ],
      [S.gymTestRecords, S.gymTestRecords.declaredBy, []],
      [S.gymMemberArchives, S.gymMemberArchives.archivedBy, []],
      [S.gymActionPreviews, S.gymActionPreviews.actorId, []],
      [S.gymManagementAudit, S.gymManagementAudit.actorId, []],
    ] as any[]) {
      const referenced = await byIds(tx, table, field, accountIds, lock);
      accountReferences.push(
        ...referenced.filter(row => !own.includes(row.id))
      );
    }
  }
  return {
    person,
    charges,
    payments,
    allocations,
    visits,
    corrections,
    weights,
    workouts,
    accounts,
    sessions,
    nfcConfirmations,
    archives,
    classifications,
    foreignLinks,
    accountReferences,
    memberApp: await memberAppGraph(tx, memberId),
  };
}
type Graph = Awaited<ReturnType<typeof memberGraph>>;
function counts(graph: Graph): Record<string, number> {
  return {
    profiles: 1,
    logins: graph.accounts.length,
    sessions: graph.sessions.length,
    nfcConfirmations: graph.nfcConfirmations.length,
    dues: graph.charges.length,
    payments: graph.payments.length,
    receipts: graph.payments.length,
    allocations: graph.allocations.length,
    attendance: graph.visits.length,
    checkoutCorrections: graph.corrections.length,
    weights: graph.weights.length,
    workouts: graph.workouts.length,
    prs: personalRecords(graph.workouts).length,
    ...graph.memberApp.counts,
  };
}
function graphBlock(graph: Graph) {
  if (graph.foreignLinks.length)
    return "Financial allocations link this member to another member. Correct those links before managing test data.";
  if (graph.accountReferences.length)
    return "This login recorded or managed other records. Archive the member to preserve that history.";
  return null;
}
async function entityState(
  tx: any,
  kind: TestEntity,
  entityId: number,
  lock = false
) {
  if (kind === "member") {
    const graph = await memberGraph(tx, entityId, lock);
    const isTest = await isTestRecord(tx, kind, entityId);
    return {
      kind,
      entityId,
      memberId: entityId,
      row: graph.person,
      graph,
      name: graph.person.name,
      counts: counts(graph),
      isTest,
      blockedReason: graphBlock(graph),
      snapshot: graph,
    };
  }
  const table = tables[kind];
  let [row] = await rows(tx, table, eq(table.id, entityId));
  if (!row) return error("That entry no longer exists.", "NOT_FOUND");
  const memberId: number | undefined = row.memberId;
  let graph: Graph | null = null;
  if (memberId !== undefined) {
    graph = await memberGraph(tx, memberId, lock);
    [row] = await rows(tx, table, eq(table.id, entityId), lock);
    if (!row) return error("That entry no longer exists.", "NOT_FOUND");
  } else if (lock) [row] = await rows(tx, table, eq(table.id, entityId), true);
  const isTest = await isTestRecord(tx, kind, entityId, memberId);
  const name =
    kind === "expense"
      ? `Expense #${entityId}: ${row.description}`
      : `${graph!.person.name} — ${kind} #${entityId}`;
  let blockedReason = graph?.foreignLinks.length ? graphBlock(graph) : null;
  const affected: Record<string, number> = { [kind]: 1 };
  if (graph && (kind === "charge" || kind === "payment")) {
    const linked = graph.allocations.filter(a =>
      kind === "charge" ? a.chargeId === entityId : a.paymentId === entityId
    );
    affected.allocations = linked.length;
    for (const allocation of linked) {
      const otherKind = kind === "charge" ? "payment" : "charge";
      const otherId =
        kind === "charge" ? allocation.paymentId : allocation.chargeId;
      if (
        !isTestEnvironment() &&
        !(await isTestRecord(tx, otherKind, otherId, memberId))
      )
        blockedReason =
          "This test entry is allocated to protected financial history. Designate the related test records explicitly before changing it.";
    }
  }
  if (graph && kind === "visit")
    affected.checkoutCorrections = graph.corrections.filter(
      c => c.visitId === entityId
    ).length;
  const classifications = await rows(
    tx,
    S.gymTestRecords,
    and(
      eq(S.gymTestRecords.entityType, kind),
      eq(S.gymTestRecords.entityId, entityId)
    ),
    lock
  );
  return {
    kind,
    entityId,
    memberId,
    row,
    graph,
    name,
    counts: affected,
    isTest,
    blockedReason,
    snapshot: { row, graph, classifications },
  };
}
function permission(state: Awaited<ReturnType<typeof entityState>>) {
  return (
    state.blockedReason ||
    (!isTestEnvironment() && !state.isTest
      ? "Protected record. Only an explicitly designated test record or the isolated test database can be changed or deleted."
      : null)
  );
}

async function deleteEntity(
  tx: any,
  state: Awaited<ReturnType<typeof entityState>>
) {
  const { kind, entityId, graph } = state;
  if (kind === "member") {
    const g = graph!;
    for (const [table, field, values] of [
      [S.gymAllocations, S.gymAllocations.id, g.allocations.map(a => a.id)],
      [
        S.gymVisitCorrections,
        S.gymVisitCorrections.id,
        g.corrections.map(c => c.id),
      ],
      [S.gymSessions, S.gymSessions.accountId, g.accounts.map(a => a.id)],
      [
        S.gymNfcConfirmations,
        S.gymNfcConfirmations.tokenHash,
        g.nfcConfirmations.map(c => c.tokenHash),
      ],
      [S.gymPayments, S.gymPayments.id, g.payments.map(p => p.id)],
      [S.gymCharges, S.gymCharges.id, g.charges.map(c => c.id)],
      [S.gymVisits, S.gymVisits.id, g.visits.map(v => v.id)],
      [S.gymWeights, S.gymWeights.id, g.weights.map(w => w.id)],
      [S.gymWorkouts, S.gymWorkouts.id, g.workouts.map(w => w.id)],
      [S.gymAccounts, S.gymAccounts.id, g.accounts.map(a => a.id)],
      [S.gymTestRecords, S.gymTestRecords.id, g.classifications.map(c => c.id)],
    ] as any[])
      if (values.length) await tx.delete(table).where(inArray(field, values));
    await tx
      .delete(S.gymMemberArchives)
      .where(eq(S.gymMemberArchives.memberId, entityId));
    await tx.delete(S.gymMembers).where(eq(S.gymMembers.id, entityId));
    return;
  }
  if (kind === "charge" || kind === "payment")
    await tx
      .delete(S.gymAllocations)
      .where(
        kind === "charge"
          ? eq(S.gymAllocations.chargeId, entityId)
          : eq(S.gymAllocations.paymentId, entityId)
      );
  if (kind === "visit")
    await tx
      .delete(S.gymVisitCorrections)
      .where(eq(S.gymVisitCorrections.visitId, entityId));
  const table = tables[kind];
  await tx.delete(table).where(eq(table.id, entityId));
  await tx
    .delete(S.gymTestRecords)
    .where(
      and(
        eq(S.gymTestRecords.entityType, kind),
        eq(S.gymTestRecords.entityId, entityId)
      )
    );
  if (kind === "charge" || kind === "payment")
    await allocateTestCredit(tx, state.memberId!);
}

// Reallocating test credit only ever adds links between test charges and test
// receipts. Existing allocations to protected history are left untouched.
async function allocateTestCredit(tx: any, memberId: number) {
  const graph = await memberGraph(tx, memberId, true);
  if (graph.foreignLinks.length) return error(graphBlock(graph)!, "CONFLICT");
  const charges: any[] = [],
    payments: any[] = [];
  for (const charge of graph.charges)
    if (
      isTestEnvironment() ||
      (await isTestRecord(tx, "charge", charge.id, memberId))
    )
      charges.push(charge);
  for (const payment of graph.payments)
    if (
      isTestEnvironment() ||
      (await isTestRecord(tx, "payment", payment.id, memberId))
    )
      payments.push(payment);
  charges.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.id - b.id);
  payments.sort(
    (a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.id - b.id
  );
  const allocations = [...graph.allocations];
  for (const payment of payments) {
    let credit =
      payment.amount -
      allocations
        .filter(a => a.paymentId === payment.id)
        .reduce((s, a) => s + a.amount, 0);
    for (const charge of charges) {
      const balance =
        charge.amount -
        allocations
          .filter(a => a.chargeId === charge.id)
          .reduce((s, a) => s + a.amount, 0);
      const applied = Math.min(credit, balance);
      if (applied <= 0) continue;
      const entry = {
        paymentId: payment.id,
        chargeId: charge.id,
        amount: applied,
      };
      await tx.insert(S.gymAllocations).values(entry);
      allocations.push(entry);
      credit -= applied;
    }
  }
}

const entryData = z
  .object({
    amount: amount.optional(),
    dueOn: day.optional(),
    paidAt: instant.optional(),
    method: method.optional(),
    note: z.string().trim().max(500).optional(),
    checkIn: instant.optional(),
    checkOut: instant.nullable().optional(),
    measuredOn: day.optional(),
    kg: z.number().min(1).max(500).optional(),
    performedOn: day.optional(),
    exercise: z.string().trim().min(2).max(100).optional(),
    sets: z.number().int().min(1).max(100).optional(),
    reps: z.number().int().min(1).max(1000).optional(),
    weightKg: z.number().min(0).max(2000).optional(),
    spentOn: day.optional(),
    category: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();
async function updateEntry(
  tx: any,
  state: Awaited<ReturnType<typeof entityState>>,
  data: z.infer<typeof entryData>
) {
  const kind = state.kind;
  const allowed: Record<string, string[]> = {
    charge: ["amount", "dueOn"],
    payment: ["amount", "paidAt", "method", "note"],
    visit: ["checkIn", "checkOut"],
    weight: ["measuredOn", "kg"],
    workout: ["performedOn", "exercise", "sets", "reps", "weightKg", "note"],
    expense: ["amount", "spentOn", "category", "description", "method"],
  };
  if (!allowed[kind])
    return error("Use Edit Member to change the member profile.");
  if (
    !Object.keys(data).length ||
    Object.keys(data).some(key => !allowed[kind].includes(key))
  )
    return error("Choose supported fields for this entry.");
  const patch: any = { ...data };
  for (const field of ["paidAt", "checkIn", "checkOut"])
    if (typeof patch[field] === "string") patch[field] = new Date(patch[field]);
  const next = { ...state.row, ...patch };
  if (data.amount !== undefined && kind !== "charge" && data.amount <= 0)
    return error("The amount must be greater than zero.");
  if ((kind === "charge" || kind === "payment") && next.amount > 100000000)
    return error("The amount exceeds the fee ledger limit.");
  if (kind === "payment" && next.method === "Card")
    return error("Choose a payment method supported by Fees & Payments.");
  if (kind === "visit") {
    if (
      next.checkIn > new Date() ||
      (next.checkOut &&
        (next.checkOut < next.checkIn || next.checkOut > new Date()))
    )
      return error(
        "A visit must end after check-in and cannot be in the future."
      );
    patch.openMemberId = next.checkOut === null ? state.memberId : null;
  }
  if (kind === "weight") {
    if (next.measuredOn > istDay())
      return error("A weigh-in cannot be in the future.");
    patch.weekStart = weekStart(next.measuredOn);
    if (data.kg !== undefined) patch.kg = data.kg.toFixed(2);
  }
  if (kind === "workout") {
    if (next.performedOn > istDay())
      return error("A workout cannot be in the future.");
    if (data.weightKg !== undefined) patch.weightKg = data.weightKg.toFixed(2);
  }
  if (kind === "payment" && next.paidAt > new Date())
    return error("A receipt cannot be dated in the future.");
  if (kind === "expense") {
    if (next.spentOn > istDay())
      return error("An expense cannot be dated in the future.");
    patch.updatedAt = new Date();
  }
  if (kind === "charge" || kind === "payment")
    await tx
      .delete(S.gymAllocations)
      .where(
        kind === "charge"
          ? eq(S.gymAllocations.chargeId, state.entityId)
          : eq(S.gymAllocations.paymentId, state.entityId)
      );
  const table = tables[kind];
  await tx.update(table).set(patch).where(eq(table.id, state.entityId));
  if (kind === "charge" || kind === "payment")
    await allocateTestCredit(tx, state.memberId!);
}

export const managementRouter = router({
  memberMeta: administrator.query(async () => {
    const db = await database();
    const people = await db
      .select({ id: S.gymMembers.id })
      .from(S.gymMembers)
      .orderBy(asc(S.gymMembers.id));
    const result: {
      memberId: number;
      isTest: boolean;
      archived: boolean;
      canDelete: boolean;
      deleteBlockedReason: string | null;
      login: string | null;
    }[] = [];
    for (const person of people) {
      const state = await entityState(db, "member", person.id);
      const blocked = permission(state);
      result.push({
        memberId: person.id,
        isTest: state.isTest,
        archived: !!state.graph!.archives.length,
        canDelete: !blocked,
        deleteBlockedReason: blocked,
        login: state.graph!.accounts[0]?.login || null,
      });
    }
    return result;
  }),
  memberRecords: administrator
    .input(z.object({ memberId: id }))
    .query(async ({ input }) => {
      const db = await database();
      const graph = await memberGraph(db, input.memberId);
      const entries: {
        entityType: Exclude<TestEntity, "member" | "expense">;
        entityId: number;
        label: string;
        isTest: boolean;
        canModify: boolean;
        blockedReason: string | null;
        data: Record<string, any>;
      }[] = [];
      for (const [kind, values] of [
        ["charge", graph.charges],
        ["payment", graph.payments],
        ["visit", graph.visits],
        ["weight", graph.weights],
        ["workout", graph.workouts],
      ] as const) {
        for (const row of values) {
          const state = await entityState(db, kind, row.id);
          const blocked = permission(state);
          entries.push({
            entityType: kind,
            entityId: row.id,
            label: state.name,
            isTest: state.isTest,
            canModify: !blocked,
            blockedReason: blocked,
            data: row,
          });
        }
      }
      return {
        member: { ...graph.person, login: graph.accounts[0]?.login || "" },
        isTest: await isTestRecord(db, "member", input.memberId),
        archived: !!graph.archives.length,
        counts: counts(graph),
        entries,
      };
    }),
  updateMember: administrator
    .input(
      z.object({
        memberId: id,
        name: z.string().trim().min(2).max(160),
        phone: z
          .string()
          .transform(value => value.replace(/[^0-9+]/g, ""))
          .pipe(z.string().min(8).max(20)),
        joinedOn: day,
        firstDueOn: day,
        login: z.string().trim().min(3).max(190),
        password: z.string().min(8).max(128).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.firstDueOn < input.joinedOn)
        return error("First monthly due date must be on or after joining.");
      const db = await database();
      const passwordHash = input.password
        ? await hashPassword(input.password)
        : undefined;
      try {
        await db.transaction(async tx => {
          const graph = await memberGraph(tx, input.memberId, true);
          const account = graph.accounts[0];
          if (!account)
            return error(
              "This member has no login. Contact the administrator to repair the account.",
              "CONFLICT"
            );
          await tx
            .update(S.gymMembers)
            .set({
              name: input.name,
              phone: input.phone,
              joinedOn: input.joinedOn,
              firstDueOn: input.firstDueOn,
            })
            .where(eq(S.gymMembers.id, input.memberId));
          await tx
            .update(S.gymAccounts)
            .set({
              name: input.name,
              login: input.login.toLowerCase(),
              ...(passwordHash ? { passwordHash } : {}),
            })
            .where(eq(S.gymAccounts.id, account.id));
          if (passwordHash || account.login !== input.login.toLowerCase())
            await tx
              .delete(S.gymSessions)
              .where(eq(S.gymSessions.accountId, account.id));
          await audit(
            tx,
            ctx.account.id,
            "edit-member",
            "member",
            input.memberId,
            {
              before: graph.person,
              after: {
                name: input.name,
                phone: input.phone,
                joinedOn: input.joinedOn,
                firstDueOn: input.firstDueOn,
              },
              loginChanged: account.login !== input.login.toLowerCase(),
              passwordChanged: !!passwordHash,
              billingHistoryPreserved: true,
            }
          );
        });
      } catch (cause) {
        if (
          [cause as any, (cause as any)?.cause].some(
            value => value?.code === "ER_DUP_ENTRY" || value?.code === "23505"
          )
        )
          return error(
            "That phone number or login is already registered.",
            "CONFLICT"
          );
        throw cause;
      }
      return { success: true };
    }),
  archiveMember: administrator
    .input(z.object({ memberId: id }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await db.transaction(async tx => {
        const graph = await memberGraph(tx, input.memberId, true);
        if (graph.archives.length) return;
        await tx.insert(S.gymMemberArchives).values({
          memberId: input.memberId,
          archivedAt: new Date(),
          archivedBy: ctx.account.id,
          previousActive: graph.person.active,
        });
        await tx
          .update(S.gymMembers)
          .set({ active: false })
          .where(eq(S.gymMembers.id, input.memberId));
        if (graph.accounts.length)
          await tx.delete(S.gymSessions).where(
            inArray(
              S.gymSessions.accountId,
              graph.accounts.map(a => a.id)
            )
          );
        await audit(
          tx,
          ctx.account.id,
          "archive-member",
          "member",
          input.memberId,
          { name: graph.person.name, counts: counts(graph) }
        );
      });
      return { success: true };
    }),
  restoreMember: administrator
    .input(z.object({ memberId: id }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await db.transaction(async tx => {
        const graph = await memberGraph(tx, input.memberId, true);
        if (!graph.archives.length) return;
        await tx
          .update(S.gymMembers)
          .set({ active: graph.archives[0].previousActive })
          .where(eq(S.gymMembers.id, input.memberId));
        await tx
          .delete(S.gymMemberArchives)
          .where(eq(S.gymMemberArchives.memberId, input.memberId));
        await audit(
          tx,
          ctx.account.id,
          "restore-member",
          "member",
          input.memberId,
          { name: graph.person.name }
        );
      });
      return { success: true };
    }),
  previewAction: administrator
    .input(
      z.object({
        entityType,
        entityId: id,
        action: z.enum(["delete", "designate"]),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      return db.transaction(async tx => {
        const state = await entityState(
          tx,
          input.entityType,
          input.entityId,
          true
        );
        const blocked = input.action === "delete" ? permission(state) : null;
        const token = newToken();
        const expiresAt = new Date(Date.now() + 5 * 60000);
        if (!blocked)
          await tx.insert(S.gymActionPreviews).values({
            tokenHash: tokenHash(token),
            actorId: ctx.account.id,
            action: input.action,
            entityType: input.entityType,
            entityId: input.entityId,
            snapshotHash: digest(state.snapshot),
            expiresAt,
          });
        return {
          token: blocked ? "" : token,
          ...input,
          name: state.name,
          counts: state.counts,
          isTest: state.isTest,
          allowed: !blocked,
          blockedReason: blocked,
          expiresAt,
        };
      });
    }),
  confirmAction: administrator
    .input(
      z.object({
        token: z.string().regex(/^[a-f0-9]{64}$/),
        confirmName: z.string(),
        reason: z.string().trim().max(500).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await db.transaction(async tx => {
        const [preview] = await tx
          .select()
          .from(S.gymActionPreviews)
          .where(eq(S.gymActionPreviews.tokenHash, tokenHash(input.token)))
          .for("update");
        if (
          !preview ||
          preview.actorId !== ctx.account.id ||
          preview.consumedAt ||
          preview.expiresAt <= new Date()
        )
          return error(
            "This confirmation expired or was already used. Review a fresh preview.",
            "CONFLICT"
          );
        const kind = entityType.parse(preview.entityType);
        const state = await entityState(tx, kind, preview.entityId, true);
        if (input.confirmName !== state.name)
          return error(
            "Type the exact member or entry name shown in the confirmation."
          );
        if (digest(state.snapshot) !== preview.snapshotHash)
          return error(
            "The member or affected records changed. Review a fresh preview before continuing.",
            "CONFLICT"
          );
        if (preview.action === "designate") {
          if (!input.reason?.trim())
            return error("Give the reason this is test data.");
          await markTestRecord(
            tx,
            kind,
            preview.entityId,
            ctx.account.id,
            input.reason
          );
        } else if (preview.action === "delete") {
          const blocked = permission(state);
          if (blocked) return error(blocked, "FORBIDDEN");
          await deleteEntity(tx, state);
        } else return error("Unsupported confirmation action.");
        await tx
          .update(S.gymActionPreviews)
          .set({ consumedAt: new Date() })
          .where(eq(S.gymActionPreviews.tokenHash, preview.tokenHash));
        await audit(
          tx,
          ctx.account.id,
          `${preview.action}-test`,
          kind,
          preview.entityId,
          {
            name: state.name,
            counts: state.counts,
            reason: input.reason || "",
            isolated: isTestEnvironment(),
          }
        );
      });
      return { success: true };
    }),
  updateTestEntry: administrator
    .input(z.object({ entityType, entityId: id, data: entryData }))
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      try {
        await db.transaction(async tx => {
          const state = await entityState(
            tx,
            input.entityType,
            input.entityId,
            true
          );
          const blocked = permission(state);
          if (blocked) return error(blocked, "FORBIDDEN");
          await updateEntry(tx, state, input.data);
          await audit(
            tx,
            ctx.account.id,
            "edit-test-entry",
            input.entityType,
            input.entityId,
            { before: state.row, changed: input.data, name: state.name }
          );
        });
      } catch (cause) {
        if (
          [cause as any, (cause as any)?.cause].some(
            value => value?.code === "ER_DUP_ENTRY" || value?.code === "23505"
          )
        )
          return error(
            "This would create a duplicate weekly weight or a second open visit. Edit the existing entry instead.",
            "CONFLICT"
          );
        throw cause;
      }
      return { success: true };
    }),
});
