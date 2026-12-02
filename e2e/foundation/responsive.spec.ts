import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Company,
  type ExpenseCategory,
  type Ledger,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import {
  openCompanyCard,
  openHome,
  openWorkspaceTab,
  waitForSignedIn,
} from '../support/ui';

const MOBILE_VIEWPORT = { width: 390, height: 844 } as const;
const TABLET_VIEWPORT = { width: 820, height: 1180 } as const;

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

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

async function userIdOf(api: APIRequestContext): Promise<string> {
  const res = await api.get('/api/auth/session');
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { user: { id: string } }).user.id;
}

async function expectNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${page.url()}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

async function expectLocatorInsideViewport(locator: Locator, viewportWidth: number, label: string) {
  await expect(locator, `${label} should be visible`).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} should have a bounding box`).not.toBeNull();
  expect(box!.width, `${label} width`).toBeGreaterThan(0);
  expect(box!.height, `${label} height`).toBeGreaterThan(0);
  expect(box!.x, `${label} left edge`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label} right edge within ${viewportWidth}px`).toBeLessThanOrEqual(
    viewportWidth,
  );
}

async function expectAppBarFitsViewport(
  page: Page,
  viewportWidth: number,
  options: { insideCompany?: boolean; hasSwitcher?: boolean } = {},
) {
  await expectNoHorizontalOverflow(page);
  const banner = page.getByRole('banner');
  await expectLocatorInsideViewport(
    banner.getByRole('button', { name: 'Open navigation' }),
    viewportWidth,
    'Open navigation button',
  );
  await expectLocatorInsideViewport(
    banner.getByRole('button', { name: 'Global search' }),
    viewportWidth,
    'Global search button',
  );
  await expectLocatorInsideViewport(
    banner.getByRole('button', { name: 'Notifications' }),
    viewportWidth,
    'Notifications button',
  );
  if (options.insideCompany) {
    const companyControl = options.hasSwitcher
      ? banner.getByRole('combobox', { name: 'Current company' })
      : banner.getByLabel('Current company');
    await expectLocatorInsideViewport(companyControl, viewportWidth, 'Current company control');
  }
}

async function signIn(page: Page, user: TestUser, viewportWidth: number) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await waitForSignedIn(page);
  const insideCompany = page.url().includes('/c/');
  await expectAppBarFitsViewport(page, viewportWidth, { insideCompany });
}

async function openCompany(
  page: Page,
  company: Company,
  viewportWidth: number,
  hasSwitcher = false,
) {
  await openCompanyCard(page, company);
  await expect(
    page.getByRole('heading', { level: 1, name: /Overview|Accounts/ }),
  ).toBeVisible();
  await expectAppBarFitsViewport(page, viewportWidth, { insideCompany: true, hasSwitcher });
}

async function navigateViaDrawer(
  page: Page,
  options: {
    sectionTitle: string;
    linkName: string;
    heading: string | RegExp;
    viewportWidth: number;
    insideCompany?: boolean;
    hasSwitcher?: boolean;
  },
) {
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const nav = sideNav(page);
  await expect(nav).toBeVisible();
  await expectNoHorizontalOverflow(page);
  const toggle = nav.getByRole('button', { name: options.sectionTitle, exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
  }
  await nav
    .getByRole('list', { name: options.sectionTitle })
    .getByRole('link', { name: options.linkName, exact: true })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: options.heading })).toBeVisible();
  await expect(nav).toBeHidden();
  await expectAppBarFitsViewport(page, options.viewportWidth, {
    insideCompany: options.insideCompany,
    hasSwitcher: options.hasSwitcher,
  });
}

async function signOutViaDrawer(page: Page, viewportWidth: number) {
  await openHome(page);
  await expectAppBarFitsViewport(page, viewportWidth);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expectNoHorizontalOverflow(page);
}

async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

test.describe('F7.11 Responsive interface', () => {
  test.skip(({ target }) => target !== 'web', 'Responsive viewports are verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  const today = todayInIndia();

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let pmApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let pm: TestUser;

  let companyA: Company;
  let companyB: Company;

  let travelLedger: Ledger;
  let suppliesLedger: Ledger;
  let pettyCashLedger: Ledger;
  let bankLedger: Ledger;
  let employee: Party;
  let contractor: Party;
  let project: ProjectDetail;
  let suppliesCategory: ExpenseCategory;
  let fundName: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('resp-owner', { owner: true });
    accountant = createUser('resp-acct');
    approver = createUser('resp-appr');
    pm = createUser('resp-pm');

    ownerApi = await loginApi(playwright, owner);
    companyA = await createCompanyViaApi(ownerApi, 'Responsive Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Responsive Beta');

    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(accountant.email, companyB.code, 'accountant');
    grantCompany(approver.email, companyA.code, 'approver');
    grantCompany(pm.email, companyA.code, 'project_manager');

    accountantApi = await loginApi(playwright, accountant);
    pmApi = await loginApi(playwright, pm);
    const pmId = await userIdOf(pmApi);

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyA.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    travelLedger = await createLedger('Travel and Conveyance', 'expense');
    suppliesLedger = await createLedger('Site Supplies', 'expense');
    pettyCashLedger = await createLedger('Petty Cash Imprest Box', 'asset');
    bankLedger = await createLedger('HDFC Current Account', 'asset');

    const empRes = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'EMP-01', name: 'Rajesh Kumar', type: 'employee' },
    });
    expect(empRes.status(), await empRes.text()).toBe(201);
    employee = (await empRes.json()) as Party;

    const conRes = await ownerApi.post(`/api/c/${companyA.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'LC-01',
        name: 'Shivneri Labour Contractors',
        type: 'labour_contractor',
        paymentTermsDays: 30,
      },
    });
    expect(conRes.status(), await conRes.text()).toBe(201);
    contractor = (await conRes.json()) as Party;

    const projRes = await ownerApi.post(`/api/c/${companyA.id}/projects`, {
      data: {
        code: `RSP-${randomDigits(3)}`,
        name: `Pune Metro Depot ${randomDigits(3)}`,
        location: 'Hinjewadi, Pune',
        managerUserId: pmId,
        status: 'active',
        sites: [
          {
            code: `NY${randomDigits(3)}`,
            name: 'North Yard',
            location: 'Block A',
            status: 'active',
          },
        ],
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    project = (await projRes.json()) as ProjectDetail;

    const catRes = await accountantApi.post(`/api/c/${companyA.id}/expense-categories`, {
      data: {
        name: 'Site Petty Supplies',
        defaultLedgerId: suppliesLedger.id,
        defaultProjectId: project.id,
      },
    });
    expect(catRes.status(), await catRes.text()).toBe(201);
    suppliesCategory = (await catRes.json()) as ExpenseCategory;

    fundName = `Site A Petty Cash ${randomDigits(3)}`;
    const fundRes = await accountantApi.post(`/api/c/${companyA.id}/petty-cash`, {
      data: {
        name: fundName,
        custodianId: employee.id,
        ledgerId: pettyCashLedger.id,
        authorizedFloatPaise: 1_000_000,
        projectId: project.id,
      },
    });
    expect(fundRes.status(), await fundRes.text()).toBe(201);
    const createdFund = (await fundRes.json()) as { id: string };

    const floatRes = await accountantApi.post(
      `/api/c/${companyA.id}/petty-cash/${createdFund.id}/replenishments`,
      {
        data: {
          entryType: 'float',
          entryDate: today,
          amountPaise: 1_000_000,
          mode: 'bank_transfer',
          reference: 'UTR-RESP-FLOAT',
          sourceLedgerId: bankLedger.id,
          narration: 'Initial petty cash float',
        },
      },
    );
    expect(floatRes.status(), await floatRes.text()).toBe(201);

    const wfRes = await ownerApi.put(`/api/c/${companyA.id}/approval-workflows/claim`, {
      data: {
        steps: [
          {
            name: 'Approver sign-off',
            approverRole: 'approver',
            minAmountPaise: null,
            maxAmountPaise: null,
            projectId: null,
          },
        ],
      },
    });
    expect(wfRes.ok(), await wfRes.text()).toBe(true);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await pmApi.dispose();
  });

  test('completes claim submission, approval, petty cash, attendance and dashboard at mobile (390×844)', async ({
    appPage,
  }) => {
    const vw = MOBILE_VIEWPORT.width;
    await appPage.setViewportSize(MOBILE_VIEWPORT);

    // 1. Claimant/Accountant signs in, submits TA/DA claim, and records petty cash voucher.
    await signIn(appPage, accountant, vw);
    await openCompany(appPage, companyA, vw, true);

    await navigateViaDrawer(appPage, {
      sectionTitle: 'Daily Operations',
      linkName: 'Expenses',
      heading: 'Office Expenses',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: true,
    });
    await openWorkspaceTab(appPage, 'Travel & Site Claims');
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Travel & Site Claims' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'New travel claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New Travel & Site Claim' }),
    ).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: true });

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();
    await fillDate(appPage, appPage, /^From date/, today);
    await fillDate(appPage, appPage, /^To date/, today);
    await appPage.getByLabel(/^Origin/).fill('Mumbai');
    await appPage.getByLabel(/^Destination/).fill('Pune');
    await appPage.getByLabel(/^Purpose/).fill('Mobile site inspection');

    await appPage.getByRole('combobox', { name: /^Project/ }).click();
    await appPage.getByRole('option', { name: `${project.code} · ${project.name}` }).click();

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, today);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Taxi', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Station to site cab');
    await line1.getByLabel(/^Amount \(₹\)/).fill('750');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    await appPage.getByRole('button', { name: 'Add expense line' }).click();
    const line2 = appPage.getByRole('region', { name: 'Expense line 2' });
    await fillDate(line2, appPage, /^Expense date/, today);
    await line2.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Meals', exact: true }).click();
    await line2.getByLabel(/^Description/).fill('Site lunch');
    await line2.getByLabel(/^Amount \(₹\)/).fill('250');
    await line2.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(100_000));
    await expectNoHorizontalOverflow(appPage);

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    const claimHeading = appPage.getByRole('heading', {
      level: 1,
      name: /^Travel & site claim CLM-\d+$/,
    });
    await expect(claimHeading).toBeVisible();
    const mobileClaimNumber = (await claimHeading.textContent())!
      .replace('Travel & site claim ', '')
      .trim();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Draft');
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: true });

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Submitted');
    await expectNoHorizontalOverflow(appPage);

    // Petty cash voucher on mobile.
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Daily Operations',
      linkName: 'Expenses',
      heading: 'Office Expenses',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: true,
    });
    await openWorkspaceTab(appPage, 'Petty Cash');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Petty cash' })).toBeVisible();
    await appPage
      .getByRole('grid', { name: 'Petty cash funds' })
      .getByRole('row', { name: new RegExp(fundName) })
      .getByRole('gridcell')
      .first()
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: fundName })).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: true });

    await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
    const voucherDialog = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
    await expect(voucherDialog).toBeVisible();
    await expectNoHorizontalOverflow(appPage);
    await fillDate(voucherDialog, appPage, /^Voucher date/, today);
    await voucherDialog.getByLabel(/^Amount \(₹\)/).fill('500');
    await voucherDialog.getByRole('combobox', { name: /^Expense category/ }).click();
    await appPage.getByRole('option', { name: suppliesCategory.name }).click();
    await voucherDialog.getByLabel(/^Description/).fill('Binding wire and nails');
    await voucherDialog.getByLabel(/^Payee/).fill('Local Hardware');
    await voucherDialog.getByRole('button', { name: 'Post petty cash voucher' }).click();
    await expect(voucherDialog).toBeHidden();
    await expect(appPage.getByLabel('Expected cash balance')).toHaveText(formatPaise(950_000));
    await expectNoHorizontalOverflow(appPage);

    await signOutViaDrawer(appPage, vw);

    // 2. Approver approves the submitted claim via Approvals inbox on mobile.
    await signIn(appPage, approver, vw);
    await openCompany(appPage, companyA, vw, false);
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Workspace',
      linkName: 'Approvals',
      heading: 'Approvals',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: false,
    });
    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(mobileClaimNumber) });
    await expect(inboxRow).toContainText(formatPaise(100_000));
    await inboxRow.getByText(mobileClaimNumber).click();

    const drawer = appPage.getByRole('region', { name: 'Approval review drawer' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Open full document page' }).click();

    await expect(claimHeading).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: false });

    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await expect(approveDialog).toBeVisible();
    await expectNoHorizontalOverflow(appPage);
    await approveDialog.getByLabel('Comment').fill('Verified mobile travel bills.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog).toBeHidden();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await expectNoHorizontalOverflow(appPage);

    await signOutViaDrawer(appPage, vw);

    // 3. Project manager records labour attendance on mobile.
    await signIn(appPage, pm, vw);
    await openCompany(appPage, companyA, vw, false);
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Workspace',
      linkName: 'Projects',
      heading: 'Projects',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: false,
    });
    await appPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: new RegExp(project.code) })
      .getByRole('gridcell')
      .first()
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: false });
    await openWorkspaceTab(appPage, 'Site Operations');

    const attendanceSection = appPage.getByRole('region', { name: 'Labour attendance' });
    await expectNoHorizontalOverflow(appPage);
    await attendanceSection.getByRole('combobox', { name: 'Contractor row 1' }).click();
    await appPage.getByRole('option', { name: `${contractor.code} · ${contractor.name}` }).click();
    await attendanceSection.getByLabel('Activity row 1').fill('Shuttering');
    await attendanceSection.getByLabel('Workers row 1').fill('8');
    await attendanceSection.getByLabel('Hours row 1').fill('64');
    await attendanceSection.getByRole('button', { name: 'Save attendance' }).click();
    await expect(appPage.getByText('Recorded 1 attendance entry.', { exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(appPage);

    await signOutViaDrawer(appPage, vw);

    // 4. Owner verifies HomePage, Owner dashboard, and Global search dialog on mobile.
    await signIn(appPage, owner, vw);
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Group',
      linkName: 'Owner dashboard',
      heading: 'Owner dashboard',
      viewportWidth: vw,
    });
    await expect(appPage.getByRole('region', { name: 'Dashboard summary' })).toBeVisible();
    await expect(appPage.getByRole('grid', { name: 'Owner dashboard by company' })).toBeVisible();
    await expectNoHorizontalOverflow(appPage);

    await appPage.getByRole('button', { name: 'Global search' }).click();
    const searchDialog = appPage.getByRole('dialog', { name: 'Global search' });
    await expect(searchDialog).toBeVisible();
    await expectNoHorizontalOverflow(appPage);
    await searchDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(searchDialog).toBeHidden();
  });

  test('completes claim submission, approval, petty cash, attendance and dashboard at tablet (820×1180)', async ({
    appPage,
  }) => {
    const vw = TABLET_VIEWPORT.width;
    await appPage.setViewportSize(TABLET_VIEWPORT);

    // 1. Claimant/Accountant signs in and submits a second TA/DA claim on tablet.
    await signIn(appPage, accountant, vw);
    await openCompany(appPage, companyA, vw, true);

    await navigateViaDrawer(appPage, {
      sectionTitle: 'Daily Operations',
      linkName: 'Expenses',
      heading: 'Office Expenses',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: true,
    });
    await openWorkspaceTab(appPage, 'Travel & Site Claims');
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Travel & Site Claims' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'New travel claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New Travel & Site Claim' }),
    ).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: true });

    await appPage.getByRole('combobox', { name: /^Employee/ }).click();
    await appPage.getByRole('option', { name: `${employee.code} · ${employee.name}` }).click();
    await fillDate(appPage, appPage, /^From date/, today);
    await fillDate(appPage, appPage, /^To date/, today);
    await appPage.getByLabel(/^Origin/).fill('Pune');
    await appPage.getByLabel(/^Destination/).fill('Thane');
    await appPage.getByLabel(/^Purpose/).fill('Tablet site audit');

    await appPage.getByRole('combobox', { name: /^Project/ }).click();
    await appPage.getByRole('option', { name: `${project.code} · ${project.name}` }).click();

    const line1 = appPage.getByRole('region', { name: 'Expense line 1' });
    await fillDate(line1, appPage, /^Expense date/, today);
    await line1.getByRole('combobox', { name: /^Expense type/ }).click();
    await appPage.getByRole('option', { name: 'Fuel', exact: true }).click();
    await line1.getByLabel(/^Description/).fill('Highway fuel top-up');
    await line1.getByLabel(/^Amount \(₹\)/).fill('1200');
    await line1.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: travelLedger.name }).click();

    await expect(appPage.getByLabel('Claim total')).toHaveText(formatPaise(120_000));
    await expectNoHorizontalOverflow(appPage);

    await appPage.getByRole('button', { name: 'Save claim' }).click();
    const claimHeading = appPage.getByRole('heading', {
      level: 1,
      name: /^Travel & site claim CLM-\d+$/,
    });
    await expect(claimHeading).toBeVisible();
    const tabletClaimNumber = (await claimHeading.textContent())!
      .replace('Travel & site claim ', '')
      .trim();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Draft');
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: true });

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Submitted');
    await expectNoHorizontalOverflow(appPage);

    // Petty cash view & voucher entry on tablet.
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Daily Operations',
      linkName: 'Expenses',
      heading: 'Office Expenses',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: true,
    });
    await openWorkspaceTab(appPage, 'Petty Cash');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Petty cash' })).toBeVisible();
    await appPage
      .getByRole('grid', { name: 'Petty cash funds' })
      .getByRole('row', { name: new RegExp(fundName) })
      .getByRole('gridcell')
      .first()
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: fundName })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'New petty cash voucher' })).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: true });

    await signOutViaDrawer(appPage, vw);

    // 2. Approver completes approval in Approvals on tablet.
    await signIn(appPage, approver, vw);
    await openCompany(appPage, companyA, vw, false);
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Workspace',
      linkName: 'Approvals',
      heading: 'Approvals',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: false,
    });
    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(tabletClaimNumber) });
    await expect(inboxRow).toContainText(formatPaise(120_000));
    await inboxRow.getByText(tabletClaimNumber).click();

    const drawer = appPage.getByRole('region', { name: 'Approval review drawer' });
    await expect(drawer).toBeVisible();
    await drawer.getByRole('link', { name: 'Open full document page' }).click();

    await expect(claimHeading).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: false });

    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve claim' });
    await expect(approveDialog).toBeVisible();
    await expectNoHorizontalOverflow(appPage);
    await approveDialog.getByLabel('Comment').fill('Approved at tablet viewport.');
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(approveDialog).toBeHidden();
    await expect(appPage.getByLabel('Claim status')).toHaveText('Approved');
    await expectNoHorizontalOverflow(appPage);

    await signOutViaDrawer(appPage, vw);

    // 3. Project manager verifies Labour attendance on tablet.
    await signIn(appPage, pm, vw);
    await openCompany(appPage, companyA, vw, false);
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Workspace',
      linkName: 'Projects',
      heading: 'Projects',
      viewportWidth: vw,
      insideCompany: true,
      hasSwitcher: false,
    });
    await appPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: new RegExp(project.code) })
      .getByRole('gridcell')
      .first()
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
    await expectAppBarFitsViewport(appPage, vw, { insideCompany: true, hasSwitcher: false });
    await openWorkspaceTab(appPage, 'Site Operations');

    const attendanceSection = appPage.getByRole('region', { name: 'Labour attendance' });
    await expect(
      attendanceSection.getByRole('button', { name: 'Save attendance' }),
    ).toBeVisible();
    await expect(
      attendanceSection.getByRole('table', { name: 'Attendance register' }),
    ).toContainText('Shuttering');
    await expectNoHorizontalOverflow(appPage);

    await signOutViaDrawer(appPage, vw);

    // 4. Owner verifies HomePage & Owner dashboard on tablet.
    await signIn(appPage, owner, vw);
    await navigateViaDrawer(appPage, {
      sectionTitle: 'Group',
      linkName: 'Owner dashboard',
      heading: 'Owner dashboard',
      viewportWidth: vw,
    });
    await expect(appPage.getByRole('region', { name: 'Dashboard summary' })).toBeVisible();
    await expect(appPage.getByRole('grid', { name: 'Owner dashboard by company' })).toBeVisible();
    await expectNoHorizontalOverflow(appPage);
  });
});
