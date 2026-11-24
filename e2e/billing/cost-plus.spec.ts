import { type APIRequestContext, type Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Bill,
  type Company,
  type CompanyRole,
  type ExpenseCategory,
  type ExpenseClaim,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type OfficeExpense,
  type Party,
  type PettyCashEntry,
  type PettyCashFund,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { DEPLOY_URL, createUser, type TestUser } from '../support/deployment';

const rupees = (amount: number) => Math.round(amount * 100);

async function signIn(page: Page, user: TestUser) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signOut(page: Page) {
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Home' })
    .click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
}

test.describe('F5.11 — Cost-plus-markup billing (Ex 7)', () => {
  test.skip(({ target }) => target !== 'web', 'Cost-plus billing is verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let company: Company;

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

  let txDate: string;
  let costPlusIncome: Ledger;
  let receivableLedger: Ledger;
  let bankLedger: Ledger;
  let pettyCashLedger: Ledger;
  let outputGstLedger: Ledger;
  let siteExpenseLedger: Ledger;
  let travelExpenseLedger: Ledger;
  let consumablesExpenseLedger: Ledger;
  let category: ExpenseCategory;

  let localClient: Party;
  let interStateClient: Party;
  let employee: Party;
  let supplier: Party;

  async function approveDoc(approvalId: string) {
    const res = await approverApi.post(`/api/c/${company.id}/approvals/${approvalId}/decisions`, {
      data: { decision: 'approve', comment: 'Approved for cost-plus billing' },
    });
    expect(res.status(), await res.text()).toBe(200);
  }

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

    owner = createUser('f511-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Cost Plus Billing');

    accountant = createUser('f511-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('f511-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const today = todayInIndia();
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const openPeriod = years[0]!.periods.find((p) => p.startDate <= today && today <= p.endDate);
    txDate = openPeriod ? today : years[0]!.periods[0]!.startDate;

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    costPlusIncome = await createLedger('Reimbursable & Cost-Plus Income', 'income');
    receivableLedger = await createLedger('Trade Receivables', 'asset');
    bankLedger = await createLedger('ICICI Project Bank', 'asset');
    pettyCashLedger = await createLedger('Site Imprest Cash', 'asset');
    outputGstLedger = await createLedger('Output GST Payable', 'liability');
    siteExpenseLedger = await createLedger('Site Engineering & Dewatering', 'expense');
    travelExpenseLedger = await createLedger('Site Travel & Supervision', 'expense');
    consumablesExpenseLedger = await createLedger('Site Consumables & Barricading', 'expense');

    const createParty = async (
      code: string,
      name: string,
      type: string,
      stateCode = '27',
      paymentTermsDays: number | null = 15,
    ) => {
      const res = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          stateCode,
          paymentTermsDays,
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    localClient = await createParty('CUS-EX7', 'MMRCL Coastal Works', 'customer', '27', 15);
    interStateClient = await createParty('CUS-KA7', 'BMRCL Phase 4 Corp', 'customer', '29', 30);
    employee = await createParty('EMP-EX7', 'Ananya Kulkarni', 'employee', '27', null);
    supplier = await createParty('SUP-EX7', 'Deccan Concrete & RMC', 'supplier', '27', 30);

    const categoryRes = await accountantApi.post(`/api/c/${company.id}/expense-categories`, {
      data: {
        name: 'Site Dewatering & Civil Works',
        defaultLedgerId: siteExpenseLedger.id,
      },
    });
    expect(categoryRes.status(), await categoryRes.text()).toBe(201);
    category = (await categoryRes.json()) as ExpenseCategory;

    for (const docType of ['expense', 'claim', 'bill', 'invoice'] as const) {
      const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/${docType}`, {
        data: {
          steps: [
            {
              name: 'Manager approval',
              approverRole: 'approver' satisfies CompanyRole,
              minAmountPaise: null,
              projectId: null,
            },
          ],
        },
      });
      expect(wfRes.status(), await wfRes.text()).toBe(200);
    }
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('verifies Ex 7: configures 10% contract markup on project, bills ₹1,00,000 costs -> ₹1,10,000 pre-tax + 18% GST = ₹1,29,800, locks costs, and posts to profitability', async ({
    appPage,
  }) => {
    // 1. Configure project with 10% cost-plus markup via the UI.
    await signIn(appPage, owner);
    await appPage.goto(`/c/${company.id}/projects`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();

    await appPage.getByRole('button', { name: 'New project' }).click();
    const projectDialog = appPage.getByRole('dialog', { name: 'New project' });
    await expect(projectDialog).toBeVisible();

    await projectDialog.getByLabel(/^Project code/).fill('P-EX7');
    await projectDialog.getByLabel(/^Project name/).fill('Mumbai Coastal Package');
    await projectDialog.getByRole('combobox', { name: /^Client/ }).click();
    await appPage.getByRole('option', { name: /CUS-EX7/ }).click();
    await projectDialog.getByLabel(/^Contract value/).fill('1500000');

    await projectDialog.getByLabel(/^Billing markup/).click();
    await appPage.getByRole('option', { name: 'Percentage (%)' }).click();
    await projectDialog.getByLabel(/^Markup percentage/).fill('10');

    await projectDialog.getByRole('button', { name: 'Create project' }).click();
    await expect(projectDialog).toBeHidden();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Mumbai Coastal Package' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Billing markup')).toHaveText('Cost-plus 10% markup');

    const projectId = appPage.url().split('/projects/')[1]!;
    await signOut(appPage);

    // 2. Seed ₹1,00,000 of approved billable costs across all 4 sources:
    //    ₹45,000 expense + ₹12,000 claim + ₹8,000 petty cash + ₹35,000 bill line = ₹1,00,000
    const expRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: siteExpenseLedger.id,
        vendorName: 'AquaPump Dewatering',
        description: 'Foundation dewatering & shoring pumps',
        amountPaise: rupees(45_000),
        taxRate: 0,
        projectId,
        billableStatus: 'billable',
        clientId: localClient.id,
      },
    });
    expect(expRes.status(), await expRes.text()).toBe(201);
    const exp = (await expRes.json()) as OfficeExpense;
    const expSub = await accountantApi.post(`/api/c/${company.id}/expenses/${exp.id}/submit`);
    expect(expSub.status(), await expSub.text()).toBe(200);
    await approveDoc(((await expSub.json()) as OfficeExpense).approval!.id);
    const expPost = await accountantApi.post(`/api/c/${company.id}/expenses/${exp.id}/post`, {
      data: { paidFromLedgerId: bankLedger.id, taxLedgerId: null },
    });
    expect(expPost.status(), await expPost.text()).toBe(200);

    const claimRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: employee.id,
        method: 'actual',
        fromDate: txDate,
        toDate: txDate,
        purpose: 'Structural engineer site supervision',
        origin: 'Pune Office',
        destination: 'Worli Shaft Site',
        projectId,
        billableStatus: 'billable',
        clientId: localClient.id,
        lines: [
          {
            expenseDate: txDate,
            lineType: 'taxi',
            description: 'Intercity inspection cab & toll',
            amountPaise: rupees(12_000),
            ledgerId: travelExpenseLedger.id,
          },
        ],
      },
    });
    expect(claimRes.status(), await claimRes.text()).toBe(201);
    const claim = (await claimRes.json()) as ExpenseClaim;
    const claimSub = await accountantApi.post(`/api/c/${company.id}/claims/${claim.id}/submit`);
    expect(claimSub.status(), await claimSub.text()).toBe(200);
    await approveDoc(((await claimSub.json()) as ExpenseClaim).approval!.id);

    const fundRes = await ownerApi.post(`/api/c/${company.id}/petty-cash`, {
      data: {
        name: 'Worli Site Petty Cash',
        custodianId: employee.id,
        ledgerId: pettyCashLedger.id,
        authorizedFloatPaise: rupees(25_000),
        projectId,
      },
    });
    expect(fundRes.status(), await fundRes.text()).toBe(201);
    const fund = (await fundRes.json()) as PettyCashFund;
    const floatRes = await accountantApi.post(
      `/api/c/${company.id}/petty-cash/${fund.id}/replenishments`,
      {
        data: {
          entryType: 'float',
          entryDate: txDate,
          amountPaise: rupees(25_000),
          mode: 'bank_transfer',
          reference: 'UTR-CP-1',
          sourceLedgerId: bankLedger.id,
          narration: 'Worli site cash float',
        },
      },
    );
    expect(floatRes.status(), await floatRes.text()).toBe(201);
    const pcvRes = await accountantApi.post(`/api/c/${company.id}/petty-cash/${fund.id}/vouchers`, {
      data: {
        entryDate: txDate,
        categoryId: category.id,
        expenseLedgerId: consumablesExpenseLedger.id,
        amountPaise: rupees(8_000),
        payeeName: 'Bandra Safety Hardware',
        description: 'Temporary barricading consumables',
        projectId,
        billableStatus: 'billable',
        clientId: localClient.id,
      },
    });
    expect(pcvRes.status(), await pcvRes.text()).toBe(201);
    const pettyCashEntry = ((await pcvRes.json()) as { entry: PettyCashEntry }).entry;

    const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: 'DCR-701',
        invoiceDate: txDate,
        dueDate: txDate,
        narration: 'RMC M40 shaft pour',
        lines: [
          {
            description: 'Ready-mix concrete M40 batch',
            ledgerId: siteExpenseLedger.id,
            quantityMilli: 1_000,
            ratePaise: rupees(35_000),
            taxRate: 0,
            projectId,
            billableStatus: 'billable',
            clientId: localClient.id,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    const bill = (await billRes.json()) as Bill;
    const billSub = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
    expect(billSub.status(), await billSub.text()).toBe(200);
    await approveDoc(((await billSub.json()) as Bill).approval!.id);
    const billLineDocNumber = `${bill.supplierInvoiceNumber} #1`;

    // 3. Sign in as accountant, open project -> Billable costs -> select all ₹1,00,000 costs.
    await signIn(appPage, accountant);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await appPage.getByRole('button', { name: 'Billable costs' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Billable costs' })).toBeVisible();
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(
      formatPaise(rupees(100_000)),
    );

    await appPage.getByRole('checkbox', { name: `Select ${exp.expenseNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${claim.claimNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${pettyCashEntry.entryNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${billLineDocNumber}` }).check();

    await expect(appPage.getByText('4 costs selected')).toBeVisible();
    await expect(appPage.getByLabel('Selected recoverable cost')).toHaveText(
      formatPaise(rupees(100_000)),
    );
    await expect(appPage.getByLabel('Selected markup')).toHaveText(formatPaise(rupees(10_000)));
    await expect(appPage.getByLabel('Selected billing total')).toHaveText(
      formatPaise(rupees(110_000)),
    );

    await appPage.getByRole('button', { name: 'Bill cost-plus' }).click();
    const billingDialog = appPage.getByRole('dialog', { name: 'Create cost-plus invoice' });
    await expect(billingDialog).toBeVisible();
    await expect(billingDialog.getByLabel('Base recoverable cost')).toHaveText(
      formatPaise(rupees(100_000)),
    );
    await expect(billingDialog.getByLabel('Markup amount')).toHaveText(formatPaise(rupees(10_000)));
    await expect(billingDialog.getByLabel('Pre-tax invoice subtotal')).toHaveText(
      formatPaise(rupees(110_000)),
    );

    // Choose income ledger and 18% GST -> tax must be calculated AFTER 10% markup!
    // ₹1,00,000 + 10% (₹10,000) = ₹1,10,000 pre-tax; 18% GST = ₹19,800 (CGST ₹9,900 + SGST ₹9,900) -> ₹1,29,800 total.
    await billingDialog.getByLabel('Income ledger').click();
    await appPage.getByRole('option', { name: costPlusIncome.name }).click();
    await billingDialog.getByLabel('GST rate').click();
    await appPage.getByRole('option', { name: '18%' }).click();
    await billingDialog.getByLabel('Narration').fill('Ex 7 cost-plus billing (10% markup)');

    await expect(billingDialog.getByLabel('Amount before GST')).toHaveText(
      formatPaise(rupees(110_000)),
    );
    await expect(billingDialog.getByLabel('CGST')).toHaveText(formatPaise(rupees(9_900)));
    await expect(billingDialog.getByLabel('SGST')).toHaveText(formatPaise(rupees(9_900)));
    await expect(billingDialog.getByLabel('Total GST')).toHaveText(formatPaise(rupees(19_800)));
    await expect(billingDialog.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(129_800)),
    );

    await billingDialog.getByRole('button', { name: 'Create invoice' }).click();

    // 4. Verify generated draft invoice page.
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const invoiceId = appPage.url().split('/invoices/')[1]!;
    const invoiceHeading = await appPage.getByRole('heading', { level: 1 }).innerText();
    const invoiceNumber = invoiceHeading.match(/INV-\d+/)![0];

    await expect(appPage.getByLabel('Invoice status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Cost-plus billing draft notice')).toBeVisible();
    await expect(appPage.getByLabel('Cost-plus markup')).toHaveText(
      `10% (${formatPaise(rupees(10_000))})`,
    );
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(110_000)));
    await expect(appPage.getByLabel('Total GST')).toHaveText(formatPaise(rupees(19_800)));
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(129_800)),
    );

    const linesTable = appPage.getByRole('table', { name: 'Invoice lines' });
    await expect(linesTable).toContainText('Cost-plus markup (10%)');
    await expect(linesTable).toContainText(formatPaise(rupees(10_000)));
    await expect(linesTable).toContainText(formatPaise(rupees(1_800)));

    const recoveredTable = appPage.getByRole('table', { name: 'Recovered billable costs' });
    await expect(recoveredTable).toContainText(exp.expenseNumber);
    await expect(recoveredTable).toContainText(claim.claimNumber);
    await expect(recoveredTable).toContainText(pettyCashEntry.entryNumber);
    await expect(recoveredTable).toContainText(billLineDocNumber);
    await expect(recoveredTable).toContainText(formatPaise(rupees(100_000)));
    await expect(recoveredTable).toContainText(formatPaise(rupees(110_000)));

    // 5. Locking check: double-billing fails with 409, and editing narration preserves markup & cost integrity.
    const doubleBillRes = await accountantApi.post(
      `/api/c/${company.id}/billable-costs/cost-plus-invoice`,
      {
        data: {
          items: [{ sourceType: 'expense', sourceId: exp.id }],
          incomeLedgerId: costPlusIncome.id,
          invoiceDate: txDate,
          dueDate: txDate,
          taxRate: 18,
        },
      },
    );
    expect(doubleBillRes.status()).toBe(409);

    await appPage.getByRole('button', { name: 'Edit invoice' }).click();
    await expect(appPage.getByLabel('Customer')).toBeDisabled();
    await expect(appPage.getByLabel('Project')).toBeDisabled();
    await appPage.getByLabel('Narration').fill('Ex 7 cost-plus billing (verified)');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: invoiceNumber })).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(110_000)));

    // 6. Submit, approve, and post invoice; verify profitability picks up ₹1,10,000 billed revenue.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedInv = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;
    await approveDoc(submittedInv.approval!.id);

    await appPage.reload();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post invoice' }).click();
    const postDialog = appPage.getByRole('dialog', { name: `Post invoice ${invoiceNumber}` });
    await postDialog.getByLabel('Customer receivable ledger').click();
    await appPage.getByRole('option', { name: receivableLedger.name }).click();
    await postDialog.getByLabel('Output GST ledger').click();
    await appPage.getByRole('option', { name: outputGstLedger.name }).click();
    await postDialog.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(postDialog).toBeHidden();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Posted');

    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    const profSection = appPage.getByRole('region', { name: 'Project profitability' });
    await expect(profSection).toContainText(formatPaise(rupees(110_000)));

    // 7. Return to Billable costs for this project: costs are no longer available for billing.
    await appPage.goto(
      `/c/${company.id}/billable-costs?projectId=${encodeURIComponent(projectId)}&view=ready_to_bill`,
    );
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Billed', { exact: true })).toHaveText(
      formatPaise(rupees(100_000)),
    );
    await expect(appPage.getByRole('tab', { name: 'Billed (4)' })).toBeVisible();

    await signOut(appPage);
  });

  test('configures fixed-amount markup (₹15,000) per contract, calculates tax after markup, and releases costs on rejection', async ({
    appPage,
  }) => {
    // 1. Create a project and configure Fixed amount (₹15,000) markup via UI edit dialog.
    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'P-FIX7',
        name: 'Bengaluru Metro Fixed Fee',
        clientId: interStateClient.id,
        status: 'active',
        contractValuePaise: rupees(800_000),
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    const projectId = ((await projRes.json()) as { id: string }).id;

    await signIn(appPage, owner);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(appPage.getByLabel('Billing markup')).toHaveText('None');

    await appPage.getByRole('button', { name: 'Edit project' }).click();
    const editDialog = appPage.getByRole('dialog', { name: 'Edit project' });
    await editDialog.getByLabel(/^Billing markup/).click();
    await appPage.getByRole('option', { name: 'Fixed amount (INR)' }).click();
    await editDialog.getByLabel(/^Fixed markup amount/).fill('15000');
    await editDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(editDialog).toBeHidden();
    await expect(appPage.getByLabel('Billing markup')).toHaveText(
      `Cost-plus ${formatPaise(rupees(15_000))} fixed markup`,
    );
    await signOut(appPage);

    // 2. Create & approve ₹50,000 billable office expense for the inter-state client (state 29 -> IGST).
    const expRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: siteExpenseLedger.id,
        vendorName: 'GeoSurvey Bangalore',
        description: 'Geotechnical borehole drilling',
        amountPaise: rupees(50_000),
        taxRate: 0,
        projectId,
        billableStatus: 'billable',
        clientId: interStateClient.id,
      },
    });
    expect(expRes.status(), await expRes.text()).toBe(201);
    const exp = (await expRes.json()) as OfficeExpense;
    const expSub = await accountantApi.post(`/api/c/${company.id}/expenses/${exp.id}/submit`);
    expect(expSub.status(), await expSub.text()).toBe(200);
    await approveDoc(((await expSub.json()) as OfficeExpense).approval!.id);

    // 3. Bill via UI: ₹50,000 cost + ₹15,000 fixed markup = ₹65,000 pre-tax; 18% IGST = ₹11,700 -> ₹76,700 total.
    await signIn(appPage, accountant);
    await appPage.goto(
      `/c/${company.id}/billable-costs?projectId=${encodeURIComponent(projectId)}&view=ready_to_bill`,
    );
    await appPage.getByRole('checkbox', { name: `Select ${exp.expenseNumber}` }).check();
    await expect(appPage.getByLabel('Selected recoverable cost')).toHaveText(
      formatPaise(rupees(50_000)),
    );
    await expect(appPage.getByLabel('Selected markup')).toHaveText(formatPaise(rupees(15_000)));
    await expect(appPage.getByLabel('Selected billing total')).toHaveText(
      formatPaise(rupees(65_000)),
    );

    await appPage.getByRole('button', { name: 'Bill cost-plus' }).click();
    const billingDialog = appPage.getByRole('dialog', { name: 'Create cost-plus invoice' });
    await expect(billingDialog).toBeVisible();
    await billingDialog.getByLabel('Income ledger').click();
    await appPage.getByRole('option', { name: costPlusIncome.name }).click();
    await billingDialog.getByLabel('GST rate').click();
    await appPage.getByRole('option', { name: '18%' }).click();

    await expect(billingDialog.getByLabel('Amount before GST')).toHaveText(
      formatPaise(rupees(65_000)),
    );
    await expect(billingDialog.getByLabel('IGST')).toHaveText(formatPaise(rupees(11_700)));
    await expect(billingDialog.getByLabel('Total GST')).toHaveText(formatPaise(rupees(11_700)));
    await expect(billingDialog.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(76_700)),
    );

    await billingDialog.getByRole('button', { name: 'Create invoice' }).click();
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const invoiceId = appPage.url().split('/invoices/')[1]!;

    await expect(appPage.getByLabel('Cost-plus markup')).toHaveText(
      `Fixed (${formatPaise(rupees(15_000))})`,
    );
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(65_000)));
    await expect(appPage.getByLabel('Total GST')).toHaveText(formatPaise(rupees(11_700)));
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(76_700)),
    );

    // 4. Submit and reject the cost-plus invoice -> verify the cost is released back to Ready to bill.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedInv = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;

    const rejectRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedInv.approval!.id}/decisions`,
      { data: { decision: 'reject', comment: 'Hold until joint survey sign-off' } },
    );
    expect(rejectRes.status(), await rejectRes.text()).toBe(200);

    await appPage.goto(
      `/c/${company.id}/billable-costs?projectId=${encodeURIComponent(projectId)}&view=ready_to_bill`,
    );
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(
      formatPaise(rupees(50_000)),
    );
    await expect(
      appPage.getByRole('checkbox', { name: `Select ${exp.expenseNumber}` }),
    ).toBeEnabled();

    await signOut(appPage);
  });
});
