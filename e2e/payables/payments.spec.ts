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

async function openSection(page: Page, company: Company, section: string, heading = section) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openBill(page: Page, company: Company, bill: Bill) {
  await openSection(page, company, 'Supplier bills');
  await page
    .getByRole('grid', { name: 'Bills' })
    .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
  ).toBeVisible();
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

test.describe('F2.09 Supplier payments', () => {
  test.skip(({ target }) => target !== 'web', 'Supplier payments are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let cement: Ledger;
  let creditors: Ledger;
  let bank: Ledger;
  let supplier: Party;
  let otherSupplier: Party;
  let first: Bill;
  let second: Bill;

  /** A one-line bill for `amount` rupees without GST, taken through approval and posting. */
  const postedBill = async (party: Party, invoiceNumber: string, amount: number) => {
    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: party.id,
        supplierInvoiceNumber: invoiceNumber,
        invoiceDate: today,
        dueDate: today,
        narration: '',
        lines: [
          {
            description: 'OPC 53 cement',
            ledgerId: cement.id,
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
    const approved = await approverApi.post(
      `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approved.status()).toBe(200);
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
    const owner = createUser('pay-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Supplier payments');
    accountant = createUser('pay-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('pay-approver');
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
    creditors = await ledger('Sundry creditors', 'liability');
    bank = await ledger('HDFC current account', 'asset');

    const party = async (code: string, name: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type: 'supplier' },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    supplier = await party('SUP-SCT', 'Shree Cement Traders');
    otherSupplier = await party('SUP-ULT', 'Ultra Building Supplies');
    first = await postedBill(supplier, `SCT/${randomDigits(5)}`, 90_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('Ex 15: ₹40,000 paid on a ₹90,000 bill leaves ₹50,000 payable', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier payment' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: /Shree Cement Traders/ }).click();
    const allocation = appPage.getByRole('table', { name: 'Bill allocation' });
    const row = allocation.getByRole('row', { name: new RegExp(first.supplierInvoiceNumber) });
    await expect(row).toContainText(rupees(90_000));

    await expect(appPage.getByRole('combobox', { name: /^Payment mode/ })).toHaveText(
      'Bank transfer',
    );
    await appPage.getByLabel('UTR / reference number').fill('HDFCN52026110312345');
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: bank.name }).click();

    // More than is outstanding is refused before anything is saved.
    const amount = appPage.getByLabel(`Pay against ${first.supplierInvoiceNumber}`);
    await amount.fill('95000');
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(row).toContainText(`More than the ${rupees(90_000)} outstanding on this bill.`);

    await amount.fill('40000');
    await expect(appPage.getByLabel('Payment total')).toHaveText(rupees(40_000));
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();
    await expect(appPage.getByText(/^Payment recorded as voucher PV\/.+\.$/)).toBeVisible();
    await expect(appPage.getByLabel('Amount paid')).toHaveText(rupees(40_000));
    await expect(appPage.getByLabel('Payment mode')).toHaveText('Bank transfer');
    const paid = appPage.getByRole('table', { name: 'Bills paid' });
    await expect(paid.getByRole('row')).toHaveCount(3);
    await expect(
      paid.getByRole('row', { name: new RegExp(first.supplierInvoiceNumber) }),
    ).toContainText(rupees(40_000));

    // The bill records the payment and shows what is left to pay.
    await paid.getByRole('row', { name: new RegExp(first.supplierInvoiceNumber) }).click();
    await expect(appPage.getByLabel('Payment status')).toHaveText('Part paid');
    const payments = appPage.getByRole('region', { name: 'Payments' });
    await expect(payments.getByLabel('Paid')).toHaveText(rupees(40_000));
    await expect(payments.getByLabel('Remaining payable')).toHaveText(rupees(50_000));
    await expect(payments.getByRole('table', { name: 'Bill payments' })).toContainText(
      'HDFCN52026110312345',
    );

    await expect(await payableToParty(appPage, company, supplier)).toHaveText(rupees(50_000));
    await openSection(appPage, company, 'Supplier bills');
    await expect(
      appPage
        .getByRole('grid', { name: 'Bills' })
        .getByRole('row', { name: new RegExp(first.supplierInvoiceNumber) }),
    ).toContainText(rupees(50_000));
  });

  test('one payment settles two bills', async ({ appPage }) => {
    second = await postedBill(supplier, `SCT/${randomDigits(5)}`, 30_000);
    await signIn(appPage, accountant);

    // Starting from the part-paid bill fills in what is still owed on it.
    await openBill(appPage, company, first);
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier payment' }),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: /^Supplier/ })).toHaveValue(
      /Shree Cement Traders/,
    );
    await expect(appPage.getByLabel(`Pay against ${first.supplierInvoiceNumber}`)).toHaveValue(
      '50000.00',
    );
    await appPage
      .getByRole('button', { name: `Pay ${second.supplierInvoiceNumber} in full` })
      .click();
    await expect(appPage.getByLabel(`Pay against ${second.supplierInvoiceNumber}`)).toHaveValue(
      '30000.00',
    );
    await expect(appPage.getByLabel('Payment total')).toHaveText(rupees(80_000));

    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: bank.name }).click();
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByText('Enter the cheque number.')).toBeVisible();
    await appPage.getByLabel(/^Cheque number/).fill('004512');
    await appPage.getByRole('button', { name: 'Record payment' }).click();

    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();
    await expect(appPage.getByLabel('Amount paid')).toHaveText(rupees(80_000));
    await expect(appPage.getByLabel('Cheque number')).toHaveText('004512');
    const paid = appPage.getByRole('table', { name: 'Bills paid' });
    await expect(
      paid.getByRole('row', { name: new RegExp(first.supplierInvoiceNumber) }),
    ).toContainText(rupees(50_000));
    await expect(
      paid.getByRole('row', { name: new RegExp(second.supplierInvoiceNumber) }),
    ).toContainText(rupees(30_000));

    // Both bills are now fully paid.
    for (const bill of [first, second]) {
      await openBill(appPage, company, bill);
      await expect(appPage.getByLabel('Payment status')).toHaveText('Paid');
      const payments = appPage.getByRole('region', { name: 'Payments' });
      await expect(payments.getByLabel('Remaining payable')).toHaveText(rupees(0));
      await expect(payments.getByRole('button', { name: 'Record payment' })).toHaveCount(0);
    }
    await expect(
      appPage
        .getByRole('region', { name: 'Payments' })
        .getByRole('table', { name: 'Bill payments' })
        .getByRole('row'),
    ).toHaveCount(2);
    const firstPayments = async () => {
      await openBill(appPage, company, first);
      return appPage.getByRole('table', { name: 'Bill payments' }).getByRole('row');
    };
    await expect(await firstPayments()).toHaveCount(3);

    await expect(await payableToParty(appPage, company, supplier)).toHaveText(rupees(0));
    await openSection(appPage, company, 'Supplier payments');
    await expect(appPage.getByRole('grid', { name: 'Payments' }).getByRole('row')).toHaveCount(3);
  });

  test('the server checks the amounts, the bills and the ledger paid from', async () => {
    const third = await postedBill(supplier, `SCT/${randomDigits(5)}`, 20_000);
    const foreign = await postedBill(otherSupplier, `ULT/${randomDigits(5)}`, 10_000);
    const pay = (overrides: Record<string, unknown>) =>
      accountantApi.post(`/api/c/${company.id}/payments`, {
        data: {
          partyId: supplier.id,
          paymentDate: today,
          mode: 'bank_transfer',
          reference: '',
          paidFromLedgerId: bank.id,
          narration: '',
          allocations: [{ billId: third.id, amountPaise: 500_000 }],
          ...overrides,
        },
      });

    const open = (await (
      await accountantApi.get(`/api/c/${company.id}/payments/open-bills?partyId=${supplier.id}`)
    ).json()) as OpenBill[];
    expect(open.map((bill) => bill.billId)).toEqual([third.id]);

    const tooMuch = await pay({ allocations: [{ billId: third.id, amountPaise: 2_000_001 }] });
    expect(tooMuch.status()).toBe(400);
    expect(await tooMuch.json()).toMatchObject({
      fieldErrors: {
        'allocations.0.amountPaise': `More than the ${rupees(20_000)} outstanding on this bill.`,
      },
    });
    const settled = await pay({ allocations: [{ billId: first.id, amountPaise: 100 }] });
    expect(await settled.json()).toMatchObject({
      fieldErrors: {
        'allocations.0.amountPaise': 'Choose an unpaid posted bill from this supplier.',
      },
    });
    const otherSuppliers = await pay({ allocations: [{ billId: foreign.id, amountPaise: 100 }] });
    expect(otherSuppliers.status()).toBe(400);
    const noCheque = await pay({ mode: 'cheque' });
    expect(await noCheque.json()).toMatchObject({
      fieldErrors: { reference: 'Enter the cheque number.' },
    });
    const fromExpense = await pay({ paidFromLedgerId: cement.id });
    expect(await fromExpense.json()).toMatchObject({
      fieldErrors: { paidFromLedgerId: 'Choose a cash or bank ledger to pay from.' },
    });

    // A cash part-payment posts a payment voucher: payable debited, cash credited.
    const cash = await pay({ mode: 'cash' });
    expect(cash.status()).toBe(201);
    const payment = (await cash.json()) as { amountPaise: number; voucher: { id: string } };
    expect(payment.amountPaise).toBe(500_000);
    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${payment.voucher.id}`)
    ).json()) as {
      type: string;
      status: string;
      lines: {
        ledgerId: string;
        debitPaise: number;
        creditPaise: number;
        partyId: string | null;
      }[];
    };
    expect(voucher).toMatchObject({ type: 'payment', status: 'posted' });
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise, partyId }) => ({
        ledgerId,
        debitPaise,
        creditPaise,
        partyId,
      })),
    ).toEqual([
      { ledgerId: creditors.id, debitPaise: 500_000, creditPaise: 0, partyId: supplier.id },
      { ledgerId: bank.id, debitPaise: 0, creditPaise: 500_000, partyId: null },
    ]);
    const after = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${third.id}`)
    ).json()) as Bill;
    expect(after.paidPaise).toBe(500_000);
  });
});
