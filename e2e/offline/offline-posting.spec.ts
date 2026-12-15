import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  defaultVoucherPrefix,
  financialYearDates,
  financialYearStartFor,
  formatPaise,
  todayInIndia,
  type Ledger,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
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

async function userIdOf(api: APIRequestContext): Promise<string> {
  const res = await api.get('/api/auth/session');
  expect(res.ok(), await res.text()).toBe(true);
  return ((await res.json()) as { user: { id: string } }).user.id;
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

async function registerAndSyncDesktop(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<{ profileDir: string; deviceId: string; numberPrefix: string }> {
  const profileDir = newProfileDir();
  const desktop = await launchDesktop(playwright, { profileDir });
  try {
    await signInUi(desktop.page, user);
    await openHome(desktop.page);
    const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
    await expect(deviceCard).toContainText('Active');
    await expect(deviceCard).toContainText('Offline ready');
    await expect(deviceCard).toContainText(/Offline database synced \(\d+ compan/);
    const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();
    const numberPrefix = (await deviceCard.getByLabel('Number prefix').textContent())!.trim();
    expect(numberPrefix).toMatch(/^D\d{2,}$/);
    return { profileDir, deviceId, numberPrefix };
  } finally {
    await desktop.close();
  }
}

async function reconnectAndSyncDesktop(page: Page) {
  await openHome(page);
  const offlineCard = page.getByRole('region', { name: 'This device' });
  await offlineCard.getByRole('link', { name: 'Server connection' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Server connection' })).toBeVisible();
  await page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
  await page.getByRole('button', { name: 'Save and connect' }).click();

  await openHome(page);
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
  const onlineCard = page.getByRole('region', { name: 'This device' });
  await expect(onlineCard).toContainText('Offline ready');
  await expect(onlineCard).not.toContainText('queued to sync');
  await expect(page.getByRole('banner')).not.toContainText('Working offline');
  await expect(page.getByRole('banner')).not.toContainText('pending change');
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

const today = todayInIndia();
const fy = financialYearDates(financialYearStartFor(today, 4), 4);
const jvPrefix = defaultVoucherPrefix('journal', fy.startDate, fy.endDate);
const pvPrefix = defaultVoucherPrefix('payment', fy.startDate, fy.endDate);

test.describe('F3.04 Offline posting with device number series', () => {
  test.skip(
    ({ target }) => target !== 'desktop',
    'Offline device posting runs in the Electron desktop app.',
  );
  test.slow();

  test('posts vouchers offline with device numbers across restarts and isolates central server sequence', async ({
    playwright,
  }) => {
    const owner = createUser('offpost-owner', { owner: true });
    const accountant = createUser('offpost-acc');

    const ownerApi = await loginApi(playwright, owner);
    const accountantApi = await loginApi(playwright, accountant);

    try {
      // 1. Seed company, Accountant membership, and ledgers.
      const company = await createCompanyViaApi(ownerApi, 'Offline Posting Infra');
      const accountantId = await userIdOf(accountantApi);

      const accMemberRes = await ownerApi.put(`/api/users/${accountantId}/memberships`, {
        data: {
          companyId: company.id,
          role: 'accountant',
        },
      });
      expect(accMemberRes.status(), await accMemberRes.text()).toBe(200);

      const createLedger = async (name: string, nature: string): Promise<Ledger> => {
        const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
          data: { name, nature },
        });
        expect(res.status(), await res.text()).toBe(201);
        return (await res.json()) as Ledger;
      };

      const siteExpense = await createLedger(`Site Office Expenses ${randomDigits(4)}`, 'expense');
      const payables = await createLedger(`Trade Payables ${randomDigits(4)}`, 'liability');
      const pettyCash = await createLedger(`Site Petty Cash Float ${randomDigits(4)}`, 'asset');

      // 2. Provision and sync two distinct active Desktop devices (Accountant laptop & Owner desk).
      const accDevice = await registerAndSyncDesktop(playwright, accountant);
      const ownerDevice = await registerAndSyncDesktop(playwright, owner);

      const expectedAccJv1 = `${accDevice.numberPrefix}-${jvPrefix}0001`;
      const expectedAccJv2 = `${accDevice.numberPrefix}-${jvPrefix}0002`;
      const expectedOwnerPv1 = `${ownerDevice.numberPrefix}-${pvPrefix}0001`;

      // 3. SCENARIO A: Accountant posts first voucher offline with device number, restarts app
      //    while still offline, posts second voucher with next sequential device number, and
      //    verifies immediate offline Ledger & Trial Balance updates.
      let accDesktop = await launchDesktop(playwright, {
        profileDir: accDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = accDesktop;
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );
        await signInUi(page, accountant);
        await openCompanySection(page, company, 'Vouchers');
        await expect(page.getByRole('banner')).toContainText('Working offline');

        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await page.getByLabel('Narration').fill('Site camp diesel generator hire');
        await fillLine(page, 1, siteExpense, 'Debit', '12000');
        await fillLine(page, 2, payables, 'Credit', '12000');

        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(page.getByRole('heading', { level: 1, name: expectedAccJv1 })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
        await expect(page.getByRole('banner')).toContainText('2 pending changes');
      } finally {
        await accDesktop.close();
      }

      // Relaunch Accountant desktop STILL offline to verify device sequence persists across restarts.
      accDesktop = await launchDesktop(playwright, {
        profileDir: accDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = accDesktop;
        await signInUi(page, accountant);
        await openCompanySection(page, company, 'Vouchers');

        // Second offline journal (₹8,000) gets consecutive device number 0002.
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await page.getByLabel('Narration').fill('Bar-bending yard consumables');
        await fillLine(page, 1, siteExpense, 'Debit', '8000');
        await fillLine(page, 2, payables, 'Credit', '8000');
        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(page.getByRole('heading', { level: 1, name: expectedAccJv2 })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');

        // Offline Ledgers and Trial Balance immediately reflect ₹12,000 + ₹8,000 = ₹20,000.
        await openCompanySection(page, company, 'Ledgers');
        await expect(
          page
            .getByRole('grid', { name: 'Ledgers' })
            .getByRole('row', { name: new RegExp(siteExpense.name) }),
        ).toContainText(money(20_000));

        await openCompanySection(page, company, 'Trial Balance');
        await expect(
          page
            .getByRole('grid', { name: 'Trial balance' })
            .getByRole('row', { name: new RegExp(siteExpense.name) }),
        ).toContainText(money(20_000));
      } finally {
        await accDesktop.close();
      }

      // 4. SCENARIO B: Owner signs in offline on a second device and posts a Payment voucher
      //    with that device's independent prefix, then reconnects and syncs.
      const ownerDesktop = await launchDesktop(playwright, {
        profileDir: ownerDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = ownerDesktop;
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );
        await signInUi(page, owner);
        await openCompanySection(page, company, 'Vouchers');
        await page.getByRole('button', { name: 'New voucher' }).click();
        await page.getByRole('combobox', { name: 'Voucher type' }).click();
        await page.getByRole('option', { name: 'Payment', exact: true }).click();
        await page.getByRole('button', { name: 'Switch to Debit / Credit view' }).click();
        await page.getByLabel('Narration').fill('Site drinking water and courier petty cash');
        await fillLine(page, 1, siteExpense, 'Debit', '3500');
        await fillLine(page, 2, pettyCash, 'Credit', '3500');

        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(page.getByRole('heading', { level: 1, name: expectedOwnerPv1 })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');

        // Reconnect Owner's desktop to live server and sync outbox.
        await reconnectAndSyncDesktop(page);
      } finally {
        await ownerDesktop.close();
      }

      // 5. Reconnect Accountant's desktop to live server and sync outbox (2 device-posted JVs).
      accDesktop = await launchDesktop(playwright, {
        profileDir: accDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = accDesktop;
        await signInUi(page, accountant);
        await reconnectAndSyncDesktop(page);
      } finally {
        await accDesktop.close();
      }

      // 6. Verify on server:
      //    - Device-numbered vouchers preserved their exact device numbers on the server.
      //    - Central server voucher sequence was NOT advanced (a new online JV gets JV/.../0001).
      const serverVouchersRes = await ownerApi.get(`/api/c/${company.id}/vouchers`);
      expect(serverVouchersRes.status()).toBe(200);
      const serverVouchers = (await serverVouchersRes.json()) as Voucher[];
      const postedNumbers = serverVouchers
        .filter((v) => v.status === 'posted')
        .map((v) => v.number);
      expect(postedNumbers).toContain(expectedAccJv1);
      expect(postedNumbers).toContain(expectedAccJv2);
      expect(postedNumbers).toContain(expectedOwnerPv1);

      const onlineDraftRes = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate: today,
          narration: 'Online central sequence verification',
          lines: [
            { ledgerId: siteExpense.id, debitPaise: rupees(2_000), creditPaise: 0 },
            { ledgerId: payables.id, debitPaise: 0, creditPaise: rupees(2_000) },
          ],
        },
      });
      expect(onlineDraftRes.status()).toBe(201);
      const onlineDraft = (await onlineDraftRes.json()) as Voucher;
      const onlinePostedRes = await accountantApi.post(
        `/api/c/${company.id}/vouchers/${onlineDraft.id}/post`,
      );
      expect(onlinePostedRes.status()).toBe(200);
      expect(((await onlinePostedRes.json()) as Voucher).number).toBe(`${jvPrefix}0001`);
    } finally {
      await ownerApi.dispose();
      await accountantApi.dispose();
    }
  });
});
