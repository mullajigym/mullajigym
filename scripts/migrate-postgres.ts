import "dotenv/config";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
const url = new URL(
  process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || ""
);
const name = decodeURIComponent(url.pathname.slice(1));
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !name ||
  !process.argv.includes(`--confirm-target=${name}`)
)
  throw new Error(
    "Pass a PostgreSQL URL and --confirm-target=EXACT_DATABASE_NAME. No changes made."
  );
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) &&
  !["require", "verify-full", "verify-ca"].includes(
    url.searchParams.get("sslmode") || ""
  )
)
  throw new Error("Remote PostgreSQL migrations require TLS.");
const pool = new Pool({ connectionString: url.toString(), max: 1 });
try {
  const {
    rows: [actual],
  } = await pool.query("SELECT current_database() AS name");
  if (actual.name !== name)
    throw new Error("Database target mismatch. No changes made.");
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle/postgres" });
  console.log(
    `PostgreSQL schema migrated for ${name}; no seed, reset or fee changes.`
  );
} finally {
  await pool.end();
}
