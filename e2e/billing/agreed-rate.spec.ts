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

test.describe('F5.12 — Agreed-rate billing (Ex 9)', () => {
  test.skip(({ target }) => target !== 'web', 'Agreed-rate billing is verified in the web app.');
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

    owner = createUser('f512-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Agreed Rate Billing');

    pm = createUser('f512-pm');
    grantCompany(pm.email, company.code, 'project_manager');
    accountant = createUser('f512-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('f512-approver');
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

    revenueLedger = await createLedger('Contract Progress Revenue', 'income');
    receivableLedger = await createLedger('Trade Receivables', 'asset');
    outputGstLedger = await createLedger('Output GST Payable', 'liability');

    const clientRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'CUS-EX9',
        name: 'Konkan Infrastructure Authority',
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

  test('verifies Ex 9: 40 units × ₹2,500 = ₹1,00,000 pre-tax + GST, blocks draft/non-billable/re-billing, posts to profitability, and releases on rejection', async ({
    appPage,
  }) => {
    // 1. Create project with client and assign PM.
    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: 'P-EX9',
        name: 'Sahyadri Retaining Wall Package',
        clientId: client.id,
        managerUserId: pmId,
        contractValuePaise: rupees(1_200_000),
        status: 'active',
        sites: [{ code: 'WALL-N', name: 'North Retaining Wall', status: 'active' }],
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    const createdProject = (await projRes.json()) as ProjectDetail;
    const projectId = createdProject.id;

    // 2. PM signs in, configures rate schedules (Units, Days, Hours), and records work entries.
    await signIn(appPage, pm);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sahyadri Retaining Wall Package' }),
    ).toBeVisible();

    const agreedRateSection = appPage.getByRole('region', {
      name: 'Agreed-rate schedules & billing',
    });
    await expect(agreedRateSection).toBeVisible();

    const addSchedule = async (itemName: string, unit: string, rate: string) => {
      await agreedRateSection.getByRole('button', { name: 'Add rate schedule' }).click();
      const dialog = appPage.getByRole('dialog', { name: 'Add rate schedule' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/^Item \/ activity name/).fill(itemName);
      await dialog.getByLabel(/^Unit/).fill(unit);
      await dialog.getByLabel(/^Agreed rate/).fill(rate);
      await dialog.getByLabel('Default income ledger').click();
      await appPage.getByRole('option', { name: revenueLedger.name }).click();
      await dialog.getByRole('button', { name: 'Add schedule' }).click();
      await expect(dialog).toBeHidden();
    };

    await addSchedule('Retaining Wall Masonry', 'Units', '2500');
    await addSchedule('Site Supervision', 'Days', '4000');
    await addSchedule('Dewatering Pump Operation', 'Hours', '500');

    const schedulesTable = agreedRateSection.getByRole('table', { name: 'Rate schedules' });
    await expect(schedulesTable).toContainText('Retaining Wall Masonry');
    await expect(schedulesTable).toContainText(formatPaise(rupees(2_500)));
    await expect(schedulesTable).toContainText('Site Supervision');
    await expect(schedulesTable).toContainText('Dewatering Pump Operation');

    const recordWork = async (
      scheduleOption: RegExp,
      quantity: string,
      description: string,
      billable: boolean,
    ) => {
      await agreedRateSection.getByRole('button', { name: 'Record work' }).click();
      const dialog = appPage.getByRole('dialog', { name: 'Record work entry' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel(/^Rate schedule/).click();
      await appPage.getByRole('option', { name: scheduleOption }).click();
      await dialog.getByLabel(/^Quantity/).fill(quantity);
      await dialog.getByLabel('Description').fill(description);
      if (!billable) {
        await dialog.getByLabel('Billable to client').uncheck();
      }
      await dialog.getByRole('button', { name: 'Save work entry' }).click();
      await expect(dialog).toBeHidden();
    };

    // Ex 9 entry: 40 units × ₹2,500 = ₹1,00,000.00
    await recordWork(/Retaining Wall Masonry/, '40', 'Chainage 0+000 to 0+200 masonry', true);
    // Non-billable entry: 3 days × ₹4,000 = ₹12,000.00 (excluded from billing even after approval)
    await recordWork(/Site Supervision/, '3', 'Internal QA snag rectification', false);
    // Secondary billable entry: 10 hours × ₹500 = ₹5,000.00 (for rejection unlock verification)
    await recordWork(/Dewatering Pump Operation/, '10', 'Monsoon trench dewatering', true);

    const workGrid = agreedRateSection.getByRole('grid', { name: 'Work entries' });
    await expect(workGrid).toContainText('Retaining Wall Masonry');
    await expect(workGrid).toContainText(formatPaise(rupees(100_000)));
    await expect(workGrid).toContainText('Non-billable');
    await expect(workGrid).toContainText('Draft');

    await signOut(appPage);

    // 3. Approver signs in and approves the 3 draft entries via UI.
    await signIn(appPage, approver);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sahyadri Retaining Wall Package' }),
    ).toBeVisible();

    await appPage
      .getByRole('button', { name: 'Approve Retaining Wall Masonry (40 Units)' })
      .click();
    await expect(
      appPage.getByRole('button', { name: 'Approve Retaining Wall Masonry (40 Units)' }),
    ).toBeHidden();

    await appPage.getByRole('button', { name: 'Approve Site Supervision (3 Days)' }).click();
    await expect(
      appPage.getByRole('button', { name: 'Approve Site Supervision (3 Days)' }),
    ).toBeHidden();

    await appPage
      .getByRole('button', { name: 'Approve Dewatering Pump Operation (10 Hours)' })
      .click();
    await expect(
      appPage.getByRole('button', { name: 'Approve Dewatering Pump Operation (10 Hours)' }),
    ).toBeHidden();

    await signOut(appPage);

    // 4. Seed one Draft billable entry via API so we also verify Draft cannot be selected in UI.
    const latestProj = (await (
      await ownerApi.get(`/api/c/${company.id}/projects/${projectId}`)
    ).json()) as ProjectDetail;
    const masonrySchedule = latestProj.rateSchedules!.find(
      (s) => s.itemName === 'Retaining Wall Masonry',
    )!;
    const draftEntryRes = await pmApi.post(
      `/api/c/${company.id}/projects/${projectId}/work-entries`,
      {
        data: {
          rateScheduleId: masonrySchedule.id,
          workDate: txDate,
          quantityMilli: 5_000,
          description: 'Unapproved pending measurement',
          isBillable: true,
        },
      },
    );
    expect(draftEntryRes.status(), await draftEntryRes.text()).toBe(201);

    const refreshedProj = (await draftEntryRes.json()) as ProjectDetail;
    const masonryEntry = refreshedProj.workEntries!.find(
      (e) => e.itemName === 'Retaining Wall Masonry' && e.status === 'approved',
    )!;
    const nonBillableEntry = refreshedProj.workEntries!.find(
      (e) => e.itemName === 'Site Supervision',
    )!;
    const draftEntry = refreshedProj.workEntries!.find((e) => e.status === 'draft')!;

    // 5. Accountant signs in, verifies Draft & Non-billable entries are NEVER selectable,
    //    and bills the 40-unit approved entry (40 × ₹2,500 = ₹1,00,000 pre-tax + 18% GST = ₹1,18,000).
    await signIn(appPage, accountant);
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Sahyadri Retaining Wall Package' }),
    ).toBeVisible();

    const acctSection = appPage.getByRole('region', {
      name: 'Agreed-rate schedules & billing',
    });

    // Draft entry checkbox is disabled
    await expect(
      acctSection.getByRole('checkbox', {
        name: 'Retaining Wall Masonry (5 Units) unavailable for billing',
      }),
    ).toBeDisabled();

    // Non-billable approved entry checkbox is disabled (F5.14 safety)
    await expect(
      acctSection.getByRole('checkbox', {
        name: 'Site Supervision (3 Days) unavailable for billing',
      }),
    ).toBeDisabled();

    // API also rejects billing Draft or Non-billable entries
    const draftBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/agreed-rate-invoices`,
      {
        data: {
          workEntryIds: [draftEntry.id],
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(draftBillRes.status()).toBe(409);

    const nbBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/agreed-rate-invoices`,
      {
        data: {
          workEntryIds: [nonBillableEntry.id],
          invoiceDate: txDate,
          dueDate: txDate,
        },
      },
    );
    expect(nbBillRes.status()).toBe(400);

    // Select approved 40-unit entry and create agreed-rate invoice
    await acctSection
      .getByRole('checkbox', { name: 'Select Retaining Wall Masonry (40 Units)' })
      .check();
    await expect(acctSection.getByLabel('Selected agreed-rate subtotal')).toHaveText(
      formatPaise(rupees(100_000)),
    );

    await acctSection.getByRole('button', { name: 'Create agreed-rate invoice' }).click();
    const billingDialog = appPage.getByRole('dialog', { name: 'Create agreed-rate invoice' });
    await expect(billingDialog).toBeVisible();
    await expect(billingDialog.getByLabel('Pre-tax work value')).toHaveText(
      formatPaise(rupees(100_000)),
    );
    await expect(billingDialog.getByLabel('Pre-tax invoice subtotal')).toHaveText(
      formatPaise(rupees(100_000)),
    );
    await expect(billingDialog.getByLabel('Amount before GST')).toHaveText(
      formatPaise(rupees(100_000)),
    );
    await expect(billingDialog.getByLabel('CGST')).toHaveText(formatPaise(rupees(9_000)));
    await expect(billingDialog.getByLabel('SGST')).toHaveText(formatPaise(rupees(9_000)));
    await expect(billingDialog.getByLabel('Total GST')).toHaveText(formatPaise(rupees(18_000)));
    await expect(billingDialog.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(118_000)),
    );

    await billingDialog.getByLabel('Narration').fill('Ex 9 agreed-rate masonry billing');
    await billingDialog.getByRole('button', { name: 'Create invoice' }).click();

    // 6. Verify draft invoice page.
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const invoiceId = appPage.url().split('/invoices/')[1]!;
    const invoiceHeading = await appPage.getByRole('heading', { level: 1 }).innerText();
    const invoiceNumber = invoiceHeading.match(/INV-\d+/)![0];

    await expect(appPage.getByLabel('Invoice status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Billing mode')).toHaveText('Agreed-rate invoice');
    await expect(appPage.getByLabel('Agreed-rate billing draft notice')).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(100_000)));
    await expect(appPage.getByLabel('Total GST')).toHaveText(formatPaise(rupees(18_000)));
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(rupees(118_000)),
    );

    const linesTable = appPage.getByRole('table', { name: 'Invoice lines' });
    await expect(linesTable).toContainText('Retaining Wall Masonry');
    await expect(linesTable).toContainText('40');
    await expect(linesTable).toContainText(formatPaise(rupees(2_500)));
    await expect(linesTable).toContainText(formatPaise(rupees(100_000)));

    const billedEntriesTable = appPage.getByRole('table', {
      name: 'Billed agreed-rate work entries',
    });
    await expect(billedEntriesTable).toContainText('40 Units');
    await expect(billedEntriesTable).toContainText(formatPaise(rupees(100_000)));

    // Verify double-billing returns 409
    const doubleBillRes = await accountantApi.post(
      `/api/c/${company.id}/projects/${projectId}/agreed-rate-invoices`,
      {
        data: {
          workEntryIds: [masonryEntry.id],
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
    await appPage.getByLabel('Narration').fill('Ex 9 agreed-rate masonry billing (verified)');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: invoiceNumber })).toBeVisible();
    await expect(appPage.getByLabel('Amount before GST')).toHaveText(formatPaise(rupees(100_000)));

    // 7. Submit, approve, and post invoice -> confirm F5.09 profitability reflects ₹1,00,000.00 revenue.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedInv = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;
    const approveInvRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedInv.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved agreed-rate progress claim' } },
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

    // Return to Project -> verify profitability reflects ₹1,00,000.00 and 40-unit entry shows Billed (INV-...)
    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    const profSection = appPage.getByRole('region', { name: 'Project profitability' });
    await expect(profSection).toContainText(formatPaise(rupees(100_000)));

    const gridAfterPost = appPage
      .getByRole('region', { name: 'Agreed-rate schedules & billing' })
      .getByRole('grid', { name: 'Work entries' });
    await expect(gridAfterPost).toContainText(`Billed (${invoiceNumber})`);
    await expect(
      gridAfterPost.getByRole('checkbox', {
        name: 'Retaining Wall Masonry (40 Units) unavailable for billing',
      }),
    ).toBeDisabled();

    // 8. Bill the 10-hour entry, submit, reject -> verify entry unlocks back to Approved.
    await gridAfterPost
      .getByRole('checkbox', { name: 'Select Dewatering Pump Operation (10 Hours)' })
      .check();
    await appPage
      .getByRole('region', { name: 'Agreed-rate schedules & billing' })
      .getByRole('button', { name: 'Create agreed-rate invoice' })
      .click();
    const secondBillingDialog = appPage.getByRole('dialog', { name: 'Create agreed-rate invoice' });
    await expect(secondBillingDialog.getByLabel('Pre-tax work value')).toHaveText(
      formatPaise(rupees(5_000)),
    );
    await secondBillingDialog.getByRole('button', { name: 'Create invoice' }).click();
    await expect(appPage).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
    const secondInvoiceId = appPage.url().split('/invoices/')[1]!;

    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submittedSecond = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${secondInvoiceId}`)
    ).json()) as Invoice;

    const rejectRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedSecond.approval!.id}/decisions`,
      { data: { decision: 'reject', comment: 'Need log sheet copy first' } },
    );
    expect(rejectRes.status(), await rejectRes.text()).toBe(200);

    await appPage.goto(`/c/${company.id}/projects/${projectId}`);
    await expect(
      appPage
        .getByRole('region', { name: 'Agreed-rate schedules & billing' })
        .getByRole('checkbox', { name: 'Select Dewatering Pump Operation (10 Hours)' }),
    ).toBeEnabled();

    await signOut(appPage);

    // 9. Closed project blocks new work entries.
    const closeRes = await ownerApi.post(`/api/c/${company.id}/projects/${projectId}/close`);
    expect(closeRes.status(), await closeRes.text()).toBe(200);
    const closedEntryRes = await ownerApi.post(
      `/api/c/${company.id}/projects/${projectId}/work-entries`,
      {
        data: {
          rateScheduleId: masonrySchedule.id,
          workDate: txDate,
          quantityMilli: 1_000,
        },
      },
    );
    expect(closedEntryRes.status()).toBe(400);
  });
});
