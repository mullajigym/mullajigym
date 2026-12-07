import { Pool } from "pg";
import { randomBytes, scryptSync } from "node:crypto";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw new Error("This fixture requires the isolated loopback QA database.");
const pool = new Pool({ connectionString: url.toString() }),
  client = await pool.connect();
const password = "Fictional-Mullaji!2026",
  today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date()
  );
try {
  await client.query("BEGIN");
  if (
    Number(
      (await client.query("SELECT COUNT(*) n FROM gym_accounts")).rows[0].n
    ) !== 0
  )
    throw new Error("Refusing to seed over existing accounts.");
  const hash = () => {
    const salt = randomBytes(16).toString("hex");
    return (
      "scrypt:" + salt + ":" + scryptSync(password, salt, 64).toString("hex")
    );
  };
  const account = async (login, role, member = null) => {
    const row = (
      await client.query(
        "INSERT INTO gym_accounts(name,login,password_hash,role,member_id) VALUES($1,$2,$3,$4,$5) RETURNING id",
        [`Fictional ${login}`, login, hash(), role, member]
      )
    ).rows[0];
    return row.id;
  };
  const owner = await account("integration-owner", "admin");
  await account("integration-desk", "frontdesk");
  await client.query(
    "INSERT INTO gym_settings(id,gym_name,joining_fee,monthly_fee,open_days) VALUES(1,$1,50000,100000,$2)",
    ["Fictional Mullaji QA", "1,2,3,4,5,6"]
  );
  for (const [n, login] of [
    "integration-member",
    "integration-other",
    "integration-archived",
  ].entries()) {
    const member = (
      await client.query(
        "INSERT INTO gym_members(name,phone,joined_on,first_due_on,active) VALUES($1,$2,$3,$3,true) RETURNING id",
        [`Fictional ${login}`, "+91000000010" + n, today]
      )
    ).rows[0].id;
    await account(login, "member", member);
    if (n === 2) {
      await client.query(
        "INSERT INTO gym_member_archives(member_id,archived_at,archived_by,previous_active) VALUES($1,now(),$2,true)",
        [member, owner]
      );
      continue;
    }
    const charge = (
      await client.query(
        "INSERT INTO gym_charges(member_id,charge_key,kind,due_on,amount) VALUES($1,'joining','joining',$2,50000) RETURNING id",
        [member, today]
      )
    ).rows[0].id;
    const payment = (
      await client.query(
        "INSERT INTO gym_payments(member_id,receipt,amount,method,note,paid_at,recorded_by) VALUES($1,$2,20000,'cash','Fictional original receipt',now(),$3) RETURNING id",
        [member, "QA-INTEGRATION-" + n, owner]
      )
    ).rows[0].id;
    await client.query(
      "INSERT INTO gym_allocations(payment_id,charge_id,amount) VALUES($1,$2,20000)",
      [payment, charge]
    );
    await client.query(
      "INSERT INTO gym_workouts(member_id,performed_on,exercise,sets,reps,weight_kg,note) VALUES($1,$2,'Bench press',2,8,50,'Fictional original workout')",
      [member, today]
    );
  }
  await client.query(
    "INSERT INTO gym_attendance_tags(id,origin,check_in_key,check_out_key,updated_at) VALUES(1,$1,$2,$3,now())",
    ["http://localhost:4120", "c".repeat(64), "d".repeat(64)]
  );
  await client.query("COMMIT");
  console.log(
    "Created fictional owner, desk, two members, archived account and original financial/training records in loopback QA only."
  );
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  client.release();
  await pool.end();
}
