# Storyboard — Accountant (`accountant`)

- **Role Name:** Accountant (`accountant`)
- **Role Slug:** `accountant`
- **Video Title:** `LedgerWorks – Accountant`
- **Target Duration:** ~4 minutes 50 seconds (290s across 15 scenes in 5 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` (Malabar Infra Projects Private Limited) & `KCW` (Kaveri Civil Works Private Limited)

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/inter-company`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/chart`, `/c/:companyId/ledgers`, `/c/:companyId/ledgers/:ledgerId`, `/c/:companyId/banking`, `/c/:companyId/banking/cheques`, `/c/:companyId/banking/:accountId`, `/c/:companyId/banking/:accountId/reconcile`, `/c/:companyId/cash-position`, `/c/:companyId/vouchers`, `/c/:companyId/vouchers/new`, `/c/:companyId/opening-balances`, `/c/:companyId/parties`, `/c/:companyId/parties/new`, `/c/:companyId/parties/:partyId`, `/c/:companyId/bills`, `/c/:companyId/bills/new`, `/c/:companyId/bills/:billId`, `/c/:companyId/recurring-bills`, `/c/:companyId/payments`, `/c/:companyId/payments/new`, `/c/:companyId/payables`, `/c/:companyId/retention-payable`, `/c/:companyId/invoices`, `/c/:companyId/invoices/new`, `/c/:companyId/invoices/:invoiceId`, `/c/:companyId/receipts`, `/c/:companyId/receipts/new`, `/c/:companyId/netting`, `/c/:companyId/netting/new`, `/c/:companyId/expenses`, `/c/:companyId/expenses/new`, `/c/:companyId/expense-categories`, `/c/:companyId/expense-policies`, `/c/:companyId/claims`, `/c/:companyId/claims/new`, `/c/:companyId/tada-grades`, `/c/:companyId/employee-advances`, `/c/:companyId/reimbursements`, `/c/:companyId/petty-cash`, `/c/:companyId/petty-cash/:fundId`, `/c/:companyId/billable-costs`, `/c/:companyId/trial-balance`, `/c/:companyId/general-ledger`, `/c/:companyId/profit-and-loss`, `/c/:companyId/balance-sheet`, `/c/:companyId/cash-flow`, `/c/:companyId/ageing`, `/c/:companyId/expense-reports`, `/c/:companyId/project-reports`, `/c/:companyId/tax-codes`, `/c/:companyId/tds`, `/c/:companyId/tax-reports`, `/c/:companyId/document-templates`, `/c/:companyId/projects`, `/c/:companyId/import`, `/c/:companyId/migration`.

*(Strictly exclude `/companies*`, `/backups`, `/owner-dashboard`, `/cash-position` (group), `/group/*`, `/users*`, `/devices`, `/c/:id/approvals`.)*

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Login, Multi-Company Home & Company Switcher (`MIP` / `KCW`) (`scene-02`)
- [x] Chart of Accounts, Ledgers & Opening Balances (`scene-03`)
- [x] Double-Entry Vouchers (`/vouchers`, `/vouchers/new` balance check preview) (`scene-04`)
- [x] Parties Master, Party Documents & Separate AP/AR Party Ledger (`scene-05`)
- [x] Supplier Bills, GST/TDS, Recurring Bills, Payables, Retention & Payments (`scene-06`)
- [x] Client Invoices, Billable Costs, Customer Receipts & Party Netting (`scene-07`)
- [x] Office Expenses, Categories, Policies, TA/DA Claims, Advances & Reimbursements (`scene-08`)
- [x] Petty Cash Fund Management (`scene-09`)
- [x] Cash & Bank Accounts, Transfers, Cheque Register & Statement Reconciliation (`scene-10`)
- [x] GST Tax Codes, TDS Summaries & Tax Reports (`scene-11`)
- [x] Financial Statements, Ageing, Expense & Project Reports + Exports (`scene-12`)
- [x] Inter-Company Drafting, Bulk Import, Tally/Excel Migration & Document Templates (`scene-13`)
- [x] Global Search (`Ctrl+K`), Notifications, Help Centre, MFA Security & Sign Out (`scene-14`)
- [x] Outro Card (`scene-15`)

---

## Chapter 1 — Welcome, Login & Company Switcher

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Display `LedgerWorks – Accountant` title card.
- **UI Elements to Highlight:** `LedgerWorks – Accountant`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! LedgerWorks-ലെ അക്കൗണ്ടന്റ് റോളിന്റെ പ്രവർത്തന രീതി നമുക്ക് പരിചയപ്പെടാം.
- **English Subtitle Translation:**
  - `01`: Welcome! Let's explore how the Accountant role
  - `02`: operates day-to-day inside LedgerWorks.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Login & Multi-Company Switcher
- **Feature Being Demonstrated:** Sign-In (`F0.03`) & Company Switcher (`F0.13`)
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Sign in with `DEMO_ACCOUNTANT_EMAIL` / `DEMO_ACCOUNTANT_PASSWORD` from `.env`.
  2. On `/home`, highlight `KCW` and `MIP` listed under `Your companies`, then open `Malabar Infra Projects Private Limited` (`MIP`).
  3. Open `Current company` dropdown in the AppBar to show `KCW` & `MIP` switching capability without losing context.
- **UI Elements to Highlight:** `Your companies` list, `Current company` dropdown switcher.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > സൈൻ ഇൻ ചെയ്താൽ നിങ്ങൾക്ക് ആക്സസ് ഉള്ള കമ്പനികൾ ഹോം സ്ക്രീനിൽ കാണാം. ഒരു കമ്പനി തുറന്ന ശേഷവും മുകളിലെ കമ്പനി സ്വിച്ചർ വഴി മറ്റൊരു കമ്പനിയിലേക്ക് എളുപ്പത്തിൽ മാറാൻ സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: After signing in, your assigned companies appear on Home.
  - `02`: Inside a company, use the Company Switcher at the top
  - `03`: to switch effortlessly between your assigned entities.
- **Transition Instructions:** Click `Chart of accounts` in sidebar (`/c/:mipId/chart`).

---

## Chapter 2 — Core Bookkeeping

### scene-03 — Chart of Accounts, Ledgers & Opening Balances
- **Feature Being Demonstrated:** Chart of Accounts (`F1.01`) & Opening Balances (`F1.06`)
- **Starting Route:** `/c/:mipId/chart`
- **Playwright Actions:**
  1. Highlight ledger groups and `New group` / `New ledger` buttons.
  2. Open `Ledgers` (`/c/:mipId/ledgers`), click `HDFC Bank Current A/C` to show ledger statement & audit history, then open `Opening balances` (`/c/:mipId/opening-balances`).
- **UI Elements to Highlight:** `Chart of accounts`, `Ledgers` balances, `Opening balances` grid & `Download template`.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ചാർട്ട് ഓഫ് അക്കൗണ്ട്സിൽ പുതിയ ഗ്രൂപ്പുകളും ലെഡ്ജറുകളും സൃഷ്ടിക്കാം. ഏതൊരു ലെഡ്ജറിലും ക്ലിക്ക് ചെയ്താൽ അതിന്റെ സ്റ്റേറ്റ്‌മെന്റും ഓഡിറ്റ് ഹിസ്റ്ററിയും കാണാം. ഓപ്പണിംഗ് ബാലൻസുകൾ ബാലൻസ് പരിശോധിച്ച് സേവ് ചെയ്യാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Create groups and ledgers in the Chart of Accounts.
  - `02`: Click any ledger to inspect its statement and audit history,
  - `03`: and enter balanced opening debit and credit figures in Opening Balances.
- **Transition Instructions:** Navigate to `Vouchers` (`/c/:mipId/vouchers`).

### scene-04 — Double-Entry Vouchers & Live Balance Check
- **Feature Being Demonstrated:** Double-Entry Vouchers (`F1.04`, `F1.05`)
- **Starting Route:** `/c/:mipId/vouchers`
- **Playwright Actions:**
  1. Show posted journal voucher in `Vouchers` list.
  2. Click `New voucher` (`/c/:mipId/vouchers/new`), select `Journal`, fill Narration (`Demo preview - site tools purchase`), add Debit (`2500`) and Credit (`2500`) lines showing live `Total debit`, `Total credit`, and `Balanced` indicator, then click `Cancel` / navigate back without saving.
- **UI Elements to Highlight:** `New voucher` form, `Voucher lines` table, `Voucher totals` live balance indicator.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > വൗച്ചർ എൻട്രിയിൽ ഡെബിറ്റും ക്രെഡിറ്റും കൃത്യമായി ബാലൻസ് ചെയ്താൽ മാത്രമേ പോസ്റ്റ് ചെയ്യാൻ കഴിയൂ. പ്രോജക്റ്റ്, സൈറ്റ് ഡൈമെൻഷനുകളും വൗച്ചർ ലൈനുകളിൽ നൽകാം. പോസ്റ്റ് ചെയ്ത വൗച്ചറുകൾ തിരുത്തണമെങ്കിൽ റിവേഴ്‌സൽ വൗച്ചർ സൃഷ്ടിക്കാം.
- **English Subtitle Translation:**
  - `01`: Double-entry vouchers enforce balanced debits and credits before posting.
  - `02`: You can tag project and site dimensions on each line,
  - `03`: and reverse posted entries cleanly with linked audit trails.
- **Transition Instructions:** Navigate to `Parties` (`/c/:mipId/parties`).

---

## Chapter 3 — Parties, Payables & Receivables

### scene-05 — Parties Master, Documents & Separate AP/AR Ledger
- **Feature Being Demonstrated:** Party Master (`F2.01`), Documents (`F2.02`), Separate AP/AR Party Ledger (`F2.04`)
- **Starting Route:** `/c/:mipId/parties`
- **Playwright Actions:**
  1. Show customers, suppliers, subcontractors, labour contractors, and employees in `Parties`.
  2. Open `Cochin Steel & Cement Traders`, scroll to show separate `Payable` and `Receivable` statement balances and `Party documents` upload/download panel.
- **UI Elements to Highlight:** `Parties` grid (`New party`), Party statement AP/AR separation, `Party documents` panel.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > പാർട്ടീസ് വിഭാഗത്തിൽ കസ്റ്റമർ, സപ്ലയർ, സബ്കോൺട്രാക്ടർ, ലേബർ കോൺട്രാക്ടർ, ജീവനക്കാർ എന്നിവരെ രേഖപ്പെടുത്താം. പേയബിളും റിസീവബിളും വേറിട്ടു കാണിക്കുന്ന പാർട്ടി ലെഡ്ജറും കരാർ ഡോക്യുമെന്റുകളും ഇവിടെ ലഭ്യമാണ്.
- **English Subtitle Translation:**
  - `01`: Manage customers, suppliers, subcontractors, labour contractors, and employees.
  - `02`: Each party statement keeps payables and receivables strictly separate,
  - `03`: alongside permission-controlled contract document storage.
- **Transition Instructions:** Navigate to `Supplier bills` (`/c/:mipId/bills`).

### scene-06 — Supplier Bills, Payables, Recurring Bills & Payments
- **Feature Being Demonstrated:** Supplier Bills (`F2.07`, `F2.08`), TDS (`F2.11`), Recurring Bills (`F2.13`), Payments (`F2.09`, `F2.10`)
- **Starting Route:** `/c/:mipId/bills`
- **Playwright Actions:**
  1. Open posted bill `CSC/2026/0988` to show GST breakdown, project/site tagging, and approval trail.
  2. Click `Recurring bills` (`/c/:mipId/recurring-bills`), `Payables` (`/c/:mipId/payables`), `Retention payable`, and `Supplier payments` (`/c/:mipId/payments`) showing `New payment`.
- **UI Elements to Highlight:** `Bill CSC/2026/0988` totals & GST, `Recurring bills`, `Payables`, `New payment` button.
- **Target On-Screen Duration:** 23s
- **Malayalam Voiceover:**
  > സപ്ലയർ ബില്ലുകളിൽ GST, TDS കിഴിവുകൾ, സബ്കോൺട്രാക്ടർ റിട്ടൻഷൻ എന്നിവ സ്വയം കണക്കാക്കപ്പെടുന്നു. ഡെബിറ്റ് നോട്ടുകൾ, റെക്കറിംഗ് ബിൽ ടെംപ്ലേറ്റുകൾ, കുടിശ്ശികയുള്ള പേയബിൾസ്, ഭാഗികമായോ പൂർണ്ണമായോ ഉള്ള സപ്ലയർ പേയ്‌മെന്റുകൾ എന്നിവയും ഇവിടെ കൈകാര്യം ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Supplier bills calculate GST, TDS deductions, and subcontractor retention automatically.
  - `02`: You can also manage debit notes, recurring bill schedules,
  - `03`: overdue payables tracking, and partial or full supplier payments.
- **Transition Instructions:** Navigate to `Client invoices` (`/c/:mipId/invoices`).

### scene-07 — Client Invoices, Billable Costs, Receipts & Party Netting
- **Feature Being Demonstrated:** Client Invoices (`F2.14`), Billable Costs (`F4.11`, `F5.10`), Receipts (`F2.15`), Netting (`F2.18`)
- **Starting Route:** `/c/:mipId/invoices`
- **Playwright Actions:**
  1. Open `Client invoices` and highlight `Bill exact costs` & `New invoice` plus the posted `Travancore Metro Rail Corp` RA invoice.
  2. Visit `Billable costs` (`/c/:mipId/billable-costs`), `Customer receipts` (`/c/:mipId/receipts` showing `NEFT-TMR-20261118` allocation), and `Party netting` (`/c/:mipId/netting`).
- **UI Elements to Highlight:** `Client invoices`, `Billable costs` tabs, `Customer receipts` allocation, `Party netting`.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > ക്ലയന്റ് ഇൻവോയ്‌സുകളിൽ ബില്ലബിൾ ചെലവുകൾ നേരിട്ട് ഇൻവോയ്‌സ് ആക്കാനും കസ്റ്റമർ റീസീപ്റ്റുകൾ ഒറ്റയടിക്കോ ഭാഗികമായോ ഇൻവോയ്‌സുകളിലേക്ക് അലോക്കേറ്റ് ചെയ്യാനും കഴിയും. പാർട്ടി നെറ്റിംഗിലൂടെ പേയബിളും റിസീവബിളും അപ്രൂവലോടെ സെറ്റിൽ ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Create client invoices directly or from approved billable project costs.
  - `02`: Allocate customer receipts across one or more open invoices,
  - `03`: and settle opposing party balances cleanly with approved Party Netting.
- **Transition Instructions:** Navigate to `Office expenses` (`/c/:mipId/expenses`).

---

## Chapter 4 — Expenses, Petty Cash & Banking

### scene-08 — Office Expenses, TA/DA Claims, Advances & Reimbursements
- **Feature Being Demonstrated:** Office Expenses (`F4.01`–`F4.02`), TA/DA Claims (`F4.03`–`F4.06`), Advances (`F4.07`), Reimbursements (`F4.09`)
- **Starting Route:** `/c/:mipId/expenses`
- **Playwright Actions:**
  1. Highlight `Office expenses` (`KSEB-2026-11`), `Category mapping`, and `Expense policies`.
  2. Visit `TA/DA claims` (`/c/:mipId/claims` showing `Arun Menon` claim), `Employee advances` (`Issue advance`), and `Employee reimbursements` (`Pay reimbursement`).
- **UI Elements to Highlight:** `Office expenses`, `TA/DA claims` (`Actual` & `Rate` methods), `Issue advance`, `Pay reimbursement`.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > ഓഫീസ് ചെലവുകൾ കാറ്റഗറി മാപ്പിംഗോടെ വേഗത്തിൽ രേഖപ്പെടുത്താം. ജീവനക്കാരുടെ TA/DA ക്ലെയിമുകൾ യഥാർത്ഥ ബില്ലുകളായോ നിശ്ചിത കിലോമീറ്റർ/ദിവസ നിരക്കുകളായോ സമർപ്പിക്കാം. അഡ്വാൻസുകളും റീഇംബേഴ്‌സ്‌മെന്റുകളും ഇവിടെ തന്നെ സെറ്റിൽ ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Record office expenses quickly with category-to-ledger defaults.
  - `02`: Manage employee TA/DA claims using actual bills or fixed rates,
  - `03`: alongside employee advances, settlements, and reimbursements.
- **Transition Instructions:** Navigate to `Petty cash` (`/c/:mipId/petty-cash`).

### scene-09 — Petty Cash Fund Management
- **Feature Being Demonstrated:** Petty Cash Funds, Floats & Reconciliation (`F4.10`)
- **Starting Route:** `/c/:mipId/petty-cash`
- **Playwright Actions:**
  1. Highlight `New petty cash fund` button and click `Kochi Site Petty Cash`.
  2. Highlight `Expected cash balance` (₹25,000.00), `Issue float / Replenish`, `New petty cash voucher`, and `Reconcile cash count`.
- **UI Elements to Highlight:** `New petty cash fund`, `Kochi Site Petty Cash` summary cards & transaction list.
- **Target On-Screen Duration:** 17s
- **Malayalam Voiceover:**
  > പെറ്റി ക്യാഷ് വിഭാഗത്തിൽ സൈറ്റ് ഫണ്ടുകൾ സൃഷ്ടിക്കാനും, കസ്റ്റോഡിയനെ നിയമിക്കാനും, ഫ്ലോട്ട് നൽകാനും, ചെക്ക്-കൗണ്ട് റീകൺസിലേഷൻ നടത്താനും അക്കൗണ്ടന്റിന് സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Create petty cash funds, assign employee custodians,
  - `02`: issue imprest floats, and monitor site vouchers and cash counts.
- **Transition Instructions:** Navigate to `Cash & bank` (`/c/:mipId/banking`).

### scene-10 — Cash & Bank Accounts, Transfers, Cheques & Reconciliation
- **Feature Being Demonstrated:** Bank Accounts (`F6.01`), Transfers (`F6.02`), Cheques (`F6.03`), Reconciliation (`F6.04`)
- **Starting Route:** `/c/:mipId/banking`
- **Playwright Actions:**
  1. Show `HDFC Corporate Current A/C`, `New account`, `Transfer funds`, `Cheque register`, and `Reconcile statement`.
  2. Click `Cheque register` (`/c/:mipId/banking/cheques`), then `Reconcile statement` (`/c/:mipId/banking/:accountId/reconcile`) to show CSV/Excel bank statement import & auto-match workspace.
- **UI Elements to Highlight:** `Cash and bank accounts` grid, `Transfer funds`, `Cheque register`, `Bank reconciliation` screen.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > ക്യാഷ് ആൻഡ് ബാങ്ക് വിഭാഗത്തിൽ ബാങ്ക് അക്കൗണ്ടുകൾ, ഫണ്ട് ട്രാൻസ്ഫറുകൾ, ചെക്ക് രജിസ്റ്റർ എന്നിവ നിയന്ത്രിക്കാം. ബാങ്ക് സ്റ്റേറ്റ്‌മെന്റ് CSV അല്ലെങ്കിൽ Excel അപ്‌ലോഡ് ചെയ്ത് ഓട്ടോ-മാച്ച് നിർദ്ദേശങ്ങളോടെ ബാങ്ക് റീകൺസിലേഷൻ എളുപ്പത്തിൽ പൂർത്തിയാക്കാം.
- **English Subtitle Translation:**
  - `01`: Manage cash and bank accounts, inter-account transfers, and the cheque register.
  - `02`: Upload CSV or Excel bank statements to complete bank reconciliation
  - `03`: with smart auto-match suggestions.
- **Transition Instructions:** Navigate to `Tax codes` (`/c/:mipId/tax-codes`).

---

## Chapter 5 — Tax, Reports, Migration & Support

### scene-11 — Tax Codes, TDS Summaries & Tax Reports
- **Feature Being Demonstrated:** GST Tax Codes (`F6.06`, `F6.07`), TDS (`F6.08`), Tax Reports (`F6.09`)
- **Starting Route:** `/c/:mipId/tax-codes`
- **Playwright Actions:**
  1. Show `Tax codes` (`New tax code`) and CA sign-off status notice.
  2. Visit `TDS & summaries` (`/c/:mipId/tds`) showing `Load statutory defaults` and `Party-wise TDS summary`.
  3. Visit `Tax reports` (`/c/:mipId/tax-reports`) showing `Summary & Net GST`, `GST Output`, `GST Input`, `TDS Report`, and `Export CSV` / `Export Excel`.
- **UI Elements to Highlight:** `Tax codes`, `TDS sections & thresholds`, `Tax reports` tabs & export buttons.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > ടാക്സ് കോഡ്സിൽ തീയതി അടിസ്ഥാനമാക്കിയുള്ള GST നിരക്കുകളും, TDS വിഭാഗത്തിൽ 194C, 194J തുടങ്ങിയ സെക്ഷനുകളും ക്രമീകരിക്കാം. ടാക്സ് റിപ്പോർട്ടുകളിൽ ഔട്ട്പുട്ട്-ഇൻപുട്ട് GST സംഗ്രഹവും TDS റിപ്പോർട്ടും എക്സ്പോർട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Configure effective-dated GST tax codes and statutory TDS sections.
  - `02`: Under Tax Reports, verify Output GST, Input GST, and TDS summaries
  - `03`: and export them to CSV or Excel.
- **Transition Instructions:** Navigate to `Trial balance` (`/c/:mipId/trial-balance`).

### scene-12 — Financial Statements, Ageing & Project/Expense Reports
- **Feature Being Demonstrated:** Financial Statements (`F1.09`–`F1.12`), Cash Flow (`F7.05`), Ageing (`F2.17`), Expense/Project Reports (`F4.13`, `F5.16`)
- **Starting Route:** `/c/:mipId/trial-balance`
- **Playwright Actions:**
  1. Show `Trial balance` with `Export Excel`, `Export CSV`, `Export PDF`.
  2. Step briefly through `Profit and loss`, `Balance sheet`, `Cash flow`, `Ageing reports` (AP/AR tabs), and `Expense reports`.
- **UI Elements to Highlight:** `Trial balance`, `Profit and loss`, `Balance sheet`, `Cash flow statement`, `Ageing reports`, `Export` buttons.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > ട്രയൽ ബാലൻസ്, ജനറൽ ലെഡ്ജർ, പ്രോഫിറ്റ് ആൻഡ് ലോസ്, ബാലൻസ് ഷീറ്റ്, ക്യാഷ് ഫ്ലോ, AP/AR ഏജിംഗ് റിപ്പോർട്ടുകൾ, എക്സ്പെൻസ്-പ്രോജക്റ്റ് റിപ്പോർട്ടുകൾ എന്നിവയെല്ലാം അക്കൗണ്ടന്റിന് Excel, CSV, PDF രൂപത്തിൽ എക്സ്പോർട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Access Trial Balance, General Ledger, P&L, Balance Sheet, Cash Flow,
  - `02`: AP/AR Ageing, Expense, and Project reports anytime,
  - `03`: with full Excel, CSV, and PDF export support.
- **Transition Instructions:** Navigate to `Inter-company` (`/inter-company`).

### scene-13 — Inter-Company Drafting, Bulk Import, Migration & Templates
- **Feature Being Demonstrated:** Inter-Company (`F7.01`), Bulk Import (`F7.10`), Data Migration (`F8.02`), Document Templates (`F7.07`)
- **Starting Route:** `/inter-company`
- **Playwright Actions:**
  1. Show `Inter-company transactions` (`New inter-company transaction` available across `MIP` & `KCW`).
  2. Visit `Bulk import` (`/c/:mipId/import`) and `Data migration` (`/c/:mipId/migration` showing Tally XML / Excel import & reconciliation).
  3. Visit `Document templates` (`/c/:mipId/document-templates`).
- **UI Elements to Highlight:** `New inter-company transaction`, `Bulk import`, `Data migration`, `Document templates`.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > രണ്ട് കമ്പനികളിൽ ആക്സസ് ഉള്ള അക്കൗണ്ടന്റിന് ഇന്റർ-കമ്പനി ഇടപാടുകൾ തയ്യാറാക്കി അപ്രൂവലിനായി സമർപ്പിക്കാം. കൂടാതെ ബൾക്ക് ഇംപോർട്ട്, ടാലി XML ഡാറ്റ മൈഗ്രേഷൻ, PDF ടെംപ്ലേറ്റ് എഡിറ്റിംഗ് എന്നിവയും ഉപയോഗിക്കാം.
- **English Subtitle Translation:**
  - `01`: Multi-company Accountants can draft and submit inter-company transactions.
  - `02`: You can also import masters in bulk, migrate Tally XML or Excel data,
  - `03`: and customize printable PDF document templates.
- **Transition Instructions:** Press `Ctrl+K` for Global Search, then visit `/help`, `/security`, and `/home`.

### scene-14 — Search, Help Centre, Security & Sign Out
- **Feature Being Demonstrated:** Global Search (`F7.09`), Help Centre (`F8.05`), MFA (`F0.05`), Sign Out (`F0.03`)
- **Starting Route:** `/c/:mipId/document-templates`
- **Playwright Actions:**
  1. Open `Global search` (`Ctrl+K`), search `CSC`, close dialog (`Escape`).
  2. Open `Help centre` (`/help` showing Accountant guides), `Security settings` (`/security`), then return to `Home` (`/home`) and click `Sign out`.
- **UI Elements to Highlight:** `Global search` results, `Help centre` Accountant tab, `Security`, `Sign out`.
- **Target On-Screen Duration:** 15s
- **Malayalam Voiceover:**
  > Ctrl+K വഴി വേഗത്തിലുള്ള സെർച്ച്, അക്കൗണ്ടന്റ് ഹെൽപ്പ് ഗൈഡുകൾ, ടൂ-സ്റ്റെപ്പ് MFA സുരക്ഷ എന്നിവയും നിങ്ങൾക്ക് ഉപയോഗിക്കാം. ഇനി ഹോമിൽ നിന്ന് സുരക്ഷിതമായി സൈൻ ഔട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Use Ctrl+K for instant search, consult the Accountant Help guides,
  - `02`: manage two-step MFA in Security Settings, and sign out from Home.
- **Transition Instructions:** Fade (0.5s) to Outro Card.

### scene-15 — Outro Card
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
