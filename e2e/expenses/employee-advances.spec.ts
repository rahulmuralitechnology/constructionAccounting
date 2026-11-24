import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatBalance,
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, linkName: string, heading = linkName) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: linkName }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

test.describe('F4.07 Employee advances', () => {
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let employee: Party;
  let secondEmployee: Party;
  let supplier: Party;
  let cashLedger: Ledger;
  let bankLedger: Ledger;
  let advanceLedger: Ledger;
  let project: Project;
  let site: DimensionValue;

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };

    const owner = createUser('adv-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Employee advances');

    accountant = createUser('adv-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    cashLedger = await createLedger('Site Cash-in-Hand', 'asset');
    bankLedger = await createLedger('HDFC Current Account', 'asset');
    advanceLedger = await createLedger('Employee Advances', 'asset');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ-ADV-${randomDigits(3)}`, name: 'Nagpur Ring Road' },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `SITE-NGP-${randomDigits(3)}`, name: 'Wardha Chainage 14' },
    });
    expect(siteRes.status()).toBe(201);
    site = (await siteRes.json()) as DimensionValue;

    const empRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-ADV',
        name: 'Suresh Menon',
        type: 'employee',
      },
    });
    expect(empRes.status()).toBe(201);
    employee = (await empRes.json()) as Party;

    const emp2Res = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-ADV2',
        name: 'Kavita Joshi',
        type: 'employee',
      },
    });
    expect(emp2Res.status()).toBe(201);
    secondEmployee = (await emp2Res.json()) as Party;

    const supRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-ADV',
        name: 'Metro Hardware Suppliers',
        type: 'supplier',
      },
    });
    expect(supRes.status()).toBe(201);
    supplier = (await supRes.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('issues cash and bank advances with purpose, updates the employee advance ledger, and shows outstanding advances against the employee', async ({
    appPage,
  }) => {
    const today = todayInIndia();

    // Non-employee parties are rejected by the server API as well as excluded in the UI.
    const rejectedNonEmployee = await accountantApi.post(`/api/c/${company.id}/employee-advances`, {
      data: {
        employeeId: supplier.id,
        advanceDate: today,
        purpose: 'Invalid supplier advance',
        amountPaise: 100_000,
        mode: 'cash',
        reference: '',
        paidFromLedgerId: cashLedger.id,
        advanceLedgerId: advanceLedger.id,
      },
    });
    expect(rejectedNonEmployee.status()).toBe(400);
    expect(await rejectedNonEmployee.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      fieldErrors: {
        employeeId: 'Employee advances can only be issued to an employee party.',
      },
    });

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Employee advances');

    await expect(appPage.getByLabel('Total issued')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Outstanding advances')).toHaveText(formatPaise(0));

    await appPage.getByRole('button', { name: 'Issue advance' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Issue employee advance' }),
    ).toBeVisible();

    // Employee advance ledger defaults to the company's Employee Advances asset ledger.
    const advanceLedgerInput = appPage.getByRole('combobox', {
      name: /^Employee advance ledger/,
    });
    await expect(advanceLedgerInput).toHaveValue(advanceLedger.name);

    // Only active employee parties appear in the Employee picker.
    const employeeCombobox = appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ });
    await employeeCombobox.click();
    await expect(
      appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }),
    ).toBeVisible();
    await expect(
      appPage.getByRole('option', { name: `${secondEmployee.code} · ${secondEmployee.name}` }),
    ).toBeVisible();
    await expect(
      appPage.getByRole('option', { name: `${supplier.code} · ${supplier.name}` }),
    ).toHaveCount(0);
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();

    await fillDate(appPage, appPage, /^Advance date/, today);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('5000');

    const paidFromCombobox = appPage.getByRole('combobox', { name: /^Paid from ledger/ });
    await paidFromCombobox.click();
    await appPage.getByRole('option', { name: cashLedger.name }).click();

    // Missing purpose is rejected.
    await appPage.getByRole('button', { name: 'Issue advance' }).click();
    await expect(appPage.getByText('Enter the purpose of the advance.')).toBeVisible();

    await appPage.getByLabel(/^Purpose/).fill('Site visit & material purchase');

    // Cheque mode without cheque number is rejected.
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque' }).click();
    await appPage.getByRole('button', { name: 'Issue advance' }).click();
    await expect(appPage.getByText('Enter the cheque number.')).toBeVisible();

    // Switch back to Cash; selecting the same ledger for Paid-from and Advance is rejected.
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cash' }).click();
    await advanceLedgerInput.click();
    await appPage.getByRole('option', { name: cashLedger.name }).click();
    await appPage.getByRole('button', { name: 'Issue advance' }).click();
    await expect(
      appPage.getByText(
        'Employee advance ledger must be different from the cash or bank ledger paid from.',
      ),
    ).toBeVisible();

    // Select Employee Advances ledger, optional Project & Site, and issue the ₹5,000 cash advance.
    await advanceLedgerInput.click();
    await appPage.getByRole('option', { name: advanceLedger.name }).click();
    await appPage.getByRole('combobox', { name: /^Project/ }).click();
    await appPage.getByRole('option', { name: `${project.code} · ${project.name}` }).click();
    await appPage.getByRole('combobox', { name: /^Site/ }).click();
    await appPage.getByRole('option', { name: `${site.code} · ${site.name}` }).click();

    await appPage.getByRole('button', { name: 'Issue advance' }).click();

    // Advance detail page shows ADV-00001 as Outstanding with linked payment voucher.
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Advance status')).toHaveText('Outstanding');
    await expect(appPage.getByLabel('Issued amount')).toHaveText(formatPaise(500_000));
    await expect(appPage.getByLabel('Settled amount')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(500_000));
    await expect(appPage.getByLabel('Purpose')).toHaveText('Site visit & material purchase');
    await expect(appPage.getByLabel('Payment mode')).toHaveText('Cash');
    await expect(appPage.getByLabel('Paid from')).toHaveText(cashLedger.name);
    await expect(appPage.getByLabel('Employee advance ledger')).toHaveText(advanceLedger.name);
    await expect(appPage.getByLabel('Project')).toHaveText(`${project.code} · ${project.name}`);
    await expect(appPage.getByLabel('Site')).toHaveText(`${site.code} · ${site.name}`);
    const firstVoucherText = (await appPage.getByLabel('Voucher').textContent())?.trim() ?? '';
    expect(firstVoucherText).toMatch(/^PV\//);

    // Navigate via Employee link to Suresh Menon's Party page and verify the advance is shown.
    await appPage
      .getByLabel('Employee')
      .getByRole('link', { name: `${employee.code} · ${employee.name}` })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: employee.name })).toBeVisible();

    const empAdvancesRegion = appPage.getByRole('region', { name: 'Employee advances' });
    await expect(empAdvancesRegion.getByLabel('Employee outstanding advances')).toHaveText(
      formatPaise(500_000),
    );
    await expect(
      empAdvancesRegion
        .getByRole('grid', { name: 'Employee advances' })
        .getByRole('row', { name: /ADV-00001/ }),
    ).toContainText('Outstanding');

    // Issue a second ₹12,000 bank transfer advance directly from the Employee's Party page.
    await empAdvancesRegion.getByRole('button', { name: 'Issue advance' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Issue employee advance' }),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ })).toHaveValue(
      `${employee.code} · ${employee.name}`,
    );

    await fillDate(appPage, appPage, /^Advance date/, today);
    await appPage.getByLabel(/^Purpose/).fill('Outstation mobilization');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('12000');
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer' }).click();
    await appPage.getByLabel('UTR / reference number').fill('UTR908172');

    await appPage.getByRole('combobox', { name: /^Paid from ledger/ }).click();
    await appPage.getByRole('option', { name: bankLedger.name }).click();

    await appPage.getByRole('button', { name: 'Issue advance' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Advance ADV-00002' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Advance status')).toHaveText('Outstanding');
    await expect(appPage.getByLabel('Outstanding advance')).toHaveText(formatPaise(1_200_000));
    await expect(appPage.getByLabel('Payment mode')).toHaveText('Bank transfer');
    await expect(appPage.getByLabel('UTR / reference number')).toHaveText('UTR908172');
    const secondVoucherText = (await appPage.getByLabel('Voucher').textContent())?.trim() ?? '';
    expect(secondVoucherText).toMatch(/^PV\//);

    // Employee advances register shows both advances and ₹17,000.00 total outstanding.
    await appPage.getByRole('button', { name: 'All employee advances' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Employee advances' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Total issued')).toHaveText(formatPaise(1_700_000));
    await expect(appPage.getByLabel('Total settled')).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Outstanding advances')).toHaveText(formatPaise(1_700_000));

    const grid = appPage.getByRole('grid', { name: 'Employee advances' });
    const row1 = grid.getByRole('row', { name: /ADV-00001/ });
    await expect(row1).toContainText('Site visit & material purchase');
    await expect(row1).toContainText('Cash');
    await expect(row1).toContainText(formatPaise(500_000));
    await expect(row1).toContainText('Outstanding');

    const row2 = grid.getByRole('row', { name: /ADV-00002/ });
    await expect(row2).toContainText('Outstation mobilization');
    await expect(row2).toContainText('Bank transfer');
    await expect(row2).toContainText(formatPaise(1_200_000));
    await expect(row2).toContainText('Outstanding');

    // Employee and status filters narrow the outstanding summary accurately.
    const employeeFilter = appPage.getByRole('combobox', { name: /^Filter by employee/ });
    const statusFilter = appPage.getByRole('combobox', { name: /^Filter by status/ });

    await employeeFilter.click();
    await appPage
      .getByRole('option', { name: `${secondEmployee.code} · ${secondEmployee.name}` })
      .click();
    await expect(appPage.getByLabel('Outstanding advances')).toHaveText(formatPaise(0));
    await expect(appPage.getByText('No employee advances issued yet.')).toBeVisible();

    await employeeFilter.click();
    await appPage.getByRole('option', { name: 'All employees' }).click();
    await statusFilter.click();
    await appPage.getByRole('option', { name: 'Settled', exact: true }).click();
    await expect(appPage.getByLabel('Outstanding advances')).toHaveText(formatPaise(0));

    await statusFilter.click();
    await appPage.getByRole('option', { name: 'Outstanding', exact: true }).click();
    await expect(appPage.getByLabel('Outstanding advances')).toHaveText(formatPaise(1_700_000));

    // Employee Advances ledger reflects ₹17,000.00 Dr; Cash and Bank ledgers reflect Cr disbursements.
    await openLedger(appPage, company, advanceLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(1_700_000, formatPaise),
    );
    await expect(appPage.getByText(firstVoucherText)).toBeVisible();
    await expect(appPage.getByText(secondVoucherText)).toBeVisible();

    await openLedger(appPage, company, cashLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(-500_000, formatPaise),
    );

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Balance', { exact: true })).toHaveText(
      formatBalance(-1_200_000, formatPaise),
    );

    // Employee's Party page shows ₹17,000.00 outstanding in both Employee advances and Party ledger.
    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: new RegExp(`^${employee.code}\\s+${employee.name}`) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: employee.name })).toBeVisible();

    const partyAdvances = appPage.getByRole('region', { name: 'Employee advances' });
    await expect(partyAdvances.getByLabel('Employee advances issued')).toHaveText(
      formatPaise(1_700_000),
    );
    await expect(partyAdvances.getByLabel('Employee outstanding advances')).toHaveText(
      formatPaise(1_700_000),
    );
    await expect(
      partyAdvances.getByRole('grid', { name: 'Employee advances' }).getByRole('row', {
        name: /ADV-00001/,
      }),
    ).toBeVisible();
    await expect(
      partyAdvances.getByRole('grid', { name: 'Employee advances' }).getByRole('row', {
        name: /ADV-00002/,
      }),
    ).toBeVisible();

    const partyLedgerSection = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(partyLedgerSection.getByLabel('Payable to party')).toHaveText(formatPaise(0));
    await expect(partyLedgerSection.getByLabel('Receivable from party')).toHaveText(
      formatPaise(1_700_000),
    );
  });
});
