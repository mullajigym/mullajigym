# Live finance and test-record management verification

Verified locally on 3 December 2026 (IST). The existing React/Express/tRPC/Drizzle/MySQL project and membership plan were retained.

## Receipt income and expenses — passed

- Income reads the existing payment ledger directly, once per receipt. Unpaid dues are excluded; splitting a payment into multiple allocations does not multiply income.
- A receipt one millisecond before IST month start stays in the previous month. A receipt exactly at IST month start belongs to the next month. Archived-member receipts remain included.
- Past-dated expenses persist integer paise, payment date, category, description and payment method. Sequential and concurrent retries create one expense, and conflicting retries are rejected.
- Monthly income, expenses and surplus match stored records. Empty months return zeros and an empty ledger.
- Browser checks added, edited and deleted a fictional expense in the isolated database and confirmed refreshed totals.

## Member and individual test-entry actions — passed

- Edit, Archive/Restore and Delete Test Member are separate actions. Editing profile details does not rewrite issued dues or paid receipts.
- Archive/restore retain financial, attendance and training history. Archived logins and new check-ins are blocked; billing checks the current active status while holding the member lock.
- Active test member A was deleted without archiving first. Member B's profile, login and saved records stayed intact, and receipt income was recalculated.
- Confirmation requires the exact displayed name, an actor-bound unexpired token and an unchanged snapshot of affected records. Reused and stale confirmations are rejected.
- An injected deletion failure rolled back the entire operation. Cross-member allocations block deletion.
- Undesignated live records are protected. Explicit test designation requires confirmation and a reason. Isolation is restricted to the loopback `gymflow_test` database.
- Individual test dues, payments, visits, weights, workouts and expenses support editing/deletion. Related protected financial history is guarded. Deleting a test receipt reapplies eligible surviving test credit. Duplicate weight weeks and open visits are rejected.

## Footer and existing billing — passed

- Footer reads **Powered by EvolveX Studio**. GymFlow branding and the configured **Mulla ji gym** name remain.
- First-month-included regression: configured ₹2,500 joining charge at signup, ₹0 outstanding after payment, and exactly one configured ₹300 monthly charge the following month. Month-end anchors and previously issued receipts remain preserved.
- The signup form retains the included-month explanation, separate monthly date and default-off test checkbox.
- Desktop and 390px browser layouts were checked; no browser page errors were recorded.

## Checks and live-data protection

All **48 automated tests** passed across the six test files. TypeScript checking and the production client/server build passed. Vite reported the existing platform-script and bundle-size warnings.

Fictional write/delete checks used only `gymflow_test`. The main database received a schema-only migration adding five empty tables. Per-row SHA-256 comparisons confirmed that existing members, accounts, fee settings, dues, receipts, allocations, attendance, weights and workouts were unchanged. No live expense, test designation, archive or management action was created. No database reset, real enrollment, scheduled pricing, founding-member override or live balance correction was performed.

The updated local server responded on localhost and the hotspot IP from this laptop. Access to this updated version from the teammate's laptop and a physical phone remains unverified; the phone checks used a browser viewport. Destructive live-data actions were deliberately not exercised.

Machine-readable check results and screenshots are retained in ignored `.local/preview-checks/`; test logs and live-data comparison evidence are under ignored `.local/`.
