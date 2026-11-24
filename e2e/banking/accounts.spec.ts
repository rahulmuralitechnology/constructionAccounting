import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  trialBalanceTotals,
  type BankAccountListResponse,
  type BalanceSheet,
  type Bill,
  type Company,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type Party,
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

async function setDatePicker(page: Page, labelPrefix: string, isoDate: string) {
  const [year, month, day] = isoDate.split('-');
  await page
    .getByRole('group', { name: new RegExp(`^${labelPrefix}`) })
    .getByRole('spinbutton')
    .first()
    .click();
  await page.keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F6.01 Cash and bank accounts', () => {
  test.skip(({ target }) => target !== 'web', 'Cash and bank accounts are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let year: FinancialYear;
  let d1: string;
  let d2: string;
  let d3: string;

  let revenue: Ledger;
  let cement: Ledger;
  let debtors: Ledger;
  let creditors: Ledger;
  let existingPettyCashLedger: Ledger;
  let customer: Party;
  let supplier: Party;
  let invoice1: Invoice;
  let invoice2: Invoice;
  let bill1: Bill;
  let hdfcAccountId: string;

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

    const owner = createUser('bank-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Cash Bank');
    accountant = createUser('bank-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('bank-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    year = currentPeriod(years, today)!.year;
    d1 = year.periods[0]!.startDate;
    d2 = year.periods[1]!.startDate < today ? year.periods[1]!.startDate : today;
    d3 = today;

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };
    revenue = await createLedger('Contract Revenue', 'income');
    cement = await createLedger('Cement Purchases', 'expense');
    debtors = await createLedger('Sundry Debtors', 'asset');
    creditors = await createLedger('Sundry Creditors', 'liability');
    existingPettyCashLedger = await createLedger('Site Petty Cash Ledger', 'asset');

    const createParty = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };
    customer = await createParty('CUST-SKY', 'Skyline Developers', 'customer');
    supplier = await createParty('SUP-CEM', 'UltraTech Cement Depot', 'supplier');

    const postInvoice = async (invoiceDate: string, amountRupees: number) => {
      const created = await accountantApi.post(`/api/c/${company.id}/invoices`, {
        data: {
          partyId: customer.id,
          invoiceDate,
          dueDate: invoiceDate,
          projectId: null,
          siteId: null,
          placeOfSupply: '27',
          narration: 'Civil milestone billing',
          lines: [
            {
              description: 'Structural work',
              ledgerId: revenue.id,
              quantityMilli: 1000,
              ratePaise: amountRupees * 100,
              taxRate: 0,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const inv = (await created.json()) as Invoice;
      const submitted = (await (
        await accountantApi.post(`/api/c/${company.id}/invoices/${inv.id}/submit`)
      ).json()) as Invoice;
      const approved = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status()).toBe(200);
      const posted = await accountantApi.post(`/api/c/${company.id}/invoices/${inv.id}/post`, {
        data: { receivableLedgerId: debtors.id, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Invoice;
    };

    const postBill = async (invoiceDate: string, amountRupees: number) => {
      const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: supplier.id,
          supplierInvoiceNumber: `UTC/${randomDigits(4)}`,
          invoiceDate,
          dueDate: invoiceDate,
          narration: 'Cement supply',
          lines: [
            {
              description: 'OPC 53 Cement',
              ledgerId: cement.id,
              quantityMilli: 1000,
              ratePaise: amountRupees * 100,
              taxRate: 0,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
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
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Bill;
    };

    invoice1 = await postInvoice(d1, 45_000);
    invoice2 = await postInvoice(d3, 25_000);
    bill1 = await postBill(d1, 18_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('create bank, cash, and petty cash accounts with opening balances and verify validation', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');

    await expect(appPage.getByRole('grid', { name: 'Cash and bank accounts' })).toContainText(
      'No cash or bank accounts configured yet.',
    );

    // Create HDFC Bank account with validation checks first
    await appPage.getByRole('button', { name: 'New account' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New cash or bank account' });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(/^IFSC/).fill('BADIFSC');
    await dialog.getByRole('button', { name: 'Create account' }).click();
    await expect(dialog.getByText('Enter the account name.')).toBeVisible();
    await expect(dialog.getByText('Enter the bank name.')).toBeVisible();
    await expect(dialog.getByText(/Enter a valid 11-character IFSC/)).toBeVisible();

    await dialog.getByLabel(/^Account name/).fill('HDFC Current Account');
    await dialog.getByLabel(/^Opening balance \(INR\)/).fill('100000');
    await dialog.getByLabel(/^Bank name/).fill('HDFC Bank');
    await dialog.getByLabel(/^Account number/).fill('50200012345678');
    await dialog.getByLabel(/^IFSC/).fill('hdfc0001234');
    await dialog.getByLabel(/^Branch/).fill('Pune Main');
    await dialog.getByLabel(/^Notes/).fill('Primary operating bank account');
    await dialog.getByRole('button', { name: 'Create account' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();
    hdfcAccountId = appPage.url().split('/').at(-1)!;
    await expect(appPage.getByLabel('Opening balance', { exact: true })).toHaveText(rupees(100_000));
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(rupees(100_000));
    await expect(appPage.getByLabel('Bank name', { exact: true })).toHaveText('HDFC Bank');
    await expect(appPage.getByLabel('IFSC', { exact: true })).toHaveText('HDFC0001234');
    await expect(appPage.getByLabel('Opening balance banner')).toContainText(rupees(100_000));

    // Return to list and create a Cash account (auto ledger) and Petty cash account (linked ledger)
    await appPage.getByRole('button', { name: 'All cash and bank accounts' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Cash and bank accounts' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'New account' }).click();
    const cashDialog = appPage.getByRole('dialog', { name: 'New cash or bank account' });
    await cashDialog.getByRole('combobox', { name: /^Account type/ }).click();
    await appPage.getByRole('option', { name: 'Cash', exact: true }).click();
    await cashDialog.getByLabel(/^Account name/).fill('Main Cash');
    await cashDialog.getByLabel(/^Opening balance \(INR\)/).fill('15000');
    await cashDialog.getByRole('button', { name: 'Create account' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Main Cash' })).toBeVisible();

    await appPage.getByRole('button', { name: 'All cash and bank accounts' }).click();
    await appPage.getByRole('button', { name: 'New account' }).click();
    const pettyDialog = appPage.getByRole('dialog', { name: 'New cash or bank account' });
    await pettyDialog.getByRole('combobox', { name: /^Account type/ }).click();
    await appPage.getByRole('option', { name: 'Petty cash', exact: true }).click();
    await pettyDialog.getByLabel(/^Account name/).fill('Site Petty Cash');
    await pettyDialog.getByRole('combobox', { name: /^Ledger mode/ }).click();
    await appPage.getByRole('option', { name: 'Link existing asset ledger' }).click();
    await pettyDialog.getByRole('combobox', { name: /^Asset ledger/ }).click();
    await appPage.getByRole('option', { name: existingPettyCashLedger.name }).click();
    await pettyDialog.getByLabel(/^Opening balance \(INR\)/).fill('5000');
    await pettyDialog.getByRole('button', { name: 'Create account' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Site Petty Cash' }),
    ).toBeVisible();

    // Check list KPIs and type filter
    await appPage.getByRole('button', { name: 'All cash and bank accounts' }).click();
    await expect(appPage.getByLabel('Total bank')).toHaveText(rupees(100_000));
    await expect(appPage.getByLabel('Total cash')).toHaveText(rupees(15_000));
    await expect(appPage.getByLabel('Total petty cash')).toHaveText(rupees(5_000));
    await expect(appPage.getByLabel('Combined cash & bank')).toHaveText(rupees(120_000));

    const grid = appPage.getByRole('grid', { name: 'Cash and bank accounts' });
    await expect(grid.getByRole('row')).toHaveCount(4); // header + 3 rows
    await appPage.getByRole('combobox', { name: /^Filter by type/ }).click();
    await appPage.getByRole('option', { name: 'Bank', exact: true }).click();
    await expect(grid.getByRole('row')).toHaveCount(2); // header + HDFC
    await appPage.getByRole('combobox', { name: /^Filter by type/ }).click();
    await appPage.getByRole('option', { name: 'All types', exact: true }).click();
  });

  test('history lists receipts and payments chronologically with running balance, date filter, edit, and ledger parity', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);

    // 1. Record a customer receipt of ₹45,000 on d1 into HDFC Current Account via UI
    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New customer receipt' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: 'Customer', exact: true }).click();
    await appPage.getByRole('option', { name: /Skyline Developers/ }).click();
    await setDatePicker(appPage, 'Receipt date', d1);
    await appPage.getByLabel('UTR / reference number').fill('UTR-HDFC-001');
    await appPage.getByRole('combobox', { name: /^Receive into/ }).click();
    await appPage.getByRole('option', { name: 'HDFC Current Account' }).click();
    await appPage.getByLabel(`Receive against ${invoice1.invoiceNumber}`).fill('45000');
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();

    // 2. Record a supplier payment of ₹18,000 on d2 from HDFC Current Account via UI
    await openSection(appPage, company, 'Supplier payments');
    await appPage.getByRole('button', { name: 'New payment' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier payment' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: /UltraTech Cement Depot/ }).click();
    await setDatePicker(appPage, 'Payment date', d2);
    await appPage.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await appPage.getByLabel(/^Cheque number/).fill('CHQ-770012');
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: 'HDFC Current Account' }).click();
    await appPage.getByLabel(`Pay against ${bill1.supplierInvoiceNumber}`).fill('18000');
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();

    // 3. Record a second customer receipt of ₹25,000 on d3 into HDFC Current Account
    const accountsRes = (await (
      await accountantApi.get(`/api/c/${company.id}/bank-accounts`)
    ).json()) as BankAccountListResponse;
    const hdfc = accountsRes.accounts.find((a) => a.id === hdfcAccountId)!;
    const secondReceipt = await accountantApi.post(`/api/c/${company.id}/receipts`, {
      data: {
        partyId: customer.id,
        receiptDate: d3,
        mode: 'bank_transfer',
        reference: 'UTR-HDFC-002',
        receivedIntoLedgerId: hdfc.ledgerId,
        receivableLedgerId: debtors.id,
        narration: 'Second milestone receipt',
        amountPaise: 25_000 * 100,
        allocations: [{ invoiceId: invoice2.id, amountPaise: 25_000 * 100 }],
      },
    });
    expect(secondReceipt.status(), await secondReceipt.text()).toBe(201);

    // 4. Open Cash & bank -> HDFC Current Account and verify transaction history & running balance
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');
    const accountsGrid = appPage.getByRole('grid', { name: 'Cash and bank accounts' });
    await expect(
      accountsGrid.getByRole('row', { name: /HDFC Current Account/ }),
    ).toContainText(rupees(152_000));
    await expect(appPage.getByLabel('Total bank')).toHaveText(rupees(152_000));
    await expect(appPage.getByLabel('Combined cash & bank')).toHaveText(rupees(172_000));

    await accountsGrid.getByRole('row', { name: /HDFC Current Account/ }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();

    await expect(appPage.getByLabel('Opening balance', { exact: true })).toHaveText(rupees(100_000));
    await expect(appPage.getByLabel('Total receipts', { exact: true })).toHaveText(rupees(70_000));
    await expect(appPage.getByLabel('Total payments', { exact: true })).toHaveText(rupees(18_000));
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(rupees(152_000));

    const txGrid = appPage.getByRole('grid', { name: 'Account transactions' });
    const rows = txGrid.getByRole('row');
    await expect(rows).toHaveCount(4); // header + 3 transactions

    // Row 1: d1 receipt +₹45,000 -> running ₹1,45,000.00
    const row1Cells = rows.nth(1).getByRole('gridcell');
    await expect(row1Cells.nth(0)).toHaveText(formatIsoDate(d1));
    await expect(row1Cells.nth(2)).toHaveText('Receipt');
    await expect(row1Cells.nth(3)).toContainText('Skyline Developers');
    await expect(row1Cells.nth(4)).toContainText('UTR-HDFC-001');
    await expect(row1Cells.nth(6)).toHaveText(rupees(45_000));
    await expect(row1Cells.nth(7)).toHaveText('');
    await expect(row1Cells.nth(8)).toHaveText(rupees(145_000));

    // Row 2: d2 payment -₹18,000 -> running ₹1,27,000.00
    const row2Cells = rows.nth(2).getByRole('gridcell');
    await expect(row2Cells.nth(0)).toHaveText(formatIsoDate(d2));
    await expect(row2Cells.nth(2)).toHaveText('Payment');
    await expect(row2Cells.nth(3)).toContainText('UltraTech Cement Depot');
    await expect(row2Cells.nth(4)).toContainText('CHQ-770012');
    await expect(row2Cells.nth(6)).toHaveText('');
    await expect(row2Cells.nth(7)).toHaveText(rupees(18_000));
    await expect(row2Cells.nth(8)).toHaveText(rupees(127_000));

    // Row 3: d3 receipt +₹25,000 -> running ₹1,52,000.00
    const row3Cells = rows.nth(3).getByRole('gridcell');
    await expect(row3Cells.nth(0)).toHaveText(formatIsoDate(d3));
    await expect(row3Cells.nth(2)).toHaveText('Receipt');
    await expect(row3Cells.nth(3)).toContainText('Skyline Developers');
    await expect(row3Cells.nth(4)).toContainText('UTR-HDFC-002');
    await expect(row3Cells.nth(6)).toHaveText(rupees(25_000));
    await expect(row3Cells.nth(7)).toHaveText('');
    await expect(row3Cells.nth(8)).toHaveText(rupees(152_000));

    // Click Voucher # link navigates to voucher detail, then return
    await row1Cells.nth(1).getByRole('link').click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^RV\// })).toBeVisible();
    await appPage.goBack();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();

    // 5. Date range filtering (when d2 > d1)
    if (d2 > d1) {
      await setDatePicker(appPage, 'From date', d2);
      await setDatePicker(appPage, 'To date', d3);
      await appPage.getByRole('button', { name: 'Apply' }).click();

      await expect(appPage.getByLabel('Opening balance', { exact: true })).toHaveText(rupees(145_000));
      await expect(appPage.getByLabel('Total receipts', { exact: true })).toHaveText(rupees(25_000));
      await expect(appPage.getByLabel('Total payments', { exact: true })).toHaveText(rupees(18_000));
      await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(rupees(152_000));
      await expect(txGrid.getByRole('row')).toHaveCount(3); // header + 2 rows

      await appPage.getByRole('button', { name: 'Clear' }).click();
      await expect(appPage.getByLabel('Opening balance', { exact: true })).toHaveText(rupees(100_000));
      await expect(txGrid.getByRole('row')).toHaveCount(4);
    }

    // 6. Edit account metadata & verify audit history
    await appPage.getByRole('button', { name: 'Edit account' }).click();
    const editDialog = appPage.getByRole('dialog', { name: 'Edit cash or bank account' });
    await editDialog.getByLabel(/^Branch/).fill('Baner Road Branch');
    await editDialog.getByLabel(/^Notes/).fill('Updated operating instructions');
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Account saved.')).toBeVisible();
    await expect(appPage.getByLabel('Branch')).toHaveText('Baner Road Branch');
    await expect(appPage.getByLabel('Notes')).toHaveText('Updated operating instructions');

    // 7. Trial Balance & Balance Sheet parity
    const tb = (await (
      await ownerApi.get(`/api/c/${company.id}/trial-balance`)
    ).json()) as TrialBalance;
    const tbTotals = trialBalanceTotals(tb.rows);
    expect(tbTotals.openingDebit).toBe(tbTotals.openingCredit);
    expect(tbTotals.debit).toBe(tbTotals.credit);
    expect(tbTotals.closingDebit).toBe(tbTotals.closingCredit);
    const hdfcTb = tb.rows.find((r) => r.ledgerId === hdfc.ledgerId)!;
    expect(hdfcTb.openingPaise).toBe(100_000 * 100);
    expect(hdfcTb.debitPaise).toBe(70_000 * 100);
    expect(hdfcTb.creditPaise).toBe(18_000 * 100);
    expect(hdfcTb.closingPaise).toBe(152_000 * 100);
    const obeTb = tb.rows.find((r) => r.ledgerName === 'Opening Balance Equity')!;
    expect(obeTb.openingPaise).toBe(-120_000 * 100);

    const bs = (await (
      await ownerApi.get(`/api/c/${company.id}/balance-sheet`)
    ).json()) as BalanceSheet;
    expect(bs.balanced).toBe(true);
    const hdfcBs = bs.assets.rows.find((r) => r.ledgerId === hdfc.ledgerId)!;
    expect(hdfcBs.amountPaise).toBe(152_000 * 100);
    const obeBs = bs.equity.rows.find((r) => r.name === 'Opening Balance Equity')!;
    expect(obeBs.amountPaise).toBe(120_000 * 100);
  });
});
