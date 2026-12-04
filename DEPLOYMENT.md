# Hosting Evolix GymFlow

Target: **Render API + Neon PostgreSQL + Cloudflare Pages frontend**. This is preparation, not an already deployed production service. Do not use the ChatGPT Sites fictional demo as a database-backed host.

## 1. Private environment and database setup

Create the intended Neon project/database and keep its connection strings private. Use a **pooled PostgreSQL URL** for Render's `DATABASE_URL` and a **direct URL** for one-off `MIGRATION_DATABASE_URL`. Include Neon’s TLS parameters. A MySQL URL is not compatible with Neon. See [Neon's Node connection guide](https://neon.com/docs/guides/node) and [pooling guide](https://neon.com/docs/connect/connection-pooling).

From a trusted local terminal with dependencies installed, set `MIGRATION_DATABASE_URL` privately, then run:

```sh
pnpm db:migrate:postgres --confirm-target=neondb
```

Replace `neondb` with the **exact database name in your URL**. The script checks the connected database before applying versioned PostgreSQL schema migrations. It does not import/reset records or set prices. Do not run the MySQL migration command against Neon.

For a **new, empty gym database only**, set private environment variables `ADMIN_LOGIN`, `ADMIN_PASSWORD` (unique, at least 12 characters), and optionally `ADMIN_NAME`. Optional `FRONTDESK_LOGIN` and `FRONTDESK_PASSWORD` create a separate staff account. Then:

```sh
pnpm db:bootstrap:postgres --confirm-empty-target=neondb
```

This refuses a nonempty gym, creates staff accounts and the gym name **Mulla ji gym**, leaves joining/monthly fees unset, and creates no members. Remove bootstrap password variables afterward. There is no built-in administrator password. Configure fees through the owner’s Settings; do not use sample rates from tests or the hosted fictional demo as real pricing.

Existing MySQL records/settings are **not copied automatically**. Keep the original database/backups. If carrying existing data into Neon, do not use empty-database setup as a substitute for a reviewed transfer. The local read-only preservation check found no members or receipts in the existing gym, but the existing owner account and settings remain there unchanged.

## 2. Render backend

Create a Node Web Service from this repository, or review/import [render.yaml](render.yaml). It specifies a free service template, no automatic deploys and no automatic migrations/seeding. No service or paid resource was created by this handoff. Review provider limits and plan suitability before launch.

| Setting | Value |
| --- | --- |
| Root directory | Repository root |
| Build | `corepack pnpm install --frozen-lockfile --prod=false && corepack pnpm build:render` |
| Start | `node dist/postgres/index.js` |
| Health check | `/api/health` |
| Node | `22` |
| `DATABASE_URL` | Private Neon pooled connection string |
| `APP_ORIGIN` | Exact frontend HTTPS origin, e.g. `https://YOUR-PROJECT.pages.dev` |
| `HOST` | `0.0.0.0` |
| `API_ONLY` | `1` |
| `TRUST_PROXY` | `1` (Render's HTTPS proxy) |
| `NODE_ENV` / `TZ` | `production` / `UTC` |
| `GYMFLOW_LOCAL_PREVIEW` | `0` |
| `GYMFLOW_ISOLATED_TEST_ENV` | `0` |

Render supplies `PORT`. Health checks verify all required tables/columns and SELECT access using a query that returns no rows, then verify initial settings and an administrator exist. They return 503 until the intended database is fully initialized; a successful connection alone is insufficient. No migrations or repair run automatically. No Manus API/OAuth keys are required for the gym's own sign-in. See [Render web service setup](https://render.com/docs/web-services) and [environment configuration](https://render.com/docs/configure-environment-variables).

If Neon's browser SQL Editor cannot connect, you can check the same database from a trusted terminal without exposing member records:

```sh
pnpm build:render
pnpm db:check:postgres --confirm-target=neondb
```

Use the exact database name and a private PostgreSQL URL in `MIGRATION_DATABASE_URL` (or `DATABASE_URL`). The check is read-only. It exits 0 when ready, 1 when unavailable/incomplete, and 2 for an invalid/unconfirmed target. Output contains only readiness status and sanitized error metadata, never SQL parameters, connection strings or member data. See [DATABASE-SCHEMA.md](DATABASE-SCHEMA.md) for table and file details.

Unexpected API errors show a safe message and reference ID. Match the ID to the structured server log's category/code/hint; logs omit raw queries, input, passwords and connection strings. For example, `42P01`/`42703` indicate a schema issue, `42501` privileges, and `28P01` database authentication. The old hosted error's cause was not established before its environment was deleted; do not assume a new database has the same cause.

For Blueprint creation, review the target workspace, connect the repository, supply `DATABASE_URL` and `APP_ORIGIN`, then apply when ready. `sync: false` prompts only for initial creation; later secret changes belong in the provider environment. No database credentials belong in YAML.

## 3. Cloudflare Pages frontend

Connect the same GitHub repository in Cloudflare Pages:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Root | Repository root |
| Build | `pnpm build:pages` |
| Output directory | `dist/public` |
| Node / pnpm | `22` / `10.18.0` (also pinned in source) |
| Runtime `API_ORIGIN` | Exact Render HTTPS origin, e.g. `https://YOUR-SERVICE.onrender.com` |

The build includes an [advanced-mode Pages Worker](https://developers.cloudflare.com/pages/functions/advanced-mode/) in `_worker.js`. API requests go to the fixed `API_ORIGIN`; other requests serve the app/static assets. SPA paths, including `/attendance/tap/...`, fall back to the app. Enable Pages Functions, and set `API_ORIGIN` as a **runtime variable** for the intended deployment environment. A plain static upload without this Worker cannot sign in.

The browser always calls `/api/trpc` on the frontend domain. The Worker forwards the session cookie to Render and returns its host-only HttpOnly cookie to the frontend. API responses are not cached. No permissive CORS setting, browser-visible database URL or database secret is required. Render accepts mutation origins only from the configured `APP_ORIGIN`.

Preview deployments must use their own exact `APP_ORIGIN`, API/database environment and fictional data. Do not connect every branch preview to the real database or allow arbitrary wildcard origins.

## 4. Before accepting real members

- Confirm `/api/health` succeeds, and that sign-in, reload, logout and server role restrictions work through the **Cloudflare URL**, not just Render.
- Inspect the frontend session cookie: `HttpOnly`, `Secure`, `SameSite=Strict`, no `Domain`. Verify a foreign-origin mutation is rejected and private reports stay member-only.
- Owner sets the intended joining/monthly fees. Test first-month inclusion, next due date and receipt preservation with explicitly fictional records in a separate environment.
- Check member screens on real iPhone/Safari and Android/Chrome, including the keyboard and weak-network retries. Simulated viewports are not physical-device approval.
- In **Settings → NFC attendance tag**, set the actual HTTPS frontend origin, generate the one attendance link, then follow [NFC-ATTENDANCE.md](NFC-ATTENDANCE.md). No physical tag was programmed. Opening a copied URL does not prove gym presence.
- Arrange database backups/recovery and review any future migration before changing real data. Never run optional sample/reset/test scripts on production.

The public fictional demo and this app's local test preview remain separate from production.
