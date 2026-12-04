// Browser integration test only. No cloud origins, production records or tags.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { Pool } from "pg";
import worker from "./cloudflare-worker.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const artifacts = ".local/fresh-compatibility";
const target = JSON.parse(await readFile(`${artifacts}/target.json`, "utf8"));
const databaseUrl = new URL(target.databaseUrl);
if (
  !["postgres:", "postgresql:"].includes(databaseUrl.protocol) ||
  databaseUrl.hostname !== "127.0.0.1" ||
  databaseUrl.port !== "5439" ||
  !/^gymflow_fresh_test_[a-z0-9_]+$/.test(databaseUrl.pathname.slice(1))
)
  throw Error("Refused non-isolated proxy/browser database target.");
for (const key of [
  "marker",
  "adminLogin",
  "adminPassword",
  "deskLogin",
  "deskPassword",
  "memberLogin",
  "memberPassword",
])
  assert(target[key], `Missing fictional fixture field: ${key}`);

const frontend = "https://gymflow-test.invalid";
const upstream = "https://api.gymflow-test.invalid";
const localBackend = "http://127.0.0.1:3006";
const assetRoot = path.resolve("dist/public");
const safeMessage =
  "The gym service is temporarily unavailable. Please try again or contact the administrator.";
const realFetch = globalThis.fetch;
const checks = [];
const routeErrors = [];
const requestOrigins = new Set();
let backend;
let browser;
let backendLogs = "";
let upstreamCalls = 0;
const pool = new Pool({ connectionString: target.databaseUrl, max: 1 });
const record = text => {
  checks.push(text);
  console.log(`PASS ${text}`);
};
async function assertTarget() {
  const {
    rows: [row],
  } = await pool.query(
    "SELECT current_database() AS name, inet_server_addr() AS host, inet_server_port() AS port, (SELECT gym_name FROM gym_settings WHERE id=1) AS marker"
  );
  assert.equal(row.name, databaseUrl.pathname.slice(1));
  assert.equal(row.host, "127.0.0.1");
  assert.equal(row.port, 5439);
  assert.equal(row.marker, target.marker);
}
async function stopBackend() {
  if (!backend) return;
  const process = backend;
  backend = undefined;
  if (process.exitCode !== null) return;
  const ended = new Promise(resolve => process.once("exit", resolve));
  process.kill();
  await Promise.race([
    ended,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(Error("Owned test backend failed to stop.")),
        5000
      )
    ),
  ]);
}
async function startBackend(url, expectedHealth) {
  await stopBackend();
  backend = spawn(process.execPath, ["dist/postgres/index.js"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      DATABASE_URL: url,
      NODE_ENV: "production",
      PORT: "3006",
      HOST: "127.0.0.1",
      API_ONLY: "1",
      TRUST_PROXY: "1",
      APP_ORIGIN: frontend,
      TZ: "UTC",
      GYMFLOW_LOCAL_PREVIEW: "0",
      GYMFLOW_ISOLATED_TEST_ENV: "0",
    },
  });
  backend.stdout.on("data", bytes => (backendLogs += bytes.toString()));
  backend.stderr.on("data", bytes => (backendLogs += bytes.toString()));
  for (let attempt = 0; attempt < 50; attempt++) {
    if (backend.exitCode !== null)
      throw Error(`Owned test backend exited with ${backend.exitCode}.`);
    try {
      const response = await realFetch(`${localBackend}/api/health`);
      if (response.status === expectedHealth) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw Error(`Owned test backend did not return health ${expectedHealth}.`);
}

// Translate ONLY the Worker's fixed fictional API origin to our owned local
// backend. No test request can accidentally reach Render, Neon or Cloudflare.
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : new Request(input, init);
  const url = new URL(request.url);
  assert.equal(url.origin, upstream, "Unexpected Worker upstream origin.");
  upstreamCalls++;
  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Proto", "https");
  return realFetch(
    new Request(new URL(url.pathname + url.search, localBackend), {
      method: request.method,
      headers,
      body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
      duplex: "half",
      redirect: "manual",
    })
  );
};
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
const env = {
  API_ORIGIN: upstream,
  ASSETS: {
    async fetch(request) {
      const url = new URL(request.url);
      const file = path.resolve(
        assetRoot,
        "." +
          decodeURIComponent(
            url.pathname === "/" ? "/index.html" : url.pathname
          )
      );
      if (!file.startsWith(assetRoot + path.sep))
        return new Response("Not found", { status: 404 });
      try {
        return new Response(
          request.method === "HEAD" ? null : await readFile(file),
          {
            headers: {
              "Content-Type":
                mime[path.extname(file)] || "application/octet-stream",
            },
          }
        );
      } catch {
        return new Response("Not found", { status: 404 });
      }
    },
  },
};
async function routeBrowser(route) {
  const request = route.request();
  const url = new URL(request.url());
  requestOrigins.add(url.origin);
  // The existing UI imports Google fonts. Empty local CSS prevents any external
  // connection; fonts are not relevant to database/proxy compatibility.
  if (url.origin !== frontend) {
    if (url.hostname === "fonts.googleapis.com")
      return route.fulfill({ status: 200, contentType: "text/css", body: "" });
    return route.fulfill({
      status: 404,
      body: "External connection disabled in isolated test.",
    });
  }
  try {
    const response = await worker.fetch(
      new Request(request.url(), {
        method: request.method(),
        headers: await request.allHeaders(),
        body: ["GET", "HEAD"].includes(request.method())
          ? undefined
          : request.postDataBuffer(),
      }),
      env
    );
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  } catch (error) {
    routeErrors.push(error.message);
    await route.fulfill({
      status: 500,
      body: "Isolated route harness failed.",
    });
  }
}
async function navigate(page, label, width) {
  if (width <= 700) {
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await page
      .getByRole("dialog", { name: "Workspace navigation" })
      .getByRole("button", { name: label, exact: true })
      .click();
  } else {
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("button", { name: label, exact: true })
      .click();
  }
  await page.locator(".gx-loading").first().waitFor({ state: "hidden" });
  await page.waitForTimeout(150);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    ),
    `Page overflow: ${label} at ${width}px.`
  );
  assert.equal(await page.getByText(safeMessage, { exact: true }).count(), 0);
}
try {
  await mkdir(artifacts, { recursive: true });
  await assertTarget();
  await startBackend(target.databaseUrl, 200);
  record(
    "Asserted isolated fresh database; latest PostgreSQL backend reports ready"
  );
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  const actors = [
    {
      role: "admin",
      login: target.adminLogin,
      password: target.adminPassword,
      pages: [
        "Members",
        "Fees & payments",
        "Attendance",
        "Income & expenses",
        "Settings",
      ],
    },
    {
      role: "frontdesk",
      login: target.deskLogin,
      password: target.deskPassword,
      pages: ["Member search", "Currently in gym", "Leaderboard"],
    },
    {
      role: "member",
      login: target.memberLogin,
      password: target.memberPassword,
      pages: [
        "My attendance",
        "My fees",
        "My progress",
        "My workouts",
        "Leaderboard",
      ],
    },
  ];
  for (const actor of actors) {
    for (const width of [390, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        isMobile: width <= 700,
        hasTouch: width <= 700,
      });
      await context.route("**/*", routeBrowser);
      const page = await context.newPage();
      const errors = [];
      const apiErrors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("response", response => {
        if (
          response.url().startsWith(`${frontend}/api/`) &&
          response.status() >= 500
        )
          apiErrors.push(response.status());
      });
      await page.goto(frontend);
      await page.getByLabel("Login", { exact: true }).fill(actor.login);
      await page.getByLabel("Password", { exact: true }).fill(actor.password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      const signOut = () =>
        page
          .locator(".gf-topbar")
          .getByRole("button", { name: "Sign out", exact: true });
      await signOut().waitFor();
      const cookie = (await context.cookies()).find(
        cookie => cookie.name === "gymflow_session"
      );
      assert(cookie, "Session cookie missing through Worker.");
      assert.equal(cookie.domain, "gymflow-test.invalid");
      assert(cookie.secure && cookie.httpOnly && cookie.sameSite === "Strict");
      assert(
        !(await page.evaluate(() => document.cookie)).includes(
          "gymflow_session="
        )
      );
      const session = await page.evaluate(async () =>
        (
          await fetch("/api/trpc/gym.session", { credentials: "include" })
        ).json()
      );
      assert.equal(session.result.data.json.role, actor.role);
      await page.reload();
      await signOut().waitFor();
      for (const label of actor.pages) await navigate(page, label, width);
      if (actor.role !== "admin") {
        const denied = await page.evaluate(async () => {
          const response = await fetch("/api/trpc/gym.settings", {
            credentials: "include",
          });
          return { status: response.status, body: await response.json() };
        });
        assert.equal(denied.status, 403);
        assert.equal(denied.body.error.json.data.code, "FORBIDDEN");
      }
      if (actor.role === "member") {
        await navigate(page, "My progress", width);
        await page.screenshot({
          path: `${artifacts}/proxy-member-progress-${width}.png`,
          fullPage: true,
        });
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(apiErrors, []);
      await signOut().click();
      await page
        .getByRole("button", { name: "Sign in", exact: true })
        .waitFor();
      const signedOut = await page.evaluate(async () =>
        (
          await fetch("/api/trpc/gym.session", { credentials: "include" })
        ).json()
      );
      assert.equal(signedOut.result.data.json, null);
      record(
        `${actor.role} at ${width}px: Worker sign-in, Secure/HttpOnly/Strict cookie, reload, screens, roles and logout`
      );
      await context.close();
    }
  }
  const callsBefore = upstreamCalls;
  const csrf = await worker.fetch(
    new Request(`${frontend}/api/trpc/gym.login`, {
      method: "POST",
      headers: {
        Origin: "https://foreign-test.invalid",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        json: { login: "fictional", password: "fictional" },
      }),
    }),
    env
  );
  assert.equal(csrf.status, 403);
  assert.equal(upstreamCalls, callsBefore);
  const backendCsrf = await realFetch(`${localBackend}/api/trpc/gym.login`, {
    method: "POST",
    headers: {
      Origin: "https://foreign-test.invalid",
      "X-Forwarded-Proto": "https",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      json: { login: "fictional", password: "fictional" },
    }),
  });
  assert.equal(backendCsrf.status, 403);
  record("Both Worker and backend reject foreign-origin mutations");
  await assertTarget();
  const missingUrl = new URL(target.databaseUrl);
  missingUrl.pathname += "_missing";
  assert.equal(
    (
      await pool.query("SELECT 1 FROM pg_database WHERE datname=$1", [
        missingUrl.pathname.slice(1),
      ])
    ).rowCount,
    0,
    "Negative diagnostic database must not exist."
  );
  await startBackend(missingUrl.toString(), 503);
  const health = await worker.fetch(new Request(`${frontend}/api/health`), env);
  assert.equal(health.status, 503);
  const healthBody = await health.json();
  assert.equal(healthBody.status, "unavailable");
  const privateSentinel = "FICTIONAL-INPUT-MUST-NOT-LEAK";
  const failure = await worker.fetch(
    new Request(`${frontend}/api/trpc/gym.login`, {
      method: "POST",
      headers: { Origin: frontend, "Content-Type": "application/json" },
      body: JSON.stringify({
        json: {
          login: privateSentinel,
          password: "FictionalPasswordMustNotLeak!",
        },
      }),
    }),
    env
  );
  assert.equal(failure.status, 500);
  const failureBody = await failure.json();
  const serialized = JSON.stringify(failureBody);
  assert.equal(failureBody.error.json.message, safeMessage);
  assert(failureBody.error.json.data.errorId);
  assert(!("stack" in failureBody.error.json.data));
  assert(
    !/Failed query|SELECT |password_hash|params:|FICTIONAL-INPUT-MUST-NOT-LEAK|FictionalPasswordMustNotLeak/.test(
      serialized
    )
  );
  const requestId = failure.headers.get("X-Request-ID");
  if (requestId) assert.equal(requestId, failureBody.error.json.data.errorId);
  assert(!backendLogs.includes(privateSentinel));
  assert(!backendLogs.includes("FictionalPasswordMustNotLeak!"));
  assert(!backendLogs.includes(databaseUrl.password));
  record(
    "Real PostgreSQL connection failure returns readiness503 and safe correlated sign-in error through Worker"
  );
  const negativeContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await negativeContext.route("**/*", routeBrowser);
  const negativePage = await negativeContext.newPage();
  await negativePage.goto(frontend);
  await negativePage.getByLabel("Login", { exact: true }).fill(privateSentinel);
  await negativePage
    .getByLabel("Password", { exact: true })
    .fill("FictionalPasswordMustNotLeak!");
  await negativePage
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await negativePage.waitForFunction(
    message =>
      document.querySelector('[role="alert"]')?.textContent.includes(message),
    safeMessage
  );
  assert(await negativePage.locator(".gx-error-reference").isVisible());
  assert(
    !/Failed query|SELECT |password_hash|params:/.test(
      await negativePage.locator("body").innerText()
    )
  );
  await negativePage.screenshot({
    path: `${artifacts}/proxy-safe-signin-error-390.png`,
    fullPage: true,
  });
  await negativeContext.close();
  record(
    "Phone sign-in screen displays the safe database-error message without SQL or parameters"
  );
  assert.deepEqual(routeErrors, []);
  await writeFile(
    `${artifacts}/proxy-browser-result.json`,
    JSON.stringify(
      {
        checks,
        viewports: [390, 1440],
        roles: actors.map(actor => actor.role),
        screenLayoutChecks: actors.reduce(
          (total, actor) => total + actor.pages.length * 2,
          0
        ),
        requestOrigins: [...requestOrigins],
        simulatedHttpsOnly: true,
        cloudDeployments: 0,
        physicalPhonesTested: false,
      },
      null,
      2
    )
  );
} finally {
  globalThis.fetch = realFetch;
  await browser?.close();
  await stopBackend();
  await pool.end();
  await writeFile(`${artifacts}/proxy-backend.log`, backendLogs);
}
