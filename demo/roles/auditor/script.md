# Storyboard — Read-only Auditor (`auditor`)

- **Role Name:** Read-only Auditor (`auditor`)
- **Role Slug:** `auditor`
- **Video Title:** `LedgerWorks – Read-only Auditor`
- **Target Duration:** ~3 minutes 05 seconds (185s across 11 scenes in 4 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` (Malabar Infra Projects Private Limited — strictly read-only inspection + Excel/CSV/PDF export)

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/chart`, `/c/:companyId/ledgers`, `/c/:companyId/ledgers/:ledgerId`, `/c/:companyId/vouchers`, `/c/:companyId/vouchers/:voucherId`, `/c/:companyId/parties`, `/c/:companyId/parties/:partyId`, `/c/:companyId/bills`, `/c/:companyId/bills/:billId`, `/c/:companyId/invoices`, `/c/:companyId/invoices/:invoiceId`, `/c/:companyId/banking`, `/c/:companyId/banking/cheques`, `/c/:companyId/cash-position`, `/c/:companyId/trial-balance`, `/c/:companyId/general-ledger`, `/c/:companyId/profit-and-loss`, `/c/:companyId/balance-sheet`, `/c/:companyId/cash-flow`, `/c/:companyId/ageing`, `/c/:companyId/expense-reports`, `/c/:companyId/project-reports`, `/c/:companyId/tds`, `/c/:companyId/tax-reports`, `/c/:companyId/migration`, `/c/:companyId/document-templates`.

*(Strictly exclude `/c/:id/*/new`, `/c/:id/import`, `/c/:id/approvals`, `/users*`, `/devices`, `/companies*`, `/backups`, `/owner-dashboard`, `/group/*`.)*

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Login & Read-Only Auditor Portal Entry (`/home`) (`scene-02`)
- [x] Chart of Accounts, Ledgers & Ledger Statement Drill-Down (`/c/:id/chart`, `/ledgers`, `/ledgers/:ledgerId`) (`scene-03`)
- [x] Vouchers, Bills, Invoices & Append-Only Audit History Inspection (`scene-04`)
- [x] Parties, Separate AP/AR Ledger & Party Document Downloads (`scene-05`)
- [x] Trial Balance, General Ledger, P&L & Balance Sheet + Excel/CSV/PDF Exports (`scene-06`)
- [x] Cash Flow, AP/AR Ageing, Expense Reports & Project Reports (`scene-07`)
- [x] Tax Reports, TDS Summaries & Read-Only Migration Reconciliation (`/tax-reports`, `/tds`, `/migration`) (`scene-08`)
- [x] Sample PDF Templates, Global Search (`Ctrl+K`) & Auditor Help Centre (`scene-09`)
- [x] Security Settings (`/security` MFA + External Auditor Tunnel note) & Sign Out (`scene-10`)
- [x] Outro Card (`scene-11`)

---

## Chapter 1 — Welcome & Read-Only Entry

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Display `LedgerWorks – Read-only Auditor` title card.
- **UI Elements to Highlight:** `LedgerWorks – Read-only Auditor`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! സാമ്പത്തിക രേഖകളും ഓഡിറ്റ് ട്രെയിലുകളും സുരക്ഷിതമായി പരിശോധിക്കുന്നതിനുള്ള LedgerWorks റീഡ്-ഒൺലി ഓഡിറ്റർ പോർട്ടലിലേക്ക് സ്വാഗതം.
- **English Subtitle Translation:**
  - `01`: Welcome to the LedgerWorks Read-only Auditor portal
  - `02`: for inspecting financial statements and audit trails safely.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Login & Read-Only Role Entry
- **Feature Being Demonstrated:** Sign-In (`F0.03`) & Read-Only Guard (`F0.09`)
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Sign in using `DEMO_AUDITOR_EMAIL` / `DEMO_AUDITOR_PASSWORD` from `.env`.
  2. On `/home`, highlight `MIP · Read-only Auditor` under `Your companies` and open `Malabar Infra Projects Private Limited`.
  3. On `/c/:mipId/ledgers`, highlight that `New ledger` is absent (`Read-only Auditor`).
- **UI Elements to Highlight:** `Sign in`, `Your companies` (`MIP · Read-only Auditor`), `Ledgers` grid without edit/create actions.
- **Target On-Screen Duration:** 16s
- **Malayalam Voiceover:**
  > ഓഡിറ്റർ അക്കൗണ്ടിൽ സൈൻ ഇൻ ചെയ്ത് കമ്പനി തുറന്നാൽ എല്ലാ വിവരങ്ങളും റീഡ്-ഒൺലിയായി കാണാം. ഡാറ്റയിൽ മാറ്റം വരുത്താനുള്ള ബട്ടണുകളൊന്നും ഇവിടെ അനുവദിച്ചിട്ടില്ല.
- **English Subtitle Translation:**
  - `01`: Sign in to your Auditor account and open your assigned company.
  - `02`: Every screen is strictly read-only, with all edit buttons hidden.
- **Transition Instructions:** Click `Chart of accounts` (`/c/:mipId/chart`), then open a ledger.

---

## Chapter 2 — Ledger, Transaction & Audit Trail Inspection

### scene-03 — Chart of Accounts & Ledger Statement Drill-Down
- **Feature Being Demonstrated:** Chart Inspection (`F1.01`) & Ledger History (`F0.10`)
- **Starting Route:** `/c/:mipId/chart`
- **Playwright Actions:**
  1. Show `Chart of accounts` hierarchy (read-only).
  2. Open `Ledgers` (`/c/:mipId/ledgers`) and click `HDFC Bank Current A/C` to inspect its running-balance statement and `Audit history` panel.
- **UI Elements to Highlight:** `Chart of accounts` groups, `Ledgers`, `HDFC Bank Current A/C` statement & `History` section.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ചാർട്ട് ഓഫ് അക്കൗണ്ട്സും ലെഡ്ജർ ബാലൻസുകളും ഇവിടെ പരിശോധിക്കാം. ഏതൊരു ലെഡ്ജറിലും ക്ലിക്ക് ചെയ്താൽ അതിലെ ഇടപാടുകളും റണ്ണിംഗ് ബാലൻസും ഓഡിറ്റ് ഹിസ്റ്ററിയും കൃത്യമായി കാണാം.
- **English Subtitle Translation:**
  - `01`: Inspect the Chart of Accounts and ledger balances here.
  - `02`: Click any ledger to review its transaction statement,
  - `03`: running balance, and chronological audit history.
- **Transition Instructions:** Navigate to `Vouchers` (`/c/:mipId/vouchers`).

### scene-04 — Vouchers, Bills, Invoices & Append-Only Audit Trails
- **Feature Being Demonstrated:** Audit History (`F0.10`) & Transaction Review (`F1.04`, `F2.08`, `F2.14`)
- **Starting Route:** `/c/:mipId/vouchers`
- **Playwright Actions:**
  1. Open the posted Journal Voucher to show balanced lines and audit history.
  2. Visit `Supplier bills` (`/c/:mipId/bills`) and open `CSC/2026/0988`, scrolling to its approval trail and audit log (`RecordHistory`).
  3. Visit `Client invoices` (`/c/:mipId/invoices`) briefly to show posted RA Bill #01.
- **UI Elements to Highlight:** Voucher lines & history, `Bill CSC/2026/0988` approval & audit history, `Invoices` grid.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > ഓരോ വൗച്ചറും, സപ്ലയർ ബില്ലും, ക്ലയന്റ് ഇൻവോയ്‌സും തുറന്ന് ആര് എപ്പോൾ നിർമ്മിച്ചു, അപ്രൂവ് ചെയ്തു, പോസ്റ്റ് ചെയ്തു എന്നിങ്ങനെയുള്ള മാറ്റാനാവാത്ത ഓഡിറ്റ് വിവരങ്ങൾ പരിശോധിക്കാം.
- **English Subtitle Translation:**
  - `01`: Open any voucher, supplier bill, or client invoice to verify
  - `02`: who created, approved, and posted it in the append-only audit log.
- **Transition Instructions:** Navigate to `Parties` (`/c/:mipId/parties`).

### scene-05 — Parties, Separate AP/AR Ledger & Document Downloads
- **Feature Being Demonstrated:** Party Ledger (`F2.04`) & Party Documents (`F2.02`)
- **Starting Route:** `/c/:mipId/parties`
- **Playwright Actions:**
  1. Open `Cochin Steel & Cement Traders` (`/c/:mipId/parties/:partyId`).
  2. Scroll over separate Payable and Receivable statement columns and the `Documents` download section (`documents:view,export`).
- **UI Elements to Highlight:** Party statement AP/AR separation, `Documents` download panel.
- **Target On-Screen Duration:** 16s
- **Malayalam Voiceover:**
  > പാർട്ടി ലെഡ്ജറിൽ പേയബിളും റിസീവബിളും വേറിട്ടു കാണാം. സപ്ലയർ കരാറുകളും ടാക്സ് സർട്ടിഫിക്കറ്റുകളും ഇവിടെ നിന്ന് ഡൗൺലോഡ് ചെയ്ത് പരിശോധിക്കാനും കഴിയും.
- **English Subtitle Translation:**
  - `01`: Review separate payable and receivable balances on each party statement,
  - `02`: and download supporting contracts or tax certificates for verification.
- **Transition Instructions:** Navigate to `Trial balance` (`/c/:mipId/trial-balance`).

---

## Chapter 3 — Financial Statements, Tax, Migration & Exports

### scene-06 — Financial Statements & Excel / CSV / PDF Exports
- **Feature Being Demonstrated:** Trial Balance (`F1.09`), GL (`F1.10`), P&L (`F1.11`), Balance Sheet (`F1.12`), Exports (`F7.06`)
- **Starting Route:** `/c/:mipId/trial-balance`
- **Playwright Actions:**
  1. Highlight `Trial balance` opening, movement, and closing columns plus `Export Excel`, `Export CSV`, and `Export PDF`.
  2. Visit `General ledger` (`/c/:mipId/general-ledger`), `Profit and loss` (`/c/:mipId/profit-and-loss`), and `Balance sheet` (`/c/:mipId/balance-sheet`), highlighting balanced totals and export controls.
- **UI Elements to Highlight:** `Trial balance`, `General ledger`, `Profit and loss`, `Balance sheet`, `Export Excel`/`CSV`/`PDF` buttons.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > ട്രയൽ ബാലൻസ്, ജനറൽ ലെഡ്ജർ, പ്രോഫിറ്റ് ആൻഡ് ലോസ്, ബാലൻസ് ഷീറ്റ് എന്നിവ ഓഡിറ്റിംഗിനായി പരിശോധിക്കാം. എല്ലാ റിപ്പോർട്ടുകളും Excel, CSV, PDF ഫോർമാറ്റുകളിൽ എക്സ്പോർട്ട് ചെയ്യാം; ഓരോ എക്സ്പോർട്ടും ഓഡിറ്റ് ലോഗിൽ രേഖപ്പെടുത്തപ്പെടും.
- **English Subtitle Translation:**
  - `01`: Verify Trial Balance, General Ledger, P&L, and Balance Sheet figures.
  - `02`: Export any statement to Excel, CSV, or PDF —
  - `03`: every export action is automatically recorded in the audit trail.
- **Transition Instructions:** Navigate to `Cash flow` (`/c/:mipId/cash-flow`).

### scene-07 — Cash Flow, Ageing, Expense & Project Reports
- **Feature Being Demonstrated:** Cash Flow (`F7.05`), Ageing (`F2.17`), Expense Reports (`F4.13`), Project Reports (`F5.16`)
- **Starting Route:** `/c/:mipId/cash-flow`
- **Playwright Actions:**
  1. Show `Cash flow statement`, then `Ageing reports` (`/c/:mipId/ageing` AP & AR buckets), `Expense reports` (`/c/:mipId/expense-reports`), and `Project reports` (`/c/:mipId/project-reports`) with export buttons.
- **UI Elements to Highlight:** `Cash flow statement`, `Ageing reports` tabs, `Expense reports`, `Project reports` (`Export` buttons).
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ക്യാഷ് ഫ്ലോ, AP/AR ഏജിംഗ് റിപ്പോർട്ടുകൾ, ഓഫീസ്-TA/DA ചെലവ് റിപ്പോർട്ടുകൾ, പ്രോജക്റ്റ് ലാഭക്ഷമതാ റിപ്പോർട്ടുകൾ എന്നിവയെല്ലാം ഓഡിറ്റർക്ക് പരിശോധിക്കാനും എക്സ്പോർട്ട് ചെയ്യാനും ലഭ്യമാണ്.
- **English Subtitle Translation:**
  - `01`: Review Cash Flow, AP/AR Ageing buckets, Expense Reports,
  - `02`: and Project Profitability packs, all with full export support.
- **Transition Instructions:** Navigate to `Tax reports` (`/c/:mipId/tax-reports`).

### scene-08 — Tax Reports, TDS Summaries & Read-Only Migration Reconciliation
- **Feature Being Demonstrated:** Tax Reports (`F6.09`), TDS (`F6.08`), Migration Reconciliation (`F8.02`)
- **Starting Route:** `/c/:mipId/tax-reports`
- **Playwright Actions:**
  1. Show `Tax reports` (`Summary & Net GST`, `GST Output`, `GST Input`, `TDS Report`, `Export CSV`, `Export Excel`) and `TDS & summaries` (`/c/:mipId/tds`).
  2. Visit `Data migration` (`/c/:mipId/migration`) and highlight the read-only access banner (*"You have read-only access to past migration reconciliations"*).
- **UI Elements to Highlight:** `Tax reports` tabs & export buttons, `Party-wise TDS summary`, `Data migration` read-only notice.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > GST ഔട്ട്പുട്ട്-ഇൻപുട്ട് റിപ്പോർട്ടുകളും പാർട്ടി അടിസ്ഥാനത്തിലുള്ള TDS സംഗ്രഹവും ഇവിടെ പരിശോധിക്കാം. പഴയ സോഫ്റ്റ്‌വെയറിൽ നിന്നുള്ള ഡാറ്റ മൈഗ്രേഷൻ റീകൺസിലേഷനുകളും ഓഡിറ്റർക്ക് റീഡ്-ഒൺലിയായി ഉറപ്പുവരുത്താം.
- **English Subtitle Translation:**
  - `01`: Inspect GST Output, Input, and party-wise TDS summaries in Tax Reports.
  - `02`: You can also audit legacy data migration reconciliations in read-only mode.
- **Transition Instructions:** Navigate to `Document templates` (`/c/:mipId/document-templates`).

---

## Chapter 4 — Templates, Search, External Tunnel Security & Sign-Out

### scene-09 — Sample PDF Templates, Global Search & Auditor Help Guide
- **Feature Being Demonstrated:** Document Templates (`F7.07`), Global Search (`F7.09`), Help Centre (`F8.05`)
- **Starting Route:** `/c/:mipId/document-templates`
- **Playwright Actions:**
  1. Show `Document templates` (`Download sample PDF` available, save controls hidden).
  2. Press `Ctrl+K`, search `Travancore`, close (`Escape`), then open `Help centre` (`/help`) showing the `Auditor` inspection guide (`auditor-inspection`).
- **UI Elements to Highlight:** `Download sample PDF`, `Global search`, `Help centre` (`Auditor` tab).
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ഡോക്യുമെന്റ് ടെംപ്ലേറ്റുകളുടെ സാമ്പിൾ PDF പരിശോധിക്കാനും, Ctrl+K വഴി ഏത് രേഖയും തിരയാനും, ഹെൽപ്പ് സെന്ററിൽ ഓഡിറ്റർ ഗൈഡ് വായിക്കാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Preview sample PDF layouts, search any record quickly with Ctrl+K,
  - `02`: and open the Auditor inspection guide in the Help Centre.
- **Transition Instructions:** Navigate to `Security settings` (`/security`), then `/home` and sign out.

### scene-10 — MFA Security, External Auditor Tunnel Overview & Sign Out
- **Feature Being Demonstrated:** TOTP MFA (`F0.05`), Remote Access Auditor Tunnel (`F8.03`), Sign Out (`F0.03`)
- **Starting Route:** `/security`
- **Playwright Actions:**
  1. Highlight `Set up two-step verification` on `/security`.
  2. Navigate to `/home` and click `Sign out`.
- **UI Elements to Highlight:** `Set up two-step verification`, `Sign out` button.
- **Target On-Screen Duration:** 14s
- **Malayalam Voiceover:**
  > ബാഹ്യ ഓഡിറ്റർമാർക്ക് സുരക്ഷിതമായ റീഡ്-ഒൺലി ടണൽ വഴിയും TOTP MFA സുരക്ഷയോടെയും LedgerWorks ഉപയോഗിക്കാം. പരിശോധനയ്ക്ക് ശേഷം ഹോമിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്യുക.
- **English Subtitle Translation:**
  - `01`: External auditors can also connect via a read-only tunnel with TOTP MFA.
  - `02`: Sign out securely from Home once your audit review is complete.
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
