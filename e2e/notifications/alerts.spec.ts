import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Bill,
  type Company,
  type ExpenseCategory,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type NotificationsResponse,
  type Party,
  type PettyCashFund,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, MAILPIT_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';
const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const rupees = (amount: number) => amount * 100;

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
    extraHTTPHeaders: { origin: DEPLOY_URL },
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

async function approveDesktopDevice(page: Page, ownerApi: APIRequestContext, prefix: string) {
  const deviceCard = page.getByRole('region', { name: 'This device' });
  await expect(deviceCard).toContainText('Waiting for approval');
  const deviceId = (await deviceCard.getByLabel('Device ID').textContent())!.trim();

  const approveRes = await ownerApi.post(`/api/devices/${deviceId}/approve`, {
    data: { numberPrefix: prefix },
  });
  expect(approveRes.status(), await approveRes.text()).toBe(200);

  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(deviceCard).toContainText('Approved', { timeout: 60_000 });
  await expect(deviceCard).toContainText('Offline ready', { timeout: 60_000 });
}

test.describe('F7.08 Alerts and reminders', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  const today = todayInIndia();

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

  let accountant: TestUser;
  let approver: TestUser;

  let companyA: Company;
  let companyB: Company;
  let lowFundId: string;
  let overrunProjectId: string;

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('notif-owner', { owner: true });
    accountant = createUser('notif-acct');
    approver = createUser('notif-appr');

    ownerApi = await loginApi(playwright, owner);
    companyA = await createCompanyViaApi(ownerApi, 'Alerts Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Alerts Beta');

    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(approver.email, companyA.code, 'approver');

    accountantApi = await loginApi(playwright, accountant);
    approverApi = await loginApi(playwright, approver);

    for (const docType of ['bill', 'invoice'] as const) {
      const wfRes = await ownerApi.put(`/api/c/${companyA.id}/approval-workflows/${docType}`, {
        data: {
          steps: [
            {
              name: `${docType} approval`,
              approverRole: 'approver',
              minAmountPaise: null,
              projectId: null,
            },
          ],
        },
      });
      expect(wfRes.ok(), await wfRes.text()).toBe(true);
    }

    const yearsRes = await ownerApi.get(`/api/c/${companyA.id}/financial-years`);
    expect(yearsRes.ok()).toBe(true);
    const years = (await yearsRes.json()) as FinancialYear[];
    const fy = currentPeriod(years, today)?.year ?? years[0]!;
    const periodStart = fy.periods[0]!.startDate;
    const duePast = periodStart.slice(0, 8) + '10';
    const docDate = periodStart.slice(0, 8) + '05';

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const bankLedger = await createLedger(companyA.id, 'HDFC Bank Account', 'asset');
    const pcLowLedger = await createLedger(companyA.id, 'Site Imprest Cash', 'asset');
    const pcOkLedger = await createLedger(companyA.id, 'HO Imprest Cash', 'asset');
    const receivableLedger = await createLedger(companyA.id, 'Trade Receivables', 'asset');
    const payableLedger = await createLedger(companyA.id, 'Trade Payables', 'liability');
    const materialLedger = await createLedger(companyA.id, 'Cement and Steel', 'expense');
    const suppliesLedger = await createLedger(companyA.id, 'Site Petty Supplies', 'expense');
    const incomeLedger = await createLedger(companyA.id, 'Contract Billing', 'income');

    const empRes = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'EMP-ALRT', name: 'Suresh Nair', type: 'employee' },
    });
    expect(empRes.status(), await empRes.text()).toBe(201);
    const custodian = (await empRes.json()) as Party;

    const supRes = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-ALRT',
        name: 'Deccan Concrete Suppliers',
        type: 'supplier',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    const supplier = (await supRes.json()) as Party;

    const custRes = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'CUS-ALRT',
        name: 'Metro Infrastructure Corp',
        type: 'customer',
      },
    });
    expect(custRes.status(), await custRes.text()).toBe(201);
    const customer = (await custRes.json()) as Party;

    const catRes = await accountantApi.post(`/api/c/${companyA.id}/expense-categories`, {
      data: { name: 'Site Consumables', defaultLedgerId: suppliesLedger.id },
    });
    expect(catRes.status(), await catRes.text()).toBe(201);
    const suppliesCategory = (await catRes.json()) as ExpenseCategory;

    // 1. Low petty cash fund: ₹10,000 float - ₹8,500 spent = ₹1,500 (15% <= 20%)
    const lowFundRes = await accountantApi.post(`/api/c/${companyA.id}/petty-cash`, {
      data: {
        name: 'Site Petty Cash Box',
        custodianId: custodian.id,
        ledgerId: pcLowLedger.id,
        authorizedFloatPaise: rupees(10_000),
      },
    });
    expect(lowFundRes.status(), await lowFundRes.text()).toBe(201);
    const lowFund = (await lowFundRes.json()) as PettyCashFund;
    lowFundId = lowFund.id;

    expect(
      (
        await accountantApi.post(`/api/c/${companyA.id}/petty-cash/${lowFund.id}/replenishments`, {
          data: {
            entryType: 'float',
            entryDate: docDate,
            amountPaise: rupees(10_000),
            mode: 'bank_transfer',
            reference: 'UTR-LOW-FLOAT',
            sourceLedgerId: bankLedger.id,
          },
        })
      ).status(),
    ).toBe(201);
    expect(
      (
        await accountantApi.post(`/api/c/${companyA.id}/petty-cash/${lowFund.id}/vouchers`, {
          data: {
            entryDate: docDate,
            categoryId: suppliesCategory.id,
            expenseLedgerId: suppliesLedger.id,
            amountPaise: rupees(8_500),
            payeeName: 'Local Hardware',
            description: 'Site fasteners & tape',
          },
        })
      ).status(),
    ).toBe(201);

    // Healthy petty cash fund: ₹10,000 float - ₹2,000 spent = ₹8,000 (80% > 20%) -> must NOT alert
    const okFundRes = await accountantApi.post(`/api/c/${companyA.id}/petty-cash`, {
      data: {
        name: 'Head Office Cash Box',
        custodianId: custodian.id,
        ledgerId: pcOkLedger.id,
        authorizedFloatPaise: rupees(10_000),
      },
    });
    expect(okFundRes.status(), await okFundRes.text()).toBe(201);
    const okFund = (await okFundRes.json()) as PettyCashFund;
    expect(
      (
        await accountantApi.post(`/api/c/${companyA.id}/petty-cash/${okFund.id}/replenishments`, {
          data: {
            entryType: 'float',
            entryDate: docDate,
            amountPaise: rupees(10_000),
            mode: 'bank_transfer',
            reference: 'UTR-OK-FLOAT',
            sourceLedgerId: bankLedger.id,
          },
        })
      ).status(),
    ).toBe(201);
    expect(
      (
        await accountantApi.post(`/api/c/${companyA.id}/petty-cash/${okFund.id}/vouchers`, {
          data: {
            entryDate: docDate,
            categoryId: suppliesCategory.id,
            expenseLedgerId: suppliesLedger.id,
            amountPaise: rupees(2_000),
            payeeName: 'Stationers',
            description: 'Printer paper',
          },
        })
      ).status(),
    ).toBe(201);

    // 2. Budget overrun project: Material budget ₹50,000, posted bill ₹65,000 -> ₹15,000 / 30% overspend (also overdue!)
    const projRes = await ownerApi.post(`/api/c/${companyA.id}/projects`, {
      data: {
        code: 'PRJ-OVR',
        name: 'Flyover Pier Package',
        status: 'active',
        budgets: { material: rupees(50_000), labour: rupees(20_000) },
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    const project = (await projRes.json()) as { id: string };
    overrunProjectId = project.id;

    const billCreate = await accountantApi.post(`/api/c/${companyA.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: 'DCS/701',
        invoiceDate: docDate,
        dueDate: duePast,
        narration: 'TMT steel reinforcement',
        lines: [
          {
            description: 'TMT steel bars',
            ledgerId: materialLedger.id,
            quantityMilli: 1000,
            ratePaise: rupees(65_000),
            taxRate: 0,
            projectId: project.id,
            siteId: null,
            costCategory: 'material',
          },
        ],
      },
    });
    expect(billCreate.status(), await billCreate.text()).toBe(201);
    const billDraft = (await billCreate.json()) as Bill;
    const billSub = (await (
      await accountantApi.post(`/api/c/${companyA.id}/bills/${billDraft.id}/submit`)
    ).json()) as Bill;
    expect(
      (
        await approverApi.post(
          `/api/c/${companyA.id}/approvals/${billSub.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: 'Approved' } },
        )
      ).status(),
    ).toBe(200);
    expect(
      (
        await accountantApi.post(`/api/c/${companyA.id}/bills/${billDraft.id}/post`, {
          data: { payableLedgerId: payableLedger.id, taxLedgerId: null, tdsLedgerId: null },
        })
      ).status(),
    ).toBe(200);

    // 3. Overdue receivable invoice
    const invCreate = await accountantApi.post(`/api/c/${companyA.id}/invoices`, {
      data: {
        partyId: customer.id,
        invoiceDate: docDate,
        dueDate: duePast,
        projectId: project.id,
        siteId: null,
        placeOfSupply: '27',
        narration: 'Milestone 1 billing',
        lines: [
          {
            description: 'Pier foundation',
            ledgerId: incomeLedger.id,
            quantityMilli: 1000,
            ratePaise: rupees(40_000),
            taxRate: 0,
          },
        ],
      },
    });
    expect(invCreate.status(), await invCreate.text()).toBe(201);
    const invDraft = (await invCreate.json()) as Invoice;
    const invSub = (await (
      await accountantApi.post(`/api/c/${companyA.id}/invoices/${invDraft.id}/submit`)
    ).json()) as Invoice;
    expect(
      (
        await approverApi.post(
          `/api/c/${companyA.id}/approvals/${invSub.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: 'Approved' } },
        )
      ).status(),
    ).toBe(200);
    expect(
      (
        await accountantApi.post(`/api/c/${companyA.id}/invoices/${invDraft.id}/post`, {
          data: { receivableLedgerId: receivableLedger.id, taxLedgerId: null },
        })
      ).status(),
    ).toBe(200);

    // 4. Pending approval request (submitted by accountant, waiting for approver)
    const pendingBillCreate = await accountantApi.post(`/api/c/${companyA.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: 'DCS/702-PEND',
        invoiceDate: today,
        dueDate: today,
        narration: 'Pending approval cement batch',
        lines: [
          {
            description: 'OPC Cement',
            ledgerId: materialLedger.id,
            quantityMilli: 1000,
            ratePaise: rupees(5_000),
            taxRate: 0,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(pendingBillCreate.status(), await pendingBillCreate.text()).toBe(201);
    const pendingBill = (await pendingBillCreate.json()) as Bill;
    expect(
      (await accountantApi.post(`/api/c/${companyA.id}/bills/${pendingBill.id}/submit`)).status(),
    ).toBe(200);

    // 5. Unpermitted company B low petty cash fund -> must NEVER appear to accountant
    const betaPcLedger = await createLedger(companyB.id, 'Beta Imprest Cash', 'asset');
    const betaEmpRes = await ownerApi.post(`/api/c/${companyB.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'EMP-BETA', name: 'Beta Custodian', type: 'employee' },
    });
    expect(betaEmpRes.status(), await betaEmpRes.text()).toBe(201);
    const betaEmp = (await betaEmpRes.json()) as Party;
    const betaFundRes = await ownerApi.post(`/api/c/${companyB.id}/petty-cash`, {
      data: {
        name: 'Secret Beta Fund',
        custodianId: betaEmp.id,
        ledgerId: betaPcLedger.id,
        authorizedFloatPaise: rupees(10_000),
      },
    });
    expect(betaFundRes.status(), await betaFundRes.text()).toBe(201);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('web: low petty cash and budget overrun alerts appear in notification centre, drill down, send email digest, and mute persists across reload', async ({
    appPage,
    playwright,
    target,
  }) => {
    test.skip(target !== 'web', 'Web notification centre test runs in the web project.');

    // Approver sees pending_approval alert via API while accountant does not
    const approverNotifsRes = await approverApi.get(`/api/notifications?companyId=${companyA.id}`);
    expect(approverNotifsRes.status()).toBe(200);
    const approverNotifs = (await approverNotifsRes.json()) as NotificationsResponse;
    expect(approverNotifs.alerts.some((a) => a.alertType === 'pending_approval')).toBe(true);

    // Accountant cannot query unpermitted company B
    const forbiddenRes = await accountantApi.get(`/api/notifications?companyId=${companyB.id}`);
    expect(forbiddenRes.status()).toBe(403);

    await signIn(appPage, accountant);

    // AppBar Bell shows 4 active alerts for accountant (low petty cash, budget overrun, overdue receivable, overdue payable)
    const bellButton = appPage.getByRole('button', { name: 'Notifications' });
    await expect(bellButton).toBeVisible();
    await expect(bellButton).toContainText('4');

    await bellButton.click();
    const preview = appPage.getByRole('dialog', { name: 'Notifications preview' });
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('Site Petty Cash Box');
    await expect(preview).toContainText('Flyover Pier Package');
    await expect(preview).not.toContainText('Secret Beta Fund');

    await preview.getByRole('link', { name: 'View notification centre & settings' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
    ).toBeVisible();

    // Verify Low petty cash alert (₹1,500.00 / 15% of float) and Budget overrun alert (₹15,000.00 / 30% overspend)
    const lowPettyCashSection = appPage.getByRole('region', { name: 'Low petty cash' });
    await expect(lowPettyCashSection).toBeVisible();
    await expect(lowPettyCashSection).toContainText('Site Petty Cash Box');
    await expect(lowPettyCashSection).toContainText(formatPaise(rupees(1_500)));
    await expect(lowPettyCashSection).toContainText('15% of float');
    await expect(lowPettyCashSection).not.toContainText('Head Office Cash Box');

    const budgetOverrunSection = appPage.getByRole('region', { name: 'Budget overruns' });
    await expect(budgetOverrunSection).toBeVisible();
    await expect(budgetOverrunSection).toContainText('PRJ-OVR · Flyover Pier Package');
    await expect(budgetOverrunSection).toContainText('Material');
    await expect(budgetOverrunSection).toContainText(formatPaise(rupees(15_000)));
    await expect(budgetOverrunSection).toContainText('30% overspend');

    await expect(appPage.getByRole('region', { name: 'Overdue receivables' })).toBeVisible();
    await expect(appPage.getByRole('region', { name: 'Overdue payables' })).toBeVisible();
    await expect(appPage.getByRole('main')).not.toContainText('Secret Beta Fund');

    // Drill down from Low petty cash -> petty cash fund page
    await lowPettyCashSection.getByRole('link', { name: 'Open' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyA.id}/petty-cash/${lowFundId}`));
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Site Petty Cash Box' }),
    ).toBeVisible();

    // Navigate back to Notification centre via sidebar link and drill down from Budget overrun -> project page
    await sideNav(appPage).getByRole('link', { name: 'Notifications', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
    ).toBeVisible();

    await appPage
      .getByRole('region', { name: 'Budget overruns' })
      .getByRole('link', { name: 'Open' })
      .click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyA.id}/projects/${overrunProjectId}`));
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Flyover Pier Package' }),
    ).toBeVisible();

    await sideNav(appPage).getByRole('link', { name: 'Notifications', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
    ).toBeVisible();

    // Quick mute Low petty cash -> disappears immediately & badge drops from 4 to 3
    await appPage
      .getByRole('region', { name: 'Low petty cash' })
      .getByRole('button', { name: 'Mute this type' })
      .click();
    await expect(appPage.getByRole('region', { name: 'Low petty cash' })).toHaveCount(0);
    await expect(appPage.getByLabel('Muted alert types')).toContainText('1 alert type muted');
    await expect(bellButton).toContainText('3');

    // Reload page -> muted state persists
    await appPage.reload();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
    ).toBeVisible();
    await expect(appPage.getByRole('region', { name: 'Low petty cash' })).toHaveCount(0);
    await expect(appPage.getByLabel('Muted alert types')).toContainText('1 alert type muted');
    await expect(bellButton).toContainText('3');

    // Alert settings tab: confirm Low petty cash switch is off, turn it back on, and disable email for Overdue receivables
    await appPage.getByRole('tab', { name: 'Alert settings' }).click();
    const lowPcSettings = appPage.getByRole('region', { name: 'Low petty cash' });
    const lowPcInAppSwitch = lowPcSettings.getByRole('switch', { name: 'In-app alerts' });
    await expect(lowPcInAppSwitch).not.toBeChecked();
    await lowPcInAppSwitch.click();
    await expect(lowPcInAppSwitch).toBeChecked();

    const overdueRecSettings = appPage.getByRole('region', { name: 'Overdue receivables' });
    await overdueRecSettings.getByRole('switch', { name: 'Email alerts' }).click();
    await appPage.getByRole('button', { name: 'Save settings' }).click();
    await expect(appPage.getByText('Alert settings saved.')).toBeVisible();

    // Return to Notification centre -> Low petty cash is restored & badge is 4
    await appPage.getByRole('tab', { name: 'Notification centre' }).click();
    await expect(appPage.getByRole('region', { name: 'Low petty cash' })).toBeVisible();
    await expect(bellButton).toContainText('4');

    // Send email digest -> Mailpit receives digest with unmuted email-enabled alerts (excluding Overdue receivables)
    await appPage.getByRole('button', { name: 'Send email digest' }).click();
    await expect(appPage.getByText(/Email alert digest sent to/)).toBeVisible();

    const mailpit = await playwright.request.newContext({ baseURL: MAILPIT_URL });
    try {
      let matchedEmail: { ID: string; Subject: string } | undefined;
      await expect
        .poll(
          async () => {
            const listRes = await mailpit.get('/api/v1/messages');
            if (!listRes.ok()) return undefined;
            const list = (await listRes.json()) as {
              messages: { ID: string; Subject: string; To: { Address: string }[] }[];
            };
            matchedEmail = list.messages.find(
              (m) =>
                m.To.some((r) => r.Address.toLowerCase() === accountant.email.toLowerCase()) &&
                m.Subject.includes('LedgerWorks alert digest'),
            );
            return matchedEmail?.ID;
          },
          { timeout: 15_000 },
        )
        .toBeTruthy();

      const msgRes = await mailpit.get(`/api/v1/message/${matchedEmail!.ID}`);
      expect(msgRes.ok()).toBe(true);
      const msg = (await msgRes.json()) as { Text: string };
      expect(msg.Text).toContain('Site Petty Cash Box');
      expect(msg.Text).toContain('Flyover Pier Package');
      expect(msg.Text).not.toContain('Overdue invoice');
    } finally {
      await mailpit.dispose();
    }

    // Mute Low petty cash via Alert settings switch so Desktop test starts with clean or explicit state, wait: reset it back ON first for Desktop test!
    await appPage.getByRole('tab', { name: 'Alert settings' }).click();
    await appPage
      .getByRole('region', { name: 'Overdue receivables' })
      .getByRole('switch', { name: 'Email alerts' })
      .click();
    await appPage.getByRole('button', { name: 'Save settings' }).click();
    await expect(appPage.getByText('Alert settings saved.')).toBeVisible();
  });

  test('desktop: views low petty cash & budget overrun alerts online and offline, and offline muting persists across offline restarts', async ({
    playwright,
    target,
  }) => {
    test.skip(target !== 'desktop', 'Desktop alerts test runs in the desktop project.');

    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    try {
      const { page } = desktop;
      await signIn(page, accountant);
      await approveDesktopDevice(page, ownerApi, `ALR${randomDigits(3)}`);
      await expect(page.getByRole('region', { name: 'This device' })).toContainText(
        'Offline database synced',
      );

      // 1. Online inside Electron Desktop: open Notification centre -> verify alerts & mute Overdue payables online
      const bellButton = page.getByRole('button', { name: 'Notifications' });
      await expect(bellButton).toContainText('4');

      await sideNav(page).getByRole('link', { name: 'Notifications', exact: true }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
      ).toBeVisible();

      await expect(page.getByRole('region', { name: 'Low petty cash' })).toContainText(
        'Site Petty Cash Box',
      );
      await expect(page.getByRole('region', { name: 'Budget overruns' })).toContainText(
        'Flyover Pier Package',
      );

      await page
        .getByRole('region', { name: 'Overdue payables' })
        .getByRole('button', { name: 'Mute this type' })
        .click();
      await expect(page.getByRole('region', { name: 'Overdue payables' })).toHaveCount(0);
      await expect(bellButton).toContainText('3');
    } finally {
      await desktop.close();
    }

    // 2. Relaunch Offline: verify Low petty cash & Budget overrun still appear offline, Overdue payables stays muted, then mute Low petty cash offline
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
      await expect(page.getByRole('banner')).toContainText('Working offline');

      const bellButton = page.getByRole('button', { name: 'Notifications' });
      await expect(bellButton).toContainText('3');

      await sideNav(page).getByRole('link', { name: 'Notifications', exact: true }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
      ).toBeVisible();

      const lowPc = page.getByRole('region', { name: 'Low petty cash' });
      await expect(lowPc).toContainText('Site Petty Cash Box');
      await expect(lowPc).toContainText(formatPaise(rupees(1_500)));

      const budgetOvr = page.getByRole('region', { name: 'Budget overruns' });
      await expect(budgetOvr).toContainText('Flyover Pier Package');
      await expect(budgetOvr).toContainText(formatPaise(rupees(15_000)));
      await expect(budgetOvr).toContainText('30% overspend');

      await expect(page.getByRole('region', { name: 'Overdue payables' })).toHaveCount(0);

      // Mute Low petty cash while offline
      await lowPc.getByRole('button', { name: 'Mute this type' }).click();
      await expect(page.getByRole('region', { name: 'Low petty cash' })).toHaveCount(0);
      await expect(bellButton).toContainText('2');
    } finally {
      await desktop.close();
    }

    // 3. Relaunch Offline again: confirm offline mute persisted in encrypted SQLite
    desktop = await launchDesktop(playwright, {
      profileDir,
      servers: { lan: UNREACHABLE_LAN, tailscale: '' },
    });
    try {
      const { page } = desktop;
      await signIn(page, accountant);
      const bellButton = page.getByRole('button', { name: 'Notifications' });
      await expect(bellButton).toContainText('2');

      await sideNav(page).getByRole('link', { name: 'Notifications', exact: true }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Notifications & alerts' }),
      ).toBeVisible();
      await expect(page.getByRole('region', { name: 'Low petty cash' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Budget overruns' })).toBeVisible();
    } finally {
      await desktop.close();
    }
  });
});
