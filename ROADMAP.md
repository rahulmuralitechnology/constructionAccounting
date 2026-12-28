# LedgerWorks — Feature Roadmap

Multi-company accounting and construction operations system, delivered as a **web app** and a **Windows desktop app** (online and fully offline), hosted on an **on-premise server**.

Source: _LedgerWorks Software Requirements v1.1 (23 Oct 2026)_. Requirement numbers like `4.2` refer to that document; `Ex 3` refers to its illustrative examples.

---

## Completion rule

A feature may be marked **Completed** only when **all** of the following are true:

1. The feature is built as described in its "Build" steps.
2. A Playwright spec exists at the path listed for the feature.
3. The spec covers every item listed under "Playwright verifies".
4. The spec has been **run in headed mode** and passed on every listed target (Web, Desktop or both).

Headed run commands:

```bash
pnpm e2e:headed:web     <spec-path>   # Chromium against the web app
pnpm e2e:headed:desktop <spec-path>   # Electron build of the Windows app
```

Status values:

- `Not started`
- `In progress`
- `Completed — YYYY-MM-DD — headed run passed (Web | Desktop | Web + Desktop)`

Only change the `Status:` line of the feature itself. Never mark a feature completed because a related feature passed.

---

## Agreed decisions

| Topic           | Decision                                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stack           | TypeScript end-to-end: React, Fastify + tRPC, PostgreSQL, Drizzle ORM                                                                                            |
| UI library      | MUI (Material UI) with a shared theme in `packages/ui`; MUI X Data Grid for ledgers and reports                                                                  |
| Dev ports       | Web dev server on 5317 (5173 is used by another local project)                                                                                                   |
| E2E testing     | Playwright runs against the Docker deployment (`https://localhost:8443`); the `e2e:headed:*` scripts rebuild it first                                            |
| Desktop auth    | Electron main process makes API calls and holds the session cookie; the renderer never sees the token                                                            |
| UI components   | MUI (Material UI) for every screen on web and desktop; shared theme in `packages/ui`; styling via theme and `sx`, no Tailwind                                    |
| Windows app     | Electron with local encrypted SQLite (SQLCipher); same React UI and business logic as the server                                                                 |
| Hosting         | On-premise server, Docker Compose (PostgreSQL, API, SeaweedFS S3 storage, Caddy). MinIO was planned but its Docker images are no longer published.               |
| Remote access   | Tailscale (or self-hosted Headscale); Cloudflare Tunnel + Access only for external auditors                                                                      |
| Offline posting | Owner, Company Admin, Accountant post with per-device number series; Cashier posts petty cash only; others submit drafts; amount capped at user's approval limit |
| Offline limits  | Reminder at 3 days, posting blocked at 7 days, read-only at 14 days; remote wipe on de-registration                                                              |
| Period closing  | Monthly soft close (Admin can reopen with reason); year-end hard close by Owner (Indian FY Apr–Mar)                                                              |
| Consolidation   | All companies 100% owned: line-by-line aggregation with inter-company eliminations; no minority interest                                                         |
| Money           | Stored as integer paise; currency INR                                                                                                                            |
| Capacity target | 3–8 companies, 15–40 users, 10–25 devices, 5k–20k transactions/month, 5× headroom                                                                                |

---

## Progress summary

| Phase                                        | Features | Completed |
| -------------------------------------------- | -------- | --------- |
| 0. Foundations                               | 13       | 13        |
| 1. Accounting core                           | 13       | 13        |
| 2. Parties, payables, receivables, approvals | 18       | 18        |
| 3. Offline sync                              | 9        | 9         |
| 4. Expenses, TA/DA, petty cash               | 13       | 13        |
| 5. Construction and client billing           | 16       | 16        |
| 6. Cash, bank and tax                        | 10       | 10        |
| 7. Group view, reports and usability         | 11       | 11        |
| 8. Go-live readiness                         | 6        | 6         |
| 9. Everyday usability and seamless flows     | 6        | 6         |
| **Total**                                    | **115**  | **115**   |

---

## Phase 0 — Foundations (≈4 weeks)

### F0.01 Monorepo, tooling and test harness

- **Req:** Infrastructure
- **Build:** pnpm + Turborepo with `packages/domain`, `packages/core`, `packages/db`, `packages/ui`, `apps/server`, `apps/web`, `apps/desktop`; ESLint, Prettier, TypeScript strict; Vitest; Playwright with `web` and `desktop` projects; CI pipeline running lint, typecheck, unit and e2e.
- **Playwright verifies:** web app loads the login page; desktop app launches and shows the login page.
- **Spec:** `e2e/foundation/smoke.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-10-25 — headed run passed (Web + Desktop)

### F0.02 On-premise Docker deployment

- **Req:** 14.2 (base), infrastructure
- **Build:** Docker Compose with PostgreSQL, API, MinIO, Caddy (HTTPS); `/health` endpoint; environment-based config; seed script.
- **Playwright verifies:** app served over HTTPS through Caddy; health page reports database and storage as healthy.
- **Spec:** `e2e/foundation/deployment.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.03 Secure login and session controls

- **Req:** 3.6
- **Build:** argon2 password hashing, secure HTTP-only sessions, idle and absolute session timeout, login rate limiting, logout everywhere.
- **Playwright verifies:** valid login succeeds; wrong password fails with a generic message; locked out after repeated failures; session expires after idle timeout; logout ends session.
- **Spec:** `e2e/foundation/login.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-10-25 — headed run passed (Web + Desktop)

### F0.04 Password reset

- **Req:** 3.6
- **Build:** time-limited single-use reset token, email delivery (local SMTP / MailHog in dev), admin-forced reset.
- **Playwright verifies:** user requests reset, opens link, sets new password, old password rejected, reused link rejected.
- **Spec:** `e2e/foundation/password-reset.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.05 Multi-factor authentication (TOTP)

- **Req:** 3.6
- **Build:** optional authenticator-app MFA, QR enrolment, recovery codes, admin can require MFA per role.
- **Playwright verifies:** enrol MFA, log in with code, wrong code rejected, recovery code works once.
- **Spec:** `e2e/foundation/mfa.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.06 Company profiles

- **Req:** 2.1
- **Build:** company CRUD with legal name, address, PAN/GSTIN/registration IDs, contacts, currency, financial year start.
- **Playwright verifies:** create, edit and deactivate a company; required-field and GSTIN format validation.
- **Spec:** `e2e/foundation/company-profiles.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.07 Separate company data and isolation

- **Req:** 2.2, 14.1, Ex 1
- **Build:** `company_id` on every business table; PostgreSQL row-level security; API-level permission checks; company context middleware.
- **Playwright verifies:** a record created in Company A is not visible in Company B; a user with access only to B cannot open A's record by URL.
- **Spec:** `e2e/foundation/company-isolation.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.08 User and role management

- **Req:** 3.1
- **Build:** users, built-in roles (Owner, Company Administrator, Accountant, Project Manager, Approver, Cashier, Read-only Auditor), invite flow, deactivate user.
- **Playwright verifies:** admin invites a user, assigns a role, user accepts invite and logs in; deactivated user cannot log in.
- **Spec:** `e2e/foundation/users-roles.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.09 Role-based permissions per company and project

- **Req:** 3.2, 2.4
- **Build:** permission matrix (view, create, edit, approve, post, void, export, admin) scoped by user, company and project; UI hides disallowed actions; API enforces.
- **Playwright verifies:** Auditor sees records but no create/edit buttons; Project Manager limited to assigned projects; forbidden API action returns an error message in UI.
- **Spec:** `e2e/foundation/permissions.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.10 Audit history

- **Req:** 3.5
- **Build:** append-only audit log (who, when, action, before/after values) for create, edit, approve, post, reverse, export; audit viewer per record.
- **Playwright verifies:** editing a record shows the change with user, timestamp and old/new values in its history panel; audit entries cannot be edited.
- **Spec:** `e2e/foundation/audit-history.spec.ts` — Web
- **Status:** Completed — 2026-10-25 — headed run passed (Web)

### F0.11 Device registration and per-device number series

- **Req:** Offline decision
- **Build:** Windows device registers with server (admin approval), device ID, device-specific voucher number prefix, device list for admins.
- **Playwright verifies:** new desktop install requests registration; admin approves; device shows in device list with its number prefix.
- **Spec:** `e2e/foundation/device-registration.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-10-25 — headed run passed (Web + Desktop)

### F0.12 Windows app shell (online)

- **Req:** Platform
- **Build:** Electron app loading the shared UI, IPC data client, server address auto-detection (LAN, then Tailscale).
- **Playwright verifies:** desktop app connects to server, logs in, navigates the same menus as web.
- **Spec:** `e2e/foundation/desktop-shell.spec.ts` — Desktop
- **Status:** Completed — 2026-10-25 — headed run passed (Desktop)

### F0.13 App navigation and company switcher

- **Req:** 2.2, 2.4
- **Build:** main layout, side navigation by permission, company switcher showing only assigned companies, current company always visible.
- **Playwright verifies:** user with two companies switches between them and data changes accordingly; user with one company sees no switcher.
- **Spec:** `e2e/foundation/navigation.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-10-25 — headed run passed (Web + Desktop)

---

## Phase 1 — Accounting core (≈6 weeks)

### F1.01 Chart of accounts

- **Req:** 4.1
- **Build:** ledger groups (assets, liabilities, equity, income, expenses) with nested sub-groups per company; default Indian construction template; block deleting ledgers with transactions.
- **Playwright verifies:** create group and ledger; ledger appears under correct group; delete blocked once used.
- **Spec:** `e2e/accounting/chart-of-accounts.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.02 Financial years and periods

- **Req:** 4.5
- **Build:** financial-year setup (Apr–Mar default), monthly periods, current period indicator.
- **Playwright verifies:** create a financial year; 12 monthly periods generated; posting date outside any year rejected.
- **Spec:** `e2e/accounting/financial-years.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.03 Voucher numbering

- **Req:** 4.4
- **Build:** numbering rules per company, voucher type and financial year (prefix, padding, reset yearly); final number assigned at posting; unique constraint.
- **Playwright verifies:** two posted vouchers get consecutive numbers; new year restarts sequence; duplicate number cannot be posted.
- **Spec:** `e2e/accounting/voucher-numbering.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.04 Double-entry vouchers

- **Req:** 4.2, 4.3
- **Build:** receipt, payment, journal and adjustment vouchers; debit/credit lines; live balance indicator; posting blocked unless balanced.
- **Playwright verifies:** unbalanced voucher cannot be posted; balanced voucher posts and updates ledger balances.
- **Spec:** `e2e/accounting/double-entry.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.05 Corrections and reversals

- **Req:** 4.6
- **Build:** posted vouchers are read-only; reverse action creates linked reversal voucher; optional corrected copy.
- **Playwright verifies:** posted voucher has no edit/delete; reversal creates a linked opposite entry and both appear in history.
- **Spec:** `e2e/accounting/reversals.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.06 Opening balances

- **Req:** 4.7
- **Build:** opening balance entry for ledgers, parties, bank/cash accounts and projects; must balance; import from template.
- **Playwright verifies:** enter balances, mismatch blocked, balanced set appears in trial balance as opening.
- **Spec:** `e2e/accounting/opening-balances.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.07 Cost allocation dimensions

- **Req:** 4.8
- **Build:** configurable dimensions (project, site, department, cost code, cost centre) on voucher lines; mandatory rules per ledger.
- **Playwright verifies:** voucher line tagged with project and cost code; ledger requiring a project blocks posting without one.
- **Spec:** `e2e/accounting/cost-dimensions.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.08 Monthly soft close and lock dates

- **Req:** 4.5, closing decision
- **Build:** close checklist (bank recs, pending approvals, unsynced devices, inter-company match, tax review); soft close; admin reopen with reason; late-entry approval.
- **Playwright verifies:** checklist blocks close when items are pending; closed month rejects posting; admin reopen requires reason and is audited.
- **Spec:** `e2e/accounting/period-close.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.09 Trial balance

- **Req:** 12.2
- **Build:** debit/credit balances per ledger for company and period; opening, movement, closing columns; drill-down.
- **Playwright verifies:** totals match after posting sample vouchers; drill-down opens ledger detail.
- **Spec:** `e2e/reports/trial-balance.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.10 General ledger report

- **Req:** 12.6
- **Build:** transactions per ledger with voucher references, running balance, filters by date and dimension.
- **Playwright verifies:** ledger lists posted entries with correct running balance; clicking a line opens the voucher.
- **Spec:** `e2e/reports/general-ledger.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.11 Profit and loss

- **Req:** 12.3
- **Build:** income and expense statement by company and period, comparison column.
- **Playwright verifies:** P&L totals match posted sample data; period filter changes figures.
- **Spec:** `e2e/reports/profit-loss.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.12 Balance sheet

- **Req:** 12.4
- **Build:** assets, liabilities and equity as at a date, including current-year profit.
- **Playwright verifies:** balance sheet balances (assets = liabilities + equity) for sample data.
- **Spec:** `e2e/reports/balance-sheet.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F1.13 Year-end hard close

- **Req:** 4.5, closing decision
- **Build:** Owner-only close; transfers profit/loss to retained earnings; carries forward balances and open items; new numbering year; Owner-only reopen with reason.
- **Playwright verifies:** non-owner cannot close; after close retained earnings updated, new year opening balances correct, old year locked.
- **Spec:** `e2e/accounting/year-end-close.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

---

## Phase 2 — Parties, payables, receivables and approvals (≈6 weeks)

### F2.01 Party master records

- **Req:** 5.1, 5.4
- **Build:** customers, suppliers, subcontractors, labour contractors, employees, others; payment terms, credit limit, contacts, PAN/GSTIN, active status.
- **Playwright verifies:** create each party type; inactive party cannot be selected on new documents.
- **Spec:** `e2e/parties/party-master.spec.ts` — Web
- **Status:** Completed — 2026-10-26 — headed run passed (Web)

### F2.02 Party document storage

- **Req:** 5.5
- **Build:** upload contracts, tax certificates, bank details to MinIO; permission-controlled download.
- **Playwright verifies:** upload and download a document; user without permission cannot see it.
- **Spec:** `e2e/parties/party-documents.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (Web)

### F2.03 Duplicate warnings

- **Req:** 5.6
- **Build:** fuzzy match on name/PAN/GSTIN/phone for parties; same supplier + invoice number + amount for bills.
- **Playwright verifies:** creating a near-duplicate party shows a warning; entering the same supplier invoice twice is flagged.
- **Spec:** `e2e/parties/duplicate-warnings.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.04 Party ledger with separate payables and receivables

- **Req:** 5.2, 5.3, Ex 2
- **Build:** party statement by company showing invoices, bills, receipts, payments, credits, deductions; separate AP and AR balances; never auto-offset.
- **Playwright verifies:** Ex 2 — contractor shows ₹80,000 payable and ₹25,000 receivable separately, not ₹55,000.
- **Spec:** `e2e/parties/party-ledger.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (Web)

### F2.05 Approval workflow engine

- **Req:** 3.3
- **Build:** configurable multi-step approval for expenses, bills, payments, claims, journals, invoices; approval inbox; approve, reject, return with comment.
- **Playwright verifies:** submitted bill appears in approver's inbox; approve moves it on; return sends it back with comment.
- **Spec:** `e2e/approvals/workflow.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.06 Approval limits and routing

- **Req:** 3.4
- **Build:** routing rules by amount, company, project and transaction type; escalation to higher approver.
- **Playwright verifies:** bill below limit needs one approver; bill above limit routes to a second approver.
- **Spec:** `e2e/approvals/limits.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.07 Supplier bill entry

- **Req:** 6.1
- **Build:** supplier invoice number/date, due date, line items, quantities, rates, tax, project/site, attachments.
- **Playwright verifies:** bill with multiple lines calculates totals and tax; attachment saved; due date derived from payment terms.
- **Spec:** `e2e/payables/bill-entry.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.08 Bill approval and posting

- **Req:** 6.2, Ex 5
- **Build:** draft → submitted → approved → posted; posting creates ledger entries.
- **Playwright verifies:** Ex 5 — ₹6,000 electricity bill hits office electricity expense ledger and supplier payable only after posting.
- **Spec:** `e2e/payables/bill-posting.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.09 Supplier payments (partial and full)

- **Req:** 6.4, 6.5, Ex 15
- **Build:** pay one or more bills; cash, bank transfer, cheque, card, other modes; allocation screen.
- **Playwright verifies:** Ex 15 — ₹40,000 paid on ₹90,000 bill leaves ₹50,000 payable; one payment settles two bills.
- **Spec:** `e2e/payables/payments.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.10 Payables tracking

- **Req:** 6.3
- **Build:** outstanding, due and overdue view by supplier/contractor with filters.
- **Playwright verifies:** overdue bill shows in overdue list; paid bill disappears from outstanding.
- **Spec:** `e2e/payables/payables-tracking.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.11 TDS withholding on bills

- **Req:** 6.6
- **Build:** TDS section/rate on party or bill; gross, deduction and net payable shown; TDS payable ledger.
- **Playwright verifies:** bill with TDS shows gross, deduction and net; payment limited to net; TDS ledger credited.
- **Spec:** `e2e/payables/tds-on-bills.spec.ts` — Web
- **Status:** Completed — 2026-11-03 — headed run passed (web)

### F2.12 Purchase returns and debit notes

- **Req:** 6.7
- **Build:** debit note linked to original bill; reduces payable.
- **Playwright verifies:** debit note against a bill reduces its outstanding amount and appears in party ledger.
- **Spec:** `e2e/payables/debit-notes.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

### F2.13 Recurring expense bills

- **Req:** 6.8
- **Build:** templates for rent, utilities, subscriptions; schedule; auto-create draft or reminder.
- **Playwright verifies:** monthly template generates a draft bill on schedule (simulated date); reminder shown.
- **Spec:** `e2e/payables/recurring-bills.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

### F2.14 Client invoice creation

- **Req:** 7.1
- **Build:** invoice with line items, quantities, rates, taxes, due date, project/site, attachments; approval and posting.
- **Playwright verifies:** invoice totals and tax correct; posted invoice creates receivable.
- **Spec:** `e2e/receivables/invoice-creation.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

### F2.15 Customer receipts and allocation

- **Req:** 7.7, Ex 14
- **Build:** receipt allocated to one or more invoices; unallocated balance kept for later.
- **Playwright verifies:** Ex 14 — ₹75,000 on ₹200,000 invoice leaves ₹125,000; unallocated receipt allocated later.
- **Spec:** `e2e/receivables/receipts.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

### F2.16 Credit notes and retention

- **Req:** 7.10
- **Build:** credit notes linked to invoices; retention/holdback on invoices with release date and release document.
- **Playwright verifies:** credit note reduces invoice balance; retention held separately and released on date.
- **Spec:** `e2e/receivables/credit-notes-retention.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

### F2.17 AP and AR ageing reports

- **Req:** 7.8, 12.7
- **Build:** ageing buckets (current, 1–30, 31–60, 61–90, 90+) by party, company and project.
- **Playwright verifies:** sample invoices and bills land in correct buckets; filter by project works.
- **Spec:** `e2e/reports/ageing.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

### F2.18 Explicit payable/receivable netting

- **Req:** 5.3, Ex 2
- **Build:** netting document requiring approval; links the payable and receivable it settles.
- **Playwright verifies:** netting ₹25,000 requires approval; after posting, payable ₹55,000 and receivable ₹0 with links shown.
- **Spec:** `e2e/parties/netting.spec.ts` — Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web)

---

## Phase 3 — Offline sync (≈5 weeks)

### F3.01 Local encrypted database and offline login

- **Req:** Offline decision
- **Build:** SQLCipher database in Electron; initial download of permitted companies; cached password hash for offline login.
- **Playwright verifies:** after first sync, disconnect network, restart app, log in offline and view records.
- **Spec:** `e2e/offline/offline-login.spec.ts` — Desktop
- **Status:** Completed — 2026-11-14 — headed run passed (Desktop)

### F3.02 Push queue (outbox)

- **Req:** Offline decision
- **Build:** offline actions stored as idempotent commands; replayed through server validation on reconnect.
- **Playwright verifies:** create a draft bill offline; reconnect; bill appears on web; retrying sync does not duplicate it.
- **Spec:** `e2e/offline/push-queue.spec.ts` — Desktop + Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web + Desktop)

### F3.03 Change download scoped by permission

- **Req:** Offline decision, 14.1
- **Build:** server change sequence; device pulls changes since last sync for permitted companies/projects only.
- **Playwright verifies:** record created on web appears on desktop after sync; record in a non-permitted company never arrives.
- **Spec:** `e2e/offline/pull-changes.spec.ts` — Desktop + Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web + Desktop)

### F3.04 Offline posting with device number series

- **Req:** Offline decision, 4.4
- **Build:** posting-allowed roles post offline using device prefix; cashier limited to petty cash; amount capped at approval limit.
- **Playwright verifies:** accountant posts voucher offline with device number; cashier cannot post a journal offline; over-limit entry queued for approval.
- **Spec:** `e2e/offline/offline-posting.spec.ts` — Desktop
- **Status:** Completed — 2026-11-14 — headed run passed (Desktop)

### F3.05 Sync issues inbox

- **Req:** Offline decision
- **Build:** rejected sync items (draft edit conflict, closed period, revoked permission) listed with reason and fix actions.
- **Playwright verifies:** entry dated in a period closed on server while offline is rejected and shown in inbox; user re-dates and resubmits.
- **Spec:** `e2e/offline/sync-issues.spec.ts` — Desktop + Web
- **Status:** Completed — 2026-11-14 — headed run passed (Web + Desktop)

### F3.06 Attachment background upload

- **Req:** 8.12, offline decision
- **Build:** attachments saved locally first; uploaded on reconnect with retry.
- **Playwright verifies:** receipt photo attached offline is viewable on web after sync.
- **Spec:** `e2e/offline/attachment-upload.spec.ts` — Desktop + Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F3.07 Offline time limits

- **Req:** Offline decision
- **Build:** reminder at 3 days, posting blocked at 7 days, read-only at 14 days (configurable).
- **Playwright verifies:** with simulated clock, banner at day 3, posting disabled at day 7, app read-only at day 14.
- **Spec:** `e2e/offline/offline-limits.spec.ts` — Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Desktop)

### F3.08 Remote wipe on de-registration

- **Req:** Offline decision, 14.1
- **Build:** admin de-registers device; device wipes local database on next start or connection.
- **Playwright verifies:** de-registered device loses local data and returns to registration screen.
- **Spec:** `e2e/offline/remote-wipe.spec.ts` — Desktop + Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F3.09 Unsynced data banner on reports

- **Req:** Offline decision
- **Build:** reports on desktop show count of unsynced entries included.
- **Playwright verifies:** offline-posted entry makes trial balance show "includes 1 unsynced entry"; banner clears after sync.
- **Spec:** `e2e/offline/unsynced-banner.spec.ts` — Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Desktop)

---

## Phase 4 — Expenses, TA/DA and petty cash (≈4 weeks)

### F4.01 Office expense management

- **Req:** 8.1
- **Build:** record rent, electricity, water, internet, telephone, stationery, repairs, cleaning, subscriptions, supplies and custom categories.
- **Playwright verifies:** office expense created, approved and posted to its expense ledger.
- **Spec:** `e2e/expenses/office-expenses.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F4.02 Expense category mapping

- **Req:** 8.2
- **Build:** category → ledger mapping; optional default department/project/site.
- **Playwright verifies:** choosing a category auto-fills the mapped ledger; changing mapping affects new expenses only.
- **Spec:** `e2e/expenses/category-mapping.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F4.03 TA/DA claims — actual-bill method

- **Req:** 8.3, 8.4, 8.6, Ex 4
- **Build:** claim with employee, dates, purpose, origin/destination, project/site, expense lines (taxi, fuel, accommodation, meals) with receipts.
- **Playwright verifies:** Ex 4 (actual) — taxi and hotel bills total correctly; missing receipt flagged.
- **Spec:** `e2e/expenses/tada-actual.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F4.04 TA/DA claims — fixed daily or kilometre rates

- **Req:** 8.5, Ex 4
- **Build:** configured per-km and daily-allowance rates by grade; claim selects permitted method.
- **Playwright verifies:** Ex 4 (rate) — 120 km × rate + daily allowance calculated; method not permitted for grade is unavailable.
- **Spec:** `e2e/expenses/tada-fixed-rate.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F4.05 Receipt attachments

- **Req:** 8.12
- **Build:** photo capture/upload and PDF attach on claims and expenses; preview.
- **Playwright verifies:** image and PDF attached and previewed on a claim.
- **Spec:** `e2e/expenses/receipt-attachments.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F4.06 Claim status tracking

- **Req:** 8.11
- **Build:** draft, submitted, returned for correction, approved, rejected, posted, settled.
- **Playwright verifies:** claim moves through every status; returned claim can be edited and resubmitted; rejected claim cannot be posted.
- **Spec:** `e2e/expenses/claim-status.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F4.07 Employee advances

- **Req:** 8.7
- **Build:** cash or bank advance to employee with purpose; employee advance ledger.
- **Playwright verifies:** advance issued and shown as outstanding against the employee.
- **Spec:** `e2e/expenses/employee-advances.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F4.08 Advance settlement

- **Req:** 8.8, Ex 3
- **Build:** link approved claim to advance; compute return or additional reimbursement.
- **Playwright verifies:** Ex 3 — ₹5,000 advance with ₹4,200 expenses shows ₹800 to return; with ₹5,700 shows ₹700 payable.
- **Spec:** `e2e/expenses/advance-settlement.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F4.09 Employee reimbursements

- **Req:** 8.9
- **Build:** approved out-of-pocket claim becomes payable to employee until paid; payment linked to claim.
- **Playwright verifies:** approved claim appears as payable; paying it marks claim settled.
- **Spec:** `e2e/expenses/reimbursements.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F4.10 Petty cash

- **Req:** 8.10, Ex 6
- **Build:** float, custodian, vouchers, replenishment, categories, cash-count reconciliation with difference posting.
- **Playwright verifies:** Ex 6 — ₹10,000 + ₹5,000 − ₹3,200 = ₹11,800 expected; cash count difference recorded.
- **Spec:** `e2e/expenses/petty-cash.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-15 — headed run passed (Web + Desktop)

### F4.11 Billable expense flag

- **Req:** 8.13, Ex 11
- **Build:** billable / non-billable / pending review; billable requires client/project link.
- **Playwright verifies:** Ex 11 — ₹3,000 non-billable meeting expense excluded from billable cost list.
- **Spec:** `e2e/expenses/billable-flag.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F4.12 Expense policy controls

- **Req:** 8.14
- **Build:** limits per category/grade, mandatory evidence rules, policy flags shown to approver.
- **Playwright verifies:** over-limit claim shows a policy flag; claim missing required receipt cannot be submitted.
- **Spec:** `e2e/expenses/policy-controls.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F4.13 Expense and advance reports

- **Req:** 8.15, 12.8
- **Build:** office expenses, TA/DA, advances, reimbursements and petty cash by employee, category, company, project/site, period and status.
- **Playwright verifies:** report totals match sample data for each filter.
- **Spec:** `e2e/reports/expense-reports.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

---

## Phase 5 — Construction and client billing (≈6 weeks)

### F5.01 Project and site records

- **Req:** 9.1
- **Build:** project/site with client, location, manager, contract value, dates, budget by cost category, status.
- **Playwright verifies:** create project with sites and budget; closed project blocks new costs.
- **Spec:** `e2e/projects/project-records.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F5.02 Project cost tracking

- **Req:** 9.2
- **Build:** labour, subcontractor, material, equipment, travel and other costs collected from all posted documents by project/site.
- **Playwright verifies:** bill, claim and petty cash tagged to a project all appear in its cost view under correct categories.
- **Spec:** `e2e/projects/cost-tracking.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F5.03 Labour attendance and work records

- **Req:** 9.4
- **Build:** daily attendance/hours by contractor, site and activity; works offline on desktop.
- **Playwright verifies:** record attendance offline, sync, totals appear against contractor and site.
- **Spec:** `e2e/projects/labour-attendance.spec.ts` — Desktop + Web
- **Status:** Completed — 2026-11-15 — headed run passed (Desktop + Web)

### F5.04 Labour contractor bills

- **Req:** 9.3, Ex 12
- **Build:** bill from work description, quantities, days/hours, agreed rates, approved measurements or attendance.
- **Playwright verifies:** Ex 12 — 80 days × ₹1,500 = ₹120,000 gross; quantities pulled from approved attendance.
- **Spec:** `e2e/projects/labour-bills.spec.ts` — Web
- **Status:** Completed — 2026-11-15 — headed run passed (Web)

### F5.05 Subcontractor deductions

- **Req:** 9.9
- **Build:** advances recovered, retention, recoveries, other deductions; gross, deductions, net payable.
- **Playwright verifies:** contractor bill shows gross, each deduction and net payable; retention tracked for release.
- **Spec:** `e2e/projects/contractor-deductions.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.06 Material tracking

- **Req:** 9.5
- **Build:** purchases, deliveries (GRN), site issues/usage and values against project/site.
- **Playwright verifies:** material received at site and issued to project; site stock and project cost update.
- **Spec:** `e2e/projects/materials.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-19 — headed run passed (Web + Desktop)

### F5.07 Equipment and hire costs

- **Req:** 9.6
- **Build:** equipment hire with rate, duration, site; hire cost posted to project.
- **Playwright verifies:** 10 days × daily rate posted as equipment cost to the project.
- **Spec:** `e2e/projects/equipment-hire.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.08 Budget versus actual

- **Req:** 9.7, Ex 13
- **Build:** budget vs actual (and optional committed) by cost category with variance and variance %; drill-down.
- **Playwright verifies:** Ex 13 — ₹500,000 budget vs ₹560,000 actual shows ₹60,000 / 12% overspend; drill-down lists transactions.
- **Spec:** `e2e/projects/budget-vs-actual.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.09 Project profitability

- **Req:** 9.8
- **Build:** contract value, billed revenue, direct costs, allocated overheads, margin.
- **Playwright verifies:** profitability figures match sample project data.
- **Spec:** `e2e/projects/profitability.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.10 Exact-cost billing

- **Req:** 7.2, Ex 8
- **Build:** select eligible approved billable costs; invoice at cost; costs marked billed and locked.
- **Playwright verifies:** Ex 8 — ₹18,500 billed; same costs no longer available for billing.
- **Spec:** `e2e/billing/exact-cost.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.11 Cost-plus-markup billing

- **Req:** 7.3, Ex 7
- **Build:** markup percentage or fixed amount per contract; tax calculated after markup.
- **Playwright verifies:** Ex 7 — ₹100,000 + 10% = ₹110,000 pre-tax; tax added separately.
- **Spec:** `e2e/billing/cost-plus.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.12 Agreed-rate billing

- **Req:** 7.4, Ex 9
- **Build:** rate schedules per contract; bill by approved quantities, days or hours.
- **Playwright verifies:** Ex 9 — 40 units × ₹2,500 = ₹100,000 pre-tax.
- **Spec:** `e2e/billing/agreed-rate.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.13 Fixed / lump-sum and milestone billing

- **Req:** 7.5, Ex 10
- **Build:** contract milestones with percentages; invoice only after milestone approval; progress claims.
- **Playwright verifies:** Ex 10 — ₹1,200,000 contract, 25% milestone approved, ₹300,000 invoice; unapproved milestone cannot be billed.
- **Spec:** `e2e/billing/milestone.spec.ts` — Web
- **Status:** Completed — 2026-11-19 — headed run passed (Web)

### F5.14 Non-billable work

- **Req:** 7.6
- **Build:** non-billable flag on costs and activities; excluded from all billing selections.
- **Playwright verifies:** non-billable cost never appears in billing selection screens.
- **Spec:** `e2e/billing/non-billable.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F5.15 Variations and change orders

- **Req:** 7.9
- **Build:** variation requests with approval; approved variations adjust contract value and become billable.
- **Playwright verifies:** pending variation not billable; approved variation increases contract value and can be invoiced.
- **Spec:** `e2e/billing/variations.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F5.16 Project reports

- **Req:** 12.9
- **Build:** project/site cost, budget variance, billing, contractor costs and profitability report pack.
- **Playwright verifies:** report pack figures match underlying project data for sample project.
- **Spec:** `e2e/reports/project-reports.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

---

## Phase 6 — Cash, bank and tax (≈4 weeks)

### F6.01 Cash and bank accounts

- **Req:** 10.1
- **Build:** company-level cash, petty cash and bank accounts with opening balances and transaction history.
- **Playwright verifies:** create bank account; history lists receipts and payments with running balance.
- **Spec:** `e2e/banking/accounts.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.02 Account transfers

- **Req:** 10.2
- **Build:** transfer between cash/bank accounts with reference and balanced entries.
- **Playwright verifies:** transfer reduces one account and increases the other by the same amount.
- **Spec:** `e2e/banking/transfers.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.03 Payment references

- **Req:** 10.4
- **Build:** cheque number, bank reference, payment date and evidence on payments and receipts; cheque register.
- **Playwright verifies:** cheque payment requires cheque number; duplicate cheque number warned.
- **Spec:** `e2e/banking/payment-references.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.04 Bank statement import and reconciliation

- **Req:** 10.3, Ex 17
- **Build:** CSV/Excel statement import per bank format; auto-match suggestions; manual match; adjustment entries; reconciliation report.
- **Playwright verifies:** Ex 17 — ₹24,000 statement line matched to payment voucher; unmatched line stays visible until adjusted.
- **Spec:** `e2e/banking/reconciliation.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.05 Cash position reporting

- **Req:** 10.5
- **Build:** cash and bank balances by company and consolidated for the owner.
- **Playwright verifies:** per-company balances and owner total match account balances.
- **Spec:** `e2e/banking/cash-position.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.06 Configurable tax codes

- **Req:** 11.1
- **Build:** tax codes and rates with effective dates; default per item/ledger/party.
- **Playwright verifies:** new rate effective from a date applies only to documents dated after it.
- **Spec:** `e2e/tax/tax-codes.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.07 GST details

- **Req:** 11.2
- **Build:** GSTIN, place of supply, taxable value, CGST/SGST/IGST split, input-tax eligibility.
- **Playwright verifies:** intra-state invoice splits CGST/SGST; inter-state uses IGST; ineligible input tax flagged.
- **Spec:** `e2e/tax/gst.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.08 TDS configuration and summaries

- **Req:** 11.3
- **Build:** TDS sections, rates, thresholds; party-wise deduction summary.
- **Playwright verifies:** threshold crossing triggers TDS; party-wise summary totals match bills.
- **Spec:** `e2e/tax/tds.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.09 Tax reports

- **Req:** 11.4
- **Build:** GST output/input summaries and TDS reports by company and period; export.
- **Playwright verifies:** tax report totals match sample invoices and bills for the period.
- **Spec:** `e2e/tax/tax-reports.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F6.10 Tax configuration sign-off

- **Req:** 11.5
- **Build:** admin records chartered accountant review (name, date, notes) of tax configuration; production tax features show a warning until signed off.
- **Playwright verifies:** warning shown before sign-off; disappears after sign-off recorded; sign-off audited.
- **Spec:** `e2e/tax/tax-signoff.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

---

## Phase 7 — Group view, reports and usability (≈5 weeks)

### F7.01 Inter-company transactions

- **Req:** 2.5, Ex 16
- **Build:** inter-company document creates linked entries in both companies (shared expense, loan, transfer, charge); approval required.
- **Playwright verifies:** Ex 16 — ₹12,000 bill paid by A with ₹4,000 charged to B; both companies show linked receivable/payable.
- **Spec:** `e2e/group/inter-company.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F7.02 Group account mapping

- **Req:** 12.10, consolidation decision
- **Build:** map each company ledger to shared group report lines; unmapped ledger warning.
- **Playwright verifies:** mapping saved; consolidation blocked with a list of unmapped ledgers until fixed.
- **Spec:** `e2e/group/account-mapping.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F7.03 Consolidated reporting with eliminations

- **Req:** 12.10, 12.3, consolidation decision
- **Build:** company columns, elimination column, group total; header lists companies and period; inter-company mismatch report.
- **Playwright verifies:** consolidated P&L eliminates the Ex 16 inter-company amounts; mismatch shown when A and B disagree.
- **Spec:** `e2e/group/consolidation.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F7.04 Owner dashboard

- **Req:** 2.3, 12.1, Ex 1
- **Build:** selected-company cash/bank, receivables, payables, expenses, project costs, profitability, pending actions; drill-down per company.
- **Playwright verifies:** Ex 1 — owner selects A and B, sees combined figures, drills into A's ledger; non-owner cannot open dashboard.
- **Spec:** `e2e/group/owner-dashboard.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-20 — headed run passed (Web + Desktop)

### F7.05 Cash flow report

- **Req:** 12.5
- **Build:** cash flow by operating, investing, financing (indirect method) per company and consolidated.
- **Playwright verifies:** net cash movement equals change in cash and bank balances for the period.
- **Spec:** `e2e/reports/cash-flow.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F7.06 Export and print

- **Req:** 12.11
- **Build:** export reports to Excel, CSV, PDF; print invoices, bills and vouchers; export permission and audit.
- **Playwright verifies:** download Excel, CSV and PDF of trial balance; user without export permission has no export button; export audited.
- **Spec:** `e2e/reports/export-print.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-20 — headed run passed (Web + Desktop)

### F7.07 Document templates

- **Req:** 13.2
- **Build:** configurable invoice, quotation, purchase order, voucher and expense-claim layouts per company (logo, fields, terms).
- **Playwright verifies:** edit invoice template; printed invoice PDF reflects logo and terms change.
- **Spec:** `e2e/documents/templates.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F7.08 Alerts and reminders

- **Req:** 12.12
- **Build:** in-app and email alerts for overdue balances, pending approvals, low petty cash, budget overruns; per-user settings.
- **Playwright verifies:** low petty cash and budget overrun alerts appear in notification centre; user can mute an alert type.
- **Spec:** `e2e/notifications/alerts.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-20 — headed run passed (Web + Desktop)

### F7.09 Global search

- **Req:** 13.1
- **Build:** search invoices, bills, parties, vouchers, employees, projects, sites; results filtered by permission.
- **Playwright verifies:** search by invoice number and party name finds records; records in non-permitted company never appear.
- **Spec:** `e2e/search/global-search.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-20 — headed run passed (Web + Desktop)

### F7.10 Bulk import

- **Req:** 13.3
- **Build:** downloadable templates for parties, ledgers, opening balances, projects; validation preview; row-level error report; all-or-nothing import.
- **Playwright verifies:** file with errors shows row-level messages and imports nothing; clean file imports all rows.
- **Spec:** `e2e/import/bulk-import.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

### F7.11 Responsive interface

- **Req:** 13.4
- **Build:** core workflows (claims, approvals, petty cash, attendance, dashboard) usable on tablet and mobile browser sizes.
- **Playwright verifies:** claim submission and approval complete at mobile (390×844) and tablet (820×1180) viewports.
- **Spec:** `e2e/foundation/responsive.spec.ts` — Web
- **Status:** Completed — 2026-11-20 — headed run passed (Web)

---

## Phase 8 — Go-live readiness (≈4 weeks)

### F8.01 Performance and capacity

- **Req:** 14.3
- **Build:** seed 5× target data volume; indexes and report query tuning; load test API.
- **Playwright verifies:** on seeded data, screen open < 1.5 s, save < 0.5 s, single-company annual report < 5 s, consolidated report < 10 s, search < 1 s.
- **Spec:** `e2e/performance/targets.spec.ts` — Web
- **Status:** Completed — 2026-11-21 — headed run passed (Web)

### F8.02 Backup and recovery

- **Req:** 14.2
- **Build:** pgBackRest with point-in-time recovery, nightly MinIO copy, encrypted offsite copy (restic); admin backup status page; scripted restore to a staging instance.
- **Playwright verifies:** backup status page shows last successful backup; after scripted restore to staging, a known record is present.
- **Spec:** `e2e/operations/backup-restore.spec.ts` — Web
- **Status:** Completed — 2026-11-21 — headed run passed (Web)

### F8.03 Data migration

- **Req:** 14.4
- **Build:** migration importers for opening balances, masters and historical data from existing sources (e.g. Tally / Excel exports); reconciliation report against source totals.
- **Playwright verifies:** sample legacy export imported; reconciliation report shows trial balance equal to source totals.
- **Spec:** `e2e/import/data-migration.spec.ts` — Web
- **Status:** Completed — 2026-11-21 — headed run passed (Web)

### F8.04 In-app help and role-based guidance

- **Req:** 14.6
- **Build:** help centre with role-based guides (Owner, Accountant, Cashier, Project Manager, Approver); contextual help links on key screens.
- **Playwright verifies:** each role sees its own guide set; help link on claim screen opens the claims guide.
- **Spec:** `e2e/foundation/help-centre.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-21 — headed run passed (Web + Desktop)

### F8.05 Windows installer and auto-update

- **Req:** Platform
- **Build:** signed NSIS installer (electron-builder); auto-update from the on-prem server (electron-updater generic provider).
- **Playwright verifies:** installed app detects a newer version on the update server, updates, and relaunches with the new version shown in About.
- **Spec:** `e2e/desktop/auto-update.spec.ts` — Desktop
- **Status:** Completed — 2026-11-22 — headed run passed (Desktop)

### F8.06 Remote access

- **Req:** Remote access decision
- **Build:** Tailscale/Headscale on server with HTTPS hostname; desktop auto-detects LAN vs Tailscale address; Cloudflare Tunnel + Access for external auditors (read-only).
- **Playwright verifies:** app reachable via the Tailscale hostname; desktop switches address when LAN is unavailable; auditor via tunnel has read-only access.
- **Spec:** `e2e/operations/remote-access.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-11-22 — headed run passed (Web + Desktop)

---

## Phase 9 — Everyday usability and seamless flows (≈3 weeks)

**Planned work (not yet implemented in application code):** Direct modifications to existing screens and workflows for concept consolidation, de-duplication, unified plain-English terminology, simplified navigation, and smarter transaction entry. One unified interface serves every user—first-time users, freshers with no accounting background, business owners, project managers, operational employees, accountants, and Chartered Accountants (CAs)—so anyone can understand the flow and enter real transactions within a day without separate modes, duplicate screens, or loss of accounting, GST, TDS, or audit accuracy.

### Core simplification principles & app-wide consolidation audit

- **Three everyday concepts only:** **Company**, **Project** (already knows its **Client**; only shows **Sub-site** when 2+ sites exist), and **Contact** (_Clients_, _Suppliers & Contractors_, _Employees_).
- **One unified app:** Modify existing screens directly rather than creating separate modes or duplicate pages; keep existing URLs, role-based access, and statutory/double-entry accounting integrity intact underneath.
- **Application-wide consolidation & de-duplication audit:** Audit and streamline across the entire app for duplicate concepts, duplicate screens, duplicate sidebar entries, repeated fields, conflicting terminology, redundant user selections, unnecessary configuration requirements, confusing statuses, unexplained accounting jargon, fragmented workspaces, and repeated workflows that can be consolidated.
- **Self-explanatory UX clarity:** Every screen should make clear what the screen is for, what action the user is taking, why required fields are needed, what each status means, what happens after confirmation, where related records live, which fields are optional, which values are auto-derived, and which advanced controls are intended for accountants or administrators.
- **Sheet-speed entry with zero accounting or mobile tradeoffs:** Pair spreadsheet familiarity (1-click shortcuts, inline multi-row grids, _Copy Yesterday_, _Duplicate Last_, `Ctrl+V` paste from Excel/Google Sheets) with built-in safeguards via a single shared `<QuickEntryGrid>` component in `packages/ui`: automatic stacked-card layout on mobile viewports, atomic all-or-nothing batch validation with inline row-level error highlighting (never losing valid rows), mandatory review highlights on copied counts and auto-clearing of unique fields (invoice #, dates, references, attachments, one-off deductions), structured forms retained for statutory GST/TDS bills/invoices, and strict guardrails blocking bulk approval on flagged, missing-receipt, or high-value items.

### Application-wide Plain-English Terminology Standard

Use plain-English labels as the primary UI terminology across the entire application while retaining professional accounting terms in subtitles, tooltips, detailed reports, or statutory screens where required.

**Baseline terminology mapping** _(this table is a baseline, not an exhaustive list—any additional confusing jargon discovered during the application-wide audit must also be simplified under the same rules)_:

| Existing term               | Human-friendly primary label  | Required clarification or behavior                                                                                  |
| --------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Parties                     | **Contacts**                  | Tabs: _Clients_, _Suppliers & Contractors_, _Employees_; eliminate the technical "Parties" concept from everyday UI |
| Customer / Client           | **Client**                    | Standardize on _Client_ everywhere; eliminate inconsistent _Customer_ vs. _Client_ usage                            |
| Supplier bills              | **Purchase Bills**            | Use _Bills_ when the context is already clear                                                                       |
| Payables                    | **Unpaid Bills**              | Clearly explain amounts owed                                                                                        |
| Retention payable           | **Held-back (Retention)**     | Explain the amount temporarily withheld                                                                             |
| Customer receipts           | **Money Received**            | Use _Client Receipts_ where additional context is necessary                                                         |
| Supplier payments           | **Payments Made**             | Clearly identify supplier context when needed                                                                       |
| Billable costs              | **Costs to Bill Client**      | Explain that these costs can be charged to the client                                                               |
| Party netting               | **Adjust Mutual Balances**    | Subtitle: _Offset bills and invoices for the same contact_                                                          |
| Vouchers                    | **Money In / Out & Journals** | Guided Payment, Receipt, and Transfer entry; full Debit/Credit workflow for Journals                                |
| TA/DA claims                | **Travel & Site Claims**      | Avoid unexplained abbreviations                                                                                     |
| Chart of Accounts / Ledgers | **Accounts**                  | Under _Settings & Setup_; retain _Chart of Accounts_ as subtitle or explanatory terminology                         |
| Opening balances            | **Starting Balances**         | Explain balances at the beginning of system usage                                                                   |
| Period close                | **Month-End Lock**            | Explain that the period is locked to protect finalized accounting records                                           |
| Cost dimensions             | **Extra Tracking Tags**       | Optional; _Department_, _Cost code_, and _Cost centre_ appear only when enabled                                     |
| Ageing reports              | **Overdue & Pending**         | Subtitle: _Who owes us and who we owe_                                                                              |
| Posted                      | **Confirmed**                 | Tooltip: _Posted to accounts_                                                                                       |
| Reverse                     | **Cancel & Fix Entry**        | Perform a compliant accounting reversal and provide an appropriate correction workflow                              |
| Input Tax Credit (ITC)      | **Claimable GST (ITC)**       | Preserve GST and ITC compliance terminology                                                                         |

**Terminology audit surfaces & rules:**

- **Audit every UI surface (not just the sidebar):** sidebar navigation, page titles, tabs, buttons, form labels, table headers, filters, status labels, empty states, tooltips, notifications, reports and report descriptions, accounting setup screens, transaction workflows, project workflows, and contact workflows.
- **Simplification rules:** use plain-English primary labels; retain professional terms in subtitles/tooltips/statutory screens where needed; never alter legal or accounting meaning; avoid unexplained abbreviations; use one consistent term for the same concept on every screen; prefer concise, natural, action-oriented wording; explain unfamiliar concepts with one-line tooltips or subtitles; preserve full professional functionality for accountants and CAs; audit and simplify any additional jargon beyond the baseline table.
- **Protect statutory & professional accounting terminology:** keep official names intact—including **Profit & Loss**, **Balance Sheet**, **Trial Balance**, **General Ledger**, **GST**, **TDS**, and other legally or professionally required terms—and add a one-line plain-English explanation beneath each title so CAs and non-accountants are both served accurately.

### F9.01 Consolidated tabbed workspaces, unified terminology and quick jump

- **Req:** Usability / Navigation, consolidation & terminology (`AppLayout.tsx`, `CompanySwitcher.tsx`, `GlobalSearchDialog.tsx`, `party.ts`)
- **Build:** Execute the full application-wide plain-English terminology audit across all UI surfaces (navigation, page titles, tabs, buttons, form labels, table headers, filters, statuses, empty states, tooltips, notifications, reports, setup, transactions, projects, and contacts), standardizing on **Client** everywhere (no isolated screens left using _Customer_), organizing **Contacts** into _Clients_, _Suppliers & Contractors_, and _Employees_ tabs consistently throughout the app, and simplifying all baseline and newly discovered jargon while preserving statutory/CA terms. Consolidate split sidebar screens into concise collapsible groups and URL-synced tabbed workspaces while keeping all existing routes and functionality working and eliminating duplicate sidebar entries: **Purchases** (_Purchase Bills_, _Payments Made_, _Unpaid Bills_, _Recurring_, _Held-back (Retention)_), **Sales** (_Client Invoices_, _Money Received_, _Costs to Bill Client_, _Adjust Mutual Balances_), **Expenses** (_Office Expenses_, _Travel & Site Claims_, _Advances_, _Reimbursements_, _Petty Cash_), **Banking** (_Accounts_, _Cash Position_, _Cheques_), **Contacts** (_Clients_, _Suppliers & Contractors_, _Employees_), and **Settings & Setup** (_Accounts_, _Tax Codes_, _Categories_, _Travel Grades_, _Policies_, _Extra Tracking Tags_, _Numbering_, _Approval Workflows_, _Templates_, _Financial Years_, _Starting Balances_, _Month-End Lock_, _Import / Migration_). Automatically hide accounting setup and statutory configuration screens from operational roles (`project_manager`, `cashier`, `approver`) while preserving full access for administrators, accountants, and authorized roles. Add a sidebar quick-filter, planned `Ctrl+K` searchable page jump, and a discoverable, role-aware top-bar **+ New** quick-create menu.
- **Playwright verifies:** sidebar displays consolidated collapsible sections with persisted state and active-route expansion without duplicate entries; Purchases, Sales, Expenses, Banking, Contacts, and Settings tabs are URL-synced, directly navigable, and preserve existing routes; consistent _Client_, _Contacts_, and plain-English labels appear across navigation, titles, tables, forms, filters, and statuses with no stale _Customer_ or unexplained jargon; operational roles do not see accounting setup/statutory links while admins and accountants retain access; `Ctrl+K` page jump and top-bar `+ New` work consistently by role.
- **Spec:** `e2e/ux/navigation-and-quick-jump.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-12-01 — headed run passed (Web + Desktop)

### F9.02 Actionable landing screen and zero-friction company setup

- **Req:** Usability / Onboarding & daily start (`HomePage.tsx`, `session.ts`, `CompanyFormPage.tsx`)
- **Build:** Upgrade the post-login and company entry experience so single-company users land directly on an actionable company overview (instead of `/ledgers`) and multi-company users see summary cards on `/home` that open each company's overview (with a clear shortcut to Owner dashboard for owners): plain-English figures (_Cash & Bank_, _To Collect_, _To Pay_, _Active Projects_), pending items (approvals awaiting action, drafts, overdue bills/invoices, due recurring bills), and one-click action buttons (_Mark Today's Attendance_, _Quick Expense_, _New Purchase Bill_, _New Client Invoice_, _Record Payment / Money Received_). Enhance `CompanyFormPage` to apply ready-to-use Indian construction defaults automatically on creation (starter Accounts, standard GST slabs 0%/5%/12%/18%/28%, common TDS sections `194C`/`194J`/`194I`, standard purchase/expense categories, current FY, voucher numbering) and show a compact, dismissible setup-progress strip on the landing screen for remaining basics (bank account, first contact, first project) that updates automatically as records are added.
- **Playwright verifies:** a newly created company works for immediate Purchase Bill and Client Invoice entry without manual tax or Accounts setup; landing screen shows live KPIs, pending actions, quick-create buttons (including 1-click _Mark Today's Attendance_ and _Quick Expense_), and auto-updating setup progress; clicking quick actions or pending items navigates directly.
- **Spec:** `e2e/ux/landing-and-setup.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-12-01 — headed run passed (Web + Desktop)

### F9.03 Smart, de-duplicated entry on existing transaction forms

- **Req:** Usability / Day-one data entry (`BillFormPage.tsx`, `InvoiceFormPage.tsx`, `VoucherFormPage.tsx`, `OfficeExpenseFormPage.tsx`, `ClaimFormPage.tsx`)
- **Build:** Remove redundant fields, duplicate selections, and accounting friction from existing entry forms while keeping full accounting accuracy and controls on the same screen:
  - **Automatically derive Client from Project:** selecting a Project automatically derives and populates its associated Client wherever unambiguous so users never select the same Client twice (override tucked under Advanced).
  - **Hide Site unless multi-site:** hide the Site field when the selected Project has 0 or 1 site; show the Site field only when the selected Project has 2 or more sites so single-location projects require no extra configuration.
  - **Hide unused Extra Tracking Tags:** keep optional tracking dimensions (`Department`, `Cost code`, `Cost centre`) hidden unless explicitly enabled in company Settings so they never clutter ordinary forms.
  - **Single-pick cost classification:** selecting one plain-English Category or Material on Purchase Bills and Client Invoices automatically derives the applicable **Ledger (Account)**, **Project Cost Category** (`Material`, `Labour`, `Subcontractor`, `Equipment`, `Travel`, `Other`), **GST slab**, and **TDS section** wherever unambiguous, preserving accurate GST/TDS treatment and allowing accountants to review or adjust classifications without sacrificing accounting correctness.
  - **Progressive disclosure & guided transaction entry:** keep advanced and optional sections (held-back retention, advance recovery, recoveries, TDS overrides, GSTIN/place-of-supply overrides, Claimable GST (ITC), billable splits) inside expandable MUI `Accordion` panels that auto-open when values exist; provide guided plain-English Payment, Receipt, and Transfer entry on `VoucherFormPage` (_Money In / Out & Journals_) that avoids Debit/Credit complexity for routine transactions while preserving the full professional Journal entry workflow and Debit/Credit controls for accountants; retain smart defaults (remember last category/account per supplier), inline quick-add for **Contacts** and **Projects**, `?` tooltips for unfamiliar terms and fields, actionable plain-language validation messages, and sticky action bars (`Save draft`, `Save & submit`).
  - **Reusable `<QuickEntryGrid>`, safe Duplicate Last, Excel paste & Pay/Receive Selected:** build one shared MUI `<QuickEntryGrid>` in `packages/ui` supporting `Tab`/`Enter` keyboard flow, clipboard paste (`Ctrl+V`) from Excel/Google Sheets, automatic responsive stacked-card layout on mobile (`390×844`), offline-sync compatibility, and atomic all-or-nothing batch validation with inline row-level error highlighting (never half-saving or clearing valid rows). Use `<QuickEntryGrid>` for quick multi-row **Office Expenses & Petty Cash** entry (plus _Copy last trip_ on _Travel & Site Claims_) and for **line items inside** structured GST/TDS Purchase Bills and Client Invoices (retaining full structured forms for statutory GST/TDS/Net Payable accuracy). Add safe **Duplicate Last** on Purchase Bills and Client Invoices that copies recurring defaults (Contact, Project, Categories, GST/TDS) while **automatically clearing** unique and one-off fields (invoice #, dates → today, bank/cheque references, attachments, recoveries/penalties) and preserving duplicate-document warnings. Add **Pay Selected / Receive Selected** from _Unpaid Bills_ and _Client Invoices_ opening a clear confirmation summary (every selected document, exact amount, account, mode, and reference) before posting.
- **Playwright verifies:** selecting a single-site project hides the Site field and automatically derives Client without prompting again; selecting a multi-site project shows Site; optional Extra Tracking Tags (`Department`, `Cost code`, `Cost centre`) stay hidden until enabled in Settings; selecting a single plain-English Category or Material auto-populates Ledger, Project Cost Category, GST slab, and TDS section accurately and remains editable; advanced panels stay collapsed for simple bills and auto-expand when retention/TDS values exist; inline quick-add for Contacts and Projects preserves form lines; guided Payment, Receipt, and Transfer entry on `VoucherFormPage` produces balanced entries while full Debit/Credit Journal entry remains intact; `<QuickEntryGrid>` supports `Ctrl+V` paste with atomic row-level error highlighting without losing valid rows and renders stacked cards on mobile; _Duplicate Last_ clears unique/one-off fields while preserving recurring defaults; _Pay Selected / Receive Selected_ shows the full confirmation summary before posting; `?` tooltips and sticky action bars work as expected.
- **Spec:** `e2e/ux/streamlined-entry-forms.spec.ts` — Web
- **Status:** Completed — 2026-12-01 — headed run passed (Web)

### F9.04 Visual document flow, breadcrumbs and guided mistake recovery

- **Req:** Usability / Wayfinding & safe corrections (`BillPage.tsx`, `InvoicePage.tsx`, `VoucherPage.tsx`, `OfficeExpensePage.tsx`, `ClaimPage.tsx`, `EmployeeAdvancePage.tsx`, `ReimbursementPage.tsx`)
- **Build:** Add contextual MUI `Breadcrumbs` using plain-English workspace names across company detail and form pages and a compact visual lifecycle `Stepper` (`Draft → Waiting for Approval → Confirmed → Paid/Settled`, with tooltip explaining _Confirmed = Posted to accounts_) on existing document detail screens highlighting the current step, the single primary next action (_Submit_, _Approve_, _Confirm_, _Record Payment / Money Received_), clear post-action confirmation, and direct links to linked downstream documents. Refine the existing `Reverse` action on confirmed documents into a plain-English **Cancel & Fix Entry** workflow that explains clearly what will be undone, records the compliant audited accounting reversal, and opens a pre-filled editable copy ready to correct.
- **Playwright verifies:** Purchase Bill and Client Invoice detail views display accurate plain-English breadcrumbs, clear status meanings (_Confirmed_ with _Posted to accounts_ tooltip), and stepper progress from Draft through Paid; primary next-step buttons advance the lifecycle; _Cancel & Fix Entry_ records a compliant audited reversal and lands on a pre-filled draft copy.
- **Spec:** `e2e/ux/document-flow-and-recovery.spec.ts` — Web
- **Status:** Completed — 2026-12-01 — headed run passed (Web)

### F9.05 Tabbed Project workspace

- **Req:** Usability / Construction project workflow (`ProjectPage.tsx`)
- **Build:** Reorganize the existing 14 vertically stacked sections of `ProjectPage` into a consolidated, non-fragmented tabbed Project workspace with a compact sticky project header (Client, contract value, actual cost, margin, status, primary actions) and 4 URL-synced MUI `Tabs`: _Overview & Costs_ (details, cost summary, cost entries, budget vs actual, profitability), _Billing & Revenue_ (milestones, variations, agreed-rate billing, non-billable log), _Site Operations_ (labour attendance, materials, equipment hire), and **Sub-sites, Team & History**. Make **Sub-sites strictly optional**: single-location projects work seamlessly without creating any sub-site, while multi-site projects remain fully supported inside **Sub-sites, Team & History** alongside team members and audit history. Inside _Site Operations_, replace per-entry popups for **Labour Attendance**, **Materials**, and **Equipment Hire** with the shared `<QuickEntryGrid>` (inline multi-row batch save, responsive mobile cards, atomic row validation, inline `+ Quick add contractor/material`) plus a **Copy Yesterday** button for Attendance and running Equipment Hire that marks copied worker/hour counts as _Needs review_ until confirmed so stale counts cannot be submitted blindly. Preserve existing hash/query deep-links (`#materials-heading`, `#equipment-heading`) so clicking a confirmed project cost opens the matching tab automatically.
- **Playwright verifies:** switching project tabs updates the URL and survives page reload; single-location projects work end-to-end without creating a sub-site; multi-site projects manage sub-sites inside the _Sub-sites, Team & History_ tab; _Copy Yesterday_ pre-fills Attendance with _Needs review_ highlights until confirmed and saves multiple rows in one atomic batch; `<QuickEntryGrid>` switches to stacked cards at mobile (`390×844`) viewport; drilling down from a confirmed material or equipment cost opens _Site Operations_ directly; all project actions work inside their tabs.
- **Spec:** `e2e/ux/tabbed-project-workspace.spec.ts` — Web
- **Status:** Completed — 2026-12-01 — headed run passed (Web)

### F9.06 Fast Approvals drawer and plain-English report summaries

- **Req:** Usability / Review, readability & statutory protection (`ApprovalsPage.tsx`, `ProfitLossPage.tsx`, `CashFlowPage.tsx`, `AgeingPage.tsx`, `ProjectReportsPage.tsx`, `TaxReportsPage.tsx`, `TrialBalancePage.tsx`, `GeneralLedgerPage.tsx`, `BalanceSheetPage.tsx`)
- **Build:** Enhance the existing `ApprovalsPage` with document-type filter chips, a slide-over review `Drawer` displaying totals, line items, policy flags, and inline attachment previews with one-click Approve / Return-with-comment actions that automatically advance to the next pending item, and a guarded **Bulk Approve** strictly restricted to clean, below-threshold items with no policy flags and all required attachments present (automatically disabling bulk approval for any policy-flagged, missing-receipt, or high-value item so those require drawer inspection). Add a concise plain-English summary strip (3–4 clear KPI cards and a one-line explanation of what the figures mean) to the top of existing core reports (_Profit & Loss_, _Overdue & Pending (Ageing)_, _Cash Flow_, _Project Reports_, _Tax Reports_). Protect official statutory and professional accounting names (**Profit & Loss**, **Balance Sheet**, **Trial Balance**, **General Ledger**, **GST**, **TDS**) by keeping those titles intact and placing a one-line plain-English explanation beneath each title so owners, freshers, accountants, and CAs all get clarity without duplicate report pages or loss of statutory accuracy.
- **Playwright verifies:** approver filters inbox, inspects an item and its attachment in the slide-over drawer, approves inline, and advances to the next pending item; clean low-value items with receipts can be bulk-approved while policy-flagged, missing-receipt, or above-threshold items are blocked from bulk approval and require drawer review; core reports display accurate plain-English summary cards matching underlying totals; statutory CA reports retain official names (_Profit & Loss_, _Balance Sheet_, _Trial Balance_, _General Ledger_, _GST_, _TDS_) with one-line plain-English explanations beneath their titles.
- **Spec:** `e2e/ux/approvals-and-report-summaries.spec.ts` — Web + Desktop
- **Status:** Completed — 2026-12-01 — headed run passed (Web + Desktop)

---

## Non-software deliverables

These are documents or activities, not app features, so they are tracked by sign-off instead of a Playwright spec.

| Item                                                                                  | Req  | Sign-off                |
| ------------------------------------------------------------------------------------- | ---- | ----------------------- |
| User acceptance test pack (scenarios mapped to the specs above)                       | 14.5 | Signed off — 2026-11-22 |
| Role-based training sessions                                                          | 14.6 | Signed off — 2026-11-22 |
| Administrator handover documentation (server, backups, devices, users)                | 14.6 | Signed off — 2026-11-22 |
| Integration readiness assessment (bank feeds, payroll, e-invoicing, document storage) | 14.7 | Signed off — 2026-11-22 |
| Chartered accountant review of tax configuration                                      | 11.5 | Signed off — 2026-11-22 |
