import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  closedPeriodMessage,
  defaultVoucherPrefix,
  EMPTY_PARTY,
  forbiddenMessage,
  formatIsoDate,
  formatPaise,
  type Bill,
  type Company,
  type FinancialYear,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';

const MANUAL_CLOSE_CHECKS = [
  'Bank and cash accounts reconciled',
  'No approvals pending',
  'All devices synced',
  'Inter-company balances matched',
  'GST and TDS reviewed',
];

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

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

async function fillDate(page: Page, label: RegExp, iso: string, container?: Locator | Page) {
  const [year, month, day] = iso.split('-');
  await (container ?? page)
    .getByRole('group', { name: label })
    .getByRole('spinbutton')
    .first()
    .click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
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

async function fillVoucherLine(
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

async function reconnectAndSyncDesktop(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  const offlineCard = page.getByRole('region', { name: 'This device' });
  await offlineCard.getByRole('link', { name: 'Server connection' }).click();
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

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

async function runSyncIssuesJourney(playwright: PlaywrightWorkerArgs['playwright'], webPage: Page) {
  const owner = createUser('synciss-owner', { owner: true });
  const accountant = createUser('synciss-acc');
  const devicePrefix = `SI${randomDigits(3)}`;

  const ownerApi = await loginApi(playwright, owner);
  const accountantApi = await loginApi(playwright, accountant);

  try {
    // 1. Seed company, financial year periods, ledgers, supplier, and a shared draft supplier bill.
    const company: Company = await createCompanyViaApi(ownerApi, 'Sync Issues Infra');
    const accountantId = await userIdOf(accountantApi);

    const memberRes = await ownerApi.put(`/api/users/${accountantId}/memberships`, {
      data: {
        companyId: company.id,
        role: 'accountant',
        approvalLimitPaise: rupees(50_000),
      },
    });
    expect(memberRes.status(), await memberRes.text()).toBe(200);

    const yearsRes = await ownerApi.get(`/api/c/${company.id}/financial-years`);
    expect(yearsRes.status(), await yearsRes.text()).toBe(200);
    const years = (await yearsRes.json()) as FinancialYear[];
    const fy = years[0]!;
    const closedTargetPeriod = fy.periods[0]!;
    const openTargetPeriod = fy.periods[1]!;

    const closedDate = `${closedTargetPeriod.startDate.slice(0, 8)}15`;
    const stillClosedDate = `${closedTargetPeriod.startDate.slice(0, 8)}20`;
    const openDate = `${openTargetPeriod.startDate.slice(0, 8)}15`;
    const openDueDate = `${openTargetPeriod.startDate.slice(0, 8)}28`;

    const jvPrefix = defaultVoucherPrefix('journal', fy.startDate, fy.endDate);
    const expectedJvNumber = `${devicePrefix}-${jvPrefix}0001`;

    const createLedger = async (name: string, nature: string): Promise<Ledger> => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const shutteringExpense = await createLedger(
      `Shuttering & Formwork ${randomDigits(4)}`,
      'expense',
    );
    const tradePayables = await createLedger(`Trade Payables ${randomDigits(4)}`, 'liability');

    const supplierRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-KRM',
        name: 'Kaveri Ready Mix LLP',
        type: 'supplier',
        paymentTermsDays: 30,
      },
    });
    expect(supplierRes.status(), await supplierRes.text()).toBe(201);
    const supplier = (await supplierRes.json()) as Party;

    const sharedInvoiceNo = `KRM/DRF/2026/${randomDigits(4)}`;
    const seedBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: sharedInvoiceNo,
        invoiceDate: openDate,
        dueDate: openDueDate,
        narration: 'Initial concrete supply draft',
        lines: [
          {
            description: 'M35 Pumped Ready Mix Concrete',
            ledgerId: shutteringExpense.id,
            quantityMilli: 10_000,
            ratePaise: 500_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(seedBillRes.status(), await seedBillRes.text()).toBe(201);
    const sharedBill = (await seedBillRes.json()) as Bill;
    expect(sharedBill.status).toBe('draft');

    // 2. Launch Desktop online, sign in as Accountant, approve device, and bootstrap local cache.
    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    try {
      await signIn(desktop.page, accountant);
      const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
      await expect(deviceCard).toContainText('Waiting for approval');
      const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

      const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
        data: { numberPrefix: devicePrefix },
      });
      expect(approveRes.status(), await approveRes.text()).toBe(200);

      await desktop.page.getByRole('button', { name: 'Check again' }).click();
      await expect(deviceCard).toContainText('Approved');
      await expect(deviceCard).toContainText('Offline ready');
      await expect(deviceCard).toContainText('Offline database synced (1 company cached)');
    } finally {
      await desktop.close();
    }

    // 3. Relaunch Desktop offline:
    //    (a) Post a journal voucher dated in Period 1 (e.g. April), which is currently open locally.
    //    (b) Edit the shared draft supplier bill locally.
    const closedVoucherNarration = `April site shuttering hire ${randomDigits(4)}`;
    const offlineBillNarration = 'Offline revised batching plant concrete supply';
    const serverBillNarration = 'Server head-office revised concrete supply';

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

      // 3a. Create and post a voucher dated in Period 1 while offline.
      await openCompanySection(page, company, 'Vouchers');
      await expect(page.getByRole('banner')).toContainText('Working offline');

      await page.getByRole('button', { name: 'New voucher' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
      await fillDate(page, /^Voucher date/, closedDate);
      await page.getByLabel('Narration').fill(closedVoucherNarration);
      await fillVoucherLine(page, 1, shutteringExpense, 'Debit', '15000');
      await fillVoucherLine(page, 2, tradePayables, 'Credit', '15000');
      await expect(page.getByRole('button', { name: 'Post voucher' })).toBeEnabled();
      await page.getByRole('button', { name: 'Post voucher' }).click();

      await expect(page.getByRole('heading', { level: 1, name: expectedJvNumber })).toBeVisible();
      await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');
      await expect(page.getByRole('banner')).toContainText('2 pending changes');

      // 3b. Edit the shared draft bill while offline.
      await sideNav(page).getByRole('link', { name: 'Supplier bills' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();
      await page
        .getByRole('grid', { name: 'Bills' })
        .getByRole('row')
        .filter({ hasText: sharedInvoiceNo })
        .click();
      await expect(
        page.getByRole('heading', { level: 1, name: `Bill ${sharedInvoiceNo}` }),
      ).toBeVisible();

      await page.getByRole('button', { name: 'Edit bill' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Edit bill' })).toBeVisible();
      await page.getByLabel('Narration').fill(offlineBillNarration);
      await page.getByLabel('Quantity for line 1').fill('15');
      await expect(page.getByLabel('Amount for line 1')).toHaveText(money(75_000));
      await page.getByRole('button', { name: 'Save changes' }).click();

      await expect(
        page.getByRole('heading', { level: 1, name: `Bill ${sharedInvoiceNo}` }),
      ).toBeVisible();
      await expect(page.getByLabel('Narration', { exact: true })).toHaveText(offlineBillNarration);
      await expect(page.getByRole('banner')).toContainText('3 pending changes');

      // 4. While Desktop is offline, Owner signs in on Web:
      //    (a) Soft-closes Period 1 (`closedTargetPeriod`).
      //    (b) Edits the same draft supplier bill on the server.
      await webPage.goto('/');
      await signIn(webPage, owner);
      await openCompanySection(webPage, company, 'Period close');

      const monthCombo = webPage.getByRole('combobox', { name: 'Month' });
      if ((await monthCombo.textContent()) !== closedTargetPeriod.label) {
        await monthCombo.click();
        await webPage.getByRole('option', { name: closedTargetPeriod.label, exact: true }).click();
      }
      await expect(monthCombo).toHaveText(closedTargetPeriod.label);
      await expect(webPage.getByLabel('Period status')).toHaveText('Open');

      const checklist = webPage.getByRole('list', { name: 'Close checklist' });
      for (const label of MANUAL_CLOSE_CHECKS) {
        await checklist
          .getByRole('listitem', { name: label })
          .getByRole('checkbox', { name: label })
          .check();
      }
      const closeMonthBtn = webPage.getByRole('button', { name: 'Close month' });
      await expect(closeMonthBtn).toBeEnabled();
      await closeMonthBtn.click();
      await expect(webPage.getByLabel('Period status')).toHaveText('Soft closed');

      // Edit the shared draft bill on Web so its server `updatedAt` advances.
      await sideNav(webPage).getByRole('link', { name: 'Supplier bills' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: 'Supplier bills' }),
      ).toBeVisible();
      await webPage
        .getByRole('grid', { name: 'Bills' })
        .getByRole('row')
        .filter({ hasText: sharedInvoiceNo })
        .click();
      await webPage.getByRole('button', { name: 'Edit bill' }).click();
      await expect(webPage.getByRole('heading', { level: 1, name: 'Edit bill' })).toBeVisible();
      await webPage.getByLabel('Narration').fill(serverBillNarration);
      await webPage.getByLabel('Quantity for line 1').fill('12');
      await expect(webPage.getByLabel('Amount for line 1')).toHaveText(money(60_000));
      await webPage.getByRole('button', { name: 'Save changes' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: `Bill ${sharedInvoiceNo}` }),
      ).toBeVisible();
      await expect(webPage.getByLabel('Narration', { exact: true })).toHaveText(
        serverBillNarration,
      );

      // 5. Reconnect Desktop and sync -> both offline items are rejected into Sync issues inbox.
      await reconnectAndSyncDesktop(page);

      const banner = page.getByRole('banner');
      await expect(banner.getByRole('link', { name: '2 sync issues' })).toBeVisible();
      const onlineCard = page.getByRole('region', { name: 'This device' });
      await expect(onlineCard).toContainText(
        '2 offline changes were rejected and need your attention.',
      );
      await expect(onlineCard.getByRole('link', { name: 'Review sync issues' })).toBeVisible();

      // Verify rejected sync_issues payloads remain encrypted at rest in SQLite.
      for (const file of readdirSync(profileDir).filter((name) => name.startsWith('offline.db'))) {
        const raw = readFileSync(path.join(profileDir, file)).toString('utf8');
        expect(raw).not.toContain(closedVoucherNarration);
        expect(raw).not.toContain(offlineBillNarration);
        expect(raw).not.toContain(sharedInvoiceNo);
      }

      // Verify Web has NO voucher posted in the closed period.
      await sideNav(webPage).getByRole('link', { name: 'Vouchers' }).click();
      await expect(webPage.getByRole('heading', { level: 1, name: 'Vouchers' })).toBeVisible();
      await expect(
        webPage
          .getByRole('grid', { name: 'Vouchers' })
          .getByRole('row')
          .filter({ hasText: closedVoucherNarration }),
      ).toHaveCount(0);

      // Verify Desktop reverted the optimistic local posted voucher so local Vouchers & Trial balance stay clean.
      await openCompanySection(page, company, 'Vouchers');
      await expect(
        page
          .getByRole('grid', { name: 'Vouchers' })
          .getByRole('row')
          .filter({ hasText: closedVoucherNarration }),
      ).toHaveCount(0);
      await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
      await expect(
        page
          .getByRole('grid', { name: 'Trial balance' })
          .getByRole('row')
          .filter({ hasText: shutteringExpense.name }),
      ).toHaveCount(0);

      // 6. Open Sync issues inbox and inspect both rejected items.
      await banner.getByRole('link', { name: '2 sync issues' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Sync issues' })).toBeVisible();

      const expectedClosedReason = closedPeriodMessage(
        closedTargetPeriod.label,
        formatIsoDate(closedDate),
      );
      const closedIssueCard = page.getByRole('article', {
        name: new RegExp(expectedJvNumber.replace('/', '\\/')),
      });
      await expect(closedIssueCard).toBeVisible();
      await expect(closedIssueCard).toContainText('Closed period');
      await expect(closedIssueCard).toContainText(company.legalName);
      await expect(closedIssueCard).toContainText(`Dated ${formatIsoDate(closedDate)}`);
      await expect(closedIssueCard).toContainText(`Amount ${money(15_000)}`);
      await expect(closedIssueCard).toContainText(expectedClosedReason);

      const conflictIssueCard = page.getByRole('article', {
        name: new RegExp(sharedInvoiceNo.replaceAll('/', '\\/')),
      });
      await expect(conflictIssueCard).toBeVisible();
      await expect(conflictIssueCard).toContainText('Draft edit conflict');
      await expect(conflictIssueCard).toContainText(
        'This draft bill was edited on the server while this device was offline.',
      );
      await expect(conflictIssueCard).toContainText(offlineBillNarration);
      await expect(conflictIssueCard).toContainText(serverBillNarration);

      // 7. Resolve Closed period issue via "Re-date and resubmit":
      //    First verify selecting another closed date in Period 1 shows an error without losing the issue,
      //    then pick an open date in Period 2 (`openDate`) and resubmit.
      await closedIssueCard.getByRole('button', { name: 'Re-date and resubmit' }).click();
      const redateDialog = page.getByRole('dialog', { name: 'Re-date and resubmit' });
      await expect(redateDialog).toBeVisible();

      await fillDate(page, /^New voucher date/, stillClosedDate, redateDialog);
      await redateDialog.getByRole('button', { name: 'Resubmit' }).click();
      await expect(
        redateDialog.getByRole('alert').filter({
          hasText: closedPeriodMessage(closedTargetPeriod.label, formatIsoDate(stillClosedDate)),
        }),
      ).toBeVisible();

      await fillDate(page, /^New voucher date/, openDate, redateDialog);
      await redateDialog.getByRole('button', { name: 'Resubmit' }).click();
      await expect(redateDialog).toHaveCount(0);

      await expect(
        page.getByText(`Re-dated entry to ${formatIsoDate(openDate)} and resubmitted.`),
      ).toBeVisible();
      await expect(closedIssueCard).toHaveCount(0);
      await expect(banner.getByRole('link', { name: '1 sync issue' })).toBeVisible();

      // Confirm the re-dated voucher is now Posted in Period 2 on BOTH Desktop and Web,
      // preserving its sequential device voucher number (`expectedJvNumber`).
      await openCompanySection(page, company, 'Vouchers');
      const desktopVoucherRow = page
        .getByRole('grid', { name: 'Vouchers' })
        .getByRole('row')
        .filter({ hasText: closedVoucherNarration });
      await expect(desktopVoucherRow).toHaveCount(1);
      await expect(desktopVoucherRow).toContainText(expectedJvNumber);
      await expect(desktopVoucherRow).toContainText(formatIsoDate(openDate));
      await expect(desktopVoucherRow).toContainText('Posted');
      await expect(desktopVoucherRow).toContainText(money(15_000));

      await webPage.reload();
      await expect(webPage.getByRole('heading', { level: 1, name: 'Vouchers' })).toBeVisible();
      const webVoucherRow = webPage
        .getByRole('grid', { name: 'Vouchers' })
        .getByRole('row')
        .filter({ hasText: closedVoucherNarration });
      await expect(webVoucherRow).toHaveCount(1);
      await expect(webVoucherRow).toContainText(expectedJvNumber);
      await expect(webVoucherRow).toContainText(formatIsoDate(openDate));
      await expect(webVoucherRow).toContainText('Posted');
      await expect(webVoucherRow).toContainText(money(15_000));

      // 8. Resolve Draft edit conflict via "Keep offline changes" (overwrite) and verify on Web.
      await sideNav(page).getByRole('link', { name: 'Sync issues' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Sync issues' })).toBeVisible();
      await conflictIssueCard.getByRole('button', { name: 'Keep offline changes' }).click();

      await expect(page.getByText('Kept offline changes and resubmitted.')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'No sync issues' })).toBeVisible();
      await expect(banner.getByRole('link', { name: /sync issue/ })).toHaveCount(0);

      await sideNav(webPage).getByRole('link', { name: 'Supplier bills' }).click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: 'Supplier bills' }),
      ).toBeVisible();
      await webPage
        .getByRole('grid', { name: 'Bills' })
        .getByRole('row')
        .filter({ hasText: sharedInvoiceNo })
        .click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: `Bill ${sharedInvoiceNo}` }),
      ).toBeVisible();
      await expect(webPage.getByLabel('Narration', { exact: true })).toHaveText(
        offlineBillNarration,
      );
      await expect(
        webPage.getByRole('region', { name: 'Bill totals' }).getByLabel('Amount before GST'),
      ).toHaveText(money(75_000));
    } finally {
      await desktop.close();
    }

    // 9. Revoked permission scenario:
    //    Relaunch Desktop offline, queue a new draft supplier bill as Accountant, downgrade
    //    Accountant to read-only Auditor on Web while offline, reconnect Desktop, verify
    //    "Permission revoked" appears in Sync issues inbox, and clear via "Discard offline change".
    const revokedInvoiceNo = `KRM/REV/2026/${randomDigits(4)}`;
    rmSync(path.join(profileDir, 'server.json'), { force: true });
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
      await openCompanySection(page, company, 'Supplier bills');
      await page.getByRole('button', { name: 'New bill' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'New supplier bill' }),
      ).toBeVisible();

      await chooseFrom(page, 'Supplier', 'Kaveri Ready Mix');
      await page.getByLabel('Supplier invoice number').fill(revokedInvoiceNo);
      await fillDate(page, /^Invoice date/, openDate);
      await page.getByLabel('Narration').fill('Offline bill queued before role downgrade');
      await page.getByLabel('Description for line 1').fill('Curing compound drums');
      await chooseFrom(page, 'Ledger for line 1', shutteringExpense.name);
      await page.getByLabel('Quantity for line 1').fill('5');
      await page.getByLabel('Rate for line 1').fill('2000');
      await selectOption(page, 'GST for line 1', '18%');
      await page.getByRole('button', { name: 'Save bill' }).click();

      await expect(
        page.getByRole('heading', { level: 1, name: `Bill ${revokedInvoiceNo}` }),
      ).toBeVisible();
      await expect(page.getByRole('banner')).toContainText('1 pending change');

      // On Web, Owner downgrades Accountant's company role to Auditor.
      await sideNav(webPage).getByRole('link', { name: 'Home' }).click();
      await sideNav(webPage).getByRole('link', { name: 'Users' }).click();
      await expect(webPage.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
      await webPage.getByLabel('Search users').fill(accountant.email);
      await webPage
        .getByRole('grid', { name: 'Users' })
        .getByRole('row')
        .filter({ hasText: accountant.email })
        .click();
      await expect(
        webPage.getByRole('heading', { level: 1, name: accountant.displayName }),
      ).toBeVisible();

      await selectOption(webPage, 'Company', new RegExp(company.legalName));
      await selectOption(webPage, 'Role', 'Auditor');
      await webPage.getByRole('button', { name: 'Save access' }).click();
      await expect(
        webPage.getByRole('table', { name: 'Company access' }).getByRole('row', {
          name: new RegExp(company.legalName),
        }),
      ).toContainText('Auditor');

      // Reconnect Desktop -> queued bill.create is rejected with FORBIDDEN.
      await reconnectAndSyncDesktop(page);

      const onlineCard = page.getByRole('region', { name: 'This device' });
      await expect(onlineCard).toContainText(
        '1 offline change was rejected and needs your attention.',
      );
      await onlineCard.getByRole('link', { name: 'Review sync issues' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Sync issues' })).toBeVisible();

      const revokedCard = page.getByRole('article', {
        name: new RegExp(revokedInvoiceNo.replaceAll('/', '\\/')),
      });
      await expect(revokedCard).toBeVisible();
      await expect(revokedCard).toContainText('Permission revoked');
      await expect(revokedCard).toContainText(forbiddenMessage('auditor', 'accounting', 'create'));

      await revokedCard.getByRole('button', { name: 'Discard offline change' }).click();
      await expect(page.getByText('Discarded rejected offline change.')).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'No sync issues' })).toBeVisible();
      await expect(page.getByRole('banner').getByRole('link', { name: /sync issue/ })).toHaveCount(
        0,
      );

      // Confirm the discarded bill was never created on Web.
      await openCompanySection(webPage, company, 'Supplier bills');
      await expect(
        webPage
          .getByRole('grid', { name: 'Bills' })
          .getByRole('row')
          .filter({ hasText: revokedInvoiceNo }),
      ).toHaveCount(0);
    } finally {
      await desktop.close();
    }
  } finally {
    await ownerApi.dispose();
    await accountantApi.dispose();
  }
}

test.describe('F3.05 Sync issues inbox (desktop)', () => {
  test.skip(({ target }) => target !== 'desktop', 'Desktop-led sync issues inbox journey.');
  test.slow();

  test('lists closed-period, draft-conflict, and permission-revoked rejections with fix actions and re-dates to resubmit', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const browser = await playwright.chromium.launch({ headless });
    const webPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });
    try {
      await runSyncIssuesJourney(playwright, webPage);
    } finally {
      await browser.close();
    }
  });
});

test.describe('F3.05 Sync issues inbox (web)', () => {
  test.skip(({ target }) => target !== 'web', 'Web-led sync issues inbox journey.');
  test.slow();

  test('rejects an offline entry dated in a newly closed period and shows it on web once re-dated and resubmitted', async ({
    appPage,
    playwright,
  }) => {
    await runSyncIssuesJourney(playwright, appPage);
  });
});
