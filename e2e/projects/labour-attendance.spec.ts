import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { EMPTY_PARTY, type Company, type Party, type ProjectDetail } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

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
  await scope.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

interface AttendanceEntry {
  site: string;
  contractor: string;
  activity: string;
  workers: string;
  hours: string;
}

async function recordAttendance(page: Page, entry: AttendanceEntry) {
  const section = page.getByRole('region', { name: 'Labour attendance' });
  await section.getByRole('button', { name: 'Record attendance' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record attendance' });
  await expect(dialog).toBeVisible();
  await chooseOption(page, dialog, 'Site', entry.site);
  await chooseOption(page, dialog, 'Contractor', entry.contractor);
  await dialog.getByLabel(/^Activity/).fill(entry.activity);
  await dialog.getByLabel(/^Workers present/).fill(entry.workers);
  await dialog.getByLabel(/^Total hours/).fill(entry.hours);
  await dialog.getByRole('button', { name: 'Save attendance' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Attendance recorded.', { exact: true })).toBeVisible();
}

/** Asserts a totals row: label, entries, worker-days, hours. */
async function expectTotalsRow(
  table: Locator,
  label: string,
  entries: number,
  workerDays: number,
  hours: string,
) {
  const row = table.getByRole('row', {
    name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
  });
  await expect(row).toHaveCount(1);
  const cells = row.getByRole('cell');
  await expect(cells.nth(1)).toHaveText(String(entries));
  await expect(cells.nth(2)).toHaveText(String(workerDays));
  await expect(cells.nth(3)).toHaveText(hours);
}

interface Seed {
  company: Company;
  project: ProjectDetail;
  gangA: Party;
  gangB: Party;
  north: string;
  south: string;
}

/** Company with a project (two sites), two labour parties, and a project manager on the team. */
async function seed(
  ownerApi: APIRequestContext,
  pm: TestUser,
  pmApi: APIRequestContext,
): Promise<Seed> {
  const company = await createCompanyViaApi(ownerApi, 'Labour Attendance');
  grantCompany(pm.email, company.code, 'project_manager');
  const pmId = await userIdOf(pmApi);

  const createParty = async (code: string, name: string, type: Party['type']) => {
    const res = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code, name, type, paymentTermsDays: 30 },
    });
    expect(res.status(), await res.text()).toBe(201);
    return (await res.json()) as Party;
  };
  const gangA = await createParty('LC-SHV', 'Shivneri Labour Contractors', 'labour_contractor');
  const gangB = await createParty('SC-MSN', 'Konkan Masonry Works', 'subcontractor');
  await createParty('SUP-CEM', 'Deccan Cement Traders', 'supplier');

  const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
    data: {
      code: `LAB-${randomDigits(3)}`,
      name: `Hinjewadi Residency Tower ${randomDigits(3)}`,
      location: 'Hinjewadi Phase 2, Pune',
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
  expect(project.sites).toHaveLength(2);
  expect(project.members.some((m) => m.userId === pmId)).toBe(true);
  const siteLabel = (name: string) => {
    const site = project.sites.find((s) => s.name === name)!;
    return `${site.code} · ${site.name}`;
  };
  return {
    company,
    project,
    gangA,
    gangB,
    north: siteLabel('North Wing'),
    south: siteLabel('South Wing'),
  };
}

const partyLabel = (party: Party) => `${party.code} · ${party.name}`;

test.describe('F5.03 — Labour attendance and work records', () => {
  test.describe.configure({ timeout: 300_000 });

  test('records daily attendance by contractor, site and activity with totals (web)', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
    target,
  }) => {
    test.skip(target !== 'web', 'The online attendance register is verified in the web app.');
    const owner = createUser('labatt-owner', { owner: true });
    const pm = createUser('labatt-pm');
    const ownerApi = await loginApi(playwright, owner);
    const pmApi = await loginApi(playwright, pm);
    const browser = await playwright.chromium.launch({ headless });
    const page = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    await page.goto('/');
    try {
      const s = await seed(ownerApi, pm, pmApi);

      await signIn(page, pm);
      await openProject(page, s.company, s.project);
      const section = page.getByRole('region', { name: 'Labour attendance' });
      await expect(
        section.getByRole('heading', { level: 2, name: 'Labour attendance' }),
      ).toBeVisible();
      await expect(section.getByRole('table', { name: 'Attendance register' })).toContainText(
        'No attendance recorded yet.',
      );

      // Validation: required fields are reported before saving.
      await section.getByRole('button', { name: 'Record attendance' }).click();
      const dialog = page.getByRole('dialog', { name: 'Record attendance' });
      await dialog.getByRole('button', { name: 'Save attendance' }).click();
      await expect(dialog).toContainText('Choose the site.');
      await expect(dialog).toContainText('Choose the contractor.');
      await expect(dialog).toContainText('Enter the activity.');
      await expect(dialog).toContainText('Enter a whole number of workers (at least 1).');
      await expect(dialog).toContainText('Enter the hours worked.');
      // Only labour contractors and subcontractors are offered.
      await dialog.getByRole('combobox', { name: /^Contractor/ }).click();
      await expect(page.getByRole('option', { name: partyLabel(s.gangA) })).toBeVisible();
      await expect(page.getByRole('option', { name: partyLabel(s.gangB) })).toBeVisible();
      await expect(page.getByRole('option', { name: /Deccan Cement/ })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();

      await recordAttendance(page, {
        site: s.north,
        contractor: partyLabel(s.gangA),
        activity: 'Shuttering',
        workers: '10',
        hours: '80',
      });
      await recordAttendance(page, {
        site: s.south,
        contractor: partyLabel(s.gangB),
        activity: 'Brickwork',
        workers: '6',
        hours: '48',
      });
      await recordAttendance(page, {
        site: s.south,
        contractor: partyLabel(s.gangA),
        activity: 'Excavation',
        workers: '4',
        hours: '30.5',
      });

      const register = section.getByRole('table', { name: 'Attendance register' });
      await expect(register.getByRole('row')).toHaveCount(4);
      await expect(register).toContainText('Shuttering');
      await expect(register).toContainText('Brickwork');
      await expect(register).toContainText('Excavation');

      const byContractor = section.getByRole('table', { name: 'Attendance by contractor' });
      await expectTotalsRow(byContractor, partyLabel(s.gangA), 2, 14, '110.5');
      await expectTotalsRow(byContractor, partyLabel(s.gangB), 1, 6, '48');
      await expectTotalsRow(byContractor, 'Total', 3, 20, '158.5');

      const bySite = section.getByRole('table', { name: 'Attendance by site' });
      await expectTotalsRow(bySite, s.north, 1, 10, '80');
      await expectTotalsRow(bySite, s.south, 2, 10, '78.5');
      await expectTotalsRow(bySite, 'Total', 3, 20, '158.5');

      // The server holds the records and they persist across reloads.
      const res = await ownerApi.get(`/api/c/${s.company.id}/projects/${s.project.id}`);
      expect(res.ok()).toBe(true);
      const detail = (await res.json()) as ProjectDetail;
      expect(detail.attendance).toHaveLength(3);
      expect(detail.attendance.reduce((sum, r) => sum + r.workers, 0)).toBe(20);
      expect(detail.attendance.reduce((sum, r) => sum + r.hoursCenti, 0)).toBe(15_850);

      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: s.project.name })).toBeVisible();
      await expectTotalsRow(
        page.getByRole('table', { name: 'Attendance by contractor' }),
        'Total',
        3,
        20,
        '158.5',
      );
    } finally {
      await browser.close();
      await ownerApi.dispose();
      await pmApi.dispose();
    }
  });

  test('records attendance offline on desktop, syncs it, and totals appear against contractor and site', async ({
    playwright,
    target,
  }) => {
    test.skip(target !== 'desktop', 'Offline attendance runs in the Electron desktop app.');
    const owner = createUser('labatt-downer', { owner: true });
    const pm = createUser('labatt-dpm');
    const ownerApi = await loginApi(playwright, owner);
    const pmApi = await loginApi(playwright, pm);
    try {
      const s = await seed(ownerApi, pm, pmApi);

      // Register and approve the site laptop, then let it cache the company for offline work.
      const profileDir = newProfileDir();
      let desktop = await launchDesktop(playwright, { profileDir });
      try {
        await signIn(desktop.page, pm);
        const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
        await expect(deviceCard).toContainText('Waiting for approval');
        const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();
        const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
          data: { numberPrefix: `LA${randomDigits(3)}` },
        });
        expect(approveRes.status(), await approveRes.text()).toBe(200);
        await desktop.page.getByRole('button', { name: 'Check again' }).click();
        await expect(deviceCard).toContainText('Approved');
        await expect(deviceCard).toContainText('Offline database synced (1 company cached)');
      } finally {
        await desktop.close();
      }

      // At site with no connectivity: record attendance offline.
      desktop = await launchDesktop(playwright, {
        profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = desktop;
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );
        await signIn(page, pm);
        await expect(page.getByRole('banner')).toContainText('Working offline');
        await openProject(page, s.company, s.project);

        await recordAttendance(page, {
          site: s.north,
          contractor: partyLabel(s.gangA),
          activity: 'Column reinforcement',
          workers: '12',
          hours: '96',
        });
        await recordAttendance(page, {
          site: s.south,
          contractor: partyLabel(s.gangB),
          activity: 'Blockwork',
          workers: '5',
          hours: '37.5',
        });
        await expect(page.getByRole('banner')).toContainText('2 pending changes');

        const section = page.getByRole('region', { name: 'Labour attendance' });
        await expectTotalsRow(
          section.getByRole('table', { name: 'Attendance by contractor' }),
          partyLabel(s.gangA),
          1,
          12,
          '96',
        );
        await expectTotalsRow(
          section.getByRole('table', { name: 'Attendance by site' }),
          s.south,
          1,
          5,
          '37.5',
        );

        // Nothing has reached the server yet.
        const before = await ownerApi.get(`/api/c/${s.company.id}/projects/${s.project.id}`);
        expect(((await before.json()) as ProjectDetail).attendance).toHaveLength(0);

        // Back in office range: reconnect and sync.
        await sideNav(page).getByRole('link', { name: 'Home' }).click();
        await page
          .getByRole('region', { name: 'This device' })
          .getByRole('link', { name: 'Server connection' })
          .click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Server connection' }),
        ).toBeVisible();
        await page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
        await page.getByRole('button', { name: 'Save and connect' }).click();
        await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
        await expect(page.getByRole('region', { name: 'This device' })).not.toContainText(
          'queued to sync',
        );
        await expect(page.getByRole('banner')).not.toContainText('Working offline');
        await expect(page.getByRole('banner')).not.toContainText('pending change');

        // Server now holds the synced attendance with the device-assigned ids.
        await expect
          .poll(async () => {
            const res = await ownerApi.get(`/api/c/${s.company.id}/projects/${s.project.id}`);
            return ((await res.json()) as ProjectDetail).attendance.length;
          })
          .toBe(2);
        const synced = (await (
          await ownerApi.get(`/api/c/${s.company.id}/projects/${s.project.id}`)
        ).json()) as ProjectDetail;
        const column = synced.attendance.find((r) => r.activity === 'Column reinforcement')!;
        expect(column.contractorId).toBe(s.gangA.id);
        expect(column.workers).toBe(12);
        expect(column.hoursCenti).toBe(9_600);

        // Record one more online from the office, then check combined totals on the desktop.
        const onlineRes = await ownerApi.post(
          `/api/c/${s.company.id}/projects/${s.project.id}/attendance`,
          {
            data: {
              siteId: s.project.sites.find((x) => x.name === 'South Wing')!.id,
              contractorId: s.gangA.id,
              workDate: column.workDate,
              activity: 'Curing',
              workers: 3,
              hoursCenti: 2_400,
            },
          },
        );
        expect(onlineRes.status(), await onlineRes.text()).toBe(201);

        await openProject(page, s.company, s.project);
        const online = page.getByRole('region', { name: 'Labour attendance' });
        const byContractor = online.getByRole('table', { name: 'Attendance by contractor' });
        await expectTotalsRow(byContractor, partyLabel(s.gangA), 2, 15, '120');
        await expectTotalsRow(byContractor, partyLabel(s.gangB), 1, 5, '37.5');
        await expectTotalsRow(byContractor, 'Total', 3, 20, '157.5');
        const bySite = online.getByRole('table', { name: 'Attendance by site' });
        await expectTotalsRow(bySite, s.north, 1, 12, '96');
        await expectTotalsRow(bySite, s.south, 2, 8, '61.5');
      } finally {
        await desktop.close();
      }
    } finally {
      await ownerApi.dispose();
      await pmApi.dispose();
    }
  });
});
