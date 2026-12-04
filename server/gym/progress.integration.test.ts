import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { eq, inArray, sql } from "drizzle-orm";
import * as S from "../../drizzle/schema";
import { appRouter } from "../routers";
import {
  database,
  hashPassword,
  newToken,
  SESSION_COOKIE,
  tokenHash,
} from "./auth";

const testUrl = new URL(parse(readFileSync(".env")).DATABASE_URL);
testUrl.pathname = "/gymflow_test";
if (
  !["127.0.0.1", "localhost"].includes(testUrl.hostname) ||
  testUrl.port !== "3308" ||
  testUrl.pathname !== "/gymflow_test"
)
  throw Error(
    "My Progress tests require the isolated loopback gymflow_test database."
  );
process.env.DATABASE_URL = testUrl.toString();
const prefix = `FICTIONAL-PROGRESS-${Date.now()}-${newToken().slice(0, 6)}`;
let db: Awaited<ReturnType<typeof database>>,
  a: ReturnType<typeof caller>,
  b: ReturnType<typeof caller>,
  admin: ReturnType<typeof caller>,
  desk: ReturnType<typeof caller>;
let aId: number, bId: number;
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
  const [rows] = await db.execute(sql`SELECT DATABASE() AS db,@@port AS port`);
  const actual = (rows as unknown as { db: string; port: number }[])[0];
  expect(actual).toMatchObject({ db: "gymflow_test", port: 3308 });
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
      name: `${prefix} ${label}`,
      login: `${prefix}-${label}@example.invalid`.toLowerCase(),
      passwordHash: await hashPassword("FictionalProgress123!"),
      role,
      memberId,
    })
    .$returningId();
  accountIds.push(id);
  const token = newToken();
  await db
    .insert(S.gymSessions)
    .values({
      accountId: id,
      tokenHash: tokenHash(token),
      expiresAt: new Date(Date.now() + 86400000),
    });
  return caller(token);
}
async function member(label: string) {
  await guard();
  const [{ id }] = await db
    .insert(S.gymMembers)
    .values({
      name: `${prefix} ${label}`,
      phone: `00${newToken().slice(0, 18)}`,
      joinedOn: "2025-01-01",
      firstDueOn: "2025-02-01",
      active: true,
    })
    .$returningId();
  memberIds.push(id);
  return { id, api: await account("member", label, id) };
}
const selection = { view: "weekly" as const, week: "2026-11-09" };
beforeAll(async () => {
  const conn = await mysql.createConnection(testUrl.toString());
  try {
    const [[actual]]: any = await conn.query(
      "SELECT DATABASE() db,@@port port"
    );
    if (actual.db !== "gymflow_test" || actual.port !== 3308)
      throw Error("Wrong My Progress test target before mutations");
    await conn.query("SELECT id FROM gym_workouts LIMIT 0");
  } finally {
    await conn.end();
  }
  db = await database();
  await guard();
  const first = await member("A"),
    second = await member("B");
  aId = first.id;
  bId = second.id;
  a = first.api;
  b = second.api;
  admin = await account("admin", "Owner");
  desk = await account("frontdesk", "Desk");
  await guard();
  await db.insert(S.gymWorkouts).values([
    {
      memberId: aId,
      performedOn: "2026-11-02",
      exercise: "Bench press",
      sets: 3,
      reps: 8,
      weightKg: "50.00",
      note: "PRIVATE A NOTE",
    },
    {
      memberId: aId,
      performedOn: "2026-11-09",
      exercise: "bench  PRESS",
      sets: 2,
      reps: 10,
      weightKg: "55.00",
      note: "PRIVATE A NOTE",
    },
    {
      memberId: bId,
      performedOn: "2026-11-02",
      exercise: "FICTIONAL SECRET B CURL",
      sets: 3,
      reps: 4,
      weightKg: "10.00",
      note: "PRIVATE B NOTE",
    },
    {
      memberId: bId,
      performedOn: "2026-11-09",
      exercise: "FICTIONAL SECRET B CURL",
      sets: 3,
      reps: 4,
      weightKg: "20.00",
      note: "PRIVATE B NOTE",
    },
    {
      memberId: bId,
      performedOn: "2024-10-07",
      exercise: "FICTIONAL SECRET B CURL",
      sets: 3,
      reps: 4,
      weightKg: "10.00",
      note: "PRIVATE B HISTORY",
    },
    {
      memberId: aId,
      performedOn: "2025-11-01",
      exercise: "Bench press",
      sets: 3,
      reps: 8,
      weightKg: "50.00",
      note: "",
    },
    {
      memberId: aId,
      performedOn: "2025-11-30",
      exercise: "Bench press",
      sets: 3,
      reps: 10,
      weightKg: "55.00",
      note: "",
    },
    {
      memberId: aId,
      performedOn: "2025-12-02",
      exercise: "Bench press",
      sets: 3,
      reps: 5,
      weightKg: "100.00",
      note: "",
    },
  ]);
  await guard();
  await db
    .insert(S.gymWeights)
    .values({
      memberId: aId,
      weekStart: "2026-11-02",
      measuredOn: "2026-11-03",
      kg: "99.99",
    });
}, 30000);
afterAll(async () => {
  if (!db) return;
  await guard();
  await db.transaction(async tx => {
    if (memberIds.length) {
      await tx
        .delete(S.gymWorkouts)
        .where(inArray(S.gymWorkouts.memberId, memberIds));
      await tx
        .delete(S.gymWeights)
        .where(inArray(S.gymWeights.memberId, memberIds));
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
  });
}, 30000);

describe("Private My Progress member endpoint", () => {
  it("returns the authenticated member's existing comparable workout sets and correct math", async () => {
    const report = await a.gym.progress.report(selection);
    expect(report.exercises).toHaveLength(1);
    expect(report.exercises[0]).toMatchObject({
      exerciseKey: "bench press",
      kgDelta: 5,
      repsDelta: 2,
      percentChange: 37.5,
    });
    expect(report.exercises[0].baseline?.representative).toMatchObject({
      weightKg: 50,
      reps: 8,
      loadTimesReps: 400,
    });
    expect(report.exercises[0].current?.representative).toMatchObject({
      weightKg: 55,
      reps: 10,
      loadTimesReps: 550,
    });
    expect(JSON.stringify(report)).not.toContain("FICTIONAL SECRET B CURL");
    expect(JSON.stringify(report)).not.toContain("PRIVATE A NOTE");
    expect(JSON.stringify(report)).not.toContain("99.99");
    expect(report.availableMonths).not.toContain("2024-10");
    const other = await b.gym.progress.report(selection);
    expect(other.exercises).toHaveLength(1);
    expect(other.exercises[0].exercise).toBe("FICTIONAL SECRET B CURL");
    expect(other.exercises[0].percentChange).toBe(100);
    expect(other.availableMonths).toContain("2024-10");
  });
  it("rejects unauthenticated/staff access and member-ID selection instead of leaking another member", async () => {
    await expect(caller().gym.progress.report(selection)).rejects.toMatchObject(
      { code: "UNAUTHORIZED" }
    );
    for (const staff of [admin, desk])
      await expect(staff.gym.progress.report(selection)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    await expect(
      a.gym.progress.report({ ...selection, memberId: bId } as any)
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("serves historical monthly reports, resets the next month baseline, and has no write side effects", async () => {
    const before = await db
      .select()
      .from(S.gymWorkouts)
      .where(eq(S.gymWorkouts.memberId, aId))
      .orderBy(S.gymWorkouts.id);
    const historic = await a.gym.progress.report({
      view: "monthly",
      month: "2025-11",
    });
    expect(historic.exercises[0].percentChange).toBe(37.5);
    const rollover = await a.gym.progress.report({
      view: "monthly",
      month: "2025-12",
    });
    expect(rollover.exercises[0]).toMatchObject({
      reasonCode: "single_week",
      percentChange: null,
    });
    expect(
      await a.gym.progress.report({ view: "monthly", month: "2025-11" })
    ).toEqual(historic);
    const after = await db
      .select()
      .from(S.gymWorkouts)
      .where(eq(S.gymWorkouts.memberId, aId))
      .orderBy(S.gymWorkouts.id);
    expect(after).toEqual(before);
  });
});
