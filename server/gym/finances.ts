import { duplicateKey } from "../database-errors";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import * as S from "../../drizzle/schema";
import { istDay } from "../../shared/gym";
import { router } from "../_core/trpc";
import { database } from "./auth";
import { administrator } from "./procedures";
import { billInput, billInfo, uploadBill } from "./expense-bills";
import {
  isTestEnvironment,
  isTestRecord,
  markTestRecord,
} from "./test-records";

const monthInput = z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/);
const expenseInput = z.object({
  // All ledger amounts are integer paise, so fractional paise cannot be saved.
  amount: z.number().int().positive().max(2_147_483_647),
  spentOn: z
    .string()
    .regex(/^[1-9]\d{3}-\d{2}-\d{2}$/)
    .refine(value => {
      const parsed = new Date(`${value}T12:00:00Z`);
      return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === value
      );
    }, "Choose a valid expense date.")
    .refine(
      value => value <= istDay(),
      "The expense date cannot be in the future."
    ),
  category: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(1000),
  method: z.enum(["Cash", "UPI", "Bank transfer", "Card", "Other"]),
  requestId: z
    .string()
    .min(16)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/),
  isTest: z.boolean().default(false),
});

/** A calendar month in IST, expressed as a half-open UTC interval. */
export function istMonthRange(month: string) {
  const [year, number] = month.split("-").map(Number);
  const next =
    number === 12
      ? `${year + 1}-01`
      : `${year}-${String(number + 1).padStart(2, "0")}`;
  return {
    start: new Date(`${month}-01T00:00:00+05:30`),
    end: new Date(`${next}-01T00:00:00+05:30`),
    firstDay: `${month}-01`,
    nextDay: `${next}-01`,
  };
}

export const financeRouter = router({
  billInfo: administrator
    .input(z.object({ expenseId: z.number().int().positive() }))
    .query(({ input }) => billInfo(input.expenseId)),
  readBill: administrator
    .input(z.object({ expenseId: z.number().int().positive() }))
    .query(({ input }) => billInfo(input.expenseId, true)),
  uploadBill: administrator
    .input(billInput)
    .mutation(({ ctx, input }) => uploadBill(ctx.account.id, input)),
  summary: administrator
    .input(z.object({ month: monthInput }))
    .query(async ({ input }) => {
      const db = await database();
      const range = istMonthRange(input.month);
      const [receipts, rows] = await Promise.all([
        db
          .select({
            id: S.gymPayments.id,
            memberId: S.gymPayments.memberId,
            memberName: S.gymMembers.name,
            receipt: S.gymPayments.receipt,
            amount: S.gymPayments.amount,
            method: S.gymPayments.method,
            note: S.gymPayments.note,
            paidAt: S.gymPayments.paidAt,
            recordedBy: S.gymPayments.recordedBy,
          })
          .from(S.gymPayments)
          .innerJoin(S.gymMembers, eq(S.gymPayments.memberId, S.gymMembers.id))
          .where(
            and(
              gte(S.gymPayments.paidAt, range.start),
              lt(S.gymPayments.paidAt, range.end)
            )
          )
          .orderBy(desc(S.gymPayments.paidAt), desc(S.gymPayments.id)),
        db
          .select()
          .from(S.gymExpenses)
          .where(
            and(
              gte(S.gymExpenses.spentOn, range.firstDay),
              lt(S.gymExpenses.spentOn, range.nextDay)
            )
          )
          .orderBy(desc(S.gymExpenses.spentOn), desc(S.gymExpenses.id)),
      ]);
      // Payments are queried directly: allocations can split one receipt across
      // charges, but never multiply the cash received. Unpaid dues are not income.
      const income = receipts.reduce((sum, receipt) => sum + receipt.amount, 0);
      const expenses = rows.reduce((sum, expense) => sum + expense.amount, 0);
      const designations = rows.length
        ? await db
            .select({ id: S.gymTestRecords.entityId })
            .from(S.gymTestRecords)
            .where(
              and(
                eq(S.gymTestRecords.entityType, "expense"),
                inArray(
                  S.gymTestRecords.entityId,
                  rows.map(row => row.id)
                )
              )
            )
        : [];
      const testIds = new Set(designations.map(row => row.id));
      const isolated = isTestEnvironment();
      const expenseRows = rows.map(row => ({
        ...row,
        isTest: testIds.has(row.id),
        canModify: isolated || testIds.has(row.id),
        blockedReason:
          isolated || testIds.has(row.id)
            ? null
            : "Live expenses are protected. Explicitly designate a test entry before editing or deleting it.",
      }));
      const ledger = [
        ...receipts.map(receipt => ({
          key: `receipt-${receipt.id}`,
          kind: "income" as const,
          id: receipt.id,
          occurredOn: istDay(receipt.paidAt),
          sortAt: receipt.paidAt.toISOString(),
          amount: receipt.amount,
          reference: receipt.receipt,
          category: "Membership fees",
          description: receipt.note || "Fee payment",
          method: receipt.method,
          memberName: receipt.memberName as string | null,
        })),
        ...expenseRows.map(expense => ({
          key: `expense-${expense.id}`,
          kind: "expense" as const,
          id: expense.id,
          occurredOn: expense.spentOn,
          sortAt: new Date(
            `${expense.spentOn}T23:59:59.999+05:30`
          ).toISOString(),
          amount: expense.amount,
          reference: `Expense #${expense.id}`,
          category: expense.category,
          description: expense.description,
          method: expense.method,
          memberName: null as string | null,
        })),
      ].sort((a, b) => b.sortAt.localeCompare(a.sortAt) || b.id - a.id);
      return {
        month: input.month,
        income,
        expenses,
        totalSurplus: income - expenses,
        receiptCount: receipts.length,
        expenseCount: expenseRows.length,
        receipts,
        expenseRows,
        ledger,
      };
    }),

  addExpense: administrator
    .input(expenseInput)
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      const matchingRetry = async (
        tx: typeof db,
        existing: typeof S.gymExpenses.$inferSelect
      ) => {
        if (
          existing.recordedBy !== ctx.account.id ||
          existing.amount !== input.amount ||
          existing.spentOn !== input.spentOn ||
          existing.category !== input.category ||
          existing.description !== input.description ||
          existing.method !== input.method ||
          (await isTestRecord(tx, "expense", existing.id)) !== input.isTest
        )
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "This expense request was already used for different details. Reopen Add Expense to enter another expense.",
          });
        return { id: existing.id, created: false };
      };
      try {
        return await db.transaction(async tx => {
          const [existing] = await tx
            .select()
            .from(S.gymExpenses)
            .where(eq(S.gymExpenses.requestId, input.requestId))
            .limit(1);
          if (existing)
            return matchingRetry(tx as unknown as typeof db, existing);
          const now = new Date();
          const [{ id }] = await tx
            .insert(S.gymExpenses)
            .values({
              amount: input.amount,
              spentOn: input.spentOn,
              category: input.category,
              description: input.description,
              method: input.method,
              requestId: input.requestId,
              recordedBy: ctx.account.id,
              createdAt: now,
              updatedAt: now,
            })
            .$returningId();
          if (input.isTest)
            await markTestRecord(
              tx,
              "expense",
              id,
              ctx.account.id,
              "Administrator marked this expense as a test entry when adding it."
            );
          return { id, created: true };
        });
      } catch (error) {
        // A simultaneous retry may lose the unique-key race after its first read.
        if (!duplicateKey(error)) throw error;
        const [existing] = await db
          .select()
          .from(S.gymExpenses)
          .where(eq(S.gymExpenses.requestId, input.requestId))
          .limit(1);
        if (!existing) throw error;
        return matchingRetry(db, existing);
      }
    }),
});
