// Small fictional workout fixtures, only in the existing isolated test DB.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";
import mysql from "mysql2/promise";
import { hashPassword } from "../server/gym/auth";
const url = new URL(parse(readFileSync(".env")).DATABASE_URL);
url.pathname = "/gymflow_test";
if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "3308")
  throw Error("Private progress fixtures require loopback gymflow_test");
const db = await mysql.createConnection({ uri: url.toString(), timezone: "Z" }),
  suffix = randomBytes(6).toString("hex"),
  password = `FictionalProgress!${randomBytes(7).toString("hex")}`,
  directory = ".local/my-progress-focused";
const target: any = {
  databaseUrl: url.toString(),
  testDatabase: "gymflow_test",
  baseUrl: "http://127.0.0.1:3001",
  suffix,
  password,
  members: [],
};
try {
  const [[r]]: any = await db.query("SELECT DATABASE() db,@@port port");
  if (r.db !== "gymflow_test" || r.port !== 3308)
    throw Error("Wrong target before fictional writes");
  for (const letter of ["A", "B"]) {
    const name = `FICTIONAL PRIVATE PROGRESS ${letter} ${suffix}`,
      login = `private-progress-${letter.toLowerCase()}-${suffix}`;
    const [m]: any = await db.execute(
      "INSERT INTO gym_members(name,phone,joined_on,first_due_on,active) VALUES (?,?,?, ?,1)",
      [name, `000${randomBytes(7).toString("hex")}`, "2026-01-01", "2026-01-01"]
    );
    const [a]: any = await db.execute(
      "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES (?,?,?,'member',?)",
      [name, login, await hashPassword(password), m.insertId]
    );
    target.members.push({
      id: m.insertId,
      accountId: a.insertId,
      name,
      login,
      password,
    });
  }
  const member = target.members[0].id;
  const logs: [string, string, number, number, number][] = [
    ["2026-10-31", "Bench press", 200, 10, 1],
    ["2026-11-01", "Bench press", 50, 8, 5],
    ["2026-11-02", "Bench press", 50, 8, 3],
    ["2026-11-09", "bench  PRESS", 55, 10, 1],
    ["2026-11-09", "Bench press", 100, 5, 9],
    ["2026-11-09", "Bench press", 50, 11, 3],
    ["2026-12-01", "Bench press", 60, 5, 3],
    ["2026-11-02", "Squat", 60, 5, 3],
    ["2026-11-09", "Deadlift", 70, 5, 3],
    ["2026-11-02", "Unweighted carry", 0, 10, 3],
    ["2026-11-09", "Unweighted carry", 20, 10, 3],
    ["2026-11-02", "Push-up", 0, 20, 3],
    ["2026-11-09", "Push-up", 0, 25, 3],
  ];
  for (const [date, exercise, kg, reps, sets] of logs)
    await db.execute(
      "INSERT INTO gym_workouts(member_id,performed_on,exercise,sets,reps,weight_kg,note) VALUES (?,?,?,?,?,?,?)",
      [
        member,
        date,
        exercise,
        sets,
        reps,
        kg,
        "Fictional progress fixture; existing workout row only",
      ]
    );
  await db.execute(
    "INSERT INTO gym_workouts(member_id,performed_on,exercise,sets,reps,weight_kg,note) VALUES (?,?,'PRIVATE OTHER MEMBER EXERCISE',3,9,90,'Private fictional member B')",
    [target.members[1].id, "2026-11-09"]
  );
  mkdirSync(directory, { recursive: true });
  writeFileSync(`${directory}/target.json`, JSON.stringify(target, null, 2));
  console.log(
    "Created two fictional members and existing-format workout rows in asserted gymflow_test; no fees, weigh-ins, settings or live records changed."
  );
} finally {
  await db.end();
}
