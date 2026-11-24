import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import type { DesktopBridge } from '@ledgerworks/core';
import {
  defaultVoucherPrefix,
  EMPTY_PARTY,
  financialYearDates,
  financialYearStartFor,
  formatPaise,
  todayInIndia,
  type Company,
  type Ledger,
  type Party,
  type Voucher,
} from '@ledgerworks/domain';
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
  if ((await emailInput.inputValue()) !== user.email) {
    await emailInput.fill(user.email);
  }
  await expect(emailInput).toHaveValue(user.email);
  await expect(passwordInput).toHaveValue(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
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

async function approveAndSyncDesktop(
  playwright: PlaywrightWorkerArgs['playwright'],
  ownerApi: APIRequestContext,
  user: TestUser,
  numberPrefix: string,
): Promise<{ profileDir: string; deviceId: string }> {
  const profileDir = newProfileDir();
  const desktop = await launchDesktop(playwright, { profileDir });
  try {
    await signIn(desktop.page, user);
    const deviceCard = desktop.page.getByRole('region', { name: 'This device' });
    await expect(deviceCard).toContainText('Waiting for approval');
    const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

    const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
      data: { numberPrefix },
    });
    expect(approveRes.status(), await approveRes.text()).toBe(200);

    await desktop.page.getByRole('button', { name: 'Check again' }).click();
    await expect(deviceCard).toContainText('Approved');
    await expect(deviceCard).toContainText('Offline ready');
    await expect(deviceCard).toContainText('Offline database synced (1 company cached)');
    return { profileDir, deviceId };
  } finally {
    await desktop.close();
  }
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

const today = todayInIndia();
const fy = financialYearDates(financialYearStartFor(today, 4), 4);
const jvPrefix = defaultVoucherPrefix('journal', fy.startDate, fy.endDate);
const pvPrefix = defaultVoucherPrefix('payment', fy.startDate, fy.endDate);

test.describe('F3.04 Offline posting with device number series', () => {
  test.skip(
    ({ target }) => target !== 'desktop',
    'Offline device posting runs in the Electron desktop app.',
  );

  test('posts vouchers offline with device numbers, restricts cashiers to petty cash, and queues over-limit entries for approval', async ({
    playwright,
    headless,
    baseURL,
    ignoreHTTPSErrors,
  }) => {
    const owner = createUser('offpost-owner', { owner: true });
    const accountant = createUser('offpost-acc');
    const cashier = createUser('offpost-cash');
    const approver = createUser('offpost-appr');
    const admin = createUser('offpost-adm');

    const accDevicePrefix = `DA${randomDigits(3)}`;
    const cashDevicePrefix = `DC${randomDigits(3)}`;

    const ownerApi = await loginApi(playwright, owner);
    const accountantApi = await loginApi(playwright, accountant);
    const cashierApi = await loginApi(playwright, cashier);

    try {
      // 1. Seed company, roles with offline approval limits, ledgers, party, and journal workflow.
      const company = await createCompanyViaApi(ownerApi, 'Offline Posting Infra');
      grantCompany(approver.email, company.code, 'approver');
      grantCompany(admin.email, company.code, 'company_admin');

      const accountantId = await userIdOf(accountantApi);
      const cashierId = await userIdOf(cashierApi);

      const accMemberRes = await ownerApi.put(`/api/users/${accountantId}/memberships`, {
        data: {
          companyId: company.id,
          role: 'accountant',
          approvalLimitPaise: rupees(50_000),
        },
      });
      expect(accMemberRes.status(), await accMemberRes.text()).toBe(200);

      const cashMemberRes = await ownerApi.put(`/api/users/${cashierId}/memberships`, {
        data: {
          companyId: company.id,
          role: 'cashier',
          approvalLimitPaise: rupees(15_000),
        },
      });
      expect(cashMemberRes.status(), await cashMemberRes.text()).toBe(200);

      // Configure journal approval workflow with escalation above ₹50,000.
      const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/journal`, {
        data: {
          steps: [
            {
              name: 'Accounts head review',
              approverRole: 'approver',
              minAmountPaise: null,
              projectId: null,
            },
            {
              name: 'Director escalation',
              approverRole: 'company_admin',
              minAmountPaise: rupees(50_000),
              projectId: null,
            },
          ],
        },
      });
      expect(wfRes.status(), await wfRes.text()).toBe(200);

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
      const bankAccount = await createLedger(`HDFC Current Account ${randomDigits(4)}`, 'asset');

      const supplierRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'SUP-CRN',
          name: 'Sahyadri Tower Cranes LLP',
          type: 'supplier',
          paymentTermsDays: 30,
        },
      });
      expect(supplierRes.status(), await supplierRes.text()).toBe(201);
      const supplier = (await supplierRes.json()) as Party;

      // 2. Provision and sync two distinct approved Desktop devices (Accountant laptop & Cashier desk).
      const accDevice = await approveAndSyncDesktop(
        playwright,
        ownerApi,
        accountant,
        accDevicePrefix,
      );
      const cashDevice = await approveAndSyncDesktop(
        playwright,
        ownerApi,
        cashier,
        cashDevicePrefix,
      );

      const expectedAccJv1 = `${accDevicePrefix}-${jvPrefix}0001`;
      const expectedAccJv2 = `${accDevicePrefix}-${jvPrefix}0002`;
      const expectedCashPv1 = `${cashDevicePrefix}-${pvPrefix}0001`;
      const overLimitNarration = `Tower crane mobilization accrual ${randomDigits(4)}`;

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
        await signIn(page, accountant);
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
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');
        await expect(page.getByRole('banner')).toContainText('2 pending changes');
      } finally {
        await accDesktop.close();
      }

      // Relaunch Accountant desktop STILL offline to verify device sequence persists across restarts,
      // and also test Scenario C (over-limit queued for approval) in the same offline session.
      accDesktop = await launchDesktop(playwright, {
        profileDir: accDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = accDesktop;
        await signIn(page, accountant);
        await openCompanySection(page, company, 'Vouchers');

        // Second within-limit offline journal (₹8,000 <= ₹50,000) gets consecutive number 0002.
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await page.getByLabel('Narration').fill('Bar-bending yard consumables');
        await fillLine(page, 1, siteExpense, 'Debit', '8000');
        await fillLine(page, 2, payables, 'Credit', '8000');
        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(page.getByRole('heading', { level: 1, name: expectedAccJv2 })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');

        // Offline Ledgers and Trial Balance immediately reflect ₹12,000 + ₹8,000 = ₹20,000.
        await sideNav(page).getByRole('link', { name: 'Ledgers' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
        await expect(
          page
            .getByRole('grid', { name: 'Ledgers' })
            .getByRole('row', { name: new RegExp(siteExpense.name) }),
        ).toContainText(money(20_000));

        await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        await expect(
          page
            .getByRole('grid', { name: 'Trial balance' })
            .getByRole('row', { name: new RegExp(siteExpense.name) }),
        ).toContainText(money(20_000));

        // 4. SCENARIO C (offline half): Accountant creates over-limit voucher (₹75,000 > ₹50,000)
        //    and clicks Post voucher -> queued for approval without assigning a device number.
        await sideNav(page).getByRole('link', { name: 'Vouchers' }).click();
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await page.getByLabel('Narration').fill(overLimitNarration);
        await fillLine(page, 1, siteExpense, 'Debit', '75000');
        await fillLine(page, 2, payables, 'Credit', '75000');

        const linesTable = page.getByRole('table', { name: 'Voucher lines' });
        await linesTable.getByRole('combobox', { name: 'Party for line 2' }).click();
        await page.getByRole('option', { name: new RegExp(supplier.name) }).click();

        await expect(
          page.getByText(
            `This amount exceeds your offline approval limit of ${money(50_000)}. Posting will queue this voucher for approval instead of assigning a device voucher number.`,
          ),
        ).toBeVisible();

        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(
          page.getByRole('heading', { level: 1, name: 'Submitted voucher' }),
        ).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Submitted');
        await expect(page.getByRole('note', { name: 'Queued for approval' })).toBeVisible();
        await expect(
          page.getByRole('region', { name: 'Approval' }).getByLabel('Approval status'),
        ).toHaveText('Awaiting approval');

        // Over-limit queued voucher does NOT move offline Trial Balance (still ₹20,000, not ₹95,000).
        await sideNav(page).getByRole('link', { name: 'Trial balance' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Trial balance' })).toBeVisible();
        const tbRow = page
          .getByRole('grid', { name: 'Trial balance' })
          .getByRole('row', { name: new RegExp(siteExpense.name) });
        await expect(tbRow).toContainText(money(20_000));
        await expect(tbRow).not.toContainText(money(95_000));
      } finally {
        await accDesktop.close();
      }

      // 5. SCENARIO B: Cashier signs in offline — blocked from posting a journal or bank payment,
      //    but CAN post a within-limit petty cash Payment voucher with device prefix.
      const cashDesktop = await launchDesktop(playwright, {
        profileDir: cashDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = cashDesktop;
        await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
          'Working offline — server unreachable',
        );
        await signIn(page, cashier);
        await openCompanySection(page, company, 'Vouchers');

        // Attempt 1: Journal voucher -> warning shown & Post voucher button disabled.
        await page.getByRole('button', { name: 'New voucher' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
        await expect(
          page.getByText(
            'Cashiers cannot post journal or adjustment vouchers while offline. Cashiers can only post petty cash receipts and payments.',
          ),
        ).toBeVisible();

        await page.getByLabel('Narration').fill('Cashier draft journal attempt');
        await fillLine(page, 1, siteExpense, 'Debit', '3000');
        await fillLine(page, 2, pettyCash, 'Credit', '3000');
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

        // Cashier can still save as draft, and Post voucher remains disabled on the draft view
        // while LocalOfflineApi strictly returns 403 FORBIDDEN if invoked directly.
        await page.getByRole('button', { name: 'Save draft' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Draft');
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

        const draftId = (await page.evaluate(() => window.location.hash)).split('/').pop()!;
        const directPostStatus = await page.evaluate(
          async ({ cId, vId }) => {
            const bridge = (window as unknown as { ledgerworks: DesktopBridge }).ledgerworks;
            const res = await bridge.request({
              method: 'POST',
              path: `/c/${cId}/vouchers/${vId}/post`,
            });
            return res.status;
          },
          { cId: company.id, vId: draftId },
        );
        expect(directPostStatus).toBe(403);

        // Attempt 2: Payment voucher with Bank ledger -> still blocked (not petty cash);
        // switching credit ledger to Petty Cash enables posting with device prefix!
        await sideNav(page).getByRole('link', { name: 'Vouchers' }).click();
        await page.getByRole('button', { name: 'New voucher' }).click();
        await page.getByRole('combobox', { name: 'Voucher type' }).click();
        await page.getByRole('option', { name: 'Payment', exact: true }).click();
        await page.getByLabel('Narration').fill('Site drinking water and courier petty cash');
        await fillLine(page, 1, siteExpense, 'Debit', '3500');
        await fillLine(page, 2, bankAccount, 'Credit', '3500');

        await expect(
          page.getByText(
            'Cashiers can only post petty cash entries while offline. Choose a petty cash ledger.',
          ),
        ).toBeVisible();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

        // Switch line 2 to Site Petty Cash Float -> Post voucher enables and assigns DC...-PV/.../0001.
        const lines = page.getByRole('table', { name: 'Voucher lines' });
        await lines.getByRole('combobox', { name: 'Ledger for line 2' }).fill(pettyCash.name);
        await page.getByRole('option', { name: pettyCash.name, exact: true }).click();
        await expect(page.getByRole('button', { name: 'Post voucher' })).toBeEnabled();
        await page.getByRole('button', { name: 'Post voucher' }).click();

        await expect(page.getByRole('heading', { level: 1, name: expectedCashPv1 })).toBeVisible();
        await expect(page.getByLabel('Status', { exact: true })).toHaveText('Posted');

        // Reconnect Cashier's desktop to live server and sync outbox.
        await reconnectAndSyncDesktop(page);
      } finally {
        await cashDesktop.close();
      }

      // 6. Reconnect Accountant's desktop to live server and sync outbox (2 device-posted JVs +
      //    1 over-limit submitted JV).
      accDesktop = await launchDesktop(playwright, {
        profileDir: accDevice.profileDir,
        servers: { lan: UNREACHABLE_LAN, tailscale: '' },
      });
      try {
        const { page } = accDesktop;
        await signIn(page, accountant);
        await reconnectAndSyncDesktop(page);
      } finally {
        await accDesktop.close();
      }

      // 7. Verify on server & Web UI:
      //    - Device-numbered vouchers preserved their exact device numbers on the server.
      //    - Central server voucher sequence was NOT advanced (a new online JV gets JV/.../0001).
      //    - The ₹75,000 over-limit voucher appears in Approver's inbox and completes 2-step approval.
      const serverVouchersRes = await ownerApi.get(`/api/c/${company.id}/vouchers`);
      expect(serverVouchersRes.status()).toBe(200);
      const serverVouchers = (await serverVouchersRes.json()) as Voucher[];
      const postedNumbers = serverVouchers
        .filter((v) => v.status === 'posted')
        .map((v) => v.number);
      expect(postedNumbers).toContain(expectedAccJv1);
      expect(postedNumbers).toContain(expectedAccJv2);
      expect(postedNumbers).toContain(expectedCashPv1);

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

      const browser = await playwright.chromium.launch({ headless });
      const webPage = await browser.newPage({ baseURL, ignoreHTTPSErrors });
      try {
        await webPage.goto('/');
        await signIn(webPage, approver);
        await openCompanySection(webPage, company, 'Approvals');

        const inboxRow = webPage
          .getByRole('grid', { name: 'Approval inbox' })
          .getByRole('row', { name: new RegExp(overLimitNarration) });
        await expect(inboxRow).toHaveCount(1);
        await expect(inboxRow).toContainText(money(75_000));
        await inboxRow.click();

        await expect(
          webPage.getByRole('heading', { level: 1, name: 'Submitted voucher' }),
        ).toBeVisible();
        await webPage
          .getByRole('region', { name: 'Approval' })
          .getByRole('button', { name: 'Approve' })
          .click();
        await webPage
          .getByRole('dialog', { name: 'Approve voucher' })
          .getByRole('button', { name: 'Approve' })
          .click();
        await expect(webPage.getByText('Approved.', { exact: true })).toBeVisible();

        // Step 2 (> ₹50,000) routes to Company Administrator.
        await signOut(webPage);
        await signIn(webPage, admin);
        await openCompanySection(webPage, company, 'Approvals');

        const step2Row = webPage
          .getByRole('grid', { name: 'Approval inbox' })
          .getByRole('row', { name: new RegExp(overLimitNarration) });
        await expect(step2Row).toHaveCount(1);
        await step2Row.click();

        await webPage
          .getByRole('region', { name: 'Approval' })
          .getByRole('button', { name: 'Approve' })
          .click();
        await webPage
          .getByRole('dialog', { name: 'Approve voucher' })
          .getByRole('button', { name: 'Approve' })
          .click();
        await expect(webPage.getByText('Approved.', { exact: true })).toBeVisible();
        await expect(
          webPage.getByRole('heading', { level: 1, name: 'Approved voucher' }),
        ).toBeVisible();
        await expect(webPage.getByLabel('Status', { exact: true })).toHaveText('Approved');
      } finally {
        await browser.close();
      }
    } finally {
      await ownerApi.dispose();
      await accountantApi.dispose();
      await cashierApi.dispose();
    }
  });
});
