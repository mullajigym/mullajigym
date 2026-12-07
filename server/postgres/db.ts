import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq, getTableName } from "drizzle-orm";
import * as S from "../../drizzle/schema.postgres";
import { ENV } from "../_core/env";

// The hosting bundle aliases both schema.ts and db.ts together. Existing gym
// workflows keep their MySQL fluent surface; only these two insert extensions
// need translation. Queries, transactions and row locks are native PostgreSQL.
const conflictColumns: Record<string, string[]> = {
  users: ["openId"],
  gym_charges: ["memberId", "chargeKey"],
  gym_weights: ["memberId", "weekStart"],
  gym_test_records: ["entityType", "entityId"],
  gym_attendance_tags: ["id"],
};
function compatible(db: any): any {
  return new Proxy(db, {
    get(target, key) {
      if (key === "transaction")
        return (run: (tx: any) => unknown, config?: unknown) =>
          target.transaction((tx: any) => run(compatible(tx)), config);
      if (key === "insert")
        return (table: any) => {
          const decorate = (query: any): any =>
            new Proxy(query, {
              get(builder, method) {
                if (method === "$returningId")
                  return () => builder.returning({ id: table.id });
                if (method === "onDuplicateKeyUpdate")
                  return ({ set }: { set: Record<string, unknown> }) => {
                    const columns = conflictColumns[getTableName(table)];
                    if (!columns)
                      throw new Error(
                        "No PostgreSQL conflict target for this table."
                      );
                    // Existing dues must retain their original amounts. The legacy id=id
                    // update is a do-nothing conflict, never a rebill.
                    const next =
                      Object.keys(set).length === 1 && "id" in set
                        ? builder.onConflictDoNothing({
                            target: columns.map(c => table[c]),
                          })
                        : builder.onConflictDoUpdate({
                            target: columns.map(c => table[c]),
                            set,
                          });
                    return decorate(next);
                  };
                const value = Reflect.get(builder, method, builder);
                return typeof value === "function"
                  ? value.bind(builder)
                  : value;
              },
            });
          const insert = target.insert(table);
          return new Proxy(insert, {
            get(builder, method) {
              if (method === "values")
                return (values: unknown) => decorate(builder.values(values));
              const value = Reflect.get(builder, method, builder);
              return typeof value === "function" ? value.bind(builder) : value;
            },
          });
        };
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
let db: any;
let pool: Pool | undefined;
export async function getDb(): Promise<NonNullable<
  Awaited<ReturnType<typeof import("../db").getDb>>
> | null> {
  if (!db && process.env.DATABASE_URL) {
    const url = new URL(process.env.DATABASE_URL);
    if (!["postgres:", "postgresql:"].includes(url.protocol))
      throw new Error(
        "The hosting build requires a PostgreSQL DATABASE_URL. Use the MySQL build for the existing local database."
      );
    const local = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(
      url.hostname
    );
    if (
      !local &&
      !["require", "verify-ca", "verify-full"].includes(
        url.searchParams.get("sslmode") || ""
      )
    )
      throw new Error(
        "Remote PostgreSQL connections require TLS (sslmode=require or verify-full)."
      );
    pool = new Pool({
      connectionString: url.toString(),
      max: 10,
      idleTimeoutMillis: 240_000,
      connectionTimeoutMillis: 15_000,
    });
    pool.on("error", () =>
      console.error("[Database] Idle PostgreSQL connection failed.")
    );
    db = compatible(drizzle(pool));
    // Temporary incident baseline: a read-only aggregate checksum lets the owner
    // compare this runtime with the intended Neon branch without exporting rows,
    // connection URLs, usernames or password hashes. Failure never blocks sign-in.
    void pool
      .query(
        `SELECT count(*)::integer AS account_count,
      md5(COALESCE(string_agg(to_jsonb(a)::text, '' ORDER BY to_jsonb(a)::text), '')) AS fingerprint
      FROM gym_accounts a`
      )
      .then(({ rows }) => {
        const snapshot = rows[0];
        if (
          Number.isSafeInteger(snapshot?.account_count) &&
          /^[a-f0-9]{32}$/.test(snapshot?.fingerprint)
        )
          console.info(
            "[GymAuth]",
            JSON.stringify({
              event: "database_account_snapshot",
              accountCount: snapshot.account_count,
              fingerprint: snapshot.fingerprint,
            })
          );
      })
      .catch(() =>
        console.info(
          "[GymAuth]",
          JSON.stringify({ event: "database_snapshot_unavailable" })
        )
      );
  }
  return db || null;
}
export async function closeDb() {
  await pool?.end();
  db = undefined;
  pool = undefined;
}
export async function getPool() {
  await getDb();
  if (!pool) throw new Error("The PostgreSQL connection is unavailable.");
  return pool;
}
export async function upsertUser(user: S.InsertUser) {
  if (!user.openId) throw new Error("User openId is required.");
  await getDb();
  if (!db) throw new Error("Database is not configured.");
  const values: S.InsertUser = {
    ...user,
    lastSignedIn: user.lastSignedIn ?? new Date(),
  };
  if (!values.role && user.openId === ENV.ownerOpenId) values.role = "admin";
  const { openId: _openId, ...set } = values;
  await db.insert(S.users).values(values).onDuplicateKeyUpdate({ set });
}
export async function getUserByOpenId(openId: string) {
  await getDb();
  if (!db) return undefined;
  const rows = await db
    .select()
    .from(S.users)
    .where(eq(S.users.openId, openId))
    .limit(1);
  return rows[0];
}
