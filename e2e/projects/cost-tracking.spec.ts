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
  type Ledger,
  type Party,
  type PettyCashFund,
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

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function openSection(page: Page, company: Company, linkName: string, heading = linkName) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: linkName, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openProjectDetail(page: Page, company: Company, code: string, name: string) {
  await openSection(page, company, 'Projects');
  await page.getByRole('grid', { name: 'Projects' }).getByRole('row', { name: new RegExp(code) }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

/** Fill a MUI X DatePicker cleanly across segmented spinbutton or textbox modes. */
async function fillDate(scope: Page | Locator, page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  const ddmmyyyy = `${day}${month}${year}`;
  const group = scope.getByRole('group', { name: label });
  if ((await group.count()) > 0) {
    await group.getByRole('spinbutton').first().click();
    await page.keyboard.type(ddmmyyyy);
    return;
  }
  const input = scope.getByLabel(label);
  await input.click();
  await input.fill(`${day}/${month}/${year}`);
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

async function chooseFrom(scope: Page | Locator, page: Page, label: string, text: string) {
  await scope.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

test.describe('F5.02 — Project cost tracking', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Project cost tracking is verified in the web app.',
  );
  test.describe.configure({ mode: 'serial', timeout: 120_000 });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let accountant: TestUser;

  let company: Company;
  let ym1: string;
  let ym2: string;

  let project: ProjectDetail;
  let otherProject: ProjectDetail;
  let siteNorth: ProjectSite;
  let siteSouth: ProjectSite;

  let materialSupplier: Party;
  let labourContractor: Party;
  let subcontractor: Party;
  let plantVendor: Party;
  let employee: Party;

  let materialLedger: Ledger;
  let labourLedger: Ledger;
  let subcontractLedger: Ledger;
  let generalPlantLedger: Ledger;
  let travelLedger: Ledger;
  let pettyExpenseLedger: Ledger;
  let payableLedger: Ledger;
  let claimsPayableLedger: Ledger;
  let inputGstLedger: Ledger;
  let bankLedger: Ledger;
  let pettyCashLedger: Ledger;

  let stationeryCat: ExpenseCategory;
  let bridgeFund: PettyCashFund;
  let postedClaim: ExpenseClaim;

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

    const owner = createUser('f502-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Project Cost Tracking');

    accountant = createUser('f502-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('f502-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

    for (const moduleName of ['bill', 'expense', 'claim'] as const) {
      const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/${moduleName}`, {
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

    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const fy = years[0]!;
    const period1: AccountingPeriod = fy.periods[0]!;
    const period2: AccountingPeriod = fy.periods[1]!;
    ym1 = period1.startDate.slice(0, 7);
    ym2 = period2.startDate.slice(0, 7);

    const createLedger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Ledger;
    };

    [
      materialLedger,
      labourLedger,
      subcontractLedger,
      generalPlantLedger,
      travelLedger,
      pettyExpenseLedger,
      payableLedger,
      claimsPayableLedger,
      inputGstLedger,
      bankLedger,
      pettyCashLedger,
    ] = await Promise.all([
      createLedger('Cement and TMT Steel Purchases', 'expense'),
      createLedger('Masonry and Formwork Wages', 'expense'),
      createLedger('Piling Subcontract Works', 'expense'),
      createLedger('Site Operations Charges', 'expense'),
      createLedger('TA/DA Travel and Conveyance', 'expense'),
      createLedger('Site Sundry Expenses', 'expense'),
      createLedger('Trade Payables Control', 'liability'),
      createLedger('Employee Claims Payable', 'liability'),
      createLedger('Input GST Credit', 'asset'),
      createLedger('SBI Project Operating Account', 'asset'),
      createLedger('Bridge Site Petty Cash Box', 'asset'),
    ]);

    const categories = (await (
      await accountantApi.get(`/api/c/${company.id}/expense-categories`)
    ).json()) as ExpenseCategory[];
    stationeryCat = categories.find((cat) => cat.name === 'Stationery') ?? categories[0]!;
    expect(stationeryCat).toBeTruthy();

    const gradeRes = await ownerApi.post(`/api/c/${company.id}/tada-grades`, {
      data: {
        code: 'G1',
        name: 'Bridge Site Engineer',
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
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          gradeId,
          paymentTermsDays: type === 'employee' || type === 'customer' ? null : 30,
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };

    const client = await createParty('CUS-NHAI', 'National Highways Authority', 'customer');
    materialSupplier = await createParty('SUP-CEM', 'UltraBuild Materials Pvt Ltd', 'supplier');
    labourContractor = await createParty(
      'LAB-CREW',
      'Sahyadri Labour Cooperative',
      'labour_contractor',
    );
    subcontractor = await createParty('SUB-PILE', 'GeoDeep Foundations LLP', 'subcontractor');
    // Neutral party type + neutral ledger name so explicit UI cost category override is proven.
    plantVendor = await createParty('VEN-APX', 'Apex Infra Services', 'other');
    employee = await createParty('EMP-ENG', 'Rohan Kulkarni', 'employee', grade.id);

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'BRG-01',
        name: 'Riverfront Cable Bridge',
        clientId: client.id,
        location: 'Godavari Crossing, Nashik',
        contractValuePaise: rupees(3_500_000),
        startDate: period1.startDate,
        endDate: period2.endDate,
        status: 'active',
        budgets: {
          labour: rupees(500_000),
          subcontractor: rupees(800_000),
          material: rupees(1_000_000),
          equipment: rupees(300_000),
          travel: rupees(100_000),
          other: rupees(50_000),
        },
      },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    project = (await projectRes.json()) as ProjectDetail;

    const createProjectSiteViaApi = async (code: string, name: string, location: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/projects/${project.id}/sites`, {
        data: { code, name, location, status: 'active' },
      });
      expect(res.status(), await res.text()).toBe(201);
      const updated = (await res.json()) as ProjectDetail;
      const createdSite = updated.sites.find((s) => s.code === code);
      expect(createdSite).toBeTruthy();
      return createdSite!;
    };

    siteNorth = await createProjectSiteViaApi('PIER-N', 'North Pier', 'North Bank Abutment');
    siteSouth = await createProjectSiteViaApi('PIER-S', 'South Pier', 'South Bank Pylon');

    const otherProjectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'RD-02',
        name: 'Bypass Approach Road',
        status: 'active',
      },
    });
    expect(otherProjectRes.status(), await otherProjectRes.text()).toBe(201);
    otherProject = (await otherProjectRes.json()) as ProjectDetail;

    // Post a bill on the OTHER project to prove cross-project isolation.
    const otherBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: materialSupplier.id,
        supplierInvoiceNumber: 'UB/OTH/999',
        invoiceDate: `${ym1}-08`,
        dueDate: `${ym1}-25`,
        narration: 'Approach road aggregates',
        lines: [
          {
            description: 'Crushed aggregate 20mm',
            ledgerId: materialLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(99_000),
            taxRate: 0,
            projectId: otherProject.id,
            siteId: null,
          },
        ],
      },
    });
    expect(otherBillRes.status(), await otherBillRes.text()).toBe(201);
    const otherBillDraft = (await otherBillRes.json()) as Bill;
    const otherSub = await accountantApi.post(
      `/api/c/${company.id}/bills/${otherBillDraft.id}/submit`,
    );
    expect(otherSub.ok(), await otherSub.text()).toBe(true);
    const otherSubmitted = (await otherSub.json()) as Bill;
    const otherApp = await approverApi.post(
      `/api/c/${company.id}/approvals/${otherSubmitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(otherApp.ok(), await otherApp.text()).toBe(true);
    const otherPost = await accountantApi.post(
      `/api/c/${company.id}/bills/${otherBillDraft.id}/post`,
      { data: { payableLedgerId: payableLedger.id, taxLedgerId: null, tdsLedgerId: null } },
    );
    expect(otherPost.ok(), await otherPost.text()).toBe(true);

    // Create petty cash fund for BRG-01 / PIER-S and issue an initial ₹25,000 float.
    const fundRes = await ownerApi.post(`/api/c/${company.id}/petty-cash`, {
      data: {
        name: 'Bridge Petty Cash',
        custodianId: employee.id,
        ledgerId: pettyCashLedger.id,
        authorizedFloatPaise: rupees(25_000),
        projectId: project.id,
        siteId: siteSouth.id,
      },
    });
    expect(fundRes.status(), await fundRes.text()).toBe(201);
    bridgeFund = (await fundRes.json()) as PettyCashFund;

    const floatRes = await accountantApi.post(
      `/api/c/${company.id}/petty-cash/${bridgeFund.id}/replenishments`,
      {
        data: {
          entryType: 'float',
          entryDate: `${ym1}-03`,
          amountPaise: rupees(25_000),
          mode: 'bank_transfer',
          reference: 'FLT-BRG-01',
          sourceLedgerId: bankLedger.id,
        },
      },
    );
    expect(floatRes.status(), await floatRes.text()).toBe(201);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('excludes unposted draft documents, petty cash floats, and other projects from project costs', async ({
    appPage,
  }) => {
    // Draft supplier bill on BRG-01 / PIER-N (must not count until posted).
    const draftBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: materialSupplier.id,
        supplierInvoiceNumber: 'UB/DRF/001',
        invoiceDate: `${ym1}-06`,
        dueDate: `${ym1}-26`,
        narration: 'Unposted draft cement delivery',
        lines: [
          {
            description: 'OPC 53 grade cement bags (draft)',
            ledgerId: materialLedger.id,
            quantityMilli: 100_000,
            ratePaise: rupees(450),
            taxRate: 18,
            projectId: project.id,
            siteId: siteNorth.id,
          },
        ],
      },
    });
    expect(draftBillRes.status(), await draftBillRes.text()).toBe(201);

    // Draft TA/DA claim on BRG-01 / PIER-N (must not count until posted).
    const draftClaimRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: employee.id,
        method: 'actual',
        fromDate: `${ym1}-07`,
        toDate: `${ym1}-07`,
        purpose: 'Draft soil lab visit',
        origin: 'Nashik',
        destination: 'Mumbai',
        projectId: project.id,
        siteId: siteNorth.id,
        lines: [
          {
            expenseDate: `${ym1}-07`,
            lineType: 'taxi',
            description: 'Draft cab receipt',
            amountPaise: rupees(2_400),
            ledgerId: travelLedger.id,
          },
        ],
      },
    });
    expect(draftClaimRes.status(), await draftClaimRes.text()).toBe(201);

    await signIn(appPage, accountant);
    await openProjectDetail(appPage, company, 'BRG-01', 'Riverfront Cable Bridge');

    const costSection = appPage.getByRole('region', { name: 'Project cost tracking' });
    await expect(costSection).toBeVisible();
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(0));
    await expect(costSection.getByText('0 posted entries')).toBeVisible();

    const categoryTable = costSection.getByRole('table', { name: 'Costs by category' });
    await expect(categoryTable.getByRole('row', { name: /Total/ })).toContainText(
      money(2_750_000),
    );
    await expect(categoryTable.getByRole('row', { name: /Total/ })).toContainText(money(0));
    await expect(
      costSection.getByText('No posted costs recorded for this project yet.'),
    ).toBeVisible();
  });

  test('collects posted bills, TA/DA claim, and petty cash voucher under accurate cost categories and sites', async ({
    appPage,
  }) => {
    const postBillViaApi = async (input: {
      partyId: string;
      supplierInvoiceNumber: string;
      invoiceDate: string;
      description: string;
      ledgerId: string;
      amountRupees: number;
      taxRate: number;
      projectId: string | null;
      siteId: string | null;
    }) => {
      const createRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: input.partyId,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          invoiceDate: input.invoiceDate,
          dueDate: input.invoiceDate,
          narration: input.description,
          lines: [
            {
              description: input.description,
              ledgerId: input.ledgerId,
              quantityMilli: 1_000,
              ratePaise: rupees(input.amountRupees),
              taxRate: input.taxRate,
              projectId: input.projectId,
              siteId: input.siteId,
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
        { data: { decision: 'approve', comment: 'Approved for cost tracking' } },
      );
      expect(appRes.ok(), await appRes.text()).toBe(true);

      const postRes = await accountantApi.post(`/api/c/${company.id}/bills/${draft.id}/post`, {
        data: {
          payableLedgerId: payableLedger.id,
          taxLedgerId: input.taxRate > 0 ? inputGstLedger.id : null,
          tdsLedgerId: null,
        },
      });
      expect(postRes.ok(), await postRes.text()).toBe(true);
      return (await postRes.json()) as Bill;
    };

    // 1. Material supplier bill on PIER-N: ₹1,20,000 pre-tax + 18% GST (₹21,600), minus ₹10,000 debit note = ₹1,10,000 net Material.
    const materialBill = await postBillViaApi({
      partyId: materialSupplier.id,
      supplierInvoiceNumber: 'UB/2026/101',
      invoiceDate: `${ym1}-10`,
      description: 'FE-550D TMT reinforcement steel bars',
      ledgerId: materialLedger.id,
      amountRupees: 120_000,
      taxRate: 18,
      projectId: project.id,
      siteId: siteNorth.id,
    });

    const dnRes = await accountantApi.post(
      `/api/c/${company.id}/bills/${materialBill.id}/debit-notes`,
      {
        data: {
          noteDate: `${ym1}-12`,
          reason: 'Short-weight TMT bundle return',
          returnLedgerId: materialLedger.id,
          amountPaise: rupees(10_000),
          taxRate: 18,
          taxLedgerId: inputGstLedger.id,
        },
      },
    );
    expect(dnRes.status(), await dnRes.text()).toBe(201);

    // 2. Labour contractor bill tagged ONLY by site PIER-N (projectId: null -> infers BRG-01): ₹65,000 Labour.
    await postBillViaApi({
      partyId: labourContractor.id,
      supplierInvoiceNumber: 'SLC/2026/201',
      invoiceDate: `${ym1}-15`,
      description: 'Pier cap shuttering and bar-bending gang',
      ledgerId: labourLedger.id,
      amountRupees: 65_000,
      taxRate: 0,
      projectId: null,
      siteId: siteNorth.id,
    });

    // 3. Subcontractor bill on BRG-01 / PIER-S: ₹1,80,000 Subcontractor.
    await postBillViaApi({
      partyId: subcontractor.id,
      supplierInvoiceNumber: 'GDF/2026/301',
      invoiceDate: `${ym1}-18`,
      description: '1200mm bored cast-in-situ piling',
      ledgerId: subcontractLedger.id,
      amountRupees: 180_000,
      taxRate: 0,
      projectId: project.id,
      siteId: siteSouth.id,
    });

    // 4. Equipment bill entered & posted via UI with explicit line Cost category = Equipment on PIER-S: ₹40,000 Equipment.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();

    await chooseFrom(appPage, appPage, 'Supplier', plantVendor.name);
    await appPage.getByLabel('Supplier invoice number').fill('AIS/2026/401');
    await fillDate(appPage, appPage, /^Invoice date/, `${ym1}-20`);
    await appPage.getByLabel('Description for line 1').fill('Tower crane monthly service package');
    await chooseFrom(appPage, appPage, 'Ledger for line 1', generalPlantLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('40000');
    await selectOption(
      appPage,
      appPage,
      'Project for line 1',
      /BRG-01 · Riverfront Cable Bridge/,
    );
    await selectOption(appPage, appPage, 'Site for line 1', /PIER-S · South Pier/);
    await selectOption(appPage, appPage, 'Cost category for line 1', 'Equipment');
    await appPage.getByRole('button', { name: 'Save bill' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bill AIS/2026/401' }),
    ).toBeVisible();
    const equipmentBillId = appPage.url().split('/').at(-1)!;

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');

    const submittedEquipBill = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${equipmentBillId}`)
    ).json()) as Bill;
    const equipAppRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedEquipBill.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Equipment bill approved' } },
    );
    expect(equipAppRes.ok(), await equipAppRes.text()).toBe(true);

    await appPage.reload();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post bill' }).click();
    const postDialog = appPage.getByRole('dialog', { name: 'Post bill AIS/2026/401' });
    await expect(postDialog).toBeVisible();
    await chooseFrom(postDialog, appPage, 'Supplier payable ledger', payableLedger.name);
    await chooseFrom(postDialog, appPage, 'Input GST ledger', inputGstLedger.name);
    await postDialog.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Posted');

    // 5. Posted TA/DA claim on BRG-01 / PIER-N in Period 2: ₹6,800 Travel.
    const claimRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: employee.id,
        method: 'actual',
        fromDate: `${ym2}-05`,
        toDate: `${ym2}-06`,
        purpose: 'Proof-check consultant bridge bearing inspection',
        origin: 'Nashik',
        destination: 'Pune',
        projectId: project.id,
        siteId: siteNorth.id,
        lines: [
          {
            expenseDate: `${ym2}-05`,
            lineType: 'taxi',
            description: 'Intercity highway cab fare',
            amountPaise: rupees(2_800),
            ledgerId: travelLedger.id,
          },
          {
            expenseDate: `${ym2}-06`,
            lineType: 'accommodation',
            description: 'Inspection stay near consultant office',
            amountPaise: rupees(4_000),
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
      { data: { decision: 'approve', comment: 'TA/DA claim approved' } },
    );
    expect(claimAppRes.ok(), await claimAppRes.text()).toBe(true);
    const claimPostRes = await accountantApi.post(
      `/api/c/${company.id}/claims/${claimDraft.id}/post`,
      { data: { paidFromLedgerId: claimsPayableLedger.id } },
    );
    expect(claimPostRes.ok(), await claimPostRes.text()).toBe(true);
    postedClaim = (await claimPostRes.json()) as ExpenseClaim;

    // 6. Petty cash voucher recorded via UI on Bridge Petty Cash (defaults to BRG-01 / PIER-S) in Period 2: ₹3,500 Other.
    await openSection(appPage, company, 'Petty cash');
    await appPage.getByRole('row', { name: /Bridge Petty Cash/ }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bridge Petty Cash' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
    const pcvDialog = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
    await expect(pcvDialog).toBeVisible();

    await fillDate(pcvDialog, appPage, /^Voucher date/, `${ym2}-12`);
    await pcvDialog.getByLabel('Amount (₹)').fill('3500');
    await chooseFrom(pcvDialog, appPage, 'Expense category', stationeryCat.name);
    await chooseFrom(pcvDialog, appPage, 'Expense ledger', pettyExpenseLedger.name);
    await pcvDialog.getByLabel('Description').fill('Site gate register and safety visitor passes');
    await pcvDialog.getByLabel('Payee').fill('Konkan Print House');
    await selectOption(pcvDialog, appPage, 'Cost category', 'Other');
    await pcvDialog.getByRole('button', { name: 'Post petty cash voucher' }).click();
    await expect(pcvDialog).toBeHidden();

    // Verify all 6 categories, per-site totals, and posted cost entries on the Project page!
    await openProjectDetail(appPage, company, 'BRG-01', 'Riverfront Cable Bridge');

    const costSection = appPage.getByRole('region', { name: 'Project cost tracking' });
    // Total = 65,000 (Labour) + 180,000 (Subcontractor) + 110,000 (Material net) + 40,000 (Equipment) + 6,800 (Travel) + 3,500 (Other) = ₹4,05,300.00
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(405_300));
    await expect(costSection.getByText('7 posted entries')).toBeVisible();

    const categoryTable = costSection.getByRole('table', { name: 'Costs by category' });
    const expectCategoryRow = async (
      label: string,
      budgetRupees: number,
      actualRupees: number,
    ) => {
      const row = categoryTable.getByRole('row', { name: new RegExp(`^${label}\\b`) });
      await expect(row).toContainText(money(budgetRupees));
      await expect(row).toContainText(money(actualRupees));
    };

    await expectCategoryRow('Labour', 500_000, 65_000);
    await expectCategoryRow('Subcontractor', 800_000, 180_000);
    await expectCategoryRow('Material', 1_000_000, 110_000);
    await expectCategoryRow('Equipment', 300_000, 40_000);
    await expectCategoryRow('Travel', 100_000, 6_800);
    await expectCategoryRow('Other', 50_000, 3_500);
    await expectCategoryRow('Total', 2_750_000, 405_300);

    const siteTable = costSection.getByRole('table', { name: 'Costs by site' });
    const northRow = siteTable.getByRole('row', { name: /PIER-N · North Pier/ });
    await expect(northRow).toContainText(money(181_800));
    const southRow = siteTable.getByRole('row', { name: /PIER-S · South Pier/ });
    await expect(southRow).toContainText(money(223_500));

    const entriesGrid = costSection.getByRole('grid', { name: 'Project cost entries' });

    const matRow = entriesGrid.getByRole('row', { name: /UB\/2026\/101.*Supplier bill/ });
    await expect(matRow).toContainText('Material');
    await expect(matRow).toContainText('PIER-N · North Pier');
    await expect(matRow).toContainText(money(120_000));

    const dnRow = entriesGrid.getByRole('row', { name: /Debit note/ });
    await expect(dnRow).toContainText('Material');
    await expect(dnRow).toContainText(money(-10_000));

    const labRow = entriesGrid.getByRole('row', { name: /SLC\/2026\/201/ });
    await expect(labRow).toContainText('Labour');
    await expect(labRow).toContainText('PIER-N · North Pier');
    await expect(labRow).toContainText(money(65_000));

    const subRow = entriesGrid.getByRole('row', { name: /GDF\/2026\/301/ });
    await expect(subRow).toContainText('Subcontractor');
    await expect(subRow).toContainText('PIER-S · South Pier');
    await expect(subRow).toContainText(money(180_000));

    const equipRow = entriesGrid.getByRole('row', { name: /AIS\/2026\/401/ });
    await expect(equipRow).toContainText('Equipment');
    await expect(equipRow).toContainText('PIER-S · South Pier');
    await expect(equipRow).toContainText(money(40_000));

    const claimRow = entriesGrid.getByRole('row', {
      name: new RegExp(postedClaim.claimNumber),
    });
    await expect(claimRow).toContainText('TA/DA claim');
    await expect(claimRow).toContainText('Travel');
    await expect(claimRow).toContainText('PIER-N · North Pier');
    await expect(claimRow).toContainText(money(6_800));

    const pettyRow = entriesGrid.getByRole('row', { name: /Petty cash/ });
    await expect(pettyRow).toContainText('Other');
    await expect(pettyRow).toContainText('PIER-S · South Pier');
    await expect(pettyRow).toContainText('Konkan Print House');
    await expect(pettyRow).toContainText(money(3_500));

    // Draft bill and other project's bill remain excluded.
    await expect(entriesGrid.getByRole('row', { name: /UB\/DRF\/001/ })).toHaveCount(0);
    await expect(entriesGrid.getByRole('row', { name: /UB\/OTH\/999/ })).toHaveCount(0);
  });

  test('filters project costs by site, category, and date range and drills down into source documents', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openProjectDetail(appPage, company, 'BRG-01', 'Riverfront Cable Bridge');

    const costSection = appPage.getByRole('region', { name: 'Project cost tracking' });
    const entriesGrid = costSection.getByRole('grid', { name: 'Project cost entries' });

    // 1. Filter by North Pier site (PIER-N): ₹1,10,000 Material + ₹65,000 Labour + ₹6,800 Travel = ₹1,81,800 (4 entries).
    await selectOption(costSection, appPage, 'Site', 'PIER-N · North Pier');
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(181_800));
    await expect(costSection.getByText('4 posted entries')).toBeVisible();
    await expect(entriesGrid.getByRole('row', { name: /GDF\/2026\/301/ })).toHaveCount(0);
    await expect(entriesGrid.getByRole('row', { name: /AIS\/2026\/401/ })).toHaveCount(0);

    // 2. Combine with Cost category = Travel -> only the TA/DA claim (₹6,800, 1 posted entry).
    await selectOption(costSection, appPage, 'Cost category', 'Travel');
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(6_800));
    await expect(costSection.getByText('1 posted entry')).toBeVisible();
    await expect(
      entriesGrid.getByRole('row', { name: new RegExp(postedClaim.claimNumber) }),
    ).toBeVisible();
    await expect(entriesGrid.getByRole('row', { name: /SLC\/2026\/201/ })).toHaveCount(0);

    // 3. Clear filters -> back to full ₹4,05,300 (7 posted entries).
    await costSection.getByRole('button', { name: 'Clear filters' }).click();
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(405_300));
    await expect(costSection.getByText('7 posted entries')).toBeVisible();

    // 4. Filter by From date = Period 2 start (only TA/DA claim ₹6,800 + Petty cash ₹3,500 = ₹10,300, 2 posted entries).
    await fillDate(costSection, appPage, /^From date/, `${ym2}-01`);
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(10_300));
    await expect(costSection.getByText('2 posted entries')).toBeVisible();

    await costSection.getByRole('button', { name: 'Clear filters' }).click();
    await expect(costSection.getByLabel('Total actual cost')).toHaveText(money(405_300));

    // 5. Click the TA/DA claim row in the cost register to drill down to its source document.
    await entriesGrid
      .getByRole('row', { name: new RegExp(postedClaim.claimNumber) })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `TA/DA claim ${postedClaim.claimNumber}` }),
    ).toBeVisible();
  });
});
