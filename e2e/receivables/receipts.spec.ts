import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Company,
  type Invoice,
  type Ledger,
  type OpenInvoice,
  type Party,
  type Receipt,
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

async function openInvoice(page: Page, company: Company, invoice: Invoice) {
  await openSection(page, company, 'Client invoices');
  await page
    .getByRole('grid', { name: 'Invoices' })
    .getByRole('row', { name: new RegExp(invoice.invoiceNumber) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Invoice ${invoice.invoiceNumber}` }),
  ).toBeVisible();
}

async function receivableFromParty(page: Page, company: Company, party: Party) {
  await openSection(page, company, 'Parties');
  await page
    .getByRole('grid', { name: 'Parties' })
    .getByRole('row', { name: new RegExp(`^${party.code}`) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: party.name })).toBeVisible();
  return page.getByRole('region', { name: 'Party ledger' }).getByLabel('Receivable from party');
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F2.15 Customer receipts and allocation', () => {
  test.skip(({ target }) => target !== 'web', 'Customer receipts are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let revenue: Ledger;
  let debtors: Ledger;
  let bank: Ledger;
  let expenses: Ledger;
  let customer: Party;
  let otherCustomer: Party;
  let supplier: Party;
  let first: Invoice;
  let second: Invoice;

  /** A one-line invoice for `amount` rupees without GST, taken through approval and posting. */
  const postedInvoice = async (party: Party, amount: number) => {
    const created = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: party.id,
        invoiceDate: today,
        dueDate: today,
        projectId: null,
        siteId: null,
        placeOfSupply: '27',
        narration: '',
        lines: [
          {
            description: 'RA bill civil works',
            ledgerId: revenue.id,
            quantityMilli: 1000,
            ratePaise: amount * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const invoice = (await created.json()) as Invoice;
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${invoice.id}/submit`)
    ).json()) as Invoice;
    const approved = await approverApi.post(
      `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approved.status()).toBe(200);
    const posted = await accountantApi.post(`/api/c/${company.id}/invoices/${invoice.id}/post`, {
      data: { receivableLedgerId: debtors.id, taxLedgerId: null },
    });
    expect(posted.status()).toBe(200);
    return (await posted.json()) as Invoice;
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
    const owner = createUser('rcpt-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Customer receipts');
    accountant = createUser('rcpt-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('rcpt-approver');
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
    revenue = await ledger('Contract revenue', 'income');
    debtors = await ledger('Sundry debtors', 'asset');
    bank = await ledger('HDFC current account', 'asset');
    expenses = await ledger('Site expenses', 'expense');

    const party = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    customer = await party('CUS-SHREE', 'Shree Developers', 'customer');
    otherCustomer = await party('CUS-PRES', 'Prestige Estates', 'customer');
    supplier = await party('SUP-ACC', 'ACC Cement Traders', 'supplier');
    first = await postedInvoice(customer, 200_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('Ex 14: ₹75,000 received on a ₹2,00,000 invoice leaves ₹1,25,000 receivable', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Customer receipts');
    await expect(appPage.getByRole('grid', { name: 'Receipts' })).toContainText('No receipts yet.');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New customer receipt' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: 'Customer', exact: true }).click();
    await appPage.getByRole('option', { name: /Shree Developers/ }).click();
    const allocation = appPage.getByRole('table', { name: 'Invoice allocation' });
    const row = allocation.getByRole('row', { name: new RegExp(first.invoiceNumber) });
    await expect(row).toContainText(rupees(200_000));

    await expect(appPage.getByRole('combobox', { name: /^Payment mode/ })).toHaveText(
      'Bank transfer',
    );
    await appPage.getByLabel('UTR / reference number').fill('HDFCR52026111400001');
    await appPage.getByRole('combobox', { name: /^Receive into/ }).click();
    await appPage.getByRole('option', { name: bank.name }).click();

    // More than is outstanding on the invoice is refused before anything is saved.
    const receiveInput = appPage.getByLabel(`Receive against ${first.invoiceNumber}`);
    await receiveInput.fill('205000');
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(row).toContainText(
      `More than the ${rupees(200_000)} outstanding on this invoice.`,
    );

    await receiveInput.fill('75000');
    await expect(appPage.getByLabel('Allocated total')).toHaveText(rupees(75_000));
    await expect(appPage.getByLabel('Unallocated balance')).toHaveText(rupees(0));
    await expect(appPage.getByLabel('Receipt total')).toHaveText(rupees(75_000));
    await appPage.getByRole('button', { name: 'Record receipt' }).click();

    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();
    await expect(appPage.getByText(/^Receipt recorded as voucher RV\/.+\.$/)).toBeVisible();
    await expect(appPage.getByLabel('Allocation status')).toHaveText('Allocated');
    await expect(appPage.getByLabel('Amount received')).toHaveText(rupees(75_000));
    await expect(appPage.getByLabel('Allocated', { exact: true })).toHaveText(rupees(75_000));
    await expect(appPage.getByLabel('Unallocated', { exact: true })).toHaveText(rupees(0));
    const settled = appPage.getByRole('table', { name: 'Invoices settled' });
    await expect(settled.getByRole('row', { name: new RegExp(first.invoiceNumber) })).toContainText(
      rupees(75_000),
    );

    // The invoice records the receipt and shows ₹1,25,000 remaining receivable.
    await settled.getByRole('row', { name: new RegExp(first.invoiceNumber) }).click();
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Part received');
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(rupees(125_000));
    const receipts = appPage.getByRole('region', { name: 'Receipts' });
    await expect(receipts.getByLabel('Received')).toHaveText(rupees(75_000));
    await expect(receipts.getByLabel('Remaining receivable')).toHaveText(rupees(125_000));
    await expect(receipts.getByRole('table', { name: 'Invoice receipts' })).toContainText(
      'HDFCR52026111400001',
    );

    await expect(await receivableFromParty(appPage, company, customer)).toHaveText(rupees(125_000));
    await openSection(appPage, company, 'Client invoices');
    await expect(
      appPage
        .getByRole('grid', { name: 'Invoices' })
        .getByRole('row', { name: new RegExp(first.invoiceNumber) }),
    ).toContainText(rupees(125_000));
  });

  test('an unallocated receipt is kept on account and allocated later without double-counting receivable', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New customer receipt' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: 'Customer', exact: true }).click();
    await appPage.getByRole('option', { name: /Shree Developers/ }).click();
    await appPage.getByLabel(/^Amount received/).fill('50000');
    await appPage.getByLabel('UTR / reference number').fill('HDFCR52026111400002');
    await appPage.getByRole('combobox', { name: /^Receive into/ }).click();
    await appPage.getByRole('option', { name: bank.name }).click();
    await expect(appPage.getByLabel('Allocated total')).toHaveText(rupees(0));
    await expect(appPage.getByLabel('Unallocated balance')).toHaveText(rupees(50_000));
    await expect(appPage.getByLabel('Receipt total')).toHaveText(rupees(50_000));
    await appPage.getByRole('button', { name: 'Record receipt' }).click();

    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();
    const unallocatedVoucher = (await appPage.getByRole('heading', { level: 1 }).textContent())!
      .replace('Receipt ', '')
      .trim();
    await expect(appPage.getByLabel('Allocation status')).toHaveText('Unallocated');
    await expect(appPage.getByLabel('Amount received')).toHaveText(rupees(50_000));
    await expect(appPage.getByLabel('Allocated', { exact: true })).toHaveText(rupees(0));
    await expect(appPage.getByLabel('Unallocated', { exact: true })).toHaveText(rupees(50_000));
    await expect(appPage.getByRole('table', { name: 'Invoices settled' })).toContainText(
      `Not allocated to any invoice yet; ${rupees(50_000)} is held on account`,
    );

    // Before allocation: the invoice still has ₹1,25,000 open, while party AR reflects the ₹50,000 credit.
    await openInvoice(appPage, company, first);
    const beforeReceipts = appPage.getByRole('region', { name: 'Receipts' });
    await expect(beforeReceipts.getByLabel('Received')).toHaveText(rupees(75_000));
    await expect(beforeReceipts.getByLabel('Remaining receivable')).toHaveText(rupees(125_000));
    await expect(await receivableFromParty(appPage, company, customer)).toHaveText(rupees(75_000));

    // Allocate the unallocated receipt later against the open invoice.
    await openSection(appPage, company, 'Customer receipts');
    const receiptRow = appPage
      .getByRole('grid', { name: 'Receipts' })
      .getByRole('row', { name: new RegExp(unallocatedVoucher) });
    await expect(receiptRow).toContainText(rupees(50_000));
    await receiptRow.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Receipt ${unallocatedVoucher}` }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Allocate receipt' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Allocate receipt ${unallocatedVoucher}` });
    await dialog.getByLabel(`Allocate to ${first.invoiceNumber}`).fill('60000');
    await dialog.getByRole('button', { name: 'Save allocation' }).click();
    await expect(
      dialog.getByText(`More than the ${rupees(50_000)} unallocated on this receipt.`),
    ).toBeVisible();

    await dialog.getByRole('button', { name: `Allocate ${first.invoiceNumber} in full` }).click();
    await expect(dialog.getByLabel(`Allocate to ${first.invoiceNumber}`)).toHaveValue('50000.00');
    await expect(dialog.getByLabel('Allocating now')).toHaveText(rupees(50_000));
    await expect(dialog.getByLabel('Remaining unallocated')).toHaveText(rupees(0));
    await dialog.getByRole('button', { name: 'Save allocation' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(appPage.getByText('Receipt fully allocated.')).toBeVisible();
    await expect(appPage.getByLabel('Allocation status')).toHaveText('Allocated');
    await expect(appPage.getByLabel('Allocated', { exact: true })).toHaveText(rupees(50_000));
    await expect(appPage.getByLabel('Unallocated', { exact: true })).toHaveText(rupees(0));
    await expect(appPage.getByRole('button', { name: 'Allocate receipt' })).toHaveCount(0);
    await expect(
      appPage
        .getByRole('table', { name: 'Invoices settled' })
        .getByRole('row', { name: new RegExp(first.invoiceNumber) }),
    ).toContainText(rupees(50_000));

    // Invoice balance drops from ₹1,25,000 to ₹75,000, and party AR stays ₹75,000 (no double-counting).
    await openInvoice(appPage, company, first);
    const afterReceipts = appPage.getByRole('region', { name: 'Receipts' });
    await expect(afterReceipts.getByLabel('Received')).toHaveText(rupees(125_000));
    await expect(afterReceipts.getByLabel('Remaining receivable')).toHaveText(rupees(75_000));
    await expect(
      afterReceipts.getByRole('table', { name: 'Invoice receipts' }).getByRole('row'),
    ).toHaveCount(3);
    await expect(await receivableFromParty(appPage, company, customer)).toHaveText(rupees(75_000));
  });

  test('one receipt settles two open invoices in full', async ({ appPage }) => {
    second = await postedInvoice(customer, 40_000);
    await signIn(appPage, accountant);

    // Starting from the part-received invoice fills in what is still owed on it.
    await openInvoice(appPage, company, first);
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New customer receipt' }),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: 'Customer', exact: true })).toHaveValue(
      /Shree Developers/,
    );
    await expect(appPage.getByLabel(`Receive against ${first.invoiceNumber}`)).toHaveValue(
      '75000.00',
    );
    await appPage.getByRole('button', { name: `Receive ${second.invoiceNumber} in full` }).click();
    await expect(appPage.getByLabel(`Receive against ${second.invoiceNumber}`)).toHaveValue(
      '40000.00',
    );
    await expect(appPage.getByLabel('Receipt total')).toHaveText(rupees(115_000));

    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Receive into/ }).click();
    await appPage.getByRole('option', { name: bank.name }).click();
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(appPage.getByText('Enter the cheque number.')).toBeVisible();
    await appPage.getByLabel(/^Cheque number/).fill('884210');
    await appPage.getByRole('button', { name: 'Record receipt' }).click();

    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();
    await expect(appPage.getByLabel('Amount received')).toHaveText(rupees(115_000));
    await expect(appPage.getByLabel('Cheque number')).toHaveText('884210');
    const settled = appPage.getByRole('table', { name: 'Invoices settled' });
    await expect(settled.getByRole('row', { name: new RegExp(first.invoiceNumber) })).toContainText(
      rupees(75_000),
    );
    await expect(
      settled.getByRole('row', { name: new RegExp(second.invoiceNumber) }),
    ).toContainText(rupees(40_000));

    for (const invoice of [first, second]) {
      await openInvoice(appPage, company, invoice);
      await expect(appPage.getByLabel('Receipt status')).toHaveText('Received');
      const section = appPage.getByRole('region', { name: 'Receipts' });
      await expect(section.getByLabel('Remaining receivable')).toHaveText(rupees(0));
      await expect(section.getByRole('button', { name: 'Record receipt' })).toHaveCount(0);
    }

    await expect(await receivableFromParty(appPage, company, customer)).toHaveText(rupees(0));
  });

  test('the server validates amounts, customer invoices, ledgers and receipt voucher lines', async () => {
    const third = await postedInvoice(customer, 30_000);
    const foreign = await postedInvoice(otherCustomer, 15_000);
    const receive = (overrides: Record<string, unknown>) =>
      accountantApi.post(`/api/c/${company.id}/receipts`, {
        data: {
          partyId: customer.id,
          receiptDate: today,
          mode: 'bank_transfer',
          reference: '',
          receivedIntoLedgerId: bank.id,
          receivableLedgerId: debtors.id,
          narration: '',
          amountPaise: 1_000_000,
          allocations: [{ invoiceId: third.id, amountPaise: 600_000 }],
          ...overrides,
        },
      });

    const open = (await (
      await accountantApi.get(`/api/c/${company.id}/receipts/open-invoices?partyId=${customer.id}`)
    ).json()) as OpenInvoice[];
    expect(open.map((inv) => inv.invoiceId)).toEqual([third.id]);

    const fromSupplier = await receive({ partyId: supplier.id });
    expect(fromSupplier.status()).toBe(400);
    expect(await fromSupplier.json()).toMatchObject({
      fieldErrors: { partyId: 'Receipts are recorded from customers.' },
    });

    const overInvoice = await receive({
      amountPaise: 4_000_000,
      allocations: [{ invoiceId: third.id, amountPaise: 3_000_001 }],
    });
    expect(overInvoice.status()).toBe(400);
    expect(await overInvoice.json()).toMatchObject({
      fieldErrors: {
        'allocations.0.amountPaise': `More than the ${rupees(30_000)} outstanding on this invoice.`,
      },
    });

    const otherCustomers = await receive({
      allocations: [{ invoiceId: foreign.id, amountPaise: 100 }],
    });
    expect(otherCustomers.status()).toBe(400);

    const missingReceivable = await receive({ receivableLedgerId: null });
    expect(missingReceivable.status()).toBe(400);
    expect(await missingReceivable.json()).toMatchObject({
      fieldErrors: { receivableLedgerId: 'Choose the customer receivable ledger.' },
    });

    const intoExpense = await receive({ receivedIntoLedgerId: expenses.id });
    expect(intoExpense.status()).toBe(400);
    expect(await intoExpense.json()).toMatchObject({
      fieldErrors: { receivedIntoLedgerId: 'Choose a cash or bank ledger to receive into.' },
    });

    // ₹10,000 received in cash: ₹6,000 allocated to `third` and ₹4,000 kept unallocated.
    const cash = await receive({ mode: 'cash' });
    expect(cash.status()).toBe(201);
    const receipt = (await cash.json()) as Receipt;
    expect(receipt).toMatchObject({
      amountPaise: 1_000_000,
      allocatedPaise: 600_000,
      unallocatedPaise: 400_000,
    });

    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${receipt.voucher.id}`)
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
    expect(voucher).toMatchObject({ type: 'receipt', status: 'posted' });
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise, partyId }) => ({
        ledgerId,
        debitPaise,
        creditPaise,
        partyId,
      })),
    ).toEqual([
      { ledgerId: bank.id, debitPaise: 1_000_000, creditPaise: 0, partyId: null },
      { ledgerId: debtors.id, debitPaise: 0, creditPaise: 1_000_000, partyId: customer.id },
    ]);

    // Allocate the remaining ₹4,000 to the same invoice; total allocated on `third` becomes ₹10,000.
    const allocated = await accountantApi.post(
      `/api/c/${company.id}/receipts/${receipt.id}/allocations`,
      { data: { allocations: [{ invoiceId: third.id, amountPaise: 400_000 }] } },
    );
    expect(allocated.status()).toBe(200);
    expect(await allocated.json()).toMatchObject({
      allocatedPaise: 1_000_000,
      unallocatedPaise: 0,
    });

    const again = await accountantApi.post(
      `/api/c/${company.id}/receipts/${receipt.id}/allocations`,
      { data: { allocations: [{ invoiceId: third.id, amountPaise: 100 }] } },
    );
    expect(again.status()).toBe(409);
    expect(await again.json()).toMatchObject({
      message: 'This receipt is already fully allocated.',
    });

    const after = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${third.id}`)
    ).json()) as Invoice;
    expect(after.receivedPaise).toBe(1_000_000);
  });
});
