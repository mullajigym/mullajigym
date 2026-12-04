// Verify only private workout progress, using the isolated fictional fixture.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  mysql = require("mysql2/promise");
const { chromium } = require(
  process.env.GYMFLOW_PLAYWRIGHT ||
    path.join(
      process.env.USERPROFILE,
      ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"
    )
);
const folder = ".local/my-progress-focused",
  t = JSON.parse(fs.readFileSync(`${folder}/target.json`, "utf8")),
  u = new URL(t.databaseUrl),
  base = t.baseUrl;
assert.ok(["127.0.0.1", "localhost"].includes(u.hostname));
assert.equal(u.port, "3308");
assert.equal(u.pathname, "/gymflow_test");
assert.equal(base, "http://127.0.0.1:3001");
const results = { checks: [], layouts: [], pageErrors: [] };
let db;
async function guard() {
  const [[r]] = await db.query("SELECT DATABASE() db,@@port port");
  assert.equal(r.db, "gymflow_test");
  assert.equal(r.port, 3308);
}
async function query(ctx, name, input) {
  const r = await ctx.request.get(
    `${base}/api/trpc/gym.${name}` +
      (input === undefined
        ? ""
        : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`)
  );
  assert.equal(r.status(), 200, `${name}: ${await r.text()}`);
  return (await r.json()).result.data.json;
}
async function signIn(page, member) {
  await guard();
  await page.getByLabel("Login", { exact: true }).fill(member.login);
  await page.getByLabel("Password", { exact: true }).fill(member.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator(".gf-sidebar").waitFor();
}
async function navigate(page, label) {
  if (page.viewportSize().width <= 700) {
    await page
      .getByRole("button", { name: "More screens", exact: true })
      .click();
    await page
      .getByRole("dialog", { name: "Workspace navigation", exact: true })
      .getByRole("button", { name: label, exact: true })
      .click();
  } else
    await page
      .locator(".gf-sidebar")
      .getByRole("button", { name: label, exact: true })
      .click();
}
async function fits(page, label) {
  const actual = await page.evaluate(() => ({
    width: innerWidth,
    document: document.documentElement.scrollWidth,
  }));
  assert.ok(
    actual.document <= actual.width,
    `${label}: ${JSON.stringify(actual)}`
  );
  results.layouts.push(`${actual.width}px ${label}`);
}
async function workRows() {
  const [rows] = await db.execute(
    "SELECT * FROM gym_workouts WHERE member_id IN (?,?) ORDER BY id",
    t.members.map(m => m.id)
  );
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}
(async () => {
  db = await mysql.createConnection({ uri: t.databaseUrl, timezone: "Z" });
  await guard();
  const before = await workRows(),
    browser = await chromium.launch({
      executablePath:
        process.env.GYMFLOW_CHROME ||
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
      headless: true,
    });
  try {
    const ctx = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
      }),
      page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", e => results.pageErrors.push(String(e)));
    await page.goto(base);
    await signIn(page, t.members[0]);
    assert.equal((await query(ctx, "session")).id, t.members[0].accountId);
    await navigate(page, "My workouts");
    await page.getByRole("heading", { name: /Personal records/ }).waitFor();
    await page
      .locator(".gx-pr-grid")
      .getByText(/200 kg/)
      .waitFor();
    await page
      .getByRole("button", { name: "View My Progress", exact: true })
      .click();
    await page
      .getByRole("tab", { name: "Workout progress", exact: true })
      .waitFor();
    await page
      .getByRole("heading", { name: "Workout progress", exact: true })
      .waitFor();
    await page
      .getByText("Private to your member account", { exact: true })
      .waitFor();
    assert.match(await page.locator(".gp-report-period").innerText(), /so far/);
    await page.getByLabel("Report week", { exact: true }).fill("2026-11-09");
    let bench = page.getByRole("article", { name: /^Bench press progress$/i });
    await bench.getByText("+37.5%", { exact: true }).waitFor();
    assert.deepEqual(
      (await bench.locator(".gp-actual-set").allTextContents()).map(v =>
        v.replace(/\s+/g, " ").trim()
      ),
      ["50 kg × 8 reps", "55 kg × 10 reps"]
    );
    await bench.getByText("+5 kg", { exact: true }).waitFor();
    await bench.getByText("+2 reps", { exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("article", { name: "Squat progress", exact: true })
        .locator(".gp-percent")
        .count(),
      0
    );
    assert.equal(
      await page
        .getByRole("article", { name: "Deadlift progress", exact: true })
        .locator(".gp-percent")
        .count(),
      0
    );
    assert.match(
      await page
        .getByRole("article", {
          name: "Unweighted carry progress",
          exact: true,
        })
        .innerText(),
      /0 kg\/body-weight/
    );
    results.checks.push(
      "Workout Log entry opens the private report; weekly 50×8 to55×10 shows+37.5%,+5kg,+2reps and both actual sets; missing/zero periods show no false percentages"
    );
    const weekly = await query(ctx, "progress.report", {
      view: "weekly",
      week: "2026-11-09",
    });
    assert.equal(
      weekly.exercises.find(e => e.exerciseKey === "bench press").percentChange,
      37.5
    );
    await page.getByLabel("Report week", { exact: true }).fill("2026-11-16");
    await bench
      .getByText("Not enough comparable data", { exact: true })
      .waitFor();
    assert.equal(await bench.locator(".gp-percent").count(), 0);
    assert.match(await bench.innerText(), /current period has no comparable/);
    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await page.getByLabel("Report month", { exact: true }).fill("2026-11");
    await bench.getByText("+37.5%", { exact: true }).waitFor();
    const november = await query(ctx, "progress.report", {
        view: "monthly",
        month: "2026-11",
      }),
      novBench = november.exercises.find(e => e.exerciseKey === "bench press");
    assert.equal(novBench.baseline.start, "2026-11-01");
    assert.equal(novBench.baseline.end, "2026-11-01");
    assert.equal(novBench.baseline.representative.weightKg, 50);
    assert.equal(novBench.percentChange, 37.5);
    await page.getByLabel("Report month", { exact: true }).fill("2026-12");
    await bench
      .getByText("Not enough comparable data", { exact: true })
      .waitFor();
    assert.match(await bench.innerText(), /Only one logged week/);
    assert.equal(await bench.locator(".gp-percent").count(), 0);
    assert.match(await bench.innerText(), /so far/);
    const december = await query(ctx, "progress.report", {
      view: "monthly",
      month: "2026-12",
    });
    assert.equal(
      december.exercises.find(e => e.exerciseKey === "bench press").reasonCode,
      "single_week"
    );
    await page.getByLabel("Report month", { exact: true }).fill("2026-11");
    await bench.getByText("+37.5%", { exact: true }).waitFor();
    assert.deepEqual(
      await query(ctx, "progress.report", {
        view: "monthly",
        month: "2026-11",
      }),
      november
    );
    results.checks.push(
      "Missing immediately preceding/current weeks stay blank; monthly baseline clips November1 away fromOctober31; December starts a fresh one-week baseline; November history remains identical"
    );
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1000 : 844,
      });
      await fits(page, "monthly workout progress");
      if (width === 390)
        await bench.screenshot({
          path: `${folder}/monthly-progress-phone.png`,
          animations: "disabled",
        });
      await page.getByRole("button", { name: "Weekly", exact: true }).click();
      await page.getByLabel("Report week", { exact: true }).fill("2026-11-09");
      await bench.getByText("+37.5%", { exact: true }).waitFor();
      await fits(page, "weekly workout progress");
      await page.getByRole("button", { name: "Monthly", exact: true }).click();
      await page.getByLabel("Report month", { exact: true }).fill("2026-11");
      await bench.getByText("+37.5%", { exact: true }).waitFor();
    }
    await page.getByRole("tab", { name: "Body weight", exact: true }).click();
    await page.getByText("Latest in selected month", { exact: true }).waitFor();
    await page
      .getByRole("tab", { name: "Workout progress", exact: true })
      .click();
    await page.getByLabel("Report week", { exact: true }).waitFor();
    results.checks.push(
      "Report cards and period pickers fit320px/390px and desktop; original Body weight tab remains accessible"
    );
    await guard();
    await page
      .locator(".gf-topbar")
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    await signIn(page, t.members[1]);
    await navigate(page, "My progress");
    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await page.getByLabel("Report month", { exact: true }).fill("2026-11");
    await page
      .getByRole("article", {
        name: "PRIVATE OTHER MEMBER EXERCISE progress",
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page
        .getByRole("article", { name: /^Bench press progress$/i })
        .count(),
      0
    );
    const own = await query(ctx, "progress.report", {
      view: "monthly",
      month: "2026-11",
    });
    assert.deepEqual(
      own.exercises.map(e => e.exerciseKey),
      ["private other member exercise"]
    );
    assert.deepEqual(own.availableMonths, ["2026-11"]);
    assert.equal(await workRows(), before);
    results.checks.push(
      "Switching members clears cached report data; member B sees only own history; report/navigation make no workout changes or duplicate logs"
    );
    assert.deepEqual(results.pageErrors, []);
    results.passed = true;
    await ctx.close();
  } finally {
    await browser.close();
    await guard();
    const ids = t.members.map(m => m.id),
      accounts = t.members.map(m => m.accountId);
    await db.execute("DELETE FROM gym_workouts WHERE member_id IN (?,?)", ids);
    await db.execute(
      "DELETE FROM gym_sessions WHERE account_id IN (?,?)",
      accounts
    );
    await db.execute("DELETE FROM gym_accounts WHERE id IN (?,?)", accounts);
    await db.execute("DELETE FROM gym_members WHERE id IN (?,?)", ids);
    await db.end();
    fs.writeFileSync(
      `${folder}/browser-results.json`,
      JSON.stringify(results, null, 2)
    );
  }
  console.log(JSON.stringify(results, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
