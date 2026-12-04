# Member phone layouts and NFC attendance

Verified locally on 3 December 2026 (IST). Only these two updates were implemented in the existing app. The earlier Sites demo was not resumed or published; no proposed progress report or broader 15-member QA was added.

## Phone layouts — passed

Member sign-in, dashboard, attendance, fees, workouts/PRs, progress and the shared leaderboard were exercised at **320, 375, 390 and 430 pixels**, plus **1440-pixel desktop**. The browser recorded **40 layout checks**, with no horizontal page overflow or page errors. Wide tables scroll inside labeled, keyboard-focusable regions. Touch controls meet the 44-pixel check; inputs use 16-pixel text and suitable keyboards. Zoom is enabled.

All member destinations are reachable through four shortcuts and the More drawer. Browser checks covered drawer close/Escape/focus handling, long receipt dialogs, internally scrolling tables, workout saving and PR updates, weekly-weight editing without duplicates, a short keyboard-sized viewport and 200% root text sizing. Physical keyboard/zoom behavior on Safari and Android Chrome still needs device testing.

## NFC attendance — passed

The owner can configure an HTTPS origin and separately rotate **Check In** and **Check Out** links. The NFC URL is an entry point requiring sign-in and explicit confirmation; it is not a Web NFC reader and does not prove presence.

Focused automated coverage checks active-member permissions, administrator/front-desk denial, strict payloads that reject member IDs and client timestamps, no visit on prepare/open, simultaneous confirmations, one-open-visit protection, idempotent replay, stale in/out cycles, no-open checkout, expiry, rotation and manual attendance compatibility. The 8:55 pm–9:55 pm IST case yields 60 minutes, displayed as **1 hour**. A regression also confirms existing test-member deletion removes its NFC confirmations and leaves another member unchanged.

Browser checks used a fresh signed-out context and confirmed the intended action survived sign-in. Opening the link made no visit; confirming did. Refresh/repeat did not make another visit. Checkout required the open visit, showed server times in IST and a duration, and could not run again without an open visit. Link rotation rejected the old link while preserving the other tag. The second fictional member's profile remained identical.

## Automated checks and isolation

The complete **60-test suite** passed, including **12 focused NFC/path/duration checks**, and the focused checks passed standalone. TypeScript and the production client/server build passed. Existing Vite platform-script and bundle-size warnings remain.

Fixtures and browser writes used only the loopback `gymflow_test` database and QA port 3001. Test files are serialized because the existing billing suite generates dues globally within that test database. No reset was run. The live schema migration adds two initially empty NFC tables; it does not modify existing tables, records or fee settings. Live business-record fingerprints are compared before and after the work. Generated NFC links remain unset in the live app until the owner supplies the eventual HTTPS domain.

## Re-run focused checks

With the project's existing local dependencies and database configuration:

```powershell
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vitest/vitest.mjs run server/gym/nfc.integration.test.ts server/gym/nfc-link.test.ts
node node_modules/vite/bin/vite.js build --outDir ../.local/mobile-nfc-build/public
node node_modules/esbuild/bin/esbuild server/_core/index.ts --platform=node --packages=external --bundle --format=esm --outfile=.local/mobile-nfc-build/index.js
node --import tsx scripts/prepare-mobile-nfc-qa.ts --isolated-fictional-data
node scripts/start-mobile-nfc-qa.mjs --isolated-fictional-data
```

Keep that isolated server running, then in another shell run `node scripts/check-mobile-nfc.cjs`. It requires a unique fictional owner login and account ID from the fixture before performing any browser mutation, and refuses a URL outside loopback port 3001. The browser script uses the available local Playwright/Chrome runtime; override `GYMFLOW_PLAYWRIGHT` or `GYMFLOW_CHROME` if installed elsewhere. Results, screenshots and fictional credentials are kept under ignored `.local/`, never published or copied into app assets. Each fixture run appends new fictional records without resetting data. Stop the QA server when finished.

## Still requires real-device testing

No physical tags were written, and no HTTPS domain was deployed. Real iPhone and Android checks must cover NFC hardware support, writable tag capacity/read-back, OS URL notifications, NFC-to-Safari/Chrome handoff, sign-in cookie continuity, keyboard/zoom behavior, poor-network retries and two devices tapping together on the actual HTTPS host. The HTTPS hosting/proxy configuration also needs validation when the domain is ready.

Follow [NFC-ATTENDANCE.md](NFC-ATTENDANCE.md) for tag writing, rotation, testing and the copied-URL presence limitation.
