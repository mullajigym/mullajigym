/* Full pre-launch browser QA. Only the unique 15-member cohort on port 3002.
 * Default run never deletes. --delete-final is an independently gated phase.
 * No SQL, real accounts, production URL, physical tags or external publishing.
 */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const runtime =
  process.env.GYMFLOW_PLAYWRIGHT ||
  path.join(
    process.env.USERPROFILE,
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"
  );
const { chromium } = require(runtime);
const targetPath = ".local/prelaunch-qa/target.json";
const target = JSON.parse(fs.readFileSync(targetPath, "utf8"));
const base = target.baseUrl;
const origin = new URL(base);
const dbUrl = new URL(target.databaseUrl);
assert.equal(
  origin.origin,
  "http://127.0.0.1:3002",
  "Only the dedicated pre-launch test server is allowed."
);
assert.equal(origin.pathname, "/");
assert.ok(["127.0.0.1", "localhost"].includes(dbUrl.hostname));
assert.match(target.testDatabase, /^gymflow_qa_[a-zA-Z0-9_]+$/);
assert.equal(dbUrl.pathname, `/${target.testDatabase}`);
assert.equal(
  target.members.length,
  15,
  "Exactly 15 member accounts must be specified."
);
assert.equal(new Set(target.members.map(m => m.id)).size, 15);
assert.equal(new Set(target.members.map(m => m.accountId)).size, 15);
assert.ok(
  target.runId &&
    typeof target.marker === "string" &&
    target.marker.includes(target.runId)
);
const out = ".local/prelaunch-qa";
const screenshots = `${out}/screenshots`;
fs.mkdirSync(screenshots, { recursive: true });
const reportPath = `${out}/browser-results.json`;
const only = process.argv.find(a => a.startsWith("--only="))?.slice(7);
const deletionPhase = process.argv.includes("--delete-final");
const prior = fs.existsSync(reportPath)
  ? JSON.parse(fs.readFileSync(reportPath, "utf8"))
  : null;
const report =
  (only || deletionPhase) && prior?.runId === target.runId
    ? prior
    : {
        runId: target.runId,
        testDatabase: target.testDatabase,
        baseUrl: base,
        startedAt: new Date().toISOString(),
        scenarios: [],
        layouts: [],
        pageErrors: [],
        guardAssertions: 0,
        physicalDevices: "Not tested",
        actualHttpsHost: "Not tested",
      };
let browser, adminContext, currentPage;
const contexts = new Set();
class TargetError extends Error {}
const m = number => {
  const found = target.members.find(item => item.number === number);
  assert.ok(found, `M${number} fixture missing`);
  return found;
};
const memberId = actor => actor.accountId ?? actor.id;
const currentDay = () =>
  new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const currentMonth = () => currentDay().slice(0, 7);
const priorMonth = () => {
  const [year, month] = currentDay().split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 15)).toISOString().slice(0, 7);
};
const capturePath = value => value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const canonical = value => JSON.stringify(value);
const digest = value =>
  crypto.createHash("sha256").update(canonical(value)).digest("hex");
const ids = people => people.map(p => Number(p.id)).sort((a, b) => a - b);

async function raw(context, name, input, mutation = false) {
  return mutation
    ? context.request.post(`${base}/api/trpc/gym.${name}`, {
        data: { json: input },
      })
    : context.request.get(
        `${base}/api/trpc/gym.${name}` +
          (input === undefined
            ? ""
            : `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`)
      );
}
async function query(context, name, input) {
  const response = await raw(context, name, input);
  assert.equal(
    response.status(),
    200,
    `${name} query failed: ${await response.text()}`
  );
  return (await response.json()).result.data.json;
}
async function assertTarget(context, actor, role, allowSignedOut = false) {
  try {
    assert.equal((await query(context, "previewInfo")).gymName, target.marker);
    if (actor) {
      const session = await query(context, "session");
      if (!session && allowSignedOut) {
        /* Pre-login target is already proven. */
      } else {
        assert.equal(session?.id, memberId(actor));
        assert.equal(session?.role, role);
        if (role === "member") assert.equal(session?.memberId, actor.id);
      }
    }
    if (adminContext) {
      const people = await query(adminContext, "members");
      const deleted = new Set(target.deletedMemberIds || []);
      assert.deepEqual(
        ids(people),
        target.members
          .filter(p => !deleted.has(p.id))
          .map(p => p.id)
          .sort((a, b) => a - b)
      );
    }
    report.guardAssertions++;
  } catch (error) {
    throw new TargetError(
      `Test-target assertion failed; no dependent mutation allowed: ${error.message}`
    );
  }
}
async function mutate(context, actor, role, name, input, expectedStatus = 200) {
  await assertTarget(context, actor, role);
  const response = await raw(context, name, input, true);
  assert.equal(
    response.status(),
    expectedStatus,
    `${name} returned ${response.status()}: ${await response.text()}`
  );
  const body = await response.json();
  return expectedStatus === 200 ? body.result.data.json : body;
}
async function apiLogin(context, actor, role) {
  await assertTarget(context, null, null);
  const response = await raw(
    context,
    "login",
    { login: actor.login, password: actor.password },
    true
  );
  assert.equal(response.status(), 200, `Fictional ${role} login failed`);
  await assertTarget(context, actor, role);
}
async function denied(
  context,
  actor,
  role,
  name,
  input,
  status = 403,
  mutation = false
) {
  await assertTarget(context, actor, role);
  const response = await raw(context, name, input, mutation);
  assert.equal(
    response.status(),
    status,
    `${name} should be denied with ${status}, received ${response.status()}`
  );
  return (await response.json()).error?.json?.message || "Denied";
}
async function contextFor(
  actor,
  role,
  viewport = { width: 1440, height: 1000 }
) {
  const context = await browser.newContext({
    viewport,
    serviceWorkers: "block",
    hasTouch: viewport.width <= 700,
    isMobile: viewport.width <= 700,
  });
  contexts.add(context);
  await apiLogin(context, actor, role);
  return context;
}
async function pageFor(context) {
  const page = await context.newPage();
  currentPage = page;
  page.setDefaultTimeout(18000);
  page.on("pageerror", error => report.pageErrors.push(String(error)));
  await page.goto(base);
  return page;
}
async function uiLogin(page, context, actor, role) {
  await assertTarget(context, null, null);
  await page.getByLabel("Login", { exact: true }).fill(actor.login);
  await page.getByLabel("Password", { exact: true }).fill(actor.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator(".gx-login-panel").waitFor({ state: "hidden" });
  await assertTarget(context, actor, role);
}
async function ready(page) {
  await page.locator(".gx-workspace").waitFor();
  await page.locator(".gx-loading-inline").waitFor({ state: "hidden" });
}
async function nav(page, label) {
  if (page.viewportSize().width <= 700) {
    const more = page.getByRole("button", {
      name: "More screens",
      exact: true,
    });
    if (await more.count()) await more.click();
    else
      await page
        .getByRole("button", { name: "Open menu", exact: true })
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
  await ready(page);
}
async function fits(page, label) {
  const size = await page.evaluate(() => ({
    width: innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  assert.ok(
    size.document <= size.width && size.body <= size.width,
    `${label}: page overflow ${JSON.stringify(size)}`
  );
  report.layouts.push({
    screen: label,
    width: page.viewportSize().width,
    passed: true,
  });
}
async function touch(page) {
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
          text: el.textContent?.trim().slice(0, 40),
          width: el.getBoundingClientRect().width,
          height: el.getBoundingClientRect().height,
        }))
    );
  assert.deepEqual(tiny, [], "Visible controls need 44px touch targets");
}
function saveReport() {
  report.finishedAt = new Date().toISOString();
  report.totals = {
    passed: report.scenarios.filter(s => s.status === "Passed").length,
    failed: report.scenarios.filter(s => s.status === "Failed").length,
    layoutChecks: report.layouts.length,
    pageErrors: report.pageErrors.length,
    guardAssertions: report.guardAssertions,
  };
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
}
async function scenario(id, members, expected, run) {
  if (only && only !== id) return;
  const priorResult = report.scenarios.find(s => s.id === id);
  const result = { id, members, expected, status: "Passed", observed: null };
  try {
    result.observed = await run();
  } catch (error) {
    if (error instanceof TargetError) throw error;
    result.status = "Failed";
    result.observed = error.message;
    if (currentPage && !currentPage.isClosed())
      await currentPage
        .screenshot({
          path: `${screenshots}/issue-${capturePath(id)}.png`,
          fullPage: true,
          animations: "disabled",
        })
        .catch(() => {});
  }
  if (priorResult) {
    result.priorAttempts = [
      ...(priorResult.priorAttempts || []),
      { status: priorResult.status, observed: priorResult.observed },
    ];
    report.scenarios = report.scenarios.filter(s => s.id !== id);
  }
  report.scenarios.push(result);
  saveReport();
  console.log(`${result.status}: ${id}`);
}
async function memberProfile(context, id) {
  return query(context, "profile", { memberId: id });
}
async function openMember(page, member) {
  await nav(page, "Members");
  const back = page.getByRole("button", {
    name: "Back to members",
    exact: true,
  });
  if (await back.count()) await back.click();
  await page.getByLabel("Search members", { exact: true }).fill(member.name);
  await page
    .getByRole("button", { name: `View ${member.name}`, exact: true })
    .click();
  await page
    .getByRole("button", { name: "Archive member", exact: true })
    .waitFor();
}
async function weightEntry(page, context, member, date, kg) {
  await page.getByRole("button", { name: "Log weight", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reading date", { exact: true }).fill(date);
  await dialog.getByLabel("Body weight (kg)", { exact: true }).fill(String(kg));
  await assertTarget(context, member, "member");
  await dialog
    .getByRole("button", { name: "Save weight", exact: true })
    .click();
  await dialog.waitFor({ state: "hidden" });
}

(async () => {
  browser = await chromium.launch({
    executablePath:
      process.env.GYMFLOW_CHROME ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const ownerContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      serviceWorkers: "block",
    });
    contexts.add(ownerContext);
    await apiLogin(ownerContext, target.admin, "admin");
    adminContext = ownerContext;
    await assertTarget(adminContext, target.admin, "admin");
    if (deletionPhase) {
      assert.ok(
        prior && prior.runId === target.runId,
        "Complete the non-destructive browser pass first."
      );
      assert.equal(
        prior.scenarios.filter(s => s.status === "Failed").length,
        0,
        "Resolve prior browser failures before final deletion."
      );
      await scenario(
        "M14-marked-test-member-deletion",
        [14],
        "Deleting the marked fictional member atomically removes only M14; all other profiles, balances and totals remain correct.",
        async () => {
          const subject = m(14);
          assert.ok(
            !(target.deletedMemberIds || []).includes(subject.id),
            "M14 was already deleted; do not repeat a destructive phase."
          );
          const page = await pageFor(adminContext);
          await ready(page);
          const before = await memberProfile(adminContext, subject.id);
          const others = Object.fromEntries(
            await Promise.all(
              target.members
                .filter(p => p.id !== subject.id)
                .map(async p => [
                  p.id,
                  digest(await memberProfile(adminContext, p.id)),
                ])
            )
          );
          const metadata = await query(
            adminContext,
            "management.memberRecords",
            { memberId: subject.id }
          );
          await openMember(page, subject);
          if (!metadata.isTest) {
            await assertTarget(adminContext, target.admin, "admin");
            await page
              .getByRole("button", {
                name: "Designate member as test",
                exact: true,
              })
              .click();
            let dialog = page.getByRole("dialog");
            await dialog
              .getByLabel("Reason for test designation", { exact: true })
              .fill("Explicitly fictional 15-member pre-launch QA cohort");
            await dialog
              .getByLabel("Confirmation name", { exact: true })
              .fill(subject.name);
            await assertTarget(adminContext, target.admin, "admin");
            await dialog
              .getByRole("button", {
                name: "Confirm test designation",
                exact: true,
              })
              .click();
            await dialog.waitFor({ state: "hidden" });
          }
          const monthSet = new Set([
            currentMonth(),
            ...before.fees.payments.map(p =>
              new Date(new Date(p.paidAt).getTime() + 330 * 60_000)
                .toISOString()
                .slice(0, 7)
            ),
          ]);
          const finances = Object.fromEntries(
            await Promise.all(
              [...monthSet].map(async month => [
                month,
                await query(adminContext, "finances.summary", { month }),
              ])
            )
          );
          await assertTarget(adminContext, target.admin, "admin");
          await page
            .getByRole("button", { name: "Delete Test Member", exact: true })
            .click();
          const dialog = page.getByRole("dialog");
          await dialog
            .getByLabel("Affected records", { exact: true })
            .waitFor();
          await dialog
            .getByLabel("Confirmation name", { exact: true })
            .fill("Wrong fictional name");
          assert.equal(
            await dialog
              .getByRole("button", {
                name: "Permanently delete test member",
                exact: true,
              })
              .isEnabled(),
            false
          );
          await dialog.screenshot({
            path: `${screenshots}/M14-delete-confirmation.png`,
            animations: "disabled",
          });
          await dialog
            .getByLabel("Confirmation name", { exact: true })
            .fill(subject.name);
          await assertTarget(adminContext, target.admin, "admin");
          await dialog
            .getByRole("button", {
              name: "Permanently delete test member",
              exact: true,
            })
            .click();
          await dialog.waitFor({ state: "hidden" });
          target.deletedMemberIds = [
            ...(target.deletedMemberIds || []),
            subject.id,
          ];
          target.deletedAt = new Date().toISOString();
          fs.writeFileSync(targetPath, JSON.stringify(target, null, 2));
          await assertTarget(adminContext, target.admin, "admin");
          for (const other of target.members.filter(p => p.id !== subject.id))
            assert.equal(
              digest(await memberProfile(adminContext, other.id)),
              others[other.id],
              `M${other.number} changed during M14 deletion`
            );
          for (const month of monthSet) {
            const after = await query(adminContext, "finances.summary", {
              month,
            });
            const removed = before.fees.payments
              .filter(p =>
                new Date(new Date(p.paidAt).getTime() + 330 * 60_000)
                  .toISOString()
                  .startsWith(month)
              )
              .reduce((sum, p) => sum + p.amount, 0);
            assert.equal(after.income, finances[month].income - removed);
            assert.equal(after.expenses, finances[month].expenses);
          }
          return {
            removedMember: 14,
            remainingMembers: 14,
            allOtherProfileHashesUnchanged: true,
            removedCounts: metadata.counts,
            receiptIncomeRecalculated: true,
          };
        }
      );
    } else {
      await scenario(
        "M01-temporary-login-and-sessions",
        [1],
        "A fictional temporary login works, reload retains its session, password change revokes old sessions and old password, and the new password works.",
        async () => {
          const member = m(1),
            context = await browser.newContext({
              viewport: { width: 390, height: 844 },
              hasTouch: true,
              isMobile: true,
            });
          contexts.add(context);
          const page = await pageFor(context);
          await uiLogin(page, context, member, "member");
          await ready(page);
          await page.reload();
          await ready(page);
          await assertTarget(context, member, "member");
          const second = await contextFor(member, "member");
          await nav(page, "My profile");
          const next = `QaChanged-${target.runId.slice(-10)}!`;
          await page
            .getByLabel("Current password", { exact: true })
            .fill(member.password);
          await page.getByLabel("New password", { exact: true }).fill(next);
          await assertTarget(context, member, "member");
          await page
            .getByRole("button", { name: "Change password", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Sign in", exact: true })
            .waitFor();
          assert.equal(await query(second, "session"), null);
          const old = member.password;
          member.password = next;
          member.passwordChanged = true;
          fs.writeFileSync(targetPath, JSON.stringify(target, null, 2));
          await assertTarget(context, null, null);
          const oldAttempt = await raw(
            context,
            "login",
            { login: member.login, password: old },
            true
          );
          assert.equal(oldAttempt.status(), 401);
          await uiLogin(page, context, member, "member");
          await ready(page);
          return "Temporary login, persisted reload, all-session revocation, one benign old-password denial and new login passed.";
        }
      );
      await scenario(
        "roles-and-private-data",
        [2, 3],
        "Each role sees only its permitted navigation and server data. Members cannot access another private profile; front desk cannot read fees or weight.",
        async () => {
          const c = await contextFor(m(2), "member"),
            desk = await contextFor(target.desk, "frontdesk");
          const own = await query(c, "profile", {});
          assert.equal(own.person.id, m(2).id);
          await denied(c, m(2), "member", "profile", { memberId: m(3).id });
          await denied(c, m(2), "member", "settings");
          await denied(c, m(2), "member", "members");
          await denied(c, m(2), "member", "finances.summary", {
            month: currentMonth(),
          });
          await denied(desk, target.desk, "frontdesk", "profile", {
            memberId: m(2).id,
          });
          await denied(desk, target.desk, "frontdesk", "settings");
          await denied(desk, target.desk, "frontdesk", "payments");
          await denied(desk, target.desk, "frontdesk", "finances.summary", {
            month: currentMonth(),
          });
          const publicTraining = await query(desk, "communityTraining", {
            month: currentMonth(),
          });
          for (const p of publicTraining.members) {
            assert.equal(p.weights, undefined);
            assert.equal(p.phone, undefined);
            assert.equal(p.fees, undefined);
            for (const log of p.workouts) assert.equal(log.note, undefined);
          }
          return "M02 own profile passed; another private profile and admin routes returned expected 403. Desk private routes returned 403; community output excluded weights, fees, phones and notes.";
        }
      );
      await scenario(
        "M11-weekly-weight-and-progress",
        [11],
        "Weekly readings save through the member form, editing reuses the week, missed weeks stay blank and month change appears only with at least two readings.",
        async () => {
          const member = m(11),
            context = await contextFor(member, "member", {
              width: 390,
              height: 844,
            }),
            page = await pageFor(context);
          await ready(page);
          await nav(page, "My progress");
          const month = priorMonth();
          await page.getByLabel("Month", { exact: true }).fill(month);
          let profile = await query(context, "profile", {});
          const originalRows = profile.weights
            .filter(w => w.measuredOn.startsWith(month))
            .sort((a, b) => a.measuredOn.localeCompare(b.measuredOn));
          assert.ok(
            originalRows.length >= 2,
            "Root prepares normal monthly weigh-ins before browser phase."
          );
          const readingDate = originalRows[0].measuredOn;
          const firstCount = profile.weights.length;
          await weightEntry(page, context, member, readingDate, 75);
          await weightEntry(page, context, member, readingDate, 74.5);
          profile = await query(context, "profile", {});
          assert.equal(profile.weights.length, firstCount);
          assert.equal(
            Number(profile.weights.find(w => w.measuredOn === readingDate).kg),
            74.5
          );
          const monthRows = profile.weights
            .filter(w => w.measuredOn.startsWith(month))
            .sort((a, b) => a.measuredOn.localeCompare(b.measuredOn));
          assert.equal(monthRows.length, originalRows.length);
          const difference = Number(
            (
              Number(monthRows[monthRows.length - 1].kg) -
              Number(monthRows[0].kg)
            ).toFixed(2)
          );
          const differenceLabel = `${difference > 0 ? "+" : ""}${difference} kg`;
          await page
            .locator(".gx-stat")
            .filter({ hasText: "Monthly change" })
            .getByText(differenceLabel, { exact: true })
            .waitFor();
          const rows = page.getByRole("region", {
            name: "Weekly weigh-ins; scroll horizontally for all columns",
            exact: true,
          });
          assert.ok(
            (await rows.locator("tbody tr").count()) > originalRows.length
          );
          assert.ok((await rows.innerText()).includes("—"));
          await fits(page, "M11 weight normal state");
          await page.getByLabel("Month", { exact: true }).fill(currentMonth());
          await weightEntry(page, context, member, currentDay(), 74);
          await page
            .getByText("At least two readings needed", { exact: true })
            .waitFor();
          await page.getByLabel("Month", { exact: true }).fill("1901-01");
          await page
            .getByText("At least two readings needed", { exact: true })
            .waitFor();
          await page
            .getByText(
              "No weigh-ins in January 1901. Add a reading when you’re ready.",
              { exact: true }
            )
            .waitFor();
          await fits(page, "M11 progress empty state");
          return {
            weekEditDuplicate: false,
            monthReadings: originalRows.length,
            monthlyChangeKg: difference,
            singleReadingChangeHidden: true,
            missedWeekBlank: true,
            emptyMonth: "1901-01",
          };
        }
      );
      await scenario(
        "M12-workout-PR-and-leaderboard",
        [12, 2],
        "Member workout logging/editing updates PRs; another member can see exercise data and PRs but no private workout note or body weight.",
        async () => {
          const member = m(12),
            context = await contextFor(member, "member", {
              width: 375,
              height: 812,
            }),
            page = await pageFor(context);
          await ready(page);
          await nav(page, "My workouts");
          await page.getByLabel("Month", { exact: true }).fill(currentMonth());
          const exercise = `QA ${target.runId} bench press`,
            note = `PRIVATE-QA-NOTE-${target.runId}`;
          let profile = await query(context, "profile", {});
          let entry = profile.workouts.find(w => w.exercise === exercise);
          if (entry)
            await page
              .getByRole("row")
              .filter({ hasText: exercise })
              .getByRole("button", { name: "Edit workout", exact: true })
              .click();
          else
            await page
              .getByRole("button", { name: "Log workout", exact: true })
              .click();
          let dialog = page.getByRole("dialog");
          await dialog.getByLabel(/^Exercise/).fill(exercise);
          await dialog
            .getByLabel("Workout date", { exact: true })
            .fill(currentDay());
          await dialog.getByLabel("Sets", { exact: true }).fill("3");
          await dialog
            .getByLabel("Repetitions per set", { exact: true })
            .fill("8");
          await dialog
            .getByLabel("Weight lifted (kg)", { exact: true })
            .fill("40");
          await dialog.getByLabel("Private note", { exact: true }).fill(note);
          await fits(page, "M12 workout dialog");
          await touch(page);
          await assertTarget(context, member, "member");
          await dialog
            .getByRole("button", { name: "Save workout", exact: true })
            .click();
          await dialog.waitFor({ state: "hidden" });
          profile = await query(context, "profile", {});
          entry = profile.workouts.find(w => w.exercise === exercise);
          assert.equal(
            profile.prs.find(p => p.exercise === exercise).weightKg,
            40
          );
          await page
            .getByRole("row")
            .filter({ hasText: exercise })
            .getByRole("button", { name: "Edit workout", exact: true })
            .click();
          dialog = page.getByRole("dialog");
          await dialog
            .getByLabel("Weight lifted (kg)", { exact: true })
            .fill("45");
          await assertTarget(context, member, "member");
          await dialog
            .getByRole("button", { name: "Save workout", exact: true })
            .click();
          await dialog.waitFor({ state: "hidden" });
          profile = await query(context, "profile", {});
          assert.equal(
            profile.workouts.find(w => w.id === entry.id).weightKg,
            "45.00"
          );
          assert.equal(
            profile.prs.find(p => p.exercise === exercise).weightKg,
            45
          );
          const otherContext = await contextFor(m(2), "member", {
              width: 390,
              height: 844,
            }),
            otherPage = await pageFor(otherContext);
          await ready(otherPage);
          await nav(otherPage, "Leaderboard");
          await otherPage
            .getByRole("tab", { name: "Workouts & PRs", exact: true })
            .click();
          await otherPage
            .getByLabel("Filter community member", { exact: true })
            .selectOption(String(member.id));
          await otherPage
            .getByText(exercise, { exact: true })
            .first()
            .waitFor();
          assert.equal(
            await otherPage.getByText(note, { exact: true }).count(),
            0
          );
          const shared = await query(otherContext, "communityTraining", {
            month: currentMonth(),
          });
          const memberData = shared.members.find(p => p.memberId === member.id);
          assert.equal(
            memberData.prs.find(p => p.exercise === exercise).weightKg,
            45
          );
          assert.equal(
            memberData.workouts.find(w => w.id === entry.id).note,
            undefined
          );
          assert.equal(memberData.weights, undefined);
          await fits(otherPage, "M12 shared workout and PR phone view");
          return {
            loggedAndEditedWorkoutId: entry.id,
            prKg: 45,
            otherMemberCanSeeExercise: true,
            privateNoteAndWeightExcluded: true,
          };
        }
      );
      await scenario(
        "M13-archive-restore-history",
        [13],
        "Archive blocks member login and revokes sessions while preserving profile history; restore returns the previous active state and permits login.",
        async () => {
          const member = m(13),
            memberContext = await contextFor(member, "member"),
            page = await pageFor(adminContext);
          await ready(page);
          const before = await memberProfile(adminContext, member.id);
          await openMember(page, member);
          await assertTarget(adminContext, target.admin, "admin");
          await page
            .getByRole("button", { name: "Archive member", exact: true })
            .click();
          let dialog = page.getByRole("dialog");
          await dialog
            .getByLabel("Affected records", { exact: true })
            .waitFor();
          await assertTarget(adminContext, target.admin, "admin");
          await dialog
            .getByRole("button", { name: "Confirm archive", exact: true })
            .click();
          await dialog.waitFor({ state: "hidden" });
          await page
            .getByRole("button", { name: "Restore member", exact: true })
            .waitFor();
          assert.equal(await query(memberContext, "session"), null);
          let after = await memberProfile(adminContext, member.id);
          assert.equal(after.person.active, false);
          for (const key of ["fees", "visits", "weights", "workouts", "prs"])
            assert.deepEqual(after[key], before[key]);
          await assertTarget(memberContext, null, null);
          const blocked = await raw(
            memberContext,
            "login",
            { login: member.login, password: member.password },
            true
          );
          assert.equal(blocked.status(), 403);
          await assertTarget(adminContext, target.admin, "admin");
          await page
            .getByRole("button", { name: "Restore member", exact: true })
            .click();
          dialog = page.getByRole("dialog");
          await assertTarget(adminContext, target.admin, "admin");
          await dialog
            .getByRole("button", { name: "Confirm restore", exact: true })
            .click();
          await dialog.waitFor({ state: "hidden" });
          await page
            .getByRole("button", { name: "Archive member", exact: true })
            .waitFor();
          after = await memberProfile(adminContext, member.id);
          assert.equal(after.person.active, before.person.active);
          for (const key of ["fees", "visits", "weights", "workouts", "prs"])
            assert.deepEqual(after[key], before[key]);
          await apiLogin(memberContext, member, "member");
          return "Archive/restore UI, expected archived-login 403, session revocation and unchanged financial/attendance/training history passed.";
        }
      );
      await scenario(
        "M02-NFC-member-confirmation",
        [2],
        "Opening NFC links makes no attendance; intended action survives sign-in, explicit confirmation writes one visit, repeats/refreshes are safe, and checkout closes only the open visit.",
        async () => {
          const member = m(2),
            config = await query(adminContext, "nfc.configuration");
          assert.equal(config.configured, true);
          const inPath = new URL(config.checkInUrl).pathname,
            outPath = new URL(config.checkOutUrl).pathname;
          let profile = await memberProfile(adminContext, member.id);
          assert.equal(
            profile.visits.filter(v => !v.checkOut).length,
            0,
            "Root attendance phase must leave M02 checked out before browser phase."
          );
          const beforeCount = profile.visits.length;
          const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
            serviceWorkers: "block",
          });
          contexts.add(context);
          const page = await context.newPage();
          currentPage = page;
          page.setDefaultTimeout(18000);
          page.on("pageerror", error => report.pageErrors.push(String(error)));
          await assertTarget(context, null, null);
          await page.goto(base + inPath);
          await page.locator(".gx-nfc-login-intent").waitFor();
          assert.match(
            await page.locator(".gx-nfc-login-intent").innerText(),
            /Sign in to confirm check in/
          );
          assert.equal(
            (await memberProfile(adminContext, member.id)).visits.length,
            beforeCount
          );
          await uiLogin(page, context, member, "member");
          await page
            .getByRole("button", { name: "Confirm Check In", exact: true })
            .waitFor();
          assert.equal(new URL(page.url()).pathname, inPath);
          assert.equal(
            (await memberProfile(adminContext, member.id)).visits.length,
            beforeCount
          );
          await fits(page, "M02 NFC confirmation");
          await touch(page);
          await assertTarget(context, member, "member");
          await page
            .getByRole("button", { name: "Confirm Check In", exact: true })
            .click();
          await page
            .getByRole("heading", { name: "Checked in", exact: true })
            .waitFor();
          profile = await memberProfile(adminContext, member.id);
          assert.equal(profile.visits.length, beforeCount + 1);
          assert.equal(profile.visits.filter(v => !v.checkOut).length, 1);
          await page.reload();
          await page
            .getByText(
              "You are already checked in. Use the Check Out tag when you leave.",
              { exact: true }
            )
            .waitFor();
          assert.equal(
            (await memberProfile(adminContext, member.id)).visits.length,
            beforeCount + 1
          );
          await page.goto(base + outPath);
          await page
            .getByRole("button", { name: "Confirm Check Out", exact: true })
            .waitFor();
          assert.equal(
            (await memberProfile(adminContext, member.id)).visits.filter(
              v => !v.checkOut
            ).length,
            1
          );
          await assertTarget(context, member, "member");
          await page
            .getByRole("button", { name: "Confirm Check Out", exact: true })
            .click();
          await page
            .getByRole("heading", { name: "Checked out", exact: true })
            .waitFor();
          await page.locator(".gx-nfc-duration").waitFor();
          await fits(page, "M02 NFC checkout success");
          await page.screenshot({
            path: `${screenshots}/M02-nfc-checkout-phone.png`,
            fullPage: true,
            animations: "disabled",
          });
          await page.reload();
          await page
            .getByText(
              "You have no open visit to check out. Ask the front desk if you missed a check-in.",
              { exact: true }
            )
            .waitFor();
          profile = await memberProfile(adminContext, member.id);
          assert.equal(profile.visits.filter(v => !v.checkOut).length, 0);
          assert.equal(profile.visits.length, beforeCount + 1);
          return {
            signInIntentPreserved: true,
            openingCreatedVisit: false,
            confirmedNewVisits: 1,
            refreshCreatedDuplicate: false,
            checkoutDurationVisible: true,
          };
        }
      );
      await scenario(
        "M03-front-desk-manual-fallback",
        [3],
        "Front desk can find M03 by name/phone, check in once, see Currently In Gym, and check out; fees and weight remain unavailable.",
        async () => {
          const member = m(3),
            context = await contextFor(target.desk, "frontdesk", {
              width: 375,
              height: 812,
            }),
            page = await pageFor(context);
          await ready(page);
          const before = await memberProfile(adminContext, member.id);
          assert.equal(
            before.visits.filter(v => !v.checkOut).length,
            0,
            "Root attendance phase must leave M03 checked out."
          );
          await nav(page, "Member search");
          await page
            .getByLabel("Search attendance", { exact: true })
            .fill(member.name);
          const row = page
            .locator(".gx-floor-row")
            .filter({ hasText: member.name });
          await assertTarget(context, target.desk, "frontdesk");
          await row
            .getByRole("button", { name: "Check in", exact: true })
            .click();
          await row
            .getByRole("button", { name: "Already inside", exact: true })
            .waitFor();
          assert.equal(
            await row
              .getByRole("button", { name: "Already inside", exact: true })
              .isEnabled(),
            false
          );
          await nav(page, "Currently in gym");
          await page
            .getByLabel("Search attendance", { exact: true })
            .fill(member.name);
          await fits(page, "M03 front desk currently inside");
          const open = page
            .locator(".gx-floor-row")
            .filter({ hasText: member.name });
          await assertTarget(context, target.desk, "frontdesk");
          await open
            .getByRole("button", { name: "Check out", exact: true })
            .click();
          await page
            .getByText("No open visits match this search.", { exact: true })
            .waitFor();
          const after = await memberProfile(adminContext, member.id);
          assert.equal(after.visits.length, before.visits.length + 1);
          assert.equal(after.visits.filter(v => !v.checkOut).length, 0);
          return "Name lookup, one-open guard, occupancy and manual checkout passed through front-desk phone UI.";
        }
      );
      await scenario(
        "desktop-and-phone-screen-matrix",
        [1, 2, 3, 11, 12],
        "Admin, front-desk and member navigation/screens remain usable on desktop and simulated 320/375/390/430px phones without page overflow.",
        async () => {
          const roles = [
            {
              role: "admin",
              actor: target.admin,
              labels: [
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
              actor: target.desk,
              labels: [
                "Check-in desk",
                "Member search",
                "Currently in gym",
                "Leaderboard",
              ],
            },
            {
              role: "member",
              actor: m(12),
              labels: [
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
          let renders = 0;
          for (const role of roles) {
            const context = await contextFor(role.actor, role.role),
              page = await pageFor(context);
            await ready(page);
            for (const width of [1440, 320, 375, 390, 430]) {
              await page.setViewportSize({
                width,
                height: width === 1440 ? 1000 : 844,
              });
              for (const label of role.labels) {
                await nav(page, label);
                await fits(page, `${role.role}: ${label}`);
                if (width <= 700) await touch(page);
                if (label === "Leaderboard") {
                  await page
                    .getByRole("tab", { name: "Workouts & PRs", exact: true })
                    .click();
                  await page.getByRole("tabpanel").waitFor();
                  await page
                    .locator(".gx-loading-inline")
                    .waitFor({ state: "hidden" });
                  await fits(page, `${role.role}: shared workouts/PRs`);
                }
                if (
                  width === 390 &&
                  [
                    "My dashboard",
                    "My attendance",
                    "My fees",
                    "My progress",
                    "My workouts",
                    "Income & expenses",
                    "Member search",
                  ].includes(label)
                )
                  await page.screenshot({
                    path: `${screenshots}/${role.role}-${capturePath(label)}.png`,
                    fullPage: true,
                    animations: "disabled",
                  });
                renders++;
              }
            }
            const allowed = new Set(role.labels);
            for (const label of [
              "Members",
              "Fees & payments",
              "Settings",
              "Income & expenses",
              "My fees",
              "My progress",
            ]) {
              const count = await page
                .locator(".gf-sidebar .gf-nav")
                .getByRole("button", {
                  name: label,
                  exact: true,
                  includeHidden: true,
                })
                .count();
              assert.equal(
                count,
                allowed.has(label) ? 1 : 0,
                `${role.role} visibility: ${label}`
              );
            }
          }
          return {
            normalScreenRenders: renders,
            widths: [1440, 320, 375, 390, 430],
            roleNavigationRestricted: true,
          };
        }
      );
      await scenario(
        "navigation-dialog-and-cookie-regression",
        [12],
        "Phone navigation and dialogs trap/restore keyboard focus, zoom remains enabled, touch controls fit a short viewport, and logout invalidates only its own HTTP-only session.",
        async () => {
          const member = m(12),
            context = await contextFor(member, "member", {
              width: 320,
              height: 568,
            }),
            second = await contextFor(member, "member");
          const page = await pageFor(context);
          await ready(page);
          const cookie = (await context.cookies()).find(
            item => item.name === "gymflow_session"
          );
          assert.ok(cookie);
          assert.equal(cookie.httpOnly, true);
          assert.equal(cookie.sameSite, "Strict");
          assert.equal(
            cookie.secure,
            false,
            "Loopback QA is HTTP; HTTPS cookie behavior remains unverified."
          );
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
              await drawer
                .getByRole("button", { name: label, exact: true })
                .count(),
              1
            );
          await drawer
            .getByRole("button", { name: "Sign out", exact: true })
            .focus();
          await page.keyboard.press("Tab");
          assert.equal(
            await drawer
              .getByRole("button", { name: "Close menu", exact: true })
              .evaluate(el => el === document.activeElement),
            true
          );
          await page.keyboard.press("Shift+Tab");
          assert.equal(
            await drawer
              .getByRole("button", { name: "Sign out", exact: true })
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
          await nav(page, "My workouts");
          await page
            .getByRole("button", { name: "Log workout", exact: true })
            .click();
          const dialog = page.getByRole("dialog");
          await fits(page, "short viewport workout dialog");
          await touch(page);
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
          await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          const viewport = await page
            .locator("meta[name=viewport]")
            .getAttribute("content");
          assert.doesNotMatch(viewport, /maximum-scale|user-scalable=no/);
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "200%";
          });
          await fits(page, "200% root text sizing");
          await page.evaluate(() => {
            document.documentElement.style.fontSize = "";
          });
          await assertTarget(context, member, "member");
          await page
            .locator(".gf-topbar")
            .getByRole("button", { name: "Sign out", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Sign in", exact: true })
            .waitFor();
          assert.equal(await query(context, "session"), null);
          assert.equal((await query(second, "session")).id, member.accountId);
          return {
            drawerAllEightDestinations: true,
            drawerAndDialogFocusTraps: true,
            zoomEnabled: true,
            rootTextSizing: "200%",
            cookie: {
              httpOnly: cookie.httpOnly,
              sameSite: cookie.sameSite,
              secure: cookie.secure,
            },
            logoutCurrentSessionOnly: true,
          };
        }
      );
      await scenario(
        "settings-reports-and-empty-states",
        [1, 11, 12],
        "Settings preserve configured gym/fees and expose NFC controls; weekly reports reflect stored records; empty months/searches show honest empty states.",
        async () => {
          const context = await contextFor(target.admin, "admin"),
            page = await pageFor(context);
          await ready(page);
          const config = await query(context, "settings");
          await nav(page, "Settings");
          assert.equal(
            await page.getByLabel("Gym name", { exact: true }).inputValue(),
            target.marker
          );
          assert.equal(
            await page
              .getByLabel("One-time joining fee (₹)", { exact: true })
              .inputValue(),
            config.joiningFee === null ? "" : String(config.joiningFee / 100)
          );
          assert.equal(
            await page
              .getByLabel("Monthly membership fee (₹)", { exact: true })
              .inputValue(),
            config.monthlyFee === null ? "" : String(config.monthlyFee / 100)
          );
          await page
            .getByRole("heading", { name: "NFC attendance tags", exact: true })
            .waitFor();
          await page
            .getByLabel("Check In HTTPS link", { exact: true })
            .waitFor();
          await page
            .getByLabel("Check Out HTTPS link", { exact: true })
            .waitFor();
          await nav(page, "Reports");
          await page
            .locator(".gx-member-picker select")
            .selectOption(String(m(12).id));
          await page
            .getByRole("heading", { name: "Weekly report", exact: true })
            .waitFor();
          const profile = await memberProfile(context, m(12).id);
          const week = (() => {
            const d = new Date(currentDay() + "T12:00:00Z");
            d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
            return d.toISOString().slice(0, 10);
          })();
          const total = profile.workouts.filter(
            w => w.performedOn >= week && w.performedOn <= currentDay()
          ).length;
          await page
            .locator(".gx-stat")
            .filter({ hasText: "Exercise entries" })
            .getByText(String(total), { exact: true })
            .waitFor();
          await nav(page, "Income & expenses");
          await page.getByLabel("Month", { exact: true }).fill("1901-01");
          await page
            .getByText("No income or expenses recorded for this month.", {
              exact: true,
            })
            .waitFor();
          assert.deepEqual(
            await page.locator(".gf-finance-stats strong").allTextContents(),
            ["₹0", "₹0", "₹0"]
          );
          await nav(page, "Members");
          await page
            .getByLabel("Search members", { exact: true })
            .fill("No fictional member matches this search");
          await page
            .getByText("No members match these filters.", { exact: true })
            .waitFor();
          assert.deepEqual(await query(context, "settings"), config);
          return {
            settingsUnchanged: true,
            nfcControlsVisible: true,
            weeklyReportWorkoutEntries: total,
            emptyFinanceTotals: [0, 0, 0],
            emptyMemberSearch: true,
          };
        }
      );
      await scenario(
        "admin-test-entry-decimal-validation",
        [11, 12],
        "Admin test-entry editors accept the same valid fractional kilograms as member forms; 74.25kg weight and 40.25kg workout remain valid and savable.",
        async () => {
          const page = await pageFor(adminContext);
          await ready(page);
          const observed = [];
          for (const [number, kind, label, value] of [
            [11, "weight", "Body weight (kg)", "74.25"],
            [12, "workout", "Weight (kg)", "40.25"],
          ]) {
            const member = m(number);
            const records = await query(
              adminContext,
              "management.memberRecords",
              { memberId: member.id }
            );
            const entry = records.entries.find(
              item => item.entityType === kind
            );
            assert.ok(entry, `M${number} needs a ${kind} test entry`);
            await openMember(page, member);
            await page
              .locator(".gx-tabs")
              .getByRole("button", { name: "Manage test entries", exact: true })
              .click();
            const row = page.locator(".gm-record").filter({
              has: page.getByRole("heading", {
                name: entry.label,
                exact: true,
              }),
            });
            await row
              .getByRole("button", { name: "Edit test entry", exact: true })
              .click();
            const dialog = page.getByRole("dialog");
            const input = dialog.getByLabel(label, { exact: true });
            await input.fill(value);
            const validity = await input.evaluate(el => ({
              valid: el.validity.valid,
              stepMismatch: el.validity.stepMismatch,
              min: el.min,
              max: el.max,
              step: el.step,
              value: el.value,
            }));
            observed.push({
              member: number,
              kind,
              entryId: entry.entityId,
              ...validity,
            });
            await dialog.screenshot({
              path: `${screenshots}/M${number}-admin-decimal-${validity.valid ? "valid" : "mismatch"}.png`,
              animations: "disabled",
            });
            if (
              process.argv.includes("--save-decimal-editors") &&
              validity.valid
            ) {
              await assertTarget(adminContext, target.admin, "admin");
              await dialog
                .getByRole("button", { name: "Save test entry", exact: true })
                .click();
              await dialog.waitFor({ state: "hidden" });
              const after = await query(
                adminContext,
                "management.memberRecords",
                { memberId: member.id }
              );
              const saved = after.entries.find(
                e => e.entityId === entry.entityId && e.entityType === kind
              );
              assert.equal(
                Number(saved.data[kind === "weight" ? "kg" : "weightKg"]),
                Number(value)
              );
            } else
              await dialog
                .getByRole("button", { name: "Cancel", exact: true })
                .click();
          }
          fs.writeFileSync(
            `${out}/admin-decimal-editor-evidence.json`,
            JSON.stringify(observed, null, 2)
          );
          assert.equal(
            observed.every(item => item.valid),
            true,
            `Valid quarter-kilogram values rejected: ${JSON.stringify(observed)}`
          );
          return {
            editors: observed,
            saved: process.argv.includes("--save-decimal-editors"),
          };
        }
      );
      report.nonDestructiveCompleted = true;
    }
    assert.deepEqual(report.pageErrors, [], "Unexpected browser page errors");
    saveReport();
    console.log(
      JSON.stringify(
        {
          runId: report.runId,
          totals: report.totals,
          nonDestructiveCompleted: report.nonDestructiveCompleted,
          deletionPhase,
        },
        null,
        2
      )
    );
    if (report.totals.failed) process.exitCode = 1;
  } finally {
    for (const context of contexts) await context.close().catch(() => {});
    await browser?.close();
    saveReport();
  }
})().catch(error => {
  report.fatalError = error.message;
  saveReport();
  console.error(error);
  process.exitCode = 1;
});
