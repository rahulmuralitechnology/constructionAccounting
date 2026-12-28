import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { grantCompany, newCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signInExpecting(page: Page, user: TestUser, target: RegExp) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(target);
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

test.describe('F9.02 Actionable landing screen and zero-friction company setup', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let company: Company;

  test('new company gets automatic construction defaults, supports immediate bill/invoice entry, live overview KPIs, and single-company landing', async ({
    appPage,
    openRoute,
    playwright,
  }) => {
    owner = createUser('ux-setup-owner', { owner: true });

    // 1. Owner signs in -> lands on /home (multi-company/owner landing).
    await signInExpecting(appPage, owner, /\/home$/);
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Owner Dashboard' })).toBeVisible();

    // 2. Create a brand-new company via /companies/new and verify automatic defaults notice.
    await openRoute('/companies/new');
    await expect(appPage.getByRole('heading', { level: 1, name: 'New company' })).toBeVisible();
    await expect(
      appPage.getByText(
        /Ready-to-use Indian construction defaults are applied automatically: starter Accounts/,
      ),
    ).toBeVisible();

    const draftCompany = newCompany('ZeroFriction');
    await appPage.getByLabel('Company code').fill(draftCompany.code);
    await appPage.getByLabel('Legal name').fill(draftCompany.legalName);
    await appPage.getByLabel('Address line 1').fill('42 FC Road');
    await appPage.getByLabel('City').fill('Pune');
    await appPage.getByLabel('State').click();
    await appPage.getByRole('option', { name: 'Maharashtra' }).click();
    await appPage.getByLabel('PIN code').fill('411004');
    await appPage.getByLabel('PAN', { exact: true }).fill(draftCompany.pan);
    await appPage.getByLabel('GSTIN', { exact: true }).fill(draftCompany.gstin);

    await appPage.getByRole('button', { name: 'Create company' }).click();
    await expect(appPage).toHaveURL(/\/companies\/[0-9a-f-]+$/);
    const createdUrl = appPage.url();
    const companyIdMatch = createdUrl.match(/\/companies\/([0-9a-f-]+)$/);
    expect(companyIdMatch).not.toBeNull();
    const companyId = companyIdMatch![1]!;

    // Click through directly to the new company's Overview.
    await appPage.getByRole('button', { name: 'Open company overview' }).first().click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/overview$`));
    await expect(appPage.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    // Verify setup progress strip shows defaults ready (1 of 4) and supports dismiss/restore.
    await expect(appPage.getByText('Setup progress: 1 of 4 ready')).toBeVisible();
    await expect(
      appPage.getByRole('link', { name: 'Starter Accounts, GST & TDS defaults' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Dismiss setup checklist' }).click();
    await expect(appPage.getByRole('button', { name: 'Show setup checklist (1/4)' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Show setup checklist (1/4)' }).click();
    await expect(appPage.getByText('Setup progress: 1 of 4 ready')).toBeVisible();

    // Create 1 Supplier & 1 Client via API (NO manual ledgers, tax codes, or TDS sections!).
    const api = await loginApi(playwright, owner);
    const companyRes = await api.get(`${DEPLOY_URL}/api/companies/${companyId}`);
    expect(companyRes.ok(), await companyRes.text()).toBe(true);
    company = (await companyRes.json()) as Company;

    const supplierRes = await api.post(`${DEPLOY_URL}/api/c/${companyId}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SUP${randomDigits(3)}`,
        name: 'Deccan Steel Traders',
        stateCode: '27',
      },
    });
    expect(supplierRes.status(), await supplierRes.text()).toBe(201);
    const supplier = (await supplierRes.json()) as Party;

    const clientRes = await api.post(`${DEPLOY_URL}/api/c/${companyId}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CLT${randomDigits(3)}`,
        name: 'Sahyadri Infra Client',
        stateCode: '27',
      },
    });
    expect(clientRes.status(), await clientRes.text()).toBe(201);
    const client = (await clientRes.json()) as Party;

    // 3. Immediate Purchase Bill entry using pre-seeded Accounts, GST18 & TDS 194C.
    await appPage.getByRole('button', { name: 'New Purchase Bill' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/bills/new$`));

    const supplierInput = appPage.getByRole('combobox', { name: /^Supplier/ });
    await supplierInput.click();
    await appPage.getByRole('option', { name: new RegExp(supplier.name) }).click();
    const billNumber = `PB-${randomDigits(5)}`;
    await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(billNumber);
    await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('TMT Bars 16mm');
    const billLedgerInput = appPage.getByRole('combobox', { name: /^Ledger for line 1/ });
    await billLedgerInput.click();
    await appPage.getByRole('option', { name: /Material Purchases/ }).click();
    await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('10');
    await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('1000');

    await appPage.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
    await appPage.getByRole('option', { name: /GST18/ }).click();

    await appPage.getByRole('button', { name: /TDS \(Tax Deducted at Source\)/ }).click();
    await appPage.getByRole('combobox', { name: /^TDS section/ }).click();
    await appPage.getByRole('option', { name: /194C/ }).click();

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/bills/[0-9a-f-]+$`));
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(billNumber) }),
    ).toBeVisible();

    // Return to Overview and test immediate Client Invoice entry using seeded Contract Billing & GST18.
    await openRoute(`/c/${companyId}/overview`);
    await appPage.getByRole('button', { name: 'New Client Invoice' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/invoices/new$`));

    await appPage.getByRole('combobox', { name: /^Client/ }).click();
    await appPage.getByRole('option', { name: new RegExp(client.name) }).click();
    await appPage
      .getByRole('textbox', { name: /^Description for line 1/ })
      .fill('Foundation Mobilisation');
    await appPage.getByRole('combobox', { name: /^Income ledger for line 1/ }).click();
    await appPage.getByRole('option', { name: /Contract Billing/ }).click();
    await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
    await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('5000');
    await appPage.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
    await appPage.getByRole('option', { name: /GST18/ }).click();

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/invoices/[0-9a-f-]+$`));
    await expect(appPage.getByRole('main')).toContainText('Sahyadri Infra Client');

    // 4. Add a Bank account + Active Project via API -> verify Setup Progress auto-updates & KPIs go live.
    const ledgersRes = await api.get(`${DEPLOY_URL}/api/c/${companyId}/ledgers?balances=false`);
    expect(ledgersRes.ok(), await ledgersRes.text()).toBe(true);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    const capitalContra =
      ledgers.find((l) => l.name === 'Other Income') ?? ledgers.find((l) => l.nature === 'income')!;

    const bankRes = await api.post(`${DEPLOY_URL}/api/c/${companyId}/bank-accounts`, {
      data: {
        accountType: 'bank',
        name: 'HDFC Project Current',
        bankName: 'HDFC Bank',
        accountNumber: '502000123456',
        ifsc: 'HDFC0000123',
        openingBalancePaise: 2_50_000_00,
        openingContraLedgerId: capitalContra.id,
      },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);

    const projectRes = await api.post(`${DEPLOY_URL}/api/c/${companyId}/projects`, {
      data: {
        code: `PRJ-${randomDigits(3)}`,
        name: 'Skyline Tower Phase 1',
        clientId: null,
        contractValuePaise: 50_00_000_00,
        status: 'active',
        startDate: todayInIndia(),
      },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    const project = (await projectRes.json()) as { id: string; name: string };
    await api.dispose();

    // Reload Company Overview and verify live KPIs, Pending Items, Quick Actions & Setup completion.
    await openRoute(`/c/${companyId}/overview`);
    await expect(appPage.getByText('Company setup ready')).toBeVisible();
    await expect(appPage.getByRole('link', { name: /Cash & Bank/ })).toContainText('₹2,50,000.00');
    await expect(appPage.getByRole('link', { name: /To Collect/ })).toBeVisible();
    await expect(appPage.getByRole('link', { name: /To Pay/ })).toBeVisible();
    await expect(appPage.getByRole('link', { name: /Active Projects/ })).toContainText(
      '1 total project',
    );
    await expect(appPage.getByRole('list', { name: 'Active projects' })).toContainText(
      project.name,
    );

    // Pending items shows the draft bill and links straight to it.
    const pendingList = appPage.getByRole('list', { name: 'Pending items' });
    await expect(pendingList).toContainText(billNumber);
    await pendingList.getByRole('link', { name: new RegExp(billNumber) }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/bills/[0-9a-f-]+$`));

    // One-click Quick Actions navigate directly: Quick Expense & Mark Today's Attendance.
    await openRoute(`/c/${companyId}/overview`);
    await appPage.getByRole('button', { name: 'Quick Expense' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/expenses/new$`));

    await openRoute(`/c/${companyId}/overview`);
    await appPage.getByRole('button', { name: "Mark Today's Attendance" }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/projects/${project.id}$`));

    // 5. Owner /home summary cards show the new company and navigate to its /overview.
    await openRoute('/home');
    const companiesGrid = appPage.getByLabel('Your companies');
    const cardButton = companiesGrid.getByRole('button', {
      name: new RegExp(company.legalName),
    });
    await expect(cardButton).toContainText('Cash & Bank');
    await expect(cardButton).toContainText('₹2,50,000.00');
    await cardButton.click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyId}/overview$`));

    // 6. Single-company user lands directly on /c/:companyId/overview after sign-in.
    const singleUser = createUser('ux-setup-single');
    grantCompany(singleUser.email, company.code, 'accountant');

    await appPage.getByRole('button', { name: 'Back to home' }).click();
    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await signInExpecting(appPage, singleUser, new RegExp(`/c/${companyId}/overview$`));
    await expect(appPage.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  });
});
