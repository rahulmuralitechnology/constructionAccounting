# Storyboard — Group Owner (`owner`)

- **Role Name:** Group Owner (`isOwner = true`)
- **Role Slug:** `owner`
- **Video Title:** `LedgerWorks – Group Owner`
- **Target Duration:** ~4 minutes 45 seconds (285s across 15 scenes in 5 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` (Malabar Infra Projects Private Limited) & `KCW` (Kaveri Civil Works Private Limited)

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/owner-dashboard`, `/companies`, `/companies/new`, `/companies/:id`, `/cash-position`, `/inter-company`, `/group/account-mapping`, `/group/consolidation`, `/group/cash-flow`, `/backups`, `/users`, `/users/:id`, `/devices`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/ledgers`, `/c/:companyId/chart`, `/c/:companyId/vouchers`, `/c/:companyId/bills`, `/c/:companyId/invoices`, `/c/:companyId/projects`, `/c/:companyId/trial-balance`, `/c/:companyId/profit-and-loss`, `/c/:companyId/balance-sheet`, `/c/:companyId/period-close`, `/c/:companyId/financial-years`, `/c/:companyId/approvals`, `/c/:companyId/tax-codes`, `/c/:companyId/tax-reports`.

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Secure Sign-In & Group Home (`/home`) (`scene-02`)
- [x] Multi-Company Executive Dashboard (`/owner-dashboard`) (`scene-03`)
- [x] Companies Management & Creation Preview (`/companies`) (`scene-04`)
- [x] Group Cash Position (`/cash-position`) & Inter-Company Transactions (`/inter-company`) (`scene-05`)
- [x] Group Account Mapping (`/group/account-mapping`), Consolidation (`/group/consolidation`) & Consolidated Cash Flow (`/group/cash-flow`) (`scene-06`)
- [x] Company Switcher & Company Financial Oversight (`/c/:id/ledgers`, `/vouchers`, `/bills`, `/invoices`, `/projects`) (`scene-07`)
- [x] Approval Oversight (`/c/:id/approvals`) & Period Soft Close (`/c/:id/period-close`) (`scene-08`)
- [x] Financial Statements, Exports & Owner Year-End Hard Close (`/c/:id/trial-balance`, `/profit-and-loss`, `/balance-sheet`, `/financial-years`) (`scene-09`)
- [x] User & Role Administration (`/users`) (`scene-10`)
- [x] Device Registration & Global Offline Limits (`/devices`) (`scene-11`)
- [x] Backups & Recovery Verification (`/backups`) (`scene-12`)
- [x] Security Settings, TOTP MFA & Remote Access Configuration (`/security`) (`scene-13`)
- [x] Global Search (`Ctrl+K`), Notifications (`/notifications`), Help Centre (`/help`) & Sign Out (`scene-14`)
- [x] Outro Card (`scene-15`)

---

## Chapter 1 — Welcome & Multi-Company Sign-In

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Render branded dark/teal MUI-themed title card (`LedgerWorks – Group Owner`) with subtle fade-in.
- **UI Elements to Highlight:** Title card heading `LedgerWorks – Group Owner`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! നിർമ്മാണ മേഖലയ്ക്കും മൾട്ടി-കമ്പനി അക്കൗണ്ടിംഗിനുമായുള്ള LedgerWorks-ന്റെ ഗ്രൂപ്പ് ഓണർ പോർട്ടലിലേക്ക് സ്വാഗതം.
- **English Subtitle Translation:**
  - `01`: Welcome to the Group Owner portal of LedgerWorks,
  - `02`: built for construction operations and multi-company accounting.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Secure Login & Group Home Overview
- **Feature Being Demonstrated:** Secure Sign-In (`F0.03`) & Group Home (`/home`)
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Smoothly move cursor to `Email` input and enter `DEMO_OWNER_EMAIL` from `.env`.
  2. Enter `DEMO_OWNER_PASSWORD` (masked password dots) and click `Sign in`.
  3. Wait for `Welcome, Raghavan Nair (Group Owner)` heading on `/home`.
  4. Hover over main menu buttons (`Companies`, `Devices`, `Users`, `Security settings`) and scroll smoothly to `Your companies`.
- **UI Elements to Highlight:** `Sign in` button, `Main menu` bar (`Companies`, `Devices`, `Users`, `Security settings`), `Your companies` list (`MIP`, `KCW`).
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > നിങ്ങളുടെ അക്കൗണ്ട് വിവരങ്ങൾ നൽകി സുരക്ഷിതമായി സൈൻ ഇൻ ചെയ്യാം. ഹോം സ്ക്രീനിൽ തന്നെ നിങ്ങളുടെ ഗ്രൂപ്പിലെ എല്ലാ കമ്പനികളും, യൂസേഴ്സ്, ഡിവൈസുകൾ, സെക്യൂരിറ്റി സെറ്റിംഗ്സ് എന്നിവയിലേക്കുള്ള ലിങ്കുകളും കാണാൻ സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Sign in securely using your account credentials.
  - `02`: On the Home screen, you can view every company in your group
  - `03`: along with quick links to Companies, Devices, Users, and Security.
- **Transition Instructions:** Click `Owner dashboard` in left sidebar (smooth cursor move).

---

## Chapter 2 — Executive Group Control

### scene-03 — Owner Dashboard & Company Drill-Down
- **Feature Being Demonstrated:** Multi-Company Owner Dashboard (`F7.04`)
- **Starting Route:** `/owner-dashboard`
- **Playwright Actions:**
  1. Highlight `Owner dashboard` KPI cards and company comparison grid.
  2. Smoothly adjust date filters (`from` / `to`) or click `Apply filters`, then scroll to the project costs summary table.
- **UI Elements to Highlight:** `Owner dashboard` heading, date filters, `Apply filters`, company KPI rows, `Project costs` section.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ഓണർ ഡാഷ്‌ബോർഡിലൂടെ എല്ലാ കമ്പനികളുടെയും വരുമാനം, ചെലവ്, ക്യാഷ് ബാലൻസ്, പ്രോജക്റ്റ് ചെലവുകൾ എന്നിവ ഒറ്റ നോട്ടത്തിൽ പരിശോധിക്കാം. തീയതിയും കമ്പനികളും ഫിൽട്ടർ ചെയ്ത് വിശദമായ കണക്കുകളിലേക്ക് കടക്കാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: On the Owner Dashboard, review revenue, expenses, cash balances,
  - `02`: and project costs across all companies at a glance.
  - `03`: You can filter by date and company to drill into detailed figures.
- **Transition Instructions:** Navigate via left sidebar to `Companies` (`/companies`).

### scene-04 — Companies Management
- **Feature Being Demonstrated:** Company Profiles CRUD (`F0.06`)
- **Starting Route:** `/companies`
- **Playwright Actions:**
  1. Display active legal entities (`Malabar Infra Projects Private Limited`, `Kaveri Civil Works Private Limited`).
  2. Click `New company` to preview the legal details, PAN, GSTIN, state code, and financial year start fields; pause, then click `Back` / cancel cleanly without saving.
- **UI Elements to Highlight:** `Companies` grid, `New company` button, `PAN`, `GSTIN`, `Financial year starts` form fields.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > കമ്പനീസ് പേജിൽ നിങ്ങളുടെ ഗ്രൂപ്പിലെ എല്ലാ സ്ഥാപനങ്ങളും നിയന്ത്രിക്കാം. പുതിയ കമ്പനി ചേർക്കുമ്പോൾ PAN, GSTIN, സാമ്പത്തിക വർഷത്തിന്റെ തുടക്കം എന്നിവ കൃത്യമായി സാധൂകരിക്കപ്പെടും.
- **English Subtitle Translation:**
  - `01`: Manage every legal entity in your group from the Companies page.
  - `02`: When adding a company, PAN, GSTIN, and financial year settings
  - `03`: are automatically validated.
- **Transition Instructions:** Navigate via sidebar to `Group cash position` (`/cash-position`).

---

## Chapter 3 — Group Cash, Inter-Company & Consolidation

### scene-05 — Group Cash Position & Inter-Company Transactions
- **Feature Being Demonstrated:** Consolidated Cash Position (`F6.05`) & Inter-Company Transactions (`F7.01`)
- **Starting Route:** `/cash-position`
- **Playwright Actions:**
  1. Highlight combined group cash/bank liquidity across `MIP` and `KCW`.
  2. Navigate to `Inter-company` (`/inter-company`), highlight existing `IC-00001` transaction, and click `New inter-company transaction` to preview the dual-company posting preview dialog, then close without saving.
- **UI Elements to Highlight:** `Consolidated cash position` totals, `Inter-company transactions` table, `New inter-company transaction` dialog.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > ഗ്രൂപ്പ് ക്യാഷ് പൊസിഷനിൽ എല്ലാ കമ്പനികളിലെയും ബാങ്ക്, ക്യാഷ് ബാലൻസുകൾ ഒരുമിച്ച് കാണാം. ഇന്റർ-കമ്പനി വിഭാഗത്തിൽ കമ്പനികൾ തമ്മിലുള്ള പങ്കിട്ട ചെലവുകളും വായ്പകളും ഓട്ടോമാറ്റിക് അക്കൗണ്ടിംഗ് എൻട്രികളോടെ രേഖപ്പെടുത്താനും അംഗീകരിക്കാനും കഴിയും.
- **English Subtitle Translation:**
  - `01`: Group Cash Position shows combined bank and cash balances across companies.
  - `02`: Under Inter-Company, shared expenses and loans between entities
  - `03`: can be recorded and approved with automatic linked entries.
- **Transition Instructions:** Navigate via sidebar to `Group account mapping` (`/group/account-mapping`).

### scene-06 — Group Account Mapping, Consolidated Reports & Cash Flow
- **Feature Being Demonstrated:** Group Account Mapping (`F7.02`), Consolidated Reporting (`F7.03`), Consolidated Cash Flow (`F7.05`)
- **Starting Route:** `/group/account-mapping`
- **Playwright Actions:**
  1. Highlight `Add group line`, mapping grid, and unmapped-ledger readiness alert.
  2. Click `Consolidated reports` (`/group/consolidation`) to show elimination readiness check and consolidation structure.
  3. Navigate to `Consolidated cash flow` (`/group/cash-flow`) and highlight Operating, Investing, and Financing cash flows across the group.
- **UI Elements to Highlight:** `Group account mapping` table, `Consolidated financial reports` alert/structure, `Consolidated cash flow statement`.
- **Target On-Screen Duration:** 24s
- **Malayalam Voiceover:**
  > കൺസോളിഡേഷൻ നടത്തുന്നതിന് മുമ്പ് ഓരോ കമ്പനിയിലെയും ലെഡ്ജറുകൾ ഗ്രൂപ്പ് അക്കൗണ്ട് മാപ്പിംഗിൽ ബന്ധിപ്പിക്കാം. മാപ്പ് ചെയ്യാത്ത ലെഡ്ജറുകൾ സിസ്റ്റം സ്വയം കണ്ടെത്തി അറിയിക്കും. തുടർന്ന് ഇന്റർ-കമ്പനി എലിമിനേഷനോടെയുള്ള കൺസോളിഡേറ്റഡ് റിപ്പോർട്ടുകളും ക്യാഷ് ഫ്ലോയും പരിശോധിക്കാം.
- **English Subtitle Translation:**
  - `01`: Before consolidating, map each company's ledgers in Group Account Mapping.
  - `02`: The system automatically flags any unmapped ledgers first.
  - `03`: You can then review consolidated statements and cash flow with eliminations.
- **Transition Instructions:** Click `Home` and open `Malabar Infra Projects Private Limited` (`MIP`).

---

## Chapter 4 — Company Oversight & Year-End Hard Close

### scene-07 — Company Switcher & Operational Oversight
- **Feature Being Demonstrated:** Company Switcher (`F0.13`), Ledgers, Vouchers, Bills, Invoices & Projects
- **Starting Route:** `/c/:mipId/ledgers`
- **Playwright Actions:**
  1. Highlight `Current company` switcher dropdown in the AppBar (showing `Malabar Infra Projects Private Limited` and `Kaveri Civil Works Private Limited`).
  2. Briefly walk through `Vouchers`, `Supplier bills`, `Client invoices`, and `Projects` in `MIP` to show full operational visibility.
- **UI Elements to Highlight:** `Current company` selector, `Vouchers`, `Supplier bills`, `Client invoices`, `Projects` grids.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > മുകളിലുള്ള കമ്പനി സ്വിച്ചർ വഴി നിങ്ങൾക്ക് എപ്പോൾ വേണമെങ്കിലും കമ്പനികൾ മാറാൻ സാധിക്കും. ഓരോ കമ്പനിയുടെയും ലെഡ്ജറുകൾ, വൗച്ചറുകൾ, ബില്ലുകൾ, ഇൻവോയ്‌സുകൾ, നിർമ്മാണ പ്രോജക്റ്റുകൾ എന്നിവയെല്ലാം പൂർണ്ണമായി നിയന്ത്രിക്കാം.
- **English Subtitle Translation:**
  - `01`: Switch between companies anytime using the Company Switcher at the top.
  - `02`: Inside any company, you have full oversight of ledgers, vouchers,
  - `03`: supplier bills, client invoices, and construction projects.
- **Transition Instructions:** Navigate via sidebar to `Approvals` (`/c/:mipId/approvals`).

### scene-08 — Approvals & Monthly Period Soft Close
- **Feature Being Demonstrated:** Approval Workflow (`F2.05`) & Monthly Soft Close (`F1.08`)
- **Starting Route:** `/c/:mipId/approvals`
- **Playwright Actions:**
  1. Show pending approval item (`CSC/2026/1042`) in `Approvals` inbox.
  2. Navigate to `Period close` (`/c/:mipId/period-close`), scroll smoothly over the close checklist (bank recs, pending approvals, unsynced devices, inter-company match, tax review) and highlight `Close month` button without closing.
- **UI Elements to Highlight:** `Approvals` inbox grid, `Period close` checklist items, `Close month` button.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > അപ്രൂവൽസ് ഇൻബോക്സിൽ തീർപ്പാക്കാനുള്ള ബില്ലുകളും ക്ലെയിമുകളും ഓണർക്ക് നേരിട്ട് പരിശോധിക്കാം. പീരിയഡ് ക്ലോസ് പേജിൽ ബാങ്ക് റീകൺസിലിയേഷൻ, പെൻഡിംഗ് അപ്രൂവലുകൾ തുടങ്ങിയ ചെക്ക്‌ലിസ്റ്റുകൾ പൂർത്തിയായ ശേഷം മാസം ക്ലോസ് ചെയ്യാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: In the Approvals inbox, the Owner can review pending bills and claims.
  - `02`: On Period Close, review the close checklist for reconciliations
  - `03`: and pending items before soft-closing the monthly period.
- **Transition Instructions:** Navigate via sidebar to `Trial balance` (`/c/:mipId/trial-balance`).

### scene-09 — Financial Statements, Exports & Owner Year-End Hard Close
- **Feature Being Demonstrated:** Trial Balance (`F1.09`), P&L (`F1.11`), Balance Sheet (`F1.12`), Exports (`F7.06`), Year-End Hard Close (`F1.13`)
- **Starting Route:** `/c/:mipId/trial-balance`
- **Playwright Actions:**
  1. Highlight `Trial balance` totals and `Export Excel`, `Export CSV`, `Export PDF` buttons.
  2. Quickly show `Profit and loss` and `Balance sheet`.
  3. Navigate to `Financial years` (`/c/:mipId/financial-years`) and highlight the Owner-exclusive `Close year` button (do not click `Close year` to keep staging open).
- **UI Elements to Highlight:** `Export Excel`/`CSV`/`PDF` buttons, `Profit and loss`, `Balance sheet`, `Close year` button on `Financial years`.
- **Target On-Screen Duration:** 23s
- **Malayalam Voiceover:**
  > ട്രയൽ ബാലൻസ്, പ്രോഫിറ്റ് ആൻഡ് ലോസ്, ബാലൻസ് ഷീറ്റ് തുടങ്ങിയ എല്ലാ റിപ്പോർട്ടുകളും Excel, CSV, PDF രൂപത്തിൽ എക്സ്പോർട്ട് ചെയ്യാം. കൂടാതെ ഫിനാൻഷ്യൽ ഇയേഴ്സ് പേജിൽ ഗ്രൂപ്പ് ഓണർക്ക് മാത്രമായി നൽകിയിട്ടുള്ള ഇയർ-എൻഡ് ഹാർഡ് ക്ലോസ് സൗകര്യവും ലഭ്യമാണ്.
- **English Subtitle Translation:**
  - `01`: Export Trial Balance, Profit & Loss, and Balance Sheet reports
  - `02`: in Excel, CSV, and PDF formats anytime.
  - `03`: On Financial Years, the Group Owner also controls the exclusive year-end hard close.
- **Transition Instructions:** Navigate via Group sidebar to `Users` (`/users`).

---

## Chapter 5 — Enterprise Governance & Support

### scene-10 — User & Role Management
- **Feature Being Demonstrated:** Users, Roles & Approval Limits (`F0.08`, `F0.09`)
- **Starting Route:** `/users`
- **Playwright Actions:**
  1. Show the list of seeded users and their assigned company roles.
  2. Click `Invite user` to preview email, display name, company, role, and approval limit fields, then cancel cleanly.
- **UI Elements to Highlight:** `Users` grid, `Invite user` dialog (`Role`, `Approval limit`).
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > യൂസേഴ്സ് വിഭാഗത്തിൽ ഓരോ ജീവനക്കാരനും ആവശ്യമായ റോൾ, കമ്പനി ആക്സസ്, അപ്രൂവൽ പരിധി എന്നിവ നിർണ്ണയിക്കാം. ആവശ്യമുള്ളപ്പോൾ അക്കൗണ്ടുകൾ നിർജ്ജീവമാക്കാനും പാസ്‌വേഡ് റീസെറ്റ് ചെയ്യാനും കഴിയും.
- **English Subtitle Translation:**
  - `01`: Under Users, assign each team member their role, company access,
  - `02`: and monetary approval limits, or deactivate accounts when needed.
- **Transition Instructions:** Navigate via sidebar to `Devices` (`/devices`).

### scene-11 — Device Registration & Offline Time Limits
- **Feature Being Demonstrated:** Device Registration (`F0.11`) & Offline Limits (`F3.07`)
- **Starting Route:** `/devices`
- **Playwright Actions:**
  1. Show registered Windows desktop workstations (`Revoke`, `De-register` controls).
  2. Scroll to the Owner-only Offline Time Limits form (`3 days` reminder, `7 days` posting block, `14 days` read-only) and highlight `Save offline limits` without modifying values.
- **UI Elements to Highlight:** Registered devices table, `Revoke`/`De-register` actions, `Save offline limits` section.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > ഡെസ്ക്ടോപ്പ് ആപ്പ് ഉപയോഗിക്കുന്ന കമ്പ്യൂട്ടറുകൾ ഡിവൈസസ് പേജിലൂടെ അപ്രൂവ് ചെയ്യാനും വേണമെങ്കിൽ റിമോട്ട് വൈപ്പ് ചെയ്യാനും കഴിയും. ഓഫ്‌ലൈൻ പ്രവർത്തനത്തിനുള്ള 3, 7, 14 ദിവസ പരിധികളും ഇവിടെ ഓണർക്ക് ക്രമീകരിക്കാം.
- **English Subtitle Translation:**
  - `01`: Approve desktop workstations, revoke access, or trigger remote wipe
  - `02`: from the Devices page. The Owner can also configure
  - `03`: the 3-day, 7-day, and 14-day offline time limits here.
- **Transition Instructions:** Navigate via sidebar to `Backups & recovery` (`/backups`).

### scene-12 — Backups & Recovery Verification
- **Feature Being Demonstrated:** Encrypted Backups & Verification (`F8.01`)
- **Starting Route:** `/backups`
- **Playwright Actions:**
  1. Highlight backup health status, PITR recovery window, and `Verify storage & archiver` / `Refresh status` buttons.
- **UI Elements to Highlight:** `Backups & recovery` cards, `Verify storage & archiver` button.
- **Target On-Screen Duration:** 15s
- **Malayalam Voiceover:**
  > ബാക്കപ്പ് ആൻഡ് റിക്കവറി പേജിൽ ഡാറ്റാബേസ് ബാക്കപ്പുകളുടെ സ്ഥിതിയും പോയിന്റ്-ഇൻ-ടൈം റിക്കവറി വിൻഡോയും പരിശോധിക്കാം. സ്റ്റോറേജും ആർക്കൈവറും ശരിയായി പ്രവർത്തിക്കുന്നുണ്ടോ എന്ന് ഇവിടെ നിന്ന് ഉറപ്പുവരുത്താം.
- **English Subtitle Translation:**
  - `01`: Check database backup health and your point-in-time recovery window
  - `02`: on Backups & Recovery, and verify storage and archiver status directly.
- **Transition Instructions:** Navigate via sidebar to `Security settings` (`/security`).

### scene-13 — Security Settings, MFA & Remote Access Configuration
- **Feature Being Demonstrated:** TOTP MFA (`F0.05`) & Remote Access Status (`F8.03`)
- **Starting Route:** `/security`
- **Playwright Actions:**
  1. Highlight `Set up two-step verification` card.
  2. Scroll down to the Owner-only Remote Access Configuration card showing LAN host, Tailscale host, and Cloudflare Auditor Tunnel settings.
- **UI Elements to Highlight:** `Set up two-step verification` button, `Remote access` configuration panel.
- **Target On-Screen Duration:** 17s
- **Malayalam Voiceover:**
  > സെക്യൂരിറ്റി സെറ്റിംഗ്സിൽ ടൂ-സ്റ്റെപ്പ് വെരിഫിക്കേഷൻ അഥവാ TOTP MFA സജ്ജമാക്കാം. കൂടാതെ ഓഫീസ് LAN, Tailscale, എക്സ്റ്റേണൽ ഓഡിറ്റർക്കുള്ള റീഡ്-ഒൺലി ടണൽ വിവരങ്ങളും ഓണർക്ക് ഇവിടെ കാണാം.
- **English Subtitle Translation:**
  - `01`: Configure two-step verification (TOTP MFA) in Security Settings.
  - `02`: The Owner can also inspect office LAN, Tailscale,
  - `03`: and read-only external auditor tunnel endpoints here.
- **Transition Instructions:** Open `Global search` (`Ctrl+K`), then visit `/notifications`, `/help`, and `/home`.

### scene-14 — Search, Notifications, Help Centre & Sign Out
- **Feature Being Demonstrated:** Global Search (`F7.09`), Alerts (`F7.08`), Help Centre (`F8.05`), Sign Out (`F0.03`)
- **Starting Route:** `/security`
- **Playwright Actions:**
  1. Click `Search (Ctrl+K)` in the AppBar, type `Malabar` or `CSC`, view instant results, and close dialog (`Escape`).
  2. Visit `Notifications` (`/notifications`) briefly, then `Help centre` (`/help`) showing all role tabs.
  3. Return to `Home` (`/home`) and click `Sign out`.
- **UI Elements to Highlight:** `Global search` dialog, `Notifications & alerts`, `Help centre` role tabs, `Sign out` button.
- **Target On-Screen Duration:** 21s
- **Malayalam Voiceover:**
  > Ctrl+K അമർത്തി ഗ്ലോബൽ സെർച്ചിലൂടെ ഏത് ബില്ലും ഇൻവോയ്‌സും വേഗത്തിൽ കണ്ടെത്താം. നോട്ടിഫിക്കേഷൻ സെന്ററിൽ അലർട്ടുകളും, ഹെൽപ്പ് സെന്ററിൽ എല്ലാ റോളുകൾക്കുമുള്ള ഗൈഡുകളും ലഭ്യമാണ്. ആവശ്യമായ പരിശോധനകൾക്ക് ശേഷം സുരക്ഷിതമായി സൈൻ ഔട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Press Ctrl+K anytime for Global Search across bills and records.
  - `02`: Check alerts in Notifications, browse role guides in the Help Centre,
  - `03`: and sign out securely from Home when finished.
- **Transition Instructions:** Fade (0.5s) to Outro Card.

### scene-15 — Outro Card
- **Feature Being Demonstrated:** Closing Card
- **Starting Route:** `Outro Card`
- **Playwright Actions:** Display clean closing card (`Thank you for using LedgerWorks`).
- **UI Elements to Highlight:** `Thank you for using LedgerWorks`
- **Target On-Screen Duration:** 5s
- **Malayalam Voiceover:**
  > LedgerWorks ഉപയോഗിച്ചതിന് നന്ദി!
- **English Subtitle Translation:**
  - `01`: Thank you for using LedgerWorks.
- **Transition Instructions:** Fade out to black (0.5s).
