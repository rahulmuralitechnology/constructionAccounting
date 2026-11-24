import type { APIRequestContext, Page } from '@playwright/test';
import {
  formatPaise,
  type Company,
  type DimensionValue,
  type Ledger,
  type OfficeExpense,
  type Project,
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

test.describe('F4.02 Expense category mapping', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let ledgerA: Ledger;
  let ledgerB: Ledger;
  let courierLedger: Ledger;
  let bankLedger: Ledger;
  let headOfficeDept: DimensionValue;
  let siteOpsDept: DimensionValue;
  let depotSite: DimensionValue;
  let metroProject: Project;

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

    const owner = createUser('catmap-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Expense category mapping');

    accountant = createUser('catmap-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('catmap-approver');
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

    ledgerA = await createLedger('Office electricity', 'expense');
    ledgerB = await createLedger('Site power and utilities', 'expense');
    courierLedger = await createLedger('Courier and dispatch', 'expense');
    bankLedger = await createLedger('HDFC office account', 'asset');

    const createDimension = async (kind: 'department' | 'site', code: string, name: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
        data: { kind, code, name },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as DimensionValue;
    };

    headOfficeDept = await createDimension('department', 'ADM', 'Head Office');
    siteOpsDept = await createDimension('department', 'OPS', 'Site Operations');
    depotSite = await createDimension('site', 'SITE-01', 'Depot Yard');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: 'PRJ-01', name: 'Metro Depot' },
    });
    expect(projRes.status()).toBe(201);
    metroProject = (await projRes.json()) as Project;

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

  async function approveSubmittedExpenseByNumber(expenseNumber: string) {
    const listRes = await accountantApi.get(`/api/c/${company.id}/expenses`);
    expect(listRes.ok()).toBe(true);
    const list = (await listRes.json()) as OfficeExpense[];
    const summary = list.find((item) => item.expenseNumber === expenseNumber)!;
    expect(summary).toBeTruthy();

    const detailRes = await accountantApi.get(`/api/c/${company.id}/expenses/${summary.id}`);
    expect(detailRes.ok()).toBe(true);
    const detail = (await detailRes.json()) as OfficeExpense;
    expect(detail.approval).toBeTruthy();

    const decisionRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${detail.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Verified.' } },
    );
    expect(decisionRes.status()).toBe(200);
  }

  test('choosing a category auto-fills its mapped ledger and defaults, and changing the mapping affects new expenses only', async ({
    appPage,
  }) => {
    const headOfficeLabel = `${headOfficeDept.code} · ${headOfficeDept.name}`;
    const siteOpsLabel = `${siteOpsDept.code} · ${siteOpsDept.name}`;
    const metroProjectLabel = `${metroProject.code} · ${metroProject.name}`;
    const depotSiteLabel = `${depotSite.code} · ${depotSite.name}`;

    await signIn(appPage, accountant);

    // 1. Map built-in Electricity category to Ledger A + Head Office + Metro Depot + Depot Yard.
    await openSection(appPage, company, 'Expense categories');
    const categoriesGrid = appPage.getByRole('grid', { name: 'Expense categories' });
    const electricityRow = categoriesGrid.getByRole('row', { name: /^Electricity\b/ });
    await electricityRow.getByRole('button', { name: 'Edit mapping' }).click();

    const editDialog = appPage.getByRole('dialog', {
      name: 'Edit category mapping — Electricity',
    });
    await editDialog.getByRole('combobox', { name: /^Default expense ledger/ }).click();
    await appPage.getByRole('option', { name: ledgerA.name }).click();

    await editDialog.getByRole('combobox', { name: /^Default department\b/ }).click();
    await appPage.getByRole('option', { name: headOfficeLabel }).click();

    await editDialog.getByRole('combobox', { name: /^Default project\b/ }).click();
    await appPage.getByRole('option', { name: metroProjectLabel }).click();

    await editDialog.getByRole('combobox', { name: /^Default site\b/ }).click();
    await appPage.getByRole('option', { name: depotSiteLabel }).click();

    await editDialog.getByRole('button', { name: 'Save mapping' }).click();
    await expect(editDialog).toHaveCount(0);

    await expect(electricityRow).toContainText(ledgerA.name);
    await expect(electricityRow).toContainText(headOfficeLabel);
    await expect(electricityRow).toContainText(metroProjectLabel);
    await expect(electricityRow).toContainText(depotSiteLabel);

    // 2. Record first expense under Electricity -> verify mapped ledger & defaults auto-fill, then approve & post.
    await appPage.getByRole('button', { name: 'Office expenses' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Office expenses' })).toBeVisible();
    await appPage.getByRole('button', { name: 'New office expense' }).click();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();

    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      ledgerA.name,
    );
    await expect(appPage.getByRole('combobox', { name: /^Department\b/ })).toHaveText(
      headOfficeLabel,
    );
    await expect(appPage.getByRole('combobox', { name: /^Project\b/ })).toHaveText(
      metroProjectLabel,
    );
    await expect(appPage.getByRole('combobox', { name: /^Site\b/ })).toHaveText(depotSiteLabel);

    await appPage.getByLabel(/^Description/).fill(`HQ power bill ${randomDigits(4)}`);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('6400');
    await appPage.getByLabel('Vendor or payee').fill('MSEDCL');
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    const expenseHeading = appPage.getByRole('heading', {
      level: 1,
      name: /^Office expense EXP-\d+$/,
    });
    await expect(expenseHeading).toBeVisible();
    const firstExpenseNumber = (await expenseHeading.textContent())!
      .replace('Office expense ', '')
      .trim();

    await expect(appPage.getByLabel('Expense ledger', { exact: true })).toHaveText(ledgerA.name);
    await expect(appPage.getByLabel('Department', { exact: true })).toHaveText(headOfficeLabel);
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveText(metroProjectLabel);
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveText(depotSiteLabel);

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');
    await approveSubmittedExpenseByNumber(firstExpenseNumber);

    await openSection(appPage, company, 'Office expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(firstExpenseNumber) })
      .click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post expense' }).click();

    const postFirstDialog = appPage.getByRole('dialog', {
      name: `Post office expense ${firstExpenseNumber}`,
    });
    await postFirstDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${bankLedger.name} (Asset)` }).click();
    await postFirstDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postFirstDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Expense status')).toHaveText('Posted');

    // Also create a second Draft expense under Electricity BEFORE changing the category mapping.
    await appPage.getByRole('button', { name: 'All office expenses' }).click();
    await appPage.getByRole('button', { name: 'New office expense' }).click();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();
    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      ledgerA.name,
    );

    await appPage.getByLabel(/^Description/).fill(`HQ annex sub-meter ${randomDigits(4)}`);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('3100');
    await appPage.getByLabel('Vendor or payee').fill('MSEDCL');
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    await expect(expenseHeading).toBeVisible();
    const draftExpenseNumber = (await expenseHeading.textContent())!
      .replace('Office expense ', '')
      .trim();
    expect(draftExpenseNumber).not.toBe(firstExpenseNumber);
    await expect(appPage.getByLabel('Expense status')).toHaveText('Draft');

    // 3. Change Electricity's mapping to Ledger B + Site Operations, clearing default Project and Site.
    await appPage.getByRole('button', { name: 'All office expenses' }).click();
    await appPage.getByRole('button', { name: 'Category mapping' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Expense categories' }),
    ).toBeVisible();

    await categoriesGrid
      .getByRole('row', { name: /^Electricity\b/ })
      .getByRole('button', { name: 'Edit mapping' })
      .click();

    const remapDialog = appPage.getByRole('dialog', {
      name: 'Edit category mapping — Electricity',
    });
    await remapDialog.getByRole('combobox', { name: /^Default expense ledger/ }).click();
    await appPage.getByRole('option', { name: ledgerB.name }).click();

    await remapDialog.getByRole('combobox', { name: /^Default department\b/ }).click();
    await appPage.getByRole('option', { name: siteOpsLabel }).click();

    await remapDialog.getByRole('combobox', { name: /^Default project\b/ }).click();
    await appPage.getByRole('option', { name: 'None' }).click();

    await remapDialog.getByRole('combobox', { name: /^Default site\b/ }).click();
    await appPage.getByRole('option', { name: 'None' }).click();

    await remapDialog.getByRole('button', { name: 'Save mapping' }).click();
    await expect(remapDialog).toHaveCount(0);

    await expect(electricityRow).toContainText(ledgerB.name);
    await expect(electricityRow).toContainText(siteOpsLabel);
    await expect(electricityRow).not.toContainText(ledgerA.name);
    await expect(electricityRow).not.toContainText(metroProjectLabel);
    await expect(electricityRow).not.toContainText(depotSiteLabel);

    // 4. Record a new expense after the mapping change -> verify it auto-fills Ledger B and updated defaults.
    await appPage.getByRole('button', { name: 'Office expenses' }).click();
    await appPage.getByRole('button', { name: 'New office expense' }).click();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();

    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      ledgerB.name,
    );
    await expect(appPage.getByRole('combobox', { name: /^Department\b/ })).toHaveText(siteOpsLabel);
    await expect(appPage.getByRole('combobox', { name: /^Project\b/ })).not.toContainText(
      metroProject.code,
    );
    await expect(appPage.getByRole('combobox', { name: /^Site\b/ })).not.toContainText(
      depotSite.code,
    );

    await appPage.getByLabel(/^Description/).fill(`Batching plant power ${randomDigits(4)}`);
    await appPage.getByLabel(/^Amount \(₹\)/).fill('4800');
    await appPage.getByLabel('Vendor or payee').fill('Tata Power');
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    await expect(expenseHeading).toBeVisible();
    const newExpenseNumber = (await expenseHeading.textContent())!
      .replace('Office expense ', '')
      .trim();

    await expect(appPage.getByLabel('Expense ledger', { exact: true })).toHaveText(ledgerB.name);
    await expect(appPage.getByLabel('Department', { exact: true })).toHaveText(siteOpsLabel);
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveCount(0);
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');
    await approveSubmittedExpenseByNumber(newExpenseNumber);

    await openSection(appPage, company, 'Office expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(newExpenseNumber) })
      .click();
    await appPage.getByRole('button', { name: 'Post expense' }).click();

    const postNewDialog = appPage.getByRole('dialog', {
      name: `Post office expense ${newExpenseNumber}`,
    });
    await postNewDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${bankLedger.name} (Asset)` }).click();
    await postNewDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postNewDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Expense status')).toHaveText('Posted');

    // 5. Verify changing the mapping affected new expenses ONLY:
    //    - Ledger A still reflects ONLY the first expense (₹6,400 Dr); Ledger B reflects the new expense (₹4,800 Dr).
    await openLedger(appPage, company, ledgerA);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(640_000)} Dr`);

    await openLedger(appPage, company, ledgerB);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(480_000)} Dr`);

    //    - Posted EXP-00001 still shows Ledger A and its original Department, Project, and Site.
    await openSection(appPage, company, 'Office expenses');
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(firstExpenseNumber) })
      .click();
    await expect(appPage.getByLabel('Expense ledger', { exact: true })).toHaveText(ledgerA.name);
    await expect(appPage.getByLabel('Department', { exact: true })).toHaveText(headOfficeLabel);
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveText(metroProjectLabel);
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveText(depotSiteLabel);

    //    - Pre-existing Draft EXP-00002 also retains Ledger A and its original defaults on both detail and edit screens.
    await appPage.getByRole('button', { name: 'All office expenses' }).click();
    await appPage
      .getByRole('grid', { name: 'Office expenses' })
      .getByRole('row', { name: new RegExp(draftExpenseNumber) })
      .click();
    await expect(appPage.getByLabel('Expense ledger', { exact: true })).toHaveText(ledgerA.name);
    await expect(appPage.getByLabel('Department', { exact: true })).toHaveText(headOfficeLabel);
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveText(metroProjectLabel);
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveText(depotSiteLabel);

    await appPage.getByRole('button', { name: 'Edit expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Edit office expense ${draftExpenseNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      ledgerA.name,
    );
    await expect(appPage.getByRole('combobox', { name: /^Department\b/ })).toHaveText(
      headOfficeLabel,
    );
    await expect(appPage.getByRole('combobox', { name: /^Project\b/ })).toHaveText(
      metroProjectLabel,
    );
    await expect(appPage.getByRole('combobox', { name: /^Site\b/ })).toHaveText(depotSiteLabel);

    await appPage.getByLabel('Reference').fill('SUB-MTR-NOV');
    await appPage.getByRole('button', { name: 'Save expense' }).click();
    await expect(appPage.getByLabel('Reference', { exact: true })).toHaveText('SUB-MTR-NOV');
    await expect(appPage.getByLabel('Expense ledger', { exact: true })).toHaveText(ledgerA.name);
    await expect(appPage.getByLabel('Department', { exact: true })).toHaveText(headOfficeLabel);
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveText(metroProjectLabel);
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveText(depotSiteLabel);
  });

  test('switching categories on a new expense updates mapped defaults while preserving manual overrides', async ({
    appPage,
  }) => {
    const headOfficeLabel = `${headOfficeDept.code} · ${headOfficeDept.name}`;
    const siteOpsLabel = `${siteOpsDept.code} · ${siteOpsDept.name}`;
    const depotSiteLabel = `${depotSite.code} · ${depotSite.name}`;
    const customCategoryName = `Courier & Dispatch ${randomDigits(4)}`;

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Expense categories');

    await appPage.getByRole('button', { name: 'Add custom category' }).click();
    const addDialog = appPage.getByRole('dialog', { name: 'Add custom category' });
    await addDialog.getByLabel(/^Category name/).fill(customCategoryName);
    await addDialog.getByRole('combobox', { name: /^Default expense ledger/ }).click();
    await appPage.getByRole('option', { name: courierLedger.name }).click();
    await addDialog.getByRole('combobox', { name: /^Default department\b/ }).click();
    await appPage.getByRole('option', { name: headOfficeLabel }).click();
    await addDialog.getByRole('button', { name: 'Create category' }).click();
    await expect(addDialog).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Office expenses' }).click();
    await appPage.getByRole('button', { name: 'New office expense' }).click();

    // Select Electricity -> auto-fills Ledger B and Site Operations.
    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();
    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      ledgerB.name,
    );
    await expect(appPage.getByRole('combobox', { name: /^Department\b/ })).toHaveText(siteOpsLabel);

    // Manually override Site to Depot Yard.
    await appPage.getByRole('combobox', { name: /^Site\b/ }).click();
    await appPage.getByRole('option', { name: depotSiteLabel }).click();
    await expect(appPage.getByRole('combobox', { name: /^Site\b/ })).toHaveText(depotSiteLabel);

    // Switch Category to Courier & Dispatch -> ledger & department follow new category, manual Site stays.
    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: customCategoryName, exact: true }).click();
    await expect(appPage.getByRole('combobox', { name: /^Expense ledger/ })).toHaveValue(
      courierLedger.name,
    );
    await expect(appPage.getByRole('combobox', { name: /^Department\b/ })).toHaveText(
      headOfficeLabel,
    );
    await expect(appPage.getByRole('combobox', { name: /^Site\b/ })).toHaveText(depotSiteLabel);
  });
});
