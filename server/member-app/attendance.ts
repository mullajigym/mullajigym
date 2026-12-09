import { z } from "zod";
import { digest, fail, type MemberStore } from "./store";
import {
  automaticCheckoutAt,
  attendanceDayBounds,
} from "../../shared/automatic-checkout";

export const attendanceEvent = z
  .object({
    id: z.string().uuid(),
    action: z.enum(["check-in", "check-out"]),
    source: z.enum(["MANUAL", "NFC", "AUTO"]),
    autoCheckoutMinutes: z.literal(90).optional(),
    recordedAt: z.string().datetime(),
    expectedLatestId: z.number().int().positive().nullable(),
    expectedOpenId: z.number().int().positive().nullable(),
    parentId: z.string().uuid().optional(),
    tagKey: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict()
  .refine(e => e.source !== "NFC" || !!e.tagKey, "Scan the club tag first.")
  .refine(
    e => !e.autoCheckoutMinutes || e.action === "check-in",
    "Only Check In can schedule automatic checkout."
  )
  .refine(
    e => e.source !== "AUTO" || e.action === "check-out",
    "Automatic attendance only checks out."
  );
export type AttendanceEvent = z.infer<typeof attendanceEvent>;
const eventHash = (account: number, id: string) =>
  digest(`member-attendance/v1:${account}:${id}`);

// Reuse the existing durable attendance confirmation ledger; no schema or record migration.
export async function saveAttendance(
  store: MemberStore,
  account: any,
  event: AttendanceEvent
) {
  return store.transaction(account, async tx => {
    const member = (
      await tx.query("SELECT active FROM gym_members WHERE id=$1", [
        account.memberId,
      ])
    ).rows[0];
    if (!member?.active)
      fail("Your membership is inactive. Ask the front desk for help.", 403);
    // Preserve the member -> tag -> confirmation -> visits lock order used by tag/desk writers.
    const config = (
      await tx.query("SELECT * FROM gym_attendance_tags WHERE id=1 FOR UPDATE")
    ).rows[0];
    const hash = eventHash(account.id, event.id),
      payloadHash = digest(JSON.stringify(event));
    const old = (
      await tx.query(
        "SELECT result FROM gym_nfc_confirmations WHERE token_hash=$1 AND account_id=$2 FOR UPDATE",
        [hash, account.id]
      )
    ).rows[0];
    if (old?.result) {
      const result = JSON.parse(old.result);
      if (result.payloadHash !== payloadHash)
        fail(
          "This saved attendance entry was changed. Ask the front desk for help.",
          409
        );
      return { ...result, repeated: true };
    }
    if (
      event.source === "NFC" &&
      (!config || config.check_in_key !== event.tagKey)
    )
      fail(
        "The attendance tag was replaced or is invalid. Scan the current tag or use manual attendance.",
        409
      );
    const at = new Date(event.recordedAt),
      now = new Date();
    if (
      at.getTime() > now.getTime() + 300000 ||
      at.getTime() < now.getTime() - 31 * 86400000
    )
      fail(
        "This attendance time is outside the 31-day sync window or your phone clock is ahead. Ask the front desk to check it.",
        409
      );
    const visits = (
      await tx.query(
        "SELECT * FROM gym_visits WHERE member_id=$1 ORDER BY id DESC FOR UPDATE",
        [account.memberId]
      )
    ).rows;
    const latest = visits[0],
      open = visits.find(v => !v.check_out);
    let expectedLatest = event.expectedLatestId,
      expectedOpen = event.expectedOpenId;
    if (event.parentId) {
      const parent = (
        await tx.query(
          "SELECT result FROM gym_nfc_confirmations WHERE token_hash=$1 AND account_id=$2",
          [eventHash(account.id, event.parentId), account.id]
        )
      ).rows[0];
      if (!parent?.result)
        fail("Upload the earlier attendance entry first.", 409);
      const prior = JSON.parse(parent.result);
      expectedLatest = prior.visit.id;
      expectedOpen = prior.visit.checkOut ? null : prior.visit.id;
    }
    const timed = expectedOpen
      ? (
          await tx.query(
            "SELECT * FROM gym_visit_auto_checkouts WHERE visit_id=$1 AND member_id=$2 FOR UPDATE",
            [expectedOpen, account.memberId]
          )
        ).rows[0]
      : undefined;
    const target = visits.find(v => v.id === expectedOpen);
    const corrected =
      timed?.applied &&
      Boolean(
        (
          await tx.query(
            "SELECT id FROM gym_visit_corrections WHERE visit_id=$1 LIMIT 1",
            [expectedOpen]
          )
        ).rowCount
      );
    const automatic = event.source === "AUTO";
    if (
      automatic &&
      (event.action !== "check-out" ||
        !timed ||
        at.toISOString() !== new Date(timed.due_at).toISOString() ||
        at > now)
    )
      fail(
        "Automatic checkout must match this visit's ninety-minute deadline.",
        409
      );
    // A server timer may already have closed this exact visit while its phone was offline.
    const resolvedAutomatic =
      event.action === "check-out" &&
      target?.check_out &&
      (automatic ||
        (timed?.applied &&
          at >= new Date(timed.due_at) &&
          new Date(target.check_out).getTime() ===
            new Date(timed.due_at).getTime()));
    const earlierOfflineCheckout =
      !automatic &&
      event.action === "check-out" &&
      timed?.applied &&
      !corrected &&
      target?.check_out &&
      new Date(target.check_out).getTime() ===
        new Date(timed.due_at).getTime() &&
      at >= new Date(target.check_in) &&
      at <= new Date(timed.due_at) &&
      latest?.id === target.id;
    if (
      !resolvedAutomatic &&
      !earlierOfflineCheckout &&
      ((latest?.id ?? null) !== expectedLatest ||
        (open?.id ?? null) !== expectedOpen)
    )
      fail(
        "Attendance changed on another device or at the desk. This phone's entry is retained for review; existing visits were not changed.",
        409
      );
    let visit;
    if (resolvedAutomatic) {
      visit = target;
    } else if (earlierOfflineCheckout) {
      visit = (
        await tx.query(
          "UPDATE gym_visits SET check_out=$1 WHERE id=$2 RETURNING *",
          [at, target.id]
        )
      ).rows[0];
      await tx.query(
        "UPDATE gym_visit_auto_checkouts SET applied=false WHERE visit_id=$1",
        [target.id]
      );
    } else if (event.action === "check-in") {
      if (open) fail("You are already checked in.", 409);
      const { start, end } = attendanceDayBounds(at);
      if (
        (
          await tx.query(
            "SELECT id FROM gym_visits WHERE member_id=$1 AND check_in>=$2 AND check_in<$3 LIMIT 1",
            [account.memberId, start, end]
          )
        ).rowCount
      )
        fail(
          "Your attendance is already recorded today. One check-in and checkout per day; try again tomorrow (India time).",
          409
        );
      if (latest && at < new Date(latest.check_out || latest.check_in))
        fail(
          "This check-in overlaps a saved visit. Ask the front desk to review it.",
          409
        );
      visit = (
        await tx.query(
          "INSERT INTO gym_visits(member_id,check_in,open_member_id) VALUES($1,$2,$1) RETURNING *",
          [account.memberId, at]
        )
      ).rows[0];
      await tx.query(
        "INSERT INTO gym_visit_auto_checkouts(visit_id,member_id,due_at) VALUES($1,$2,$3)",
        [visit.id, account.memberId, automaticCheckoutAt(at)]
      );
    } else {
      if (!open || at < new Date(open.check_in))
        fail("Check-out must follow your open check-in.", 409);
      visit = (
        await tx.query(
          "UPDATE gym_visits SET check_out=$1,open_member_id=NULL WHERE id=$2 RETURNING *",
          [at, open.id]
        )
      ).rows[0];
      if (timed)
        await tx.query(
          "UPDATE gym_visit_auto_checkouts SET processed_at=$1,applied=$2 WHERE visit_id=$3",
          [now, automatic, visit.id]
        );
    }
    const result = {
      captureVersion: 1,
      payloadHash,
      source: event.source,
      action: event.action,
      recordedAt: event.recordedAt,
      receivedAt: now.toISOString(),
      repeated: false,
      visit: {
        id: visit.id,
        checkIn: visit.check_in.toISOString(),
        checkOut: visit.check_out?.toISOString() ?? null,
        ...(event.action === "check-in" || timed
          ? {
              autoCheckoutAt:
                event.action === "check-in"
                  ? automaticCheckoutAt(at)
                  : new Date(timed.due_at).toISOString(),
            }
          : {}),
      },
    };
    await tx.query(
      `INSERT INTO gym_nfc_confirmations(token_hash,account_id,member_id,action,tag_key_hash,expected_visit_id,expected_latest_visit_id,created_at,expires_at,consumed_at,result)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8,$8,$9)`,
      [
        hash,
        account.id,
        account.memberId,
        event.action,
        digest(event.tagKey || "MANUAL"),
        expectedOpen,
        expectedLatest,
        now,
        JSON.stringify(result),
      ]
    );
    return result;
  });
}
