import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type AccountingPeriod,
  type Bill,
  type Company,
  type EmployeeGrade,
  type ExpenseCategory,
  type ExpenseClaim,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type Material,
  type OfficeExpense,
  type Party,
  type ProjectDetail,
  type ProjectSite,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
}

async function selectOption(
  scope: Page | Locator,
  page: Page,
  label: string,
  option: string | RegExp,
) {
  await scope.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  if (typeof option === 'string') {
    await page.getByRole('option', { name: option, exact: true }).click();
  } else {
    await page.getByRole('option', { name: option }).click();
  }
}

async function userIdOf(api: APIRequestContext): Promise<string> {
  const res = await api.get('/api/auth/session');
  expect(res.ok(), await res.text()).toBe(true);
  const body = (await res.json()) as { user: { id: string } };
  return body.user.id;
}

test.describe('F5.16 — Project reports', () => {
  test.skip(({ target }) => target !== 'web', 'Project reports pack is verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let pmApi: APIRequestContext;

  let accountant: TestUser;
  let pm: TestUser;
  let company: Company;

  let period1: AccountingPeriod;
  let period2: AccountingPeriod;
  let ym1: string;
  let ym2: string;

  let projectAlpha: ProjectDetail;
  let projectBeta: ProjectDetail;
  let siteNorth: ProjectSite;
  let siteSouth: ProjectSite;

  let costPlusSubtotalRupees: number;
  let totalGrossBilledRupees: number;
  let totalNetBilledRupees: number;
  let unbilledContractRupees: number;
  let grossMarginRupees: number;
  let netMarginRupees: number;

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

    const owner = createUser('f516-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Project Reports Pack');

    accountant = createUser('f516-acct');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('f516-appr');
    grantCompany(approver.email, company.code, 'approver');
    pm = createUser('f516-pm');
    grantCompany(pm.email, company.code, 'project_manager');

    accountantApi = await login(accountant);
    approverApi = await login(approver);
    pmApi = await login(pm);
    const pmUserId = await userIdOf(pmApi);

    for (const moduleName of ['bill', 'invoice', 'expense', 'claim'] as const) {
      const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/${moduleName}`, {
        data: {
          steps: [
            {
              name: `${moduleName} approval`,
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

    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const fy = years[0]!;
    period1 = fy.periods[0]!;
    period2 = fy.periods[1]!;
    ym1 = period1.startDate.slice(0, 7);
    ym2 = period2.startDate.slice(0, 7);

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const [
      materialLedger,
      labourLedger,
      subcontractLedger,
      travelLedger,
      otherLedger,
      payableLedger,
      inputGstLedger,
      tdsLedger,
      advanceLedger,
      retentionPayableLedger,
      recoveryLedger,
      otherDeductionLedger,
      bankLedger,
      claimsPayableLedger,
      receivableLedger,
      revenueLedger,
      salesReturnsLedger,
      outputGstLedger,
    ] = await Promise.all([
      createLedger('Steel & Cement Purchases', 'expense'),
      createLedger('Site Labour Wages', 'expense'),
      createLedger('Subcontract Civil Works', 'expense'),
      createLedger('Site Travel & Conveyance', 'expense'),
      createLedger('Site Misc Expenses', 'expense'),
      createLedger('Trade Payables Control', 'liability'),
      createLedger('Input GST Credit', 'asset'),
      createLedger('TDS Payable', 'liability'),
      createLedger('Contractor Advances', 'asset'),
      createLedger('Retention Payable', 'liability'),
      createLedger('Material Recoveries', 'income'),
      createLedger('Safety Gear Deductions', 'income'),
      createLedger('HDFC Project Bank Account', 'asset'),
      createLedger('Employee Claims Payable', 'liability'),
      createLedger('Trade Receivables', 'asset'),
      createLedger('Contract Billing Revenue', 'income'),
      createLedger('Sales Returns & Credit Allowances', 'income'),
      createLedger('Output GST Payable', 'liability'),
    ]);

    const categories = (await (
      await accountantApi.get(`/api/c/${company.id}/expense-categories`)
    ).json()) as ExpenseCategory[];
    const expenseCategory = categories[0]!;

    const gradeRes = await ownerApi.post(`/api/c/${company.id}/tada-grades`, {
      data: {
        code: 'G1',
        name: 'Site Engineer',
        perKmRatePaise: 1_200,
        dailyAllowancePaise: 60_000,
        allowActual: true,
        allowRate: true,
      },
    });
    expect(gradeRes.status(), await gradeRes.text()).toBe(201);
    const grade = (await gradeRes.json()) as EmployeeGrade;

    const createParty = async (
      code: string,
      name: string,
      type: string,
      gradeId: string | null = null,
    ) => {
      const res = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          gradeId,
          stateCode: '27',
          paymentTermsDays: type === 'employee' || type === 'customer' ? null : 30,
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    const client = await createParty('CUS-MTR', 'Mumbai Metro Authority', 'customer');
    const supplier = await createParty('SUP-BLD', 'BuildMart Steel & Cement', 'supplier');
    const labourContractor = await createParty(
      'LAB-RLG',
      'Ramesh Labour Gang',
      'labour_contractor',
    );
    const subcontractor = await createParty(
      'SUB-APX',
      'Apex Foundations LLP',
      'subcontractor',
    );
    const employee = await createParty('EMP-ENG', 'Vikram Joshi', 'employee', grade.id);

    // Primary sample project PRJ-ALPHA (unassigned to pm so PM scoping test isolates PRJ-BETA)
    const alphaRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'PRJ-ALPHA',
        name: 'Metro Viaduct Corridor',
        clientId: client.id,
        location: 'Thane, Maharashtra',
        contractValuePaise: rupees(1_000_000), // ₹10,00,000 base
        billingMarkupType: 'percent',
        billingMarkupRateBp: 1000, // 10%
        billingMarkupFixedPaise: 0,
        startDate: period1.startDate,
        endDate: period2.endDate,
        status: 'active',
        budgets: {
          material: rupees(200_000),
          labour: rupees(150_000),
          subcontractor: rupees(250_000),
          equipment: rupees(40_000), // ₹50,000 hire will exceed by ₹10,000 (25% overspend)
          travel: rupees(20_000),
          other: rupees(30_000),
        },
        sites: [
          { code: 'NORTH', name: 'Site North', location: 'Thane North', status: 'active' },
          { code: 'SOUTH', name: 'Site South', location: 'Thane South', status: 'active' },
        ],
      },
    });
    expect(alphaRes.status(), await alphaRes.text()).toBe(201);
    projectAlpha = (await alphaRes.json()) as ProjectDetail;
    siteNorth = projectAlpha.sites.find((s) => s.code === 'NORTH')!;
    siteSouth = projectAlpha.sites.find((s) => s.code === 'SOUTH')!;

    // Second project PRJ-BETA assigned to PM (`pmUserId`)
    const betaRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'PRJ-BETA',
        name: 'Kalyan Station Footbridge',
        clientId: client.id,
        location: 'Kalyan',
        managerUserId: pmUserId,
        contractValuePaise: rupees(500_000),
        status: 'active',
        sites: [{ code: 'MAIN', name: 'Main Span', location: 'Platform 1', status: 'active' }],
      },
    });
    expect(betaRes.status(), await betaRes.text()).toBe(201);
    projectBeta = (await betaRes.json()) as ProjectDetail;

    const approveAndPostBill = async (
      bill: Bill,
      taxRate: number,
      hasTds: boolean,
      deductionLedgers?: {
        advanceLedgerId?: string | null;
        retentionLedgerId?: string | null;
        recoveryLedgerId?: string | null;
        otherDeductionLedgerId?: string | null;
      },
    ) => {
      const subRes = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as Bill;
      const decRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'Approved' } },
      );
      expect(decRes.ok(), await decRes.text()).toBe(true);
      const postRes = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, {
        data: {
          payableLedgerId: payableLedger.id,
          taxLedgerId: taxRate > 0 ? inputGstLedger.id : null,
          tdsLedgerId: hasTds ? tdsLedger.id : null,
          ...deductionLedgers,
        },
      });
      expect(postRes.ok(), await postRes.text()).toBe(true);
      return (await postRes.json()) as Bill;
    };

    const approveAndPostInvoice = async (invoice: Invoice, taxRate: number) => {
      const subRes = await accountantApi.post(
        `/api/c/${company.id}/invoices/${invoice.id}/submit`,
      );
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as Invoice;
      const decRes = await approverApi.post(
        `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'Approved' } },
      );
      expect(decRes.ok(), await decRes.text()).toBe(true);
      const postRes = await accountantApi.post(
        `/api/c/${company.id}/invoices/${invoice.id}/post`,
        {
          data: {
            receivableLedgerId: receivableLedger.id,
            taxLedgerId: taxRate > 0 ? outputGstLedger.id : null,
            retentionLedgerId: null,
          },
        },
      );
      expect(postRes.ok(), await postRes.text()).toBe(true);
      return (await postRes.json()) as Invoice;
    };

    // 1. Material receipt (GRN ₹40,000, not a direct cost) & billable material issue at Site North (₹16,000, Period 1)
    const matRes = await ownerApi.post(`/api/c/${company.id}/materials`, {
      data: { code: 'CEM50', name: 'OPC Cement 50kg', unit: 'bag' },
    });
    expect(matRes.status(), await matRes.text()).toBe(201);
    const cement = (await matRes.json()) as Material;

    const grnRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/materials/receipts`,
      {
        data: {
          siteId: siteNorth.id,
          materialId: cement.id,
          movementDate: `${ym1}-03`,
          quantityMilli: 100_000,
          ratePaise: rupees(400),
          supplierId: supplier.id,
          reference: 'GRN-516',
        },
      },
    );
    expect(grnRes.status(), await grnRes.text()).toBe(201);

    const issueRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/materials/issues`,
      {
        data: {
          siteId: siteNorth.id,
          materialId: cement.id,
          movementDate: `${ym1}-05`,
          quantityMilli: 40_000, // 40 bags * ₹400 = ₹16,000
          activity: 'Pier cap concreting',
          isBillable: true,
        },
      },
    );
    expect(issueRes.status(), await issueRes.text()).toBe(201);
    const issueProj = (await issueRes.json()) as ProjectDetail;
    const materialIssue = issueProj.materialMovements!.find((m) => m.kind === 'issue')!;

    // 2. Posted Material Supplier Bill (₹80,000 at Site South, Period 1) - ₹10,000 Debit Note = ₹70,000 net Material
    const supBillDraftRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: 'BM/101',
        invoiceDate: `${ym1}-06`,
        dueDate: `${ym1}-25`,
        narration: 'TMT structural steel',
        lines: [
          {
            description: 'TMT steel South Pier',
            ledgerId: materialLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(80_000),
            taxRate: 18,
            projectId: projectAlpha.id,
            siteId: siteSouth.id,
          },
        ],
      },
    });
    expect(supBillDraftRes.status(), await supBillDraftRes.text()).toBe(201);
    const supBill = await approveAndPostBill((await supBillDraftRes.json()) as Bill, 18, false);

    const dnRes = await accountantApi.post(`/api/c/${company.id}/bills/${supBill.id}/debit-notes`, {
      data: {
        noteDate: `${ym1}-08`,
        reason: 'Damaged bars return',
        returnLedgerId: materialLedger.id,
        amountPaise: rupees(10_000),
        taxRate: 18,
        taxLedgerId: inputGstLedger.id,
      },
    });
    expect(dnRes.status(), await dnRes.text()).toBe(201);

    // 3. Draft Material Bill (₹35,000 at Site North, Period 1) -> Committed!
    const draftSupBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: 'BM/DRAFT/202',
        invoiceDate: `${ym1}-18`,
        dueDate: `${ym2}-15`,
        narration: 'Pending coupler order',
        lines: [
          {
            description: 'Rebar mechanical couplers',
            ledgerId: materialLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(35_000),
            taxRate: 18,
            projectId: projectAlpha.id,
            siteId: siteNorth.id,
          },
        ],
      },
    });
    expect(draftSupBillRes.status(), await draftSupBillRes.text()).toBe(201);

    // 4. Labour Contractor Bill (₹1,00,000 at Site North, Period 1) with TDS, all 4 deductions, partial payment & partial retention release
    const lcBillDraftRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: labourContractor.id,
        supplierInvoiceNumber: 'RLG/001',
        invoiceDate: `${ym1}-10`,
        dueDate: `${ym2}-10`,
        narration: 'Pier North masonry crew',
        tdsSection: '194C',
        tdsRateBp: 200, // 2% = ₹2,000
        deductions: {
          advanceRecoveryPaise: rupees(5_000),
          retentionPaise: rupees(10_000),
          recoveryPaise: rupees(3_000),
          otherDeductionPaise: rupees(1_000),
          otherDeductionNote: 'PPE kit issue',
        },
        lines: [
          {
            description: 'Masonry gang North Pier',
            ledgerId: labourLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(100_000),
            taxRate: 0,
            projectId: projectAlpha.id,
            siteId: siteNorth.id,
          },
        ],
      },
    });
    expect(lcBillDraftRes.status(), await lcBillDraftRes.text()).toBe(201);
    const lcBill = await approveAndPostBill(
      (await lcBillDraftRes.json()) as Bill,
      0,
      true,
      {
        advanceLedgerId: advanceLedger.id,
        retentionLedgerId: retentionPayableLedger.id,
        recoveryLedgerId: recoveryLedger.id,
        otherDeductionLedgerId: otherDeductionLedger.id,
      },
    );

    // Pay ₹40,000 against Labour Contractor Bill
    const payRes = await accountantApi.post(`/api/c/${company.id}/payments`, {
      data: {
        partyId: labourContractor.id,
        paymentDate: `${ym1}-15`,
        mode: 'bank_transfer',
        reference: 'NEFT-RLG-01',
        paidFromLedgerId: bankLedger.id,
        narration: 'Part payment',
        allocations: [{ billId: lcBill.id, amountPaise: rupees(40_000) }],
      },
    });
    expect(payRes.status(), await payRes.text()).toBe(201);

    // Release ₹4,000 retention back to Labour Contractor payable (leaving ₹6,000 balance)
    const relRes = await accountantApi.post(
      `/api/c/${company.id}/bills/${lcBill.id}/retention-releases`,
      {
        data: {
          releaseDate: `${ym1}-20`,
          amountPaise: rupees(4_000),
          notes: 'Stage 1 DLP release',
        },
      },
    );
    expect(relRes.status(), await relRes.text()).toBe(201);

    // 5. Subcontractor Bill (₹1,20,000 + 18% GST = ₹1,41,600 at Site South, Period 2) with 10% retention (₹12,000) & 2% TDS (₹2,400)
    const subBillDraftRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: subcontractor.id,
        supplierInvoiceNumber: 'APX/007',
        invoiceDate: `${ym2}-08`,
        dueDate: `${ym2}-25`,
        narration: 'South pier piling subcontract',
        tdsSection: '194C',
        tdsRateBp: 200,
        deductions: {
          advanceRecoveryPaise: 0,
          retentionPaise: rupees(12_000),
          recoveryPaise: 0,
          otherDeductionPaise: 0,
          otherDeductionNote: '',
        },
        lines: [
          {
            description: 'Bored cast-in-situ piling',
            ledgerId: subcontractLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(120_000),
            taxRate: 18,
            projectId: projectAlpha.id,
            siteId: siteSouth.id,
          },
        ],
      },
    });
    expect(subBillDraftRes.status(), await subBillDraftRes.text()).toBe(201);
    await approveAndPostBill((await subBillDraftRes.json()) as Bill, 18, true, {
      retentionLedgerId: retentionPayableLedger.id,
    });

    // 6. Equipment Hire at Site South (Period 2): 10 days * ₹5,000 = ₹50,000 (exceeds ₹40,000 budget by 25%)
    const hireRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/equipment-hires`,
      {
        data: {
          equipment: 'Crawler Crane 50T',
          siteId: siteSouth.id,
          supplierId: supplier.id,
          rateBasis: 'day',
          ratePaise: rupees(5_000),
          durationMilli: 10_000,
          startDate: `${ym2}-04`,
          reference: 'EQ-516',
        },
      },
    );
    expect(hireRes.status(), await hireRes.text()).toBe(201);

    // 7. TA/DA Travel Claim (Period 1, Site North, ₹8,000) settled
    const claimRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: employee.id,
        method: 'actual',
        fromDate: `${ym1}-12`,
        toDate: `${ym1}-12`,
        purpose: 'Site North rebar inspection',
        origin: 'Mumbai HQ',
        destination: 'Thane North',
        projectId: projectAlpha.id,
        siteId: siteNorth.id,
        lines: [
          {
            expenseDate: `${ym1}-12`,
            lineType: 'taxi',
            description: 'Site visit cab',
            amountPaise: rupees(8_000),
            ledgerId: travelLedger.id,
          },
        ],
      },
    });
    expect(claimRes.status(), await claimRes.text()).toBe(201);
    const claimDraft = (await claimRes.json()) as ExpenseClaim;
    const claimSubRes = await accountantApi.post(
      `/api/c/${company.id}/claims/${claimDraft.id}/submit`,
    );
    expect(claimSubRes.ok(), await claimSubRes.text()).toBe(true);
    const claimSubmitted = (await claimSubRes.json()) as ExpenseClaim;
    const claimAppRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${claimSubmitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(claimAppRes.ok(), await claimAppRes.text()).toBe(true);
    const claimPostRes = await accountantApi.post(
      `/api/c/${company.id}/claims/${claimDraft.id}/post`,
      { data: { paidFromLedgerId: claimsPayableLedger.id } },
    );
    expect(claimPostRes.ok(), await claimPostRes.text()).toBe(true);

    // 8. Posted Billable Office Expense at Site South (Period 2, ₹12,000 Other) - remains ready to bill
    const expRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: `${ym2}-10`,
        categoryId: expenseCategory.id,
        expenseLedgerId: otherLedger.id,
        vendorName: 'GeoTech Soil Labs',
        reference: 'LAB-516',
        description: 'Core compression cube testing',
        amountPaise: rupees(12_000),
        taxRate: 0,
        projectId: projectAlpha.id,
        siteId: siteSouth.id,
        billableStatus: 'billable',
        clientId: client.id,
      },
    });
    expect(expRes.status(), await expRes.text()).toBe(201);
    const expDraft = (await expRes.json()) as OfficeExpense;
    const expSubRes = await accountantApi.post(
      `/api/c/${company.id}/expenses/${expDraft.id}/submit`,
    );
    expect(expSubRes.ok(), await expSubRes.text()).toBe(true);
    const expSub = (await expSubRes.json()) as OfficeExpense;
    const expAppRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${expSub.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(expAppRes.ok(), await expAppRes.text()).toBe(true);
    const expPostRes = await accountantApi.post(
      `/api/c/${company.id}/expenses/${expDraft.id}/post`,
      { data: { paidFromLedgerId: bankLedger.id, taxLedgerId: null } },
    );
    expect(expPostRes.ok(), await expPostRes.text()).toBe(true);

    // 9. Variations: VO-01 approved (₹1,50,000) & VO-02 pending (₹90,000)
    const v1Res = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/variations`,
      {
        data: {
          variationDate: `${ym1}-14`,
          title: 'Extra viaduct crash barrier',
          description: 'Additional precast crash barrier length',
          amountPaise: rupees(150_000),
        },
      },
    );
    expect(v1Res.status(), await v1Res.text()).toBe(201);
    const v1Proj = (await v1Res.json()) as ProjectDetail;
    const v1 = v1Proj.variations!.find((v) => v.title === 'Extra viaduct crash barrier')!;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/projects/${projectAlpha.id}/variations/${v1.id}/approve`,
        )
      ).ok(),
    ).toBe(true);

    const v2Res = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/variations`,
      {
        data: {
          variationDate: `${ym2}-02`,
          title: 'Pending acoustic barrier change',
          description: 'Awaiting client sign-off',
          amountPaise: rupees(90_000),
        },
      },
    );
    expect(v2Res.status(), await v2Res.text()).toBe(201);

    // 10. Agreed-rate work entry approved & unbilled (₹25,000, Site North, Period 2)
    const schedRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/rate-schedules`,
      {
        data: {
          itemName: 'Rock anchoring',
          unit: 'rm',
          ratePaise: rupees(2_500),
          ledgerId: revenueLedger.id,
          taxRate: 18,
          active: true,
        },
      },
    );
    expect(schedRes.status(), await schedRes.text()).toBe(201);
    const schedProj = (await schedRes.json()) as ProjectDetail;
    const sched = schedProj.rateSchedules!.find((s) => s.itemName === 'Rock anchoring')!;

    const weRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/work-entries`,
      {
        data: {
          rateScheduleId: sched.id,
          siteId: siteNorth.id,
          workDate: `${ym2}-05`,
          description: 'North abutment anchors',
          quantityMilli: 10_000, // 10 * ₹2,500 = ₹25,000
          isBillable: true,
        },
      },
    );
    expect(weRes.status(), await weRes.text()).toBe(201);
    const weProj = (await weRes.json()) as ProjectDetail;
    const we = weProj.workEntries!.find((w) => w.description === 'North abutment anchors')!;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/projects/${projectAlpha.id}/work-entries/${we.id}/approve`,
        )
      ).ok(),
    ).toBe(true);

    // 11. Milestones: MS-1 (20% = ₹2,00,000 approved + billed) & MS-2 (15% = ₹1,50,000 approved + unbilled)
    const createMilestone = async (sequenceNo: number, title: string, percentageBp: number) => {
      const mRes = await ownerApi.post(
        `/api/c/${company.id}/projects/${projectAlpha.id}/milestones`,
        {
          data: { sequenceNo, title, description: title, percentageBp, dueDate: `${ym2}-28` },
        },
      );
      expect(mRes.status(), await mRes.text()).toBe(201);
      const msProj = (await mRes.json()) as ProjectDetail;
      const ms = msProj.milestones!.find((m) => m.title === title)!;
      expect(
        (
          await ownerApi.post(
            `/api/c/${company.id}/projects/${projectAlpha.id}/milestones/${ms.id}/submit-claim`,
            { data: { claimNotes: 'Completed' } },
          )
        ).ok(),
      ).toBe(true);
      expect(
        (
          await approverApi.post(
            `/api/c/${company.id}/projects/${projectAlpha.id}/milestones/${ms.id}/approve`,
          )
        ).ok(),
      ).toBe(true);
      return ms;
    };

    const ms1 = await createMilestone(1, 'Substructure completion', 2000); // ₹2,00,000
    await createMilestone(2, 'Pier cap erection', 1500); // ₹1,50,000 unbilled

    // Bill Milestone 1 -> Post -> Raise ₹20,000 pre-tax credit note
    const msInvRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/milestone-invoices`,
      {
        data: {
          milestoneIds: [ms1.id],
          incomeLedgerId: revenueLedger.id,
          taxRate: 18,
          invoiceDate: `${ym1}-22`,
          dueDate: `${ym2}-22`,
        },
      },
    );
    expect(msInvRes.status(), await msInvRes.text()).toBe(201);
    const msInv = await approveAndPostInvoice((await msInvRes.json()) as Invoice, 18);

    const cnRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${msInv.id}/credit-notes`,
      {
        data: {
          noteDate: `${ym1}-26`,
          reason: 'Joint measurement deduction',
          returnLedgerId: salesReturnsLedger.id,
          amountPaise: rupees(20_000),
          taxRate: 18,
          taxLedgerId: outputGstLedger.id,
        },
      },
    );
    expect(cnRes.status(), await cnRes.text()).toBe(201);

    // Bill Cost-Plus for Material Issue (₹16,000 + 10% markup = ₹17,600 pre-tax) -> Post
    const cpInvRes = await accountantApi.post(
      `/api/c/${company.id}/billable-costs/cost-plus-invoice`,
      {
        data: {
          items: [{ sourceType: 'material_issue', sourceId: materialIssue.id }],
          incomeLedgerId: revenueLedger.id,
          invoiceDate: `${ym1}-24`,
          dueDate: `${ym2}-24`,
          taxRate: 18,
        },
      },
    );
    expect(cpInvRes.status(), await cpInvRes.text()).toBe(201);
    const cpInvDraft = (await cpInvRes.json()) as Invoice;
    costPlusSubtotalRupees = Math.round(cpInvDraft.subtotalPaise / 100);
    await approveAndPostInvoice(cpInvDraft, 18);

    // Draft Standard Invoice (₹50,000, must remain in unposted only)
    const draftInvRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: client.id,
        invoiceDate: `${ym2}-15`,
        dueDate: `${ym2}-28`,
        projectId: projectAlpha.id,
        siteId: siteSouth.id,
        placeOfSupply: '27',
        narration: 'Draft deck slab claim',
        lines: [
          {
            description: 'Precast segments',
            ledgerId: revenueLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(50_000),
            taxRate: 18,
          },
        ],
      },
    });
    expect(draftInvRes.status(), await draftInvRes.text()).toBe(201);

    // 12. Allocate Overhead (Period 2, ₹24,000)
    const ohRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectAlpha.id}/overheads`,
      {
        data: {
          allocationDate: `${ym2}-12`,
          description: 'HO Project Management Share',
          amountPaise: rupees(24_000),
          notes: 'Allocated head-office supervision',
        },
      },
    );
    expect(ohRes.status(), await ohRes.text()).toBe(201);

    // Compute exact expected net revenue & profitability totals
    totalGrossBilledRupees = 200_000 + costPlusSubtotalRupees;
    totalNetBilledRupees = totalGrossBilledRupees - 20_000;
    unbilledContractRupees = 1_150_000 - totalNetBilledRupees;
    grossMarginRupees = totalNetBilledRupees - 376_000;
    netMarginRupees = totalNetBilledRupees - 400_000;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
    await pmApi.dispose();
  });

  test('verifies all 5 report pack sections, filters, ProjectPage link, and PM scoping in UI', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await sideNav(appPage).getByRole('link', { name: 'Home' }).click();
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();

    // Navigate from ProjectPage -> "Open in Project reports" link
    await sideNav(appPage).getByRole('link', { name: 'Projects', exact: true }).click();
    await appPage
      .getByRole('grid', { name: 'Projects' })
      .getByRole('row', { name: /PRJ-ALPHA/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Metro Viaduct Corridor' }),
    ).toBeVisible();
    await appPage.getByRole('link', { name: 'Open in Project reports' }).click();

    await expect(appPage).toHaveURL(new RegExp(`project-reports\\?projectId=${projectAlpha.id}`));
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Project reports' }),
    ).toBeVisible();
    await expect(sideNav(appPage).getByRole('link', { name: 'Project reports' })).toBeVisible();

    // Verify top KPI summary cards for PRJ-ALPHA
    await expect(
      appPage.getByRole('region', { name: 'Effective contract value' }),
    ).toContainText(money(1_150_000));
    await expect(appPage.getByRole('region', { name: 'Net billed revenue' })).toContainText(
      money(totalNetBilledRupees),
    );
    await expect(appPage.getByRole('region', { name: 'Total project costs' })).toContainText(
      money(400_000),
    );
    await expect(appPage.getByRole('region', { name: 'Net margin' })).toContainText(
      formatPaise(rupees(netMarginRupees)),
    );
    await expect(
      appPage.getByRole('region', { name: 'Contractor balance due' }),
    ).toContainText(money(170_200));
    await expect(appPage.getByRole('region', { name: 'Unbilled backlog' })).toContainText(
      money(337_000),
    );

    // Tab 1: Project & site costs
    const catTable = appPage.getByRole('table', { name: 'Project costs by category' });
    await expect(catTable.getByRole('row', { name: /^Labour\b/ })).toContainText(money(100_000));
    await expect(catTable.getByRole('row', { name: /^Subcontractor\b/ })).toContainText(
      money(120_000),
    );
    await expect(catTable.getByRole('row', { name: /^Material\b/ })).toContainText(money(86_000));
    await expect(catTable.getByRole('row', { name: /^Equipment\b/ })).toContainText(money(50_000));
    await expect(catTable.getByRole('row', { name: /^Travel\b/ })).toContainText(money(8_000));
    await expect(catTable.getByRole('row', { name: /^Other\b/ })).toContainText(money(12_000));
    await expect(catTable.getByRole('row', { name: /Total direct costs/ })).toContainText(
      money(376_000),
    );

    const siteTable = appPage.getByRole('table', { name: 'Project costs by site' });
    await expect(siteTable.getByRole('row', { name: /NORTH · Site North/ })).toContainText(
      money(124_000),
    );
    await expect(siteTable.getByRole('row', { name: /SOUTH · Site South/ })).toContainText(
      money(252_000),
    );

    const entriesGrid = appPage.getByRole('grid', { name: 'Project cost entries' });
    await expect(entriesGrid).toContainText('Pier cap concreting');
    await expect(entriesGrid).toContainText('Crawler Crane 50T');

    // Tab 2: Budget variance
    await appPage.getByRole('tab', { name: 'Budget variance' }).click();
    const varianceTable = appPage.getByRole('table', { name: 'Budget variance table' });
    const matVarianceRow = varianceTable.getByRole('row', { name: /^Material\b/ });
    await expect(matVarianceRow).toContainText(money(200_000));
    await expect(matVarianceRow).toContainText(money(86_000));
    await expect(matVarianceRow).toContainText(money(35_000)); // committed draft bill

    const eqVarianceRow = varianceTable.getByRole('row', { name: /^Equipment\b/ });
    await expect(eqVarianceRow).toContainText(money(40_000));
    await expect(eqVarianceRow).toContainText(money(50_000));
    await expect(eqVarianceRow).toContainText('25% overspend');

    await expect(varianceTable.getByRole('row', { name: /^Total\b/ })).toContainText(money(376_000));
    await expect(
      appPage.getByRole('grid', { name: 'Committed unposted bills' }),
    ).toContainText('BM/DRAFT/202');

    // Tab 3: Client billing
    await appPage.getByRole('tab', { name: 'Client billing' }).click();
    await expect(appPage.getByRole('region', { name: 'Gross billed subtotal' })).toContainText(
      money(totalGrossBilledRupees),
    );
    await expect(appPage.getByRole('region', { name: 'Less: Credit notes' })).toContainText(
      money(20_000),
    );
    await expect(
      appPage.getByRole('region', { name: 'Unposted drafts & pending' }),
    ).toContainText(money(50_000));

    const backlogTable = appPage.getByRole('table', { name: 'Unbilled backlog summary' });
    await expect(backlogTable.getByRole('row', { name: /Billable costs ready to bill/ })).toContainText(
      money(12_000),
    );
    await expect(
      backlogTable.getByRole('row', { name: /Approved agreed-rate work entries/ }),
    ).toContainText(money(25_000));
    await expect(
      backlogTable.getByRole('row', { name: /Approved contract milestones/ }),
    ).toContainText(money(150_000));
    await expect(backlogTable.getByRole('row', { name: /Approved variations/ })).toContainText(
      money(150_000),
    );
    await expect(backlogTable.getByRole('row', { name: /Total unbilled backlog/ })).toContainText(
      money(337_000),
    );
    await expect(appPage.getByRole('table', { name: 'Billing by mode' })).toContainText(
      'Milestone',
    );
    await expect(appPage.getByRole('table', { name: 'Billing by mode' })).toContainText(
      'Cost-plus',
    );

    // Tab 4: Contractor costs
    await appPage.getByRole('tab', { name: 'Contractor costs' }).click();
    await expect(
      appPage.getByRole('region', { name: 'Contractor gross billed' }),
    ).toContainText(money(241_600));
    await expect(
      appPage.getByRole('region', { name: 'Contractor net payable' }),
    ).toContainText(money(206_200));
    await expect(
      appPage.getByRole('region', { name: 'Payable retention balance' }),
    ).toContainText(money(18_000));

    const contractorTable = appPage.getByRole('table', { name: 'Contractor summary' });
    await expect(contractorTable.getByRole('row', { name: /Ramesh Labour Gang/ })).toContainText(
      money(79_000),
    );
    await expect(contractorTable.getByRole('row', { name: /Ramesh Labour Gang/ })).toContainText(
      money(6_000),
    );
    await expect(
      contractorTable.getByRole('row', { name: /Apex Foundations LLP/ }),
    ).toContainText(money(127_200));
    await expect(
      contractorTable.getByRole('row', { name: /Total contractor costs/ }),
    ).toContainText(money(170_200));

    // Tab 5: Profitability
    await appPage.getByRole('tab', { name: 'Profitability' }).click();
    const profTable = appPage.getByRole('table', { name: 'Project profitability statement' });
    await expect(profTable.getByRole('row', { name: /^Base contract value/ })).toContainText(
      money(1_000_000),
    );
    await expect(profTable.getByRole('row', { name: /^Approved variations/ })).toContainText(
      money(150_000),
    );
    await expect(profTable.getByRole('row', { name: /^Effective contract value/ })).toContainText(
      money(1_150_000),
    );
    await expect(profTable.getByRole('row', { name: /^Net billed revenue/ })).toContainText(
      money(totalNetBilledRupees),
    );
    await expect(profTable.getByRole('row', { name: /^Unbilled contract value/ })).toContainText(
      money(unbilledContractRupees),
    );
    await expect(profTable.getByRole('row', { name: /^Direct project costs/ })).toContainText(
      money(376_000),
    );
    await expect(profTable.getByRole('row', { name: /^Allocated overheads/ })).toContainText(
      money(24_000),
    );
    await expect(profTable.getByRole('row', { name: /^Total project costs/ })).toContainText(
      money(400_000),
    );
    await expect(profTable.getByRole('row', { name: /^Gross margin/ })).toContainText(
      formatPaise(rupees(grossMarginRupees)),
    );
    await expect(profTable.getByRole('row', { name: /^Net project margin/ })).toContainText(
      formatPaise(rupees(netMarginRupees)),
    );
    await expect(
      appPage.getByRole('grid', { name: 'Allocated project overheads' }),
    ).toContainText('HO Project Management Share');

    // Site filter: Site North (costs = ₹1,24,000; committed remains ₹35,000)
    await appPage.getByRole('tab', { name: 'Project & site costs' }).click();
    await selectOption(appPage, appPage, 'Site', 'NORTH · Site North');
    await expect(catTable.getByRole('row', { name: /Total direct costs/ })).toContainText(
      money(124_000),
    );
    await expect(catTable.getByRole('row', { name: /^Subcontractor\b/ })).toContainText(money(0));

    // Period filter: clear site filter, pick Period 2 (costs = ₹1,82,000; overheads = ₹24,000)
    await selectOption(appPage, appPage, 'Site', 'All sites');
    await selectOption(appPage, appPage, 'Accounting period', period2.label);
    await expect(catTable.getByRole('row', { name: /Total direct costs/ })).toContainText(
      money(182_000),
    );
    await expect(appPage.getByRole('region', { name: 'Total project costs' })).toContainText(
      money(206_000),
    );

    // Clear filters and switch to PRJ-BETA
    await appPage.getByRole('button', { name: 'Clear filters' }).click();
    await expect(catTable.getByRole('row', { name: /Total direct costs/ })).toContainText(
      money(376_000),
    );
    await selectOption(appPage, appPage, 'Project', `${projectBeta.code} · ${projectBeta.name}`);
    await expect(
      appPage.getByRole('region', { name: 'Effective contract value' }),
    ).toContainText(money(500_000));
    await expect(catTable.getByRole('row', { name: /Total direct costs/ })).toContainText(money(0));

    // Project Manager scoping: PM sees only PRJ-BETA and gets 403 for PRJ-ALPHA
    const scopedAlphaRes = await pmApi.get(
      `/api/c/${company.id}/project-reports?projectId=${projectAlpha.id}`,
    );
    expect(scopedAlphaRes.status()).toBe(403);

    await signOut(appPage);
    await signIn(appPage, pm);
    await sideNav(appPage).getByRole('link', { name: 'Home' }).click();
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await sideNav(appPage).getByRole('link', { name: 'Project reports', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Project reports' }),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: /^Project/ })).toContainText(
      'PRJ-BETA · Kalyan Station Footbridge',
    );
    await appPage.getByRole('combobox', { name: /^Project/ }).click();
    await expect(
      appPage.getByRole('option', { name: /PRJ-BETA/ }),
    ).toBeVisible();
    await expect(appPage.getByRole('option', { name: /PRJ-ALPHA/ })).toHaveCount(0);
    await appPage.keyboard.press('Escape');
  });
});
