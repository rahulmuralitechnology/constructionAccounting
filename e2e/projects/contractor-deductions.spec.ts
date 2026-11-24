import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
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

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, section: string) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

async function payableToParty(page: Page, company: Company, party: Party) {
  await openSection(page, company, 'Parties');
  await page
    .getByRole('grid', { name: 'Parties' })
    .getByRole('row', { name: new RegExp(`^${party.code}`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: party.name })).toBeVisible();
  return page.getByRole('region', { name: 'Party ledger' }).getByLabel('Payable to party');
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F5.05 Subcontractor deductions', () => {
  test.skip(({ target }) => target !== 'web', 'Contractor deductions are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const invoiceNumber = `RAB/${randomDigits(5)}`;
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let subcontractWork: Ledger;
  let creditors: Ledger;
  let advances: Ledger;
  let retention: Ledger;
  let recoveries: Ledger;
  let otherIncome: Ledger;
  let contractor: Party;
  let billId: string;

  const approve = async (id: string) => {
    const bill = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${id}`)
    ).json()) as Bill;
    const response = await approverApi.post(
      `/api/c/${company.id}/approvals/${bill.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(response.status()).toBe(200);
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
    const owner = createUser('ded-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Contractor deductions');
    accountant = createUser('ded-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('ded-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const ledger = async (name: string, nature: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    subcontractWork = await ledger('Brickwork subcontract', 'expense');
    creditors = await ledger('Sundry creditors', 'liability');
    advances = await ledger('Contractor advances', 'asset');
    retention = await ledger('Retention payable', 'liability');
    recoveries = await ledger('Material recoveries', 'income');
    otherIncome = await ledger('Penalty income', 'income');

    const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'SUB-NBW', name: 'Nashik Brickworks', type: 'subcontractor' },
    });
    expect(response.status()).toBe(201);
    contractor = (await response.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('a contractor bill shows gross, each deduction and net payable, and posts them', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await chooseFrom(appPage, 'Supplier', 'Nashik Brickworks');
    await appPage.getByLabel('Supplier invoice number').fill(invoiceNumber);
    await appPage.getByLabel('Description for line 1').fill('Brickwork RA bill 3');
    await chooseFrom(appPage, 'Ledger for line 1', subcontractWork.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('200000');
    // Works contract billed without GST so the gross is the line amount.
    await appPage.getByRole('combobox', { name: /^GST for line 1/ }).click();
    await appPage.getByRole('option', { name: '0%', exact: true }).click();

    const deductions = appPage.getByRole('region', { name: 'Deductions' });
    await deductions.getByRole('textbox', { name: 'Advance recovered (₹)' }).fill('20000');
    await deductions.getByRole('textbox', { name: 'Retention (₹)' }).fill('10000');
    await deductions.getByRole('textbox', { name: 'Recoveries (₹)' }).fill('5000');
    await deductions.getByRole('textbox', { name: 'Other deductions (₹)' }).fill('2500');
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(deductions.getByText('Describe the other deduction.')).toBeVisible();
    await deductions
      .getByRole('textbox', { name: 'Other deduction details' })
      .fill('Penalty for delayed handover');

    // Deductions cannot exceed the gross.
    await deductions.getByRole('textbox', { name: 'Retention (₹)' }).fill('190000');
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(
      deductions.getByText('Deductions and TDS cannot exceed the gross bill amount.'),
    ).toBeVisible();
    await deductions.getByRole('textbox', { name: 'Retention (₹)' }).fill('10000');

    const totals = appPage.getByRole('region', { name: 'Bill totals' });
    const expectTotals = async () => {
      await expect(totals.getByLabel('Gross amount')).toHaveText(rupees(200_000));
      await expect(totals.getByLabel('Advance recovered')).toHaveText(rupees(20_000));
      await expect(totals.getByLabel('Retention', { exact: true })).toHaveText(rupees(10_000));
      await expect(totals.getByLabel('Recoveries')).toHaveText(rupees(5_000));
      await expect(totals.getByLabel('Other deductions')).toHaveText(rupees(2_500));
      await expect(totals.getByLabel('Total deductions')).toHaveText(rupees(37_500));
      await expect(totals.getByLabel('Net payable')).toHaveText(rupees(162_500));
    };
    await expectTotals();

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${invoiceNumber}` }),
    ).toBeVisible();
    await expectTotals();
    await expect(appPage.getByText('Other deductions: Penalty for delayed handover')).toBeVisible();

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    billId = appPage.url().split('/').pop()!;
    await approve(billId);
    await appPage.reload();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');

    await appPage.getByRole('button', { name: 'Post bill' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Post bill ${invoiceNumber}` });
    await chooseFrom(appPage, 'Supplier payable ledger', creditors.name);
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog.getByText('Choose the retention payable ledger.')).toBeVisible();
    await chooseFrom(appPage, 'Advance recovered ledger', advances.name);
    await chooseFrom(appPage, 'Retention ledger', retention.name);
    await chooseFrom(appPage, 'Recoveries ledger', recoveries.name);
    await chooseFrom(appPage, 'Other deductions ledger', otherIncome.name);
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Posted');
    await expect(
      appPage.getByRole('region', { name: 'Payments' }).getByLabel('Remaining payable'),
    ).toHaveText(rupees(162_500));

    const held = appPage.getByRole('region', { name: 'Retention' });
    await expect(held.getByLabel('Retention held')).toHaveText(rupees(10_000));
    await expect(held.getByLabel('Retention released')).toHaveText(rupees(0));
    await expect(held.getByLabel('Retention balance')).toHaveText(rupees(10_000));

    // The voucher credits each deduction ledger and only the net to the contractor.
    const bill = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${billId}`)
    ).json()) as Bill;
    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${bill.voucher!.id}`)
    ).json()) as { lines: { ledgerId: string; debitPaise: number; creditPaise: number }[] };
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise }) => [
        ledgerId,
        debitPaise,
        creditPaise,
      ]),
    ).toEqual([
      [subcontractWork.id, 20_000_000, 0],
      [advances.id, 0, 2_000_000],
      [retention.id, 0, 1_000_000],
      [recoveries.id, 0, 500_000],
      [otherIncome.id, 0, 250_000],
      [creditors.id, 0, 16_250_000],
    ]);
    await expect(await payableToParty(appPage, company, contractor)).toHaveText(rupees(162_500));
  });

  test('retention is tracked as held and then released', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Retention payable');
    await expect(appPage.getByLabel('Total held')).toHaveText(rupees(10_000));
    await expect(appPage.getByLabel('Balance held')).toHaveText(rupees(10_000));
    const row = appPage
      .getByRole('grid', { name: 'Retention by bill' })
      .getByRole('row', { name: new RegExp(invoiceNumber.replace('/', '\\/')) });
    await expect(row).toContainText('Nashik Brickworks');
    await expect(row).toContainText(rupees(10_000));
    await row.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${invoiceNumber}` }),
    ).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Retention' });
    await section.getByRole('button', { name: 'Release retention' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Release retention' });
    await dialog.getByRole('textbox', { name: /^Amount to release/ }).fill('12000');
    await dialog.getByRole('button', { name: 'Release' }).click();
    await expect(
      dialog.getByText('The amount cannot exceed the retention still held.'),
    ).toBeVisible();
    await dialog.getByRole('textbox', { name: /^Amount to release/ }).fill('6000');
    await dialog.getByRole('textbox', { name: 'Notes' }).fill('Part release after snag list');
    await dialog.getByRole('button', { name: 'Release' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(section.getByLabel('Retention held')).toHaveText(rupees(10_000));
    await expect(section.getByLabel('Retention released')).toHaveText(rupees(6_000));
    await expect(section.getByLabel('Retention balance')).toHaveText(rupees(4_000));
    await expect(
      section.getByRole('table', { name: 'Retention releases' }).getByRole('row', {
        name: /Part release after snag list/,
      }),
    ).toContainText(rupees(6_000));
    // The released retention is now payable to the contractor.
    await expect(
      appPage.getByRole('region', { name: 'Payments' }).getByLabel('Remaining payable'),
    ).toHaveText(rupees(168_500));
    const open = (await (
      await accountantApi.get(`/api/c/${company.id}/payments/open-bills?partyId=${contractor.id}`)
    ).json()) as { billId: string; outstandingPaise: number }[];
    expect(open).toEqual([expect.objectContaining({ billId, outstandingPaise: 16_850_000 })]);

    await openSection(appPage, company, 'Retention payable');
    await expect(appPage.getByLabel('Total released')).toHaveText(rupees(6_000));
    await expect(appPage.getByLabel('Balance held')).toHaveText(rupees(4_000));
    const contractorRow = appPage
      .getByRole('table', { name: 'Retention by contractor' })
      .getByRole('row', { name: /Nashik Brickworks/ });
    await expect(contractorRow).toContainText(rupees(6_000));
    await expect(contractorRow).toContainText(rupees(4_000));
    await expect(await payableToParty(appPage, company, contractor)).toHaveText(rupees(168_500));
  });
});
