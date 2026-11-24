import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type BankAccount,
  type Bill,
  type Company,
  type CompanyCashFlowReport,
  type ConsolidatedCashFlowReport,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type LedgerGroup,
  type Party,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount === 0 ? 0 : amount));

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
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

async function selectCompaniesInFilter(page: Page, companies: Company[]) {
  const companiesCombo = page.getByRole('combobox', { name: 'Companies' });
  await companiesCombo.hover();
  const clearBtn = page.getByRole('button', { name: 'Clear' });
  if (await clearBtn.isVisible()) {
    await clearBtn.click();
    await expect(
      page.getByText('Select at least one company to view consolidated cash flow.'),
    ).toBeVisible();
  }
  for (const company of companies) {
    await companiesCombo.click();
    await companiesCombo.fill(company.code);
    await page.getByRole('option', { name: new RegExp(company.code) }).click();
    await page.keyboard.press('Escape');
  }
}

async function expectKpis(
  page: Page,
  expected: {
    operating: number;
    investing: number;
    financing: number;
    netMovement: number;
    opening: number;
    closing: number;
  },
) {
  await expect(page.getByLabel('Operating cash flow', { exact: true })).toHaveText(
    money(expected.operating),
  );
  await expect(page.getByLabel('Investing cash flow', { exact: true })).toHaveText(
    money(expected.investing),
  );
  await expect(page.getByLabel('Financing cash flow', { exact: true })).toHaveText(
    money(expected.financing),
  );
  await expect(page.getByLabel('Net cash movement', { exact: true })).toHaveText(
    money(expected.netMovement),
  );
  await expect(page.getByLabel('Opening cash & bank', { exact: true })).toHaveText(
    money(expected.opening),
  );
  await expect(page.getByLabel('Closing cash & bank', { exact: true })).toHaveText(
    money(expected.closing),
  );
}

async function expectStatementRow(table: Locator, labelPattern: RegExp, expectedCells: number[]) {
  const row = table.getByRole('row', { name: labelPattern });
  await expect(row).toBeVisible();
  const cells = row.locator('th, td');
  const totalCount = await cells.count();
  const startIndex = totalCount - expectedCells.length;
  for (const [index, amount] of expectedCells.entries()) {
    await expect(cells.nth(startIndex + index)).toHaveText(money(amount));
  }
}

async function expectGridRow(grid: Locator, labelPattern: RegExp, expectedCells: number[]) {
  const row = grid.getByRole('row', { name: labelPattern });
  await expect(row).toBeVisible();
  const cells = row.getByRole('gridcell');
  for (const [index, amount] of expectedCells.entries()) {
    await expect(cells.nth(1 + index)).toHaveText(money(amount));
  }
}

test.describe('F7.05 Cash flow report', () => {
  test.skip(({ target }) => target !== 'web', 'Cash flow report is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;

  let companyA: Company;
  let companyB: Company;
  let fyA: FinancialYear;
  let d1: string;
  let d2: string;
  let d1Cutoff: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('cf-owner', { owner: true });
    accountant = createUser('cf-acct');
    const approver = createUser('cf-appr');

    ownerApi = await loginApi(playwright, owner);
    companyA = await createCompanyViaApi(ownerApi, 'CashFlow Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'CashFlow Beta');

    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(approver.email, companyA.code, 'approver');
    grantCompany(approver.email, companyB.code, 'approver');

    accountantApi = await loginApi(playwright, accountant);
    approverApi = await loginApi(playwright, approver);

    const yearsARes = await ownerApi.get(`/api/c/${companyA.id}/financial-years`);
    expect(yearsARes.ok()).toBe(true);
    const yearsA = (await yearsARes.json()) as FinancialYear[];
    fyA = currentPeriod(yearsA, today)?.year ?? yearsA[0]!;
    d1Cutoff = fyA.periods[0]!.startDate; // YYYY-MM-01
    d1 = `${fyA.periods[0]!.startDate.slice(0, 8)}05`; // YYYY-MM-05 (inside Apr)
    d2 = `${fyA.periods[1]!.startDate.slice(0, 8)}10`; // YYYY-MM-10 (inside May)

    const getGroups = async (companyId: string) => {
      const res = await ownerApi.get(`/api/c/${companyId}/ledger-groups`);
      expect(res.ok()).toBe(true);
      return (await res.json()) as LedgerGroup[];
    };

    const createLedger = async (
      companyId: string,
      name: string,
      nature: string,
      groupId?: string,
    ) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name, nature, ...(groupId ? { groupId } : {}) },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const createParty = async (companyId: string, code: string, name: string, type: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    const createBankAccount = async (
      companyId: string,
      name: string,
      openingRupees: number,
    ) => {
      const res = await ownerApi.post(`/api/c/${companyId}/bank-accounts`, {
        data: {
          accountType: 'bank',
          name,
          bankName: 'HDFC Bank',
          accountNumber: `5020${randomDigits(8)}`,
          ifsc: 'HDFC0001234',
          openingBalancePaise: rupees(openingRupees),
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as BankAccount;
    };

    const postInvoice = async (
      companyId: string,
      partyId: string,
      revenueLedgerId: string,
      receivableLedgerId: string,
      invoiceDate: string,
      amountRupees: number,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/invoices`, {
        data: {
          partyId,
          invoiceDate,
          dueDate: invoiceDate,
          projectId: null,
          siteId: null,
          placeOfSupply: '27',
          narration: 'Client contract billing',
          lines: [
            {
              description: 'Civil structure works',
              ledgerId: revenueLedgerId,
              quantityMilli: 1000,
              ratePaise: rupees(amountRupees),
              taxRate: 0,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const inv = (await created.json()) as Invoice;
      const submitted = (await (
        await ownerApi.post(`/api/c/${companyId}/invoices/${inv.id}/submit`)
      ).json()) as Invoice;
      const approved = await approverApi.post(
        `/api/c/${companyId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status(), await approved.text()).toBe(200);
      const posted = await ownerApi.post(`/api/c/${companyId}/invoices/${inv.id}/post`, {
        data: { receivableLedgerId, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Invoice;
    };

    const postBill = async (
      companyId: string,
      partyId: string,
      expenseLedgerId: string,
      payableLedgerId: string,
      invoiceDate: string,
      amountRupees: number,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/bills`, {
        data: {
          partyId,
          supplierInvoiceNumber: `BILL-${randomDigits(5)}`,
          invoiceDate,
          dueDate: invoiceDate,
          narration: 'Office rent bill',
          lines: [
            {
              description: 'Site office rent',
              ledgerId: expenseLedgerId,
              quantityMilli: 1000,
              ratePaise: rupees(amountRupees),
              taxRate: 0,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const bill = (await created.json()) as Bill;
      const submitted = (await (
        await ownerApi.post(`/api/c/${companyId}/bills/${bill.id}/submit`)
      ).json()) as Bill;
      const approved = await approverApi.post(
        `/api/c/${companyId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status(), await approved.text()).toBe(200);
      const posted = await ownerApi.post(`/api/c/${companyId}/bills/${bill.id}/post`, {
        data: { payableLedgerId, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Bill;
    };

    const postJournal = async (
      companyId: string,
      voucherDate: string,
      debitLedgerId: string,
      creditLedgerId: string,
      amountRupees: number,
      post = true,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration: 'Cash flow entry',
          lines: [
            { ledgerId: debitLedgerId, debitPaise: rupees(amountRupees), creditPaise: 0 },
            { ledgerId: creditLedgerId, debitPaise: 0, creditPaise: rupees(amountRupees) },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const voucher = (await created.json()) as Voucher;
      if (post) {
        const posted = await ownerApi.post(`/api/c/${companyId}/vouchers/${voucher.id}/post`);
        expect(posted.status(), await posted.text()).toBe(200);
      }
    };

    // --- Seed Company A ---
    const groupsA = await getGroups(companyA.id);
    const groupA = (name: string) => groupsA.find((g) => g.name === name)?.id;

    const bankA = await createBankAccount(companyA.id, 'Alpha HDFC Bank', 100_000);
    const debtorsA = await createLedger(
      companyA.id,
      'Sundry Debtors',
      'asset',
      groupA('Sundry Debtors'),
    );
    const creditorsA = await createLedger(
      companyA.id,
      'Sundry Creditors',
      'liability',
      groupA('Sundry Creditors'),
    );
    const machineryA = await createLedger(
      companyA.id,
      'Machinery',
      'asset',
      groupA('Fixed Assets'),
    );
    const loanA = await createLedger(
      companyA.id,
      'Term Loan',
      'liability',
      groupA('Secured Loans'),
    );
    const revenueA = await createLedger(
      companyA.id,
      'Contract Revenue',
      'income',
      groupA('Contract Revenue'),
    );
    const rentExpA = await createLedger(
      companyA.id,
      'Office Rent',
      'expense',
      groupA('Administrative Expenses'),
    );
    const cashExpA = await createLedger(
      companyA.id,
      'Site Expenses',
      'expense',
      groupA('Site Expenses'),
    );

    const custA = await createParty(companyA.id, 'CUST-A', 'Metro Infra Ltd', 'customer');
    const supA = await createParty(companyA.id, 'SUP-A', 'Apex Rentals', 'supplier');

    // Period 1 (Apr):
    // 1. Client invoice ₹80,000 (Dr Debtors, Cr Revenue)
    const invA = await postInvoice(companyA.id, custA.id, revenueA.id, debtorsA.id, d1, 80_000);
    // 2. Partial receipt ₹50,000 into Bank (Dr Bank, Cr Debtors) -> AR increase ₹30,000
    const receiptRes = await ownerApi.post(`/api/c/${companyA.id}/receipts`, {
      data: {
        partyId: custA.id,
        receiptDate: d1,
        mode: 'bank_transfer',
        reference: `UTR-${randomDigits(5)}`,
        receivedIntoLedgerId: bankA.ledgerId,
        receivableLedgerId: debtorsA.id,
        narration: 'Part receipt against invoice',
        amountPaise: rupees(50_000),
        allocations: [{ invoiceId: invA.id, amountPaise: rupees(50_000) }],
      },
    });
    expect(receiptRes.status(), await receiptRes.text()).toBe(201);
    // 3. Unpaid supplier bill ₹20,000 (Dr Office Rent, Cr Creditors) -> AP increase ₹20,000
    await postBill(companyA.id, supA.id, rentExpA.id, creditorsA.id, d1, 20_000);
    // 4. Direct cash expense ₹10,000 from Bank (Dr Site Expenses, Cr Bank)
    await postJournal(companyA.id, d1, cashExpA.id, bankA.ledgerId, 10_000);
    // 5. Investing: purchase Machinery ₹35,000 from Bank (Dr Machinery, Cr Bank)
    await postJournal(companyA.id, d1, machineryA.id, bankA.ledgerId, 35_000);

    // Period 2 (May):
    // 6. Financing: raise Term Loan ₹60,000 into Bank (Dr Bank, Cr Term Loan)
    await postJournal(companyA.id, d2, bankA.ledgerId, loanA.id, 60_000);
    // Unposted draft voucher must NOT affect cash flow.
    await postJournal(companyA.id, d2, bankA.ledgerId, loanA.id, 999_999, false);

    // --- Seed Company B ---
    const groupsB = await getGroups(companyB.id);
    const groupB = (name: string) => groupsB.find((g) => g.name === name)?.id;

    const bankB = await createBankAccount(companyB.id, 'Beta ICICI Bank', 40_000);
    const loanB = await createLedger(
      companyB.id,
      'Term Loan',
      'liability',
      groupB('Secured Loans'),
    );
    await postJournal(companyB.id, d1, bankB.ledgerId, loanB.id, 20_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('non-owner cannot access consolidated cash flow, and Company A cash flow reconciles net movement to cash position', async ({
    appPage,
    openRoute,
  }) => {
    await signIn(appPage, accountant);

    // Non-owner does not see Consolidated cash flow in nav and receives 403 on consolidated & unpermitted company routes.
    await expect(
      sideNav(appPage).getByRole('link', { name: 'Consolidated cash flow' }),
    ).toHaveCount(0);

    const groupApiRes = await accountantApi.get('/api/group/cash-flow');
    expect(groupApiRes.status()).toBe(403);
    const unpermittedCompanyRes = await accountantApi.get(`/api/c/${companyB.id}/cash-flow`);
    expect(unpermittedCompanyRes.status()).toBe(403);

    await openRoute('/group/cash-flow');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
    await expect(
      appPage.getByText('Only the group owner can view consolidated cash flow.'),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Go to home' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();

    // Open Company A Cash flow via company selection and side nav.
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: companyA.legalName })
      .click();
    await sideNav(appPage).getByRole('link', { name: 'Cash flow', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Cash flow statement' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Report period')).toHaveText(
      `${formatIsoDate(fyA.startDate)} to ${formatIsoDate(fyA.endDate)}, posted vouchers only`,
    );

    // Verify KPI strip & reconciliation badge for whole FY.
    await expectKpis(appPage, {
      operating: 40_000,
      investing: -35_000,
      financing: 60_000,
      netMovement: 65_000,
      opening: 100_000,
      closing: 165_000,
    });
    await expect(appPage.getByRole('status', { name: 'Cash movement check' })).toHaveText(
      'Reconciled to cash & bank balances',
    );

    // Verify indirect-method statement line items and subtotals.
    const stmtTable = appPage.getByRole('table', { name: 'Cash flow statement' });
    await expectStatementRow(stmtTable, /Net profit before tax & adjustments/, [50_000]);
    await expectStatementRow(stmtTable, /Change in Sundry Debtors/, [-30_000]);
    await expectStatementRow(stmtTable, /Change in Sundry Creditors/, [20_000]);
    await expectStatementRow(stmtTable, /Net cash from operating activities/, [40_000]);
    await expectStatementRow(stmtTable, /Machinery/, [-35_000]);
    await expectStatementRow(stmtTable, /Net cash from investing activities/, [-35_000]);
    await expectStatementRow(stmtTable, /Term Loan/, [60_000]);
    await expectStatementRow(stmtTable, /Net cash from financing activities/, [60_000]);
    await expectStatementRow(stmtTable, /Net increase \/ \(decrease\) in cash & bank/, [65_000]);
    await expectStatementRow(stmtTable, /Opening cash & bank balance/, [100_000]);
    await expectStatementRow(stmtTable, /Closing cash & bank balance/, [165_000]);
    await expectStatementRow(stmtTable, /Change in cash & bank balances/, [65_000]);

    // Verify cash & bank breakdown table matches.
    const breakdownTable = appPage.getByRole('table', {
      name: 'Cash and bank balances breakdown',
    });
    await expectStatementRow(breakdownTable, /Alpha HDFC Bank/, [100_000, 65_000, 165_000]);
    await expectStatementRow(breakdownTable, /Total cash & bank/, [100_000, 65_000, 165_000]);

    // Verify API payload mathematically.
    const apiReport = (await (
      await accountantApi.get(`/api/c/${companyA.id}/cash-flow`)
    ).json()) as CompanyCashFlowReport;
    expect(apiReport.netCashMovementPaise).toBe(
      apiReport.closingCashAndBankPaise - apiReport.openingCashAndBankPaise,
    );
    expect(apiReport.reconciled).toBe(true);

    // Filter to May period (periods[1]): Opening ₹1,05,000, Financing +₹60,000, Closing ₹1,65,000.
    const may = fyA.periods[1]!;
    await setDatePicker(appPage, 'From date', may.startDate);
    await setDatePicker(appPage, 'To date', may.endDate);
    await appPage.getByRole('button', { name: 'Show cash flow' }).click();
    await expect(appPage.getByLabel('Report period')).toHaveText(
      `${formatIsoDate(may.startDate)} to ${formatIsoDate(may.endDate)}, posted vouchers only`,
    );
    await expectKpis(appPage, {
      operating: 0,
      investing: 0,
      financing: 60_000,
      netMovement: 60_000,
      opening: 105_000,
      closing: 165_000,
    });

    // Cross-check Cash Position at opening cutoff (d1Cutoff) and closing (today / fyA.endDate).
    await openRoute(`/c/${companyA.id}/cash-position?asAt=${d1Cutoff}`);
    await expect(appPage.getByLabel('Total cash & bank')).toHaveText(money(100_000));
    await openRoute(`/c/${companyA.id}/cash-position?asAt=${fyA.endDate}`);
    await expect(appPage.getByLabel('Total cash & bank')).toHaveText(money(165_000));
  });

  test('owner views consolidated cash flow across Company A and Company B matching group cash position', async ({
    appPage,
    openRoute,
  }) => {
    await signIn(appPage, owner);

    const navLink = sideNav(appPage).getByRole('link', { name: 'Consolidated cash flow' });
    await expect(navLink).toBeVisible();
    await navLink.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Consolidated cash flow statement' }),
    ).toBeVisible();

    await selectCompaniesInFilter(appPage, [companyA, companyB]);

    // Consolidated totals:
    // Operating: A +40k + B 0 = +40k
    // Investing: A -35k + B 0 = -35k
    // Financing: A +60k + B +20k = +80k
    // Net Movement: +85k; Opening: 1,40k; Closing: 2,25k
    await expectKpis(appPage, {
      operating: 40_000,
      investing: -35_000,
      financing: 80_000,
      netMovement: 85_000,
      opening: 140_000,
      closing: 225_000,
    });
    await expect(
      appPage.getByRole('status', { name: 'Consolidated cash movement check' }),
    ).toHaveText('Reconciled to cash & bank balances');

    // Verify Company A, Company B, and Consolidated Total columns in the statement grid.
    const grid = appPage.getByRole('grid', { name: 'Consolidated cash flow statement' });
    await expectGridRow(grid, /Net cash from operating activities/, [40_000, 0, 40_000]);
    await expectGridRow(grid, /Net cash from investing activities/, [-35_000, 0, -35_000]);
    await expectGridRow(grid, /Term Loan/, [60_000, 20_000, 80_000]);
    await expectGridRow(grid, /Net cash from financing activities/, [60_000, 20_000, 80_000]);
    await expectGridRow(grid, /Net cash movement/, [65_000, 20_000, 85_000]);
    await expectGridRow(grid, /Opening cash & bank balance/, [100_000, 40_000, 140_000]);
    await expectGridRow(grid, /Closing cash & bank balance/, [165_000, 60_000, 225_000]);
    await expectGridRow(grid, /Change in cash & bank balances/, [65_000, 20_000, 85_000]);

    // Verify API response for Company A + Company B.
    const consolidatedApiRes = (await (
      await ownerApi.get(`/api/group/cash-flow?companyIds=${companyA.id},${companyB.id}`)
    ).json()) as ConsolidatedCashFlowReport;
    expect(consolidatedApiRes.netCashMovementTotals.totalPaise).toBe(rupees(85_000));
    expect(
      consolidatedApiRes.closingCashTotals.totalPaise -
        consolidatedApiRes.openingCashTotals.totalPaise,
    ).toBe(rupees(85_000));
    expect(consolidatedApiRes.reconciled).toBe(true);

    // Cross-check Consolidated Cash Position for Company A + Company B matches Closing ₹2,25,000.00.
    await openRoute(`/cash-position?companyIds=${companyA.id},${companyB.id}`);
    await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(money(225_000));
  });
});
