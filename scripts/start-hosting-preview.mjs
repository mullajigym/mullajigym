import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { Pool } from "pg";
const target = JSON.parse(
  await readFile(".local/hosting-qa/target.json", "utf8")
);
const url = new URL(target.databaseUrl);
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5439" ||
  url.pathname !== "/gymflow_hosting_test"
)
  throw Error("Refused non-isolated hosting preview target.");
const pool = new Pool({ connectionString: target.databaseUrl, max: 1 });
try {
  const {
    rows: [identity],
  } = await pool.query(
    "SELECT current_database() db,inet_server_port() port,(SELECT gym_name FROM gym_settings WHERE id=1) marker"
  );
  if (
    identity.db !== "gymflow_hosting_test" ||
    identity.port !== 5439 ||
    identity.marker !== "FICTIONAL HOSTING QA ONLY"
  )
    throw Error("Hosting preview identity mismatch.");
} finally {
  await pool.end();
}
console.log(
  "Verified isolated PostgreSQL hosting preview; live MySQL untouched."
);
const child = spawn(process.execPath, ["dist/postgres/index.js"], {
  stdio: "inherit",
  env: {
    ...process.env,
    DATABASE_URL: target.databaseUrl,
    PORT: "3004",
    HOST: "127.0.0.1",
    NODE_ENV: "production",
    TZ: "UTC",
    API_ONLY: "0",
    TRUST_PROXY: "0",
    APP_ORIGIN: "http://127.0.0.1:3004",
    GYMFLOW_LOCAL_PREVIEW: "0",
    GYMFLOW_ISOLATED_TEST_ENV: "0",
  },
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => child.kill(signal));
child.on("exit", code => process.exit(code || 0));
