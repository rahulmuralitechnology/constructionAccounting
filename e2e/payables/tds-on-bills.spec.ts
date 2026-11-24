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

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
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

async function openBill(page: Page, company: Company, invoiceNumber: string) {
  await openSection(page, company, 'Supplier bills');
  await page
    .getByRole('grid', { name: 'Bills' })
    .getByRole('row', { name: new RegExp(invoiceNumber) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Bill ${invoiceNumber}` }),
  ).toBeVisible();
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F2.11 TDS withholding on bills', () => {
  test.skip(({ target }) => target !== 'web', 'TDS on bills is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  const invoiceNumber = `PRC/${randomDigits(5)}`;
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let rccWork: Ledger;
  let creditors: Ledger;
  let inputGst: Ledger;
  let tdsPayable: Ledger;
  let bank: Ledger;
  let contractor: Party;

  const approve = async (billId: string) => {
    const bill = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${billId}`)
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
    const owner = createUser('tds-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'TDS on bills');
    accountant = createUser('tds-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('tds-approver');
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
    rccWork = await ledger('RCC subcontract work', 'expense');
    creditors = await ledger('Sundry creditors', 'liability');
    inputGst = await ledger('Input GST', 'asset');
    tdsPayable = await ledger('TDS payable 194C', 'liability');
    bank = await ledger('ICICI current account', 'asset');

    const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUB-PRC',
        name: 'Pune RCC Contractors',
        type: 'subcontractor',
      },
    });
    expect(response.status()).toBe(201);
    contractor = (await response.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('a bill with TDS shows gross, deduction and net, and credits the TDS ledger when posted', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await chooseFrom(appPage, 'Supplier', 'Pune RCC');
    await appPage.getByLabel('Supplier invoice number').fill(invoiceNumber);
    await appPage.getByLabel('Description for line 1').fill('RCC slab work, 3rd floor');
    await chooseFrom(appPage, 'Ledger for line 1', rccWork.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('100000');

    // 194C at the usual 2%, withheld on the ₹1,00,000 before GST.
    await selectOption(appPage, 'TDS section', /^194C/);
    await expect(appPage.getByLabel(/^TDS rate/)).toHaveValue('2');
    const totals = appPage.getByRole('region', { name: 'Bill totals' });
    await expect(totals.getByLabel('Amount before GST')).toHaveText(rupees(100_000));
    await expect(totals.getByLabel('GST', { exact: true })).toHaveText(rupees(18_000));
    await expect(totals.getByLabel('Bill total')).toHaveText(rupees(118_000));
    await expect(totals.getByLabel('TDS deducted')).toHaveText(rupees(2_000));
    await expect(totals.getByLabel('Net payable')).toHaveText(rupees(116_000));

    // A lower-deduction certificate changes the rate; it goes back to 2% for this test.
    await appPage.getByLabel(/^TDS rate/).fill('1');
    await expect(totals.getByLabel('TDS deducted')).toHaveText(rupees(1_000));
    await appPage.getByLabel(/^TDS rate/).fill('2');

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${invoiceNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('TDS', { exact: true })).toHaveText(
      '194C · Contractors and subcontractors at 2%',
    );
    await expect(totals.getByLabel('Bill total')).toHaveText(rupees(118_000));
    await expect(totals.getByLabel('TDS deducted')).toHaveText(rupees(2_000));
    await expect(totals.getByLabel('Net payable')).toHaveText(rupees(116_000));

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    const billId = appPage.url().split('/').pop()!;
    await approve(billId);
    await appPage.reload();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');

    await appPage.getByRole('button', { name: 'Post bill' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Post bill ${invoiceNumber}` });
    await chooseFrom(appPage, 'Supplier payable ledger', creditors.name);
    await chooseFrom(appPage, 'Input GST ledger', inputGst.name);
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog.getByText('Choose the TDS payable ledger.')).toBeVisible();
    await chooseFrom(appPage, 'TDS payable ledger', tdsPayable.name);
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Posted');
    const payments = appPage.getByRole('region', { name: 'Payments' });
    await expect(payments.getByLabel('Remaining payable')).toHaveText(rupees(116_000));

    // TDS payable is credited ₹2,000; the contractor is owed the net ₹1,16,000.
    await openCompany(appPage, company);
    await appPage
      .getByRole('grid', { name: 'Ledgers' })
      .getByRole('row', { name: new RegExp(tdsPayable.name) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: tdsPayable.name })).toBeVisible();
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${rupees(2_000)} Cr`);
    await expect(await payableToParty(appPage, company, contractor)).toHaveText(rupees(116_000));
  });

  test('payment is limited to the net payable', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await chooseFrom(appPage, 'Supplier', 'Pune RCC');
    const row = appPage
      .getByRole('table', { name: 'Bill allocation' })
      .getByRole('row', { name: new RegExp(invoiceNumber) });
    await expect(row).toContainText(rupees(118_000));
    await expect(row).toContainText(rupees(116_000));

    await appPage.getByLabel('UTR / reference number').fill('ICIC2026110300077');
    await chooseFrom(appPage, 'Pay from', bank.name);
    await appPage.getByLabel(`Pay against ${invoiceNumber}`).fill('118000');
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(row).toContainText(`More than the ${rupees(116_000)} outstanding on this bill.`);

    await appPage.getByRole('button', { name: `Pay ${invoiceNumber} in full` }).click();
    await expect(appPage.getByLabel('Payment total')).toHaveText(rupees(116_000));
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();
    await expect(appPage.getByLabel('Amount paid')).toHaveText(rupees(116_000));

    await openBill(appPage, company, invoiceNumber);
    await expect(appPage.getByLabel('Payment status')).toHaveText('Paid');
    await expect(
      appPage.getByRole('region', { name: 'Payments' }).getByLabel('Remaining payable'),
    ).toHaveText(rupees(0));
    await expect(await payableToParty(appPage, company, contractor)).toHaveText(rupees(0));
  });

  test('the server checks the TDS section, rate and ledger', async () => {
    const bill = (overrides: Record<string, unknown>) =>
      accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: contractor.id,
          supplierInvoiceNumber: `PRC/${randomDigits(5)}`,
          invoiceDate: today,
          dueDate: today,
          narration: '',
          lines: [
            {
              description: 'Shuttering labour',
              ledgerId: rccWork.id,
              quantityMilli: 1000,
              ratePaise: 5_000_000,
              taxRate: 0,
            },
          ],
          ...overrides,
        },
      });

    const noRate = await bill({ tdsSection: '194C', tdsRateBp: 0 });
    expect(noRate.status()).toBe(400);
    expect(await noRate.json()).toMatchObject({
      fieldErrors: { tdsRateBp: 'Enter a TDS rate above 0% and up to 30%.' },
    });
    const noSection = await bill({ tdsSection: null, tdsRateBp: 100 });
    expect(await noSection.json()).toMatchObject({
      fieldErrors: { tdsSection: 'Choose the TDS section for this rate.' },
    });
    const unknown = await bill({ tdsSection: '195', tdsRateBp: 100 });
    expect(await unknown.json()).toMatchObject({
      fieldErrors: { tdsSection: 'Choose the TDS section.' },
    });

    // ₹50,000 at 1% under 194C: the server works out ₹500 itself.
    const created = await bill({ tdsSection: '194C', tdsRateBp: 100 });
    expect(created.status()).toBe(201);
    const draft = (await created.json()) as Bill;
    expect(draft).toMatchObject({ totalPaise: 5_000_000, tdsPaise: 50_000, tdsRateBp: 100 });
    expect(
      (await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/submit`)).status(),
    ).toBe(200);
    await approve(draft.id);

    const post = (tdsLedgerId: string | null) =>
      accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/post`, {
        data: { payableLedgerId: creditors.id, taxLedgerId: null, tdsLedgerId },
      });
    expect(await (await post(null)).json()).toMatchObject({
      fieldErrors: { tdsLedgerId: 'Choose the TDS payable ledger.' },
    });
    expect(await (await post(bank.id)).json()).toMatchObject({
      fieldErrors: { tdsLedgerId: 'Choose a liability ledger for TDS payable.' },
    });
    const posted = await post(tdsPayable.id);
    expect(posted.status()).toBe(200);
    const voucherId = ((await posted.json()) as Bill).voucher!.id;
    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${voucherId}`)
    ).json()) as { lines: { ledgerId: string; debitPaise: number; creditPaise: number }[] };
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise }) => [
        ledgerId,
        debitPaise,
        creditPaise,
      ]),
    ).toEqual([
      [rccWork.id, 5_000_000, 0],
      [tdsPayable.id, 0, 50_000],
      [creditors.id, 0, 4_950_000],
    ]);

    const open = (await (
      await accountantApi.get(`/api/c/${company.id}/payments/open-bills?partyId=${contractor.id}`)
    ).json()) as { billId: string; outstandingPaise: number }[];
    expect(open).toEqual([
      expect.objectContaining({ billId: draft.id, outstandingPaise: 4_950_000 }),
    ]);
  });
});
