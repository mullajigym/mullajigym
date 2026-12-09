import { duplicateKey } from "../database-errors";
import { logSignInOutcome } from "./auth-diagnostics";
import { visitInIstMonth } from "./calendar-sql";
import {
  scheduleAutomaticCheckout,
  assertDailyAttendance,
} from "./automatic-checkout";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import * as S from "../../drizzle/schema";
import {
  firstMonthlyDue,
  istDay,
  monthDue,
  monthlyStartOffset,
  personalRecords,
  visitMinutes,
  weekStart,
} from "../../shared/gym";
import { publicProcedure, router } from "../_core/trpc";
import {
  checkPassword,
  cookieOptions,
  database,
  hashPassword,
  newToken,
  readSession,
  SESSION_COOKIE,
  sessionToken,
  tokenHash,
} from "./auth";
import {
  writeGuard,
  authenticated,
  administrator,
  desk,
  privateMember,
} from "./procedures";
import { managementRouter } from "./management";
import { financeRouter } from "./finances";
import { nfcRouter } from "./nfc";
import { progressRouter } from "./progress";
import { markTestRecord } from "./test-records";
import { accountLink } from "./account-links";

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    value =>
      !Number.isNaN(Date.parse(value)) &&
      new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value,
    "Choose a valid date."
  );
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const memberInput = z.object({
  memberId: z.number().int().positive().optional(),
});
async function settings() {
  const db = await database();
  const [value] = await db
    .select()
    .from(S.gymSettings)
    .where(eq(S.gymSettings.id, 1));
  if (!value)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Initialize gym settings first.",
    });
  return value;
}
async function member(id: number) {
  const db = await database();
  const [value] = await db
    .select()
    .from(S.gymMembers)
    .where(eq(S.gymMembers.id, id));
  if (!value)
    throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
  return value;
}
type MemberBillingSchedule = Pick<
  typeof S.gymMembers.$inferSelect,
  "joinedOn" | "firstDueOn"
>;
export async function finance(
  memberId: number,
  schedule?: MemberBillingSchedule
) {
  const db = await database();
  const billingSchedule = schedule || (await member(memberId));
  const [charges, payments, allocations] = await Promise.all([
    db
      .select()
      .from(S.gymCharges)
      .where(eq(S.gymCharges.memberId, memberId))
      .orderBy(asc(S.gymCharges.dueOn), asc(S.gymCharges.id)),
    db
      .select()
      .from(S.gymPayments)
      .where(eq(S.gymPayments.memberId, memberId))
      .orderBy(desc(S.gymPayments.paidAt), desc(S.gymPayments.id)),
    db
      .select({
        chargeId: S.gymAllocations.chargeId,
        paymentId: S.gymAllocations.paymentId,
        amount: S.gymAllocations.amount,
      })
      .from(S.gymAllocations)
      .innerJoin(S.gymCharges, eq(S.gymAllocations.chargeId, S.gymCharges.id))
      .where(eq(S.gymCharges.memberId, memberId)),
  ]);
  const today = istDay();
  const rows = charges.map(charge => {
    const paid = allocations
      .filter(a => a.chargeId === charge.id)
      .reduce((sum, a) => sum + a.amount, 0);
    const remaining = Math.max(0, charge.amount - paid);
    return {
      ...charge,
      paid,
      remaining,
      status:
        remaining === 0
          ? "Paid"
          : charge.dueOn < today
            ? "Overdue"
            : charge.dueOn === today
              ? "Due"
              : "Upcoming",
    };
  });
  const credit =
    payments.reduce((sum, p) => sum + p.amount, 0) -
    allocations.reduce((sum, a) => sum + a.amount, 0);
  const outstanding = rows
    .filter(c => c.dueOn <= today)
    .reduce((sum, c) => sum + c.remaining, 0);
  const monthlyCharges = rows.filter(charge => charge.kind === "monthly");
  const unpaidMonthly = monthlyCharges.find(charge => charge.remaining > 0);
  const lastMonthly = monthlyCharges.at(-1);
  const lastMonthlyOffset = lastMonthly
    ? (Number(lastMonthly.dueOn.slice(0, 4)) -
        Number(billingSchedule.firstDueOn.slice(0, 4))) *
        12 +
      Number(lastMonthly.dueOn.slice(5, 7)) -
      Number(billingSchedule.firstDueOn.slice(5, 7)) +
      1
    : 0;
  const nextMonthlyDueOn =
    unpaidMonthly?.dueOn ||
    monthDue(
      billingSchedule.firstDueOn,
      Math.max(
        monthlyStartOffset(
          billingSchedule.joinedOn,
          billingSchedule.firstDueOn
        ),
        lastMonthlyOffset
      )
    );
  return {
    charges: rows,
    payments,
    allocations,
    credit,
    outstanding,
    firstMonthlyDueOn: firstMonthlyDue(
      billingSchedule.joinedOn,
      billingSchedule.firstDueOn
    ),
    nextMonthlyDueOn,
    totalPaid: payments.reduce((sum, p) => sum + p.amount, 0),
    status: rows.some(c => c.status === "Overdue")
      ? "Overdue"
      : outstanding > 0
        ? "Due"
        : rows.some(c => c.remaining > 0)
          ? "Upcoming"
          : rows.length
            ? "Paid"
            : "Not configured",
  };
}
// Serialize allocations with a member-row lock, including concurrent front-end requests.
async function allocateCredit(tx: any, memberId: number) {
  const charges = await tx
    .select()
    .from(S.gymCharges)
    .where(eq(S.gymCharges.memberId, memberId))
    .orderBy(asc(S.gymCharges.dueOn), asc(S.gymCharges.id));
  const payments = await tx
    .select()
    .from(S.gymPayments)
    .where(eq(S.gymPayments.memberId, memberId))
    .orderBy(asc(S.gymPayments.paidAt), asc(S.gymPayments.id));
  const allocations = charges.length
    ? await tx
        .select()
        .from(S.gymAllocations)
        .where(
          inArray(
            S.gymAllocations.chargeId,
            charges.map((c: any) => c.id)
          )
        )
    : [];
  for (const payment of payments) {
    let available =
      payment.amount -
      allocations
        .filter((a: any) => a.paymentId === payment.id)
        .reduce((sum: number, a: any) => sum + a.amount, 0);
    for (const charge of charges) {
      const due =
        charge.amount -
        allocations
          .filter((a: any) => a.chargeId === charge.id)
          .reduce((sum: number, a: any) => sum + a.amount, 0);
      const amount = Math.min(available, due);
      if (amount > 0) {
        const allocation = {
          paymentId: payment.id,
          chargeId: charge.id,
          amount,
        };
        await tx.insert(S.gymAllocations).values(allocation);
        allocations.push(allocation);
        available -= amount;
      }
    }
  }
}
// Both signup and the recurring billing action use this schedule. Existing
// charges are immutable snapshots; the unique member/period key makes retries
// idempotent, and the joining month is never inserted as a monthly charge.
async function createMonthlyDues(
  tx: any,
  person: MemberBillingSchedule & { id: number },
  monthlyFee: number | null,
  through: string
) {
  if (monthlyFee === null) return;
  const start = monthlyStartOffset(person.joinedOn, person.firstDueOn);
  for (let offset = start; offset < start + 1200; offset++) {
    const due = monthDue(person.firstDueOn, offset);
    if (due > through) break;
    await tx
      .insert(S.gymCharges)
      .values({
        memberId: person.id,
        chargeKey: `monthly:${due.slice(0, 7)}`,
        kind: "monthly",
        dueOn: due,
        amount: monthlyFee,
      })
      .onDuplicateKeyUpdate({ set: { id: sql`id` } });
  }
}
const attempts = new Map<string, { count: number; until: number }>();

export const gymRouter = router({
  management: managementRouter,
  finances: financeRouter,
  nfc: nfcRouter,
  progress: progressRouter,
  previewInfo: publicProcedure.query(async () => ({
    enabled: process.env.GYMFLOW_LOCAL_PREVIEW === "1",
    gymName: (await settings()).gymName,
  })),
  session: publicProcedure.query(({ ctx }) => readSession(ctx.req)),
  login: writeGuard
    .input(
      z.object({
        login: z.string().trim().min(1).max(190),
        password: z.string().min(1).max(128),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const key = `${ctx.req.ip}:${input.login.toLowerCase()}`;
      const previous = attempts.get(key);
      if (previous && previous.until > Date.now() && previous.count >= 12)
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many attempts. Try again in 15 minutes.",
        });
      if (attempts.size > 10000)
        for (const [k, value] of attempts)
          if (value.until < Date.now()) attempts.delete(k);
      const db = await database();
      const [account] = await db
        .select()
        .from(S.gymAccounts)
        .where(eq(S.gymAccounts.login, input.login.toLowerCase()))
        .limit(1);
      const valid = await checkPassword(
        input.password,
        account?.passwordHash || "scrypt:invalid:" + "00".repeat(64)
      );
      if (!account || !valid) {
        logSignInOutcome(
          account ? "password_rejected" : "account_not_found",
          ctx.requestId
        );
        attempts.set(key, {
          count:
            previous && previous.until > Date.now() ? previous.count + 1 : 1,
          until: Date.now() + 900000,
        });
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "The login or password is incorrect.",
        });
      }
      if ((await accountLink(account.id))?.member_account_id === account.id)
        throw new TRPCError({
          code: "FORBIDDEN",
          message:
            "This membership is linked to your staff login. Use that login for both workspaces.",
        });
      if (account.memberId !== null) {
        const [archived] = await db
          .select()
          .from(S.gymMemberArchives)
          .where(eq(S.gymMemberArchives.memberId, account.memberId))
          .limit(1);
        if (archived) {
          logSignInOutcome("membership_archived", ctx.requestId);
          throw new TRPCError({
            code: "FORBIDDEN",
            message:
              "This membership is archived. Ask the administrator to restore it.",
          });
        }
      }
      attempts.delete(key);
      const oldToken = sessionToken(ctx.req);
      if (oldToken)
        await db
          .delete(S.gymSessions)
          .where(eq(S.gymSessions.tokenHash, tokenHash(oldToken)));
      const token = newToken();
      await db.insert(S.gymSessions).values({
        tokenHash: tokenHash(token),
        accountId: account.id,
        expiresAt: new Date(Date.now() + 12 * 60 * 60_000),
      });
      ctx.res.cookie(SESSION_COOKIE, token, {
        ...cookieOptions(ctx.req),
        maxAge: 12 * 60 * 60_000,
      });
      logSignInOutcome("session_created", ctx.requestId);
      return { success: true };
    }),
  logout: writeGuard.mutation(async ({ ctx }) => {
    const token = sessionToken(ctx.req);
    if (token) {
      const db = await database();
      await db
        .delete(S.gymSessions)
        .where(eq(S.gymSessions.tokenHash, tokenHash(token)));
    }
    ctx.res.clearCookie(SESSION_COOKIE, cookieOptions(ctx.req));
    return { success: true };
  }),
  changePassword: authenticated
    .input(
      z.object({
        currentPassword: z.string().min(1).max(128),
        newPassword: z.string().min(8).max(128),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      const [account] = await db
        .select()
        .from(S.gymAccounts)
        .where(eq(S.gymAccounts.id, ctx.account.id));
      if (
        !account ||
        !(await checkPassword(input.currentPassword, account.passwordHash))
      )
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Current password is incorrect.",
        });
      await db.transaction(async tx => {
        await tx
          .update(S.gymAccounts)
          .set({ passwordHash: await hashPassword(input.newPassword) })
          .where(eq(S.gymAccounts.id, ctx.account.id));
        await tx
          .delete(S.gymSessions)
          .where(eq(S.gymSessions.accountId, ctx.account.id));
      });
      ctx.res.clearCookie(SESSION_COOKIE, cookieOptions(ctx.req));
      return { success: true };
    }),
  shell: authenticated.query(async () => {
    const db = await database();
    const [config, open] = await Promise.all([
      settings(),
      db
        .select({ id: S.gymVisits.id })
        .from(S.gymVisits)
        .where(isNull(S.gymVisits.checkOut)),
    ]);
    return {
      gymName: config.gymName,
      inside: open.length,
      preview: process.env.GYMFLOW_LOCAL_PREVIEW === "1",
    };
  }),
  members: desk.query(async ({ ctx }) => {
    const db = await database();
    const people = await db
      .select()
      .from(S.gymMembers)
      .orderBy(asc(S.gymMembers.name));
    if (ctx.account.role === "frontdesk")
      return people.map(({ id, name, phone, active }) => ({
        id,
        name,
        phone,
        active,
        joinedOn: "",
        firstDueOn: "",
        nextDueOn: "",
        nextMonthlyDueOn: "",
        outstanding: 0,
        joiningDue: 0,
        monthlyDue: 0,
        upcomingAmount: 0,
        feeStatus: "",
        totalPaid: 0,
      }));
    return Promise.all(
      people.map(async person => {
        const fees = await finance(person.id, person);
        const nextDueOn =
          fees.charges.find(charge => charge.remaining > 0)?.dueOn ||
          fees.nextMonthlyDueOn;
        return {
          ...person,
          nextDueOn,
          nextMonthlyDueOn: fees.nextMonthlyDueOn,
          outstanding: fees.outstanding,
          joiningDue: fees.charges
            .filter(
              charge => charge.kind === "joining" && charge.dueOn <= istDay()
            )
            .reduce((sum, charge) => sum + charge.remaining, 0),
          monthlyDue: fees.charges
            .filter(
              charge => charge.kind === "monthly" && charge.dueOn <= istDay()
            )
            .reduce((sum, charge) => sum + charge.remaining, 0),
          upcomingAmount: fees.charges
            .filter(charge => charge.dueOn > istDay())
            .reduce((sum, charge) => sum + charge.remaining, 0),
          feeStatus: fees.status,
          totalPaid: fees.totalPaid,
        };
      })
    );
  }),
  addMember: administrator
    .input(
      z.object({
        name: z.string().trim().min(2).max(160),
        phone: z
          .string()
          .transform(v => v.replace(/[^0-9+]/g, ""))
          .pipe(z.string().min(8).max(20)),
        joinedOn: day,
        firstDueOn: day,
        login: z.string().trim().min(3).max(190),
        password: z.string().min(8).max(128),
        isTest: z.boolean().default(false),
      })
    )
    .mutation(async ({ ctx, input }) => {
      if (input.firstDueOn < input.joinedOn)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "First monthly due date must be on or after joining.",
        });
      const db = await database();
      const config = await settings();
      const passwordHash = await hashPassword(input.password);
      try {
        return await db.transaction(async tx => {
          const [{ id }] = await tx
            .insert(S.gymMembers)
            .values({
              name: input.name,
              phone: input.phone,
              joinedOn: input.joinedOn,
              firstDueOn: input.firstDueOn,
            })
            .$returningId();
          await tx.insert(S.gymAccounts).values({
            name: input.name,
            login: input.login.toLowerCase(),
            passwordHash,
            role: "member",
            memberId: id,
          });
          if (input.isTest)
            await markTestRecord(
              tx,
              "member",
              id,
              ctx.account.id,
              "Explicitly added as a test member."
            );
          if (config.joiningFee !== null)
            await tx.insert(S.gymCharges).values({
              memberId: id,
              chargeKey: "joining",
              kind: "joining",
              dueOn: input.joinedOn,
              amount: config.joiningFee,
            });
          await createMonthlyDues(
            tx,
            { id, joinedOn: input.joinedOn, firstDueOn: input.firstDueOn },
            config.monthlyFee,
            istDay()
          );
          return { id };
        });
      } catch (error) {
        if (duplicateKey(error))
          throw new TRPCError({
            code: "CONFLICT",
            message: "That phone number or login is already registered.",
          });
        throw error;
      }
    }),
  setMemberActive: administrator
    .input(z.object({ memberId: z.number().int(), active: z.boolean() }))
    .mutation(async ({ input }) => {
      const db = await database();
      await db.transaction(async tx => {
        const [person] = await tx
          .select()
          .from(S.gymMembers)
          .where(eq(S.gymMembers.id, input.memberId))
          .for("update");
        if (!person)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Member not found.",
          });
        const [archived] = await tx
          .select()
          .from(S.gymMemberArchives)
          .where(eq(S.gymMemberArchives.memberId, input.memberId))
          .limit(1);
        if (archived)
          throw new TRPCError({
            code: "CONFLICT",
            message:
              "Restore this archived member before changing their active status.",
          });
        await tx
          .update(S.gymMembers)
          .set({ active: input.active })
          .where(eq(S.gymMembers.id, input.memberId));
      });
      return { success: true };
    }),
  profile: authenticated.input(memberInput).query(async ({ ctx, input }) => {
    const memberId = privateMember(ctx.account, input.memberId);
    const db = await database();
    const [person, fees, visits, weights, workouts] = await Promise.all([
      member(memberId),
      finance(memberId),
      db
        .select()
        .from(S.gymVisits)
        .where(eq(S.gymVisits.memberId, memberId))
        .orderBy(desc(S.gymVisits.checkIn)),
      db
        .select()
        .from(S.gymWeights)
        .where(eq(S.gymWeights.memberId, memberId))
        .orderBy(asc(S.gymWeights.measuredOn)),
      db
        .select()
        .from(S.gymWorkouts)
        .where(eq(S.gymWorkouts.memberId, memberId))
        .orderBy(desc(S.gymWorkouts.performedOn), desc(S.gymWorkouts.id)),
    ]);
    return {
      person,
      fees,
      visits,
      weights,
      workouts,
      prs: personalRecords(workouts),
    };
  }),
  settings: administrator.query(settings),
  saveFees: administrator
    .input(
      z.object({
        joiningFee: z.number().int().min(0).max(100000000).nullable(),
        monthlyFee: z.number().int().min(0).max(100000000).nullable(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await database();
      await db.update(S.gymSettings).set(input).where(eq(S.gymSettings.id, 1));
      return { success: true };
    }),
  saveSettings: administrator
    .input(
      z.object({
        gymName: z.string().trim().min(2).max(160),
        joiningFee: z.number().int().min(0).max(100000000).nullable(),
        monthlyFee: z.number().int().min(0).max(100000000).nullable(),
        openDays: z.array(z.number().int().min(0).max(6)).min(1),
      })
    )
    .mutation(async ({ input }) => {
      const db = await database();
      await db
        .update(S.gymSettings)
        .set({
          ...input,
          openDays: [...new Set(input.openDays)].sort().join(","),
        })
        .where(eq(S.gymSettings.id, 1));
      return { success: true };
    }),
  generateDues: administrator.mutation(async () => {
    const db = await database();
    const config = await settings();
    if (config.joiningFee === null && config.monthlyFee === null)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Set at least one fee amount first.",
      });
    const people = await db
      .select()
      .from(S.gymMembers)
      .where(eq(S.gymMembers.active, true));
    await db.transaction(async tx => {
      for (const person of people) {
        const [current] = await tx
          .select()
          .from(S.gymMembers)
          .where(eq(S.gymMembers.id, person.id))
          .for("update");
        if (!current?.active) continue;
        const [archived] = await tx
          .select()
          .from(S.gymMemberArchives)
          .where(eq(S.gymMemberArchives.memberId, current.id))
          .limit(1);
        if (archived) continue;
        if (config.joiningFee !== null)
          await tx
            .insert(S.gymCharges)
            .values({
              memberId: person.id,
              chargeKey: "joining",
              kind: "joining",
              dueOn: current.joinedOn,
              amount: config.joiningFee,
            })
            .onDuplicateKeyUpdate({ set: { id: sql`id` } });
        await createMonthlyDues(tx, current, config.monthlyFee, istDay());
        await allocateCredit(tx, person.id);
      }
    });
    return { success: true };
  }),
  recordPayment: administrator
    .input(
      z.object({
        memberId: z.number().int().positive(),
        amount: z.number().int().min(1).max(100000000),
        method: z.enum(["Cash", "UPI", "Bank transfer", "Other"]),
        note: z.string().trim().max(500),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      await member(input.memberId);
      const receipt = `GF-${Date.now()}-${newToken().slice(0, 6).toUpperCase()}`;
      await db.transaction(async tx => {
        await tx
          .select()
          .from(S.gymMembers)
          .where(eq(S.gymMembers.id, input.memberId))
          .for("update");
        await tx.insert(S.gymPayments).values({
          ...input,
          receipt,
          paidAt: new Date(),
          recordedBy: ctx.account.id,
        });
        await allocateCredit(tx, input.memberId);
      });
      return { receipt };
    }),
  payments: administrator.query(async () => {
    const db = await database();
    return db
      .select({
        id: S.gymPayments.id,
        memberId: S.gymPayments.memberId,
        name: S.gymMembers.name,
        receipt: S.gymPayments.receipt,
        amount: S.gymPayments.amount,
        method: S.gymPayments.method,
        note: S.gymPayments.note,
        paidAt: S.gymPayments.paidAt,
      })
      .from(S.gymPayments)
      .innerJoin(S.gymMembers, eq(S.gymPayments.memberId, S.gymMembers.id))
      .orderBy(desc(S.gymPayments.paidAt), desc(S.gymPayments.id));
  }),
  attendance: desk.input(z.object({ month })).query(async ({ input }) => {
    const db = await database();
    const visits = await db
      .select({
        id: S.gymVisits.id,
        memberId: S.gymVisits.memberId,
        name: S.gymMembers.name,
        phone: S.gymMembers.phone,
        checkIn: S.gymVisits.checkIn,
        checkOut: S.gymVisits.checkOut,
      })
      .from(S.gymVisits)
      .innerJoin(S.gymMembers, eq(S.gymVisits.memberId, S.gymMembers.id))
      .where(
        sql`${S.gymVisits.checkOut} IS NULL OR ${visitInIstMonth(S.gymVisits.checkIn, input.month)}`
      )
      .orderBy(desc(S.gymVisits.checkIn))
      .limit(2000);
    return visits;
  }),
  checkIn: desk
    .input(z.object({ memberId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = await database();
      try {
        await db.transaction(async tx => {
          const [person] = await tx
            .select()
            .from(S.gymMembers)
            .where(eq(S.gymMembers.id, input.memberId))
            .for("update");
          if (!person)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Member not found.",
            });
          if (!person.active)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "This membership is inactive or archived. Ask the administrator to restore it.",
            });
          const [archived] = await tx
            .select()
            .from(S.gymMemberArchives)
            .where(eq(S.gymMemberArchives.memberId, person.id))
            .limit(1);
          if (archived)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "This membership is archived. Ask the administrator to restore it.",
            });
          const start = new Date();
          await assertDailyAttendance(tx, person.id, start);
          const [{ id }] = await tx
            .insert(S.gymVisits)
            .values({
              memberId: person.id,
              checkIn: start,
              openMemberId: person.id,
            })
            .$returningId();
          await scheduleAutomaticCheckout(tx, id, person.id, start);
        });
      } catch (error) {
        if (duplicateKey(error))
          throw new TRPCError({
            code: "CONFLICT",
            message: "This member is already checked in.",
          });
        throw error;
      }
      return { success: true };
    }),
  checkOut: desk
    .input(z.object({ visitId: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      const db = await database();
      return db.transaction(async tx => {
        const [identity] = await tx
          .select({ memberId: S.gymVisits.memberId })
          .from(S.gymVisits)
          .where(eq(S.gymVisits.id, input.visitId));
        if (identity)
          await tx
            .select({ id: S.gymMembers.id })
            .from(S.gymMembers)
            .where(eq(S.gymMembers.id, identity.memberId))
            .for("update");
        const [visit] = await tx
          .select()
          .from(S.gymVisits)
          .where(eq(S.gymVisits.id, input.visitId))
          .for("update");
        if (!visit || visit.checkOut)
          throw new TRPCError({
            code: "CONFLICT",
            message: "This visit is already closed or no longer exists.",
          });
        const end = new Date();
        await tx
          .update(S.gymVisits)
          .set({ checkOut: end, openMemberId: null })
          .where(eq(S.gymVisits.id, visit.id));
        return {
          minutes: visitMinutes(visit.checkIn, end),
          start: visit.checkIn,
          end,
        };
      });
    }),
  correctCheckout: administrator
    .input(
      z.object({
        visitId: z.number().int().positive(),
        checkOut: z.string().datetime(),
        reason: z.string().trim().min(5).max(500),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      return db.transaction(async tx => {
        const [identity] = await tx
          .select({ memberId: S.gymVisits.memberId })
          .from(S.gymVisits)
          .where(eq(S.gymVisits.id, input.visitId));
        if (identity)
          await tx
            .select({ id: S.gymMembers.id })
            .from(S.gymMembers)
            .where(eq(S.gymMembers.id, identity.memberId))
            .for("update");
        const [visit] = await tx
          .select()
          .from(S.gymVisits)
          .where(eq(S.gymVisits.id, input.visitId))
          .for("update");
        if (!visit)
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Visit not found.",
          });
        const end = new Date(input.checkOut);
        if (end < visit.checkIn || end > new Date())
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "Checkout must be after check-in and cannot be in the future.",
          });
        await tx.insert(S.gymVisitCorrections).values({
          visitId: visit.id,
          previousCheckOut: visit.checkOut,
          correctedCheckOut: end,
          reason: input.reason,
          correctedBy: ctx.account.id,
          correctedAt: new Date(),
        });
        await tx
          .update(S.gymVisits)
          .set({ checkOut: end, openMemberId: null })
          .where(eq(S.gymVisits.id, visit.id));
        return { minutes: visitMinutes(visit.checkIn, end) };
      });
    }),
  corrections: administrator.query(async () => {
    const db = await database();
    return db
      .select({
        id: S.gymVisitCorrections.id,
        visitId: S.gymVisitCorrections.visitId,
        reason: S.gymVisitCorrections.reason,
        correctedAt: S.gymVisitCorrections.correctedAt,
        correctedCheckOut: S.gymVisitCorrections.correctedCheckOut,
        name: S.gymAccounts.name,
      })
      .from(S.gymVisitCorrections)
      .innerJoin(
        S.gymAccounts,
        eq(S.gymVisitCorrections.correctedBy, S.gymAccounts.id)
      )
      .orderBy(desc(S.gymVisitCorrections.correctedAt));
  }),
  saveWeight: authenticated
    .input(
      z.object({
        memberId: z.number().int().positive().optional(),
        measuredOn: day,
        kg: z.number().min(1).max(500),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const memberId = privateMember(ctx.account, input.memberId);
      await member(memberId);
      if (input.measuredOn > istDay())
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "A weigh-in cannot be dated in the future.",
        });
      const db = await database();
      await db
        .insert(S.gymWeights)
        .values({
          memberId,
          measuredOn: input.measuredOn,
          weekStart: weekStart(input.measuredOn),
          kg: input.kg.toFixed(2),
        })
        .onDuplicateKeyUpdate({
          set: { kg: input.kg.toFixed(2), measuredOn: input.measuredOn },
        });
      return { success: true };
    }),
  saveWorkout: authenticated
    .input(
      z.object({
        id: z.number().int().positive().optional(),
        memberId: z.number().int().positive().optional(),
        performedOn: day,
        exercise: z.string().trim().min(2).max(100),
        sets: z.number().int().min(1).max(100),
        reps: z.number().int().min(1).max(1000),
        weightKg: z.number().min(0).max(2000),
        note: z.string().trim().max(500),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const memberId = privateMember(ctx.account, input.memberId);
      await member(memberId);
      if (input.performedOn > istDay())
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Workout date cannot be in the future.",
        });
      const db = await database();
      const values = {
        memberId,
        performedOn: input.performedOn,
        exercise: input.exercise.replace(/\s+/g, " "),
        sets: input.sets,
        reps: input.reps,
        weightKg: input.weightKg.toFixed(2),
        note: input.note,
      };
      if (input.id) {
        const [old] = await db
          .select()
          .from(S.gymWorkouts)
          .where(eq(S.gymWorkouts.id, input.id));
        if (!old || old.memberId !== memberId)
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "You cannot edit that workout.",
          });
        await db
          .update(S.gymWorkouts)
          .set(values)
          .where(eq(S.gymWorkouts.id, input.id));
      } else await db.insert(S.gymWorkouts).values(values);
      return { success: true };
    }),
  // Shared training is deliberately separate from private member profiles.
  // Select and return only the exercise fields the gym has made shared.
  communityTraining: authenticated
    .input(z.object({ month }))
    .query(async ({ input }) => {
      const db = await database();
      const people = await db
        .select({ memberId: S.gymMembers.id, name: S.gymMembers.name })
        .from(S.gymMembers)
        .where(lte(S.gymMembers.joinedOn, istDay()))
        .orderBy(asc(S.gymMembers.name));
      const workouts = people.length
        ? await db
            .select({
              memberId: S.gymWorkouts.memberId,
              id: S.gymWorkouts.id,
              performedOn: S.gymWorkouts.performedOn,
              exercise: S.gymWorkouts.exercise,
              sets: S.gymWorkouts.sets,
              reps: S.gymWorkouts.reps,
              weightKg: S.gymWorkouts.weightKg,
            })
            .from(S.gymWorkouts)
            .where(
              and(
                inArray(
                  S.gymWorkouts.memberId,
                  people.map(person => person.memberId)
                ),
                lte(S.gymWorkouts.performedOn, istDay())
              )
            )
            .orderBy(desc(S.gymWorkouts.performedOn), desc(S.gymWorkouts.id))
        : [];
      return {
        month: input.month,
        members: people.map(person => {
          const records = workouts.filter(
            log => log.memberId === person.memberId
          );
          return {
            ...person,
            prs: personalRecords(records),
            workouts: records
              .filter(log => log.performedOn.startsWith(input.month))
              .map(({ memberId, ...shared }) => shared),
          };
        }),
      };
    }),
  leaderboard: authenticated
    .input(z.object({ month }))
    .query(async ({ input }) => {
      const db = await database();
      const [people, visits, config] = await Promise.all([
        db
          .select({
            id: S.gymMembers.id,
            name: S.gymMembers.name,
            joinedOn: S.gymMembers.joinedOn,
          })
          .from(S.gymMembers)
          .where(eq(S.gymMembers.active, true)),
        db
          .select({
            memberId: S.gymVisits.memberId,
            checkIn: S.gymVisits.checkIn,
          })
          .from(S.gymVisits)
          .where(visitInIstMonth(S.gymVisits.checkIn, input.month)),
        settings(),
      ]);
      const today = istDay();
      const start = `${input.month}-01`;
      const openDays = config.openDays.split(",").map(Number);
      const rows = people
        .filter(person => person.joinedOn <= today)
        .map(person => {
          const eligible = new Set<string>();
          const date = new Date(`${start}T12:00:00Z`);
          while (
            date.toISOString().slice(0, 7) === input.month &&
            date.toISOString().slice(0, 10) <= today
          ) {
            const key = date.toISOString().slice(0, 10);
            if (key >= person.joinedOn && openDays.includes(date.getUTCDay()))
              eligible.add(key);
            date.setUTCDate(date.getUTCDate() + 1);
          }
          const attended = new Set(
            visits
              .filter(visit => visit.memberId === person.id)
              .map(visit => istDay(visit.checkIn))
              .filter(key => eligible.has(key))
          );
          return {
            memberId: person.id,
            name: person.name,
            days: attended.size,
            eligible: eligible.size,
            percentage: eligible.size
              ? Math.round((attended.size / eligible.size) * 100)
              : 0,
            ratio: eligible.size ? attended.size / eligible.size : 0,
          };
        })
        .filter(row => row.eligible > 0)
        .sort(
          (a, b) =>
            b.ratio - a.ratio || b.days - a.days || a.name.localeCompare(b.name)
        );
      let rank = 0;
      return {
        month: input.month,
        openDays,
        rows: rows.map((row, i) => {
          if (
            i === 0 ||
            row.ratio !== rows[i - 1].ratio ||
            row.days !== rows[i - 1].days
          )
            rank = i + 1;
          const { ratio: _ratio, ...safe } = row;
          return { ...safe, rank };
        }),
      };
    }),
});
