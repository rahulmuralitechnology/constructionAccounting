# SAAMS Accountings (LedgerWorks) — Complete Codebase, Architecture & UI/UX Flow Analysis

> **Living Document Policy:** This document and its companion interactive explorer ([ui-ux-flow-explorer.html](./ui-ux-flow-explorer.html)) are the single visual source of truth for **SAAMS Accountings (LedgerWorks)**. Moving forward, **every** change affecting UI routes, menus, dialogs, CRUD operations, API endpoints, Desktop IPC/offline behavior, PostgreSQL tables/migrations, MCP tools, CLI commands, or deployment pipelines **must** update the affected diagrams/tables here and append a row to [Section 21 — Living Update Policy & Change Log](#21-living-update-policy--change-log).

> **Interactive Explorer:** Open [ui-ux-flow-explorer.html](./ui-ux-flow-explorer.html) alongside this document for a filterable, clickable visual map covering **13 interactive flow diagrams** (Frontend UI/UX, Desktop IPC/Offline, Server/MCP/CLI, PostgreSQL/Domain, and Blue-Green Deployment/DR/E2E) plus the live searchable **Full System & CRUD Matrix**.

---

## 1. Executive Application Overview

**SAAMS Accountings** (repository: LedgerWorks) is a multi-company Indian construction accounting, project costing, banking, consolidation, and offline-capable desktop platform.

### Technology & Design System
- **Frontend:** React 19, React Router (`createBrowserRouter` on Web, `createHashRouter` on Electron Desktop), MUI v7 (`@mui/material`, `@mui/icons-material`, `@mui/x-data-grid`, `@mui/x-date-pickers`).
- **Theme & Tokens:** Shared pastel + corporate-blue (`#275598`) and saffron-orange (`#F38420`) design system defined in [theme.ts](../packages/ui/src/theme.ts).
- **Regional Formatting:** `en-IN` locale with `AdapterDayjs` (`DD/MM/YYYY`), integer paise storage formatted to INR (`formatPaise`), right-aligned tabular numerals.
- **Desktop Shell:** Electron main process (`apps/desktop/src/main.ts`) owns IPC API calls, session cookies, encrypted SQLite (SQLCipher) offline storage, LAN/Tailscale discovery, device identity, and auto-updater.

### Active Roles & Access Modes
Verified in [users.ts](../packages/domain/src/users.ts) and [permissions.ts](../packages/domain/src/permissions.ts):

| Role / Mode | Scope | Key UI & Navigation Behavior |
| :--- | :--- | :--- |
| **Owner** (`isOwner: true`, `company.role === null`) | All companies + Group | Sees `Owner Dashboard`, `Companies`, `Group Cash Position`, `Group Account Mapping`, `Consolidated Reports`, `Consolidated Cash Flow`, `Backups & Recovery`, `Users`, `Devices`, and `Inter-company`. Can use 1-step **"Already paid?"** fast-post on new Purchase Bills and Client Invoices. |
| **Accountant** (`company.role === 'accountant'`) | Assigned companies | Full operational permissions (`view`, `create`, `edit`, `post`, `void`, `export`, `admin`) inside assigned companies. Single-company Accountants bypass `/home` directly to `/c/:companyId/overview`. Multi-company Accountants (2+ active companies) land on `/home` and also see `/inter-company`. |
| **External Auditor Tunnel** (`session.tunnelReadOnly`) | Session-wide read-only | Renders persistent AppBar chip (`Read-only tunnel`) and top Alert banner (`External auditor tunnel — read-only access`). Creating and editing records is disabled. |

> [!NOTE]
> **Hidden Tax Modules:** Tax pages (`TaxCodesPage`, `TdsPage`, `TaxReportsPage`) exist under `apps/web/src/pages/tax/` and `apps/web/src/pages/reports/`, but their routes, loaders, and sidebar entries are currently commented out/hidden in [main.tsx](../apps/web/src/main.tsx) and [navigation.ts](../apps/web/src/layout/navigation.ts).

---

## 2. Diagram 1 — Entry, Authentication, MFA & Desktop Connection / Wipe Flow

Covers both Web and Electron Desktop entry paths, admin remote-wipe recovery, LAN/Tailscale discovery, offline fallback sign-in, TOTP MFA challenge/forced enrolment, role-based landing resolution, and active session keep-alive.

```mermaid
flowchart TD
    StartWeb["Web Browser Entry"] --> Login["Login Page: /"]
    StartDesk["Electron Desktop Launch"] --> WipeCheck{"checkStartupWipe(): wipedByAdmin?"}

    WipeCheck -- "Yes (Remote Wiped)" --> RegDev["Device Registration: /register-device"]
    RegDev --> RegAuth{"mfaRequired?"}
    RegAuth -- "Yes" --> RegMfa["MFA Challenge"]
    RegMfa --> RegDone["Register New Device ID & Rotate Identity"]
    RegAuth -- "No" --> RegDone
    RegDone --> ResolveLanding

    WipeCheck -- "No" --> ServerProbe{"Server Probe: LAN then Tailscale"}
    ServerProbe -- "Connected" --> Login
    ServerProbe -- "Unreachable & offlineReady" --> LoginOffline["Login Page: / (Offline SQLCipher Mode)"]
    ServerProbe -- "Unreachable & NOT offlineReady" --> ServerPage["Server Connection: /server"]
    ServerPage -- "Save & Reconnect" --> ServerProbe
    LoginOffline --> AuthSubmit

    Login --> Forgot["Forgot Password: /forgot-password"]
    Forgot --> Reset["Reset Password: /reset-password"]
    Reset --> Login
    Invite["User Invite Link: /accept-invite"] --> Login
    Health["Public Health: /status"]

    Login --> AuthSubmit["Submit Email + Password"]
    AuthSubmit --> MfaCheck{"mfaRequired?"}
    MfaCheck -- "Yes" --> MfaChallenge["MFA Challenge (TOTP / Recovery Code)"]
    MfaChallenge -- "Expired Challenge" --> Login
    MfaChallenge -- "Verified" --> ResolveLanding
    MfaCheck -- "No" --> ResolveLanding

    ResolveLanding{"resolveLandingPath(session)"}
    ResolveLanding -- "mfaSetupRequired" --> ForcedSec["Security Settings: /security (Forced MFA Setup)"]
    ForcedSec -- "MFA Enrolled" --> ResolveLanding
    ResolveLanding -- "isOwner OR 2+ Companies" --> Home["Home Hub: /home (Company KPIs & ThisDeviceCard)"]
    ResolveLanding -- "1 Company Accountant" --> Overview["Company Overview: /c/:companyId/overview"]

    Home -- "Select Company Card" --> Overview
    Home -- "Owner Dashboard Button" --> OwnerDash["Owner Dashboard: /owner-dashboard"]

    KeepAlive["AppLayout Session Keep-Alive"] -. "401 Unauthorized" .-> ExpLogin["Redirect: /?reason=expired or signed-out-everywhere"]
```

---

## 3. Diagram 2 — Global App Shell, Navigation & Workspace Hierarchy

Illustrates the persistent `AppLayout` chrome, progressive-disclosure `Simple sidebar` toggle, 4 collapsible company sections, Group section, and automatic consolidated horizontal workspace tabs rendered by [CompanyHeader.tsx](../apps/web/src/pages/company/CompanyHeader.tsx).

```mermaid
flowchart LR
    subgraph AppBar["Persistent Top AppBar"]
        AB1["Mobile Drawer Toggle & BrandLogo"]
        AB2["Status Chips: Tunnel / LAN / Tailscale / Offline / Sync Issues / Pending"]
        AB3["+ New Quick Create (9 Actions + TaskChooserDialog)"]
        AB4["Search (Ctrl+K GlobalSearchDialog)"]
        AB5["NotificationBell & CompanySwitcher"]
    end

    subgraph Banners["Global Guardrail Banners"]
        BN1["External Auditor Read-Only Alert"]
        BN2["Offline Time-Limit Banner (Info / Warning / Error)"]
        BN3["PageHelpLine Fallback"]
    end

    subgraph Drawer["Left Drawer (268px, Menu Filter + Simple Sidebar Toggle)"]
        subgraph CoScope["Company Scope: /c/:companyId/..."]
            G1["Workspace (Open): Overview, Projects, Contacts"]
            G2["Daily Operations (Open): Purchases, Sales, Receivable & Payable, Expenses, Banking, Vouchers"]
            G3["Reports (Collapsed, Hidden in Simple Mode): Overdue, P&L, BS, Cash Flow, Project, Expense, TB, GL"]
            G4["Settings & Setup (Collapsed, Hidden in Simple Mode): Accounts, Categories, Tags, Numbering, FY & Lock, Import"]
        end
        subgraph GrpScope["Group Scope"]
            GG1["Always: Home, Search, Notifications, AI & MCP, Help, About, Security"]
            GG2["Conditional: Sync Issues, Inter-company (Owner or 2+ Cos)"]
            GG3["Owner Only: Owner Dashboard, Companies, Group Cash, Mapping, Consolidation, Cash Flow, Backups, Users, Devices"]
        end
    end

    subgraph Tabs["CompanyHeader Horizontal Workspace Tabs"]
        T1["Purchases (5): Bills, Payments, Unpaid, Recurring, Retention"]
        T2["Sales (4): Invoices, Receipts, Billable Costs, Netting"]
        T3["Expenses (5): Office, Claims, Advances, Reimbursements, Petty Cash"]
        T4["Banking (3): Accounts, Cash Position, Cheques"]
        T5["Reports (8): Overdue, P&L, BS, CF, Project, Expense, TB, GL"]
        T6["Settings (12 across 2 groups + Jump Chip): Controls & Setup"]
    end

    AppBar --> Banners
    Banners --> Drawer
    G2 --> T1
    G2 --> T2
    G2 --> T3
    G2 --> T4
    G3 --> T5
    G4 --> T6
```

---

## 4. Diagram 3 — Construction Project Workspace & Site-to-Client Billing Flow

Maps the full lifecycle inside [ProjectPage.tsx](../apps/web/src/pages/projects/ProjectPage.tsx) (4 tabs) from daily site capture to cost tracking, client billing, and reports.

```mermaid
flowchart TD
    ProjList["Projects List: /c/:companyId/projects"] -- "ProjectFormDialog" --> ProjList
    ProjList -- "Open Project" --> ProjHeader["Project Workspace Header (Client, Contract, Actual Cost, Margin)"]

    ProjHeader --> Tab1["Tab 1: Overview & Costs"]
    ProjHeader --> Tab2["Tab 2: Billing & Revenue"]
    ProjHeader --> Tab3["Tab 3: Site Operations"]
    ProjHeader --> Tab4["Tab 4: Sub-sites, Team & History"]

    subgraph T1Detail["Overview & Costs"]
        T1A["Project Details & Effective Contract Value"]
        T1B["Budget by Cost Category & Budget vs Actual"]
        T1C["Profitability Section"]
        T1D["Cost Register (Links back to Bill, Expense, Claim, Petty Cash, Voucher, Material, Equipment)"]
        T1E["Edit / Close / Reopen Project"]
    end
    Tab1 --> T1Detail

    subgraph T2Detail["Billing & Revenue"]
        T2A["Period Billing (ProjectPeriodBillDialog + Period Lock)"]
        T2B["Milestones Section"]
        T2C["Variations Section"]
        T2D["Agreed-Rate Schedules"]
        T2E["Non-Billable Costs & Activities Register"]
    end
    Tab2 --> T2Detail

    subgraph T3Detail["Site Operations"]
        T3A["Labour Attendance (Copy Yesterday & Inline Billing)"]
        T3B["Materials (GRN, Issues, Direct Purchase via Bank/Petty Cash)"]
        T3C["Equipment Hire (Readings & Supplier Bill Link)"]
    end
    Tab3 --> T3Detail

    subgraph T4Detail["Sub-sites, Team & History"]
        T4A["Sub-sites CRUD (Optional Multi-Block Mode)"]
        T4B["Assigned Team Members"]
        T4C["Append-only RecordHistory"]
    end
    Tab4 --> T4Detail

    T2A --> ClientInv["Linked Client Invoice: /invoices/:invoiceId"]
    T2B --> ClientInv
    T2C --> ClientInv
    T2D --> ClientInv

    T3B --> SupBill["Supplier Bill Link: /bills/:billId"]
    T3C --> SupBill
    T3A --> Billable["Billable Costs Queue: /billable-costs"]

    T1C --> ProjRep["Project Reports: /project-reports"]
    T1D --> ProjRep
```

---

## 5. Diagram 4 — Purchases & Payables Flow (Money Going Out)

Shows every entry path into supplier bills, Owner fast-post, retention withholding, debit notes, settlement payments, and monitoring views.

```mermaid
flowchart TD
    EP1["+ New -> Purchase Bill"] --> BillForm
    EP2["TaskChooser: Supplier gave us a bill"] --> BillForm
    EP3["Recurring Bills: /recurring-bills (Auto-generates Due Drafts)"] --> BillList
    EP4["Site Operations: Material / Equipment / Attendance"] --> BillForm
    EP5["Duplicate Last Bill"] --> BillForm

    BillList["Purchase Bills List: /bills"] --> BillForm["Bill Form: /bills/new or /bills/:billId/edit"]
    QuickParty["QuickAddContactDialog (Inline)"] -.-> BillForm
    BillForm -- "Owner Only: Already Paid?" --> FastPay["Confirm + Pay in 1 Step"]
    BillForm -- "Save Draft / Confirm" --> BillDetail["Bill Detail: /bills/:billId"]
    FastPay --> BillDetail

    subgraph BillSubs["Confirmed Bill Sub-Flows"]
        BS1["Attachments & DocumentPreviewDialog"]
        BS2["DebitNotesSection (Returns / Adjustments)"]
        BS3["RetentionPayableSection"]
        BS4["BillPaymentsSection"]
        BS5["CancelAndFixDialog (Reversal + Copy)"]
    end
    BillDetail --> BillSubs

    BS3 --> RetPay["Retention Payable: /retention-payable"]
    BS4 --> PayForm["Payment Form: /payments/new (AdjustPaymentAdvanceDialog + Optional Project & Billable)"]
    PayForm --> PayDetail["Payment Detail: /payments/:paymentId"]
    PayList["Payments Made: /payments"] --> PayForm

    BillDetail --> Payables["Unpaid Bills: /payables"]
    BillDetail --> RP["Receivable & Payable: /receivable-payable?tab=payable"]
    BillDetail --> Ageing["Overdue & Pending: /ageing"]
    BillDetail --> PartyLed["Party Ledger & Print: /parties/:partyId"]
```

---

## 6. Diagram 5 — Sales, Receivables & Netting Flow (Money Coming In)

Maps client invoicing from project billing or direct entry through sharing, retention releases, credit notes, incoming receipts, and mutual balance netting.

```mermaid
flowchart TD
    SE1["+ New -> Client Invoice"] --> InvForm
    SE2["Project Billing Tab (Period / Milestone / Variation / Agreed Rate)"] --> InvForm
    SE3["Billable Costs: /billable-costs (ExactCostBillingDialog)"] --> InvForm
    SE4["Duplicate Last Invoice"] --> InvForm

    InvList["Client Invoices List: /invoices"] --> InvForm["Invoice Form: /invoices/new or /invoices/:invoiceId/edit"]
    InvForm -- "Owner Only: Already Paid?" --> FastRcpt["Confirm + Receive in 1 Step"]
    InvForm -- "Save Draft / Confirm" --> InvDetail["Invoice Detail: /invoices/:invoiceId"]
    FastRcpt --> InvDetail

    subgraph InvSubs["Confirmed Invoice Sub-Flows"]
        IS1["PrintDocumentDialog & ShareClientBillDialog"]
        IS2["PeriodBillingStatementSection & Lock Status"]
        IS3["RetentionSection"]
        IS4["CreditNotesSection"]
        IS5["InvoiceReceiptsSection"]
        IS6["Attachments & CancelAndFixDialog"]
    end
    InvDetail --> InvSubs

    IS3 --> RetRel["Retention Release: /retention-releases/:releaseId"]
    IS5 --> RcptForm["Receipt Form: /receipts/new (AllocateReceiptDialog)"]
    RcptForm --> RcptDetail["Receipt Detail: /receipts/:receiptId"]
    RcptList["Money Received: /receipts"] --> RcptForm

    NetList["Adjust Mutual Balances: /netting"] --> NetForm["Netting Form: /netting/new"]
    NetForm --> NetDetail["Netting Detail: /netting/:nettingId (Offsets Bills & Invoices)"]
    InvDetail -. "Dual-Role Party" .-> NetForm

    InvDetail --> RP["Receivable & Payable: /receivable-payable?tab=receivable"]
    InvDetail --> Ageing["Overdue & Pending: /ageing"]
    InvDetail --> PartyLed["Party Ledger & Print: /parties/:partyId"]
```

---

## 7. Diagram 6 — Expenses, Travel Claims, Advances & Petty Cash Flow

Shows the 4 everyday spending workflows linked via [SpendingChooserStrip.tsx](../apps/web/src/components/SpendingChooserStrip.tsx) plus staff settlement and reporting outputs.

```mermaid
flowchart LR
    Strip["SpendingChooserStrip (1-Click Switch)"]

    subgraph Office["Office Expenses"]
        OE1["/expenses"] --> OE2["/expenses/new (QuickEntryGrid + Excel Paste + PolicyFlagsAlert)"]
        OE2 --> OE3["/expenses/:expenseId (+ Attachments)"]
    end

    subgraph Claims["Travel & Site Claims (TA/DA)"]
        CL1["/claims"] --> CL2["/claims/new (Uses /tada-grades & /expense-policies)"]
        CL2 --> CL3["/claims/:claimId (+ CameraCaptureDialog)"]
        CL3 --> RB1["/reimbursements/new"]
        RB1 --> RB2["/reimbursements/:reimbursementId"]
    end

    subgraph Advances["Employee Advances"]
        AD1["/employee-advances"] --> AD2["/employee-advances/new"]
        AD2 --> AD3["/employee-advances/:advanceId (Confirmed -> Settled/Returned)"]
    end

    subgraph Petty["Petty Cash Imprest"]
        PC1["/petty-cash"] --> PC2["/petty-cash/:fundId (Payouts, Denomination Count, Top-Up)"]
    end

    Strip --> OE1
    Strip --> CL1
    Strip --> AD1
    Strip --> PC1

    AD3 -. "Offset Against Claims" .-> CL3
    OE3 --> Out1["Expense Reports: /expense-reports"]
    CL3 --> Out1
    PC2 --> Out1
    AD3 --> Out2["Employee Party Profile: /parties/:partyId"]
    RB2 --> Out2
    OE3 --> Out3["Project Cost Register"]
    CL3 --> Out3
    PC2 --> Out3
```

---

## 8. Diagram 7 — Universal Document Lifecycle, Banking, Journals & Period Close

### 7A. Universal Document Lifecycle (`DocumentFlowStepper` + `CancelAndFixDialog`)

```mermaid
stateDiagram-v2
    [*] --> Draft: Create / Save Draft
    Draft --> Draft: Edit / Attach Files
    Draft --> [*]: Delete Draft
    Draft --> Confirmed: Confirm (Assigns Voucher Number)

    Confirmed --> PartiallySettled: Partial Payment / Receipt / Credit or Debit Note
    PartiallySettled --> PaidSettled: Full Settlement / Netting
    Confirmed --> PaidSettled: Full Settlement or Owner 1-Step Fast Post

    Confirmed --> PeriodLocked: Month-End Soft Close or Period Bill Lock
    PeriodLocked --> Confirmed: Admin Reopen with Audited Reason

    Confirmed --> Reversed: Cancel & Fix Entry (Reason + Reversal Date)
    Reversed --> DraftCopy: Optional Pre-filled Draft Copy
    DraftCopy --> Confirmed: Fix & Re-Confirm
    PaidSettled --> [*]
```

### 7B. Banking, Vouchers, Setup & Period Close Flow

```mermaid
flowchart TD
    subgraph Bank["Banking Workspace"]
        B1["Accounts: /banking (BankAccountDialog, TransferDialog)"] --> B2["Bank Account Detail: /banking/:accountId"]
        B2 --> B3["Reconciliation: /banking/:accountId/reconcile"]
        B1 --> B4["Cash Position: /cash-position"]
        B1 --> B5["Cheques: /banking/cheques (DuplicateChequeAlert)"]
    end

    subgraph Vouch["Money In / Out & Journals"]
        V1["Voucher List: /vouchers"] --> V2["Voucher Form: /vouchers/new (Guided OR Double-Entry Journal)"]
        V2 --> V3["Voucher Detail: /vouchers/:voucherId"]
    end

    subgraph Setup["Accounting Setup & Migration"]
        S1["Chart & Ledgers: /chart, /ledgers, /ledgers/:ledgerId"]
        S2["Opening Balances: /opening-balances"]
        S3["Bulk Import / Tally XML Migration: /import, /migration"]
        S4["Tags, Numbering & Templates: /dimensions, /voucher-numbering, /document-templates"]
        S5["Financial Years: /financial-years"]
    end

    subgraph Close["Month-End & Year-End Close"]
        C1["Period Close Checklist: /period-close"]
        C2{"Bank Recs, Unsynced Devices, IC Match Clean?"}
        C3["Monthly Soft Close (Blocks Back-Dating)"]
        C4["Year-End Hard Close (Owner Only)"]
    end

    S1 --> S2
    S3 --> S1
    S4 --> V2
    S5 --> C1
    B3 --> C1
    V3 --> C1
    C1 --> C2
    C2 -- "Yes" --> C3
    C3 --> C4
```

---

## 9. Diagram 8 — Multi-Company Group, Governance, AI MCP & Desktop Offline / Sync Flow

```mermaid
flowchart TD
    subgraph Group["Multi-Company Group & Owner Hub"]
        OD["Owner Dashboard: /owner-dashboard"]
        CO["Companies: /companies, /companies/new, /companies/:id"]
        GCP["Group Cash Position: /cash-position"]
        IC["Inter-company: /inter-company (InterCompanyDialog)"]
        MAP["Group Account Mapping: /group/account-mapping"]
        CON["Consolidated Reports: /group/consolidation"]
        GCF["Consolidated Cash Flow: /group/cash-flow"]
        OD --> CO
        OD --> GCP
        OD --> IC
        MAP --> CON
        MAP --> GCF
    end

    subgraph Admin["Governance & AI Integrations"]
        US["Users: /users & /users/:id -> Invite (/accept-invite)"]
        DV["Devices: /devices (Approve, Number Prefix, Remote Wipe)"]
        BK["Backups & Recovery: /backups (Tier Health, Verify, Git Restore)"]
        MCP["AI & MCP: /mcp (Read-only Token Create, Setup Dialog, Catalog, Revoke)"]
    end

    subgraph Offline["Desktop Offline Escalation & Sync"]
        OL1["Online Mode (LAN / Tailscale)"] --> OL2["Offline Mode (Encrypted SQLCipher)"]
        OL2 --> S0["0-3 Days: Normal Offline Posting"]
        S0 --> S1["3-7 Days: Reminder Banner (Info)"]
        S1 --> S2["7-14 Days: Posting Blocked (Warning)"]
        S2 --> S3["14+ Days: Read-Only Mode (Error)"]
        OL2 -- "Reconnect" --> SYNC["Background Sync (Entries + Queued Attachments)"]
        SYNC -- "Conflicts" --> SI["Sync Issues: /sync-issues (Re-date / Overwrite / Discard)"]
        UPD["About & Updates: /about (Check -> Download -> Install & Relaunch)"]
    end

    DV -- "Remote Wipe" --> Wiped["Triggers /register-device on Next Launch"]
    SI --> OL1
```

---

## 10. Complete Screen & Route Inventory

### Public, Auth & Desktop Pre-Session Routes
| Route | Screen / Component | Visibility / Notes |
| :--- | :--- | :--- |
| `/` | [LoginRoute.tsx](../apps/web/src/pages/LoginRoute.tsx) | Public; shows `MfaChallengePage` inline when MFA is enabled |
| `/register-device` | [DeviceRegistrationRoute.tsx](../apps/web/src/pages/devices/DeviceRegistrationRoute.tsx) | Desktop only; triggered after remote admin wipe |
| `/server` | [ServerConnectionPage.tsx](../apps/web/src/pages/server/ServerConnectionPage.tsx) | Desktop only; LAN & Tailscale server addresses |
| `/forgot-password` | [ForgotPasswordRoute.tsx](../apps/web/src/pages/ForgotPasswordRoute.tsx) | Public |
| `/reset-password` | [ResetPasswordRoute.tsx](../apps/web/src/pages/ResetPasswordRoute.tsx) | Public (token link) |
| `/accept-invite` | [AcceptInviteRoute.tsx](../apps/web/src/pages/AcceptInviteRoute.tsx) | Public (invite token link) |
| `/status` | [StatusPage.tsx](../apps/web/src/pages/StatusPage.tsx) | Public system health |

### Global & Group Routes (Authenticated)
| Route | Screen | Role / Visibility |
| :--- | :--- | :--- |
| `/home` | [HomePage.tsx](../apps/web/src/pages/HomePage.tsx) | All (single-company Accountants auto-redirect to Overview) |
| `/security` | [SecurityPage.tsx](../apps/web/src/pages/SecurityPage.tsx) | All (mandatory gate when `mfaSetupRequired`) |
| `/search` | [SearchPage.tsx](../apps/web/src/pages/search/SearchPage.tsx) | All |
| `/notifications` | [NotificationsPage.tsx](../apps/web/src/pages/notifications/NotificationsPage.tsx) | All |
| `/sync-issues` | [SyncIssuesPage.tsx](../apps/web/src/pages/sync/SyncIssuesPage.tsx) | Desktop or when `issuesCount > 0` |
| `/mcp` | [McpConnectionsPage.tsx](../apps/web/src/pages/mcp/McpConnectionsPage.tsx) | All |
| `/help` | [HelpCentrePage.tsx](../apps/web/src/pages/help/HelpCentrePage.tsx) | All |
| `/about` | [AboutPage.tsx](../apps/web/src/pages/help/AboutPage.tsx) | All (Desktop includes auto-updater controls) |
| `/owner-dashboard` | [OwnerDashboardPage.tsx](../apps/web/src/pages/group/OwnerDashboardPage.tsx) | Owner only |
| `/companies`, `/companies/new`, `/companies/:id` | `CompaniesPage.tsx`, `CompanyFormPage.tsx` | Owner only |
| `/cash-position` | [OwnerCashPositionPage.tsx](../apps/web/src/pages/banking/OwnerCashPositionPage.tsx) | Owner only |
| `/inter-company` | [InterCompanyPage.tsx](../apps/web/src/pages/group/InterCompanyPage.tsx) | Owner or Accountant with 2+ active companies |
| `/group/account-mapping` | [GroupAccountMappingPage.tsx](../apps/web/src/pages/group/GroupAccountMappingPage.tsx) | Owner only |
| `/group/consolidation` | [ConsolidatedReportsPage.tsx](../apps/web/src/pages/group/ConsolidatedReportsPage.tsx) | Owner only |
| `/group/cash-flow` | [ConsolidatedCashFlowPage.tsx](../apps/web/src/pages/reports/ConsolidatedCashFlowPage.tsx) | Owner only |
| `/backups` | [BackupsPage.tsx](../apps/web/src/pages/operations/BackupsPage.tsx) | Owner only |
| `/users`, `/users/:id` | `UsersPage.tsx`, `UserPage.tsx` | Owner only |
| `/devices` | [DevicesPage.tsx](../apps/web/src/pages/devices/DevicesPage.tsx) | Owner only |

### Company Scope Routes (`/c/:companyId/...`)
| Sidebar Group | Routes | Page / Sub-Components (`.tsx`) |
| :--- | :--- | :--- |
| **Workspace** | `/overview`, `/notifications`, `/projects`, `/projects/:projectId` (`?tab=overview\|billing\|operations\|setup`), `/parties`, `/parties/new`, `/parties/:partyId` | `CompanyHeader.tsx`, `CompanyOverviewPage.tsx`, `NotificationBell.tsx`, `NotificationsPage.tsx`, `ProjectsPage.tsx`, `ProjectPage.tsx`, `ProjectFormDialog.tsx`, `ProjectPeriodBillingSection.tsx`, `ProjectPeriodBillDialog.tsx`, `AgreedRateSection.tsx`, `AttendanceSection.tsx`, `BudgetVsActualSection.tsx`, `EquipmentHireSection.tsx`, `MaterialsSection.tsx`, `MilestonesSection.tsx`, `ProfitabilitySection.tsx`, `VariationsSection.tsx`, `PartiesPage.tsx`, `PartyFormPage.tsx`, `PartyDocuments.tsx`, `PartyLedgerSection.tsx`, `PartyLedgerPrintDialog.tsx`, `PartyNettingsSection.tsx`, `EmployeeAdvancesSection.tsx`, `EmployeeReimbursementsSection.tsx` |
| **Daily Operations — Purchases** | `/bills`, `/bills/new`, `/bills/:billId`, `/bills/:billId/edit`, `/payments`, `/payments/new`, `/payments/:paymentId`, `/payables`, `/recurring-bills`, `/retention-payable` | `BillsPage.tsx`, `BillFormPage.tsx`, `BillPage.tsx`, `BillTotals.tsx`, `DebitNotesSection.tsx`, `RetentionPayablePage.tsx`, `RetentionPayableSection.tsx`, `PaymentsPage.tsx`, `PaymentFormPage.tsx`, `PaymentPage.tsx`, `AdjustPaymentAdvanceDialog.tsx`, `BillPaymentsSection.tsx`, `PayablesPage.tsx`, `RecurringBillsPage.tsx`, `RecurringBillDialog.tsx`, `RecurringRemindersPanel.tsx` |
| **Daily Operations — Sales** | `/invoices`, `/invoices/new`, `/invoices/:invoiceId`, `/invoices/:invoiceId/edit`, `/retention-releases/:releaseId`, `/receipts`, `/receipts/new`, `/receipts/:receiptId`, `/billable-costs`, `/netting`, `/netting/new`, `/netting/:nettingId`, `/netting/:nettingId/edit` | `InvoicesPage.tsx`, `InvoiceFormPage.tsx`, `InvoicePage.tsx`, `InvoiceTotals.tsx`, `CreditNotesSection.tsx`, `PeriodBillingStatementSection.tsx`, `RetentionReleasePage.tsx`, `RetentionSection.tsx`, `ShareClientBillDialog.tsx`, `ReceiptsPage.tsx`, `ReceiptFormPage.tsx`, `ReceiptPage.tsx`, `AllocateReceiptDialog.tsx`, `InvoiceReceiptsSection.tsx`, `BillableCostsPage.tsx`, `BillableStatusChip.tsx`, `ExactCostBillingDialog.tsx`, `NettingsPage.tsx`, `NettingFormPage.tsx`, `NettingPage.tsx` |
| **Daily Operations — R&P** | `/receivable-payable` (`?tab=receivable\|payable`) | `ReceivablePayablePage.tsx`, `ReceivablePayablePrintDialog.tsx` |
| **Daily Operations — Expenses** | `/expenses`, `/expenses/new`, `/expenses/:expenseId`, `/expenses/:expenseId/edit`, `/claims`, `/claims/new`, `/claims/:claimId`, `/claims/:claimId/edit`, `/employee-advances`, `/employee-advances/new`, `/employee-advances/:advanceId`, `/reimbursements`, `/reimbursements/new`, `/reimbursements/:reimbursementId`, `/petty-cash`, `/petty-cash/:fundId` | `OfficeExpensesPage.tsx`, `OfficeExpenseFormPage.tsx`, `OfficeExpensePage.tsx`, `PolicyFlagsAlert.tsx`, `ClaimsPage.tsx`, `ClaimFormPage.tsx`, `ClaimPage.tsx`, `EmployeeAdvancesPage.tsx`, `EmployeeAdvanceFormPage.tsx`, `EmployeeAdvancePage.tsx`, `ReimbursementsPage.tsx`, `ReimbursementFormPage.tsx`, `ReimbursementPage.tsx`, `PettyCashPage.tsx`, `PettyCashFundPage.tsx` |
| **Daily Operations — Banking** | `/banking`, `/banking/:accountId`, `/banking/:accountId/reconcile`, `/banking/cheques`, `/cash-position` | `BankAccountsPage.tsx`, `BankAccountPage.tsx`, `BankAccountDialog.tsx`, `TransferDialog.tsx`, `ReconciliationPage.tsx`, `ChequeRegisterPage.tsx`, `DuplicateChequeAlert.tsx`, `CompanyCashPositionPage.tsx`, `OwnerCashPositionPage.tsx` |
| **Daily Operations — Vouchers** | `/vouchers`, `/vouchers/new`, `/vouchers/:voucherId`, `/vouchers/:voucherId/edit` | `VouchersPage.tsx`, `VoucherFormPage.tsx`, `VoucherPage.tsx`, `VoucherTotals.tsx` |
| **Reports** | `/ageing`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/project-reports`, `/expense-reports`, `/trial-balance`, `/general-ledger` *(hidden: `/tax-reports`, `/tds`)* | `AgeingPage.tsx`, `ProfitLossPage.tsx`, `BalanceSheetPage.tsx`, `CashFlowPage.tsx`, `ConsolidatedCashFlowPage.tsx`, `cash-flow-shared.tsx`, `ProjectReportsPage.tsx`, `ExpenseReportsPage.tsx`, `TrialBalancePage.tsx`, `GeneralLedgerPage.tsx`, `UnsyncedReportBanner.tsx`, `TaxReportsPage.tsx` *(hidden)* |
| **Settings & Setup** | `/chart`, `/ledgers`, `/ledgers/:ledgerId`, `/expense-categories`, `/tada-grades`, `/expense-policies`, `/dimensions`, `/voucher-numbering`, `/document-templates`, `/financial-years`, `/opening-balances`, `/period-close`, `/import`, `/migration` *(hidden: `/tax-codes`)* | `ChartPage.tsx`, `ChartDialogs.tsx`, `GroupSelect.tsx`, `LedgersPage.tsx`, `LedgerPage.tsx`, `LedgerEntries.tsx`, `ExpenseCategoriesPage.tsx`, `CategoryDialog.tsx`, `TadaGradesPage.tsx`, `ExpensePoliciesPage.tsx`, `CostDimensionsPage.tsx`, `VoucherNumberingPage.tsx`, `DocumentTemplatesPage.tsx`, `FinancialYearsPage.tsx`, `OpeningBalancesPage.tsx`, `PeriodClosePage.tsx`, `BulkImportPage.tsx`, `DataMigrationPage.tsx`, `TaxCodesPage.tsx`, `TdsPage.tsx` *(hidden)* |
| **Cross-Cutting Page Helpers** | Shared across company & group screens | `ErrorPage.tsx`, `ServerConnectionNote.tsx`, `DeviceStatusChip.tsx`, `ThisDeviceCard.tsx`, `UserStatusChip.tsx`, `HelpLink.tsx`, `McpCatalogSection.tsx`, `McpConnectionsPage.tsx`, `McpCreateDialog.tsx`, `McpSetupDialog.tsx`, `GroupReportLineDialog.tsx`, `InterCompanyDialog.tsx`, `AttachmentsSection.tsx`, `CameraCaptureDialog.tsx`, `DocumentPreviewDialog.tsx`, `PendingEvidenceSection.tsx` |

---

## 11. UX Architecture Assessment & Actionable Opportunities

### Key UX Strengths
1. **Strong Progressive Disclosure:** Beginners can toggle **Simple sidebar** to hide Reports, Settings & Setup, and Journal Vouchers, lean on `TaskChooserDialog` (*"What happened today?"*), run the 4-step `GettingStartedDialog` tour, and follow the role-tailored `DailyWorkflowGuide`.
2. **Zero-Context-Loss Data Entry:** `QuickAddDialogs` lets users create Contacts, Projects, or Ledgers mid-form without losing inputs; `QuickEntryGrid` supports Excel copy/paste; Bills/Invoices support `Duplicate Last` and Owner 1-step *"Already paid?"* confirmation.
3. **Immutable Accounting Safety Made Plain:** `DocumentFlowStepper` explains where a document sits in plain English while `CancelAndFixDialog` enforces compliant reversal vouchers + optional pre-filled draft copy instead of silent deletion.
4. **Transparent Desktop Offline Mode:** Clear status chips (`Office LAN`, `Tailscale`, `Working offline`, pending counts), explicit 3/7/14-day escalation banners, and a dedicated conflict resolution workbench (`/sync-issues`).

### Concrete Improvement Opportunities
1. **Consolidate the Settings & Setup Tab Strip:** `CompanyHeader` currently renders **12 horizontal tabs** under Settings & Setup (even with the `Section:` caption and jump chip). Splitting *"Monthly controls"* (`period-close`, `financial-years`) from *"Accounts & setup"* or moving setup items into a dedicated Settings index page would reduce horizontal scroll fatigue.
2. **Surface Hidden Tax State Consistently:** Routes for `/tax-codes`, `/tds`, and `/tax-reports` are commented out in `main.tsx` and `navigation.ts`, while tax props/types still flow through forms and docs. Aligning a feature flag or config note prevents confusion during future re-enablement or audits.
3. **Decompose `ProjectPage.tsx` (1,905 lines):** All 4 tabs live in one large component. Splitting tab panels into lazy-loaded sub-routes or modular components would improve maintainability, deep-linking, and render performance on large projects.
4. **Mobile Visibility of Sync & Network Status:** In `AppLayout.tsx`, AppBar status chips (`Read-only tunnel`, `Office LAN` / `Tailscale`, `Working offline`, pending sync/attachment chips) use `display: { xs: 'none', lg: 'inline-flex' }`. Adding a compact summary banner or drawer footer block on `< lg` viewports ensures mobile/tablet users never miss offline or pending sync states.
5. **Proactive Offline Sync Card on Overview/Home:** While `/home` includes `ThisDeviceCard` on desktop, surfacing a one-click *"Sync now / X items waiting"* action when `pendingCount > 0` or `issuesCount > 0` would shorten recovery time after returning to office LAN.

---

## 12. Diagram 9 — Complete Menu & Inline Dialog Trigger Map

Maps every persistent navigation menu, header control, and inline modal dialog across the application so zero-context-loss CRUD flows are completely visible.

```mermaid
flowchart LR
    subgraph TopMenus["Global Top-Bar Menus (AppLayout)"]
        MNew["+ New Quick Create (9 Actions + Help me choose)"]
        MSearch["Search Ctrl+K (GlobalSearchDialog)"]
        MBell["NotificationBell (Preview + Preferences + Email Digest)"]
        MSwitch["CompanySwitcher (Assigned Companies)"]
    end

    subgraph SideMenus["Left Drawer & Header Controls"]
        SFilter["Filter Menu Input"]
        SSimple["Simple Sidebar Switch"]
        SGroups["4 Company Groups + Group Admin"]
        CHTabs["CompanyHeader Horizontal Tabs + HelpLink"]
    end

    subgraph CrossDialogs["Cross-Cutting Inline Dialogs"]
        DQuick["QuickAddDialogs: Contact, Project, New Ledger"]
        DTask["TaskChooserDialog (What happened today?)"]
        DTour["GettingStartedDialog (4-Step Tour)"]
        DCancel["CancelAndFixDialog (Reversal + Draft Copy)"]
        DPrint["PrintDocumentDialog & DocumentPreviewDialog"]
        DCam["CameraCaptureDialog (Field Receipt Photo)"]
        DStrip["SpendingChooserStrip (1-Click Switch)"]
    end

    subgraph ModDialogs["Module-Specific Modal Dialogs"]
        MP1["ProjectFormDialog & ProjectPeriodBillDialog"]
        MP2["ExactCostBillingDialog & ShareClientBillDialog"]
        MP3["RecurringBillDialog"]
        MP4["AdjustPaymentAdvanceDialog & AllocateReceiptDialog"]
        MP5["BankAccountDialog & TransferDialog"]
        MP6["ChartDialogs & CategoryDialog"]
        MP7["InterCompanyDialog & GroupReportLineDialog"]
        MP8["McpCreateDialog & McpSetupDialog"]
        MP9["PartyLedgerPrintDialog & ReceivablePayablePrintDialog"]
    end

    MNew --> DTask
    MNew --> MP1
    DStrip --> ModDialogs
    SideMenus --> CHTabs
    CHTabs --> ModDialogs
    ModDialogs --> CrossDialogs
```

---

## 13. Diagram 10 — Granular Sub-Workflows & Guarded State Flows

Covers the four specialized multi-step sub-workflows verified in [api.ts](../apps/web/src/api.ts) that sit beneath top-level list/detail screens.

```mermaid
flowchart TD
    subgraph PBillLock["1. Period Bill Lock & Unlock Governance"]
        PL1["Period Invoice Posted (Locked)"] --> PL2["requestPeriodBillUnlock (with Reason)"]
        PL2 --> PL3{"Owner Decision"}
        PL3 -- "Approve" --> PL4["approvePeriodBillUnlock (Editable / Re-billable)"]
        PL3 -- "Reject" --> PL5["rejectPeriodBillUnlock (Stays Locked)"]
        PL4 --> PL6["relockPeriodBill (Lock Restored)"]
    end

    subgraph BankRec["2. Bank Statement Reconciliation Cycle"]
        BR1["/banking/:accountId/reconcile"] --> BR2["importBankStatement (CSV/Excel)"]
        BR2 --> BR3["matchBankStatementLine"]
        BR3 -- "Undo" --> BR4["unmatchBankStatementLine"]
        BR4 --> BR3
        BR2 --> BR5["adjustBankStatementLine (Fees / Interest)"]
        BR3 --> BR6["Feeds /period-close Checklist"]
        BR5 --> BR6
    end

    subgraph PettyOps["3. Petty Cash Imprest Operations"]
        PC1["/petty-cash/:fundId"] --> PC2["recordPettyCashReplenishment (Top-up)"]
        PC1 --> PC3["recordPettyCashVoucher (Edit / Delete + Attachments)"]
        PC1 --> PC4["recordPettyCashReconciliation (Denomination Count)"]
        PC1 --> PC5["recordPettyCashReturn (Return Cash to Bank)"]
        PC1 --> PC6["recordPettyCashHandover (Custodian Handover)"]
    end

    subgraph MigPipe["4. Bulk Import & Tally Migration Pipeline"]
        MG1["Download Template (Excel / Tally)"] --> MG2["Upload File"]
        MG2 --> MG3["previewBulkImport / previewDataMigration"]
        MG3 --> MG4{"Validation Clean?"}
        MG4 -- "Fix Errors" --> MG2
        MG4 -- "Confirm" --> MG5["commitBulkImport / commitDataMigration"]
        MG5 --> MG6["getMigrationReconciliation"]
        MG6 --> MG7["exportMigrationReconciliationReport"]
    end
```

---

## 14. Exhaustive CRUD & Action Matrix (Every Module & Sub-Entity)

Every entry below is verified against exported API operations in [api.ts](../apps/web/src/api.ts). Legend: `—` means not applicable / immutable by design.

### A. Auth, Sessions & Security
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Session & Login** | `/` | `login` | `getSession`, `getRemoteAccessConfig` | — | `logout`, `logoutAll` | `verifyMfa` (TOTP / recovery code), keep-alive activity ping, `setDeviceDeregisteredHandler` |
| **System Health & Status** | `/status` | — | `fetchHealth` (`StatusPage.tsx` + `ServiceStatusChip.tsx`) | — | — | Checks Database & Storage status + latency; Check again button |
| **MFA Settings** | `/security` | `setupMfa` | Session MFA status | `enableMfa` | `disableMfa` (password confirm) | Mandatory redirect gate when `mfaSetupRequired` |
| **Password Reset** | `/forgot-password`, `/reset-password` | `requestPasswordReset` | — | `confirmPasswordReset` | — | Redirects to `/?reason=password-reset` |
| **User Invitation** | `/accept-invite` | — | `getInvitation` | `acceptInvitation` | — | Redirects to `/?reason=invited` |

### B. Organization & Governance (Owner / Group)
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Companies** | `/companies`, `/companies/new`, `/companies/:id` | `createCompany` | `listCompanies`, `listMyCompanies`, `getCompany`, `getCompanySummary`, `getCompanyHistory` | `updateCompany` | `setCompanyActive` (deactivate/reactivate) | GSTIN validation; Owner-only CRUD |
| **Users & Memberships** | `/users`, `/users/:id` | `inviteUser` | `listUsers`, `getUser` | `setMembership` | `removeMembership`, `setUserActive` | `resendInvitation` |
| **Devices & Offline Rules** | `/devices` | `registerDevice` | `listDevices`, `getOfflineSettings` | `updateOfflineSettings` (3/7/14d) | `revokeDevice`, `deregisterDevice` (remote wipe) | `enableDevice` (assign voucher number prefix) |
| **Offline Sync Engine** | `/sync-issues` | — | `getSyncStatus`, `listSyncIssues` | `redateSyncIssue`, `overwriteSyncIssue` | `discardSyncIssue` | `syncNow` |
| **Backups & Recovery** | `/backups` | — | `getBackupStatus`, `getGitBackupBranches` | — | — | `verifyBackupStatus`, `restoreFromGitBackup` |
| **AI & MCP Tokens** | `/mcp` | `createMcpToken` | `getMcpCatalog`, `listMcpTokens` | — | `revokeMcpToken` | Read-only scoped tokens; `McpSetupDialog` config copy |
| **Notifications** | `/notifications`, `/c/:id/notifications` | — | `getNotifications` | `updateNotificationPreferences` | — | `sendNotificationEmailDigest` |
| **Global Search** | `/search`, `Ctrl+K` | — | `globalSearch` | — | — | Cross-company record + quick-jump navigation |
| **Inter-company** | `/inter-company` | `createIntercompanyTransaction` | `listIntercompanyTransactions`, `getIntercompanyTransaction` | `updateIntercompanyTransaction` | `deleteIntercompany` | `postIntercompanyTransaction` |
| **Group Mapping & Consolidation** | `/group/account-mapping`, `/group/consolidation`, `/group/cash-flow`, `/owner-dashboard` | `createGroupReportLine` | `getGroupAccountMappings`, `getConsolidatedReport`, `getConsolidatedCashFlow`, `getOwnerDashboard` | `saveGroupAccountMappings` | — | `checkGroupConsolidation` (inter-company elimination check) |

### C. Contacts (Parties) & Documents
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Parties (Contacts)** | `/parties`, `/parties/new`, `/parties/:partyId` | `createParty` (+ `QuickAddContactDialog`) | `listParties`, `getParty`, `getPartyHistory`, `getPartyLedger` | `updateParty` | `deleteParty`, `setPartyActive` | `checkPartyDuplicates`, `PartyLedgerPrintDialog` |
| **Party Documents** | `/parties/:partyId` | `uploadPartyDocument` | `listPartyDocuments`, `getPartyDocumentContent` | — | `deletePartyDocument` | Contract, PAN/GST, bank proof storage |

### D. Construction Projects & All 10 Sub-Entities
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Projects** | `/projects`, `/projects/:projectId` | `createProject` (+ `QuickAddDialogs`) | `listProjects`, `getProject`, `getProjectCosts`, `getProjectProfitability`, `getProjectHistory` | `updateProject` | `closeProject` (soft close) | `reopenProject` |
| **Sub-sites** | `/projects/:id?tab=setup` | `createProjectSite` | Inside `getProject` | `updateProjectSite` | `deleteProjectSite` | Optional multi-block mode |
| **Project Team** | `/projects/:id?tab=setup` | `addProjectMember` | `listCompanyPeople`, inside `getProject` | — | `removeProjectMember` | Company member assignment |
| **Overhead Allocation** | `/projects/:id?tab=overview` | `allocateProjectOverhead` | Inside `getProjectProfitability` | `updateProjectOverhead` | `deleteProjectOverhead` | Distributes indirect expenses to projects |
| **Daily Labour Attendance** | `/projects/:id?tab=operations` | `recordProjectAttendance`, `recordProjectAttendanceWithBills` | Inside `getProject` | `updateProjectAttendance` | `deleteProjectAttendance` | `toggleProjectAttendanceBillable`, `createLabourBill`, Copy Yesterday |
| **Material Master** | `/projects/:id?tab=operations` | `createMaterial` | `listMaterials` | `updateMaterial` | — | Shared company-wide material catalogue |
| **Material Movements** | `/projects/:id?tab=operations` | `recordMaterialReceipt` (GRN), `recordMaterialIssue` | Inside `getProject` | `updateProjectMaterialMovement` | `deleteProjectMaterialMovement` | `toggleMaterialIssueBillable`, direct purchase via Bank/Petty Cash |
| **Equipment Hire** | `/projects/:id?tab=operations` | `recordEquipmentHire` | Inside `getProject` | `updateProjectEquipmentHire` | `deleteProjectEquipmentHire` | `toggleEquipmentHireBillable`, link supplier bill |
| **Agreed Rate Schedules** | `/projects/:id?tab=billing` | `createProjectRateSchedule` | Inside `getProject` | `updateProjectRateSchedule` | — | Drives unit-rate work billing |
| **Work Entries (Rate)** | `/projects/:id?tab=billing` | `createProjectWorkEntry` | Inside `getProject` | `updateProjectWorkEntry` | `deleteProjectWorkEntry` | `toggleProjectWorkEntryBillable`, `createAgreedRateInvoice` |
| **Milestones** | `/projects/:id?tab=billing` | `createProjectMilestone` | Inside `getProject` | `updateProjectMilestone` | `deleteProjectMilestone` | `createMilestoneInvoice` |
| **Variations** | `/projects/:id?tab=billing` | `createProjectVariation` | Inside `getProject` | — | `deleteProjectVariation` | `createVariationInvoice` |
| **Period Billing** | `/projects/:id?tab=billing` | `createProjectPeriodInvoice` | `getProjectPeriodBillingPreview` | — | — | Auto-locks included source items (governed via Period Bill Unlock) |

### E. Purchases & Payables
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Purchase Bills** | `/bills`, `/bills/new`, `/bills/:id`, `/bills/:id/edit` | `createBill` (+ duplicate check) | `listBills`, `getBill`, `getBillDefaults`, `getBillHistory`, `listPayables` | `updateBill` | `deleteBill` (draft), `reverseVoucher` (`CancelAndFixDialog`) | `postBill`, Owner 1-step "Already paid?", `uploadBillAttachment`, `listBillAttachments`, `getBillAttachmentContent`, `exportDocumentPdf` |
| **Debit Notes** | `/bills/:billId` (`DebitNotesSection`) | `raiseDebitNote` | Inside `getBill` | — | `deleteDebitNote` | Adjusts vendor payable balance |
| **Payable Retention** | `/retention-payable`, `/bills/:billId` | `releaseBillRetention` | `listPayableRetention` | — | `deletePayableRetentionRelease` | Releases held-back contractor retention |
| **Recurring Bills** | `/recurring-bills` | `createRecurringBill` | `listRecurringBills`, `getRecurringBill`, `listRecurringReminders` | `updateRecurringBill` | `deleteRecurringBill` | `runRecurringBills` (auto-drafts), `generateRecurringBill`, `skipRecurringBill` |
| **Supplier Payments** | `/payments`, `/payments/new`, `/payments/:id` | `createPayment` | `listPayments`, `getPayment`, `getPaymentHistory`, `listOpenBills` | `updatePayment` (+ optional `projectId` / `isBillable`) | `deletePayment` | `adjustPaymentAdvance`, optional Project & Billable to client (flows to Billable Costs & Period Billing via `supplier_payment`), `uploadPaymentAttachment`, `listPaymentAttachments`, `getPaymentAttachmentContent`, `deletePaymentAttachment` (post-save on `/payments/:id`) |

### F. Sales, Receivables & Netting
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Client Invoices** | `/invoices`, `/invoices/new`, `/invoices/:id`, `/invoices/:id/edit` | `createInvoice` | `listInvoices`, `getInvoice`, `getInvoiceDefaults`, `getInvoiceHistory` | `updateInvoice` | `deleteInvoice` (draft), `reverseVoucher` (`CancelAndFixDialog`) | `postInvoice`, Owner 1-step "Already paid?", `shareInvoiceByEmail`, `requestPeriodBillUnlock`, `approvePeriodBillUnlock`, `rejectPeriodBillUnlock`, `relockPeriodBill`, `listInvoiceAttachments`, `uploadInvoiceAttachment`, `getInvoiceAttachmentContent`, `exportDocumentPdf` |
| **Credit Notes** | `/invoices/:invoiceId` (`CreditNotesSection`) | `raiseCreditNote` | Inside `getInvoice` | — | `deleteCreditNote` | Reduces collectible invoice balance |
| **Receivable Retention** | `/retention-releases/:releaseId`, `/invoices/:invoiceId` | `releaseInvoiceRetention` | `getRetentionRelease`, `getRetentionReleaseHistory` | — | `deleteRetentionRelease` | Releases held-back client retention |
| **Client Receipts** | `/receipts`, `/receipts/new`, `/receipts/:id` | `createReceipt` | `listReceipts`, `getReceipt`, `getReceiptHistory`, `listOpenInvoices` | `updateReceipt` | `deleteReceipt` | `allocateReceipt`, `uploadReceiptAttachment`, `listReceiptAttachments`, `getReceiptAttachmentContent`, `deleteReceiptAttachment` |
| **Billable Costs** | `/billable-costs` | `createExactCostInvoice`, `createCostPlusInvoice` | `listBillableCosts` | `classifyBillableCost` | — | Converts unbilled expenses/bills to client invoices |
| **Party Netting** | `/netting`, `/netting/new`, `/netting/:id`, `/netting/:id/edit` | `createNetting` | `listNettings`, `getNetting`, `getNettingHistory`, `listNettingOpenItems` | `updateNetting` | `deleteNetting` | `postNetting` (offsets Bills & Invoices) |

### G. Expenses, Travel Claims, Advances & Petty Cash
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Office Expenses** | `/expenses`, `/expenses/new`, `/expenses/:id`, `/expenses/:id/edit` | `createOfficeExpense` (+ multi-row Excel paste) | `listOfficeExpenses`, `getOfficeExpense`, `getExpenseDefaults`, `getOfficeExpenseHistory` | `updateOfficeExpense` | `deleteOfficeExpense`, `reverseVoucher` | `postOfficeExpense`, `uploadOfficeExpenseAttachment`, `listOfficeExpenseAttachments`, `getOfficeExpenseAttachmentContent` |
| **Expense Categories** | `/expense-categories` | `createExpenseCategory` | `listExpenseCategories`, `getExpenseCategoryHistory` | `updateExpenseCategory` | — | Category dialog (`CategoryDialog.tsx`) |
| **Expense Policies** | `/expense-policies` | `createExpensePolicy` | `listExpensePolicies`, `getExpensePolicyHistory` | `updateExpensePolicy` | — | Triggers `PolicyFlagsAlert` |
| **TA/DA Grades** | `/tada-grades` | `createEmployeeGrade` | `listEmployeeGrades`, `getEmployeeGradeHistory` | `updateEmployeeGrade` | — | Controls per-km & allowance caps |
| **Travel & Site Claims** | `/claims`, `/claims/new`, `/claims/:id`, `/claims/:id/edit` | `createExpenseClaim` | `listExpenseClaims`, `getExpenseClaim`, `getExpenseClaimHistory` | `updateExpenseClaim` | `deleteExpenseClaim` | `postExpenseClaim`, `settleClaimWithAdvance`, `settleExpenseClaim`, `uploadClaimLineReceipt`, `listExpenseClaimAttachments`, `uploadExpenseClaimAttachment`, `getExpenseClaimAttachmentContent`, `CameraCaptureDialog` |
| **Employee Advances** | `/employee-advances`, `/new`, `/:advanceId` | `createEmployeeAdvance` | `listEmployeeAdvances`, `getEmployeeAdvance`, `getEmployeeAdvanceHistory` | `updateEmployeeAdvance` | `deleteEmployeeAdvance`, `deleteAdvanceSettlement`, `deleteAdvanceReturn` | `recordEmployeeAdvanceReturn` |
| **Reimbursements** | `/reimbursements`, `/new`, `/:reimbursementId` | `createEmployeeReimbursement` | `listEmployeeReimbursements`, `getEmployeeReimbursement`, `getEmployeeReimbursementHistory`, `listPayableClaims` | `updateReimbursement` | `deleteReimbursement` | Pays out approved staff claims |
| **Petty Cash Funds & Entries** | `/petty-cash`, `/petty-cash/:fundId` | `createPettyCashFund`, `recordPettyCashVoucher` | `listPettyCashFunds`, `getPettyCashFund`, `getPettyCashFundHistory`, `listPettyCashFundAttachments`, `listPettyCashVoucherAttachments`, `getPettyCashVoucherAttachmentContent` | `updatePettyCashFund`, `updatePettyCashVoucher` | `deletePettyCashFund`, `deletePettyCashVoucher` | `recordPettyCashReplenishment`, `recordPettyCashReconciliation`, `recordPettyCashReturn`, `recordPettyCashHandover`, `uploadPettyCashVoucherAttachment` |

### H. Banking, Vouchers, Accounting Setup & Reports
| Entity / Feature | Menu / Route | Create | Read / List | Update / Edit | Delete / Void / Deactivate | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Bank & Cash Accounts** | `/banking`, `/banking/:accountId` | `createBankAccount` | `listBankAccounts`, `getBankAccountHistory`, `getBankAccountAudit`, `getCompanyCashPosition`, `getConsolidatedCashPosition` | `updateBankAccount` | `deleteBankAccount` | `BankAccountDialog` |
| **Account Transfers (Contra)** | `/banking` (`TransferDialog`) | `createAccountTransfer` | `listAccountTransfers` | `updateAccountTransfer` | `deleteAccountTransfer` | Inter-account cash/bank movement |
| **Bank Reconciliation** | `/banking/:accountId/reconcile` | `importBankStatement` | `getBankReconciliation` | `matchBankStatementLine`, `adjustBankStatementLine` | `unmatchBankStatementLine` | Feeds Period Close checklist |
| **Cheque Register** | `/banking/cheques` | — | `listChequeRegister` | — | — | `checkDuplicateCheque` alert |
| **Vouchers (Guided & Journal)** | `/vouchers`, `/new`, `/:id`, `/:id/edit` | `createVoucher` | `listVouchers`, `getVoucher`, `getVoucherHistory` | `updateVoucher` | `deleteVoucher`, `reverseVoucher` | `postVoucher`, `exportDocumentPdf` |
| **Chart of Accounts & Ledgers** | `/chart`, `/ledgers`, `/ledgers/:ledgerId` | `createLedgerGroup`, `createLedger` | `listLedgerGroups`, `listLedgers`, `getLedger`, `getLedgerHistory`, `getLedgerStatement` | `updateLedger` | `deleteLedger` | `ensureDefaultLedgers` |
| **Cost Dimensions (Tags)** | `/dimensions` | `createDimensionValue` | `listDimensionValues` | — | — | Optional department/site/cost centre tags |
| **Voucher Numbering** | `/voucher-numbering` | — | `listNumberingRules` | `updateNumberingRule` | — | Per-FY prefix, padding, reset |
| **Document Templates** | `/document-templates` | — | `listDocumentTemplates`, `getDocumentTemplate`, `getDocumentTemplateHistory` | `saveDocumentTemplate` | — | `exportTemplatePreviewPdf` |
| **Financial Years** | `/financial-years` | `createFinancialYear` | `listFinancialYears`, `getFinancialYearHistory` | — | `closeFinancialYear` | `reopenFinancialYear` (audited reason) |
| **Opening Balances** | `/opening-balances` | — | `getOpeningBalances`, `getOpeningBalanceHistory` | `saveOpeningBalances` | — | Balanced debit/credit enforcement |
| **Period Close** | `/period-close` | — | `getPeriodClose`, `getPeriodHistory` | `setCloseCheck` | `closePeriod` | `reopenPeriod` (audited reason) |
| **Bulk Import** | `/import` | `commitBulkImport` | `downloadBulkImportTemplate` | — | — | `previewBulkImport` validation |
| **Data Migration (Tally/Excel)** | `/migration` | `commitDataMigration` | `downloadMigrationTemplate`, `listMigrationBatches`, `getMigrationReconciliation` | — | — | `previewDataMigration`, `exportMigrationReconciliationReport` |
| **Reports & Audit** | `/ageing`, `/profit-and-loss`, `/balance-sheet`, `/cash-flow`, `/project-reports`, `/expense-reports`, `/trial-balance`, `/general-ledger`, `/receivable-payable` | — | `getAgeingReport`, `getProfitLoss`, `getBalanceSheet`, `getCompanyCashFlow`, `getProjectReport`, `getExpenseReport`, `getTrialBalance`, `getLedgerStatement`, `listCompanyAudit` | — | — | `exportReportFile` (CSV/Excel/PDF), `GET /c/:companyId/exports/audit`, `triggerBlobDownload`, `ReportExportButtons`, `ReportSummaryStrip`, `UnsyncedReportBanner`, `ReceivablePayablePrintDialog` |

### I. Hidden / Disabled Tax Modules (Code Present, Routes Commented Out)
| Entity / Feature | Source Location | Create | Read / List | Update / Edit | Delete / Void | Workflow & Special Actions |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Tax Codes & Rates** | `pages/tax/TaxCodesPage.tsx` *(hidden)* | `createTaxCode`, `addTaxCodeRate` | `listTaxCodes`, `getTaxCode`, `getTaxCodeHistory` | `updateTaxCode` | — | Commented out in `main.tsx` & `navigation.ts` |
| **TDS Sections** | `pages/tax/TdsPage.tsx` *(hidden)* | `createTdsSection` | `listTdsSections`, `getTdsSectionHistory`, `getPartyTdsSummary` | `updateTdsSection` | — | `seedDefaultTdsSections`, `checkTdsThreshold` |
| **Tax Reports & Signoff** | `pages/reports/TaxReportsPage.tsx` *(hidden)* | `recordTaxSignoff` | `getTaxReport`, `getTaxReportHistory`, `getTaxSignoff`, `getTaxSignoffHistory` | — | — | `exportTaxReport` |

---

## 15. Diagram 11 — Error Recovery, Attachments, Contact 360° & Desktop IPC / Offline Boundary

### 15A. Error Recovery, System Health, Evidence Pipeline & Secondary Hub Flows

```mermaid
flowchart TD
    subgraph ErrFlow["Global Error Boundary & Network Resilience (ErrorPage.tsx)"]
        E0["Route Loader / API Error"] --> E1{"Error Type"}
        E1 -- "401 DEVICE_DEREGISTERED (setDeviceDeregisteredHandler)" --> E2["Redirect: /register-device"]
        E1 -- "401 Expired / Signed Out" --> E3["Redirect: /?reason=expired or signed-out-everywhere"]
        E1 -- "403 / 404" --> E4["Access Denied / Not Found -> Go to home"]
        E1 -- "Stale Chunk (Post-Deploy)" --> E5["shouldAttemptChunkReload -> Auto Reload"]
        E1 -- "5xx / Unreachable" --> E6["Diagnostic Screen (Try again / Go back / Go home)"]
        E6 -. "Verify Services" .-> E7["System Health: /status (fetchHealth + ServiceStatusChip)"]
    end

    subgraph AttFlow["Pre-Save & Post-Save Evidence / Attachment Pipeline"]
        A1["ReceiptForm (Pre-Save)"] --> A2["PendingEvidenceSection (Attach / Camera / Preview / Remove)"]
        A2 -- "On Save" --> A3["Auto-Upload to Record"]
        A4["Saved Records (Bills, Invoices, Payments, Receipts, Expenses, Claims + Lines, Petty Cash, PartyDocs)"] --> A5["AttachmentsSection"]
        A3 --> A5
        A5 -- "Online" --> A6["S3 / Server Storage"]
        A5 -- "Desktop Offline" --> A7["Local SQLCipher Attachment Queue (Synced Later)"]
        A5 --> A8["DocumentPreviewDialog / triggerBlobDownload"]
    end

    subgraph PartyRec["Contact 360 Hub & Recurring Bill Dual-Mode"]
        P1["/parties (Clients, Suppliers & Contractors, Employees)"] --> P2["/parties/new (checkPartyDuplicates, FormStepBadge, PlainMoneySummary)"]
        P2 --> P3["/parties/:partyId (5 Embedded Sections + RecordHistory)"]
        P3 --> P3A["PartyLedgerSection + PartyLedgerPrintDialog"]
        P3 --> P3B["PartyDocuments + PartyNettingsSection"]
        P3 --> P3C["EmployeeAdvancesSection + EmployeeReimbursementsSection"]
        R1["Recurring Bills"] -- "Auto-Draft Mode" --> R2["runRecurringBills -> generatedNotice"]
        R1 -- "Reminder-Only Mode" --> R3["RecurringRemindersPanel"]
        R3 -- "Create Draft" --> R4["generateRecurringBill -> Open Bill"]
        R3 -- "Skip Period" --> R5["skipRecurringBill"]
    end
```

### 15B. Electron Desktop IPC Bridge (11 Channels) & Exact Offline Capability Boundary

Verified in [preload.ts](../apps/desktop/src/preload.ts), [main.ts](../apps/desktop/src/main.ts), and [local-api.ts](../apps/desktop/src/offline/local-api.ts).

```mermaid
flowchart LR
    subgraph Renderer["Renderer (apps/web)"]
        WEB["React UI & api.ts"]
    end

    subgraph IPC["Preload & Main IPC Bridge (All 11 Channels)"]
        C1["API: api:request"]
        C2["Server: server:connection, server:addresses, server:save-addresses, server:reconnect, server:connection-changed"]
        C3["Updater: app:about, app:update-status, app:check-updates, app:download-update, app:install-update"]
    end

    subgraph OfflineOK["Offline-Capable Writes (local-api.ts -> Sync Queue)"]
        O1["Bills: Create/Update + Attachments"]
        O2["Vouchers: Create/Update/Delete + Offline Post (Device Prefix)"]
        O3["Invoices: Create/Update + Attachments"]
        O4["Parties: Create/Update + Duplicate Check + Docs (No OB Edit)"]
        O5["Expense Categories, Policies & TA/DA Grades: Create/Update"]
        O6["Projects: Daily Labour Attendance (Create)"]
        O7["Office Expenses: Create/Update + Attachments"]
        O8["Travel Claims: Create/Update + Claim & Line Receipts"]
        O9["Notifications Prefs (Update) + Offline PDF/CSV/Excel Exports"]
    end

    subgraph OnlineOnly["Online-Only Guardrails (503 OFFLINE_UNAVAILABLE)"]
        N1["Period Bill Unlock Requests & Owner Approvals"]
        N2["Contact Opening Balance Edits"]
        N3["Payments, Receipts, Netting & Bank Reconciliation"]
        N4["Inter-company, Consolidation, Users, Devices, Backups & MCP"]
    end

    WEB <--> C1
    WEB <--> C2
    WEB <--> C3
    C1 --> OfflineOK
    C1 --> OnlineOnly
```

---

## 16. Shared UI Component & Helper Coverage Index

Complete index of cross-cutting UI components and helpers across `apps/web/src/components/`, `apps/web/src/pages/`, and `packages/ui/src/` and their role in user flows:

| Component / Helper | Location | Role in UI & UX Flows |
| :--- | :--- | :--- |
| `EmptyStateCard` | `apps/web/src/components/EmptyStateCard.tsx` | Guided zero-data CTA cards across list views |
| `FormStepBadge` | `apps/web/src/components/FormStepBadge.tsx` | Numbered step badges on long entry forms (Parties, Bills, Invoices, Claims, Expenses) |
| `HelpTip` | `apps/web/src/components/HelpTip.tsx` | Inline plain-English tooltip icons explaining accounting terms |
| `PageBreadcrumbs` | `apps/web/src/components/PageBreadcrumbs.tsx` | Hierarchical trail links back to lists/workspaces (e.g., Projects) |
| `PeriodBillLockBanner` | `apps/web/src/components/PeriodBillLockBanner.tsx` | Warning/lock status banner & unlock trigger on period-billed documents |
| `PlainMoneySummary` | `apps/web/src/components/PlainMoneySummary.tsx` | Human-readable INR summary bar on forms & party screens |
| `ReportExportButtons` | `apps/web/src/components/ReportExportButtons.tsx` | Unified CSV / Excel / PDF export triggers using `triggerBlobDownload` |
| `ReportSummaryStrip` | `apps/web/src/components/ReportSummaryStrip.tsx` | Top KPI strip above report DataGrids |
| `SearchResultList` | `apps/web/src/components/SearchResultList.tsx` | Categorized search result rows inside `/search` and `GlobalSearchDialog` |
| `StatusChip` | `apps/web/src/components/StatusChip.tsx` | Standardized status badges (`Draft`, `Confirmed`, `Paid`, `Reversed`) |
| `StickyActionBar` | `apps/web/src/components/StickyActionBar.tsx` | Bottom-pinned Save Draft / Confirm / Cancel actions on long forms |
| `UnsyncedReportBanner` | `apps/web/src/components/UnsyncedReportBanner.tsx` | Warns desktop users when reports exclude unsynced offline changes |
| `ServerConnectionNote` | `apps/web/src/pages/server/ServerConnectionNote.tsx` | Displays LAN/Tailscale/Offline state in Auth footer |
| `UserStatusChip`, `DeviceStatusChip`, `BillableStatusChip` | `pages/users/`, `pages/devices/`, `pages/billable-costs/` | Domain-specific status chips for governance & billing queues |
| `QuickEntryGrid` | `packages/ui/src/QuickEntryGrid.tsx` | Multi-row spreadsheet entry with Excel Ctrl+V paste |
| `RecordHistory` | `packages/ui/src/RecordHistory.tsx` | Append-only audit timeline showing who changed what & old/new values |
| `AppThemeProvider`, `AuthLayout`, `LoginPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `AcceptInvitePage`, `ServiceStatusChip` | `packages/ui/src/` | Shared MUI v7 theme shell & pre-auth UI templates |
| `voucherHandoff`, `smartClassification`, `defaultLedgers`, `trackingTags` | `apps/web/src/pages/vouchers/`, `components/` | Post-save route handoff cache (`primeSavedVoucherNavigation`), ledger auto-suggestion, cash/bank filtering, optional dimension tag visibility |
| `TaxSignoffBanner.tsx`, `TaxSignoffDialog.tsx`, `TaxSignoffSection.tsx` | `apps/web/src/pages/tax/` *(hidden)* | Period tax signoff UX components retained for future re-enablement |
| `pageHelp.ts`, `plainHelp.ts`, `networkResilience.ts` | `apps/web/src/help/`, `apps/web/src/` | Contextual page help strings, plain-English label helpers, stale-chunk reload & session keep-alive logic |
| `advanceStatusChip.ts`, `claimStatusChip.ts`, `file-utils.ts`, `taxCodeUtils.ts`, `tdsUtils.ts` | `apps/web/src/pages/` | Status chip config helpers, base64 attachment utility, and hidden tax/TDS utilities |

---

## 17. Diagram 12 — Monorepo Package Architecture & Fastify 5 Request Pipeline

### 17A. 7-Package Monorepo Dependency & Runtime Topology

```mermaid
flowchart LR
    CORE["packages/core (5 modules): auth, command, desktop-bridge, health, index"]
    DOM["packages/domain (82 modules): pure business rules, GST/TDS/paise math, validators"]
    DB["packages/db (85 tables, 100 SQL migrations): index.ts, ids.ts (UUIDv7), schema.ts — Drizzle ORM + PG17 RLS"]
    UI["packages/ui: MUI v7 theme, Auth templates, QuickEntryGrid, RecordHistory"]

    WEB["apps/web (109 routes, 384 API ops, 165 page TSX): React 19 + Vite + MUI v7"]
    DESK["apps/desktop (Electron 45, 11 IPC): main.ts, preload.ts, api-bridge.ts, server-connection.ts, device-identity.ts, auto-updater.ts, offline/(crypto.ts, store.ts, local-api.ts, sync.ts)"]
    SRV["apps/server (Fastify 5, 100 TS files, 308 routes, 38 MCP tools, 8 CLI cmds): index.ts, app.ts, config.ts, services.ts, seed.ts, mailer.ts, cli.ts"]

    CORE --> DOM
    CORE --> SRV
    CORE --> WEB
    CORE --> DESK
    DOM --> DB
    DOM --> SRV
    DOM --> WEB
    DOM --> DESK
    DB --> SRV
    UI --> WEB
    WEB --> DESK
```

### 17B. Fastify 5 Server Request, Security & PostgreSQL RLS Pipeline

Verified in [app.ts](../apps/server/src/app.ts).

```mermaid
flowchart TD
    Client["Client: Web Browser / Desktop IPC / External Auditor / AI MCP Client"] --> Caddy["Caddy HTTPS Reverse Proxy (:8080)"]
    Caddy --> Headers["Fastify onSend Security Headers (nosniff, DENY, CSP, camera=(self))"]
    Headers --> Health{"GET /health?"}
    Health -- "Yes" --> HCheck["Check database + storage (timeout 3s) -> 200 ok / 503 degraded + x-ledgerworks-slot"]
    Health -- "No" --> Remote["registerRemoteAccessEnforcement (Tailscale / Cloudflare Auditor Read-Only)"]
    Remote --> Cookie["@fastify/cookie + requireSession (HTTP-only session, idle/absolute timeouts)"]
    Cookie --> Ctx["companyContext(db): Validate Company Membership & Role"]
    Ctx --> PgTx["PostgreSQL 17 Transaction with RLS (company_id isolation)"]
    PgTx --> DomVal["packages/domain Validators & Integer Paise Math"]
    DomVal --> SideFX["Append-only audit_log + SeaweedFS S3 (FileStore) + SMTP mailer.ts"]
    SideFX --> Resp["JSON / PDF / CSV / Excel Response"]
```

### Internal Server Engines & Build Configs
- **Internal Server Modules (`apps/server/src/`):** `auth/throttle.ts` (login rate limiting), `bills/withheld.ts` (withheld deductions math), `dimensions/columns.ts` (dynamic cost tag columns), `expenses/policy-routes.ts` (expense policy CRUD routes), `mcp/internal-auth.ts` & `mcp/protocol.ts` (MCP bearer auth & JSON-RPC streamable HTTP framing), `performance/load-test.ts` & `performance/seed-scale.ts` (scale seeding & load benchmarking), `projects/agreed-rates.ts`, `projects/cost-totals.ts`, `projects/default-site.ts`, `projects/equipment-hires.ts`, `projects/period-lock.ts` (project costing & period-lock helpers), `vouchers/backfill-party-lines.ts`, `vouchers/linked-documents.ts`, `vouchers/reversals.ts` (voucher linkage, reversal engine & backfill helper).
- **Build & ORM Configs:** `apps/web/vite.config.ts`, `apps/desktop/tsup.config.ts`, `apps/server/tsup.config.ts`, `packages/db/drizzle.config.ts`.

---

## 18. Diagram 13 — AI MCP Server (38 Read-Only Tools), Desktop Sync Protocol, Update Feed & CLI

```mermaid
flowchart TD
    subgraph McpSrv["AI MCP Server (apps/server/src/mcp/routes.ts & tools.ts)"]
        M1["POST / GET / DELETE /mcp (Streamable HTTP)"]
        M2["GET /mcp/catalog & /mcp/tokens CRUD"]
        M3["Bearer Token Auth (Scoped, Read-Only)"]
        M4["Executes 38 Read-Only Tools Across 7 Groups"]
        M1 --> M3 --> M4
        M2 --> M3
    end

    subgraph SyncProto["Desktop Sync & Device Protocol (sync/routes.ts & devices/routes.ts)"]
        S1["POST /devices/check & POST /devices/ack-wipe"]
        S2["POST /sync/session, GET /sync/bootstrap (Initial Snapshot) & GET /sync/changes (Delta Pull)"]
        S3["POST /sync/push (Push Queued Commands)"]
        S4["POST /sync/attachments (Upload Offline Files)"]
        S5["GET /sync/issues & Resolve Actions"]
        S1 --> S2 --> S3 --> S4 --> S5
    end

    subgraph UpdFeed["Desktop Update Feed (operations/updates.ts)"]
        U1["GET /updates/latest.yml & /updates/:filename"]
        U2["GET / POST /admin/desktop-updates"]
        U2 --> U1
    end

    subgraph CliOps["Server Admin CLI (apps/server/src/cli.ts — 8 Commands)"]
        CL1["Auth/User: create-user, force-password-reset, require-mfa, reset-mfa"]
        CL2["Ops/Backups: record-backup"]
        CL3["Data Backfills: backfill-equipment-hire-bills, backfill-material-receipt-bills, backfill-cash-party-lines"]
    end
```

### Complete 38 Read-Only MCP Tools (`apps/server/src/mcp/tools.ts`)
| Group | MCP Tool Names |
| :--- | :--- |
| **Workspace & Period (5)** | `get_workspace_overview`, `list_companies`, `search_records`, `list_financial_years`, `get_period_close_status` |
| **Core Accounting & Statements (8)** | `list_chart_of_accounts`, `get_trial_balance`, `get_general_ledger`, `get_profit_and_loss`, `get_balance_sheet`, `get_cash_flow`, `list_vouchers`, `get_voucher_detail` |
| **Parties & Payables (6)** | `list_parties`, `get_party_ledger`, `list_supplier_bills`, `get_supplier_bill_detail`, `get_payables_summary`, `list_supplier_payments` |
| **Sales & Receivables (4)** | `list_client_invoices`, `get_client_invoice_detail`, `list_customer_receipts`, `get_ageing_report` |
| **Expenses & Petty Cash (5)** | `list_office_expenses`, `list_tada_claims`, `get_advances_and_reimbursements`, `list_petty_cash_funds`, `get_expense_report` |
| **Projects & Banking (5)** | `list_projects`, `get_project_overview`, `get_project_report_pack`, `list_billable_costs_and_materials`, `get_cash_and_bank` |
| **Tax, Group, Audit & Help (5)** | `get_tax_and_tds_summary`, `list_notifications`, `get_group_overview`, `get_record_audit_history`, `search_help_guides` |

### Server Admin CLI Commands (`apps/server/src/cli.ts`)
`create-user`, `force-password-reset`, `require-mfa`, `reset-mfa`, `record-backup`, `backfill-equipment-hire-bills`, `backfill-material-receipt-bills`, `backfill-cash-party-lines`

---

## 19. Diagram 14 — PostgreSQL 17 Data Model & Entity Map (85 Tables, 99 Migrations)

All tables verified verbatim in [schema.ts](../packages/db/src/schema.ts).

```mermaid
flowchart TD
    Auth["Auth & Security (7 tables)"] --> Org["Org, Access & Audit (6 tables: companies, audit_log...)"]
    Ops["Devices, Sync & Ops (6 tables: devices, sync_commands...)"] --> Org
    Org --> Core["Accounting Core (10 tables: ledgers, vouchers, voucher_lines...)"]
    Org --> Parties["Parties & Files (3 tables: parties, attachments)"]
    Core --> AP["Purchases & Payables (7 tables: bills, supplier_payments...)"]
    Core --> AR["Sales & Receivables (9 tables: invoices, customer_receipts...)"]
    Core --> Exp["Expenses, Claims & Petty Cash (14 tables)"]
    Core --> BankTax["Banking & Tax (8 tables: bank_accounts, tax_codes...)"]
    Core --> ProjGrp["Projects & Group Consolidation (15 tables: projects, intercompany...)"]
    Parties --> AP
    Parties --> AR
    Parties --> Exp
    ProjGrp --> AP
    ProjGrp --> AR
```

### Complete 85-Table Index (`packages/db/src/schema.ts`)
| Domain Group | Count | Exact Table Names |
| :--- | :---: | :--- |
| **Auth & Security** | 7 | `system_info`, `users`, `mfa_recovery_codes`, `mfa_challenges`, `sessions`, `password_reset_tokens`, `login_attempts` |
| **Org, Access & Audit** | 6 | `companies`, `company_members`, `user_invitations`, `audit_log`, `user_alert_preferences`, `mcp_tokens` |
| **Devices, Sync & Ops** | 6 | `devices`, `offline_settings`, `sync_commands`, `sync_changes`, `backup_runs`, `migration_batches` |
| **Accounting Core** | 10 | `ledger_groups`, `ledgers`, `dimension_values`, `financial_years`, `accounting_periods`, `vouchers`, `voucher_number_series`, `voucher_lines`, `opening_balances`, `document_templates` |
| **Parties & Files** | 3 | `parties`, `party_company_settings`, `attachments` |
| **Purchases & Payables** | 7 | `bills`, `bill_lines`, `supplier_payments`, `payment_allocations`, `debit_notes`, `recurring_bills`, `payable_retention_releases` |
| **Sales, Receivables & Netting** | 9 | `invoices`, `invoice_lines`, `customer_receipts`, `invoice_period_items`, `invoice_period_payments`, `receipt_allocations`, `credit_notes`, `retention_releases`, `party_nettings` |
| **Expenses, Claims, Advances & Petty Cash** | 14 | `expense_categories`, `office_expenses`, `employee_grades`, `expense_policy_rules`, `expense_claims`, `expense_claim_lines`, `employee_advances`, `advance_settlements`, `advance_returns`, `reimbursement_payments`, `reimbursement_payment_claims`, `petty_cash_funds`, `petty_cash_entries`, `petty_cash_reconciliations` |
| **Banking & Tax** | 8 | `bank_accounts`, `account_transfers`, `bank_statement_imports`, `bank_statement_lines`, `tax_codes`, `tax_code_rates`, `tds_sections`, `tax_config_signoffs` |
| **Projects & Group Consolidation** | 15 | `projects`, `project_budgets`, `labour_attendance`, `materials`, `material_movements`, `equipment_hires`, `project_overheads`, `project_rate_schedules`, `project_work_entries`, `project_milestones`, `project_variations`, `project_members`, `intercompany_transactions`, `group_report_lines`, `group_ledger_mappings` |

---

## 20. Diagram 15 — Live Windows Blue-Green Deployment, Backup/DR, Domain & E2E Pipeline

```mermaid
flowchart TD
    subgraph Deploy["Windows Native Blue-Green Deploy (deploy-live.ps1 / rollback-live.ps1)"]
        D1["Build Web, Server & Desktop Bundle"] --> D2["Apply SQL Migrations (pgdata)"]
        D2 --> D3["Start Inactive Slot (blue :3001 / green :3002) via Supervisor (:48081)"]
        D3 --> D4["Verify /health + x-ledgerworks-slot Header"]
        D4 --> D5["Switch Caddy (:8080) via Admin API (:2019)"]
        D5 --> D6["Publish Desktop Installer (updates) + Drain Old Slot + Git Push"]
    end

    subgraph BackupDR["Encrypted & Git Backup / DR (install-daily-backup-task.ps1)"]
        B1["Daily Task: deploy/windows/backup-run.mjs"] --> B2["Encrypted Dump + SeaweedFS S3 (storage) + Git Backup Branch"]
        B2 --> B3["cli.ts record-backup -> backup_runs table"]
        B3 --> B4["/backups UI Health + Restore-From-Git.cmd / restore-from-git.mjs"]
    end

    subgraph Remote["Remote Access & Docker Dev Stack"]
        R1["Tailscale (setup-tailscale.sh)"]
        R2["Cloudflare Auditor Tunnel (cloudflared-config.yml)"]
        R3["ngrok (setup-ngrok.sh) & Docker Dev (docker-compose.yml)"]
    end

    subgraph Quality["Quality Gates, SBOM, Portals & E2E (scripts/ + e2e/)"]
        Q1["quality-gates.sh, generate-sbom.mjs, run-audit-json.mjs, run-vitest-junit.mjs"]
        Q2["run-e2e-full-flow.mjs (132 Playwright Specs Across 25 Suites)"]
        Q3["build-user-guide-portal.mjs, build-recordings-portal.mjs, build-all-recordings-index.mjs"]
    end
```

### Complete `packages/core` Index (5 modules)
`auth.ts`, `command.ts`, `desktop-bridge.ts`, `health.ts`, `index.ts`

### Complete `packages/domain` Index (82 modules)
| Area | Exact Module Filenames (`packages/domain/src/`) |
| :--- | :--- |
| **Core, Auth, Access & Sync** | `index.ts`, `users.ts`, `permissions.ts`, `company.ts`, `device.ts`, `sync.ts`, `remote-access.ts`, `desktop-update.ts`, `audit.ts`, `alerts.ts`, `backup.ts`, `mcp.ts`, `help.ts`, `global-search.ts`, `performance.ts`, `money.ts`, `india.ts`, `duplicates.ts`, `spreadsheet.ts`, `pdf.ts`, `report-export.ts` |
| **Accounting Core & Setup** | `chart.ts`, `ledger.ts`, `dimension.ts`, `financial-year.ts`, `voucher.ts`, `opening-balance.ts`, `period-close.ts`, `document-template.ts`, `bulk-import.ts`, `data-migration.ts` |
| **Parties, Purchases & Sales** | `party.ts`, `party-document.ts`, `party-ledger.ts`, `bill.ts`, `payables.ts`, `recurring-bill.ts`, `payment.ts`, `debit-note.ts`, `invoice.ts`, `receipt.ts`, `credit-note.ts`, `netting.ts`, `billable.ts`, `receivable-payable.ts` |
| **Expenses, Banking & Tax** | `expense.ts`, `expense-policy.ts`, `expense-report.ts`, `claim.ts`, `advance.ts`, `reimbursement.ts`, `petty-cash.ts`, `bank-account.ts`, `account-transfer.ts`, `bank-reconciliation.ts`, `cheque-register.ts`, `cash-position.ts`, `gst.ts`, `tax-code.ts`, `tax-report.ts`, `tax-signoff.ts`, `tds.ts` |
| **Projects, Reports & Group** | `project.ts`, `project-cost.ts`, `project-profitability.ts`, `project-report.ts`, `project-period-billing.ts`, `budget-vs-actual.ts`, `labour.ts`, `material.ts`, `equipment.ts`, `agreed-rate.ts`, `milestone.ts`, `variation.ts`, `ageing.ts`, `profit-loss.ts`, `balance-sheet.ts`, `cash-flow.ts`, `intercompany.ts`, `group-mapping.ts`, `consolidation.ts`, `owner-dashboard.ts` |

### Complete `e2e/` Playwright Suite Index (132 specs across 25 directories)
`accounting`, `banking`, `billing`, `chapters`, `desktop`, `documents`, `expenses`, `foundation`, `full-flow`, `group`, `import`, `mcp`, `notifications`, `offline`, `operations`, `parties`, `payables`, `performance`, `projects`, `receivables`, `reports`, `search`, `tax`, `user-guide`, `ux`

### Key Infrastructure Scripts (`deploy/` [35 files] & `scripts/` [8 files])
- **Live Deploy & Control:** `deploy/scripts/deploy-live.ps1`, `rollback-live.ps1`, `setup-blue-green.ps1`, `build-client-bundle.mjs`, `init-env.mjs`, `deploy/windows/run-server.mjs`, `blue-green-lib.mjs`
- **Backup & Restore:** `deploy/windows/backup-run.mjs`, `git-backup-lib.mjs`, `decrypt-backup.mjs`, `restore-from-git.mjs`, `Restore-From-Git.cmd`, `install-daily-backup-task.ps1`, `deploy/scripts/backup-lib.mjs`, `backup-run.mjs`, `backup-run.sh`, `install-backup-cron.sh`, `lw-archive-push.sh`, `restore-staging.mjs`, `restore-staging.sh`
- **Containers & Remote Access:** `deploy/Caddyfile`, `deploy/.env.example`, `deploy/remote-access/README.md`, `docker-compose.yml`, `docker-compose.dev.yml`, `api.Dockerfile`, `web.Dockerfile`, `postgres.Dockerfile`, `lw-postgres-entrypoint.sh`, `cloudflared-config.yml`, `deploy/remote-access/setup-tailscale.sh`, `setup-ngrok.sh`
- **Quality & Portals:** `scripts/quality-gates.sh`, `generate-sbom.mjs`, `run-audit-json.mjs`, `run-vitest-junit.mjs`, `run-e2e-full-flow.mjs`, `build-user-guide-portal.mjs`, `build-recordings-portal.mjs`, `build-all-recordings-index.mjs`



---

## 21. Living Update Policy & Change Log

### Mandatory Update Checklist (Enforced by `CLAUDE.md`, `GEMINI.md`, `AGENTS.md` & `.cursor/rules/documentation-sync.mdc`)

Whenever code or infrastructure changes, update the matching sections in **both** this file and [`ui-ux-flow-explorer.html`](./ui-ux-flow-explorer.html) in the same commit/PR:

| Change Area | Sections to Update in `docs/ui-ux-and-architecture-flow.md` | Interactive Explorer (`docs/ui-ux-flow-explorer.html`) |
| :--- | :--- | :--- |
| Auth, MFA, login, password reset, invite, `/status`, `/server`, `/register-device` | Diagram 1, Section 10, Section 14A, Diagram 11A | Tab 1, Tab 10, Tab 14 Matrix |
| App shell, sidebar, top-bar menus, `CompanyHeader` tabs, `TaskChooserDialog` | Diagram 2, Diagram 9, Section 10, Section 16 | Tab 2, Tab 9 |
| Construction projects, sub-sites, attendance, materials, hire, billing | Diagram 3, Diagram 10, Section 10, Section 14D | Tab 3, Tab 9, Tab 14 Matrix |
| Purchases, bills, debit notes, retention payable, recurring bills, payments | Diagram 4, Section 10, Section 14E | Tab 4, Tab 14 Matrix |
| Sales, invoices, credit notes, retention releases, receipts, billable costs, netting | Diagram 5, Diagram 10, Section 10, Section 14F | Tab 5, Tab 9, Tab 14 Matrix |
| Expenses, TA/DA claims, policies, advances, reimbursements, petty cash | Diagram 6, Diagram 10, Section 10, Section 14G | Tab 6, Tab 9, Tab 14 Matrix |
| Banking, reconciliation, cheques, vouchers, chart, FY, period close, import/migration | Diagram 7A/7B, Diagram 10, Section 10, Section 14H | Tab 7, Tab 9, Tab 14 Matrix |
| Group dashboard, inter-company, consolidation, users, devices, backups, MCP UI | Diagram 8, Section 10, Section 14B | Tab 8, Tab 14 Matrix |
| Electron IPC channels or offline `local-api.ts` capabilities | Diagram 11B, Section 17A | Tab 10 |
| Fastify server routes, security pipeline, MCP tools, or CLI commands | Diagram 12A/12B, Diagram 13, Section 18 | Tab 11, Tab 14 Matrix |
| PostgreSQL schema tables, SQL migrations, `packages/core`, or `packages/domain` | Diagram 14, Section 19, Section 20 indexes | Tab 12, Tab 14 Matrix |
| Windows blue-green deploy, backups/DR, remote access, scripts, or E2E suites | Diagram 15, Section 20 | Tab 13, Tab 14 Matrix |
| Tax modules re-enabled or changed | Note in Section 1, Diagram 2, Section 10, Section 14I | Footer note, Tab 14 Matrix (`Hidden Tax`) |

> **Never put real secrets** (passwords, tokens, `BACKUP_ENCRYPTION_KEY`) in this file or the HTML explorer — record only location pointers.

### Change Log

| Date | Commit / Version | Summary of Changes | Verified Counts (TS/TSX · Server · Web · API · IPC · DB · MCP · CLI · E2E) | Updated By |
| :--- | :--- | :--- | :--- | :--- |
| 2026-12-30 | `af2f2ac` (`v1.0.32`) | Initial 100%-verified full-codebase baseline saved to `docs/` with 18 Mermaid diagrams, full route/API/CRUD/table/tool/CLI/deploy/E2E inventories, standalone dark/light `docs/ui-ux-flow-explorer.html` (13 SVG tabs + 75-row matrix), and ongoing update rules wired into `CLAUDE.md`, `GEMINI.md`, `AGENTS.md`, and `.cursor/rules/documentation-sync.mdc`. | `421` · `308` · `109` · `384` · `11` · `85` (`99` migs) · `38` · `8` · `25` suites (`132` specs) | AI Assistant |
| 2026-12-31 | `v1.0.33` (live `green` slot, post-`e3ff7e4`) | Replaced `PendingEvidenceSection` on `/c/:companyId/payments/new` with optional **Project & client billing** (`projectId` + `isBillable`), added migration `0099_supplier_payment_project_billable.sql`, and wired `supplier_payment` into Billable Costs, Project Period Billing, Invoice billed-cost links/release, and Period Bill edit lock. Evidence uploads remain on `/c/:companyId/payments/:paymentId`. Deployed live across Web, API (`green` slot), and Windows Desktop (`v1.0.33.0`). | `421` · `308` · `109` · `384` · `11` · `85` (`100` migs) · `38` · `8` · `25` suites (`132` specs) | AI Assistant |
| 2026-12-31 | `v1.0.34` (live `blue` slot, post-`ceb7a25`) | Extracted `buildMaterialSourceOptions` (`apps/web/src/pages/projects/materialSourceOptions.ts`) with 4 unit tests so active petty cash funds only deduplicate matching `petty_cash` ledger entries and never hide shared-ledger **Cash Accounts** or **Bank Accounts** (e.g. `SKC CASH`) in **Record material purchase**. Deployed live across Web, API (`blue` slot), and Windows Desktop (`v1.0.34.0`). | `421` · `308` · `109` · `384` · `11` · `85` (`100` migs) · `38` · `8` · `25` suites (`132` specs) | AI Assistant |
