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
  type Project,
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

test.describe('F5.10 — Exact-cost billing (Ex 8)', () => {
  test.skip(({ target }) => target !== 'web', 'Exact-cost billing is verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let company: Company;

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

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

    owner = createUser('f510-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Exact Cost Billing');

    accountant = createUser('f510-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('f510-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('verifies Ex 8: selects ₹18,500 eligible approved billable costs, invoices at exact cost, and locks same costs against re-billing', async ({
    appPage,
  }) => {
    const today = todayInIndia();
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const openPeriod = years[0]!.periods.find((p) => p.startDate <= today && today <= p.endDate);
    const txDate = openPeriod ? today : years[0]!.periods[0]!.startDate;

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    const reimbursableIncome = await createLedger('Reimbursable Expenses', 'income');
    const receivableLedger = await createLedger('Trade Receivables', 'asset');
    const bankLedger = await createLedger('HDFC Project Bank', 'asset');
    const pettyCashLedger = await createLedger('Site Petty Cash', 'asset');
    const outputGstLedger = await createLedger('Output GST Payable', 'liability');
    const testingExpense = await createLedger('Site Testing Charges', 'expense');
    const travelExpense = await createLedger('Site Travel & Conveyance', 'expense');
    const consumablesExpense = await createLedger('Site Consumables', 'expense');

    const createParty = async (
      code: string,
      name: string,
      type: string,
      paymentTermsDays: number | null = 15,
    ) => {
      const res = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          stateCode: '27',
          paymentTermsDays,
        },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Party;
    };

    const client = await createParty('CUS-EX8', 'Pune Metro Corp', 'customer', 15);
    const otherClient = await createParty('CUS-ALT', 'Nagpur Rail Authority', 'customer', 15);
    const employee = await createParty('EMP-EX8', 'Rajesh Verma', 'employee', null);
    const supplier = await createParty('SUP-EX8', 'Konkan Testing Labs', 'supplier', 30);

    const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'P-EX8',
        name: 'Pune Metro Reach 3',
        clientId: client.id,
        status: 'active',
        contractValuePaise: rupees(500_000),
      },
    });
    expect(projectRes.status(), await projectRes.text()).toBe(201);
    const project = (await projectRes.json()) as Project;

    const categoryRes = await accountantApi.post(`/api/c/${company.id}/expense-categories`, {
      data: {
        name: 'Site Engineering & Testing',
        defaultLedgerId: testingExpense.id,
        defaultProjectId: project.id,
      },
    });
    expect(categoryRes.status(), await categoryRes.text()).toBe(201);
    const category = (await categoryRes.json()) as ExpenseCategory;

    // Single-step approvals for expense, claim, bill, and invoice.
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

    const approveDoc = async (approvalId: string) => {
      const res = await approverApi.post(`/api/c/${company.id}/approvals/${approvalId}/decisions`, {
        data: { decision: 'approve', comment: 'Approved for client recovery' },
      });
      expect(res.status(), await res.text()).toBe(200);
    };

    // 1. Approved & posted billable Office Expense: ₹8,500
    const exp1Res = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: testingExpense.id,
        vendorName: 'GeoCore Soil Lab',
        description: 'Soil core compaction testing',
        amountPaise: rupees(8_500),
        taxRate: 0,
        projectId: project.id,
        billableStatus: 'billable',
        clientId: client.id,
      },
    });
    expect(exp1Res.status(), await exp1Res.text()).toBe(201);
    const exp1 = (await exp1Res.json()) as OfficeExpense;
    const exp1Submit = await accountantApi.post(`/api/c/${company.id}/expenses/${exp1.id}/submit`);
    expect(exp1Submit.status(), await exp1Submit.text()).toBe(200);
    await approveDoc(((await exp1Submit.json()) as OfficeExpense).approval!.id);
    const exp1Post = await accountantApi.post(`/api/c/${company.id}/expenses/${exp1.id}/post`, {
      data: { paidFromLedgerId: bankLedger.id, taxLedgerId: null },
    });
    expect(exp1Post.status(), await exp1Post.text()).toBe(200);

    // 2. Approved billable TA/DA Claim: ₹4,500
    const claimRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
      data: {
        employeeId: employee.id,
        method: 'actual',
        fromDate: txDate,
        toDate: txDate,
        purpose: 'Site inspection and client joint measurement',
        origin: 'Pune HQ',
        destination: 'Baner Viaduct Site',
        projectId: project.id,
        billableStatus: 'billable',
        clientId: client.id,
        lines: [
          {
            expenseDate: txDate,
            lineType: 'taxi',
            description: 'Site visit cab fare',
            amountPaise: rupees(4_500),
            ledgerId: travelExpense.id,
          },
        ],
      },
    });
    expect(claimRes.status(), await claimRes.text()).toBe(201);
    const claim = (await claimRes.json()) as ExpenseClaim;
    const claimSubmit = await accountantApi.post(`/api/c/${company.id}/claims/${claim.id}/submit`);
    expect(claimSubmit.status(), await claimSubmit.text()).toBe(200);
    await approveDoc(((await claimSubmit.json()) as ExpenseClaim).approval!.id);

    // 3. Posted billable Petty Cash expense: ₹2,000
    const fundRes = await ownerApi.post(`/api/c/${company.id}/petty-cash`, {
      data: {
        name: 'Reach 3 Site Cash',
        custodianId: employee.id,
        ledgerId: pettyCashLedger.id,
        authorizedFloatPaise: rupees(10_000),
        projectId: project.id,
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
          amountPaise: rupees(10_000),
          mode: 'bank_transfer',
          reference: 'UTR-PC-100',
          sourceLedgerId: bankLedger.id,
          narration: 'Initial site float',
        },
      },
    );
    expect(floatRes.status(), await floatRes.text()).toBe(201);

    const pcvRes = await accountantApi.post(`/api/c/${company.id}/petty-cash/${fund.id}/vouchers`, {
      data: {
        entryDate: txDate,
        categoryId: category.id,
        expenseLedgerId: consumablesExpense.id,
        amountPaise: rupees(2_000),
        payeeName: 'PMC Municipal Desk',
        description: 'Urgent crane permit charges',
        projectId: project.id,
        billableStatus: 'billable',
        clientId: client.id,
      },
    });
    expect(pcvRes.status(), await pcvRes.text()).toBe(201);
    const pettyCashEntry = (
      (await pcvRes.json()) as { entry: PettyCashEntry }
    ).entry;

    // 4. Approved billable Supplier Bill line: ₹3,500
    // Sum = ₹8,500 + ₹4,500 + ₹2,000 + ₹3,500 = ₹18,500 (Ex 8)
    const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: 'KTL-108',
        invoiceDate: txDate,
        dueDate: txDate,
        narration: 'Aggregate lab sieve testing',
        lines: [
          {
            description: 'Aggregate sieve & cube testing',
            ledgerId: testingExpense.id,
            quantityMilli: 1_000,
            ratePaise: rupees(3_500),
            taxRate: 0,
            projectId: project.id,
            billableStatus: 'billable',
            clientId: client.id,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    const bill = (await billRes.json()) as Bill;
    const billSubmit = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
    expect(billSubmit.status(), await billSubmit.text()).toBe(200);
    await approveDoc(((await billSubmit.json()) as Bill).approval!.id);
    const billLineDocNumber = `${bill.supplierInvoiceNumber} #1`;

    // 5. Excluded costs that MUST NOT be selectable for billing:
    // - Draft billable expense (₹4,000): unapproved
    const draftExpRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: testingExpense.id,
        vendorName: 'Draft Lab Co',
        description: 'Unapproved draft testing cost',
        amountPaise: rupees(4_000),
        taxRate: 0,
        projectId: project.id,
        billableStatus: 'billable',
        clientId: client.id,
      },
    });
    expect(draftExpRes.status(), await draftExpRes.text()).toBe(201);
    const draftExp = (await draftExpRes.json()) as OfficeExpense;

    // - Approved non-billable expense (₹3,000)
    const nonBillableRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: testingExpense.id,
        vendorName: 'Internal Hospitality',
        description: 'Internal team lunch non-billable',
        amountPaise: rupees(3_000),
        taxRate: 0,
        projectId: project.id,
        billableStatus: 'non_billable',
      },
    });
    expect(nonBillableRes.status(), await nonBillableRes.text()).toBe(201);
    const nonBillable = (await nonBillableRes.json()) as OfficeExpense;
    const nonBillableSub = await accountantApi.post(
      `/api/c/${company.id}/expenses/${nonBillable.id}/submit`,
    );
    await approveDoc(((await nonBillableSub.json()) as OfficeExpense).approval!.id);

    // - Approved pending_review expense (₹1,500)
    const pendingRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: testingExpense.id,
        vendorName: 'Review Courier',
        description: 'Drawing print review pending',
        amountPaise: rupees(1_500),
        taxRate: 0,
        projectId: project.id,
        billableStatus: 'pending_review',
        clientId: client.id,
      },
    });
    expect(pendingRes.status(), await pendingRes.text()).toBe(201);
    const pendingExp = (await pendingRes.json()) as OfficeExpense;
    const pendingSub = await accountantApi.post(
      `/api/c/${company.id}/expenses/${pendingExp.id}/submit`,
    );
    await approveDoc(((await pendingSub.json()) as OfficeExpense).approval!.id);

    // - Approved billable expense for a DIFFERENT client (₹1,000) to verify mixed-client guard
    const altExpRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: testingExpense.id,
        vendorName: 'Other Client Courier',
        description: 'Nagpur tender delivery',
        amountPaise: rupees(1_000),
        taxRate: 0,
        projectId: project.id,
        billableStatus: 'billable',
        clientId: otherClient.id,
      },
    });
    expect(altExpRes.status(), await altExpRes.text()).toBe(201);
    const altExp = (await altExpRes.json()) as OfficeExpense;
    const altSub = await accountantApi.post(`/api/c/${company.id}/expenses/${altExp.id}/submit`);
    await approveDoc(((await altSub.json()) as OfficeExpense).approval!.id);

    // Sign in via UI as accountant, open Project page -> click "Billable costs".
    await signIn(appPage, accountant);
    await appPage.goto(`/c/${company.id}/projects/${project.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Pune Metro Reach 3' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Billable costs' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Billable costs' })).toBeVisible();

    // Check summary figures with all clients unfiltered first (navigate directly or clear client filter).
    // Note altExp belongs to otherClient on the same project:
    // Ready to bill = ₹18,500 + ₹1,000 = ₹19,500; filter to Client A (`Pune Metro Corp`) to verify Ex 8 scope.
    await appPage.getByLabel('Filter by client').click();
    await appPage.getByRole('option', { name: /CUS-EX8/ }).click();

    await expect(appPage.getByLabel('Total billable costs', { exact: true })).toHaveText(
      formatPaise(rupees(22_500)),
    );
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(
      formatPaise(rupees(18_500)),
    );
    await expect(appPage.getByLabel('Pending review', { exact: true })).toHaveText(
      formatPaise(rupees(1_500)),
    );
    await expect(appPage.getByLabel('Billed', { exact: true })).toHaveText(formatPaise(0));

    // Switch to "Billable cost list" and verify draft/non-billable/pending restrictions.
    await appPage.getByRole('tab', { name: /^Billable cost list/ }).click();
    const allBillableGrid = appPage.getByRole('grid', { name: 'Billable cost list' });
    await expect(allBillableGrid).toContainText(draftExp.expenseNumber);
    await expect(allBillableGrid).not.toContainText(nonBillable.expenseNumber);
    await expect(allBillableGrid).not.toContainText(pendingExp.expenseNumber);
    await expect(
      appPage.getByRole('checkbox', { name: `${draftExp.expenseNumber} unavailable for billing` }),
    ).toBeDisabled();

    // Navigate to Ready to bill without client filter to confirm selecting different-client costs blocks creation.
    await appPage.goto(`/c/${company.id}/billable-costs?view=ready_to_bill`);
    const readyGridAll = appPage.getByRole('grid', { name: 'Ready to bill costs' });
    await expect(readyGridAll).toContainText(exp1.expenseNumber);
    await expect(readyGridAll).toContainText(altExp.expenseNumber);
    await appPage.getByRole('checkbox', { name: `Select ${exp1.expenseNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${altExp.expenseNumber}` }).check();
    await expect(
      appPage.getByText('All selected costs must belong to the same client.'),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Bill at exact cost' })).toBeDisabled();
    await appPage.getByRole('button', { name: 'Clear selection' }).click();

    // Now filter to Client A (Pune Metro Corp) and select the ₹18,500 eligible costs!
    await appPage.getByLabel('Filter by client').click();
    await appPage.getByRole('option', { name: /CUS-EX8/ }).click();

    const readyGrid = appPage.getByRole('grid', { name: 'Ready to bill costs' });
    await expect(readyGrid).toContainText(exp1.expenseNumber);
    await expect(readyGrid).toContainText(claim.claimNumber);
    await expect(readyGrid).toContainText(pettyCashEntry.entryNumber);
    await expect(readyGrid).toContainText(billLineDocNumber);
    await expect(readyGrid).not.toContainText(draftExp.expenseNumber);

    await appPage.getByRole('checkbox', { name: `Select ${exp1.expenseNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${claim.claimNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${pettyCashEntry.entryNumber}` }).check();
    await appPage.getByRole('checkbox', { name: `Select ${billLineDocNumber}` }).check();

    await expect(appPage.getByText('4 costs selected')).toBeVisible();
    await expect(appPage.getByLabel('Selected billing total')).toHaveText(
      formatPaise(rupees(18_500)),
    );

    await appPage.getByRole('button', { name: 'Bill at exact cost' }).click();
    const billingDialog = appPage.getByRole('dialog', { name: 'Create exact-cost invoice' });
    await expect(billingDialog).toBeVisible();
    await expect(billingDialog.getByLabel('Selected exact-cost subtotal')).toHaveText(
      formatPaise(rupees(18_500)),
    );

    await billingDialog.getByLabel('Income ledger').click();
    await appPage.getByRole('option', { name: reimbursableIncome.name }).click();
    await billingDialog.getByLabel('GST rate').click();
    await appPage.getByRole('option', { name: '18%' }).click();
    await billingDialog.getByLabel('Narration').fill('Ex 8 exact-cost recovery');

    // Verify invoice preview totals: ₹18,500.00 pre-tax + ₹3,330.00 GST (CGST ₹1,665 + SGST ₹1,665) = ₹21,830.00
    await expect(billingDialog.getByLabel('Amount before GST')).toHaveText(
      formatPaise(rupees(18_500)),
    );
    await expect(billingDialog.getByLabel('Total GST')).toHaveText(formatPaise(rupees(3_330)));
    await expect(billingDialog.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(21_830)),
    );

    await billingDialog.getByRole('button', { name: 'Create invoice' }).click();

    // Navigated to generated draft invoice page.
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const invoiceId = appPage.url().split('/invoices/')[1]!;
    const invoiceHeading = await appPage.getByRole('heading', { level: 1 }).innerText();
    const invoiceNumberMatch = invoiceHeading.match(/INV-\d+/);
    expect(invoiceNumberMatch).not.toBeNull();
    const invoiceNumber = invoiceNumberMatch![0];

    await expect(appPage.getByLabel('Invoice status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Exact-cost billing draft notice')).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(18_500)));
    await expect(appPage.getByLabel('Total GST')).toHaveText(formatPaise(rupees(3_330)));
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(21_830)),
    );

    const recoveredTable = appPage.getByRole('table', { name: 'Recovered billable costs' });
    await expect(recoveredTable).toContainText(exp1.expenseNumber);
    await expect(recoveredTable).toContainText(claim.claimNumber);
    await expect(recoveredTable).toContainText(pettyCashEntry.entryNumber);
    await expect(recoveredTable).toContainText(billLineDocNumber);

    // Server locking checks: re-billing or re-classifying locked items fails with 409.
    const doubleBillRes = await accountantApi.post(
      `/api/c/${company.id}/billable-costs/exact-cost-invoice`,
      {
        data: {
          items: [{ sourceType: 'expense', sourceId: exp1.id }],
          incomeLedgerId: reimbursableIncome.id,
          invoiceDate: txDate,
          dueDate: txDate,
          taxRate: 0,
        },
      },
    );
    expect(doubleBillRes.status()).toBe(409);

    const reclassifyLockedRes = await accountantApi.patch(
      `/api/c/${company.id}/billable-costs/expense/${exp1.id}`,
      { data: { billableStatus: 'non_billable' } },
    );
    expect(reclassifyLockedRes.status()).toBe(409);

    // Edit draft UI check: Customer and Project are locked on exact-cost drafts.
    await appPage.getByRole('button', { name: 'Edit invoice' }).click();
    await expect(appPage.getByLabel('Customer')).toBeDisabled();
    await expect(appPage.getByLabel('Project')).toBeDisabled();
    await appPage.getByRole('button', { name: 'Cancel' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: invoiceNumber })).toBeVisible();

    // Submit, approve, and post the exact-cost invoice.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedInvRes = await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`);
    const submittedInv = (await submittedInvRes.json()) as Invoice;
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

    // Verify F5.09 Project Profitability picks up the ₹18,500 pre-tax billed revenue.
    await appPage.goto(`/c/${company.id}/projects/${project.id}`);
    const profSection = appPage.getByRole('region', { name: 'Project profitability' });
    await expect(profSection).toContainText(formatPaise(rupees(18_500)));

    // Return to Billable costs: same ₹18,500 costs are NO LONGER available for billing!
    await appPage.goto(
      `/c/${company.id}/billable-costs?clientId=${encodeURIComponent(client.id)}&view=ready_to_bill`,
    );
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(formatPaise(0));
    await expect(appPage.getByLabel('Billed', { exact: true })).toHaveText(
      formatPaise(rupees(18_500)),
    );
    await expect(appPage.getByRole('tab', { name: 'Ready to bill (0)' })).toBeVisible();
    await expect(
      appPage.getByRole('grid', { name: 'Ready to bill costs' }),
    ).toContainText('No approved unbilled billable costs available');

    // Billed tab lists all 4 invoiced costs as locked and links back to INV-...
    await appPage.getByRole('tab', { name: 'Billed (4)' }).click();
    const billedGrid = appPage.getByRole('grid', { name: 'Billed costs' });
    await expect(billedGrid).toContainText(exp1.expenseNumber);
    await expect(billedGrid).toContainText(claim.claimNumber);
    await expect(billedGrid).toContainText(pettyCashEntry.entryNumber);
    await expect(billedGrid).toContainText(billLineDocNumber);
    await expect(billedGrid).toContainText(`Billed (${invoiceNumber})`);
    await expect(billedGrid.getByText('Locked').first()).toBeVisible();

    // Billable cost list tab still shows them as Locked with disabled checkboxes.
    await appPage.getByRole('tab', { name: /^Billable cost list/ }).click();
    await expect(
      appPage.getByRole('checkbox', { name: `${exp1.expenseNumber} unavailable for billing` }),
    ).toBeDisabled();

    // Source pages show billed invoice link.
    await appPage.goto(`/c/${company.id}/expenses/${exp1.id}`);
    await expect(appPage.getByLabel('Billed on invoice')).toHaveText(invoiceNumber);

    await appPage.goto(`/c/${company.id}/bills/${bill.id}`);
    await expect(appPage.getByRole('link', { name: `Billed on ${invoiceNumber}` })).toBeVisible();

    // Rejecting a draft exact-cost invoice releases its cost back to unbilled!
    const exp5Res = await accountantApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        expenseDate: txDate,
        categoryId: category.id,
        expenseLedgerId: testingExpense.id,
        vendorName: 'Release Test Vendor',
        description: 'Releasable billable test cost',
        amountPaise: rupees(1_200),
        taxRate: 0,
        projectId: project.id,
        billableStatus: 'billable',
        clientId: client.id,
      },
    });
    expect(exp5Res.status(), await exp5Res.text()).toBe(201);
    const exp5 = (await exp5Res.json()) as OfficeExpense;
    const exp5Sub = await accountantApi.post(`/api/c/${company.id}/expenses/${exp5.id}/submit`);
    await approveDoc(((await exp5Sub.json()) as OfficeExpense).approval!.id);

    const tempInvRes = await accountantApi.post(
      `/api/c/${company.id}/billable-costs/exact-cost-invoice`,
      {
        data: {
          items: [{ sourceType: 'expense', sourceId: exp5.id }],
          incomeLedgerId: reimbursableIncome.id,
          invoiceDate: txDate,
          dueDate: txDate,
          taxRate: 0,
        },
      },
    );
    expect(tempInvRes.status(), await tempInvRes.text()).toBe(201);
    const tempInv = (await tempInvRes.json()) as Invoice;

    const tempSubRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${tempInv.id}/submit`,
    );
    expect(tempSubRes.status(), await tempSubRes.text()).toBe(200);
    const tempSub = (await tempSubRes.json()) as Invoice;

    const rejectRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${tempSub.approval!.id}/decisions`,
      { data: { decision: 'reject', comment: 'Wrong client billing batch' } },
    );
    expect(rejectRes.status(), await rejectRes.text()).toBe(200);

    // Released cost is once again selectable in Ready to bill!
    await appPage.goto(
      `/c/${company.id}/billable-costs?clientId=${encodeURIComponent(client.id)}&view=ready_to_bill`,
    );
    await expect(appPage.getByLabel('Ready to bill', { exact: true })).toHaveText(
      formatPaise(rupees(1_200)),
    );
    await expect(
      appPage.getByRole('checkbox', { name: `Select ${exp5.expenseNumber}` }),
    ).toBeEnabled();

    await signOut(appPage);
  });
});
