import { Pool } from "pg";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw Error("Fictional loopback restart proof only");
const pool = new Pool({ connectionString: url.toString() }),
  file = ".local/automatic-checkout-restart.json";
try {
  if (process.argv[2] === "seed") {
    const marker = randomBytes(5).toString("hex");
    const member = (
      await pool.query(
        "INSERT INTO gym_members(name,phone,joined_on,first_due_on) VALUES($1,$2,current_date,current_date) RETURNING id",
        [
          "Fictional restart " + marker,
          "7" + String(parseInt(marker, 16)).slice(-9).padStart(9, "0"),
        ]
      )
    ).rows[0];
    const checkIn = new Date(Date.now() - 95 * 60000),
      due = new Date(checkIn.getTime() + 90 * 60000);
    const visit = (
      await pool.query(
        "INSERT INTO gym_visits(member_id,check_in,open_member_id) VALUES($1,$2,$1) RETURNING id",
        [member.id, checkIn]
      )
    ).rows[0];
    await pool.query(
      "INSERT INTO gym_visit_auto_checkouts(visit_id,member_id,due_at) VALUES($1,$2,$3)",
      [visit.id, member.id, due]
    );
    await writeFile(
      file,
      JSON.stringify({
        id: visit.id,
        member: member.id,
        due: due.toISOString(),
      })
    );
    console.log(
      "PASS prepared an open fictional visit with a persisted overdue job while the API server is stopped"
    );
  } else if (process.argv[2] === "verify") {
    const proof = JSON.parse(await readFile(file, "utf8"));
    const row = (
      await pool.query(
        "SELECT v.check_out,v.open_member_id,j.applied,j.processed_at FROM gym_visits v JOIN gym_visit_auto_checkouts j ON j.visit_id=v.id WHERE v.id=$1 AND v.member_id=$2",
        [proof.id, proof.member]
      )
    ).rows[0];
    assert.equal(row.check_out.toISOString(), proof.due);
    assert.equal(row.open_member_id, null);
    assert.equal(row.applied, true);
    assert.ok(row.processed_at);
    console.log(
      "PASS server startup recovered the persisted deadline and closed exactly the original visit at check-in plus ninety minutes"
    );
  } else throw Error("Use seed with API stopped, then verify after restart");
} finally {
  await pool.end();
}
