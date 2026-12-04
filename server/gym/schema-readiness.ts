import { eq, getTableColumns, getTableName, isTable, sql } from "drizzle-orm";
import * as schema from "../../drizzle/schema";

const requiredTables = Object.values(schema)
  .filter(isTable)
  .sort((left, right) => getTableName(left).localeCompare(getTableName(right)));

export type DatabaseReadiness =
  | { ready: true }
  | {
      ready: false;
      reason: "database_unconfigured" | "schema_unavailable" | "setup_required";
      // Internal diagnostics only. Never serialize this to the public response.
      error?: unknown;
    };

/** Metadata for setup tools; the hosting build aliases the PostgreSQL schema. */
export function describeRequiredSchema(): {
  name: string;
  columns: string[];
}[] {
  return requiredTables.map(table => ({
    name: getTableName(table),
    columns: Object.values(getTableColumns(table)).map(column => column.name),
  }));
}

/** Read-only readiness check. No rows containing member data are selected. */
export async function inspectDatabaseReadiness(
  db: any | null
): Promise<DatabaseReadiness> {
  if (!db) return { ready: false, reason: "database_unconfigured" };

  try {
    const columns = requiredTables.flatMap(table =>
      Object.values(getTableColumns(table))
    );
    // One statement validates table names, every required column, and SELECT
    // privileges. The constant-false predicate means no records are returned.
    // The adapter supplies dialect quoting for both MySQL and PostgreSQL.
    await db.execute(sql`
      SELECT ${sql.join(columns, sql`, `)}
      FROM ${sql.join(requiredTables, sql`, `)}
      WHERE 1=0
    `);

    const [settings, administrators] = await Promise.all([
      db
        .select({ id: schema.gymSettings.id })
        .from(schema.gymSettings)
        .where(eq(schema.gymSettings.id, 1))
        .limit(1),
      db
        .select({ id: schema.gymAccounts.id })
        .from(schema.gymAccounts)
        .where(eq(schema.gymAccounts.role, "admin"))
        .limit(1),
    ]);
    if (!settings.length || !administrators.length)
      return { ready: false, reason: "setup_required" };

    return { ready: true };
  } catch (error) {
    return { ready: false, reason: "schema_unavailable", error };
  }
}
