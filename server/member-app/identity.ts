import type { Request, Response } from "express";
import type { Pool, PoolClient } from "pg";
import { parse } from "cookie";
import { randomBytes } from "node:crypto";
import {
  newToken,
  tokenHash,
  cookieOptions,
  SESSION_COOKIE,
  sessionToken,
} from "../gym/auth";
import { digest, fail } from "./store";
import { sessionDuration } from "../../shared/session-policy";
import { accountLink, accountCapabilities } from "../gym/account-links";
export const csrfFor = (token: string) =>
  digest("mullaji-member-csrf:" + token);
export const passwordStamp = (account: any) => digest(account.password_hash);
export const safeAccount = (account: any) => ({
  id: String(account.id),
  username: account.login,
  displayName: account.name,
  role: account.role,
  hasMemberProfile: account.role === "member" || !!account.hasMemberProfile,
  fitnessAccountId: account.fitnessAccountId
    ? String(account.fitnessAccountId)
    : account.role === "member"
      ? String(account.id)
      : undefined,
});
export async function availableAccount(
  db: Pool | PoolClient,
  id: number,
  lock = false,
  allowStaff = false
) {
  const row = (
    await db.query(
      "SELECT a.* FROM gym_accounts a LEFT JOIN gym_member_archives x ON x.member_id=a.member_id WHERE a.id=$1 AND x.member_id IS NULL" +
        (lock ? " FOR UPDATE OF a" : ""),
      [id]
    )
  ).rows[0];
  if (
    !row ||
    !(
      (row.role === "member" && row.member_id) ||
      (allowStaff && ["admin", "frontdesk"].includes(row.role))
    )
  )
    fail("This account is unavailable.", 401);
  if ((await accountLink(id))?.member_account_id === id)
    fail("Use your linked staff login for this membership.", 401);
  return row;
}
export async function credentialTransaction<T>(
  pool: Pool,
  req: any,
  run: (client: PoolClient, account: any) => Promise<T>,
  allowStaff = false
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const account = await availableAccount(
      client,
      req.account.id,
      true,
      allowStaff
    );
    const token = sessionToken(req);
    if (
      !token ||
      !(
        await client.query(
          "SELECT 1 FROM gym_sessions WHERE token_hash=$1 AND account_id=$2 AND expires_at>now()",
          [tokenHash(token), account.id]
        )
      ).rowCount
    )
      fail("Sign in again before changing quick sign-in.", 401);
    const value = await run(client, account);
    await client.query("COMMIT");
    return value;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export async function issueSession(
  db: Pool | PoolClient,
  account: any,
  req: Request,
  res: Response,
  rememberDevice = false
) {
  const previous = sessionToken(req);
  if (previous)
    await db.query("DELETE FROM gym_sessions WHERE token_hash=$1", [
      tokenHash(previous),
    ]);
  const token = newToken();
  await db.query(
    "INSERT INTO gym_sessions(token_hash,account_id,expires_at) VALUES($1,$2,$3)",
    [
      tokenHash(token),
      account.id,
      new Date(Date.now() + sessionDuration(rememberDevice, account.role)),
    ]
  );
  res.cookie(SESSION_COOKIE, token, {
    ...cookieOptions(req),
    maxAge: sessionDuration(rememberDevice, account.role),
  });
  return {
    user: safeAccount(await accountCapabilities(account)),
    csrf: csrfFor(token),
  };
}
const challengeName = "mullaji_member_challenge";
export async function saveChallenge(
  pool: Pool,
  res: Response,
  secure: boolean,
  challenge: string,
  purpose: string,
  account: number | null = null
) {
  const token = randomBytes(32).toString("base64url");
  await pool.query(
    "DELETE FROM gym_member_app_challenges WHERE expires_at<now()"
  );
  await pool.query(
    "INSERT INTO gym_member_app_challenges(id,account_id,purpose,challenge,expires_at) VALUES($1,$2,$3,$4,$5)",
    [digest(token), account, purpose, challenge, new Date(Date.now() + 300000)]
  );
  res.cookie(challengeName, token, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/api/member-app",
    maxAge: 300000,
  });
}
export async function consumeChallenge(
  pool: Pool,
  req: Request,
  purpose: string
) {
  const token = parse(req.headers.cookie || "")[challengeName];
  if (!token || !/^[\w-]{43}$/.test(token))
    fail("Sign-in challenge expired. Try again.", 400);
  const row = (
    await pool.query(
      "DELETE FROM gym_member_app_challenges WHERE id=$1 AND purpose=$2 AND expires_at>now() RETURNING *",
      [digest(token), purpose]
    )
  ).rows[0];
  if (!row) fail("Sign-in challenge expired. Try again.", 400);
  return row;
}
