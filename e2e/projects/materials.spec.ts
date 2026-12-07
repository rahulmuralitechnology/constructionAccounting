import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Company,
  type Material,
  type Party,
  type ProjectCostReport,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';
import { openCompanySection, openHome, openWorkspaceTab, signInUi } from '../support/ui';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';
const rupees = (amount: number) => formatPaise(amount * 100);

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
  await openCompanySection(page, company, 'Projects');
  await page
    .getByRole('grid', { name: 'Projects' })
    .getByRole('row', { name: new RegExp(project.code) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
}

async function chooseOption(page: Page, scope: Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

interface Seed {
  company: Company;
  project: ProjectDetail;
  supplier: Party;
  north: string;
  south: string;
}

async function seed(ownerApi: APIRequestContext, pm: TestUser, pmApi: APIRequestContext) {
  const company = await createCompanyViaApi(ownerApi, 'Material Tracking');
  grantCompany(pm.email, company.code, 'accountant');
  const pmId = await userIdOf(pmApi);
  const supplierRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      code: 'SUP-CEM',
      name: 'Deccan Cement Traders',
      type: 'supplier',
      paymentTermsDays: 30,
    },
  });
  expect(supplierRes.status(), await supplierRes.text()).toBe(201);
  const supplier = (await supplierRes.json()) as Party;
  const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
    data: {
      code: `MAT-${randomDigits(3)}`,
      name: `Baner Heights ${randomDigits(3)}`,
      location: 'Baner, Pune',
      managerUserId: pmId,
      status: 'active',
      sites: [
        { code: `NW${randomDigits(3)}`, name: 'North Wing', location: 'Block A', status: 'active' },
        { code: `SW${randomDigits(3)}`, name: 'South Wing', location: 'Block B', status: 'active' },
      ],
    },
  });
  expect(projectRes.status(), await projectRes.text()).toBe(201);
  const project = (await projectRes.json()) as ProjectDetail;
  const siteLabel = (name: string) => {
    const site = project.sites.find((s) => s.name === name)!;
    return `${site.code} · ${site.name}`;
  };
  return {
    company,
    project,
    supplier,
    north: siteLabel('North Wing'),
    south: siteLabel('South Wing'),
  } satisfies Seed;
}

async function expectMaterialCost(page: Page, rupeeAmount: number) {
  const costSection = page.getByRole('region', { name: 'Project cost tracking' });
  const row = costSection
    .getByRole('table', { name: 'Costs by category' })
    .getByRole('row', { name: /^Material\b/ });
  await expect(row).toContainText(rupees(rupeeAmount));
}

test.describe('F5.06 — Material tracking', () => {
  test.describe.configure({ timeout: 300_000 });

  test('receives material at site and counts it as project cost, without stock (web)', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
    target,
  }) => {
    test.skip(target !== 'web', 'Online material receipts are verified in the web app.');
    const owner = createUser('mat-owner', { owner: true });
    const pm = createUser('mat-pm');
    const ownerApi = await loginApi(playwright, owner);
    const pmApi = await loginApi(playwright, pm);
    const browser = await playwright.chromium.launch({ headless });
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    await page.goto('/');
    try {
      const s = await seed(ownerApi, pm, pmApi);
      await signInUi(page, pm);
      await openProject(page, s.company, s.project);

      await expectMaterialCost(page, 0);

      await openWorkspaceTab(page, 'Site Operations');
      await page.getByRole('tab', { name: 'Materials', exact: true }).click();
      const section = page.getByRole('region', { name: 'Materials' });
      await expect(section.getByRole('heading', { level: 2, name: 'Materials' })).toBeVisible();
      await expect(section.getByRole('tab', { name: 'Issue to site' })).toHaveCount(0);
      await expect(section.getByRole('grid', { name: 'Site stock' })).toHaveCount(0);

      // Material master.
      await section.getByRole('button', { name: '+ Quick add material' }).click();
      const materialDialog = page.getByRole('dialog', { name: 'New material' });
      await materialDialog.getByRole('button', { name: 'Save material' }).click();
      await expect(materialDialog).toContainText('Enter a material code.');
      await materialDialog.getByLabel(/^Material code/).fill('cem-opc');
      await materialDialog.getByLabel(/^Material name/).fill('OPC 53 Cement');
      await materialDialog.getByLabel(/^Unit/).fill('bag');
      await materialDialog.getByRole('button', { name: 'Save material' }).click();
      await expect(materialDialog).toBeHidden();
      await expect(page.getByText('Material OPC 53 Cement added.', { exact: true })).toBeVisible();
      const material = 'CEM-OPC · OPC 53 Cement (bag)';

      // Two goods receipts at North Wing: 100 bags @ ₹380 and 50 bags @ ₹410.
      const receive = async (qty: string, rate: string, grn: string) => {
        await chooseOption(page, section, 'Receipt site row 1', s.north);
        await chooseOption(page, section, 'Material row 1', material);
        await section.getByLabel('Receipt qty row 1').fill(qty);
        await section.getByLabel('Receipt rate row 1').fill(rate);
        await section.getByLabel('GRN reference row 1').fill(grn);
        await chooseOption(page, section, 'Supplier row 1', `${s.supplier.code} · ${s.supplier.name}`);
        await section.getByRole('button', { name: 'Save receipts' }).click();
        await expect(page.getByText('Recorded 1 material receipt.', { exact: true })).toBeVisible();
      };
      await receive('100', '380', 'GRN-101');
      await receive('50', '410', 'GRN-102');

      await expect(section.getByLabel('Total material cost')).toHaveText(rupees(58_500));
      const entries = section.getByRole('grid', { name: 'Material entries' });
      await expect(entries.getByRole('row', { name: /GRN-101/ })).toHaveCount(1);
      await expect(entries.getByRole('row', { name: /GRN-102/ })).toHaveCount(1);

      // Project cost: the receipts are Material cost against North Wing.
      await openWorkspaceTab(page, 'Overview & Costs');
      await expectMaterialCost(page, 58_500);
      const costSection = page.getByRole('region', { name: 'Project cost tracking' });
      await expect(
        costSection.getByRole('table', { name: 'Costs by site' }).getByRole('row', {
          name: new RegExp(s.north),
        }),
      ).toContainText(rupees(58_500));
      await expect(costSection.getByRole('grid', { name: 'Project cost entries' })).toContainText(
        'Material issue',
      );

      // Server holds the same figures.
      const costs = (await (
        await ownerApi.get(`/api/c/${s.company.id}/projects/${s.project.id}/costs`)
      ).json()) as ProjectCostReport;
      expect(costs.byCategory.material).toBe(5_850_000);
      const detail = (await (
        await ownerApi.get(`/api/c/${s.company.id}/projects/${s.project.id}`)
      ).json()) as ProjectDetail;
      expect(detail.materialMovements).toHaveLength(4);

      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: s.project.name })).toBeVisible();
      await openWorkspaceTab(page, 'Site Operations');
      await page.getByRole('tab', { name: 'Materials', exact: true }).click();
      await expect(
        page.getByRole('region', { name: 'Materials' }).getByLabel('Total material cost'),
      ).toHaveText(rupees(58_500));
    } finally {
      await browser.close();
      await ownerApi.dispose();
      await pmApi.dispose();
    }
  });

  test('shows synced materials and project material cost offline on desktop', async ({
    playwright,
    target,
  }) => {
    test.skip(target !== 'desktop', 'Offline materials run in the Electron desktop app.');
    const owner = createUser('mat-downer', { owner: true });
    const pm = createUser('mat-dpm');
    const ownerApi = await loginApi(playwright, owner);
    const pmApi = await loginApi(playwright, pm);
    try {
      const s = await seed(ownerApi, pm, pmApi);
      const base = `/api/c/${s.company.id}`;
      const matRes = await pmApi.post(`${base}/materials`, {
        data: { code: 'TMT-12', name: 'TMT Bar 12mm', unit: 'MT' },
      });
      expect(matRes.status(), await matRes.text()).toBe(201);
      const material = (await matRes.json()) as Material;
      const southId = s.project.sites.find((x) => x.name === 'South Wing')!.id;
      const post = async (data: object) => {
        const res = await pmApi.post(`${base}/projects/${s.project.id}/materials/receipts`, {
          data,
        });
        expect(res.status(), await res.text()).toBe(201);
      };
      // 2.5 MT @ ₹62,000 = ₹1,55,000 received and used.
      await post({
        siteId: southId,
        materialId: material.id,
        movementDate: '2026-04-15',
        quantityMilli: 2_500,
        ratePaise: 6_200_000,
        reference: 'GRN-S1',
        supplierId: s.supplier.id,
      });

      // Register and approve the site laptop so it caches the company.
      const profileDir = newProfileDir();
      let desktop = await launchDesktop(playwright, { profileDir });
      try {
        await signInUi(desktop.page, pm);
        await openHome(desktop.page);
        const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
        await expect(deviceCard).toContainText('Waiting for approval');
        const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();
        const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
          data: { numberPrefix: `MT${randomDigits(3)}` },
        });
        expect(approveRes.status(), await approveRes.text()).toBe(200);
        await desktop.page.getByRole('button', { name: 'Check again' }).click();
        await expect(deviceCard).toContainText('Approved');
        await expect(deviceCard).toContainText('Offline database synced (1 company cached)');
      } finally {
        await desktop.close();
      }

      // At site with no connectivity: materials and project cost come from the offline copy.
      desktop = await launchDesktop(playwright, {
        profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = desktop;
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );
        await signInUi(page, pm);
        await expect(page.getByRole('banner')).toContainText('Working offline');
        await openProject(page, s.company, s.project);

        await openWorkspaceTab(page, 'Site Operations');
        await page.getByRole('tab', { name: 'Materials', exact: true }).click();
        const section = page.getByRole('region', { name: 'Materials' });
        await expect(section.getByLabel('Total material cost')).toHaveText(rupees(155_000));
        await expect(section.getByRole('grid', { name: 'Material entries' })).toContainText(
          'GRN-S1',
        );
        await openWorkspaceTab(page, 'Overview & Costs');
        await expectMaterialCost(page, 155_000);
      } finally {
        await desktop.close();
      }
    } finally {
      await ownerApi.dispose();
      await pmApi.dispose();
    }
  });
});
