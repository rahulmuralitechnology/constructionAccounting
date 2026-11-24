import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Company,
  type Ledger,
  type Party,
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

test.describe('F4.11 Billable expense flag', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let client: Party;
  let employee: Party;
  let project: Project;
  let testingLedger: Ledger;
  let meetingLedger: Ledger;
  let travelLedger: Ledger;
  let bankLedger: Ledger;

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

    const owner = createUser('billflag-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Billable costs');

    accountant = createUser('billflag-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('billflag-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    testingLedger = await createLedger('Site testing and lab charges', 'expense');
    meetingLedger = await createLedger('Office meetings and hospitality', 'expense');
    travelLedger = await createLedger('Site travel and conveyance', 'expense');
    bankLedger = await createLedger('HDFC project account', 'asset');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ-MTR-${randomDigits(3)}`, name: 'Metro Viaduct' },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const clientRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'CLI-01',
        name: 'Metro Rail Corporation',
        type: 'customer',
      },
    });
    expect(clientRes.status()).toBe(201);
    client = (await clientRes.json()) as Party;

    const empRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-01',
        name: 'Rohan Sharma',
        type: 'employee',
      },
    });
    expect(empRes.status()).toBe(201);
    employee = (await empRes.json()) as Party;

    for (const docType of ['expense', 'claim'] as const) {
      const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/${docType}`, {
        data: {
          steps: [
            {
              name: `Approver ${docType} sign-off`,
              approverRole: 'approver',
              minAmountPaise: null,
              maxAmountPaise: null,
              projectId: null,
            },
          ],
        },
      });
      expect(wfRes.ok()).toBe(true);
    }
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('enforces client and project link when marking office expenses or TA/DA claims billable', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Office expenses');

    // 1. Validation: Billable status requires BOTH Project and Client link on an office expense.
    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Supplies', exact: true }).click();

    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: testingLedger.name }).click();

    await appPage.getByLabel(/^Description/).fill('Site soil and cube testing');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('8500');

    await appPage.getByLabel(/^Billable status/).click();
    await appPage.getByRole('option', { name: 'Billable', exact: true }).click();

    // Attempt to save without Project or Client -> blocked with clear field errors.
    await appPage.getByRole('button', { name: 'Save expense' }).click();
    await expect(appPage.getByText('Select a project for a billable expense.')).toBeVisible();
    await expect(appPage.getByText('Select a client for a billable expense.')).toBeVisible();

    // Link Project only -> Client is still required.
    await appPage.getByLabel(/^Project/).click();
    await appPage
      .getByRole('option', { name: `${project.code} · ${project.name}` })
      .click();
    await appPage.getByRole('button', { name: 'Save expense' }).click();
    await expect(appPage.getByText('Select a project for a billable expense.')).toHaveCount(0);
    await expect(appPage.getByText('Select a client for a billable expense.')).toBeVisible();

    // Link Client -> saving succeeds.
    await appPage.getByRole('combobox', { name: /^Client/ }).click();
    await appPage
      .getByRole('option', { name: `${client.code} · ${client.name}` })
      .click();
    await appPage.getByRole('button', { name: 'Save expense' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-/ }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Billable status')).toHaveText('Billable');
    await expect(appPage.getByLabel('Project')).toHaveText(`${project.code} · ${project.name}`);
    await expect(appPage.getByLabel('Client')).toHaveText(`${client.code} · ${client.name}`);

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');

    // 2. Ex 11: Record a ₹3,000 non-billable meeting expense (even tagged to the same Project).
    await sideNav(appPage).getByRole('link', { name: 'Office expenses' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Office expenses' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'New office expense' }).click();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Supplies', exact: true }).click();

    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: meetingLedger.name }).click();

    await appPage.getByLabel(/^Description/).fill('Internal team review meeting');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('3000');

    // Tag to the same project, keeping Billable status as Non-billable (default).
    await appPage.getByLabel(/^Project/).click();
    await appPage
      .getByRole('option', { name: `${project.code} · ${project.name}` })
      .click();
    await expect(appPage.getByLabel(/^Billable status/)).toHaveText('Non-billable');

    await appPage.getByRole('button', { name: 'Save expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-/ }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Billable status')).toHaveText('Non-billable');
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Expense status')).toHaveText('Submitted');

    // 3. Record two Pending review office expenses (₹1,800 and ₹950).
    for (const [desc, rupees] of [
      ['Site blueprint printouts', '1800'],
      ['Office pantry refreshments', '950'],
    ] as const) {
      await sideNav(appPage).getByRole('link', { name: 'Office expenses' }).click();
      await appPage.getByRole('button', { name: 'New office expense' }).click();

      await appPage.getByRole('combobox', { name: /^Category/ }).click();
      await appPage.getByRole('option', { name: 'Stationery', exact: true }).click();

      await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
      await appPage.getByRole('option', { name: testingLedger.name }).click();

      await appPage.getByLabel(/^Description/).fill(desc);
      await appPage.getByLabel(/^Amount \(₹\)/).fill(rupees);

      await appPage.getByLabel(/^Billable status/).click();
      await appPage.getByRole('option', { name: 'Pending review', exact: true }).click();

      await appPage.getByRole('button', { name: 'Save expense' }).click();
      await expect(appPage.getByLabel('Billable status')).toHaveText('Pending review');
    }

    // 4. Record a ₹4,200 billable TA/DA claim linked to Client + Project.
    await sideNav(appPage).getByRole('link', { name: 'TA/DA claims' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'TA/DA claims' })).toBeVisible();
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage
      .getByRole('option', { name: `${employee.code} · ${employee.name}` })
      .click();
    await appPage.getByLabel(/^Origin/).fill('Head Office');
    await appPage.getByLabel(/^Destination/).fill('Metro Viaduct Site');
    await appPage.getByLabel(/^Purpose/).fill('Client joint site inspection');

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await line1.getByLabel(/^Description/).fill('Site taxi and toll');
    await line1.getByLabel(/^Amount \(₹\)/).fill('4200');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    await appPage.getByLabel(/^Billable status/).click();
    await appPage.getByRole('option', { name: 'Billable', exact: true }).click();

    // Verify claim also requires Project + Client when Billable.
    await appPage.getByRole('button', { name: 'Save claim' }).click();
    await expect(appPage.getByText('Select a project for a billable expense.')).toBeVisible();
    await expect(appPage.getByText('Select a client for a billable expense.')).toBeVisible();

    await appPage.getByLabel(/^Project/).click();
    await appPage
      .getByRole('option', { name: `${project.code} · ${project.name}` })
      .click();
    await appPage.getByRole('combobox', { name: /^Client/ }).click();
    await appPage
      .getByRole('option', { name: `${client.code} · ${client.name}` })
      .click();

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-/ }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Billable status')).toHaveText('Billable');
    await expect(appPage.getByLabel('Client')).toHaveText(`${client.code} · ${client.name}`);
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Submitted');
  });

  test('excludes Ex 11 ₹3,000 non-billable meeting expense from billable cost list and classifies pending-review items', async ({
    appPage,
  }) => {
    // 1. Approve submitted items as approver.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');

    for (let i = 0; i < 3; i += 1) {
      await appPage.getByRole('grid', { name: 'Approval inbox' }).getByRole('row').nth(1).click();
      await appPage.getByRole('button', { name: 'Approve', exact: true }).click();
      const approveDialog = appPage.getByRole('dialog', { name: /^Approve / });
      await approveDialog.getByRole('button', { name: 'Approve', exact: true }).click();
      await expect(appPage.getByLabel('Approval status')).toHaveText('Approved');
      await sideNav(appPage).getByRole('link', { name: 'Approvals' }).click();
      await expect(appPage.getByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible();
    }
    await expect(appPage.getByText('Nothing is waiting for your approval.')).toBeVisible();

    // 2. Post both approved office expenses (₹8,500 billable & ₹3,000 non-billable) as accountant.
    await signOut(appPage);
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Office expenses');

    for (const desc of ['Site soil and cube testing', 'Internal team review meeting']) {
      await appPage
        .getByRole('grid', { name: 'Office expenses' })
        .getByRole('row', { name: new RegExp(desc) })
        .click();
      await appPage.getByRole('button', { name: 'Post expense' }).click();
      const postDialog = appPage.getByRole('dialog', { name: /^Post office expense/ });
      await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
      await appPage.getByRole('option', { name: new RegExp(bankLedger.name) }).click();
      await postDialog.getByRole('button', { name: 'Post', exact: true }).click();
      await expect(appPage.getByLabel('Expense status')).toHaveText('Posted');
      await sideNav(appPage).getByRole('link', { name: 'Office expenses' }).click();
    }

    // 3. Open Billable costs -> verify Ex 11 exclusion and pending review workflow.
    await sideNav(appPage).getByRole('link', { name: 'Billable costs' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Billable costs' })).toBeVisible();

    // Billable total = ₹8,500 + ₹4,200 = ₹12,700; Pending review = ₹1,800 + ₹950 = ₹2,750.
    await expect(appPage.getByLabel('Total billable costs', { exact: true })).toHaveText(
      formatPaise(12_700_00),
    );
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(
      formatPaise(12_700_00),
    );
    await expect(appPage.getByLabel('Pending review', { exact: true })).toHaveText(
      formatPaise(2_750_00),
    );

    const billableGrid = appPage.getByRole('grid', { name: 'Billable cost list' });
    await expect(
      billableGrid.getByRole('row', { name: /Site soil and cube testing/ }),
    ).toContainText(formatPaise(8_500_00));
    await expect(
      billableGrid.getByRole('row', { name: /Client joint site inspection/ }),
    ).toContainText(formatPaise(4_200_00));

    // Ex 11: ₹3,000 non-billable meeting expense is strictly excluded from the billable cost list!
    await expect(
      billableGrid.getByRole('row', { name: /Internal team review meeting/ }),
    ).toHaveCount(0);
    await expect(billableGrid).not.toContainText('Internal team review meeting');
    await expect(billableGrid).not.toContainText(formatPaise(3_000_00));

    // Pending review items are also excluded from the billable cost list until classified.
    await expect(billableGrid.getByRole('row', { name: /Site blueprint printouts/ })).toHaveCount(
      0,
    );
    await expect(
      billableGrid.getByRole('row', { name: /Office pantry refreshments/ }),
    ).toHaveCount(0);

    // 4. Switch to Pending review tab and classify items.
    await appPage.getByRole('tab', { name: /^Pending review/ }).click();
    const pendingGrid = appPage.getByRole('grid', { name: 'Pending review costs' });

    // Non-billable ₹3,000 meeting expense is excluded from Pending review too.
    await expect(pendingGrid).not.toContainText('Internal team review meeting');
    await expect(
      pendingGrid.getByRole('row', { name: /Site blueprint printouts/ }),
    ).toContainText(formatPaise(1_800_00));
    await expect(
      pendingGrid.getByRole('row', { name: /Office pantry refreshments/ }),
    ).toContainText(formatPaise(950_00));

    // Classify ₹1,800 Site blueprint printouts -> Billable (verify validation first, then link Client + Project).
    await pendingGrid
      .getByRole('row', { name: /Site blueprint printouts/ })
      .getByRole('button', { name: /^Classify/ })
      .click();
    const classifyDialog = appPage.getByRole('dialog', { name: /^Classify EXP-/ });
    await expect(classifyDialog).toBeVisible();

    await classifyDialog.getByRole('button', { name: 'Save classification' }).click();
    await expect(classifyDialog.getByText('Select a project for a billable expense.')).toBeVisible();
    await expect(classifyDialog.getByText('Select a client for a billable expense.')).toBeVisible();

    await classifyDialog.getByRole('combobox', { name: /^Project/ }).click();
    await appPage
      .getByRole('option', { name: `${project.code} · ${project.name}` })
      .click();
    await classifyDialog.getByRole('combobox', { name: /^Client/ }).click();
    await appPage
      .getByRole('option', { name: `${client.code} · ${client.name}` })
      .click();
    await classifyDialog.getByRole('button', { name: 'Save classification' }).click();
    await expect(classifyDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Total billable costs', { exact: true })).toHaveText(
      formatPaise(14_500_00),
    );
    await expect(appPage.getByLabel('Pending review', { exact: true })).toHaveText(
      formatPaise(950_00),
    );
    await expect(pendingGrid.getByRole('row', { name: /Site blueprint printouts/ })).toHaveCount(
      0,
    );

    // Classify ₹950 Office pantry refreshments -> Non-billable (excluded from both tabs).
    await pendingGrid
      .getByRole('row', { name: /Office pantry refreshments/ })
      .getByRole('button', { name: /^Classify/ })
      .click();
    const classifyNonBillableDialog = appPage.getByRole('dialog', { name: /^Classify EXP-/ });
    await classifyNonBillableDialog.getByLabel(/^Billable status/).click();
    await appPage.getByRole('option', { name: 'Non-billable', exact: true }).click();
    await classifyNonBillableDialog.getByRole('button', { name: 'Save classification' }).click();
    await expect(classifyNonBillableDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Pending review', { exact: true })).toHaveText(
      formatPaise(0),
    );
    await expect(
      appPage.getByText('No expenses or claims pending billability review.'),
    ).toBeVisible();

    // Switch back to Billable cost list -> verify ₹1,800 item is present and ₹3,000 & ₹950 non-billable items are excluded.
    await appPage.getByRole('tab', { name: /^Billable cost list/ }).click();
    await expect(appPage.getByLabel('Total billable costs', { exact: true })).toHaveText(
      formatPaise(14_500_00),
    );
    const updatedBillableGrid = appPage.getByRole('grid', { name: 'Billable cost list' });
    await expect(
      updatedBillableGrid.getByRole('row', { name: /Site blueprint printouts/ }),
    ).toContainText(formatPaise(1_800_00));
    await expect(updatedBillableGrid).not.toContainText('Internal team review meeting');
    await expect(updatedBillableGrid).not.toContainText('Office pantry refreshments');

    // Drill down from Billable cost list into the underlying expense record.
    await updatedBillableGrid
      .getByRole('row', { name: /Site soil and cube testing/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-/ }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Billable status')).toHaveText('Billable');
    await expect(appPage.getByLabel('Client')).toHaveText(`${client.code} · ${client.name}`);
  });
});
