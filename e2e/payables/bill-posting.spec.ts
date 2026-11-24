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

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function openParty(page: Page, company: Company, party: Party) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: 'Parties' }).click();
  await page
    .getByRole('grid', { name: 'Parties' })
    .getByRole('row', { name: new RegExp(`^${party.code}`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: party.name })).toBeVisible();
}

async function openBill(page: Page, company: Company, bill: Bill) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: 'Supplier bills' }).click();
  await page
    .getByRole('grid', { name: 'Bills' })
    .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
  ).toBeVisible();
}

test.describe('F2.08 Bill approval and posting', () => {
  test.skip(({ target }) => target !== 'web', 'Bill posting is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let electricity: Ledger;
  let materials: Ledger;
  let creditors: Ledger;
  let inputGst: Ledger;
  let supplier: Party;

  const createBill = async (
    invoiceNumber: string,
    ledger: Ledger,
    ratePaise: number,
    taxRate: number,
    description: string,
  ) => {
    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: invoiceNumber,
        invoiceDate: today,
        dueDate: today,
        narration: '',
        lines: [{ description, ledgerId: ledger.id, quantityMilli: 1000, ratePaise, taxRate }],
      },
    });
    expect(created.status()).toBe(201);
    return (await created.json()) as Bill;
  };

  const submit = async (bill: Bill) => {
    const response = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
    expect(response.status()).toBe(200);
    return (await response.json()) as Bill;
  };

  const approve = async (bill: Bill) => {
    const response = await approverApi.post(
      `/api/c/${company.id}/approvals/${bill.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(response.status()).toBe(200);
  };

  const post = (bill: Bill, accounts: { payableLedgerId: string; taxLedgerId: string | null }) =>
    accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, { data: accounts });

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
    const owner = createUser('post-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Bill posting');
    accountant = createUser('post-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('post-approver');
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
    electricity = await ledger('Office electricity', 'expense');
    materials = await ledger('Site materials', 'expense');
    creditors = await ledger('Sundry creditors', 'liability');
    inputGst = await ledger('Input GST receivable', 'asset');

    const party = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-MSEB',
        name: 'Maharashtra State Electricity Board',
        type: 'supplier',
      },
    });
    expect(party.status()).toBe(201);
    supplier = (await party.json()) as Party;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('Ex 5: a ₹6,000 electricity bill reaches the expense ledger and supplier payable only after posting', async ({
    appPage,
  }) => {
    const invoiceNumber = `MSEB/${randomDigits(6)}`;
    const draft = await createBill(invoiceNumber, electricity, 600_000, 0, 'Office electricity');
    expect(draft.totalPaise).toBe(600_000);

    await signIn(appPage, accountant);
    const notPosted = async () => {
      await openLedger(appPage, company, electricity);
      await expect(appPage.getByLabel('Closing balance')).toHaveText(formatPaise(0));
      await expect(appPage.getByRole('grid', { name: 'Ledger entries' })).toContainText(
        'No posted entries in this period.',
      );
      await openParty(appPage, company, supplier);
      await expect(
        appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Payable to party'),
      ).toHaveText(formatPaise(0));
    };

    // A draft bill touches no ledger and cannot be posted.
    await notPosted();
    await openBill(appPage, company, draft);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');
    await expect(appPage.getByRole('button', { name: 'Post bill' })).toHaveCount(0);

    // Submitted, then approved: still nothing in the ledgers until it is posted.
    const submitted = await submit(draft);
    await appPage.reload();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await expect(appPage.getByRole('button', { name: 'Post bill' })).toHaveCount(0);
    await approve(submitted);
    await notPosted();

    await openBill(appPage, company, draft);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post bill' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Post bill ${invoiceNumber}` });
    await expect(dialog.getByLabel(/^Input GST ledger/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog.getByText('Choose the supplier payable ledger.')).toBeVisible();
    await dialog.getByRole('combobox', { name: /^Supplier payable ledger/ }).click();
    await appPage.getByRole('option', { name: creditors.name }).click();
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByText(/^Posted as voucher .+\.$/)).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Posted');
    const voucherNumber = (await appPage
      .getByRole('link', { name: 'Voucher', exact: true })
      .textContent())!;
    expect(voucherNumber).not.toBe('');
    await expect(appPage.getByRole('button', { name: 'Post bill' })).toHaveCount(0);

    // The expense ledger is debited ₹6,000.
    await openLedger(appPage, company, electricity);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(600_000)} Dr`);
    const entry = appPage
      .getByRole('grid', { name: 'Ledger entries' })
      .getByRole('row', { name: new RegExp(voucherNumber) });
    await expect(entry).toContainText(`Bill ${invoiceNumber} from ${draft.partyName}`);
    await expect(entry).toContainText(formatPaise(600_000));

    // The supplier is owed ₹6,000 through the payable ledger.
    await openParty(appPage, company, supplier);
    const partyLedger = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(partyLedger.getByLabel('Payable to party')).toHaveText(formatPaise(600_000));
    const payable = partyLedger
      .getByRole('grid', { name: 'Party transactions' })
      .getByRole('row', { name: new RegExp(voucherNumber) });
    await expect(payable).toContainText(creditors.name);
    await expect(payable).toContainText('Payable');

    // The posted voucher opens from the bill.
    await openBill(appPage, company, draft);
    await appPage.getByRole('link', { name: 'Voucher', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(voucherNumber) }),
    ).toBeVisible();
  });

  test('only approved bills are posted, to a liability payable and an input GST ledger', async () => {
    const accounts = { payableLedgerId: creditors.id, taxLedgerId: inputGst.id };
    const draft = await createBill(`DSM/${randomDigits(6)}`, materials, 1_000_000, 18, 'Cement');
    expect(draft.totalPaise).toBe(1_180_000);

    const early = await post(draft, accounts);
    expect(early.status()).toBe(409);
    expect(await early.json()).toMatchObject({ message: 'Only approved bills can be posted.' });
    const submitted = await submit(draft);
    expect((await post(submitted, accounts)).status()).toBe(409);
    await approve(submitted);

    const noGst = await post(draft, { payableLedgerId: creditors.id, taxLedgerId: null });
    expect(noGst.status()).toBe(400);
    expect(await noGst.json()).toMatchObject({
      fieldErrors: { taxLedgerId: 'Choose the input GST ledger.' },
    });
    const expensePayable = await post(draft, { ...accounts, payableLedgerId: materials.id });
    expect(expensePayable.status()).toBe(400);
    expect(await expensePayable.json()).toMatchObject({
      fieldErrors: { payableLedgerId: 'Choose a liability ledger for the supplier payable.' },
    });

    const posted = await post(draft, accounts);
    expect(posted.status()).toBe(200);
    const bill = (await posted.json()) as Bill;
    expect(bill.status).toBe('posted');
    expect(bill.voucher?.number).toBeTruthy();

    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${bill.voucher!.id}`)
    ).json()) as {
      status: string;
      lines: { ledgerId: string; debitPaise: number; creditPaise: number }[];
    };
    expect(voucher.status).toBe('posted');
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise }) => ({
        ledgerId,
        debitPaise,
        creditPaise,
      })),
    ).toEqual([
      { ledgerId: materials.id, debitPaise: 1_000_000, creditPaise: 0 },
      { ledgerId: inputGst.id, debitPaise: 180_000, creditPaise: 0 },
      { ledgerId: creditors.id, debitPaise: 0, creditPaise: 1_180_000 },
    ]);

    const again = await post(draft, accounts);
    expect(again.status()).toBe(409);
    expect(await again.json()).toMatchObject({ message: 'This bill is already posted.' });
  });
});
