import "dotenv/config";
import mysql from "mysql2/promise";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";

// Destructive preview reset: run only after the owner explicitly requests a
// clean test start. Keep administrator credentials and gym identity/settings.
if (!process.argv.includes("--clear-all-preview-data")) {
  throw new Error(
    "Explicit --clear-all-preview-data is required. Stop the web server first."
  );
}
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
const url = new URL(process.env.DATABASE_URL);
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  url.pathname !== "/gymflow"
) {
  throw new Error(
    "This reset is restricted to the local gymflow preview database."
  );
}
const tables = [
  "gym_visit_corrections",
  "gym_allocations",
  "gym_payments",
  "gym_charges",
  "gym_workouts",
  "gym_weights",
  "gym_visits",
  "gym_sessions",
  "gym_accounts",
  "gym_members",
  "gym_settings",
  "users",
] as const;
const clearedTables = [
  "gym_visit_corrections",
  "gym_allocations",
  "gym_payments",
  "gym_charges",
  "gym_workouts",
  "gym_weights",
  "gym_visits",
  "gym_sessions",
] as const;
const connection = await mysql.createConnection({
  uri: process.env.DATABASE_URL,
  dateStrings: true,
  timezone: "Z",
});
let backupPath = "";
try {
  await connection.beginTransaction();
  const data: Record<string, any[]> = {};
  for (const table of tables) {
    const [rows] = await connection.query(
      `SELECT * FROM ${mysql.escapeId(table)}`
    );
    data[table] = rows as any[];
  }
  const administrators = data.gym_accounts.filter(
    account => account.role === "admin"
  );
  if (!administrators.length)
    throw new Error("No administrator account found; reset aborted.");
  const originalSettings = data.gym_settings.find(setting => setting.id === 1);
  if (!originalSettings)
    throw new Error("Gym settings missing; reset aborted.");
  const backupDirectory = resolve(".local/backups");
  mkdirSync(backupDirectory, { recursive: true });
  backupPath = resolve(
    backupDirectory,
    `before-fresh-start-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}.json`
  );
  writeFileSync(
    backupPath,
    JSON.stringify(
      {
        format: "gymflow-preview-snapshot-v1",
        createdAt: new Date().toISOString(),
        database: "gymflow",
        data,
      },
      null,
      2
    ),
    { encoding: "utf8", flag: "wx" }
  );

  for (const table of clearedTables)
    await connection.query(`DELETE FROM ${mysql.escapeId(table)}`);
  await connection.execute("DELETE FROM gym_accounts WHERE role <> 'admin'");
  await connection.query("DELETE FROM gym_members");
  await connection.query(
    "UPDATE gym_settings SET joining_fee = NULL, monthly_fee = NULL WHERE id = 1"
  );

  const counts: Record<string, number> = {};
  for (const table of tables) {
    const [rows]: any = await connection.query(
      `SELECT COUNT(*) AS count FROM ${mysql.escapeId(table)}`
    );
    counts[table] = rows[0].count;
  }
  for (const table of [...clearedTables, "gym_members"] as const) {
    if (counts[table] !== 0)
      throw new Error(`Reset verification failed for ${table}.`);
  }
  const [keptAccounts]: any = await connection.query(
    "SELECT * FROM gym_accounts ORDER BY id"
  );
  if (
    JSON.stringify(keptAccounts) !==
    JSON.stringify(administrators.sort((a, b) => a.id - b.id))
  )
    throw new Error("Administrator accounts changed; rolling back.");
  const [settings]: any = await connection.query(
    "SELECT * FROM gym_settings WHERE id = 1"
  );
  if (
    settings[0].gym_name !== originalSettings.gym_name ||
    settings[0].open_days !== originalSettings.open_days ||
    settings[0].joining_fee !== null ||
    settings[0].monthly_fee !== null
  )
    throw new Error("Settings verification failed.");
  await connection.commit();

  // DDL commits independently, so reset counters only after the verified delete
  // transaction has committed. All IDs are empty except kept administrators.
  for (const table of [
    ...clearedTables.filter(table => table !== "gym_sessions"),
    "gym_members",
  ]) {
    await connection.query(
      `ALTER TABLE ${mysql.escapeId(table)} AUTO_INCREMENT = 1`
    );
  }
  await connection.query(
    `ALTER TABLE gym_accounts AUTO_INCREMENT = ${Math.max(...administrators.map(account => account.id)) + 1}`
  );
  console.log(
    JSON.stringify(
      {
        reset: "complete",
        database: "gymflow",
        counts,
        gymName: settings[0].gym_name,
        feesUnset: true,
        administratorLogins: administrators.map(account => account.login),
        administratorCredentialsPreserved: true,
        backupPath,
      },
      null,
      2
    )
  );
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  await connection.end();
}
