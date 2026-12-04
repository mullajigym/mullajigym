import "dotenv/config";
import { Pool } from "pg";
import { hashPassword } from "../server/gym/auth";
const url = new URL(
  process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL || ""
);
const name = decodeURIComponent(url.pathname.slice(1));
if (
  !["postgres:", "postgresql:"].includes(url.protocol) ||
  !process.argv.includes(`--confirm-empty-target=${name}`)
)
  throw new Error("Explicit PostgreSQL empty target confirmation required.");
if (
  !["localhost", "127.0.0.1"].includes(url.hostname) &&
  !["require", "verify-full", "verify-ca"].includes(
    url.searchParams.get("sslmode") || ""
  )
)
  throw new Error("Remote PostgreSQL setup requires TLS.");
const login = process.env.ADMIN_LOGIN?.trim().toLowerCase(),
  password = process.env.ADMIN_PASSWORD;
if (!login || !password || password.length < 12)
  throw new Error(
    "Set ADMIN_LOGIN and a unique ADMIN_PASSWORD (12+ characters) privately. No default password exists."
  );
const deskLogin = process.env.FRONTDESK_LOGIN?.trim().toLowerCase(),
  deskPassword = process.env.FRONTDESK_PASSWORD;
if (deskLogin && (!deskPassword || deskPassword.length < 12))
  throw new Error("Set a unique FRONTDESK_PASSWORD of 12+ characters.");
const pool = new Pool({ connectionString: url.toString(), max: 1 }),
  client = await pool.connect();
try {
  const {
    rows: [actual],
  } = await client.query("SELECT current_database() AS name");
  if (actual.name !== name) throw new Error("Target mismatch.");
  await client.query("BEGIN");
  await client.query(
    "LOCK TABLE gym_accounts, gym_members, gym_settings IN EXCLUSIVE MODE"
  );
  const {
    rows: [counts],
  } = await client.query(
    "SELECT (SELECT COUNT(*) FROM gym_accounts)::int accounts,(SELECT COUNT(*) FROM gym_members)::int members,(SELECT COUNT(*) FROM gym_settings)::int settings"
  );
  if (counts.accounts || counts.members || counts.settings)
    throw new Error(
      "Target is not empty. Existing accounts/settings were kept. Use a reviewed data-transfer plan for existing gym records."
    );
  await client.query(
    "INSERT INTO gym_settings (id,gym_name,joining_fee,monthly_fee) VALUES (1,$1,NULL,NULL)",
    [process.env.GYM_NAME || "Mulla ji gym"]
  );
  await client.query(
    "INSERT INTO gym_accounts (name,login,password_hash,role) VALUES ($1,$2,$3,'admin')",
    [
      process.env.ADMIN_NAME || "Gym Administrator",
      login,
      await hashPassword(password),
    ]
  );
  if (deskLogin)
    await client.query(
      "INSERT INTO gym_accounts (name,login,password_hash,role) VALUES ('Front Desk',$1,$2,'frontdesk')",
      [deskLogin, await hashPassword(deskPassword!)]
    );
  await client.query("COMMIT");
  console.log(
    "Empty gym initialized with owner-supplied staff credentials, unset fees and no members. Remove bootstrap passwords from your environment now."
  );
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
