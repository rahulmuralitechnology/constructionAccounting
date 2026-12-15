import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BankAccount,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(
    page
      .getByRole('heading', { level: 1, name: /^Welcome/ })
      .or(page.getByRole('navigation', { name: 'Side navigation' }))
      .first(),
  ).toBeVisible();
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

test.describe('Plain-English report summaries', () => {
  test.describe.configure({ mode: 'serial', timeout: 60_000 });
  test.use({ actionTimeout: 6_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let company: Company;
  let project: { id: string; code: string; name: string };

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('ux-f906-owner', { owner: true });
    accountant = createUser('ux-f906-acct');

    const ownerApi = await loginApi(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'ReportSummaries');
    grantCompany(accountant.email, company.code, 'accountant');

    const acctApi = await loginApi(playwright, accountant);
    const today = todayInIndia();

    // Seed supplier & client
    const supRes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SP${randomDigits(3)}`,
        name: 'Deccan Steel Corp',
        stateCode: '27',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    const supplier = (await supRes.json()) as Party;

    const cliRes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CL${randomDigits(3)}`,
        name: 'Skyline Builders',
        stateCode: '27',
      },
    });
    expect(cliRes.status(), await cliRes.text()).toBe(201);
    const client = (await cliRes.json()) as Party;

    const ledgersRes = await acctApi.get(`/api/c/${company.id}/ledgers?balances=false`);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    const otherIncome = ledgers.find((l) => l.name === 'Other Income')!;
    const materialExp = ledgers.find((l) => l.name === 'Material Purchases')!;
    const contractBilling = ledgers.find((l) => l.name === 'Contract Billing')!;
    const apLedger = ledgers.find((l) => l.name === 'Trade Payables')!;
    const arLedger = ledgers.find((l) => l.name === 'Trade Receivables')!;
    const inputGstLedger =
      ledgers.find((l) => l.name === 'Input GST (Claimable)') ??
      ledgers.find((l) => l.nature === 'asset' && /GST/i.test(l.name))!;
    const outputGstLedger =
      ledgers.find((l) => l.name === 'Output GST Payable') ??
      ledgers.find((l) => l.nature === 'liability' && /GST/i.test(l.name))!;
    const tdsLedger =
      ledgers.find((l) => l.name === 'TDS Payable') ??
      ledgers.find((l) => l.nature === 'liability' && /TDS/i.test(l.name))!;

    const bankRes = await acctApi.post(`/api/c/${company.id}/bank-accounts`, {
      data: {
        accountType: 'bank',
        name: 'SBI Project Bank',
        bankName: 'SBI',
        accountNumber: '302000123456',
        ifsc: 'SBIN0000123',
        openingBalancePaise: 5_00_000_00,
        openingContraLedgerId: otherIncome.id,
      },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);
    (await bankRes.json()) as BankAccount;

    const prjRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PRJ-${randomDigits(3)}`,
        name: 'Skyline Phase 1',
        clientId: client.id,
        contractValuePaise: 25_00_000_00,
        status: 'active',
        startDate: today,
      },
    });
    expect(prjRes.status(), await prjRes.text()).toBe(201);
    project = (await prjRes.json()) as { id: string; code: string; name: string };

    // Post 1 Client Invoice (₹50,000 + 18% GST = ₹9,000 Output GST) and 1 Purchase Bill (₹20,000 + 18% GST = ₹3,600 Input ITC, TDS 194C 1% = ₹200) for Reports verification
    const reportInvRes = await acctApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: client.id,
        invoiceDate: today,
        dueDate: today,
        projectId: project.id,
        siteId: null,
        customerGstin: '',
        placeOfSupply: '27',
        narration: 'Phase 1 execution billing',
        retentionRateBp: 0,
        retentionReleaseDate: null,
        lines: [
          {
            description: 'RCC Superstructure',
            ledgerId: contractBilling.id,
            quantityMilli: 1000,
            ratePaise: 50_000_00,
            taxRate: 18,
          },
        ],
      },
    });
    expect(reportInvRes.status(), await reportInvRes.text()).toBe(201);
    const reportInv = (await reportInvRes.json()) as { id: string };
    const postRepInv = await acctApi.post(`/api/c/${company.id}/invoices/${reportInv.id}/post`, {
      data: { receivableLedgerId: arLedger.id, taxLedgerId: outputGstLedger.id },
    });
    expect(postRepInv.status(), await postRepInv.text()).toBe(200);

    const reportBillRes = await acctApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: `REP-B-${randomDigits(4)}`,
        invoiceDate: today,
        dueDate: today,
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        tdsSection: '194C',
        tdsRateBp: 100,
        narration: 'Reinforcement steel supply',
        lines: [
          {
            description: 'TMT Bars',
            ledgerId: materialExp.id,
            projectId: project.id,
            quantityMilli: 1000,
            ratePaise: 20_000_00,
            taxRate: 18,
          },
        ],
      },
    });
    expect(reportBillRes.status(), await reportBillRes.text()).toBe(201);
    const reportBill = (await reportBillRes.json()) as { id: string };
    const postRepBill = await acctApi.post(`/api/c/${company.id}/bills/${reportBill.id}/post`, {
      data: {
        payableLedgerId: apLedger.id,
        taxLedgerId: inputGstLedger.id,
        tdsLedgerId: tdsLedger.id,
      },
    });
    expect(postRepBill.status(), await postRepBill.text()).toBe(200);

    await acctApi.dispose();
    await ownerApi.dispose();
  });

  test('reports keep statutory CA names with 1-line explanations and accurate plain-English summary strips', async ({
    appPage,
    openRoute,
  }) => {
    await signIn(appPage, owner);

    // Profit & Loss
    await openRoute(`/c/${company.id}/profit-and-loss`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Profit & Loss' })).toBeVisible();
    await expect(
      appPage.getByText('Income earned minus expenses for the selected period'),
    ).toBeVisible();
    const plSummary = appPage.getByRole('region', { name: 'Plain-English report summary' });
    await expect(plSummary.getByLabel('Total earned (Income)')).toHaveText('₹50,000.00');
    await expect(plSummary.getByLabel('Total spent (Expenses)')).toHaveText('₹20,000.00');
    await expect(plSummary.getByLabel('Net Profit')).toHaveText('₹30,000.00');

    // Balance Sheet
    await openRoute(`/c/${company.id}/balance-sheet`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Balance Sheet' })).toBeVisible();
    await expect(
      appPage.getByText('Snapshot of what the company owns, owes, and its net worth'),
    ).toBeVisible();
    const bsSummary = appPage.getByRole('region', { name: 'Plain-English report summary' });
    await expect(bsSummary.getByLabel('Balance check')).toHaveText('Balanced');

    // Trial Balance
    await openRoute(`/c/${company.id}/trial-balance`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Trial Balance' })).toBeVisible();
    await expect(
      appPage.getByText('Summary of all account balances verifying debits equal credits'),
    ).toBeVisible();

    // General Ledger
    await openRoute(`/c/${company.id}/general-ledger`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'General Ledger' })).toBeVisible();
    await expect(
      appPage.getByText('Full chronological transaction history for any account'),
    ).toBeVisible();

    // Overdue & Pending (Ageing)
    await openRoute(`/c/${company.id}/ageing`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Overdue & Pending' }),
    ).toBeVisible();
    await expect(appPage.getByText('Who owes us and who we owe (Ageing)')).toBeVisible();
    const ageingSummary = appPage.getByRole('region', { name: 'Plain-English report summary' });
    await expect(ageingSummary.getByLabel('To collect from clients (Receivables)')).toHaveText(
      '₹59,000.00',
    );
    await expect(ageingSummary.getByLabel('To pay suppliers (Payables)')).toHaveText('₹23,400.00');

    // Cash Flow
    await openRoute(`/c/${company.id}/cash-flow`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Cash Flow' })).toBeVisible();
    await expect(
      appPage.getByText('How cash moved in and out across operations, investments, and financing'),
    ).toBeVisible();
    await expect(
      appPage.getByRole('region', { name: 'Plain-English report summary' }),
    ).toBeVisible();

    // Project Reports
    await openRoute(`/c/${company.id}/project-reports?projectId=${project.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Project Reports' })).toBeVisible();
    const prjSummary = appPage.getByRole('region', { name: 'Plain-English report summary' });
    await expect(prjSummary.getByLabel('Costs recorded')).toHaveText('₹20,000.00');
    await expect(prjSummary.getByLabel('Billed to client')).toHaveText('₹50,000.00');

    // Tax Reports (GST & TDS)
    await openRoute(`/c/${company.id}/tax-reports`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Tax Reports (GST & TDS)' }),
    ).toBeVisible();
    const taxSummary = appPage.getByRole('region', { name: 'Plain-English report summary' });
    await expect(taxSummary.getByLabel('Output GST (Collected on sales)')).toHaveText('₹9,000.00');
    await expect(taxSummary.getByLabel('Claimable GST (Input ITC)')).toHaveText('₹3,600.00');
    await expect(taxSummary.getByLabel('Net GST payable')).toHaveText('₹5,400.00');
    await expect(taxSummary.getByLabel('TDS deducted on bills')).toHaveText('₹200.00');
  });
});
