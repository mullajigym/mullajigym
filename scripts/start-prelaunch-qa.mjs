import { readFileSync, existsSync } from "node:fs";
import mysql from "mysql2/promise";
const target = JSON.parse(
  readFileSync(".local/prelaunch-qa/target.json", "utf8")
);
const url = new URL(target.databaseUrl);
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "3308" ||
  url.pathname !== `/${target.testDatabase}` ||
  !/^gymflow_qa_20261203_[a-f0-9]{8}$/.test(target.testDatabase) ||
  target.baseUrl !== "http://127.0.0.1:3002"
)
  throw Error("Unsafe pre-launch target");
const db = await mysql.createConnection({
  uri: target.databaseUrl,
  timezone: "Z",
});
try {
  const removed = target.deletedMemberIds ?? [];
  if (
    !Array.isArray(removed) ||
    new Set(removed).size !== removed.length ||
    removed.some(
      id => !target.members.some(m => m.id === id && m.number === 14)
    )
  )
    throw Error("Unexpected deleted-member manifest");
  const [[identity]] = await db.query(
    "SELECT DATABASE() db,(SELECT gym_name FROM gym_settings WHERE id=1) marker,(SELECT COUNT(*) FROM gym_members) members,(SELECT COUNT(*) FROM gym_accounts) accounts"
  );
  const [rows] = await db.query("SELECT id FROM gym_members ORDER BY id");
  const expected = target.members
    .filter(m => !removed.includes(m.id))
    .map(m => m.id)
    .sort((a, b) => a - b);
  if (
    identity.db !== target.testDatabase ||
    identity.marker !== target.marker ||
    identity.members !== 15 - removed.length ||
    identity.accounts !== 17 - removed.length ||
    JSON.stringify(rows.map(r => r.id)) !== JSON.stringify(expected)
  )
    throw Error(
      "Database, marker or exact cohort mismatch before server start"
    );
} finally {
  await db.end();
}
const build = new URL("../.local/prelaunch-build/index.js", import.meta.url);
if (!existsSync(build)) throw Error("QA build missing");
process.env.DATABASE_URL = target.databaseUrl;
process.env.HOST = "127.0.0.1";
process.env.PORT = "3002";
process.env.NODE_ENV = "production";
process.env.GYMFLOW_LOCAL_PREVIEW = "0";
console.log(
  `Asserted isolated 15-member cohort ${target.testDatabase} (${15 - (target.deletedMemberIds?.length ?? 0)} remain after approved test deletion); starting loopback QA server only.`
);
await import(build.href);
