import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { randomBytes, scryptSync } from "node:crypto";
import { readFile } from "node:fs/promises";
const base = "http://localhost:4120",
  prefix = "/api/member-app";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw new Error(
    "This test only runs against the isolated local PostgreSQL fixture."
  );
const pool = new Pool({ connectionString: url.toString() });
let a, b, owner, day, financeBefore, passwordBefore, workout, session;
function jar() {
  const cookies = new Map();
  return {
    csrf: "",
    cookies,
    header() {
      return [...cookies].map(([k, v]) => k + "=" + v).join("; ");
    },
  };
}
async function request(account, path, method = "GET", body, extra = {}) {
  const headers = {
    Origin: base,
    "Content-Type": "application/json",
    ...(account
      ? { Cookie: account.header(), "X-CSRF-Token": account.csrf }
      : {}),
    ...extra,
  };
  const r = await fetch(base + prefix + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  for (const cookie of r.headers.getSetCookie()) {
    const pair = cookie.split(";")[0],
      n = pair.indexOf("=");
    account?.cookies.set(pair.slice(0, n), pair.slice(n + 1));
  }
  const data = await r.json();
  if (data.csrf && account) account.csrf = data.csrf;
  return { status: r.status, data, headers: r.headers };
}
async function login(username, password = "Fictional-Mullaji!2026") {
  const account = jar();
  const r = await request(account, "/auth/login", "POST", {
    username,
    password,
  });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  account.user = r.data.user;
  return account;
}
const state = async account => {
  const r = await request(account, "/state");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
};
const raw = async (query, args = []) => pool.query(query, args);
before(async () => {
  a = await login("integration-member");
  b = await login("integration-other");
  owner = await login("integration-owner");
  day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date()
  );
  financeBefore = (await state(a)).club.finance;
  passwordBefore = (
    await raw("SELECT password_hash FROM gym_accounts WHERE id=$1", [
      Number(a.user.id),
    ])
  ).rows[0].password_hash;
});
after(async () => pool.end());

test("readiness checks required columns and recovers after a missing-schema condition", async () => {
  assert.equal((await request(null, "/health")).status, 200);
  await raw(
    "ALTER TABLE gym_member_app_devices RENAME COLUMN password_stamp TO qa_hidden_stamp"
  );
  try {
    const response = await request(null, "/health");
    assert.equal(response.status, 503);
    assert.equal(response.data.status, "not_ready");
    assert.ok(!JSON.stringify(response.data).includes("password_stamp"));
  } finally {
    await raw(
      "ALTER TABLE gym_member_app_devices RENAME COLUMN qa_hidden_stamp TO password_stamp"
    );
  }
  assert.equal((await request(null, "/health")).status, 200);
});
test("existing gym credentials work without password migration and return the original session cookie", async () => {
  assert.ok(a.cookies.has("gymflow_session"));
  assert.ok(!a.cookies.has("mq_session"));
  assert.equal((await request(a, "/auth/me")).data.user.id, a.user.id);
  assert.equal(
    (
      await raw("SELECT password_hash FROM gym_accounts WHERE id=$1", [
        Number(a.user.id),
      ])
    ).rows[0].password_hash,
    passwordBefore
  );
});
test("the same session is accepted by the retained original tRPC API", async () => {
  const r = await fetch(base + "/api/trpc/gym.session", {
    headers: { Cookie: a.header() },
  });
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.equal(String(data.result.data.json.id), a.user.id);
});
test("existing fees, receipt allocations and original workouts are visible without invented membership expiry", async () => {
  const s = await state(a);
  assert.equal(s.club.scope, "LIVE_GYMFLOW");
  assert.equal(s.club.membership.validUntil, null);
  assert.equal(s.club.finance.outstanding, 30000);
  assert.equal(s.club.finance.totalPaid, 20000);
  assert.ok(
    s.items.some(
      i => i.id.startsWith("club_workout_") && i.data.sets.length === 2
    )
  );
  const id = s.club.finance.payments[0].id;
  assert.equal((await request(a, "/club/receipt/" + id)).data.amount, 20000);
});
test("anonymous access, wrong origins, missing CSRF and staff access to new private member data are denied", async () => {
  assert.equal((await request(null, "/state")).status, 401);
  assert.equal(
    (
      await request(
        a,
        "/items/water",
        "POST",
        { data: { date: day, amountMl: 250 } },
        { Origin: "https://evil.example" }
      )
    ).status,
    403
  );
  assert.equal(
    (
      await request(
        a,
        "/items/water",
        "POST",
        { data: { date: day, amountMl: 250 } },
        { "X-CSRF-Token": "" }
      )
    ).status,
    403
  );
  assert.equal((await request(owner, "/state")).status, 403);
  assert.equal((await request(owner, "/auth/me")).data.user.role, "admin");
});
test("archived accounts cannot sign in", async () => {
  assert.equal(
    (
      await request(jar(), "/auth/login", "POST", {
        username: "integration-archived",
        password: "Fictional-Mullaji!2026",
      })
    ).status,
    403
  );
});
test("new body/goal setup is saved to the extension and current weekly kg reaches the original weight log", async () => {
  const input = {
    goal: "BULK",
    frequency: 1,
    days: [1],
    age: 30,
    sex: "MALE",
    activity: "MODERATE",
    initialKg: 68,
    initialCm: 175,
    trainingPlan: "SPLIT6",
  };
  assert.equal((await request(a, "/member/profile", "PUT", input)).status, 200);
  const s = await state(a);
  assert.equal(s.member.trainingPlan, "SPLIT6");
  assert.equal(s.member.days.length, 6);
  assert.equal(
    Number(
      (
        await raw("SELECT kg FROM gym_weights WHERE member_id=$1", [
          s.club.membership.id,
        ])
      ).rows[0].kg
    ),
    68
  );
  assert.equal(s.events.filter(e => e.kind === "WORKOUT").length, 0);
});
test("hydration retry persists one owned item/event in PostgreSQL", async () => {
  const body = {
    id: "integration-water",
    idempotencyKey: "integration-water-retry",
    data: { date: day, amountMl: 250 },
  };
  assert.equal((await request(a, "/items/water", "POST", body)).status, 201);
  await request(a, "/items/water", "POST", body);
  const s = await state(a);
  assert.equal(s.items.filter(i => i.id === "integration-water").length, 1);
  assert.equal(
    s.events.filter(e => e.sourceId === "integration-water").length,
    1
  );
});
test("another account cannot see, alter or remove the hydration record or its receipt", async () => {
  const s = await state(b);
  assert.ok(!s.items.some(i => i.id === "integration-water"));
  assert.equal(
    (
      await request(b, "/items/integration-water", "PATCH", {
        version: 1,
        data: { date: day, amountMl: 500 },
      })
    ).status,
    404
  );
  assert.equal(
    (await request(b, "/items/integration-water", "DELETE")).status,
    404
  );
  const source = await state(a);
  assert.equal(
    (await request(b, "/club/receipt/" + source.club.finance.payments[0].id))
      .status,
    404
  );
});
test("food macros persist and do not modify original fee or payment records", async () => {
  const r = await request(a, "/items/food", "POST", {
    id: "integration-meal",
    data: {
      date: day,
      title: "Fictional protein meal",
      kcal: 500,
      protein: 30,
      carbs: 50,
      fat: 10,
    },
  });
  assert.equal(r.status, 201);
  const s = await state(a);
  assert.equal(s.items.find(i => i.id === "integration-meal").data.protein, 30);
  assert.deepEqual(s.club.finance, financeBefore);
});
test("future planned workouts are previewable but neither start nor completion is accepted", async () => {
  const future = new Date(day + "T12:00:00Z");
  future.setUTCDate(future.getUTCDate() + 1);
  const r = await request(a, "/member/workout", "POST", {
    date: future.toISOString().slice(0, 10),
  });
  assert.equal(r.status, 200);
  for (const action of ["start", "complete"])
    assert.equal(
      (await request(a, "/actions/" + r.data.item.id, "POST", { action }))
        .status,
      422
    );
});
test("a real day plan saves partial actual sets without projecting uncompleted exercise", async () => {
  const r = await request(a, "/member/workout", "POST", { date: day });
  assert.equal(r.status, 200);
  workout = r.data.item;
  session = await request(a, "/actions/" + workout.id, "POST", {
    action: "start",
  });
  assert.equal(session.status, 200);
  const old = session.data.item;
  const sets = old.data.sets.map((s, n) => ({
    ...s,
    reps: n === 0 ? 9 : s.reps,
    weight: n === 0 ? 25 : s.weight,
    completed: n === 0,
  }));
  const saved = await request(a, "/items/" + old.id, "PATCH", {
    version: old.version,
    data: { ...old.data, sets },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(
    Number(
      (
        await raw(
          "SELECT COUNT(*) n FROM gym_member_app_workout_links WHERE account_id=$1",
          [Number(a.user.id)]
        )
      ).rows[0].n
    ),
    0
  );
  workout = saved.data.item;
});
test("explicit finish and retries project exactly the actual set into original gym_workouts once", async () => {
  for (let n = 0; n < 2; n++)
    assert.equal(
      (
        await request(a, "/actions/" + workout.id, "POST", {
          action: "complete",
        })
      ).status,
      200
    );
  const links = (
    await raw(
      "SELECT l.*,w.* FROM gym_member_app_workout_links l JOIN gym_workouts w ON w.id=l.workout_id WHERE l.account_id=$1 AND item_id=$2",
      [Number(a.user.id), workout.id]
    )
  ).rows;
  assert.equal(links.length, 1);
  assert.equal(links[0].reps, 9);
  assert.equal(Number(links[0].weight_kg), 25);
  assert.equal(links[0].sets, 1);
  const s = await state(a);
  assert.equal(
    s.events.filter(e => e.sourceId === workout.id && e.valid).length,
    1
  );
  assert.ok(!s.items.some(i => i.id === "club_workout_" + links[0].workout_id));
  workout = s.items.find(i => i.id === workout.id);
});
test("saved-set corrections update the same original row and reject stale edits", async () => {
  const sets = workout.data.sets.map((s, n) =>
    n ? s : { ...s, weight: 30, reps: 10 }
  );
  const r = await request(a, "/items/" + workout.id, "PATCH", {
    version: workout.version,
    data: { ...workout.data, sets },
  });
  assert.equal(r.status, 200);
  assert.equal(
    (
      await request(a, "/items/" + workout.id, "PATCH", {
        version: workout.version,
        data: { ...workout.data, sets },
      })
    ).status,
    409
  );
  const row = (
    await raw(
      "SELECT w.* FROM gym_member_app_workout_links l JOIN gym_workouts w ON w.id=l.workout_id WHERE l.account_id=$1 AND l.item_id=$2",
      [Number(a.user.id), workout.id]
    )
  ).rows[0];
  assert.equal(Number(row.weight_kg), 30);
  assert.equal(row.reps, 10);
  workout = r.data.item;
});
test("a correction made through the old club source is reflected and protected from stale overwrite", async () => {
  await raw(
    "UPDATE gym_workouts SET weight_kg=35 WHERE id=(SELECT workout_id FROM gym_member_app_workout_links WHERE account_id=$1 AND item_id=$2 LIMIT 1)",
    [Number(a.user.id), workout.id]
  );
  const stale = await request(a, "/items/" + workout.id, "PATCH", {
    version: workout.version,
    data: workout.data,
  });
  assert.equal(stale.status, 409);
  const s = await state(a);
  workout = s.items.find(i => i.id === workout.id);
  assert.equal(workout.data.sets[0].weight, 35);
  assert.ok(workout.version > 1);
});
test("moving a projected source set preserves the original record and resets the plan without false completion", async () => {
  const oldDate = new Date(day + "T12:00:00Z");
  oldDate.setUTCDate(oldDate.getUTCDate() - 7);
  const link = (
    await raw(
      "SELECT workout_id FROM gym_member_app_workout_links WHERE account_id=$1 AND item_id=$2",
      [Number(a.user.id), workout.id]
    )
  ).rows[0];
  await raw("UPDATE gym_workouts SET performed_on=$1 WHERE id=$2", [
    oldDate.toISOString().slice(0, 10),
    link.workout_id,
  ]);
  const s = await state(a);
  const plan = s.items.find(i => i.id === workout.id);
  assert.equal(plan.data.status, "PENDING");
  assert.ok(!plan.data.sets.some(s => s.completed));
  assert.ok(s.items.some(i => i.id === "club_workout_" + link.workout_id));
  assert.equal(
    (await raw("SELECT 1 FROM gym_workouts WHERE id=$1", [link.workout_id]))
      .rowCount,
    1
  );
});
test("private progress reads the original source and rejects selected other-account input", async () => {
  const week = new Date(day + "T12:00:00Z");
  week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
  assert.equal(
    (
      await request(
        a,
        "/gym/progress?view=weekly&week=" + week.toISOString().slice(0, 10)
      )
    ).status,
    200
  );
  assert.equal(
    (
      await request(
        a,
        "/gym/progress?view=weekly&week=" + day + "&memberId=999"
      )
    ).status,
    400
  );
});
test("tag preparation saves no visit and actual check-in/out reuses the existing one-tag engine", async () => {
  const member = (await state(a)).club.membership.id,
    before = Number(
      (
        await raw("SELECT COUNT(*) n FROM gym_visits WHERE member_id=$1", [
          member,
        ])
      ).rows[0].n
    );
  const pending = await request(a, "/club/nfc/prepare", "POST", {
    key: "c".repeat(64),
  });
  assert.equal(pending.status, 200, JSON.stringify(pending.data));
  assert.equal(
    Number(
      (
        await raw("SELECT COUNT(*) n FROM gym_visits WHERE member_id=$1", [
          member,
        ])
      ).rows[0].n
    ),
    before
  );
  assert.equal(
    (
      await request(b, "/club/nfc/confirm", "POST", {
        token: pending.data.token,
        action: pending.data.action,
      })
    ).status,
    403
  );
  const input = { token: pending.data.token, action: pending.data.action };
  assert.equal(
    (await request(a, "/club/nfc/confirm", "POST", input)).status,
    200
  );
  assert.equal(
    (await request(a, "/club/nfc/confirm", "POST", input)).status,
    200
  );
  assert.equal(
    Number(
      (
        await raw("SELECT COUNT(*) n FROM gym_visits WHERE member_id=$1", [
          member,
        ])
      ).rows[0].n
    ),
    before + 1
  );
  const out = await request(a, "/club/nfc/prepare", "POST", {
    key: "c".repeat(64),
  });
  assert.equal(out.data.action, "check-out");
  assert.equal(
    (
      await request(a, "/club/nfc/confirm", "POST", {
        token: out.data.token,
        action: out.data.action,
      })
    ).status,
    200
  );
});
test("leaderboard remains opt-in and excludes private body, nutrition and financial values", async () => {
  let s = await state(a);
  const { startedOn, ...profile } = s.member;
  assert.equal(
    (
      await request(a, "/member/profile", "PUT", {
        ...profile,
        leaderboardOptIn: true,
      })
    ).status,
    200
  );
  const r = await request(a, "/club/leaderboard?month=" + day.slice(0, 7));
  assert.equal(r.status, 200);
  assert.ok(r.data.rows.some(row => row.isYou));
  assert.ok(
    !JSON.stringify(r.data.rows).match(
      /initialKg|initialCm|password|"bmi"|calories|protein|"amount"/
    )
  );
});
test("multiple signed-in state reads complete without exhausting the shared PostgreSQL pool", async () => {
  const responses = await Promise.all(
    Array.from({ length: 12 }, () => request(a, "/state"))
  );
  assert.ok(responses.every(r => r.status === 200));
});
test("opaque device tokens rotate once and password changes revoke their ability to sign in", async () => {
  const enrolled = await request(b, "/security/device", "POST", {});
  assert.equal(enrolled.status, 200);
  const fresh = jar(),
    signed = await request(fresh, "/auth/device", "POST", {
      token: enrolled.data.token,
    });
  assert.equal(signed.status, 200);
  assert.equal(
    (
      await request(jar(), "/auth/device", "POST", {
        token: enrolled.data.token,
      })
    ).status,
    401
  );
  const salt = randomBytes(16).toString("hex"),
    encoded =
      "scrypt:" +
      salt +
      ":" +
      scryptSync("Fictional-New!2026", salt, 64).toString("hex");
  await raw("UPDATE gym_accounts SET password_hash=$1 WHERE id=$2", [
    encoded,
    Number(b.user.id),
  ]);
  await raw("DELETE FROM gym_sessions WHERE account_id=$1", [
    Number(b.user.id),
  ]);
  assert.equal(
    (
      await request(jar(), "/auth/device", "POST", {
        token: signed.data.deviceToken,
      })
    ).status,
    401
  );
});
test("original member credentials, issued charges, payments and allocations remain unchanged", async () => {
  assert.equal(
    (
      await raw("SELECT password_hash FROM gym_accounts WHERE id=$1", [
        Number(a.user.id),
      ])
    ).rows[0].password_hash,
    passwordBefore
  );
  assert.deepEqual((await state(a)).club.finance, financeBefore);
});
test("original club measurement corrections are reflected in the member profile", async () => {
  const s = await state(a),
    weight = s.items.find(i => i.type === "weight" && i.data.heightCm);
  assert.ok(weight.data.sourceWeightId);
  await raw("UPDATE gym_weights SET kg=69 WHERE id=$1", [
    weight.data.sourceWeightId,
  ]);
  const updated = (await state(a)).items.find(i => i.id === weight.id);
  assert.equal(updated.data.kg, 69);
  assert.ok(updated.version > weight.version);
  assert.equal(updated.data.heightCm, 175);
});
test("staff test-member review counts new fitness entries without exposing their nutrition contents", async () => {
  const s = await state(a),
    query = encodeURIComponent(
      JSON.stringify({ json: { memberId: s.club.membership.id } })
    );
  const r = await fetch(
    base + "/api/trpc/gym.management.memberRecords?input=" + query,
    { headers: { Cookie: owner.header() } }
  );
  assert.equal(r.status, 200);
  const value = await r.json(),
    data = value.result.data.json;
  assert.ok(data.counts.fitnessEntries >= 3);
  assert.equal(data.counts.fitnessProfiles, 1);
  assert.ok(!JSON.stringify(data).includes("Fictional protein meal"));
});
test("record export includes entries beyond the dashboard limit", async () => {
  const account = Number(a.user.id);
  try {
    await raw(
      "INSERT INTO gym_member_app_items(account_id,id,type,data,created_at,updated_at) SELECT $1,'export-boundary-'||n,'water',jsonb_build_object('date','2026-01-01','amountMl',250,'notes','Fictional export-boundary fixture'),'2026-01-01'::timestamptz,'2026-01-01'::timestamptz FROM generate_series(1,5010) n",
      [account]
    );
    const exported = await request(a, "/export");
    assert.equal(exported.status, 200);
    assert.equal(
      exported.data.items.filter(i => i.id.startsWith("export-boundary-"))
        .length,
      5010
    );
  } finally {
    await raw(
      "DELETE FROM gym_member_app_items WHERE account_id=$1 AND id LIKE 'export-boundary-%'",
      [account]
    );
  }
});
test("the additive migration is idempotent and leaves issued fees and member credentials unchanged", async () => {
  const before = await state(a),
    password = (
      await raw("SELECT password_hash FROM gym_accounts WHERE id=$1", [
        Number(a.user.id),
      ])
    ).rows[0].password_hash;
  await pool.query(
    await readFile(
      new URL("../migrations/member-app/0001_member_app.sql", import.meta.url),
      "utf8"
    )
  );
  assert.deepEqual((await state(a)).club.finance, before.club.finance);
  assert.equal(
    (
      await raw("SELECT password_hash FROM gym_accounts WHERE id=$1", [
        Number(a.user.id),
      ])
    ).rows[0].password_hash,
    password
  );
});

test("deleting a stale workout cannot remove a set moved in the original club workspace", async () => {
  const created = await request(a, "/items/workout", "POST", {
    id: "delete-source-preservation",
    data: {
      title: "Fictional deletion guard",
      date: day,
      sets: [
        {
          exerciseId: "bench",
          name: "Bench press",
          reps: 8,
          weight: 20,
          completed: true,
        },
      ],
    },
  });
  assert.equal(created.status, 201);
  assert.equal(
    (
      await request(a, "/actions/delete-source-preservation", "POST", {
        action: "complete",
      })
    ).status,
    200
  );
  const link = (
    await raw(
      "SELECT workout_id FROM gym_member_app_workout_links WHERE account_id=$1 AND item_id=$2",
      [Number(a.user.id), "delete-source-preservation"]
    )
  ).rows[0];
  await raw("UPDATE gym_workouts SET performed_on=performed_on-7 WHERE id=$1", [
    link.workout_id,
  ]);
  assert.equal(
    (await request(a, "/items/delete-source-preservation", "DELETE")).status,
    409
  );
  assert.equal(
    (await raw("SELECT 1 FROM gym_workouts WHERE id=$1", [link.workout_id]))
      .rowCount,
    1
  );
  await state(a);
  assert.equal(
    (await request(a, "/items/delete-source-preservation", "DELETE")).status,
    200
  );
  assert.equal(
    (await raw("SELECT 1 FROM gym_workouts WHERE id=$1", [link.workout_id]))
      .rowCount,
    1
  );
});
