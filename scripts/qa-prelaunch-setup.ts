// Isolated pre-launch cohort. No live imports, seeds, migrations or writes.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import { istDay, monthDue } from "../shared/gym";

const directory = ".local/prelaunch-qa";
mkdirSync(directory, { recursive: true });
if (existsSync(`${directory}/target.json`))
  throw Error(
    "QA target already exists. Resume it; never silently recreate/reset."
  );
const liveUrl = parse(readFileSync(".env")).DATABASE_URL;
const main = await mysql.createConnection({
  uri: liveUrl,
  timezone: "Z",
  dateStrings: true,
});
const liveSnapshot: Record<string, unknown> = {};
try {
  const [[identity]]: any = await main.query(
    "SELECT DATABASE() AS db, @@port AS port"
  );
  if (identity.db !== "gymflow" || identity.port !== 3308)
    throw Error("Unexpected live read-only fingerprint target");
  const [tables]: any = await main.query("SHOW TABLES");
  for (const row of tables) {
    const table = String(Object.values(row)[0]);
    if (table === "__drizzle_migrations") continue;
    const [records]: any = await main.query(
      `SELECT * FROM ${mysql.escapeId(table)} ORDER BY 1`
    );
    liveSnapshot[table] = {
      count: records.length,
      hash: createHash("sha256").update(JSON.stringify(records)).digest("hex"),
    };
  }
  writeFileSync(
    `${directory}/live-before.json`,
    JSON.stringify(liveSnapshot, null, 2)
  );
} finally {
  await main.end();
}

const runId = `20261203_${randomBytes(4).toString("hex")}`;
const testDatabase = `gymflow_qa_${runId}`,
  qaUser = `qa_${randomBytes(6).toString("hex")}`,
  qaPassword = randomBytes(24).toString("hex");
if (!/^gymflow_qa_20261203_[a-f0-9]{8}$/.test(testDatabase))
  throw Error("Unsafe QA database name");
const rootConfig = JSON.parse(
  readFileSync(".local/root-credentials.json", "utf8")
);
const root = await mysql.createConnection({
  host: "127.0.0.1",
  port: rootConfig.port,
  user: rootConfig.user,
  password: rootConfig.password,
});
try {
  const [[identity]]: any = await root.query("SELECT @@port AS port");
  if (identity.port !== 3308) throw Error("Wrong local MySQL instance");
  const [existing]: any = await root.execute(
    "SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME=?",
    [testDatabase]
  );
  if (existing.length)
    throw Error("Refusing to reuse a possibly populated database");
  await root.query(
    `CREATE DATABASE ${mysql.escapeId(testDatabase)} CHARACTER SET utf8mb4`
  );
  await root.query(
    `CREATE USER ${mysql.escape(qaUser)}@'127.0.0.1' IDENTIFIED BY ${mysql.escape(qaPassword)}`
  );
  await root.query(
    `GRANT ALL PRIVILEGES ON ${mysql.escapeId(testDatabase)}.* TO ${mysql.escape(qaUser)}@'127.0.0.1'`
  );
} finally {
  await root.end();
}
const qaUrl = new URL("mysql://127.0.0.1:3308/");
qaUrl.username = qaUser;
qaUrl.password = qaPassword;
qaUrl.pathname = `/${testDatabase}`;
process.env.DATABASE_URL = qaUrl.toString();
const connection = await mysql.createConnection({
  uri: qaUrl.toString(),
  timezone: "Z",
});
const marker = `FICTIONAL QA ONLY ${runId}`;
const password = `Fictional!${randomBytes(9).toString("hex")}`;
let admin: any, desk: any;
try {
  const [[identity]]: any = await connection.query(
    "SELECT DATABASE() AS db,@@port AS port"
  );
  if (identity.db !== testDatabase || identity.port !== 3308)
    throw Error("QA identity mismatch before schema setup");
  const [grants]: any = await connection.query("SHOW GRANTS");
  if (
    grants.some((r: any) =>
      Object.values(r).some((v: any) =>
        /ON `gymflow`\.|ON `gymflow_test`\.|ON \*\.\*.*ALL PRIVILEGES/.test(
          String(v)
        )
      )
    )
  )
    throw Error("QA user has unexpected cross-database privileges");
  await migrate(drizzle(connection), { migrationsFolder: "./drizzle" });
  const { hashPassword } = await import("../server/gym/auth");
  await connection.execute(
    "INSERT INTO gym_settings(id,gym_name,joining_fee,monthly_fee,open_days) VALUES (1,?,250000,30000,'0,1,2,3,4,5,6')",
    [marker]
  );
  for (const role of ["admin", "frontdesk"]) {
    const login = `qa-${role}-${runId}@example.invalid`,
      name = `FICTIONAL QA ${role.toUpperCase()} ${runId}`;
    const [insert]: any = await connection.execute(
      "INSERT INTO gym_accounts(name,login,password_hash,role) VALUES (?,?,?,?)",
      [name, login, await hashPassword(password), role]
    );
    const entry = { id: insert.insertId, login, password, name };
    if (role === "admin") admin = entry;
    else desk = entry;
  }
} finally {
  await connection.end();
}
// All member accounts are created through the same owner workflow as the UI.
const { appRouter } = await import("../server/routers");
let cookie = "";
const request: any = {
  headers: {},
  protocol: "http",
  ip: runId,
  get: () => "127.0.0.1:3002",
};
const owner = appRouter.createCaller({
  user: null,
  req: request,
  res: {
    cookie: (name: string, value: string) => {
      cookie = `${name}=${value}`;
      request.headers.cookie = cookie;
    },
    clearCookie() {},
  },
} as any);
await owner.gym.login({ login: admin.login, password });
const check = await mysql.createConnection({
  uri: qaUrl.toString(),
  timezone: "Z",
});
async function assertTarget(expectedMembers: number) {
  const [[r]]: any = await check.query(
    "SELECT DATABASE() db,(SELECT COUNT(*) FROM gym_members) members,(SELECT COUNT(*) FROM gym_accounts) accounts,(SELECT gym_name FROM gym_settings WHERE id=1) marker"
  );
  if (
    r.db !== testDatabase ||
    r.marker !== marker ||
    r.members !== expectedMembers ||
    r.accounts !== expectedMembers + 2
  )
    throw Error("QA target/cohort count assertion failed before mutation");
}
const scenarios = [
  "Temporary login, password and sessions",
  "NFC confirmation and repeat safety",
  "Front-desk manual attendance",
  "First month included and next-month billing",
  "Partial joining payment",
  "Overdue monthly fees",
  "Fee updates preserve billed history",
  "Income, expenses and IST boundary",
  "Simultaneous attendance member A",
  "Simultaneous attendance member B",
  "Weekly weigh-in edits and privacy",
  "Workouts, PRs and shared leaderboard",
  "Archive/restore preserves history",
  "Marked test deletion isolation",
  "Advance credit, inactive access and overnight visit",
];
const members: any[] = [];
const signupDay = istDay();
try {
  for (let index = 0; index < 15; index++) {
    await assertTarget(index);
    const number = index + 1,
      name = `FICTIONAL QA M${String(number).padStart(2, "0")} - ${scenarios[index]}`;
    const login = `qa-m${String(number).padStart(2, "0")}-${runId}@example.invalid`;
    const joinedOn =
      number === 6 ? `${monthDue(signupDay, -1).slice(0, 7)}-01` : signupDay;
    const { id } = await owner.gym.addMember({
      name,
      phone: `00000000${String(number).padStart(4, "0")}`,
      joinedOn,
      firstDueOn: joinedOn,
      login,
      password,
      isTest: true,
    });
    const [[account]]: any = await check.execute(
      "SELECT id FROM gym_accounts WHERE member_id=?",
      [id]
    );
    members.push({
      number,
      id,
      accountId: account.id,
      name,
      login,
      password,
      joinedOn,
      firstDueOn: joinedOn,
      scenario: scenarios[index],
    });
  }
  await assertTarget(15);
  const manifest = {
    runId,
    marker,
    testDatabase,
    databaseUrl: qaUrl.toString(),
    baseUrl: "http://127.0.0.1:3002",
    signupDay,
    admin,
    desk,
    password,
    members,
  };
  writeFileSync(`${directory}/target.json`, JSON.stringify(manifest, null, 2));
  writeFileSync(
    `${directory}/setup-results.json`,
    JSON.stringify(
      {
        passed: true,
        testDatabase,
        restrictedUser: true,
        createdThroughAddMember: 15,
        staffBootstrapAccounts: 2,
        memberCount: 15,
        accountCount: 17,
        scenarios: members.map(({ number, name, scenario }) => ({
          number,
          name,
          scenario,
        })),
      },
      null,
      2
    )
  );
  console.log(
    JSON.stringify({
      passed: true,
      testDatabase,
      memberCount: 15,
      accountCount: 17,
      liveAccess: "read-only fingerprints only",
      targetFile: `${directory}/target.json`,
    })
  );
} finally {
  await check.end();
}
process.exit(0);
