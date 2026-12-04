# Mulla ji gym — local test build

This extends the supplied React/Express/tRPC/Drizzle/MySQL project. The original ZIP and audit extraction remain beside this working directory.

Latest pre-launch QA: [15-member scenario results, fixes and launch checklist](PRE-LAUNCH-QA.md). The QA environment and fixes were verified separately from the real running app.

## Open the app

- On this computer: http://127.0.0.1:3000/
- On a laptop connected to this computer's mobile hotspot: http://192.168.137.1:3000/
- On the upstream Wi-Fi network: http://10.131.165.202:3000/

Keep this computer, its hotspot, and the app running for teammate access. Network addresses can change. The hotspot firewall exception has been enabled for TCP 3000 from the hotspot subnet. The helper `scripts/allow-team-preview.ps1` can configure scoped Wi-Fi/hotspot rules from an Administrator PowerShell window.

Sign in as `admin@gymflow.local` with your existing administrator password. The password was preserved during the fresh-start reset. Demo account choices have been removed.

## Try the workflow

The gym name is **Mulla ji gym**. Existing records and current fee settings are retained. Startup never resets the database or creates demo records.

1. Open **Fees & payments** to review or edit the configured joining and monthly fees.
2. Open **Members** to add a member, login, password, and monthly due-date setting. Use the separate test database for fictional trials, or explicitly mark a fictional record as a test member when creating it.
3. Record payments and check-in/out visits. Members can log their own weekly weight and exercise workouts.
4. Review attendance, personal records, and the shared leaderboard.

A blank fee means unset; a configured zero means free. Existing bills and receipts keep their original billed amounts when fee settings change.

## Restart

From this directory in PowerShell:

```powershell
.\scripts\start-local.ps1
```

This restarts the portable MySQL instance if needed and starts the app. The web server reads `HOST` from `.env` (currently `0.0.0.0:3000` for local-network sharing); MySQL stays restricted to `127.0.0.1:3308`. No Windows service or public deployment is configured.

Local configuration is in ignored `.env`; MySQL data is in ignored `.local/mysql-data/`.

## Available modules

- Database-backed administrator/member/front-desk accounts, hashed passwords, revocable HTTP-only sessions, and server permissions.
- Administrator member directory with fee balances, attendance, body-weight readings, exercise logs, PRs, and weekly summaries.
- Private fees, body-weight readings, and workout notes. Administrator can see all records. Signed-in accounts can see everyone's exercise workout logs and PRs through the leaderboard.
- Attendance check-in/out, recorded IST timestamps and durations, one open visit per member, same-day returns, and administrator checkout corrections with audit reasons.
- Joining and monthly fee setup, dues, manual payments, advance credit, and preserved receipts. The joining fee includes the joining calendar month. Signup does not create a separate monthly charge for that month. Monthly charges begin the following month on the selected due-date anchor; an explicitly later date is honored. Original anchors are retained, so January 31 becomes February 28/29 and then March 31. The form and member views show amount due now separately from the next monthly due date.
- Optional weekly weight entries (Monday–Sunday IST), editing without duplicates, dated monthly charts with gaps, and monthly change after two readings.
- Exercise logs with date, sets, reps, and weight lifted. PRs use the heaviest weight, then the most reps at that weight.
- Private **My progress → Workout progress** compares representative kg × reps sets by calendar week or month using existing workout logs. The original weigh-in chart remains in **Body weight**. See [MY-PROGRESS.md](MY-PROGRESS.md) for calculation rules, focused checks and limitations.
- Shared attendance rankings and monthly workout/PR views with member filtering.
- Phone layouts and password changes.
- Separate administrator Edit, Archive, and Delete Test Member actions. Archive retains history and disables access. Test deletion requires a confirmation of the member name and affected records, and removes only that member's related test data in one transaction. It does not require archiving first.
- Individual test entries can be edited or deleted with confirmation. Live records are protected by default; test designation is an explicit administrator action. The isolated test environment is restricted to the loopback `gymflow_test` database.
- Income & Expenses reads existing paid fee receipts once per receipt, grouped by payment date in IST. Unpaid dues are excluded. Expenses persist INR amounts, actual payment dates (including past dates), categories, descriptions, and payment methods. Empty months show zeros and an empty ledger. Repeated expense submissions use an idempotency key.
- Footer credit: **Powered by Evolix Studio**.
- Member phone screens have touch-friendly navigation, forms and dialogs, contained table scrolling and zoom support. See `MOBILE-NFC-VERIFICATION.md` for the viewport checks.
- One optional **front-desk NFC attendance tag** opens a popup with **Check In** and **Check Out**. The current server visit state enables the valid action, and the active signed-in member explicitly confirms it. Configure or rotate the single HTTPS link in **Settings → NFC attendance tag**. See `NFC-ATTENDANCE.md` for writing instructions. Front-desk attendance remains available.

Membership charges, payments, and receipts remain under **Fees & payments**. There is no recurring expense scheduler, export workflow, or QR check-in.

## Development checks

```powershell
pnpm check
pnpm test
pnpm build
pnpm dev
```

Database setup requires MySQL and `DATABASE_URL` in `.env`:

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm db:migrate
```

Automatic seeding is disabled. Do not run the optional developer sample seed for this clean test. It is never invoked by startup and refuses to populate a database that already contains an account.

Integration tests use the separate `gymflow_test` database. Browser QA fixtures and screenshots under `.local/` are isolated from the application data.

## Fresh-start backup

An ignored local snapshot was saved under `.local/backups/` before the reset. It contains the previous test records for recovery. The reset command is:

```powershell
node --import tsx scripts/reset-preview.ts --clear-all-preview-data
```

Run it only for an explicitly requested reset with the web server stopped. It is restricted to the local `gymflow` database, backs up before deletion, preserves administrator credentials and the gym identity/opening days, clears preview records, unsets fees, and resets empty record counters.
# MULLAJI-GYM
