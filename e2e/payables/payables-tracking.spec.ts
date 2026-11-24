import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Bill,
  type Company,
  type Ledger,
  type Party,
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

async function openPayables(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: 'Payables', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Payables' })).toBeVisible();
}

async function choose(page: Page, field: string, option: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${field}`) }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** Types a dd/mm/yyyy date into an MUI date field. */
async function typeDate(page: Page, label: string, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => formatPaise(amount * 100);
const shiftDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

test.describe('F2.10 Payables tracking', () => {
  test.skip(({ target }) => target !== 'web', 'Payables tracking is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let materials: Ledger;
  let creditors: Ledger;
  let bank: Ledger;
  let supplier: Party;
  let contractor: Party;
  let overdue: Bill;
  let dueSoon: Bill;
  let later: Bill;

  const postedBill = async (
    party: Party,
    invoiceNumber: string,
    invoiceDate: string,
    dueDate: string,
    amount: number,
  ) => {
    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: party.id,
        supplierInvoiceNumber: invoiceNumber,
        invoiceDate,
        dueDate,
        narration: '',
        lines: [
          {
            description: 'Site materials',
            ledgerId: materials.id,
            quantityMilli: 1000,
            ratePaise: amount * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const bill = (await created.json()) as Bill;
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)
    ).json()) as Bill;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: '' } },
        )
      ).status(),
    ).toBe(200);
    const posted = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, {
      data: { payableLedgerId: creditors.id, taxLedgerId: null },
    });
    expect(posted.status()).toBe(200);
    return (await posted.json()) as Bill;
  };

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
    const owner = createUser('ap-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Payables tracking');
    accountant = createUser('ap-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('ap-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    materials = await ledger('Site materials', 'expense');
    creditors = await ledger('Sundry creditors', 'liability');
    bank = await ledger('SBI current account', 'asset');

    const party = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    supplier = await party('SUP-BRS', 'Bharat Steel Suppliers', 'supplier');
    contractor = await party('SUB-PLB', 'Patil Plumbing Works', 'subcontractor');

    overdue = await postedBill(
      supplier,
      `BRS/${randomDigits(5)}`,
      shiftDays(today, -40),
      shiftDays(today, -30),
      50_000,
    );
    dueSoon = await postedBill(
      supplier,
      `BRS/${randomDigits(5)}`,
      shiftDays(today, -4),
      shiftDays(today, 3),
      20_000,
    );
    later = await postedBill(
      contractor,
      `PLB/${randomDigits(5)}`,
      today,
      shiftDays(today, 30),
      10_000,
    );
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('an overdue bill shows in the overdue list', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openPayables(appPage, company);

    const summary = appPage.getByRole('region', { name: 'Payables summary' });
    await expect(summary.getByLabel('Total outstanding')).toHaveText(rupees(80_000));
    await expect(summary.getByLabel('Due within 7 days')).toHaveText(rupees(20_000));
    await expect(summary.getByLabel('Overdue')).toHaveText(rupees(50_000));

    const bySupplier = appPage.getByRole('grid', { name: 'Payables by supplier' });
    await expect(bySupplier.getByRole('row').nth(1)).toContainText('Bharat Steel Suppliers');
    await expect(bySupplier.getByRole('row').nth(1)).toContainText(rupees(70_000));
    await expect(bySupplier.getByRole('row').nth(2)).toContainText('Patil Plumbing Works');

    const bills = appPage.getByRole('grid', { name: 'Outstanding bills' });
    const row = (bill: Bill) =>
      bills.getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) });
    await expect(row(overdue)).toContainText('Overdue by 30 days');
    await expect(row(dueSoon)).toContainText('Due in 3 days');
    await expect(row(later)).toContainText('Due in 30 days');

    // Only the overdue bill is listed as overdue.
    await choose(appPage, 'Show', 'Overdue');
    await expect(bills.getByRole('row')).toHaveCount(2);
    await expect(row(overdue)).toContainText(rupees(50_000));

    // Before its due date the same bill is not overdue.
    await typeDate(appPage, 'As of', shiftDays(today, -31));
    await expect(bills).toContainText('No bills match these filters.');
    await expect(summary.getByLabel('Overdue')).toHaveText(rupees(0));
    await typeDate(appPage, 'As of', today);
    await expect(row(overdue)).toBeVisible();

    // Filtering by party type and by supplier.
    await choose(appPage, 'Show', 'All outstanding');
    await choose(appPage, 'Party type', 'Subcontractor');
    await expect(bills.getByRole('row')).toHaveCount(2);
    await expect(row(later)).toBeVisible();
    await expect(summary.getByLabel('Total outstanding')).toHaveText(rupees(10_000));
    await choose(appPage, 'Party type', 'All types');
    await bySupplier.getByRole('row', { name: /Bharat Steel Suppliers/ }).click();
    await expect(appPage.getByRole('combobox', { name: /^Supplier/ })).toHaveValue(
      /Bharat Steel Suppliers/,
    );
    await expect(bills.getByRole('row')).toHaveCount(3);
    await expect(row(later)).toHaveCount(0);

    // A row opens its bill.
    await row(overdue).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${overdue.supplierInvoiceNumber}` }),
    ).toBeVisible();
  });

  test('a paid bill disappears from outstanding', async ({ appPage }) => {
    const paid = await accountantApi.post(`/api/c/${company.id}/payments`, {
      data: {
        partyId: supplier.id,
        paymentDate: today,
        mode: 'bank_transfer',
        reference: 'SBIN2026110399',
        paidFromLedgerId: bank.id,
        narration: '',
        allocations: [
          { billId: dueSoon.id, amountPaise: 2_000_000 },
          { billId: overdue.id, amountPaise: 1_000_000 },
        ],
      },
    });
    expect(paid.status()).toBe(201);

    await signIn(appPage, accountant);
    await openPayables(appPage, company);
    const bills = appPage.getByRole('grid', { name: 'Outstanding bills' });
    await expect(bills.getByRole('row')).toHaveCount(3);
    await expect(bills).not.toContainText(dueSoon.supplierInvoiceNumber);
    const overdueRow = bills.getByRole('row', { name: new RegExp(overdue.supplierInvoiceNumber) });
    await expect(overdueRow).toContainText(rupees(10_000));
    await expect(overdueRow).toContainText(rupees(40_000));

    const summary = appPage.getByRole('region', { name: 'Payables summary' });
    await expect(summary.getByLabel('Total outstanding')).toHaveText(rupees(50_000));
    await expect(summary.getByLabel('Due within 7 days')).toHaveText(rupees(0));
    await expect(summary.getByLabel('Overdue')).toHaveText(rupees(40_000));
  });
});
