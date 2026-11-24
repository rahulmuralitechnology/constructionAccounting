import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import type { DesktopBridge } from '@ledgerworks/core';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BillSummary,
  type Company,
  type Ledger,
  type Party,
  type SyncStatus,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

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

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function getSyncStatus(page: Page): Promise<SyncStatus> {
  return page.evaluate(async () => {
    const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
    const res = await bridge.request({ method: 'GET', path: '/sync/status' });
    return res.body as SyncStatus;
  });
}

function deviceRow(adminPage: Page, deviceId: string) {
  return adminPage
    .getByRole('grid', { name: 'Devices' })
    .getByRole('row')
    .filter({ hasText: deviceId.slice(0, 8) });
}

async function approveDeviceOnWeb(adminPage: Page, deviceId: string, prefix: string) {
  const row = deviceRow(adminPage, deviceId);
  await expect(row).toContainText('Waiting for approval');
  await row.getByRole('button', { name: /^Approve/ }).click();
  const dialog = adminPage.getByRole('dialog', { name: /^Approve/ });
  await dialog.getByLabel(/^Number prefix/).fill(prefix);
  await dialog.getByRole('button', { name: 'Approve device' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('Approved');
  await expect(row).toContainText(prefix);
}

async function deregisterDeviceOnWeb(adminPage: Page, deviceId: string) {
  const row = deviceRow(adminPage, deviceId);
  await row.getByRole('button', { name: /^De-register/ }).click();
  const dialog = adminPage.getByRole('dialog', { name: /^De-register/ });
  await expect(dialog).toContainText('permanently wipes all cached company data');
  await dialog.getByRole('button', { name: 'De-register device' }).click();
  await expect(dialog).toBeHidden();
  await expect(row).toContainText('De-registered · Wipe pending');
}

async function runRemoteWipeJourney(playwright: PlaywrightWorkerArgs['playwright'], webPage: Page) {
  const owner = createUser('wipe-owner', { owner: true });
  const companyAdmin = createUser('wipe-admin');
  const accountant = createUser('wipe-acc');
  const prefix1 = `W1${randomDigits(3)}`;
  const prefix2 = `W2${randomDigits(3)}`;
  const today = todayInIndia();
  const seededBillNo = `VPW/26-27/${randomDigits(4)}`;
  const unsyncedOfflineBillNo = `OFF-WIPE-${randomDigits(4)}`;

  const ownerApi = await loginApi(playwright, owner);
  const accountantApi = await loginApi(playwright, accountant);

  try {
    // 1. Seed a company with sensitive records and grant roles to Company Admin and Accountant.
    const company: Company = await createCompanyViaApi(ownerApi, 'Vindhya Prestressing');
    grantCompany(companyAdmin.email, company.code, 'company_admin');
    grantCompany(accountant.email, company.code, 'accountant');

    const steelRes = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `HT Prestressing Strands ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(steelRes.status(), await steelRes.text()).toBe(201);
    const steelLedger = (await steelRes.json()) as Ledger;

    const supplierRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-VPW',
        name: 'Vindhya Wire & Strand Works',
        type: 'supplier',
        stateCode: '27',
        paymentTermsDays: 30,
      },
    });
    expect(supplierRes.status(), await supplierRes.text()).toBe(201);
    const supplier = (await supplierRes.json()) as Party;

    const seededBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: seededBillNo,
        invoiceDate: today,
        dueDate: today,
        narration: 'Prestressing strand coil lot 14',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: '15.2mm low-relaxation strand',
            ledgerId: steelLedger.id,
            quantityMilli: 1_000,
            ratePaise: 450_000,
            taxRate: 0,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(seededBillRes.status(), await seededBillRes.text()).toBe(201);

    // 2. Launch Desktop, sign in, approve the device via Company Admin on Web, and sync offline DB.
    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    let deviceId1 = '';
    let deviceId2 = '';

    try {
      await signIn(desktop.page, accountant);
      const thisDeviceCard = () => desktop.page.getByRole('region', { name: 'This device' });
      await expect(thisDeviceCard()).toContainText('Waiting for approval');
      deviceId1 = (await thisDeviceCard().getByLabel('Device ID').textContent())!.trim();
      expect(deviceId1).toMatch(/^[0-9a-f-]{36}$/);

      // Company Admin signs in on Web and opens Devices.
      await webPage.goto('/');
      await signIn(webPage, companyAdmin);
      await webPage.getByRole('button', { name: 'Devices', exact: true }).click();
      await expect(webPage.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();
      await approveDeviceOnWeb(webPage, deviceId1, prefix1);

      await desktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(thisDeviceCard()).toContainText('Approved');
      await expect(thisDeviceCard()).toContainText('Offline ready');
      await expect(thisDeviceCard()).toContainText('Offline database synced (1 company cached)');
      await expect(thisDeviceCard().getByLabel('Number prefix')).toHaveText(prefix1);

      // 3. Disconnect Desktop and work offline (view cached records + queue an offline draft bill).
      await thisDeviceCard().getByRole('link', { name: 'Server connection' }).click();
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Server connection' }),
      ).toBeVisible();
      await desktop.page.getByLabel('Office network (LAN) address').fill(UNREACHABLE_LAN);
      await desktop.page.getByRole('button', { name: 'Save and connect' }).click();
      await desktop.page.getByRole('button', { name: 'Work offline' }).click();

      await expect(desktop.page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
      await expect(desktop.page.getByRole('banner')).toContainText('Working offline');

      await desktop.page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: new RegExp(company.legalName) })
        .click();
      const sideNav = desktop.page.getByRole('navigation', { name: 'Side navigation' });
      await sideNav.getByRole('link', { name: 'Supplier bills' }).click();
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Supplier bills' }),
      ).toBeVisible();
      await expect(desktop.page.getByText(seededBillNo)).toBeVisible();

      await desktop.page.getByRole('button', { name: 'New bill' }).click();
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'New supplier bill' }),
      ).toBeVisible();
      await chooseFrom(desktop.page, 'Supplier', 'Vindhya Wire');
      await desktop.page.getByLabel('Supplier invoice number').fill(unsyncedOfflineBillNo);
      await fillDate(desktop.page, /^Invoice date/, today);
      await desktop.page.getByLabel('Narration').fill('Unsynced draft before remote wipe');
      await desktop.page.getByLabel('Description for line 1').fill('Anchorages & wedges');
      await chooseFrom(desktop.page, 'Ledger for line 1', steelLedger.name);
      await desktop.page.getByLabel('Quantity for line 1').fill('1');
      await desktop.page.getByLabel('Rate for line 1').fill('2500');
      await desktop.page.getByRole('button', { name: 'Save bill' }).click();

      await expect(
        desktop.page.getByRole('heading', { level: 1, name: `Bill ${unsyncedOfflineBillNo}` }),
      ).toBeVisible();
      await expect(desktop.page.getByRole('banner')).toContainText('1 pending change');

      // 4. While Desktop is offline, Company Admin de-registers the device on Web.
      await deregisterDeviceOnWeb(webPage, deviceId1);

      // 5. Reconnect Desktop while running -> wipes local DB, drops session & outbox, shows Device registration screen!
      await sideNav.getByRole('link', { name: 'Home' }).click();
      await thisDeviceCard().getByRole('link', { name: 'Server connection' }).click();
      await desktop.page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
      await desktop.page.getByRole('button', { name: 'Save and connect' }).click();

      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Device registration' }),
      ).toBeVisible();
      await expect(desktop.page.getByRole('alert')).toContainText(
        'This device was de-registered by an administrator and its local offline database has been wiped.',
      );
      deviceId2 = (await desktop.page.getByLabel('Device ID').textContent())!.trim();
      expect(deviceId2).toMatch(/^[0-9a-f-]{36}$/);
      expect(deviceId2).not.toBe(deviceId1);

      const wipedSyncStatus = await getSyncStatus(desktop.page);
      expect(wipedSyncStatus.offlineReady).toBe(false);
      expect(wipedSyncStatus.companiesCount).toBe(0);
      expect(wipedSyncStatus.pendingCount).toBe(0);
      expect(wipedSyncStatus.wipedByAdmin).toBe(true);

      // Queued offline draft was wiped locally and NEVER pushed to the server.
      const serverBillsRes = await ownerApi.get(`/api/c/${company.id}/bills`);
      expect(serverBillsRes.status()).toBe(200);
      const serverBills = (await serverBillsRes.json()) as BillSummary[];
      expect(serverBills.some((b) => b.supplierInvoiceNumber === unsyncedOfflineBillNo)).toBe(
        false,
      );
      expect(serverBills.some((b) => b.supplierInvoiceNumber === seededBillNo)).toBe(true);

      // Web Devices table reflects wipe acknowledgement.
      await webPage.reload();
      await expect(deviceRow(webPage, deviceId1)).toContainText('De-registered · Wiped');

      // Disconnecting network after wipe must NOT allow offline login with the previously cached user.
      await desktop.page.getByRole('button', { name: 'Change server' }).click();
      await desktop.page.getByLabel('Office network (LAN) address').fill(UNREACHABLE_LAN);
      await desktop.page.getByRole('button', { name: 'Save and connect' }).click();
      await expect(desktop.page.getByRole('button', { name: 'Work offline' })).toHaveCount(0);
      await desktop.page.getByRole('button', { name: 'Back to device registration' }).click();
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Device registration' }),
      ).toBeVisible();
      await desktop.page.getByLabel('Email').fill(accountant.email);
      await desktop.page.getByLabel('Password').fill(accountant.password);
      await desktop.page.getByRole('button', { name: 'Sign in to register device' }).click();
      await expect(desktop.page.getByRole('alert').last()).toContainText(
        'Offline sign-in is unavailable because local data was wiped.',
      );
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Device registration' }),
      ).toBeVisible();

      // 6. Reconnect and re-register the wiped installation as a clean new device, approve & sync, then close app.
      await desktop.page.getByRole('button', { name: 'Change server' }).click();
      await desktop.page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
      await desktop.page.getByRole('button', { name: 'Save and connect' }).click();
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Device registration' }),
      ).toBeVisible();

      await desktop.page.getByLabel('Email').fill(accountant.email);
      await desktop.page.getByLabel('Password').fill(accountant.password);
      await desktop.page.getByRole('button', { name: 'Sign in to register device' }).click();
      await expect(desktop.page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
      await expect(thisDeviceCard()).toContainText('Waiting for approval');
      await expect(thisDeviceCard().getByLabel('Device ID')).toHaveText(deviceId2);

      await webPage.reload();
      await approveDeviceOnWeb(webPage, deviceId2, prefix2);

      await desktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(thisDeviceCard()).toContainText('Approved');
      await expect(thisDeviceCard()).toContainText('Offline ready');
      await expect(thisDeviceCard()).toContainText('Offline database synced (1 company cached)');
      await expect(thisDeviceCard().getByLabel('Number prefix')).toHaveText(prefix2);
    } finally {
      await desktop.close();
    }

    // 7. Wipe on next start: while Desktop is closed, Admin de-registers deviceId2 on Web.
    await deregisterDeviceOnWeb(webPage, deviceId2);

    // Relaunch Desktop -> wipes local database immediately on startup and opens on Device registration screen!
    desktop = await launchDesktop(playwright, { profileDir });
    try {
      await expect(
        desktop.page.getByRole('heading', { level: 1, name: 'Device registration' }),
      ).toBeVisible();
      await expect(desktop.page.getByRole('alert')).toContainText(
        'This device was de-registered by an administrator and its local offline database has been wiped.',
      );
      const deviceId3 = (await desktop.page.getByLabel('Device ID').textContent())!.trim();
      expect(deviceId3).toMatch(/^[0-9a-f-]{36}$/);
      expect(deviceId3).not.toBe(deviceId2);
      expect(deviceId3).not.toBe(deviceId1);

      const startupWipedStatus = await getSyncStatus(desktop.page);
      expect(startupWipedStatus.offlineReady).toBe(false);
      expect(startupWipedStatus.companiesCount).toBe(0);
      expect(startupWipedStatus.pendingCount).toBe(0);
      expect(startupWipedStatus.wipedByAdmin).toBe(true);

      await webPage.reload();
      await expect(deviceRow(webPage, deviceId2)).toContainText('De-registered · Wiped');
    } finally {
      await desktop.close();
    }

    // Verify SQLite files on disk contain zero cached company/user records after wipe.
    for (const file of readdirSync(profileDir).filter((name) => name.startsWith('offline.db'))) {
      const raw = readFileSync(path.join(profileDir, file)).toString('utf8');
      expect(raw).not.toContain(company.legalName);
      expect(raw).not.toContain(seededBillNo);
      expect(raw).not.toContain(unsyncedOfflineBillNo);
      expect(raw).not.toContain(accountant.email);
    }
  } finally {
    await ownerApi.dispose();
    await accountantApi.dispose();
  }
}

test.describe('F3.08 Remote wipe on de-registration (desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop-led remote wipe journey.');

  test('wipes local database and returns to registration screen on reconnect and on next start after admin de-registration', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const browser = await playwright.chromium.launch({ headless });
    const webPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    try {
      await runRemoteWipeJourney(playwright, webPage);
    } finally {
      await browser.close();
    }
  });
});

test.describe('F3.08 Remote wipe on de-registration (web)', () => {
  test.skip(({ target }) => target !== 'web', 'Web-led remote wipe journey.');

  test('an administrator de-registers a device from the device list, triggering local wipe on reconnect and next start', async ({
    appPage,
    playwright,
  }) => {
    await runRemoteWipeJourney(playwright, appPage);
  });
});
