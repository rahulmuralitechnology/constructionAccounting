import type { APIRequestContext } from '@playwright/test';
import { todayInIndia, type Company, type Ledger, type Voucher } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { signInUi, signOutUi } from '../support/ui';

async function loginApi(
  requestFactory: {
    newContext: (opts: {
      baseURL: string;
      ignoreHTTPSErrors: boolean;
    }) => Promise<APIRequestContext>;
  },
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

test.describe('Two-Role RBAC (Owner & Accountant) and Direct Posting', () => {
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
    cashLedgerA =
      ledgers.find((l) => l.name === 'Cash') ?? ledgers.find((l) => l.nature === 'asset')!;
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
    for (const removedRole of [
      'company_admin',
      'approver',
      'project_manager',
      'cashier',
      'auditor',
    ]) {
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
    // Accountant A cannot access Company B API routes or User management.
    for (const deniedUrl of [
      `/api/c/${companyB.id}/vouchers`,
      `/api/c/${companyB.id}/bills`,
      `/api/c/${companyB.id}/invoices`,
      `/api/c/${companyB.id}/profit-and-loss?from=${todayInIndia()}&to=${todayInIndia()}`,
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

  test('allows direct draft -> edit -> post -> reverse lifecycle for Accountant and Owner', async ({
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

    // 2. Accountant edits the draft and posts directly without any approval step.
    await signInUi(appPage, accountantA);
    await appPage.goto(`/c/${companyA.id}/vouchers/${draftVoucher.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();

    await appPage.getByRole('button', { name: 'Edit draft' }).click();
    await expect(appPage).toHaveURL(/\/edit$/);
    const updatedNarration = `${draftNarration} - Slip #WB-99`;
    await appPage.getByRole('textbox', { name: 'Narration' }).fill(updatedNarration);
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/vouchers/${draftVoucher.id}$`));
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Draft');

    await appPage.getByRole('button', { name: 'Post voucher' }).first().click();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Confirmed');

    // 3. Accountant can reverse a confirmed voucher directly via Cancel & Fix Entry / reverse API.
    await expect(appPage.getByRole('button', { name: 'Cancel & Fix Entry' })).toBeVisible();
    await signOutUi(appPage);

    const directReverseRes = await accountantAApi.post(
      `/api/c/${companyA.id}/vouchers/${draftVoucher.id}/reverse`,
      { data: { reversalDate: today, reason: 'Direct reclassification' } },
    );
    expect(directReverseRes.status(), await directReverseRes.text()).toBe(201);
  });
});
