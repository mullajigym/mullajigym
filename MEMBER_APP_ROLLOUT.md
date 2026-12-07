# Mullaji Gym member integration

The new member interface is built from `member-client/`. Existing owner/front-desk and full member records remain at `/club-records/`, using the original tRPC API, accounts and session cookie. New member endpoints use `/api/member-app`. No public registration or copied password database is introduced.

## Database and identity

`migrations/member-app/0001_member_app.sql` creates seven separately managed tables for private fitness profiles, entries, idempotency receipts, actual-set links, passkeys, challenges and device sign-in tokens. It does not update the original 19 tables. Existing attendance, fees, payments and workouts remain authoritative. Only explicitly confirmed actual sets are written into the original workout log; partial plans are not completed exercise. Stable source links prevent retry duplicates and protect corrections made in the existing workspace.

The existing `DATABASE_URL`, `APP_ORIGIN`, `TRUST_PROXY`, API-only mode and account passwords must be retained. Enable this backend with `MEMBER_APP_ENABLED=1`. Both `/api/health` and `/api/member-app/health` must pass before switching the public frontend. The member health check verifies required columns and read permissions without returning records.

On 7 December 2026, the additive migration was applied to the existing Neon `gymflow` database on production branch `br-patient-grass-bicy255z` in project `nameless-dew-44543009`. All 19 original table counts and hashes were identical immediately before and after. The temporary recovery branch `before-member-app-2026-12-07` (`br-fragrant-breeze-bi379c9g`) expires **8 December 2026 at 14:52 IST**. It is not an indefinite backup. No real records or credentials were imported into local QA.

## Rollout order

1. Push the reviewed integration commit to a separate repository branch first. Cloudflare production currently follows `main`; do not change its production frontend before the new backend is healthy.
2. In the existing Render `evolix-gymflow-api` service, retain all private values and add only `MEMBER_APP_ENABLED=1`. Deploy the specific reviewed commit from the same repository. Render's dashboard disables automatic deployments when deploying a specific commit; record this and restore the intended setting after rollout.
3. Check the existing and member-app health endpoints. Confirm anonymous member state returns 401, cross-origin writes fail, and original public readiness remains healthy. Do not seed, bootstrap, reset or run fictional tests against production.
4. Fast-forward `main` to that tested commit so the existing Cloudflare Pages project builds `pnpm build:pages`. The existing `API_ORIGIN` remains the Render HTTPS service; no database secret goes into Pages. Restore Render's original automatic-deploy setting once `main` contains the same commit.
5. Verify the actual Cloudflare deployment, HTTPS login page, assets, human demo player, `/club-records/` and one-tag attendance entry. Ask the account holder to sign in with an existing member account for read-only live verification. Do not invent health measurements, workouts, attendance or payments for real members.

Rollback the frontend/backend to the previous deployment if live checks fail. Leave the additive tables in place; deleting them is unnecessary and could destroy newly saved member records. Do not restore a whole database snapshot over newer legitimate club activity without a separate recovery decision.

## Local verification

Use `pnpm check`, `pnpm check:member`, `pnpm build:render`, `pnpm build:pages` and `node --test qa/pages-routing.test.mjs`.

The integration fixture is explicitly guarded to PostgreSQL at `127.0.0.1:5544/mullaji_member_qa`. `qa/reset-member-fixture.mjs` additionally refuses accounts not marked fictional. Never change these guards to point at a cloud database. Fixture usernames and passwords are fictional test constants, not live credentials.

`qa/member-app-api.mjs` covers shared sessions, account isolation, original fees, actual-set persistence, NFC confirmation, corrections, passkeys/device lifecycle, exports and additive migration idempotence. `qa/member-app-browser.js` is a Playwright CLI function expression covering the mobile member, owner and desk workflows and a virtual platform passkey. Its large-text tests alter browser root text size; they are not physical-phone font-setting tests.

`qa/verify-original-postgres.mjs` reuses the original fresh-PostgreSQL verifier against the dedicated loopback QA cluster on port 5544, in a newly created fictional database. It does not load the original private environment. The original five MySQL integration suites still require their own missing `.env` and disposable MySQL database; do not run them against Neon.

## Scope and limitations

The existing Android project and stable local preview remain separate and unchanged. This rollout updates the web service and web interfaces. The earlier 0.5.0 debug APK still targets the local preview and is not a verified live-service APK.

Web reminders require permission and an open app; closed-browser scheduled push is not supplied by this integration. Existing native reminder/biometric code is carried over in the member client but needs a freshly configured native bundle and physical-device verification. The Render Free service can sleep and delay the first request. Human demonstration videos require an available third-party player and internet connection.
