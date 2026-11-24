import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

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

/** Fill a MUI X DatePicker cleanly across segmented spinbutton or textbox modes. */
async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  const ddmmyyyy = `${day}${month}${year}`;
  const group = scope.getByRole('group', { name: label });
  if ((await group.count()) > 0) {
    await group.getByRole('spinbutton').first().click();
    await page.keyboard.type(ddmmyyyy);
    return;
  }
  const input = scope.getByLabel(label);
  await input.click();
  await input.fill(`${day}/${month}/${year}`);
}

async function selectOption(
  scope: Page | Locator,
  page: Page,
  label: string,
  option: string | RegExp,
) {
  await scope.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

async function chooseFrom(scope: Page | Locator, page: Page, label: string, text: string) {
  await scope.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

test.describe('F5.01 — Project and site records', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Project and site records are verified in the web app.',
  );
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let owner: TestUser;
  let projectManager: TestUser;
  let siteSupervisor: TestUser;
  let accountant: TestUser;
  let company: Company;
  let customer: Party;
  let supplier: Party;
  let materialLedger: Ledger;
  let officeExpenseLedger: Ledger;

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

    owner = createUser('f501-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Project and site records');

    projectManager = createUser('f501-pm');
    grantCompany(projectManager.email, company.code, 'project_manager');

    siteSupervisor = createUser('f501-site-mgr');
    grantCompany(siteSupervisor.email, company.code, 'project_manager');

    accountant = createUser('f501-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const createParty = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type, paymentTermsDays: type === 'supplier' ? 30 : null },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };

    customer = await createParty('CUS-MHD', 'MahaMetro Infrastructure Ltd', 'customer');
    supplier = await createParty('SUP-STL', 'Bharat Structural Steel Co', 'supplier');

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    materialLedger = await createLedger('Structural steel purchases', 'expense');
    officeExpenseLedger = await createLedger('Site office utilities', 'expense');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('creates a project with client, location, manager, contract value, dates, sites and budget by cost category', async ({
    appPage,
  }) => {
    await signIn(appPage, owner);
    await openSection(appPage, company, 'Projects');

    await appPage.getByRole('button', { name: 'New project' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New project' });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Project code').fill('MTR-P4');
    await dialog.getByLabel('Project name').fill('Pune Metro Line 3 Package 4');
    await chooseFrom(dialog, appPage, 'Client', customer.name);
    await dialog.getByLabel('Location').fill('Baner-Hinjewadi Corridor, Pune');
    await selectOption(
      dialog,
      appPage,
      'Project manager',
      new RegExp(`^${projectManager.displayName}`),
    );
    await dialog.getByLabel('Contract value (₹)').fill('12500000');
    await fillDate(dialog, appPage, /^Start date/, '2026-04-01');
    await fillDate(dialog, appPage, /^End date/, '2027-03-31');
    await dialog
      .getByLabel('Notes')
      .fill('Elevated viaduct and two stations under EPC contract.');

    // Enter budgets across all 6 canonical Phase 5 cost categories.
    await dialog.getByLabel('Labour budget (₹)').fill('2200000');
    await dialog.getByLabel('Subcontractor budget (₹)').fill('3500000');
    await dialog.getByLabel('Material budget (₹)').fill('4100000');
    await dialog.getByLabel('Equipment budget (₹)').fill('900000');
    await dialog.getByLabel('Travel budget (₹)').fill('150000');
    await dialog.getByLabel('Other budget (₹)').fill('150000');
    await expect(dialog.getByLabel('Total project budget')).toContainText(money(11_000_000));

    // Add two initial work sites directly while creating the project.
    await dialog.getByRole('button', { name: 'Add site' }).click();
    const site1 = dialog.getByLabel('Site 1');
    await site1.getByLabel('Site code').fill('MTR-S1');
    await site1.getByLabel('Site name').fill('Baner Viaduct Span');
    await site1.getByLabel('Site location').fill('Baner Phata');
    await selectOption(
      site1,
      appPage,
      'Site manager',
      new RegExp(`^${projectManager.displayName}`),
    );

    await dialog.getByRole('button', { name: 'Add site' }).click();
    const site2 = dialog.getByLabel('Site 2');
    await site2.getByLabel('Site code').fill('MTR-S2');
    await site2.getByLabel('Site name').fill('Balewadi Station Box');
    await site2.getByLabel('Site location').fill('Balewadi High Street');
    await selectOption(
      site2,
      appPage,
      'Site manager',
      new RegExp(`^${siteSupervisor.displayName}`),
    );

    await dialog.getByRole('button', { name: 'Create project' }).click();

    // Verify full project detail page.
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Pune Metro Line 3 Package 4' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Project status')).toHaveText('Active');
    await expect(appPage.getByText('Project code MTR-P4')).toBeVisible();

    const detailsCard = appPage.getByLabel('Project details');
    await expect(detailsCard).toContainText(`${customer.code} · ${customer.name}`);
    await expect(detailsCard).toContainText('Baner-Hinjewadi Corridor, Pune');
    await expect(detailsCard).toContainText(projectManager.displayName);
    await expect(detailsCard).toContainText(money(12_500_000));
    await expect(detailsCard).toContainText(money(11_000_000));
    await expect(detailsCard).toContainText('01/04/2026');
    await expect(detailsCard).toContainText('31/03/2027');
    await expect(detailsCard).toContainText(
      'Elevated viaduct and two stations under EPC contract.',
    );

    const budgetCard = appPage.getByLabel('Project budget');
    await expect(budgetCard).toContainText(`Estimated margin vs contract: ${money(1_500_000)}`);
    const budgetTable = budgetCard.getByRole('table', { name: 'Budget by cost category' });
    await expect(budgetTable.getByRole('row', { name: /Labour/ })).toContainText(money(2_200_000));
    await expect(budgetTable.getByRole('row', { name: /Subcontractor/ })).toContainText(
      money(3_500_000),
    );
    await expect(budgetTable.getByRole('row', { name: /Material/ })).toContainText(
      money(4_100_000),
    );
    await expect(budgetTable.getByRole('row', { name: /Equipment/ })).toContainText(money(900_000));
    await expect(budgetTable.getByRole('row', { name: /Travel/ })).toContainText(money(150_000));
    await expect(budgetTable.getByRole('row', { name: /Other/ })).toContainText(money(150_000));
    await expect(budgetTable.getByRole('row', { name: /Total budget/ })).toContainText(
      money(11_000_000),
    );

    const sitesTable = appPage.getByRole('table', { name: 'Project sites table' });
    await expect(sitesTable.getByRole('row', { name: /MTR-S1/ })).toContainText(
      'Baner Viaduct Span',
    );
    await expect(sitesTable.getByRole('row', { name: /MTR-S1/ })).toContainText('Baner Phata');
    await expect(sitesTable.getByRole('row', { name: /MTR-S2/ })).toContainText(
      'Balewadi Station Box',
    );
    await expect(sitesTable.getByRole('row', { name: /MTR-S2/ })).toContainText(
      siteSupervisor.displayName,
    );

    // Assigned managers are automatically added to the project team.
    const team = appPage.getByRole('list', { name: 'Project team' });
    await expect(team).toContainText(projectManager.displayName);
    await expect(team).toContainText(siteSupervisor.displayName);

    // Add a third site from the project detail page and revise the material budget.
    await appPage.getByRole('button', { name: 'Add site' }).click();
    const siteDialog = appPage.getByRole('dialog', { name: 'Add site' });
    await siteDialog.getByLabel('Site code').fill('MTR-S3');
    await siteDialog.getByLabel('Site name').fill('Wakad Casting Yard');
    await siteDialog.getByLabel('Site location').fill('Wakad Chowk');
    await selectOption(siteDialog, appPage, 'Site status', 'On hold');
    await siteDialog.getByRole('button', { name: 'Add site' }).click();
    await expect(sitesTable.getByRole('row', { name: /MTR-S3/ })).toContainText('On hold');

    await appPage.getByRole('button', { name: 'Edit project' }).click();
    const editDialog = appPage.getByRole('dialog', { name: 'Edit project' });
    await editDialog.getByLabel('Material budget (₹)').fill('4350000');
    await expect(editDialog.getByLabel('Total project budget')).toContainText(money(11_250_000));
    await editDialog.getByRole('button', { name: 'Save changes' }).click();

    await expect(budgetTable.getByRole('row', { name: /Material/ })).toContainText(
      money(4_350_000),
    );
    await expect(budgetTable.getByRole('row', { name: /Total budget/ })).toContainText(
      money(11_250_000),
    );

    // Check the projects register table displays client, location, manager, contract value, budget and site count.
    await appPage.getByRole('button', { name: 'All projects' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    const projectRow = appPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: /MTR-P4/ });
    await expect(projectRow).toContainText(customer.name);
    await expect(projectRow).toContainText('Baner-Hinjewadi Corridor, Pune');
    await expect(projectRow).toContainText(projectManager.displayName);
    await expect(projectRow).toContainText(money(12_500_000));
    await expect(projectRow).toContainText(money(11_250_000));
    await expect(projectRow).toContainText('Active');

    // Verify the assigned project manager sees and opens the project.
    const pmContext = await appPage.context().browser()!.newContext({ ignoreHTTPSErrors: true });
    const pmPage = await pmContext.newPage();
    await pmPage.goto(DEPLOY_URL);
    await signIn(pmPage, projectManager);
    await openSection(pmPage, company, 'Projects');
    await expect(
      pmPage.getByRole('grid', { name: 'Projects' }).getByRole('row', { name: /MTR-P4/ }),
    ).toBeVisible();
    await pmPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: /MTR-P4/ })
      .click();
    await expect(
      pmPage.getByRole('heading', { level: 1, name: 'Pune Metro Line 3 Package 4' }),
    ).toBeVisible();
    await expect(
      pmPage.getByRole('table', { name: 'Project sites table' }).getByRole('row', {
        name: /MTR-S1/,
      }),
    ).toBeVisible();
    await pmContext.close();
  });

  test('blocks new costs against a closed project or its sites until reopened', async ({
    appPage,
  }) => {
    // 1. Accountant saves a draft supplier bill while the project is still active.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();

    await chooseFrom(appPage, appPage, 'Supplier', supplier.name);
    await appPage.getByLabel('Supplier invoice number').fill('BS/2026/0101');
    await fillDate(appPage, appPage, /^Invoice date/, '2026-10-10');
    await appPage.getByLabel('Description for line 1').fill('Box girder steel plates');
    await chooseFrom(appPage, appPage, 'Ledger for line 1', materialLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('5');
    await appPage.getByLabel('Rate for line 1').fill('64000');
    await selectOption(appPage, appPage, 'Project for line 1', /MTR-P4 · Pune Metro Line 3 Package 4/);
    await selectOption(appPage, appPage, 'Site for line 1', /MTR-S1 · Baner Viaduct Span/);
    await appPage.getByRole('button', { name: 'Save bill' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bill BS/2026/0101' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');
    const preCloseDraftUrl = appPage.url();

    // 2. Owner closes the project from the UI.
    const ownerContext = await appPage.context().browser()!.newContext({ ignoreHTTPSErrors: true });
    const ownerPage = await ownerContext.newPage();
    await ownerPage.goto(DEPLOY_URL);
    await signIn(ownerPage, owner);
    await openSection(ownerPage, company, 'Projects');
    await ownerPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: /MTR-P4/ })
      .click();
    await expect(
      ownerPage.getByRole('heading', { level: 1, name: 'Pune Metro Line 3 Package 4' }),
    ).toBeVisible();

    await ownerPage.getByRole('button', { name: 'Close project' }).click();
    const closeDialog = ownerPage.getByRole('dialog', { name: 'Close project?' });
    await expect(closeDialog).toBeVisible();
    await closeDialog.getByRole('button', { name: 'Confirm close project' }).click();

    await expect(ownerPage.getByLabel('Project status')).toHaveText('Closed');
    await expect(
      ownerPage.getByText('This project is closed and cannot accept new costs.'),
    ).toBeVisible();

    // 3. Accountant attempts to create a new supplier bill tagged to the closed project.
    await openSection(appPage, company, 'Supplier bills');
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await chooseFrom(appPage, appPage, 'Supplier', supplier.name);
    await appPage.getByLabel('Supplier invoice number').fill('BS/2026/0102');
    await fillDate(appPage, appPage, /^Invoice date/, '2026-10-12');
    await appPage.getByLabel('Description for line 1').fill('elastomeric bearings');
    await chooseFrom(appPage, appPage, 'Ledger for line 1', materialLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('4');
    await appPage.getByLabel('Rate for line 1').fill('18500');
    await selectOption(
      appPage,
      appPage,
      'Project for line 1',
      'MTR-P4 · Pune Metro Line 3 Package 4 (Closed)',
    );
    await appPage.getByRole('button', { name: 'Save bill' }).click();

    await expect(appPage.getByRole('alert')).toContainText(
      'Project MTR-P4 · Pune Metro Line 3 Package 4 is closed and cannot accept new costs.',
    );
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();

    // 4. Tagging ONLY a site belonging to the closed project is also blocked.
    await selectOption(appPage, appPage, 'Project for line 1', 'None');
    await selectOption(appPage, appPage, 'Site for line 1', 'MTR-S1 · Baner Viaduct Span');
    await appPage.getByRole('button', { name: 'Save bill' }).click();

    await expect(appPage.getByRole('alert')).toContainText(
      'Site MTR-S1 · Baner Viaduct Span belongs to closed project MTR-P4 · Pune Metro Line 3 Package 4 and cannot accept new costs.',
    );

    // 5. Recording a new office expense against the closed project is also blocked.
    await openSection(appPage, company, 'Office expenses');
    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();
    await chooseFrom(appPage, appPage, 'Category', 'Electricity');
    await chooseFrom(appPage, appPage, 'Expense ledger', officeExpenseLedger.name);
    await appPage.getByLabel('Description').fill('Site office generator diesel & power');
    await appPage.getByLabel('Amount (₹)').fill('8500');
    await selectOption(
      appPage,
      appPage,
      'Project',
      'MTR-P4 · Pune Metro Line 3 Package 4 (Closed)',
    );
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    await expect(appPage.getByRole('alert')).toContainText(
      'Project MTR-P4 · Pune Metro Line 3 Package 4 is closed and cannot accept new costs.',
    );

    // 6. Submitting the pre-existing draft bill is also blocked while the project is closed.
    await appPage.goto(preCloseDraftUrl);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bill BS/2026/0101' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByRole('alert')).toContainText(
      'Project MTR-P4 · Pune Metro Line 3 Package 4 is closed and cannot accept new costs.',
    );
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');

    // 7. Reopening the project allows cost submission again.
    await ownerPage.getByRole('button', { name: 'Reopen project' }).click();
    await expect(ownerPage.getByLabel('Project status')).toHaveText('Active');

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText(/^(Submitted|Approved)$/);

    await ownerContext.close();
  });
});
