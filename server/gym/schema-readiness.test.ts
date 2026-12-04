import { describe, expect, it, vi } from "vitest";
import { getTableName } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import {
  describeRequiredSchema,
  inspectDatabaseReadiness,
} from "./schema-readiness";

function database({ settings = true, administrator = true } = {}) {
  const queries: { table: string; selection: unknown; limit: number }[] = [];
  const db = {
    execute: vi.fn(async (_query: unknown) => []),
    select: vi.fn((selection: unknown) => ({
      from: (table: Parameters<typeof getTableName>[0]) => ({
        where: (_condition: unknown) => ({
          limit: async (limit: number) => {
            const name = getTableName(table);
            queries.push({ table: name, selection, limit });
            return (name === "gym_settings" ? settings : administrator)
              ? [{ id: 1 }]
              : [];
          },
        }),
      }),
    })),
  };
  return { db, queries };
}

describe("Database readiness", () => {
  it("does not report ready without a configured database", async () => {
    expect(await inspectDatabaseReadiness(null)).toEqual({
      ready: false,
      reason: "database_unconfigured",
    });
  });

  it.each([
    ["missing table", "42P01"],
    ["missing column", "42703"],
    ["missing SELECT privilege", "42501"],
    ["connection failure", "ECONNREFUSED"],
  ])("rejects %s instead of accepting SELECT 1", async (_label, code) => {
    const { db } = database();
    const error = Object.assign(new Error("Fictional database failure"), {
      code,
    });
    db.execute.mockRejectedValueOnce(error);
    expect(await inspectDatabaseReadiness(db)).toEqual({
      ready: false,
      reason: "schema_unavailable",
      error,
    });
    expect(db.select).not.toHaveBeenCalled();
  });

  it.each([
    { settings: false, administrator: false },
    { settings: false, administrator: true },
    { settings: true, administrator: false },
  ])("requires initial settings and an administrator: %j", async setup => {
    const { db } = database(setup);
    expect(await inspectDatabaseReadiness(db)).toEqual({
      ready: false,
      reason: "setup_required",
    });
  });

  it("checks the full schema with one zero-row query and only reads bootstrap IDs", async () => {
    const { db, queries } = database();
    expect(await inspectDatabaseReadiness(db)).toEqual({ ready: true });
    expect(db.execute).toHaveBeenCalledTimes(1);
    const query = db.execute.mock.calls[0][0];
    const compiled = new MySqlDialect().sqlToQuery(query as any);
    expect(compiled.sql).toMatch(/^\s*SELECT\b/);
    expect(compiled.sql).toMatch(/WHERE 1=0\s*$/);
    expect(compiled.params).toEqual([]);
    const required = describeRequiredSchema();
    expect(required).toHaveLength(19);
    for (const table of required) {
      for (const column of table.columns)
        expect(compiled.sql).toContain(`\`${table.name}\`.\`${column}\``);
    }
    expect(
      queries.map(query => ({ table: query.table, limit: query.limit }))
    ).toEqual([
      { table: "gym_settings", limit: 1 },
      { table: "gym_accounts", limit: 1 },
    ]);
    expect(
      queries.every(
        query => Object.keys(query.selection as object).join() === "id"
      )
    ).toBe(true);
  });

  it("does not treat failures in bootstrap reads as a healthy empty gym", async () => {
    const { db } = database();
    const error = Object.assign(new Error("Fictional permission change"), {
      code: "42501",
    });
    db.select.mockImplementationOnce(() => {
      throw error;
    });
    expect(await inspectDatabaseReadiness(db)).toEqual({
      ready: false,
      reason: "schema_unavailable",
      error,
    });
  });
});
