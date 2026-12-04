# Private My Progress report

Implemented in the existing project source on **3 December 2026 (IST)**. **Not deployed.** No live database connection, record updates, migration, service or AI integration was used for this change.

## Where the member finds it

Open **My progress → Workout progress**, or select **View My Progress** from **My workouts**. The report has weekly and monthly selectors for current/past periods. The original weigh-in chart remains under **My progress → Body weight**. Existing workout logging, historical logs and all-time PRs remain in **My workouts**.

## Calculation and privacy

The read-only, member-only `gym.progress.report` endpoint uses the authenticated member's ID and existing `gym_workouts` records—the same records used by the leaderboard. It accepts no member selector. Staff and unauthenticated requests are denied; another member's records and history options are never returned. No duplicate logs or stored report snapshots are created.

Exercise identity uses the existing PR normalization: trim, collapse spaces and compare case-insensitively. Different exercise names/variants stay separate. For each exercise and period, choose the highest valid **logged kg × repetitions per set**. Ties use higher kg, then reps, then earliest log date, then lowest record ID. Integer hundredth-kg scores keep decimal ties deterministic. Logged set count is shown for context and is **not** a multiplier.

Both actual sets and their dates are displayed, with kg, repetition and kg × reps differences. The metric is labeled **Change in weight lifted per set**:

`percent change = 100 × (current − baseline) / baseline`

For **50 kg × 8 → 55 kg × 10**, this is **400 → 550, +37.5%, +5 kg and +2 reps**. It describes recorded work per set, not strength gain or a diagnosis.

- **Weekly:** selected Monday–Sunday calendar week versus the immediately preceding calendar week, even if that preceding week has no log. The current gym week is labeled **so far**.
- **Monthly:** each exercise's latest logged week versus its first logged week within that selected month. Only this view clips week buckets to month boundaries. A new month gets a fresh baseline; older periods remain selectable.
- **Insufficient data:** missing/invalid comparable sets, zero baseline, unweighted/body-weight exercise logs or only one logged monthly week show an explanation with no percentage or false decline. Body-weight weigh-ins are never queried for this calculation.

All calendar dates and “today” use **Asia/Kolkata**, with Monday-start weeks. Future logs are excluded.

## Actual focused checks

**14 automated feature checks passed**: 11 calculation cases and 3 private endpoint/database cases. Covered the +37.5% example, deterministic selection, set-count exclusion, missing calendar weeks, current-week “so far,” month clipping, per-exercise baselines, month rollover, history, zero/invalid loads and private access.

**4 focused browser scenarios passed**, including six weekly/monthly layout checks at **320px, 390px and 1440px**, with zero page errors. Verified the Workout Log entry, actual sets/deltas, missing-data messages, month reset/history, preserved Body weight tab and all-time PR display, and account switching without cached report leakage. Workout-row fingerprints matched before/after report use: no logging or duplication occurred.

Checks ran only against guarded loopback **`gymflow_test`** and a temporary local test server. Small fictional fixtures were removed afterward. No full app suite, 15-member QA, deployment, hosted-demo work, NFC tests, fee tests or unrelated module pass was run.

Evidence: ignored `.local/my-progress-focused-tests.log` and `.local/my-progress-focused/` browser results/screenshots. Implementation: `shared/workout-progress.ts`, `server/gym/progress.ts`, `client/src/gym/WorkoutProgressReport.tsx`, scoped styles, and small existing-router/member-area hooks. The shared exercise-name helper retains the existing PR behavior.

## Remaining gaps

The existing logger supports kg and repetitions, with 0 kg used for body-weight exercises. It has no equipment, per-dumbbell-versus-combined-load, pounds, duration or distance fields. The report does not infer or convert those meanings from notes. Members need consistent load conventions under the same exercise name and distinct names for different variants; mislabeled historical entries cannot be disambiguated from the current fields alone.

Reports are derived views of saved logs, so editing an old workout recomputes that historical comparison. There are no immutable report snapshots. Physical-phone/browser behavior and large-history performance were not tested in this focused pass; the mobile checks used simulated Chromium viewports. Other modules were preserved in source and deliberately not re-tested.
