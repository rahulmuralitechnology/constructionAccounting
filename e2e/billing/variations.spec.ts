import { type APIRequestContext } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type Company,
  type CompanyRole,
  type FinancialYear,
  type Invoice,
  type Ledger,
  type Party,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { DEPLOY_URL, createUser, type TestUser } from '../support/deployment';
import { ensureLedgerViaApi, openWorkspaceTab, signInUi, signOutUi } from '../support/ui';

const rupees = (amount: number) => Math.round(amount * 100);

test.describe('F5.15 — Variations and change orders', () => {
  test.skip(({ target }) => target !== 'web', 'Variations are verified in the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let pm: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let company: Company;

  let ownerApi: APIRequestContext;
  let pmApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;

  let pmId: string;
  let txDate: string;
  let revenueLedger: Ledger;
  let receivableLedger: Ledger;
  let outputGstLedger: Ledger;
  let client: Party;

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

    owner = createUser('f515-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Variation Orders');

    pm = createUser('f515-pm');
    grantCompany(pm.email, company.code, 'project_manager');
    accountant = createUser('f515-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('f515-approver');
    grantCompany(approver.email, company.code, 'approver');

    pmApi = await login(pm);
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const pmSessionRes = await pmApi.get('/api/auth/session');
    expect(pmSessionRes.ok(), await pmSessionRes.text()).toBe(true);
    pmId = ((await pmSessionRes.json()) as { user: { id: string } }).user.id;

    const today = todayInIndia();
    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    const openPeriod = years[0]!.periods.find((p) => p.startDate <= today && today <= p.endDate);
    txDate = openPeriod ? today : years[0]!.periods[0]!.startDate;

    const createLedger = async (name: string, nature: string) =>
      ensureLedgerViaApi(ownerApi, company.id, name, { nature });

    revenueLedger = await createLedger('Contract Variation Revenue', 'income');
    receivableLedger = await createLedger('Trade Receivables', 'asset');
    outputGstLedger = await createLedger('Output GST Payable', 'liability');

    const clientRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'CUS-VAR1',
        name: 'Sahyadri Urban Infra Ltd',
        type: 'customer',
        stateCode: '27',
        paymentTermsDays: 15,
      },
    });
    expect(clientRes.status(), await clientRes.text()).toBe(201);
    client = (await clientRes.json()) as Party;

    const wfRes = await ownerApi.put(`/api/c/${company.id}/approval-workflows/invoice`, {
      data: {
        steps: [
          {
            name: 'Commercial approval',
            approverRole: 'approver' satisfies CompanyRole,
            minAmountPaise: null,
            projectId: null,
          },
        ],
      },
    });
    expect(wfRes.status(), await wfRes.text()).toBe(200);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await pmApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('pending variation is not billable; approved variation adjusts contract value, updates profitability, can be invoiced, and unlocks on invoice rejection', async ({
    appPage,
  }) => {
    // 1. Create ₹10,00,000.00 project with client and assign PM.
    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'P-VAR15',
        name: 'Civic Centre Expansion',
        clientId: client.id,
        managerUserId: pmId,
        contractValuePaise: rupees(1_000_000),
        status: 'active',
        sites: [{ code: 'CIV-1', name: 'Main Wing', status: 'active' }],
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    const createdProject = (await projRes.json()) as ProjectDetail;
    const projectId = createdProject.id;

    // 2. PM signs in, requests VAR-00001 (₹1,50,000.00) and VAR-00002 (₹50,000.00) via UI.
    await signInUi(appPage, pm);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Civic Centre Expansion' }),
    ).toBeVisible();

    await openWorkspaceTab(appPage, 'Billing & Revenue');
    const varSection = appPage.getByRole('region', { name: 'Variations & change orders' });
    await expect(varSection).toBeVisible();

    const requestVariation = async (title: string, amountRupees: string, description: string) => {
      await varSection.getByRole('button', { name: 'Request variation' }).click();
      const dialog = appPage.getByRole('dialog', { name: 'Request variation' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/^Title/).fill(title);
      await dialog.getByLabel(/^Amount \(₹\)/).fill(amountRupees);
      await dialog.getByLabel('Description').fill(description);
      await dialog.getByRole('button', { name: 'Submit variation request' }).click();
      await expect(dialog).toBeHidden();
    };

    await requestVariation(
      'Additional basement excavation',
      '150000',
      'Hard rock excavation and retaining wall thickening',
    );
    await requestVariation(
      'Lobby skylight redesign',
      '50000',
      'Optional polycarbonate skylight upgrade',
    );

    const varGrid = varSection.getByRole('grid', { name: 'Variations' });
    await expect(varGrid).toContainText('VAR-00001');
    await expect(varGrid).toContainText('Additional basement excavation');
    await expect(varGrid).toContainText(formatPaise(rupees(150_000)));
    await expect(varGrid).toContainText('VAR-00002');
    await expect(varGrid).toContainText('Lobby skylight redesign');
    await expect(varGrid).toContainText(formatPaise(rupees(50_000)));
    await expect(varGrid).toContainText('Pending');

    await expect(varSection.getByLabel('Effective contract value')).toHaveText(
      formatPaise(rupees(1_000_000)),
    );

    // Pending variations must NOT adjust Effective contract value (stays ₹10,00,000.00).
    await openWorkspaceTab(appPage, 'Overview & Costs');
    const detailsCard = appPage.getByLabel('Project details');
    await expect(detailsCard.getByLabel('Contract value (base)')).toHaveText(
      formatPaise(rupees(1_000_000)),
    );
    await expect(detailsCard.getByLabel('Approved variations')).toHaveText(formatPaise(0));
    await expect(detailsCard.getByLabel('Effective contract value')).toHaveText(
      formatPaise(rupees(1_000_000)),
    );
    const profSection = appPage.getByRole('region', { name: 'Project profitability' });
    const profSummary = profSection.getByRole('table', { name: 'Project profitability summary' });
    const expectProfRow = async (label: string, expectedText: string) => {
      const row = profSummary.getByRole('row', {
        name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s`),
      });
      await expect(row.getByRole('cell').nth(2)).toHaveText(expectedText);
    };
    await expectProfRow('Contract value (base)', formatPaise(rupees(1_000_000)));
    await expectProfRow('Approved variations', formatPaise(0));
    await expectProfRow('Effective contract value', formatPaise(rupees(1_000_000)));

    await signOutUi(appPage);

    // Fetch variation IDs for API checks.
    const projAfterReq = (await (
      await ownerApi.get(`/api/c/${company.id}/projects/${projectId}`)
    ).json()) as ProjectDetail;
    const var1 = projAfterReq.variations!.find((v) => v.variationNumber === 'VAR-00001')!;
    const var2 = projAfterReq.variations!.find((v) => v.variationNumber === 'VAR-00002')!;
    expect(var1.status).toBe('pending');
    expect(var2.status).toBe('pending');

    // API refuses billing pending variation (409).
    const pendingBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/variation-invoices`,
      {
        data: {
          variationIds: [var1.id],
          incomeLedgerId: revenueLedger.id,
          taxRate: 18,
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(pendingBillRes.status()).toBe(409);

    // 3. Approver signs in: rejects VAR-00002 and approves VAR-00001 in UI.
    await signInUi(appPage, approver);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Civic Centre Expansion' }),
    ).toBeVisible();
    await openWorkspaceTab(appPage, 'Billing & Revenue');

    const approverVarSection = appPage.getByRole('region', {
      name: 'Variations & change orders',
    });
    await approverVarSection.getByRole('button', { name: 'Reject VAR-00002' }).click();
    const rejectDialog = appPage.getByRole('dialog', { name: 'Reject variation' });
    await expect(rejectDialog).toBeVisible();
    await rejectDialog.getByLabel('Rejection reason').fill('Client cancelled skylight upgrade');
    await rejectDialog.getByRole('button', { name: 'Confirm reject' }).click();
    await expect(rejectDialog).toBeHidden();
    await expect(approverVarSection.getByRole('grid', { name: 'Variations' })).toContainText(
      'Rejected',
    );

    // Rejected variation stays excluded from contract value and returns 409 on billing.
    const rejectedBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/variation-invoices`,
      {
        data: {
          variationIds: [var2.id],
          incomeLedgerId: revenueLedger.id,
          taxRate: 18,
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(rejectedBillRes.status()).toBe(409);

    await openWorkspaceTab(appPage, 'Overview & Costs');
    await expect(
      appPage.getByLabel('Project details').getByLabel('Approved variations'),
    ).toHaveText(formatPaise(0));
    await expect(
      appPage.getByLabel('Project details').getByLabel('Effective contract value'),
    ).toHaveText(formatPaise(rupees(1_000_000)));
    await openWorkspaceTab(appPage, 'Billing & Revenue');

    // Approve VAR-00001 (₹1,50,000.00) -> Adjusted/Effective contract value becomes ₹11,50,000.00!
    await approverVarSection.getByRole('button', { name: 'Approve VAR-00001' }).click();
    await expect(
      approverVarSection.getByRole('button', { name: 'Approve VAR-00001' }),
    ).toBeHidden();
    await expect(approverVarSection.getByRole('grid', { name: 'Variations' })).toContainText(
      'Approved',
    );

    await openWorkspaceTab(appPage, 'Overview & Costs');
    await expect(
      appPage.getByLabel('Project details').getByLabel('Approved variations'),
    ).toHaveText(formatPaise(rupees(150_000)));
    await expect(
      appPage.getByLabel('Project details').getByLabel('Effective contract value'),
    ).toHaveText(formatPaise(rupees(1_150_000)));
    await expectProfRow('Contract value (base)', formatPaise(rupees(1_000_000)));
    await expectProfRow('Approved variations', formatPaise(rupees(150_000)));
    await expectProfRow('Effective contract value', formatPaise(rupees(1_150_000)));
    await expectProfRow('Unbilled contract', formatPaise(rupees(1_150_000)));

    await signOutUi(appPage);

    // 4. Accountant signs in, verifies rejected VAR-00002 checkbox is disabled, selects VAR-00001, and creates variation invoice.
    await signInUi(appPage, accountant);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Civic Centre Expansion' }),
    ).toBeVisible();
    await openWorkspaceTab(appPage, 'Billing & Revenue');

    const acctVarSection = appPage.getByRole('region', {
      name: 'Variations & change orders',
    });
    await expect(acctVarSection.getByLabel('Approved unbilled variations')).toHaveText(
      formatPaise(rupees(150_000)),
    );

    // Rejected VAR-00002 checkbox must be disabled.
    await expect(
      acctVarSection.getByRole('checkbox', {
        name: 'VAR-00002 (Lobby skylight redesign) unavailable for billing',
      }),
    ).toBeDisabled();

    // Select approved VAR-00001 and open billing dialog.
    await acctVarSection
      .getByRole('checkbox', {
        name: 'Select VAR-00001 (Additional basement excavation)',
      })
      .check();
    await expect(acctVarSection.getByLabel('Selected variations subtotal')).toHaveText(
      formatPaise(rupees(150_000)),
    );

    await acctVarSection.getByRole('button', { name: 'Invoice selected variations' }).click();
    const billingDialog = appPage.getByRole('dialog', { name: 'Invoice selected variations' });
    await expect(billingDialog).toBeVisible();

    await billingDialog.getByLabel(/^Income ledger/).click();
    await appPage.getByRole('option', { name: revenueLedger.name }).click();

    await expect(billingDialog.getByLabel('Pre-tax variation value')).toHaveText(
      formatPaise(rupees(150_000)),
    );
    await expect(billingDialog.getByLabel('Pre-tax invoice subtotal')).toHaveText(
      formatPaise(rupees(150_000)),
    );
    await expect(billingDialog.getByLabel('Amount before GST')).toHaveText(
      formatPaise(rupees(150_000)),
    );
    await expect(billingDialog.getByLabel('CGST')).toHaveText(formatPaise(rupees(13_500)));
    await expect(billingDialog.getByLabel('SGST')).toHaveText(formatPaise(rupees(13_500)));
    await expect(billingDialog.getByLabel('Total GST')).toHaveText(formatPaise(rupees(27_000)));
    await expect(billingDialog.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(177_000)),
    );

    await billingDialog.getByLabel('Narration').fill('Change order VAR-00001 billing');
    await billingDialog.getByRole('button', { name: 'Create invoice' }).click();

    // 5. Verify Variation draft invoice page.
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const invoiceId = appPage.url().split('/invoices/')[1]!;
    const invoiceHeading = await appPage.getByRole('heading', { level: 1 }).innerText();
    const invoiceNumber = invoiceHeading.match(/INV-\d+/)![0];

    await expect(appPage.getByLabel('Invoice status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Billing mode')).toHaveText('Variation invoice');
    await expect(appPage.getByLabel('Variation billing draft notice')).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(150_000)));
    await expect(appPage.getByLabel('Total GST')).toHaveText(formatPaise(rupees(27_000)));
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(177_000)),
    );

    const linesTable = appPage.getByRole('table', { name: 'Invoice lines' });
    await expect(linesTable).toContainText('VAR-00001: Additional basement excavation');
    await expect(linesTable).toContainText(formatPaise(rupees(150_000)));

    const billedVarsTable = appPage.getByRole('table', {
      name: 'Billed project variations',
    });
    await expect(billedVarsTable).toContainText('VAR-00001');
    await expect(billedVarsTable).toContainText('Additional basement excavation');
    await expect(billedVarsTable).toContainText(formatPaise(rupees(150_000)));

    // Re-billing VAR-00001 returns 409.
    const doubleBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/variation-invoices`,
      {
        data: {
          variationIds: [var1.id],
          incomeLedgerId: revenueLedger.id,
          taxRate: 18,
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(doubleBillRes.status()).toBe(409);

    // Edit invoice: client, project, quantity, and rate are locked; narration edits cleanly.
    await appPage.getByRole('button', { name: 'Edit invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Edit invoice ${invoiceNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByText(/Client:.*derived from project/)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Change client' })).toHaveCount(0);
    await expect(appPage.getByLabel('Project')).toBeDisabled();
    await expect(appPage.getByLabel('Quantity for line 1')).toBeDisabled();
    await expect(appPage.getByLabel('Rate for line 1')).toBeDisabled();
    await appPage.getByLabel('Narration').fill('Change order VAR-00001 billing (verified)');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: invoiceNumber })).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(150_000)));

    // 6. Submit, approve, and post invoice -> verify VAR-00001 shows Billed (INV-...) and profitability updates.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedInv = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;
    const approveInvRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedInv.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved variation invoice' } },
    );
    expect(approveInvRes.status(), await approveInvRes.text()).toBe(200);

    await appPage.reload();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Approved');
    await appPage.getByRole('button', { name: 'Post invoice' }).click();
    const postDialog = appPage.getByRole('dialog', { name: `Post invoice ${invoiceNumber}` });
    await postDialog.getByLabel('Client receivable account').click();
    await appPage.getByRole('option', { name: receivableLedger.name }).click();
    await postDialog.getByLabel('Output GST ledger').click();
    await appPage.getByRole('option', { name: outputGstLedger.name }).click();
    await postDialog.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(postDialog).toBeHidden();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Confirmed');

    // Return to ProjectPage -> verify profitability & VAR-00001 status Billed (INV-...).
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expectProfRow('Contract value (base)', formatPaise(rupees(1_000_000)));
    await expectProfRow('Approved variations', formatPaise(rupees(150_000)));
    await expectProfRow('Effective contract value', formatPaise(rupees(1_150_000)));
    await expectProfRow('Billed revenue', formatPaise(rupees(150_000)));
    await expectProfRow('Unbilled contract', formatPaise(rupees(1_000_000)));

    await openWorkspaceTab(appPage, 'Billing & Revenue');
    const sectionAfterPost = appPage.getByRole('region', {
      name: 'Variations & change orders',
    });
    await expect(sectionAfterPost.getByLabel('Billed variations amount')).toHaveText(
      formatPaise(rupees(150_000)),
    );
    const gridAfterPost = sectionAfterPost.getByRole('grid', { name: 'Variations' });
    await expect(gridAfterPost).toContainText(`Billed (${invoiceNumber})`);
    await expect(
      gridAfterPost.getByRole('checkbox', {
        name: 'VAR-00001 (Additional basement excavation) unavailable for billing',
      }),
    ).toBeDisabled();

    // 7. Request & approve VAR-00003 (₹80,000.00), generate draft invoice, submit & reject -> unlocks back to Approved!
    const req3Res = await pmApi.post(`/api/c/${company.id}/projects/${projectId}/variations`, {
      data: {
        variationDate: txDate,
        title: 'Boundary wall height extension',
        description: 'Raised perimeter compound wall by 600mm',
        amountPaise: rupees(80_000),
      },
    });
    expect(req3Res.status(), await req3Res.text()).toBe(201);
    const projWithVar3 = (await req3Res.json()) as ProjectDetail;
    const var3 = projWithVar3.variations!.find((v) => v.variationNumber === 'VAR-00003')!;

    const app3Res = await approverApi.post(
      `/api/c/${company.id}/projects/${projectId}/variations/${var3.id}/approve`,
    );
    expect(app3Res.status(), await app3Res.text()).toBe(200);

    await appPage.reload();
    await openWorkspaceTab(appPage, 'Overview & Costs');
    await expect(
      appPage.getByLabel('Project details').getByLabel('Approved variations'),
    ).toHaveText(formatPaise(rupees(230_000)));
    await expect(
      appPage.getByLabel('Project details').getByLabel('Effective contract value'),
    ).toHaveText(formatPaise(rupees(1_230_000)));
    await openWorkspaceTab(appPage, 'Billing & Revenue');

    const gridBeforeV3Bill = appPage
      .getByRole('region', { name: 'Variations & change orders' })
      .getByRole('grid', { name: 'Variations' });
    await gridBeforeV3Bill
      .getByRole('checkbox', {
        name: 'Select VAR-00003 (Boundary wall height extension)',
      })
      .check();
    await appPage
      .getByRole('region', { name: 'Variations & change orders' })
      .getByRole('button', { name: 'Invoice selected variations' })
      .click();
    const secondDialog = appPage.getByRole('dialog', { name: 'Invoice selected variations' });
    await expect(secondDialog.getByLabel('Pre-tax variation value')).toHaveText(
      formatPaise(rupees(80_000)),
    );
    await secondDialog.getByLabel(/^Income ledger/).click();
    await appPage.getByRole('option', { name: revenueLedger.name }).click();
    await secondDialog.getByRole('button', { name: 'Create invoice' }).click();
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const secondInvoiceId = appPage.url().split('/invoices/')[1]!;

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedSecond = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${secondInvoiceId}`)
    ).json()) as Invoice;

    const rejectInvRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedSecond.approval!.id}/decisions`,
      { data: { decision: 'reject', comment: 'Need engineer measurement sign-off' } },
    );
    expect(rejectInvRes.status(), await rejectInvRes.text()).toBe(200);

    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await openWorkspaceTab(appPage, 'Billing & Revenue');
    await expect(
      appPage.getByRole('region', { name: 'Variations & change orders' }).getByRole('checkbox', {
        name: 'Select VAR-00003 (Boundary wall height extension)',
      }),
    ).toBeEnabled();

    await signOutUi(appPage);

    // 8. Closed project blocks new variation requests.
    const closeRes = await ownerApi.post(`/api/c/${company.id}/projects/${projectId}/close`);
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const closedVarRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectId}/variations`,
      {
        data: {
          variationDate: txDate,
          title: 'Post-close variation',
          amountPaise: rupees(25_000),
        },
      },
    );
    expect(closedVarRes.status()).toBe(400);
  });
});
