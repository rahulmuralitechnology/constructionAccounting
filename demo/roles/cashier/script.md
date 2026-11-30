# Storyboard — Cashier (`cashier`)

- **Role Name:** Cashier (`cashier`)
- **Role Slug:** `cashier`
- **Video Title:** `LedgerWorks – Cashier`
- **Target Duration:** ~3 minutes 05 seconds (185s across 11 scenes in 4 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` (Malabar Infra Projects Private Limited — `Kochi Site Petty Cash` fund with ₹25,000.00 float)

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/ledgers`, `/c/:companyId/petty-cash`, `/c/:companyId/petty-cash/:fundId`, `/c/:companyId/cash-position`, `/c/:companyId/banking`, `/c/:companyId/banking/cheques`, `/c/:companyId/payments`, `/c/:companyId/receipts`, `/c/:companyId/expenses`, `/c/:companyId/expenses/new`, `/c/:companyId/claims`, `/c/:companyId/claims/new`, `/c/:companyId/vouchers`, `/c/:companyId/vouchers/new`, `/c/:companyId/parties`, `/c/:companyId/import`.

*(Strictly respect live Phase 1 permissions: NEVER visit `/payments/new`, `/receipts/new`, `/reimbursements/new`, `/employee-advances/new`, `/c/:id/approvals`, `/users*`, `/devices`, `/companies*`, `/backups`, `/owner-dashboard`, `/group/*`.)*

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Login & Company Home (`/home`) (`scene-02`)
- [x] Petty Cash Funds Overview (`/c/:id/petty-cash`) (`scene-03`)
- [x] Site Petty Cash Workspace & Float/Replenishment Preview (`/c/:id/petty-cash/:fundId`) (`scene-04`)
- [x] Petty Cash Expense Voucher & Receipt Attachment Preview (`scene-05`)
- [x] Physical Cash-Count Denomination Reconciliation Preview (`scene-06`)
- [x] Draft Operational Entry (`accounting:create` — Office Expense / TA/DA Claim / Voucher draft preview) (`scene-07`)
- [x] View-Only Cash Position, Bank Accounts, Cheque Register, Payments & Receipts Registers (`scene-08`)
- [x] Global Search (`Ctrl+K`), Notifications & Cashier Help Centre (`scene-09`)
- [x] Security Settings (`/security` TOTP MFA) & Sign Out (`scene-10`)
- [x] Outro Card (`scene-11`)

---

## Chapter 1 — Welcome & Petty Cash Overview

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Display `LedgerWorks – Cashier` title card.
- **UI Elements to Highlight:** `LedgerWorks – Cashier`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! സൈറ്റുകളിലെയും ഓഫീസിലെയും പെറ്റി ക്യാഷ് ഇടപാടുകൾ നിയന്ത്രിക്കുന്ന LedgerWorks ക്യാഷ്യർ പോർട്ടലിലേക്ക് സ്വാഗതം.
- **English Subtitle Translation:**
  - `01`: Welcome to the LedgerWorks Cashier portal
  - `02`: for managing office and site petty cash operations.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Login & Company Entry
- **Feature Being Demonstrated:** Sign-In (`F0.03`) & Role Home (`/home`)
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Sign in using `DEMO_CASHIER_EMAIL` / `DEMO_CASHIER_PASSWORD` from `.env`.
  2. On `/home`, highlight `MIP · Cashier` under `Your companies` and open `Malabar Infra Projects Private Limited`.
- **UI Elements to Highlight:** `Sign in`, `Your companies` (`MIP · Cashier`), `Ledgers` view.
- **Target On-Screen Duration:** 15s
- **Malayalam Voiceover:**
  > ക്യാഷ്യർ അക്കൗണ്ടിൽ സൈൻ ഇൻ ചെയ്ത് നിങ്ങളുടെ കമ്പനി തുറക്കാം. ഇനി നമുക്ക് ക്യാഷ്യറുടെ പ്രധാന പ്രവർത്തന മേഖലയായ പെറ്റി ക്യാഷ് വിഭാഗത്തിലേക്ക് പോകാം.
- **English Subtitle Translation:**
  - `01`: Sign in with your Cashier account and open your company.
  - `02`: Let's head straight into your primary workspace: Petty Cash.
- **Transition Instructions:** Click `Petty cash` in the left sidebar (`/c/:mipId/petty-cash`).

### scene-03 — Petty Cash Funds Overview
- **Feature Being Demonstrated:** Petty Cash Imprest Summary (`F4.10`)
- **Starting Route:** `/c/:mipId/petty-cash`
- **Playwright Actions:**
  1. Highlight summary metrics (`Active petty cash funds`, `Total authorized float`, `Total expected cash`) and the `Kochi Site Petty Cash` row (note `New petty cash fund` is restricted to Accountant/Admin/Owner).
- **UI Elements to Highlight:** `Petty cash` KPI cards, `Kochi Site Petty Cash` grid row.
- **Target On-Screen Duration:** 16s
- **Malayalam Voiceover:**
  > പെറ്റി ക്യാഷ് പേജിൽ കമ്പനിയിലെ സജീവ ഫണ്ടുകളും, അനുവദിച്ച ഫ്ലോട്ട് തുകയും, കൈവശം ഉണ്ടായിരിക്കേണ്ട പ്രതീക്ഷിത ക്യാഷ് ബാലൻസും വ്യക്തമായി കാണാം.
- **English Subtitle Translation:**
  - `01`: On the Petty Cash page, monitor active funds,
  - `02`: authorized imprest float, and total expected cash balance.
- **Transition Instructions:** Click `Kochi Site Petty Cash` row (`/c/:mipId/petty-cash/:fundId`).

---

## Chapter 2 — Petty Cash Operations (`canRecordPettyCash`)

### scene-04 — Fund Workspace & Imprest Float / Replenishment
- **Feature Being Demonstrated:** Petty Cash Float & Replenishment (`F4.10`)
- **Starting Route:** `/c/:mipId/petty-cash/:fundId`
- **Playwright Actions:**
  1. Highlight `Kochi Site Petty Cash` header, `Custodian: EMP-001 · Arun Menon`, `Expected cash balance` (`₹25,000.00`), and the existing `PC-FLOAT-01` entry.
  2. Click `Issue float / Replenish` to preview the replenishment modal (`Date`, `Amount`, `Mode`, `Source ledger`, `Reference`), pause cleanly, then click `Cancel` without saving.
- **UI Elements to Highlight:** Fund summary metrics, `Issue float / Replenish` button & dialog, `Transactions` tab.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ഫണ്ടിനുള്ളിൽ കസ്റ്റോഡിയന്റെ വിവരങ്ങളും ഇടപാടുകളുടെ ചരിത്രവും കാണാം. ബാങ്കിൽ നിന്ന് ഫണ്ട് റീപ്ലെനിഷ് ചെയ്യുമ്പോൾ Issue float അഥവാ Replenish ബട്ടൺ ഉപയോഗിച്ച് തുകയും റഫറൻസും രേഖപ്പെടുത്താം.
- **English Subtitle Translation:**
  - `01`: Inside a fund, inspect custodian details and transaction history.
  - `02`: Use Issue Float / Replenish to record bank transfers
  - `03`: or cash top-ups into the petty cash box.
- **Transition Instructions:** Remain on `/c/:mipId/petty-cash/:fundId` and open `New petty cash voucher`.

### scene-05 — Petty Cash Voucher & Receipt Attachment Preview
- **Feature Being Demonstrated:** Petty Cash Vouchers (`F4.10`) & Receipt Attachments (`F4.05`)
- **Starting Route:** `/c/:mipId/petty-cash/:fundId`
- **Playwright Actions:**
  1. Click `New petty cash voucher` to open the voucher modal.
  2. Fill preview demo fields (`Payee`: `Ernakulam Hardware Mart`, `Amount`: `1250`, `Description`: `Site nails and binding wire`) showing category/expense ledger auto-fill and project/site tagging, then click `Cancel` cleanly without posting.
- **UI Elements to Highlight:** `New petty cash voucher` modal (`Category`, `Amount`, `Payee`, `Project`, `Site`).
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > ദൈനംദിന ചെലവുകൾക്കായി New petty cash voucher തുറന്ന് കാറ്റഗറി, തുക, പണം കൈപ്പറ്റുന്ന ആളിന്റെ പേര്, പ്രോജക്റ്റ്, സൈറ്റ് എന്നിവ രേഖപ്പെടുത്താം. ചെലവിന്റെ രസീത് ഫോട്ടോയും ഇതിനൊപ്പം അറ്റാച്ച് ചെയ്യാൻ സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Click New Petty Cash Voucher to log daily site expenses
  - `02`: with category, amount, payee, project, and site tags,
  - `03`: plus receipt photo or PDF attachments.
- **Transition Instructions:** Remain on `/c/:mipId/petty-cash/:fundId` and open `Reconcile cash count`.

### scene-06 — Cash-Count Denomination Reconciliation Preview
- **Feature Being Demonstrated:** Cash-Count Reconciliation (`F4.10`)
- **Starting Route:** `/c/:mipId/petty-cash/:fundId`
- **Playwright Actions:**
  1. Click `Reconcile cash count` to display physical denomination count fields (`₹500`, `₹200`, `₹100`, `₹50`, etc.), expected vs counted comparison, and shortage/excess handling.
  2. Pause cleanly, then click `Cancel` without submitting.
- **UI Elements to Highlight:** `Reconcile cash count` dialog, denomination inputs, expected vs counted balance.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ദിവസാവസാനം കയ്യിലുള്ള നോട്ടുകളുടെ എണ്ണം നൽകി Reconcile cash count നടത്താം. പ്രതീക്ഷിച്ച തുകയും കയ്യിലുള്ള തുകയും തമ്മിലുള്ള വ്യത്യാസം സിസ്റ്റം സ്വയം കണക്കാക്കും.
- **English Subtitle Translation:**
  - `01`: At day end, enter physical note denominations in Reconcile Cash Count.
  - `02`: The system automatically compares your counted cash against expected balance.
- **Transition Instructions:** Navigate via sidebar to `Office expenses` (`/c/:mipId/expenses`).

---

## Chapter 3 — Draft Entries & View-Only Cash Monitoring

### scene-07 — Creating Draft Expenses & Claims (`accounting:create`)
- **Feature Being Demonstrated:** Draft Creation (`accounting:create`)
- **Starting Route:** `/c/:mipId/expenses`
- **Playwright Actions:**
  1. Highlight `New office expense`, `New TA/DA claim` (on `/c/:mipId/claims`), and `New voucher` (on `/c/:mipId/vouchers`).
  2. Open `/c/:mipId/expenses/new`, show category auto-fill and draft fields, then click `Cancel` / navigate back without saving (noting Cashier can create drafts, while posting/approving is done by Accountant/Approver).
- **UI Elements to Highlight:** `New office expense` form, `TA/DA claims`, `Vouchers`.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > പെറ്റി ക്യാഷിന് പുറമെ ഓഫീസ് ചെലവുകൾ, ജീവനക്കാരുടെ TA/DA ക്ലെയിമുകൾ, ഡ്രാഫ്റ്റ് വൗച്ചറുകൾ എന്നിവ തയ്യാറാക്കി സമർപ്പിക്കാനും ക്യാഷ്യർക്ക് സാധിക്കും. അപ്രൂവലിനും പോസ്റ്റിംഗിനും ശേഷം ഇവ അക്കൗണ്ടിൽ ചേർക്കപ്പെടും.
- **English Subtitle Translation:**
  - `01`: Beyond petty cash, a Cashier can draft and submit office expenses,
  - `02`: TA/DA claims, and draft vouchers for approval and posting.
- **Transition Instructions:** Navigate via sidebar to `Cash position` (`/c/:mipId/cash-position`).

### scene-08 — Cash Position, Bank Accounts, Cheque Register & Payout Registers (View-Only)
- **Feature Being Demonstrated:** View-Only Cash, Bank, Cheques, Payments & Receipts (`accounting:view`)
- **Starting Route:** `/c/:mipId/cash-position`
- **Playwright Actions:**
  1. Show `Cash position` balances across cash and bank ledgers.
  2. Briefly visit `Cheque register` (`/c/:mipId/banking/cheques`), `Supplier payments` (`/c/:mipId/payments`), and `Customer receipts` (`/c/:mipId/receipts`) in view-only mode (confirming no `/new` routes are opened).
- **UI Elements to Highlight:** `Cash position` summary, `Cheque register` table, `Supplier payments` & `Customer receipts` registers.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > ക്യാഷ് പൊസിഷൻ, ബാങ്ക് അക്കൗണ്ടുകൾ, ചെക്ക് രജിസ്റ്റർ, സപ്ലയർ പേയ്‌മെന്റുകൾ, കസ്റ്റമർ റീസീപ്റ്റുകൾ എന്നിവയുടെ വിവരങ്ങൾ ക്യാഷ്യർക്ക് റീഡ്-ഒൺലിയായി പരിശോധിക്കാനും ട്രാക്ക് ചെയ്യാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Monitor live Cash Position, Bank Accounts, and the Cheque Register,
  - `02`: and track Supplier Payments and Customer Receipts in read-only view.
- **Transition Instructions:** Press `Ctrl+K` for Global Search, then visit `/notifications` and `/help`.

---

## Chapter 4 — Search, Alerts, Help, Security & Sign-Out

### scene-09 — Global Search, Notifications & Cashier Help Guides
- **Feature Being Demonstrated:** Global Search (`F7.09`), Alerts (`F7.08`), Help Centre (`F8.05`)
- **Starting Route:** `/c/:mipId/receipts`
- **Playwright Actions:**
  1. Press `Ctrl+K`, search `Kochi`, close dialog (`Escape`).
  2. Visit `Notifications` (`/c/:mipId/notifications`) and `Help centre` (`/help` showing `Cashier` guides: `cashier-petty-cash`, `cashier-receipts-payouts`, `claims-guide`).
- **UI Elements to Highlight:** `Global search`, `Notifications & alerts`, `Help centre` Cashier tab.
- **Target On-Screen Duration:** 17s
- **Malayalam Voiceover:**
  > ഗ്ലോബൽ സെർച്ചിലൂടെ വൗച്ചറുകളും ചെലവുകളും വേഗത്തിൽ കണ്ടെത്താം. കുറഞ്ഞ പെറ്റി ക്യാഷ് ബാലൻസ് പോലുള്ള മുന്നറിയിപ്പുകൾ നോട്ടിഫിക്കേഷനിലും, സഹായകമായ ഗൈഡുകൾ ഹെൽപ്പ് സെന്ററിലും ലഭ്യമാണ്.
- **English Subtitle Translation:**
  - `01`: Use Global Search to locate vouchers and expenses fast.
  - `02`: Low petty cash alerts appear in Notifications,
  - `03`: and step-by-step guides are ready in the Help Centre.
- **Transition Instructions:** Navigate to `Security settings` (`/security`), then `/home` and sign out.

### scene-10 — MFA Security & Sign Out
- **Feature Being Demonstrated:** TOTP MFA (`F0.05`) & Sign Out (`F0.03`)
- **Starting Route:** `/security`
- **Playwright Actions:**
  1. Highlight `Set up two-step verification` on `/security`.
  2. Navigate to `/home` and click `Sign out`.
- **UI Elements to Highlight:** `Set up two-step verification`, `Sign out` button.
- **Target On-Screen Duration:** 12s
- **Malayalam Voiceover:**
  > സെക്യൂരിറ്റി സെറ്റിംഗ്സിൽ ടൂ-സ്റ്റെപ്പ് MFA ഓൺ ചെയ്ത് അക്കൗണ്ട് സുരക്ഷിതമാക്കാം. ജോലി പൂർത്തിയായാൽ ഹോമിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്യുക.
- **English Subtitle Translation:**
  - `01`: Protect your account with two-step MFA in Security Settings,
  - `02`: and sign out cleanly from Home when finished.
- **Transition Instructions:** Fade (0.5s) to Outro Card.

### scene-11 — Outro Card
- **Feature Being Demonstrated:** Closing Card
- **Starting Route:** `Outro Card`
- **Playwright Actions:** Display `Thank you for using LedgerWorks`.
- **UI Elements to Highlight:** `Thank you for using LedgerWorks`
- **Target On-Screen Duration:** 5s
- **Malayalam Voiceover:**
  > LedgerWorks ഉപയോഗിച്ചതിന് നന്ദി!
- **English Subtitle Translation:**
  - `01`: Thank you for using LedgerWorks.
- **Transition Instructions:** Fade out to black (0.5s).
