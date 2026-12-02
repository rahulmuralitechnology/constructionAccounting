import type { APIRequestContext } from '@playwright/test';
import type { Company } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import {
  openCompanyCard,
  openSideNavItem,
  openWorkspaceTab,
  signInUi as signIn,
  signOutUi as signOut,
} from '../support/ui';

async function loginApi(
  requestFactory: {
    newContext: (options?: {
      baseURL?: string;
      ignoreHTTPSErrors?: boolean;
    }) => Promise<APIRequestContext>;
  },
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await requestFactory.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok()).toBe(true);
  return api;
}

test.describe('F8.04 In-app help and role-based guidance', () => {
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let company: Company;
  let owner: TestUser;
  let accountant: TestUser;
  let cashier: TestUser;
  let pm: TestUser;
  let approver: TestUser;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('hlp-owner', { owner: true });
    ownerApi = await loginApi(playwright.request, owner);
    company = await createCompanyViaApi(ownerApi, 'Help Centre Co');

    accountant = createUser('hlp-accountant');
    cashier = createUser('hlp-cashier');
    pm = createUser('hlp-pm');
    approver = createUser('hlp-approver');

    grantCompany(accountant.email, company.code, 'accountant');
    grantCompany(cashier.email, company.code, 'cashier');
    grantCompany(pm.email, company.code, 'project_manager');
    grantCompany(approver.email, company.code, 'approver');
  });

  test.afterAll(async () => {
    await ownerApi?.dispose();
  });

  test('each role sees its own guide set', async ({ appPage }) => {
    const cases: Array<{
      user: TestUser;
      roleLabel: string;
      expectedVisible: string[];
      expectedHidden: string[];
    }> = [
      {
        user: owner,
        roleLabel: 'Role view: Owner',
        expectedVisible: [
          'Owner Dashboard & Multi-Company Consolidation',
          'Backups, Security & Financial Governance',
        ],
        expectedHidden: ['Site Petty Cash & Imprest Verification'],
      },
      {
        user: accountant,
        roleLabel: 'Role view: Accountant',
        expectedVisible: [
          'Double-Entry Vouchers & Ledger Controls',
          'Supplier Bills, GST Input Credit & TDS Returns',
          'Legacy Tally & Excel Data Migration',
        ],
        expectedHidden: [
          'Owner Dashboard & Multi-Company Consolidation',
          'Site Petty Cash & Imprest Verification',
        ],
      },
      {
        user: cashier,
        roleLabel: 'Role view: Cashier',
        expectedVisible: [
          'Site Petty Cash & Imprest Verification',
          'Cash Receipts, Reimbursements & Cheque Register',
        ],
        expectedHidden: [
          'Double-Entry Vouchers & Ledger Controls',
          'Approval Inbox & Sign-Off Thresholds',
        ],
      },
      {
        user: pm,
        roleLabel: 'Role view: Project Manager',
        expectedVisible: [
          'Project Budgets, Materials & Cost Tracking',
          'RA Client Billing, Milestones & Variations',
        ],
        expectedHidden: [
          'Backups, Security & Financial Governance',
          'Double-Entry Vouchers & Ledger Controls',
        ],
      },
      {
        user: approver,
        roleLabel: 'Role view: Approver',
        expectedVisible: ['Approval Inbox & Sign-Off Thresholds'],
        expectedHidden: [
          'Site Petty Cash & Imprest Verification',
          'Supplier Bills, GST Input Credit & TDS Returns',
        ],
      },
    ];

    for (const c of cases) {
      await signIn(appPage, c.user);
      await openSideNavItem(appPage, 'Group', 'Help centre');
      await expect(appPage.getByRole('heading', { level: 1, name: 'Help centre' })).toBeVisible();
      await expect(appPage.getByText(c.roleLabel)).toBeVisible();

      const guideSet = appPage.getByLabel('Role guide set');
      for (const title of c.expectedVisible) {
        await expect(guideSet.getByRole('heading', { level: 2, name: title })).toBeVisible();
      }
      for (const hiddenTitle of c.expectedHidden) {
        await expect(guideSet.getByRole('heading', { level: 2, name: hiddenTitle })).toHaveCount(0);
      }

      await signOut(appPage);
    }
  });

  test('help link on claim screen opens the claims guide', async ({ appPage }) => {
    await signIn(appPage, cashier);
    await openCompanyCard(appPage, company);

    await openSideNavItem(appPage, 'Daily Operations', 'Expenses');
    await openWorkspaceTab(appPage, 'Travel & Site Claims');
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Travel & Site Claims' }),
    ).toBeVisible();

    await appPage.getByRole('link', { name: 'Claims guide' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Help centre' })).toBeVisible();
    await expect(appPage.getByText('Opened contextual guide: TA/DA & Expense Claims Guide')).toBeVisible();
    await expect(
      appPage.getByRole('heading', { level: 2, name: 'TA/DA & Expense Claims Guide' }),
    ).toBeVisible();
    await expect(appPage.getByText('1. Choose Claim Method & Travel Details')).toBeVisible();

    // Navigating back to the Claims form screen via Open link also shows contextual Claims guide link
    await appPage.getByRole('link', { name: 'Open Claims' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Travel & Site Claims' }),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'New travel claim' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New Travel & Site Claim' }),
    ).toBeVisible();
    await appPage.getByRole('link', { name: 'Claims guide' }).click();
    await expect(appPage.getByText('Opened contextual guide: TA/DA & Expense Claims Guide')).toBeVisible();
  });
});
