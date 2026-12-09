async page => {
  const fixtures = /*__FIXTURES__*/ null;
  if (!fixtures)
    throw Error(
      "Generate isolated fictional policy fixtures before this test."
    );
  const base = "http://localhost:4120",
    results = [],
    browser = page.context().browser();
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    }),
    p = await context.newPage();
  const key = "c".repeat(64),
    tag = base + "/attendance/tap/" + key;
  const signIn = async (member, path) => {
    await p.goto(path);
    await p.getByLabel("Username", { exact: true }).fill(member.login);
    await p.getByLabel("Password", { exact: true }).fill(member.password);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await p
      .getByText("Fictional " + member.login + " ·", { exact: false })
      .waitFor();
  };
  try {
    await signIn(fixtures[0], tag);
    if (
      !(await p
        .getByRole("button", {
          name: "Check Out · check in first",
          exact: true,
        })
        .isDisabled())
    )
      throw Error("Check Out enabled before arrival");
    await p
      .getByRole("button", { name: "Confirm NFC Check In", exact: true })
      .click();
    await p
      .getByRole("button", { name: "Confirm manual Check Out", exact: true })
      .waitFor();
    await p.goto(tag);
    await p
      .getByRole("button", { name: "Confirm NFC Check Out", exact: true })
      .waitFor();
    if (
      !(await p
        .getByRole("button", {
          name: "Check In · already checked in",
          exact: true,
        })
        .isDisabled())
    )
      throw Error("Second check-in allowed");
    let warning = "";
    p.once("dialog", async d => {
      warning = d.message();
      await d.dismiss();
    });
    await p
      .getByRole("button", { name: "Confirm NFC Check Out", exact: true })
      .click();
    if (
      !/just started|checked in/.test(warning) ||
      !/cannot check in again today/.test(warning)
    )
      throw Error("Missing early-checkout caution");
    await p
      .getByRole("button", { name: "Confirm NFC Check Out", exact: true })
      .waitFor();
    results.push(
      "One tag offers only the valid action; repeating a tap after Check In offers Check Out, and cancelling the early warning keeps the session open"
    );
    p.once("dialog", d => d.accept());
    await p
      .getByRole("button", { name: "Confirm NFC Check Out", exact: true })
      .click();
    await p
      .getByRole("button", { name: "Attendance completed today", exact: true })
      .waitFor();
    await p.goto(tag);
    await p
      .getByRole("button", { name: "Attendance completed today", exact: true })
      .waitFor();
    if (
      !(await p
        .getByRole("button", {
          name: "Attendance completed today",
          exact: true,
        })
        .isDisabled())
    )
      throw Error("Daily repeat allowed");
    results.push(
      "Confirmed early checkout completes the only daily session; reload and repeat tag opening cannot check in again"
    );
    await p.screenshot({
      path: "qa-results/072-one-session-completed.png",
      fullPage: true,
    });
    for (const [width, scale] of [
      [360, 1],
      [320, 1],
      [360, 1.5],
      [320, 2],
    ]) {
      await p.setViewportSize({ width, height: 900 });
      await p.evaluate(
        s => (document.documentElement.style.fontSize = 16 * s + "px"),
        scale
      );
      if (
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth + 2
        )
      )
        throw Error("Attendance overflow at " + width + "/" + scale);
    }
    results.push(
      "Daily-limit screen remains scrollable without horizontal overflow at 360/100%, 320/100%, 360/150%, 320/200%"
    );
  } finally {
    await context.close();
  }
  // A real encrypted outbox, with the page clock advanced instead of waiting ninety minutes.
  const offline = await browser.newContext({
      viewport: { width: 390, height: 844 },
    }),
    q = await offline.newPage(),
    original = Date.now();
  try {
    await q.clock.install({ time: new Date(original - 91 * 60000) });
    await q.goto(base + "/#/attendance");
    await q.getByLabel("Username", { exact: true }).fill(fixtures[1].login);
    await q.getByLabel("Password", { exact: true }).fill(fixtures[1].password);
    await q.getByRole("button", { name: "Sign in", exact: true }).click();
    await q
      .getByText("Fictional " + fixtures[1].login + " ·", { exact: false })
      .waitFor();
    await q.evaluate(async () => {
      await navigator.serviceWorker.ready;
      await document.fonts.ready;
    });
    await q.waitForFunction(
      async () => !!(await caches.open("mullaji-public-shell-v2")).match("/")
    );
    await offline.setOffline(true);
    await q
      .getByRole("button", { name: "Confirm manual Check In", exact: true })
      .click();
    await q
      .getByRole("heading", { name: "Waiting to upload", exact: true })
      .waitFor();
    const captured = await q.evaluate(() => new Date().toISOString());
    await q.clock.setSystemTime(new Date(original));
    await q.reload();
    await q
      .getByRole("button", { name: "Attendance completed today", exact: true })
      .waitFor();
    await q.getByText("2 saved entries.", { exact: false }).waitFor();
    const pending = await q.locator("body").innerText();
    if (!pending.includes("Automatic · 90 minutes"))
      throw Error("Automatic offline close missing");
    results.push(
      "Manual Check In works with the entire browser offline; a cold restart after ninety minutes retains a single automatic checkout and blocks another daily session"
    );
    await q.screenshot({
      path: "qa-results/072-offline-automatic-checkout.png",
      fullPage: true,
    });
    await offline.setOffline(false);
    await q.evaluate(() => dispatchEvent(new Event("online")));
    await q.waitForFunction(
      () => !document.body.innerText.includes("Waiting to upload")
    );
    const state = await (
        await offline.request.get(base + "/api/member-app/state")
      ).json(),
      visits = state.club.visits;
    if (
      visits.length !== 1 ||
      Date.parse(visits[0].checkOut) - Date.parse(visits[0].checkIn) !==
        90 * 60000 ||
      Math.abs(Date.parse(visits[0].checkIn) - Date.parse(captured)) > 10000
    )
      throw Error("Offline automatic checkout time/duplicate incorrect");
    results.push(
      "Reconnection saves exactly one visit with its original arrival and exact ninety-minute checkout"
    );
    await q.reload();
    await q
      .getByRole("button", { name: "Attendance completed today", exact: true })
      .waitFor();
    return {
      pass: results.length,
      results,
      scope:
        "Actual web UI, real fictional PostgreSQL, full network-off and accelerated page clock; no physical NFC/fingerprint claim",
    };
  } finally {
    await offline.close();
  }
}
