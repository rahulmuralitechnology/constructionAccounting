import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Bill,
  type Company,
  type FinancialYear,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

test.describe('F5.08 — Budget versus actual', () => {
  test.skip(({ target }) => target !== 'web', 'Budget vs actual is verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let accountant: TestUser;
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
      expect(response.ok()).toBe(true);
      return api;
    };

    const owner = createUser('f508-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Budget Versus Actual');
    accountant = createUser('f508-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('f508-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/bill`, {
      data: {
        steps: [
          {
            name: 'Bill review',
            approverRole: 'approver',
            minAmountPaise: null,
            maxAmountPaise: null,
            projectId: null,
          },
        ],
      },
    });
    expect(wfRes.ok(), await wfRes.text()).toBe(true);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('Ex 13 — ₹5,00,000 budget vs ₹5,60,000 actual shows ₹60,000 / 12% overspend with drill-down', async ({
    appPage,
  }) => {
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const ym = years[0]!.periods[0]!.startDate.slice(0, 7);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };
    const materialLedger = await createLedger('Cement and Steel Purchases', 'expense');
    const labourLedger = await createLedger('Masonry Labour Wages', 'expense');
    const payableLedger = await createLedger('Trade Payables', 'liability');

    const createParty = async (code: string, name: string, type: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type, paymentTermsDays: 30 },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };
    const supplier = await createParty('SUP-MAT', 'Shakti Building Materials', 'supplier');
    const crew = await createParty('LAB-GANG', 'Deccan Labour Gang', 'labour_contractor');

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'TWR-13',
        name: 'Lakeview Residential Tower',
        status: 'active',
        budgets: { material: rupees(500_000), labour: rupees(200_000) },
      },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    const project = (await projectRes.json()) as { id: string };

    const postBill = async (
      party: Party,
      invoice: string,
      day: string,
      description: string,
      ledger: Ledger,
      amount: number,
    ) => {
      const createRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: party.id,
          supplierInvoiceNumber: invoice,
          invoiceDate: `${ym}-${day}`,
          dueDate: `${ym}-28`,
          narration: description,
          lines: [
            {
              description,
              ledgerId: ledger.id,
              quantityMilli: 1_000,
              ratePaise: rupees(amount),
              taxRate: 0,
              projectId: project.id,
              siteId: null,
            },
          ],
        },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const draft = (await createRes.json()) as Bill;
      const subRes = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/submit`);
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as Bill;
      const appRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'OK' } },
      );
      expect(appRes.ok(), await appRes.text()).toBe(true);
      const postRes = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/post`, {
        data: { payableLedgerId: payableLedger.id, taxLedgerId: null, tdsLedgerId: null },
      });
      expect(postRes.ok(), await postRes.text()).toBe(true);
    };

    await postBill(supplier, 'SBM/301', '05', 'OPC cement 53 grade', materialLedger, 300_000);
    await postBill(supplier, 'SBM/302', '12', 'TMT steel bars', materialLedger, 260_000);
    await postBill(crew, 'DLG/77', '15', 'Blockwork labour', labourLedger, 150_000);

    // Sign in through the UI and open the project.
    await appPage.getByLabel('Email').fill(accountant.email);
    await appPage.getByLabel('Password').fill(accountant.password);
    await appPage.getByRole('button', { name: 'Sign in' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await sideNav(appPage).getByRole('link', { name: 'Projects', exact: true }).click();
    await appPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: /TWR-13/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Lakeview Residential Tower' }),
    ).toBeVisible();

    const section = appPage.getByRole('region', { name: 'Budget vs actual' });
    const table = section.getByRole('table', { name: 'Budget vs actual by category' });
    const materialRow = table.getByRole('row', { name: /^Material/ });
    const cells = materialRow.getByRole('cell');
    await expect(cells.nth(1)).toHaveText(money(500_000));
    await expect(cells.nth(2)).toHaveText(money(560_000));
    await expect(cells.nth(3)).toHaveText(money(60_000));
    await expect(cells.nth(4)).toHaveText('12%');
    await expect(cells.nth(5)).toHaveText('12% overspend');

    const labourCells = table.getByRole('row', { name: /^Labour/ }).getByRole('cell');
    await expect(labourCells.nth(1)).toHaveText(money(200_000));
    await expect(labourCells.nth(2)).toHaveText(money(150_000));
    await expect(labourCells.nth(3)).toHaveText(formatPaise(-rupees(50_000)));
    await expect(labourCells.nth(4)).toHaveText('-25%');
    await expect(labourCells.nth(5)).toHaveText('25% under');

    const totalCells = table.getByRole('row', { name: /^Total/ }).getByRole('cell');
    await expect(totalCells.nth(1)).toHaveText(money(700_000));
    await expect(totalCells.nth(2)).toHaveText(money(710_000));

    // Drill down into Material.
    await materialRow.getByRole('button', { name: 'Material' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Material transactions' });
    await expect(dialog).toBeVisible();
    const txns = dialog.getByRole('table', { name: 'Category transactions' });
    await expect(txns.getByRole('row')).toHaveCount(3);
    await expect(txns.getByRole('row', { name: /SBM\/301/ })).toContainText(money(300_000));
    await expect(txns.getByRole('row', { name: /SBM\/302/ })).toContainText(money(260_000));
    await expect(txns).not.toContainText('DLG/77');

    await txns.getByRole('link', { name: /SBM\/302/ }).click();
    await expect(appPage).toHaveURL(/\/bills\//);
  });
});
