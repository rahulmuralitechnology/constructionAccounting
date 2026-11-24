import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Bill,
  type Company,
  type Ledger,
  type OpenBill,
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

const rupees = (amount: number) => formatPaise(Math.round(amount * 100));

test.describe('F2.12 Purchase returns and debit notes', () => {
  test.skip(({ target }) => target !== 'web', 'Debit notes are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let cement: Ledger;
  let returns: Ledger;
  let creditors: Ledger;
  let inputGst: Ledger;
  let supplier: Party;
  let bill: Bill;

  /** 100 bags of cement at ₹380 with 28% GST: ₹48,640. Posted unless `stopAt` says otherwise. */
  const cementBill = async (stopAt: 'draft' | 'approved' | 'posted' = 'posted') => {
    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: `ACC/${randomDigits(6)}`,
        invoiceDate: today,
        dueDate: today,
        narration: '',
        lines: [
          {
            description: 'OPC 53 cement, 50 kg bags',
            ledgerId: cement.id,
            quantityMilli: 100_000,
            ratePaise: 38_000,
            taxRate: 28,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const draft = (await created.json()) as Bill;
    if (stopAt === 'draft') return draft;
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/submit`)
    ).json()) as Bill;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: '' } },
        )
      ).status(),
    ).toBe(200);
    if (stopAt === 'approved') return submitted;
    const posted = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/post`, {
      data: { payableLedgerId: creditors.id, taxLedgerId: inputGst.id, tdsLedgerId: null },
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
    const owner = createUser('dn-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Debit notes');
    accountant = createUser('dn-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('dn-approver');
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
    cement = await ledger('Cement purchases', 'expense');
    returns = await ledger('Purchase returns', 'expense');
    creditors = await ledger('Sundry creditors', 'liability');
    inputGst = await ledger('Input GST', 'asset');

    const party = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'SUP-ACC', name: 'ACC Cement Depot', type: 'supplier' },
    });
    expect(party.status()).toBe(201);
    supplier = (await party.json()) as Party;
    bill = await cementBill();
    expect(bill.totalPaise).toBe(4_864_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('a debit note against a bill reduces its outstanding amount and appears in the party ledger', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');
    await appPage
      .getByRole('grid', { name: 'Bills' })
      .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
    ).toBeVisible();
    const payments = appPage.getByRole('region', { name: 'Payments' });
    await expect(payments.getByLabel('Remaining payable')).toHaveText(rupees(48_640));

    // 20 damaged bags go back: ₹7,600 plus 28% GST.
    const notes = appPage.getByRole('region', { name: 'Debit notes' });
    await notes.getByRole('button', { name: 'Raise debit note' }).click();
    const dialog = appPage.getByRole('dialog', {
      name: `Debit note against bill ${bill.supplierInvoiceNumber}`,
    });
    await expect(dialog).toContainText(`${rupees(48_640)} is outstanding on this bill.`);
    await dialog.getByLabel(/^Reason/).fill('20 damaged bags returned');
    await appPage.getByRole('combobox', { name: /^Credit to ledger/ }).clear();
    await chooseFrom(appPage, 'Credit to ledger', returns.name);
    await expect(appPage.getByRole('combobox', { name: /^GST rate/ })).toHaveText('28%');

    const amount = dialog.getByLabel(/^Amount before GST/);
    await amount.fill('40000');
    await chooseFrom(appPage, 'Input GST ledger', inputGst.name);
    await dialog.getByRole('button', { name: 'Raise debit note' }).click();
    await expect(
      dialog.getByText(`With GST this is more than the ${rupees(48_640)} outstanding on the bill.`),
    ).toBeVisible();

    await amount.fill('7600');
    await expect(dialog.getByLabel('Debit note total')).toHaveText(rupees(9_728));
    await dialog.getByRole('button', { name: 'Raise debit note' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByText(/^Debit note JV\/.+ raised\.$/)).toBeVisible();

    const row = notes.getByRole('table', { name: 'Bill debit notes' }).getByRole('row', {
      name: /20 damaged bags returned/,
    });
    await expect(row).toContainText(returns.name);
    await expect(row).toContainText(rupees(9_728));
    await expect(payments.getByLabel('Debit notes')).toHaveText(rupees(9_728));
    await expect(payments.getByLabel('Remaining payable')).toHaveText(rupees(38_912));
    await expect(appPage.getByLabel('Payment status')).toHaveText('Unpaid');

    // The bills list and the payment form use the reduced amount.
    await openSection(appPage, company, 'Supplier bills');
    await expect(
      appPage
        .getByRole('grid', { name: 'Bills' })
        .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) }),
    ).toContainText(rupees(38_912));
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await chooseFrom(appPage, 'Supplier', 'ACC Cement');
    await expect(
      appPage
        .getByRole('table', { name: 'Bill allocation' })
        .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) }),
    ).toContainText(rupees(38_912));

    // The party ledger shows the debit note and the lower payable.
    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: /^SUP-ACC/ })
      .click();
    const partyLedger = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(partyLedger.getByLabel('Payable to party')).toHaveText(rupees(38_912));
    const entry = partyLedger
      .getByRole('grid', { name: 'Party transactions' })
      .getByRole('row', { name: /Debit note against bill/ });
    await expect(entry).toContainText(
      `Debit note against bill ${bill.supplierInvoiceNumber}: 20 damaged bags returned`,
    );
    await expect(entry).toContainText(rupees(9_728));

    // Purchase returns is credited the amount before GST.
    await openCompany(appPage, company);
    await appPage
      .getByRole('grid', { name: 'Ledgers' })
      .getByRole('row', { name: new RegExp(returns.name) })
      .click();
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${rupees(7_600)} Cr`);
  });

  test('the server checks the bill, the date, the amount and the ledgers', async () => {
    const raise = (target: Bill, overrides: Record<string, unknown> = {}) =>
      accountantApi.post(`/api/c/${company.id}/bills/${target.id}/debit-notes`, {
        data: {
          noteDate: today,
          reason: 'Short supply of 5 bags',
          returnLedgerId: returns.id,
          amountPaise: 190_000,
          taxRate: 0,
          taxLedgerId: null,
          ...overrides,
        },
      });

    for (const unposted of [await cementBill('draft'), await cementBill('approved')]) {
      const refused = await raise(unposted);
      expect(refused.status()).toBe(409);
      expect(await refused.json()).toMatchObject({
        message: 'Debit notes can only be raised against posted bills.',
      });
    }
    const early = await raise(bill, { noteDate: '2020-01-01' });
    expect(await early.json()).toMatchObject({
      fieldErrors: { noteDate: 'The debit note cannot be dated before the bill.' },
    });
    const tooMuch = await raise(bill, { amountPaise: 3_891_201 });
    expect(await tooMuch.json()).toMatchObject({
      fieldErrors: {
        amountPaise: `With GST this is more than the ${rupees(38_912)} outstanding on the bill.`,
      },
    });
    const liability = await raise(bill, { returnLedgerId: creditors.id });
    expect(await liability.json()).toMatchObject({
      fieldErrors: { returnLedgerId: 'Choose an expense, income or asset ledger to credit.' },
    });
    const noGst = await raise(bill, { taxRate: 28 });
    expect(await noGst.json()).toMatchObject({
      fieldErrors: { taxLedgerId: 'Choose the input GST ledger.' },
    });

    // ₹1,900 for 5 short-supplied bags, without GST.
    const raised = await raise(bill);
    expect(raised.status()).toBe(201);
    const updated = (await raised.json()) as Bill;
    expect(updated.debitNotePaise).toBe(972_800 + 190_000);
    const note = updated.debitNotes.at(-1)!;
    expect(note).toMatchObject({ amountPaise: 190_000, taxPaise: 0, totalPaise: 190_000 });
    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${note.voucher.id}`)
    ).json()) as {
      status: string;
      lines: {
        ledgerId: string;
        debitPaise: number;
        creditPaise: number;
        partyId: string | null;
      }[];
    };
    expect(voucher.status).toBe('posted');
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise, partyId }) => [
        ledgerId,
        debitPaise,
        creditPaise,
        partyId,
      ]),
    ).toEqual([
      [creditors.id, 190_000, 0, supplier.id],
      [returns.id, 0, 190_000, null],
    ]);
    const open = (await (
      await accountantApi.get(`/api/c/${company.id}/payments/open-bills?partyId=${supplier.id}`)
    ).json()) as OpenBill[];
    // ₹38,912 left after the first note, less this ₹1,900 note.
    expect(open.find((entry) => entry.billId === bill.id)?.outstandingPaise).toBe(
      3_891_200 - 190_000,
    );
  });
});
