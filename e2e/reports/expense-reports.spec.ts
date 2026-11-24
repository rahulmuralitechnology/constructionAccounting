import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type AccountingPeriod,
  type Company,
  type DimensionValue,
  type EmployeeAdvance,
  type EmployeeGrade,
  type EmployeeReimbursement,
  type ExpenseCategory,
  type ExpenseClaim,
  type FinancialYear,
  type Ledger,
  type OfficeExpense,
  type Party,
  type PettyCashEntry,
  type PettyCashFund,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openExpenseReports(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: 'Expense reports', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Expense and advance reports' }),
  ).toBeVisible();
}

async function choose(page: Page, field: string, option: string) {
  await page
    .getByRole('form', { name: 'Expense report filters' })
    .getByRole('combobox', { name: new RegExp(`^${field}`) })
    .click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function typeDate(page: Page, label: string, iso: string) {
  const [year, month, day] = iso.split('-');
  await page
    .getByRole('form', { name: 'Expense report filters' })
    .getByRole('group', { name: new RegExp(`^${label}`) })
    .getByRole('spinbutton')
    .first()
    .click();
  await page.keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => formatPaise(amount * 100);

type SummaryRupees = [
  officeExpenses: number,
  tadaClaims: number,
  advancesIssued: number,
  advancesOutstanding: number,
  reimbursementsPaid: number,
  reimbursementsPayable: number,
  pettyCashExpenses: number,
];

async function expectSummaryTotals(
  page: Page,
  [
    officeExpenses,
    tadaClaims,
    advancesIssued,
    advancesOutstanding,
    reimbursementsPaid,
    reimbursementsPayable,
    pettyCashExpenses,
  ]: SummaryRupees,
) {
  const summary = page.getByRole('region', { name: 'Expense report summary' });
  await expect(summary.getByLabel('Office expenses')).toHaveText(rupees(officeExpenses));
  await expect(summary.getByLabel('TA/DA claims')).toHaveText(rupees(tadaClaims));
  await expect(summary.getByLabel('Advances issued')).toHaveText(rupees(advancesIssued));
  await expect(summary.getByLabel('Advances outstanding')).toHaveText(rupees(advancesOutstanding));
  await expect(summary.getByLabel('Reimbursements paid')).toHaveText(rupees(reimbursementsPaid));
  await expect(summary.getByLabel('Reimbursements payable')).toHaveText(
    rupees(reimbursementsPayable),
  );
  await expect(summary.getByLabel('Petty cash expenses')).toHaveText(rupees(pettyCashExpenses));
}

test.describe('F4.13 Expense and advance reports', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Expense and advance reports are verified in the web app.',
  );
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let accountant: TestUser;

  let companyA: Company;
  let companyB: Company;
  let period1: AccountingPeriod;
  let period2: AccountingPeriod;
  let ym2: string;

  let proj1: Project;
  let proj2: Project;
  let site1: DimensionValue;
  let site2: DimensionValue;
  let emp1: Party;
  let emp2: Party;
  let electricityCat: ExpenseCategory;
  let stationeryCat: ExpenseCategory;

  let exp1: OfficeExpense;
  let exp2: OfficeExpense;
  let exp3: OfficeExpense;
  let adv1: EmployeeAdvance;
  let adv2: EmployeeAdvance;
  let clm1: ExpenseClaim;
  let clm2: ExpenseClaim;
  let clm3: ExpenseClaim;
  let clm4: ExpenseClaim;
  let rmb1: EmployeeReimbursement;
  let fund1: PettyCashFund;
  let pcv1: PettyCashEntry;
  let pcv2: PettyCashEntry;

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

    const owner = createUser('exprpt-owner', { owner: true });
    ownerApi = await login(owner);
    companyA = await createCompanyViaApi(ownerApi, 'Expense Reports Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Expense Reports Beta');

    accountant = createUser('exprpt-accountant');
    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(accountant.email, companyB.code, 'accountant');
    const approver = createUser('exprpt-approver');
    grantCompany(approver.email, companyA.code, 'approver');
    grantCompany(approver.email, companyB.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

    // Configure single-step approval workflows in both companies.
    for (const co of [companyA, companyB]) {
      for (const moduleName of ['expense', 'claim'] as const) {
        const wfRes = await ownerApi.put(`/api/c/${co.id}/approval-workflows/${moduleName}`, {
          data: {
            steps: [
              {
                name: `${moduleName} review`,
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

    // Load open financial year and pick April (period1) and May (period2) of Company A.
    const yearsA = (await (
      await ownerApi.get(`/api/c/${companyA.id}/financial-years`)
    ).json()) as FinancialYear[];
    const fyA = yearsA[0]!;
    period1 = fyA.periods[0]!;
    period2 = fyA.periods[1]!;
    const ym1 = period1.startDate.slice(0, 7);
    ym2 = period2.startDate.slice(0, 7);

    const createLedger = async (coId: string, name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${coId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };

    const [
      electricityLedger,
      stationeryLedger,
      travelLedger,
      advanceLedger,
      payableLedger,
      bankLedger,
      pettyCashLedger1,
      pettyCashLedger2,
    ] = await Promise.all([
      createLedger(companyA.id, 'Site Electricity', 'expense'),
      createLedger(companyA.id, 'Office Stationery', 'expense'),
      createLedger(companyA.id, 'Travel & Conveyance', 'expense'),
      createLedger(companyA.id, 'Employee Advances Receivable', 'asset'),
      createLedger(companyA.id, 'Employee Claims Payable', 'liability'),
      createLedger(companyA.id, 'HDFC Main Operating Bank', 'asset'),
      createLedger(companyA.id, 'North Yard Petty Cash Box', 'asset'),
      createLedger(companyA.id, 'South Depot Petty Cash Box', 'asset'),
    ]);

    // Built-in expense categories for Company A.
    const catsA = (await (
      await accountantApi.get(`/api/c/${companyA.id}/expense-categories`)
    ).json()) as ExpenseCategory[];
    electricityCat = catsA.find((cat) => cat.name === 'Electricity')!;
    stationeryCat = catsA.find((cat) => cat.name === 'Stationery')!;
    expect(electricityCat).toBeTruthy();
    expect(stationeryCat).toBeTruthy();

    // Projects and sites for Company A.
    const createProject = async (coId: string, code: string, name: string) => {
      const res = await ownerApi.post(`/api/c/${coId}/projects`, { data: { code, name } });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Project;
    };
    const createSite = async (coId: string, code: string, name: string) => {
      const res = await ownerApi.post(`/api/c/${coId}/dimensions`, {
        data: { kind: 'site', code, name },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as DimensionValue;
    };

    [proj1, proj2] = await Promise.all([
      createProject(companyA.id, `MTR-${randomDigits(3)}`, 'Metro Corridor'),
      createProject(companyA.id, `HWY-${randomDigits(3)}`, 'Highway Package'),
    ]);
    [site1, site2] = await Promise.all([
      createSite(companyA.id, `STN-${randomDigits(3)}`, 'North Yard'),
      createSite(companyA.id, `STS-${randomDigits(3)}`, 'South Depot'),
    ]);

    // Employee grade + two employees in Company A.
    const gradeRes = await ownerApi.post(`/api/c/${companyA.id}/tada-grades`, {
      data: {
        code: 'G1',
        name: 'Site Engineer',
        perKmRatePaise: 1_000, // ₹10/km
        dailyAllowancePaise: 50_000, // ₹500/day
        allowActual: true,
        allowRate: true,
      },
    });
    expect(gradeRes.status(), await gradeRes.text()).toBe(201);
    const grade = (await gradeRes.json()) as EmployeeGrade;

    const createEmployee = async (coId: string, code: string, name: string, gradeId: string | null) => {
      const res = await accountantApi.post(`/api/c/${coId}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type: 'employee',
          gradeId,
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    emp1 = await createEmployee(companyA.id, 'EMP-E01', 'Priya Nair', grade.id);
    emp2 = await createEmployee(companyA.id, 'EMP-E02', 'Arjun Deshmukh', grade.id);

    // --- 1. Office expenses (Company A): ₹10,000 posted + ₹2,500 draft + ₹4,000 approved = ₹16,500 ---
    const createExpense = async (input: {
      expenseDate: string;
      categoryId: string;
      expenseLedgerId: string;
      partyId: string | null;
      vendorName: string;
      reference: string;
      description: string;
      amountPaise: number;
      projectId: string;
      siteId: string;
    }) => {
      const res = await accountantApi.post(`/api/c/${companyA.id}/expenses`, {
        data: {
          ...input,
          narration: '',
          taxRate: 0,
          departmentId: null,
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as OfficeExpense;
    };

    const submitAndApproveExpense = async (coId: string, expenseId: string) => {
      const subRes = await accountantApi.post(`/api/c/${coId}/expenses/${expenseId}/submit`);
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as OfficeExpense;
      const appRes = await approverApi.post(
        `/api/c/${coId}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'Approved for report verification' } },
      );
      expect(appRes.ok(), await appRes.text()).toBe(true);
    };

    const exp1Draft = await createExpense({
      expenseDate: `${ym1}-10`,
      categoryId: electricityCat.id,
      expenseLedgerId: electricityLedger.id,
      partyId: null,
      vendorName: 'MSEDCL Grid Supply',
      reference: 'MSEDCL-APR',
      description: 'North Yard transformer electricity bill',
      amountPaise: 1_000_000, // ₹10,000
      projectId: proj1.id,
      siteId: site1.id,
    });
    await submitAndApproveExpense(companyA.id, exp1Draft.id);
    const exp1PostRes = await accountantApi.post(`/api/c/${companyA.id}/expenses/${exp1Draft.id}/post`, {
      data: { paidFromLedgerId: bankLedger.id, taxLedgerId: null },
    });
    expect(exp1PostRes.ok(), await exp1PostRes.text()).toBe(true);
    exp1 = (await exp1PostRes.json()) as OfficeExpense;

    exp2 = await createExpense({
      expenseDate: `${ym2}-12`,
      categoryId: stationeryCat.id,
      expenseLedgerId: stationeryLedger.id,
      partyId: emp1.id,
      vendorName: '',
      reference: 'STN-MAY',
      description: 'Survey field notebooks and blueprints',
      amountPaise: 250_000, // ₹2,500
      projectId: proj2.id,
      siteId: site2.id,
    });

    const exp3Draft = await createExpense({
      expenseDate: `${ym2}-18`,
      categoryId: electricityCat.id,
      expenseLedgerId: electricityLedger.id,
      partyId: emp2.id,
      vendorName: '',
      reference: 'GEN-MAY',
      description: 'South Depot temporary power hookup',
      amountPaise: 400_000, // ₹4,000
      projectId: proj1.id,
      siteId: site2.id,
    });
    await submitAndApproveExpense(companyA.id, exp3Draft.id);
    exp3 = (await (
      await accountantApi.get(`/api/c/${companyA.id}/expenses/${exp3Draft.id}`)
    ).json()) as OfficeExpense;

    // --- 2. Employee advances (Company A): ₹5,000 (settled) + ₹8,000 (open) = ₹13,000 issued, ₹8,000 outstanding ---
    const adv1Res = await accountantApi.post(`/api/c/${companyA.id}/employee-advances`, {
      data: {
        employeeId: emp1.id,
        advanceDate: `${ym1}-05`,
        purpose: 'Metro Corridor pier survey advance',
        amountPaise: 500_000, // ₹5,000
        mode: 'bank_transfer',
        reference: 'UTR-ADV-01',
        paidFromLedgerId: bankLedger.id,
        advanceLedgerId: advanceLedger.id,
        projectId: proj1.id,
        siteId: site1.id,
      },
    });
    expect(adv1Res.status(), await adv1Res.text()).toBe(201);
    adv1 = (await adv1Res.json()) as EmployeeAdvance;

    const adv2Res = await accountantApi.post(`/api/c/${companyA.id}/employee-advances`, {
      data: {
        employeeId: emp2.id,
        advanceDate: `${ym2}-04`,
        purpose: 'Highway Package mobilization advance',
        amountPaise: 800_000, // ₹8,000
        mode: 'bank_transfer',
        reference: 'UTR-ADV-02',
        paidFromLedgerId: bankLedger.id,
        advanceLedgerId: advanceLedger.id,
        projectId: proj2.id,
        siteId: site2.id,
      },
    });
    expect(adv2Res.status(), await adv2Res.text()).toBe(201);
    adv2 = (await adv2Res.json()) as EmployeeAdvance;

    // --- 3. TA/DA claims & Reimbursements (Company A) ---
    const submitAndApproveClaim = async (claimId: string) => {
      const subRes = await accountantApi.post(`/api/c/${companyA.id}/claims/${claimId}/submit`);
      expect(subRes.ok(), await subRes.text()).toBe(true);
      const submitted = (await subRes.json()) as ExpenseClaim;
      const appRes = await approverApi.post(
        `/api/c/${companyA.id}/approvals/${submitted.approval!.id}/decisions`,
        { data: { decision: 'approve', comment: 'Travel claim verified' } },
      );
      expect(appRes.ok(), await appRes.text()).toBe(true);
    };

    // clm1: emp1, rate claim (300km @ ₹10 + 4d @ ₹500 = ₹5,000), Period 1, proj1/site1, settled against adv1.
    const clm1Res = await accountantApi.post(`/api/c/${companyA.id}/claims`, {
      data: {
        employeeId: emp1.id,
        method: 'rate',
        fromDate: `${ym1}-14`,
        toDate: `${ym1}-17`,
        purpose: 'Metro Corridor alignment inspection',
        origin: 'Pune',
        destination: 'Nashik',
        projectId: proj1.id,
        siteId: site1.id,
        distanceKmMilli: 300_000,
        daysMilli: 4_000,
        rateExpenseLedgerId: travelLedger.id,
        lines: [],
      },
    });
    expect(clm1Res.status(), await clm1Res.text()).toBe(201);
    const clm1Draft = (await clm1Res.json()) as ExpenseClaim;
    await submitAndApproveClaim(clm1Draft.id);
    const settleAdvRes = await accountantApi.post(
      `/api/c/${companyA.id}/claims/${clm1Draft.id}/settle-advance`,
      { data: { advanceId: adv1.id } },
    );
    expect(settleAdvRes.ok(), await settleAdvRes.text()).toBe(true);
    clm1 = (await settleAdvRes.json()) as ExpenseClaim;

    // clm2: emp1, actual claim ₹3,200, Period 1, proj1/site1, approved & paid via RMB-00001 on ym1-25.
    const clm2Res = await accountantApi.post(`/api/c/${companyA.id}/claims`, {
      data: {
        employeeId: emp1.id,
        method: 'actual',
        fromDate: `${ym1}-20`,
        toDate: `${ym1}-21`,
        purpose: 'Client design review travel',
        origin: 'Pune',
        destination: 'Mumbai',
        projectId: proj1.id,
        siteId: site1.id,
        lines: [
          {
            expenseDate: `${ym1}-20`,
            lineType: 'taxi',
            description: 'Expressway cab fare',
            amountPaise: 320_000, // ₹3,200
            ledgerId: travelLedger.id,
          },
        ],
      },
    });
    expect(clm2Res.status(), await clm2Res.text()).toBe(201);
    const clm2Draft = (await clm2Res.json()) as ExpenseClaim;
    await submitAndApproveClaim(clm2Draft.id);
    const rmb1Res = await accountantApi.post(`/api/c/${companyA.id}/reimbursements`, {
      data: {
        employeeId: emp1.id,
        paymentDate: `${ym1}-25`,
        mode: 'bank_transfer',
        reference: 'UTR-RMB-101',
        paidFromLedgerId: bankLedger.id,
        payableLedgerId: payableLedger.id,
        claimIds: [clm2Draft.id],
      },
    });
    expect(rmb1Res.status(), await rmb1Res.text()).toBe(201);
    rmb1 = (await rmb1Res.json()) as EmployeeReimbursement;
    clm2 = (await (
      await accountantApi.get(`/api/c/${companyA.id}/claims/${clm2Draft.id}`)
    ).json()) as ExpenseClaim;

    // clm3: emp2, actual claim ₹4,500, Period 2, proj2/site2, approved & posted to payableLedger (open payable!).
    const clm3Res = await accountantApi.post(`/api/c/${companyA.id}/claims`, {
      data: {
        employeeId: emp2.id,
        method: 'actual',
        fromDate: `${ym2}-10`,
        toDate: `${ym2}-11`,
        purpose: 'Highway quarry quality audit',
        origin: 'Pune',
        destination: 'Satara',
        projectId: proj2.id,
        siteId: site2.id,
        lines: [
          {
            expenseDate: `${ym2}-10`,
            lineType: 'accommodation',
            description: 'Highway camp hotel stay',
            amountPaise: 450_000, // ₹4,500
            ledgerId: travelLedger.id,
          },
        ],
      },
    });
    expect(clm3Res.status(), await clm3Res.text()).toBe(201);
    const clm3Draft = (await clm3Res.json()) as ExpenseClaim;
    await submitAndApproveClaim(clm3Draft.id);
    const clm3PostRes = await accountantApi.post(
      `/api/c/${companyA.id}/claims/${clm3Draft.id}/post`,
      { data: { paidFromLedgerId: payableLedger.id } },
    );
    expect(clm3PostRes.ok(), await clm3PostRes.text()).toBe(true);
    clm3 = (await clm3PostRes.json()) as ExpenseClaim;

    // clm4: emp2, actual claim ₹1,500, Period 2, proj1/site2, stays in Draft.
    const clm4Res = await accountantApi.post(`/api/c/${companyA.id}/claims`, {
      data: {
        employeeId: emp2.id,
        method: 'actual',
        fromDate: `${ym2}-22`,
        toDate: `${ym2}-22`,
        purpose: 'South Depot safety walk',
        origin: 'Pune',
        destination: 'Lonavala',
        projectId: proj1.id,
        siteId: site2.id,
        lines: [
          {
            expenseDate: `${ym2}-22`,
            lineType: 'meals',
            description: 'Crew inspection meals',
            amountPaise: 150_000, // ₹1,500
            ledgerId: travelLedger.id,
          },
        ],
      },
    });
    expect(clm4Res.status(), await clm4Res.text()).toBe(201);
    clm4 = (await clm4Res.json()) as ExpenseClaim;

    // --- 4. Petty cash funds & vouchers (Company A): ₹1,200 + ₹750 = ₹1,950 (floats = ₹16,000) ---
    const fund1Res = await ownerApi.post(`/api/c/${companyA.id}/petty-cash`, {
      data: {
        name: 'North Yard Petty Cash',
        custodianId: emp1.id,
        ledgerId: pettyCashLedger1.id,
        authorizedFloatPaise: 1_000_000,
        projectId: proj1.id,
        siteId: site1.id,
      },
    });
    expect(fund1Res.status(), await fund1Res.text()).toBe(201);
    fund1 = (await fund1Res.json()) as PettyCashFund;

    const top1Res = await accountantApi.post(
      `/api/c/${companyA.id}/petty-cash/${fund1.id}/replenishments`,
      {
        data: {
          entryType: 'float',
          entryDate: `${ym1}-02`,
          amountPaise: 1_000_000, // ₹10,000
          mode: 'cash',
          reference: 'FLT-NY-01',
          sourceLedgerId: bankLedger.id,
        },
      },
    );
    expect(top1Res.status(), await top1Res.text()).toBe(201);

    const pcv1Res = await accountantApi.post(
      `/api/c/${companyA.id}/petty-cash/${fund1.id}/vouchers`,
      {
        data: {
          entryDate: `${ym1}-18`,
          categoryId: stationeryCat.id,
          expenseLedgerId: stationeryLedger.id,
          amountPaise: 120_000, // ₹1,200
          payeeName: 'Laxmi Stationers',
          description: 'Site register books',
          reference: 'PC-NY-18',
          projectId: proj1.id,
          siteId: site1.id,
        },
      },
    );
    expect(pcv1Res.status(), await pcv1Res.text()).toBe(201);
    pcv1 = ((await pcv1Res.json()) as { entry: PettyCashEntry }).entry;

    const fund2Res = await ownerApi.post(`/api/c/${companyA.id}/petty-cash`, {
      data: {
        name: 'South Depot Petty Cash',
        custodianId: emp2.id,
        ledgerId: pettyCashLedger2.id,
        authorizedFloatPaise: 600_000,
        projectId: proj2.id,
        siteId: site2.id,
      },
    });
    expect(fund2Res.status(), await fund2Res.text()).toBe(201);
    const fund2 = (await fund2Res.json()) as PettyCashFund;

    const top2Res = await accountantApi.post(
      `/api/c/${companyA.id}/petty-cash/${fund2.id}/replenishments`,
      {
        data: {
          entryType: 'float',
          entryDate: `${ym2}-02`,
          amountPaise: 600_000, // ₹6,000
          mode: 'cash',
          reference: 'FLT-SD-01',
          sourceLedgerId: bankLedger.id,
        },
      },
    );
    expect(top2Res.status(), await top2Res.text()).toBe(201);

    const pcv2Res = await accountantApi.post(
      `/api/c/${companyA.id}/petty-cash/${fund2.id}/vouchers`,
      {
        data: {
          entryDate: `${ym2}-19`,
          categoryId: electricityCat.id,
          expenseLedgerId: electricityLedger.id,
          amountPaise: 75_000, // ₹750
          payeeName: 'Depot Diesel Services',
          description: 'Generator plug fuse',
          reference: 'PC-SD-19',
          projectId: proj2.id,
          siteId: site2.id,
        },
      },
    );
    expect(pcv2Res.status(), await pcv2Res.text()).toBe(201);
    pcv2 = ((await pcv2Res.json()) as { entry: PettyCashEntry }).entry;

    // --- 5. Seed distinct sample data in Company B to verify company filter / isolation ---
    const yearsB = (await (
      await ownerApi.get(`/api/c/${companyB.id}/financial-years`)
    ).json()) as FinancialYear[];
    const ymB1 = yearsB[0]!.periods[0]!.startDate.slice(0, 7);

    const [expLedgerB, advLedgerB, bankLedgerB, pcLedgerB] = await Promise.all([
      createLedger(companyB.id, 'Beta Electricity', 'expense'),
      createLedger(companyB.id, 'Beta Employee Advances', 'asset'),
      createLedger(companyB.id, 'Beta Operating Bank', 'asset'),
      createLedger(companyB.id, 'Beta Petty Cash Box', 'asset'),
    ]);

    const catsB = (await (
      await accountantApi.get(`/api/c/${companyB.id}/expense-categories`)
    ).json()) as ExpenseCategory[];
    const elecCatB = catsB.find((cat) => cat.name === 'Electricity')!;
    const statCatB = catsB.find((cat) => cat.name === 'Stationery')!;
    const empB1 = await createEmployee(companyB.id, 'EMP-B01', 'Kavita Kulkarni', null);

    const expBDraftRes = await accountantApi.post(`/api/c/${companyB.id}/expenses`, {
      data: {
        expenseDate: `${ymB1}-09`,
        categoryId: elecCatB.id,
        expenseLedgerId: expLedgerB.id,
        partyId: null,
        vendorName: 'BEST Power Mumbai',
        reference: 'BEST-B01',
        description: 'Beta office electricity bill',
        narration: '',
        amountPaise: 660_000, // ₹6,600
        taxRate: 0,
        departmentId: null,
        projectId: null,
        siteId: null,
      },
    });
    expect(expBDraftRes.status(), await expBDraftRes.text()).toBe(201);
    const expBDraft = (await expBDraftRes.json()) as OfficeExpense;
    await submitAndApproveExpense(companyB.id, expBDraft.id);
    const expBPostRes = await accountantApi.post(
      `/api/c/${companyB.id}/expenses/${expBDraft.id}/post`,
      { data: { paidFromLedgerId: bankLedgerB.id, taxLedgerId: null } },
    );
    expect(expBPostRes.ok(), await expBPostRes.text()).toBe(true);

    const advBRes = await accountantApi.post(`/api/c/${companyB.id}/employee-advances`, {
      data: {
        employeeId: empB1.id,
        advanceDate: `${ymB1}-06`,
        purpose: 'Beta site visit advance',
        amountPaise: 300_000, // ₹3,000
        mode: 'bank_transfer',
        reference: 'UTR-B-ADV',
        paidFromLedgerId: bankLedgerB.id,
        advanceLedgerId: advLedgerB.id,
      },
    });
    expect(advBRes.status(), await advBRes.text()).toBe(201);

    const fundBRes = await ownerApi.post(`/api/c/${companyB.id}/petty-cash`, {
      data: {
        name: 'Beta Head Office Imprest',
        custodianId: empB1.id,
        ledgerId: pcLedgerB.id,
        authorizedFloatPaise: 500_000,
      },
    });
    expect(fundBRes.status(), await fundBRes.text()).toBe(201);
    const fundB = (await fundBRes.json()) as PettyCashFund;

    const topBRes = await accountantApi.post(
      `/api/c/${companyB.id}/petty-cash/${fundB.id}/replenishments`,
      {
        data: {
          entryType: 'float',
          entryDate: `${ymB1}-03`,
          amountPaise: 500_000, // ₹5,000
          mode: 'cash',
          reference: 'FLT-B-01',
          sourceLedgerId: bankLedgerB.id,
        },
      },
    );
    expect(topBRes.status(), await topBRes.text()).toBe(201);

    const pcvBRes = await accountantApi.post(
      `/api/c/${companyB.id}/petty-cash/${fundB.id}/vouchers`,
      {
        data: {
          entryDate: `${ymB1}-12`,
          categoryId: statCatB.id,
          expenseLedgerId: expLedgerB.id,
          amountPaise: 90_000, // ₹900
          payeeName: 'Mumbai Copy Centre',
          description: 'Tender spirals',
          reference: 'PC-B-12',
        },
      },
    );
    expect(pcvBRes.status(), await pcvBRes.text()).toBe(201);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('report totals and stream registers match sample data across employee, category, project, site, period, status and company filters', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openExpenseReports(appPage, companyA);

    // 1. Unfiltered Company A baseline across all 7 summary cards and all 5 stream tabs.
    await expectSummaryTotals(appPage, [16_500, 14_200, 13_000, 8_000, 3_200, 4_500, 1_950]);

    const categoryGrid = appPage.getByRole('grid', { name: 'Office expenses by category' });
    await expect(categoryGrid.getByRole('row', { name: /Electricity/ })).toContainText(
      rupees(14_000),
    );
    await expect(categoryGrid.getByRole('row', { name: /Stationery/ })).toContainText(
      rupees(2_500),
    );

    const officeGrid = appPage.getByRole('grid', { name: 'Office expenses report' });
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp1.expenseNumber) })).toContainText(
      rupees(10_000),
    );
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp2.expenseNumber) })).toContainText(
      rupees(2_500),
    );
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp3.expenseNumber) })).toContainText(
      rupees(4_000),
    );

    await appPage.getByRole('tab', { name: 'TA/DA claims' }).click();
    const claimsGrid = appPage.getByRole('grid', { name: 'TA/DA claims report' });
    await expect(claimsGrid.getByRole('row', { name: new RegExp(clm1.claimNumber) })).toContainText(
      rupees(5_000),
    );
    await expect(claimsGrid.getByRole('row', { name: new RegExp(clm2.claimNumber) })).toContainText(
      rupees(3_200),
    );
    await expect(claimsGrid.getByRole('row', { name: new RegExp(clm3.claimNumber) })).toContainText(
      rupees(4_500),
    );
    await expect(claimsGrid.getByRole('row', { name: new RegExp(clm4.claimNumber) })).toContainText(
      rupees(1_500),
    );

    await appPage.getByRole('tab', { name: 'Employee advances' }).click();
    const advancesGrid = appPage.getByRole('grid', { name: 'Employee advances report' });
    await expect(
      advancesGrid.getByRole('row', { name: new RegExp(adv1.advanceNumber) }),
    ).toContainText(rupees(5_000));
    await expect(
      advancesGrid.getByRole('row', { name: new RegExp(adv2.advanceNumber) }),
    ).toContainText(rupees(8_000));

    await appPage.getByRole('tab', { name: 'Reimbursements' }).click();
    const reimbGrid = appPage.getByRole('grid', { name: 'Reimbursements report' });
    await expect(
      reimbGrid.getByRole('row', { name: new RegExp(rmb1.reimbursementNumber) }),
    ).toContainText(rupees(3_200));
    await expect(reimbGrid.getByRole('row', { name: new RegExp(clm3.claimNumber) })).toContainText(
      rupees(4_500),
    );

    await appPage.getByRole('tab', { name: 'Petty cash' }).click();
    await expect(appPage.getByLabel('Floats and replenishments')).toHaveText(rupees(16_000));
    await expect(appPage.getByLabel('Voucher expenses')).toHaveText(rupees(1_950));
    await expect(appPage.getByLabel('Count adjustments')).toHaveText(rupees(0));
    const pettyGrid = appPage.getByRole('grid', { name: 'Petty cash vouchers report' });
    await expect(pettyGrid.getByRole('row', { name: new RegExp(pcv1.entryNumber) })).toContainText(
      rupees(1_200),
    );
    await expect(pettyGrid.getByRole('row', { name: new RegExp(pcv2.entryNumber) })).toContainText(
      rupees(750),
    );

    // 2. Employee filter: Employee 1 vs Employee 2.
    await appPage.getByRole('tab', { name: 'Office expenses' }).click();
    await choose(appPage, 'Employee', `${emp1.code} · ${emp1.name}`);
    await expectSummaryTotals(appPage, [2_500, 8_200, 5_000, 0, 3_200, 0, 1_200]);
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp2.expenseNumber) })).toBeVisible();
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp1.expenseNumber) })).toHaveCount(
      0,
    );

    await choose(appPage, 'Employee', `${emp2.code} · ${emp2.name}`);
    await expectSummaryTotals(appPage, [4_000, 6_000, 8_000, 8_000, 0, 4_500, 750]);
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp3.expenseNumber) })).toBeVisible();
    await expect(officeGrid.getByRole('row', { name: new RegExp(exp2.expenseNumber) })).toHaveCount(
      0,
    );

    await appPage.getByRole('button', { name: 'Clear filters' }).click();
    await expectSummaryTotals(appPage, [16_500, 14_200, 13_000, 8_000, 3_200, 4_500, 1_950]);

    // 3. Category filter: Electricity vs Stationery.
    await choose(appPage, 'Category', 'Electricity');
    await expectSummaryTotals(appPage, [14_000, 0, 0, 0, 0, 0, 750]);
    await expect(categoryGrid.getByRole('row', { name: /Electricity/ })).toContainText(
      rupees(14_000),
    );
    await expect(categoryGrid.getByRole('row', { name: /Stationery/ })).toHaveCount(0);

    await choose(appPage, 'Category', 'Stationery');
    await expectSummaryTotals(appPage, [2_500, 0, 0, 0, 0, 0, 1_200]);
    await expect(categoryGrid.getByRole('row', { name: /Stationery/ })).toContainText(
      rupees(2_500),
    );
    await expect(categoryGrid.getByRole('row', { name: /Electricity/ })).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Clear filters' }).click();

    // 4. Project & Site filters: Project 1, Project 2, Project 1 + Site 2, and Site 1 alone.
    await choose(appPage, 'Project', `${proj1.code} · ${proj1.name}`);
    await expectSummaryTotals(appPage, [14_000, 9_700, 5_000, 0, 3_200, 0, 1_200]);

    await choose(appPage, 'Site', `${site2.code} · ${site2.name}`);
    await expectSummaryTotals(appPage, [4_000, 1_500, 0, 0, 0, 0, 0]);

    await choose(appPage, 'Project', `${proj2.code} · ${proj2.name}`);
    await choose(appPage, 'Site', 'All sites');
    await expectSummaryTotals(appPage, [2_500, 4_500, 8_000, 8_000, 0, 4_500, 750]);

    await choose(appPage, 'Project', 'All projects');
    await choose(appPage, 'Site', `${site1.code} · ${site1.name}`);
    await expectSummaryTotals(appPage, [10_000, 8_200, 5_000, 0, 3_200, 0, 1_200]);

    await appPage.getByRole('button', { name: 'Clear filters' }).click();

    // 5. Period & custom Date range filters: April (period1) vs May (period2) vs custom mid-May slice.
    await choose(appPage, 'Accounting period', period1.label);
    await expectSummaryTotals(appPage, [10_000, 8_200, 5_000, 0, 3_200, 0, 1_200]);

    await choose(appPage, 'Accounting period', period2.label);
    await expectSummaryTotals(appPage, [6_500, 6_000, 8_000, 8_000, 0, 4_500, 750]);

    await appPage.getByRole('button', { name: 'Clear filters' }).click();
    await expectSummaryTotals(appPage, [16_500, 14_200, 13_000, 8_000, 3_200, 4_500, 1_950]);

    await typeDate(appPage, 'From date', `${ym2}-15`);
    await typeDate(appPage, 'To date', `${ym2}-25`);
    await expectSummaryTotals(appPage, [4_000, 1_500, 0, 0, 0, 0, 750]);

    await appPage.getByRole('button', { name: 'Clear filters' }).click();

    // 6. Status filter: Posted, Settled, Draft, Approved, Outstanding.
    await choose(appPage, 'Status', 'Posted');
    await expectSummaryTotals(appPage, [10_000, 4_500, 0, 0, 0, 0, 1_950]);

    await choose(appPage, 'Status', 'Settled');
    await expectSummaryTotals(appPage, [0, 8_200, 5_000, 0, 3_200, 0, 0]);

    await choose(appPage, 'Status', 'Draft');
    await expectSummaryTotals(appPage, [2_500, 1_500, 0, 0, 0, 0, 0]);

    await choose(appPage, 'Status', 'Approved');
    await expectSummaryTotals(appPage, [4_000, 0, 0, 0, 0, 0, 0]);

    await choose(appPage, 'Status', 'Outstanding');
    await expectSummaryTotals(appPage, [0, 0, 8_000, 8_000, 0, 4_500, 0]);

    await appPage.getByRole('button', { name: 'Clear filters' }).click();
    await expectSummaryTotals(appPage, [16_500, 14_200, 13_000, 8_000, 3_200, 4_500, 1_950]);

    // 7. Company Switcher: switching to Company B updates totals and rows with zero Company A leakage.
    await appPage.getByRole('combobox', { name: 'Current company' }).click();
    await appPage.getByRole('option', { name: companyB.legalName, exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Expense and advance reports' }),
    ).toBeVisible();
    await expectSummaryTotals(appPage, [6_600, 0, 3_000, 3_000, 0, 0, 900]);
    await expect(
      appPage
        .getByRole('grid', { name: 'Office expenses report' })
        .getByRole('row', { name: /BEST Power Mumbai/ }),
    ).toContainText(rupees(6_600));
    await expect(
      appPage.getByRole('grid', { name: 'Office expenses report' }),
    ).not.toContainText('MSEDCL Grid Supply');

    // Switch back to Company A and verify drill-down navigation on row click.
    await appPage.getByRole('combobox', { name: 'Current company' }).click();
    await appPage.getByRole('option', { name: companyA.legalName, exact: true }).click();
    await expectSummaryTotals(appPage, [16_500, 14_200, 13_000, 8_000, 3_200, 4_500, 1_950]);

    await appPage
      .getByRole('grid', { name: 'Office expenses report' })
      .getByRole('row', { name: new RegExp(exp1.expenseNumber) })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Office expense ${exp1.expenseNumber}` }),
    ).toBeVisible();
  });
});
