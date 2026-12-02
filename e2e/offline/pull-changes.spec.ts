import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  CLIENT_HEADER,
  DEVICE_ID_HEADER,
  DEVICE_TOKEN_HEADER,
  type DesktopBridge,
} from '@ledgerworks/core';
import {
  formatIsoDate,
  formatPaise,
  type Bill,
  type Company,
  type Ledger,
  type ManagedUser,
  type Party,
  type Project,
  type SyncChangesResponse,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';
import { openCompanySection, openHome, signInUi } from '../support/ui';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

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

async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page
    .getByRole(
      'option',
      typeof option === 'string' ? { name: option, exact: true } : { name: option },
    )
    .click();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

async function runPullChangesJourney(
  playwright: PlaywrightWorkerArgs['playwright'],
  webPage: Page,
) {
  const digits = randomDigits(4);
  const owner = createUser('pull-owner', { owner: true });
  const accountant = createUser('pull-acc');
  const manager = createUser('pull-pm');

  const ownerApi = await loginApi(playwright, owner);
  const accountantApi = await loginApi(playwright, accountant);

  try {
    // 1. Seed Permitted Co (with Allowed & Restricted projects) and Forbidden Co.
    const permittedCo: Company = await createCompanyViaApi(
      ownerApi,
      `Krishna Bridgeworks ${digits}`,
    );
    const forbiddenCo: Company = await createCompanyViaApi(
      ownerApi,
      `Forbidden Dredging ${digits}`,
    );

    grantCompany(accountant.email, permittedCo.code, 'accountant');
    grantCompany(manager.email, permittedCo.code, 'project_manager');

    const permittedLedgerRes = await ownerApi.post(`/api/c/${permittedCo.id}/ledgers`, {
      data: { name: `Elastomeric Bridge Bearings ${digits}`, nature: 'expense' },
    });
    expect(permittedLedgerRes.status(), await permittedLedgerRes.text()).toBe(201);
    const permittedLedger = (await permittedLedgerRes.json()) as Ledger;

    const forbiddenLedgerRes = await ownerApi.post(`/api/c/${forbiddenCo.id}/ledgers`, {
      data: { name: `Cutter Suction Charter ${digits}`, nature: 'expense' },
    });
    expect(forbiddenLedgerRes.status(), await forbiddenLedgerRes.text()).toBe(201);
    const forbiddenLedger = (await forbiddenLedgerRes.json()) as Ledger;

    const projAllowedRes = await ownerApi.post(`/api/c/${permittedCo.id}/projects`, {
      data: { code: `ALW-${digits}`, name: `Proj Allowed Viaduct ${digits}` },
    });
    expect(projAllowedRes.status(), await projAllowedRes.text()).toBe(201);
    const projAllowed = (await projAllowedRes.json()) as Project;

    const projRestrictedRes = await ownerApi.post(`/api/c/${permittedCo.id}/projects`, {
      data: { code: `RST-${digits}`, name: `Proj Restricted Tunnel ${digits}` },
    });
    expect(projRestrictedRes.status(), await projRestrictedRes.text()).toBe(201);
    const projRestricted = (await projRestrictedRes.json()) as Project;

    // Assign Project Manager strictly to `projAllowed` (never `projRestricted`).
    const allUsers = (await (await ownerApi.get('/api/users')).json()) as ManagedUser[];
    const managerUser = allUsers.find((candidate) => candidate.email === manager.email)!;
    const assignRes = await ownerApi.put(
      `/api/c/${permittedCo.id}/projects/${projAllowed.id}/members`,
      { data: { userId: managerUser.id } },
    );
    expect(assignRes.status(), await assignRes.text()).toBe(200);

    // 2. Launch Accountant's Desktop, approve device, and run initial bootstrap sync.
    const accProfileDir = newProfileDir();
    let accDesktop = await launchDesktop(playwright, { profileDir: accProfileDir });
    let accDeviceId = '';
    let seqBefore = 0;

    try {
      await signInUi(accDesktop.page, accountant);
      await openHome(accDesktop.page);
      const deviceCard = accDesktop.page.getByRole('region', { name: 'This device' });
      await expect(deviceCard).toContainText('Waiting for approval');
      accDeviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

      const approveRes = await ownerApi.post(`/api/devices/${accDeviceId}/approve`, {
        data: { numberPrefix: `PA${digits}` },
      });
      expect(approveRes.status(), await approveRes.text()).toBe(200);

      await accDesktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(deviceCard).toContainText('Approved');
      await expect(deviceCard).toContainText('Offline ready');
      await expect(deviceCard).toContainText('Offline database synced (1 company cached)');

      seqBefore = Number((await deviceCard.getByLabel('Sync sequence').textContent())!.trim());
      expect(seqBefore).toBeGreaterThan(0);

      // Renderer JS must be blocked from calling `/sync/changes` directly.
      const changesBlocked = await accDesktop.page.evaluate(async () => {
        const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
        const results: boolean[] = [];
        for (const candidate of ['/sync/changes', '/sync/changes?since=0']) {
          try {
            await bridge.request({ method: 'GET', path: candidate });
            results.push(false);
          } catch {
            results.push(true);
          }
        }
        return results;
      });
      expect(changesBlocked).toEqual([true, true]);

      // Verify Forbidden Co is not listed on Accountant's Desktop.
      const companiesList = accDesktop.page.getByLabel('Your companies');
      await expect(
        companiesList.getByRole('button', { name: new RegExp(permittedCo.legalName) }),
      ).toBeVisible();
      await expect(
        companiesList.getByRole('button', { name: new RegExp(forbiddenCo.legalName) }),
      ).toHaveCount(0);

      // 3. On Web UI, create new records in BOTH Forbidden Co and Permitted Co.
      const forbiddenPartyCode = `FSUP-${digits}`;
      const forbiddenPartyName = `Forbidden Offshore Barges ${digits}`;
      const forbiddenInvoiceNo = `FORB/WEB/${digits}`;

      const permittedPartyCode = `KSUP-${digits}`;
      const permittedPartyName = `Kaveri Bridge Bearings ${digits}`;
      const permittedInvoiceNo = `KBB/WEB/${digits}`;

      await webPage.goto('/');
      await signInUi(webPage, owner);

      // 3a. Create Contact + Supplier Bill in Forbidden Co via Web UI.
      await openCompanySection(webPage, forbiddenCo, 'Contacts');
      await webPage.getByRole('button', { name: 'New contact' }).click();
      await expect(webPage.getByRole('heading', { level: 1, name: 'New contact' })).toBeVisible();
      await webPage.getByLabel('Contact code').fill(forbiddenPartyCode);
      await webPage.getByLabel('Contact name').fill(forbiddenPartyName);
      await selectOption(webPage, 'Contact type', 'Supplier');
      await webPage.getByLabel('Payment terms (days)').fill('30');
      await webPage.getByRole('button', { name: 'Create party' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: forbiddenPartyName }),
      ).toBeVisible();

      await openCompanySection(webPage, forbiddenCo, 'Purchase Bills');
      await webPage.getByRole('button', { name: 'New purchase bill' }).click();
      await chooseFrom(webPage, 'Supplier', forbiddenPartyName);
      await webPage.getByLabel('Supplier invoice number').fill(forbiddenInvoiceNo);
      await fillDate(webPage, /^Invoice date/, '2026-11-12');
      await webPage.getByLabel('Narration').fill('Confidential dredging mobilisation invoice');
      await webPage.getByLabel('Description for line 1').fill('Hopper barge charter');
      await chooseFrom(webPage, 'Ledger for line 1', forbiddenLedger.name);
      await webPage.getByLabel('Quantity for line 1').fill('1');
      await webPage.getByLabel('Rate for line 1').fill('950000');
      await selectOption(webPage, 'GST for line 1', '18%');
      await webPage.getByRole('button', { name: 'Save bill' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: `Bill ${forbiddenInvoiceNo}` }),
      ).toBeVisible();

      // 3b. Create Contact + Supplier Bill in Permitted Co via Web UI.
      await openCompanySection(webPage, permittedCo, 'Contacts');
      await webPage.getByRole('button', { name: 'New contact' }).click();
      await expect(webPage.getByRole('heading', { level: 1, name: 'New contact' })).toBeVisible();
      await webPage.getByLabel('Contact code').fill(permittedPartyCode);
      await webPage.getByLabel('Contact name').fill(permittedPartyName);
      await selectOption(webPage, 'Contact type', 'Supplier');
      await webPage.getByLabel('Contact person').fill('ganesh hegde');
      await webPage.getByLabel('Payment terms (days)').fill('30');
      await webPage.getByRole('button', { name: 'Create party' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: permittedPartyName }),
      ).toBeVisible();

      await openCompanySection(webPage, permittedCo, 'Purchase Bills');
      await webPage.getByRole('button', { name: 'New purchase bill' }).click();
      await chooseFrom(webPage, 'Supplier', permittedPartyName);
      await webPage.getByLabel('Supplier invoice number').fill(permittedInvoiceNo);
      await fillDate(webPage, /^Invoice date/, '2026-11-12');
      await webPage.getByLabel('Narration').fill('POT-PTFE bearings delivered to Pier P14');
      await webPage.getByLabel('Description for line 1').fill('POT-PTFE Spherical Bearing 600 MT');
      await chooseFrom(webPage, 'Ledger for line 1', permittedLedger.name);
      await webPage.getByLabel('Quantity for line 1').fill('4');
      await webPage.getByLabel('Rate for line 1').fill('85000');
      await selectOption(webPage, 'GST for line 1', '18%');
      await selectOption(webPage, 'Project for line 1', new RegExp(projAllowed.name));
      await expect(
        webPage.getByRole('region', { name: 'Bill totals' }).getByLabel('Bill total'),
      ).toHaveText(money(401_200));
      await webPage.getByRole('button', { name: 'Save bill' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: `Bill ${permittedInvoiceNo}` }),
      ).toBeVisible();

      // 4. Verify server-side incremental `/sync/changes` wire payload directly for Accountant's device:
      //    - Permitted Co changes arrive since `seqBefore`
      //    - Forbidden Co is rejected into `removedCompanyIds` if probed, with ZERO records leaked!
      const storedAccDevice = JSON.parse(
        readFileSync(path.join(accProfileDir, 'device.json'), 'utf8'),
      ) as { id: string; token: string };
      const wireChangesRes = await accountantApi.get(
        `/api/sync/changes?since=${seqBefore}&knownCompanies=${permittedCo.id},${forbiddenCo.id}`,
        {
          headers: {
            [CLIENT_HEADER]: 'desktop',
            [DEVICE_ID_HEADER]: storedAccDevice.id,
            [DEVICE_TOKEN_HEADER]: storedAccDevice.token,
          },
        },
      );
      expect(wireChangesRes.status(), await wireChangesRes.text()).toBe(200);
      const wireChanges = (await wireChangesRes.json()) as SyncChangesResponse;
      expect(wireChanges.serverSeq).toBeGreaterThan(seqBefore);
      expect(wireChanges.removedCompanyIds).toEqual([forbiddenCo.id]);
      expect(wireChanges.addedCompanies).toEqual([]);
      expect(wireChanges.changes.every((item) => item.companyId === permittedCo.id)).toBe(true);
      expect(
        wireChanges.changes.some(
          (item) =>
            item.collection === 'parties' &&
            item.op === 'upsert' &&
            (item.record as Party).name === permittedPartyName,
        ),
      ).toBe(true);
      expect(
        wireChanges.changes.some(
          (item) =>
            item.collection === 'bills' &&
            item.op === 'upsert' &&
            (item.record as Bill).supplierInvoiceNumber === permittedInvoiceNo,
        ),
      ).toBe(true);
      expect(JSON.stringify(wireChanges)).not.toContain(forbiddenInvoiceNo);
      expect(JSON.stringify(wireChanges)).not.toContain(forbiddenPartyName);

      // 5. Trigger incremental sync on Accountant's Desktop via UI (`Sync now`) and verify sequence advances.
      await deviceCard.getByRole('button', { name: 'Sync now' }).click();
      await expect(deviceCard.getByRole('button', { name: 'Sync now' })).toBeEnabled();
      await expect
        .poll(async () =>
          Number((await deviceCard.getByLabel('Sync sequence').textContent())!.trim()),
        )
        .toBeGreaterThan(seqBefore);
      await expect(deviceCard).toContainText('Offline database synced (1 company cached)');
    } finally {
      await accDesktop.close();
    }

    // 6. Relaunch Accountant's Desktop OFFLINE and verify Web-created Permitted Co records appear
    //    while Forbidden Co never arrived in UI, IPC, or SQLite on disk.
    accDesktop = await launchDesktop(playwright, {
      profileDir: accProfileDir,
      servers: { lan: UNREACHABLE_LAN, tailscale: '' },
    });
    try {
      const { page } = accDesktop;
      const permittedPartyName = `Kaveri Bridge Bearings ${digits}`;
      const permittedInvoiceNo = `KBB/WEB/${digits}`;
      const forbiddenPartyName = `Forbidden Offshore Barges ${digits}`;
      const forbiddenInvoiceNo = `FORB/WEB/${digits}`;

      await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
        'Working offline — server unreachable',
      );
      await signInUi(page, accountant);
      await openHome(page);

      const companiesList = page.getByLabel('Your companies');
      await expect(
        companiesList.getByRole('button', { name: new RegExp(permittedCo.legalName) }),
      ).toBeVisible();
      await expect(
        companiesList.getByRole('button', { name: new RegExp(forbiddenCo.legalName) }),
      ).toHaveCount(0);

      await companiesList.getByRole('button', { name: new RegExp(permittedCo.legalName) }).click();
      await expect(page).toHaveURL(new RegExp(`/c/${permittedCo.id}/`));
      await expect(page.getByRole('banner')).toContainText('Working offline');

      // Check Web-created Contact offline on Desktop.
      await openCompanySection(page, permittedCo, 'Contacts');
      const partiesGrid = page.getByRole('grid', { name: 'Contacts' });
      await expect(
        partiesGrid.getByRole('row').filter({ hasText: permittedPartyName }),
      ).toHaveCount(1);
      await expect(
        partiesGrid.getByRole('row').filter({ hasText: forbiddenPartyName }),
      ).toHaveCount(0);

      // Check Web-created Supplier Bill offline on Desktop.
      await openCompanySection(page, permittedCo, 'Purchase Bills');
      const billsGrid = page.getByRole('grid', { name: 'Bills' });
      const desktopBillRow = billsGrid.getByRole('row').filter({ hasText: permittedInvoiceNo });
      await expect(desktopBillRow).toHaveCount(1);
      await expect(desktopBillRow).toContainText(permittedPartyName);
      await expect(desktopBillRow).toContainText(money(401_200));
      await expect(billsGrid.getByRole('row').filter({ hasText: forbiddenInvoiceNo })).toHaveCount(
        0,
      );

      await desktopBillRow.click();
      await expect(
        page.getByRole('heading', { level: 1, name: `Bill ${permittedInvoiceNo}` }),
      ).toBeVisible();
      await expect(page.getByLabel('Invoice date', { exact: true })).toHaveText(
        formatIsoDate('2026-11-12'),
      );
      await expect(
        page.getByRole('table', { name: 'Bill lines' }).getByRole('row', {
          name: /POT-PTFE Spherical Bearing 600 MT/,
        }),
      ).toContainText(money(340_000));

      // Direct offline IPC request to Forbidden Co must return 403 FORBIDDEN.
      const forbiddenIpcStatus = await page.evaluate(async (companyId) => {
        const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
        const res = await bridge.request({ method: 'GET', path: `/c/${companyId}/bills` });
        return res.status;
      }, forbiddenCo.id);
      expect(forbiddenIpcStatus).toBe(403);

      // Raw SQLite files on disk must contain zero plaintext for either company.
      for (const file of readdirSync(accProfileDir).filter((name) =>
        name.startsWith('offline.db'),
      )) {
        const raw = readFileSync(path.join(accProfileDir, file)).toString('utf8');
        expect(raw).not.toContain(permittedInvoiceNo);
        expect(raw).not.toContain(forbiddenInvoiceNo);
        expect(raw).not.toContain(forbiddenCo.legalName);
      }
    } finally {
      await accDesktop.close();
    }

    // 7. Project-scoped incremental sync journey:
    //    Project Manager assigned ONLY to `projAllowed` bootstraps Desktop, then incremental changes
    //    occur on both `projAllowed` and `projRestricted`. After `Sync now`, PM receives ONLY `projAllowed`!
    const pmProfileDir = newProfileDir();
    let pmDesktop = await launchDesktop(playwright, { profileDir: pmProfileDir });
    let pmSeqBefore = 0;
    const allowedIncInvoiceNo = `ALLOW/INC/${digits}`;
    const restrictedIncInvoiceNo = `RESTR/INC/${digits}`;
    const unassignedProjName = `Proj Unassigned Spur ${digits}`;
    let restrictedBillId = '';

    try {
      await signInUi(pmDesktop.page, manager);
      await openHome(pmDesktop.page);
      const pmDeviceCard = pmDesktop.page.getByRole('region', { name: 'This device' });
      await expect(pmDeviceCard).toContainText('Waiting for approval');
      const pmDeviceId = (await pmDeviceCard.getByLabel('Device ID').textContent())!.trim();

      const approvePmRes = await ownerApi.post(`/api/devices/${pmDeviceId}/approve`, {
        data: { numberPrefix: `PM${digits}` },
      });
      expect(approvePmRes.status(), await approvePmRes.text()).toBe(200);

      await pmDesktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(pmDeviceCard).toContainText('Approved');
      await expect(pmDeviceCard).toContainText('Offline ready');
      pmSeqBefore = Number((await pmDeviceCard.getByLabel('Sync sequence').textContent())!.trim());
      expect(pmSeqBefore).toBeGreaterThan(0);

      // Look up Kaveri Bridge Bearings party ID to create incremental bills on Allowed & Restricted projects.
      const partiesRes = await accountantApi.get(`/api/c/${permittedCo.id}/parties`);
      const permittedParty = ((await partiesRes.json()) as Party[]).find((p) =>
        p.name.includes(`Kaveri Bridge Bearings ${digits}`),
      )!;

      const allowedBillRes = await accountantApi.post(`/api/c/${permittedCo.id}/bills`, {
        data: {
          partyId: permittedParty.id,
          supplierInvoiceNumber: allowedIncInvoiceNo,
          invoiceDate: '2026-11-13',
          dueDate: '2026-12-13',
          narration: 'Allowed viaduct expansion joints',
          lines: [
            {
              description: 'Modular strip seal expansion joint',
              ledgerId: permittedLedger.id,
              quantityMilli: 2_000,
              ratePaise: rupees(45_000),
              taxRate: 18,
              projectId: projAllowed.id,
              siteId: null,
            },
          ],
        },
      });
      expect(allowedBillRes.status(), await allowedBillRes.text()).toBe(201);

      const restrictedBillRes = await accountantApi.post(`/api/c/${permittedCo.id}/bills`, {
        data: {
          partyId: permittedParty.id,
          supplierInvoiceNumber: restrictedIncInvoiceNo,
          invoiceDate: '2026-11-13',
          dueDate: '2026-12-13',
          narration: 'Restricted tunnel rockbolts',
          lines: [
            {
              description: 'Swellex rockbolts 4m',
              ledgerId: permittedLedger.id,
              quantityMilli: 10_000,
              ratePaise: rupees(12_000),
              taxRate: 18,
              projectId: projRestricted.id,
              siteId: null,
            },
          ],
        },
      });
      expect(restrictedBillRes.status(), await restrictedBillRes.text()).toBe(201);
      restrictedBillId = ((await restrictedBillRes.json()) as Bill).id;

      const unassignedProjRes = await ownerApi.post(`/api/c/${permittedCo.id}/projects`, {
        data: { code: `UNA-${digits}`, name: unassignedProjName },
      });
      expect(unassignedProjRes.status(), await unassignedProjRes.text()).toBe(201);

      // Trigger incremental sync on PM's Desktop.
      await pmDeviceCard.getByRole('button', { name: 'Sync now' }).click();
      await expect(pmDeviceCard.getByRole('button', { name: 'Sync now' })).toBeEnabled();
      await expect
        .poll(async () =>
          Number((await pmDeviceCard.getByLabel('Sync sequence').textContent())!.trim()),
        )
        .toBeGreaterThan(pmSeqBefore);
    } finally {
      await pmDesktop.close();
    }

    // 8. Relaunch PM's Desktop OFFLINE and verify project-scoped isolation!
    pmDesktop = await launchDesktop(playwright, {
      profileDir: pmProfileDir,
      servers: { lan: UNREACHABLE_LAN, tailscale: '' },
    });
    try {
      const { page } = pmDesktop;
      await signInUi(page, manager);

      // Check Projects offline: ONLY `projAllowed` appears.
      await openCompanySection(page, permittedCo, 'Projects');
      await expect(page.getByText('You see only the projects you are assigned to.')).toBeVisible();
      const projGrid = page.getByRole('grid', { name: 'Projects' });
      await expect(projGrid.getByRole('row').filter({ hasText: projAllowed.name })).toHaveCount(1);
      await expect(projGrid.getByRole('row').filter({ hasText: projRestricted.name })).toHaveCount(
        0,
      );
      await expect(projGrid.getByRole('row').filter({ hasText: unassignedProjName })).toHaveCount(
        0,
      );

      // Check Purchase Bills offline (`Purchases` sidebar link is hidden for PMs in Phase 9, so open route directly):
      // `allowedIncInvoiceNo` arrived, `restrictedIncInvoiceNo` NEVER arrived!
      await page.evaluate((companyId) => {
        window.location.hash = `#/c/${companyId}/bills`;
      }, permittedCo.id);
      await expect(page.getByRole('heading', { level: 1, name: 'Purchase Bills' })).toBeVisible();
      const pmBillsGrid = page.getByRole('grid', { name: 'Bills' });
      await expect(
        pmBillsGrid.getByRole('row').filter({ hasText: allowedIncInvoiceNo }),
      ).toHaveCount(1);
      await expect(
        pmBillsGrid.getByRole('row').filter({ hasText: restrictedIncInvoiceNo }),
      ).toHaveCount(0);

      // Direct offline IPC lookup for restricted bill ID and restricted project ID must not return data.
      const pmRestrictedStatuses = await page.evaluate(
        async ({ companyId, billId, projectId }) => {
          const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
          const billRes = await bridge.request({
            method: 'GET',
            path: `/c/${companyId}/bills/${billId}`,
          });
          const projRes = await bridge.request({
            method: 'GET',
            path: `/c/${companyId}/projects/${projectId}`,
          });
          return { billStatus: billRes.status, projStatus: projRes.status };
        },
        {
          companyId: permittedCo.id,
          billId: restrictedBillId,
          projectId: projRestricted.id,
        },
      );
      expect(pmRestrictedStatuses.billStatus).toBe(404);
      expect(pmRestrictedStatuses.projStatus).toBe(404);
    } finally {
      await pmDesktop.close();
    }
  } finally {
    await ownerApi.dispose();
    await accountantApi.dispose();
  }
}

test.describe('F3.03 Change download scoped by permission (desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop-led incremental sync pull journey.');
  test.slow();

  test('pulls web-created records incrementally for permitted companies and projects while excluding non-permitted records', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const browser = await playwright.chromium.launch({ headless });
    const webPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    try {
      await runPullChangesJourney(playwright, webPage);
    } finally {
      await browser.close();
    }
  });
});

test.describe('F3.03 Change download scoped by permission (web)', () => {
  test.skip(({ target }) => target !== 'web', 'Web-led incremental sync pull journey.');
  test.slow();

  test('syncs web-created records to desktop for permitted companies and projects only', async ({
    appPage,
    playwright,
  }) => {
    await runPullChangesJourney(playwright, appPage);
  });
});
