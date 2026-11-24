import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  gstinCheckCharacter,
  parseCsv,
  parseXlsx,
  type AuditEntry,
  type Bill,
  type Company,
  type ExpenseCategory,
  type Invoice,
  type Ledger,
  type OfficeExpense,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const pageOf = (scope: Page | Locator): Page => ('page' in scope ? scope.page() : scope);

function buildValidGstin(stateCode: string, panCore: string): string {
  const first14 = `${stateCode}${panCore}1Z`;
  return first14 + gstinCheckCharacter(first14);
}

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

async function openSection(page: Page, company: Company, section: string) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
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

test.describe('F6.09 Tax reports', () => {
  test.skip(({ target }) => target !== 'web', 'Tax reports are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const period1Date = '2026-10-15';
  const period2Date = '2026-11-05';

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let cashierApi: APIRequestContext;

  let company: Company;
  let accountant: TestUser;
  let cashier: TestUser;

  let intraInvoice: Invoice;
  let interInvoice: Invoice;
  let draftInvoice: Invoice;
  let period2Invoice: Invoice;
  let eligibleBill: Bill;
  let ineligibleBill: Bill;
  let postedExpense: OfficeExpense;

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

    const owner = createUser('tax-rep-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Tax Reports');

    accountant = createUser('tax-rep-acct');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('tax-rep-appr');
    grantCompany(approver.email, company.code, 'approver');
    cashier = createUser('tax-rep-cash');
    grantCompany(cashier.email, company.code, 'cashier');

    accountantApi = await login(accountant);
    approverApi = await login(approver);
    cashierApi = await login(cashier);

    const createLedger = async (
      name: string,
      nature: 'asset' | 'liability' | 'income' | 'expense',
    ) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };

    const incomeLedger = await createLedger('Contract Revenue', 'income');
    const receivableLedger = await createLedger('Trade Receivables', 'asset');
    const outputGstLedger = await createLedger('Output GST Payable', 'liability');
    const subcontractLedger = await createLedger('Subcontract Works', 'expense');
    const expenseLedger = await createLedger('Office Supplies', 'expense');
    const payableLedger = await createLedger('Trade Payables', 'liability');
    const inputGstLedger = await createLedger('Input GST Credit', 'asset');
    const tdsPayableLedger = await createLedger('TDS Payable', 'liability');
    const bankLedger = await createLedger('Main Bank', 'asset');

    const createParty = async (
      code: string,
      name: string,
      type: 'customer' | 'supplier' | 'subcontractor',
      stateCode: string,
      gstin: string,
      pan = '',
    ) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          stateCode,
          gstin,
          pan,
          paymentTermsDays: 15,
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };

    const mhCustomer = await createParty(
      `CUS-MH-${randomDigits(3)}`,
      'Pune Urban Infra Ltd',
      'customer',
      '27',
      buildValidGstin('27', 'AABCP1234M'),
    );
    const kaCustomer = await createParty(
      `CUS-KA-${randomDigits(3)}`,
      'Mysuru Highway Corp',
      'customer',
      '29',
      buildValidGstin('29', 'AABCM5678N'),
    );
    const mhSubcontractor = await createParty(
      `SUB-MH-${randomDigits(3)}`,
      'Konkan Structural Erectors',
      'subcontractor',
      '27',
      buildValidGstin('27', 'AAACK4321D'),
      'AAACK4321D',
    );
    const kaSupplier = await createParty(
      `SUP-KA-${randomDigits(3)}`,
      'Deccan Fleet Rentals',
      'supplier',
      '29',
      buildValidGstin('29', 'AABCD8765E'),
    );
    const mhVendor = await createParty(
      `VEN-MH-${randomDigits(3)}`,
      'Sahyadri Office Mart',
      'supplier',
      '27',
      buildValidGstin('27', 'AABCS2468F'),
    );

    const submitApproveAndPostInvoice = async (invoiceId: string) => {
      const subRes = await accountantApi.post(
        `/api/c/${company.id}/invoices/${invoiceId}/submit`,
      );
      expect(subRes.status(), await subRes.text()).toBe(200);
      const sub = (await subRes.json()) as Invoice;
      const appRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${sub.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(appRes.status(), await appRes.text()).toBe(200);
      const postRes = await accountantApi.post(`/api/c/${company.id}/invoices/${invoiceId}/post`, {
        data: {
          receivableLedgerId: receivableLedger.id,
          taxLedgerId: outputGstLedger.id,
          retentionLedgerId: null,
        },
      });
      expect(postRes.status(), await postRes.text()).toBe(200);
      return (await postRes.json()) as Invoice;
    };

    const createInvoice = async (opts: {
      party: Party;
      date: string;
      placeOfSupply: string;
      customerGstin: string;
      amountPaise: number;
      description: string;
      post?: boolean;
    }) => {
      const res = await accountantApi.post(`/api/c/${company.id}/invoices`, {
        data: {
          partyId: opts.party.id,
          invoiceDate: opts.date,
          dueDate: opts.date,
          projectId: null,
          siteId: null,
          customerGstin: opts.customerGstin,
          placeOfSupply: opts.placeOfSupply,
          narration: opts.description,
          lines: [
            {
              description: opts.description,
              ledgerId: incomeLedger.id,
              quantityMilli: 1000,
              ratePaise: opts.amountPaise,
              taxRate: 18,
            },
          ],
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      const inv = (await res.json()) as Invoice;
      return opts.post === false ? inv : submitApproveAndPostInvoice(inv.id);
    };

    // Period 1: Intra-state invoice ₹1,00,000 @ 18% -> CGST ₹9,000 + SGST ₹9,000
    intraInvoice = await createInvoice({
      party: mhCustomer,
      date: period1Date,
      placeOfSupply: '27',
      customerGstin: mhCustomer.gstin,
      amountPaise: 10_000_000,
      description: 'RCC Foundation Works',
    });

    // Period 1: Inter-state invoice ₹50,000 @ 18% -> IGST ₹9,000
    interInvoice = await createInvoice({
      party: kaCustomer,
      date: '2026-10-16',
      placeOfSupply: '29',
      customerGstin: kaCustomer.gstin,
      amountPaise: 5_000_000,
      description: 'Precast Girder Supply',
    });

    // Period 1: Credit note ₹20,000 @ 18% against intra-state invoice -> -₹1,800 CGST, -₹1,800 SGST
    const cnRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${intraInvoice.id}/credit-notes`,
      {
        data: {
          noteDate: '2026-10-20',
          reason: 'Rate adjustment',
          returnLedgerId: incomeLedger.id,
          amountPaise: 2_000_000,
          taxRate: 18,
          taxLedgerId: outputGstLedger.id,
        },
      },
    );
    expect(cnRes.status(), await cnRes.text()).toBe(201);
    intraInvoice = (await cnRes.json()) as Invoice;

    // Exclusion 1: Draft invoice in Period 1 -> must never appear in tax report
    draftInvoice = await createInvoice({
      party: mhCustomer,
      date: '2026-10-18',
      placeOfSupply: '27',
      customerGstin: mhCustomer.gstin,
      amountPaise: 4_000_000,
      description: 'Unposted Draft Invoice',
      post: false,
    });

    // Exclusion 2: Period 2 posted invoice ₹25,000 @ 18% -> CGST ₹2,250 + SGST ₹2,250
    period2Invoice = await createInvoice({
      party: mhCustomer,
      date: period2Date,
      placeOfSupply: '27',
      customerGstin: mhCustomer.gstin,
      amountPaise: 2_500_000,
      description: 'November Milestone Billing',
    });

    const submitApproveAndPostBill = async (billId: string, hasTds: boolean) => {
      const subRes = await accountantApi.post(`/api/c/${company.id}/bills/${billId}/submit`);
      expect(subRes.status(), await subRes.text()).toBe(200);
      const sub = (await subRes.json()) as Bill;
      const appRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${sub.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: '' } },
      );
      expect(appRes.status(), await appRes.text()).toBe(200);
      const postRes = await accountantApi.post(`/api/c/${company.id}/bills/${billId}/post`, {
        data: {
          payableLedgerId: payableLedger.id,
          taxLedgerId: inputGstLedger.id,
          tdsLedgerId: hasTds ? tdsPayableLedger.id : null,
        },
      });
      expect(postRes.status(), await postRes.text()).toBe(200);
      return (await postRes.json()) as Bill;
    };

    // Period 1: Eligible intra-state bill ₹80,000 @ 18% + 194C TDS 2% (₹1,600)
    const eligibleBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: mhSubcontractor.id,
        supplierInvoiceNumber: 'KSE/101',
        invoiceDate: '2026-10-10',
        dueDate: '2026-10-25',
        narration: 'Steel erection bill',
        supplierGstin: mhSubcontractor.gstin,
        placeOfSupply: '27',
        inputTaxEligible: true,
        tdsSection: '194C',
        tdsRateBp: 200,
        lines: [
          {
            description: 'Structural erection',
            ledgerId: subcontractLedger.id,
            quantityMilli: 1000,
            ratePaise: 8_000_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(eligibleBillRes.status(), await eligibleBillRes.text()).toBe(201);
    eligibleBill = await submitApproveAndPostBill(
      ((await eligibleBillRes.json()) as Bill).id,
      true,
    );

    // Period 1: Debit note ₹10,000 @ 18% against eligibleBill -> -₹900 CGST, -₹900 SGST
    const dnRes = await accountantApi.post(
      `/api/c/${company.id}/bills/${eligibleBill.id}/debit-notes`,
      {
        data: {
          noteDate: '2026-10-22',
          reason: 'Short weight deduction',
          returnLedgerId: subcontractLedger.id,
          amountPaise: 1_000_000,
          taxRate: 18,
          taxLedgerId: inputGstLedger.id,
        },
      },
    );
    expect(dnRes.status(), await dnRes.text()).toBe(201);
    eligibleBill = (await dnRes.json()) as Bill;

    // Period 1: Ineligible inter-state bill ₹30,000 @ 18% -> Ineligible IGST ₹5,400
    const ineligibleBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: kaSupplier.id,
        supplierInvoiceNumber: 'DFR/202',
        invoiceDate: '2026-10-12',
        dueDate: '2026-10-27',
        narration: 'Passenger van rental',
        supplierGstin: kaSupplier.gstin,
        placeOfSupply: '29',
        inputTaxEligible: false,
        inputTaxIneligibleReason: 'Section 17(5) blocked credit — motor vehicle',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Passenger cab hire',
            ledgerId: subcontractLedger.id,
            quantityMilli: 1000,
            ratePaise: 3_000_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(ineligibleBillRes.status(), await ineligibleBillRes.text()).toBe(201);
    ineligibleBill = await submitApproveAndPostBill(
      ((await ineligibleBillRes.json()) as Bill).id,
      false,
    );

    // Period 1: Eligible intra-state office expense ₹10,000 @ 12% -> CGST ₹600 + SGST ₹600
    const catRes = await accountantApi.get(`/api/c/${company.id}/expense-categories`);
    expect(catRes.ok()).toBe(true);
    const categories = (await catRes.json()) as ExpenseCategory[];
    const stationeryCat = categories.find((c) => c.name === 'Stationery') ?? categories[0]!;

    const expCreateRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: '2026-10-24',
        categoryId: stationeryCat.id,
        expenseLedgerId: expenseLedger.id,
        partyId: mhVendor.id,
        vendorName: mhVendor.name,
        reference: 'OM-404',
        description: 'Site stationery & printer toner',
        narration: '',
        amountPaise: 1_000_000,
        taxRate: 12,
        vendorGstin: mhVendor.gstin,
        placeOfSupply: '27',
        inputTaxEligible: true,
        departmentId: null,
        projectId: null,
        siteId: null,
      },
    });
    expect(expCreateRes.status(), await expCreateRes.text()).toBe(201);
    const expDraft = (await expCreateRes.json()) as OfficeExpense;
    const expSubRes = await accountantApi.post(
      `/api/c/${company.id}/expenses/${expDraft.id}/submit`,
    );
    expect(expSubRes.status(), await expSubRes.text()).toBe(200);
    const expSub = (await expSubRes.json()) as OfficeExpense;
    const expAppRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${expSub.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(expAppRes.status(), await expAppRes.text()).toBe(200);
    const expPostRes = await accountantApi.post(
      `/api/c/${company.id}/expenses/${expDraft.id}/post`,
      { data: { paidFromLedgerId: bankLedger.id, taxLedgerId: inputGstLedger.id } },
    );
    expect(expPostRes.status(), await expPostRes.text()).toBe(200);
    postedExpense = (await expPostRes.json()) as OfficeExpense;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
    await cashierApi.dispose();
  });

  test('displays accurate GST output/input, net GST, and TDS totals by period and drills down', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Tax reports');

    // Filter to Period 1 (Oct 2026)
    await selectOption(appPage, 'Accounting period', 'Oct 2026');
    await expect(appPage.getByLabel('Active report period')).toContainText('Oct 2026');

    // KPI cards match exact Period 1 math
    const summaryKpis = appPage.getByLabel('Tax report summary');
    await expect(summaryKpis.getByLabel('Output GST')).toHaveText(rupees(23_400));
    await expect(summaryKpis.getByLabel('Eligible Input ITC')).toHaveText(rupees(13_800));
    await expect(summaryKpis.getByLabel('Ineligible ITC')).toHaveText(rupees(5_400));
    await expect(summaryKpis.getByLabel('Net GST payable')).toHaveText(rupees(9_600));

    // Summary & Net GST table matches per-head CGST/SGST/IGST math + TDS total
    const netTable = appPage.getByRole('table', { name: 'Net GST summary' });
    const outputRow = netTable.getByRole('row', { name: /Output GST/ });
    await expect(outputRow).toContainText(rupees(130_000));
    await expect(outputRow).toContainText(rupees(7_200));
    await expect(outputRow).toContainText(rupees(9_000));
    await expect(outputRow).toContainText(rupees(23_400));

    const eligibleRow = netTable.getByRole('row', { name: /Eligible ITC/ });
    await expect(eligibleRow).toContainText(rupees(80_000));
    await expect(eligibleRow).toContainText(rupees(6_900));
    await expect(eligibleRow).toContainText(rupees(13_800));

    const ineligibleRow = netTable.getByRole('row', { name: /Ineligible ITC/ });
    await expect(ineligibleRow).toContainText(rupees(30_000));
    await expect(ineligibleRow).toContainText(rupees(5_400));

    const netRow = netTable.getByRole('row', { name: /Net GST payable/ });
    await expect(netRow).toContainText(rupees(300));
    await expect(netRow).toContainText(rupees(9_000));
    await expect(netRow).toContainText(rupees(9_600));

    await expect(appPage.getByLabel('Total TDS deducted')).toHaveText(rupees(1_600));

    // GST Output tab: intra invoice, inter invoice, credit note; excludes draft and Period 2 invoice
    await appPage.getByRole('tab', { name: /^GST Output/ }).click();
    const outputGrid = appPage.getByRole('grid', { name: 'GST output register' });
    await expect(
      outputGrid.getByRole('row', { name: new RegExp(intraInvoice.invoiceNumber) }),
    ).toContainText(rupees(100_000));
    await expect(
      outputGrid.getByRole('row', { name: new RegExp(interInvoice.invoiceNumber) }),
    ).toContainText(rupees(50_000));
    const cnNumber = intraInvoice.creditNotes[0]!.creditNoteNumber;
    await expect(outputGrid.getByRole('row', { name: new RegExp(cnNumber) })).toContainText(
      'Credit note',
    );
    await expect(outputGrid.getByRole('row', { name: new RegExp(cnNumber) })).toContainText(
      formatPaise(-180_000),
    );
    await expect(outputGrid).not.toContainText(draftInvoice.invoiceNumber);
    await expect(outputGrid).not.toContainText(period2Invoice.invoiceNumber);

    // GST Input tab: eligible bill, debit note, ineligible bill, eligible office expense
    await appPage.getByRole('tab', { name: /^GST Input/ }).click();
    const inputGrid = appPage.getByRole('grid', { name: 'GST input register' });
    const kseRow = inputGrid.getByRole('row', { name: /KSE\/101/ });
    await expect(kseRow).toContainText('Eligible');
    await expect(kseRow).toContainText(rupees(80_000));

    const dfrRow = inputGrid.getByRole('row', { name: /DFR\/202/ });
    await expect(dfrRow).toContainText('Ineligible');
    await expect(dfrRow).toContainText(rupees(5_400));

    const dnVoucherNo = eligibleBill.debitNotes[0]!.voucher.number!;
    const dnRow = inputGrid.getByRole('row', { name: new RegExp(dnVoucherNo) });
    await expect(dnRow).toContainText('Debit note');
    await expect(dnRow).toContainText(formatPaise(-90_000));

    const expRow = inputGrid.getByRole('row', { name: new RegExp(postedExpense.expenseNumber) });
    await expect(expRow).toContainText('Office expense');
    await expect(expRow).toContainText('Eligible');
    await expect(expRow).toContainText(rupees(600));

    // TDS Report tab: section summary, party-wise summary, and bill drill-down
    await appPage.getByRole('tab', { name: /^TDS Report/ }).click();
    const tdsSectionGrid = appPage.getByRole('grid', { name: 'TDS section summary' });
    await expect(tdsSectionGrid.getByRole('row', { name: /194C/ })).toContainText(rupees(1_600));

    const tdsPartyGrid = appPage.getByRole('grid', { name: 'Party-wise TDS summary' });
    await expect(tdsPartyGrid.getByRole('row', { name: /Konkan Structural Erectors/ })).toContainText(
      rupees(1_600),
    );

    const tdsBillsGrid = appPage.getByRole('grid', { name: 'TDS deducted bills' });
    await expect(tdsBillsGrid.getByRole('row', { name: /KSE\/101/ })).toContainText(rupees(1_600));

    // Drill down from TDS bill link to Bill detail page and return
    await tdsBillsGrid.getByRole('link', { name: 'KSE/101' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Bill KSE/101' })).toBeVisible();
    await sideNav(appPage).getByRole('link', { name: 'Tax reports', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax reports' })).toBeVisible();

    // Filter to Period 2 via custom dates -> only Period 2 invoice shows; Draft never appears
    await fillDate(appPage, /^From date/, '2026-11-01');
    await fillDate(appPage, /^To date/, '2026-11-30');
    await expect(summaryKpis.getByLabel('Output GST')).toHaveText(rupees(4_500));
    await expect(summaryKpis.getByLabel('Eligible Input ITC')).toHaveText(rupees(0));
    await expect(summaryKpis.getByLabel('Ineligible ITC')).toHaveText(rupees(0));
    await expect(summaryKpis.getByLabel('Net GST payable')).toHaveText(rupees(4_500));

    await appPage.getByRole('tab', { name: /^GST Output/ }).click();
    await expect(outputGrid).toContainText(period2Invoice.invoiceNumber);
    await expect(outputGrid).not.toContainText(intraInvoice.invoiceNumber);
    await expect(outputGrid).not.toContainText(draftInvoice.invoiceNumber);
  });

  test('exports accurate CSV and Excel workbooks, records audit entries, and enforces export permission', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Tax reports');

    await selectOption(appPage, 'Accounting period', 'Oct 2026');
    await expect(appPage.getByLabel('Tax report summary').getByLabel('Net GST payable')).toHaveText(
      rupees(9_600),
    );

    // Export CSV and verify downloaded content
    const csvDownloading = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Export CSV' }).click();
    const csvDownload = await csvDownloading;
    expect(csvDownload.suggestedFilename()).toBe(
      `tax-report-${company.code}-2026-10-01-to-2026-10-31.csv`,
    );
    const csvContent = await readFile((await csvDownload.path())!, 'utf8');
    const csvRows = parseCsv(csvContent);
    const csvFlat = csvRows.map((row) => row.join('|')).join('\n');
    expect(csvFlat).toContain('Output GST (Invoices - Credit Notes)|3|130000.00|7200.00|7200.00|9000.00|23400.00');
    expect(csvFlat).toContain('Input GST — Eligible ITC|3|80000.00|6900.00|6900.00|0.00|13800.00');
    expect(csvFlat).toContain('Input GST — Ineligible ITC (Blocked)|1|30000.00|0.00|0.00|5400.00|5400.00');
    expect(csvFlat).toContain('Net GST Payable (Output - Eligible Input)|||300.00|300.00|9000.00|9600.00');
    expect(csvFlat).toContain('Total TDS Deducted|1|1|80000.00|14400.00|94400.00|1600.00|92800.00');
    expect(csvFlat).not.toContain(draftInvoice.invoiceNumber);
    expect(csvFlat).not.toContain(period2Invoice.invoiceNumber);

    // Export Excel (.xlsx) and verify all 4 sheets via parseXlsx
    const xlsxDownloading = appPage.waitForEvent('download');
    await appPage.getByRole('button', { name: 'Export Excel' }).click();
    const xlsxDownload = await xlsxDownloading;
    expect(xlsxDownload.suggestedFilename()).toBe(
      `tax-report-${company.code}-2026-10-01-to-2026-10-31.xlsx`,
    );
    const xlsxBytes = await readFile((await xlsxDownload.path())!);
    const workbook = parseXlsx(new Uint8Array(xlsxBytes));
    expect(workbook.sheets.map((s) => s.name)).toEqual([
      'Summary',
      'GST Output',
      'GST Input',
      'TDS Summary',
    ]);
    const summarySheet = workbook.sheets[0]!.rows;
    expect(summarySheet.find((r) => r[0] === 'Net GST Payable (Output - Eligible Input)')).toEqual([
      'Net GST Payable (Output - Eligible Input)',
      '',
      '',
      '300',
      '300',
      '9000',
      '9600',
    ]);
    expect(workbook.sheets[1]!.rows.some((r) => r[1] === intraInvoice.invoiceNumber)).toBe(true);
    expect(
      workbook.sheets[2]!.rows.some(
        (r) => r[1] === ineligibleBill.supplierInvoiceNumber && r[8] === 'Ineligible',
      ),
    ).toBe(true);
    expect(workbook.sheets[3]!.rows.some((r) => r[1] === 'KSE/101' && r[9] === '1600')).toBe(true);

    // Confirm both export audit entries exist
    const historyRes = await accountantApi.get(`/api/c/${company.id}/tax-reports/history`);
    expect(historyRes.ok()).toBe(true);
    const history = (await historyRes.json()) as AuditEntry[];
    expect(history.filter((entry) => entry.action === 'export').length).toBeGreaterThanOrEqual(2);
    expect(history.some((entry) => entry.summary?.includes('CSV'))).toBe(true);
    expect(history.some((entry) => entry.summary?.includes('XLSX'))).toBe(true);

    // Cashier without accounting:export permission sees no export buttons and gets 403 on export endpoint
    await appPage.context().clearCookies();
    await appPage.goto(DEPLOY_URL);
    await signIn(appPage, cashier);
    await openSection(appPage, company, 'Tax reports');
    await expect(appPage.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Export Excel' })).toHaveCount(0);

    const forbiddenCsv = await cashierApi.get(
      `/api/c/${company.id}/tax-reports/export?format=csv&from=2026-10-01&to=2026-10-31`,
    );
    expect(forbiddenCsv.status()).toBe(403);
    const forbiddenXlsx = await cashierApi.get(
      `/api/c/${company.id}/tax-reports/export?format=xlsx&from=2026-10-01&to=2026-10-31`,
    );
    expect(forbiddenXlsx.status()).toBe(403);
  });
});
