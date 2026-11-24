import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Bill,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const pageOf = (scope: Page | Locator): Page => ('page' in scope ? scope.page() : scope);

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, linkLabel: string, headingName = linkLabel) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: linkLabel, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: headingName })).toBeVisible();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

async function selectOption(scope: Page | Locator, label: string | RegExp, option: string | RegExp) {
  const matcher = typeof label === 'string' ? new RegExp(`^${label}`) : label;
  await scope.getByRole('combobox', { name: matcher }).click();
  await pageOf(scope)
    .getByRole('option', { name: option, exact: typeof option === 'string' })
    .click();
}

/** Types an ISO YYYY-MM-DD date into an MUI DatePicker field (DD/MM/YYYY). */
async function fillDate(scope: Page | Locator, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await pageOf(scope).keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => formatPaise(amount * 100);

test.describe('F6.08 TDS configuration and summaries', () => {
  test.skip(({ target }) => target !== 'web', 'TDS configuration and summaries run in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;

  let subcontractLedger: Ledger;
  let consultancyLedger: Ledger;
  let creditorsLedger: Ledger;
  let inputGstLedger: Ledger;
  let tdsPayableLedger: Ledger;

  let alphaContractor: Party;
  let betaContractor: Party;

  const submitApproveAndPost = async (billId: string, hasGst: boolean, hasTds: boolean) => {
    const submitRes = await accountantApi.post(`/api/c/${company.id}/bills/${billId}/submit`);
    expect(submitRes.status(), await submitRes.text()).toBe(200);
    const submitted = (await submitRes.json()) as Bill;
    const approveRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approveRes.status(), await approveRes.text()).toBe(200);
    const postRes = await accountantApi.post(`/api/c/${company.id}/bills/${billId}/post`, {
      data: {
        payableLedgerId: creditorsLedger.id,
        taxLedgerId: hasGst ? inputGstLedger.id : null,
        tdsLedgerId: hasTds ? tdsPayableLedger.id : null,
      },
    });
    expect(postRes.status(), await postRes.text()).toBe(200);
    return (await postRes.json()) as Bill;
  };

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };

    const owner = createUser('tds-cfg-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'TDS Configuration');

    accountant = createUser('tds-cfg-acct');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('tds-cfg-appr');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const createLedger = async (name: string, nature: 'expense' | 'liability' | 'asset') => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };

    subcontractLedger = await createLedger('Subcontract Civil', 'expense');
    consultancyLedger = await createLedger('Structural Consultancy', 'expense');
    creditorsLedger = await createLedger('Trade Payables', 'liability');
    inputGstLedger = await createLedger('Input GST Credit', 'asset');
    tdsPayableLedger = await createLedger('TDS Payable Control', 'liability');

    const createParty = async (code: string, name: string, pan: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type: 'subcontractor',
          stateCode: '27',
          pan,
          paymentTermsDays: 15,
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };

    alphaContractor = await createParty('SUB-ALPHA', 'Alpha Civil Works', 'AAACA1234A');
    betaContractor = await createParty('CON-BETA', 'Beta Earthmovers', 'AAACB5678B');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('configures TDS sections with rates & thresholds and assigns party default section', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TDS & summaries', 'TDS configuration and summary');

    // Configure 194C: 2% rate, ₹30,000 single bill, ₹1,00,000 annual FY threshold.
    await appPage.getByRole('button', { name: 'Add TDS section' }).click();
    const dialog = appPage.getByRole('dialog');
    await dialog.getByLabel(/^Section code/).fill('194C');
    await dialog.getByLabel(/^Description/).fill('Contractors and subcontractors');
    await dialog.getByLabel(/^Rate \(%\)/).fill('2');
    await dialog.getByLabel(/^Single bill threshold/).fill('30000');
    await dialog.getByLabel(/^Annual FY threshold/).fill('100000');
    await dialog.getByRole('button', { name: 'Create section' }).click();

    const sectionsGrid = appPage.getByRole('grid', { name: 'TDS sections' });
    const row194C = sectionsGrid.getByRole('row', { name: /194C/ });
    await expect(row194C).toContainText('2%');
    await expect(row194C).toContainText(rupees(30_000));
    await expect(row194C).toContainText(rupees(100_000));
    await expect(row194C).toContainText('Active');

    // Configure 194J as well (10%, annual ₹30,000) and verify Edit updates description cleanly.
    await appPage.getByRole('button', { name: 'Add TDS section' }).click();
    const dialogJ = appPage.getByRole('dialog');
    await dialogJ.getByLabel(/^Section code/).fill('194J');
    await dialogJ.getByLabel(/^Description/).fill('Technical services');
    await dialogJ.getByLabel(/^Rate \(%\)/).fill('10');
    await dialogJ.getByLabel(/^Single bill threshold/).fill('0');
    await dialogJ.getByLabel(/^Annual FY threshold/).fill('30000');
    await dialogJ.getByRole('button', { name: 'Create section' }).click();

    const row194J = sectionsGrid.getByRole('row', { name: /194J/ });
    await expect(row194J).toContainText('10%');
    await row194J.getByRole('button', { name: 'Edit' }).click();
    const editDialog = appPage.getByRole('dialog');
    await editDialog.getByLabel(/^Description/).fill('Professional or technical fees');
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(row194J).toContainText('Professional or technical fees');

    // Assign 194C as default TDS section on Alpha Civil Works via UI.
    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: new RegExp(`^${alphaContractor.code}`) })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: alphaContractor.name })).toBeVisible();
    await selectOption(appPage, 'Default TDS section', /^194C/);
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Party details saved.')).toBeVisible();

    // Assign 194C on Beta Earthmovers via API as well.
    const updateBeta = await accountantApi.put(`/api/c/${company.id}/parties/${betaContractor.id}`, {
      data: {
        ...EMPTY_PARTY,
        code: betaContractor.code,
        name: betaContractor.name,
        type: betaContractor.type,
        stateCode: betaContractor.stateCode,
        pan: betaContractor.pan,
        paymentTermsDays: betaContractor.paymentTermsDays,
        defaultTdsSection: '194C',
      },
    });
    expect(updateBeta.status(), await updateBeta.text()).toBe(200);
  });

  test('below-threshold bill stays at ₹0 TDS while annual aggregate and single-bill crossings trigger TDS', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');

    // 1. Bill 1 for Alpha Civil Works: ₹25,000 (below ₹30k single & ₹1L annual) -> no TDS auto-applied.
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await chooseFrom(appPage, 'Supplier', alphaContractor.name);
    await expect(appPage.getByRole('combobox', { name: /^TDS section/ })).toContainText('194C');
    await appPage.getByLabel('Supplier invoice number').fill('AC/001');
    await fillDate(appPage, /^Invoice date/, '2026-06-10');
    await appPage.getByLabel('Description for line 1').fill('Site clearing phase 1');
    await chooseFrom(appPage, 'Ledger for line 1', subcontractLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('25000');

    const thresholdAlert = appPage.getByRole('alert', { name: 'TDS threshold status' });
    await expect(thresholdAlert).toContainText('Below threshold — no TDS auto-applied');
    await expect(appPage.getByLabel(/^TDS rate/)).toHaveValue('');

    const totals = appPage.getByRole('region', { name: 'Bill totals' });
    await expect(totals.getByLabel('Amount before GST')).toHaveText(rupees(25_000));
    await expect(totals.getByLabel('GST', { exact: true })).toHaveText(rupees(4_500));
    await expect(totals.getByLabel('Bill total')).toHaveText(rupees(29_500));
    await expect(totals.getByLabel('TDS deducted')).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Bill AC/001' })).toBeVisible();
    await expect(appPage.getByLabel('TDS', { exact: true })).toHaveCount(0);
    const bill1Id = appPage.url().split('/').pop()!;
    await submitApproveAndPost(bill1Id, true, false);

    // 2. Post Bills 2 & 3 for Alpha (₹25,000 each -> cumulative prior FY gross = ₹75,000, still below ₹1,00,000).
    for (const [invNo, date] of [
      ['AC/002', '2026-07-10'],
      ['AC/003', '2026-08-10'],
    ] as const) {
      const createRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: alphaContractor.id,
          supplierInvoiceNumber: invNo,
          invoiceDate: date,
          dueDate: date,
          narration: '',
          tdsSection: null,
          tdsRateBp: 0,
          lines: [
            {
              description: `Site work ${invNo}`,
              ledgerId: subcontractLedger.id,
              quantityMilli: 1000,
              ratePaise: 2_500_000,
              taxRate: 18,
            },
          ],
        },
      });
      expect(createRes.status(), await createRes.text()).toBe(201);
      const created = (await createRes.json()) as Bill;
      await submitApproveAndPost(created.id, true, false);
    }

    // 3. Bill 4 for Alpha via UI: ₹20,000 stays below (cumulative ₹95,000), then ₹28,000 crosses
    //    the ₹1,00,000 annual aggregate limit (₹1,03,000 > ₹1,00,000) even under ₹30,000 single limit!
    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await chooseFrom(appPage, 'Supplier', alphaContractor.name);
    await appPage.getByLabel('Supplier invoice number').fill('AC/004');
    await fillDate(appPage, /^Invoice date/, '2026-10-15');
    await appPage.getByLabel('Description for line 1').fill('Slab finishing work');
    await chooseFrom(appPage, 'Ledger for line 1', subcontractLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('20000');

    await expect(thresholdAlert).toContainText('Below threshold — no TDS auto-applied');
    await expect(appPage.getByLabel(/^TDS rate/)).toHaveValue('');

    // Crossing the annual aggregate threshold automatically applies 2% (₹560.00).
    await appPage.getByLabel('Rate for line 1').fill('28000');
    await expect(thresholdAlert).toContainText('TDS threshold crossed');
    await expect(thresholdAlert).toContainText('Annual FY');
    await expect(thresholdAlert).toContainText(rupees(560));
    await expect(appPage.getByLabel(/^TDS rate/)).toHaveValue('2');
    await expect(totals.getByLabel('Amount before GST')).toHaveText(rupees(28_000));
    await expect(totals.getByLabel('GST', { exact: true })).toHaveText(rupees(5_040));
    await expect(totals.getByLabel('Bill total')).toHaveText(rupees(33_040));
    await expect(totals.getByLabel('TDS deducted')).toHaveText(rupees(560));
    await expect(totals.getByLabel('Net payable')).toHaveText(rupees(32_480));

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Bill AC/004' })).toBeVisible();
    await expect(totals.getByLabel('TDS deducted')).toHaveText(rupees(560));
    const bill4Id = appPage.url().split('/').pop()!;
    await submitApproveAndPost(bill4Id, true, true);

    // 4. Bill for Beta Earthmovers via UI: ₹40,000 crosses single-bill threshold ₹30,000 -> 2% = ₹800.
    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await chooseFrom(appPage, 'Supplier', betaContractor.name);
    await appPage.getByLabel('Supplier invoice number').fill('BE/001');
    await fillDate(appPage, /^Invoice date/, '2026-10-20');
    await appPage.getByLabel('Description for line 1').fill('Excavator hire');
    await chooseFrom(appPage, 'Ledger for line 1', subcontractLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('40000');

    await expect(thresholdAlert).toContainText('TDS threshold crossed');
    await expect(thresholdAlert).toContainText(`Single bill ${rupees(40_000)} exceeds ${rupees(30_000)}`);
    await expect(appPage.getByLabel(/^TDS rate/)).toHaveValue('2');
    await expect(totals.getByLabel('Bill total')).toHaveText(rupees(47_200));
    await expect(totals.getByLabel('TDS deducted')).toHaveText(rupees(800));
    await expect(totals.getByLabel('Net payable')).toHaveText(rupees(46_400));

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Bill BE/001' })).toBeVisible();
    const betaBillId = appPage.url().split('/').pop()!;
    await submitApproveAndPost(betaBillId, true, true);

    // 5. Post a 194J consultancy bill for Alpha (₹50,000 @ 10% = ₹5,000 TDS) to verify multi-section summaries.
    const jBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: alphaContractor.id,
        supplierInvoiceNumber: 'AC/005',
        invoiceDate: '2026-11-05',
        dueDate: '2026-11-20',
        narration: '',
        tdsSection: '194J',
        tdsRateBp: 1000,
        lines: [
          {
            description: 'Structural design review',
            ledgerId: consultancyLedger.id,
            quantityMilli: 1000,
            ratePaise: 5_000_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(jBillRes.status(), await jBillRes.text()).toBe(201);
    const jBill = (await jBillRes.json()) as Bill;
    await submitApproveAndPost(jBill.id, true, true);
  });

  test('party-wise TDS summary totals match posted bills and support filtering & bill links', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'TDS & summaries', 'TDS configuration and summary');

    await appPage.getByRole('tab', { name: 'Party-wise TDS summary' }).click();

    const kpis = appPage.getByLabel('TDS summary totals');
    await expect(kpis.getByLabel('Total bills with TDS')).toHaveText('3');
    await expect(kpis.getByLabel('Gross subject to TDS')).toHaveText(rupees(118_000));
    await expect(kpis.getByLabel('Total TDS deducted')).toHaveText(rupees(6_360));
    await expect(kpis.getByLabel('Net payable after TDS')).toHaveText(rupees(132_880));

    const summaryGrid = appPage.getByRole('grid', { name: 'Party-wise TDS summary' });
    const alphaRow = summaryGrid.getByRole('row', { name: /Alpha Civil Works/ });
    await expect(alphaRow).toContainText('AAACA1234A');
    await expect(alphaRow).toContainText('194C, 194J');
    await expect(alphaRow).toContainText(rupees(78_000));
    await expect(alphaRow).toContainText(rupees(5_560));

    const betaRow = summaryGrid.getByRole('row', { name: /Beta Earthmovers/ });
    await expect(betaRow).toContainText('AAACB5678B');
    await expect(betaRow).toContainText('194C');
    await expect(betaRow).toContainText(rupees(40_000));
    await expect(betaRow).toContainText(rupees(800));

    // Filter by Section 194C: only AC/004 (₹560) and BE/001 (₹800) = ₹1,360.
    await selectOption(appPage, 'Section', '194C');
    await expect(kpis.getByLabel('Total bills with TDS')).toHaveText('2');
    await expect(kpis.getByLabel('Gross subject to TDS')).toHaveText(rupees(68_000));
    await expect(kpis.getByLabel('Total TDS deducted')).toHaveText(rupees(1_360));
    await expect(alphaRow).toContainText(rupees(560));
    await expect(betaRow).toContainText(rupees(800));

    // Filter by date window covering only Beta Earthmovers (2026-10-18..2026-10-31).
    await selectOption(appPage, 'Section', 'All sections');
    await fillDate(appPage, /^From date/, '2026-10-18');
    await fillDate(appPage, /^To date/, '2026-10-31');
    await expect(kpis.getByLabel('Total bills with TDS')).toHaveText('1');
    await expect(kpis.getByLabel('Total TDS deducted')).toHaveText(rupees(800));

    // Reset filters and click through to bill detail.
    await appPage.getByRole('button', { name: 'Reset filters' }).click();
    await expect(kpis.getByLabel('Total bills with TDS')).toHaveText('3');
    await expect(kpis.getByLabel('Total TDS deducted')).toHaveText(rupees(6_360));

    const billsGrid = appPage.getByRole('grid', { name: 'TDS deducted bills' });
    await expect(billsGrid.getByRole('row', { name: /AC\/004/ })).toContainText(rupees(560));
    await expect(billsGrid.getByRole('row', { name: /AC\/005/ })).toContainText(rupees(5_000));
    await billsGrid.getByRole('link', { name: 'BE/001' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Bill BE/001' })).toBeVisible();
  });
});
