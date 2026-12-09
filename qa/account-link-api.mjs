import { test, after } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
const url = new URL(process.env.DATABASE_URL || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "5544" ||
  url.pathname !== "/mullaji_member_qa"
)
  throw Error("Fictional loopback QA only");
const pool = new Pool({ connectionString: url.toString() }),
  base = "http://localhost:4120";
after(() => pool.end());
function jar() {
  return { cookies: new Map(), csrf: "" };
}
async function req(j, path, method = "GET", body) {
  const r = await fetch(base + "/api/member-app" + path, {
    method,
    headers: {
      Origin: base,
      "Content-Type": "application/json",
      Cookie: [...j.cookies].map(([k, v]) => k + "=" + v).join("; "),
      "X-CSRF-Token": j.csrf,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const c of r.headers.getSetCookie()) {
    const p = c.split(";")[0],
      n = p.indexOf("=");
    j.cookies.set(p.slice(0, n), p.slice(n + 1));
  }
  const data = await r.json();
  if (data.csrf) j.csrf = data.csrf;
  return { status: r.status, data };
}
async function login(name) {
  const j = jar(),
    r = await req(j, "/auth/login", "POST", {
      username: name,
      password: "Fictional-Mullaji!2026",
    });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return j;
}
test("one staff login opens only its own retained member profile; linking is reversible and never changes credentials/history", async () => {
  await pool.query(
    "ALTER TABLE gym_account_member_links RENAME COLUMN active TO qa_hidden_active"
  );
  try {
    assert.equal((await req(jar(), "/health")).status, 503);
  } finally {
    await pool.query(
      "ALTER TABLE gym_account_member_links RENAME COLUMN qa_hidden_active TO active"
    );
  }
  assert.equal((await req(jar(), "/health")).status, 200);
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM gym_accounts WHERE name NOT LIKE 'Fictional %' AND name NOT LIKE 'attendance-qa-%' LIMIT 1"
      )
    ).rowCount,
    0
  );
  const admin = await login("integration-owner"),
    member = await login("integration-member"),
    desk = await login("integration-desk");
  assert.equal((await req(member, "/admin/account-links")).status, 403);
  assert.equal((await req(desk, "/admin/account-links")).status, 403);
  const list = await req(admin, "/admin/account-links");
  assert.equal(list.status, 200, JSON.stringify(list.data));
  const staff = list.data.accounts.find(a => a.login === "integration-owner"),
    own = list.data.accounts.find(a => a.login === "integration-member");
  const pair = { staffAccountId: staff.id, memberAccountId: own.id };
  const oldDevice = (await req(member, "/security/device", "POST", {})).data
    .token;
  const before = (
    await pool.query(
      "SELECT md5(string_agg(to_jsonb(a)::text,'' ORDER BY id)) fingerprint FROM gym_accounts a"
    )
  ).rows[0].fingerprint;
  const profileBefore = (await req(member, "/state")).data;
  let linked = false;
  try {
    const preview = await req(
      admin,
      "/admin/account-links/preview",
      "POST",
      pair
    );
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    assert.equal(preview.data.member.login, own.login);
    assert.equal(
      (
        await req(admin, "/admin/account-links", "POST", {
          ...pair,
          confirmation: "wrong",
        })
      ).status,
      409
    );
    const saved = await req(admin, "/admin/account-links", "POST", {
      ...pair,
      confirmation: preview.data.confirmation,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.data));
    linked = true;
    const me = await req(admin, "/auth/me");
    assert.equal(me.data.user.role, "admin");
    assert.equal(me.data.user.hasMemberProfile, true);
    assert.equal(me.data.user.fitnessAccountId, String(own.id));
    const ownState = await req(admin, "/state");
    assert.equal(ownState.status, 200, JSON.stringify(ownState.data));
    assert.equal(
      ownState.data.club.membership.id,
      profileBefore.club.membership.id
    );
    assert.deepEqual(ownState.data.items, profileBefore.items);
    assert.equal((await req(member, "/auth/me")).status, 401);
    assert.equal(
      (await req(jar(), "/auth/device", "POST", { token: oldDevice })).status,
      401
    );
    const device = await req(admin, "/security/device", "POST", {}),
      reopened = jar();
    assert.equal(device.status, 200);
    const remembered = await req(reopened, "/auth/device", "POST", {
      token: device.data.token,
      stagedRotation: true,
    });
    assert.equal(remembered.data.user.role, "admin");
    assert.equal(remembered.data.user.hasMemberProfile, true);
    assert.equal(
      (await req(reopened, "/state")).data.club.membership.id,
      profileBefore.club.membership.id
    );
    assert.equal((await req(desk, "/state")).status, 403);
    const retired = await req(jar(), "/auth/login", "POST", {
      username: own.login,
      password: "Fictional-Mullaji!2026",
    });
    assert.equal(retired.status, 403);
    assert.equal(
      (
        await req(admin, "/admin/account-links", "POST", {
          ...pair,
          confirmation: preview.data.confirmation,
        })
      ).status,
      409
    );
    await pool.query(
      "INSERT INTO gym_member_archives(member_id,archived_at,archived_by,previous_active) VALUES($1,now(),$2,true)",
      [own.member_id, staff.id]
    );
    try {
      assert.equal((await req(admin, "/auth/me")).data.user.role, "admin");
      assert.equal(
        (await req(admin, "/auth/me")).data.user.hasMemberProfile,
        false
      );
      assert.equal((await req(admin, "/state")).status, 403);
      assert.equal((await req(admin, "/admin/account-links")).status, 200);
    } finally {
      await pool.query("DELETE FROM gym_member_archives WHERE member_id=$1", [
        own.member_id,
      ]);
    }
    assert.equal(
      (
        await pool.query(
          "SELECT md5(string_agg(to_jsonb(a)::text,'' ORDER BY id)) fingerprint FROM gym_accounts a"
        )
      ).rows[0].fingerprint,
      before
    );
  } finally {
    if (linked)
      assert.equal(
        (await req(admin, "/admin/account-links/" + staff.id, "DELETE")).status,
        200
      );
  }
  assert.equal((await req(admin, "/state")).status, 403);
  assert.equal((await req(member, "/auth/me")).status, 200);
  assert.deepEqual(
    (await req(member, "/state")).data.items,
    profileBefore.items
  );
  // A front-desk person can open only their own fitness profile when explicitly linked.
  const deskAccount = list.data.accounts.find(
    a => a.login === "integration-desk"
  );
  const deskPair = { staffAccountId: deskAccount.id, memberAccountId: own.id };
  const deskPreview = await req(
    admin,
    "/admin/account-links/preview",
    "POST",
    deskPair
  );
  assert.equal(deskPreview.status, 200);
  try {
    assert.equal(
      (
        await req(admin, "/admin/account-links", "POST", {
          ...deskPair,
          confirmation: deskPreview.data.confirmation,
        })
      ).status,
      200
    );
    assert.equal((await req(desk, "/auth/me")).data.user.role, "frontdesk");
    assert.equal(
      (await req(desk, "/state")).data.club.membership.id,
      profileBefore.club.membership.id
    );
    assert.equal((await req(desk, "/admin/account-links")).status, 403);
  } finally {
    assert.equal(
      (await req(admin, "/admin/account-links/" + deskAccount.id, "DELETE"))
        .status,
      200
    );
  }
});
