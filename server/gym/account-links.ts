import type { Pool, PoolClient } from "pg";
import type { Router } from "express";
import { z } from "zod";
import { getPool } from "../postgres/db";
import { digest, fail } from "../member-app/store";

// Memberships, credentials and fitness records are retained on their original IDs.
// Removing a link restores the original member login; the audit row is retained.
export const accountLinkSchema = `CREATE TABLE IF NOT EXISTS gym_account_member_links (
 id bigserial PRIMARY KEY,
 staff_account_id integer NOT NULL REFERENCES gym_accounts(id),
 member_account_id integer NOT NULL REFERENCES gym_accounts(id),
 member_id integer NOT NULL REFERENCES gym_members(id),
 active boolean NOT NULL DEFAULT true,
 created_by integer NOT NULL REFERENCES gym_accounts(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 revoked_by integer REFERENCES gym_accounts(id), revoked_at timestamptz,
 CHECK(staff_account_id<>member_account_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS gym_account_member_link_staff ON gym_account_member_links(staff_account_id) WHERE active;
CREATE UNIQUE INDEX IF NOT EXISTS gym_account_member_link_login ON gym_account_member_links(member_account_id) WHERE active;
CREATE UNIQUE INDEX IF NOT EXISTS gym_account_member_link_member ON gym_account_member_links(member_id) WHERE active;`;

export async function accountLink(accountId: number) {
  if (process.env.MEMBER_APP_ENABLED !== "1") return undefined;
  const pool = await getPool();
  return (
    await pool.query(
      "SELECT l.*,(x.member_id IS NOT NULL) AS member_archived FROM gym_account_member_links l LEFT JOIN gym_member_archives x ON x.member_id=l.member_id WHERE l.active AND (l.staff_account_id=$1 OR l.member_account_id=$1)",
      [accountId]
    )
  ).rows[0];
}
export async function accountCapabilities<
  T extends { id: number; role: string },
>(a: T) {
  const link = await accountLink(a.id);
  const linked = link?.staff_account_id === a.id && !link.member_archived;
  return {
    ...a,
    hasMemberProfile: a.role === "member" || linked,
    fitnessAccountId:
      a.role === "member" ? a.id : linked ? link.member_account_id : undefined,
  };
}
export async function ownMemberAccount(pool: Pool, staffId: number) {
  const row = (
    await pool.query(
      `SELECT a.id,a.name,a.login,a.member_id AS "memberId",a.role
    FROM gym_account_member_links l JOIN gym_accounts a ON a.id=l.member_account_id
    JOIN gym_accounts s ON s.id=l.staff_account_id
    LEFT JOIN gym_member_archives x ON x.member_id=l.member_id
    WHERE l.active AND l.staff_account_id=$1 AND a.role='member' AND a.member_id=l.member_id
    AND s.role IN ('admin','frontdesk') AND x.member_id IS NULL`,
      [staffId]
    )
  ).rows[0];
  return row;
}
const pairSchema = z
  .object({
    staffAccountId: z.number().int().positive(),
    memberAccountId: z.number().int().positive(),
  })
  .strict();
async function preview(
  db: Pool | PoolClient,
  pair: z.infer<typeof pairSchema>,
  lock = false
) {
  const rows = (
    await db.query(
      "SELECT id,name,login,role,member_id FROM gym_accounts WHERE id=ANY($1::integer[]) ORDER BY id" +
        (lock ? " FOR UPDATE" : ""),
      [[pair.staffAccountId, pair.memberAccountId]]
    )
  ).rows;
  const staff = rows.find(a => a.id === pair.staffAccountId),
    member = rows.find(a => a.id === pair.memberAccountId);
  if (
    !staff ||
    !["admin", "frontdesk"].includes(staff.role) ||
    !member ||
    member.role !== "member" ||
    !member.member_id
  )
    fail("Choose one staff login and that same person's member login.", 422);
  if (
    (
      await db.query("SELECT 1 FROM gym_member_archives WHERE member_id=$1", [
        member.member_id,
      ])
    ).rowCount
  )
    fail("Restore the archived membership before linking it.", 409);
  if (
    (
      await db.query(
        "SELECT 1 FROM gym_account_member_links WHERE active AND (staff_account_id=$1 OR member_account_id=$2 OR member_id=$3)",
        [staff.id, member.id, member.member_id]
      )
    ).rowCount
  )
    fail(
      "One of these accounts is already linked. Review or undo its current link first.",
      409
    );
  const counts = (
    await db.query(
      `SELECT
    (SELECT count(*)::integer FROM gym_member_app_items WHERE account_id=$1) AS fitness_records,
    (SELECT count(*)::integer FROM gym_visits WHERE member_id=$2) AS visits,
    (SELECT count(*)::integer FROM gym_payments WHERE member_id=$2) AS payments`,
      [member.id, member.member_id]
    )
  ).rows[0];
  return {
    staff,
    member,
    retained: counts,
    confirmation: digest(JSON.stringify([staff, member])),
  };
}
export function accountLinkRoutes(router: Router, pool: Pool, wrap: any) {
  router.use("/admin/account-links", (req: any, res, next) => {
    if (req.account.role !== "admin")
      return res
        .status(403)
        .json({ error: "Administrator access is required." });
    next();
  });
  router.get(
    "/admin/account-links",
    wrap(async (_req: any, res: any) => {
      const accounts = (
        await pool.query(`SELECT a.id,a.name,a.login,a.role,a.member_id,
      m.name AS member_name,(x.member_id IS NOT NULL) AS archived
      FROM gym_accounts a LEFT JOIN gym_members m ON m.id=a.member_id
      LEFT JOIN gym_member_archives x ON x.member_id=a.member_id ORDER BY a.role,a.name,a.id`)
      ).rows;
      const links = (
        await pool.query(
          "SELECT * FROM gym_account_member_links WHERE active ORDER BY staff_account_id"
        )
      ).rows;
      res.json({ accounts, links });
    })
  );
  router.post(
    "/admin/account-links/preview",
    wrap(async (req: any, res: any) => {
      res.json(await preview(pool, pairSchema.parse(req.body)));
    })
  );
  router.post(
    "/admin/account-links",
    wrap(async (req: any, res: any) => {
      const input = pairSchema
          .extend({ confirmation: z.string() })
          .parse(req.body),
        client = await pool.connect();
      try {
        await client.query("BEGIN");
        const value = await preview(client, input, true);
        if (input.confirmation !== value.confirmation)
          fail("The account details changed. Preview this pair again.", 409);
        await client.query(
          "INSERT INTO gym_account_member_links(staff_account_id,member_account_id,member_id,created_by) VALUES($1,$2,$3,$4)",
          [
            value.staff.id,
            value.member.id,
            value.member.member_id,
            req.account.id,
          ]
        );
        await client.query("COMMIT");
        res.json({ ok: true, ...value });
      } catch (error: any) {
        await client.query("ROLLBACK");
        if (error.code === "23505")
          fail(
            "One of these accounts was just linked. Reload before continuing.",
            409
          );
        throw error;
      } finally {
        client.release();
      }
    })
  );
  router.delete(
    "/admin/account-links/:staffId",
    wrap(async (req: any, res: any) => {
      const id = z.coerce.number().int().positive().parse(req.params.staffId);
      const result = await pool.query(
        "UPDATE gym_account_member_links SET active=false,revoked_by=$1,revoked_at=now() WHERE staff_account_id=$2 AND active",
        [req.account.id, id]
      );
      if (!result.rowCount) fail("This link is no longer active.", 409);
      res.json({ ok: true });
    })
  );
}
