# Database, backend and frontend compatibility

**4 December 2026 IST — local verification completed before new cloud setup.**

## Fixes

- `/api/health` now probes every required table/column and SELECT access with a zero-row query, then checks for initial settings and an administrator. A reachable but empty/incomplete database returns 503 instead of reporting healthy. This check creates or repairs nothing.
- Unexpected tRPC failures return a safe public message and error reference, with no raw SQL, parameters or stack trace. Sign-in/connection screens display the reference. Intended invalid-login and permission messages stay intact.
- Server diagnostics retain an allowlisted category, database/network error code and action hint. Database initialization, optional platform-user/OAuth catches and server startup use the same sanitized logging path.
- Added a bundled, read-only `db:check:postgres` command so an operator can diagnose setup without relying on the browser SQL Editor. An exact database-name confirmation is required.
- Documented canonical table/schema/migration files in [DATABASE-SCHEMA.md](DATABASE-SCHEMA.md). Existing PostgreSQL definitions already matched the backend; no duplicate schema, destructive migration or pricing change was needed.

## Actual results

| Check | Result |
| --- | --- |
| Full suite plus readiness/error regressions | **101/101 passed**, 12 files, on a fresh local MySQL test instance restricted to `gymflow_test` on port 3310 |
| Fresh PostgreSQL compatibility | **11 groups passed**; **19 tables / 123 columns** matched the typed schema, including names/types/nullability |
| Fresh setup sequence | Empty database not ready; migrated/no-owner database needs setup; owner setup creates no members and leaves fees unset; ready after explicit setup |
| Repeated setup safety | Migration rerun idempotent; repeated bootstrap refused with application-table fingerprints and unset fees preserved |
| Schema/privilege diagnostics | Missing table, sign-in column, or SELECT privilege fails readiness; restoring test structure/access recovers |
| PostgreSQL workflows | Logins with spaces, ordinary unknown login, weekly weight upsert, PRs/+37.5% progress, and native visit/week/FK/role constraints passed |
| Read-only diagnostic CLI | Confirmed target exits 0 ready; missing confirmation exits 2 before connecting; no URL/password leakage |
| Pages Worker + compiled PostgreSQL backend + browser | **10 groups passed**, 3 roles at 390/1440 px, **26 screen-layout checks** |
| Proxy sessions/security | Secure/HttpOnly/Strict host-only frontend cookies, sign-in/reload/logout, role denials and foreign-origin rejection passed with simulated HTTPS |
| Connection-failure path | A nonexistent local test database produced health 503 and safe sign-in 500 with matching reference; phone UI displayed no SQL or parameters |
| TypeScript | Passed |
| Builds | Frontend, MySQL server, PostgreSQL server and diagnostic CLI passed |

The initial full regression attempt overlapped a diagnostic edit and hit billing timeouts in the older shared test database. A frozen copy of the final source was then checked against a clean local MySQL instance; all 101 passed. Three port guards in the **ignored test snapshot only** changed from 3308 to 3310 to enforce that target. No product billing logic changed to bypass failures.

## Isolation and limits

Fresh PostgreSQL used a new random `gymflow_fresh_test_*` database on **127.0.0.1:5439**, with restricted generated test roles. Tests asserted identity before fixture mutations. All inserted accounts/records were fictional; one marked fictional member remains for local review. Existing hosting-preview and real gym data were not imported, reset or changed. The additional MySQL server used a new data directory/private test environment and was stopped after the run. Credentials, logs, source snapshot and screenshots remain in ignored `.local/` only.

Browser verification executed the actual Pages Worker and compiled backend. HTTPS frontend origin and Render's HTTPS header were simulated locally; no cloud resource was created or deployed. Physical iPhone/Android taps and actual cloud TLS/session behavior remain to be verified after connecting the new services. No physical NFC tag was programmed. No broader 15-member QA cohort was created.

The old hosted sign-in failure's cause was never established before that environment was deleted. These fixes improve readiness gating and diagnosis; they do not establish that old cause. Follow [DEPLOYMENT.md](DEPLOYMENT.md), and require readiness before accepting sign-in.
