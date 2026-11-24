import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  defaultVoucherPrefix,
  EMPTY_PARTY,
  financialYearDates,
  financialYearStartFor,
  formatBalance,
  formatPaise,
  todayInIndia,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const unsyncedBanner = (page: Page) => page.getByRole('alert', { name: 'Unsynced report entries' });

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));
const balance = (paise: number) => formatBalance(paise, formatPaise);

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
  await sideNav(page).getByRole('link', { name: section }).click();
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

async function expectTrialBalanceRow(
  page: Page,
  ledger: Ledger,
  [opening, debit, credit, closing]: [number, number, number, number],
) {
  const cells = page
    .getByRole('grid', { name: 'Trial balance' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .getByRole('gridcell');
  await expect(cells.nth(2)).toHaveText(balance(opening));
  await expect(cells.nth(3)).toHaveText(debit ? formatPaise(debit) : '');
  await expect(cells.nth(4)).toHaveText(credit ? formatPaise(credit) : '');
  await expect(cells.nth(5)).toHaveText(balance(closing));
}

async function reconnectAndSyncDesktop(page: Page) {
  await unsyncedBanner(page).getByRole('link', { name: 'Server connection' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Server connection' })).toBeVisible();
  await page.getByLabel('Office network (LAN) address').fill(DEPLOY_URL);
  await page.getByRole('button', { name: 'Save and connect' }).click();

  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
  const onlineCard = page.getByRole('region', { name: 'This device' });
  await expect(onlineCard).toContainText('Offline ready');
  await expect(onlineCard).not.toContainText('queued to sync');
  await expect(page.getByRole('banner')).not.toContainText('Working offline');
  await expect(page.getByRole('banner')).not.toContainText('pending change');
}

const today = todayInIndia();
const fy = financialYearDates(financialYearStartFor(today, 4), 4);
const jvPrefix = defaultVoucherPrefix('journal', fy.startDate, fy.endDate);

test.describe('F3.09 Unsynced data banner on reports', () => {
  test.skip(
    ({ target }) => target !== 'desktop',
    'Unsynced report data banners are shown in the Electron desktop app.',
  );

  test('offline-posted entry makes trial balance show "includes 1 unsynced entry" and clears after sync', async ({
    playwright,
  }) => {
    const owner = createUser('unsync-owner', { owner: true });
    const accountant = createUser('unsync-acc');
    const devicePrefix = `UB${randomDigits(3)}`;

    const ownerApi = await loginApi(playwright, owner);
    const accountantApi = await loginApi(playwright, accountant);

    try {
      // 1. Seed Company A (primary) and Company B (isolation check), ledgers, opening balances, and a supplier.
      const companyA = await createCompanyViaApi(ownerApi, 'Unsynced Banner Civil');
      const companyB = await createCompanyViaApi(ownerApi, 'Unsynced Sibling Infra');
      const accountantId = await userIdOf(accountantApi);

      for (const company of [companyA, companyB]) {
        const memberRes = await ownerApi.put(`/api/users/${accountantId}/memberships`, {
          data: {
            companyId: company.id,
            role: 'accountant',
            approvalLimitPaise: rupees(50_000),
          },
        });
        expect(memberRes.status(), await memberRes.text()).toBe(200);
      }

      const createLedger = async (name: string, nature: string): Promise<Ledger> => {
        const res = await ownerApi.post(`/api/c/${companyA.id}/ledgers`, {
          data: { name: `${name} ${randomDigits(4)}`, nature },
        });
        expect(res.status(), await res.text()).toBe(201);
        return (await res.json()) as Ledger;
      };

      const cash = await createLedger('Head Office Cash', 'asset');
      const capital = await createLedger('Promoter Capital', 'equity');
      const materials = await createLedger('Site Materials Expense', 'expense');
      const payables = await createLedger('Trade Payables', 'liability');

      const openingsRes = await ownerApi.put(`/api/c/${companyA.id}/opening-balances`, {
        data: {
          lines: [
            { ledgerId: cash.id, debitPaise: rupees(100_000), creditPaise: 0 },
            { ledgerId: capital.id, debitPaise: 0, creditPaise: rupees(100_000) },
          ],
        },
      });
      expect(openingsRes.status(), await openingsRes.text()).toBe(200);

      const supplierRes = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'SUP-AGG',
          name: 'Sahyadri Aggregates Co',
          type: 'supplier',
          paymentTermsDays: 30,
        },
      });
      expect(supplierRes.status(), await supplierRes.text()).toBe(201);
      const supplier = (await supplierRes.json()) as Party;

      // 2. Provision Desktop device online, run initial sync, and confirm Trial balance shows no unsynced banner.
      const profileDir = newProfileDir();
      let desktop = await launchDesktop(playwright, { profileDir });
      try {
        const { page } = desktop;
        await signIn(page, accountant);
        const deviceCard = page.getByRole('region', { name: 'This device' });
        await expect(deviceCard).toContainText('Waiting for approval');
        const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

        const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
          data: { numberPrefix: devicePrefix },
        });
        expect(approveRes.status(), await approveRes.text()).toBe(200);

        await page.getByRole('button', { name: 'Check again' }).click();
        await expect(deviceCard).toContainText('Approved');
        await expect(deviceCard).toContainText('Offline ready');
        await expect(deviceCard).toContainText('Offline database synced (2 companies cached)');

        await openCompanySection(page, companyA, 'Trial balance');
        await expectTrialBalanceRow(page, cash, [rupees(100_000), 0, 0, rupees(100_000)]);
        await expect(unsyncedBanner(page)).toHaveCount(0);
      } finally {
        await desktop.close();
      }

      // 3. Launch Desktop offline:
      //    a) Save an unposted draft voucher -> Trial balance still has no unsynced banner.
      //    b) Post 1 balanced voucher offline (₹15,000) -> Trial balance (and other reports) show
      //       "includes 1 unsynced entry", while Company B stays unaffected.
      //    c) Reconnect and sync -> banner clears on Trial balance while ₹15,000 figures remain.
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
        await openCompanySection(page, companyA, 'Vouchers');
        await expect(page.getByRole('banner')).toContainText('Working offline');

        // 3a. Unposted draft voucher (₹7,500) is NOT included in Trial balance -> no banner.
        const draftNarration = `Unposted quarry sand estimate ${randomDigits(4)}`;
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await page.getByLabel('Narration').fill(draftNarration);
        await fillLine(page, 1, materials, 'Debit', '7500');
        await fillLine(page, 2, payables, 'Credit', '7500');
        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
        await expect(page.getByRole('banner')).toContainText('1 pending change');

        await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        await expect(
          page
            .getByRole('grid', { name: 'Trial balance' })
            .getByRole('row', { name: new RegExp(materials.name) }),
        ).toHaveCount(0);
        await expect(unsyncedBanner(page)).toHaveCount(0);

        // 3b. Post 1 balanced voucher offline (₹15,000) -> enqueues create + post for 1 distinct entry.
        await sideNav(page).getByRole('link', { name: 'Vouchers' }).click();
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await page.getByLabel('Narration').fill('Crushed aggregate supply lot 1');
        await fillLine(page, 1, materials, 'Debit', '15000');
        await fillLine(page, 2, payables, 'Credit', '15000');
        const linesTable = page.getByRole('table', { name: 'Voucher lines' });
        await linesTable.getByRole('combobox', { name: 'Party for line 2' }).click();
        await page.getByRole('option', { name: new RegExp(supplier.name) }).click();

        await page.getByRole('button', { name: 'Post voucher' }).click();
        const expectedJv1 = `${devicePrefix}-${jvPrefix}0001`;
        await expect(page.getByRole('heading', { level: 1, name: expectedJv1 })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');
        await expect(page.getByRole('banner')).toContainText('3 pending changes');

        // Trial balance includes the ₹15,000 offline entry AND shows "includes 1 unsynced entry" (not 3!).
        await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        await expect(unsyncedBanner(page)).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText(
          'This report includes 1 unsynced entry posted offline on this device.',
        );
        await expectTrialBalanceRow(page, materials, [0, rupees(15_000), 0, rupees(15_000)]);
        await expectTrialBalanceRow(page, payables, [0, 0, rupees(15_000), -rupees(15_000)]);
        const totalsTable = page.getByRole('table', { name: 'Trial balance totals' });
        await expect(totalsTable.getByRole('row', { name: /^Transactions/ })).toContainText(
          money(15_000),
        );

        // Drill-down ledger statement, P&L, Balance sheet, General ledger, Ageing, Payables, and Party ledger also show the banner.
        await page
          .getByRole('grid', { name: 'Trial balance' })
          .getByRole('link', { name: materials.name })
          .click();
        await expect(page.getByRole('heading', { level: 1, name: materials.name })).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');

        await sideNav(page).getByRole('link', { name: 'Profit and loss' }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Profit and loss' }),
        ).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');

        await sideNav(page).getByRole('link', { name: 'Balance sheet' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Balance sheet' })).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');

        await sideNav(page).getByRole('link', { name: 'General ledger' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'General ledger' })).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');

        await sideNav(page).getByRole('link', { name: 'Ageing reports' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Ageing reports' })).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');

        await sideNav(page).getByRole('link', { name: 'Payables' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Payables' })).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');

        await sideNav(page).getByRole('link', { name: 'Parties' }).click();
        await page
          .getByRole('grid', { name: 'Parties' })
          .getByRole('row', { name: new RegExp(supplier.name) })
          .click();
        await expect(page.getByRole('heading', { level: 1, name: supplier.name })).toBeVisible();
        await expect(
          page
            .getByRole('region', { name: 'Party ledger' })
            .getByRole('alert', { name: 'Unsynced report entries' }),
        ).toContainText('includes 1 unsynced entry');

        // Company B has 0 unsynced entries -> no banner on Company B's Trial balance.
        await openCompanySection(page, companyB, 'Trial balance');
        await expect(unsyncedBanner(page)).toHaveCount(0);

        // Return to Company A's Trial balance, reconnect, and sync.
        await openCompanySection(page, companyA, 'Trial balance');
        await expect(unsyncedBanner(page)).toContainText('includes 1 unsynced entry');
        await reconnectAndSyncDesktop(page);

        // 3c. After sync completes, the banner clears on Trial balance while the ₹15,000 figures remain.
        await openCompanySection(page, companyA, 'Trial balance');
        await expect(unsyncedBanner(page)).toHaveCount(0);
        await expectTrialBalanceRow(page, materials, [0, rupees(15_000), 0, rupees(15_000)]);
        await expectTrialBalanceRow(page, payables, [0, 0, rupees(15_000), -rupees(15_000)]);

        // 4. Also verify plural count ("includes 2 unsynced entries") when 2 vouchers are posted offline,
        //    and that syncing clears the plural banner too.
        await sideNav(page).getByRole('link', { name: 'Home' }).click();
        await page
          .getByRole('region', { name: 'This device' })
          .getByRole('link', { name: 'Server connection' })
          .click();
        await page.getByLabel('Office network (LAN) address').fill(UNREACHABLE_LAN);
        await page.getByRole('button', { name: 'Save and connect' }).click();
        await page.getByRole('button', { name: 'Work offline' }).click();
        await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();

        // Post the earlier ₹7,500 draft AND one new ₹5,000 voucher offline.
        await openCompanySection(page, companyA, 'Vouchers');
        await page
          .getByRole('grid', { name: 'Vouchers' })
          .getByRole('row', { name: new RegExp(draftNarration) })
          .click();
        await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
        await page.getByRole('button', { name: 'Post voucher' }).click();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');

        await sideNav(page).getByRole('link', { name: 'Vouchers' }).click();
        await page.getByRole('button', { name: 'New voucher' }).click();
        await page.getByLabel('Narration').fill('Crushed aggregate supply lot 2');
        await fillLine(page, 1, materials, 'Debit', '5000');
        await fillLine(page, 2, payables, 'Credit', '5000');
        await page.getByRole('button', { name: 'Post voucher' }).click();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');

        await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        await expect(unsyncedBanner(page)).toContainText(
          'This report includes 2 unsynced entries posted offline on this device.',
        );
        await expectTrialBalanceRow(page, materials, [0, rupees(27_500), 0, rupees(27_500)]);

        await reconnectAndSyncDesktop(page);
        await openCompanySection(page, companyA, 'Trial balance');
        await expect(unsyncedBanner(page)).toHaveCount(0);
        await expectTrialBalanceRow(page, materials, [0, rupees(27_500), 0, rupees(27_500)]);
      } finally {
        await desktop.close();
      }
    } finally {
      await ownerApi.dispose();
      await accountantApi.dispose();
    }
  });
});
