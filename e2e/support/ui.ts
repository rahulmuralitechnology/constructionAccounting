import type { APIRequestContext, Page } from '@playwright/test';
import { expect } from '@playwright/test';
import type { Ledger, LedgerGroup } from '@ledgerworks/domain';
import { DEPLOY_URL, type TestUser } from './deployment';

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Waits until login lands on either `/home` (`Welcome, ...`) or a single-company workspace
 * (`/c/:companyId/overview`, where `Side navigation` is visible).
 */
export async function waitForSignedIn(page: Page): Promise<void> {
  await expect(
    page
      .getByRole('heading', { level: 1, name: /^Welcome/ })
      .or(page.getByRole('button', { name: 'Global search' }))
      .or(page.getByRole('navigation', { name: 'Side navigation' }))
      .first(),
  ).toBeVisible({ timeout: 20_000 });
}

export async function signInUi(page: Page, user: TestUser): Promise<void> {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await waitForSignedIn(page);
}

/** Ensures the user is on `/home` (`Welcome, ...`), navigating via `Back to home` or `Group -> Home` if needed. */
export async function openHome(page: Page): Promise<void> {
  const welcome = page.getByRole('heading', { level: 1, name: /^Welcome/ });
  if (await welcome.isVisible()) return;
  if (/\/home(?:[?#]|$)/.test(page.url())) {
    await expect(welcome).toBeVisible({ timeout: 20_000 });
    return;
  }

  const backToHome = page
    .getByRole('link', { name: 'Back to home' })
    .or(page.getByRole('button', { name: 'Back to home' }))
    .first();
  if (await backToHome.isVisible()) {
    await backToHome.click();
  } else {
    await openSideNavItem(page, 'Group', 'Home');
  }
  await expect(welcome).toBeVisible({ timeout: 20_000 });
}

export async function signOutUi(page: Page): Promise<void> {
  const signOutBtn = page.getByRole('button', { name: 'Sign out', exact: true });
  if (!(await signOutBtn.isVisible())) {
    await openHome(page);
  }
  await signOutBtn.click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
}

/** Opens a company workspace whether single-company auto-redirect already opened it or `/home` shows cards. */
export async function openCompanyCard(
  page: Page,
  company: { id: string; legalName: string },
): Promise<void> {
  if (page.url().includes(`/c/${company.id}/`)) {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    return;
  }
  const nav = page.getByRole('navigation', { name: 'Side navigation' });
  const backToHome = page
    .getByRole('link', { name: 'Back to home' })
    .or(page.getByRole('button', { name: 'Back to home' }))
    .first();
  if ((await nav.isVisible()) || (await backToHome.isVisible())) {
    await openHome(page);
  }
  await page
    .getByLabel('Your companies')
    .getByRole('button', { name: new RegExp(escapeRegex(company.legalName)) })
    .click();
  await expect(page).toHaveURL(new RegExp(`/c/${escapeRegex(company.id)}/`));
}

/** Expands a collapsible section in `Side navigation` (if collapsed) and clicks the target link. */
export async function openSideNavItem(
  page: Page,
  groupTitle: string,
  linkName: string | RegExp,
): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Side navigation' });
  if (!(await nav.isVisible())) {
    const menuBtn = page.getByRole('button', { name: /^Open navigation/i });
    if (await menuBtn.first().isVisible()) {
      await menuBtn.first().click();
    }
  }
  await expect(nav).toBeVisible();
  const toggle = nav.getByRole('button', { name: groupTitle, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
  }
  const link =
    typeof linkName === 'string'
      ? nav.getByRole('link', { name: linkName, exact: true })
      : nav.getByRole('link', { name: linkName });
  await link.click();
}

export async function openWorkspaceTab(page: Page, tabName: string | RegExp): Promise<void> {
  const tab =
    typeof tabName === 'string'
      ? page.getByRole('tab', { name: tabName, exact: true })
      : page.getByRole('tab', { name: tabName });
  if ((await tab.getAttribute('aria-selected')) !== 'true') {
    await tab.click();
  }
}

const SECTION_ROUTES: Record<
  string,
  { group: string; link: string; tab?: string; heading: string | RegExp }
> = {
  Overview: { group: 'Workspace', link: 'Overview', heading: 'Overview' },
  Projects: { group: 'Workspace', link: 'Projects', heading: 'Projects' },
  Approvals: { group: 'Workspace', link: 'Approvals', heading: 'Approvals' },
  Contacts: { group: 'Workspace', link: 'Contacts', heading: 'Contacts' },
  Parties: { group: 'Workspace', link: 'Contacts', heading: 'Contacts' },
  'Purchase Bills': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Purchase Bills',
    heading: 'Purchase Bills',
  },
  'Supplier bills': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Purchase Bills',
    heading: 'Purchase Bills',
  },
  'Payments Made': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Payments Made',
    heading: 'Payments Made',
  },
  'Supplier payments': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Payments Made',
    heading: 'Payments Made',
  },
  'Unpaid Bills': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Unpaid Bills',
    heading: 'Unpaid Bills',
  },
  Payables: {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Unpaid Bills',
    heading: 'Unpaid Bills',
  },
  'Recurring bills': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Recurring',
    heading: 'Recurring bills',
  },
  'Held-back (Retention)': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Held-back (Retention)',
    heading: 'Held-back (Retention)',
  },
  'Retention payable': {
    group: 'Daily Operations',
    link: 'Purchases',
    tab: 'Held-back (Retention)',
    heading: 'Held-back (Retention)',
  },
  'Client Invoices': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Client Invoices',
    heading: 'Client Invoices',
  },
  'Money Received': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Money Received',
    heading: 'Money Received',
  },
  'Customer receipts': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Money Received',
    heading: 'Money Received',
  },
  'Costs to Bill Client': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Costs to Bill Client',
    heading: 'Costs to Bill Client',
  },
  'Billable costs': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Costs to Bill Client',
    heading: 'Costs to Bill Client',
  },
  'Adjust Mutual Balances': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Adjust Mutual Balances',
    heading: 'Adjust Mutual Balances',
  },
  'Party netting': {
    group: 'Daily Operations',
    link: 'Sales',
    tab: 'Adjust Mutual Balances',
    heading: 'Adjust Mutual Balances',
  },
  'Office Expenses': {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Office Expenses',
    heading: 'Office Expenses',
  },
  'Travel & Site Claims': {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Travel & Site Claims',
    heading: 'Travel & Site Claims',
  },
  'TA/DA claims': {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Travel & Site Claims',
    heading: 'Travel & Site Claims',
  },
  Advances: {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Advances',
    heading: 'Employee advances',
  },
  'Employee advances': {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Advances',
    heading: 'Employee advances',
  },
  Reimbursements: {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Reimbursements',
    heading: 'Employee reimbursements',
  },
  'Petty cash': {
    group: 'Daily Operations',
    link: 'Expenses',
    tab: 'Petty Cash',
    heading: 'Petty cash',
  },
  'Bank accounts': {
    group: 'Daily Operations',
    link: 'Banking',
    tab: 'Accounts',
    heading: 'Cash & Bank Accounts',
  },
  'Cash & bank': {
    group: 'Daily Operations',
    link: 'Banking',
    tab: 'Accounts',
    heading: 'Cash & Bank Accounts',
  },
  'Cash Position': {
    group: 'Daily Operations',
    link: 'Banking',
    tab: 'Cash Position',
    heading: 'Cash Position',
  },
  Cheques: {
    group: 'Daily Operations',
    link: 'Banking',
    tab: 'Cheques',
    heading: 'Cheques',
  },
  Vouchers: {
    group: 'Daily Operations',
    link: 'Money In / Out & Journals',
    heading: 'Money In / Out & Journals',
  },
  'Money In / Out & Journals': {
    group: 'Daily Operations',
    link: 'Money In / Out & Journals',
    heading: 'Money In / Out & Journals',
  },
  'Overdue & Pending': {
    group: 'Reports',
    link: 'Overdue & Pending',
    heading: 'Overdue & Pending',
  },
  'Profit & Loss': { group: 'Reports', link: 'Profit & Loss', heading: 'Profit & Loss' },
  'Balance Sheet': { group: 'Reports', link: 'Balance Sheet', heading: 'Balance Sheet' },
  'Cash Flow': { group: 'Reports', link: 'Cash Flow', heading: 'Cash Flow' },
  'Project Reports': { group: 'Reports', link: 'Project Reports', heading: 'Project Reports' },
  'Expense Reports': {
    group: 'Reports',
    link: 'Expense Reports',
    heading: 'Expense and advance reports',
  },
  'Tax Reports': {
    group: 'Reports',
    link: 'Tax Reports',
    heading: /Tax Reports/,
  },
  'TDS & Summaries': { group: 'Reports', link: 'TDS & Summaries', heading: 'TDS & Summaries' },
  'Trial Balance': { group: 'Reports', link: 'Trial Balance', heading: 'Trial Balance' },
  'General Ledger': { group: 'Reports', link: 'General Ledger', heading: 'General Ledger' },
  Accounts: { group: 'Settings & Setup', link: 'Accounts', heading: 'Accounts' },
  'Chart of accounts': { group: 'Settings & Setup', link: 'Accounts', heading: 'Accounts' },
  Ledgers: {
    group: 'Settings & Setup',
    link: 'Accounts',
    tab: 'All Accounts',
    heading: 'All Accounts',
  },
  'All Accounts': {
    group: 'Settings & Setup',
    link: 'Accounts',
    tab: 'All Accounts',
    heading: 'All Accounts',
  },
  'Tax codes': { group: 'Settings & Setup', link: 'Tax Codes', heading: 'Tax codes' },
  'Expense categories': {
    group: 'Settings & Setup',
    link: 'Categories & Policies',
    tab: 'Categories',
    heading: 'Expense categories',
  },
  'Travel Grades': {
    group: 'Settings & Setup',
    link: 'Categories & Policies',
    tab: 'Travel Grades',
    heading: 'Travel Grades',
  },
  'Expense policies': {
    group: 'Settings & Setup',
    link: 'Categories & Policies',
    tab: 'Policies',
    heading: 'Expense policies',
  },
  'Extra Tracking Tags': {
    group: 'Settings & Setup',
    link: 'Extra Tracking Tags',
    heading: 'Extra Tracking Tags',
  },
  'Cost dimensions': {
    group: 'Settings & Setup',
    link: 'Extra Tracking Tags',
    heading: 'Extra Tracking Tags',
  },
  'Voucher numbering': {
    group: 'Settings & Setup',
    link: 'Numbering & Workflows',
    tab: 'Numbering',
    heading: 'Voucher numbering',
  },
  'Approval workflows': {
    group: 'Settings & Setup',
    link: 'Numbering & Workflows',
    tab: 'Approval Workflows',
    heading: 'Approval workflows',
  },
  'Document templates': {
    group: 'Settings & Setup',
    link: 'Numbering & Workflows',
    tab: 'Templates',
    heading: 'Document templates',
  },
  'Financial years': {
    group: 'Settings & Setup',
    link: 'Financial Years & Lock',
    tab: 'Financial Years',
    heading: 'Financial years',
  },
  'Starting Balances': {
    group: 'Settings & Setup',
    link: 'Financial Years & Lock',
    tab: 'Starting Balances',
    heading: 'Starting Balances',
  },
  'Opening balances': {
    group: 'Settings & Setup',
    link: 'Financial Years & Lock',
    tab: 'Starting Balances',
    heading: 'Starting Balances',
  },
  'Month-End Lock': {
    group: 'Settings & Setup',
    link: 'Financial Years & Lock',
    tab: 'Month-End Lock',
    heading: 'Month-End Lock',
  },
  'Period close': {
    group: 'Settings & Setup',
    link: 'Financial Years & Lock',
    tab: 'Month-End Lock',
    heading: 'Month-End Lock',
  },
  'Bulk import': {
    group: 'Settings & Setup',
    link: 'Import & Migration',
    tab: 'Bulk Import',
    heading: 'Bulk import',
  },
  'Data migration': {
    group: 'Settings & Setup',
    link: 'Import & Migration',
    tab: 'Data Migration',
    heading: 'Data migration',
  },
};

const SECTION_ROUTES_LOWER = Object.fromEntries(
  Object.entries(SECTION_ROUTES).map(([key, value]) => [key.toLowerCase(), value]),
);

/** Opens a company workspace (if not already inside it) and navigates to any consolidated section/tab. */
export async function openCompanySection(
  page: Page,
  company: { id: string; legalName: string },
  section: string,
): Promise<void> {
  const entry = SECTION_ROUTES[section] ?? SECTION_ROUTES_LOWER[section.toLowerCase()];
  if (!entry) {
    throw new Error(`Unknown Phase 9 company section "${section}". Add it to SECTION_ROUTES.`);
  }
  await openCompanyCard(page, company);
  await openSideNavItem(page, entry.group, entry.link);
  if (entry.tab) {
    await openWorkspaceTab(page, entry.tab);
  }
  await expect(page.getByRole('heading', { level: 1, name: entry.heading })).toBeVisible();
}

/**
 * Returns an existing ledger with the given name in the company (created automatically by
 * the Phase 9 Indian construction company template) or creates it if absent.
 */
export async function ensureLedgerViaApi(
  api: APIRequestContext,
  companyId: string,
  name: string,
  payload: { groupId?: string; groupName?: string; nature?: string; requiresProject?: boolean } = {},
): Promise<Ledger> {
  const listRes = await api.get(`${DEPLOY_URL}/api/c/${companyId}/ledgers`);
  expect(listRes.ok(), await listRes.text()).toBe(true);
  const existing = ((await listRes.json()) as Ledger[]).find(
    (l) => l.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing) return existing;

  let groupId = payload.groupId;
  if (!groupId && payload.groupName) {
    const groupsRes = await api.get(`${DEPLOY_URL}/api/c/${companyId}/ledger-groups`);
    expect(groupsRes.ok(), await groupsRes.text()).toBe(true);
    const groups = (await groupsRes.json()) as LedgerGroup[];
    const match = groups.find((g) => g.name.toLowerCase() === payload.groupName!.toLowerCase());
    groupId = match?.id;
  }

  const createRes = await api.post(`${DEPLOY_URL}/api/c/${companyId}/ledgers`, {
    data: {
      name,
      ...(groupId ? { groupId } : {}),
      ...(payload.nature ? { nature: payload.nature } : {}),
      ...(payload.requiresProject !== undefined
        ? { requiresProject: payload.requiresProject }
        : {}),
    },
  });
  expect(createRes.status(), await createRes.text()).toBe(201);
  return (await createRes.json()) as Ledger;
}

/** Expands a collapsed MUI Accordion by its summary heading if not already expanded and waits for its transition. */
export async function expandAccordion(
  page: Page,
  heading: string | RegExp,
): Promise<void> {
  const button = page.getByRole('button', { name: heading });
  if ((await button.getAttribute('aria-expanded')) !== 'true') {
    await button.click();
  }
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  const accordion = button.locator('xpath=ancestor::div[contains(@class, "MuiAccordion-root")][1]');
  await expect(accordion.locator('.MuiCollapse-entered').first()).toBeVisible();
}

/** Opens the Approval review drawer for an inbox row (avoiding column 0 checkbox) and navigates to the full document page. */
export async function openApprovalDocumentFromInbox(
  page: Page,
  rowMatcher: RegExp,
  clickText: string | RegExp,
): Promise<void> {
  const row = page.getByRole('grid', { name: 'Approval inbox' }).getByRole('row', { name: rowMatcher });
  await row.getByText(clickText).first().click();
  const drawer = page.getByRole('region', { name: 'Approval review drawer' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('link', { name: 'Open full document page' }).click();
  await expect(drawer).toHaveCount(0);
}
