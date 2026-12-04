// Browser QA against a separately started, loopback gymflow_test server only.
// Prepare with prepare-mobile-nfc-qa.ts. Never point this at the live preview.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const runtime =
  process.env.GYMFLOW_PLAYWRIGHT ||
  path.join(
    process.env.USERPROFILE,
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"
  );
const { chromium } = require(runtime);
const base = process.env.GYMFLOW_QA_URL || "http://127.0.0.1:3001";
const url = new URL(base);
if (url.hostname !== "127.0.0.1" || url.port !== "3001")
  throw Error("Browser mutations require the dedicated loopback QA port 3001.");
const fixture = JSON.parse(
  fs.readFileSync(".local/mobile-nfc-qa.json", "utf8")
);
assert.equal(fixture.database, "gymflow_test");
const report = { checks: [], layouts: [], pageErrors: [] };
const output = ".local/preview-checks";
fs.mkdirSync(output, { recursive: true });
async function api(context, name, input, mutation = false) {
  const response = mutation
    ? await context.request.post(`${base}/api/trpc/gym.${name}`, {
        data: { json: input },
      })
    : await context.request.get(
        `${base}/api/trpc/gym.${name}` +
          (input === undefined
            ? ""
            : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`)
      );
  assert.equal(response.status(), 200, `${name}: ${await response.text()}`);
  return (await response.json()).result.data.json;
}
async function loginApi(context, login, expectedId) {
  await api(context, "login", { login, password: fixture.password }, true);
  assert.equal(
    (await api(context, "session")).id,
    expectedId,
    "Fictional account must match the isolated fixture before any mutation"
  );
}
async function loginUi(page, login) {
  await page.getByLabel("Login", { exact: true }).fill(login);
  await page.getByLabel("Password", { exact: true }).fill(fixture.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function waitForScreen(page) {
  await page.locator(".gx-workspace").waitFor();
  await page.locator(".gx-loading-inline").waitFor({ state: "hidden" });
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
  await waitForScreen(page);
}
async function fits(page, label) {
  const measured = await page.evaluate(() => ({
    width: innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(
    measured.document <= measured.width && measured.body <= measured.width,
    `${label} overflows: ${JSON.stringify(measured)}`
  );
  report.layouts.push(`${page.viewportSize().width}px ${label}`);
}
async function touchFits(page) {
  const tiny = await page
    .locator(
      "button,a.gx-btn,input:not([type=checkbox]):not([type=radio]),select"
    )
    .evaluateAll(elements =>
      elements
        .filter(el => {
          const r = el.getBoundingClientRect();
          return (
            r.width > 0 &&
            r.height > 0 &&
            getComputedStyle(el).visibility !== "hidden" &&
            !el.closest("[inert]")
          );
        })
        .filter(el => {
          const r = el.getBoundingClientRect();
          return r.height < 43.5 || r.width < 43.5;
        })
        .map(el => ({
          text: el.textContent?.trim().slice(0, 50),
          height: el.getBoundingClientRect().height,
          width: el.getBoundingClientRect().width,
        }))
    );
  assert.deepEqual(
    tiny,
    [],
    "Visible controls must have at least 44px touch targets"
  );
}
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.GYMFLOW_CHROME ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const owner = await browser.newContext();
    await loginApi(owner, fixture.owner.login, fixture.owner.id);
    // Authentication with a unique fixture ID is the guard against testing main.
    const member = fixture.members[0],
      other = fixture.members[1];
    const otherBefore = await api(owner, "profile", { memberId: other.id });
    const context = await browser.newContext({
      viewport: { width: 320, height: 700 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", error => report.pageErrors.push(String(error)));
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(base);
      await page
        .getByRole("button", { name: "Sign in", exact: true })
        .waitFor();
      await fits(page, "member sign-in");
      await touchFits(page);
    }
    await loginUi(page, member.login);
    await waitForScreen(page);
    assert.equal((await api(context, "session")).id, member.accountId);
    for (const width of [320, 375, 390, 430, 1440]) {
      await page.setViewportSize({
        width,
        height: width === 1440 ? 1000 : 844,
      });
      for (const label of [
        "My dashboard",
        "My attendance",
        "My fees",
        "My workouts",
        "My progress",
        "Leaderboard",
      ]) {
        await navigate(page, label);
        if (label === "My attendance" || label === "My progress")
          await page.getByLabel("Month", { exact: true }).fill(fixture.month);
        if (label === "Leaderboard") {
          await page
            .getByRole("tab", { name: "Workouts & PRs", exact: true })
            .click();
          await page.getByRole("tabpanel").waitFor();
          await page.locator(".gx-loading-inline").waitFor({ state: "hidden" });
        }
        await fits(page, label);
        if (width <= 430) await touchFits(page);
        if (width === 390)
          await page.screenshot({
            path: `${output}/mobile-${label.toLowerCase().replaceAll(" ", "-")}.png`,
            fullPage: true,
            animations: "disabled",
          });
      }
    }
    report.checks.push(
      "Member sign-in, dashboard, attendance, fees, workouts, progress and shared leaderboard fit 320/375/390/430px and desktop; touch targets are at least 44px"
    );
    await page.setViewportSize({ width: 320, height: 568 });
    await page
      .getByRole("button", { name: "More screens", exact: true })
      .click();
    const drawer = page.getByRole("dialog", {
      name: "Workspace navigation",
      exact: true,
    });
    await drawer.waitFor();
    for (const label of [
      "My dashboard",
      "My attendance",
      "My fees",
      "My progress",
      "My workouts",
      "Weekly reports",
      "Leaderboard",
      "My profile",
    ])
      assert.equal(
        await drawer.getByRole("button", { name: label, exact: true }).count(),
        1
      );
    await drawer.getByRole("button", { name: "Sign out", exact: true }).focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await page
        .getByRole("button", { name: "Close menu", exact: true })
        .evaluate(el => el === document.activeElement),
      true
    );
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    assert.equal(
      await page
        .getByRole("button", { name: "Open menu", exact: true })
        .evaluate(el => el === document.activeElement),
      true
    );
    await navigate(page, "My fees");
    await page
      .getByRole("button", { name: member.receipt, exact: true })
      .click();
    let dialog = page.getByRole("dialog");
    await dialog
      .getByRole("heading", { name: "Payment receipt", exact: true })
      .waitFor();
    await fits(page, "long receipt dialog");
    await page
      .getByRole("button", { name: "Close dialog", exact: true })
      .click();
    const table = page.getByRole("region", {
      name: "Payment history; scroll horizontally for all columns",
      exact: true,
    });
    await table.focus();
    assert.equal(
      await table.evaluate(el => el === document.activeElement),
      true
    );
    await table.evaluate(el => {
      el.scrollLeft = el.scrollWidth;
    });
    assert.ok(await table.evaluate(el => el.scrollLeft > 0));
    await navigate(page, "My workouts");
    await page
      .getByRole("button", { name: "Log workout", exact: true })
      .click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel(/^Exercise/).fill("Fictional phone QA lift");
    await dialog.getByLabel("Weight lifted (kg)", { exact: true }).fill("51");
    await fits(page, "workout dialog with keyboard-sized viewport");
    await touchFits(page);
    await dialog
      .getByRole("button", { name: "Save workout", exact: true })
      .focus();
    await page.keyboard.press("Tab");
    assert.equal(
      await dialog
        .getByRole("button", { name: "Close dialog", exact: true })
        .evaluate(el => el === document.activeElement),
      true
    );
    await dialog
      .getByRole("button", { name: "Save workout", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    let profile = await api(context, "profile", {});
    assert.equal(
      profile.prs.find(pr => pr.exercise === "Fictional phone QA lift")
        .weightKg,
      51
    );
    await navigate(page, "My progress");
    await page.getByLabel("Month", { exact: true }).fill(fixture.month);
    await page
      .getByRole("button", { name: "Edit weigh-in", exact: true })
      .first()
      .click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Body weight (kg)", { exact: true }).fill("74.25");
    await fits(page, "weight dialog");
    await dialog
      .getByRole("button", { name: "Save weight", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      (await api(context, "profile", {})).weights.length,
      profile.weights.length
    );
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await fits(page, "200% text zoom");
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    report.checks.push(
      "All member destinations remain reachable; drawer and dialog focus traps, receipt table scrolling, workout/PR saving, weekly-weight editing and 200% text sizing work"
    );
    // Configure only the isolated server's NFC table through its real owner UI.
    const ownerPage = await owner.newPage();
    await ownerPage.goto(base);
    await ownerPage
      .locator(".gf-sidebar")
      .getByRole("button", { name: "Settings", exact: true })
      .click();
    await ownerPage
      .getByLabel("App HTTPS origin", { exact: true })
      .fill("https://fictional-nfc-qa.example.test");
    await ownerPage
      .getByRole("button", {
        name: /^(Create attendance tag links|Save tag domain)$/,
      })
      .click();
    await ownerPage
      .getByLabel("Check In HTTPS link", { exact: true })
      .waitFor();
    let config = await api(owner, "nfc.configuration");
    assert.ok(config.checkInUrl.startsWith("https://"));
    assert.notEqual(config.checkInUrl, config.checkOutUrl);
    const inPath = new URL(config.checkInUrl).pathname,
      outPath = new URL(config.checkOutUrl).pathname;
    // Fresh context tests signed-out NFC intent and no automatic attendance.
    const tapContext = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
    });
    const tap = await tapContext.newPage();
    tap.setDefaultTimeout(20000);
    tap.on("pageerror", error => report.pageErrors.push(String(error)));
    const before = await api(owner, "profile", { memberId: member.id });
    await tap.goto(base + inPath);
    await tap.locator(".gx-nfc-login-intent").waitFor();
    assert.match(
      await tap.locator(".gx-nfc-login-intent").innerText(),
      /^Sign in to confirm check in\./
    );
    await loginUi(tap, member.login);
    await tap
      .getByRole("button", { name: "Confirm Check In", exact: true })
      .waitFor();
    assert.equal(new URL(tap.url()).pathname, inPath);
    assert.equal(
      (await api(owner, "profile", { memberId: member.id })).visits.length,
      before.visits.length
    );
    await fits(tap, "signed-in NFC check-in confirmation");
    await touchFits(tap);
    await tap.screenshot({
      path: `${output}/mobile-nfc-confirm.png`,
      animations: "disabled",
    });
    await tap
      .getByRole("button", { name: "Confirm Check In", exact: true })
      .click();
    await tap
      .getByRole("heading", { name: "Checked in", exact: true })
      .waitFor();
    profile = await api(owner, "profile", { memberId: member.id });
    assert.equal(profile.visits.length, before.visits.length + 1);
    assert.equal(profile.visits.filter(v => !v.checkOut).length, 1);
    await tap.reload();
    await tap
      .getByText(
        "You are already checked in. Use the Check Out tag when you leave.",
        { exact: true }
      )
      .waitFor();
    assert.equal(
      (await api(owner, "profile", { memberId: member.id })).visits.length,
      profile.visits.length
    );
    await tap.goto(base + outPath);
    await tap
      .getByRole("button", { name: "Confirm Check Out", exact: true })
      .waitFor();
    assert.equal(
      (await api(owner, "profile", { memberId: member.id })).visits.filter(
        v => !v.checkOut
      ).length,
      1
    );
    await tap
      .getByRole("button", { name: "Confirm Check Out", exact: true })
      .click();
    await tap
      .getByRole("heading", { name: "Checked out", exact: true })
      .waitFor();
    await tap.locator(".gx-nfc-duration").waitFor();
    await fits(tap, "NFC checkout success");
    await tap.screenshot({
      path: `${output}/mobile-nfc-success.png`,
      fullPage: true,
      animations: "disabled",
    });
    await tap.reload();
    await tap
      .getByText(
        "You have no open visit to check out. Ask the front desk if you missed a check-in.",
        { exact: true }
      )
      .waitFor();
    assert.equal(
      (await api(owner, "profile", { memberId: member.id })).visits.filter(
        v => !v.checkOut
      ).length,
      0
    );
    const oldIn = config.checkInUrl,
      oldOut = config.checkOutUrl;
    await ownerPage
      .getByRole("button", { name: "Rotate Check In link", exact: true })
      .click();
    dialog = ownerPage.getByRole("dialog");
    await dialog
      .getByRole("button", {
        name: "Confirm rotate Check In link",
        exact: true,
      })
      .click();
    await dialog.waitFor({ state: "hidden" });
    config = await api(owner, "nfc.configuration");
    assert.notEqual(config.checkInUrl, oldIn);
    assert.equal(config.checkOutUrl, oldOut);
    await tap.goto(base + inPath);
    await tap
      .getByRole("alert")
      .getByText(
        "This attendance link was replaced or is invalid. Use the current tag or ask the front desk.",
        { exact: true }
      )
      .waitFor();
    assert.deepEqual(
      await api(owner, "profile", { memberId: other.id }),
      otherBefore
    );
    report.checks.push(
      "Separate HTTPS tag settings and rotation work; signed-out intent survives sign-in; only confirmation writes visits; refresh/repeat and no-open checkout are safe; old tag is rejected; second member is unchanged"
    );
    assert.deepEqual(report.pageErrors, []);
    report.passed = true;
    await owner.close();
    await context.close();
    await tapContext.close();
  } finally {
    await browser.close();
    fs.writeFileSync(
      `${output}/mobile-nfc-browser-results.json`,
      JSON.stringify(report, null, 2)
    );
  }
  console.log(JSON.stringify(report, null, 2));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
