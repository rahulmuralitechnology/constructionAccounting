import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type BankAccount,
  type BankAccountListResponse,
  type Bill,
  type Company,
  type CompanySummary,
  type ConsolidatedCashPosition,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type Party,
  type Voucher,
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

async function openCompanySection(
  page: Page,
  company: Company,
  section: string,
  heading = section,
) {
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

interface SeededCompany {
  company: Company;
  bank: BankAccount;
  cash: BankAccount;
  pettyCash: BankAccount;
  revenue: Ledger;
}

test.describe('F6.05 Cash position reporting', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Cash position reporting is verified in the web app.',
  );
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;
  let d1: string;
  let d2: string;
  let futureDate: string;

  let companyA: SeededCompany;
  let companyB: SeededCompany;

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

    owner = createUser('cp-owner', { owner: true });
    ownerApi = await login(owner);

    const compA = await createCompanyViaApi(ownerApi, 'CashPos Alpha');
    const compB = await createCompanyViaApi(ownerApi, 'CashPos Beta');

    accountant = createUser('cp-accountant');
    grantCompany(accountant.email, compA.code, 'accountant');

    const approver = createUser('cp-approver');
    grantCompany(approver.email, compA.code, 'approver');
    grantCompany(approver.email, compB.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const yearsA = (await (
      await ownerApi.get(`/api/c/${compA.id}/financial-years`)
    ).json()) as FinancialYear[];
    const yearA = currentPeriod(yearsA, today)!.year;
    d1 = yearA.periods[0]!.startDate;
    d2 = today > d1 ? today : yearA.periods[1]!.startDate;
    futureDate = yearA.periods.at(-1)!.endDate;

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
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

    const createAccount = async (companyId: string, payload: Record<string, unknown>) => {
      const res = await ownerApi.post(`/api/c/${companyId}/bank-accounts`, { data: payload });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as BankAccount;
    };

    const postInvoice = async (
      companyId: string,
      partyId: string,
      revenueLedgerId: string,
      debtorsLedgerId: string,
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
          narration: 'Progress invoice',
          lines: [
            {
              description: 'Civil works',
              ledgerId: revenueLedgerId,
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
        await ownerApi.post(`/api/c/${companyId}/invoices/${inv.id}/submit`)
      ).json()) as Invoice;
      const approved = await approverApi.post(
        `/api/c/${companyId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status()).toBe(200);
      const posted = await ownerApi.post(`/api/c/${companyId}/invoices/${inv.id}/post`, {
        data: { receivableLedgerId: debtorsLedgerId, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Invoice;
    };

    const postBill = async (
      companyId: string,
      partyId: string,
      expenseLedgerId: string,
      creditorsLedgerId: string,
      invoiceDate: string,
      amountRupees: number,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/bills`, {
        data: {
          partyId,
          supplierInvoiceNumber: `BILL/${randomDigits(4)}`,
          invoiceDate,
          dueDate: invoiceDate,
          narration: 'Material supply',
          lines: [
            {
              description: 'Cement & steel',
              ledgerId: expenseLedgerId,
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
        await ownerApi.post(`/api/c/${companyId}/bills/${bill.id}/submit`)
      ).json()) as Bill;
      const approved = await approverApi.post(
        `/api/c/${companyId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status()).toBe(200);
      const posted = await ownerApi.post(`/api/c/${companyId}/bills/${bill.id}/post`, {
        data: { payableLedgerId: creditorsLedgerId, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Bill;
    };

    const postReceipt = async (
      companyId: string,
      partyId: string,
      invoiceId: string,
      receivedIntoLedgerId: string,
      receivableLedgerId: string,
      receiptDate: string,
      amountRupees: number,
    ) => {
      const res = await ownerApi.post(`/api/c/${companyId}/receipts`, {
        data: {
          partyId,
          receiptDate,
          mode: 'bank_transfer',
          reference: `UTR-${randomDigits(5)}`,
          receivedIntoLedgerId,
          receivableLedgerId,
          narration: 'Customer receipt',
          amountPaise: amountRupees * 100,
          allocations: [{ invoiceId, amountPaise: amountRupees * 100 }],
        },
      });
      expect(res.status(), await res.text()).toBe(201);
    };

    const postPayment = async (
      companyId: string,
      partyId: string,
      billId: string,
      paidFromLedgerId: string,
      paymentDate: string,
      amountRupees: number,
    ) => {
      const res = await ownerApi.post(`/api/c/${companyId}/payments`, {
        data: {
          partyId,
          paymentDate,
          mode: 'bank_transfer',
          reference: `PAY-${randomDigits(5)}`,
          paidFromLedgerId,
          narration: 'Supplier payment',
          allocations: [{ billId, amountPaise: amountRupees * 100 }],
        },
      });
      expect(res.status(), await res.text()).toBe(201);
    };

    const postTransfer = async (
      companyId: string,
      fromAccountId: string,
      toAccountId: string,
      transferDate: string,
      amountRupees: number,
    ) => {
      const res = await ownerApi.post(`/api/c/${companyId}/bank-transfers`, {
        data: {
          transferDate,
          fromAccountId,
          toAccountId,
          amountPaise: amountRupees * 100,
          mode: 'bank_transfer',
          reference: `TRF-${randomDigits(4)}`,
          narration: 'Internal cash transfer',
        },
      });
      expect(res.status(), await res.text()).toBe(201);
    };

    const postJournal = async (
      companyId: string,
      voucherDate: string,
      debitLedgerId: string,
      creditLedgerId: string,
      amountRupees: number,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration: 'Cash position journal',
          lines: [
            { ledgerId: debitLedgerId, debitPaise: amountRupees * 100, creditPaise: 0 },
            { ledgerId: creditLedgerId, debitPaise: 0, creditPaise: amountRupees * 100 },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const voucher = (await created.json()) as Voucher;
      const posted = await ownerApi.post(`/api/c/${companyId}/vouchers/${voucher.id}/post`);
      expect(posted.status(), await posted.text()).toBe(200);
    };

    // --- Seed Company A ---
    const revA = await createLedger(compA.id, 'Contract Revenue A', 'income');
    const expA = await createLedger(compA.id, 'Site Expenses A', 'expense');
    const debtorsA = await createLedger(compA.id, 'Sundry Debtors A', 'asset');
    const creditorsA = await createLedger(compA.id, 'Sundry Creditors A', 'liability');
    const custA = await createParty(compA.id, 'CUST-A', 'Apex Builders', 'customer');
    const supA = await createParty(compA.id, 'SUP-A', 'Shree Cement Co', 'supplier');

    const bankA = await createAccount(compA.id, {
      accountType: 'bank',
      name: 'Alpha HDFC Bank',
      bankName: 'HDFC Bank',
      accountNumber: '502000100001',
      ifsc: 'HDFC0001234',
      openingBalancePaise: rupeesToPaise(100_000),
    });
    const cashA = await createAccount(compA.id, {
      accountType: 'cash',
      name: 'Alpha Main Cash',
      openingBalancePaise: rupeesToPaise(20_000),
    });
    const pettyA = await createAccount(compA.id, {
      accountType: 'petty_cash',
      name: 'Alpha Site Petty Cash',
      openingBalancePaise: rupeesToPaise(5_000),
    });
    const dormantA = await createAccount(compA.id, {
      accountType: 'bank',
      name: 'Alpha Dormant Bank',
      bankName: 'SBI',
      openingBalancePaise: 0,
    });
    const deactivateA = await ownerApi.put(`/api/c/${compA.id}/bank-accounts/${dormantA.id}`, {
      data: { active: false },
    });
    expect(deactivateA.status()).toBe(200);

    const invA = await postInvoice(compA.id, custA.id, revA.id, debtorsA.id, d1, 50_000);
    const billA = await postBill(compA.id, supA.id, expA.id, creditorsA.id, d1, 18_000);
    await postReceipt(compA.id, custA.id, invA.id, bankA.ledgerId, debtorsA.id, d1, 50_000);
    await postPayment(compA.id, supA.id, billA.id, bankA.ledgerId, d2, 18_000);
    await postTransfer(compA.id, bankA.id, cashA.id, d2, 12_000);
    await postJournal(compA.id, d2, expA.id, pettyA.ledgerId, 1_500);

    companyA = { company: compA, bank: bankA, cash: cashA, pettyCash: pettyA, revenue: revA };

    // --- Seed Company B ---
    const revB = await createLedger(compB.id, 'Contract Revenue B', 'income');
    const expB = await createLedger(compB.id, 'Materials Expense B', 'expense');
    const debtorsB = await createLedger(compB.id, 'Sundry Debtors B', 'asset');
    const creditorsB = await createLedger(compB.id, 'Sundry Creditors B', 'liability');
    const custB = await createParty(compB.id, 'CUST-B', 'Metro Rail Corp', 'customer');
    const supB = await createParty(compB.id, 'SUP-B', 'Tata Steel Depot', 'supplier');

    const bankB = await createAccount(compB.id, {
      accountType: 'bank',
      name: 'Beta ICICI Bank',
      bankName: 'ICICI Bank',
      accountNumber: '000405009988',
      ifsc: 'ICIC0000004',
      openingBalancePaise: rupeesToPaise(200_000),
    });
    const cashB = await createAccount(compB.id, {
      accountType: 'cash',
      name: 'Beta Office Cash',
      openingBalancePaise: rupeesToPaise(15_000),
    });
    const pettyB = await createAccount(compB.id, {
      accountType: 'petty_cash',
      name: 'Beta Depot Petty Cash',
      openingBalancePaise: rupeesToPaise(10_000),
    });

    const invB = await postInvoice(compB.id, custB.id, revB.id, debtorsB.id, d1, 40_000);
    const billB1 = await postBill(compB.id, supB.id, expB.id, creditorsB.id, d1, 25_000);
    const billB2 = await postBill(compB.id, supB.id, expB.id, creditorsB.id, d1, 4_000);
    await postReceipt(compB.id, custB.id, invB.id, bankB.ledgerId, debtorsB.id, d1, 40_000);
    await postPayment(compB.id, supB.id, billB1.id, bankB.ledgerId, d2, 25_000);
    await postPayment(compB.id, supB.id, billB2.id, cashB.ledgerId, d2, 4_000);
    await postTransfer(compB.id, bankB.id, pettyB.id, d2, 2_000);

    companyB = { company: compB, bank: bankB, cash: cashB, pettyCash: pettyB, revenue: revB };
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('non-owner cannot view group cash position and Company A cash position matches Cash & bank balances', async ({
    appPage,
    openRoute,
  }) => {
    await signIn(appPage, accountant);

    // Non-owner does not see Group cash position in side nav and API rejects with 403.
    await expect(sideNav(appPage).getByRole('link', { name: 'Group cash position' })).toHaveCount(
      0,
    );

    const groupRes = await accountantApi.get('/api/cash-position');
    expect(groupRes.status()).toBe(403);
    const unpermittedCompanyRes = await accountantApi.get(
      `/api/c/${companyB.company.id}/cash-position`,
    );
    expect(unpermittedCompanyRes.status()).toBe(403);

    await openRoute('/cash-position');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
    await expect(
      appPage.getByText('Only the owner can view the consolidated cash position.'),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Go to home' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();

    // Open Company A Cash & bank screen first to verify exact parity.
    await openCompanySection(appPage, companyA.company, 'Cash & bank', 'Cash and bank accounts');
    await expect(appPage.getByLabel('Total bank')).toHaveText(rupees(120_000));
    await expect(appPage.getByLabel('Total cash')).toHaveText(rupees(32_000));
    await expect(appPage.getByLabel('Total petty cash')).toHaveText(rupees(3_500));
    await expect(appPage.getByLabel('Combined cash & bank')).toHaveText(rupees(155_500));

    await appPage.getByRole('button', { name: 'Cash position' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Cash position' })).toBeVisible();
    await expect(appPage.getByLabel('Report date')).toContainText(`As at ${formatIsoDate(today)}`);

    await expect(appPage.getByLabel('Bank balances')).toHaveText(rupees(120_000));
    await expect(appPage.getByLabel('Cash in hand')).toHaveText(rupees(32_000));
    await expect(appPage.getByLabel('Petty cash')).toHaveText(rupees(3_500));
    await expect(appPage.getByLabel('Total cash & bank')).toHaveText(rupees(155_500));

    const accountsGrid = appPage.getByRole('grid', { name: 'Cash position accounts' });
    await expect(accountsGrid.getByRole('row')).toHaveCount(4); // header + 3 active accounts
    await expect(accountsGrid.getByRole('row', { name: /Alpha HDFC Bank/ })).toContainText(
      rupees(120_000),
    );
    await expect(accountsGrid.getByRole('row', { name: /Alpha Main Cash/ })).toContainText(
      rupees(32_000),
    );
    await expect(accountsGrid.getByRole('row', { name: /Alpha Site Petty Cash/ })).toContainText(
      rupees(3_500),
    );
    await expect(accountsGrid).not.toContainText('Alpha Dormant Bank');
    await expect(
      appPage.getByText('1 inactive account is excluded from cash position totals.'),
    ).toBeVisible();

    // Historical As-at date snapshot (d1 excludes d2 payment, transfer, and petty cash expense).
    if (d1 < d2) {
      await setDatePicker(appPage, 'As-at date', d1);
      await appPage.getByRole('button', { name: 'Show cash position' }).click();
      await expect(appPage.getByLabel('Report date')).toContainText(`As at ${formatIsoDate(d1)}`);
      await expect(appPage.getByLabel('Bank balances')).toHaveText(rupees(150_000));
      await expect(appPage.getByLabel('Cash in hand')).toHaveText(rupees(20_000));
      await expect(appPage.getByLabel('Petty cash')).toHaveText(rupees(5_000));
      await expect(appPage.getByLabel('Total cash & bank')).toHaveText(rupees(175_000));

      await setDatePicker(appPage, 'As-at date', today);
      await appPage.getByRole('button', { name: 'Show cash position' }).click();
      await expect(appPage.getByLabel('Total cash & bank')).toHaveText(rupees(155_500));
    }
  });

  test('owner consolidated cash position aggregates companies, filters, respects As-at date, and drills down', async ({
    appPage,
  }) => {
    await signIn(appPage, owner);

    const groupLink = sideNav(appPage).getByRole('link', { name: 'Group cash position' });
    await expect(groupLink).toBeVisible();
    await groupLink.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Consolidated cash position' }),
    ).toBeVisible();

    // 1. Verify full active group consolidated total equals exact sum of every active company's accounts.
    const activeCompanies = (await (
      await ownerApi.get('/api/companies?status=active')
    ).json()) as CompanySummary[];
    let expectedGroupBank = 0;
    let expectedGroupCash = 0;
    let expectedGroupPetty = 0;
    for (const activeCompany of activeCompanies) {
      const bankRes = (await (
        await ownerApi.get(`/api/c/${activeCompany.id}/bank-accounts`)
      ).json()) as BankAccountListResponse;
      expectedGroupBank += bankRes.totals.totalBankPaise;
      expectedGroupCash += bankRes.totals.totalCashPaise;
      expectedGroupPetty += bankRes.totals.totalPettyCashPaise;
    }
    const expectedGroupTotal = expectedGroupBank + expectedGroupCash + expectedGroupPetty;

    await expect(appPage.getByLabel('Consolidated bank')).toHaveText(
      formatPaise(expectedGroupBank),
    );
    await expect(appPage.getByLabel('Consolidated cash')).toHaveText(
      formatPaise(expectedGroupCash),
    );
    await expect(appPage.getByLabel('Consolidated petty cash')).toHaveText(
      formatPaise(expectedGroupPetty),
    );
    await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(
      formatPaise(expectedGroupTotal),
    );

    const apiFullRes = (await (
      await ownerApi.get('/api/cash-position')
    ).json()) as ConsolidatedCashPosition;
    expect(apiFullRes.totals.totalPaise).toBe(expectedGroupTotal);

    // 2. Filter Companies in UI to Company A, then Company A + Company B.
    const companiesCombo = appPage.getByRole('combobox', { name: 'Companies' });
    await companiesCombo.hover();
    await appPage.getByRole('button', { name: 'Clear' }).click();
    await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(0));
    await expect(
      appPage.getByText('Select at least one company to view consolidated balances.'),
    ).toBeVisible();

    await companiesCombo.click();
    await companiesCombo.fill(companyA.company.code);
    await appPage.getByRole('option', { name: new RegExp(companyA.company.code) }).click();
    await appPage.keyboard.press('Escape');

    await expect(appPage.getByLabel('Consolidated bank')).toHaveText(rupees(120_000));
    await expect(appPage.getByLabel('Consolidated cash')).toHaveText(rupees(32_000));
    await expect(appPage.getByLabel('Consolidated petty cash')).toHaveText(rupees(3_500));
    await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(155_500));

    await companiesCombo.click();
    await companiesCombo.fill(companyB.company.code);
    await appPage.getByRole('option', { name: new RegExp(companyB.company.code) }).click();
    await appPage.keyboard.press('Escape');

    // Consolidated totals = Company A (1,55,500) + Company B (2,36,000) = 3,91,500
    await expect(appPage.getByLabel('Consolidated bank')).toHaveText(rupees(333_000));
    await expect(appPage.getByLabel('Consolidated cash')).toHaveText(rupees(43_000));
    await expect(appPage.getByLabel('Consolidated petty cash')).toHaveText(rupees(15_500));
    await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(391_500));

    const byCompanyGrid = appPage.getByRole('grid', { name: 'Cash position by company' });
    await expect(byCompanyGrid.getByRole('row')).toHaveCount(3); // header + Company A + Company B
    const rowA = byCompanyGrid.getByRole('row', { name: new RegExp(companyA.company.code) });
    await expect(rowA).toContainText(rupees(120_000));
    await expect(rowA).toContainText(rupees(32_000));
    await expect(rowA).toContainText(rupees(3_500));
    await expect(rowA).toContainText(rupees(155_500));

    const rowB = byCompanyGrid.getByRole('row', { name: new RegExp(companyB.company.code) });
    await expect(rowB).toContainText(rupees(213_000));
    await expect(rowB).toContainText(rupees(11_000));
    await expect(rowB).toContainText(rupees(12_000));
    await expect(rowB).toContainText(rupees(236_000));

    const allAccountsGrid = appPage.getByRole('grid', { name: 'All accounts across companies' });
    await expect(allAccountsGrid.getByRole('row')).toHaveCount(7); // header + 6 active accounts
    await expect(allAccountsGrid.getByRole('row', { name: /Alpha HDFC Bank/ })).toContainText(
      rupees(120_000),
    );
    await expect(allAccountsGrid.getByRole('row', { name: /Alpha Main Cash/ })).toContainText(
      rupees(32_000),
    );
    await expect(allAccountsGrid.getByRole('row', { name: /Alpha Site Petty Cash/ })).toContainText(
      rupees(3_500),
    );
    await expect(allAccountsGrid.getByRole('row', { name: /Beta ICICI Bank/ })).toContainText(
      rupees(213_000),
    );
    await expect(allAccountsGrid.getByRole('row', { name: /Beta Office Cash/ })).toContainText(
      rupees(11_000),
    );
    await expect(allAccountsGrid.getByRole('row', { name: /Beta Depot Petty Cash/ })).toContainText(
      rupees(12_000),
    );
    await expect(allAccountsGrid).not.toContainText('Alpha Dormant Bank');

    // 3. Historical As-at date snapshot (d1) across both companies
    if (d1 < d2) {
      await setDatePicker(appPage, 'As-at date', d1);
      await appPage.getByRole('button', { name: 'Show cash position' }).click();
      await expect(appPage.getByLabel('Report date')).toContainText(`As at ${formatIsoDate(d1)}`);
      await expect(appPage.getByLabel('Consolidated bank')).toHaveText(rupees(390_000));
      await expect(appPage.getByLabel('Consolidated cash')).toHaveText(rupees(35_000));
      await expect(appPage.getByLabel('Consolidated petty cash')).toHaveText(rupees(15_000));
      await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(440_000));
    }

    // 4. Future-dated voucher cutoff: excluded as at today, included as at futureDate.
    if (futureDate > today) {
      const createdFuture = await ownerApi.post(`/api/c/${companyA.company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate: futureDate,
          narration: 'Future advance receipt',
          lines: [
            { ledgerId: companyA.bank.ledgerId, debitPaise: rupeesToPaise(10_000), creditPaise: 0 },
            { ledgerId: companyA.revenue.id, debitPaise: 0, creditPaise: rupeesToPaise(10_000) },
          ],
        },
      });
      expect(createdFuture.status(), await createdFuture.text()).toBe(201);
      const futureVoucher = (await createdFuture.json()) as Voucher;
      const postedFuture = await ownerApi.post(
        `/api/c/${companyA.company.id}/vouchers/${futureVoucher.id}/post`,
      );
      expect(postedFuture.status()).toBe(200);

      await setDatePicker(appPage, 'As-at date', today);
      await appPage.getByRole('button', { name: 'Show cash position' }).click();
      await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(391_500));

      await setDatePicker(appPage, 'As-at date', futureDate);
      await appPage.getByRole('button', { name: 'Show cash position' }).click();
      await expect(appPage.getByLabel('Consolidated bank')).toHaveText(rupees(343_000));
      await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(401_500));

      await setDatePicker(appPage, 'As-at date', today);
      await appPage.getByRole('button', { name: 'Show cash position' }).click();
      await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(rupees(391_500));
    }

    // 5. Verify "All active companies" reset button restores full group view, then re-filter and drill down
    await appPage.getByRole('button', { name: 'All active companies' }).click();
    await expect(appPage.getByLabel('Owner total cash & bank')).toHaveText(
      formatPaise(expectedGroupTotal),
    );
    await companiesCombo.hover();
    await appPage.getByRole('button', { name: 'Clear' }).click();
    await companiesCombo.click();
    await companiesCombo.fill(companyB.company.code);
    await appPage.getByRole('option', { name: new RegExp(companyB.company.code) }).click();
    await appPage.keyboard.press('Escape');

    // 6. Drill into Company B's cash position and then into Beta ICICI Bank history
    await byCompanyGrid.getByRole('link', { name: companyB.company.legalName }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Cash position' })).toBeVisible();
    await expect(appPage.getByLabel('Bank balances')).toHaveText(rupees(213_000));
    await expect(appPage.getByLabel('Cash in hand')).toHaveText(rupees(11_000));
    await expect(appPage.getByLabel('Petty cash')).toHaveText(rupees(12_000));
    await expect(appPage.getByLabel('Total cash & bank')).toHaveText(rupees(236_000));

    await appPage
      .getByRole('grid', { name: 'Cash position accounts' })
      .getByRole('link', { name: 'Beta ICICI Bank' })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Beta ICICI Bank' })).toBeVisible();
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(
      rupees(213_000),
    );
  });
});

function rupeesToPaise(amount: number): number {
  return amount * 100;
}
