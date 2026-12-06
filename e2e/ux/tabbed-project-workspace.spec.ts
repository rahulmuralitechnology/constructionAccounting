import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type Company,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signInExpecting(page: Page, user: TestUser, target: RegExp) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(target);
}

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { origin: DEPLOY_URL },
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

test.describe('F9.05 Tabbed Project workspace', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let admin: TestUser;
  let company: Company;
  let client: Party;
  let singleLocationProject: { id: string; code: string; name: string };
  let multiSiteProject: { id: string; code: string; name: string };

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('ux-f905-owner', { owner: true });
    admin = createUser('ux-f905-admin');

    const ownerApi = await loginApi(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'TabbedProject');
    grantCompany(admin.email, company.code, 'accountant');

    const api = await loginApi(playwright, admin);
    const today = todayInIndia();

    const cliRes = await api.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CL${randomDigits(3)}`,
        name: 'Pinnacle Realty',
        stateCode: '27',
      },
    });
    expect(cliRes.status(), await cliRes.text()).toBe(201);
    client = (await cliRes.json()) as Party;

    const p1Res = await api.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `SL-${randomDigits(3)}`,
        name: 'Single Plot Residence',
        clientId: client.id,
        location: 'Baner, Pune',
        contractValuePaise: 50_00_000_00,
        status: 'active',
        startDate: today,
      },
    });
    expect(p1Res.status(), await p1Res.text()).toBe(201);
    singleLocationProject = (await p1Res.json()) as { id: string; code: string; name: string };

    const p2Res = await api.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `MS-${randomDigits(3)}`,
        name: 'Twin Tower Commercial',
        clientId: client.id,
        contractValuePaise: 120_00_000_00,
        status: 'active',
        startDate: today,
        sites: [
          { code: `TW-A-${randomDigits(2)}`, name: 'Tower A', location: 'East Wing' },
          { code: `TW-B-${randomDigits(2)}`, name: 'Tower B', location: 'West Wing' },
        ],
      },
    });
    expect(p2Res.status(), await p2Res.text()).toBe(201);
    multiSiteProject = (await p2Res.json()) as { id: string; code: string; name: string };

    await api.dispose();
    await ownerApi.dispose();
  });

  test('URL-synced tabs, single-location optional sub-sites, Copy Yesterday review guard, atomic batch save, mobile cards, and cost drill-down', async ({
    appPage,
    openRoute,
  }) => {
    await signInExpecting(appPage, admin, new RegExp(`/c/${company.id}/overview$`));
    await openRoute(`/c/${company.id}/projects/${singleLocationProject.id}`);

    // 1. Sticky project header + 4 URL-synced tabs + reload persistence
    const header = appPage.locator('[aria-label="Project workspace header"]');
    await expect(header).toContainText(singleLocationProject.name);
    await expect(header.getByLabel('Header client')).toContainText(client.name);
    await expect(header.getByRole('tab', { name: 'Overview & Costs' })).toBeVisible();
    await expect(header.getByRole('tab', { name: 'Billing & Revenue' })).toBeVisible();
    await expect(header.getByRole('tab', { name: 'Site Operations' })).toBeVisible();
    await expect(header.getByRole('tab', { name: 'Sub-sites, Team & History' })).toBeVisible();

    await header.getByRole('tab', { name: 'Billing & Revenue' }).click();
    await expect(appPage).toHaveURL(new RegExp(`\\?tab=billing$`));
    await expect(appPage.getByRole('tabpanel', { name: 'Billing & Revenue' })).toBeVisible();

    await appPage.reload();
    await expect(appPage).toHaveURL(new RegExp(`\\?tab=billing$`));
    await expect(appPage.getByRole('tabpanel', { name: 'Billing & Revenue' })).toBeVisible();

    // 2. Site Operations on single-location project without creating any sub-site
    await header.getByRole('tab', { name: 'Site Operations' }).click();
    await expect(appPage).toHaveURL(new RegExp(`\\?tab=operations$`));

    const attSection = appPage.getByRole('region', { name: 'Labour attendance' });
    await expect(attSection.getByLabel(/^Site row /)).toHaveCount(0);

    // Quick add contractor inline
    await attSection.getByRole('button', { name: '+ New labour / contractor' }).click();
    const contactDialog = appPage.getByRole('dialog', { name: 'Quick add contact' });
    await contactDialog.getByLabel(/^Contact name/).fill('Shankar Labour Gang');
    await contactDialog.getByRole('button', { name: 'Add contact' }).click();
    await expect(contactDialog).toHaveCount(0);

    await attSection.getByLabel('Activity row 1').fill('Footing PCC');
    await attSection.getByLabel('Workers row 1').fill('10');
    await attSection.getByLabel('Hours row 1', { exact: true }).fill('80');
    await attSection.getByRole('button', { name: 'Save attendance' }).click();

    await expect(attSection.getByRole('table', { name: 'Attendance register' })).toContainText(
      'Footing PCC',
    );
    await expect(attSection.getByRole('table', { name: 'Attendance register' })).toContainText(
      'Shankar Labour Gang',
    );

    // Materials: Quick add material + Receive stock + Issue to site (without creating any sub-site)
    const workBookTabs = appPage.getByRole('tablist', { name: 'Daily work book sections' });
    await workBookTabs.getByRole('tab', { name: 'Materials', exact: true }).click();
    const matSection = appPage.getByRole('region', { name: 'Materials' });
    await matSection.getByRole('button', { name: '+ Quick add material' }).click();
    const matDialog = appPage.getByRole('dialog');
    await matDialog.getByLabel(/^Material code/).fill(`CEM${randomDigits(3)}`);
    await matDialog.getByLabel(/^Material name/).fill('OPC Cement 53');
    await matDialog.getByLabel(/^Unit/).fill('bag');
    await matDialog.getByRole('button', { name: 'Save material' }).click();
    await expect(matDialog).toHaveCount(0);

    await matSection.getByLabel('Receipt qty row 1').fill('100');
    await matSection.getByLabel('Receipt rate row 1').fill('400');
    await matSection.getByLabel('GRN reference row 1').fill('GRN-F905');
    await matSection.getByRole('button', { name: 'Save receipts' }).click();
    await expect(matSection.getByRole('grid', { name: 'Site stock' })).toContainText('OPC Cement 53');

    await matSection.getByRole('tab', { name: 'Issue to site' }).click();
    await matSection.getByRole('combobox', { name: 'Issue material row 1' }).click();
    await appPage.getByRole('option', { name: /OPC Cement 53/ }).click();
    await matSection.getByLabel('Issue qty row 1').fill('20');
    await matSection.getByLabel('Issue activity row 1').fill('Foundation pour');
    await matSection.getByRole('button', { name: 'Save issues' }).click();
    await expect(matSection.getByLabel('Material issued to project')).toHaveText('₹8,000.00');

    // Equipment Hire inline grid
    await workBookTabs.getByRole('tab', { name: 'Equipment', exact: true }).click();
    const equipSection = appPage.getByRole('region', { name: 'Equipment hire' });
    await equipSection.getByLabel('Equipment row 1').fill('Concrete Mixer');
    await equipSection.getByLabel('Hire rate row 1').fill('1500');
    await equipSection.getByLabel('Hire duration row 1').fill('4');
    await equipSection.getByRole('button', { name: 'Save hires' }).click();
    await expect(equipSection.getByRole('grid', { name: 'Equipment hires' })).toContainText(
      'Concrete Mixer',
    );

    // 3. Copy Yesterday + Needs review guard + atomic batch validation
    await workBookTabs.getByRole('tab', { name: 'Labour', exact: true }).click();
    await attSection.getByRole('button', { name: 'Copy Yesterday' }).click();
    await expect(attSection.getByText('Needs review', { exact: true })).toBeVisible();

    await attSection.getByRole('button', { name: 'Save attendance' }).click();
    await expect(attSection.getByText(/Review and confirm/)).toBeVisible();

    // Update copied workers count on row 1 (auto-clears review) and add incomplete row 2
    await attSection.getByLabel('Workers row 1').fill('12');
    await attSection.getByRole('button', { name: 'Add attendance row' }).click();
    await attSection.getByRole('combobox', { name: 'Contractor row 2' }).click();
    await appPage.getByRole('option', { name: /Shankar Labour Gang/ }).click();
    await attSection.getByLabel('Workers row 2').fill('5');
    await attSection.getByLabel('Hours row 2', { exact: true }).fill('40');
    // Picking the contractor fills in their last work; clear it to leave row 2 incomplete.
    await attSection.getByLabel('Activity row 2').fill('');

    // Atomic validation failure leaves valid row 1 intact
    await attSection.getByRole('button', { name: 'Save attendance' }).click();
    await expect(attSection.getByText(/Please fix the highlighted row/)).toBeVisible();
    await expect(attSection.getByLabel('Activity row 1')).toHaveValue('Footing PCC');

    // Complete row 2 and save both rows atomically
    await attSection.getByLabel('Activity row 2').fill('Steel bar bending');
    await attSection.getByRole('button', { name: 'Save attendance' }).click();
    await expect(attSection.getByRole('table', { name: 'Attendance register' })).toContainText(
      'Steel bar bending',
    );

    // 4. Mobile responsive QuickEntryGrid stacked cards (390x844)
    await appPage.setViewportSize({ width: 390, height: 844 });
    await expect(attSection.locator('[data-testid="quick-entry-mobile-cards"]')).toBeVisible();
    await appPage.setViewportSize({ width: 1440, height: 900 });

    // 5. Drill-down from confirmed cost entry in Overview & Costs opens Site Operations
    await header.getByRole('tab', { name: 'Overview & Costs' }).click();
    await expect(appPage).toHaveURL(new RegExp(`\\?tab=overview$`));
    const costGrid = appPage.getByRole('grid', { name: 'Project cost entries' });
    await expect(costGrid).toContainText('Material issue');
    await costGrid.getByRole('row', { name: /Material issue/ }).click();

    await expect(appPage).toHaveURL(new RegExp(`\\?tab=operations#materials-heading$`));
    await expect(appPage.locator('#materials-heading')).toBeVisible();
  });

  test('multi-site project manages sub-sites in Sub-sites, Team & History tab and shows Site selector in Site Operations', async ({
    appPage,
    openRoute,
  }) => {
    await signInExpecting(appPage, admin, new RegExp(`/c/${company.id}/overview$`));
    await openRoute(`/c/${company.id}/projects/${multiSiteProject.id}`);

    const header = appPage.locator('[aria-label="Project workspace header"]');
    await header.getByRole('tab', { name: 'Sub-sites, Team & History' }).click();
    await expect(appPage).toHaveURL(new RegExp(`\\?tab=setup$`));

    const sitesTable = appPage.getByRole('table', { name: 'Project sites table' });
    await expect(sitesTable).toContainText('Tower A');
    await expect(sitesTable).toContainText('Tower B');

    await appPage.getByRole('button', { name: 'Add site' }).click();
    const siteDialog = appPage.getByRole('dialog');
    await siteDialog.getByLabel(/^Site code/).fill(`TW-C-${randomDigits(3)}`);
    await siteDialog.getByLabel(/^Site name/).fill('Tower C');
    await siteDialog.getByRole('button', { name: 'Add site' }).click();
    await expect(sitesTable).toContainText('Tower C');

    await header.getByRole('tab', { name: 'Site Operations' }).click();
    await expect(
      appPage.getByRole('region', { name: 'Labour attendance' }).getByRole('combobox', {
        name: 'Site row 1',
      }),
    ).toBeVisible();
  });
});
