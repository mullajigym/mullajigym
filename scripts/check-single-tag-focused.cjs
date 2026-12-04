// NFC-only browser checks. No full-app/15-member QA and no physical tag access.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { chromium } = require(
  process.env.GYMFLOW_PLAYWRIGHT ||
    path.join(
      process.env.USERPROFILE,
      ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"
    )
);
const mysql = require("mysql2/promise");
const t = JSON.parse(
    fs.readFileSync(".local/single-tag-focused/target.json", "utf8")
  ),
  base = t.baseUrl,
  folder = ".local/single-tag-focused";
const u = new URL(t.databaseUrl);
assert.equal(base, "http://127.0.0.1:3001");
assert.ok(["127.0.0.1", "localhost"].includes(u.hostname));
assert.equal(u.port, "3308");
assert.equal(u.pathname, "/gymflow_test");
const result = { checks: [], pageErrors: [] };
let db;
async function guard() {
  const [[row]] = await db.query("SELECT DATABASE() db,@@port port");
  assert.equal(row.db, "gymflow_test");
  assert.equal(row.port, 3308);
}
async function api(ctx, name, input, mutation = false) {
  if (mutation) await guard();
  const r = mutation
    ? await ctx.request.post(`${base}/api/trpc/gym.${name}`, {
        data: { json: input },
      })
    : await ctx.request.get(
        `${base}/api/trpc/gym.${name}` +
          (input === undefined
            ? ""
            : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`)
      );
  assert.equal(r.status(), 200, `${name}: ${await r.text()}`);
  return (await r.json()).result.data.json;
}
async function login(ctx, actor) {
  await api(
    ctx,
    "login",
    { login: actor.login, password: actor.password },
    true
  );
  assert.equal((await api(ctx, "session")).id, actor.accountId ?? actor.id);
}
async function visits(member) {
  const [rows] = await db.execute(
    "SELECT id,check_in,check_out,open_member_id FROM gym_visits WHERE member_id=? ORDER BY id",
    [member.id]
  );
  return rows;
}
async function noOverflow(page) {
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    ),
    "NFC popup must fit phone width"
  );
}
async function fixtureSession(ctx, member) {
  assert.equal((await api(ctx, "session")).id, member.accountId);
  await guard();
}
(async () => {
  db = await mysql.createConnection({ uri: t.databaseUrl, timezone: "Z" });
  await guard();
  const browser = await chromium.launch({
    executablePath:
      process.env.GYMFLOW_CHROME ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const owner = await browser.newContext();
    await login(owner, t.admin);
    const cfg = await api(
      owner,
      "nfc.configure",
      { origin: "https://single-tag-fictional.example.test" },
      true
    );
    assert.ok(cfg.attendanceUrl);
    assert.equal(cfg.checkInUrl, undefined);
    assert.equal(cfg.checkOutUrl, undefined);
    const route = new URL(cfg.attendanceUrl).pathname,
      key = route.split("/").at(-1);
    const a = t.members[0],
      b = t.members[1],
      context = await browser.newContext({
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      }),
      page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", e => result.pageErrors.push(String(e)));
    await page.goto(base + route);
    await page.locator(".gx-nfc-login-intent").waitFor();
    assert.equal((await visits(a)).length, 0);
    await page.getByLabel("Login", { exact: true }).fill(a.login);
    await page.getByLabel("Password", { exact: true }).fill(a.password);
    await guard();
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    let dialog = page.getByRole("dialog", {
      name: "Confirm attendance",
      exact: true,
    });
    await dialog.waitFor();
    await fixtureSession(context, a);
    assert.equal(new URL(page.url()).pathname, route);
    assert.equal((await visits(a)).length, 0);
    let enter = dialog.getByRole("button", { name: "Check In", exact: true }),
      leave = dialog.getByRole("button", { name: "Check Out", exact: true });
    assert.equal(await enter.isEnabled(), true);
    assert.equal(await leave.isEnabled(), false);
    assert.match(await dialog.innerText(), /no open visit/i);
    await noOverflow(page);
    await dialog.screenshot({
      path: `${folder}/outside-popup.png`,
      animations: "disabled",
    });
    await dialog
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    assert.equal((await visits(a)).length, 0);
    await page.reload();
    dialog = page.getByRole("dialog", {
      name: "Confirm attendance",
      exact: true,
    });
    await dialog.waitFor();
    assert.equal((await visits(a)).length, 0);
    result.checks.push(
      "Open/sign-in/cancel/refresh record no visit; outside popup enables Check In and disables Check Out with a reason"
    );

    // Prepare the same outside snapshot in another tab; first confirmation wins.
    const other = await context.newPage();
    other.setDefaultTimeout(20000);
    other.on("pageerror", e => result.pageErrors.push(String(e)));
    await other.goto(base + route);
    const otherDialog = other.getByRole("dialog", {
      name: "Confirm attendance",
      exact: true,
    });
    await otherDialog.waitFor();
    await fixtureSession(context, a);
    await dialog.getByRole("button", { name: "Check In", exact: true }).click();
    await page
      .getByRole("heading", { name: "Checked in", exact: true })
      .waitFor();
    assert.equal((await visits(a)).length, 1);
    assert.equal((await visits(a)).filter(v => !v.check_out).length, 1);
    await fixtureSession(context, a);
    await otherDialog
      .getByRole("button", { name: "Check In", exact: true })
      .click();
    await otherDialog.getByRole("alert").waitFor();
    assert.match(await otherDialog.innerText(), /attendance changed/i);
    assert.equal(
      await otherDialog
        .getByRole("button", { name: "Check In", exact: true })
        .isEnabled(),
      false
    );
    assert.equal(
      await otherDialog
        .getByRole("button", { name: "Check Out", exact: true })
        .isEnabled(),
      false
    );
    assert.equal((await visits(a)).length, 1);
    await otherDialog.screenshot({
      path: `${folder}/stale-popup.png`,
      animations: "disabled",
    });
    await fixtureSession(context, a);
    await otherDialog
      .getByRole("button", { name: "Review attendance again", exact: true })
      .click();
    await other.waitForFunction(() =>
      [...document.querySelectorAll("[role=dialog] button")].some(
        button => button.textContent.trim() === "Check Out" && !button.disabled
      )
    );
    assert.equal(
      await otherDialog
        .getByRole("button", { name: "Check In", exact: true })
        .isEnabled(),
      false
    );
    assert.equal(
      await otherDialog
        .getByRole("button", { name: "Check Out", exact: true })
        .isEnabled(),
      true
    );
    assert.match(await otherDialog.innerText(), /already checked in/i);
    await noOverflow(other);
    await otherDialog.screenshot({
      path: `${folder}/inside-popup.png`,
      animations: "disabled",
    });
    await fixtureSession(context, a);
    await otherDialog
      .getByRole("button", { name: "Check Out", exact: true })
      .click();
    await other
      .getByRole("heading", { name: "Checked out", exact: true })
      .waitFor();
    assert.equal((await visits(a)).filter(v => !v.check_out).length, 0);
    result.checks.push(
      "First Check In creates one visit; stale second popup rejects without silently switching; explicit Review then Check Out closes the original visit"
    );

    // Known fictional one-hour visit: seed only the attendance fixture, not fees.
    const bctx = await browser.newContext({
      viewport: { width: 320, height: 700 },
      isMobile: true,
      hasTouch: true,
    });
    await login(bctx, b);
    await guard();
    const start = new Date(Date.now() - 60 * 60_000);
    await db.execute(
      "INSERT INTO gym_visits(member_id,check_in,open_member_id) VALUES (?,?,?)",
      [b.id, start, b.id]
    );
    const bp = await bctx.newPage();
    bp.setDefaultTimeout(20000);
    bp.on("pageerror", e => result.pageErrors.push(String(e)));
    await bp.goto(base + route);
    const bd = bp.getByRole("dialog", {
      name: "Confirm attendance",
      exact: true,
    });
    await bd.waitFor();
    assert.equal(
      await bd
        .getByRole("button", { name: "Check In", exact: true })
        .isEnabled(),
      false
    );
    assert.equal(
      await bd
        .getByRole("button", { name: "Check Out", exact: true })
        .isEnabled(),
      true
    );
    await noOverflow(bp);
    await fixtureSession(bctx, b);
    await bd.getByRole("button", { name: "Check Out", exact: true }).click();
    await bp
      .getByRole("heading", { name: "Checked out", exact: true })
      .waitFor();
    await bp.locator(".gx-nfc-duration").waitFor();
    const [bvisit] = await visits(b);
    const minutes = Math.floor(
      (new Date(bvisit.check_out) - new Date(bvisit.check_in)) / 60000
    );
    assert.equal(minutes, 60);
    assert.equal(await bp.locator(".gx-nfc-duration").innerText(), "1 hour");
    await bp.screenshot({
      path: `${folder}/duration-success.png`,
      fullPage: true,
      animations: "disabled",
    });
    result.checks.push(
      "Inside popup permits only Check Out; saved server timestamps produce 60 minutes and display 1 hour in IST"
    );

    // Check the one-link owner panel only, without saving any other setting.
    const settings = await owner.newPage();
    await settings.goto(base);
    await settings
      .locator(".gf-sidebar")
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    const panel = settings.getByRole("region", {
      name: "NFC attendance tag",
      exact: true,
    });
    await panel.waitFor();
    assert.equal(
      await panel
        .getByLabel("Attendance HTTPS link", { exact: true })
        .inputValue(),
      cfg.attendanceUrl
    );
    assert.equal(await panel.locator("textarea").count(), 1);
    await guard();
    await panel
      .getByRole("button", { name: "Rotate attendance link", exact: true })
      .click();
    const rotate = settings.getByRole("dialog");
    await rotate.waitFor();
    await guard();
    await rotate
      .getByRole("button", {
        name: "Confirm rotate attendance link",
        exact: true,
      })
      .click();
    await rotate.waitFor({ state: "hidden" });
    const changed = await api(owner, "nfc.configuration");
    assert.notEqual(changed.attendanceUrl, cfg.attendanceUrl);
    await page.goto(base + route);
    await page.getByRole("alert").waitFor();
    assert.match(
      await page.getByRole("alert").innerText(),
      /replaced or is invalid/
    );
    result.checks.push(
      "Admin panel exposes one HTTPS attendance link; rotation invalidates the old link"
    );
    assert.deepEqual(result.pageErrors, []);
    result.passed = true;
    await owner.close();
    await context.close();
    await bctx.close();
  } finally {
    await browser.close();
    await guard();
    // Cleanup only the three accounts/two profiles created by this fixture run.
    const memberIds = t.members.map(m => m.id),
      accountIds = [t.admin.id, ...t.members.map(m => m.accountId)],
      inMembers = memberIds.map(() => "?").join(","),
      inAccounts = accountIds.map(() => "?").join(",");
    await db.execute(
      `DELETE FROM gym_nfc_confirmations WHERE member_id IN (${inMembers})`,
      memberIds
    );
    await db.execute(
      `DELETE FROM gym_visits WHERE member_id IN (${inMembers})`,
      memberIds
    );
    await db.execute(
      `DELETE FROM gym_sessions WHERE account_id IN (${inAccounts})`,
      accountIds
    );
    await db.execute(
      `DELETE FROM gym_accounts WHERE id IN (${inAccounts})`,
      accountIds
    );
    await db.execute(
      `DELETE FROM gym_members WHERE id IN (${inMembers})`,
      memberIds
    );
    if (t.originalConfig)
      await db.execute(
        "UPDATE gym_attendance_tags SET origin=?,check_in_key=?,check_out_key=?,updated_at=? WHERE id=1",
        [
          t.originalConfig.origin,
          t.originalConfig.check_in_key,
          t.originalConfig.check_out_key,
          new Date(t.originalConfig.updated_at),
        ]
      );
    else await db.execute("DELETE FROM gym_attendance_tags WHERE id=1");
    await db.end();
    fs.writeFileSync(
      `${folder}/browser-results.json`,
      JSON.stringify(result, null, 2)
    );
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
