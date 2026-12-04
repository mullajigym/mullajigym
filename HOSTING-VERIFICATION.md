# Final source and hosting handoff

**4 December 2026 IST.** Existing application source prepared for Render + Neon PostgreSQL + Cloudflare Pages. The public ChatGPT Sites fictional demo was not changed or connected to a server/database.

## What changed

- Added a separate PostgreSQL schema, migration folder, server build and small insert-compatibility adapter. Existing MySQL schema, migrations and local build remain available. Queries, transactions and row locks in the hosting build use native PostgreSQL.
- Added PostgreSQL duplicate-conflict handling and IST visit-month SQL while preserving current business rules and protections.
- Added the Cloudflare Pages API proxy, explicit frontend-origin validation, trusted-proxy configuration, database-backed health check, and Render configuration. Browser sessions stay on the frontend origin; API responses are uncached.
- Added explicit target-confirmed migrations and empty-database owner/staff setup with owner-supplied passwords. No automatic seed, migration, reset or fee change runs at build/startup.
- Removed the old shared password from the optional sample seed, strengthened private-file exclusions, pinned the hosting toolchain, and added source/build CI checks. The optional unused platform OAuth configuration no longer produces a false startup error when gym sign-in is used.
- All previous mobile, single-tag NFC, first-month-included billing, finance, test-record management, branding and private My Progress changes are included in the main source.

## Actual checks

| Check | Observed |
| --- | --- |
| TypeScript | Passed |
| Frontend production build | Passed; existing bundle-size/platform-config script warnings remain |
| MySQL and PostgreSQL server builds | Both passed |
| Pinned pnpm 10.18.0 frozen lockfile validation | Passed after repairing a pnpm 11/10 patch-metadata mismatch |
| Existing MySQL suite | **74/74 passed**, across 10 files, in isolated `gymflow_test` |
| PostgreSQL workflow regression | **9/9 groups passed** in restricted local `gymflow_hosting_test` on 127.0.0.1:5439 |
| Cloudflare proxy checks | **5/5 passed**: SPA/NFC fallback, configuration failure, foreign-origin rejection, cookie forwarding/no cache, same-origin mutation body forwarding |
| Main-app browser checks | Admin 9 screens, desk 4, member 8; **84 layout checks** at 320/390/430/1440 px, with sign-in/reload/logout and HttpOnly/Strict local cookies; zero page errors or API 5xx responses |
| Render configuration | Passed current official Render JSON Schema (2020-12); account-aware Render CLI validation not run because the CLI is not installed |
| Source upload scan | Staged source excludes `.env`, `.local`, logs, databases, dependencies and build outputs. No private local DB/account credentials, private-key/token patterns, or old shared password found |
| Existing gym preservation | **All 19 business-table count/hash fingerprints unchanged**, including owner accounts, settings, fees, receipts and sessions |

The first MySQL run timed out in a five-second test and caused a dependent failure. Rerunning with `--testTimeout 30000 --hookTimeout 60000` passed all 74; no production business logic was altered to mask a failure. Two browser selectors were corrected for existing navigation/sign-out controls, then all roles passed.

PostgreSQL checks exercised two explicitly marked fictional members, separate fictional admin/front desk accounts, target assertions, signup at ₹2,500 with first month included, payment clearing current outstanding, exactly one next-month ₹300 due under concurrent generation, fee changes preserving old charges/receipts, single-tag preparation without attendance, concurrent/replayed and stale confirmation safety, 55-minute checkout, manual staff fallback, weekly weight upsert, +37.5% private workout progress, leaderboard/PR reads, receipts at an IST month boundary, partial payments, INR expenses/idempotency, archive/restore, and atomic test-member deletion preserving the other member. The test rates are fictional; live fees were not changed. One fictional member remains in the local preview; its login and staff credentials are only in ignored local manifests.

## Before launch

- Connect and verify the actual Render, Neon and Cloudflare environments following [DEPLOYMENT.md](DEPLOYMENT.md). No production cloud service was deployed, no remote database was connected/migrated, and no real records/settings were imported or changed.
- Confirm real public HTTPS routing, `Secure` cookies, exact production origin checks, password/login workflow and server-side private access through the frontend domain. Local HTTP and proxy mocks do not prove the full hosted chain.
- Verify real iPhone/Safari and Android/Chrome usage and physical one-tag taps. No physical tag was programmed. Static attendance URLs remain copyable and do not prove gym presence.
- Initialize a new empty gym with a unique owner password, then set intended fees, or review a controlled data transfer separately if carrying existing records. Empty setup refuses an already initialized gym.
- Review provider plans, database backup/recovery, production credentials and operating procedures before admitting real members.

Evidence and credentials are kept under ignored `.local/hosting-qa/`; they are not part of the Git repository. The current local main-app preview uses fictional PostgreSQL data at `http://127.0.0.1:3004/`.
