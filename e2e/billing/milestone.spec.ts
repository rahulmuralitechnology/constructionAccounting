import { type APIRequestContext, type Page } from '@playwright/test';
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

test.describe('F5.13 — Fixed / lump-sum and milestone billing (Ex 10)', () => {
  test.skip(({ target }) => target !== 'web', 'Milestone billing is verified in the web app.');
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

    owner = createUser('f513-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Milestone Billing');

    pm = createUser('f513-pm');
    grantCompany(pm.email, company.code, 'project_manager');
    accountant = createUser('f513-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('f513-approver');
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

    const createLedger = async (name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    revenueLedger = await createLedger('Contract Milestone Revenue', 'income');
    receivableLedger = await createLedger('Trade Receivables', 'asset');
    outputGstLedger = await createLedger('Output GST Payable', 'liability');

    const clientRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'CUS-EX10',
        name: 'Deccan Smart Township Corp',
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

  test('verifies Ex 10: ₹12,00,000 contract, 25% milestone approved -> ₹3,00,000 invoice + GST, blocks unapproved & >100%, updates profitability, and releases on rejection', async ({
    appPage,
  }) => {
    // 1. Create ₹12,00,000 fixed-price project with client and assign PM.
    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'P-EX10',
        name: 'Clubhouse Lump-Sum Package',
        clientId: client.id,
        managerUserId: pmId,
        contractValuePaise: rupees(1_200_000),
        status: 'active',
        sites: [{ code: 'CLUB-1', name: 'Clubhouse Main Block', status: 'active' }],
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    const createdProject = (await projRes.json()) as ProjectDetail;
    const projectId = createdProject.id;

    // 2. PM signs in, configures Milestone 1 (25% = ₹3,00,000) & Milestone 2 (30% = ₹3,60,000),
    //    verifies >100% cumulative milestone fails validation, and submits progress claim for Milestone 1.
    await signIn(appPage, pm);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Clubhouse Lump-Sum Package' }),
    ).toBeVisible();

    const milestoneSection = appPage.getByRole('region', {
      name: 'Milestones & progress claims',
    });
    await expect(milestoneSection).toBeVisible();
    await expect(milestoneSection.getByLabel('Milestone contract value')).toHaveText(
      formatPaise(rupees(1_200_000)),
    );

    const addMilestone = async (
      title: string,
      percentage: string,
      expectedAmountPaise: number,
      description: string,
    ) => {
      await milestoneSection.getByRole('button', { name: 'Add milestone' }).click();
      const dialog = appPage.getByRole('dialog', { name: 'Add milestone' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/^Milestone title/).fill(title);
      await dialog.getByLabel(/^Percentage/).fill(percentage);
      await expect(dialog.getByLabel('Computed milestone amount')).toHaveText(
        formatPaise(expectedAmountPaise),
      );
      await dialog.getByLabel('Description').fill(description);
      await dialog.getByRole('button', { name: 'Add milestone' }).click();
      await expect(dialog).toBeHidden();
    };

    // Ex 10 Milestone 1: 25% of ₹12,00,000 = ₹3,00,000.00
    await addMilestone(
      'Foundation & Plinth Completion',
      '25',
      rupees(300_000),
      'Excavation, PCC, footings and plinth beams',
    );
    // Milestone 2: 30% of ₹12,00,000 = ₹3,60,000.00
    await addMilestone(
      'Superstructure Completion',
      '30',
      rupees(360_000),
      'RCC columns, slab casting and brickwork',
    );

    // Verify cumulative > 100% validation in UI (55% scheduled + 50% = 105% -> rejected).
    await milestoneSection.getByRole('button', { name: 'Add milestone' }).click();
    const overLimitDialog = appPage.getByRole('dialog', { name: 'Add milestone' });
    await overLimitDialog.getByLabel(/^Milestone title/).fill('Over-allocated Handover');
    await overLimitDialog.getByLabel(/^Percentage/).fill('50');
    await overLimitDialog.getByRole('button', { name: 'Add milestone' }).click();
    await expect(overLimitDialog).toContainText('cannot exceed 100%');
    await overLimitDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(overLimitDialog).toBeHidden();

    // API also rejects >100% cumulative milestone percentage.
    const overLimitApiRes = await pmApi.post(
      `/api/c/${company.id}/projects/${projectId}/milestones`,
      {
        data: {
          title: 'Over-allocated Handover',
          percentageBp: 5000,
        },
      },
    );
    expect(overLimitApiRes.status()).toBe(400);

    const milestonesGrid = milestoneSection.getByRole('grid', { name: 'Milestones' });
    await expect(milestonesGrid).toContainText('Foundation & Plinth Completion');
    await expect(milestonesGrid).toContainText('25%');
    await expect(milestonesGrid).toContainText(formatPaise(rupees(300_000)));
    await expect(milestonesGrid).toContainText('Superstructure Completion');
    await expect(milestonesGrid).toContainText('30%');
    await expect(milestonesGrid).toContainText(formatPaise(rupees(360_000)));

    await expect(milestoneSection.getByLabel('Total scheduled milestones')).toHaveText(
      `55% (${formatPaise(rupees(660_000))})`,
    );

    // PM submits progress claim for Milestone 1.
    await milestonesGrid
      .getByRole('button', { name: 'Submit progress claim for Foundation & Plinth Completion' })
      .click();
    const claimDialog = appPage.getByRole('dialog', { name: 'Submit progress claim' });
    await expect(claimDialog).toBeVisible();
    await claimDialog
      .getByLabel('Progress claim notes')
      .fill('Plinth cube strength test passed; structural engineer sign-off attached');
    await claimDialog.getByRole('button', { name: 'Submit claim' }).click();
    await expect(claimDialog).toBeHidden();
    await expect(milestonesGrid).toContainText('Claim submitted');

    await signOut(appPage);

    // 3. Approver signs in and approves ONLY Milestone 1 (leaving Milestone 2 Pending/unapproved).
    await signIn(appPage, approver);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Clubhouse Lump-Sum Package' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Approve Foundation & Plinth Completion' }).click();
    await expect(
      appPage.getByRole('button', { name: 'Approve Foundation & Plinth Completion' }),
    ).toBeHidden();
    await expect(
      appPage
        .getByRole('region', { name: 'Milestones & progress claims' })
        .getByRole('grid', { name: 'Milestones' }),
    ).toContainText('Approved');

    await signOut(appPage);

    // Load IDs for API checks.
    const latestProj = (await (
      await ownerApi.get(`/api/c/${company.id}/projects/${projectId}`)
    ).json()) as ProjectDetail;
    const milestone1 = latestProj.milestones!.find(
      (m) => m.title === 'Foundation & Plinth Completion',
    )!;
    const milestone2 = latestProj.milestones!.find((m) => m.title === 'Superstructure Completion')!;
    expect(milestone1.status).toBe('approved');
    expect(milestone2.status).toBe('pending');

    // 4. Accountant signs in, verifies unapproved Milestone 2 cannot be billed (UI disabled + API 409),
    //    then bills Milestone 1 (25% -> ₹3,00,000.00 pre-tax + 18% GST = ₹3,54,000.00).
    await signIn(appPage, accountant);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Clubhouse Lump-Sum Package' }),
    ).toBeVisible();

    const acctSection = appPage.getByRole('region', {
      name: 'Milestones & progress claims',
    });
    await expect(acctSection.getByLabel('Approved unbilled milestones')).toHaveText(
      formatPaise(rupees(300_000)),
    );

    // Unapproved Milestone 2 checkbox must be disabled.
    await expect(
      acctSection.getByRole('checkbox', {
        name: 'Superstructure Completion unavailable for billing',
      }),
    ).toBeDisabled();

    // API also rejects billing unapproved Milestone 2.
    const unapprovedBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/milestone-invoices`,
      {
        data: {
          milestoneIds: [milestone2.id],
          incomeLedgerId: revenueLedger.id,
          taxRate: 18,
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(unapprovedBillRes.status()).toBe(409);

    // Select approved Milestone 1 (25%) and open billing dialog.
    await acctSection
      .getByRole('checkbox', { name: 'Select Foundation & Plinth Completion' })
      .check();
    await expect(acctSection.getByLabel('Selected milestone subtotal')).toHaveText(
      formatPaise(rupees(300_000)),
    );

    await acctSection.getByRole('button', { name: 'Bill selected milestones' }).click();
    const billingDialog = appPage.getByRole('dialog', { name: 'Create milestone invoice' });
    await expect(billingDialog).toBeVisible();

    await billingDialog.getByLabel(/^Income ledger/).click();
    await appPage.getByRole('option', { name: revenueLedger.name }).click();

    await expect(billingDialog.getByLabel('Pre-tax milestone value')).toHaveText(
      formatPaise(rupees(300_000)),
    );
    await expect(billingDialog.getByLabel('Pre-tax invoice subtotal')).toHaveText(
      formatPaise(rupees(300_000)),
    );
    await expect(billingDialog.getByLabel('Amount before GST')).toHaveText(
      formatPaise(rupees(300_000)),
    );
    await expect(billingDialog.getByLabel('CGST')).toHaveText(formatPaise(rupees(27_000)));
    await expect(billingDialog.getByLabel('SGST')).toHaveText(formatPaise(rupees(27_000)));
    await expect(billingDialog.getByLabel('Total GST')).toHaveText(formatPaise(rupees(54_000)));
    await expect(billingDialog.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(354_000)),
    );

    await billingDialog.getByLabel('Narration').fill('Ex 10 milestone 1 billing (25%)');
    await billingDialog.getByRole('button', { name: 'Create invoice' }).click();

    // 5. Verify Milestone draft invoice page.
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const invoiceId = appPage.url().split('/invoices/')[1]!;
    const invoiceHeading = await appPage.getByRole('heading', { level: 1 }).innerText();
    const invoiceNumber = invoiceHeading.match(/INV-\d+/)![0];

    await expect(appPage.getByLabel('Invoice status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Billing mode')).toHaveText('Milestone invoice');
    await expect(appPage.getByLabel('Milestone billing draft notice')).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(300_000)));
    await expect(appPage.getByLabel('Total GST')).toHaveText(formatPaise(rupees(54_000)));
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(354_000)),
    );

    const linesTable = appPage.getByRole('table', { name: 'Invoice lines' });
    await expect(linesTable).toContainText('Foundation & Plinth Completion');
    await expect(linesTable).toContainText(formatPaise(rupees(300_000)));

    const billedMilestonesTable = appPage.getByRole('table', {
      name: 'Billed contract milestones',
    });
    await expect(billedMilestonesTable).toContainText('Foundation & Plinth Completion');
    await expect(billedMilestonesTable).toContainText('25%');
    await expect(billedMilestonesTable).toContainText(formatPaise(rupees(300_000)));

    // Re-billing Milestone 1 returns 409.
    const doubleBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/milestone-invoices`,
      {
        data: {
          milestoneIds: [milestone1.id],
          incomeLedgerId: revenueLedger.id,
          taxRate: 18,
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(doubleBillRes.status()).toBe(409);

    // Edit invoice: customer, project, quantity, and rate are locked; narration edits cleanly.
    await appPage.getByRole('button', { name: 'Edit invoice' }).click();
    await expect(appPage.getByLabel('Customer')).toBeDisabled();
    await expect(appPage.getByLabel('Project')).toBeDisabled();
    await expect(appPage.getByLabel('Quantity for line 1')).toBeDisabled();
    await expect(appPage.getByLabel('Rate for line 1')).toBeDisabled();
    await appPage.getByLabel('Narration').fill('Ex 10 milestone 1 billing (verified)');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: invoiceNumber })).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(300_000)));

    // 6. Submit, approve, and post invoice -> confirm F5.09 profitability reflects ₹3,00,000 billed & ₹9,00,000 unbilled.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedInv = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;
    const approveInvRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedInv.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved milestone 1 claim' } },
    );
    expect(approveInvRes.status(), await approveInvRes.text()).toBe(200);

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

    // Return to ProjectPage -> verify F5.09 profitability & Milestone 1 status Billed (INV-...).
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    const profSection = appPage.getByRole('region', { name: 'Project profitability' });
    const profSummary = profSection.getByRole('table', { name: 'Project profitability summary' });
    await expect(
      profSummary
        .getByRole('row', { name: /^Billed revenue\s/ })
        .getByRole('cell')
        .nth(2),
    ).toHaveText(formatPaise(rupees(300_000)));
    await expect(
      profSummary
        .getByRole('row', { name: /^Unbilled contract\s/ })
        .getByRole('cell')
        .nth(2),
    ).toHaveText(formatPaise(rupees(900_000)));

    const sectionAfterPost = appPage.getByRole('region', {
      name: 'Milestones & progress claims',
    });
    await expect(sectionAfterPost.getByLabel('Billed milestones amount')).toHaveText(
      formatPaise(rupees(300_000)),
    );
    await expect(sectionAfterPost.getByLabel('Remaining unbilled contract')).toHaveText(
      formatPaise(rupees(900_000)),
    );
    const gridAfterPost = sectionAfterPost.getByRole('grid', { name: 'Milestones' });
    await expect(gridAfterPost).toContainText(`Billed (${invoiceNumber})`);
    await expect(
      gridAfterPost.getByRole('checkbox', {
        name: 'Foundation & Plinth Completion unavailable for billing',
      }),
    ).toBeDisabled();

    // 7. Approve Milestone 2 (30% = ₹3,60,000), generate draft invoice, submit & reject -> unlocks back to Approved!
    const approveM2Res = await approverApi.post(
      `/api/c/${company.id}/projects/${projectId}/milestones/${milestone2.id}/approve`,
    );
    expect(approveM2Res.status(), await approveM2Res.text()).toBe(200);

    await appPage.reload();
    const gridBeforeM2Bill = appPage
      .getByRole('region', { name: 'Milestones & progress claims' })
      .getByRole('grid', { name: 'Milestones' });
    await gridBeforeM2Bill
      .getByRole('checkbox', { name: 'Select Superstructure Completion' })
      .check();
    await appPage
      .getByRole('region', { name: 'Milestones & progress claims' })
      .getByRole('button', { name: 'Bill selected milestones' })
      .click();
    const secondDialog = appPage.getByRole('dialog', { name: 'Create milestone invoice' });
    await expect(secondDialog.getByLabel('Pre-tax milestone value')).toHaveText(
      formatPaise(rupees(360_000)),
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

    const rejectRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedSecond.approval!.id}/decisions`,
      { data: { decision: 'reject', comment: 'Attach slab curing inspection sheet first' } },
    );
    expect(rejectRes.status(), await rejectRes.text()).toBe(200);

    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage
        .getByRole('region', { name: 'Milestones & progress claims' })
        .getByRole('checkbox', { name: 'Select Superstructure Completion' }),
    ).toBeEnabled();

    await signOut(appPage);

    // 8. Closed project blocks new milestones.
    const closeRes = await ownerApi.post(`/api/c/${company.id}/projects/${projectId}/close`);
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const closedMilestoneRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectId}/milestones`,
      {
        data: {
          title: 'Post-close milestone',
          percentageBp: 1000,
        },
      },
    );
    expect(closedMilestoneRes.status()).toBe(400);
  });
});
