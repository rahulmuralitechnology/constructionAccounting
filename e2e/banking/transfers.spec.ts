import type { APIRequestContext, Page } from '@playwright/test';
import {
  CLOSE_CHECKS,
  currentPeriod,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  trialBalanceTotals,
  type BalanceSheet,
  type BankAccount,
  type BankAccountListResponse,
  type Company,
  type FinancialYear,
  type TrialBalance,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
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

test.describe('F6.02 Account transfers', () => {
  test.skip(({ target }) => target !== 'web', 'Account transfers are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let year: FinancialYear;

  let hdfc: BankAccount;
  let mainCash: BankAccount;
  let icici: BankAccount;
  let dormantCash: BankAccount;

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

    const owner = createUser('trf-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Account Transfers');
    accountant = createUser('trf-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    year = currentPeriod(years, today)!.year;

    const createAccount = async (payload: Record<string, unknown>) => {
      const response = await accountantApi.post(`/api/c/${company.id}/bank-accounts`, {
        data: payload,
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as BankAccount;
    };

    hdfc = await createAccount({
      accountType: 'bank',
      name: 'HDFC Current Account',
      bankName: 'HDFC Bank',
      accountNumber: '50200011223344',
      ifsc: 'HDFC0001234',
      openingBalancePaise: 200_000 * 100,
    });
    mainCash = await createAccount({
      accountType: 'cash',
      name: 'Main Cash',
      openingBalancePaise: 10_000 * 100,
    });
    icici = await createAccount({
      accountType: 'bank',
      name: 'ICICI Savings Account',
      bankName: 'ICICI Bank',
      accountNumber: '000405001122',
      ifsc: 'ICIC0000004',
      openingBalancePaise: 50_000 * 100,
    });
    dormantCash = await createAccount({
      accountType: 'cash',
      name: 'Dormant Cash Box',
      openingBalancePaise: 0,
    });
    const deactivate = await accountantApi.put(
      `/api/c/${company.id}/bank-accounts/${dormantCash.id}`,
      { data: { active: false } },
    );
    expect(deactivate.status(), await deactivate.text()).toBe(200);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('validates transfers, updates source & destination balances, links balanced voucher & history, and blocks inactive/closed periods', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');

    await expect(appPage.getByLabel('Total bank')).toHaveText(rupees(250_000));
    await expect(appPage.getByLabel('Total cash')).toHaveText(rupees(10_000));
    await expect(appPage.getByLabel('Combined cash & bank')).toHaveText(rupees(260_000));
    await expect(appPage.getByRole('grid', { name: 'Recent account transfers' })).toContainText(
      'No account transfers recorded yet.',
    );

    // 1. Validation checks in TransferDialog
    await appPage.getByRole('button', { name: 'Transfer funds' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Transfer funds' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Record transfer' }).click();
    await expect(dialog.getByText('Choose the account to transfer from.')).toBeVisible();
    await expect(dialog.getByText('Choose the account to transfer to.')).toBeVisible();
    await expect(dialog.getByText('Enter a transfer amount greater than zero.')).toBeVisible();
    await expect(dialog.getByText('Enter a transfer reference.')).toBeVisible();

    // Selecting From account excludes it (and inactive accounts) from To account options
    await dialog.getByRole('combobox', { name: /^From account/ }).click();
    await expect(appPage.getByRole('option', { name: /Dormant Cash Box/ })).toHaveCount(0);
    await appPage.getByRole('option', { name: /HDFC Current Account/ }).click();

    await dialog.getByRole('combobox', { name: /^To account/ }).click();
    await expect(appPage.getByRole('option', { name: /HDFC Current Account/ })).toHaveCount(0);
    await expect(appPage.getByRole('option', { name: /Dormant Cash Box/ })).toHaveCount(0);
    await appPage.getByRole('option', { name: /Main Cash/ }).click();

    // Cheque mode switches label to Cheque number and validates missing cheque number
    await dialog.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await expect(dialog.getByLabel(/^Cheque number/)).toBeVisible();
    await dialog.getByLabel(/^Amount \(INR\)/).fill('35000');
    await dialog.getByRole('button', { name: 'Record transfer' }).click();
    await expect(dialog.getByText('Enter the cheque number.')).toBeVisible();

    // Switch back to Bank transfer and record ₹35,000.00 transfer HDFC -> Main Cash
    await dialog.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Bank transfer', exact: true }).click();
    await dialog.getByLabel(/^Reference/).fill('NEFT-TRF-01');
    await dialog.getByLabel(/^Narration/).fill('Cash withdrawal for site operations');
    await dialog.getByRole('button', { name: 'Record transfer' }).click();

    await expect(dialog).toBeHidden();
    await expect(appPage.getByText('Transfer TRF-00001 posted (₹35,000.00).')).toBeVisible();

    // 2. Verify updated account balances & unchanged combined cash & bank total
    const accountsGrid = appPage.getByRole('grid', { name: 'Cash and bank accounts' });
    await expect(accountsGrid.getByRole('row', { name: /HDFC Current Account/ })).toContainText(
      rupees(165_000),
    );
    await expect(accountsGrid.getByRole('row', { name: /Main Cash/ })).toContainText(
      rupees(45_000),
    );
    await expect(appPage.getByLabel('Total bank')).toHaveText(rupees(215_000));
    await expect(appPage.getByLabel('Total cash')).toHaveText(rupees(45_000));
    await expect(appPage.getByLabel('Combined cash & bank')).toHaveText(rupees(260_000));

    // 3. Verify Recent account transfers grid and open linked voucher
    const transfersGrid = appPage.getByRole('grid', { name: 'Recent account transfers' });
    const trfRow = transfersGrid.getByRole('row', { name: /TRF-00001/ });
    await expect(trfRow).toContainText(formatIsoDate(today));
    await expect(trfRow).toContainText('HDFC Current Account');
    await expect(trfRow).toContainText('Main Cash');
    await expect(trfRow).toContainText('Bank transfer');
    await expect(trfRow).toContainText('NEFT-TRF-01');
    await expect(trfRow).toContainText(rupees(35_000));

    await trfRow.getByRole('link', { name: /^JV\// }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^JV\// })).toBeVisible();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Posted');

    const voucherLinesTable = appPage.getByRole('table', { name: 'Voucher lines' });
    const vRows = voucherLinesTable.getByRole('row');
    await expect(vRows.nth(1)).toContainText('Main Cash');
    await expect(vRows.nth(1).getByRole('cell').nth(3)).toHaveText(rupees(35_000));
    await expect(vRows.nth(1).getByRole('cell').nth(4)).toHaveText('');
    await expect(vRows.nth(2)).toContainText('HDFC Current Account');
    await expect(vRows.nth(2).getByRole('cell').nth(3)).toHaveText('');
    await expect(vRows.nth(2).getByRole('cell').nth(4)).toHaveText(rupees(35_000));
    await expect(appPage.getByLabel('Total debit', { exact: true })).toHaveText(rupees(35_000));
    await expect(appPage.getByLabel('Total credit', { exact: true })).toHaveText(rupees(35_000));
    await expect(appPage.getByRole('status', { name: 'Balance' })).toHaveText('Balanced');

    // 4. Verify HDFC Current Account history (outgoing Credit)
    await openSection(appPage, company, 'Cash & bank', 'Cash and bank accounts');
    await accountsGrid.getByRole('row', { name: /HDFC Current Account/ }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'HDFC Current Account' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Opening balance', { exact: true })).toHaveText(
      rupees(200_000),
    );
    await expect(appPage.getByLabel('Total payments', { exact: true })).toHaveText(rupees(35_000));
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(
      rupees(165_000),
    );

    const hdfcTxRow = appPage
      .getByRole('grid', { name: 'Account transactions' })
      .getByRole('row')
      .nth(1)
      .getByRole('gridcell');
    await expect(hdfcTxRow.nth(2)).toHaveText('Transfer');
    await expect(hdfcTxRow.nth(3)).toHaveText('To Main Cash');
    await expect(hdfcTxRow.nth(4)).toContainText('TRF-00001');
    await expect(hdfcTxRow.nth(4)).toContainText('NEFT-TRF-01');
    await expect(hdfcTxRow.nth(6)).toHaveText('');
    await expect(hdfcTxRow.nth(7)).toHaveText(rupees(35_000));
    await expect(hdfcTxRow.nth(8)).toHaveText(rupees(165_000));

    // 5. Verify Main Cash history (incoming Debit) and initiate TRF-00002 from BankAccountPage
    await appPage.getByRole('button', { name: 'All cash and bank accounts' }).click();
    await accountsGrid.getByRole('row', { name: /Main Cash/ }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Main Cash' })).toBeVisible();
    await expect(appPage.getByLabel('Opening balance', { exact: true })).toHaveText(rupees(10_000));
    await expect(appPage.getByLabel('Total receipts', { exact: true })).toHaveText(rupees(35_000));
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(rupees(45_000));

    const cashTxRow = appPage
      .getByRole('grid', { name: 'Account transactions' })
      .getByRole('row')
      .nth(1)
      .getByRole('gridcell');
    await expect(cashTxRow.nth(2)).toHaveText('Transfer');
    await expect(cashTxRow.nth(3)).toHaveText('From HDFC Current Account');
    await expect(cashTxRow.nth(4)).toContainText('TRF-00001');
    await expect(cashTxRow.nth(4)).toContainText('NEFT-TRF-01');
    await expect(cashTxRow.nth(6)).toHaveText(rupees(35_000));
    await expect(cashTxRow.nth(7)).toHaveText('');
    await expect(cashTxRow.nth(8)).toHaveText(rupees(45_000));

    // Transfer ₹5,000 from Main Cash -> ICICI Savings Account via cheque directly on Main Cash page
    await appPage.getByRole('button', { name: 'Transfer funds' }).click();
    const acctDialog = appPage.getByRole('dialog', { name: 'Transfer funds' });
    await expect(acctDialog.getByRole('combobox', { name: /^From account/ })).toContainText(
      'Main Cash',
    );
    await acctDialog.getByRole('combobox', { name: /^To account/ }).click();
    await appPage.getByRole('option', { name: /ICICI Savings Account/ }).click();
    await acctDialog.getByLabel(/^Amount \(INR\)/).fill('5000');
    await acctDialog.getByRole('combobox', { name: /^Payment mode/ }).click();
    await appPage.getByRole('option', { name: 'Cheque', exact: true }).click();
    await acctDialog.getByLabel(/^Cheque number/).fill('CHQ-9901');
    await acctDialog.getByRole('button', { name: 'Record transfer' }).click();

    await expect(acctDialog).toBeHidden();
    await expect(appPage.getByText('Transfer TRF-00002 posted (₹5,000.00).')).toBeVisible();
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(rupees(40_000));

    // 6. Verify API rejections for same-account & inactive account transfers
    const sameAccountRes = await accountantApi.post(`/api/c/${company.id}/bank-transfers`, {
      data: {
        transferDate: today,
        fromAccountId: hdfc.id,
        toAccountId: hdfc.id,
        amountPaise: 100_00,
        mode: 'bank_transfer',
        reference: 'SELF-01',
      },
    });
    expect(sameAccountRes.status()).toBe(400);
    expect(await sameAccountRes.text()).toContain(
      'Destination account must be different from the source account.',
    );

    const inactiveRes = await accountantApi.post(`/api/c/${company.id}/bank-transfers`, {
      data: {
        transferDate: today,
        fromAccountId: hdfc.id,
        toAccountId: dormantCash.id,
        amountPaise: 100_00,
        mode: 'bank_transfer',
        reference: 'INACT-01',
      },
    });
    expect(inactiveRes.status()).toBe(409);
    expect(await inactiveRes.text()).toContain('Dormant Cash Box is inactive');

    // 7. Verify closed period blocks backdated transfers in UI
    const periodToClose = year.periods.find((p) => p.endDate < today);
    if (periodToClose) {
      for (const check of CLOSE_CHECKS) {
        if (check.automatic) continue;
        const confirmRes = await ownerApi.put(
          `/api/c/${company.id}/periods/${periodToClose.id}/checks/${check.key}`,
          { data: { done: true } },
        );
        expect(confirmRes.status(), await confirmRes.text()).toBe(200);
      }
      const closeRes = await ownerApi.post(
        `/api/c/${company.id}/periods/${periodToClose.id}/close`,
      );
      expect(closeRes.status(), await closeRes.text()).toBe(200);

      await appPage.getByRole('button', { name: 'All cash and bank accounts' }).click();
      await appPage.getByRole('button', { name: 'Transfer funds' }).click();
      const closedDialog = appPage.getByRole('dialog', { name: 'Transfer funds' });
      await closedDialog.getByRole('combobox', { name: /^From account/ }).click();
      await appPage.getByRole('option', { name: /HDFC Current Account/ }).click();
      await closedDialog.getByRole('combobox', { name: /^To account/ }).click();
      await appPage.getByRole('option', { name: /Main Cash/ }).click();
      await setDatePicker(appPage, 'Transfer date', periodToClose.startDate);
      await closedDialog.getByLabel(/^Amount \(INR\)/).fill('1000');
      await closedDialog.getByLabel(/^Reference/).fill('CLOSED-01');
      await closedDialog.getByRole('button', { name: 'Record transfer' }).click();

      await expect(closedDialog.getByRole('alert')).toContainText('is closed');
      await closedDialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(closedDialog).toBeHidden();
      await expect(
        appPage.getByRole('grid', { name: 'Recent account transfers' }).getByRole('row'),
      ).toHaveCount(3);
    }

    // 8. Final balance, Trial Balance & Balance Sheet parity
    const bankList = (await (
      await accountantApi.get(`/api/c/${company.id}/bank-accounts`)
    ).json()) as BankAccountListResponse;
    expect(bankList.totals.combinedCashAndBankPaise).toBe(260_000 * 100);
    expect(bankList.accounts.find((a) => a.id === hdfc.id)?.currentBalancePaise).toBe(
      165_000 * 100,
    );
    expect(bankList.accounts.find((a) => a.id === mainCash.id)?.currentBalancePaise).toBe(
      40_000 * 100,
    );
    expect(bankList.accounts.find((a) => a.id === icici.id)?.currentBalancePaise).toBe(
      55_000 * 100,
    );

    const tb = (await (
      await ownerApi.get(`/api/c/${company.id}/trial-balance`)
    ).json()) as TrialBalance;
    const tbTotals = trialBalanceTotals(tb.rows);
    expect(tbTotals.openingDebit).toBe(tbTotals.openingCredit);
    expect(tbTotals.debit).toBe(tbTotals.credit);
    expect(tbTotals.closingDebit).toBe(tbTotals.closingCredit);
    expect(tb.rows.find((r) => r.ledgerId === hdfc.ledgerId)?.closingPaise).toBe(165_000 * 100);
    expect(tb.rows.find((r) => r.ledgerId === mainCash.ledgerId)?.closingPaise).toBe(40_000 * 100);
    expect(tb.rows.find((r) => r.ledgerId === icici.ledgerId)?.closingPaise).toBe(55_000 * 100);

    const bs = (await (
      await ownerApi.get(`/api/c/${company.id}/balance-sheet`)
    ).json()) as BalanceSheet;
    expect(bs.balanced).toBe(true);
  });
});
