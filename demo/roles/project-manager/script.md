# Storyboard — Project Manager (`project_manager`)

- **Role Name:** Project Manager (`project_manager`)
- **Role Slug:** `project-manager`
- **Video Title:** `LedgerWorks – Project Manager`
- **Target Duration:** ~3 minutes 20 seconds (200s across 11 scenes in 4 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` — assigned ONLY to `NH-66 Kochi Bypass Flyover` (`MIP-NH66`); `Infopark Phase III Commercial Block` (`MIP-INFO`) is strictly hidden by project scoping.

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/projects`, `/c/:companyId/projects/:assignedProjectId`, `/c/:companyId/project-reports`, `/c/:companyId/bills`, `/c/:companyId/invoices`, `/c/:companyId/expenses`, `/c/:companyId/claims`, `/c/:companyId/billable-costs`, `/c/:companyId/ledgers`, `/c/:companyId/parties`.

*(Strictly exclude unassigned project URLs, `/c/:id/import`, `/c/:id/approvals`, `/c/:id/*/new`, `/parties/:id/documents`, `/users*`, `/devices`, `/companies*`, `/backups`, `/owner-dashboard`, `/group/*`.)*

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Login & Assigned-Project Isolation (`scene-02`)
- [x] Assigned Project Workspace, Sites & Budgets (`/c/:id/projects`, `/projects/:projectId`) (`scene-03`)
- [x] Materials Catalog, Site Receipts (GRN) & Site Stock Issues (`scene-04`)
- [x] Labour Attendance Logs & Contractor Work Tracking (`scene-05`)
- [x] Equipment & Hire Cost Tracking, Variations & Milestones Drafting (`scene-06`)
- [x] Project Cost Tracking, Budget vs Actual & Profitability (`scene-07`)
- [x] 5-Tab Project Reports Pack & Variance Views (`/c/:id/project-reports`) (`scene-08`)
- [x] Scoped View-Only Financial Visibility (`/bills`, `/expenses`, `/billable-costs`) (`scene-09`)
- [x] Scoped Search, Alerts, Help Centre (`Project Manager` guides), MFA Security & Sign Out (`scene-10`)
- [x] Outro Card (`scene-11`)

---

## Chapter 1 — Welcome & Assigned-Project Isolation

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Display `LedgerWorks – Project Manager` title card.
- **UI Elements to Highlight:** `LedgerWorks – Project Manager`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! നിർമ്മാണ സൈറ്റുകളും പ്രോജക്റ്റ് ചെലവുകളും നിയന്ത്രിക്കുന്ന LedgerWorks പ്രോജക്റ്റ് മാനേജർ പോർട്ടലിലേക്ക് സ്വാഗതം.
- **English Subtitle Translation:**
  - `01`: Welcome to the LedgerWorks Project Manager portal
  - `02`: for managing construction sites and project costs.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Login & Assigned Project Scope
- **Feature Being Demonstrated:** Login (`F0.03`) & Project-Scoped Access (`F0.09`)
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Sign in with `DEMO_PROJECT_MANAGER_EMAIL` / `DEMO_PROJECT_MANAGER_PASSWORD` from `.env`.
  2. Open `Malabar Infra Projects Private Limited` from `/home`, then click `Projects` in the sidebar (`/c/:mipId/projects`).
  3. Highlight that ONLY the assigned project (`NH-66 Kochi Bypass Flyover`) is displayed (and `New project` is hidden).
- **UI Elements to Highlight:** `Your companies` card, `Projects` grid showing `MIP-NH66 · NH-66 Kochi Bypass Flyover`.
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റ് മാനേജരായി സൈൻ ഇൻ ചെയ്യുമ്പോൾ നിങ്ങൾക്ക് അസൈൻ ചെയ്തിട്ടുള്ള പ്രോജക്റ്റുകൾ മാത്രമേ കാണാൻ സാധിക്കൂ. ഇവിടെ മലബാർ ഇൻഫ്രാ പ്രോജക്റ്റ്സിലെ NH-66 കൊച്ചി ബൈപാസ് ഫ്ലൈഓവർ പ്രോജക്റ്റ് മാത്രമാണ് ലഭ്യമായിട്ടുള്ളത്.
- **English Subtitle Translation:**
  - `01`: When signing in as a Project Manager,
  - `02`: only projects assigned to you are visible.
  - `03`: Here, you see only the NH-66 Kochi Bypass Flyover project.
- **Transition Instructions:** Click `NH-66 Kochi Bypass Flyover` row to open `/c/:mipId/projects/:proj1Id`.

---

## Chapter 2 — Site Operations & Cost Control

### scene-03 — Project Overview, Sites & Category Budgets
- **Feature Being Demonstrated:** Project & Site Records (`F5.01`)
- **Starting Route:** `/c/:mipId/projects/:proj1Id`
- **Playwright Actions:**
  1. Highlight project header (`MIP-NH66`), contract value (`₹50,00,000.00`), dates, and category budgets (`Materials`, `Labour`, `Subcontractors`, `Equipment`, `Travel`, `Other`).
  2. Scroll to the `Sites` section (`Add site` / edit controls available for PM).
- **UI Elements to Highlight:** Project summary cards, category budget breakdown, `Sites` panel.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റ് പേജിൽ കരാർ തുക, കാലാവധി, വിവിധ വിഭാഗങ്ങളിലെ ബജറ്റുകൾ, സൈറ്റുകൾ എന്നിവ വിശദമായി കാണാം. പ്രോജക്റ്റ് മാനേജർക്ക് സൈറ്റുകളും ബജറ്റുകളും അപ്‌ഡേറ്റ് ചെയ്യാനും സൈറ്റ് പ്രവർത്തനങ്ങൾ നിയന്ത്രിക്കാനും കഴിയും.
- **English Subtitle Translation:**
  - `01`: Inside the project view, inspect contract value, dates,
  - `02`: category-wise budgets, and active sites.
  - `03`: You can update site details and manage project operations directly.
- **Transition Instructions:** Smooth scroll to Materials section on the project page.

### scene-04 — Materials Catalog, Site Receipts (GRN) & Site Issues
- **Feature Being Demonstrated:** Material Tracking (`F5.06`)
- **Starting Route:** `/c/:mipId/projects/:proj1Id`
- **Playwright Actions:**
  1. Scroll smoothly to `Materials` section.
  2. Show material stock summary and preview opening a material receipt/issue form dialog, then cancel cleanly without saving.
- **UI Elements to Highlight:** `Materials` section, GRN / site issue controls, stock balance columns.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > മെറ്റീരിയൽസ് വിഭാഗത്തിൽ സൈറ്റിൽ എത്തുന്ന സാധനങ്ങളുടെ GRN രേഖപ്പെടുത്താനും, പ്രോജക്റ്റ് ഉപയോഗത്തിനായി ഇഷ്യൂ ചെയ്യാനും, സൈറ്റിലെ നിലവിലെ സ്റ്റോക്കും ചെലവും തത്സമയം അറിയാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: In the Materials section, record goods received notes at the site,
  - `02`: log material issues to works, and track live site stock and cost.
- **Transition Instructions:** Smooth scroll to Labour section on the project page.

### scene-05 — Labour Attendance & Contractor Work Logs
- **Feature Being Demonstrated:** Labour Attendance (`F5.03`) & Labour Bills Prep (`F5.04`)
- **Starting Route:** `/c/:mipId/projects/:proj1Id`
- **Playwright Actions:**
  1. Scroll smoothly to `Labour` / `Attendance` section.
  2. Highlight daily attendance/hours logging by contractor and site (noting desktop offline recording support as well).
- **UI Elements to Highlight:** `Labour` / `Attendance` section and contractor work summary.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ലേബർ വിഭാഗത്തിൽ കോൺട്രാക്ടർ, സൈറ്റ്, പ്രവൃത്തി എന്നിവ അനുസരിച്ച് ദിവസേനയുള്ള ഹാജറും മണിക്കൂറുകളും രേഖപ്പെടുത്താം. ഇത് വിൻഡോസ് ഡെസ്ക്ടോപ്പ് ആപ്പിൽ ഓഫ്‌ലൈനായും ചെയ്യാൻ സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Record daily labour attendance and hours by contractor, site, and activity.
  - `02`: Attendance can also be logged offline in the Windows desktop app.
- **Transition Instructions:** Smooth scroll to Equipment, Variations & Milestones sections.

### scene-06 — Equipment Hire, Variations & Milestones Drafting
- **Feature Being Demonstrated:** Equipment Hire (`F5.07`), Milestones (`F5.13`), Variations (`F5.15`)
- **Starting Route:** `/c/:mipId/projects/:proj1Id`
- **Playwright Actions:**
  1. Scroll smoothly over `Equipment & hire`, `Variations`, and `Milestones` sections.
  2. Highlight how PM logs equipment hire durations and prepares variation requests / milestone progress (noting approval is handled by Approver/Owner and invoicing by Accountant/Admin).
- **UI Elements to Highlight:** `Equipment`, `Variations`, and `Milestones` panels on Project detail.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > എക്യുപ്‌മെന്റ് ഹയർ ചെലവുകൾ, വേരിയേഷൻ റിക്വസ്റ്റുകൾ, പ്രോജക്റ്റ് മൈൽസ്റ്റോണുകൾ എന്നിവ പ്രോജക്റ്റ് മാനേജർക്ക് ഇവിടെ രേഖപ്പെടുത്താം. അപ്രൂവലിന് ശേഷം അക്കൗണ്ടന്റിന് ഇവ ക്ലയന്റ് ഇൻവോയ്‌സിലേക്ക് മാറ്റാൻ സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Log equipment hire durations, draft variation requests,
  - `02`: and track contract milestones right inside your project workspace.
  - `03`: Once approved, Accounting can bill them to the client.
- **Transition Instructions:** Smooth scroll to Costs & Profitability cards on the project page.

---

## Chapter 3 — Project Costs, Variance & Reports

### scene-07 — Project Cost Breakdown & Profitability
- **Feature Being Demonstrated:** Project Cost Tracking (`F5.02`), Budget vs Actual (`F5.08`), Profitability (`F5.09`)
- **Starting Route:** `/c/:mipId/projects/:proj1Id`
- **Playwright Actions:**
  1. Highlight `Project costs` breakdown (tagged bills, vouchers, office expenses, claims) and `Profitability` summary (contract value, billed revenue, direct costs, margin).
- **UI Elements to Highlight:** `Costs` section, `Profitability` cards on `/c/:mipId/projects/:proj1Id`.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റുമായി ബന്ധിപ്പിച്ച എല്ലാ ബില്ലുകളും, വൗച്ചറുകളും, ചെലവുകളും ഓരോ കാറ്റഗറിയിലായി ഇവിടെ ശേഖരിക്കപ്പെടുന്നു. ബജറ്റും യഥാർത്ഥ ചെലവും തമ്മിലുള്ള വ്യത്യാസവും പ്രോജക്റ്റ് ലാഭക്ഷമതയും തത്സമയം കാണാം.
- **English Subtitle Translation:**
  - `01`: All bills, vouchers, and expenses tagged to your project
  - `02`: roll up automatically by category, showing budget variance and margin.
- **Transition Instructions:** Navigate via sidebar to `Project reports` (`/c/:mipId/project-reports`).

### scene-08 — 5-Tab Project Reports Pack & Variance Views
- **Feature Being Demonstrated:** Project Reports & Variance Analysis (`F5.16`)
- **Starting Route:** `/c/:mipId/project-reports`
- **Playwright Actions:**
  1. Filter by `NH-66 Kochi Bypass Flyover` (only assigned project appears).
  2. Click across all 5 tabs: `Budget variance`, `Client billing`, `Contractor costs`, `Profitability`, and `Project & site costs`.
  3. Highlight the `Net margin` summary card and `Project cost entries` table.
- **UI Elements to Highlight:** 5 report tabs, project filter dropdown, `Net margin` summary card, `Project cost entries` grid.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റ് റിപ്പോർട്ട്‌സ് വിഭാഗത്തിൽ കോസ്റ്റ്, ബജറ്റ് വേരിയൻസ്, ബില്ലിംഗ്, കോൺട്രാക്ടർ ചെലവുകൾ, പ്രോഫിറ്റബിലിറ്റി എന്നിങ്ങനെ അഞ്ച് ടാബുകളിലായി റിപ്പോർട്ടുകൾ ലഭ്യമാണ്. നിങ്ങൾക്ക് അസൈൻ ചെയ്ത പ്രോജക്റ്റിന്റെ സൈറ്റ് ചെലവുകളും ലാഭവിഹിതവും ഫിൽട്ടറുകൾ ഉപയോഗിച്ച് വിശദമായി പരിശോധിക്കാം.
- **English Subtitle Translation:**
  - `01`: Project Reports offers five focused views: Costs, Budget Variance,
  - `02`: Billing, Contractors, and Profitability for your assigned projects.
  - `03`: Filter by site or period to review costs and net margin in detail.
- **Transition Instructions:** Navigate via sidebar to `Supplier bills` (`/c/:mipId/bills`).

---

## Chapter 4 — Scoped Visibility & Support

### scene-09 — Scoped View-Only Financial Context
- **Feature Being Demonstrated:** Scoped Accounting Visibility (`accounting:view`, `isProjectScoped`)
- **Starting Route:** `/c/:mipId/bills`
- **Playwright Actions:**
  1. Show `Supplier bills` (only bills tagged to `MIP-NH66` appear; no `New bill` button).
  2. Visit `Office expenses` (`/c/:mipId/expenses`) and `Billable costs` (`/c/:mipId/billable-costs`), confirming clean read-only visibility without invoice/edit buttons.
- **UI Elements to Highlight:** Scoped rows in `Supplier bills`, `Office expenses`, `Billable costs` (read-only).
- **Target On-Screen Duration:** 19s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റുമായി ബന്ധപ്പെട്ട സപ്ലയർ ബില്ലുകൾ, ഓഫീസ് ചെലവുകൾ, ബില്ലബിൾ കോസ്റ്റുകൾ എന്നിവ പ്രോജക്റ്റ് മാനേജർക്ക് റീഡ്-ഒൺലിയായി പരിശോധിക്കാം. എന്നാൽ അക്കൗണ്ടിംഗ് എൻട്രികളിൽ മാറ്റം വരുത്താനോ പാർട്ടി ഡോക്യുമെന്റുകൾ കാണാനോ അനുമതിയില്ല.
- **English Subtitle Translation:**
  - `01`: You can inspect supplier bills, expenses, and billable costs
  - `02`: linked to your assigned projects in read-only mode,
  - `03`: while accounting edits and party documents remain restricted.
- **Transition Instructions:** Press `Ctrl+K` for Global Search, then visit `/notifications`, `/help`, `/security`, and `/home`.

### scene-10 — Scoped Search, Alerts, Help Centre, Security & Sign Out
- **Feature Being Demonstrated:** Scoped Search (`F7.09`), Alerts (`F7.08`), Help (`F8.05`), MFA (`F0.05`), Sign Out (`F0.03`)
- **Starting Route:** `/c/:mipId/billable-costs`
- **Playwright Actions:**
  1. Open `Global search` (`Ctrl+K`), search `NH-66`, verify only assigned project data shows, close dialog (`Escape`).
  2. Visit `Notifications` (`/c/:mipId/notifications`), `Help centre` (`/help` showing Project Manager guides), and `Security settings` (`/security`).
  3. Return to `Home` (`/home`) and click `Sign out`.
- **UI Elements to Highlight:** `Global search`, `Help centre` (`Project Manager` tab), `Security settings`, `Sign out`.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > ഗ്ലോബൽ സെർച്ചിലും നോട്ടിഫിക്കേഷനിലും നിങ്ങളുടെ പ്രോജക്റ്റിലെ വിവരങ്ങൾ മാത്രമേ ലഭിക്കൂ. ഹെൽപ്പ് സെന്ററിൽ പ്രോജക്റ്റ് മാനേജർക്കുള്ള ഗൈഡുകളും സെക്യൂരിറ്റി സെറ്റിംഗ്സിൽ MFA-യും ക്രമീകരിക്കാം. ഇനി സുരക്ഷിതമായി സൈൻ ഔട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Global Search and Notifications stay scoped to your assigned projects.
  - `02`: Browse Project Manager guides in the Help Centre,
  - `03`: configure MFA in Security Settings, and sign out from Home.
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
