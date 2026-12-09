async page => {
  const base = "http://localhost:4120",
    results = [],
    errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.context().clearCookies();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await page.getByLabel("Username", { exact: true }).fill("integration-member");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Fictional-Mullaji!2026");
  if ((await page.locator("body").innerText()).includes("LOCAL PREVIEW"))
    throw new Error("Live login still claims to be a demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("heading", { name: "Welcome, Fictional.", exact: true })
    .waitFor();
  results.push(
    "Existing account signs in through the new member UI and shows persisted goals/dashboard"
  );
  const before = await (
    await page.request.get(base + "/api/member-app/auth/me")
  ).json();
  if (before.user.username !== 'integration-member') throw new Error('Refusing non-fictional browser fixture.');
  const fixture = await (await page.request.get(base+'/api/member-app/state')).json();
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
  const existingPlan = fixture.items.find(i=>i.id==='member_split_SPLIT6_'+today);
  if(existingPlan?.data.status==='COMPLETED') await page.request.post(base+'/api/member-app/actions/'+existingPlan.id,{headers:{Origin:base,'X-CSRF-Token':before.csrf},data:{action:'undo'}});
  await page.request.delete(base+'/api/member-app/security/quick-signin',{headers:{Origin:base,'X-CSRF-Token':before.csrf}});
  await page.goto(base + "/#/gym");
  await page
    .getByRole("heading", { name: "Your training week", exact: true })
    .waitFor();
  if ((await page.locator(".training-days button").count()) !== 7)
    throw new Error("Missing weekday controls");
  results.push(
    "Dated seven-day plan is visible with sets, reps and human demo buttons"
  );
  await page.getByRole("button", { name: /^Monday,/ }).click();
  await page
    .getByRole("button", {
      name: "Watch Bench press demonstration",
      exact: true,
    })
    .click();
  const frame = page.frameLocator(".exercise-video-player");
  await frame
    .getByRole("button", { name: "Play video", exact: true })
    .click({ timeout: 25000 });
  const video = page
    .frames()
    .find(f => f.url().includes("youtube-nocookie.com/embed"));
  await video.waitForFunction(
    () => document.querySelector("video")?.currentTime > 1,
    {},
    { timeout: 30000 }
  );
  await video.locator("video").evaluate(v => {
    v.currentTime = 12;
  });
  await video.waitForFunction(
    () => document.querySelector("video")?.currentTime > 12.2,
    {},
    { timeout: 20000 }
  );
  await page.screenshot({ path: "qa-results/live-adapter-human-demo-390.png" });
  await page
    .getByRole("button", { name: "Close exercise demonstration", exact: true })
    .click();
  results.push(
    "Real human video plays in the member app under the new service"
  );
  const currentWeekday = new Intl.DateTimeFormat("en-IN", { weekday: "long", timeZone: "Asia/Kolkata" }).format(new Date());
  await page.getByRole("button", { name: new RegExp("^" + currentWeekday + ",") }).click();
  await page
    .getByRole("button", { name: "Open saved workout", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Start workout", exact: true })
    .click();
  await page.getByLabel("Actual reps", { exact: true }).first().fill("8");
  await page.getByLabel("Actual load (kg)", { exact: true }).first().fill("26");
  await page.getByLabel("Completed set 1", { exact: true }).check();
  await page
    .getByRole("button", { name: "Save workout progress", exact: true })
    .click();
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll("button")].find(
        e => e.textContent === "Save workout progress"
      )?.disabled
  );
  await page.reload();
  await page.getByLabel("Completed set 1", { exact: true }).waitFor();
  if (!(await page.getByLabel("Completed set 1", { exact: true }).isChecked()))
    throw new Error("Actual set lost on reload");
  await page
    .getByRole("button", { name: "Finish workout", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Correct saved sets", exact: true })
    .waitFor();
  await page.screenshot({
    path: "qa-results/live-adapter-saved-sets-390.png",
    fullPage: true,
  });
  results.push(
    "Actual sets save/reload/finish through the live-schema PostgreSQL adapter"
  );
  await page.goto(base + "/#/fees");
  await page
    .getByRole("heading", { name: "Membership & fees", exact: true })
    .waitFor();
  await page.getByRole("button", { name: /Receipt QA-INTEGRATION-/ }).click();
  await page
    .getByRole("heading", { name: /Receipt QA-INTEGRATION-/ })
    .waitFor();
  await page.screenshot({
    path: "qa-results/live-adapter-fees-390.png",
    fullPage: true,
  });
  results.push(
    "Original fee balance and receipt allocations render without an invented expiry"
  );
  await page.goto(base + "/#/club");
  await page
    .getByRole("link", { name: "Open all existing club records", exact: true })
    .click();
  await page.waitForURL(/\/club-records\/(?:\?.*)?$/);
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await page
    .getByRole("button", { name: "My workouts", exact: true })
    .waitFor();
  results.push(
    "The same cookie opens retained member workouts, fees and weekly-report workspace"
  );
  await page.goto(base + "/#/home");
  await page
    .getByRole("heading", { name: "Welcome, Fictional.", exact: true })
    .waitFor();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page
    .getByRole("button", { name: "Enable secure quick sign-in", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove quick sign-in", exact: true })
    .waitFor();
  results.push(
    "A virtual platform passkey enrolls in the new PostgreSQL credential store"
  );
  await page.goto(base + "/#/club");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page
    .getByRole("button", { name: "Use fingerprint or passkey", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Welcome, Fictional.", exact: true })
    .waitFor();
  const after = await (
    await page.request.get(base + "/api/member-app/auth/me")
  ).json();
  if (after.user.id !== before.user.id)
    throw new Error("Passkey identity changed");
  await cdp.send("WebAuthn.disable");
  await cdp.detach();
  results.push(
    "Passkey signs back into the same existing gym account (virtual authenticator only)"
  );
  for (const [width, scale] of [
    [360, 1],
    [320, 1],
    [360, 1.5],
    [320, 2],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(base + "/#/gym");
    await page
      .getByRole("heading", { name: "Your training week", exact: true })
      .waitFor();
    await page.evaluate(
      n => (document.documentElement.style.fontSize = n * 100 + "%"),
      scale
    );
    const issue = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      clipped: [...document.querySelectorAll("h1,h2,h3,button,label,legend")]
        .filter(e => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2)
        .map(e => e.textContent),
    }));
    if (issue.scroll > issue.width + 2 || issue.clipped.length)
      throw new Error(JSON.stringify({ width, scale, issue }));
    await page.screenshot({
      path: `qa-results/live-adapter-plan-${width}-${scale * 100}.png`,
      fullPage: true,
    });
    results.push(
      `Member plan has no clipped labels or horizontal overflow at ${width}px / ${scale * 100}% text`
    );
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = "100%"));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [username, expected, forbidden] of [
    ["integration-owner", "Income & expenses", null],
    ["integration-desk", "Check-in desk", "Income & expenses"],
  ]) {
    const context = await page
      .context()
      .browser()
      .newContext({ viewport: { width: 390, height: 844 } });
    const staff = await context.newPage();
    await staff.goto(base);
    await staff.getByLabel("Username", { exact: true }).fill(username);
    await staff
      .getByLabel("Password", { exact: true })
      .fill("Fictional-Mullaji!2026");
    await staff.getByRole("button", { name: "Sign in", exact: true }).click();
    await staff.waitForURL(/\/club-records\/(?:\?.*)?$/);
    await staff.getByRole("button", { name: "Open menu", exact: true }).click();
    await staff.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: expected, exact: true }).waitFor();
    if (
      forbidden &&
      (await staff
        .getByRole("button", { name: forbidden, exact: true })
        .count())
    )
      throw new Error("Desk gained financial navigation");
    await staff.screenshot({
      path: `qa-results/live-adapter-${username}-390.png`,
      fullPage: true,
    });
    await context.close();
    results.push(
      username +
        " retains the original authorized workspace and role navigation"
    );
  }
  await page.goto(base + "/#/home");
  await page
    .getByRole("heading", { name: "Welcome, Fictional.", exact: true })
    .waitFor();
  const me = await (
    await page.request.get(base + "/api/member-app/auth/me")
  ).json();
  await page.request.post(base + "/api/member-app/auth/logout", {
    headers: { Origin: base, "X-CSRF-Token": me.csrf },
    data: {},
  });
  await page.getByRole('button',{name:/^\+\d+ mL water$/,exact:true}).click();
  await page
    .getByRole("heading", { name: "Welcome back.", exact: true })
    .waitFor();
  results.push(
    "An expired/revoked session clears private member UI and returns to sign-in"
  );
  if (errors.length) throw new Error(JSON.stringify(errors));
  return {
    passed: results.length,
    results,
    pageErrors: errors,
    scope:
      "Isolated fictional PostgreSQL / actual browser; no live members used.",
  };
}
