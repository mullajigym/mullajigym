import { and, eq, gte, lt, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import * as S from "../../drizzle/schema";
import {
  automaticCheckoutAt,
  attendanceDayBounds,
} from "../../shared/automatic-checkout";

const rows = (result: any): any[] => result.rows || result[0];
let ready = false;
let running: Promise<void> | undefined;
export async function assertDailyAttendance(
  tx: any,
  memberId: number,
  at: Date
) {
  const { start, end } = attendanceDayBounds(at);
  const existing = await tx
    .select({ id: S.gymVisits.id })
    .from(S.gymVisits)
    .where(
      and(
        eq(S.gymVisits.memberId, memberId),
        gte(S.gymVisits.checkIn, start),
        lt(S.gymVisits.checkIn, end)
      )
    )
    .limit(1);
  if (existing.length)
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Your attendance is already recorded today. One check-in and checkout per day; you can check in again tomorrow (India time).",
    });
}

// An additive schedule/audit table opts in new visits only. Existing history is untouched.
export async function prepareAutomaticCheckout() {
  const db = await getDb();
  if (!db) return;
  const postgres = /^postgres(?:ql)?:/.test(process.env.DATABASE_URL || "");
  await db.execute(
    sql.raw(`CREATE TABLE IF NOT EXISTS gym_visit_auto_checkouts (
    visit_id INTEGER PRIMARY KEY,
    member_id INTEGER NOT NULL,
    due_at ${postgres ? "TIMESTAMPTZ" : "DATETIME(3)"} NOT NULL,
    processed_at ${postgres ? "TIMESTAMPTZ" : "DATETIME(3)"},
    applied BOOLEAN NOT NULL DEFAULT FALSE,
    FOREIGN KEY (visit_id) REFERENCES gym_visits(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES gym_members(id)
  )`)
  );
  ready = true;
  await runAutomaticCheckouts();
  setInterval(
    () =>
      void runAutomaticCheckouts().catch(() => {
        console.error("[Attendance] Automatic checkout will retry.");
      }),
    30000
  ).unref();
}

export async function scheduleAutomaticCheckout(
  tx: any,
  id: number,
  memberId: number,
  checkIn: Date
) {
  if (!ready) return;
  const due = new Date(automaticCheckoutAt(checkIn));
  await tx.execute(sql`INSERT INTO gym_visit_auto_checkouts(visit_id,member_id,due_at)
    VALUES(${id},${memberId},${due})`);
}

export function runAutomaticCheckouts(): Promise<void> {
  if (running) return running;
  running = (async () => {
    if (!ready) return;
    const db = await getDb();
    if (!db) return;
    const now = new Date();
    const pending = rows(
      await db.execute(sql`SELECT visit_id,member_id,due_at
      FROM gym_visit_auto_checkouts WHERE processed_at IS NULL AND due_at<=${now}
      ORDER BY due_at LIMIT 100`)
    );
    for (const job of pending)
      await db.transaction(async tx => {
        // Keep the same member -> visit lock order as manual and NFC writers.
        await tx
          .select({ id: S.gymMembers.id })
          .from(S.gymMembers)
          .where(eq(S.gymMembers.id, job.member_id))
          .for("update");
        const [visit] = await tx
          .select()
          .from(S.gymVisits)
          .where(eq(S.gymVisits.id, job.visit_id))
          .for("update");
        const [current] = rows(
          await tx.execute(sql`SELECT processed_at FROM gym_visit_auto_checkouts
        WHERE visit_id=${job.visit_id} FOR UPDATE`)
        );
        if (!current || current.processed_at) return;
        const due = new Date(job.due_at);
        const apply =
          visit &&
          !visit.checkOut &&
          automaticCheckoutAt(visit.checkIn) === due.toISOString();
        if (apply)
          await tx
            .update(S.gymVisits)
            .set({ checkOut: due, openMemberId: null })
            .where(eq(S.gymVisits.id, visit.id));
        await tx.execute(sql`UPDATE gym_visit_auto_checkouts SET processed_at=${now},applied=${!!apply}
        WHERE visit_id=${job.visit_id}`);
      });
  })().finally(() => {
    running = undefined;
  });
  return running;
}
