import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
const target = JSON.parse(
    readFileSync(".local/single-tag-focused/target.json", "utf8")
  ),
  url = new URL(target.databaseUrl);
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  url.port !== "3308" ||
  url.pathname !== "/gymflow_test" ||
  target.baseUrl !== "http://127.0.0.1:3001"
)
  throw Error("NFC test target mismatch");
const db = await mysql.createConnection(target.databaseUrl);
try {
  const [[row]] = await db.query("SELECT DATABASE() db,@@port port");
  if (row.db !== "gymflow_test" || row.port !== 3308)
    throw Error("Wrong NFC database before server start");
} finally {
  await db.end();
}
process.env.DATABASE_URL = target.databaseUrl;
process.env.HOST = "127.0.0.1";
process.env.PORT = "3001";
process.env.NODE_ENV = "development";
process.env.GYMFLOW_LOCAL_PREVIEW = "0";
console.log(
  "Asserted NFC-only loopback test server, gymflow_test on port 3308."
);
await import("../server/_core/index.ts");
