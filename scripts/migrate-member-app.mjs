import { Pool } from "pg";
import { readFile } from "node:fs/promises";
const raw = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!raw)
  throw new Error(
    "Supply the private PostgreSQL migration URL outside source control."
  );
const url = new URL(raw),
  name = decodeURIComponent(url.pathname.slice(1));
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !process.argv.includes("--confirm-target=" + name)
)
  throw new Error(
    "Confirm the exact PostgreSQL database using --confirm-target=DATABASE_NAME."
  );
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) &&
  !["require", "verify-ca", "verify-full"].includes(
    url.searchParams.get("sslmode") || ""
  )
)
  throw new Error("A remote migration requires TLS.");
const pool = new Pool({ connectionString: raw, max: 1 });
try {
  const actual = (await pool.query("SELECT current_database() name")).rows[0]
    .name;
  if (actual !== name)
    throw new Error("Connected database does not match the confirmed target.");
  const sql = await readFile(
    new URL("../migrations/member-app/0001_member_app.sql", import.meta.url),
    "utf8"
  );
  if (
    sql
      .split(";")
      .map(s => s.trim())
      .filter(Boolean)
      .some(s => !/^\s*(BEGIN|COMMIT|CREATE)\b/i.test(s))
  )
    throw new Error(
      "This runner accepts only the additive initial member-app migration."
    );
  await pool.query(sql);
  console.log(
    "Member-app extension tables verified; existing gym records were not imported, reset or repriced."
  );
} catch (error) {
  console.error(
    "Member-app migration did not complete.",
    typeof error.code === "string"
      ? error.code
      : "Check the confirmed target and connection."
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
