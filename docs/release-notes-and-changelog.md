# LedgerWorks Release Notes & Changelog

Summary of production releases shipped on the `production` branch (derived from Git history).

---

## v1.0.34 — 2026-12-31

- Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.34`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.34.0`.
- Zero database schema changes, zero migrations.
- **Materials Paid-From Shared-Ledger Fix:**
  - Extracted `buildMaterialSourceOptions` (`apps/web/src/pages/projects/materialSourceOptions.ts`) with 4 unit tests (`apps/web/src/pages/projects/materialSourceOptions.test.ts`) so active petty cash funds only deduplicate matching `petty_cash` ledger entries and never hide shared-ledger **Cash Accounts** or **Bank Accounts** (e.g. `SKC CASH`) in **Record material purchase**.

## v1.0.33 — 2026-12-31

- Deployed live across Web, API (`green` slot), and Windows Desktop (`v1.0.33`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.33.0`.
- Database migration `0099_supplier_payment_project_billable.sql` applied cleanly (with automatic pre-migration backup via `backup-now.cmd`).
- **Supplier Payment Optional Project & Client Billable Tagging:**
  - Replaced the pre-save **Evidence / attachment** card on **New supplier payment** (`/c/:companyId/payments/new`) with an optional **Project & client billing (optional)** card (Project Autocomplete + **Billable to client** checkbox); post-save attachments remain available on the saved payment page (`/c/:companyId/payments/:paymentId`).
  - Added optional `project_id`, `is_billable`, and `billed_invoice_id` columns on `supplier_payments` (migration `0099_supplier_payment_project_billable.sql`) with index `supplier_payments_project_idx`, checks `supplier_payments_billable_requires_project` and `supplier_payments_billed_requires_billable`, and added `'supplier_payment'` to `invoice_period_items_source_type_valid`.
  - Added domain validation and `paymentBillableAmountPaise` helper (uses `advancePaise` when `> 0` so settled bill lines are never double-billed; falls back to `amountPaise` when `advancePaise === 0`) and wired `supplier_payment` across **Billable Costs**, **Project Period Billing** (including period edit-lock enforcement), and **Invoice** billed-cost links/release.
  - Updated `docs/developer-architecture-and-api.md`, `docs/ui-ux-and-architecture-flow.md`, and `docs/ui-ux-flow-explorer.html`.

## v1.0.32 — 2026-12-30

- Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.32`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.32.0`.
- Zero database schema changes, zero migrations, and zero existing data touched.
- **Frontend Session & Network Resilience Fix:**
  - Added shared resilience utilities (`apps/web/src/networkResilience.ts`) with 16 unit tests (`apps/web/src/networkResilience.test.ts`).
  - Added bounded automatic retry (`300ms`, `900ms` abort-aware backoff) for idempotent `GET` requests (excluding `/health`, which returns structured `503` bodies) on `502`/`503`/`504` and transient network errors; non-`GET` mutations are never auto-retried.
  - Added activity-aware `GET /auth/session` keep-alive in `AppLayout.tsx` while the tab is visible, online, and actively used (preserving the server's 30-minute idle timeout when genuinely idle).
  - Converted all parallel `Promise.all([requireSession(), ...])` route loaders in `apps/web/src/main.tsx` (`/bills`, `/projects`, `/vouchers`, `/vouchers/:voucherId`, `/trial-balance`, `/profit-and-loss`) to await `requireSession()` sequentially first.
  - Added a cooldown-guarded `vite:preloadError` listener and upgraded `ErrorPage.tsx` to redirect `401` responses cleanly to Sign in / Device Registration, auto-reload once on stale post-deploy chunks, preserve existing `403`/`404` messaging, and show concise diagnostics with **Try again**, **Go back**, and **Go to home** actions.

## v1.0.31 — 2026-12-30

- Deployed live across Web, API (`green` slot), and Windows Desktop (`v1.0.31`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.31.0`.
- Zero database schema changes, zero migrations, and zero existing data touched.
- **Seamless Petty Cash, Cash Position & Unused Cleanup:**
  - **New petty cash fund** now supports one-step dedicated ledger creation (`createLedger: true`) alongside automatic **Cash & Bank Accounts** registration (automatically linking an unused petty cash ledger if present, or creating a dedicated one under `Cash-in-Hand`).
  - Added direct **Transfer funds** and **View inactive accounts** links on **Cash Position** (with `?status=` / `?type=` URL filtering on **Cash & Bank Accounts**), plus an unreconciled cheques hint (`unclearedChequeCount`) linking to the **Cheque Register**.
  - Added `?deleteAccount=true` on `DELETE /c/:companyId/petty-cash/:fundId` and extended `DELETE /c/:companyId/bank-accounts/:accountId?deleteLedger=true` to safely clean up unused linked funds/accounts/ledgers inside a savepoint.
- **End-to-End Flow Clarity (P1 + P2):**
  - Added **Unposted drafts** warning banner on **Company Overview** with `?status=draft` filter toggles on **Purchase Bills**, **Client Invoices**, and **Vouchers**.
  - Added clickable **Auto: Labour / Auto: Materials / Auto: Equipment** source badges on **Purchase Bills** (read-only enrichment from `labour_attendance`, `equipment_hires`, and `material_movements`) linking back to the project's **Site Operations** tab.
  - Added inline workflow guardrail tips on **New voucher** linking to **Payments Made**, **Money Received**, or **Cash Position → Transfer funds**, and enabled 1-click **Pay** on all payable rows in **Receivable & Payable**.
  - Added **This month**, **This FY**, and **All dates** quick presets on **General Ledger**, **Show from** opening-balance links on both **Ledger** and **General Ledger**, and **Show all dates** info banner on **Bank Account**.
  - Added linked-record cross-navigation chips across **Ledger ↔ Cash & Bank Account ↔ Petty Cash Fund ↔ Cash Position**, and grouped **Settings & Setup** tabs into **Monthly controls** and **Accounts & setup**.
  - Hardened all 7 advisory/informational banners with `role="status"` and updated the legacy delete-error assertion in `e2e/accounting/chart-of-accounts.spec.ts`.

## v1.0.30 — 2026-12-30

- Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.30`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.30.0`.
- **Dynamic Petty Cash ↔ Cash & Bank Accounts Sync & Clear Delete Diagnostics:**
  - Creating or reactivating a petty cash fund automatically registers a linked `petty_cash` entry in **Cash & Bank Accounts**, and reading Cash & Bank Accounts / Cash Position / Owner Dashboard dynamically syncs missing `petty_cash` rows for active petty cash funds and for unlinked petty cash ledgers that carry a non-zero opening balance or posted voucher lines (while skipping empty zero-balance setup ledgers).
  - **New ledger** dialog now offers **Also track in Cash & Bank Accounts** (checked by default when a ledger is inferred as bank, cash, or petty cash) with an editable **Account type** selector, backed by `registerBankAccount` / `bankAccountType` on `POST /c/:companyId/ledgers`.
  - Added `DELETE /c/:companyId/petty-cash/:fundId` and a **Delete fund** button on the petty cash fund page for funds with no entries, reconciliations, or material movements.
  - Added `?deleteLedger=true` support on `DELETE /c/:companyId/bank-accounts/:accountId` (with a checkbox in the delete confirmation dialog and inline error display) so deleting an unused account can also clean up its unused linked ledger inside a savepoint.
  - Replaced generic `"This ledger has transactions"` delete errors with exact blocker diagnostics covering posted/draft voucher counts and date ranges, recorded opening balances, linked petty cash funds, linked cash/bank accounts, and other foreign-key references.
  - **General Ledger** now displays an informational banner when no entries fall in the selected range but an opening balance or draft voucher exists, explaining whether the balance comes from prior posted entries (with a one-click **Show from** button) or a recorded FY opening balance.

---

## v1.0.29 — 2026-12-28

- Deployed live across Web, API (`green` slot), and Windows Desktop (`v1.0.29`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.29.0`.
- **Project Materials — All Payable Parties & Optional Payable/Paid-From Field:**
  - Expanded the **Materials** loader to pass all active payable party types (`supplier`, `labour_contractor`, `subcontractor`, `other`) into **Payable / Paid from**, grouped cleanly under **Suppliers** and **Contractors & Payables** ahead of **Petty Cash**, **Cash Accounts**, and **Bank Accounts**.
  - Choosing a labour contractor, subcontractor, or other payable party auto-posts a matching payable bill in their account (e.g., for worker-bought materials or tool/trolley/compressor rent settled with wages), without double-counting project costs.
  - Renamed and clearly labeled **Payable / Paid from** as **optional** across quick entry and the Edit material entry dialog so purchases can be saved and moved forward even when left blank.

## v1.0.28 — 2026-12-28

- Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.28`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.28.0`.
- **Project Materials — Simplified Direct-Purchase Workflow:**
  - Removed the **Issue to site** tab and **Site stock** table from **Project → Site Operations → Materials**.
  - Replaced them with a single **Record material purchase** grid (`Save materials`), **Total materials** / **Billable materials** summary KPIs, and a streamlined **Material entries** table (showing `Type` only when historical `issue` rows exist and `Site` only on multi-site projects).
  - Updated project cost calculation (`collectProjectMaterialCostMovements` in `@ledgerworks/domain` and `cost-totals.ts` SQL) so every site material purchase counts immediately as project material cost regardless of whether `Qty` or `Billable` is set, while safely avoiding double-counting for any legacy `(siteId, materialId)` pairs with historical `issue` rows.

## v1.0.27 — 2026-12-28

- Deployed live across Web, API (`green` slot), and Windows Desktop (`v1.0.27`, migration `0098`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.27.0`.
- **Mode-filtered account selector on Customer Receipts & Supplier Payments:**
  - Replaced the **UTR / reference number** field next to **Payment mode** on **New customer receipt**, **New supplier payment**, and the bulk **Receive Selected** / **Pay Selected** dialogs with a mode-filtered **Receive into** / **Pay from** dropdown.
  - Selecting **Bank transfer**, **Cheque**, or **Card** shows your active bank accounts; selecting **Cash** shows your active cash and petty cash accounts (including custom Cash-in-Hand sub-accounts); selecting **Other** shows both.
  - Moved the required **Cheque number** field into the cheque-only details row shown when **Cheque** mode is selected, preserving cheque validation, duplicate-cheque warnings, and cheque register tracking.
  - Updated **Edit customer receipt** and **Edit supplier payment** dialogs to use the same mode-filtered account selector (while preserving reference editing for cheque or legacy entries).
- **Project Sub-Sites — Duplicate Auto-Site Fix & Merge/Delete Action:**
  - Fixed `resolveOptionalProjectSiteInTx` (`apps/server/src/projects/default-site.ts`) to serialize per-project auto-site creation via `pg_advisory_xact_lock` and re-query live `dimension_values` rows in-transaction, and updated `recordAttendanceWithBillsInTx` to carry forward the newly created site across batched rows—preventing duplicate `-MAIN-2`, `-MAIN-3`, and `-MAIN-4` sites on single-location projects.
  - Added `DELETE /c/:companyId/projects/:projectId/sites/:siteId` (optional `reassignToSiteId`) to dynamically discover every foreign-key column referencing `public.dimension_values` via PostgreSQL `pg_constraint` and atomically reassign all non-empty tables (including posted `voucher_lines` under transaction-scoped `app.allow_posted_voucher_mutation`) before deleting a sub-site, with a matching **Delete site** confirmation dialog in **Project → Sub-sites**.
  - Updated cash, petty cash, and bank account classification (`listCategorizedCashAndBankOptions` / `isCashOrBankLedger`) to walk the full `ledgerGroups` ancestor hierarchy and match custom cash/petty-cash/bank group names dynamically without cross-contaminating categories when a company only has one account type; preserved inactive linked sources in the Edit Material dialog and guarded quick-entry rows against stale deleted site IDs.
  - Merged and removed the 5 duplicate auto-created sites across `PRJ-001`, `PRJ-003`, and `PRJ-005` on the live SK Construction database so every project has one `-MAIN` site.
- **Project Materials — Direct Purchases, Inline Creation, Petty Cash/Cash/Bank & Client-Safe Billing (`0098_material_direct_amount_and_cash_bank.sql`):**
  - Updated the **Materials → Receive stock (GRN)** grid to: `Material *` (inline-creatable via `+ Add "..."`), optional `Narration`, optional `Qty`, manual `Amount (₹) *` (removed `Rate` and `GRN / Challan #` columns), grouped `Supplier / Paid from` (**Suppliers**, **Petty Cash** funds, **Cash Accounts**, **Bank Accounts**), and **Billable**.
  - Selecting a **Supplier** auto-posts a linked supplier bill matching the exact amount; selecting a **Petty Cash** fund auto-posts a payment voucher and non-billable petty cash expense; selecting a **Cash** or **Bank** account auto-posts a payment voucher.
  - Direct/billable receipts bypass unissued Site Stock and count directly as project material cost with no double-counting across bills, vouchers, or petty cash entries.
  - When billed onto a **Client Bill** (period billing, PDF/Excel statement, share preview, and invoice lines), billable receipts show only **Material name**, **Narration** (if given), **Amount**, and **Qty** (if given) — hiding supplier, petty cash, cash, and bank details.

## v1.0.26 (`e7449fb`) — 2026-12-26

- Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.26`).
- Published and silently upgraded local `LedgerWorks.exe` to `v1.0.26.0`.
- **Complete Encrypted Backup v2 (`ledgerworks-git-backup-v2`):**
  - Added encrypted `server-config.lwpack.enc` (`server/.env`, `deploy/.env`, `s3.json`, `Caddyfile`, `active-slot.json`, bridge/helper scripts) and crash-consistent `attachments.lwpack.enc` (full S3 API export of `ledgerworks-attachments`, auto-chunked at 45 MiB) to daily Git branch backups and local `restic`.
  - Added `decrypt-backup.mjs --unpack`, `--restore-config` support in `restore-from-git.mjs`, automatic S3 30-dump pruning, and `restic check --read-data-subset=5%`.

## v1.0.25 (`c30f766`) — 2026-12-26

- **One-Click Git Backup Restore (UI + Windows Launcher):**
  - Added Owner-only **Git backup snapshots (one-click restore)** panel on `/backups` with confirmation dialog, `Database only` / `Database + Codebase` scope toggle, `RESTORE` guard, and live status polling.
  - Added `deploy/windows/restore-from-git.mjs` and double-click launcher `Restore-From-Git.cmd` (synced to `server\` and `D:\LedgerWorks-Backups\`), featuring SHA-256 checksum checks, `pg_restore --list` validation, automatic pre-restore safety dumps (newest 5 retained), automatic rollback on failure, and `--test-only` dry-run mode.
  - Added supervisor loopback endpoints (`GET /backups/git-branches`, `GET /backups/restore-status`, `POST /backups/restore-git`) and Owner API routes (`GET /admin/backups/git-branches`, `POST /admin/backups/restore-git`).

## Daily Encrypted Git Backups (`8f4af09`) — 2026-12-26

- Added `deploy/windows/git-backup-lib.mjs`, unit tests (`git-backup-lib.test.mjs`), and standalone decryptor (`decrypt-backup.mjs`).
- Pushes **full codebase + `LWENC1` AES-256-GCM encrypted DB dump & roles + `manifest.json`** to timestamped Git branches (`backup/YYYY-MM-DD_HH-MM-SS`) without modifying `production`, `HEAD`, or `.git/index`.
- Automatically prunes remote `backup/*` branches outside the newest **7 distinct calendar dates**.
- Added **15-minute internet catch-up** via both the supervisor scheduler and `LedgerWorks-DailyBackup` Windows Scheduled Task so offline days catch up automatically as soon as connectivity returns.
- Fixed `git bundle` execution on Windows hosts without native `git.exe` via WSL (`wsl.exe -d Ubuntu -- sh -eu <temp-script>`).

## Core Accounting & Project Billing Upgrades (`7d43d07`) — 2026-12-25 / 26

- Dynamic edit/delete support for standalone posted vouchers with automatic reversal cleanup.
- Added equipment hire meter readings (`0097_equipment_hire_readings.sql`) and live amount grids across project sections.

## v1.0.23 (`f9898d0`) — 2026-12-25

- Added CLI/startup backfill for cash expense and claim party lines (`backfill-cash-party-lines`).
- Settled liability office expenses accurately in ageing reports and the Owner dashboard.

## v1.0.21 (`ca67977`) — 2026-12-25

- Auto-posted supplier bills for equipment hire (`backfill-equipment-hire-bills`) and material receipts (`backfill-material-receipt-bills`).
- Auto-posted labour attendance entries and synchronized expense/claim party ledgers and ageing.

## v1.0.20 (`359852b`) — 2026-12-25

- Dynamically settled contact opening balances (Dr/Cr) against receipts and payments across Receivables, Payables, Ageing, and the Owner dashboard.

## v1.0.19 (`8be69e6`) — 2026-12-24

- Allowed audited edit/delete of standalone posted vouchers (`0096_allow_audited_posted_voucher_mutation.sql`).
- Added smart party/contact delete and fixed opening balance reversal math.

## v1.0.18 (`0dc206b`) — 2026-12-24

- Included contact opening balances across Receivables, Payables, Ageing, and Dashboard with safe edit/delete flows.

## v1.0.17 (`382c3c4`) — 2026-12-24

- Added Opening Balance (Dr/Cr) fields directly to Ledger and Contact create/edit forms.

## v1.0.16 (`411b7e5`) — 2026-12-23

- Added Opening Balance (Dr/Cr) support on Cash/Bank account create and edit forms.

## Automated Daily Backup Trigger (`6e5ed13`) — 2026-12-22

- Added automatic daily backup trigger on production login (`POST /backups/trigger-if-due`) and every 24h while live.

## v1.0.15 (`cd90946`) — 2026-12-21

- Enforced **period bill edit lock** (`0095_period_bill_edit_lock.sql`) with explicit Owner unlock approval before modifying locked period bills.

## Summary-Only Receivable/Payable Print (`661c463`)

- Added summary-only print mode on the Receivable/Payable report dialog.

## Contact Code Removal & Label Updates (`ff2b8a1`, `08cefc0` / v1.0.11)

- Removed contact code fields across Web, Desktop, and Server.
- Updated "Parties" UI labels to "Contacts", expanded full-flow E2E suite, and released Desktop `v1.0.11`.

## Desktop Auto-Upgrade & Zero-Downtime Blue-Green (`ee8deae`, `eb6c50d` / v1.0.10, `c1e06b8`, `7646ada`)

- Added **zero-downtime blue-green deployment** (`deploy/scripts/deploy-live.ps1`, `rollback-live.ps1`, `setup-blue-green.ps1`, `blue-green-lib.mjs`) with Caddy `:8080` + loopback admin `:2019` and supervisor control plane `:48081`.
- Added automatic silent local NSIS Desktop upgrade (`--updated /S`) on every Desktop deploy.
- Disabled HTML caching for SPA routes so browsers always load the newest bundle immediately after cutover.

## v1.0.6 (`f22ec2c`, `95b71ef`)

- Simplified purchase bill entry form and fixed validation highlighting.
- Added manual additional advance payment & adjustment support (`0093_supplier_payment_advances.sql`) and fixed PowerShell BOM handling in deploy scripts.
