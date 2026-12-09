import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { parse } from "cookie";
import { and, eq, gt } from "drizzle-orm";
import type { Request } from "express";
import { TRPCError } from "@trpc/server";
import {
  gymAccounts,
  gymMemberArchives,
  gymSessions,
} from "../../drizzle/schema";
import { getDb } from "../db";
import type { GymAccount } from "../../shared/gym";
import { accountLink } from "./account-links";

const scrypt = promisify(scryptCallback);
export const SESSION_COOKIE = "gymflow_session";
export const tokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export async function database() {
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "The gym database is not configured.",
    });
  return db;
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `scrypt:${salt}:${derived.toString("hex")}`;
}
export async function checkPassword(password: string, encoded: string) {
  const [, salt, key] = encoded.split(":");
  const expected = Buffer.from(key || "00".repeat(64), "hex");
  const actual = (await scrypt(
    password,
    salt || "invalid-account",
    64
  )) as Buffer;
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export function sessionToken(req: Request) {
  return parse(req.headers.cookie || "")[SESSION_COOKIE];
}
export async function readSession(req: Request): Promise<GymAccount | null> {
  const token = sessionToken(req);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const db = await database();
  const [found] = await db
    .select({
      id: gymAccounts.id,
      name: gymAccounts.name,
      login: gymAccounts.login,
      role: gymAccounts.role,
      memberId: gymAccounts.memberId,
    })
    .from(gymSessions)
    .innerJoin(gymAccounts, eq(gymSessions.accountId, gymAccounts.id))
    .where(
      and(
        eq(gymSessions.tokenHash, tokenHash(token)),
        gt(gymSessions.expiresAt, new Date())
      )
    )
    .limit(1);
  if (found?.memberId !== null && found?.memberId !== undefined) {
    const [archived] = await db
      .select({ memberId: gymMemberArchives.memberId })
      .from(gymMemberArchives)
      .where(eq(gymMemberArchives.memberId, found.memberId))
      .limit(1);
    if (archived) return null;
  }
  if (!found) return null;
  const link = await accountLink(found.id);
  if (link?.member_account_id === found.id) return null;
  const linked = link?.staff_account_id === found.id && !link.member_archived;
  return {
    ...found,
    hasMemberProfile: found.role === "member" || linked,
    fitnessAccountId:
      found.role === "member"
        ? found.id
        : linked
          ? link.member_account_id
          : undefined,
  };
}
export const cookieOptions = (req: Request) => ({
  httpOnly: true,
  secure: req.secure,
  sameSite: "strict" as const,
  path: "/",
});
export const newToken = () => randomBytes(32).toString("hex");
