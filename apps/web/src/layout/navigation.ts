import type { SessionInfo } from '@ledgerworks/core';
import { can, type CompanyRole, type CompanySummary } from '@ledgerworks/domain';

export type NavGroupId = 'workspace' | 'operations' | 'reports' | 'settings' | 'group';

export interface CompanyNavItem {
  id: string;
  label: string;
  /** Path relative to `/c/:companyId`, e.g. `bills` or `banking/cheques`. */
  path: string;
  /** Additional relative path prefixes that belong to this consolidated sidebar entry. */
  matchPaths?: readonly string[];
  keywords?: readonly string[];
  iconKey:
    | 'overview'
    | 'projects'
    | 'contacts'
    | 'purchases'
    | 'sales'
    | 'receivable_payable'
    | 'expenses'
    | 'banking'
    | 'vouchers'
    | 'ageing'
    | 'profit_loss'
    | 'balance_sheet'
    | 'cash_flow'
    | 'project_reports'
    | 'expense_reports'
    | 'tax_reports'
    | 'tds'
    | 'trial_balance'
    | 'general_ledger'
    | 'accounts'
    | 'tax_codes'
    | 'categories'
    | 'dimensions'
    | 'templates'
    | 'financial_years'
    | 'import';
}

export interface CompanyNavGroup {
  id: NavGroupId;
  title: string;
  subtitle?: string;
  defaultOpen: boolean;
  items: CompanyNavItem[];
}

export interface WorkspaceTab {
  label: string;
  path: string;
  /** Optional exact/prefix override when matching routes. */
  exact?: boolean;
  /** Optional visual group caption for large workspaces (e.g. Settings). */
  groupLabel?: string;
  tooltip?: string;
  visible?: (company: CompanySummary) => boolean;
}

export interface WorkspaceDefinition {
  id: string;
  label: string;
  tabs: WorkspaceTab[];
}

export interface QuickJumpPage {
  id: string;
  label: string;
  section: string;
  to: string;
  keywords: string[];
}

export interface QuickCreateAction {
  id: string;
  label: string;
  description: string;
  to: string;
}

/**
 * Both Owner and Accountant have full operational visibility across all accounting, project,
 * reporting, and company settings modules.
 */
export function isAccountingRole(role: CompanyRole | null): boolean {
  void role;
  return true;
}

function relativeCompanyPath(pathname: string, companyId: string): string | null {
  const prefix = `/c/${companyId}/`;
  if (!pathname.startsWith(prefix)) return null;
  return pathname.slice(prefix.length);
}

export function matchRelativePath(rel: string | null, target: string, exact = false): boolean {
  if (rel === null) return false;
  if (target === 'banking') {
    if (rel === 'banking') return true;
    if (rel.startsWith('banking/') && !rel.startsWith('banking/cheques')) return true;
    return false;
  }
  if (exact) return rel === target;
  return rel === target || rel.startsWith(`${target}/`);
}

export function companyNavItemMatches(
  item: CompanyNavItem,
  pathname: string,
  companyId: string,
): boolean {
  const rel = relativeCompanyPath(pathname, companyId);
  if (rel === null) return false;
  if (matchRelativePath(rel, item.path)) return true;
  return (item.matchPaths ?? []).some((candidate) => matchRelativePath(rel, candidate));
}

export function getCompanyNavGroups(company: CompanySummary): CompanyNavGroup[] {
  const role = company.role;
  const canViewAccounting = can(role, 'accounting', 'view');
  const canViewProjects = can(role, 'projects', 'view');
  const accountingRole = isAccountingRole(role);

  const workspaceItems: CompanyNavItem[] = [
    {
      id: 'overview',
      label: 'Overview',
      path: 'overview',
      keywords: ['dashboard', 'home', 'summary', 'start', 'today', 'kpis'],
      iconKey: 'overview' as const,
    },
    ...(canViewProjects
      ? [
          {
            id: 'projects',
            label: 'Projects',
            path: 'projects',
            keywords: ['sites', 'sub-sites', 'attendance', 'materials', 'equipment'],
            iconKey: 'projects' as const,
          },
        ]
      : []),
    ...(canViewAccounting
      ? [
          {
            id: 'contacts',
            label: 'Contacts',
            path: 'parties',
            keywords: ['parties', 'clients', 'customers', 'suppliers', 'contractors', 'employees'],
            iconKey: 'contacts' as const,
          },
        ]
      : []),
  ];

  const operationsItems: CompanyNavItem[] = [
    ...(canViewAccounting
      ? [
          {
            id: 'purchases',
            label: 'Purchases',
            path: 'bills',
            matchPaths: ['bills', 'payments', 'payables', 'recurring-bills', 'retention-payable'],
            keywords: [
              'purchase bills',
              'supplier bills',
              'payments made',
              'supplier payments',
              'unpaid bills',
              'payables',
              'recurring',
              'retention',
              'held-back',
            ],
            iconKey: 'purchases' as const,
          },
          {
            id: 'sales',
            label: 'Sales',
            path: 'invoices',
            matchPaths: ['invoices', 'receipts', 'billable-costs', 'netting'],
            keywords: [
              'client invoices',
              'customer invoices',
              'money received',
              'customer receipts',
              'costs to bill client',
              'billable costs',
              'adjust mutual balances',
              'party netting',
            ],
            iconKey: 'sales' as const,
          },
          {
            id: 'receivable-payable',
            label: 'Receivable & Payable',
            path: 'receivable-payable',
            keywords: [
              'receivable',
              'payable',
              'receivables',
              'payables',
              'client dues',
              'supplier dues',
              'labour',
              'contractor',
              'outstanding',
              'to get',
              'to pay',
            ],
            iconKey: 'receivable_payable' as const,
          },
          {
            id: 'expenses',
            label: 'Expenses',
            path: 'expenses',
            matchPaths: ['expenses', 'claims', 'employee-advances', 'reimbursements', 'petty-cash'],
            keywords: [
              'office expenses',
              'travel & site claims',
              'tada',
              'ta/da',
              'advances',
              'reimbursements',
              'petty cash',
            ],
            iconKey: 'expenses' as const,
          },
          {
            id: 'banking',
            label: 'Banking',
            path: 'banking',
            matchPaths: ['banking', 'cash-position', 'banking/cheques'],
            keywords: ['cash & bank', 'accounts', 'cash position', 'cheques', 'reconciliation'],
            iconKey: 'banking' as const,
          },
          {
            id: 'vouchers',
            label: 'Money In / Out & Journals',
            path: 'vouchers',
            keywords: ['vouchers', 'journal', 'contra', 'receipt', 'payment'],
            iconKey: 'vouchers' as const,
          },
        ]
      : []),
  ];

  const reportItems: CompanyNavItem[] = canViewAccounting
    ? [
        {
          id: 'ageing',
          label: 'Overdue & Pending',
          path: 'ageing',
          keywords: ['ageing', 'receivables', 'payables', 'overdue'],
          iconKey: 'ageing' as const,
        },
        {
          id: 'profit-and-loss',
          label: 'Profit & Loss',
          path: 'profit-and-loss',
          keywords: ['p&l', 'income', 'expenses', 'profit'],
          iconKey: 'profit_loss' as const,
        },
        ...(accountingRole
          ? [
              {
                id: 'balance-sheet',
                label: 'Balance Sheet',
                path: 'balance-sheet',
                keywords: ['assets', 'liabilities', 'equity'],
                iconKey: 'balance_sheet' as const,
              },
            ]
          : []),
        {
          id: 'cash-flow',
          label: 'Cash Flow',
          path: 'cash-flow',
          keywords: ['operating', 'investing', 'financing'],
          iconKey: 'cash_flow' as const,
        },
        ...(canViewProjects
          ? [
              {
                id: 'project-reports',
                label: 'Project Reports',
                path: 'project-reports',
                keywords: ['profitability', 'budget', 'costs', 'sites'],
                iconKey: 'project_reports' as const,
              },
            ]
          : []),
        {
          id: 'expense-reports',
          label: 'Expense Reports',
          path: 'expense-reports',
          keywords: ['claims', 'advances', 'petty cash'],
          iconKey: 'expense_reports' as const,
        },
        ...(accountingRole
          ? [
              // Tax Reports & TDS hidden — tax features disabled
              // {
              //   id: 'tax-reports',
              //   label: 'Tax Reports',
              //   path: 'tax-reports',
              //   keywords: ['gst', 'itc', 'claimable gst', 'tds'],
              //   iconKey: 'tax_reports' as const,
              // },
              // {
              //   id: 'tds',
              //   label: 'TDS & Summaries',
              //   path: 'tds',
              //   keywords: ['194c', '194j', '194i', 'withholding'],
              //   iconKey: 'tds' as const,
              // },
              {
                id: 'trial-balance',
                label: 'Trial Balance',
                path: 'trial-balance',
                keywords: ['debits', 'credits', 'tb'],
                iconKey: 'trial_balance' as const,
              },
              {
                id: 'general-ledger',
                label: 'General Ledger',
                path: 'general-ledger',
                keywords: ['gl', 'account history', 'ledger statement'],
                iconKey: 'general_ledger' as const,
              },
            ]
          : []),
      ]
    : [];

  const settingsItems: CompanyNavItem[] =
    canViewAccounting && accountingRole
      ? [
          {
            id: 'accounts',
            label: 'Accounts',
            path: 'chart',
            matchPaths: ['chart', 'ledgers'],
            keywords: ['chart of accounts', 'ledgers', 'groups'],
            iconKey: 'accounts' as const,
          },
          // Tax Codes hidden — tax features disabled
          // {
          //   id: 'tax-codes',
          //   label: 'Tax Codes',
          //   path: 'tax-codes',
          //   keywords: ['gst', 'cgst', 'sgst', 'igst', 'rates'],
          //   iconKey: 'tax_codes' as const,
          // },
          {
            id: 'categories-policies',
            label: 'Categories & Policies',
            path: 'expense-categories',
            matchPaths: ['expense-categories', 'tada-grades', 'expense-policies'],
            keywords: ['expense categories', 'travel grades', 'tada grades', 'policies'],
            iconKey: 'categories' as const,
          },
          {
            id: 'dimensions',
            label: 'Extra Tracking Tags',
            path: 'dimensions',
            keywords: ['cost dimensions', 'department', 'cost code', 'cost centre'],
            iconKey: 'dimensions' as const,
          },
          {
            id: 'numbering-templates',
            label: 'Numbering & Templates',
            path: 'voucher-numbering',
            matchPaths: ['voucher-numbering', 'document-templates'],
            keywords: ['voucher numbering', 'templates'],
            iconKey: 'templates' as const,
          },
          {
            id: 'financial-years-lock',
            label: 'Financial Years & Lock',
            path: 'financial-years',
            matchPaths: ['financial-years', 'opening-balances', 'period-close'],
            keywords: ['starting balances', 'opening balances', 'month-end lock', 'period close'],
            iconKey: 'financial_years' as const,
          },
          {
            id: 'import-migration',
            label: 'Import & Migration',
            path:
              can(role, 'accounting', 'create') || can(role, 'projects', 'create')
                ? 'import'
                : 'migration',
            matchPaths: ['import', 'migration'],
            keywords: ['bulk import', 'data migration', 'tally', 'excel'],
            iconKey: 'import' as const,
          },
        ]
      : [];

  const groups: CompanyNavGroup[] = [
    { id: 'workspace', title: 'Workspace', defaultOpen: true, items: workspaceItems },
    { id: 'operations', title: 'Daily Operations', defaultOpen: true, items: operationsItems },
    {
      id: 'reports',
      title: 'Reports',
      subtitle: 'Monthly business & CA statements',
      defaultOpen: false,
      items: reportItems,
    },
    {
      id: 'settings',
      title: 'Settings & Setup',
      subtitle: 'One-time & CA configuration',
      defaultOpen: false,
      items: settingsItems,
    },
  ];

  return groups.filter((group) => group.items.length > 0);
}

const WORKSPACES: WorkspaceDefinition[] = [
  {
    id: 'purchases',
    label: 'Purchases',
    tabs: [
      { label: 'Purchase Bills', path: 'bills' },
      { label: 'Payments Made', path: 'payments' },
      { label: 'Unpaid Bills', path: 'payables' },
      { label: 'Recurring', path: 'recurring-bills' },
      {
        label: 'Held-back (Retention)',
        path: 'retention-payable',
        tooltip: 'Money temporarily held back from contractors until work is verified',
      },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    tabs: [
      { label: 'Client Invoices', path: 'invoices' },
      { label: 'Money Received', path: 'receipts' },
      {
        label: 'Costs to Bill Client',
        path: 'billable-costs',
        tooltip: 'Project expenses marked as chargeable back to the client',
      },
      {
        label: 'Adjust Mutual Balances',
        path: 'netting',
        tooltip: 'CA / Accountant tool: offset bills and invoices for the same contact',
      },
    ],
  },
  {
    id: 'expenses',
    label: 'Expenses',
    tabs: [
      { label: 'Office Expenses', path: 'expenses' },
      { label: 'Travel & Site Claims', path: 'claims' },
      { label: 'Advances', path: 'employee-advances' },
      { label: 'Reimbursements', path: 'reimbursements' },
      { label: 'Petty Cash', path: 'petty-cash' },
    ],
  },
  {
    id: 'banking',
    label: 'Banking',
    tabs: [
      { label: 'Accounts', path: 'banking' },
      { label: 'Cash Position', path: 'cash-position' },
      { label: 'Cheques', path: 'banking/cheques', exact: true },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    tabs: [
      {
        label: 'Overdue & Pending',
        path: 'ageing',
      },
      {
        label: 'Profit & Loss',
        path: 'profit-and-loss',
      },
      {
        label: 'Balance Sheet',
        path: 'balance-sheet',
        visible: (c) => isAccountingRole(c.role),
      },
      {
        label: 'Cash Flow',
        path: 'cash-flow',
      },
      {
        label: 'Project Reports',
        path: 'project-reports',
        visible: (c) => can(c.role, 'projects', 'view'),
      },
      {
        label: 'Expense Reports',
        path: 'expense-reports',
      },
      // Tax Reports & TDS hidden — tax features disabled
      // {
      //   label: 'Tax Reports',
      //   path: 'tax-reports',
      //   visible: (c) => isAccountingRole(c.role),
      // },
      // {
      //   label: 'TDS & Summaries',
      //   path: 'tds',
      //   visible: (c) => isAccountingRole(c.role),
      // },
      {
        label: 'Trial Balance',
        path: 'trial-balance',
        tooltip: 'CA / Accountant report: debit & credit balance totals for every account',
        visible: (c) => isAccountingRole(c.role),
      },
      {
        label: 'General Ledger',
        path: 'general-ledger',
        tooltip: 'CA / Accountant report: full transaction history for a single account',
        visible: (c) => isAccountingRole(c.role),
      },
    ],
  },
  {
    id: 'settings',
    label: 'Settings & Setup',
    tabs: [
      {
        label: 'Month-End Lock',
        path: 'period-close',
        groupLabel: 'Monthly controls',
        tooltip: 'Lock a finished month so old entries cannot be changed by mistake',
      },
      {
        label: 'Financial Years',
        path: 'financial-years',
        groupLabel: 'Monthly controls',
      },
      { label: 'Accounts', path: 'chart', groupLabel: 'Accounts & setup' },
      { label: 'All Accounts', path: 'ledgers', groupLabel: 'Accounts & setup' },
      // Tax Codes hidden — tax features disabled
      // { label: 'Tax Codes', path: 'tax-codes', groupLabel: 'Accounts & setup' },
      { label: 'Categories', path: 'expense-categories', groupLabel: 'Accounts & setup' },
      { label: 'Travel Grades', path: 'tada-grades', groupLabel: 'Accounts & setup' },
      { label: 'Policies', path: 'expense-policies', groupLabel: 'Accounts & setup' },
      {
        label: 'Extra Tracking Tags',
        path: 'dimensions',
        groupLabel: 'Accounts & setup',
        tooltip: 'Optional tags like Department, Cost Code, and Cost Centre (hidden until enabled)',
      },
      { label: 'Numbering', path: 'voucher-numbering', groupLabel: 'Accounts & setup' },
      { label: 'Templates', path: 'document-templates', groupLabel: 'Accounts & setup' },
      {
        label: 'Starting Balances',
        path: 'opening-balances',
        groupLabel: 'Accounts & setup',
        tooltip: 'Opening balances from before you started using this app',
      },
      {
        label: 'Bulk Import',
        path: 'import',
        groupLabel: 'Accounts & setup',
        visible: (c) => can(c.role, 'accounting', 'create') || can(c.role, 'projects', 'create'),
      },
      {
        label: 'Data Migration',
        path: 'migration',
        groupLabel: 'Accounts & setup',
        tooltip: 'CA / Setup tool: bring historical data from Tally XML or Excel',
      },
    ],
  },
];

export function findWorkspaceForPath(
  pathname: string,
  company: CompanySummary,
): { workspace: WorkspaceDefinition; activeTab: string; visibleTabs: WorkspaceTab[] } | null {
  const rel = relativeCompanyPath(pathname, company.id);
  if (rel === null) return null;

  for (const workspace of WORKSPACES) {
    if (workspace.id === 'settings' && !isAccountingRole(company.role)) {
      continue;
    }
    const visibleTabs = workspace.tabs.filter((tab) => !tab.visible || tab.visible(company));
    // Match longer paths first (e.g. `banking/cheques` before `banking`).
    const sorted = [...visibleTabs].sort((a, b) => b.path.length - a.path.length);
    const matched = sorted.find((tab) => matchRelativePath(rel, tab.path, tab.exact));
    if (matched) {
      return { workspace, activeTab: matched.path, visibleTabs };
    }
  }
  return null;
}

export function getQuickCreateActions(company: CompanySummary): QuickCreateAction[] {
  const actions: QuickCreateAction[] = [];
  const base = `/c/${company.id}`;

  if (can(company.role, 'accounting', 'create')) {
    actions.push(
      {
        id: 'new-bill',
        label: 'Purchase Bill',
        description: 'Bill received from a supplier or contractor',
        to: `${base}/bills/new`,
      },
      {
        id: 'new-invoice',
        label: 'Client Invoice',
        description: 'Bill a client for project work or milestones',
        to: `${base}/invoices/new`,
      },
      {
        id: 'new-expense',
        label: 'Office Expense',
        description: 'Quick daily cost like fuel, tea, or electricity',
        to: `${base}/expenses/new`,
      },
      {
        id: 'new-claim',
        label: 'Travel & Site Claim',
        description: 'Staff out-of-pocket travel or site allowance',
        to: `${base}/claims/new`,
      },
      {
        id: 'new-payment',
        label: 'Payment Made',
        description: 'Record money paid against a supplier bill',
        to: `${base}/payments/new`,
      },
      {
        id: 'new-receipt',
        label: 'Money Received',
        description: 'Record money received from a client',
        to: `${base}/receipts/new`,
      },
      {
        id: 'new-voucher',
        label: 'Money In / Out & Journal',
        description: 'Direct cash/bank entry or accounting journal',
        to: `${base}/vouchers/new`,
      },
      {
        id: 'new-contact',
        label: 'Contact',
        description: 'Add a client, supplier, contractor, or employee',
        to: `${base}/parties/new`,
      },
    );
  }
  if (can(company.role, 'projects', 'create')) {
    actions.push({
      id: 'new-project',
      label: 'Project',
      description: 'Start a new construction project or site budget',
      to: `${base}/projects?new=1`,
    });
  }
  return actions;
}

export function getQuickJumpPages(
  session: SessionInfo | undefined,
  companies: readonly CompanySummary[],
  current: CompanySummary | undefined,
): QuickJumpPage[] {
  const pages: QuickJumpPage[] = [];

  if (current) {
    const base = `/c/${current.id}`;
    const navGroups = getCompanyNavGroups(current);

    for (const group of navGroups) {
      for (const item of group.items) {
        pages.push({
          id: `nav-${item.id}`,
          label: item.label,
          section: group.title,
          to: `${base}/${item.path}`,
          keywords: [...(item.keywords ?? []), group.title],
        });
      }
    }

    // Also include individual workspace tabs so Ctrl+K can jump directly to any tab.
    for (const workspace of WORKSPACES) {
      if (workspace.id === 'settings' && !isAccountingRole(current.role)) continue;
      if (!can(current.role, 'accounting', 'view')) continue;
      for (const tab of workspace.tabs) {
        if (tab.visible && !tab.visible(current)) continue;
        const to = `${base}/${tab.path}`;
        if (!pages.some((p) => p.to === to)) {
          pages.push({
            id: `tab-${workspace.id}-${tab.path}`,
            label: tab.label,
            section: workspace.label,
            to,
            keywords: [workspace.label, tab.path],
          });
        }
      }
    }

    if (can(current.role, 'accounting', 'view')) {
      pages.push(
        {
          id: 'rp-receivable',
          label: 'Receivable & Payable — Receivable',
          section: 'Daily Operations',
          to: `${base}/receivable-payable?tab=receivable`,
          keywords: ['receivable', 'clients', 'to collect', 'to get'],
        },
        {
          id: 'rp-payable',
          label: 'Receivable & Payable — Payable',
          section: 'Daily Operations',
          to: `${base}/receivable-payable?tab=payable`,
          keywords: ['payable', 'labour', 'supplier', 'contractor', 'employee', 'to pay'],
        },
        {
          id: 'contacts-clients',
          label: 'Contacts — Clients',
          section: 'Contacts',
          to: `${base}/parties?tab=clients`,
          keywords: ['clients', 'customers', 'parties'],
        },
        {
          id: 'contacts-suppliers',
          label: 'Contacts — Suppliers & Contractors',
          section: 'Contacts',
          to: `${base}/parties?tab=suppliers`,
          keywords: ['suppliers', 'contractors', 'vendors', 'parties'],
        },
        {
          id: 'contacts-employees',
          label: 'Contacts — Employees',
          section: 'Contacts',
          to: `${base}/parties?tab=employees`,
          keywords: ['employees', 'staff', 'parties'],
        },
      );
    }

    for (const action of getQuickCreateActions(current)) {
      pages.push({
        id: `create-${action.id}`,
        label: `New ${action.label}`,
        section: 'Quick Create',
        to: action.to,
        keywords: ['new', 'create', 'add', action.label],
      });
    }
  }

  if (session) {
    pages.push({
      id: 'group-home',
      label: 'Home',
      section: 'Group',
      to: '/home',
      keywords: ['companies', 'start'],
    });
    if (session.user.isOwner) {
      pages.push(
        {
          id: 'group-owner-dashboard',
          label: 'Owner Dashboard',
          section: 'Group',
          to: '/owner-dashboard',
          keywords: ['owner', 'overview', 'kpi'],
        },
        {
          id: 'group-companies',
          label: 'Companies',
          section: 'Group',
          to: '/companies',
          keywords: ['company profiles'],
        },
        {
          id: 'group-cash-position',
          label: 'Group Cash Position',
          section: 'Group',
          to: '/cash-position',
          keywords: ['cash', 'bank'],
        },
        {
          id: 'group-consolidation',
          label: 'Consolidated Reports',
          section: 'Group',
          to: '/group/consolidation',
          keywords: ['eliminations', 'group p&l', 'balance sheet'],
        },
      );
    }
    if (session.user.isOwner) {
      pages.push({
        id: 'group-users',
        label: 'Users',
        section: 'Group',
        to: '/users',
        keywords: ['roles', 'invite'],
      });
    }
    pages.push({
      id: 'group-help',
      label: 'Help Centre',
      section: 'Group',
      to: current ? `/help?companyId=${current.id}` : '/help',
      keywords: ['guides', 'manual'],
    });
  }

  return pages;
}
