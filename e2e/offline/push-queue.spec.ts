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
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  generateOfflineId,
  type Company,
  type DimensionValue,
  type Ledger,
  type OutboxCommand,
  type Party,
  type Project,
  type SyncPushResponse,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

async function signIn(page: Page, user: TestUser) {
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

async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function expectDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  const sections = page.getByRole('group', { name: label }).getByRole('spinbutton');
  await expect(sections.nth(0)).toHaveText(day!);
  await expect(sections.nth(1)).toHaveText(month!);
  await expect(sections.nth(2)).toHaveText(year!);
}

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

async function runPushQueueJourney(playwright: PlaywrightWorkerArgs['playwright'], webPage: Page) {
  const owner = createUser('outbox-owner', { owner: true });
  const accountant = createUser('outbox-acc');
  const prefix = `O${randomDigits(4)}`;

  const ownerApi = await loginApi(playwright, owner);
  const accountantApi = await loginApi(playwright, accountant);

  try {
    // 1. Seed company, ledgers, project, site, and supplier.
    const company: Company = await createCompanyViaApi(ownerApi, 'Godavari Civil');
    grantCompany(accountant.email, company.code, 'accountant');

    const concreteRes = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `Concrete & Aggregates ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(concreteRes.status(), await concreteRes.text()).toBe(201);
    const concreteLedger = (await concreteRes.json()) as Ledger;

    const steelRes = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `Reinforcement Steel ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(steelRes.status(), await steelRes.text()).toBe(201);
    const steelLedger = (await steelRes.json()) as Ledger;

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: `MP7-${randomDigits(3)}`, name: 'Metro Package 7 Viaduct' },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    const project = (await projectRes.json()) as Project;

    const siteRes = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: `DPY-${randomDigits(3)}`, name: 'Depot Casting Yard' },
    });
    expect(siteRes.status(), await siteRes.text()).toBe(201);
    const site = (await siteRes.json()) as DimensionValue;

    const supplierRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-GRM',
        name: 'Godavari Ready Mix Pvt Ltd',
        type: 'supplier',
        paymentTermsDays: 30,
      },
    });
    expect(supplierRes.status(), await supplierRes.text()).toBe(201);
    const supplier = (await supplierRes.json()) as Party;

    // 2. Launch desktop online, sign in, approve installation, and download initial bootstrap.
    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    let deviceId = '';
    try {
      await signIn(desktop.page, accountant);
      const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
      await expect(deviceCard).toContainText('Waiting for approval');
      deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

      const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
        data: { numberPrefix: prefix },
      });
      expect(approveRes.status(), await approveRes.text()).toBe(200);

      await desktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(deviceCard).toContainText('Approved');
      await expect(deviceCard).toContainText('Offline ready');
      await expect(deviceCard).toContainText('Offline database synced (1 company cached)');

      // Internal `/sync/push` and `/sync/session` endpoints must never be callable from renderer JS.
      const internalBlocked = await desktop.page.evaluate(async () => {
        const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
        const blocked: boolean[] = [];
        for (const pathName of ['/sync/push', '/sync/session']) {
          try {
            await bridge.request({ method: 'POST', path: pathName, body: {} });
            blocked.push(false);
          } catch {
            blocked.push(true);
          }
        }
        return blocked;
      });
      expect(internalBlocked).toEqual([true, true]);
    } finally {
      await desktop.close();
    }

    // 3. Relaunch desktop offline, sign in offline, and create a draft supplier bill via UI.
    const offlineInvoiceNo = `GRM/OFF/2026/${randomDigits(4)}`;
    desktop = await launchDesktop(playwright, {
      profileDir,
      servers: { lan: UNREACHABLE_LAN, tailscale: '' },
    });
    try {
      const { page } = desktop;
      await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
        'Working offline — server unreachable',
      );
      await signIn(page, accountant);

      await page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: new RegExp(company.legalName) })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
      await expect(page.getByRole('banner')).toContainText('Working offline');

      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Supplier bills' })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();
      await page.getByRole('button', { name: 'New bill' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'New supplier bill' }),
      ).toBeVisible();

      await chooseFrom(page, 'Supplier', 'Godavari Ready Mix');
      await page.getByLabel('Supplier invoice number').fill(offlineInvoiceNo);
      await fillDate(page, /^Invoice date/, '2026-11-10');
      await expectDate(page, /^Due date/, '2026-12-10');
      await page.getByLabel('Narration').fill('Offline batching plant concrete and rebar supply');

      // Line 1: 40 m3 × ₹5,500 = ₹2,20,000 at 18% GST (Depot Casting Yard)
      await page.getByLabel('Description for line 1').fill('RMC M40 Pumpable Mix');
      await chooseFrom(page, 'Ledger for line 1', concreteLedger.name);
      await page.getByLabel('Quantity for line 1').fill('40');
      await page.getByLabel('Rate for line 1').fill('5500');
      await selectOption(page, 'GST for line 1', '18%');
      await selectOption(page, 'Site for line 1', /Depot Casting Yard/);
      await expect(page.getByLabel('Amount for line 1')).toHaveText(money(220_000));

      // Line 2: 2 tonnes × ₹60,000 = ₹1,20,000 at 18% GST (Metro Package 7 Viaduct)
      await page.getByRole('button', { name: 'Add line' }).click();
      await page.getByLabel('Description for line 2').fill('Fe550D TMT 16mm Coils');
      await chooseFrom(page, 'Ledger for line 2', steelLedger.name);
      await page.getByLabel('Quantity for line 2').fill('2');
      await page.getByLabel('Rate for line 2').fill('60000');
      await selectOption(page, 'GST for line 2', '18%');
      await selectOption(page, 'Project for line 2', /Metro Package 7 Viaduct/);
      await expect(page.getByLabel('Amount for line 2')).toHaveText(money(120_000));

      const formTotals = page.getByRole('region', { name: 'Bill totals' });
      await expect(formTotals.getByLabel('Amount before GST')).toHaveText(money(340_000));
      await expect(formTotals.getByLabel('GST', { exact: true })).toHaveText(money(61_200));
      await expect(formTotals.getByLabel('Bill total')).toHaveText(money(401_200));

      await page.getByRole('button', { name: 'Save bill' }).click();

      // Verify draft bill view and pending outbox indicator while still offline.
      await expect(
        page.getByRole('heading', { level: 1, name: `Bill ${offlineInvoiceNo}` }),
      ).toBeVisible();
      await expect(page.getByText('Bill created.')).toBeVisible();
      await expect(page.getByLabel('Bill status')).toHaveText('Draft');
      await expect(page.getByRole('banner')).toContainText('Working offline');
      await expect(page.getByRole('banner')).toContainText('1 pending change');

      // Confirm queued outbox payload is encrypted at rest in SQLite.
      for (const file of readdirSync(profileDir).filter((name) => name.startsWith('offline.db'))) {
        const raw = readFileSync(path.join(profileDir, file)).toString('utf8');
        expect(raw).not.toContain(offlineInvoiceNo);
        expect(raw).not.toContain('RMC M40 Pumpable Mix');
      }

      // Confirm the bill is not yet on the server while desktop is still disconnected.
      const preSyncBillsRes = await accountantApi.get(`/api/c/${company.id}/bills`);
      expect(preSyncBillsRes.status()).toBe(200);
      expect(await preSyncBillsRes.json()).toEqual([]);

      // 4. Navigate to Home -> Server connection and reconnect to the live server.
      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Home' })
        .click();
      const offlineCard = page.getByRole('region', { name: 'This device' });
      await expect(offlineCard).toContainText('1 offline change queued to sync');
      await offlineCard.getByRole('link', { name: 'Server connection' }).click();

      await expect(
        page.getByRole('heading', { level: 1, name: 'Server connection' }),
      ).toBeVisible();
      await page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
      await page.getByRole('button', { name: 'Save and connect' }).click();

      // Desktop resumes its server session, replays the outbox, and lands on Home with 0 pending.
      await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
      const onlineCard = page.getByRole('region', { name: 'This device' });
      await expect(onlineCard).toContainText('Offline ready');
      await expect(onlineCard).not.toContainText('queued to sync');
      await expect(page.getByRole('banner')).not.toContainText('Working offline');
      await expect(page.getByRole('banner')).not.toContainText('pending change');

      // 5. Open the Web app, sign in, and verify the offline-created draft bill appears on Web.
      await webPage.goto('/');
      await signIn(webPage, accountant);
      await webPage
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: company.legalName })
        .click();
      await webPage
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Supplier bills' })
        .click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: 'Supplier bills' }),
      ).toBeVisible();

      const billsGrid = webPage.getByRole('grid', { name: 'Bills' });
      const webRow = billsGrid.getByRole('row').filter({ hasText: offlineInvoiceNo });
      await expect(webRow).toHaveCount(1);
      await expect(webRow).toContainText('Godavari Ready Mix Pvt Ltd');
      await expect(webRow).toContainText(money(401_200));
      await expect(webRow).toContainText('Draft');

      await webRow.click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: `Bill ${offlineInvoiceNo}` }),
      ).toBeVisible();
      await expect(webPage.getByLabel('Bill status')).toHaveText('Draft');
      await expect(webPage.getByLabel('Supplier', { exact: true })).toHaveText(
        `SUP-GRM · ${supplier.name}`,
      );
      await expect(webPage.getByLabel('Invoice date', { exact: true })).toHaveText(
        formatIsoDate('2026-11-10'),
      );
      await expect(webPage.getByLabel('Due date', { exact: true })).toHaveText(
        formatIsoDate('2026-12-10'),
      );
      const webLines = webPage.getByRole('table', { name: 'Bill lines' });
      await expect(webLines.getByRole('row', { name: /RMC M40 Pumpable Mix/ })).toContainText(
        money(220_000),
      );
      await expect(webLines.getByRole('row', { name: /Fe550D TMT 16mm Coils/ })).toContainText(
        money(120_000),
      );
      await expect(
        webPage.getByRole('region', { name: 'Bill totals' }).getByLabel('Bill total'),
      ).toHaveText(money(401_200));

      // 6. Retrying sync (both via Desktop UI and direct commandId replay) must NOT duplicate bills.
      await onlineCard.getByRole('button', { name: 'Sync now' }).click();
      await expect(onlineCard.getByRole('button', { name: 'Sync now' })).toBeEnabled();
      await onlineCard.getByRole('button', { name: 'Sync now' }).click();
      await expect(onlineCard.getByRole('button', { name: 'Sync now' })).toBeEnabled();

      // Also exercise server-side idempotency & validation directly by replaying the exact same
      // `(deviceId, commandId)` twice and verifying an invalid command is rejected cleanly.
      const storedDevice = JSON.parse(
        readFileSync(path.join(profileDir, 'device.json'), 'utf8'),
      ) as { id: string; token: string };
      expect(storedDevice.id).toBe(deviceId);

      const authStatus = await accountantApi.get('/api/auth/session');
      const accountantId = ((await authStatus.json()) as { user: { id: string } }).user.id;

      const replayInvoiceNo = `GRM/IDEM/2026/${randomDigits(4)}`;
      const replayCommand: OutboxCommand = {
        commandId: generateOfflineId(),
        companyId: company.id,
        userId: accountantId,
        commandType: 'bill.create',
        entityId: generateOfflineId(),
        createdAt: new Date().toISOString(),
        payload: {
          partyId: supplier.id,
          supplierInvoiceNumber: replayInvoiceNo,
          invoiceDate: '2026-11-12',
          dueDate: '2026-12-12',
          narration: 'Idempotent replay verification bill',
          tdsSection: null,
          tdsRateBp: 0,
          allowDuplicate: false,
          lines: [
            {
              description: 'Admixture plasticiser drums',
              ledgerId: concreteLedger.id,
              quantityMilli: 10_000,
              ratePaise: 450_000,
              taxRate: 18,
              projectId: project.id,
              siteId: site.id,
            },
          ],
        },
      };

      const invalidCommand: OutboxCommand = {
        commandId: generateOfflineId(),
        companyId: company.id,
        userId: accountantId,
        commandType: 'bill.create',
        entityId: generateOfflineId(),
        createdAt: new Date().toISOString(),
        payload: {
          partyId: generateOfflineId(),
          supplierInvoiceNumber: 'BAD-SUPPLIER-01',
          invoiceDate: '2026-11-12',
          dueDate: '2026-12-12',
          narration: 'Missing supplier must be rejected by server validation',
          lines: [
            {
              description: 'Unreferenced supplier test',
              ledgerId: concreteLedger.id,
              quantityMilli: 1_000,
              ratePaise: 100_000,
              taxRate: 0,
            },
          ],
        },
      };

      const deviceHeaders = {
        [CLIENT_HEADER]: 'desktop',
        [DEVICE_ID_HEADER]: storedDevice.id,
        [DEVICE_TOKEN_HEADER]: storedDevice.token,
      };

      const firstPush = await accountantApi.post('/api/sync/push', {
        headers: deviceHeaders,
        data: { commands: [replayCommand, invalidCommand] },
      });
      expect(firstPush.status(), await firstPush.text()).toBe(200);
      const firstBody = (await firstPush.json()) as SyncPushResponse;
      expect(firstBody.results[0]).toMatchObject({
        commandId: replayCommand.commandId,
        entityId: replayCommand.entityId,
        status: 'applied',
        idempotent: false,
      });
      expect(firstBody.results[1]).toMatchObject({
        commandId: invalidCommand.commandId,
        status: 'rejected',
        idempotent: false,
        errorCode: 'VALIDATION_FAILED',
      });

      const secondPush = await accountantApi.post('/api/sync/push', {
        headers: deviceHeaders,
        data: { commands: [replayCommand, invalidCommand] },
      });
      expect(secondPush.status(), await secondPush.text()).toBe(200);
      const secondBody = (await secondPush.json()) as SyncPushResponse;
      expect(secondBody.results[0]).toMatchObject({
        commandId: replayCommand.commandId,
        entityId: replayCommand.entityId,
        status: 'applied',
        idempotent: true,
      });
      expect(secondBody.results[1]).toMatchObject({
        commandId: invalidCommand.commandId,
        status: 'rejected',
        idempotent: true,
        errorCode: 'VALIDATION_FAILED',
      });

      // Return to Supplier bills on Web and confirm zero duplicates exist.
      await webPage
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Supplier bills' })
        .click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: 'Supplier bills' }),
      ).toBeVisible();
      const refreshedGrid = webPage.getByRole('grid', { name: 'Bills' });
      await expect(
        refreshedGrid.getByRole('row').filter({ hasText: offlineInvoiceNo }),
      ).toHaveCount(1);
      await expect(refreshedGrid.getByRole('row').filter({ hasText: replayInvoiceNo })).toHaveCount(
        1,
      );
      await expect(
        refreshedGrid.getByRole('row').filter({ hasText: 'BAD-SUPPLIER-01' }),
      ).toHaveCount(0);

      // Sync desktop again and confirm desktop also sees both bills without duplication.
      await onlineCard.getByRole('button', { name: 'Sync now' }).click();
      await expect(onlineCard.getByRole('button', { name: 'Sync now' })).toBeEnabled();
      await page
        .getByRole('list', { name: 'Your companies' })
        .getByRole('button', { name: new RegExp(company.legalName) })
        .click();
      await page
        .getByRole('navigation', { name: 'Side navigation' })
        .getByRole('link', { name: 'Supplier bills' })
        .click();
      const desktopGrid = page.getByRole('grid', { name: 'Bills' });
      await expect(desktopGrid.getByRole('row').filter({ hasText: offlineInvoiceNo })).toHaveCount(
        1,
      );
      await expect(desktopGrid.getByRole('row').filter({ hasText: replayInvoiceNo })).toHaveCount(
        1,
      );
    } finally {
      await desktop.close();
    }
  } finally {
    await ownerApi.dispose();
    await accountantApi.dispose();
  }
}

test.describe('F3.02 Push queue (outbox) (desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop-led offline outbox journey.');

  test('creates a draft bill offline, replays it to web on reconnect, and never duplicates on retry', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const browser = await playwright.chromium.launch({ headless });
    const webPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    try {
      await runPushQueueJourney(playwright, webPage);
    } finally {
      await browser.close();
    }
  });
});

test.describe('F3.02 Push queue (outbox) (web)', () => {
  test.skip(({ target }) => target !== 'web', 'Web-led offline outbox journey.');

  test('shows an offline-created desktop draft bill on web after reconnect without duplicating on retry', async ({
    appPage,
    playwright,
  }) => {
    await runPushQueueJourney(playwright, appPage);
  });
});
