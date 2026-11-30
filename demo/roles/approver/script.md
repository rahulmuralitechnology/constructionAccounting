# Storyboard — Approver (`approver`)

- **Role Name:** Approver (`approver`)
- **Role Slug:** `approver`
- **Video Title:** `LedgerWorks – Approver`
- **Target Duration:** ~3 minutes 05 seconds (185s across 11 scenes in 4 chapters)
- **Resolution & Browser:** `1920×1080`, `deviceScaleFactor: 1`, Chromium headed mode
- **Narration Language:** Malayalam (`eleven_multilingual_v2`)
- **Subtitle Language:** English (max 2 lines per cue)
- **Staging Data Scope:** `MIP` (Malabar Infra Projects Private Limited — `approvalLimitPaise: ₹5,00,000.00`, pending supplier bill `CSC/2026/1042`)

---

## Strict Route Allowlist (Phase 4 Enforcement)
`/`, `/home`, `/search`, `/notifications`, `/c/:companyId/notifications`, `/help`, `/about`, `/security`, `/c/:companyId/ledgers`, `/c/:companyId/approvals`, `/c/:companyId/bills`, `/c/:companyId/bills/:billId`, `/c/:companyId/invoices`, `/c/:companyId/expenses`, `/c/:companyId/claims`, `/c/:companyId/netting`, `/c/:companyId/approval-workflows`, `/c/:companyId/expense-policies`, `/c/:companyId/projects`, `/c/:companyId/projects/:projectId`, `/c/:companyId/parties`, `/c/:companyId/parties/:partyId`, `/c/:companyId/trial-balance`, `/c/:companyId/profit-and-loss`, `/c/:companyId/balance-sheet`, `/c/:companyId/ageing`, `/c/:companyId/tax-reports`.

*(Strictly exclude `/c/:id/*/new`, `/c/:id/import`, `/users*`, `/devices`, `/companies*`, `/backups`, `/owner-dashboard`, `/group/*`.)*

---

## Feature Coverage Checklist
- [x] Intro Title Card (`scene-01`)
- [x] Login & Company Home (`/home`) (`scene-02`)
- [x] Approval Inbox (`/c/:id/approvals`) (`scene-03`)
- [x] Pending Bill Inspection, GST/Policy Review & Approve/Return/Reject Dialog Preview (`/c/:id/bills/:billId`) (`scene-04`)
- [x] Approval Workflows & Monetary Limits Review (`/c/:id/approval-workflows`, `/expense-policies`) (`scene-05`)
- [x] Project Milestone, Variation, Labour & Equipment Approvals (`/c/:id/projects`, `/projects/:projectId`) (`scene-06`)
- [x] Parties & Party Document Inspection (`/c/:id/parties`, `/parties/:partyId`) (`scene-07`)
- [x] Financial, Ageing & Tax Reports with Exports (`/c/:id/trial-balance`, `/profit-and-loss`, `/ageing`, `/tax-reports`) (`scene-08`)
- [x] Alerts, Mute Preferences (`/c/:id/notifications`) & Help Centre (`Approver` guide) (`scene-09`)
- [x] MFA Security Settings (`/security`), Global Search (`Ctrl+K`) & Sign Out (`scene-10`)
- [x] Outro Card (`scene-11`)

---

## Chapter 1 — Welcome & Approval Inbox

### scene-01 — Intro Title Card
- **Feature Being Demonstrated:** Branded Role Introduction
- **Starting Route:** `Title Card`
- **Playwright Actions:** Display `LedgerWorks – Approver` title card.
- **UI Elements to Highlight:** `LedgerWorks – Approver`
- **Target On-Screen Duration:** 7s
- **Malayalam Voiceover:**
  > നമസ്കാരം! ബില്ലുകളും ക്ലെയിമുകളും കൃത്യമായി പരിശോധിച്ച് അംഗീകാരം നൽകുന്ന LedgerWorks അപ്രൂവർ പോർട്ടലിലേക്ക് സ്വാഗതം.
- **English Subtitle Translation:**
  - `01`: Welcome to the LedgerWorks Approver portal
  - `02`: for reviewing and approving bills, invoices, and claims.
- **Transition Instructions:** Cross-dissolve (0.5s) to `/`.

### scene-02 — Login & Company Entry
- **Feature Being Demonstrated:** Sign-In (`F0.03`) & Role Entry
- **Starting Route:** `/`
- **Playwright Actions:**
  1. Sign in using `DEMO_APPROVER_EMAIL` / `DEMO_APPROVER_PASSWORD` from `.env`.
  2. On `/home`, highlight `MIP · Approver` under `Your companies` and open `Malabar Infra Projects Private Limited`.
- **UI Elements to Highlight:** `Sign in`, `Your companies` (`MIP · Approver`), `Ledgers` view-only screen (`Your role: Approver`).
- **Target On-Screen Duration:** 15s
- **Malayalam Voiceover:**
  > അപ്രൂവർ അക്കൗണ്ടിൽ സൈൻ ഇൻ ചെയ്ത് കമ്പനി തുറക്കാം. ഇവിടെ നിങ്ങളുടെ അക്കൗണ്ടിംഗ് വിവരങ്ങൾ റീഡ്-ഒൺലിയായി കാണാനും അപ്രൂവലുകൾ കൈകാര്യം ചെയ്യാനും സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Sign in to your Approver account and open your company.
  - `02`: You can view accounting records and manage pending approvals here.
- **Transition Instructions:** Click `Approvals` in the left sidebar (`/c/:mipId/approvals`).

### scene-03 — Approval Inbox Overview
- **Feature Being Demonstrated:** Approval Inbox (`F2.05`)
- **Starting Route:** `/c/:mipId/approvals`
- **Playwright Actions:**
  1. Highlight `Approvals` heading, `Approver` role chip, and the pending supplier bill row `CSC/2026/1042` (`Cochin Steel & Cement Traders`, `Step 1 of 1 · Approval`).
- **UI Elements to Highlight:** `Approvals` inbox grid, pending row `CSC/2026/1042`, step label.
- **Target On-Screen Duration:** 15s
- **Malayalam Voiceover:**
  > അപ്രൂവൽസ് ഇൻബോക്സിൽ നിങ്ങളുടെ തീരുമാനത്തിനായി കാത്തിരിക്കുന്ന എല്ലാ ബില്ലുകളും, ഇൻവോയ്‌സുകളും, ചെലവുകളും, TA/DA ക്ലെയിമുകളും, നെറ്റിംഗ് അപേക്ഷകളും ഒരുമിച്ച് കാണാം.
- **English Subtitle Translation:**
  - `01`: In the Approvals inbox, view every submitted bill, invoice,
  - `02`: expense, TA/DA claim, and netting request awaiting your decision.
- **Transition Instructions:** Click the pending bill row `CSC/2026/1042` (`/c/:mipId/bills/:billId`).

---

## Chapter 2 — Document Inspection, Policies & Project Approvals

### scene-04 — Inspecting Bill Details, Audit Trail & Decision Dialogs
- **Feature Being Demonstrated:** Approve / Return / Reject Workflow (`F2.05`)
- **Starting Route:** `/c/:mipId/bills/:pendingBillId`
- **Playwright Actions:**
  1. Highlight supplier details, line items, GST calculation, and `Approval` region (`Awaiting approval`, `Submitted by Raghavan Nair`).
  2. Click `Return` (or `Approve`) button to open the decision modal with the mandatory `Comment` field preview; pause cleanly, then click `Cancel` so the pending bill stays intact in staging!
- **UI Elements to Highlight:** `Bill CSC/2026/1042` totals, `Approval` panel (`Approve`, `Return`, `Reject`), decision comment dialog.
- **Target On-Screen Duration:** 22s
- **Malayalam Voiceover:**
  > ഏതൊരു ബില്ലും തുറന്ന് അതിന്റെ ലൈനുകൾ, GST, അറ്റാച്ചുമെന്റുകൾ, പോളിസി ഫ്ലാഗുകൾ എന്നിവ പരിശോധിക്കാം. തുടർന്ന് കമന്റോടെ അപ്രൂവ് ചെയ്യാനോ, തിരുത്തലിനായി തിരിച്ചയക്കാനോ, നിരസിക്കാനോ കഴിയും.
- **English Subtitle Translation:**
  - `01`: Open any document to verify line items, GST, attachments, and policy flags.
  - `02`: You can then Approve, Return for correction with a comment,
  - `03`: or Reject the submission with an audited reason.
- **Transition Instructions:** Navigate via sidebar to `Approval workflows` (`/c/:mipId/approval-workflows`).

### scene-05 — Approval Workflows & Expense Policy Rules Review
- **Feature Being Demonstrated:** Approval Limits & Routing (`F2.06`) & Expense Policies (`F4.12`)
- **Starting Route:** `/c/:mipId/approval-workflows`
- **Playwright Actions:**
  1. Show configured routing steps per document type (view-only for Approver).
  2. Navigate to `Expense policies` (`/c/:mipId/expense-policies`) to show spending caps and mandatory receipt rules (read-only).
- **UI Elements to Highlight:** `Approval workflows` steps, `Expense policies` rules table.
- **Target On-Screen Duration:** 17s
- **Malayalam Voiceover:**
  > അപ്രൂവൽ വർക്ക്‌ഫ്ലോകളിലും എക്സ്പെൻസ് പോളിസികളിലും കമ്പനിയുടെ ചെലവ് പരിധികളും നിർബന്ധിത രസീത് നിയമങ്ങളും അപ്രൂവർക്ക് പരിശോധിക്കാവുന്നതാണ്.
- **English Subtitle Translation:**
  - `01`: Review your company's multi-step approval routing rules
  - `02`: and expense policy limits for mandatory receipts and spending caps.
- **Transition Instructions:** Navigate via sidebar to `Projects` (`/c/:mipId/projects`).

### scene-06 — Project Milestone, Variation & Contractor Approvals
- **Feature Being Demonstrated:** Project Approvals (`projects:approve`, `F5.03`, `F5.07`, `F5.13`, `F5.15`)
- **Starting Route:** `/c/:mipId/projects`
- **Playwright Actions:**
  1. Open `NH-66 Kochi Bypass Flyover` (`/c/:mipId/projects/:proj1Id`).
  2. Smoothly scroll to `Variations`, `Milestones`, `Labour`, and `Equipment` sections where submitted project approvals appear (without edit/create buttons).
- **UI Elements to Highlight:** `NH-66 Kochi Bypass Flyover` `Variations`, `Milestones`, `Labour`, and `Equipment` panels.
- **Target On-Screen Duration:** 18s
- **Malayalam Voiceover:**
  > പ്രോജക്റ്റ് വിഭാഗത്തിൽ കരാർ വേരിയേഷനുകൾ, മൈൽസ്റ്റോണുകൾ, ലേബർ ഹാജർ, എക്യുപ്‌മെന്റ് ഹയർ എന്നിവ പരിശോധിച്ച് അപ്രൂവ് ചെയ്യാൻ അപ്രൂവർക്ക് സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Inside Projects, an Approver can review and approve
  - `02`: contract variations, milestones, labour logs, and equipment hires.
- **Transition Instructions:** Navigate via sidebar to `Parties` (`/c/:mipId/parties`).

---

## Chapter 3 — Verification Context, Reports & Exports

### scene-07 — Parties & Supporting Documents Inspection
- **Feature Being Demonstrated:** Party Records & Document Downloads (`documents:view`)
- **Starting Route:** `/c/:mipId/parties`
- **Playwright Actions:**
  1. Click `Cochin Steel & Cement Traders` to open `/c/:mipId/parties/:partyId`.
  2. Scroll smoothly over separate AP/AR statement balances and the read-only `Documents` panel (`documents:view`).
- **UI Elements to Highlight:** `Parties` grid, Party AP/AR ledger summary, `Documents` download list.
- **Target On-Screen Duration:** 16s
- **Malayalam Voiceover:**
  > തീരുമാനം എടുക്കുന്നതിന് മുമ്പ് സപ്ലയർമാരുടെയും കരാറുകാരുടെയും പേയബിൾ-റിസീവബിൾ സ്റ്റേറ്റ്‌മെന്റുകളും അപ്‌ലോഡ് ചെയ്ത കരാർ രേഖകളും ഇവിടെ പരിശോധിക്കാം.
- **English Subtitle Translation:**
  - `01`: Before approving payouts, verify party statements
  - `02`: and inspect uploaded vendor contracts or tax certificates.
- **Transition Instructions:** Navigate via sidebar to `Trial balance` (`/c/:mipId/trial-balance`).

### scene-08 — Financial, Ageing & Tax Reports with Exports
- **Feature Being Demonstrated:** Financial, Ageing & Tax Reports + Exports (`accounting:export`, `F7.06`)
- **Starting Route:** `/c/:mipId/trial-balance`
- **Playwright Actions:**
  1. Highlight `Trial balance` figures and `Export Excel`, `Export CSV`, `Export PDF` buttons.
  2. Quickly view `Profit and loss` (`/c/:mipId/profit-and-loss`), `Ageing reports` (`/c/:mipId/ageing`), and `Tax reports` (`/c/:mipId/tax-reports`).
- **UI Elements to Highlight:** `Export Excel`/`CSV`/`PDF` buttons, `Ageing reports` tabs, `Tax reports` summary.
- **Target On-Screen Duration:** 20s
- **Malayalam Voiceover:**
  > ട്രയൽ ബാലൻസ്, പ്രോഫിറ്റ് ആൻഡ് ലോസ്, ബാലൻസ് ഷീറ്റ്, ഏജിംഗ് റിപ്പോർട്ടുകൾ, ടാക്സ് റിപ്പോർട്ടുകൾ എന്നിവ പരിശോധിക്കാനും Excel, CSV, PDF രൂപത്തിൽ എക്സ്പോർട്ട് ചെയ്യാനും അപ്രൂവർക്ക് സാധിക്കും.
- **English Subtitle Translation:**
  - `01`: Inspect Trial Balance, Profit & Loss, Balance Sheet, Ageing,
  - `02`: and Tax Reports, and export them to Excel, CSV, or PDF.
- **Transition Instructions:** Navigate to `Notifications` (`/c/:mipId/notifications`).

---

## Chapter 4 — Alerts, Help, MFA Security & Sign-Out

### scene-09 — Notification Centre & Role Help Guides
- **Feature Being Demonstrated:** Alerts (`F7.08`) & Help Centre (`F8.05`)
- **Starting Route:** `/c/:mipId/notifications`
- **Playwright Actions:**
  1. Highlight `Notification centre` alerts (including `Mute this type` / `Alert settings` tabs).
  2. Visit `Help centre` (`/help`) showing the `Approver` workflow & limits guide (`approver-workflow-limits`).
- **UI Elements to Highlight:** `Notifications & alerts` tabs (`Mute this type`), `Help centre` (`Approver` guide).
- **Target On-Screen Duration:** 17s
- **Malayalam Voiceover:**
  > പെൻഡിംഗ് അപ്രൂവലുകളും പോളിസി മുന്നറിയിപ്പുകളും നോട്ടിഫിക്കേഷൻ സെന്ററിൽ ലഭിക്കും. അപ്രൂവൽ നിയമങ്ങളെക്കുറിച്ച് സംശയമുണ്ടെങ്കിൽ ഹെൽപ്പ് സെന്ററിലെ അപ്രൂവർ ഗൈഡ് സഹായിക്കും.
- **English Subtitle Translation:**
  - `01`: Receive alerts for pending approvals and policy flags in Notifications.
  - `02`: Check the Approver guide in the Help Centre anytime for workflow rules.
- **Transition Instructions:** Visit `Security settings` (`/security`), trigger `Ctrl+K` briefly, then go to `/home` and sign out.

### scene-10 — Global Search, Security MFA & Sign Out
- **Feature Being Demonstrated:** Global Search (`F7.09`), TOTP MFA (`F0.05`), Sign Out (`F0.03`)
- **Starting Route:** `/security`
- **Playwright Actions:**
  1. Highlight `Set up two-step verification` on `/security`.
  2. Press `Ctrl+K`, type `CSC`, close dialog (`Escape`), navigate to `/home`, and click `Sign out`.
- **UI Elements to Highlight:** `Set up two-step verification`, `Global search` dialog, `Sign out` button.
- **Target On-Screen Duration:** 16s
- **Malayalam Voiceover:**
  > സെക്യൂരിറ്റി സെറ്റിംഗ്സിൽ ടൂ-സ്റ്റെപ്പ് MFA സജ്ജമാക്കാനും, Ctrl+K വഴി രേഖകൾ തിരയാനും സാധിക്കും. ഇനി ഹോം പേജിൽ നിന്ന് സുരക്ഷിതമായി സൈൻ ഔട്ട് ചെയ്യാം.
- **English Subtitle Translation:**
  - `01`: Enable two-step MFA in Security Settings, search records with Ctrl+K,
  - `02`: and sign out securely from Home when your review is done.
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
