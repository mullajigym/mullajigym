# Evolix GymFlow · Mulla ji gym

The existing React/TypeScript, Express/tRPC and Drizzle app, with all agreed gym modules retained. This repository contains application source, schema migrations, tests and hosting configuration. It contains no database records, account credentials or environment secrets.

## Hosting

**Backend: Render · Database: Neon PostgreSQL · Frontend: Cloudflare Pages**

Follow [DEPLOYMENT.md](DEPLOYMENT.md) in order. The tested table/schema definitions and fresh setup checks are documented in [DATABASE-SCHEMA.md](DATABASE-SCHEMA.md). No deployment, database migration, seeding or reset is performed by a build or startup. The hosting build uses PostgreSQL; the existing local MySQL build and migrations are retained separately. A MySQL URL cannot be used with the PostgreSQL hosting build.

- Render: `pnpm build:render` then `pnpm start:render`. Template: [render.yaml](render.yaml).
- Cloudflare Pages: `pnpm build:pages`; output: `dist/public`.
- Neon: explicit schema migration and optional empty-database owner setup, described in the deployment guide. Set secrets in your provider/terminal, never in Git.
- Cloudflare's Pages Worker proxies only `/api/*` to the configured Render origin. The browser uses same-origin API requests and host-only HttpOnly sessions.

The separate public ChatGPT Sites demo is fictional and browser-only. It is not this app's production host, and publishing source here does not connect the demo to any database.

## Included workflows

- Administrator, front desk and member sign-in, hashed passwords, expiring/revocable sessions and server permissions.
- Member directory, owner-controlled editable fees, manual payments, allocations, receipts and outstanding balances. Joining includes the joining calendar month; monthly fees start the following month using the saved due-date anchor. Changing prices preserves issued charges and receipts. No scheduled pricing or founding-member override is implemented.
- Check-in/check-out, one open visit, repeated same-day visits, IST durations, checkout corrections with reasons and staff fallback.
- One configurable/rotatable HTTPS NFC attendance link. Opening requires active-member sign-in and explicit action confirmation; server state controls the valid action. See [NFC-ATTENDANCE.md](NFC-ATTENDANCE.md).
- Weekly body weights, private workout notes, exercise logging, all-time PRs and the shared attendance/workout/PR leaderboard.
- Member-only [My Progress](MY-PROGRESS.md), calculated from existing workouts using comparable representative kg × reps sets and IST calendar periods.
- Income & Expenses reads paid receipts once, by IST payment date, plus persistent INR expense records. Unpaid dues are excluded.
- Separate Edit, Archive/Restore and confirmed Delete Test Member actions, plus individual test entry operations. Archive preserves history; deletion is limited to designated test records or the isolated test environment.
- Responsive member screens and navigation, forms/dialogs/tables. Footer: **Powered by Evolix Studio**.

## Local development and checks

Use Node 22 and pnpm 10.18.0:

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm build
pnpm dev
```

Copy `.env.example` privately to `.env` only for a new local setup; keep an existing environment intact. Local MySQL uses `DATABASE_URL`. Apply its migrations with `pnpm db:migrate` only to an intended database. Startup never seeds sample records. Optional sample seeding requires explicit local-preview opt-in and a unique `PREVIEW_PASSWORD`.

The existing portable local setup can be started with `scripts/start-local.ps1`. Its ignored database files and credentials are machine-local, not repository content. Integration tests assert loopback `gymflow_test`; never point tests at live or remote data. On a busy Windows laptop, use `pnpm test -- --testTimeout 30000 --hookTimeout 60000` if the default five-second test timeout is too short.

## Verification and remaining launch checks

See [COMPATIBILITY-CHECK.md](COMPATIBILITY-CHECK.md) for the latest fixes and fresh database/backend/frontend verification, [HOSTING-VERIFICATION.md](HOSTING-VERIFICATION.md) for the earlier handoff, [PRE-LAUNCH-QA.md](PRE-LAUNCH-QA.md) for historical QA, and [MOBILE-NFC-VERIFICATION.md](MOBILE-NFC-VERIFICATION.md) for earlier phone-layout coverage. Historical QA reports describe the build at that time; the NFC setup is now one tag.

Actual Render/Neon/Cloudflare connection, public HTTPS cookies, real iPhone/Android usage and physical tag taps must be checked on the chosen production host before launch. Keep backups and review any real-data transfer separately; none is automatic.
