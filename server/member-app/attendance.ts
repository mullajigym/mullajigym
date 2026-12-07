import { z } from "zod";
import { digest, fail, type MemberStore } from "./store";

export const attendanceEvent = z
  .object({
    id: z.string().uuid(),
    action: z.enum(["check-in", "check-out"]),
    source: z.enum(["MANUAL", "NFC"]),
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
  .refine(e => e.source !== "NFC" || !!e.tagKey, "Scan the club tag first.");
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
    if (
      (latest?.id ?? null) !== expectedLatest ||
      (open?.id ?? null) !== expectedOpen
    )
      fail(
        "Attendance changed on another device or at the desk. This phone's entry is retained for review; existing visits were not changed.",
        409
      );
    let visit;
    if (event.action === "check-in") {
      if (open) fail("You are already checked in.", 409);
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
    } else {
      if (!open || at < new Date(open.check_in))
        fail("Check-out must follow your open check-in.", 409);
      visit = (
        await tx.query(
          "UPDATE gym_visits SET check_out=$1,open_member_id=NULL WHERE id=$2 RETURNING *",
          [at, open.id]
        )
      ).rows[0];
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
