# Database schema and fresh setup

Evolix GymFlow has **19 application tables**. The tables and constraints already have checked-in source and SQL files; setup should apply those versioned definitions instead of creating an unrelated set of tables by hand.

| File                                                   | Purpose                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `drizzle/schema.postgres.ts`                           | Typed PostgreSQL table/column definitions used by the Neon hosting build                       |
| `drizzle/postgres/0000_familiar_dracula.sql`           | Initial PostgreSQL DDL: enums, all 19 tables, foreign keys, indexes and checks                 |
| `drizzle/postgres/meta/`                               | Drizzle **schema metadata**, not exported member records or a database backup                  |
| `drizzle.postgres.config.ts`                           | PostgreSQL migration-generation configuration                                                  |
| `scripts/migrate-postgres.ts`                          | Explicit, target-confirmed PostgreSQL migration command                                        |
| `scripts/bootstrap-postgres.ts`                        | Explicit initial staff/settings setup for a new empty database; never creates members          |
| `server/gym/schema-readiness.ts`                       | Read-only verification of required tables/columns/SELECT access, settings and an administrator |
| `drizzle/schema.ts`, `drizzle/0000_*.sql`–`0004_*.sql` | Existing local MySQL definitions/migrations, retained separately                               |

## Table map

| Table                   | Records and principal constraints                                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                 | Optional legacy platform identity records; unique `openId`; distinct from the gym's own sign-in accounts                                                 |
| `gym_members`           | Name, unique phone, joining date, monthly due-date anchor and active state                                                                               |
| `gym_accounts`          | Staff/member login, password hash and role; unique login/member association; role/member relationship check                                              |
| `gym_sessions`          | Hashed session token, account FK and expiration; no plaintext session tokens                                                                             |
| `gym_settings`          | Gym name, nullable joining/monthly fee amounts and opening days; initialization creates row `id=1`                                                       |
| `gym_charges`           | Joining/monthly dues with snapshotted amount and due date; unique member + charge key prevents duplicate dues                                            |
| `gym_payments`          | Manual fee receipts, amount, method, payment timestamp and recording staff; unique receipt reference                                                     |
| `gym_allocations`       | Receipt-to-charge allocations with payment/charge FKs                                                                                                    |
| `gym_visits`            | Check-in/out and unique nullable open-member key; time-order/open-state checks enforce one open visit per member                                         |
| `gym_visit_corrections` | Previous/corrected checkout, reason, staff and correction timestamp                                                                                      |
| `gym_weights`           | Dated kg reading and Monday-start week; unique member + week prevents duplicate weekly readings                                                          |
| `gym_workouts`          | Exercise identity text, date, sets, reps, logged kg and private note; PRs/reports are calculated from these rows                                         |
| `gym_expenses`          | INR amount, actual expense date, category, description, method, staff and request ID; positive-amount check and unique idempotency key                   |
| `gym_test_records`      | Explicit administrator test designation; unique entity type + entity ID                                                                                  |
| `gym_member_archives`   | Archive timestamp/staff and previous active state; member PK/FK preserves history                                                                        |
| `gym_action_previews`   | Expiring, actor-bound destructive-action confirmations, snapshot hash and consumed timestamp                                                             |
| `gym_management_audit`  | Administrator test-record/archive/edit audit events; target IDs intentionally survive test-entity deletion                                               |
| `gym_attendance_tags`   | Configured HTTPS origin and rotatable single-tag key. The old checkout-key column remains for schema compatibility; it is not a second member-facing tag |
| `gym_nfc_confirmations` | Expiring authenticated-member attendance confirmations, expected visit state, consumed timestamp and idempotent result                                   |

## Types and compatibility

- Monetary values are **integer paise**, not floating-point rupees. A nullable joining/monthly fee is unset; zero is an explicitly free fee. Prices are not schema defaults.
- Membership/workout/weight/expense calendar dates use PostgreSQL `date` and reach the app as `YYYY-MM-DD` strings.
- Attendance, receipts, expiry and audit instants use `timestamp with time zone`; attendance/payment precision is retained to milliseconds where defined. The app groups and displays gym calendar periods in **Asia/Kolkata**.
- Body weights use `numeric(5,2)` and workout loads `numeric(6,2)`. The driver returns decimal strings; existing frontend/backend conversion preserves those semantics.
- New IDs use PostgreSQL identity integers. Unique/FK/check constraints remain native database constraints, including open-visit and weekly-weight protections.
- The PostgreSQL server build pairs its DB adapter and schema through `scripts/build-server.mjs --postgres`. The normal local MySQL build remains separate. Do not use the MySQL migrations or URL with Neon.
- The frontend uses tRPC API responses through the Cloudflare Pages Worker. It does not connect directly to PostgreSQL or contain a database URL/password.

## Fresh production setup order

1. Create/select the intended Neon branch/database and verify its endpoint/database name. Keep URLs and staff passwords in private provider/terminal environment variables.
2. Use the **direct** PostgreSQL connection as `MIGRATION_DATABASE_URL`, then run `pnpm db:migrate:postgres --confirm-target=EXACT_DATABASE_NAME`.
3. For a **new empty gym only**, supply `ADMIN_LOGIN` and a unique `ADMIN_PASSWORD` of at least 12 characters, plus optional separate `FRONTDESK_LOGIN`/`FRONTDESK_PASSWORD`. Run `pnpm db:bootstrap:postgres --confirm-empty-target=EXACT_DATABASE_NAME`.
4. Remove initial password variables. The bootstrap creates no members, does not generate dues or receipts, and leaves both fees unset for the owner to configure.
5. Connect the Render hosting build using the intended pooled Neon `DATABASE_URL`; configure the exact frontend `APP_ORIGIN`, trusted HTTPS proxy and Cloudflare `API_ORIGIN` as documented in [DEPLOYMENT.md](DEPLOYMENT.md).
6. Require readiness to succeed before sign-in acceptance. Missing tables/columns or SELECT privileges must not appear healthy; existing schema without initial owner/settings must report setup required.

Startup and builds never run migrations, bootstrap, seed or reset operations. A second migration run is designed to be idempotent. Bootstrap refuses a nonempty initialized gym instead of overwriting accounts/settings. If bringing old records, review that transfer separately; empty setup is not a transfer tool.

After `pnpm build:render`, the read-only diagnosis command is:

```sh
pnpm db:check:postgres --confirm-target=EXACT_DATABASE_NAME
```

It uses the privately supplied `MIGRATION_DATABASE_URL` when present, otherwise `DATABASE_URL`. It checks the configured PostgreSQL target and readiness, and reports a sanitized category/code/hint without printing connection strings, credentials or member rows. It creates or repairs nothing. Use its result to distinguish missing schema, missing initial setup and database connection/access errors before applying changes.

## Isolated fresh-setup verification

`node scripts/verify-fresh-postgres.mjs` is a developer regression harness for the existing local QA PostgreSQL server **127.0.0.1:5439 only**. It asserts the control database, address and port, then creates a randomly named `gymflow_fresh_test_*` database with a restricted application owner. It does not read `.env`, query the existing gym/MySQL data, or connect to cloud databases.

The checks cover empty/migrated/bootstrapped readiness, migration idempotency, all 19 tables and their column names/types/nullability, refusal to overwrite a configured gym, missing table/column/privilege recovery, normal sign-in including login names with spaces, and native uniqueness/FK/check constraints. A tiny marked fictional member/workout fixture remains for the parent frontend compatibility check. Failed constraint attempts are rolled back.

All test targets, generated credentials and results are under ignored `.local/fresh-compatibility/`. Never copy them to Neon or commit them. This harness assumes the machine-local QA admin credential already exists; it is not a cloud setup command. Read the final compatibility report for actual results and remaining physical-phone/HTTPS-host checks.
