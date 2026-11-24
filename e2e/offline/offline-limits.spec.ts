import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import type { DesktopBridge } from '@ledgerworks/core';
import {
  addDays,
  DEFAULT_OFFLINE_LIMITS,
  defaultVoucherPrefix,
  EMPTY_PARTY,
  financialYearDates,
  financialYearStartFor,
  formatPaise,
  todayInIndia,
  type Bill,
  type Company,
  type Ledger,
  type OfflineTimeLimits,
  type Party,
  type SyncStatus,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';
const DAY_MS = 86_400_000;

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const offlineLimitAlert = (page: Page) => page.getByRole('alert', { name: 'Offline time limit' });

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  const emailInput = page.getByLabel('Email');
  const passwordInput = page.getByLabel('Password');
  await emailInput.fill(user.email);
  await passwordInput.fill(user.password);
  if ((await emailInput.inputValue()) !== user.email) {
    await emailInput.fill(user.email);
  }
  await expect(emailInput).toHaveValue(user.email);
  await expect(passwordInput).toHaveValue(user.password);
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

async function userIdOf(api: APIRequestContext): Promise<string> {
  const res = await api.get('/api/auth/session');
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { user: { id: string } }).user.id;
}

async function openCompanySection(page: Page, company: Company, section: string) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: new RegExp(company.legalName) })
    .click();
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

async function fillLine(
  page: Page,
  n: number,
  ledger: Ledger,
  side: 'Debit' | 'Credit',
  amount: string,
) {
  const lines = page.getByRole('table', { name: 'Voucher lines' });
  await lines.getByRole('combobox', { name: `Ledger for line ${n}` }).fill(ledger.name);
  await page.getByRole('option', { name: ledger.name, exact: true }).click();
  await lines.getByLabel(`${side} for line ${n}`).fill(amount);
}

async function bridgeRequest<T = unknown>(
  page: Page,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; body: T }> {
  return page.evaluate(
    async (req) => {
      const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
      return (await bridge.request(req)) as { status: number; body: T };
    },
    { method, path, body },
  );
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

test.describe('F3.07 Offline time limits', () => {
  test.skip(
    ({ target }) => target !== 'desktop',
    'Offline time limits run in the Electron desktop app.',
  );

  test('enforces configurable offline time limits: reminder banner at day 3, posting disabled at day 7, and read-only mode at day 14', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const owner = createUser('offlim-owner', { owner: true });
    const accountant = createUser('offlim-acc');
    const devicePrefix = `DL${randomDigits(3)}`;

    const ownerApi = await loginApi(playwright, owner);
    const accountantApi = await loginApi(playwright, accountant);
    const browser = await playwright.chromium.launch({ headless });
    const adminPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });

    try {
      // Ensure clean default offline limits at test start.
      const resetStart = await ownerApi.put('/api/devices/settings', {
        data: DEFAULT_OFFLINE_LIMITS,
      });
      expect(resetStart.status(), await resetStart.text()).toBe(200);

      // Non-owner cannot modify offline time limits.
      const forbiddenRes = await accountantApi.put('/api/devices/settings', {
        data: { reminderDays: 2, postingBlockedDays: 5, readOnlyDays: 10 },
      });
      expect(forbiddenRes.status()).toBe(403);

      // 1. Seed company, financial year(s), ledgers, supplier, and an existing draft bill.
      const company = await createCompanyViaApi(ownerApi, 'Offline Time Limits Infra');
      const today = todayInIndia();
      const baseFyStartYear = financialYearStartFor(today, 4);
      const day16FyStartYear = financialYearStartFor(addDays(today, 16), 4);
      if (day16FyStartYear !== baseFyStartYear) {
        const nextFy = financialYearDates(day16FyStartYear, 4);
        const fyRes = await ownerApi.post(`/api/c/${company.id}/financial-years`, {
          data: {
            label: `FY ${nextFy.startDate.slice(0, 4)}–${nextFy.endDate.slice(2, 4)}`,
            startDate: nextFy.startDate,
          },
        });
        expect(fyRes.status(), await fyRes.text()).toBe(201);
      }

      const accountantId = await userIdOf(accountantApi);
      const memberRes = await ownerApi.put(`/api/users/${accountantId}/memberships`, {
        data: {
          companyId: company.id,
          role: 'accountant',
          approvalLimitPaise: rupees(100_000),
        },
      });
      expect(memberRes.status(), await memberRes.text()).toBe(200);

      const createLedger = async (name: string, nature: string): Promise<Ledger> => {
        const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
          data: { name, nature },
        });
        expect(res.status(), await res.text()).toBe(201);
        return (await res.json()) as Ledger;
      };

      const siteExpense = await createLedger(`Site Camp Expense ${randomDigits(4)}`, 'expense');
      const payables = await createLedger(`Sundry Creditors ${randomDigits(4)}`, 'liability');

      const supplierRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'SUP-KON',
          name: 'Konkan Aggregates Pvt Ltd',
          type: 'supplier',
          paymentTermsDays: 30,
        },
      });
      expect(supplierRes.status(), await supplierRes.text()).toBe(201);
      const supplier = (await supplierRes.json()) as Party;

      const billInvoiceNo = `KON-${randomDigits(4)}`;
      const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: supplier.id,
          supplierInvoiceNumber: billInvoiceNo,
          invoiceDate: today,
          dueDate: addDays(today, 30),
          narration: 'Crushed 20mm aggregate supply',
          lines: [
            {
              description: '20mm crushed stone aggregate',
              ledgerId: siteExpense.id,
              quantityMilli: 10_000,
              ratePaise: rupees(950),
              taxRate: 18,
              projectId: null,
              siteId: null,
            },
          ],
          tdsSection: null,
          tdsRateBp: 0,
        },
      });
      expect(billRes.status(), await billRes.text()).toBe(201);
      const seededBill = (await billRes.json()) as Bill;

      // 2. Register desktop installation at Day 0, configure offline limits via Owner UI,
      //    approve device, and verify both custom and default (3 / 7 / 14) thresholds sync.
      const profileDir = newProfileDir();
      let lastSyncedAt = '';

      let desktop = await launchDesktop(playwright, { profileDir });
      try {
        await signIn(desktop.page, accountant);
        const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
        await expect(deviceCard).toContainText('Waiting for approval');
        const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

        // Owner opens Devices page in web UI and configures offline time limits.
        await adminPage.goto('/');
        await signIn(adminPage, owner);
        await sideNav(adminPage).getByRole('link', { name: 'Devices' }).click();
        await expect(adminPage.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();

        const reminderInput = adminPage.getByLabel('Reminder banner (days)');
        const postingInput = adminPage.getByLabel('Block offline posting (days)');
        const readOnlyInput = adminPage.getByLabel('Read-only offline mode (days)');

        await expect(reminderInput).toHaveValue('3');
        await expect(postingInput).toHaveValue('7');
        await expect(readOnlyInput).toHaveValue('14');

        // Verify threshold ordering validation in UI.
        await postingInput.fill('2');
        await adminPage.getByRole('button', { name: 'Save offline limits' }).click();
        await expect(
          adminPage.getByText('Must be greater than the reminder threshold.'),
        ).toBeVisible();

        // Save custom thresholds (4 / 8 / 15) and verify persistence.
        await reminderInput.fill('4');
        await postingInput.fill('8');
        await readOnlyInput.fill('15');
        await adminPage.getByRole('button', { name: 'Save offline limits' }).click();
        await expect(adminPage.getByText('Offline time limits saved.')).toBeVisible();

        // Approve the desktop installation on the same Devices page.
        const row = adminPage
          .getByRole('grid', { name: 'Devices' })
          .getByRole('row')
          .filter({ hasText: deviceId.slice(0, 8) });
        await row.getByRole('button', { name: /^Approve/ }).click();
        const approveDialog = adminPage.getByRole('dialog', { name: /^Approve/ });
        await approveDialog.getByLabel(/^Number prefix/).fill(devicePrefix);
        await approveDialog.getByRole('button', { name: 'Approve device' }).click();
        await expect(approveDialog).toBeHidden();

        // Desktop bootstrap picks up the custom 4 / 8 / 15 limits.
        await desktop.page.getByRole('button', { name: 'Check again' }).click();
        await expect(deviceCard).toContainText('Approved');
        await expect(deviceCard).toContainText('Offline ready');
        const customSyncStatus = await bridgeRequest<SyncStatus>(
          desktop.page,
          'GET',
          '/sync/status',
        );
        expect(customSyncStatus.status).toBe(200);
        const expectedCustomLimits: OfflineTimeLimits = {
          reminderDays: 4,
          postingBlockedDays: 8,
          readOnlyDays: 15,
        };
        expect(customSyncStatus.body.offlineLimitState.limits).toEqual(expectedCustomLimits);

        // Owner sets thresholds to 3 / 7 / 14 and Desktop incremental sync picks them up.
        await reminderInput.fill('3');
        await postingInput.fill('7');
        await readOnlyInput.fill('14');
        await adminPage.getByRole('button', { name: 'Save offline limits' }).click();
        await expect(adminPage.getByText('Offline time limits saved.')).toBeVisible();

        await deviceCard.getByRole('button', { name: 'Sync now' }).click();
        await expect
          .poll(async () => {
            const res = await bridgeRequest<SyncStatus>(desktop.page, 'GET', '/sync/status');
            return res.body.offlineLimitState.limits;
          })
          .toEqual(DEFAULT_OFFLINE_LIMITS);

        // Day 0 online: no offline time limit banner is displayed.
        await expect(offlineLimitAlert(desktop.page)).toHaveCount(0);
        const day0Status = await bridgeRequest<SyncStatus>(desktop.page, 'GET', '/sync/status');
        expect(day0Status.body.offlineLimitState.stage).toBe('normal');
        expect(day0Status.body.lastSyncedAt).toBeTruthy();
        lastSyncedAt = day0Status.body.lastSyncedAt!;
      } finally {
        await desktop.close();
      }

      const syncedMs = Date.parse(lastSyncedAt);
      const day3Now = new Date(syncedMs + 3 * DAY_MS + 60_000);
      const day7Now = new Date(syncedMs + 7 * DAY_MS + 60_000);
      const day14Now = new Date(syncedMs + 14 * DAY_MS + 60_000);

      const day3IstDate = todayInIndia(day3Now);
      const day3Fy = financialYearDates(financialYearStartFor(day3IstDate, 4), 4);
      const expectedDay3VoucherNumber = `${devicePrefix}-${defaultVoucherPrefix('journal', day3Fy.startDate, day3Fy.endDate)}0001`;
      const day3Narration = `Day 3 diesel generator hire ${randomDigits(4)}`;
      const day7DraftNarration = `Day 7 concrete pump draft ${randomDigits(4)}`;
      let day7DraftId = '';

      // 3. DAY 3 OFFLINE: Reminder banner appears at Day 3; creating and posting offline still works.
      desktop = await launchDesktop(playwright, {
        profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
        now: day3Now,
      });
      try {
        const { page } = desktop;
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );
        await signIn(page, accountant);

        await expect(page.getByRole('banner')).toContainText('Working offline');
        await expect(offlineLimitAlert(page)).toBeVisible();
        await expect(offlineLimitAlert(page)).toContainText(
          'Offline sync reminder: last synced 3 days ago. Connect to the server soon to sync your changes.',
        );

        await openCompanySection(page, company, 'Vouchers');
        await expect(page.getByRole('button', { name: 'New voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();

        await page.getByLabel('Narration').fill(day3Narration);
        await fillLine(page, 1, siteExpense, 'Debit', '15000');
        await fillLine(page, 2, payables, 'Credit', '15000');

        await expect(page.getByRole('button', { name: 'Save draft' })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(
          page.getByRole('heading', { level: 1, name: expectedDay3VoucherNumber }),
        ).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');
      } finally {
        await desktop.close();
      }

      // 4. DAY 7 OFFLINE: Posting-blocked warning banner appears; Post voucher is disabled
      //    (and rejected by LocalOfflineApi), while saving drafts still works.
      desktop = await launchDesktop(playwright, {
        profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
        now: day7Now,
      });
      try {
        const { page } = desktop;
        await signIn(page, accountant);

        await expect(offlineLimitAlert(page)).toBeVisible();
        await expect(offlineLimitAlert(page)).toContainText(
          'Offline posting disabled: last synced 7 days ago. Drafts can still be saved, but reconnect to post entries.',
        );

        await openCompanySection(page, company, 'Vouchers');
        await expect(page.getByRole('button', { name: 'New voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();

        await page.getByLabel('Narration').fill(day7DraftNarration);
        await fillLine(page, 1, siteExpense, 'Debit', '22000');
        await fillLine(page, 2, payables, 'Credit', '22000');

        // Balanced voucher has Save draft enabled, but Post voucher is disabled at Day 7!
        await expect(page.getByRole('button', { name: 'Save draft' })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();

        // On the saved draft page, Edit draft & Delete draft remain enabled, while Post voucher is disabled.
        await expect(page.getByRole('button', { name: 'Edit draft' })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Delete draft' })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

        const hashMatch = page.url().match(/\/vouchers\/([^/?#]+)/);
        expect(hashMatch?.[1]).toBeTruthy();
        day7DraftId = hashMatch![1]!;

        // Direct offline IPC attempt to post is also rejected with 403 OFFLINE_POSTING_BLOCKED.
        const blockedPost = await bridgeRequest<{ code: string; message: string }>(
          page,
          'POST',
          `/c/${company.id}/vouchers/${day7DraftId}/post`,
        );
        expect(blockedPost.status).toBe(403);
        expect(blockedPost.body.code).toBe('OFFLINE_POSTING_BLOCKED');
        expect(blockedPost.body.message).toContain('Offline posting is disabled after 7 days');
      } finally {
        await desktop.close();
      }

      // 5. DAY 14 OFFLINE: Read-only error banner appears; entire app is read-only offline
      //    while viewing existing records and reports still works; reconnecting & syncing restores normal access.
      desktop = await launchDesktop(playwright, {
        profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
        now: day14Now,
      });
      try {
        const { page } = desktop;
        await signIn(page, accountant);

        await expect(offlineLimitAlert(page)).toBeVisible();
        await expect(offlineLimitAlert(page)).toContainText(
          'Read-only offline mode: last synced 14 days ago. Reconnect and sync to create or edit records.',
        );

        // Vouchers: existing records remain readable, New voucher & draft edit/delete/post are disabled.
        await openCompanySection(page, company, 'Vouchers');
        await expect(page.getByRole('button', { name: 'New voucher' })).toBeDisabled();
        const vouchersGrid = page.getByRole('grid', { name: 'Vouchers' });
        await expect(
          vouchersGrid.getByRole('row', { name: new RegExp(expectedDay3VoucherNumber) }),
        ).toBeVisible();
        await vouchersGrid.getByRole('row', { name: new RegExp(day7DraftNarration) }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit draft' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Delete draft' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

        // Supplier bills & attachments: readable, but New bill / Edit bill / Submit / Upload are disabled.
        await sideNav(page).getByRole('link', { name: 'Supplier bills' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'New bill' })).toBeDisabled();
        await page
          .getByRole('grid', { name: 'Bills' })
          .getByRole('row', { name: new RegExp(billInvoiceNo) })
          .click();
        await expect(
          page.getByRole('heading', { level: 1, name: `Bill ${seededBill.supplierInvoiceNumber}` }),
        ).toBeVisible();
        await expect(page.getByRole('button', { name: 'Edit bill' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Upload document' })).toBeDisabled();

        // Client invoices: New invoice is disabled.
        await sideNav(page).getByRole('link', { name: 'Client invoices' }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Client invoices' }),
        ).toBeVisible();
        await expect(page.getByRole('button', { name: 'New invoice' })).toBeDisabled();

        // Parties: existing party is readable, New party / Save changes / Deactivate / Upload are disabled.
        await sideNav(page).getByRole('link', { name: 'Parties' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Parties' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'New party' })).toBeDisabled();
        await page
          .getByRole('grid', { name: 'Parties' })
          .getByRole('row', { name: new RegExp(supplier.name) })
          .click();
        await expect(page.getByRole('heading', { level: 1, name: supplier.name })).toBeVisible();
        await expect(page.getByLabel(/^Party name/)).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Deactivate party' })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Upload document' })).toBeDisabled();

        // Trial balance: offline reporting remains available at Day 14.
        await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        await expect(
          page
            .getByRole('grid', { name: 'Trial balance' })
            .getByRole('row', { name: new RegExp(siteExpense.name) }),
        ).toContainText(money(15_000));

        // Direct offline IPC write attempts are rejected with 403 OFFLINE_READ_ONLY.
        const blockedVoucherWrite = await bridgeRequest<{ code: string; message: string }>(
          page,
          'POST',
          `/c/${company.id}/vouchers`,
          {
            type: 'journal',
            voucherDate: day3IstDate,
            narration: 'Should be rejected in read-only mode',
            lines: [
              { ledgerId: siteExpense.id, debitPaise: rupees(1_000), creditPaise: 0 },
              { ledgerId: payables.id, debitPaise: 0, creditPaise: rupees(1_000) },
            ],
          },
        );
        expect(blockedVoucherWrite.status).toBe(403);
        expect(blockedVoucherWrite.body.code).toBe('OFFLINE_READ_ONLY');
        expect(blockedVoucherWrite.body.message).toContain(
          'Offline time limit reached (14 days). Reconnect and sync to make changes.',
        );

        const blockedPartyWrite = await bridgeRequest<{ code: string; message: string }>(
          page,
          'POST',
          `/c/${company.id}/parties`,
          {
            ...EMPTY_PARTY,
            code: 'SUP-BLK',
            name: 'Blocked Offline Supplier',
            type: 'supplier',
          },
        );
        expect(blockedPartyWrite.status).toBe(403);
        expect(blockedPartyWrite.body.code).toBe('OFFLINE_READ_ONLY');

        // 6. Reconnect via the banner's "Server connection" action and sync:
        //    offline limit banner clears and full write + posting capability is restored.
        await offlineLimitAlert(page).getByRole('link', { name: 'Server connection' }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Server connection' }),
        ).toBeVisible();
        await page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
        await page.getByRole('button', { name: 'Save and connect' }).click();

        await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
        const onlineCard = page.getByRole('region', { name: 'This device' });
        await expect(onlineCard).toContainText('Offline ready');
        await expect(onlineCard).not.toContainText('queued to sync');
        await expect(page.getByRole('banner')).not.toContainText('Working offline');
        await expect(offlineLimitAlert(page)).toHaveCount(0);

        // Full write and posting capability is restored: post the synced Day 7 draft voucher!
        await openCompanySection(page, company, 'Vouchers');
        await expect(page.getByRole('button', { name: 'New voucher' })).toBeEnabled();
        await page
          .getByRole('grid', { name: 'Vouchers' })
          .getByRole('row', { name: new RegExp(day7DraftNarration) })
          .click();
        await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'Post voucher' }).click();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');
      } finally {
        await desktop.close();
      }

      // Verify on the live server that both the Day 3 offline-posted voucher and the Day 7 draft (now posted) synced.
      const serverVouchersRes = await ownerApi.get(`/api/c/${company.id}/vouchers`);
      expect(serverVouchersRes.status(), await serverVouchersRes.text()).toBe(200);
      const serverVouchers = (await serverVouchersRes.json()) as Voucher[];
      expect(serverVouchers.find((voucher) => voucher.narration === day3Narration)).toMatchObject({
        number: expectedDay3VoucherNumber,
        status: 'posted',
      });
      expect(
        serverVouchers.find((voucher) => voucher.narration === day7DraftNarration),
      ).toMatchObject({
        id: day7DraftId,
        status: 'posted',
      });
    } finally {
      await ownerApi
        .put('/api/devices/settings', { data: DEFAULT_OFFLINE_LIMITS })
        .catch(() => undefined);
      await browser.close();
      await ownerApi.dispose();
      await accountantApi.dispose();
    }
  });
});
