import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  currentPeriod,
  EMPTY_PARTY,
  todayInIndia,
  type Bill,
  type Company,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type ManagedUser,
  type Party,
  type ProjectDetail,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { launchDesktop, newProfileDir } from '../support/desktop';
import { openHome, waitForSignedIn } from '../support/ui';

const UNREACHABLE_LAN = 'https://127.0.0.1:9';
const rupees = (amount: number) => amount * 100;

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  const emailInput = page.getByLabel('Email');
  const passwordInput = page.getByLabel('Password');
  await emailInput.fill(user.email);
  await passwordInput.fill(user.password);
  if ((await emailInput.inputValue()) !== user.email) {
    await emailInput.fill(user.email);
  }
  await page.getByRole('button', { name: 'Sign in' }).click();
  await waitForSignedIn(page);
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
  await openHome(page);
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

async function openGlobalSearch(page: Page) {
  await page.getByRole('button', { name: 'Global search' }).click();
  const dialog = page.getByRole('dialog', { name: 'Global search' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('F7.09 Global search', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  const today = todayInIndia();

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;

  let accountant: TestUser;
  let projectManager: TestUser;

  let companyA: Company;
  let companyB: Company;

  let invoiceA1: Invoice;
  let invoiceA2Unassigned: Invoice;
  let billA: Bill;
  let customerA: Party;
  let supplierA: Party;
  let employeeA: Party;
  let voucherA: Voucher;
  let projectA1: ProjectDetail;
  let projectA2: ProjectDetail;

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('search-owner', { owner: true });
    accountant = createUser('search-acct');
    projectManager = createUser('search-pm');

    ownerApi = await loginApi(playwright, owner);
    companyA = await createCompanyViaApi(ownerApi, 'Search Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Search Beta');

    // User U is Accountant in Company A ONLY (NO access to Company B)
    grantCompany(accountant.email, companyA.code, 'accountant');
    // Project Manager in Company A ONLY, assigned to Project 1 ONLY
    grantCompany(projectManager.email, companyA.code, 'project_manager');

    accountantApi = await loginApi(playwright, accountant);

    const yearsRes = await ownerApi.get(`/api/c/${companyA.id}/financial-years`);
    expect(yearsRes.ok()).toBe(true);
    const years = (await yearsRes.json()) as FinancialYear[];
    const fy = currentPeriod(years, today)?.year ?? years[0]!;
    const docDate = fy.periods[0]?.startDate ?? today;

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const arLedgerA = await createLedger(companyA.id, 'Trade Receivables', 'asset');
    const apLedgerA = await createLedger(companyA.id, 'Trade Payables', 'liability');
    const incLedgerA = await createLedger(companyA.id, 'Contract Billing', 'income');
    const expLedgerA = await createLedger(companyA.id, 'Cement and Steel', 'expense');

    // Parties in Company A (Customer, Supplier, Employee)
    const custResA = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'CUS-APEX',
        name: 'Apex Builders',
        type: 'customer',
        contactName: 'Vikram Deshmukh',
        phone: '9820011122',
      },
    });
    expect(custResA.status(), await custResA.text()).toBe(201);
    customerA = (await custResA.json()) as Party;

    const supResA = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-SAH',
        name: 'Sahyadri Material Depot',
        type: 'supplier',
        contactName: 'Mahesh Joshi',
      },
    });
    expect(supResA.status(), await supResA.text()).toBe(201);
    supplierA = (await supResA.json()) as Party;

    const empResA = await accountantApi.post(`/api/c/${companyA.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-RK',
        name: 'Ramesh Kulkarni',
        type: 'employee',
        contactName: 'Sahyadri Site Lead',
        email: 'ramesh.kulkarni@alpha.example',
        phone: '9811122233',
      },
    });
    expect(empResA.status(), await empResA.text()).toBe(201);
    employeeA = (await empResA.json()) as Party;

    // Projects & Sites in Company A
    const usersList = (await (await ownerApi.get('/api/users')).json()) as ManagedUser[];
    const pmUser = usersList.find((u) => u.email === projectManager.email)!;
    expect(pmUser).toBeTruthy();

    const prj1Res = await ownerApi.post(`/api/c/${companyA.id}/projects`, {
      data: {
        code: 'PRJ-1',
        name: 'Skybridge Tower Sahyadri',
        clientId: customerA.id,
        managerUserId: pmUser.id,
        location: 'Bandra West',
        status: 'active',
        sites: [
          {
            code: 'SITE-NW',
            name: 'North Pier Sahyadri',
            location: 'Pier 12 Bandra',
            status: 'active',
          },
        ],
      },
    });
    expect(prj1Res.status(), await prj1Res.text()).toBe(201);
    projectA1 = (await prj1Res.json()) as ProjectDetail;

    const prj2Res = await ownerApi.post(`/api/c/${companyA.id}/projects`, {
      data: {
        code: 'PRJ-2',
        name: 'Secret Metro Wing',
        clientId: customerA.id,
        location: 'Thane Yard',
        status: 'active',
        sites: [
          {
            code: 'SITE-UN',
            name: 'Unassigned South Pier',
            location: 'Gate 9 Thane',
            status: 'active',
          },
        ],
      },
    });
    expect(prj2Res.status(), await prj2Res.text()).toBe(201);
    projectA2 = (await prj2Res.json()) as ProjectDetail;

    // Invoice 1 on Project 1 (INV-00001)
    const inv1DraftRes = await accountantApi.post(`/api/c/${companyA.id}/invoices`, {
      data: {
        partyId: customerA.id,
        invoiceDate: docDate,
        dueDate: docDate,
        projectId: projectA1.id,
        siteId: null,
        placeOfSupply: '27',
        narration: 'Sahyadri milestone invoice',
        lines: [
          {
            description: 'Pier concrete',
            ledgerId: incLedgerA.id,
            quantityMilli: 1000,
            ratePaise: rupees(50_000),
            taxRate: 0,
          },
        ],
      },
    });
    expect(inv1DraftRes.status(), await inv1DraftRes.text()).toBe(201);
    const inv1Draft = (await inv1DraftRes.json()) as Invoice;
    const inv1SubRes = await accountantApi.post(`/api/c/${companyA.id}/invoices/${inv1Draft.id}/submit`);
    expect(inv1SubRes.status(), await inv1SubRes.text()).toBe(200);
    const inv1Sub = (await inv1SubRes.json()) as Invoice;
    expect(
      (
        await ownerApi.post(`/api/c/${companyA.id}/approvals/${inv1Sub.approval!.id}/decisions`, {
          data: { decision: 'approve', comment: 'Approved' },
        })
      ).status(),
    ).toBe(200);
    const inv1PostRes = await accountantApi.post(`/api/c/${companyA.id}/invoices/${inv1Draft.id}/post`, {
      data: { receivableLedgerId: arLedgerA.id, taxLedgerId: null },
    });
    expect(inv1PostRes.status(), await inv1PostRes.text()).toBe(200);
    invoiceA1 = (await inv1PostRes.json()) as Invoice;

    // Invoice 2 on Project 2 (unpermitted for Project Manager)
    const inv2DraftRes = await accountantApi.post(`/api/c/${companyA.id}/invoices`, {
      data: {
        partyId: customerA.id,
        invoiceDate: docDate,
        dueDate: docDate,
        projectId: projectA2.id,
        siteId: null,
        placeOfSupply: '27',
        narration: 'Restricted Metro billing',
        lines: [
          {
            description: 'Metro wing beam',
            ledgerId: incLedgerA.id,
            quantityMilli: 1000,
            ratePaise: rupees(25_000),
            taxRate: 0,
          },
        ],
      },
    });
    expect(inv2DraftRes.status(), await inv2DraftRes.text()).toBe(201);
    invoiceA2Unassigned = (await inv2DraftRes.json()) as Invoice;

    // Bill in Company A on Project 1
    const billDraftRes = await accountantApi.post(`/api/c/${companyA.id}/bills`, {
      data: {
        partyId: supplierA.id,
        supplierInvoiceNumber: 'BILL-SAHYADRI-9',
        invoiceDate: docDate,
        dueDate: docDate,
        narration: 'Sahyadri crushed aggregate supply',
        lines: [
          {
            description: 'Aggregate 20mm',
            ledgerId: expLedgerA.id,
            quantityMilli: 1000,
            ratePaise: rupees(18_000),
            taxRate: 0,
            projectId: projectA1.id,
            siteId: null,
            costCategory: 'material',
          },
        ],
      },
    });
    expect(billDraftRes.status(), await billDraftRes.text()).toBe(201);
    const billDraft = (await billDraftRes.json()) as Bill;
    const billSubRes = await accountantApi.post(`/api/c/${companyA.id}/bills/${billDraft.id}/submit`);
    expect(billSubRes.status(), await billSubRes.text()).toBe(200);
    const billSub = (await billSubRes.json()) as Bill;
    expect(
      (
        await ownerApi.post(`/api/c/${companyA.id}/approvals/${billSub.approval!.id}/decisions`, {
          data: { decision: 'approve', comment: 'Approved' },
        })
      ).status(),
    ).toBe(200);
    const billPostRes = await accountantApi.post(`/api/c/${companyA.id}/bills/${billDraft.id}/post`, {
      data: { payableLedgerId: apLedgerA.id, taxLedgerId: null, tdsLedgerId: null },
    });
    expect(billPostRes.status(), await billPostRes.text()).toBe(200);
    billA = (await billPostRes.json()) as Bill;

    // Voucher in Company A on Project 1
    const vchDraftRes = await accountantApi.post(`/api/c/${companyA.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: docDate,
        narration: 'Sahyadri site mobilisation journal',
        lines: [
          {
            ledgerId: expLedgerA.id,
            debitPaise: rupees(7_500),
            creditPaise: 0,
            dimensions: { project: projectA1.id },
          },
          {
            ledgerId: apLedgerA.id,
            debitPaise: 0,
            creditPaise: rupees(7_500),
            partyId: supplierA.id,
            dimensions: {},
          },
        ],
      },
    });
    expect(vchDraftRes.status(), await vchDraftRes.text()).toBe(201);
    const vchDraft = (await vchDraftRes.json()) as Voucher;
    const vchPostRes = await accountantApi.post(
      `/api/c/${companyA.id}/vouchers/${vchDraft.id}/post`,
    );
    expect(vchPostRes.status(), await vchPostRes.text()).toBe(200);
    voucherA = (await vchPostRes.json()) as Voucher;

    // Seed matching + secret records in non-permitted Company B (Owner creates them)
    const yearsB = (await (await ownerApi.get(`/api/c/${companyB.id}/financial-years`)).json()) as FinancialYear[];
    const fyB = currentPeriod(yearsB, today)?.year ?? yearsB[0]!;
    const docDateB = fyB.periods[0]?.startDate ?? today;

    const arLedgerB = await createLedger(companyB.id, 'Beta Receivables', 'asset');
    const apLedgerB = await createLedger(companyB.id, 'Beta Payables', 'liability');
    const incLedgerB = await createLedger(companyB.id, 'Beta Income', 'income');
    const expLedgerB = await createLedger(companyB.id, 'Beta Expense', 'expense');

    const custB = (await (
      await ownerApi.post(`/api/c/${companyB.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'CUS-SECB',
          name: 'Sahyadri Secret Vendor',
          type: 'customer',
        },
      })
    ).json()) as Party;

    const supBRes = await ownerApi.post(`/api/c/${companyB.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-SECB',
        name: 'Sahyadri Secret Supplier',
        type: 'supplier',
      },
    });
    expect(supBRes.status(), await supBRes.text()).toBe(201);
    const supB = (await supBRes.json()) as Party;

    const empB = (await (
      await ownerApi.post(`/api/c/${companyB.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code: 'EMP-SECB',
          name: 'Sahyadri Secret Employee',
          type: 'employee',
        },
      })
    ).json()) as Party;
    expect(empB.id).toBeTruthy();

    const prjB = (await (
      await ownerApi.post(`/api/c/${companyB.id}/projects`, {
        data: {
          code: 'PRJ-SECRET-B',
          name: 'Sahyadri Secret Tower',
          clientId: custB.id,
          status: 'active',
          sites: [{ code: 'SITE-SECRET-B', name: 'Sahyadri Secret Pier', status: 'active' }],
        },
      })
    ).json()) as ProjectDetail;
    expect(prjB.id).toBeTruthy();

    const betaAcct = createUser('search-beta-acct');
    grantCompany(betaAcct.email, companyB.code, 'accountant');
    const betaApi = await loginApi(playwright, betaAcct);

    const invBDraft = (await (
      await betaApi.post(`/api/c/${companyB.id}/invoices`, {
        data: {
          partyId: custB.id,
          invoiceDate: docDateB,
          dueDate: docDateB,
          projectId: prjB.id,
          siteId: null,
          placeOfSupply: '27',
          narration: 'INV-SECRET-B Sahyadri confidential invoice',
          lines: [
            {
              description: 'Secret B billing',
              ledgerId: incLedgerB.id,
              quantityMilli: 1000,
              ratePaise: rupees(99_000),
              taxRate: 0,
            },
          ],
        },
      })
    ).json()) as Invoice;
    const invBSubRes = await betaApi.post(`/api/c/${companyB.id}/invoices/${invBDraft.id}/submit`);
    expect(invBSubRes.status(), await invBSubRes.text()).toBe(200);
    const invBSub = (await invBSubRes.json()) as Invoice;
    expect(
      (
        await ownerApi.post(`/api/c/${companyB.id}/approvals/${invBSub.approval!.id}/decisions`, {
          data: { decision: 'approve', comment: 'Approved' },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await betaApi.post(`/api/c/${companyB.id}/invoices/${invBDraft.id}/post`, {
          data: { receivableLedgerId: arLedgerB.id, taxLedgerId: null },
        })
      ).status(),
    ).toBe(200);
    await betaApi.dispose();

    const billBRes = await ownerApi.post(`/api/c/${companyB.id}/bills`, {
      data: {
        partyId: supB.id,
        supplierInvoiceNumber: 'BILL-SECRET-B',
        invoiceDate: docDateB,
        dueDate: docDateB,
        narration: 'Sahyadri Secret B Bill',
        lines: [
          {
            description: 'Secret B material',
            ledgerId: expLedgerB.id,
            quantityMilli: 1000,
            ratePaise: rupees(12_000),
            taxRate: 0,
          },
        ],
      },
    });
    expect(billBRes.status(), await billBRes.text()).toBe(201);
    const billBDraft = (await billBRes.json()) as Bill;
    expect(billBDraft.id).toBeTruthy();

    const vchBDraft = (await (
      await ownerApi.post(`/api/c/${companyB.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate: docDateB,
          narration: 'Sahyadri Secret B Voucher',
          lines: [
            { ledgerId: expLedgerB.id, debitPaise: rupees(5_000), creditPaise: 0, dimensions: {} },
            { ledgerId: apLedgerB.id, debitPaise: 0, creditPaise: rupees(5_000), dimensions: {} },
          ],
        },
      })
    ).json()) as Voucher;
    expect(vchBDraft.id).toBeTruthy();
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('web: searches by invoice number and party name across permitted records, enforces company and project isolation, and blocks unpermitted companyId with 403', async ({
    appPage,
    headless,
    playwright,
    target,
  }) => {
    test.skip(target !== 'web', 'Web global search test runs in the web project.');

    // 1. Explicit companyId for non-permitted Company B returns 403 FORBIDDEN
    const forbiddenRes = await accountantApi.get(
      `/api/search?q=Sahyadri&companyId=${companyB.id}`,
    );
    expect(forbiddenRes.status()).toBe(403);

    // 2. Sign in as User U (Company A accountant ONLY)
    await signIn(appPage, accountant);

    // Search by invoice number via AppBar button and click result to open invoice
    const dialog = await openGlobalSearch(appPage);
    const searchInput = dialog.getByLabel('Search records');
    await searchInput.fill(invoiceA1.invoiceNumber);
    const resultsList = dialog.getByRole('list', { name: 'Search results' });
    await expect(resultsList).toContainText(invoiceA1.invoiceNumber);
    await expect(resultsList).toContainText('Apex Builders');
    await expect(resultsList).toContainText(companyA.code);
    await expect(resultsList).not.toContainText(companyB.code);
    await expect(resultsList).not.toContainText('Sahyadri Secret Vendor');

    await resultsList.getByRole('button').first().click();
    await expect(dialog).toBeHidden();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyA.id}/invoices/${invoiceA1.id}`));
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoiceA1.invoiceNumber}` }),
    ).toBeVisible();

    // Open Global Search via keyboard shortcut Ctrl+K and search by party name ("Apex Builders")
    await appPage.keyboard.press('Control+k');
    await expect(dialog).toBeVisible();
    await searchInput.fill('Apex Builders');
    await expect(resultsList).toContainText('CUS-APEX · Apex Builders');
    await expect(resultsList).toContainText(invoiceA1.invoiceNumber);
    await expect(resultsList).not.toContainText('Sahyadri Secret Vendor');
    await expect(resultsList).not.toContainText(companyB.code);

    // Search by keyword matching BOTH Company A and Company B ("Sahyadri")
    await searchInput.fill('Sahyadri');
    await expect(resultsList).toContainText(invoiceA1.invoiceNumber);
    await expect(resultsList).toContainText(billA.supplierInvoiceNumber);
    await expect(resultsList).toContainText('SUP-SAH · Sahyadri Material Depot');
    await expect(resultsList).toContainText('EMP-RK · Ramesh Kulkarni');
    await expect(resultsList).toContainText(voucherA.number!);
    await expect(resultsList).toContainText('PRJ-1 · Skybridge Tower Sahyadri');
    await expect(resultsList).toContainText('SITE-NW · North Pier Sahyadri');

    // ZERO Company B records ever appear
    await expect(resultsList).not.toContainText('Sahyadri Secret Vendor');
    await expect(resultsList).not.toContainText('Sahyadri Secret Employee');
    await expect(resultsList).not.toContainText('PRJ-SECRET-B');
    await expect(resultsList).not.toContainText('SITE-SECRET-B');
    await expect(resultsList).not.toContainText('BILL-SECRET-B');
    await expect(resultsList).not.toContainText('Sahyadri Secret B');

    // Category filter chip narrows to Bills only
    await dialog.getByRole('group', { name: 'Filter by entity type' }).getByRole('button', { name: 'Bills' }).click();
    await expect(resultsList).toContainText(billA.supplierInvoiceNumber);
    await expect(resultsList).not.toContainText('PRJ-1 · Skybridge Tower Sahyadri');
    await dialog.getByRole('group', { name: 'Filter by entity type' }).getByRole('button', { name: 'All' }).click();

    // Searching exclusively for Company B strings finds nothing
    await searchInput.fill('Sahyadri Secret Vendor');
    await expect(dialog.getByText(/No matching records found/)).toBeVisible();

    await searchInput.fill('INV-SECRET-B');
    await expect(dialog.getByText(/No matching records found/)).toBeVisible();

    // Search employee by name and navigate to employee party page
    await searchInput.fill('Ramesh Kulkarni');
    await expect(resultsList).toContainText('EMP-RK · Ramesh Kulkarni');
    await resultsList.getByRole('button').first().click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${companyA.id}/parties/${employeeA.id}`));
    await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();

    // 3. Project Manager (scoped to Project 1 only) sees Project 1 and NEVER unassigned Project 2 or Project 2 invoice
    const pmContext = await playwright.chromium.launch({ headless });
    try {
      const pmPage = await pmContext.newPage({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
      await pmPage.goto('/');
      await signIn(pmPage, projectManager);

      const pmDialog = await openGlobalSearch(pmPage);
      const pmInput = pmDialog.getByLabel('Search records');
      const pmResults = pmDialog.getByRole('list', { name: 'Search results' });

      await pmInput.fill('PRJ-');
      await expect(pmResults).toContainText('PRJ-1 · Skybridge Tower Sahyadri');
      await expect(pmResults).not.toContainText('PRJ-2');
      await expect(pmResults).not.toContainText('Secret Metro Wing');
      await expect(pmResults).not.toContainText('PRJ-SECRET-B');

      await pmInput.fill('PRJ-2');
      await expect(pmDialog.getByText(/No matching records found/)).toBeVisible();

      await pmInput.fill(invoiceA2Unassigned.invoiceNumber);
      await expect(pmDialog.getByText(/No matching records found/)).toBeVisible();

      await pmInput.fill(invoiceA1.invoiceNumber);
      await expect(pmResults).toContainText(invoiceA1.invoiceNumber);

      await pmInput.fill('North Pier');
      await expect(pmResults).toContainText('SITE-NW · North Pier Sahyadri');

      await pmInput.fill('Unassigned South Pier');
      await expect(pmDialog.getByText(/No matching records found/)).toBeVisible();
    } finally {
      await pmContext.close();
    }
  });

  test('desktop: searches across all 7 entity types online and offline with strict company isolation', async ({
    playwright,
    target,
  }) => {
    test.skip(target !== 'desktop', 'Desktop global search test runs in the desktop project.');

    const profileDir = newProfileDir();
    let desktop = await launchDesktop(playwright, { profileDir });
    try {
      const { page } = desktop;
      await signIn(page, accountant);
      await approveDesktopDevice(page, ownerApi, `SRC${randomDigits(3)}`);
      await expect(page.getByRole('region', { name: 'This device' })).toContainText(
        'Offline database synced',
      );

      // 1. Online inside Electron Desktop
      const dialog = await openGlobalSearch(page);
      const searchInput = dialog.getByLabel('Search records');
      const resultsList = dialog.getByRole('list', { name: 'Search results' });

      await searchInput.fill(invoiceA1.invoiceNumber);
      await expect(resultsList).toContainText(invoiceA1.invoiceNumber);
      await expect(resultsList).toContainText('Apex Builders');
      await expect(resultsList).not.toContainText('Sahyadri Secret Vendor');

      await resultsList.getByRole('button').first().click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole('heading', { level: 1, name: `Invoice ${invoiceA1.invoiceNumber}` }),
      ).toBeVisible();

      await openGlobalSearch(page);
      await searchInput.fill('Sahyadri');
      await expect(resultsList).toContainText(billA.supplierInvoiceNumber);
      await expect(resultsList).toContainText('PRJ-1 · Skybridge Tower Sahyadri');
      await expect(resultsList).not.toContainText('Sahyadri Secret Vendor');
      await expect(resultsList).not.toContainText('PRJ-SECRET-B');
    } finally {
      await desktop.close();
    }

    // 2. Relaunch Offline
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

      const dialog = await openGlobalSearch(page);
      const searchInput = dialog.getByLabel('Search records');
      const resultsList = dialog.getByRole('list', { name: 'Search results' });

      // Search offline for keyword matching all 7 types in Company A
      await searchInput.fill('Sahyadri');
      await expect(resultsList).toContainText(invoiceA1.invoiceNumber);
      await expect(resultsList).toContainText(billA.supplierInvoiceNumber);
      await expect(resultsList).toContainText('SUP-SAH · Sahyadri Material Depot');
      await expect(resultsList).toContainText('EMP-RK · Ramesh Kulkarni');
      await expect(resultsList).toContainText(voucherA.number!);
      await expect(resultsList).toContainText('PRJ-1 · Skybridge Tower Sahyadri');
      await expect(resultsList).toContainText('SITE-NW · North Pier Sahyadri');

      // Non-permitted Company B records NEVER appear offline
      await expect(resultsList).not.toContainText('Sahyadri Secret Vendor');
      await expect(resultsList).not.toContainText('BILL-SECRET-B');
      await expect(resultsList).not.toContainText('PRJ-SECRET-B');
      await expect(resultsList).not.toContainText('SITE-SECRET-B');

      // Search by party name offline
      await searchInput.fill('Apex Builders');
      await expect(resultsList).toContainText('CUS-APEX · Apex Builders');
      await expect(resultsList).toContainText(invoiceA1.invoiceNumber);

      // Search by invoice number offline and click through to cached invoice page
      await searchInput.fill(invoiceA1.invoiceNumber);
      await expect(resultsList).toContainText(invoiceA1.invoiceNumber);
      await resultsList.getByRole('button').first().click();
      await expect(dialog).toBeHidden();
      await expect(
        page.getByRole('heading', { level: 1, name: `Invoice ${invoiceA1.invoiceNumber}` }),
      ).toBeVisible();
    } finally {
      await desktop.close();
    }
  });
});
