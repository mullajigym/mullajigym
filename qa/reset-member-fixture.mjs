import { Pool } from "pg";
import { readFile } from "node:fs/promises";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw new Error("Refusing a non-QA database.");
const pool = new Pool({ connectionString: url.toString() });
try {
  const present = await pool.query(
    "SELECT to_regclass('public.gym_accounts') present"
  );
  if (
    present.rows[0].present &&
    (
      await pool.query(
        "SELECT 1 FROM gym_accounts WHERE name NOT LIKE 'Fictional %' LIMIT 1"
      )
    ).rowCount
  )
    throw new Error("This database contains non-fictional accounts.");
  await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await pool.query(
    await readFile(
      new URL("../drizzle/postgres/0000_familiar_dracula.sql", import.meta.url),
      "utf8"
    )
  );
  await pool.query(
    await readFile(
      new URL("../migrations/member-app/0001_member_app.sql", import.meta.url),
      "utf8"
    )
  );
  console.log("Reset only the guarded loopback fictional QA fixture.");
} finally {
  await pool.end();
}
