import type { APIRequestContext } from '@playwright/test';
import {
  todayInIndia,
  type Company,
  type EditRequest,
  type Ledger,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanyCard, openCompanySection, signInUi, signOutUi } from '../support/ui';

async function loginApi(
  requestFactory: { newContext: (opts: { baseURL: string; ignoreHTTPSErrors: boolean }) => Promise<APIRequestContext> },
  user: TestUser,
) {
  const api = await requestFactory.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const res = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return api;
}

test.describe('Two-Role RBAC (Owner & Accountant) and Approval / Edit Request Workflows', () => {
  test.skip(({ target }) => target !== 'web', 'Verified in web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountantA: TestUser;
  let outsiderAccountant: TestUser;
  let ownerApi: APIRequestContext;
  let accountantAApi: APIRequestContext;
  let companyA: Company;
  let companyB: Company;
  let cashLedgerA: Ledger;
  let expenseLedgerA: Ledger;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('rbac2-owner', { owner: true });
    ownerApi = await loginApi(playwright.request, owner);

    companyA = await createCompanyViaApi(ownerApi, 'Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Beta');

    accountantA = createUser('rbac2-acct-a');
    grantCompany(accountantA.email, companyA.code, 'accountant');
    accountantAApi = await loginApi(playwright.request, accountantA);

    outsiderAccountant = createUser('rbac2-acct-b');
    grantCompany(outsiderAccountant.email, companyB.code, 'accountant');

    const ledgersRes = await ownerApi.get(`/api/c/${companyA.id}/ledgers?balances=false`);
    expect(ledgersRes.ok()).toBe(true);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    cashLedgerA = ledgers.find((l) => l.name === 'Cash') ?? ledgers.find((l) => l.nature === 'asset')!;
    expenseLedgerA =
      ledgers.find((l) => l.name === 'Material Purchases') ??
      ledgers.find((l) => l.nature === 'expense')!;
    expect(cashLedgerA).toBeTruthy();
    expect(expenseLedgerA).toBeTruthy();
  });

  test.afterAll(async () => {
    await ownerApi?.dispose();
    await accountantAApi?.dispose();
  });

  test('enforces strictly two roles (Owner and Accountant) in UI and API', async ({ appPage }) => {
    // 1. Removed roles are rejected by invitation and membership APIs.
    for (const removedRole of ['company_admin', 'approver', 'project_manager', 'cashier', 'auditor']) {
      const inviteRes = await ownerApi.post('/api/users/invitations', {
        data: {
          email: `invalid-${removedRole}-${randomDigits(5)}@saams.test`,
          displayName: 'Invalid Role User',
          companyId: companyA.id,
          role: removedRole,
        },
      });
      expect(inviteRes.status(), `Expected 400 for role ${removedRole}`).toBe(400);
    }

    // 2. Invite User dialog in UI exposes ONLY Accountant as company role.
    await signInUi(appPage, owner);
    await appPage.getByRole('button', { name: 'Users', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Invite user' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Invite user' });
    await dialog.getByRole('combobox', { name: /^Role/ }).click();
    const options = appPage.getByRole('option');
    await expect(options).toHaveCount(1);
    await expect(options.first()).toHaveText('Accountant');
    await appPage.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });

  test('enforces strict company-level isolation and Owner-only admin endpoints for Accountants', async ({
    appPage,
  }) => {
    // Accountant A cannot access Company B API routes, Owner approvals, or User management.
    for (const deniedUrl of [
      `/api/c/${companyB.id}/vouchers`,
      `/api/c/${companyB.id}/bills`,
      `/api/c/${companyB.id}/invoices`,
      `/api/c/${companyB.id}/approvals`,
      `/api/c/${companyB.id}/profit-and-loss?from=${todayInIndia()}&to=${todayInIndia()}`,
      '/api/owner/approvals',
      '/api/users',
    ]) {
      const res = await accountantAApi.get(deniedUrl);
      expect(res.status(), `Expected 403 for ${deniedUrl}`).toBe(403);
    }

    // Accountant A cannot access Company B via direct URL in browser.
    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyB.id}/vouchers`);
    await expect(appPage.getByText(companyB.legalName)).toHaveCount(0);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Money In / Out & Journals' }),
    ).toHaveCount(0);

    // Accountant A retains full operational access in Company A.
    await appPage.goto(`/c/${companyA.id}/vouchers`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Money In / Out & Journals' }),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'New voucher' })).toBeVisible();
  });

  test('enforces complete entry approval lifecycle (draft -> submit -> reject -> edit & resubmit -> approve)', async ({
    appPage,
  }) => {
    const today = todayInIndia();
    const draftNarration = `Cement freight ${randomDigits(4)}`;

    // 1. Accountant creates a draft journal voucher via API.
    const createRes = await accountantAApi.post(`/api/c/${companyA.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration: draftNarration,
        lines: [
          { ledgerId: expenseLedgerA.id, debitPaise: 500_000, creditPaise: 0 },
          { ledgerId: cashLedgerA.id, debitPaise: 0, creditPaise: 500_000 },
        ],
      },
    });
    expect(createRes.status(), await createRes.text()).toBe(201);
    const draftVoucher = (await createRes.json()) as Voucher;

    // 2. Accountant CANNOT post draft directly via API (403) and UI shows Submit, not Post.
    const directPostRes = await accountantAApi.post(
      `/api/c/${companyA.id}/vouchers/${draftVoucher.id}/post`,
    );
    expect(directPostRes.status()).toBe(403);

    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Post voucher' })).toHaveCount(0);

    // 3. Accountant submits voucher for Owner approval.
    await appPage.getByRole('button', { name: 'Submit for approval' }).first().click();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Submitted');
    await expect(appPage.getByLabel('Approval status')).toHaveText('Pending Approval');

    // Accountant cannot approve their submitted voucher via API or UI.
    const loadedSubmitted = (await (
      await accountantAApi.get(`/api/c/${companyA.id}/vouchers/${draftVoucher.id}`)
    ).json()) as Voucher;
    const reqId = loadedSubmitted.approval!.id;
    const acctApproveRes = await accountantAApi.post(
      `/api/c/${companyA.id}/approvals/${reqId}/decisions`,
      { data: { decision: 'approve', comment: 'Self approve attempt' } },
    );
    expect(acctApproveRes.status()).toBe(403);

    await signOutUi(appPage);

    // 4. Owner sees entry in cross-company Owner Approvals and company Approvals, then rejects it.
    await signInUi(appPage, owner);
    await appPage.goto('/owner-approvals');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Owner approvals' })).toBeVisible();
    await expect(appPage.getByText(draftNarration)).toBeVisible();

    await appPage.goto(`/c/${companyA.id}/approvals`);
    const gridRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row')
      .filter({ hasText: draftNarration });
    await expect(gridRow).toBeVisible();
    await gridRow.click();

    const drawer = appPage.getByRole('region', { name: 'Approval review drawer' });
    await expect(drawer).toBeVisible();
    await drawer.getByLabel('Review comment').fill('Attach weighbridge slip ref before approval');
    await drawer.getByRole('button', { name: 'Reject' }).click();
    await expect(appPage.getByText(/Rejected/)).toBeVisible();
    await signOutUi(appPage);

    // 5. Accountant sees rejection reason, edits rejected voucher, and resubmits.
    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Rejected');
    await expect(
      appPage.getByText('Attach weighbridge slip ref before approval').first(),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Edit draft' }).click();
    await expect(appPage).toHaveURL(/\/edit$/);
    const updatedNarration = `${draftNarration} - Slip #WB-99`;
    await appPage.getByRole('textbox', { name: 'Narration' }).fill(updatedNarration);
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/vouchers/${draftVoucher.id}$`));
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Draft');

    await appPage.getByRole('button', { name: 'Submit for approval' }).first().click();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Submitted');
    await signOutUi(appPage);

    // 6. Owner approves the resubmitted voucher; verify it moves to Approved and is locked.
    await signInUi(appPage, owner);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await approvalRegion.getByRole('button', { name: 'Approve' }).click();
    const approveDialog = appPage.getByRole('dialog', { name: 'Approve voucher' });
    await approveDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Approved');
    await signOutUi(appPage);

    // 7. Verify Accountant CANNOT directly edit or delete the approved voucher.
    const directEditRes = await accountantAApi.put(
      `/api/c/${companyA.id}/vouchers/${draftVoucher.id}`,
      {
        data: {
          type: 'journal',
          voucherDate: today,
          narration: 'Unauthorized edit',
          lines: [
            { ledgerId: expenseLedgerA.id, debitPaise: 500_000, creditPaise: 0 },
            { ledgerId: cashLedgerA.id, debitPaise: 0, creditPaise: 500_000 },
          ],
        },
      },
    );
    expect(directEditRes.status()).toBe(409);
    const directDelRes = await accountantAApi.delete(
      `/api/c/${companyA.id}/vouchers/${draftVoucher.id}`,
    );
    expect(directDelRes.status()).toBe(409);

    // 8. Accountant submits an Edit Request on the approved voucher.
    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByRole('button', { name: 'Edit draft' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Delete draft' })).toHaveCount(0);
    await appPage.getByRole('button', { name: 'Request edit' }).click();
    const reqDialog = appPage.getByRole('dialog', { name: /Request edit/ });
    await reqDialog.getByLabel(/^Reason for edit/).fill('Correct amount after final invoice check');
    await reqDialog.getByLabel(/^Requested changes/).fill('Change amount from 5,000 to 6,000');
    await reqDialog.getByRole('button', { name: 'Submit edit request' }).click();
    await expect(appPage.getByText(/pending Owner approval/)).toBeVisible();

    // Accountant cannot approve their own edit request via API.
    const editListRes = await accountantAApi.get(
      `/api/c/${companyA.id}/edit-requests?documentType=journal&documentId=${draftVoucher.id}`,
    );
    const editReqs = (await editListRes.json()) as EditRequest[];
    expect(editReqs).toHaveLength(1);
    const acctDecideEdit = await accountantAApi.post(
      `/api/c/${companyA.id}/edit-requests/${editReqs[0]!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Bypass attempt' } },
    );
    expect(acctDecideEdit.status()).toBe(403);
    await signOutUi(appPage);

    // 9. Owner opens Owner Approvals -> Pending Edit Requests -> Approves edit request (unlocks to Draft).
    await signInUi(appPage, owner);
    await appPage.goto('/owner-approvals?tab=edit-requests');
    await expect(appPage.getByText('Correct amount after final invoice check').first()).toBeVisible();
    await appPage.getByRole('button', { name: 'Approve edit request' }).first().click();
    await appPage.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
    await expect(appPage.getByText(/Updated edit request/)).toBeVisible();
    await signOutUi(appPage);

    // 10. Accountant edits unlocked entry -> submits -> Edit Request marked Completed -> Owner approves & posts.
    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Draft');
    await appPage.getByRole('button', { name: 'Edit draft' }).click();
    await expect(appPage).toHaveURL(/\/edit$/);
    await appPage.getByRole('textbox', { name: 'Narration' }).fill(`${updatedNarration} (Edited)`);
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/vouchers/${draftVoucher.id}$`));
    await appPage.getByRole('button', { name: 'Submit for approval' }).first().click();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Submitted');

    const completedEdits = (await (
      await accountantAApi.get(
        `/api/c/${companyA.id}/edit-requests?documentType=journal&documentId=${draftVoucher.id}`,
      )
    ).json()) as EditRequest[];
    expect(completedEdits[0]!.status).toBe('completed');
    await signOutUi(appPage);

    // Owner approves and posts the updated voucher.
    const latestReq = (
      (await (
        await ownerApi.get(`/api/c/${companyA.id}/vouchers/${draftVoucher.id}`)
      ).json()) as Voucher
    ).approval!.id;
    expect(
      (
        await ownerApi.post(`/api/c/${companyA.id}/approvals/${latestReq}/decisions`, {
          data: { decision: 'approve', comment: 'Verified edit' },
        })
      ).status(),
    ).toBe(200);
    expect(
      (await ownerApi.post(`/api/c/${companyA.id}/vouchers/${draftVoucher.id}/post`)).status(),
    ).toBe(200);

    // 11. On Posted voucher: Accountant direct reverse blocked (403) until Owner approves an edit request!
    const directReverseRes = await accountantAApi.post(
      `/api/c/${companyA.id}/vouchers/${draftVoucher.id}/reverse`,
      { data: { reversalDate: today, reason: 'Direct reverse attempt' } },
    );
    expect(directReverseRes.status()).toBe(403);

    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
    await expect(appPage.getByRole('button', { name: 'Cancel & Fix Entry' })).toHaveCount(0);

    // Request edit on posted voucher.
    await appPage.getByRole('button', { name: 'Request edit' }).click();
    const postedReqDialog = appPage.getByRole('dialog', { name: /Request edit/ });
    await postedReqDialog.getByLabel(/^Reason for edit/).fill('Reclassify ledger on posted voucher');
    await postedReqDialog.getByLabel(/^Requested changes/).fill('Reverse and re-enter under Freight');
    await postedReqDialog.getByRole('button', { name: 'Submit edit request' }).click();
    await expect(appPage.getByText(/pending Owner approval/)).toBeVisible();
    await signOutUi(appPage);

    // Owner approves posted voucher edit request via company Approvals -> Edit Requests tab.
    await signInUi(appPage, owner);
    await appPage.goto(`/c/${companyA.id}/approvals?tab=edit-requests`);
    await expect(appPage.getByText('Reclassify ledger on posted voucher').first()).toBeVisible();
    await appPage.getByRole('button', { name: 'Approve edit request' }).first().click();
    await appPage
      .getByRole('dialog', { name: 'Approve edit request?' })
      .getByRole('button', { name: 'Approve edit request' })
      .click();
    await expect(appPage.getByText(/Approved edit request/)).toBeVisible();
    await signOutUi(appPage);

    // Accountant now has Cancel & Fix Entry unlocked on the posted voucher!
    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByRole('button', { name: 'Cancel & Fix Entry' })).toBeVisible();

    // Reverse via API (same as Cancel & Fix Entry action) and verify edit request completes.
    const unlockedReverse = await accountantAApi.post(
      `/api/c/${companyA.id}/vouchers/${draftVoucher.id}/reverse`,
      { data: { reversalDate: today, reason: 'Approved reclassification' } },
    );
    expect(unlockedReverse.status(), await unlockedReverse.text()).toBe(201);

    // Check history tabs on /c/:companyId/approvals.
    await openCompanyCard(appPage, companyA);
    await openCompanySection(appPage, companyA, 'Approvals');
    await appPage.getByRole('tab', { name: /^Approved/ }).click();
    await expect(appPage.getByRole('grid', { name: 'Approval inbox' })).toContainText(
      updatedNarration,
    );
    await appPage.getByRole('tab', { name: /^Rejected/ }).click();
    await expect(appPage.getByRole('grid', { name: 'Approval inbox' })).toContainText(
      'Attach weighbridge slip ref before approval',
    );
    await appPage.getByRole('tab', { name: /^Edit Request History/ }).click();
    await expect(appPage.getByText('Completed').first()).toBeVisible();
  });
});
