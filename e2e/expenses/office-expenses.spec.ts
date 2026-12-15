import type { APIRequestContext, Page } from '@playwright/test';
import {
  BUILT_IN_EXPENSE_CATEGORIES,
  formatPaise,
  type Company,
  type Ledger,
  type OfficeExpense,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanySection, signInUi } from '../support/ui';

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompanySection(page, company, 'All Accounts');
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

test.describe('F4.01 Office expense management', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let electricityLedger: Ledger;
  let courierLedger: Ledger;
  let bankLedger: Ledger;
  let payableLedger: Ledger;
  let inputGstLedger: Ledger;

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

    const owner = createUser('exp-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Office expenses');

    accountant = createUser('exp-accountant');
    grantCompany(accountant.email, company.code, 'accountant');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    electricityLedger = await createLedger('Office electricity', 'expense');
    courierLedger = await createLedger('Courier and postage', 'expense');
    bankLedger = await createLedger('HDFC office account', 'asset');
    payableLedger = await createLedger('Accrued office expenses', 'liability');
    inputGstLedger = await createLedger('Input GST receivable', 'asset');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('built-in categories are available and an office expense is created and posted directly to its expense ledger', async ({
    appPage,
  }) => {
    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Office Expenses');

    // Verify all 10 built-in categories appear in Manage categories.
    await appPage.getByRole('button', { name: 'Manage categories' }).click();
    const catDialog = appPage.getByRole('dialog', { name: 'Expense categories' });
    const catTable = catDialog.getByRole('table', { name: 'Expense categories' });
    for (const categoryName of BUILT_IN_EXPENSE_CATEGORIES) {
      await expect(
        catTable.getByRole('row', { name: new RegExp(`^${categoryName}\\b`) }),
      ).toContainText('Built-in');
    }
    await catDialog.getByRole('button', { name: 'Close' }).click();
    await expect(catDialog).toHaveCount(0);

    // Record a ₹8,500 + 18% GST Electricity office expense.
    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    for (const categoryName of BUILT_IN_EXPENSE_CATEGORIES) {
      await expect(appPage.getByRole('option', { name: categoryName, exact: true })).toBeVisible();
    }
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();

    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: electricityLedger.name }).click();

    const description = `Head office electricity ${randomDigits(5)}`;
    await appPage.getByLabel(/^Description/).fill(description);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('8500');
    await appPage.getByRole('combobox', { name: /^Tax code/ }).click();
    await appPage.getByRole('option', { name: /^GST18\b/ }).click();
    await expect(appPage.getByLabel('GST rate')).toHaveValue('18%');
    await appPage.getByLabel('Reference').fill('MSEDCL-OCT-26');
    await appPage.getByLabel('Vendor or payee').fill('MSEDCL');

    await expect(appPage.getByLabel('Expense total')).toHaveText(formatPaise(1_003_000));
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    const heading = appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-\d+$/ });
    await expect(heading).toBeVisible();
    const expenseTitle = (await heading.textContent())!;
    const expenseNumber = expenseTitle.replace('Office expense ', '').trim();

    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');
    await expect(appPage.getByRole('button', { name: 'Post expense' })).toBeVisible();

    // Draft does not touch the expense ledger.
    await openLedger(appPage, company, electricityLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatPaise(0));
    await expect(appPage.getByRole('grid', { name: 'Ledger entries' })).toContainText(
      'No posted entries in this period.',
    );

    // Return to the draft expense and post it directly.
    await openCompanySection(appPage, company, 'Office Expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(expenseNumber) })
      .click();
    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');
    await appPage.getByRole('button', { name: 'Post expense' }).click();

    const postDialog = appPage.getByRole('dialog', {
      name: `Post office expense ${expenseNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${bankLedger.name} (Asset)` }).click();

    await postDialog.getByRole('combobox', { name: /^Input GST ledger/ }).click();
    await appPage.getByRole('option', { name: inputGstLedger.name }).click();

    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);
    await expect(appPage.getByText(/^Posted as voucher .+\.$/)).toBeVisible();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Confirmed');
    await expect(appPage.getByRole('button', { name: 'Post expense' })).toHaveCount(0);

    const voucherNumber = (await appPage
      .getByRole('link', { name: 'Voucher', exact: true })
      .textContent())!;
    expect(voucherNumber).not.toBe('');

    // Expense ledger is debited ₹8,500, Input GST is debited ₹1,530, and Bank is credited ₹10,030.
    await openLedger(appPage, company, electricityLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(850_000)} Dr`);
    const ledgerEntry = appPage
      .getByRole('grid', { name: 'Ledger entries' })
      .getByRole('row', { name: new RegExp(voucherNumber) });
    await expect(ledgerEntry).toContainText(expenseNumber);
    await expect(ledgerEntry).toContainText(formatPaise(850_000));

    await openLedger(appPage, company, inputGstLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(153_000)} Dr`);

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(1_003_000)} Cr`);
  });

  test('custom categories can be created and a posted expense cannot be edited or posted again', async ({
    appPage,
  }) => {
    await signInUi(appPage, accountant);
    await openCompanySection(appPage, company, 'Office Expenses');
    await appPage.getByRole('button', { name: 'New office expense' }).click();

    const customCategoryName = `Courier & Postage ${randomDigits(4)}`;
    await appPage.getByRole('button', { name: 'Add custom category' }).click();
    const addDialog = appPage.getByRole('dialog', { name: 'Add custom category' });
    await addDialog.getByLabel(/^Category name/).fill(customCategoryName);
    await addDialog.getByRole('combobox', { name: /^Default expense ledger/ }).click();
    await appPage.getByRole('option', { name: courierLedger.name }).click();
    await addDialog.getByRole('button', { name: 'Create category' }).click();
    await expect(addDialog).toHaveCount(0);

    // Custom category is selected and its default expense ledger is pre-filled.
    await expect(appPage.getByRole('combobox', { name: /^Category/ })).toHaveValue(
      customCategoryName,
    );
    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      courierLedger.name,
    );

    const description = `Tender bid courier ${randomDigits(4)}`;
    await appPage.getByLabel(/^Description/).fill(description);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('1250');
    await appPage.getByLabel('Vendor or payee').fill('Blue Dart Express');
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    const heading = appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-\d+$/ });
    await expect(heading).toBeVisible();
    await expect(appPage.getByLabel('Category', { exact: true })).toHaveText(customCategoryName);
    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');

    const listRes = await accountantApi.get(`/api/c/${company.id}/expenses`);
    expect(listRes.ok()).toBe(true);
    const summaries = (await listRes.json()) as OfficeExpense[];
    const created = summaries.find((item) => item.description === description)!;
    expect(created).toBeTruthy();

    // Draft does not touch the ledger yet.
    await openLedger(appPage, company, courierLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatPaise(0));

    // Post expense via API to accrued payable ledger and verify it cannot be posted again or edited.
    const postRes = await accountantApi.post(`/api/c/${company.id}/expenses/${created.id}/post`, {
      data: { paidFromLedgerId: payableLedger.id, taxLedgerId: null },
    });
    expect(postRes.status()).toBe(200);

    const repostRes = await accountantApi.post(`/api/c/${company.id}/expenses/${created.id}/post`, {
      data: { paidFromLedgerId: payableLedger.id, taxLedgerId: null },
    });
    expect(repostRes.status()).toBe(409);

    const editPostedRes = await accountantApi.put(`/api/c/${company.id}/expenses/${created.id}`, {
      data: {
        expenseDate: created.expenseDate,
        categoryId: created.categoryId,
        expenseLedgerId: courierLedger.id,
        description: 'Attempted edit after post',
        amountPaise: 125_000,
      },
    });
    expect(editPostedRes.status()).toBe(409);

    await openCompanySection(appPage, company, 'Office Expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(created.expenseNumber) })
      .click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Confirmed');
    await expect(appPage.getByRole('button', { name: 'Post expense' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Edit expense' })).toHaveCount(0);

    await openLedger(appPage, company, courierLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(125_000)} Dr`);
  });
});
