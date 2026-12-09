import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import * as S from "../../drizzle/schema";
import { visitMinutes } from "../../shared/gym";
import { router } from "../_core/trpc";
import { database, newToken, tokenHash } from "./auth";
import { administrator, authenticated } from "./procedures";
import {
  scheduleAutomaticCheckout,
  assertDailyAttendance,
} from "./automatic-checkout";

const actionInput = z.enum(["check-in", "check-out"]);
type Action = z.infer<typeof actionInput>;
type Db = Awaited<ReturnType<typeof database>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Config = typeof S.gymAttendanceTags.$inferSelect;
type Result = {
  action: Action;
  visitId: number;
  start: Date;
  end: Date | null;
  minutes: number | null;
  repeated: boolean;
};
const tokenInput = z.string().regex(/^[a-f0-9]{64}$/);
const originInput = z
  .string()
  .trim()
  .max(255)
  .transform((value, ctx) => {
    try {
      const url = new URL(value);
      if (
        url.protocol !== "https:" ||
        !url.hostname ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== "/"
      )
        throw new Error();
      return url.origin;
    } catch {
      ctx.addIssue({
        code: "custom",
        message:
          "Enter only the app's HTTPS origin, such as https://gym.example.com, without a path, credentials, query or fragment.",
      });
      return z.NEVER;
    }
  });

function fail(
  message: string,
  code: "FORBIDDEN" | "CONFLICT" | "PRECONDITION_FAILED" = "CONFLICT"
): never {
  throw new TRPCError({ code, message });
}
function configuration(config?: Config) {
  return {
    configured: !!config,
    origin: config?.origin || "",
    updatedAt: config?.updatedAt || null,
    attendanceUrl: config
      ? `${config.origin}/attendance/tap/${config.checkInKey}`
      : null,
  };
}
async function configRow(tx: Tx) {
  const [config] = await tx
    .select()
    .from(S.gymAttendanceTags)
    .where(eq(S.gymAttendanceTags.id, 1))
    .for("update");
  return config;
}
async function activeMember(
  tx: Tx,
  account: { role: string; id: number; memberId: number | null }
) {
  if (account.role !== "member" || !account.memberId)
    return fail(
      "Sign in with an active member account to use an attendance tag. Staff can use the manual attendance desk.",
      "FORBIDDEN"
    );
  const [member] = await tx
    .select()
    .from(S.gymMembers)
    .where(eq(S.gymMembers.id, account.memberId))
    .for("update");
  const [archived] = await tx
    .select({ id: S.gymMemberArchives.memberId })
    .from(S.gymMemberArchives)
    .where(eq(S.gymMemberArchives.memberId, account.memberId))
    .limit(1);
  if (!member?.active || archived)
    return fail(
      "Your membership is inactive or archived. Ask the front desk for help.",
      "FORBIDDEN"
    );
  return member;
}
function currentKey(config: Config | undefined) {
  if (!config)
    return fail(
      "The attendance tag is not configured yet. Please use the front desk.",
      "PRECONDITION_FAILED"
    );
  // Reuse the existing key column to avoid a schema migration or rewriting
  // any saved configuration. The legacy checkout key is no longer exposed or
  // accepted by the single-tag flow.
  return config.checkInKey;
}
function verifyKey(config: Config | undefined, hash: string) {
  if (tokenHash(currentKey(config)) !== hash)
    return fail(
      "This attendance link was replaced or is invalid. Use the current tag or ask the front desk.",
      "FORBIDDEN"
    );
}
async function visitState(tx: Tx, memberId: number) {
  const [latest] = await tx
    .select()
    .from(S.gymVisits)
    .where(eq(S.gymVisits.memberId, memberId))
    .orderBy(desc(S.gymVisits.id))
    .limit(1)
    .for("update");
  const [open] = await tx
    .select()
    .from(S.gymVisits)
    .where(
      and(eq(S.gymVisits.memberId, memberId), isNull(S.gymVisits.checkOut))
    )
    .limit(1)
    .for("update");
  return { latest, open };
}
function decodeResult(value: string): Result {
  const result = JSON.parse(value) as {
    action: Action;
    visitId: number;
    start: string;
    end: string | null;
    minutes: number | null;
  };
  return {
    ...result,
    start: new Date(result.start),
    end: result.end ? new Date(result.end) : null,
    repeated: true,
  };
}

export const nfcRouter = router({
  configuration: administrator.query(async () => {
    const db = await database();
    const [config] = await db
      .select()
      .from(S.gymAttendanceTags)
      .where(eq(S.gymAttendanceTags.id, 1));
    return configuration(config);
  }),
  configure: administrator
    .input(z.object({ origin: originInput }).strict())
    .mutation(async ({ input }) => {
      const db = await database();
      return db.transaction(async tx => {
        const next = {
          id: 1,
          origin: input.origin,
          checkInKey: newToken(),
          // Required by the retained schema, unused by the single-tag flow.
          checkOutKey: newToken(),
          updatedAt: new Date(),
        };
        await tx
          .insert(S.gymAttendanceTags)
          .values(next)
          .onDuplicateKeyUpdate({
            set: { origin: next.origin, updatedAt: next.updatedAt },
          });
        // Read back after insertion to handle simultaneous initial configuration.
        return configuration(await configRow(tx));
      });
    }),
  rotate: administrator.input(z.object({}).strict()).mutation(async () => {
    const db = await database();
    return db.transaction(async tx => {
      const existing = await configRow(tx);
      if (!existing)
        return fail(
          "Set the HTTPS app domain before generating the attendance link.",
          "PRECONDITION_FAILED"
        );
      await tx
        .update(S.gymAttendanceTags)
        .set({ checkInKey: newToken(), updatedAt: new Date() })
        .where(eq(S.gymAttendanceTags.id, 1));
      return configuration(await configRow(tx));
    });
  }),
  prepare: authenticated
    .input(z.object({ key: tokenInput }).strict())
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      return db.transaction(async tx => {
        const member = await activeMember(tx, ctx.account);
        const config = await configRow(tx);
        verifyKey(config, tokenHash(input.key));
        const state = await visitState(tx, member.id);
        const expiresAt = new Date(Date.now() + 5 * 60_000);
        const validAction: Action = state.open ? "check-out" : "check-in";
        const token = newToken();
        // Preparing the popup records only an expiring confirmation. The
        // captured action cannot be changed by the client or switched later.
        await tx.insert(S.gymNfcConfirmations).values({
          tokenHash: tokenHash(token),
          accountId: ctx.account.id,
          memberId: member.id,
          action: validAction,
          tagKeyHash: tokenHash(input.key),
          expectedVisitId: state.open?.id ?? null,
          expectedLatestVisitId: state.latest?.id ?? null,
          createdAt: new Date(),
          expiresAt,
        });
        return {
          token,
          name: member.name,
          expiresAt,
          validAction,
          checkIn: {
            enabled: !state.open,
            reason: state.open
              ? "You are already checked in. Check out before starting another visit."
              : null,
          },
          checkOut: {
            enabled: !!state.open,
            reason: !state.open
              ? "You have no open visit to check out. Check in when you enter the gym."
              : null,
          },
          openVisit: state.open
            ? { id: state.open.id, checkIn: state.open.checkIn }
            : null,
        };
      });
    }),
  confirm: authenticated
    .input(z.object({ token: tokenInput, action: actionInput }).strict())
    .mutation(async ({ ctx, input }) => {
      const db = await database();
      return db.transaction(async tx => {
        // All attendance writers lock the member before visits. Resolve identity
        // only from the authenticated account; neither URL nor payload selects it.
        const member = await activeMember(tx, ctx.account);
        const config = await configRow(tx);
        const [pending] = await tx
          .select()
          .from(S.gymNfcConfirmations)
          .where(eq(S.gymNfcConfirmations.tokenHash, tokenHash(input.token)))
          .for("update");
        if (
          !pending ||
          pending.accountId !== ctx.account.id ||
          pending.memberId !== member.id
        )
          return fail(
            "This confirmation is invalid for your account. Open the tag again.",
            "FORBIDDEN"
          );
        const action = actionInput.parse(pending.action);
        if (input.action !== action)
          return fail(
            "That action does not match the visit state shown in this confirmation. Review attendance again before choosing an action."
          );
        verifyKey(config, pending.tagKeyHash);
        if (pending.consumedAt && pending.result)
          return decodeResult(pending.result);
        if (pending.expiresAt <= new Date())
          return fail(
            "This confirmation expired. Open the tag again and confirm the action."
          );
        const state = await visitState(tx, member.id);
        if (
          (state.latest?.id ?? null) !== pending.expectedLatestVisitId ||
          (state.open?.id ?? null) !== pending.expectedVisitId
        )
          return fail(
            "Your attendance changed since this popup opened. Nothing was switched or recorded. Review attendance again, then choose the highlighted action."
          );
        const now = new Date();
        let result: Result;
        if (action === "check-in") {
          await assertDailyAttendance(tx, member.id, now);
          if (state.open)
            return fail(
              "You are already checked in. Review attendance again to confirm Check Out."
            );
          const [{ id }] = await tx
            .insert(S.gymVisits)
            .values({
              memberId: member.id,
              checkIn: now,
              openMemberId: member.id,
            })
            .$returningId();
          await scheduleAutomaticCheckout(tx, id, member.id, now);
          result = {
            action,
            visitId: id,
            start: now,
            end: null,
            minutes: null,
            repeated: false,
          };
        } else {
          if (!state.open)
            return fail(
              "You have no open visit to check out. Ask the front desk for help."
            );
          if (now < state.open.checkIn)
            return fail(
              "The gym clock is earlier than your check-in. Ask the front desk to correct the visit."
            );
          await tx
            .update(S.gymVisits)
            .set({ checkOut: now, openMemberId: null })
            .where(eq(S.gymVisits.id, state.open.id));
          result = {
            action,
            visitId: state.open.id,
            start: state.open.checkIn,
            end: now,
            minutes: visitMinutes(state.open.checkIn, now),
            repeated: false,
          };
        }
        await tx
          .update(S.gymNfcConfirmations)
          .set({ consumedAt: now, result: JSON.stringify(result) })
          .where(eq(S.gymNfcConfirmations.tokenHash, pending.tokenHash));
        return result;
      });
    }),
});
