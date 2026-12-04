// Read-only local preservation check. Writes hashes, never records or credentials.
const fs = require("node:fs"),
  crypto = require("node:crypto"),
  mysql = require("mysql2/promise"),
  { parse } = require("dotenv");
(async () => {
  const url = new URL(parse(fs.readFileSync(".env")).DATABASE_URL);
  if (
    url.hostname !== "127.0.0.1" ||
    url.port !== "3308" ||
    url.pathname !== "/gymflow"
  )
    throw Error("Unexpected read-only preservation target.");
  const conn = await mysql.createConnection({
    uri: url.toString(),
    timezone: "Z",
    dateStrings: true,
  });
  try {
    const [[id]] = await conn.query("SELECT DATABASE() db,@@port port");
    if (id.db !== "gymflow" || id.port !== 3308)
      throw Error("Target mismatch.");
    const [tables] = await conn.query("SHOW TABLES");
    const result = {};
    for (const row of tables) {
      const name = Object.values(row)[0];
      if (name === "__drizzle_migrations") continue;
      const [rows] = await conn.query(
        "SELECT * FROM " + mysql.escapeId(name) + " ORDER BY 1"
      );
      result[name] = {
        count: rows.length,
        hash: crypto
          .createHash("sha256")
          .update(JSON.stringify(rows))
          .digest("hex"),
      };
    }
    const file = ".local/hosting-qa/live-before.json";
    if (process.argv.includes("--compare")) {
      const before = JSON.parse(fs.readFileSync(file));
      if (JSON.stringify(before) !== JSON.stringify(result))
        throw Error("Live fingerprint changed.");
      console.log(
        "All " +
          Object.keys(result).length +
          " live business-table fingerprints unchanged."
      );
    } else {
      fs.writeFileSync(file, JSON.stringify(result, null, 2));
      console.log(
        "Read-only preservation fingerprint saved; live members=" +
          result.gym_members.count +
          ", receipts=" +
          result.gym_payments.count +
          "."
      );
    }
  } finally {
    await conn.end();
  }
})().catch(e => {
  console.error(e.message);
  process.exit(1);
});
