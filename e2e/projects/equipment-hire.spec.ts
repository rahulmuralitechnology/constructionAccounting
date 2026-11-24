import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Company,
  type Party,
  type ProjectCostReport,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const rupees = (amount: number) => formatPaise(amount * 100);

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  const emailInput = page.getByLabel('Email');
  const passwordInput = page.getByLabel('Password');
  await emailInput.fill(user.email);
  await passwordInput.fill(user.password);
  if ((await emailInput.inputValue()) !== user.email) await emailInput.fill(user.email);
  await expect(emailInput).toHaveValue(user.email);
  await expect(passwordInput).toHaveValue(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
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

async function openProject(page: Page, company: Company, project: ProjectDetail) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: new RegExp(company.legalName) })
    .click();
  await sideNav(page).getByRole('link', { name: 'Projects', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await page
    .getByRole('grid', { name: 'Projects' })
    .getByRole('row', { name: new RegExp(project.code) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
}

async function chooseOption(page: Page, scope: Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: new RegExp(`^${label}( \\*)?$`) }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

test.describe('F5.07 — Equipment and hire costs', () => {
  test.describe.configure({ timeout: 300_000 });

  test('posts 10 days × daily rate as equipment cost to the project (web)', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
    target,
  }) => {
    test.skip(target !== 'web', 'Equipment hire is verified in the web app.');
    const owner = createUser('eqh-owner', { owner: true });
    const pm = createUser('eqh-pm');
    const ownerApi = await loginApi(playwright, owner);
    const pmApi = await loginApi(playwright, pm);
    const browser = await playwright.chromium.launch({ headless });
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    await page.goto('/');
    try {
      const company = await createCompanyViaApi(ownerApi, 'Equipment Hire');
      grantCompany(pm.email, company.code, 'project_manager');
      const pmId = await userIdOf(pmApi);
      const supplierRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'SUP-EQP',
          name: 'Sahyadri Earthmovers',
          type: 'supplier',
          paymentTermsDays: 30,
        },
      });
      expect(supplierRes.status(), await supplierRes.text()).toBe(201);
      const supplier = (await supplierRes.json()) as Party;
      const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
        data: {
          code: `EQH-${randomDigits(3)}`,
          name: `Wakad Residency ${randomDigits(3)}`,
          location: 'Wakad, Pune',
          managerUserId: pmId,
          status: 'active',
          sites: [
            {
              code: `NW${randomDigits(3)}`,
              name: 'North Wing',
              location: 'Block A',
              status: 'active',
            },
            {
              code: `SW${randomDigits(3)}`,
              name: 'South Wing',
              location: 'Block B',
              status: 'active',
            },
          ],
        },
      });
      expect(projectRes.status(), await projectRes.text()).toBe(201);
      const project = (await projectRes.json()) as ProjectDetail;
      const northSite = project.sites.find((x) => x.name === 'North Wing')!;
      const north = `${northSite.code} · ${northSite.name}`;
      const costUrl = `/api/c/${company.id}/projects/${project.id}/costs`;
      const before = (await (await ownerApi.get(costUrl)).json()) as ProjectCostReport;
      expect(before.byCategory.equipment).toBe(0);

      await signIn(page, pm);
      await openProject(page, company, project);

      const costSection = page.getByRole('region', { name: 'Project cost tracking' });
      const equipmentRow = costSection
        .getByRole('table', { name: 'Costs by category' })
        .getByRole('row', { name: /^Equipment\b/ });
      await expect(equipmentRow).toContainText(rupees(0));
      await expect(costSection.getByLabel('Total actual cost')).toHaveText(rupees(0));

      const section = page.getByRole('region', { name: 'Equipment hire' });
      await expect(
        section.getByRole('heading', { level: 2, name: 'Equipment hire' }),
      ).toBeVisible();
      await expect(section.getByRole('grid', { name: 'Equipment hires' })).toContainText(
        'No equipment hired',
      );

      // Record a JCB hire for 10 days × ₹4,500/day at North Wing.
      await section.getByRole('button', { name: 'Record hire' }).click();
      const dialog = page.getByRole('dialog', { name: 'Record equipment hire' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Save hire' }).click();
      await expect(dialog).toContainText('Enter the equipment hired.');
      await dialog.getByLabel(/^Equipment/).fill('JCB 3DX excavator');
      await chooseOption(page, dialog, 'Site', north);
      await chooseOption(page, dialog, 'Supplier', `${supplier.code} · ${supplier.name}`);
      await expect(dialog.getByRole('combobox', { name: /^Rate basis/ })).toHaveText('Per day');
      await dialog.getByLabel(/^Rate \(₹\)/).fill('4500');
      await dialog.getByLabel(/^Duration \(days\)/).fill('10');
      await dialog.getByLabel(/^Reference/).fill('HIRE-501');
      await expect(dialog.getByLabel('Hire amount')).toHaveText(`Amount: ${rupees(45_000)}`);
      await dialog.getByRole('button', { name: 'Save hire' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Equipment hire recorded.', { exact: true })).toBeVisible();

      const grid = section.getByRole('grid', { name: 'Equipment hires' });
      const row = grid.getByRole('row', { name: /JCB 3DX excavator/ });
      await expect(row).toHaveCount(1);
      for (const text of [
        northSite.code,
        'Sahyadri Earthmovers',
        '10 days',
        rupees(4_500),
        rupees(45_000),
      ]) {
        await expect(row).toContainText(text);
      }
      await expect(section.getByLabel('Equipment hire cost')).toHaveText(rupees(45_000));

      // Posted to project: Equipment category and total rise by exactly ₹45,000, against North Wing.
      await expect(equipmentRow).toContainText(rupees(45_000));
      await expect(costSection.getByLabel('Total actual cost')).toHaveText(rupees(45_000));
      await expect(
        costSection.getByRole('table', { name: 'Costs by site' }).getByRole('row', {
          name: new RegExp(north),
        }),
      ).toContainText(rupees(45_000));
      await expect(costSection.getByRole('grid', { name: 'Project cost entries' })).toContainText(
        'Equipment hire',
      );

      const after = (await (await ownerApi.get(costUrl)).json()) as ProjectCostReport;
      expect(after.byCategory.equipment - before.byCategory.equipment).toBe(4_500_000);
      expect(after.totalCostPaise - before.totalCostPaise).toBe(4_500_000);

      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
      await expect(
        page.getByRole('region', { name: 'Equipment hire' }).getByLabel('Equipment hire cost'),
      ).toHaveText(rupees(45_000));

      // A closed project refuses a new hire.
      const closeRes = await ownerApi.post(`/api/c/${company.id}/projects/${project.id}/close`);
      expect(closeRes.ok(), await closeRes.text()).toBe(true);
      const refused = await pmApi.post(
        `/api/c/${company.id}/projects/${project.id}/equipment-hires`,
        {
          data: {
            equipment: 'Concrete mixer',
            siteId: northSite.id,
            rateBasis: 'day',
            ratePaise: 150_000,
            durationMilli: 2_000,
            startDate: '2026-11-01',
          },
        },
      );
      expect(refused.status()).toBe(400);
      expect(((await refused.json()) as { message: string }).message).toContain('is closed');
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: 'Equipment hire' })
          .getByRole('button', { name: 'Record hire' }),
      ).toHaveCount(0);
      const final = (await (await ownerApi.get(costUrl)).json()) as ProjectCostReport;
      expect(final.byCategory.equipment).toBe(4_500_000);
    } finally {
      await browser.close();
      await ownerApi.dispose();
      await pmApi.dispose();
    }
  });
});
