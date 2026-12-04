import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { getTableColumns, getTableName, is, Table } from "drizzle-orm";
import * as schema from "../drizzle/schema.postgres";
import { inspectDatabaseReadiness } from "../server/gym/schema-readiness";
import { database } from "../server/gym/auth";
import { closeDb } from "../server/postgres/db";
import { appRouter } from "../server/routers";
import { istDay, weekStart } from "../shared/gym";

const targetPath = process.env.FRESH_TEST_TARGET_PATH || "";
const target = JSON.parse(readFileSync(targetPath, "utf8"));
const url = new URL(target.databaseUrl);
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5439" ||
  !/^gymflow_fresh_test_[a-f0-9]{12}$/.test(target.name) ||
  url.pathname !== `/${target.name}` ||
  !/^FICTIONAL FRESH SETUP [a-f0-9]{12}$/.test(target.marker)
)
  throw Error("Refused non-isolated fresh PostgreSQL target.");
process.env.DATABASE_URL = target.databaseUrl;
process.env.APP_ORIGIN = "http://127.0.0.1:3006";
process.env.GYMFLOW_ISOLATED_TEST_ENV = "0";
const pool = new Pool({ connectionString: target.databaseUrl, max: 2 });
const orm = drizzle(pool);
const tables = Object.values(schema).filter(value =>
  is(value, Table)
) as Table[];
const phase = process.argv[2];
const resultPath = path.join(target.directory, "results.json");
const checks: string[] = existsSync(resultPath)
  ? JSON.parse(readFileSync(resultPath, "utf8")).checks
  : [];
const pass = (message: string) => {
  checks.push(message);
  console.log(`PASS ${message}`);
};
async function assertTarget() {
  const {
    rows: [identity],
  } = await pool.query(
    "SELECT current_database() db,host(inet_server_addr()) address,inet_server_port() port"
  );
  assert.equal(identity.db, target.name);
  assert.equal(identity.address, "127.0.0.1");
  assert.equal(identity.port, 5439);
}
async function schemaContract() {
  assert.equal(tables.length, 19);
  const { rows: actualTables } = await pool.query(
    "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename"
  );
  assert.deepEqual(
    actualTables.map(r => r.tablename),
    tables.map(getTableName).sort()
  );
  const { rows: actualColumns } = await pool.query(`
    SELECT c.relname AS table_name,a.attname AS column_name,format_type(a.atttypid,a.atttypmod) AS type,
           a.attnotnull AS not_null
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped
    ORDER BY c.relname,a.attnum`);
  const normalize = (type: string) =>
    type
      .replace(/character varying/g, "varchar")
      .replace(/\s/g, "")
      .toLowerCase();
  let columns = 0;
  for (const table of tables) {
    const expected = Object.values(getTableColumns(table));
    const actual = actualColumns.filter(
      c => c.table_name === getTableName(table)
    );
    assert.equal(
      actual.length,
      expected.length,
      `Column count differs for ${getTableName(table)}`
    );
    for (const column of expected) {
      const found = actual.find(c => c.column_name === column.name);
      assert(found, `Missing ${getTableName(table)}.${column.name}`);
      assert.equal(
        normalize(found.type),
        normalize(column.getSQLType()),
        `Column type differs for ${getTableName(table)}.${column.name}`
      );
      assert.equal(
        found.not_null,
        column.notNull,
        `Nullability differs for ${getTableName(table)}.${column.name}`
      );
      columns++;
    }
  }
  return columns;
}
async function fingerprint() {
  const result: Record<string, { count: number; hash: string }> = {};
  for (const table of tables) {
    const name = getTableName(table);
    assert(/^[a-z_]+$/.test(name));
    const { rows } = await pool.query(`SELECT * FROM "${name}" ORDER BY 1`);
    result[name] = {
      count: rows.length,
      hash: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    };
  }
  return result;
}
function caller(token?: string) {
  const cookies: { name: string; value: string }[] = [];
  return {
    cookies,
    api: appRouter.createCaller({
      user: null,
      req: {
        headers: {
          cookie: token ? `gymflow_session=${token}` : "",
          origin: "http://127.0.0.1:3006",
        },
        protocol: "http",
        secure: false,
        ip: "fictional-fresh-compatibility",
        get: () => "127.0.0.1:3006",
      },
      res: {
        cookie: (name: string, value: string) => cookies.push({ name, value }),
        clearCookie() {},
      },
    } as any).gym,
  };
}
function codeOf(error: unknown): string | undefined {
  let current = error as { code?: string; cause?: unknown } | undefined;
  for (
    let n = 0;
    current && n < 6;
    n++, current = current.cause as typeof current
  )
    if (current.code) return current.code;
}
async function expectConstraint(
  statements: [string, unknown[]][],
  code: string
) {
  await assertTarget();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let error: unknown;
    try {
      for (const [sql, parameters] of statements)
        await client.query(sql, parameters);
    } catch (caught) {
      error = caught;
    }
    assert.equal(codeOf(error), code);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}

try {
  await assertTarget();
  const ready = await inspectDatabaseReadiness(orm);
  if (phase === "empty") {
    assert.equal(ready.ready, false);
    assert.equal((ready as any).reason, "schema_unavailable");
    pass(
      "Empty database fails readiness before migrations instead of reporting healthy."
    );
  } else if (phase === "migrated" || phase === "migrated-again") {
    const columns = await schemaContract();
    assert.equal(ready.ready, false);
    assert.equal((ready as any).reason, "setup_required");
    const {
      rows: [migration],
    } = await pool.query(
      "SELECT COUNT(*)::int count FROM drizzle.__drizzle_migrations"
    );
    assert.equal(migration.count, 1);
    const recordCounts = await fingerprint();
    assert(Object.values(recordCounts).every(value => value.count === 0));
    pass(
      phase === "migrated"
        ? `Migration creates all 19 matching PostgreSQL tables and ${columns} columns, with no accounts/members/fees seeded; owner setup remains required.`
        : "Running the same migration again is idempotent: one journal entry and all application tables still empty."
    );
  } else if (phase === "bootstrapped") {
    assert.equal(ready.ready, true);
    const state = await fingerprint();
    assert.equal(state.gym_accounts.count, 2);
    assert.equal(state.gym_members.count, 0);
    assert.equal(state.gym_settings.count, 1);
    const {
      rows: [settings],
    } = await pool.query(
      "SELECT gym_name,joining_fee,monthly_fee FROM gym_settings WHERE id=1"
    );
    assert.equal(settings.gym_name, target.marker);
    assert.equal(settings.joining_fee, null);
    assert.equal(settings.monthly_fee, null);
    writeFileSync(
      path.join(target.directory, "after-bootstrap.json"),
      JSON.stringify(state)
    );
    pass(
      "Empty bootstrap creates separate fictional owner/front-desk accounts, no members, unset fees, and readiness succeeds."
    );
  } else if (phase === "complete") {
    assert.equal(ready.ready, true);
    assert.deepEqual(
      await fingerprint(),
      JSON.parse(
        readFileSync(
          path.join(target.directory, "after-bootstrap.json"),
          "utf8"
        )
      )
    );
    pass(
      "Refused repeated bootstrap preserved every application-table count/hash, staff hashes and unset fees."
    );
    await assertTarget();
    await pool.query(
      "ALTER TABLE gym_accounts RENAME COLUMN password_hash TO qa_hidden_password_hash"
    );
    try {
      const broken = await inspectDatabaseReadiness(orm);
      assert.equal(broken.ready, false);
      assert.equal((broken as any).reason, "schema_unavailable");
      assert.equal(codeOf((broken as any).error), "42703");
    } finally {
      await pool.query(
        "ALTER TABLE gym_accounts RENAME COLUMN qa_hidden_password_hash TO password_hash"
      );
    }
    pass(
      "Missing sign-in column produces not-ready; restoring it recovers without reset or lost data."
    );
    await assertTarget();
    await pool.query(
      "ALTER TABLE gym_nfc_confirmations RENAME TO qa_hidden_nfc_confirmations"
    );
    try {
      const broken = await inspectDatabaseReadiness(orm);
      assert.equal(broken.ready, false);
      assert.equal(codeOf((broken as any).error), "42P01");
    } finally {
      await pool.query(
        "ALTER TABLE qa_hidden_nfc_confirmations RENAME TO gym_nfc_confirmations"
      );
    }
    pass(
      "Missing application table produces not-ready; restoring it recovers."
    );
    assert(/^gymflow_fresh_read_[a-f0-9]{12}$/.test(target.readerRole));
    await assertTarget();
    await pool.query(
      `GRANT CONNECT ON DATABASE ${target.name} TO ${target.readerRole}`
    );
    await pool.query(`GRANT USAGE ON SCHEMA public TO ${target.readerRole}`);
    await pool.query(
      `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${target.readerRole}`
    );
    await pool.query(`REVOKE SELECT ON gym_accounts FROM ${target.readerRole}`);
    const reader = new Pool({
      connectionString: target.readerDatabaseUrl,
      max: 1,
    });
    try {
      const broken = await inspectDatabaseReadiness(drizzle(reader));
      assert.equal(broken.ready, false);
      assert.equal(codeOf((broken as any).error), "42501");
    } finally {
      await reader.end();
    }
    assert.equal((await inspectDatabaseReadiness(orm)).ready, true);
    await schemaContract();
    pass(
      "A database role lacking account-table SELECT permission is not-ready; intended application owner remains healthy."
    );

    const anonymous = caller();
    await anonymous.api.login({
      login: target.adminLogin,
      password: target.adminPassword,
    });
    const owner = caller(
      anonymous.cookies.find(c => c.name === "gymflow_session")!.value
    ).api;
    assert.equal((await owner.settings()).joiningFee, null);
    const today = istDay(),
      joined = new Date(`${today}T12:00:00Z`);
    joined.setUTCDate(joined.getUTCDate() - 14);
    const person = await owner.addMember({
      name: "FICTIONAL Fresh Compatibility Member",
      phone: `0000${Date.now().toString().slice(-10)}`,
      joinedOn: joined.toISOString().slice(0, 10),
      firstDueOn: today,
      login: target.memberLogin,
      password: target.memberPassword,
      isTest: true,
    });
    target.memberId = person.id;
    const memberLogin = caller();
    await memberLogin.api.login({
      login: target.memberLogin,
      password: target.memberPassword,
    });
    const member = caller(
      memberLogin.cookies.find(c => c.name === "gymflow_session")!.value
    ).api;
    await assert.rejects(
      caller().api.login({
        login: "fictional unknown account",
        password: "NotARealAccount!",
      }),
      error => (error as any).code === "UNAUTHORIZED"
    );
    pass(
      "Fresh PostgreSQL adapter supports owner/member sign-in with spaces; unknown login yields normal unauthorized error, not failed SQL."
    );
    const monday = weekStart(today),
      previous = new Date(`${monday}T12:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 7);
    for (const set of [
      {
        performedOn: previous.toISOString().slice(0, 10),
        weightKg: 50,
        reps: 8,
      },
      { performedOn: monday, weightKg: 55, reps: 10 },
    ])
      await member.saveWorkout({
        ...set,
        exercise: "Bench press",
        sets: 3,
        note: "Fictional fixture only",
      });
    await member.saveWeight({ measuredOn: today, kg: 72.25 });
    await member.saveWeight({ measuredOn: today, kg: 72.5 });
    const profile = await member.profile({});
    assert.equal(profile.weights.length, 1);
    assert.equal(profile.weights[0].kg, "72.50");
    const report = await member.progress.report({
      view: "weekly",
      week: monday,
    });
    assert.equal(report.exercises[0].percentChange, 37.5);
    assert.equal(profile.prs[0].weightKg, 55);
    pass(
      "Frontend-shaped backend payloads retain numeric-string kg/date semantics; weekly upsert, PR and +37.5% report work from the same fixtures."
    );
    const id = target.memberId;
    await expectConstraint(
      [
        [
          "INSERT INTO gym_visits(member_id,check_in,open_member_id) VALUES ($1,now(),$1)",
          [id],
        ],
        [
          "INSERT INTO gym_visits(member_id,check_in,open_member_id) VALUES ($1,now(),$1)",
          [id],
        ],
      ],
      "23505"
    );
    await expectConstraint(
      [
        [
          "INSERT INTO gym_visits(member_id,check_in,check_out,open_member_id) VALUES ($1,'2026-01-01T20:00:00+05:30','2026-01-01T19:00:00+05:30',NULL)",
          [id],
        ],
      ],
      "23514"
    );
    await expectConstraint(
      [
        [
          "INSERT INTO gym_weights(member_id,week_start,measured_on,kg) VALUES ($1,$2,$3,75.00)",
          [id, weekStart(today), today],
        ],
      ],
      "23505"
    );
    await expectConstraint(
      [
        [
          "INSERT INTO gym_workouts(member_id,performed_on,exercise,sets,reps,weight_kg) VALUES (2147483647,$1,'Fictional constraint',1,1,1)",
          [today],
        ],
      ],
      "23503"
    );
    await expectConstraint(
      [
        [
          "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES ('FICTIONAL Invalid Role','fictional-invalid-role','not-a-login','admin',$1)",
          [id],
        ],
      ],
      "23514"
    );
    pass(
      "Native constraints reject second open visit, reversed checkout, duplicate weekly weight, invalid FK and staff/member role mismatch; attempts rolled back."
    );
    assert.equal(
      (await pool.query("SELECT COUNT(*)::int count FROM gym_visits")).rows[0]
        .count,
      0
    );
    assert.equal((await owner.settings()).joiningFee, null);
    assert.equal((await owner.settings()).monthlyFee, null);
    assert.equal(
      (await inspectDatabaseReadiness(await database())).ready,
      true
    );
    writeFileSync(targetPath, JSON.stringify(target, null, 2));
    writeFileSync(
      ".local/fresh-compatibility/target.json",
      JSON.stringify(target, null, 2)
    );
  } else throw Error("Unknown fresh compatibility phase.");
  writeFileSync(
    resultPath,
    JSON.stringify(
      {
        database: target.name,
        loopbackPort: 5439,
        checks,
        liveOrCloudAccessed: false,
      },
      null,
      2
    )
  );
  writeFileSync(
    ".local/fresh-compatibility/results.json",
    JSON.stringify(
      {
        database: target.name,
        loopbackPort: 5439,
        checks,
        liveOrCloudAccessed: false,
      },
      null,
      2
    )
  );
} finally {
  await pool.end();
  await closeDb();
}
