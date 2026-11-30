# Storyboard — Company Administrator (`company-admin`)

- **Role Name:** Company Administrator (`company_admin`)
- **Role Slug:** `company-admin`
- **Video Title:** `LedgerWorks – Company Administrator`
- **Target Duration:** ~4 minutes 15 seconds (255s across 14 scenes in 5 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` (Malabar Infra Projects Private Limited — single-company Admin assignment)

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/users`, `/users/:id`, `/devices`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/ledgers`, `/c/:companyId/chart`, `/c/:companyId/dimensions`, `/c/:companyId/voucher-numbering`, `/c/:companyId/approval-workflows`, `/c/:companyId/document-templates`, `/c/:companyId/tax-codes`, `/c/:companyId/tds`, `/c/:companyId/tax-reports`, `/c/:companyId/period-close`, `/c/:companyId/financial-years`, `/c/:companyId/projects`, `/c/:companyId/projects/:projectId`, `/c/:companyId/import`, `/c/:companyId/migration`, `/c/:companyId/trial-balance`, `/c/:companyId/profit-and-loss`, `/c/:companyId/balance-sheet`, `/c/:companyId/project-reports`, `/c/:companyId/approvals`, `/c/:companyId/vouchers`, `/c/:companyId/bills`, `/c/:companyId/invoices`.

*(Strictly exclude `/companies*`, `/backups`, `/owner-dashboard`, `/cash-position`, `/group/*`.)*

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Secure Login & Single-Company Home (`/home`) (`scene-02`)
- [x] Company-Scoped User & Role Administration (`/users`) (`scene-03`)
- [x] Workstation Device Approval & Management (`/devices`) (`scene-04`)
- [x] Chart of Accounts (`/c/:id/chart`) & Cost Dimensions Setup (`/c/:id/dimensions`) (`scene-05`)
- [x] Voucher Numbering (`/c/:id/voucher-numbering`) & Approval Workflows (`/c/:id/approval-workflows`) (`scene-06`)
- [x] Document Templates (`/c/:id/document-templates`) & Tax / TDS / CA Sign-Off (`/c/:id/tax-codes`, `/tds`) (`scene-07`)
- [x] Approval Inbox & Operational Oversight (`/c/:id/approvals`, `/vouchers`, `/bills`) (`scene-08`)
- [x] Monthly Period Soft Close (`/c/:id/period-close`) & Financial Years (`/c/:id/financial-years` without hard close) (`scene-09`)
- [x] Projects Setup & Team Member Assignment (`/c/:id/projects`, `/projects/:projectId`) (`scene-10`)
- [x] Bulk CSV/Excel Import (`/c/:id/import`) & Data Migration (`/c/:id/migration`) (`scene-11`)
- [x] Financial, Project & Tax Reports with Exports (`scene-12`)
- [x] Notifications, Help Centre, MFA Security (`/security`) & Sign Out (`scene-13`)
- [x] Outro Card (`scene-14`)

---

## Chapter 1 — Welcome & Company Home

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Display `LedgerWorks – Company Administrator` title card.
- **UI Elements to Highlight:** `LedgerWorks – Company Administrator`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! LedgerWorks-ലെ കമ്പനി അഡ്മിനിസ്ട്രേറ്റർ റോളിന്റെ സമ്പൂർണ്ണ ഡെമോയിലേക്ക് സ്വാഗതം.
- **English Subtitle Translation:**
  - `01`: Welcome to the complete demonstration of
  - `02`: the Company Administrator role in LedgerWorks.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Login & Company Isolation Overview
- **Feature Being Demonstrated:** Login (`F0.03`) & Company Isolation (`F0.07`)
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Sign in using `DEMO_COMPANY_ADMIN_EMAIL` / `DEMO_COMPANY_ADMIN_PASSWORD` from `.env`.
  2. On `/home`, highlight `Devices`, `Users`, `Security settings` buttons (note `Companies` is hidden) and `Malabar Infra Projects Private Limited` (`MIP · Company Administrator`).
  3. Click `Malabar Infra Projects Private Limited` to open `/c/:mipId/ledgers`, highlighting static `Current company` header (no group switcher when assigned to one company).
- **UI Elements to Highlight:** `Users` & `Devices` buttons on `/home`, `Your companies` card, `Ledgers` screen.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > കമ്പനി അഡ്മിനായി സൈൻ ഇൻ ചെയ്യുമ്പോൾ നിങ്ങൾക്ക് അനുവദിച്ച കമ്പനി മാത്രമേ ഇവിടെ കാണുകയുള്ളൂ. മറ്റ് കമ്പനികളുടെ വിവരങ്ങൾ പൂർണ്ണമായും വേർതിരിച്ചിരിക്കുന്നു. ഇനി നമുക്ക് കമ്പനി അഡ്മിനിസ്ട്രേഷൻ സൗകര്യങ്ങൾ നോക്കാം.
- **English Subtitle Translation:**
  - `01`: When signing in as a Company Administrator,
  - `02`: you only see the companies assigned to you, keeping data strictly isolated.
  - `03`: Let's explore the company administration tools.
- **Transition Instructions:** Click `Users` in the Group sidebar (`/users`).

---

## Chapter 2 — Users & Devices Administration

### scene-03 — Company-Scoped User Management
- **Feature Being Demonstrated:** Invite Users & Assign Company Roles (`F0.08`, `F0.09`)
- **Starting Route:** `/users`
- **Playwright Actions:**
  1. Show the users belonging to `MIP`.
  2. Click `Invite user` to preview email, display name, role (`Accountant`, `Project Manager`, `Approver`, `Cashier`, `Read-only Auditor`, `Company Administrator`), and approval limit fields; cancel cleanly without submitting.
- **UI Elements to Highlight:** `Users` table, `Invite user` dialog, role dropdown & approval limit field.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > യൂസേഴ്സ് പേജിൽ നിങ്ങളുടെ കമ്പനിയിലെ ജീവനക്കാരെ ക്ഷണിക്കാനും, അവർക്ക് Accountant, Project Manager, Approver, Cashier, Auditor തുടങ്ങിയ റോളുകളും അപ്രൂവൽ പരിധികളും നൽകാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: On the Users page, invite colleagues to your company
  - `02`: and assign roles such as Accountant, Project Manager, Approver,
  - `03`: Cashier, or Auditor, along with approval limits.
- **Transition Instructions:** Click `Devices` in the Group sidebar (`/devices`).

### scene-04 — Workstation Device Management
- **Feature Being Demonstrated:** Device Approval, Revocation & De-Registration (`F0.11`)
- **Starting Route:** `/devices`
- **Playwright Actions:**
  1. Show registered Windows desktop workstations and their per-device voucher prefixes (`Revoke` and `De-register` controls).
  2. Scroll to show the offline time limits section (read-only for Company Admin; `Save offline limits` disabled).
- **UI Elements to Highlight:** Devices list, device prefix, `Revoke` / `De-register` buttons, read-only offline limits panel.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ഡെസ്ക്ടോപ്പ് ആപ്പ് ഉപയോഗിക്കുന്ന ജീവനക്കാരുടെ കമ്പ്യൂട്ടറുകൾ അപ്രൂവ് ചെയ്യാനും, ആവശ്യമെങ്കിൽ ആക്സസ് റദ്ദാക്കാനും ഡീ-രജിസ്റ്റർ ചെയ്യാനും ഡിവൈസസ് പേജ് സഹായിക്കുന്നു.
- **English Subtitle Translation:**
  - `01`: The Devices page lets you approve Windows desktop installations,
  - `02`: review device voucher prefixes, and revoke or de-register devices when needed.
- **Transition Instructions:** Navigate into `MIP` -> `Chart of accounts` (`/c/:mipId/chart`).

---

## Chapter 3 — Accounting, Dimensions & Tax Configuration

### scene-05 — Chart of Accounts & Cost Dimensions
- **Feature Being Demonstrated:** Chart of Accounts (`F1.01`) & Cost Allocation Dimensions (`F1.07`)
- **Starting Route:** `/c/:mipId/chart`
- **Playwright Actions:**
  1. Highlight ledger groups (`Assets`, `Liabilities`, `Equity`, `Income`, `Expenses`) and `New group` / `New ledger` buttons.
  2. Navigate to `Cost dimensions` (`/c/:mipId/dimensions`) and highlight `Add site`, `Add department`, `Add cost code`, and `Add cost centre` buttons.
- **UI Elements to Highlight:** `Chart of accounts` tree, `New group` / `New ledger`, `Cost dimensions` tabs/buttons (`SITE-NH66`, `DEPT-ENG`).
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ചാർട്ട് ഓഫ് അക്കൗണ്ട്സിൽ ലെഡ്ജർ ഗ്രൂപ്പുകളും അക്കൗണ്ടുകളും ക്രമീകരിക്കാം. കോസ്റ്റ് ഡൈമെൻഷൻസിൽ സൈറ്റുകൾ, ഡിപ്പാർട്ട്‌മെന്റുകൾ, കോസ്റ്റ് കോഡുകൾ, കോസ്റ്റ് സെന്ററുകൾ എന്നിവ ചേർത്ത് ചെലവുകൾ കൃത്യമായി ട്രാക്ക് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Organize ledger groups and accounts in the Chart of Accounts.
  - `02`: In Cost Dimensions, configure sites, departments, cost codes,
  - `03`: and cost centres to track expenses accurately.
- **Transition Instructions:** Navigate to `Voucher numbering` (`/c/:mipId/voucher-numbering`).

### scene-06 — Voucher Numbering & Approval Workflows
- **Feature Being Demonstrated:** Voucher Numbering (`F1.03`) & Approval Workflow Routing (`F2.05`, `F2.06`)
- **Starting Route:** `/c/:mipId/voucher-numbering`
- **Playwright Actions:**
  1. Show Receipt, Payment, Journal, and Adjustment numbering rules (`Edit ... numbering`).
  2. Navigate to `Approval workflows` (`/c/:mipId/approval-workflows`) and show multi-step routing configuration (`Add step`, approver role, minimum amount, project filter, `Save workflow`).
- **UI Elements to Highlight:** `Voucher numbering` cards, `Approval workflows` step builder (`Add step`, `Save workflow`).
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ഓരോ വൗച്ചർ ടൈപ്പിനും സാമ്പത്തിക വർഷമനുസരിച്ച് നമ്പറിംഗ് പ്രിഫിക്സുകൾ ഇവിടെ സെറ്റ് ചെയ്യാം. അപ്രൂവൽ വർക്ക്‌ഫ്ലോകളിൽ ബില്ലുകൾക്കും ഇൻവോയ്‌സുകൾക്കും തുകയും പ്രോജക്റ്റും അടിസ്ഥാനമാക്കി മൾട്ടി-സ്റ്റെപ്പ് അപ്രൂവൽ നിയമങ്ങൾ നിർമ്മിക്കാം.
- **English Subtitle Translation:**
  - `01`: Configure voucher numbering prefixes and padding per financial year.
  - `02`: Under Approval Workflows, set up multi-step routing rules
  - `03`: based on amount thresholds, roles, and projects.
- **Transition Instructions:** Navigate to `Document templates` (`/c/:mipId/document-templates`).

### scene-07 — Document Templates, Tax Codes, TDS & CA Tax Sign-Off
- **Feature Being Demonstrated:** Document Templates (`F7.07`), Tax Codes (`F6.06`), TDS (`F6.08`) & CA Sign-Off (`F6.10`)
- **Starting Route:** `/c/:mipId/document-templates`
- **Playwright Actions:**
  1. Show PDF template tabs (`Invoice`, `Quotation`, `Purchase order`, `Voucher`, `Expense claim`) and `Download sample PDF` / `Save template`.
  2. Navigate to `Tax codes` (`/c/:mipId/tax-codes`) and `TDS & summaries` (`/c/:mipId/tds`), highlighting `New tax code`, `Load statutory defaults`, and the Admin-enabled `Record CA sign-off` button (without submitting).
- **UI Elements to Highlight:** `Document templates` editor, `Tax codes`, `TDS sections & thresholds`, `Record CA sign-off` button.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > ഡോക്യുമെന്റ് ടെംപ്ലേറ്റുകളിൽ ഇൻവോയ്‌സ്, വൗച്ചർ PDF ഡിസൈനുകൾ ക്രമീകരിക്കാം. ടാക്സ് കോഡുകളും TDS സെക്ഷനുകളും സജ്ജമാക്കിയ ശേഷം അഡ്മിനിസ്ട്രേറ്റർക്ക് CA ടാക്സ് സൈൻ-ഓഫ് രേഖപ്പെടുത്താനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Customize PDF layouts in Document Templates for invoices and vouchers.
  - `02`: After configuring GST tax codes and TDS sections,
  - `03`: an administrator can record the Chartered Accountant tax sign-off.
- **Transition Instructions:** Navigate to `Approvals` (`/c/:mipId/approvals`).

---

## Chapter 4 — Approvals, Period Close, Projects & Migration

### scene-08 — Operational Oversight & Approvals
- **Feature Being Demonstrated:** Approval Inbox (`F2.05`), Vouchers (`F1.04`), Supplier Bills (`F2.07`)
- **Starting Route:** `/c/:mipId/approvals`
- **Playwright Actions:**
  1. Open `Approvals`, then briefly view `Vouchers` and `Supplier bills` to demonstrate full accounting/audit access inside the company.
- **UI Elements to Highlight:** `Approvals`, `Vouchers` (`New voucher`), `Supplier bills` (`New bill`).
- **Target On-Screen Duration:** 15s
- **Malayalam Voiceover:**
  > കമ്പനി അഡ്മിനിസ്ട്രേറ്റർക്ക് അപ്രൂവൽസ്, വൗച്ചറുകൾ, ബില്ലുകൾ, ഇൻവോയ്‌സുകൾ, ചെലവുകൾ തുടങ്ങി കമ്പനിയിലെ എല്ലാ ദൈനംദിന അക്കൗണ്ടിംഗ് പ്രവർത്തനങ്ങളിലും പൂർണ്ണ അധികാരമുണ്ട്.
- **English Subtitle Translation:**
  - `01`: A Company Administrator has full operational authority across approvals,
  - `02`: vouchers, supplier bills, client invoices, and expense workflows.
- **Transition Instructions:** Navigate to `Period close` (`/c/:mipId/period-close`).

### scene-09 — Monthly Period Soft Close & Financial Years
- **Feature Being Demonstrated:** Monthly Soft Close (`F1.08`) & Financial Years (`F1.02`)
- **Starting Route:** `/c/:mipId/period-close`
- **Playwright Actions:**
  1. Show the monthly period close checklist and `Close month` button (do not close).
  2. Navigate to `Financial years` (`/c/:mipId/financial-years`) showing `FY 2026-27` monthly periods and `New financial year` button (noting that `Close year` is reserved for Group Owner).
- **UI Elements to Highlight:** `Period close` checklist & `Close month`, `Financial years` monthly period grid & `New financial year`.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > പീരിയഡ് ക്ലോസ് സ്ക്രീനിൽ മാസാന്ത്യ ചെക്ക്‌ലിസ്റ്റ് പരിശോധിച്ച് അഡ്മിന് മാസം സോഫ്റ്റ്-ക്ലോസ് ചെയ്യാനും ആവശ്യമെങ്കിൽ കാരണത്തോടെ റീഓപ്പൺ ചെയ്യാനും സാധിക്കും. ഫിനാൻഷ്യൽ ഇയേഴ്സിൽ പുതിയ സാമ്പത്തിക വർഷങ്ങൾ സൃഷ്ടിക്കാം.
- **English Subtitle Translation:**
  - `01`: On Period Close, review the monthly checklist to soft-close a period
  - `02`: or reopen it with an audited reason.
  - `03`: You can also set up new financial years from Financial Years.
- **Transition Instructions:** Navigate to `Projects` (`/c/:mipId/projects`).

### scene-10 — Projects Setup & Team Assignment
- **Feature Being Demonstrated:** Project Records (`F5.01`) & Project-Scoped Team Assignment (`F0.09`)
- **Starting Route:** `/c/:mipId/projects`
- **Playwright Actions:**
  1. Show both `NH-66 Kochi Bypass Flyover` and `Infopark Phase III Commercial Block`, highlighting `New project`.
  2. Click `NH-66 Kochi Bypass Flyover`, scroll smoothly to the `Project team` section showing assigned Project Manager `Karthik Raj` and `Add to project` control.
- **UI Elements to Highlight:** `New project` button, `NH-66 Kochi Bypass Flyover`, `Project team` list & `Add to project` selector.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റുകൾ സൃഷ്ടിക്കാനും, ബജറ്റുകളും സൈറ്റുകളും നിർണ്ണയിക്കാനും, പ്രോജക്റ്റ് മാനേജർമാരെ നിർദ്ദിഷ്ട പ്രോജക്റ്റുകളിൽ മാത്രം അസൈൻ ചെയ്യാനും കമ്പനി അഡ്മിന് സാധിക്കും. അസൈൻ ചെയ്ത പ്രോജക്റ്റുകൾ മാത്രമേ അവർക്ക് കാണാനാകൂ.
- **English Subtitle Translation:**
  - `01`: Create construction projects, define sites and budgets,
  - `02`: and assign Project Managers to specific project teams.
  - `03`: Project Managers will only see the projects assigned to them.
- **Transition Instructions:** Navigate to `Bulk import` (`/c/:mipId/import`).

### scene-11 — Bulk Import & Legacy Data Migration
- **Feature Being Demonstrated:** Bulk Import (`F7.10`) & Data Migration (`F8.02`)
- **Starting Route:** `/c/:mipId/import`
- **Playwright Actions:**
  1. Click through `Parties`, `Ledgers`, `Opening balances`, and `Projects` tabs showing CSV/Excel template downloads (all 4 tabs active for Admin).
  2. Navigate to `Data migration` (`/c/:mipId/migration`) and highlight Tally XML / Excel workbook upload and Trial Balance reconciliation flow.
- **UI Elements to Highlight:** `Bulk import` tabs (`Parties`, `Ledgers`, `Opening balances`, `Projects`), `Download CSV template`, `Data migration` screen.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > ബൾക്ക് ഇംപോർട്ട് വഴി പാർട്ടികൾ, ലെഡ്ജറുകൾ, ഓപ്പണിംഗ് ബാലൻസുകൾ, പ്രോജക്റ്റുകൾ എന്നിവ CSV അല്ലെങ്കിൽ Excel വഴി വേഗത്തിൽ അപ്‌ലോഡ് ചെയ്യാം. ടാലി XML ഫയലുകൾ ഇംപോർട്ട് ചെയ്യാൻ ഡാറ്റ മൈഗ്രേഷനും ഉപയോഗിക്കാം.
- **English Subtitle Translation:**
  - `01`: Use Bulk Import to upload parties, ledgers, opening balances,
  - `02`: and projects using CSV or Excel templates.
  - `03`: For legacy Tally XML or Excel workbooks, use Data Migration.
- **Transition Instructions:** Navigate to `Trial balance` (`/c/:mipId/trial-balance`).

---

## Chapter 5 — Reports, Security & Sign-Out

### scene-12 — Company Financial, Project & Tax Reports
- **Feature Being Demonstrated:** Financial, Project & Tax Reporting (`F1.09`–`F1.12`, `F5.16`, `F6.09`, `F7.06`)
- **Starting Route:** `/c/:mipId/trial-balance`
- **Playwright Actions:**
  1. Show `Trial balance` and `Export Excel`, `Export CSV`, `Export PDF` buttons.
  2. Quickly navigate to `Project reports` (`/c/:mipId/project-reports`) and `Tax reports` (`/c/:mipId/tax-reports`) showing GST Output/Input tabs and export controls.
- **UI Elements to Highlight:** `Export Excel`/`CSV`/`PDF` buttons, `Project reports` tabs, `Tax reports` GST summary.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ട്രയൽ ബാലൻസ്, പ്രോജക്റ്റ് റിപ്പോർട്ടുകൾ, GST-TDS ടാക്സ് റിപ്പോർട്ടുകൾ എന്നിവയെല്ലാം ഇവിടെ ലഭ്യമാണ്. ആവശ്യമുള്ള റിപ്പോർട്ടുകൾ Excel, CSV, PDF ഫോർമാറ്റുകളിൽ ഡൗൺലോഡ് ചെയ്യാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Review Trial Balance, Project Reports, and GST/TDS Tax Reports here.
  - `02`: Every report can be exported cleanly to Excel, CSV, or PDF.
- **Transition Instructions:** Open `Notifications` (`/c/:mipId/notifications`).

### scene-13 — Notifications, Help Centre, MFA Security & Sign Out
- **Feature Being Demonstrated:** Alerts (`F7.08`), Help Centre (`F8.05`), TOTP MFA (`F0.05`), Sign Out (`F0.03`)
- **Starting Route:** `/c/:mipId/notifications`
- **Playwright Actions:**
  1. Show `Notification centre` & `Alert settings`.
  2. Visit `Help centre` (`/help`) and `Security settings` (`/security`) showing `Set up two-step verification`.
  3. Return to `Home` (`/home`) and click `Sign out`.
- **UI Elements to Highlight:** `Notifications & alerts`, `Help centre`, `Set up two-step verification`, `Sign out`.
- **Target On-Screen Duration:** 17s
- **Malayalam Voiceover:**
  > നോട്ടിഫിക്കേഷനുകളിലൂടെ പ്രധാന അലർട്ടുകൾ അറിയാനും, ഹെൽപ്പ് സെന്ററിൽ ഗൈഡുകൾ വായിക്കാനും, സെക്യൂരിറ്റി സെറ്റിംഗ്സിൽ MFA ഓൺ ചെയ്യാനും കഴിയും. ജോലി പൂർത്തിയാക്കിയ ശേഷം ഹോമിൽ നിന്ന് സൈൻ ഔട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Track alerts in Notifications, read guides in the Help Centre,
  - `02`: and enable MFA in Security Settings before signing out from Home.
- **Transition Instructions:** Fade (0.5s) to Outro Card.

### scene-14 — Outro Card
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
