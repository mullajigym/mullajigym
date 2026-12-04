# Evolix GymFlow — pre-launch QA

**3 December 2026 IST · Run `20261203_d144cb4f`**

**Result: all tested scenarios passed after one narrowly scoped bug fix. Physical-device and actual HTTPS-host sign-off remain pending.**

## Scope and isolation

Exactly **15 clearly labeled FICTIONAL QA members** were created through the app's Add Member workflow, with temporary logins, plus one separate administrator and one front-desk account. M14 was deleted at the end as required; **14 members and 16 accounts remain**, with no replacement or extra member created.

The cohort used new local MySQL database `gymflow_qa_20261203_d144cb4f`, a dedicated user restricted to that database, and a test server bound to **127.0.0.1:3002**. Database identity, unique gym marker and cohort counts/IDs were asserted before mutation phases. Browser checks made 100 additional target assertions. The existing regression suite used separate `gymflow_test`; its internal fixtures did not enter the 15-member cohort or its totals.

**All 19 live-table row-count/SHA-256 fingerprints matched before and after QA**, including settings, receipts, attendance and sessions. Live access was read-only fingerprinting. No real records were imported, seeded, migrated, reset or changed. The real server was not restarted or updated. No deployment, publishing, member messaging or physical tag writing occurred; the hosted demo stayed paused.

## Expected versus observed

Every row below passed. All names, contact numbers, payments and training records were fictional.

| Member | Expected scenario                                                                                   | Observed                                                                                                                                                                                                                     |
| ------ | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M01    | Temporary login, persisted session, password change and logout                                      | Login/reload worked; password change revoked old sessions and rejected the old password; new login and logout worked.                                                                                                        |
| M02    | NFC opening requires confirmation; retries stay safe; return later that day                         | No visit before confirmation; repeated/simultaneous confirmation created one visit; old checkout replay left the later visit open; same-day return and UI refresh checks passed.                                             |
| M03    | Front-desk manual fallback and role limits                                                          | A 55-minute visit was recorded; duplicate check-in/checkout was rejected; desk lookup worked while private fees/weights were denied. Phone desk flow also passed.                                                            |
| M04    | ₹2,500 signup includes first month; payment clears current balance; next month creates one ₹300 due | Signup had one joining charge and no joining-month monthly charge; payment left ₹0 due; repeated/concurrent next-month generation produced one ₹300 charge.                                                                  |
| M05    | ₹1,000 partial joining payment                                                                      | Receipt saved; ₹1,500 remained currently due.                                                                                                                                                                                |
| M06    | Paid joining fee with an overdue monthly charge                                                     | Backdated fictional membership retained ₹300 overdue after joining was paid.                                                                                                                                                 |
| M07    | Fee updates preserve old dues and receipts                                                          | Existing charge/receipt fingerprints stayed identical through test fee changes; test settings restored to ₹2,500/₹300.                                                                                                       |
| M08    | Receipt income once per payment, IST boundary, persistent INR expenses                              | ₹120.01 at 23:59:59.999 IST stayed in January; ₹34.99 at 00:00 belonged to February. January expenses ₹123.45 gave surplus −₹3.44. Retries did not duplicate expenses; empty month showed zeros.                             |
| M09    | Simultaneous attendance by separate members                                                         | M09 and M10 each received exactly one distinct open visit, then separate 45-minute checkouts.                                                                                                                                |
| M10    | Expired session/confirmation and rotated link safety                                                | Six-minute-old confirmation rejected; old rotated URL and pending confirmation rejected; other tag unchanged. After 13 simulated hours, the 12-hour session was unauthenticated and a write was denied.                      |
| M11    | Weekly weight edits, missing weeks, monthly change and privacy                                      | Editing reused the existing week; missed week stayed blank; monthly difference matched first/latest readings; one-reading and empty-month states hid change. Desk/other-member private access was denied.                    |
| M12    | Workout edits, PRs and shared leaderboard                                                           | Normalized exercise names grouped correctly; 45 kg × 8 won the PR tie. UI logging/editing updated PRs. Another member saw exercise/PR data, without private notes or body weights.                                           |
| M13    | Archive/restore retains history and controls access                                                 | Archive revoked sessions and blocked login; fees, receipts, visits, weights and workouts stayed identical; restore recovered the previous active state.                                                                      |
| M14    | Confirmed direct deletion of a marked test member                                                   | Wrong name disabled confirmation; exact name and affected counts permitted deletion without archiving. Target login/history/NFC confirmations were removed. Other 14 members' records, accounts and sessions were unchanged. |
| M15    | Advance credit, inactive attendance denial and overnight IST duration                               | ₹300 advance applied once to the next monthly due without a new receipt. Inactive tag access was denied. 11:35 pm–1:05 am across IST midnight yielded 90 minutes.                                                            |

Admin, front-desk and member navigation, server permissions, Settings, existing weekly reports, normal states and empty months/searches were checked. Multiple visits on one day counted once on the attendance leaderboard. No proposed monthly-baseline report was added.

Time-dependent billing/expiry cases used a clock override **inside the isolated test process only**. Boundary receipts were created through Record Payment and their fictional timestamps adjusted through the test-entry editor. App server, laptop and live database clocks were unchanged.

## Reconciled totals

Amounts are INR. Billed totals include issued future dues; unpaid dues are excluded from income.

| Measure                                  | Before M14 deletion | After M14 deletion |
| ---------------------------------------- | ------------------: | -----------------: |
| Members / all accounts                   |             15 / 17 |            14 / 16 |
| Issued charges / billed amount           |        31 / ₹42,300 |       29 / ₹39,500 |
| Receipts / cash received                 |         9 / ₹16,455 |        8 / ₹13,955 |
| Allocations / allocated amount           |        10 / ₹16,455 |        9 / ₹13,955 |
| Expenses / amount                        |         2 / ₹123.45 |        2 / ₹123.45 |
| December income / receipts               |         ₹16,300 / 7 |        ₹13,800 / 6 |
| Currently outstanding                    |             ₹21,645 |            ₹21,645 |
| All unpaid issued dues, including future |             ₹25,845 |            ₹25,545 |
| Visits / currently open                  |              10 / 0 |              9 / 0 |
| Weigh-ins / workouts                     |               6 / 6 |              5 / 5 |

The income reduction was exactly M14's ₹2,500 payment. Its unpaid future ₹300 due was also removed. Other members and all expenses stayed unchanged. Independent SQL totals matched the app workflow results.

## Issue found and fixed

**QA-01 — admin test-entry validation differed from member forms.** A valid 74.25 kg reading or 40.25 kg lift produced HTML `stepMismatch` in the admin editor; server edit ranges also differed from normal entry ranges. The fix aligns the existing editor/API with the normal contracts and preserves two-decimal values. Actual browser saves of both values passed, and a focused integration regression was added. Only `TestEntryActions.tsx`, `management.ts` and its integration test changed in the product/test implementation. The fix is in source and the isolated QA build; it was **not deployed to the real running app**.

No other confirmed product defects remain from this pass. One browser-harness selector was corrected and rerun; it was not an app defect.

## Validation totals

- Original suite: **60/60 passed**. After the fix: **61/61 passed**, including **14/14 management checks**; TypeScript passed.
- Additional cohort checks: **14 finance + 16 attendance/fitness + 3 expiry/rotation checks passed**.
- Browser: **12 scenario groups passed, 0 failed**, with **249 layout assertions**, **0 page errors** and 100 target assertions. The three-role matrix covered desktop 1440px and simulated 320/375/390/430px phones and was rerun after the fix.
- Browser focus traps, Escape/focus return, contained table scrolling, short-height dialogs, zoom permission/200% root text sizing, HTTP-only/Strict local-session cookie attributes and logout passed.
- Client/server builds passed before and after the fix. Existing Vite platform-script and bundle-size warnings remain; they caused no observed functional failure.

## Remaining launch checks

These were **not verified** by simulated phones or structurally valid HTTPS links:

- [ ] On the actual HTTPS host, verify valid TLS, same-origin frontend/API requests, trusted proxy scheme/host handling, secure cookies and sign-in/session continuity.
- [ ] On real iPhones/Safari and Android/Chrome, test sign-in, all member screens, keyboard, larger text/zoom, dialogs, tables, orientation and network interruptions.
- [ ] When authorized, write/read back two separately labeled writable NDEF URL tags; test OS notification/browser handoff, signed-out confirmation, repeats, simultaneous phones, return visits and overnight checkout. **No tags were programmed during QA.**
- [ ] On that host/devices, rotate each link and verify old links/pending confirmations fail. Check weak-network retries and the staff fallback. Static URLs can be copied and do not prove gym presence.

There is no remaining confirmed code blocker from the tested local workflows. **Tag-enabled/public launch sign-off is pending the actual HTTPS and physical-device checks above.** Follow `NFC-ATTENDANCE.md` for tag instructions.

Evidence and screenshots are in ignored `.local/prelaunch-qa/`; regression/typecheck logs are under `.local/`. Fixture credentials remain in the ignored QA manifest and are not included in this report. The isolated test server remains on loopback port 3002 for review; the real app and its records are untouched.
