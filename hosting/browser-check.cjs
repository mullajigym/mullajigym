const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const target = JSON.parse(
  fs.readFileSync(".local/hosting-qa/target.json", "utf8")
);
const member = JSON.parse(
  fs.readFileSync(".local/hosting-qa/member-preview.json", "utf8")
);
const base = "http://127.0.0.1:3004";
const actors = [
  {
    role: "admin",
    login: target.adminLogin,
    password: target.adminPassword,
    pages: [
      "Overview",
      "Members",
      "Fees & payments",
      "Attendance",
      "Training & progress",
      "Leaderboard",
      "Income & expenses",
      "Reports",
      "Settings",
    ],
  },
  {
    role: "frontdesk",
    login: target.deskLogin,
    password: target.deskPassword,
    pages: [
      "Check-in desk",
      "Member search",
      "Currently in gym",
      "Leaderboard",
    ],
  },
  {
    role: "member",
    ...member,
    pages: [
      "My dashboard",
      "My attendance",
      "My fees",
      "My progress",
      "My workouts",
      "Weekly reports",
      "Leaderboard",
      "My profile",
    ],
  },
];
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  const results = [];
  for (const actor of actors) {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const responses = [];
    page.on("response", r => {
      if (r.url().includes("/api/trpc") && r.status() >= 500)
        responses.push(r.status());
    });
    await page.goto(base);
    await page.getByLabel("Login", { exact: true }).fill(actor.login);
    await page.getByLabel("Password", { exact: true }).fill(actor.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .locator(".gf-topbar")
      .getByRole("button", { name: "Sign out", exact: true })
      .waitFor();
    for (const width of [320, 390, 430, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const name of actor.pages) {
        if (width <= 700) {
          await page
            .getByRole("button", { name: "Open menu", exact: true })
            .click();
          await page
            .getByRole("dialog", { name: "Workspace navigation" })
            .getByRole("button", { name, exact: true })
            .click();
        } else
          await page
            .getByRole("navigation", { name: "Main navigation" })
            .getByRole("button", { name, exact: true })
            .click();
        await page.waitForTimeout(180);
        await page
          .locator(".gx-loading")
          .waitFor({ state: "hidden" })
          .catch(() => {});
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth
          ),
          actor.role + " " + name + " overflow " + width
        );
        assert.equal(
          await page.locator(".gx-error").count(),
          0,
          actor.role + " " + name + " API error"
        );
      }
      await page.screenshot({
        path: `.local/hosting-qa/${actor.role}-${width}.png`,
        fullPage: true,
      });
    }
    if (actor.role === "member") {
      if (page.viewportSize().width > 700)
        await page
          .getByRole("navigation", { name: "Main navigation" })
          .getByRole("button", { name: "My progress", exact: true })
          .click();
      assert(await page.getByText("+37.5%", { exact: true }).isVisible());
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(responses, []);
    const cookies = await ctx.cookies();
    assert(
      cookies.some(
        c =>
          c.name === "gymflow_session" && c.httpOnly && c.sameSite === "Strict"
      )
    );
    await page.reload();
    await page
      .locator(".gf-topbar")
      .getByRole("button", { name: "Sign out", exact: true })
      .waitFor();
    await page
      .locator(".gf-topbar")
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    results.push({
      role: actor.role,
      screens: actor.pages.length,
      viewports: [320, 390, 430, 1440],
      errors: 0,
    });
    console.log(
      "PASS " +
        actor.role +
        " sign-in, session/reload/logout, navigation and " +
        actor.pages.length +
        " screens at four sizes"
    );
    await ctx.close();
  }
  fs.writeFileSync(
    ".local/hosting-qa/browser-result.json",
    JSON.stringify(results, null, 2)
  );
  await browser.close();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
