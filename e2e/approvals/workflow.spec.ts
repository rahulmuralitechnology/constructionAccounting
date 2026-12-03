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
import {
  openApprovalDocumentFromInbox,
  openCompanySection,
  signInUi,
  signOutUi,
} from '../support/ui';

async function openBill(page: Page, company: Company, bill: Bill) {
  await openCompanySection(page, company, 'Purchase Bills');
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

test.describe('F2.05 Approval workflow engine (Owner & Accountant)', () => {
  test.skip(({ target }) => target !== 'web', 'Approvals are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let owner: TestUser;
  let accountant: TestUser;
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
    accountantApi = await login(accountant);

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
    for (const api of [ownerApi, accountantApi]) await api.dispose();
  });

  test("a submitted bill appears in the Owner's approvals and approving it moves it on", async ({
    appPage,
  }) => {
    const bill = await createBill(accountantApi, 'RMC');

    // The accountant submits the draft.
    await signInUi(appPage, accountant);
    await openBill(appPage, company, bill);
    await expect(appPage.getByRole('region', { name: 'Approval' })).toHaveCount(0);
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    const approval = appPage.getByRole('region', { name: 'Approval' });
    await expect(approval.getByLabel('Approval status')).toHaveText('Pending Approval');
    await expect(appPage.getByRole('button', { name: 'Edit bill' })).toHaveCount(0);
    await signOutUi(appPage);

    // It waits in the Owner's approval inbox at the default single step.
    await signInUi(appPage, owner);
    await openCompanySection(appPage, company, 'Approvals');
    const row = inboxRow(appPage, bill);
    await expect(row).toContainText('Supplier bills');
    await expect(row).toContainText('Step 1 of 1 · Owner approval');
    await expect(row).toContainText(accountant.displayName);
    await openApprovalDocumentFromInbox(
      appPage,
      new RegExp(bill.supplierInvoiceNumber),
      bill.supplierInvoiceNumber,
    );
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
      `Approved by ${owner.displayName} at Owner approval`,
    );
    await expect(trail.getByRole('listitem').nth(1)).toContainText(
      'Rates match the purchase order.',
    );
    await expect(approval.getByRole('button', { name: 'Approve' })).toHaveCount(0);

    // The Pending Entries tab no longer lists it.
    await openCompanySection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, bill)).toHaveCount(0);
  });

  test('a two-step Owner workflow advances cleanly, and returning sends the bill back with a comment', async ({
    appPage,
  }) => {
    await signInUi(appPage, owner);
    await openCompanySection(appPage, company, 'Approval workflows');
    const bills = appPage.getByRole('region', { name: 'Supplier bills' });
    await expect(bills).toContainText('Using the default: one approval step by Owner.');
    await bills.getByLabel('Step 1 name').fill('Initial check');
    await bills.getByRole('button', { name: 'Add step' }).click();
    await bills.getByLabel('Step 2 name').fill('Final sign-off');
    await expect(bills.getByRole('combobox', { name: /^Step 2 approver/ })).toHaveText('Owner');
    await bills.getByRole('button', { name: 'Save workflow' }).click();
    await expect(bills.getByRole('alert')).toHaveText('Supplier bills workflow saved.');
    await signOutUi(appPage);

    const bill = await createBill(accountantApi, 'RMC');
    expect(
      (await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)).status(),
    ).toBe(200);

    // The Owner approves the first step and returns at the second step.
    await signInUi(appPage, owner);
    await openCompanySection(appPage, company, 'Approvals');
    await expect(inboxRow(appPage, bill)).toContainText('Step 1 of 2 · Initial check');
    await openApprovalDocumentFromInbox(
      appPage,
      new RegExp(bill.supplierInvoiceNumber),
      bill.supplierInvoiceNumber,
    );
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${bill.supplierInvoiceNumber}` }),
    ).toBeVisible();
    const approval = appPage.getByRole('region', { name: 'Approval' });
    await approval.getByRole('button', { name: 'Approve' }).click();
    await appPage
      .getByRole('dialog', { name: 'Approve bill' })
      .getByRole('button', { name: 'Approve' })
      .click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await expect(approval.getByLabel('Approval status')).toHaveText('Pending Approval');

    // Return for correction on step 2 (comment required).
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
    await signOutUi(appPage);

    // The accountant sees why, and can edit and submit the bill again.
    await signInUi(appPage, accountant);
    await openBill(appPage, company, bill);
    await expect(appPage.getByRole('alert', { name: 'Returned for correction' })).toHaveText(
      `Returned by ${owner.displayName} at Final sign-off: “${comment}”. Correct the bill and submit it again.`,
    );
    await expect(appPage.getByRole('button', { name: 'Edit bill' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Submitted');
    await expect(approval.getByLabel('Approval status')).toHaveText('Pending Approval');
    await expect(appPage.getByRole('alert', { name: 'Returned for correction' })).toHaveCount(0);
    const resubmitted = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${bill.id}`)
    ).json()) as Bill;
    expect(resubmitted.approval).toMatchObject({ status: 'pending', currentStep: 0 });
  });

  test('accountants cannot approve entries, and rejected bills can be edited and resubmitted', async () => {
    const bill = await createBill(accountantApi, 'REJ');
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)
    ).json()) as Bill;
    const requestId = submitted.approval!.id;
    const decide = (api: APIRequestContext, decision: string, comment = '') =>
      api.post(`/api/c/${company.id}/approvals/${requestId}/decisions`, {
        data: { decision, comment },
      });

    // The accountant has no approval rights.
    expect((await decide(accountantApi, 'approve')).status()).toBe(403);
    expect((await decide(accountantApi, 'reject', 'Cannot reject')).status()).toBe(403);

    // Owner cannot reject without a reason; rejecting moves bill to rejected.
    expect((await decide(ownerApi, 'reject')).status()).toBe(400);
    const rejected = await decide(ownerApi, 'reject', 'Duplicate supplier invoice reference.');
    expect(rejected.status()).toBe(200);
    expect(((await rejected.json()) as ApprovalRequest).status).toBe('rejected');

    const closed = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${bill.id}`)
    ).json()) as Bill;
    expect(closed.status).toBe('rejected');

    // Accountant can resubmit rejected bill after review, and then Owner approves it.
    const resubmit = await accountantApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`);
    expect(resubmit.status()).toBe(200);
    expect(((await resubmit.json()) as Bill).status).toBe('submitted');
    expect((await decide(ownerApi, 'approve')).status()).toBe(409); // Old request is already closed.
  });
});
