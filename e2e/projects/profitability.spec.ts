import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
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

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const rupees = (amount: number) => Math.round(amount * 100);
const money = (amount: number) => formatPaise(rupees(amount));

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

test.describe('F5.09 — Project profitability', () => {
  test.skip(({ target }) => target !== 'web', 'Project profitability is verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let pmApi: APIRequestContext;
  let pm: TestUser;
  let pmId: string;
  let company: Company;

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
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
    };

    const owner = createUser('f509-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Project Profitability');

    const accountant = createUser('f509-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('f509-approver');
    grantCompany(approver.email, company.code, 'approver');
    pm = createUser('f509-pm');
    grantCompany(pm.email, company.code, 'project_manager');

    accountantApi = await login(accountant);
    approverApi = await login(approver);
    pmApi = await login(pm);

    const sessionRes = await pmApi.get('/api/auth/session');
    expect(sessionRes.ok(), await sessionRes.text()).toBe(true);
    pmId = ((await sessionRes.json()) as { user: { id: string } }).user.id;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
    await pmApi.dispose();
  });

  test('profitability figures match contract value, net billed revenue, direct costs, and allocated overheads', async ({
    appPage,
  }) => {
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const openPeriod = years[0]!.periods.find((p) => p.startDate <= today && today <= p.endDate);
    const txDate = openPeriod ? today : years[0]!.periods[0]!.startDate;

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };

    const revenueLedger = await createLedger('Contract Revenue', 'income');
    const salesReturnsLedger = await createLedger('Sales Returns & Allowances', 'income');
    const debtorsLedger = await createLedger('Trade Receivables', 'asset');
    const inputGstLedger = await createLedger('Input GST Credit', 'asset');
    const outputGstLedger = await createLedger('Output GST Payable', 'liability');
    const payableLedger = await createLedger('Trade Payables', 'liability');
    const materialLedger = await createLedger('Cement and Steel Purchases', 'expense');
    const labourLedger = await createLedger('Masonry Labour Wages', 'expense');

    const createParty = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type, stateCode: '27', paymentTermsDays: 30 },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };

    const client = await createParty('CUS-MTR', 'Maharashtra Metro Rail Corp', 'customer');
    const supplier = await createParty('SUP-STL', 'Konkan Steel & Cement', 'supplier');
    const contractor = await createParty('LAB-KRN', 'Kaveri Civil Crew', 'labour_contractor');

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'PRJ-509',
        name: 'Metro Depot Expansion',
        clientId: client.id,
        location: 'Pune',
        managerUserId: pmId,
        contractValuePaise: rupees(1_000_000),
        status: 'active',
        sites: [{ code: 'DEP-A', name: 'Depot Block A', location: 'Bay 1', status: 'active' }],
      },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    const project = (await projectRes.json()) as ProjectDetail;
    const site = project.sites[0]!;

    // Seed direct costs across categories totaling ₹3,20,000.00 (plus an unposted draft bill).
    const createBill = async (
      party: Party,
      invoiceNo: string,
      description: string,
      ledger: Ledger,
      amountRupees: number,
      taxRate: number,
      post: boolean,
    ) => {
      const createRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: party.id,
          supplierInvoiceNumber: invoiceNo,
          invoiceDate: txDate,
          dueDate: txDate,
          narration: description,
          lines: [
            {
              description,
              ledgerId: ledger.id,
              quantityMilli: 1_000,
              ratePaise: rupees(amountRupees),
              taxRate,
              projectId: project.id,
              siteId: site.id,
            },
          ],
        },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const draft = (await createRes.json()) as Bill;
      if (!post) return draft;
      const subRes = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/submit`);
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as Bill;
      const appRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'Approved' } },
      );
      expect(appRes.ok(), await appRes.text()).toBe(true);
      const postRes = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/post`, {
        data: {
          payableLedgerId: payableLedger.id,
          taxLedgerId: taxRate > 0 ? inputGstLedger.id : null,
          tdsLedgerId: null,
        },
      });
      expect(postRes.ok(), await postRes.text()).toBe(true);
      return (await postRes.json()) as Bill;
    };

    // Material bill: ₹1,80,000 pre-tax + 18% GST -> ₹1,80,000 direct cost.
    await createBill(
      supplier,
      'KSC/101',
      'Structural steel supply',
      materialLedger,
      180_000,
      18,
      true,
    );
    // Labour bill: ₹95,000 -> ₹95,000 direct cost.
    await createBill(
      contractor,
      'KCC/201',
      'Foundation masonry crew',
      labourLedger,
      95_000,
      0,
      true,
    );
    // Draft supplier bill: ₹50,000 -> must NOT be included in direct costs.
    await createBill(
      supplier,
      'KSC/DRAFT',
      'Unposted cement supply',
      materialLedger,
      50_000,
      0,
      false,
    );

    // Equipment hire (no GL voucher): 10 days × ₹4,500 = ₹45,000 direct cost -> total direct cost ₹3,20,000.
    const hireRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${project.id}/equipment-hires`,
      {
        data: {
          equipment: 'Tower crane',
          siteId: site.id,
          supplierId: supplier.id,
          rateBasis: 'day',
          ratePaise: rupees(4_500),
          durationMilli: 10_000,
          startDate: txDate,
          reference: 'HIRE-509',
        },
      },
    );
    expect(hireRes.status(), await hireRes.text()).toBe(201);

    // Seed client invoices: two posted (₹4,00,000 + ₹2,00,000 pre-tax, 18% GST) + one draft (₹1,50,000).
    const createClientInvoice = async (
      description: string,
      amountRupees: number,
      taxRate: number,
      post: boolean,
    ) => {
      const createRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
        data: {
          partyId: client.id,
          invoiceDate: txDate,
          dueDate: txDate,
          projectId: project.id,
          siteId: site.id,
          placeOfSupply: '27',
          narration: description,
          lines: [
            {
              description,
              ledgerId: revenueLedger.id,
              quantityMilli: 1_000,
              ratePaise: rupees(amountRupees),
              taxRate,
            },
          ],
        },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const draft = (await createRes.json()) as Invoice;
      if (!post) return draft;
      const subRes = await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/submit`);
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as Invoice;
      const appRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'Approved' } },
      );
      expect(appRes.ok(), await appRes.text()).toBe(true);
      const postRes = await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/post`, {
        data: {
          receivableLedgerId: debtorsLedger.id,
          taxLedgerId: taxRate > 0 ? outputGstLedger.id : null,
          retentionLedgerId: null,
        },
      });
      expect(postRes.ok(), await postRes.text()).toBe(true);
      return (await postRes.json()) as Invoice;
    };

    const postedInv1 = await createClientInvoice('RA Bill 1 — Piling works', 400_000, 18, true);
    await createClientInvoice('RA Bill 2 — Plinth beams', 200_000, 18, true);
    // Draft invoice must NOT count toward billed revenue.
    await createClientInvoice('RA Bill 3 — Draft super-structure', 150_000, 18, false);

    // Posted credit note against Invoice #1: ₹50,000 pre-tax + 18% GST -> net billed revenue ₹5,50,000.
    const cnRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${postedInv1.id}/credit-notes`,
      {
        data: {
          noteDate: txDate,
          reason: 'Piling depth measurement reduction',
          returnLedgerId: salesReturnsLedger.id,
          amountPaise: rupees(50_000),
          taxRate: 18,
          taxLedgerId: outputGstLedger.id,
        },
      },
    );
    expect(cnRes.status(), await cnRes.text()).toBe(201);

    // Sign in as assigned project manager and open the project page.
    await signIn(appPage, pm);
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await sideNav(appPage).getByRole('link', { name: 'Projects', exact: true }).click();
    await appPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: /PRJ-509/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Metro Depot Expansion' }),
    ).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Project profitability' });
    await expect(
      section.getByRole('heading', { level: 2, name: 'Project profitability' }),
    ).toBeVisible();
    const summaryTable = section.getByRole('table', { name: 'Project profitability summary' });

    const expectSummaryRow = async (label: string, expectedText: string) => {
      const row = summaryTable.getByRole('row', {
        name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`),
      });
      await expect(row.getByRole('cell').nth(2)).toHaveText(expectedText);
    };

    // Before overhead allocation: gross/net margin ₹2,30,000 (41.82%).
    await expectSummaryRow('Contract value', money(1_000_000));
    await expectSummaryRow('Billed revenue', money(550_000));
    await expectSummaryRow('Unbilled contract', money(450_000));
    await expectSummaryRow('Direct costs', money(320_000));
    await expectSummaryRow('Allocated overheads', money(0));
    await expectSummaryRow('Total costs', money(320_000));
    await expectSummaryRow('Gross margin', money(230_000));
    await expectSummaryRow('Net margin', money(230_000));
    await expectSummaryRow('Margin %', '41.82%');

    // Allocate ₹40,000 overhead through the UI dialog.
    await section.getByRole('button', { name: 'Allocate overhead' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Allocate overhead' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Save allocation' }).click();
    await expect(dialog).toContainText('Enter an overhead description.');
    await expect(dialog).toContainText('Enter an amount greater than zero.');

    await dialog.getByLabel(/^Description/).fill('Head office engineering supervision');
    await dialog.getByLabel(/^Amount \(₹\)/).fill('40000');
    await dialog.getByLabel(/^Notes/).fill('November HO allocation');
    await dialog.getByRole('button', { name: 'Save allocation' }).click();
    await expect(dialog).toBeHidden();
    await expect(appPage.getByText('Overhead allocated.', { exact: true })).toBeVisible();

    // Verify updated profitability figures and itemized overhead row.
    const verifyFinalFigures = async () => {
      await expectSummaryRow('Contract value', money(1_000_000));
      await expectSummaryRow('Billed revenue', money(550_000));
      await expectSummaryRow('Unbilled contract', money(450_000));
      await expectSummaryRow('Direct costs', money(320_000));
      await expectSummaryRow('Allocated overheads', money(40_000));
      await expectSummaryRow('Total costs', money(360_000));
      await expectSummaryRow('Gross margin', money(230_000));
      await expectSummaryRow('Net margin', money(190_000));
      await expectSummaryRow('Margin %', '34.55%');

      const overheadGrid = section.getByRole('grid', { name: 'Allocated overheads' });
      const overheadRow = overheadGrid.getByRole('row', {
        name: /Head office engineering supervision/,
      });
      await expect(overheadRow).toHaveCount(1);
      await expect(overheadRow).toContainText('November HO allocation');
      await expect(overheadRow).toContainText(money(40_000));
    };

    await verifyFinalFigures();

    // Persist across full page reload.
    await appPage.reload();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Metro Depot Expansion' }),
    ).toBeVisible();
    await verifyFinalFigures();

    // Closed project blocks new overhead allocation.
    const closeRes = await ownerApi.post(`/api/c/${company.id}/projects/${project.id}/close`);
    expect(closeRes.ok(), await closeRes.text()).toBe(true);

    const refusedRes = await pmApi.post(`/api/c/${company.id}/projects/${project.id}/overheads`, {
      data: {
        allocationDate: txDate,
        description: 'Blocked post-close overhead',
        amountPaise: rupees(10_000),
      },
    });
    expect(refusedRes.status()).toBe(400);
    expect(((await refusedRes.json()) as { message: string }).message).toContain('is closed');

    await appPage.reload();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Metro Depot Expansion' }),
    ).toBeVisible();
    await expect(section.getByRole('button', { name: 'Allocate overhead' })).toHaveCount(0);
    await verifyFinalFigures();
  });
});
