import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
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

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function chooseSelectOption(page: Page, label: RegExp, option: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click();
  await page
    .getByRole(
      'option',
      typeof option === 'string' ? { name: option, exact: true } : { name: option },
    )
    .click();
}

test.describe('F4.04 TA/DA claims — fixed daily or kilometre rates', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let project: Project;
  let site: DimensionValue;
  let travelLedger: Ledger;
  let bankLedger: Ledger;

  test.beforeEach(async ({ playwright }) => {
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

    const owner = createUser('tada-rate-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'TADA fixed rate');

    accountant = createUser('tada-rate-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('tada-rate-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };

    travelLedger = await createLedger('Travel and conveyance', 'expense');
    bankLedger = await createLedger('HDFC reimbursement account', 'asset');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `PRJ-NH48-${randomDigits(3)}`, name: 'NH-48 Culvert Widening' },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `SITE-SAT-${randomDigits(3)}`, name: 'Satara Chainage 42' },
    });
    expect(siteRes.status()).toBe(201);
    site = (await siteRes.json()) as DimensionValue;

    const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/claim`, {
      data: {
        steps: [
          {
            name: 'Admin claim approval',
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

  test.afterEach(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('Ex 4 (rate): configures grade per-km and DA rates, blocks unpermitted methods, and calculates 120 km × rate + daily allowance', async ({
    appPage,
  }) => {
    const travelDay = `${todayInIndia().slice(0, 7)}-10`;

    await signIn(appPage, accountant);

    // 1. Configure grades via UI:
    //    - A1 · Office Staff: Actual bills only
    //    - S1 · Site Engineer: Fixed rate only (₹12.00/km, ₹800.00/day)
    //    - M1 · Project Manager: Both methods (₹18.00/km, ₹1,200.00/day)
    await openSection(appPage, company, 'TA/DA grades');

    await appPage.getByRole('button', { name: 'Add grade' }).click();
    const addDialogA1 = appPage.getByRole('dialog', { name: 'Add TA/DA grade' });
    await addDialogA1.getByLabel(/^Grade code/).fill('A1');
    await addDialogA1.getByLabel(/^Grade name/).fill('Office Staff');
    await addDialogA1.getByLabel(/^Per-km rate \(₹\)/).fill('0');
    await addDialogA1.getByLabel(/^Daily allowance \(₹\)/).fill('0');
    await addDialogA1.getByRole('checkbox', { name: 'Allow fixed daily / km rate' }).uncheck();
    await expect(addDialogA1.getByRole('checkbox', { name: 'Allow actual bills' })).toBeChecked();
    await addDialogA1.getByRole('button', { name: 'Create grade' }).click();
    await expect(addDialogA1).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Add grade' }).click();
    const addDialogS1 = appPage.getByRole('dialog', { name: 'Add TA/DA grade' });
    await addDialogS1.getByLabel(/^Grade code/).fill('S1');
    await addDialogS1.getByLabel(/^Grade name/).fill('Site Engineer');
    await addDialogS1.getByLabel(/^Per-km rate \(₹\)/).fill('12');
    await addDialogS1.getByLabel(/^Daily allowance \(₹\)/).fill('800');
    await addDialogS1.getByRole('checkbox', { name: 'Allow actual bills' }).uncheck();
    await expect(
      addDialogS1.getByRole('checkbox', { name: 'Allow fixed daily / km rate' }),
    ).toBeChecked();
    await addDialogS1.getByRole('button', { name: 'Create grade' }).click();
    await expect(addDialogS1).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Add grade' }).click();
    const addDialogM1 = appPage.getByRole('dialog', { name: 'Add TA/DA grade' });
    await addDialogM1.getByLabel(/^Grade code/).fill('M1');
    await addDialogM1.getByLabel(/^Grade name/).fill('Project Manager');
    await addDialogM1.getByLabel(/^Per-km rate \(₹\)/).fill('18');
    await addDialogM1.getByLabel(/^Daily allowance \(₹\)/).fill('1200');
    await addDialogM1.getByRole('button', { name: 'Create grade' }).click();
    await expect(addDialogM1).toHaveCount(0);

    const gradesGrid = appPage.getByRole('grid', { name: 'TA/DA grades' });
    await expect(gradesGrid.getByRole('row', { name: /A1/ })).toContainText('Actual bills only');
    const s1Row = gradesGrid.getByRole('row', { name: /S1/ });
    await expect(s1Row).toContainText('Site Engineer');
    await expect(s1Row).toContainText(`${formatPaise(1_200)}/km`);
    await expect(s1Row).toContainText(`${formatPaise(80_000)}/day`);
    await expect(s1Row).toContainText('Fixed rate only');
    await expect(gradesGrid.getByRole('row', { name: /M1/ })).toContainText(
      'Actual bills & Fixed rate',
    );

    // 2. Assign employees to those grades via Parties UI.
    const createEmployeeWithGrade = async (code: string, name: string, gradeOption: RegExp) => {
      await openSection(appPage, company, 'Parties');
      await appPage.getByRole('button', { name: 'New party' }).click();
      await expect(appPage.getByRole('heading', { level: 1, name: 'New party' })).toBeVisible();
      await appPage.getByLabel(/^Party code/).fill(code);
      await appPage.getByLabel(/^Party name/).fill(name);
      await chooseSelectOption(appPage, /^Party type/, 'Employee');
      await chooseSelectOption(appPage, /^TA\/DA grade/, gradeOption);
      await appPage.getByRole('button', { name: 'Create party' }).click();
      await expect(appPage.getByRole('heading', { level: 1, name })).toBeVisible();
    };

    await createEmployeeWithGrade('EMP-A1', 'Meera Nair', /^A1 · Office Staff/);
    await createEmployeeWithGrade('EMP-S1', 'Vikram Rao', /^S1 · Site Engineer/);
    await createEmployeeWithGrade('EMP-M1', 'Priya Kulkarni', /^M1 · Project Manager/);

    // 3. Open New TA/DA claim and verify method availability by grade.
    await openSection(appPage, company, 'TA/DA claims');
    await appPage.getByRole('button', { name: 'New TA/DA claim' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New TA/DA claim' })).toBeVisible();

    const actualRadio = appPage.getByRole('radio', { name: 'Actual bills' });
    const rateRadio = appPage.getByRole('radio', { name: 'Fixed daily / km rate' });

    // Grade A1 (Actual bills only): Fixed daily / km rate is unavailable.
    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: 'EMP-A1 · Meera Nair' }).click();
    await expect(actualRadio).toBeEnabled();
    await expect(actualRadio).toBeChecked();
    await expect(rateRadio).toBeDisabled();
    await expect(appPage.getByLabel('Method availability notice')).toContainText(
      'Fixed daily / km rate is not permitted for grade A1 · Office Staff',
    );

    // Grade M1 (Both methods): both Actual bills and Fixed daily / km rate are available.
    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: 'EMP-M1 · Priya Kulkarni' }).click();
    await expect(actualRadio).toBeEnabled();
    await expect(rateRadio).toBeEnabled();
    await expect(appPage.getByLabel('Method availability notice')).toHaveCount(0);

    // Grade S1 (Fixed rate only): Actual bills is unavailable and Fixed daily / km rate auto-selects.
    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: 'EMP-S1 · Vikram Rao' }).click();
    await expect(actualRadio).toBeDisabled();
    await expect(rateRadio).toBeEnabled();
    await expect(rateRadio).toBeChecked();
    await expect(appPage.getByLabel('Method availability notice')).toContainText(
      'Actual bills method is not permitted for grade S1 · Site Engineer',
    );

    // 4. Ex 4 (rate): 120 km × ₹12.00/km (₹1,440.00) + 1 day × ₹800.00/day (₹800.00) = ₹2,240.00.
    await fillDate(appPage, appPage, /^From date/, travelDay);
    await fillDate(appPage, appPage, /^To date/, travelDay);
    await appPage.getByLabel(/^Origin/).fill('Pune');
    await appPage.getByLabel(/^Destination/).fill('Satara');
    await appPage.getByLabel(/^Purpose/).fill('Highway culvert inspection');

    await chooseSelectOption(appPage, /^Project/, `${project.code} · ${project.name}`);
    await chooseSelectOption(appPage, /^Site/, `${site.code} · ${site.name}`);

    const allowanceSection = appPage.getByRole('region', { name: 'Fixed-rate allowance' });
    await expect(allowanceSection).toContainText('S1 · Site Engineer');
    await expect(allowanceSection).toContainText(`Per-km rate: ${formatPaise(1_200)}/km`);
    await expect(allowanceSection).toContainText(`Daily allowance: ${formatPaise(80_000)}/day`);
    await expect(allowanceSection.getByLabel(/^Daily allowance days/)).toHaveValue('1');

    await allowanceSection.getByLabel(/^Distance travelled \(km\)/).fill('120');
    await allowanceSection.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    await expect(allowanceSection.getByLabel('Kilometre allowance', { exact: true })).toHaveText(
      formatPaise(144_000),
    );
    await expect(allowanceSection.getByLabel('Daily allowance', { exact: true })).toHaveText(
      formatPaise(80_000),
    );
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(224_000));
    await expect(appPage.getByText('Not required (fixed rate)', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Missing receipt warning')).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Save claim' }).click();

    // 5. Verify saved ClaimPage breakdown, snapshotted rates, and absence of missing-receipt flag.
    const heading = appPage.getByRole('heading', { level: 1, name: /^TA\/DA claim CLM-\d+$/ });
    await expect(heading).toBeVisible();
    const claimNumber = (await heading.textContent())!.replace('TA/DA claim ', '').trim();

    await expect(appPage.getByLabel('Claim status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Not required (fixed rate)');
    await expect(appPage.getByLabel('Missing receipt warning')).toHaveCount(0);
    await expect(appPage.getByLabel('Employee', { exact: true })).toHaveText('EMP-S1 · Vikram Rao');
    await expect(appPage.getByLabel('TA/DA grade', { exact: true })).toHaveText(
      'S1 · Site Engineer',
    );
    await expect(appPage.getByLabel('Method', { exact: true })).toHaveText('Fixed daily / km rate');
    await expect(appPage.getByLabel('Distance', { exact: true })).toHaveText(
      `120 km @ ${formatPaise(1_200)}/km (${formatPaise(144_000)})`,
    );
    await expect(appPage.getByLabel('Daily allowance', { exact: true })).toHaveText(
      `1 day @ ${formatPaise(80_000)}/day (${formatPaise(80_000)})`,
    );

    const linesTable = appPage.getByRole('table', { name: 'Claim expense lines' });
    const kmRow = linesTable.getByRole('row', { name: /Kilometre allowance/ });
    await expect(kmRow).toContainText(`120 km × ${formatPaise(1_200)}/km`);
    await expect(kmRow).toContainText(travelLedger.name);
    await expect(kmRow).toContainText(formatPaise(144_000));

    const daRow = linesTable.getByRole('row', { name: /Daily allowance/ });
    await expect(daRow).toContainText(`1 day × ${formatPaise(80_000)}/day`);
    await expect(daRow).toContainText(travelLedger.name);
    await expect(daRow).toContainText(formatPaise(80_000));

    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(224_000));

    // Also verify server-side enforcement rejects disallowed methods per grade.
    const partiesRes = await accountantApi.get(`/api/c/${company.id}/parties`);
    expect(partiesRes.ok()).toBe(true);
    const allParties = (await partiesRes.json()) as Party[];
    const empA1 = allParties.find((p) => p.code === 'EMP-A1')!;
    const empS1 = allParties.find((p) => p.code === 'EMP-S1')!;

    const badRateRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: empA1.id,
        method: 'rate',
        fromDate: travelDay,
        toDate: travelDay,
        purpose: 'Disallowed fixed rate attempt',
        origin: 'Pune',
        destination: 'Mumbai',
        lines: [],
        distanceKmMilli: 50_000,
        daysMilli: 1_000,
      },
    });
    expect(badRateRes.status()).toBe(400);

    const badActualRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: empS1.id,
        method: 'actual',
        fromDate: travelDay,
        toDate: travelDay,
        purpose: 'Disallowed actual bill attempt',
        origin: 'Pune',
        destination: 'Mumbai',
        lines: [
          {
            expenseDate: travelDay,
            lineType: 'taxi',
            description: 'Cab fare',
            amountPaise: 50_000,
          },
        ],
      },
    });
    expect(badActualRes.status()).toBe(400);

    // 6. Verify TA/DA claims register displays method, receipt summary, and ₹2,240.00 total.
    await appPage.getByRole('button', { name: 'All TA/DA claims' }).click();
    const listRow = appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: new RegExp(claimNumber) });
    await expect(listRow).toContainText('EMP-S1 · Vikram Rao');
    await expect(listRow).toContainText('Fixed daily / km rate');
    await expect(listRow).toContainText('Not required (fixed rate)');
    await expect(listRow).toContainText(formatPaise(224_000));
    await listRow.click();
    await expect(heading).toBeVisible();

    // 7. Submit, approve, and post the fixed-rate claim end-to-end.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Submitted');
    await signOut(appPage);

    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(claimNumber) });
    await expect(inboxRow).toContainText('Employee claims');
    await expect(inboxRow).toContainText(formatPaise(224_000));
    await inboxRow.click();

    await expect(heading).toBeVisible();
    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await approveDialog.getByLabel('Comment').fill('Distance and grade allowance verified.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await signOut(appPage);

    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: new RegExp(claimNumber) })
      .click();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post claim' }).click();

    const postDialog = appPage.getByRole('dialog', {
      name: `Post TA/DA claim ${claimNumber}`,
    });
    await postDialog.getByRole('combobox', { name: /^Paid from or payable ledger/ }).click();
    await appPage.getByRole('option', { name: `${bankLedger.name} (Asset)` }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Claim status')).toHaveText('Posted');

    // Updating grade S1 rates afterward leaves historical claims intact at ₹12.00/km (₹2,240.00).
    await openSection(appPage, company, 'TA/DA grades');
    await appPage
      .getByRole('grid', { name: 'TA/DA grades' })
      .getByRole('row', { name: /S1/ })
      .getByRole('button', { name: 'Edit' })
      .click();
    const editS1Dialog = appPage.getByRole('dialog', { name: /Edit grade — S1 · Site Engineer/ });
    await editS1Dialog.getByLabel(/^Per-km rate \(₹\)/).fill('15');
    await editS1Dialog.getByRole('button', { name: 'Save grade' }).click();
    await expect(editS1Dialog).toHaveCount(0);

    await openSection(appPage, company, 'TA/DA claims');
    await appPage
      .getByRole('grid', { name: 'TA/DA claims' })
      .getByRole('row', { name: new RegExp(claimNumber) })
      .click();
    await expect(appPage.getByLabel('Distance', { exact: true })).toHaveText(
      `120 km @ ${formatPaise(1_200)}/km (${formatPaise(144_000)})`,
    );
    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(224_000));

    // Verify ledger postings: ₹2,240.00 Dr to Travel, ₹2,240.00 Cr to Bank.
    await openLedger(appPage, company, travelLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(224_000)} Dr`);

    await openLedger(appPage, company, bankLedger);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${formatPaise(224_000)} Cr`);
  });
});
