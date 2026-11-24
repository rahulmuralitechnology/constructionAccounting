import type { CompanyRole } from './users';

export const HELP_ROLES = [
  'owner',
  'accountant',
  'cashier',
  'project_manager',
  'approver',
  'auditor',
] as const;

export type HelpRole = (typeof HELP_ROLES)[number];

export const HELP_ROLE_LABELS: Record<HelpRole, string> = {
  owner: 'Owner',
  accountant: 'Accountant',
  cashier: 'Cashier',
  project_manager: 'Project Manager',
  approver: 'Approver',
  auditor: 'Auditor',
};

export const isHelpRole = (value: unknown): value is HelpRole =>
  typeof value === 'string' && (HELP_ROLES as readonly string[]).includes(value);

export interface HelpGuideSection {
  heading: string;
  steps: readonly string[];
}

export interface HelpGuide {
  id: string;
  title: string;
  shortTitle: string;
  linkLabel: string;
  summary: string;
  roles: readonly HelpRole[];
  contextPaths: readonly string[];
  companyRouteSegment?: string;
  groupRoutePath?: string;
  sections: readonly HelpGuideSection[];
}

export const HELP_GUIDES: readonly HelpGuide[] = [
  {
    id: 'owner-group-consolidation',
    title: 'Owner Dashboard & Multi-Company Consolidation',
    shortTitle: 'Group consolidation',
    linkLabel: 'Group consolidation guide',
    summary:
      'Monitor cash, receivables, payables, and project margin across all construction entities and generate consolidated statements with inter-company eliminations.',
    roles: ['owner'],
    contextPaths: [
      '/owner-dashboard',
      '/group/consolidation',
      '/group/cash-flow',
      '/group/account-mapping',
      '/cash-position',
      '/inter-company',
    ],
    groupRoutePath: '/owner-dashboard',
    sections: [
      {
        heading: 'Executive Oversight & Group Cash',
        steps: [
          'Open Owner dashboard from the Group menu to compare liquidity, overdue receivables/payables, pending approvals, and project direct costs across all entities.',
          'Drill into any company row by clicking its name to switch into company-level registers.',
        ],
      },
      {
        heading: 'Consolidated Reports & Eliminations',
        steps: [
          'Verify all entity ledgers are mapped on Group account mapping before running period-end consolidation.',
          'Run Consolidated reports and Consolidated cash flow to verify inter-company eliminations balance to zero.',
        ],
      },
    ],
  },
  {
    id: 'owner-backups-governance',
    title: 'Backups, Security & Financial Governance',
    shortTitle: 'Backups & governance',
    linkLabel: 'Backups & governance guide',
    summary:
      'Manage company users, registered devices, MFA policies, financial period locks, encrypted multi-tier backups, and staging restore verification.',
    roles: ['owner'],
    contextPaths: ['/backups', '/users', '/devices', '/companies', '/period-close', '/financial-years'],
    groupRoutePath: '/backups',
    sections: [
      {
        heading: 'Three-Tier Backups & Point-in-Time Recovery',
        steps: [
          'Inspect Backups & recovery to confirm pgBackRest WAL archiving, SeaweedFS S3 replication, and restic encrypted offsite snapshots are current.',
          'Run Verify storage & archiver regularly and schedule restore-staging verification before closing an audit quarter.',
        ],
      },
      {
        heading: 'Users, Devices & Period Governance',
        steps: [
          'Enforce MFA on Security settings and review active desktop devices under Devices to revoke lost or stolen machines immediately.',
          'Close completed accounting months via Period close and close finished financial years once tax sign-off is recorded.',
        ],
      },
    ],
  },
  {
    id: 'accountant-vouchers-ledgers',
    title: 'Double-Entry Vouchers & Ledger Controls',
    shortTitle: 'Vouchers & ledgers',
    linkLabel: 'Vouchers guide',
    summary:
      'Create, tag, post, and reverse double-entry journals while keeping Trial Balance, General Ledger, Profit & Loss, and Balance Sheet balanced.',
    roles: ['accountant'],
    contextPaths: [
      '/vouchers',
      '/ledgers',
      '/chart',
      '/opening-balances',
      '/trial-balance',
      '/general-ledger',
      '/profit-and-loss',
      '/balance-sheet',
      '/cash-flow',
    ],
    companyRouteSegment: 'vouchers',
    sections: [
      {
        heading: 'Drafting & Posting Vouchers',
        steps: [
          'Select Voucher type (Receipt, Payment, Journal, or Adjustment) and ensure debits equal credits in INR before saving or posting.',
          'Attach required project or cost-centre dimensions on lines whose ledger enforces mandatory project/site tagging.',
          'Never edit posted vouchers—use Reversal to post an equal and opposite entry with a mandatory reason.',
        ],
      },
      {
        heading: 'Statements & Closing Balances',
        steps: [
          'Review Opening balances in the company’s opening financial year; debit totals must equal credit totals.',
          'Inspect Trial balance, P&L, Balance sheet, and Cash flow by financial year or month period, and export signed XLSX/PDF packs.',
        ],
      },
    ],
  },
  {
    id: 'accountant-payables-tax',
    title: 'Supplier Bills, GST Input Credit & TDS Returns',
    shortTitle: 'Bills & tax',
    linkLabel: 'Bills & tax guide',
    summary:
      'Record contractor and material supplier bills with GST breakdowns, Section 194C/194J TDS deductions, bank reconciliation, and statutory tax returns.',
    roles: ['accountant'],
    contextPaths: [
      '/bills',
      '/payables',
      '/retention-payable',
      '/recurring-bills',
      '/tax-codes',
      '/tds',
      '/tax-reports',
      '/banking',
    ],
    companyRouteSegment: 'bills',
    sections: [
      {
        heading: 'Supplier Bills, TDS & Retentions',
        steps: [
          'Verify supplier GSTIN state code and PAN under Parties so CGST+SGST vs IGST and PAN-linked TDS rates calculate accurately.',
          'Enter bill line items with cost dimension tags, review net payable after TDS and retention holdbacks, and post or submit for approval.',
        ],
      },
      {
        heading: 'Tax Reports & Bank Reconciliation',
        steps: [
          'Upload CSV/XLSX bank statements under Cash & bank to auto-match supplier payments and client receipts.',
          'Download GSTR/TDS return summaries on Tax reports and record Chartered Accountant tax sign-off prior to filing.',
        ],
      },
    ],
  },
  {
    id: 'accountant-data-migration',
    title: 'Legacy Tally & Excel Data Migration',
    shortTitle: 'Data migration',
    linkLabel: 'Data migration guide',
    summary:
      'Import masters, opening balances, and historical vouchers from Tally XML exports or Excel migration workbooks and reconcile Trial Balance to source totals.',
    roles: ['accountant', 'owner'],
    contextPaths: ['/migration', '/import'],
    companyRouteSegment: 'migration',
    sections: [
      {
        heading: 'Prepare & Validate Legacy Exports',
        steps: [
          'Export Tally XML (masters and vouchers) or fill the multi-sheet Excel migration template (Ledgers, Parties, OpeningBalances, HistoricalVouchers).',
          'Upload the export on Data migration to preview resolved ledger groups, balanced openings, and open-period voucher dates.',
        ],
      },
      {
        heading: 'Reconcile Against Source Totals',
        steps: [
          'Click Commit migration & reconcile to post all masters, opening balances, and historical journals atomically.',
          'Verify the Migration reconciliation report confirms zero variance between Source Closing Totals and LedgerWorks Trial Balance, then export XLSX/CSV for audit records.',
        ],
      },
    ],
  },
  {
    id: 'cashier-petty-cash',
    title: 'Site Petty Cash & Imprest Verification',
    shortTitle: 'Petty cash',
    linkLabel: 'Petty cash guide',
    summary:
      'Manage site petty cash funds, record voucher disbursements with custodian checks, perform denomination reconciliations, and request replenishments.',
    roles: ['cashier'],
    contextPaths: ['/petty-cash', '/cash-position'],
    companyRouteSegment: 'petty-cash',
    sections: [
      {
        heading: 'Custody Limits & Daily Disbursements',
        steps: [
          'Record site cash vouchers against the assigned Petty cash fund; single-voucher and fund limits warn or block when exceeded.',
          'Upload scanned cash receipts on petty cash entries before physical count reconciliation.',
        ],
      },
      {
        heading: 'Physical Count & Replenishment',
        steps: [
          'Perform periodic denomination counts under Fund Reconciliation so book balance matches cash on hand.',
          'When fund balance falls below the configured low-cash threshold, request replenishment from Main Cash / Bank.',
        ],
      },
    ],
  },
  {
    id: 'cashier-receipts-payouts',
    title: 'Cash Receipts, Reimbursements & Cheque Register',
    shortTitle: 'Payouts & receipts',
    linkLabel: 'Payouts & receipts guide',
    summary:
      'Execute approved employee claim reimbursements, supplier cheque payments, and customer receipts cleanly in the office or offline desktop app.',
    roles: ['cashier'],
    contextPaths: [
      '/reimbursements',
      '/payments',
      '/receipts',
      '/banking/cheques',
      '/netting',
      '/expenses',
    ],
    companyRouteSegment: 'reimbursements',
    sections: [
      {
        heading: 'Paying Approved Claims & Bills',
        steps: [
          'Filter approved payables under Supplier payments or approved claims under Employee reimbursements to build batch payouts.',
          'Record cheque numbers, UTR references, and payment dates so Cheque register and bank ledgers stay reconciled.',
        ],
      },
      {
        heading: 'Customer Collections & Offline Posting',
        steps: [
          'Record incoming customer payments against open RA invoices under Customer receipts.',
          'When working offline on the site Windows app, monitor pending queue items and sync before reaching offline time limits.',
        ],
      },
    ],
  },
  {
    id: 'pm-projects-costs',
    title: 'Project Budgets, Materials & Cost Tracking',
    shortTitle: 'Projects & costs',
    linkLabel: 'Projects & cost guide',
    summary:
      'Set up construction project budgets across categories, log site material consumption, labour attendance/bills, and equipment hire against WBS budgets.',
    roles: ['project_manager'],
    contextPaths: ['/projects', '/billable-costs', '/dimensions'],
    companyRouteSegment: 'projects',
    sections: [
      {
        heading: 'Budgets & Cost Dimensions',
        steps: [
          'Configure category budgets (Labour, Subcontractor, Material, Equipment, Travel, Other) on each Project record.',
          'Review Budget vs Actual alerts when cumulative committed costs cross 90% or 100% of allocated project budget.',
        ],
      },
      {
        heading: 'Site Logs & Billable Flagging',
        steps: [
          'Record site materials, equipment hours, and labour registers tagged directly to the project.',
          'Mark eligible direct expenses under Billable costs for pass-through recovery on client invoices.',
        ],
      },
    ],
  },
  {
    id: 'pm-client-billing',
    title: 'RA Client Billing, Milestones & Variations',
    shortTitle: 'Client billing',
    linkLabel: 'Client billing guide',
    summary:
      'Prepare progress RA invoices using milestone, exact-cost, cost-plus, or agreed-rate billing rules, track variations, and manage retention releases.',
    roles: ['project_manager'],
    contextPaths: ['/invoices'],
    companyRouteSegment: 'invoices',
    sections: [
      {
        heading: 'Progress & Cost-Plus Billing',
        steps: [
          'Maintain Milestone schedules, Rate schedules, and approved Variation orders on the project.',
          'Generate Client invoices pulling verified billable costs or milestone completion percentages, automatically computing client retention deductions.',
        ],
      },
      {
        heading: 'Retention Release & Credit Notes',
        steps: [
          'Track held retention balances on Client invoices and release retention installments after Defect Liability Period completion.',
        ],
      },
    ],
  },
  {
    id: 'approver-workflow-limits',
    title: 'Approval Inbox & Sign-Off Thresholds',
    shortTitle: 'Approvals & limits',
    linkLabel: 'Approvals guide',
    summary:
      'Review pending vouchers, supplier bills, office expenses, and TA/DA claims routed to your monetary tier, inspect policy exceptions, and record approvals or rejections.',
    roles: ['approver'],
    contextPaths: ['/approvals', '/approval-workflows'],
    companyRouteSegment: 'approvals',
    sections: [
      {
        heading: 'Inspecting Pending Submissions',
        steps: [
          'Open Approvals to view every draft submitted for your sign-off tier with attached supporting receipts and policy flags.',
          'Verify amounts fall within your assigned per-company Approval Limit; items above your ceiling escalate automatically to Company Admin / Owner.',
        ],
      },
      {
        heading: 'Approve or Reject with Audit Notes',
        steps: [
          'Click Approve & Post (or Reject with a clear reason) — every decision writes an immutable entry in the item audit history.',
        ],
      },
    ],
  },
  {
    id: 'auditor-inspection',
    title: 'Read-Only Audit Inspection & Statutory Exports',
    shortTitle: 'Audit inspection',
    linkLabel: 'Audit inspection guide',
    summary:
      'Inspect company ledgers, financial reports, migration reconciliations, tax sign-offs, and chronological audit trails in read-only mode.',
    roles: ['auditor'],
    contextPaths: ['/ageing', '/expense-reports', '/project-reports'],
    companyRouteSegment: 'trial-balance',
    sections: [
      {
        heading: 'Statutory Reports & Trail Verification',
        steps: [
          'Open Trial balance, General ledger, Profit and loss, Balance sheet, and Data migration to inspect posted figures and source reconciliations.',
          'Every screen provides XLSX, CSV, and print-ready PDF exports without write access to accounting books.',
        ],
      },
    ],
  },
  {
    id: 'claims-guide',
    title: 'TA/DA & Expense Claims Guide',
    shortTitle: 'Claims',
    linkLabel: 'Claims guide',
    summary:
      'Prepare, validate, approve, and settle employee travel & daily allowance (TA/DA) claims using actual receipt lines or employee-grade fixed allowances.',
    roles: ['cashier', 'project_manager', 'approver', 'accountant', 'owner'],
    contextPaths: ['/claims', '/tada-grades', '/expense-policies', '/employee-advances'],
    companyRouteSegment: 'claims',
    sections: [
      {
        heading: '1. Choose Claim Method & Travel Details',
        steps: [
          'Select Actual expense lines when attaching hotel, rail/air, or site conveyance receipts, or Fixed-rate allowance calculated from the employee’s TA/DA Grade and travel duration.',
          'Enter travel from/to dates, origin/destination route, project dimension tag, and business purpose.',
        ],
      },
      {
        heading: '2. Policy Rules, Receipts & Advance Offset',
        steps: [
          'Attach supporting bills on actual lines; any missing receipts or grade ceiling overruns raise visible Policy warning chips prior to approval.',
          'Link any open Employee Advance to offset against the claim total so only the remaining net payable is reimbursed.',
        ],
      },
      {
        heading: '3. Submit, Approve, Post & Reimburse',
        steps: [
          'Submit the claim for Approver review. Once approved and posted, Cashier settles the net payable via Employee reimbursements.',
        ],
      },
    ],
  },
];

export function helpRoleForMember(isOwner: boolean, role: CompanyRole | null): HelpRole {
  if (isOwner || role === null || role === 'company_admin') return 'owner';
  return role;
}

export function availableHelpRolesForUser(input: {
  isOwner: boolean;
  activeCompanyRole?: CompanyRole | null;
  allCompanyRoles: readonly (CompanyRole | null)[];
}): HelpRole[] {
  if (input.isOwner) return [...HELP_ROLES];
  if (input.activeCompanyRole !== undefined && input.activeCompanyRole !== null) {
    return [helpRoleForMember(false, input.activeCompanyRole)];
  }
  const seen = new Set<HelpRole>();
  for (const r of input.allCompanyRoles) {
    seen.add(helpRoleForMember(false, r));
  }
  return seen.size > 0 ? Array.from(seen) : ['accountant'];
}

export function guidesForRole(role: HelpRole): HelpGuide[] {
  return HELP_GUIDES.filter((g) => g.roles.includes(role));
}

export function findHelpGuide(guideId: string | null | undefined): HelpGuide | null {
  if (!guideId) return null;
  return HELP_GUIDES.find((g) => g.id === guideId) ?? null;
}

export function resolveContextualHelpGuide(pathname: string): HelpGuide | null {
  const clean = pathname.split('?')[0] ?? pathname;
  // Strip leading `/c/<companyId>` prefix when matching company-scoped routes.
  const normalized = clean.replace(/^\/c\/[^/]+/, '') || '/';
  // Prefer specific guides first (e.g. claims-guide on `/claims` or `/tada-grades`)
  const sorted = [...HELP_GUIDES].sort((a, b) => (a.id === 'claims-guide' ? -1 : b.id === 'claims-guide' ? 1 : 0));
  for (const guide of sorted) {
    if (
      guide.contextPaths.some(
        (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
      )
    ) {
      return guide;
    }
  }
  return null;
}

export function searchHelpGuides(guides: readonly HelpGuide[], query: string): HelpGuide[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...guides];
  return guides.filter(
    (g) =>
      g.title.toLowerCase().includes(q) ||
      g.summary.toLowerCase().includes(q) ||
      g.sections.some(
        (s) =>
          s.heading.toLowerCase().includes(q) ||
          s.steps.some((step) => step.toLowerCase().includes(q)),
      ),
  );
}
