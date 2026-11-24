import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  type ApprovalRequest,
  type Bill,
  type Company,
  type Ledger,
  type Party,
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

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
}

async function openSection(page: Page, company: Company, section: string, heading = section) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

async function openBill(page: Page, company: Company, bill: Bill) {
  await openSection(page, company, 'Supplier bills');
  await page
    .getByRole('grid', { name: 'Bills' })
    .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
  ).toBeVisible();
}

const inboxRow = (page: Page, bill: Bill) =>
  page
    .getByRole('grid', { name: 'Approval inbox' })
    .getByRole('row', { name: new RegExp(bill.supplierInvoiceNumber) });

test.describe('F2.05 Approval workflow engine', () => {
  test.skip(({ target }) => target !== 'web', 'Approvals are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let adminApi: APIRequestContext;
  let company: Company;
  let owner: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let admin: TestUser;
  let supplier: Party;
  let ledger: Ledger;

  const createBill = async (api: APIRequestContext, label: string) => {
    const response = await api.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: `${label}-${randomDigits(5)}`,
        invoiceDate: '2026-10-10',
        dueDate: '2026-10-25',
        narration: '',
        lines: [
          {
            description: 'Ready-mix concrete M25 (cubic metres)',
            ledgerId: ledger.id,
            quantityMilli: 12_000,
            ratePaise: 520_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(response.status()).toBe(201);
    return (await response.json()) as Bill;
  };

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
    owner = createUser('appr-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Approvals');
    accountant = createUser('appr-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('appr-approver');
    grantCompany(approver.email, company.code, 'approver');
    admin = createUser('appr-admin');
    grantCompany(admin.email, company.code, 'company_admin');
    accountantApi = await login(accountant);
    approverApi = await login(approver);
    adminApi = await login(admin);

    const ledgerResponse = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `Concrete purchases ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(ledgerResponse.status()).toBe(201);
    ledger = (await ledgerResponse.json()) as Ledger;
    const party = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...EMPTY_PARTY, code: 'SUP-RMC', name: 'Pune Ready Mix', type: 'supplier' },
    });
    expect(party.status()).toBe(201);
    supplier = (await party.json()) as Party;
  });

  test.afterAll(async () => {
    for (const api of [ownerApi, accountantApi, approverApi, adminApi]) await api.dispose();
  });

  test("a submitted bill appears in the approver's inbox and approving it moves it on", async ({
    appPage,
  }) => {
    const bill = await createBill(accountantApi, 'RMC');

    // The accountant submits the draft.
    await signIn(appPage, accountant);
    await openBill(appPage, company, bill);
    await expect(appPage.getByRole('region', { name: 'Approval' })).toHaveCount(0);
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    const approval = appPage.getByRole('region', { name: 'Approval' });
    await expect(approval.getByLabel('Approval status')).toHaveText('Awaiting approval');
    await expect(appPage.getByRole('button', { name: 'Edit bill' })).toHaveCount(0);
    await expect(sideNav(appPage).getByRole('link', { name: 'Approvals' })).toHaveCount(0);
    await signOut(appPage);

    // It waits in the approver's inbox at the default single step.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const row = inboxRow(appPage, bill);
    await expect(row).toContainText('Supplier bills');
    await expect(row).toContainText('Step 1 of 1 · Approval');
    await expect(row).toContainText(accountant.displayName);
    await row.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
    ).toBeVisible();

    await approval.getByRole('button', { name: 'Approve' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Approve bill' });
    await dialog.getByLabel('Comment').fill('Rates match the purchase order.');
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByText('Approved.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await expect(approval.getByLabel('Approval status')).toHaveText('Approved');
    const trail = approval.getByRole('list', { name: 'Approval trail' });
    await expect(trail.getByRole('listitem')).toHaveCount(2);
    await expect(trail.getByRole('listitem').nth(0)).toContainText(
      `Submitted by ${accountant.displayName}`,
    );
    await expect(trail.getByRole('listitem').nth(1)).toContainText(
      `Approved by ${approver.displayName} at Approval`,
    );
    await expect(trail.getByRole('listitem').nth(1)).toContainText(
      'Rates match the purchase order.',
    );
    await expect(approval.getByRole('button', { name: 'Approve' })).toHaveCount(0);

    // The inbox no longer lists it.
    await openSection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, bill)).toHaveCount(0);
  });

  test('a two-step workflow moves the bill on, and returning it sends it back with the comment', async ({
    appPage,
  }) => {
    // The owner sets up site approval followed by finance approval for bills.
    await signIn(appPage, owner);
    await openSection(appPage, company, 'Approval workflows');
    const bills = appPage.getByRole('region', { name: 'Supplier bills' });
    await expect(bills).toContainText('Using the default: one approval step by an Approver.');
    await bills.getByLabel('Step 1 name').fill('Site approval');
    await bills.getByRole('button', { name: 'Add step' }).click();
    await bills.getByLabel('Step 2 name').fill('Finance approval');
    await expect(bills.getByRole('combobox', { name: /^Step 2 approver/ })).toHaveText(
      'Company Administrator',
    );
    await bills.getByRole('button', { name: 'Save workflow' }).click();
    await expect(bills.getByRole('alert')).toHaveText('Supplier bills workflow saved.');
    await signOut(appPage);

    const bill = await createBill(accountantApi, 'RMC');
    expect(
      (await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)).status(),
    ).toBe(200);

    // The approver decides the first step.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, bill)).toContainText('Step 1 of 2 · Site approval');
    await inboxRow(appPage, bill).click();
    const approval = appPage.getByRole('region', { name: 'Approval' });
    await approval.getByRole('button', { name: 'Approve' }).click();
    await appPage
      .getByRole('dialog', { name: 'Approve bill' })
      .getByRole('button', { name: 'Approve' })
      .click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await expect(approval.getByLabel('Approval status')).toHaveText('Awaiting approval');
    await expect(approval).toContainText(
      'The Finance approval step is for the Company Administrator role.',
    );
    await openSection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, bill)).toHaveCount(0);
    await signOut(appPage);

    // The company administrator returns it at the finance step; a comment is required.
    await signIn(appPage, admin);
    await openSection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, bill)).toContainText('Step 2 of 2 · Finance approval');
    await inboxRow(appPage, bill).click();
    await approval.getByRole('button', { name: 'Return for correction' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Return bill for correction' });
    await dialog.getByRole('button', { name: 'Return' }).click();
    await expect(dialog).toContainText('Say what needs to be corrected.');
    const comment = 'The GSTIN on the invoice does not match the supplier.';
    await dialog.getByLabel('Comment').fill(comment);
    await dialog.getByRole('button', { name: 'Return' }).click();
    await expect(
      appPage.getByText(`Returned to ${accountant.displayName} for correction.`),
    ).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');
    await expect(approval.getByLabel('Approval status')).toHaveText('Returned for correction');
    await signOut(appPage);

    // The accountant sees why, and can correct and submit the bill again.
    await signIn(appPage, accountant);
    await openBill(appPage, company, bill);
    await expect(appPage.getByRole('alert', { name: 'Returned for correction' })).toHaveText(
      `Returned by ${admin.displayName} at Finance approval: “${comment}”. Correct the bill and submit it again.`,
    );
    await expect(appPage.getByRole('button', { name: 'Edit bill' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await expect(approval.getByLabel('Approval status')).toHaveText('Awaiting approval');
    await expect(appPage.getByRole('alert', { name: 'Returned for correction' })).toHaveCount(0);
    const resubmitted = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${bill.id}`)
    ).json()) as Bill;
    expect(resubmitted.approval).toMatchObject({ status: 'pending', currentStep: 0 });
  });

  test('approvers act only on their own step, never on what they submitted, and rejection closes the bill', async () => {
    // The company administrator enters and submits a bill.
    const bill = await createBill(adminApi, 'ADM');
    const submitted = (await (
      await adminApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)
    ).json()) as Bill;
    const requestId = submitted.approval!.id;
    const decide = (api: APIRequestContext, decision: string, comment = '') =>
      api.post(`/api/c/${company.id}/approvals/${requestId}/decisions`, {
        data: { decision, comment },
      });

    // The accountant has no approval rights, and the finance step is not the approver's.
    expect((await decide(accountantApi, 'approve')).status()).toBe(403);
    expect((await decide(approverApi, 'approve')).status()).toBe(200);
    const notTheirStep = await decide(approverApi, 'approve');
    expect(notTheirStep.status()).toBe(403);
    expect(await notTheirStep.json()).toMatchObject({
      message: 'The Finance approval step is for the Company Administrator role.',
    });

    // The administrator holds the finance role but submitted the bill.
    const ownBill = await decide(adminApi, 'approve');
    expect(ownBill.status()).toBe(403);
    expect(await ownBill.json()).toMatchObject({
      message: 'You submitted this bill, so another user must approve it.',
    });

    // The group owner rejects it; a reason is required and the bill is closed.
    expect((await decide(ownerApi, 'reject')).status()).toBe(400);
    const rejected = await decide(ownerApi, 'reject', 'Duplicate of an invoice already paid.');
    expect(rejected.status()).toBe(200);
    expect(((await rejected.json()) as ApprovalRequest).status).toBe('rejected');
    const closed = (await (
      await adminApi.get(`/api/c/${company.id}/bills/${bill.id}`)
    ).json()) as Bill;
    expect(closed.status).toBe('rejected');
    expect((await adminApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)).status()).toBe(
      409,
    );
    expect((await decide(ownerApi, 'approve')).status()).toBe(409);
  });
});
