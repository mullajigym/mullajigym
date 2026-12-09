async page => {
  const member = /*__FIXTURE__*/ null;
  if (!member)
    throw Error(
      "Use a fresh fictional policy member fixture; daily attendance cannot be reset by this test."
    );
  const actualNow = Date.now();
  const base = "http://localhost:4120/qa-native/index.html",
    results = [],
    context = await page
      .context()
      .browser()
      .newContext({ viewport: { width: 390, height: 844 } }),
    p = await context.newPage();
  let blocked = 0;
  await p.addInitScript(() =>
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => sessionStorage.getItem("qa-offline") !== "1",
    })
  );
  try {
    await p.clock.install({ time: new Date(actualNow - 91 * 60000) });
    await p.goto(base);
    await p.getByLabel("Username", { exact: true }).fill(member.login);
    await p.getByLabel("Password", { exact: true }).fill(member.password);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
    await p
      .getByRole("heading", { name: "Use fingerprint next time", exact: true })
      .waitFor();
    await p
      .getByRole("button", { name: "Enable fingerprint", exact: true })
      .click();
    await p.getByText("Your daily targets", { exact: true }).waitFor();
    await p.goto(base + "#/attendance");
    await p
      .getByRole("heading", { name: "Check in your way", exact: true })
      .waitFor();
    if (
      await p
        .getByRole("button", { name: "Confirm manual Check Out", exact: true })
        .count()
    ) {
      await p
        .getByRole("button", { name: "Confirm manual Check Out", exact: true })
        .click();
      await p
        .getByRole("button", { name: "Confirm manual Check In", exact: true })
        .waitFor();
    }
    await p
      .getByRole("button", { name: "Sign out of this account", exact: true })
      .click();
    await p.getByLabel("Username", { exact: true }).waitFor();
    // Age only the fictional verification timestamp; real events retain their actual capture time.
    await p.evaluate(async () => {
      const owner = localStorage.getItem("mullaji-attendance-last-owner-v1"),
        db = await new Promise(ok => {
          const r = indexedDB.open("mullaji-attendance-v1", 1);
          r.onsuccess = () => ok(r.result);
        }),
        row = await new Promise(ok => {
          const r = db
            .transaction("accounts")
            .objectStore("accounts")
            .get(owner);
          r.onsuccess = () => ok(r.result);
        });
      const value = JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(
            {
              name: "AES-GCM",
              iv: row.iv,
              additionalData: new TextEncoder().encode(owner),
            },
            row.key,
            row.encrypted
          )
        )
      );
      value.verifiedAt = Date.now() - 20 * 3600000;
      delete value.offlineUntil;
      const iv = crypto.getRandomValues(new Uint8Array(12)),
        encrypted = await crypto.subtle.encrypt(
          {
            name: "AES-GCM",
            iv,
            additionalData: new TextEncoder().encode(owner),
          },
          row.key,
          new TextEncoder().encode(JSON.stringify(value))
        );
      await new Promise((ok, no) => {
        const tx = db.transaction("accounts", "readwrite");
        tx.objectStore("accounts").put({ ...row, iv, encrypted });
        tx.oncomplete = () => ok();
        tx.onerror = () => no(tx.error);
      });
      db.close();
      sessionStorage.setItem("qa-offline", "1");
    });
    await p.route("**/api/**", route => {
      blocked++;
      return route.abort();
    });
    await p.reload();
    await p.getByLabel("Username", { exact: true }).waitFor();
    await p
      .getByRole("button", { name: "Use fingerprint or passkey", exact: true })
      .click();
    await p.getByText("Offline attendance mode.", { exact: false }).waitFor();
    if (blocked)
      throw Error("Offline fingerprint attempted server authentication");
    results.push(
      "After explicit sign-out, one protected fingerprint unlock opens saved attendance offline even beyond the unprotected twelve-hour window"
    );
    await p
      .getByRole("button", { name: "Confirm manual Check In", exact: true })
      .click();
    await p
      .getByRole("heading", { name: "Waiting to upload", exact: true })
      .waitFor();
    const capture = await p.evaluate(async () => {
      const owner = localStorage.getItem("mullaji-attendance-active-v1"),
        db = await new Promise(ok => {
          const r = indexedDB.open("mullaji-attendance-v1", 1);
          r.onsuccess = () => ok(r.result);
        }),
        row = await new Promise(ok => {
          const r = db
            .transaction("accounts")
            .objectStore("accounts")
            .get(owner);
          r.onsuccess = () => ok(r.result);
        });
      const value = JSON.parse(
        new TextDecoder().decode(
          await crypto.subtle.decrypt(
            {
              name: "AES-GCM",
              iv: row.iv,
              additionalData: new TextEncoder().encode(owner),
            },
            row.key,
            row.encrypted
          )
        )
      );
      db.close();
      return value.queue[0].event.recordedAt;
    });
    await p.clock.setSystemTime(new Date(actualNow));
    await p.reload();
    await p
      .getByRole("heading", { name: "Waiting to upload", exact: true })
      .waitFor();
    await p
      .getByRole("button", { name: "Attendance completed today", exact: true })
      .waitFor();
    await p.getByText("2 saved entries.", { exact: false }).waitFor();
    if (blocked) throw Error("Offline restart contacted the API");
    results.push(
      "A second offline restart after ninety minutes retains arrival and automatic checkout, blocks another daily session and opens only attendance"
    );
    await p.screenshot({
      path: "qa-results/072-native-offline-fingerprint-simulated.png",
      fullPage: true,
    });
    await p.unroute("**/api/**");
    await p.evaluate(() => {
      sessionStorage.removeItem("qa-offline");
      dispatchEvent(new Event("online"));
    });
    await p.locator(".mobile-top").waitFor();
    await p.waitForFunction(
      async at => {
        const s = await fetch("/api/member-app/state").then(r => r.json());
        return s.club?.visits.some(v => v.checkIn === at);
      },
      capture,
      { polling: 500, timeout: 30000 }
    );
    const after = await (
      await context.request.get("http://localhost:4120/api/member-app/state")
    ).json();
    if (
      after.club.visits.filter(v => v.checkIn === capture).length !== 1 ||
      Date.parse(after.club.visits[0].checkOut) - Date.parse(capture) !==
        90 * 60000
    )
      throw Error("Offline fingerprint attendance time/duplicate incorrect");
    results.push(
      "Reconnect restores a real server session and uploads one visit with the exact ninety-minute checkout"
    );
    return {
      pass: results.length,
      results,
      scope:
        "Actual compiled native UI with labeled simulated SDK; all API traffic disabled during offline stages, bundled UI supplied locally; real fictional database, not physical biometric hardware",
    };
  } finally {
    await context.close();
  }
}
