// Creates only fictional fixtures in the dedicated local integration database.
// It never reads gym records from the application database or modifies pricing.
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { hashPassword } from "../server/gym/auth";
import { istDay, monthDue, weekStart } from "../shared/gym";

if (!process.argv.includes("--isolated-fictional-data"))
  throw Error("Pass --isolated-fictional-data to create test fixtures.");
const url = new URL(process.env.DATABASE_URL!);
url.pathname = "/gymflow_test";
if (
  !["127.0.0.1", "localhost"].includes(url.hostname) ||
  url.pathname !== "/gymflow_test"
)
  throw Error("Dedicated loopback test database required.");
const db = await mysql.createConnection({ uri: url.toString(), timezone: "Z" });
try {
  const suffix = Date.now().toString(36) + randomBytes(4).toString("hex");
  const password = `Fictional-${randomBytes(8).toString("hex")}!`;
  const login = `mobile-nfc-owner-${suffix}`,
    today = istDay(),
    month = monthDue(today, -1).slice(0, 7);
  const [owner]: any = await db.execute(
    "INSERT INTO gym_accounts(name,login,password_hash,role) VALUES (?,?,?,'admin')",
    [
      `Fictional mobile NFC owner ${suffix}`,
      login,
      await hashPassword(password),
    ]
  );
  const members = [];
  for (const [i, letter] of ["A", "B"].entries()) {
    const name = `Fictional Mobile NFC ${letter} ${suffix}`,
      memberLogin = `mobile-nfc-${letter.toLowerCase()}-${suffix}`;
    const [member]: any = await db.execute(
      "INSERT INTO gym_members(name,phone,joined_on,first_due_on,active) VALUES (?,?,?,?,1)",
      [
        name,
        `89${randomBytes(8).toString("hex")}`,
        `${month}-01`,
        `${month}-05`,
      ]
    );
    const id = member.insertId;
    const [account]: any = await db.execute(
      "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES (?,?,?,'member',?)",
      [name, memberLogin, await hashPassword(password), id]
    );
    await db.execute(
      "INSERT INTO gym_test_records(entity_type,entity_id,reason,declared_by,declared_at) VALUES ('member',?,'Isolated fictional phone and NFC verification',?,?)",
      [id, owner.insertId, new Date()]
    );
    const [charge]: any = await db.execute(
      "INSERT INTO gym_charges(member_id,charge_key,kind,due_on,amount) VALUES (?,'joining','joining',?,250000)",
      [id, `${month}-01`]
    );
    await db.execute(
      "INSERT INTO gym_charges(member_id,charge_key,kind,due_on,amount) VALUES (?,?,'monthly',?,30000)",
      [id, `monthly:${today.slice(0, 7)}`, today]
    );
    const receipt = `MOB-${letter}-${suffix}`;
    const [payment]: any = await db.execute(
      "INSERT INTO gym_payments(member_id,receipt,amount,method,note,paid_at,recorded_by) VALUES (?,?,250000,'Cash',?,?,?)",
      [
        id,
        receipt,
        "Fictional receipt with a long note " + "sample ".repeat(55),
        new Date(`${month}-01T12:00:00+05:30`),
        owner.insertId,
      ]
    );
    await db.execute(
      "INSERT INTO gym_allocations(payment_id,charge_id,amount) VALUES (?,?,250000)",
      [payment.insertId, charge.insertId]
    );
    for (const day of ["02", "16", "23"]) {
      const on = `${month}-${day}`;
      await db.execute(
        "INSERT INTO gym_weights(member_id,week_start,measured_on,kg) VALUES (?,?,?,?)",
        [id, weekStart(on), on, String(75 + i - Number(day) / 100)]
      );
    }
    await db.execute(
      "INSERT INTO gym_visits(member_id,check_in,check_out,open_member_id) VALUES (?,?,?,NULL)",
      [
        id,
        new Date(`${month}-02T18:10:00+05:30`),
        new Date(`${month}-02T19:05:00+05:30`),
      ]
    );
    for (const exercise of [
      "Bench press",
      "Long fictional exercise name " + "variation ".repeat(6),
    ]) {
      await db.execute(
        "INSERT INTO gym_workouts(member_id,performed_on,exercise,sets,reps,weight_kg,note) VALUES (?,?,?,3,8,40,?)",
        [
          id,
          today,
          exercise,
          "Fictional private workout note " + "example ".repeat(45),
        ]
      );
    }
    members.push({
      id,
      accountId: account.insertId,
      name,
      login: memberLogin,
      receipt,
    });
  }
  mkdirSync(".local/preview-checks", { recursive: true });
  writeFileSync(
    ".local/mobile-nfc-qa.json",
    JSON.stringify(
      {
        database: "gymflow_test",
        owner: { id: owner.insertId, login },
        password,
        today,
        month,
        members,
      },
      null,
      2
    )
  );
  console.log(
    "Two fictional member fixtures prepared in gymflow_test; pricing and live records untouched."
  );
} finally {
  await db.end();
}
