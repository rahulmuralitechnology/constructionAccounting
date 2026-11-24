import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  buildXlsx,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  trialBalanceTotals,
  type BankAccount,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type Party,
  type Payment,
  type Receipt,
  type TrialBalance,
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

function toDmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F6.04 Bank statement import and reconciliation', () => {
  test.skip(({ target }) => target !== 'web', 'Bank reconciliation is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;

  let hdfc: BankAccount;
  let icici: BankAccount;
  let cement: Ledger;
  let bankCharges: Ledger;
  let creditors: Ledger;
  let revenue: Ledger;
  let debtors: Ledger;
  let supplier: Party;
  let customer: Party;
  let payment1: Payment;
  let receipt1: Receipt;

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

    const owner = createUser('rec-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Bank Reconciliation');
    accountant = createUser('rec-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('rec-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const createLedger = async (name: string, nature: string, exact = false) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: exact ? name : `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };
    cement = await createLedger('Cement purchases', 'expense');
    bankCharges = await createLedger('Bank Charges', 'expense', true);
    creditors = await createLedger('Sundry creditors', 'liability');
    revenue = await createLedger('Contract revenue', 'income');
    debtors = await createLedger('Sundry debtors', 'asset');

    const createAccount = async (payload: Record<string, unknown>) => {
      const res = await accountantApi.post(`/api/c/${company.id}/bank-accounts`, {
        data: payload,
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as BankAccount;
    };
    hdfc = await createAccount({
      accountType: 'bank',
      name: 'HDFC Current Account',
      bankName: 'HDFC Bank',
      accountNumber: '50200011223344',
      ifsc: 'HDFC0001234',
      openingBalancePaise: 100_000 * 100, // ₹1,00,000.00
    });
    icici = await createAccount({
      accountType: 'bank',
      name: 'ICICI Project Account',
      bankName: 'ICICI Bank',
      accountNumber: '000405112233',
      ifsc: 'ICIC0000004',
      openingBalancePaise: 50_000 * 100, // ₹50,000.00
    });

    const createParty = async (code: string, name: string, type: string) => {
      const res = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };
    supplier = await createParty('SUP-UTC', 'UltraTech Cement Depot', 'supplier');
    customer = await createParty('CUS-SKY', 'Skyline Developers', 'customer');

    // Post supplier bill ₹24,000.00 and cheque payment voucher (CHQ-7001) from HDFC
    const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: `UTC/${randomDigits(5)}`,
        invoiceDate: today,
        dueDate: today,
        narration: 'OPC 53 cement supply',
        lines: [
          {
            description: 'OPC 53 Cement',
            ledgerId: cement.id,
            quantityMilli: 1000,
            ratePaise: 24_000 * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status()).toBe(201);
    const bill = (await billRes.json()) as Bill;
    const submittedBill = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)
    ).json()) as Bill;
    const approvedBill = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedBill.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approvedBill.status()).toBe(200);
    const postedBill = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, {
      data: { payableLedgerId: creditors.id, taxLedgerId: null },
    });
    expect(postedBill.status()).toBe(200);

    const paymentRes = await accountantApi.post(`/api/c/${company.id}/payments`, {
      data: {
        partyId: supplier.id,
        paymentDate: today,
        mode: 'cheque',
        reference: 'CHQ-7001',
        bankReference: '',
        chequeDate: today,
        paidFromLedgerId: hdfc.ledgerId,
        narration: 'Cheque payment to UltraTech Cement Depot',
        allocations: [{ billId: bill.id, amountPaise: 24_000 * 100 }],
      },
    });
    expect(paymentRes.status(), await paymentRes.text()).toBe(201);
    payment1 = (await paymentRes.json()) as Payment;

    // Post customer invoice & ₹15,000 receipt into ICICI for .xlsx + manual match verification
    const invRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: customer.id,
        invoiceDate: today,
        dueDate: today,
        projectId: null,
        siteId: null,
        placeOfSupply: '27',
        narration: 'Foundation milestone',
        lines: [
          {
            description: 'Excavation & PCC',
            ledgerId: revenue.id,
            quantityMilli: 1000,
            ratePaise: 15_000 * 100,
            taxRate: 0,
          },
        ],
      },
    });
    expect(invRes.status()).toBe(201);
    const invoice = (await invRes.json()) as Invoice;
    const submittedInv = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${invoice.id}/submit`)
    ).json()) as Invoice;
    const approvedInv = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedInv.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approvedInv.status()).toBe(200);
    const postedInv = await accountantApi.post(`/api/c/${company.id}/invoices/${invoice.id}/post`, {
      data: { receivableLedgerId: debtors.id, taxLedgerId: null },
    });
    expect(postedInv.status()).toBe(200);

    const receiptRes = await accountantApi.post(`/api/c/${company.id}/receipts`, {
      data: {
        partyId: customer.id,
        receiptDate: today,
        mode: 'bank_transfer',
        reference: 'UTR-5501',
        receivedIntoLedgerId: icici.ledgerId,
        receivableLedgerId: debtors.id,
        narration: 'NEFT receipt from Skyline Developers',
        amountPaise: 15_000 * 100,
        allocations: [{ invoiceId: invoice.id, amountPaise: 15_000 * 100 }],
      },
    });
    expect(receiptRes.status(), await receiptRes.text()).toBe(201);
    receipt1 = (await receiptRes.json()) as Receipt;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('Ex 17 — matches ₹24,000 statement line to payment voucher; keeps unmatched ₹590 line visible until adjusted', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');

    // Open HDFC Current Account and click "Reconcile statement"
    await appPage
      .getByRole('grid', { name: 'Cash and bank accounts' })
      .getByRole('row', { name: /HDFC Current Account/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Reconcile statement' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bank reconciliation · HDFC Current Account' }),
    ).toBeVisible();

    // Import HDFC CSV statement (Ex 17): ₹24,000 withdrawal + ₹590 unmatched bank charges, closing ₹75,410
    const dmyToday = toDmy(today);
    const hdfcCsv = [
      'HDFC Bank Ltd.',
      'Account No,50200011223344',
      '',
      'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
      `${dmyToday},CHQ PAID ULTRATECH CEMENT,CHQ-7001,${dmyToday},"24,000.00",,"76,000.00"`,
      `${dmyToday},Bank Charges Oct,,${dmyToday},590.00,,"75,410.00"`,
    ].join('\r\n');

    await appPage.getByRole('button', { name: 'Import statement' }).first().click();
    const importDialog = appPage.getByRole('dialog', { name: 'Import bank statement' });
    await expect(importDialog).toBeVisible();

    await importDialog.getByRole('combobox', { name: /^Bank format/ }).click();
    await appPage.getByRole('option', { name: 'HDFC Bank', exact: true }).click();
    await importDialog.getByLabel('Statement file').setInputFiles({
      name: 'hdfc-oct.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(hdfcCsv, 'utf8'),
    });
    await importDialog.getByRole('button', { name: 'Import statement' }).click();

    // Verify both lines appear under Unmatched before matching
    await expect(appPage.getByLabel('Book balance', { exact: true })).toHaveText(rupees(76_000));
    await expect(appPage.getByLabel('Statement closing balance', { exact: true })).toHaveText(
      rupees(75_410),
    );
    await expect(appPage.getByLabel('Unmatched statement lines', { exact: true })).toHaveText('2');

    await appPage.getByRole('tab', { name: 'Unmatched (2)', exact: true }).click();
    const grid = appPage.getByRole('grid', { name: 'Statement lines' });
    await expect(grid.getByRole('row')).toHaveCount(3); // header + 2 unmatched rows

    const chqRow = grid.getByRole('row', { name: /CHQ-7001/ });
    await expect(chqRow).toContainText(rupees(24_000));
    await expect(chqRow).toContainText('High confidence');
    await expect(chqRow).toContainText(payment1.voucher.number!);

    const chargesRow = grid.getByRole('row', { name: /Bank Charges Oct/ });
    await expect(chargesRow).toContainText(rupees(590));
    await expect(chargesRow).toContainText('No matching book entry');

    // Accept auto-match on the ₹24,000.00 line
    await chqRow.getByRole('button', { name: 'Accept match' }).click();

    // Unmatched ₹590.00 line MUST stay visible until adjusted
    await expect(appPage.getByLabel('Matched', { exact: true })).toHaveText('1');
    await expect(appPage.getByLabel('Unmatched statement lines', { exact: true })).toHaveText('1');
    await expect(appPage.getByLabel('Difference', { exact: true })).toHaveText(rupees(590));
    await expect(
      appPage.getByLabel('Unmatched statement lines alert', { exact: true }),
    ).toContainText('1 unmatched statement line remaining');
    await expect(grid.getByRole('row')).toHaveCount(2); // header + ₹590 unmatched row
    await expect(grid.getByRole('row', { name: /Bank Charges Oct/ })).toBeVisible();

    // Switch to Matched tab and verify clickable payment voucher link
    await appPage.getByRole('tab', { name: 'Matched (1)', exact: true }).click();
    const matchedRow = grid.getByRole('row', { name: /CHQ-7001/ });
    await expect(matchedRow).toContainText('Matched');
    const voucherLink = matchedRow.getByRole('link', { name: payment1.voucher.number! });
    await expect(voucherLink).toBeVisible();
    await voucherLink.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(`^${payment1.voucher.number}`) }),
    ).toBeVisible();
    await appPage.goBack();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bank reconciliation · HDFC Current Account' }),
    ).toBeVisible();

    // Switch back to Unmatched tab -> ₹590 line still visible -> create adjustment entry
    await appPage.getByRole('tab', { name: 'Unmatched (1)', exact: true }).click();
    const pendingChargesRow = grid.getByRole('row', { name: /Bank Charges Oct/ });
    await pendingChargesRow.getByRole('button', { name: 'Create adjustment' }).click();

    const adjustDialog = appPage.getByRole('dialog', { name: 'Create adjustment entry' });
    await expect(adjustDialog).toBeVisible();
    await adjustDialog.getByRole('combobox', { name: /^Contra ledger/ }).click();
    await appPage.getByRole('option', { name: /^Bank Charges/ }).click();
    await adjustDialog.getByRole('button', { name: 'Post adjustment' }).click();

    // Verify reconciliation is complete with ₹0.00 difference and updated ₹75,410.00 book balance
    await expect(appPage.getByLabel('Unmatched statement lines', { exact: true })).toHaveText('0');
    await expect(appPage.getByLabel('Adjusted', { exact: true })).toHaveText('1');
    await expect(appPage.getByLabel('Difference', { exact: true })).toHaveText(rupees(0));
    await expect(appPage.getByLabel('Book balance', { exact: true })).toHaveText(rupees(75_410));
    await expect(appPage.getByText('Reconciled', { exact: true })).toBeVisible();
    await expect(grid).toContainText('No unmatched statement lines remaining.');

    await appPage.getByRole('tab', { name: 'Adjusted (1)', exact: true }).click();
    const adjustedRow = grid.getByRole('row', { name: /Bank Charges Oct/ });
    await expect(adjustedRow).toContainText('Adjusted');
    await expect(adjustedRow.getByRole('link', { name: /^AJ\// })).toBeVisible();

    // Return to HDFC Current Account and confirm live balance reflects -₹590 adjustment
    await appPage.getByRole('button', { name: 'Back to HDFC Current Account' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(rupees(75_410));

    // Verify Trial Balance parity for HDFC & Bank Charges
    const tb = (await (
      await ownerApi.get(`/api/c/${company.id}/trial-balance`)
    ).json()) as TrialBalance;
    const totals = trialBalanceTotals(tb.rows);
    expect(totals.debit).toBe(totals.credit);
    const hdfcTb = tb.rows.find((r) => r.ledgerId === hdfc.ledgerId)!;
    expect(hdfcTb.closingPaise).toBe(75_410 * 100);
    const chargesTb = tb.rows.find((r) => r.ledgerId === bankCharges.id)!;
    expect(chargesTb.closingPaise).toBe(590 * 100);
  });

  test('imports .xlsx statement built with buildXlsx, unmatches, and performs manual match on deposit receipt', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');

    // Open reconciliation directly via the row "Reconcile statement" button on BankAccountsPage
    const accountsGrid = appPage.getByRole('grid', { name: 'Cash and bank accounts' });
    await accountsGrid
      .getByRole('row', { name: /ICICI Project Account/ })
      .getByRole('button', { name: 'Reconcile statement' })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bank reconciliation · ICICI Project Account' }),
    ).toBeVisible();

    // Build an .xlsx file in memory with Excel Date cell & ICICI headers
    const [yyyy, mm, dd] = today.split('-').map(Number);
    const xlsxBytes = buildXlsx([
      {
        name: 'ICICI Statement',
        rows: [
          [
            'Transaction Date',
            'Cheque Number',
            'Transaction Remarks',
            'Withdrawal Amount (INR)',
            'Deposit Amount (INR)',
            'Balance (INR)',
          ],
          [
            new Date(Date.UTC(yyyy!, mm! - 1, dd!)),
            'UTR-5501',
            'NEFT CR SKYLINE DEVELOPERS',
            0,
            15000,
            65000,
          ],
        ],
      },
    ]);

    await appPage.getByRole('button', { name: 'Import statement' }).first().click();
    const importDialog = appPage.getByRole('dialog', { name: 'Import bank statement' });
    await importDialog.getByRole('combobox', { name: /^Bank format/ }).click();
    await appPage.getByRole('option', { name: 'ICICI Bank', exact: true }).click();
    await importDialog.getByLabel('Statement file').setInputFiles({
      name: 'icici-statement.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(xlsxBytes),
    });
    await importDialog.getByRole('button', { name: 'Import statement' }).click();

    const grid = appPage.getByRole('grid', { name: 'Statement lines' });
    const row = grid.getByRole('row', { name: /UTR-5501/ });
    await expect(row).toContainText(formatIsoDate(today));
    await expect(row).toContainText(rupees(15_000));
    await expect(row).toContainText(receipt1.voucher.number!);

    // Accept match -> Unmatch -> Manual match
    await row.getByRole('button', { name: 'Accept match' }).click();
    await expect(appPage.getByLabel('Difference', { exact: true })).toHaveText(rupees(0));
    await expect(appPage.getByText('Reconciled', { exact: true })).toBeVisible();

    await grid
      .getByRole('row', { name: /UTR-5501/ })
      .getByRole('button', { name: 'Unmatch' })
      .click();
    await expect(appPage.getByLabel('Unmatched statement lines', { exact: true })).toHaveText('1');

    await grid
      .getByRole('row', { name: /UTR-5501/ })
      .getByRole('button', { name: 'Manual match' })
      .click();
    const manualDialog = appPage.getByRole('dialog', { name: 'Manual match' });
    await expect(manualDialog).toBeVisible();
    await manualDialog.getByLabel('Notes').fill('Verified against NEFT credit advice');
    await manualDialog.getByRole('button', { name: 'Confirm match' }).click();

    await expect(appPage.getByLabel('Unmatched statement lines', { exact: true })).toHaveText('0');
    await expect(appPage.getByLabel('Difference', { exact: true })).toHaveText(rupees(0));
    await expect(appPage.getByText('Reconciled', { exact: true })).toBeVisible();
  });
});
