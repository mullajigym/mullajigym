import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import * as S from "../../drizzle/schema";
import { istDay, istTime } from "../../shared/gym";
import { appRouter } from "../routers";
import {
  database,
  hashPassword,
  newToken,
  SESSION_COOKIE,
  tokenHash,
} from "./auth";

// These focused tests never connect to the real gym or the pre-launch cohort.
const testUrl = new URL(parse(readFileSync(".env")).DATABASE_URL);
testUrl.pathname = "/gymflow_test";
if (
  !["127.0.0.1", "localhost"].includes(testUrl.hostname) ||
  testUrl.pathname !== "/gymflow_test"
) {
  throw new Error(
    "NFC tests require the isolated loopback gymflow_test database."
  );
}
process.env.DATABASE_URL = testUrl.toString();
const prefix = `SINGLE-NFC-${Date.now()}-${newToken().slice(0, 6)}`;
const password = "FictionalSingleNfc123!";
type Caller = ReturnType<typeof caller>;
type Action = "check-in" | "check-out";
let db: Awaited<ReturnType<typeof database>>;
let admin: Caller, desk: Caller, key: string;
let originalConfig: typeof S.gymAttendanceTags.$inferSelect | undefined;
let configurationCaptured = false;
const memberIds: number[] = [],
  accountIds: number[] = [];

function caller(token?: string) {
  return appRouter.createCaller({
    user: null,
    req: {
      headers: { cookie: token ? `${SESSION_COOKIE}=${token}` : "" },
      protocol: "http",
      ip: prefix,
      get: () => "127.0.0.1:3001",
    },
    res: { cookie() {}, clearCookie() {} },
  } as any);
}
async function guard() {
  const [rows] = await db.execute(sql`SELECT DATABASE() AS db, @@port AS port`);
  const actual = (rows as unknown as { db: string; port: number }[])[0];
  expect(actual.db).toBe("gymflow_test");
  expect(actual.port).toBe(Number(testUrl.port || 3306));
}
async function mutation<T>(operation: () => Promise<T>) {
  await guard();
  return operation();
}
async function account(
  role: "admin" | "frontdesk" | "member",
  label: string,
  memberId?: number
) {
  await guard();
  const [{ id }] = await db
    .insert(S.gymAccounts)
    .values({
      name: `FICTIONAL ${prefix} ${label}`,
      login: `${prefix}-${label}@example.invalid`.toLowerCase(),
      role,
      memberId,
      passwordHash: await hashPassword(password),
    })
    .$returningId();
  accountIds.push(id);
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
async function fixture(label: string) {
  await guard();
  const [{ id }] = await db
    .insert(S.gymMembers)
    .values({
      name: `FICTIONAL ${prefix} ${label}`,
      phone: `00${newToken().slice(0, 18)}`,
      joinedOn: "2026-01-01",
      firstDueOn: "2026-01-01",
      active: true,
    })
    .$returningId();
  memberIds.push(id);
  return { memberId: id, ...(await account("member", label, id)) };
}
function prepare(api: Caller) {
  return mutation(() => api.gym.nfc.prepare({ key }));
}
function submit(api: Caller, token: string, action: Action) {
  return mutation(() => api.gym.nfc.confirm({ token, action }));
}
async function confirm(api: Caller, action: Action) {
  const pending = await prepare(api);
  expect(pending.validAction).toBe(action);
  expect(pending.token).toBeTruthy();
  return submit(api, pending.token, action);
}
function visits(memberId: number) {
  return db
    .select()
    .from(S.gymVisits)
    .where(eq(S.gymVisits.memberId, memberId));
}

beforeAll(async () => {
  // Assert actual MySQL identity before any fixture/configuration mutation.
  // The existing isolated schema is used; no database migration or reset runs.
  const connection = await mysql.createConnection(testUrl.toString());
  try {
    const [[identity]]: any = await connection.query(
      "SELECT DATABASE() AS db, @@port AS port"
    );
    if (
      identity.db !== "gymflow_test" ||
      identity.port !== Number(testUrl.port || 3306)
    )
      throw Error("Unexpected focused NFC test database.");
    await connection.query(
      "SELECT token_hash FROM gym_nfc_confirmations LIMIT 0"
    );
  } finally {
    await connection.end();
  }
  db = await database();
  await guard();
  [originalConfig] = await db
    .select()
    .from(S.gymAttendanceTags)
    .where(eq(S.gymAttendanceTags.id, 1));
  configurationCaptured = true;
  admin = (await account("admin", "owner")).api;
  desk = (await account("frontdesk", "desk")).api;
  const configured = await mutation(() =>
    admin.gym.nfc.configure({
      origin: "https://single-nfc-fictional.example.test",
    })
  );
  key = configured.attendanceUrl!.split("/").at(-1)!;
}, 30_000);

afterAll(async () => {
  vi.useRealTimers();
  if (!db) return;
  await guard();
  // Cleanup is limited to this run's recorded fictional IDs. No unrelated
  // modules are exercised, and no existing test or real member is removed.
  await db.transaction(async tx => {
    if (memberIds.length) {
      await tx
        .delete(S.gymNfcConfirmations)
        .where(inArray(S.gymNfcConfirmations.memberId, memberIds));
      await tx
        .delete(S.gymVisits)
        .where(inArray(S.gymVisits.memberId, memberIds));
    }
    if (accountIds.length) {
      await tx
        .delete(S.gymSessions)
        .where(inArray(S.gymSessions.accountId, accountIds));
      await tx
        .delete(S.gymAccounts)
        .where(inArray(S.gymAccounts.id, accountIds));
    }
    if (memberIds.length)
      await tx.delete(S.gymMembers).where(inArray(S.gymMembers.id, memberIds));
    if (configurationCaptured) {
      if (originalConfig)
        await tx
          .insert(S.gymAttendanceTags)
          .values(originalConfig)
          .onDuplicateKeyUpdate({ set: originalConfig });
      else
        await tx
          .delete(S.gymAttendanceTags)
          .where(eq(S.gymAttendanceTags.id, 1));
    }
  });
}, 30_000);

describe("Single HTTPS attendance tag", () => {
  it("exposes one HTTPS link, preserves its key for origin changes, and limits configuration to the owner", async () => {
    const before = await admin.gym.nfc.configuration();
    expect(before.attendanceUrl).toMatch(
      /^https:\/\/single-nfc-fictional\.example\.test\/attendance\/tap\/[a-f0-9]{64}$/
    );
    expect(before).not.toHaveProperty("checkInUrl");
    expect(before).not.toHaveProperty("checkOutUrl");
    const changed = await mutation(() =>
      admin.gym.nfc.configure({
        origin: "https://changed-fictional.example.test/",
      })
    );
    expect(changed.attendanceUrl).toBe(
      `https://changed-fictional.example.test/attendance/tap/${key}`
    );
    await mutation(() =>
      admin.gym.nfc.configure({
        origin: "https://single-nfc-fictional.example.test",
      })
    );
    for (const origin of [
      "http://example.test",
      "https://a:b@example.test",
      "https://example.test/path",
      "https://example.test/?return=https://other.test",
      "javascript:alert(1)",
    ]) {
      await expect(
        mutation(() => admin.gym.nfc.configure({ origin }))
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(desk.gym.nfc.configuration()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(mutation(() => desk.gym.nfc.rotate({}))).rejects.toMatchObject(
      { code: "FORBIDDEN" }
    );
  });

  it("records nothing on open/prepare and enables only Check In outside or Check Out inside", async () => {
    const member = await fixture("outside-inside");
    const first = await prepare(member.api),
      reopened = await prepare(member.api);
    expect(await visits(member.memberId)).toHaveLength(0);
    expect(first).toMatchObject({
      validAction: "check-in",
      openVisit: null,
      checkIn: { enabled: true },
      checkOut: { enabled: false },
    });
    expect(first.checkOut.reason).toBeTruthy();
    expect(reopened.validAction).toBe("check-in");
    await expect(
      submit(member.api, first.token, "check-out")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await visits(member.memberId)).toHaveLength(0);
    const entered = await submit(member.api, first.token, "check-in");
    const inside = await prepare(member.api);
    expect(inside).toMatchObject({
      validAction: "check-out",
      openVisit: { id: entered.visitId },
      checkIn: { enabled: false },
      checkOut: { enabled: true },
    });
    expect(inside.checkIn.reason).toBeTruthy();
    expect((await visits(member.memberId))[0].checkOut).toBeNull();
    await expect(
      submit(member.api, inside.token, "check-in")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const closed = await submit(member.api, inside.token, "check-out");
    expect(closed.visitId).toBe(entered.visitId);
    expect((await prepare(member.api)).validAction).toBe("check-in");
  });

  it("requires the active logged-in member and rejects identity, time, or action injection", async () => {
    const member = await fixture("identity-A"),
      other = await fixture("identity-B");
    await expect(
      mutation(() => caller().gym.nfc.prepare({ key }))
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    for (const staff of [admin, desk])
      await expect(prepare(staff)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mutation(() =>
        member.api.gym.nfc.prepare({
          key,
          action: "check-in",
          memberId: other.memberId,
        } as any)
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const pending = await prepare(member.api);
    await expect(
      submit(other.api, pending.token, "check-in")
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      mutation(() =>
        member.api.gym.nfc.confirm({
          token: pending.token,
          action: "check-in",
          memberId: other.memberId,
          timestamp: "2000-01-01T00:00:00Z",
        } as any)
      )
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await mutation(() =>
      db
        .update(S.gymMembers)
        .set({ active: false })
        .where(eq(S.gymMembers.id, member.memberId))
    );
    await expect(prepare(member.api)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      submit(member.api, pending.token, "check-in")
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await mutation(() =>
      db
        .update(S.gymMembers)
        .set({ active: true })
        .where(eq(S.gymMembers.id, member.memberId))
    );
    expect(await visits(member.memberId)).toHaveLength(0);
    expect(await visits(other.memberId)).toHaveLength(0);
  });

  it("makes identical simultaneous confirmations idempotent and uses the server clock", async () => {
    const member = await fixture("same-token");
    const pending = await prepare(member.api),
      before = Date.now();
    const results = await Promise.all([
      submit(member.api, pending.token, "check-in"),
      submit(member.api, pending.token, "check-in"),
    ]);
    const after = Date.now();
    expect(new Set(results.map(result => result.visitId)).size).toBe(1);
    expect(results.filter(result => !result.repeated)).toHaveLength(1);
    expect(results[0].start.getTime()).toBeGreaterThanOrEqual(before);
    expect(results[0].start.getTime()).toBeLessThanOrEqual(after);
    expect(await visits(member.memberId)).toHaveLength(1);
    // A consumed confirmation cannot be reused as the opposite action.
    await expect(
      submit(member.api, pending.token, "check-out")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await visits(member.memberId))[0].checkOut).toBeNull();
  });

  it("rejects a second popup and a stale chosen action without silently switching to checkout", async () => {
    const member = await fixture("two-popups");
    const [first, second] = await Promise.all([
      prepare(member.api),
      prepare(member.api),
    ]);
    const results = await Promise.allSettled([
      submit(member.api, first.token, "check-in"),
      submit(member.api, second.token, "check-in"),
    ]);
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    const unused = results[0].status === "fulfilled" ? second : first;
    const rejected = results.find(
      result => result.status === "rejected"
    ) as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "CONFLICT" });
    expect((await visits(member.memberId))[0].checkOut).toBeNull();
    // Even selecting checkout with an old outside snapshot cannot change it.
    await expect(
      submit(member.api, unused.token, "check-out")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await confirm(member.api, "check-out");
    await expect(
      submit(member.api, unused.token, "check-in")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await visits(member.memberId)).toHaveLength(1);
    await confirm(member.api, "check-in");
    expect(await visits(member.memberId)).toHaveLength(2);
  });

  it("closes only the prepared visit and never applies a stale checkout to a later visit", async () => {
    const member = await fixture("checkout-race");
    const entry = await confirm(member.api, "check-in");
    const [first, second] = await Promise.all([
      prepare(member.api),
      prepare(member.api),
    ]);
    const results = await Promise.allSettled([
      submit(member.api, first.token, "check-out"),
      submit(member.api, second.token, "check-out"),
    ]);
    expect(
      results.filter(result => result.status === "fulfilled")
    ).toHaveLength(1);
    const used = results[0].status === "fulfilled" ? first : second,
      unused = results[0].status === "fulfilled" ? second : first;
    const saved = await submit(member.api, used.token, "check-out");
    expect(saved.repeated).toBe(true);
    expect(saved.visitId).toBe(entry.visitId);
    const next = await confirm(member.api, "check-in");
    await expect(
      submit(member.api, unused.token, "check-out")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const replay = await submit(member.api, used.token, "check-out");
    expect(replay.end).toEqual(saved.end);
    const open = await db
      .select()
      .from(S.gymVisits)
      .where(
        and(
          eq(S.gymVisits.memberId, member.memberId),
          isNull(S.gymVisits.checkOut)
        )
      );
    expect(open).toHaveLength(1);
    expect(open[0].id).toBe(next.visitId);
  });

  it("reports 8:55 pm to 9:55 pm IST as a 60-minute visit", async () => {
    const member = await fixture("one-hour");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const day = istDay(new Date(Date.now() - 86_400_000));
      vi.setSystemTime(new Date(`${day}T20:55:00+05:30`));
      const entered = await confirm(member.api, "check-in");
      vi.setSystemTime(new Date(`${day}T21:55:00+05:30`));
      const closed = await confirm(member.api, "check-out");
      expect(closed.start).toEqual(entered.start);
      expect(closed.minutes).toBe(60);
      expect(istTime(closed.start)).toMatch(/8:55\s*pm/i);
      expect(istTime(closed.end!)).toMatch(/9:55\s*pm/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it("expires confirmations and revokes the one old link plus pending actions on rotation", async () => {
    const member = await fixture("expiry-rotation");
    const expired = await prepare(member.api);
    await mutation(() =>
      db
        .update(S.gymNfcConfirmations)
        .set({ expiresAt: new Date(Date.now() - 1) })
        .where(eq(S.gymNfcConfirmations.tokenHash, tokenHash(expired.token)))
    );
    await expect(
      submit(member.api, expired.token, "check-in")
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const pending = await prepare(member.api),
      oldKey = key;
    const rotated = await mutation(() => admin.gym.nfc.rotate({}));
    key = rotated.attendanceUrl!.split("/").at(-1)!;
    expect(key).not.toBe(oldKey);
    await expect(
      mutation(() => member.api.gym.nfc.prepare({ key: oldKey }))
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      submit(member.api, pending.token, "check-in")
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await visits(member.memberId)).toHaveLength(0);
    await confirm(member.api, "check-in");
  });
});
