# LedgerWorks Multi-Role Demo Video Automation

Automated multi-role product demo pipeline using **Playwright** (Chromium headed, `1920×1080`, `deviceScaleFactor: 1`), **ElevenLabs** (`eleven_v4`, Malayalam narration `ml`), and **FFmpeg** (H.264/AAC, EBU R128 loudness normalization, English `.srt`, and burned-in English subtitles).

> **Environment:** Staging only (`DEMO_ENVIRONMENT=staging`, `DEMO_APP_URL=https://localhost:8443`). Never run against production.
> **Role Matrix:** See [Role Access Matrix](role-access-matrix.md) for the full 7-role RBAC permission mapping and observed discrepancies (D1–D9).

---

## Role Summary & Verification Status

| Role | Slug | Scenes | Video Duration | Verification Status | Output / Deliverables |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **Group Owner (`isOwner = true`)** | `owner` | 15 | 211.333s (3.52m) | Verified (PASSED) | `demo/roles/owner/output/owner-demo.mp4`, `.srt`, `-subtitled.mp4` |
| **Company Administrator (`company_admin`)** | `company-admin` | 14 | 175.367s (2.92m) | Verified (PASSED) | `demo/roles/company-admin/output/company-admin-demo.mp4`, `.srt`, `-subtitled.mp4` |
| **Accountant (`accountant`)** | `accountant` | 15 | 209.4s (3.49m) | Verified (PASSED) | `demo/roles/accountant/output/accountant-demo.mp4`, `.srt`, `-subtitled.mp4` |
| **Project Manager (`project_manager`)** | `project-manager` | 11 | 143.667s (2.39m) | Verified (PASSED) | `demo/roles/project-manager/output/project-manager-demo.mp4`, `.srt`, `-subtitled.mp4` |
| **Approver (`approver`)** | `approver` | 11 | 115.6s (1.93m) | Verified (PASSED) | `demo/roles/approver/output/approver-demo.mp4`, `.srt`, `-subtitled.mp4` |
| **Cashier (`cashier`)** | `cashier` | 11 | 123.367s (2.06m) | Verified (PASSED) | `demo/roles/cashier/output/cashier-demo.mp4`, `.srt`, `-subtitled.mp4` |
| **Read-only Auditor (`auditor`)** | `auditor` | 11 | 128.833s (2.15m) | Verified (PASSED) | `demo/roles/auditor/output/auditor-demo.mp4`, `.srt`, `-subtitled.mp4` |

---

## Repeatable Commands

```bash
# 1. Ensure local Docker staging & fake demo seed data are ready
pnpm deploy:up
node demo/scripts/seed-staging.mjs

# 2. Run full approved workflow for a single role (audio + record + assemble + verify)
npm run demo:record -- --role=approver

# 3. Run full approved workflow across all 7 roles (reuses cached audio unless --force-audio is passed)
npm run demo:record
```

> **Approval Gate:** `demo/scripts/run-demo.mjs` checks `demo/approvals.json` (`phase1Approved` and `phase2Approved`) and refuses to run unapproved roles or non-staging environments.
> **Audio Cache:** `demo/scripts/generate-audio.mjs` hashes each scene’s approved Malayalam narration text and reuses existing `.mp3` clips unless `--force-audio` or text/voice changes occur.

---

## Scene Breakdown & Feature Coverage Per Role

### Group Owner (`isOwner = true`) (`owner`)

- **Feature Inventory:** [demo/roles/owner/features.md](roles/owner/features.md)
- **Storyboard Script:** [demo/roles/owner/script.md](roles/owner/script.md)
- **Recording Spec:** [demo/roles/owner/record.spec.ts](roles/owner/record.spec.ts)
- **Outputs:** `demo/roles/owner/output/owner-demo.mp4`, `owner-demo.srt`, `owner-demo-subtitled.mp4` (1920x1080, h264/aac, 42 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Secure Login & Group Home Overview — Secure Sign-In (`F0.03`) & Group Home (`/home`)
  - `scene-03`: Owner Dashboard & Company Drill-Down — Multi-Company Owner Dashboard (`F7.04`)
  - `scene-04`: Companies Management — Company Profiles CRUD (`F0.06`)
  - `scene-05`: Group Cash Position & Inter-Company Transactions — Consolidated Cash Position (`F6.05`) & Inter-Company Transactions (`F7.01`)
  - `scene-06`: Group Account Mapping, Consolidated Reports & Cash Flow — Group Account Mapping (`F7.02`), Consolidated Reporting (`F7.03`), Consolidated Cash Flow (`F7.05`)
  - `scene-07`: Company Switcher & Operational Oversight — Company Switcher (`F0.13`), Ledgers, Vouchers, Bills, Invoices & Projects
  - `scene-08`: Approvals & Monthly Period Soft Close — Approval Workflow (`F2.05`) & Monthly Soft Close (`F1.08`)
  - `scene-09`: Financial Statements, Exports & Owner Year-End Hard Close — Trial Balance (`F1.09`), P&L (`F1.11`), Balance Sheet (`F1.12`), Exports (`F7.06`), Year-End Hard Close (`F1.13`)
  - `scene-10`: User & Role Management — Users, Roles & Approval Limits (`F0.08`, `F0.09`)
  - `scene-11`: Device Registration & Offline Time Limits — Device Registration (`F0.11`) & Offline Limits (`F3.07`)
  - `scene-12`: Backups & Recovery Verification — Encrypted Backups & Verification (`F8.01`)
  - `scene-13`: Security Settings, MFA & Remote Access Configuration — TOTP MFA (`F0.05`) & Remote Access Status (`F8.03`)
  - `scene-14`: Search, Notifications, Help Centre & Sign Out — Global Search (`F7.09`), Alerts (`F7.08`), Help Centre (`F8.05`), Sign Out (`F0.03`)
  - `scene-15`: Outro Card — Closing Card

### Company Administrator (`company_admin`) (`company-admin`)

- **Feature Inventory:** [demo/roles/company-admin/features.md](roles/company-admin/features.md)
- **Storyboard Script:** [demo/roles/company-admin/script.md](roles/company-admin/script.md)
- **Recording Spec:** [demo/roles/company-admin/record.spec.ts](roles/company-admin/record.spec.ts)
- **Outputs:** `demo/roles/company-admin/output/company-admin-demo.mp4`, `company-admin-demo.srt`, `company-admin-demo-subtitled.mp4` (1920x1080, h264/aac, 35 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Login & Company Isolation Overview — Login (`F0.03`) & Company Isolation (`F0.07`)
  - `scene-03`: Company-Scoped User Management — Invite Users & Assign Company Roles (`F0.08`, `F0.09`)
  - `scene-04`: Workstation Device Management — Device Approval, Revocation & De-Registration (`F0.11`)
  - `scene-05`: Chart of Accounts & Cost Dimensions — Chart of Accounts (`F1.01`) & Cost Allocation Dimensions (`F1.07`)
  - `scene-06`: Voucher Numbering & Approval Workflows — Voucher Numbering (`F1.03`) & Approval Workflow Routing (`F2.05`, `F2.06`)
  - `scene-07`: Document Templates, Tax Codes, TDS & CA Tax Sign-Off — Document Templates (`F7.07`), Tax Codes (`F6.06`), TDS (`F6.08`) & CA Sign-Off (`F6.10`)
  - `scene-08`: Operational Oversight & Approvals — Approval Inbox (`F2.05`), Vouchers (`F1.04`), Supplier Bills (`F2.07`)
  - `scene-09`: Monthly Period Soft Close & Financial Years — Monthly Soft Close (`F1.08`) & Financial Years (`F1.02`)
  - `scene-10`: Projects Setup & Team Assignment — Project Records (`F5.01`) & Project-Scoped Team Assignment (`F0.09`)
  - `scene-11`: Bulk Import & Legacy Data Migration — Bulk Import (`F7.10`) & Data Migration (`F8.02`)
  - `scene-12`: Company Financial, Project & Tax Reports — Financial, Project & Tax Reporting (`F1.09`–`F1.12`, `F5.16`, `F6.09`, `F7.06`)
  - `scene-13`: Notifications, Help Centre, MFA Security & Sign Out — Alerts (`F7.08`), Help Centre (`F8.05`), TOTP MFA (`F0.05`), Sign Out (`F0.03`)
  - `scene-14`: Outro Card — Closing Card

### Accountant (`accountant`) (`accountant`)

- **Feature Inventory:** [demo/roles/accountant/features.md](roles/accountant/features.md)
- **Storyboard Script:** [demo/roles/accountant/script.md](roles/accountant/script.md)
- **Recording Spec:** [demo/roles/accountant/record.spec.ts](roles/accountant/record.spec.ts)
- **Outputs:** `demo/roles/accountant/output/accountant-demo.mp4`, `accountant-demo.srt`, `accountant-demo-subtitled.mp4` (1920x1080, h264/aac, 42 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Login & Multi-Company Switcher — Sign-In (`F0.03`) & Company Switcher (`F0.13`)
  - `scene-03`: Chart of Accounts, Ledgers & Opening Balances — Chart of Accounts (`F1.01`) & Opening Balances (`F1.06`)
  - `scene-04`: Double-Entry Vouchers & Live Balance Check — Double-Entry Vouchers (`F1.04`, `F1.05`)
  - `scene-05`: Parties Master, Documents & Separate AP/AR Ledger — Party Master (`F2.01`), Documents (`F2.02`), Separate AP/AR Party Ledger (`F2.04`)
  - `scene-06`: Supplier Bills, Payables, Recurring Bills & Payments — Supplier Bills (`F2.07`, `F2.08`), TDS (`F2.11`), Recurring Bills (`F2.13`), Payments (`F2.09`, `F2.10`)
  - `scene-07`: Client Invoices, Billable Costs, Receipts & Party Netting — Client Invoices (`F2.14`), Billable Costs (`F4.11`, `F5.10`), Receipts (`F2.15`), Netting (`F2.18`)
  - `scene-08`: Office Expenses, TA/DA Claims, Advances & Reimbursements — Office Expenses (`F4.01`–`F4.02`), TA/DA Claims (`F4.03`–`F4.06`), Advances (`F4.07`), Reimbursements (`F4.09`)
  - `scene-09`: Petty Cash Fund Management — Petty Cash Funds, Floats & Reconciliation (`F4.10`)
  - `scene-10`: Cash & Bank Accounts, Transfers, Cheques & Reconciliation — Bank Accounts (`F6.01`), Transfers (`F6.02`), Cheques (`F6.03`), Reconciliation (`F6.04`)
  - `scene-11`: Tax Codes, TDS Summaries & Tax Reports — GST Tax Codes (`F6.06`, `F6.07`), TDS (`F6.08`), Tax Reports (`F6.09`)
  - `scene-12`: Financial Statements, Ageing & Project/Expense Reports — Financial Statements (`F1.09`–`F1.12`), Cash Flow (`F7.05`), Ageing (`F2.17`), Expense/Project Reports (`F4.13`, `F5.16`)
  - `scene-13`: Inter-Company Drafting, Bulk Import, Migration & Templates — Inter-Company (`F7.01`), Bulk Import (`F7.10`), Data Migration (`F8.02`), Document Templates (`F7.07`)
  - `scene-14`: Search, Help Centre, Security & Sign Out — Global Search (`F7.09`), Help Centre (`F8.05`), MFA (`F0.05`), Sign Out (`F0.03`)
  - `scene-15`: Outro Card — Closing Card

### Project Manager (`project_manager`) (`project-manager`)

- **Feature Inventory:** [demo/roles/project-manager/features.md](roles/project-manager/features.md)
- **Storyboard Script:** [demo/roles/project-manager/script.md](roles/project-manager/script.md)
- **Recording Spec:** [demo/roles/project-manager/record.spec.ts](roles/project-manager/record.spec.ts)
- **Outputs:** `demo/roles/project-manager/output/project-manager-demo.mp4`, `project-manager-demo.srt`, `project-manager-demo-subtitled.mp4` (1920x1080, h264/aac, 29 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Login & Assigned Project Scope — Login (`F0.03`) & Project-Scoped Access (`F0.09`)
  - `scene-03`: Project Overview, Sites & Category Budgets — Project & Site Records (`F5.01`)
  - `scene-04`: Materials Catalog, Site Receipts (GRN) & Site Issues — Material Tracking (`F5.06`)
  - `scene-05`: Labour Attendance & Contractor Work Logs — Labour Attendance (`F5.03`) & Labour Bills Prep (`F5.04`)
  - `scene-06`: Equipment Hire, Variations & Milestones Drafting — Equipment Hire (`F5.07`), Milestones (`F5.13`), Variations (`F5.15`)
  - `scene-07`: Project Cost Breakdown & Profitability — Project Cost Tracking (`F5.02`), Budget vs Actual (`F5.08`), Profitability (`F5.09`)
  - `scene-08`: 5-Tab Project Reports Pack & Variance Views — Project Reports & Variance Analysis (`F5.16`)
  - `scene-09`: Scoped View-Only Financial Context — Scoped Accounting Visibility (`accounting:view`, `isProjectScoped`)
  - `scene-10`: Scoped Search, Alerts, Help Centre, Security & Sign Out — Scoped Search (`F7.09`), Alerts (`F7.08`), Help (`F8.05`), MFA (`F0.05`), Sign Out (`F0.03`)
  - `scene-11`: Outro Card — Closing Card

### Approver (`approver`) (`approver`)

- **Feature Inventory:** [demo/roles/approver/features.md](roles/approver/features.md)
- **Storyboard Script:** [demo/roles/approver/script.md](roles/approver/script.md)
- **Recording Spec:** [demo/roles/approver/record.spec.ts](roles/approver/record.spec.ts)
- **Outputs:** `demo/roles/approver/output/approver-demo.mp4`, `approver-demo.srt`, `approver-demo-subtitled.mp4` (1920x1080, h264/aac, 23 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Login & Company Entry — Sign-In (`F0.03`) & Role Entry
  - `scene-03`: Approval Inbox Overview — Approval Inbox (`F2.05`)
  - `scene-04`: Inspecting Bill Details, Audit Trail & Decision Dialogs — Approve / Return / Reject Workflow (`F2.05`)
  - `scene-05`: Approval Workflows & Expense Policy Rules Review — Approval Limits & Routing (`F2.06`) & Expense Policies (`F4.12`)
  - `scene-06`: Project Milestone, Variation & Contractor Approvals — Project Approvals (`projects:approve`, `F5.03`, `F5.07`, `F5.13`, `F5.15`)
  - `scene-07`: Parties & Supporting Documents Inspection — Party Records & Document Downloads (`documents:view`)
  - `scene-08`: Financial, Ageing & Tax Reports with Exports — Financial, Ageing & Tax Reports + Exports (`accounting:export`, `F7.06`)
  - `scene-09`: Notification Centre & Role Help Guides — Alerts (`F7.08`) & Help Centre (`F8.05`)
  - `scene-10`: Global Search, Security MFA & Sign Out — Global Search (`F7.09`), TOTP MFA (`F0.05`), Sign Out (`F0.03`)
  - `scene-11`: Outro Card — Closing Card

### Cashier (`cashier`) (`cashier`)

- **Feature Inventory:** [demo/roles/cashier/features.md](roles/cashier/features.md)
- **Storyboard Script:** [demo/roles/cashier/script.md](roles/cashier/script.md)
- **Recording Spec:** [demo/roles/cashier/record.spec.ts](roles/cashier/record.spec.ts)
- **Outputs:** `demo/roles/cashier/output/cashier-demo.mp4`, `cashier-demo.srt`, `cashier-demo-subtitled.mp4` (1920x1080, h264/aac, 25 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Login & Company Entry — Sign-In (`F0.03`) & Role Home (`/home`)
  - `scene-03`: Petty Cash Funds Overview — Petty Cash Imprest Summary (`F4.10`)
  - `scene-04`: Fund Workspace & Imprest Float / Replenishment — Petty Cash Float & Replenishment (`F4.10`)
  - `scene-05`: Petty Cash Voucher & Receipt Attachment Preview — Petty Cash Vouchers (`F4.10`) & Receipt Attachments (`F4.05`)
  - `scene-06`: Cash-Count Denomination Reconciliation Preview — Cash-Count Reconciliation (`F4.10`)
  - `scene-07`: Creating Draft Expenses & Claims (`accounting:create`) — Draft Creation (`accounting:create`)
  - `scene-08`: Cash Position, Bank Accounts, Cheque Register & Payout Registers (View-Only) — View-Only Cash, Bank, Cheques, Payments & Receipts (`accounting:view`)
  - `scene-09`: Global Search, Notifications & Cashier Help Guides — Global Search (`F7.09`), Alerts (`F7.08`), Help Centre (`F8.05`)
  - `scene-10`: MFA Security & Sign Out — TOTP MFA (`F0.05`) & Sign Out (`F0.03`)
  - `scene-11`: Outro Card — Closing Card

### Read-only Auditor (`auditor`) (`auditor`)

- **Feature Inventory:** [demo/roles/auditor/features.md](roles/auditor/features.md)
- **Storyboard Script:** [demo/roles/auditor/script.md](roles/auditor/script.md)
- **Recording Spec:** [demo/roles/auditor/record.spec.ts](roles/auditor/record.spec.ts)
- **Outputs:** `demo/roles/auditor/output/auditor-demo.mp4`, `auditor-demo.srt`, `auditor-demo-subtitled.mp4` (1920x1080, h264/aac, 26 review frames)
- **Scenes:**
  - `scene-01`: Intro Title Card — Branded Role Introduction
  - `scene-02`: Login & Read-Only Role Entry — Sign-In (`F0.03`) & Read-Only Guard (`F0.09`)
  - `scene-03`: Chart of Accounts & Ledger Statement Drill-Down — Chart Inspection (`F1.01`) & Ledger History (`F0.10`)
  - `scene-04`: Vouchers, Bills, Invoices & Append-Only Audit Trails — Audit History (`F0.10`) & Transaction Review (`F1.04`, `F2.08`, `F2.14`)
  - `scene-05`: Parties, Separate AP/AR Ledger & Document Downloads — Party Ledger (`F2.04`) & Party Documents (`F2.02`)
  - `scene-06`: Financial Statements & Excel / CSV / PDF Exports — Trial Balance (`F1.09`), GL (`F1.10`), P&L (`F1.11`), Balance Sheet (`F1.12`), Exports (`F7.06`)
  - `scene-07`: Cash Flow, Ageing, Expense & Project Reports — Cash Flow (`F7.05`), Ageing (`F2.17`), Expense Reports (`F4.13`), Project Reports (`F5.16`)
  - `scene-08`: Tax Reports, TDS Summaries & Read-Only Migration Reconciliation — Tax Reports (`F6.09`), TDS (`F6.08`), Migration Reconciliation (`F8.02`)
  - `scene-09`: Sample PDF Templates, Global Search & Auditor Help Guide — Document Templates (`F7.07`), Global Search (`F7.09`), Help Centre (`F8.05`)
  - `scene-10`: MFA Security, External Auditor Tunnel Overview & Sign Out — TOTP MFA (`F0.05`), Remote Access Auditor Tunnel (`F8.03`), Sign Out (`F0.03`)
  - `scene-11`: Outro Card — Closing Card

---

## Build Status & Voice Configuration

- **Status (7/7 Complete):** All 7 role demo videos are generated, assembled, and verified (`PASSED`) using ElevenLabs (`eleven_v4`, `language_code: "ml"`, consistent voice `JBFqnCBsd6RMkjVDRZzb`).
- **Optional Voice Upgrade:** To re-synthesize all 7 roles in a native Malayalam voice (such as `JIvJh3EXj64IfmuvX7gI` Pranav or `896Jb7AxcYyesi7deFZe` Amara) on a paid ElevenLabs tier, update `ELEVENLABS_VOICE_ID` in `.env` and run `npm run demo:record -- --force-audio`.
