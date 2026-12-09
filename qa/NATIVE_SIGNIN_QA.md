# Native sign-in and account-link regression

Run only against fictional loopback fixtures at `http://localhost:4120`, PostgreSQL `127.0.0.1:5544/mullaji_member_qa`. Fixture/API scripts refuse other database targets. Never seed, reset, or execute the QA suites against the live gym.

- `pnpm exec vitest run --exclude '**/*.integration.test.ts'`: unit/bridge tests; the five excluded legacy integration suites require their separate isolated MySQL test environment.
- `node --test qa/member-app-api.mjs`: original PostgreSQL member regression, requiring a fresh fixture. Its password-revocation case changes only the fictional second member password.
- `node --test --test-concurrency=1 qa/admin-api.mjs qa/attendance-api.mjs qa/goals-api.mjs qa/native-session-api.mjs qa/account-link-api.mjs`: admin, attendance, goals, session and account-link checks after the original regression.
- `node qa/build-native-ui-qa.mjs`: builds the real apps with a visibly labeled, simulated native SDK. HTTPS API addresses are forcibly rebased to localhost by the bridge. It refuses any other page host/port. No fingerprint sensor, NFC reader or notification delivery is simulated as real hardware evidence.
- Run `qa/native-session-browser.js`, `qa/native-staff-browser.js`, and `qa/account-link-browser.js` with Playwright CLI `run-code --filename`. They cover all three roles, immediate fingerprint enrollment, repeat rotation/reopening, explicit logout, ownership links, layout scales and reversible linking. Account-link UI QA undoes its fictional link.
- Rebuild `pnpm build:pages` afterward to restore the ordinary browser bundles. `pnpm build:native` builds separately into `dist/native` and never includes the QA bridge.

The account-link suite verifies unchanged account rows/password hashes, retained membership/item/history IDs, retired-login and retired-device rejection, role isolation, linked staff biometric restoration, archived-membership access denial, and reversible unlink. Link creation requires an administrator, valid origin, session CSRF, preview of exact IDs and same-person confirmation in Settings. No name-based automatic linking exists.

Phone validation still required: update the installed APK without uninstalling; sign in once, optionally enable fingerprint, force-close/reopen, check both account roles, sign out explicitly, then use fingerprint; test physical NFC and the two test reminder alerts. OS settings and hardware cannot be proven by browser bridge tests.
