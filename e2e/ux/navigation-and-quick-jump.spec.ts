import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  todayInIndia,
  type Company,
  type FinancialYear,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page
      .getByRole('heading', { level: 1, name: /^Welcome/ })
      .or(page.getByRole('navigation', { name: 'Side navigation' })),
  ).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  const side = page.getByRole('navigation', { name: 'Side navigation' });
  if (await side.isVisible()) return;
  await page
    .getByLabel('Your companies')
    .getByRole('button', { name: new RegExp(company.legalName) })
    .click();
  await expect(side).toBeVisible();
}

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { origin: DEPLOY_URL },
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

test.describe('F9.01 Consolidated tabbed workspaces, unified terminology and quick jump', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let company: Company;
  let postedBillNumber: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('ux-nav-owner', { owner: true });
    accountant = createUser('ux-nav-acct');
    const api = await loginApi(playwright, owner);
    company = await createCompanyViaApi(api, 'UX Navigation');
    grantCompany(accountant.email, company.code, 'accountant');
    const acctApi = await loginApi(playwright, accountant);

    const yearsRes = await api.get(`/api/c/${company.id}/financial-years`);
    expect(yearsRes.ok()).toBe(true);
    const years = (await yearsRes.json()) as FinancialYear[];
    const fy = currentPeriod(years, todayInIndia())?.year ?? years[0]!;
    const docDate = fy.periods[0]?.startDate ?? todayInIndia();

    const createLedger = async (name: string, nature: string) => {
      const res = await api.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const apLedger = await createLedger('Trade Payables', 'liability');
    const expLedger = await createLedger('Cement Expense', 'expense');
    const supRes = await api.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: `SUP-${randomDigits(4)}`,
        name: 'Shree Cement Works',
        type: 'supplier',
        stateCode: '27',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    const supplier = (await supRes.json()) as Party;

    const cliRes = await api.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: `CLI-${randomDigits(4)}`,
        name: 'Apex Realty Client',
        type: 'customer',
        stateCode: '27',
      },
    });
    expect(cliRes.status(), await cliRes.text()).toBe(201);

    postedBillNumber = `PB-${randomDigits(5)}`;
    const billRes = await acctApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: postedBillNumber,
        invoiceDate: docDate,
        dueDate: docDate,
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        notes: '',
        lines: [
          {
            description: 'Portland Cement',
            ledgerId: expLedger.id,
            quantityMilli: 1000,
            ratePaise: 500_00,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    const bill = (await billRes.json()) as { id: string };

    const submitRes = await acctApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
    expect(submitRes.status(), await submitRes.text()).toBe(200);
    const submitted = (await submitRes.json()) as { approval?: { id: string } };

    if (submitted.approval?.id) {
      const approveRes = await api.post(
        `/api/c/${company.id}/approvals/${submitted.approval.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approveRes.status(), await approveRes.text()).toBe(200);
    }

    const postRes = await acctApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, {
      data: { payableLedgerId: apLedger.id, taxLedgerId: null },
    });
    expect(postRes.status(), await postRes.text()).toBe(200);

    await acctApi.dispose();
    await api.dispose();
  });

  test('collapsible groups, persistence, active auto-expand, filter, tabs, terminology & quick jump', async ({
    appPage,
    openRoute,
  }) => {
    await appPage.evaluate(() => window.localStorage.removeItem('ledgerworks.nav.expandedGroups'));
    await signIn(appPage, accountant);
    await openCompany(appPage, company);

    const nav = sideNav(appPage);

    // 1. Consolidated collapsible sections appear without flat-list clutter.
    const workspaceToggle = nav.getByRole('button', { name: 'Workspace' });
    const operationsToggle = nav.getByRole('button', { name: 'Daily Operations' });
    const reportsToggle = nav.getByRole('button', { name: 'Reports' });
    const settingsToggle = nav.getByRole('button', { name: 'Settings & Setup' });

    await expect(workspaceToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(operationsToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(reportsToggle).toHaveAttribute('aria-expanded', 'false');

    // Open Settings & Setup explicitly, navigate to Purchases, collapse Settings & Setup,
    // then verify collapse state persists across navigation.
    await settingsToggle.click();
    await expect(settingsToggle).toHaveAttribute('aria-expanded', 'true');
    await nav.getByRole('link', { name: 'Purchases' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Purchase Bills' })).toBeVisible();
    await settingsToggle.click();
    await expect(settingsToggle).toHaveAttribute('aria-expanded', 'false');
    await nav.getByRole('link', { name: 'Sales' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Client Invoices' })).toBeVisible();
    await expect(settingsToggle).toHaveAttribute('aria-expanded', 'false');

    // Direct deep-link into Settings & Setup auto-expands Settings & Setup and shows Settings tabs.
    await openRoute(`/c/${company.id}/tax-codes`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax codes' })).toBeVisible();
    await expect(settingsToggle).toHaveAttribute('aria-expanded', 'true');
    const settingsTabs = appPage.getByRole('tablist', { name: 'Settings & Setup tabs' });
    await expect(settingsTabs).toBeVisible();
    await expect(settingsTabs.getByRole('tab', { name: 'Starting Balances' })).toBeVisible();
    await expect(settingsTabs.getByRole('tab', { name: 'Month-End Lock' })).toBeVisible();
    await settingsTabs.getByRole('tab', { name: 'Extra Tracking Tags' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Extra Tracking Tags' }),
    ).toBeVisible();

    // Collapse Workspace and verify collapse persists when navigating elsewhere.
    await workspaceToggle.click();
    await expect(workspaceToggle).toHaveAttribute('aria-expanded', 'false');
    await nav.getByRole('link', { name: 'Purchases' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Purchase Bills' })).toBeVisible();
    await expect(workspaceToggle).toHaveAttribute('aria-expanded', 'false');

    // Sidebar quick-filter matches plain-English and legacy keywords, then restores on clear.
    const filterInput = nav.getByLabel('Filter menu');
    await filterInput.fill('payables');
    await expect(nav.getByRole('link', { name: 'Purchases' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Projects' })).toHaveCount(0);
    await nav.getByRole('button', { name: 'Clear menu filter' }).click();
    await expect(nav.getByRole('link', { name: 'Sales' })).toBeVisible();

    // 2. Consolidated URL-synced tabbed workspaces & plain-English terminology.
    await nav.getByRole('link', { name: 'Purchases' }).click();
    const purchasesTabs = appPage.getByRole('tablist', { name: 'Purchases tabs' });
    await expect(purchasesTabs).toBeVisible();
    // Posted bill shows Confirmed status with "Posted to accounts" tooltip.
    const confirmedBadge = appPage.getByText('Confirmed').first();
    await expect(confirmedBadge).toBeVisible();
    await confirmedBadge.hover();
    await expect(appPage.getByRole('tooltip', { name: 'Posted to accounts' })).toBeVisible();

    await purchasesTabs.getByRole('tab', { name: 'Unpaid Bills' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Unpaid Bills' })).toBeVisible();
    await purchasesTabs.getByRole('tab', { name: 'Held-back (Retention)' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Held-back (Retention)' }),
    ).toBeVisible();
    await purchasesTabs.getByRole('tab', { name: 'Payments Made' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Payments Made' })).toBeVisible();

    await nav.getByRole('link', { name: 'Sales' }).click();
    const salesTabs = appPage.getByRole('tablist', { name: 'Sales tabs' });
    await expect(appPage.getByRole('heading', { level: 1, name: 'Client Invoices' })).toBeVisible();
    await expect(appPage.getByRole('columnheader', { name: 'Client' })).toBeVisible();
    await salesTabs.getByRole('tab', { name: 'Money Received' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Money Received' })).toBeVisible();
    await salesTabs.getByRole('tab', { name: 'Costs to Bill Client' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Costs to Bill Client' }),
    ).toBeVisible();
    await salesTabs.getByRole('tab', { name: 'Adjust Mutual Balances' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Adjust Mutual Balances' }),
    ).toBeVisible();

    await nav.getByRole('link', { name: 'Expenses' }).click();
    const expensesTabs = appPage.getByRole('tablist', { name: 'Expenses tabs' });
    await expect(appPage.getByRole('heading', { level: 1, name: 'Office Expenses' })).toBeVisible();
    await expensesTabs.getByRole('tab', { name: 'Travel & Site Claims' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Travel & Site Claims' }),
    ).toBeVisible();

    await nav.getByRole('link', { name: 'Banking' }).click();
    const bankingTabs = appPage.getByRole('tablist', { name: 'Banking tabs' });
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Cash & Bank Accounts' }),
    ).toBeVisible();
    await bankingTabs.getByRole('tab', { name: 'Cash Position' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Cash Position' })).toBeVisible();
    await bankingTabs.getByRole('tab', { name: 'Cheques' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Cheques' })).toBeVisible();

    // Contacts workspace with URL-synced Clients / Suppliers & Contractors / Employees tabs.
    await workspaceToggle.click();
    await nav.getByRole('link', { name: 'Contacts' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Contacts' })).toBeVisible();
    const contactTabs = appPage.getByRole('tablist', { name: 'Contact categories' });
    await contactTabs.getByRole('tab', { name: 'Clients' }).click();
    await expect(appPage.getByRole('grid', { name: 'Contacts' })).toContainText(
      'Apex Realty Client',
    );
    await expect(appPage.getByRole('grid', { name: 'Contacts' })).not.toContainText(
      'Shree Cement Works',
    );
    // Deep-link URL to ?tab=suppliers opens Suppliers & Contractors directly.
    await openRoute(`/c/${company.id}/parties?tab=suppliers`);
    await expect(appPage.getByRole('grid', { name: 'Contacts' })).toContainText(
      'Shree Cement Works',
    );

    // 3. Statutory CA report names remain intact with plain-English subtitles.
    await openRoute(`/c/${company.id}/profit-and-loss`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Profit & Loss' })).toBeVisible();
    await expect(
      appPage.getByText('Income earned minus expenses for the selected period'),
    ).toBeVisible();
    await openRoute(`/c/${company.id}/trial-balance`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Trial Balance' })).toBeVisible();
    await expect(
      appPage.getByText('Summary of all account balances verifying debits equal credits'),
    ).toBeVisible();

    // 4. Ctrl+K searchable page jump via keyboard + top-bar + New quick create.
    await appPage.keyboard.press('Control+k');
    const searchDialog = appPage.getByRole('dialog', { name: 'Global search' });
    await expect(searchDialog).toBeVisible();
    const searchInput = searchDialog.getByLabel('Search records');
    await searchInput.fill('Month-End Lock');
    await expect(searchDialog.getByRole('list', { name: 'Jump to page' })).toContainText(
      'Month-End Lock',
    );
    await searchInput.press('Enter');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Month-End Lock' })).toBeVisible();

    const newButton = appPage.getByRole('button', { name: 'Quick create' });
    await expect(newButton).toBeVisible();
    await newButton.click();
    await appPage.getByRole('menuitem', { name: 'Purchase Bill' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /bill/i })).toBeVisible();
  });

  test('hides accounting setup from operational roles and hides Quick create from read-only auditor', async ({
    appPage,
  }) => {
    const cashier = createUser('ux-nav-cashier');
    const pm = createUser('ux-nav-pm');
    const auditor = createUser('ux-nav-auditor');
    grantCompany(cashier.email, company.code, 'cashier');
    grantCompany(pm.email, company.code, 'project_manager');
    grantCompany(auditor.email, company.code, 'auditor');

    // Operational role: Cashier does not see Settings & Setup or statutory CA reports.
    await signIn(appPage, cashier);
    await openCompany(appPage, company);
    const nav = sideNav(appPage);
    await expect(nav.getByRole('button', { name: 'Settings & Setup' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Trial Balance' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Balance Sheet' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Expenses' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Back to home' }).click();
    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
    ).toBeVisible();

    // Operational role: Project Manager sees Projects & Expenses, not Settings & Setup or Purchases.
    await signIn(appPage, pm);
    await openCompany(appPage, company);
    await expect(nav.getByRole('button', { name: 'Settings & Setup' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Purchases' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Projects' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Back to home' }).click();
    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
    ).toBeVisible();

    // Read-only Auditor: can see Settings & Reports, cannot see Quick create (+ New).
    await signIn(appPage, auditor);
    await openCompany(appPage, company);
    await expect(nav.getByRole('button', { name: 'Settings & Setup' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Quick create' })).toHaveCount(0);
  });
});
