async page => {
  const base = "http://localhost:4120",
    results = [];
  await page.setViewportSize({width:390,height:844});
  await page.context().setOffline(false);
  await page.goto(base + "/#/attendance");
  await page.reload();
  await page.locator(".auth-form-wrap,.mobile-top").first().waitFor();
  if (await page.getByLabel("Username", { exact: true }).count()) {
    await page
      .getByLabel("Username", { exact: true })
      .fill("integration-member");
    await page
      .getByLabel("Password", { exact: true })
      .fill("Fictional-Mullaji!2026");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  }
  await page.locator('.mobile-top').waitFor();
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
  });
  await page.waitForFunction(
    async () => !!(await caches.open("mullaji-public-shell-v2")).match("/")
  );
  const before = await (
    await page.request.get(base + "/api/member-app/state")
  ).json();
  const auth = await (
    await page.request.get(base + "/api/member-app/auth/me")
  ).json();
  if (auth.user.username !== "integration-member")
    throw new Error("Fictional fixture only.");
  if (
    await page
      .getByRole("button", { name: "Confirm manual Check Out", exact: true })
      .count()
  ) {
    await page
      .getByRole("button", { name: "Confirm manual Check Out", exact: true })
      .click();
  }
  await page
    .getByRole("button", { name: "Confirm manual Check In", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Scan NFC tag", exact: true }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: "NFC scanning is unavailable" })
    .waitFor();
  results.push(
    "Visible scanner reports unsupported desktop hardware without recording attendance"
  );
  for (const [width, scale] of [
    [360, 1],
    [320, 1],
    [360, 1.5],
    [320, 2],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(
      n => (document.documentElement.style.fontSize = n * 100 + "%"),
      scale
    );
    const issue = await page.evaluate(() => ({
      width: innerWidth,
      scroll: document.documentElement.scrollWidth,
      clipped: [...document.querySelectorAll("h1,h2,button")]
        .filter(e => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2)
        .map(e => e.textContent),
    }));
    if (issue.scroll > issue.width + 2 || issue.clipped.length)
      throw new Error(JSON.stringify({ width, scale, issue }));
    await page.screenshot({
      path: `qa-results/attendance-${width}-${scale * 100}.png`,
      fullPage: true,
    });
    results.push(
      `Attendance controls wrap without clipping at ${width}px / ${scale * 100}% text`
    );
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = "100%"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().setOffline(true);
  await page
    .getByRole("button", { name: "Confirm manual Check In", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Waiting to upload", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Confirm manual Check Out", exact: true })
    .waitFor();
  results.push(
    "Offline manual arrival persists before any network request and changes the next action to check-out"
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Confirm manual Check Out", exact: true })
    .waitFor();
  await page.getByText("Offline attendance mode.", { exact: false }).waitFor();
  results.push(
    "Cold offline reload restores the public shell and the same account's encrypted pending attendance"
  );
  await page.evaluate(() => {
    window.NDEFReader = class extends EventTarget {
      async scan() {
        setTimeout(() => {
          const event = new Event("reading");
          event.message = {
            records: [
              {
                recordType: "url",
                data: new DataView(
                  new TextEncoder().encode(
                    "mullajimember://attendance/tap/" + "c".repeat(64)
                  ).buffer
                ),
              },
            ],
          };
          this.dispatchEvent(event);
        }, 100);
      }
    };
  });
  await page.getByRole("button", { name: "Scan NFC tag", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm NFC Check Out", exact: true })
    .waitFor();
  if (await page.getByText("2 saved entries.", { exact: false }).count())
    throw new Error("Scan alone recorded a visit.");
  await page
    .getByRole("button", { name: "Confirm NFC Check Out", exact: true })
    .click();
  await page.getByText("2 saved entries.", { exact: false }).waitFor();
  await page.screenshot({
    path: "qa-results/attendance-offline-pending.png",
    fullPage: true,
  });
  results.push(
    "Synthetic Web NFC tag requires explicit confirmation and queues the matching offline departure (hardware not tested)"
  );
  await page.context().setOffline(false);
  await page.waitForFunction(
    () => !document.body.innerText.includes("Waiting to upload"),
    { timeout: 30000 }
  );
  await page
    .getByRole("button", { name: "Confirm manual Check In", exact: true })
    .waitFor();
  const after = await (
    await page.request.get(base + "/api/member-app/state")
  ).json();
  if (
    after.club.visits.length !== before.club.visits.length + 1 ||
    after.club.visits.some(v => !v.checkOut)
  )
    throw new Error(
      "Offline attendance did not upload as one completed visit."
    );
  results.push(
    "Reconnection automatically uploads both captured events as exactly one closed club visit"
  );
  await page.reload();
  const repeated = await (
    await page.request.get(base + "/api/member-app/state")
  ).json();
  if (repeated.club.visits.length !== after.club.visits.length)
    throw new Error("Reload duplicated attendance.");
  const cacheLeaks = await page.evaluate(async () =>
    (
      await Promise.all(
        (await caches.keys()).map(async key =>
          (await (await caches.open(key)).keys()).map(r => r.url)
        )
      )
    )
      .flat()
      .filter(url => url.includes("/api/") || url.includes("/club-records/"))
  );
  if (cacheLeaks.length)
    throw new Error("Private response entered public cache.");
  results.push(
    "Reload does not duplicate attendance; service-worker caches contain no API or retained-workspace responses"
  );
  await page.screenshot({
    path: "qa-results/attendance-synced.png",
    fullPage: true,
  });
  return { pass: results.length, results };
}
