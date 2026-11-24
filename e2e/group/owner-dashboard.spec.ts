import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type BankAccount,
  type Bill,
  type Company,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';
const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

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

async function selectCompaniesInDashboard(page: Page, companiesToSelect: Company[]) {
  const companiesCombo = page.getByRole('combobox', { name: 'Companies' });
  await companiesCombo.hover();
  const clearBtn = page.getByRole('button', { name: 'Clear' });
  if (await clearBtn.isVisible()) {
    await clearBtn.click();
    await expect(
      page.getByText('Select at least one company to view dashboard figures.'),
    ).toBeVisible();
  }
  const byCompanyGrid = page.getByRole('grid', { name: 'Owner dashboard by company' });
  for (const company of companiesToSelect) {
    await companiesCombo.click();
    await companiesCombo.fill(company.code);
    await page.getByRole('option', { name: new RegExp(company.code) }).click();
    await page.keyboard.press('Escape');
    await expect(byCompanyGrid.getByRole('row', { name: new RegExp(company.code) })).toBeVisible();
  }
}

async function toggleCompanyInDashboard(page: Page, company: Company) {
  const companiesCombo = page.getByRole('combobox', { name: 'Companies' });
  await companiesCombo.click();
  await companiesCombo.fill(company.code);
  await page.getByRole('option', { name: new RegExp(company.code) }).click();
  await page.keyboard.press('Escape');
}

async function expectKpis(
  page: Page,
  expected: {
    cashAndBank: number;
    receivables: number;
    payables: number;
    expenses: number;
    netProfit: number;
    projectCosts: number;
    projectMargin: number;
    pendingActions: number;
  },
) {
  await expect(page.getByLabel('Cash & bank', { exact: true })).toHaveText(
    money(expected.cashAndBank),
  );
  await expect(page.getByLabel('Receivables', { exact: true })).toHaveText(
    money(expected.receivables),
  );
  await expect(page.getByLabel('Payables', { exact: true })).toHaveText(money(expected.payables));
  await expect(page.getByLabel('Period expenses', { exact: true })).toHaveText(
    money(expected.expenses),
  );
  await expect(page.getByLabel('Net profit', { exact: true })).toHaveText(money(expected.netProfit));
  await expect(page.getByLabel('Project costs', { exact: true })).toHaveText(
    money(expected.projectCosts),
  );
  await expect(page.getByLabel('Project margin', { exact: true })).toHaveText(
    money(expected.projectMargin),
  );
  await expect(page.getByLabel('Pending actions', { exact: true })).toHaveText(
    String(expected.pendingActions),
  );
}

test.describe('F7.04 Owner dashboard', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  const today = todayInIndia();

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;

  let companyA: Company;
  let companyB: Company;
  let bankA: BankAccount;
  let revA: Ledger;
  let expA: Ledger;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('od-owner', { owner: true });
    accountant = createUser('od-acct');
    const approver = createUser('od-appr');

    ownerApi = await loginApi(playwright, owner);
    companyA = await createCompanyViaApi(ownerApi, 'Dash Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Dash Beta');

    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(accountant.email, companyB.code, 'accountant');
    grantCompany(approver.email, companyA.code, 'approver');
    grantCompany(approver.email, companyB.code, 'approver');

    accountantApi = await loginApi(playwright, accountant);
    approverApi = await loginApi(playwright, approver);

    for (const company of [companyA, companyB]) {
      for (const docType of ['bill', 'invoice'] as const) {
        const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/${docType}`, {
          data: {
            steps: [
              {
                name: `${docType} approval`,
                approverRole: 'approver',
                minAmountPaise: null,
                maxAmountPaise: null,
                projectId: null,
              },
            ],
          },
        });
        expect(wfRes.ok(), await wfRes.text()).toBe(true);
      }
    }

    const yearsARes = await ownerApi.get(`/api/c/${companyA.id}/financial-years`);
    expect(yearsARes.ok()).toBe(true);
    const yearsA = (await yearsARes.json()) as FinancialYear[];
    const fyA = currentPeriod(yearsA, today)?.year ?? yearsA[0]!;
    const d1 = fyA.periods[0]!.startDate;

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const createParty = async (companyId: string, code: string, name: string, type: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    const createAccount = async (companyId: string, payload: Record<string, unknown>) => {
      const res = await ownerApi.post(`/api/c/${companyId}/bank-accounts`, { data: payload });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as BankAccount;
    };

    const postInvoice = async (
      companyId: string,
      partyId: string,
      projectId: string,
      revenueLedgerId: string,
      receivableLedgerId: string,
      invoiceDate: string,
      dueDate: string,
      amountRupees: number,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/invoices`, {
        data: {
          partyId,
          invoiceDate,
          dueDate,
          projectId,
          siteId: null,
          placeOfSupply: '27',
          narration: 'Project billing',
          lines: [
            {
              description: 'Civil works',
              ledgerId: revenueLedgerId,
              quantityMilli: 1000,
              ratePaise: rupees(amountRupees),
              taxRate: 0,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const inv = (await created.json()) as Invoice;
      const submitted = (await (
        await ownerApi.post(`/api/c/${companyId}/invoices/${inv.id}/submit`)
      ).json()) as Invoice;
      const approved = await approverApi.post(
        `/api/c/${companyId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status(), await approved.text()).toBe(200);
      const posted = await ownerApi.post(`/api/c/${companyId}/invoices/${inv.id}/post`, {
        data: { receivableLedgerId, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Invoice;
    };

    const createSubmittedBill = async (
      companyId: string,
      partyId: string,
      projectId: string,
      expenseLedgerId: string,
      invoiceDate: string,
      dueDate: string,
      amountRupees: number,
      postWithPayableLedgerId: string | null,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/bills`, {
        data: {
          partyId,
          supplierInvoiceNumber: `BILL/${randomDigits(5)}`,
          invoiceDate,
          dueDate,
          narration: 'Site materials',
          lines: [
            {
              description: 'Reinforcement steel',
              ledgerId: expenseLedgerId,
              quantityMilli: 1000,
              ratePaise: rupees(amountRupees),
              taxRate: 0,
              projectId,
            },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const bill = (await created.json()) as Bill;
      const submittedRes = await ownerApi.post(`/api/c/${companyId}/bills/${bill.id}/submit`);
      expect(submittedRes.status(), await submittedRes.text()).toBe(200);
      const submitted = (await submittedRes.json()) as Bill;
      if (!postWithPayableLedgerId) return submitted;

      const approved = await approverApi.post(
        `/api/c/${companyId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(approved.status(), await approved.text()).toBe(200);
      const posted = await ownerApi.post(`/api/c/${companyId}/bills/${bill.id}/post`, {
        data: { payableLedgerId: postWithPayableLedgerId, taxLedgerId: null },
      });
      expect(posted.status(), await posted.text()).toBe(200);
      return (await posted.json()) as Bill;
    };

    // --- Seed Company A ---
    // Cash & bank: ₹2,00,000 bank + ₹25,000 cash + ₹50,000 receipt = ₹2,75,000
    // Receivables: ₹1,50,000 invoice - ₹50,000 receipt = ₹1,00,000
    // Payables: ₹60,000 posted bill
    // Period expenses: ₹60,000; Period revenue: ₹1,50,000; Net profit: ₹90,000
    // Project costs: ₹60,000 direct + ₹10,000 overhead = ₹70,000; Project margin: ₹1,50,000 - ₹70,000 = ₹80,000
    // Pending actions: 1 submitted bill awaiting approval
    revA = await createLedger(companyA.id, 'Contract Revenue A', 'income');
    expA = await createLedger(companyA.id, 'Site Materials Expense A', 'expense');
    const debtorsA = await createLedger(companyA.id, 'Sundry Debtors A', 'asset');
    const creditorsA = await createLedger(companyA.id, 'Sundry Creditors A', 'liability');
    const equityA = await createLedger(companyA.id, 'Share Capital A', 'equity');
    const custA = await createParty(companyA.id, 'CUS-A', 'Alpha Builders Ltd', 'customer');
    const supA = await createParty(companyA.id, 'SUP-A', 'Alpha Steel Corp', 'supplier');

    bankA = await createAccount(companyA.id, {
      accountType: 'bank',
      name: 'Alpha HDFC Bank',
      bankName: 'HDFC Bank',
      accountNumber: '502000100101',
      ifsc: 'HDFC0001234',
      openingBalancePaise: rupees(200_000),
      openingContraLedgerId: equityA.id,
    });
    await createAccount(companyA.id, {
      accountType: 'cash',
      name: 'Alpha Site Cash',
      openingBalancePaise: rupees(25_000),
      openingContraLedgerId: equityA.id,
    });

    const projARes = await ownerApi.post(`/api/c/${companyA.id}/projects`, {
      data: {
        code: 'PRJ-ALPHA',
        name: 'Highway Overpass A',
        clientId: custA.id,
        contractValuePaise: rupees(1_000_000),
        status: 'active',
        budgets: { material: rupees(200_000) },
      },
    });
    expect(projARes.status(), await projARes.text()).toBe(201);
    const projA = (await projARes.json()) as ProjectDetail;

    const invA = await postInvoice(
      companyA.id,
      custA.id,
      projA.id,
      revA.id,
      debtorsA.id,
      d1,
      d1,
      150_000,
    );
    const recARes = await ownerApi.post(`/api/c/${companyA.id}/receipts`, {
      data: {
        partyId: custA.id,
        receiptDate: today,
        mode: 'bank_transfer',
        reference: `UTR-${randomDigits(5)}`,
        receivedIntoLedgerId: bankA.ledgerId,
        receivableLedgerId: debtorsA.id,
        narration: 'Part receipt against RA-1',
        amountPaise: rupees(50_000),
        allocations: [{ invoiceId: invA.id, amountPaise: rupees(50_000) }],
      },
    });
    expect(recARes.status(), await recARes.text()).toBe(201);

    await createSubmittedBill(companyA.id, supA.id, projA.id, expA.id, today, today, 60_000, creditorsA.id);
    const ovhARes = await ownerApi.post(`/api/c/${companyA.id}/projects/${projA.id}/overheads`, {
      data: {
        allocationDate: today,
        description: 'Site crane supervision overhead',
        amountPaise: rupees(10_000),
      },
    });
    expect(ovhARes.status(), await ovhARes.text()).toBe(201);
    await createSubmittedBill(companyA.id, supA.id, projA.id, expA.id, today, today, 15_000, null);

    // --- Seed Company B ---
    // Cash & bank: ₹1,00,000 bank + ₹10,000 petty cash = ₹1,10,000
    // Receivables: ₹80,000 open invoice
    // Payables: ₹35,000 open bill
    // Period expenses: ₹35,000; Period revenue: ₹80,000; Net profit: ₹45,000
    // Project costs: ₹35,000; Project margin: ₹80,000 - ₹35,000 = ₹45,000
    // Pending actions: 1 submitted bill + 1 pending variation = 2
    const revB = await createLedger(companyB.id, 'Contract Revenue B', 'income');
    const expB = await createLedger(companyB.id, 'Site Materials Expense B', 'expense');
    const debtorsB = await createLedger(companyB.id, 'Sundry Debtors B', 'asset');
    const creditorsB = await createLedger(companyB.id, 'Sundry Creditors B', 'liability');
    const equityB = await createLedger(companyB.id, 'Share Capital B', 'equity');
    const custB = await createParty(companyB.id, 'CUS-B', 'Beta Rail Authority', 'customer');
    const supB = await createParty(companyB.id, 'SUP-B', 'Beta Cement Works', 'supplier');

    await createAccount(companyB.id, {
      accountType: 'bank',
      name: 'Beta ICICI Bank',
      bankName: 'ICICI Bank',
      accountNumber: '000405009911',
      ifsc: 'ICIC0000004',
      openingBalancePaise: rupees(100_000),
      openingContraLedgerId: equityB.id,
    });
    await createAccount(companyB.id, {
      accountType: 'petty_cash',
      name: 'Beta Site Petty Cash',
      openingBalancePaise: rupees(10_000),
      openingContraLedgerId: equityB.id,
    });

    const projBRes = await ownerApi.post(`/api/c/${companyB.id}/projects`, {
      data: {
        code: 'PRJ-BETA',
        name: 'Metro Depot B',
        clientId: custB.id,
        contractValuePaise: rupees(500_000),
        status: 'active',
      },
    });
    expect(projBRes.status(), await projBRes.text()).toBe(201);
    const projB = (await projBRes.json()) as ProjectDetail;

    await postInvoice(companyB.id, custB.id, projB.id, revB.id, debtorsB.id, today, today, 80_000);
    await createSubmittedBill(companyB.id, supB.id, projB.id, expB.id, d1, d1, 35_000, creditorsB.id);
    await createSubmittedBill(companyB.id, supB.id, projB.id, expB.id, today, today, 12_000, null);
    const varBRes = await ownerApi.post(`/api/c/${companyB.id}/projects/${projB.id}/variations`, {
      data: {
        variationDate: today,
        title: 'Additional foundation piling',
        amountPaise: rupees(20_000),
      },
    });
    expect(varBRes.status(), await varBRes.text()).toBe(201);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('web: non-owner cannot open owner dashboard via nav, route, or API', async ({
    appPage,
    openRoute,
    target,
  }) => {
    test.skip(target !== 'web', 'Web authorization test runs in the web project.');

    await signIn(appPage, accountant);
    await expect(sideNav(appPage).getByRole('link', { name: 'Owner dashboard' })).toHaveCount(0);

    const apiRes = await accountantApi.get(
      `/api/owner/dashboard?companyIds=${companyA.id},${companyB.id}`,
    );
    expect(apiRes.status()).toBe(403);

    await openRoute(`/owner-dashboard?companyIds=${companyA.id},${companyB.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
    await expect(
      appPage.getByText('Only the group owner can view the owner dashboard.'),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Go to home' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
  });

  test('web: Ex 1 — owner selects A and B, sees exact combined KPIs, toggles A alone, and drills into A ledgers', async ({
    appPage,
    target,
  }) => {
    test.skip(target !== 'web', 'Web dashboard flow runs in the web project.');

    await signIn(appPage, owner);

    const dashLink = sideNav(appPage).getByRole('link', { name: 'Owner dashboard' });
    await expect(dashLink).toBeVisible();
    await dashLink.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Owner dashboard' }),
    ).toBeVisible({ timeout: 15_000 });

    // Select Company A and Company B -> combined totals equal exact sum of A + B.
    await selectCompaniesInDashboard(appPage, [companyA, companyB]);
    await expectKpis(appPage, {
      cashAndBank: 385_000,
      receivables: 180_000,
      payables: 95_000,
      expenses: 95_000,
      netProfit: 135_000,
      projectCosts: 105_000,
      projectMargin: 125_000,
      pendingActions: 3,
    });

    const byCompanyGrid = appPage.getByRole('grid', { name: 'Owner dashboard by company' });
    await expect(byCompanyGrid.getByRole('row')).toHaveCount(3);
    const rowA = byCompanyGrid.getByRole('row', { name: new RegExp(companyA.code) });
    await expect(rowA).toContainText(money(275_000));
    await expect(rowA).toContainText(money(100_000));
    await expect(rowA).toContainText(money(60_000));
    await expect(rowA).toContainText(money(70_000));
    await expect(rowA).toContainText(money(80_000));

    const rowB = byCompanyGrid.getByRole('row', { name: new RegExp(companyB.code) });
    await expect(rowB).toContainText(money(110_000));
    await expect(rowB).toContainText(money(80_000));
    await expect(rowB).toContainText(money(35_000));
    await expect(rowB).toContainText(money(45_000));

    // Narrow to Company A alone -> KPIs update to Company A figures.
    await toggleCompanyInDashboard(appPage, companyB);
    await expect(byCompanyGrid.getByRole('row')).toHaveCount(2);
    await expectKpis(appPage, {
      cashAndBank: 275_000,
      receivables: 100_000,
      payables: 60_000,
      expenses: 60_000,
      netProfit: 90_000,
      projectCosts: 70_000,
      projectMargin: 80_000,
      pendingActions: 1,
    });

    // Add Company B back -> combined figures update cleanly.
    await toggleCompanyInDashboard(appPage, companyB);
    await expect(byCompanyGrid.getByRole('row')).toHaveCount(3);
    await expectKpis(appPage, {
      cashAndBank: 385_000,
      receivables: 180_000,
      payables: 95_000,
      expenses: 95_000,
      netProfit: 135_000,
      projectCosts: 105_000,
      projectMargin: 125_000,
      pendingActions: 3,
    });

    // Drill down into Company A's Ledgers -> verifies URL, Company A ledgers & exact balance.
    await rowA.getByRole('link', { name: 'Ledgers', exact: true }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyA.id}/ledgers`));
    await expect(appPage.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    await expect(appPage.getByRole('main').getByText(companyA.legalName)).toBeVisible();

    const ledgersGrid = appPage.getByRole('grid', { name: 'Ledgers' });
    await expect(ledgersGrid.getByRole('row', { name: new RegExp(bankA.name) })).toContainText(
      `${money(250_000)} Dr`,
    );
    await expect(ledgersGrid.getByRole('row', { name: new RegExp(revA.name) })).toContainText(
      `${money(150_000)} Cr`,
    );
    await expect(ledgersGrid.getByRole('row', { name: new RegExp(expA.name) })).toContainText(
      `${money(60_000)} Dr`,
    );

    await ledgersGrid.getByRole('row', { name: new RegExp(bankA.name) }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: bankA.name })).toBeVisible();
    await expect(appPage.getByLabel('Closing balance', { exact: true })).toHaveText(
      `${money(250_000)} Dr`,
    );
  });

  test('desktop: non-owner cannot access owner dashboard online or offline', async ({
    playwright,
    target,
  }) => {
    test.skip(target !== 'desktop', 'Desktop non-owner test runs in the desktop project.');

    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    try {
      const { page } = desktop;
      await signIn(page, accountant);
      await approveDesktopDevice(page, ownerApi, `ODA${randomDigits(3)}`);
      await expect(page.getByRole('region', { name: 'This device' })).toContainText(
        'Offline database synced',
      );

      await expect(sideNav(page).getByRole('link', { name: 'Owner dashboard' })).toHaveCount(0);
      await page.evaluate(() => {
        window.location.hash = '/owner-dashboard';
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
      await expect(
        page.getByText('Only the group owner can view the owner dashboard.'),
      ).toBeVisible();
    } finally {
      await desktop.close();
    }

    // Verify offline non-owner is also blocked with 403 -> Access denied.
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
      await expect(sideNav(page).getByRole('link', { name: 'Owner dashboard' })).toHaveCount(0);
      await page.evaluate(() => {
        window.location.hash = '/owner-dashboard';
      });
      await expect(page.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
      await expect(
        page.getByText('Only the group owner can view the owner dashboard.'),
      ).toBeVisible();
    } finally {
      await desktop.close();
    }
  });

  test('desktop: owner approves device, views combined A+B figures online and offline, and drills into Company A ledgers', async ({
    playwright,
    target,
  }) => {
    test.skip(target !== 'desktop', 'Desktop owner test runs in the desktop project.');

    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    try {
      const { page } = desktop;
      await signIn(page, owner);
      await approveDesktopDevice(page, ownerApi, `ODO${randomDigits(3)}`);
      await expect(page.getByRole('region', { name: 'This device' })).toContainText(
        'Offline database synced',
      );

      // 1. Online inside Electron Desktop: open Owner dashboard, select A + B, verify combined KPIs.
      const dashLink = sideNav(page).getByRole('link', { name: 'Owner dashboard' });
      await expect(dashLink).toBeVisible();
      await dashLink.click();
      await expect(page.getByRole('heading', { level: 1, name: 'Owner dashboard' })).toBeVisible({
        timeout: 15_000,
      });

      await selectCompaniesInDashboard(page, [companyA, companyB]);
      await expectKpis(page, {
        cashAndBank: 385_000,
        receivables: 180_000,
        payables: 95_000,
        expenses: 95_000,
        netProfit: 135_000,
        projectCosts: 105_000,
        projectMargin: 125_000,
        pendingActions: 3,
      });

      // Drill down into Company A's Ledgers inside Desktop.
      const byCompanyGrid = page.getByRole('grid', { name: 'Owner dashboard by company' });
      const rowA = byCompanyGrid.getByRole('row', { name: new RegExp(companyA.code) });
      await rowA.getByRole('link', { name: 'Ledgers', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/c/${companyA.id}/ledgers`));
      await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
      await expect(page.getByRole('main').getByText(companyA.legalName)).toBeVisible();

      const ledgersGrid = page.getByRole('grid', { name: 'Ledgers' });
      await expect(ledgersGrid.getByRole('row', { name: new RegExp(bankA.name) })).toContainText(
        `${money(250_000)} Dr`,
      );
      await ledgersGrid.getByRole('row', { name: new RegExp(bankA.name) }).click();
      await expect(page.getByRole('heading', { level: 1, name: bankA.name })).toBeVisible();
      await expect(page.getByLabel('Closing balance', { exact: true })).toHaveText(
        `${money(250_000)} Dr`,
      );
    } finally {
      await desktop.close();
    }

    // 2. Offline inside Electron Desktop: cached data computes matching combined A+B figures.
    desktop = await launchDesktop(playwright, {
      profileDir,
      servers: { lan: UNREACHABLE_LAN, tailscale: '' },
    });
    try {
      const { page } = desktop;
      await expect(page.getByRole('region', { name: 'Server connection' })).toContainText(
        'Working offline — server unreachable',
      );
      await signIn(page, owner);
      await expect(page.getByRole('banner')).toContainText('Working offline');

      await sideNav(page).getByRole('link', { name: 'Owner dashboard' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Owner dashboard' })).toBeVisible({
        timeout: 15_000,
      });

      await selectCompaniesInDashboard(page, [companyA, companyB]);
      await expectKpis(page, {
        cashAndBank: 385_000,
        receivables: 180_000,
        payables: 95_000,
        expenses: 95_000,
        netProfit: 135_000,
        projectCosts: 105_000,
        projectMargin: 125_000,
        pendingActions: 3,
      });

      const byCompanyGrid = page.getByRole('grid', { name: 'Owner dashboard by company' });
      const rowA = byCompanyGrid.getByRole('row', { name: new RegExp(companyA.code) });
      await rowA.getByRole('link', { name: 'Ledgers', exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/c/${companyA.id}/ledgers`));
      await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
    } finally {
      await desktop.close();
    }
  });
});
