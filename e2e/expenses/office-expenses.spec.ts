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

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, linkName: string, heading = linkName) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: linkName }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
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
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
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
    approver = createUser('exp-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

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

    const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/expense`, {
      data: {
        steps: [
          {
            name: 'Admin expense approval',
            approverRole: 'approver',
            minAmountPaise: null,
            maxAmountPaise: null,
            projectId: null,
          },
        ],
      },
    });
    expect(wfRes.ok()).toBe(true);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('built-in categories are available and an office expense is created, approved and posted to its expense ledger', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Office expenses');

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
    await appPage.getByRole('combobox', { name: /^GST rate/ }).click();
    await appPage.getByRole('option', { name: '18%' }).click();
    await appPage.getByLabel('Reference').fill('MSEDCL-OCT-26');
    await appPage.getByLabel('Vendor or payee').fill('MSEDCL');

    await expect(appPage.getByLabel('Expense total')).toHaveText(formatPaise(1_003_000));
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    const heading = appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-\d+$/ });
    await expect(heading).toBeVisible();
    const expenseTitle = (await heading.textContent())!;
    const expenseNumber = expenseTitle.replace('Office expense ', '').trim();

    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');
    await expect(appPage.getByRole('button', { name: 'Post expense' })).toHaveCount(0);

    // Draft does not touch the expense ledger.
    await openLedger(appPage, company, electricityLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatPaise(0));
    await expect(appPage.getByRole('grid', { name: 'Ledger entries' })).toContainText(
      'No posted entries in this period.',
    );

    // Submit the draft for approval.
    await openSection(appPage, company, 'Office expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(expenseNumber) })
      .click();
    await expect(heading).toBeVisible();
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');
    await expect(
      appPage.getByRole('region', { name: 'Approval' }).getByLabel('Approval status'),
    ).toHaveText('Awaiting approval');
    await signOut(appPage);

    // Approver opens the expense from the Approvals inbox and approves it.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(expenseNumber) });
    await expect(inboxRow).toContainText('Expenses');
    await expect(inboxRow).toContainText('Step 1 of 1 · Admin expense approval');
    await expect(inboxRow).toContainText(accountant.displayName);
    await inboxRow.click();

    await expect(heading).toBeVisible();
    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve expense' });
    await approveDialog.getByLabel('Comment').fill('Meter reading and tariff verified.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByText('Approved.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Approved');
    await expect(approvalRegion.getByLabel('Approval status')).toHaveText('Approved');
    await signOut(appPage);

    // Accountant verifies the ledger is still untouched before posting, then posts the expense.
    await signIn(appPage, accountant);
    await openLedger(appPage, company, electricityLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatPaise(0));

    await openSection(appPage, company, 'Office expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(expenseNumber) })
      .click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Approved');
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
    await expect(appPage.getByLabel('Expense status')).toHaveText('Posted');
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

  test('custom categories can be created and unapproved or rejected expenses cannot be posted', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Office expenses');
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

    // Unapproved (Draft) expense cannot be posted via API (409).
    const draftPost = await accountantApi.post(`/api/c/${company.id}/expenses/${created.id}/post`, {
      data: { paidFromLedgerId: payableLedger.id, taxLedgerId: null },
    });
    expect(draftPost.status()).toBe(409);

    // Submit and verify Submitted still cannot be posted (409).
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');

    const submittedDetail = (await (
      await accountantApi.get(`/api/c/${company.id}/expenses/${created.id}`)
    ).json()) as OfficeExpense;
    const submittedPost = await accountantApi.post(
      `/api/c/${company.id}/expenses/${created.id}/post`,
      { data: { paidFromLedgerId: payableLedger.id, taxLedgerId: null } },
    );
    expect(submittedPost.status()).toBe(409);

    // Reject via approver and verify Rejected cannot be posted and never touches the ledger.
    const rejectRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedDetail.approval!.id}/decisions`,
      { data: { decision: 'reject', comment: 'Personal shipment, not company business.' } },
    );
    expect(rejectRes.status()).toBe(200);

    const rejectedPost = await accountantApi.post(
      `/api/c/${company.id}/expenses/${created.id}/post`,
      { data: { paidFromLedgerId: payableLedger.id, taxLedgerId: null } },
    );
    expect(rejectedPost.status()).toBe(409);

    await openSection(appPage, company, 'Office expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(created.expenseNumber) })
      .click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Rejected');
    await expect(appPage.getByRole('button', { name: 'Post expense' })).toHaveCount(0);

    await openLedger(appPage, company, courierLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(formatPaise(0));
  });
});
