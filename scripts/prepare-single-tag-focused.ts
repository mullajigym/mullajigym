// NFC-only browser fixtures in the existing isolated local test database.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { hashPassword } from "../server/gym/auth";
import { istDay } from "../shared/gym";
const url = new URL(parse(readFileSync(".env")).DATABASE_URL);
url.pathname = "/gymflow_test";
if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "3308")
  throw Error("Isolated NFC database required");
const db = await mysql.createConnection({ uri: url.toString(), timezone: "Z" });
const suffix = randomBytes(6).toString("hex"),
  password = `FictionalNfc!${randomBytes(8).toString("hex")}`,
  folder = ".local/single-tag-focused";
mkdirSync(folder, { recursive: true });
const target: any = {
  databaseUrl: url.toString(),
  testDatabase: "gymflow_test",
  baseUrl: "http://127.0.0.1:3001",
  suffix,
  password,
  members: [],
};
try {
  const [[identity]]: any = await db.query("SELECT DATABASE() db,@@port port");
  if (identity.db !== "gymflow_test" || identity.port !== 3308)
    throw Error("Wrong NFC target before fixture writes");
  const [config]: any = await db.query(
    "SELECT * FROM gym_attendance_tags WHERE id=1"
  );
  target.originalConfig = config[0] ?? null;
  const [admin]: any = await db.execute(
    "INSERT INTO gym_accounts(name,login,password_hash,role) VALUES (?,?,?,'admin')",
    [
      `FICTIONAL SINGLE TAG ADMIN ${suffix}`,
      `single-tag-admin-${suffix}`,
      await hashPassword(password),
    ]
  );
  target.admin = {
    id: admin.insertId,
    login: `single-tag-admin-${suffix}`,
    password,
  };
  for (const letter of ["A", "B"]) {
    const name = `FICTIONAL SINGLE TAG MEMBER ${letter} ${suffix}`,
      login = `single-tag-${letter.toLowerCase()}-${suffix}`;
    const [member]: any = await db.execute(
      "INSERT INTO gym_members(name,phone,joined_on,first_due_on,active) VALUES (?,?,?,?,1)",
      [name, `000${randomBytes(7).toString("hex")}`, istDay(), istDay()]
    );
    const [account]: any = await db.execute(
      "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES (?,?,?,'member',?)",
      [name, login, await hashPassword(password), member.insertId]
    );
    target.members.push({
      id: member.insertId,
      accountId: account.insertId,
      name,
      login,
      password,
    });
  }
  // No fees, settings, or other module fixtures are written.
  writeFileSync(`${folder}/target.json`, JSON.stringify(target, null, 2));
  console.log(
    "NFC-only fictional fixtures created in asserted gymflow_test: two members and one administrator."
  );
} finally {
  await db.end();
}
