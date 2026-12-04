import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
const t = JSON.parse(
    readFileSync(".local/my-progress-focused/target.json", "utf8")
  ),
  u = new URL(t.databaseUrl);
if (
  !["127.0.0.1", "localhost"].includes(u.hostname) ||
  u.port !== "3308" ||
  u.pathname !== "/gymflow_test" ||
  t.baseUrl !== "http://127.0.0.1:3001"
)
  throw Error("Wrong private progress test target");
const db = await mysql.createConnection(t.databaseUrl);
try {
  const [[r]] = await db.query("SELECT DATABASE() db,@@port port");
  if (r.db !== "gymflow_test" || r.port !== 3308)
    throw Error("Wrong database before test server startup");
} finally {
  await db.end();
}
process.env.DATABASE_URL = t.databaseUrl;
process.env.HOST = "127.0.0.1";
process.env.PORT = "3001";
process.env.NODE_ENV = "development";
process.env.GYMFLOW_LOCAL_PREVIEW = "0";
console.log(
  "Asserted private-progress-only test server: loopback 3001, gymflow_test."
);
await import("../server/_core/index.ts");
