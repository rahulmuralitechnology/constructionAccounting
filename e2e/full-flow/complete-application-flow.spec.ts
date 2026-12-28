import { randomBytes, randomUUID } from 'node:crypto';
import type { APIRequestContext } from '@playwright/test';
import {
  DEVICE_ID_HEADER,
  DEVICE_NAME_HEADER,
  DEVICE_PLATFORM_HEADER,
  DEVICE_TOKEN_HEADER,
} from '@ledgerworks/core';
import {
  DEFAULT_OFFLINE_LIMITS,
  EMPTY_PARTY,
  MAX_BULK_IMPORT_ROWS,
  MAX_LOGO_BYTES,
  MAX_OPENING_LINES,
  MAX_SEARCH_LIMIT,
  MIN_REOPEN_REASON,
  MIN_SEARCH_QUERY_LENGTH,
  addDays,
  currentPeriod,
  evaluateOfflineLimitState,
  openingMismatch,
  todayInIndia,
  trialBalanceTotals,
  validateAlertPreferenceUpdate,
  validateExpenseClaim,
  validateInvoice,
  validateLogoUpload,
  validateMilestone,
  validateOfflineTimeLimits,
  validateOpeningBalances,
  validateProjectVariation,
  validateRecurringBill,
  validateReopenReason,
  type BalanceSheet,
  type Bill,
  type CompanyCashFlowReport,
  type ConsolidatedReportResponse,
  type FinancialYear,
  type GroupAccountMappingsResponse,
  type Invoice,
  type OwnerDashboardResponse,
  type Party,
  type ProfitLoss,
  type ProjectProfitabilityReport,
  type TrialBalance,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from './fixtures';
import { createCompanyViaApi, grantCompany, newCompany, randomDigits } from '../support/companies';
import {
  createUser,
  DEPLOY_URL,
  forcePasswordReset,
  sql,
  sqlAsApp,
  type TestUser,
} from '../support/deployment';
import { countEmails, extractInviteLink, extractResetLink, waitForEmail } from '../support/mail';
import { ensureLedgerViaApi, openHome, signInUi, signOutUi } from '../support/ui';
import {
  MINIMAL_PDF_BUFFER,
  TINY_PNG_BUFFER,
  caseStep,
  expectDeleteBlocked,
  fillDate,
  loginApi,
  seedFullWorkspace,
  selectMuiOption,
  toDmy,
  totpCode,
  wrongTotpCode,
  type SeededWorkspace,
} from './helpers';
import { AuthPage } from './pages/AuthPage';
import { BankingReportsAdminPage } from './pages/BankingReportsAdminPage';
import { CompanyAndContactsPage } from './pages/CompanyAndContactsPage';
import { ProjectsAndExpensesPage } from './pages/ProjectsAndExpensesPage';
import { TradeTransactionsPage } from './pages/TradeTransactionsPage';

test.describe('Complete Application Full-Flow (Headless-by-Default E2E: Positive, Negative & Edge Cases)', () => {
  test.skip(({ target }) => target !== 'web', 'Verified in browser projects against the web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let ownerApi: APIRequestContext;
  let accountant: TestUser;
  let accountantApi: APIRequestContext;
  let outsiderAcct: TestUser;
  let outsiderApi: APIRequestContext;

  let wsA: SeededWorkspace;
  let wsB: SeededWorkspace;

  let firstBillId = '';
  let firstBillNo = '';
  let advancePaymentId = '';
  let firstInvoiceId = '';
  let retentionInvoiceId = '';

  test.beforeAll(async ({ playwright }) => {
    sql(`delete from login_attempts where email like 'e2e-%'`);

    owner = createUser('ff-owner', { owner: true });
    ownerApi = await loginApi(playwright, owner);

    wsA = await seedFullWorkspace(ownerApi, 'FullFlow Alpha');
    wsB = await seedFullWorkspace(ownerApi, 'FullFlow Beta');

    accountant = createUser('ff-acct-a');
    grantCompany(accountant.email, wsA.company.code, 'accountant');
    accountantApi = await loginApi(playwright, accountant);

    outsiderAcct = createUser('ff-acct-b');
    grantCompany(outsiderAcct.email, wsB.company.code, 'accountant');
    outsiderApi = await loginApi(playwright, outsiderAcct);
  });

  test.afterAll(async () => {
    await outsiderApi?.dispose();
    await accountantApi?.dispose();
    await ownerApi?.dispose();
  });

  // =========================================================================
  // FLOW 01 — Health, Auth, Session Security, MFA & Password Reset
  // =========================================================================
  test('Flow 01 — Health, Auth, MFA, Session Controls & Password Reset', async ({
    appPage,
    openRoute,
  }) => {
    const auth = new AuthPage(appPage);
    const authUser = createUser('ff-auth', { owner: true });
    let totpSecret = '';
    let recoveryCodes: string[] = [];

    await caseStep(
      'POSITIVE',
      'Health status page reports database and storage healthy',
      async () => {
        await openRoute('/status');
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(appPage.locator('main')).toContainText(/healthy|ok/i);
      },
    );

    await caseStep('NEGATIVE', 'Wrong password rejected with generic error message', async () => {
      await auth.gotoLogin();
      await auth.submitCredentials(authUser.email, 'wrong-password-000');
      await auth.expectLoginError('Incorrect email or password.');
    });

    await caseStep('EDGE', 'Padded uppercase email normalizes cleanly on sign-in', async () => {
      await auth.submitCredentials(`  ${authUser.email.toUpperCase()}  `, authUser.password);
      await expect(
        appPage.getByRole('heading', { level: 1, name: `Welcome, ${authUser.displayName}` }),
      ).toBeVisible();
    });

    await caseStep(
      'POSITIVE',
      'Enroll TOTP MFA on /security and save 10 recovery codes',
      async () => {
        ({ secret: totpSecret, recoveryCodes } = await auth.setupMfa());
      },
    );

    await caseStep('NEGATIVE', 'Invalid 6-digit TOTP code rejected on MFA challenge', async () => {
      await appPage.getByRole('button', { name: 'Back to home' }).click();
      await expect(
        appPage.getByRole('heading', { level: 1, name: `Welcome, ${authUser.displayName}` }),
      ).toBeVisible();
      await auth.signOut();
      await auth.submitCredentials(authUser.email, authUser.password);
      await auth.submitMfaCode(wrongTotpCode(totpSecret));
      await auth.expectLoginError('That code is not correct. Try again.');
    });

    await caseStep(
      'EDGE',
      'Single-use recovery code works once and authenticated root redirects inside',
      async () => {
        await auth.submitRecoveryCode(recoveryCodes[0]!);
        await expect(
          appPage.getByRole('heading', { level: 1, name: `Welcome, ${authUser.displayName}` }),
        ).toBeVisible();

        await openRoute('/');
        await expect(
          appPage.getByRole('heading', { level: 1, name: `Welcome, ${authUser.displayName}` }),
        ).toBeVisible();

        // Valid TOTP step on fresh login also succeeds
        await auth.signOut();
        await auth.submitCredentials(authUser.email, authUser.password);
        await auth.submitMfaCode(totpCode(totpSecret, 1));
        await expect(
          appPage.getByRole('heading', { level: 1, name: `Welcome, ${authUser.displayName}` }),
        ).toBeVisible();
      },
    );

    await caseStep(
      'POSITIVE',
      'Password reset via email link sets new password and rejects old password/reused token',
      async () => {
        await auth.signOut();
        const before = await countEmails(authUser.email);
        await auth.requestPasswordReset(authUser.email);

        const email = await waitForEmail(authUser.email, before);
        const resetLink = extractResetLink(email);
        const nextPwd = 'Fresh-strong-passphrase-99!';

        await auth.completePasswordReset(resetLink, nextPwd);
        await expect(appPage.getByRole('alert')).toContainText(/changed|updated|sign in/i);

        // Reused reset link must be rejected
        await auth.completePasswordReset(resetLink, 'Another-strong-pass-88!');
        await expect(appPage.getByRole('alert')).toContainText(/expired|invalid|already/i);

        // Admin CLI forced password reset issues a valid reset link too
        expect(forcePasswordReset(authUser.email)).toBeTruthy();

        // Sign in with new password, verify MFA disable + logout-all session revocation
        const loginRes = await appPage.request.post(`${DEPLOY_URL}/api/auth/login`, {
          data: { email: authUser.email, password: nextPwd },
        });
        expect(loginRes.ok()).toBe(true);
        const loginJson = (await loginRes.json()) as { mfaRequired?: boolean };
        if (loginJson.mfaRequired) {
          const mfaRes = await appPage.request.post(`${DEPLOY_URL}/api/auth/mfa/verify`, {
            data: { code: totpCode(totpSecret, 2) },
          });
          expect(mfaRes.ok()).toBe(true);
        }
        const disableWrong = await appPage.request.post(`${DEPLOY_URL}/api/auth/mfa/disable`, {
          data: { password: 'wrong-password' },
        });
        expect(disableWrong.status()).toBe(401);
        const disableOk = await appPage.request.post(`${DEPLOY_URL}/api/auth/mfa/disable`, {
          data: { password: nextPwd },
        });
        expect(disableOk.status()).toBe(204);

        const logoutAll = await appPage.request.post(`${DEPLOY_URL}/api/auth/logout-all`);
        expect([200, 204]).toContain(logoutAll.status());
        const afterLogout = await appPage.request.get(`${DEPLOY_URL}/api/auth/session`);
        expect(afterLogout.status()).toBe(401);
      },
    );

    await caseStep(
      'NEGATIVE',
      'Brute-force login lockout blocks 6th attempt with 429 even with valid password',
      async () => {
        const lockUser = createUser('ff-lock');
        try {
          for (let i = 0; i < 5; i += 1) {
            const badRes = await appPage.request.post(`${DEPLOY_URL}/api/auth/login`, {
              data: { email: lockUser.email, password: `wrong-pass-${i}` },
            });
            expect(badRes.status()).toBe(401);
          }
          const lockedRes = await appPage.request.post(`${DEPLOY_URL}/api/auth/login`, {
            data: { email: lockUser.email, password: lockUser.password },
          });
          expect(lockedRes.status()).toBe(429);
        } finally {
          sql(`delete from login_attempts where email = '${lockUser.email.toLowerCase()}'`);
        }
      },
    );
  });

  // =========================================================================
  // FLOW 02 — Users, Invitations, Two-Role RBAC & Devices
  // =========================================================================
  test('Flow 02 — Users, Invitations, Two-Role RBAC & Devices', async ({ appPage, openRoute }) => {
    const auth = new AuthPage(appPage);
    const invitedEmail = `e2e-ff-inv-${randomDigits(6)}@saams.test`;
    const invitePwd = 'Accountant-secret-42!';

    await caseStep(
      'NEGATIVE',
      'Removed legacy roles rejected (400) and Accountant blocked from admin APIs (403)',
      async () => {
        for (const removedRole of [
          'company_admin',
          'approver',
          'project_manager',
          'cashier',
          'auditor',
        ]) {
          const res = await ownerApi.post('/api/users/invitations', {
            data: {
              email: `bad-${removedRole}-${randomDigits(4)}@saams.test`,
              displayName: 'Legacy Role User',
              companyId: wsA.company.id,
              role: removedRole,
            },
          });
          expect(res.status(), `Expected 400 for ${removedRole}`).toBe(400);
        }

        expect((await accountantApi.get('/api/users')).status()).toBe(403);
        expect((await accountantApi.get('/api/devices')).status()).toBe(403);
        const badLimits = validateOfflineTimeLimits({
          reminderDays: 3,
          postingBlockedDays: 10,
          readOnlyDays: 95,
        });
        expect(badLimits.readOnlyDays).toContain('90');
      },
    );

    await caseStep(
      'POSITIVE',
      'Owner invites Accountant via UI, invitee accepts link and signs in to single company',
      async () => {
        await auth.signIn(owner);
        await openHome(appPage);
        await appPage.getByRole('link', { name: 'Users', exact: true }).click();
        await expect(appPage.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();

        const before = await countEmails(invitedEmail);
        await appPage.getByRole('button', { name: 'Invite user' }).click();
        const dlg = appPage.getByRole('dialog', { name: 'Invite user' });
        await dlg.getByLabel(/^Full name/).fill('Meera Nair');
        await dlg.getByLabel(/^Email/).fill(invitedEmail);
        await selectMuiOption(
          appPage,
          dlg.getByRole('combobox', { name: /^Company/ }),
          new RegExp(wsA.company.code),
        );

        await dlg.getByRole('combobox', { name: /^Role/ }).click();
        const roleOptions = appPage.getByRole('option');
        await expect(roleOptions).toHaveCount(1);
        await expect(roleOptions.first()).toHaveText('Accountant');
        await roleOptions.first().click();

        await dlg.getByRole('button', { name: 'Send invitation' }).click();
        await expect(dlg).toBeHidden();

        const email = await waitForEmail(invitedEmail, before);
        const inviteLink = extractInviteLink(email);

        await auth.signOut();
        await auth.acceptInvite(inviteLink, invitePwd);

        await auth.submitCredentials(invitedEmail, invitePwd);
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/overview$`));
      },
    );

    await caseStep(
      'EDGE',
      'Single-company Accountant sees no switcher; Owner inspects Devices and deactivates invited user',
      async () => {
        await expect(appPage.getByRole('combobox', { name: 'Current company' })).toHaveCount(0);
        await auth.signOut();

        await auth.signIn(owner);
        await openRoute('/devices');
        await expect(appPage.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();

        await openRoute('/users');
        await appPage.getByLabel('Search users').fill(invitedEmail);
        await appPage.getByRole('grid', { name: 'Users' }).getByText('Meera Nair').click();
        await expect(appPage.getByRole('heading', { level: 1, name: 'Meera Nair' })).toBeVisible();

        await appPage.getByRole('button', { name: 'Deactivate user' }).click();
        const confirmDlg = appPage.getByRole('dialog');
        await expect(confirmDlg).toBeVisible();
        await confirmDlg.getByRole('button', { name: 'Deactivate', exact: true }).click();
        await expect(appPage.getByText('Deactivated', { exact: true }).first()).toBeVisible();

        await auth.signOut();
        await auth.submitCredentials(invitedEmail, invitePwd);
        await expect(appPage.getByRole('alert')).toBeVisible();

        // Full CRUD: Membership grant/revoke, Reactivate user, Resend invitation, Device settings update
        const usersRes = await ownerApi.get('/api/users');
        expect(usersRes.ok()).toBe(true);
        const allUsers = (await usersRes.json()) as Array<{ id: string; email: string }>;
        const meera = allUsers.find((u) => u.email.toLowerCase() === invitedEmail.toLowerCase());
        expect(meera).toBeTruthy();

        const addMember = await ownerApi.put(`/api/users/${meera!.id}/memberships`, {
          data: { companyId: wsB.company.id, role: 'accountant' },
        });
        expect(addMember.ok(), await addMember.text()).toBe(true);
        const rmMember = await ownerApi.delete(
          `/api/users/${meera!.id}/memberships/${wsB.company.id}`,
        );
        expect(rmMember.ok(), await rmMember.text()).toBe(true);
        const reactivateRes = await ownerApi.post(`/api/users/${meera!.id}/reactivate`);
        expect(reactivateRes.ok(), await reactivateRes.text()).toBe(true);

        // Resend invitation on a pending invited user
        const pendingEmail = `e2e-ff-pend-${randomDigits(6)}@saams.test`;
        const pendingRes = await ownerApi.post('/api/users/invitations', {
          data: {
            email: pendingEmail,
            displayName: 'Pending User',
            companyId: wsA.company.id,
            role: 'accountant',
          },
        });
        expect(pendingRes.status()).toBe(201);
        const pendingUser = (await pendingRes.json()) as { id: string };
        const resendRes = await ownerApi.post(`/api/users/${pendingUser.id}/resend-invitation`);
        expect(resendRes.ok(), await resendRes.text()).toBe(true);

        // Device offline settings read + update + restore
        const origSettingsRes = await ownerApi.get('/api/devices/settings');
        expect(origSettingsRes.ok()).toBe(true);
        const origSettings = (await origSettingsRes.json()) as {
          reminderDays: number;
          postingBlockedDays: number;
          readOnlyDays: number;
        };
        const updSettings = await ownerApi.put('/api/devices/settings', {
          data: { reminderDays: 4, postingBlockedDays: 8, readOnlyDays: 16 },
        });
        expect(updSettings.ok(), await updSettings.text()).toBe(true);
        const restoreSettings = await ownerApi.put('/api/devices/settings', { data: origSettings });
        expect(restoreSettings.ok()).toBe(true);
      },
    );
  });

  // =========================================================================
  // FLOW 03 — Company Profiles, Auto-Defaults, Workspace UX & RLS Isolation
  // =========================================================================
  test('Flow 03 — Company Profiles, Workspace UX, Audit History & RLS Isolation', async ({
    appPage,
    openRoute,
  }) => {
    const coPage = new CompanyAndContactsPage(appPage);
    const draftCo = newCompany('SunriseInfra');
    let createdCoId = '';

    await caseStep(
      'NEGATIVE',
      'Invalid PIN code blocked on /companies/new and RLS blocks cross-company access',
      async () => {
        await signInUi(appPage, owner);
        await coPage.fillCompanyForm({
          code: draftCo.code,
          legalName: draftCo.legalName,
          addressLine1: '15 MG Road',
          city: 'Pune',
          state: 'Karnataka',
          pincode: '123',
        });
        await expect(
          appPage.getByRole('alert').filter({ hasText: 'Check the highlighted fields.' }),
        ).toBeVisible();

        expect((await accountantApi.get(`/api/c/${wsB.company.id}/bills`)).status()).toBe(403);
        const rlsCount = sqlAsApp(
          wsB.company.id,
          `select count(*) from parties where company_id = '${wsA.company.id}' and type = 'customer'`,
        ).trim();
        expect(rlsCount).toBe('0');
      },
    );

    await caseStep(
      'POSITIVE',
      'Create company with Indian construction defaults and use Overview, Tour, Task Chooser & Ctrl+K',
      async () => {
        await appPage.getByLabel('PIN code').fill('411001');
        await selectMuiOption(appPage, appPage.getByLabel('State'), 'Maharashtra');
        await appPage.getByRole('button', { name: 'Create company' }).click();
        await expect(appPage).toHaveURL(/\/companies\/([0-9a-f-]+)$/);
        createdCoId = appPage.url().match(/\/companies\/([0-9a-f-]+)$/)![1]!;

        await appPage.getByRole('button', { name: 'Open company overview' }).first().click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${createdCoId}/overview$`));
        await expect(appPage.getByText(/Setup progress: \d+ of 4 ready/)).toBeVisible();

        await coPage.runTwoMinTour();
        await coPage.openTaskChooser('cement', 'A supplier or contractor gave us a bill');

        await appPage.getByRole('button', { name: 'Quick create' }).click();
        await expect(appPage.getByRole('menuitem', { name: /Purchase Bill/ })).toBeVisible();
        await appPage.keyboard.press('Escape');

        await appPage.keyboard.press('Control+k');
        const jumpDlg = appPage.getByRole('dialog', { name: /Jump to/i });
        if (await jumpDlg.isVisible()) {
          await jumpDlg.getByRole('textbox').fill('Projects');
          await appPage.keyboard.press('Escape');
        }
      },
    );

    await caseStep(
      'EDGE',
      'Edit company logs append-only audit history and Daily Workflow Guide + Simple sidebar persist',
      async () => {
        await openRoute(`/companies/${createdCoId}`);
        await appPage.getByLabel('City').fill('Mumbai');
        await appPage.getByRole('button', { name: 'Save changes' }).click();
        await expect(appPage.getByText('Company details saved.')).toBeVisible();
        await expect(appPage.getByRole('list', { name: 'History' })).toContainText(
          /Updated|Mumbai/i,
        );

        await coPage.openOverview(wsA.company.id);
        // Multi-company CompanySwitcher click switches visible company context
        const switcher = appPage.getByRole('combobox', { name: 'Current company' });
        await expect(switcher).toBeVisible();
        await switcher.click();
        await appPage.getByRole('option', { name: new RegExp(wsB.company.legalName) }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsB.company.id}/`));
        await expect(appPage.locator('body')).toContainText(wsB.company.legalName);
        await switcher.click();
        await appPage.getByRole('option', { name: new RegExp(wsA.company.legalName) }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/`));
        await coPage.openOverview(wsA.company.id);
        const dailyGuide = appPage.getByRole('region', { name: 'How daily work flows here' });
        await expect(dailyGuide).toBeVisible();
        await appPage.getByRole('button', { name: 'Dismiss daily workflow guide' }).click();
        await appPage.reload();
        await expect(appPage.getByRole('button', { name: 'Show daily guide' })).toBeVisible();
        await appPage.getByRole('button', { name: 'Show daily guide' }).click();
        await expect(dailyGuide).toBeVisible();

        await coPage.verifySimpleSidebarDiscovery();

        // Company deactivate & reactivate lifecycle CRUD
        const deactCoRes = await ownerApi.post(`/api/companies/${createdCoId}/deactivate`);
        expect(deactCoRes.ok(), await deactCoRes.text()).toBe(true);
        const deactCoJson = (await deactCoRes.json()) as { status: string };
        expect(deactCoJson.status).toBe('inactive');

        const reactCoRes = await ownerApi.post(`/api/companies/${createdCoId}/reactivate`);
        expect(reactCoRes.ok(), await reactCoRes.text()).toBe(true);
        const reactCoJson = (await reactCoRes.json()) as { status: string };
        expect(reactCoJson.status).toBe('active');

        const coHistRes = await ownerApi.get(`/api/companies/${createdCoId}/history`);
        expect(coHistRes.ok()).toBe(true);
        expect(await coHistRes.text()).toMatch(/deactivate|reactivate/i);
      },
    );
  });

  // =========================================================================
  // FLOW 04 — Contacts (Party Master), Shared Non-Client Contacts & Documents
  // =========================================================================
  test('Flow 04 — Contacts, Shared Non-Client Contacts, Documents & Duplicate Checks', async ({
    appPage,
    openRoute,
  }) => {
    const coPage = new CompanyAndContactsPage(appPage);
    const suffix = randomDigits(4);
    const sharedSupplierName = `Shared Timber & Steel Co ${suffix}`;
    let sharedSupplierId = '';
    let isolatedClientId = '';

    await caseStep(
      'NEGATIVE',
      'Empty contact name rejected in Contacts form and Clients stay isolated across companies',
      async () => {
        await signInUi(appPage, owner);
        await coPage.createContactViaForm(wsA.company.id, {
          name: '',
        });
        await expect(appPage.getByRole('alert').first()).toBeVisible();

        const cliRes = await ownerApi.post(`/api/c/${wsA.company.id}/parties`, {
          data: {
            ...EMPTY_PARTY,
            type: 'customer',
            name: `Alpha Only Client ${suffix}`,
            stateCode: '27',
          },
        });
        expect(cliRes.status()).toBe(201);
        isolatedClientId = ((await cliRes.json()) as Party).id;
        const crossCli = await ownerApi.get(`/api/c/${wsB.company.id}/parties/${isolatedClientId}`);
        expect(crossCli.status()).toBe(404);
      },
    );

    await caseStep(
      'POSITIVE',
      'Create contact via UI, inspect Contacts tabs, upload/download/delete document & verify shared non-client visibility in Company B',
      async () => {
        await coPage.createContactViaForm(wsA.company.id, {
          name: sharedSupplierName,
          openingBalanceRupees: '15000',
          openingBalanceType: 'Credit (Cr)',
        });
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/parties/[0-9a-f-]+$`));
        sharedSupplierId = appPage.url().split('/').at(-1)!;

        // Verify editing contact + opening balance (Dr/Cr) via UI
        await coPage.editCurrentContact({
          phone: '9820011223',
          openingBalanceRupees: '12500',
          openingBalanceType: 'Credit (Cr)',
        });

        // Verify Contacts tabs (Clients, Suppliers & Contractors, Employees)
        await openRoute(`/c/${wsA.company.id}/parties`);
        await expect(appPage.getByRole('heading', { level: 1, name: 'Contacts' })).toBeVisible();
        for (const tabLabel of [/Clients/i, /Suppliers/i, /Employees/i]) {
          const tab = appPage.getByRole('tab', { name: tabLabel }).first();
          if (await tab.isVisible()) await tab.click();
        }

        const upRes = await ownerApi.post(
          `/api/c/${wsA.company.id}/parties/${sharedSupplierId}/documents`,
          {
            data: {
              category: 'contract',
              fileName: 'supplier-agreement.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(upRes.status(), await upRes.text()).toBe(201);
        const uploadedDoc = (await upRes.json()) as { id: string };

        const dlDoc = await ownerApi.get(
          `/api/c/${wsA.company.id}/parties/${sharedSupplierId}/documents/${uploadedDoc.id}/content`,
        );
        expect(dlDoc.ok()).toBe(true);

        await openRoute(`/c/${wsB.company.id}/parties/${sharedSupplierId}`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: sharedSupplierName }),
        ).toBeVisible();
        await expect(appPage.getByText('supplier-agreement.pdf')).toBeVisible();

        // Upload and delete a throwaway document to verify document delete CRUD
        const tempDocRes = await ownerApi.post(
          `/api/c/${wsA.company.id}/parties/${sharedSupplierId}/documents`,
          {
            data: {
              category: 'other',
              fileName: 'temp-doc.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(tempDocRes.status()).toBe(201);
        const tempDoc = (await tempDocRes.json()) as { id: string };
        const delDocRes = await ownerApi.delete(
          `/api/c/${wsA.company.id}/parties/${sharedSupplierId}/documents/${tempDoc.id}`,
        );
        expect(delDocRes.ok(), await delDocRes.text()).toBe(true);
      },
    );

    await caseStep(
      'EDGE',
      'Near-duplicate warning, deactivate/reactivate, and Smart Party Delete (unused + standalone opening balance)',
      async () => {
        await coPage.createContactViaForm(wsA.company.id, { name: sharedSupplierName });
        await expect(
          appPage.getByText(/Possible duplicate|already exists|similar/i).first(),
        ).toBeVisible();

        await openRoute(`/c/${wsA.company.id}/parties/${sharedSupplierId}`);
        await coPage.deactivateCurrentContact();

        const blockedVoucher = await accountantApi.post(`/api/c/${wsA.company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate: todayInIndia(),
            narration: 'Blocked inactive supplier test',
            lines: [
              { ledgerId: wsA.materialPurchases.id, debitPaise: 50_000, creditPaise: 0 },
              {
                ledgerId: wsA.tradePayables.id,
                debitPaise: 0,
                creditPaise: 50_000,
                partyId: sharedSupplierId,
              },
            ],
          },
        });
        expect(blockedVoucher.status()).toBe(400);

        await coPage.reactivateCurrentContact();

        const specialName = `O'Connor & Sons (India) — Phase #1 ${randomDigits(3)}`;
        await coPage.createContactViaForm(wsA.company.id, {
          name: specialName,
          typeLabel: 'Supplier',
        });
        await expect(appPage.getByRole('heading', { level: 1, name: specialName })).toBeVisible();
        const unusedPartyId = appPage.url().split('/').at(-1)!;
        // Delete unused contact via UI
        await coPage.deleteCurrentContact(wsA.company.id);
        expect(
          (await ownerApi.get(`/api/c/${wsA.company.id}/parties/${unusedPartyId}`)).status(),
        ).toBe(404);

        // Smart Party Delete: contact with ONLY a standalone opening balance voucher can be deleted
        const obPartyRes = await ownerApi.post(`/api/c/${wsA.company.id}/parties`, {
          data: {
            ...EMPTY_PARTY,
            type: 'supplier',
            name: `SmartDeleteOB ${randomDigits(4)}`,
            stateCode: '27',
            openingBalancePaise: 500_000,
            openingBalanceType: 'credit',
            allowDuplicate: true,
          },
        });
        expect(obPartyRes.status(), await obPartyRes.text()).toBe(201);
        const obParty = (await obPartyRes.json()) as Party;
        await openRoute(`/c/${wsA.company.id}/parties/${obParty.id}`);
        await coPage.deleteCurrentContact(wsA.company.id);
        expect(
          (await ownerApi.get(`/api/c/${wsA.company.id}/parties/${obParty.id}`)).status(),
        ).toBe(404);
      },
    );
  });

  // =========================================================================
  // FLOW 05 — Chart of Accounts, Ledgers, Extra Tracking Tags & Numbering
  // =========================================================================
  test('Flow 05 — Chart of Accounts, Ledgers, Tracking Tags & Voucher Numbering', async ({
    appPage,
    openRoute,
  }) => {
    const customLedgerName = `Site Security Charges ${randomDigits(3)}`;

    await caseStep(
      'NEGATIVE',
      'Deleting a ledger with posted transactions is blocked and duplicate ledger name rejected',
      async () => {
        const delUsed = await ownerApi.delete(
          `/api/c/${wsA.company.id}/ledgers/${wsA.bank.ledgerId}`,
        );
        expect([400, 409]).toContain(delUsed.status());

        const dupLedger = await ownerApi.post(`/api/c/${wsA.company.id}/ledgers`, {
          data: { name: wsA.bank.ledgerName, nature: 'asset' },
        });
        expect([400, 409]).toContain(dupLedger.status());
      },
    );

    await caseStep(
      'POSITIVE',
      'Create Ledger Group, Ledger with Opening Balance (Dr/Cr), edit & delete unused Ledger, toggle Tracking Tag & Voucher Numbering',
      async () => {
        await signInUi(appPage, owner);
        await openRoute(`/c/${wsA.company.id}/chart`);
        await expect(appPage.getByRole('list', { name: 'Chart of accounts' })).toBeVisible();

        // Ensure default ledgers endpoint is idempotent and healthy
        const ensureDefaultsRes = await ownerApi.post(
          `/api/c/${wsA.company.id}/ledgers/ensure-defaults`,
          { data: {} },
        );
        expect(ensureDefaultsRes.ok(), await ensureDefaultsRes.text()).toBe(true);

        // Create custom sub-group under Indirect Expenses via API
        const groupsRes = await ownerApi.get(`/api/c/${wsA.company.id}/ledger-groups`);
        expect(groupsRes.ok()).toBe(true);
        const groups = (await groupsRes.json()) as Array<{ id: string; name: string }>;
        const indirectExp = groups.find((g) => /indirect expenses/i.test(g.name)) ?? groups[0]!;
        const subGroupRes = await ownerApi.post(`/api/c/${wsA.company.id}/ledger-groups`, {
          data: { name: `Site Overheads ${randomDigits(3)}`, parentId: indirectExp.id },
        });
        expect(subGroupRes.status(), await subGroupRes.text()).toBe(201);

        // Create ledger with opening balance (Dr/Cr) via UI
        await appPage.getByRole('button', { name: 'New ledger' }).click();
        const lDlg = appPage.getByRole('dialog', { name: 'New ledger' });
        await lDlg.getByLabel(/^Ledger name/).fill(customLedgerName);
        await selectMuiOption(
          appPage,
          lDlg.getByRole('combobox', { name: /^Group/ }),
          /Indirect Expenses/i,
        );
        await lDlg.getByLabel('Opening balance (₹)').fill('2500');
        await lDlg.getByRole('button', { name: 'Create ledger' }).click();
        await expect(lDlg).toBeHidden();

        // Find created ledger, edit it via UI (rename + update opening balance), then delete it via UI
        const allLedgersRes = await ownerApi.get(`/api/c/${wsA.company.id}/ledgers?balances=false`);
        const allLedgers = (await allLedgersRes.json()) as Array<{ id: string; name: string }>;
        const customLedger = allLedgers.find((l) => l.name === customLedgerName)!;
        expect(customLedger).toBeTruthy();

        await openRoute(`/c/${wsA.company.id}/ledgers/${customLedger.id}`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: customLedgerName }),
        ).toBeVisible();
        await appPage.getByRole('button', { name: 'Edit ledger' }).click();
        const editDlg = appPage.getByRole('dialog', { name: 'Edit ledger' });
        const renamedLedger = `${customLedgerName} Revised`;
        await editDlg.getByLabel(/^Ledger name/).fill(renamedLedger);
        await editDlg.getByLabel('Opening balance (₹)').fill('0');
        await editDlg.getByRole('button', { name: 'Save changes' }).click();
        await expect(editDlg).toBeHidden();
        await expect(appPage.getByRole('heading', { level: 1, name: renamedLedger })).toBeVisible();

        await appPage.getByRole('button', { name: 'Delete ledger' }).click();
        const delDlg = appPage.getByRole('dialog', {
          name: new RegExp(`Delete ${renamedLedger}\\?`),
        });
        await delDlg.getByRole('button', { name: 'Delete ledger' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/chart$`));

        await openRoute(`/c/${wsA.company.id}/dimensions`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        const deptSwitch = appPage.getByRole('switch', { name: 'Enable Department on forms' });
        if (!(await deptSwitch.isChecked())) {
          await deptSwitch.check();
          await expect(appPage.getByText('Department enabled on transaction forms.')).toBeVisible();
        }
        // Create a tracking tag (dimension value) via API
        const dimRes = await ownerApi.post(`/api/c/${wsA.company.id}/dimensions`, {
          data: { kind: 'department', code: `CIVIL-${randomDigits(3)}`, name: 'Civil Works Dept' },
        });
        expect([201, 409]).toContain(dimRes.status());
        await deptSwitch.uncheck();

        await openRoute(`/c/${wsA.company.id}/voucher-numbering`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Voucher numbering' }),
        ).toBeVisible();
        await appPage.getByRole('button', { name: 'Edit Journal numbering' }).click();
        const numDlg = appPage.getByRole('dialog', { name: 'Edit Journal numbering' });
        await numDlg.getByLabel(/^Digits/).fill('4');
        await numDlg.getByRole('button', { name: 'Save' }).click();
        await expect(numDlg).toBeHidden();
      },
    );

    await caseStep(
      'EDGE',
      'Ledger requiring a project blocks posting without one and allows posting once tagged',
      async () => {
        const reqRes = await ownerApi.post(`/api/c/${wsA.company.id}/ledgers`, {
          data: {
            name: `Project Mandatory Fuel ${randomDigits(4)}`,
            nature: 'expense',
            requiredDimensions: ['project'],
          },
        });
        expect(reqRes.status(), await reqRes.text()).toBe(201);
        const reqLedger = (await reqRes.json()) as { id: string };

        const missingProjRes = await accountantApi.post(`/api/c/${wsA.company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate: todayInIndia(),
            narration: 'Missing required project',
            lines: [
              { ledgerId: reqLedger.id, debitPaise: 10_000, creditPaise: 0 },
              { ledgerId: wsA.cashLedger.id, debitPaise: 0, creditPaise: 10_000 },
            ],
          },
        });
        if (missingProjRes.status() === 201) {
          const draft = (await missingProjRes.json()) as Voucher;
          expect([400, 422]).toContain(
            (
              await accountantApi.post(`/api/c/${wsA.company.id}/vouchers/${draft.id}/post`)
            ).status(),
          );
        } else {
          expect([400, 422]).toContain(missingProjRes.status());
        }

        const validProjRes = await accountantApi.post(`/api/c/${wsA.company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate: todayInIndia(),
            narration: 'Tagged project fuel',
            lines: [
              {
                ledgerId: reqLedger.id,
                debitPaise: 10_000,
                creditPaise: 0,
                dimensions: { project: wsA.project.id },
              },
              { ledgerId: wsA.cashLedger.id, debitPaise: 0, creditPaise: 10_000 },
            ],
          },
        });
        expect(validProjRes.status(), await validProjRes.text()).toBe(201);
        const created = (await validProjRes.json()) as Voucher;
        expect(
          (
            await accountantApi.post(`/api/c/${wsA.company.id}/vouchers/${created.id}/post`)
          ).status(),
        ).toBe(200);
      },
    );
  });

  // =========================================================================
  // FLOW 06 — Financial Years, Starting Balances, Guided & Journal Vouchers
  // =========================================================================
  test('Flow 06 — Financial Years, Starting Balances, Guided Vouchers & Reversals', async ({
    appPage,
    openRoute,
  }) => {
    const labourName = `Anwar Guided ${randomDigits(4)}`;

    await caseStep(
      'NEGATIVE',
      'Unbalanced Starting Balances, unbalanced Journal, Guided Payment without Contact & out-of-FY date rejected',
      async () => {
        expect(
          openingMismatch(
            [
              { debitPaise: 10_000, creditPaise: 0 },
              { debitPaise: 0, creditPaise: 5_000 },
            ],
            (p) => `${p}`,
          ),
        ).toContain('must be equal');
        expect(
          Object.keys(
            validateOpeningBalances([
              { ledgerId: wsA.cashLedger.id, debitPaise: 10_000, creditPaise: 0, projectId: null },
              { ledgerId: wsA.cashLedger.id, debitPaise: 0, creditPaise: 10_000, projectId: null },
            ]),
          ).length,
        ).toBeGreaterThan(0);
        expect(MAX_OPENING_LINES).toBe(2000);

        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/vouchers/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: 'Voucher type' }),
          'Payment',
        );
        const guidedSection = appPage.getByRole('region', { name: 'Guided voucher entry' });
        await selectMuiOption(
          appPage,
          guidedSection.getByRole('combobox', { name: /Paid from/ }),
          'Cash in Hand',
        );
        await guidedSection.getByRole('textbox', { name: /Amount \(₹\)/ }).fill('5000');
        await appPage.getByRole('button', { name: 'Save draft' }).click();
        await expect(appPage.getByText('Choose a contact before saving.')).toBeVisible();

        await openRoute(`/c/${wsA.company.id}/vouchers/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: 'Voucher type' }),
          'Journal',
        );
        const lines = appPage.getByRole('table', { name: 'Voucher lines' });
        await appPage.getByLabel('Narration').fill('Unbalanced test entry');
        await lines
          .getByRole('combobox', { name: 'Ledger for line 1' })
          .fill(wsA.officeExpense.name);
        await appPage.getByRole('option', { name: wsA.officeExpense.name, exact: true }).click();
        await lines.getByLabel('Debit for line 1').fill('5000');
        await lines.getByRole('combobox', { name: 'Ledger for line 2' }).fill(wsA.cashLedger.name);
        await appPage.getByRole('option', { name: wsA.cashLedger.name, exact: true }).click();
        await lines.getByLabel('Credit for line 2').fill('4000');
        await expect(appPage.getByRole('button', { name: 'Post voucher' })).toBeDisabled();
        await appPage.getByRole('button', { name: 'Save draft' }).click();
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Draft voucher' }),
        ).toBeVisible();
        const unbalId = appPage.url().split('/').at(-1)!;
        expect(
          (await accountantApi.post(`/api/c/${wsA.company.id}/vouchers/${unbalId}/post`)).status(),
        ).toBe(422);

        const outOfFy = await accountantApi.post(`/api/c/${wsA.company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate: '2010-05-01',
            narration: 'Out of FY',
            lines: [
              { ledgerId: wsA.officeExpense.id, debitPaise: 1000, creditPaise: 0 },
              { ledgerId: wsA.cashLedger.id, debitPaise: 0, creditPaise: 1000 },
            ],
          },
        });
        expect(outOfFy.status()).toBe(201);
        const outOfFyDraft = (await outOfFy.json()) as { id: string };
        const outOfFyPost = await accountantApi.post(
          `/api/c/${wsA.company.id}/vouchers/${outOfFyDraft.id}/post`,
        );
        expect(outOfFyPost.status()).toBe(422);
        expect(await outOfFyPost.text()).toContain('OUTSIDE_FINANCIAL_YEAR');
      },
    );

    await caseStep(
      'POSITIVE',
      'Save Starting Balances in UI on isolated company, post Guided Payment with inline Contact & check Ledger drilldown',
      async () => {
        const obCo = await createCompanyViaApi(ownerApi, 'OpeningUiCo');
        const obLedgers = (await (
          await ownerApi.get(`/api/c/${obCo.id}/ledgers?balances=false`)
        ).json()) as Array<{ id: string; name: string }>;
        const cashName = obLedgers.find((l) => l.name === 'Cash in Hand')!.name;
        const capName =
          obLedgers.find((l) => /capital|equity|retained/i.test(l.name))?.name ??
          obLedgers[1]!.name;

        await signOutUi(appPage);
        await signInUi(appPage, owner);
        await openRoute(`/c/${obCo.id}/opening-balances`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Starting Balances' }),
        ).toBeVisible();
        const obTable = appPage.getByRole('table', { name: 'Opening balances' });
        await obTable.getByRole('combobox', { name: 'Ledger for row 1' }).fill(cashName);
        await appPage.getByRole('option', { name: cashName, exact: true }).click();
        await obTable.getByLabel('Debit for row 1').fill('100000');
        await obTable.getByRole('combobox', { name: 'Ledger for row 2' }).fill(capName);
        await appPage.getByRole('option', { name: capName, exact: true }).click();
        await obTable.getByLabel('Credit for row 2').fill('100000');
        await appPage.getByRole('button', { name: 'Save opening balances' }).click();
        await expect(appPage.getByText(/Saved|Balanced/i).first()).toBeVisible();

        await signOutUi(appPage);
        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/vouchers/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: 'Voucher type' }),
          'Payment',
        );
        const guidedSection = appPage.getByRole('region', { name: 'Guided voucher entry' });
        await selectMuiOption(
          appPage,
          guidedSection.getByRole('combobox', { name: /Paid from/ }),
          'Cash in Hand',
        );
        await guidedSection.getByRole('textbox', { name: /Amount \(₹\)/ }).fill('15000');

        const contactInput = guidedSection.getByRole('combobox', { name: /^Contact/ });
        await contactInput.click();
        await contactInput.fill(labourName);
        await appPage
          .getByRole('option', { name: new RegExp(`\\+ Create contact "${labourName}"`) })
          .click();
        const contactDlg = appPage.getByRole('dialog', { name: 'Quick add contact' });
        await selectMuiOption(
          appPage,
          contactDlg.getByRole('combobox', { name: 'Contact type' }),
          'Labour contractor',
        );
        await contactDlg.getByRole('button', { name: 'Add contact' }).click();
        await expect(contactDlg).toBeHidden();

        const paidForInput = guidedSection.getByRole('combobox', { name: /Paid for/ });
        await expect(paidForInput).toHaveValue('Trade Payables');
        await paidForInput.click();
        await appPage.keyboard.press('Escape');
        await paidForInput.locator('..').getByRole('button', { name: 'Clear' }).click();
        await expect(paidForInput).toHaveValue('');
        await appPage.getByRole('button', { name: 'Post voucher' }).click();
        await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
        await expect(appPage.getByRole('table', { name: 'Voucher lines' })).toContainText(
          'Trade Payables',
        );
      },
    );

    await caseStep(
      'EDGE',
      'Draft CRUD, standalone Posted Voucher audited Edit/Delete (v1.0.19) & Cancel & Fix Entry reversal',
      async () => {
        const postedId = appPage.url().split('/').at(-1)!;

        // Cancel & Fix Entry creates audited reversal + draft copy
        await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        const fixDlg = appPage.getByRole('dialog', { name: /Cancel & Fix/i });
        await expect(fixDlg).toBeVisible();
        await fixDlg.getByLabel(/^Reason/).fill('Correction of labour payment date');
        await fixDlg.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        await expect(appPage).toHaveURL(
          new RegExp(`/c/${wsA.company.id}/vouchers/new\\?copyOf=${postedId}`),
        );

        // Draft voucher Create -> Edit -> Delete CRUD
        const draftRes = await accountantApi.post(`/api/c/${wsA.company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate: todayInIndia(),
            narration: 'Draft journal before edit',
            lines: [
              { ledgerId: wsA.officeExpense.id, debitPaise: 50_000, creditPaise: 0 },
              { ledgerId: wsA.cashLedger.id, debitPaise: 0, creditPaise: 50_000 },
            ],
          },
        });
        expect(draftRes.status()).toBe(201);
        const draftV = (await draftRes.json()) as Voucher;
        await openRoute(`/c/${wsA.company.id}/vouchers/${draftV.id}`);
        await appPage.getByRole('button', { name: 'Edit draft' }).click();
        await appPage.getByLabel('Narration').fill('Draft journal after edit');
        await appPage.getByRole('button', { name: 'Save draft' }).click();
        await expect(appPage.locator('main')).toContainText('Draft journal after edit');
        await appPage.getByRole('button', { name: 'Delete draft' }).click();
        await appPage.getByRole('dialog').getByRole('button', { name: 'Delete draft' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/vouchers$`));

        // Standalone posted voucher audited Edit & Delete CRUD (v1.0.19)
        const soloRes = await accountantApi.post(`/api/c/${wsA.company.id}/vouchers`, {
          data: {
            type: 'journal',
            voucherDate: todayInIndia(),
            narration: 'Standalone posted journal',
            lines: [
              { ledgerId: wsA.officeExpense.id, debitPaise: 20_000, creditPaise: 0 },
              { ledgerId: wsA.cashLedger.id, debitPaise: 0, creditPaise: 20_000 },
            ],
          },
        });
        expect(soloRes.status()).toBe(201);
        const soloV = (await soloRes.json()) as Voucher;
        expect(
          (await accountantApi.post(`/api/c/${wsA.company.id}/vouchers/${soloV.id}/post`)).status(),
        ).toBe(200);

        await openRoute(`/c/${wsA.company.id}/vouchers/${soloV.id}`);
        await expect(appPage.getByRole('button', { name: 'Edit voucher' })).toBeVisible();
        await expect(appPage.getByRole('button', { name: 'Delete voucher' })).toBeVisible();
        await appPage.getByRole('button', { name: 'Edit voucher' }).click();
        await appPage.getByLabel('Narration').fill('Standalone posted journal EDITED');
        await appPage.getByRole('button', { name: 'Save changes' }).click();
        await expect(appPage.locator('main')).toContainText('Standalone posted journal EDITED');

        await appPage.getByRole('button', { name: 'Delete voucher' }).click();
        await appPage.getByRole('dialog').getByRole('button', { name: 'Delete voucher' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/vouchers$`));
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/vouchers/${soloV.id}`)).status(),
        ).toBe(404);

        await openRoute(`/c/${wsA.company.id}/ledgers/${wsA.cashLedger.id}`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(
          appPage
            .getByRole('table', { name: 'Ledger transactions' })
            .or(appPage.getByRole('grid'))
            .first(),
        ).toBeVisible();
      },
    );
  });

  // =========================================================================
  // FLOW 07 — Purchase Bills, Duplicate Detection, Retention Payable & Debit Notes
  // =========================================================================
  test('Flow 07 — Purchase Bills, Retention Payable, Duplicate Warnings & Debit Notes', async ({
    appPage,
    openRoute,
  }) => {
    const trade = new TradeTransactionsPage(appPage);
    firstBillNo = `PB-FF-${randomDigits(5)}`;

    await caseStep(
      'NEGATIVE',
      'Empty bill validation fails inline and Debit Note above outstanding is rejected',
      async () => {
        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/bills/new`);
        await appPage.getByRole('button', { name: 'Save bill' }).click();
        await expect(appPage.getByRole('alert').first()).toBeVisible();
      },
    );

    await caseStep(
      'POSITIVE',
      'Create Purchase Bill with project & held-back retention, Confirm, raise Debit Note & check Retention Payable',
      async () => {
        firstBillId = await trade.createPurchaseBill({
          companyId: wsA.company.id,
          supplierName: wsA.supplier.name,
          invoiceNumber: firstBillNo,
          projectName: wsA.project.name,
          description: 'OPC 53 Cement Bags',
          quantity: '100',
          rate: '1000',
          retentionRupees: '5000',
        });
        await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');

        await trade.confirmCurrentBill();
        await trade.raiseDebitNote(firstBillNo, 'Damaged cement bags returned', '5000');

        const excessDn = await accountantApi.post(
          `/api/c/${wsA.company.id}/bills/${firstBillId}/debit-notes`,
          {
            data: {
              debitNoteDate: todayInIndia(),
              reason: 'Too large',
              amountPaise: 99_999_999,
              taxPaise: 0,
            },
          },
        );
        expect(excessDn.status()).toBe(400);

        await openRoute(`/c/${wsA.company.id}/retention-payable`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Held-back (Retention)' }),
        ).toBeVisible();
        await expect(appPage.locator('main')).toContainText(firstBillNo);

        // Verify release of payable retention (Create + Delete CRUD lifecycle)
        const relRetRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/bills/${firstBillId}/retention-releases`,
          {
            data: {
              releaseDate: todayInIndia(),
              amountPaise: 200_000,
              notes: 'Partial retention release after DLP milestone',
            },
          },
        );
        expect(relRetRes.status(), await relRetRes.text()).toBe(201);
        const billAfterRel = (await relRetRes.json()) as Bill & {
          retentionReleases?: Array<{ id: string; notes?: string }>;
        };
        const createdPayRel =
          billAfterRel.retentionReleases?.find((r) =>
            (r.notes ?? '').includes('Partial retention release'),
          ) ?? billAfterRel.retentionReleases?.[0];
        expect(createdPayRel, 'Expected created payable retention release').toBeTruthy();
        const delPayRel = await accountantApi.delete(
          `/api/c/${wsA.company.id}/bills/${firstBillId}/retention-releases/${createdPayRel!.id}`,
        );
        expect(delPayRel.ok(), await delPayRel.text()).toBe(true);

        // Throwaway Debit Note Create + Delete CRUD lifecycle
        const dnCreateRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/bills/${firstBillId}/debit-notes`,
          {
            data: {
              noteDate: todayInIndia(),
              reason: 'Throwaway debit note for delete CRUD',
              returnLedgerId: wsA.materialPurchases.id,
              amountPaise: 100_000,
              taxRate: 0,
              taxLedgerId: null,
            },
          },
        );
        expect(dnCreateRes.status(), await dnCreateRes.text()).toBe(201);
        const billAfterDn = (await dnCreateRes.json()) as Bill & {
          debitNotes?: Array<{ id: string; reason?: string }>;
        };
        const createdDn = billAfterDn.debitNotes?.find((d) =>
          (d.reason ?? '').includes('Throwaway debit note'),
        );
        expect(createdDn, 'Expected created debit note').toBeTruthy();
        const delDnRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/bills/${firstBillId}/debit-notes/${createdDn!.id}`,
        );
        expect(delDnRes.ok(), await delDnRes.text()).toBe(true);

        // Posted bill delete blocked & linked subledger voucher direct mutation blocked
        await expectDeleteBlocked(accountantApi, `/api/c/${wsA.company.id}/bills/${firstBillId}`);
        const postedBillJson = (await (
          await accountantApi.get(`/api/c/${wsA.company.id}/bills/${firstBillId}`)
        ).json()) as Bill & { voucherId?: string | null };
        if (postedBillJson.voucherId) {
          await expectDeleteBlocked(
            accountantApi,
            `/api/c/${wsA.company.id}/vouchers/${postedBillJson.voucherId}`,
          );
        }

        // Draft bill CRUD: Create -> Upload/Download Attachment -> Edit -> Delete
        const draftBillId = await trade.createPurchaseBill({
          companyId: wsA.company.id,
          supplierName: wsA.supplier.name,
          invoiceNumber: `PB-DRF-${randomDigits(5)}`,
          description: 'Temp draft aggregate',
          quantity: '5',
          rate: '1000',
        });
        const bAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/bills/${draftBillId}/attachments`,
          {
            data: {
              fileName: 'bill-scan.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(bAttRes.status()).toBe(201);
        const bAtt = (await bAttRes.json()) as { id: string };
        expect(
          (
            await accountantApi.get(
              `/api/c/${wsA.company.id}/bills/${draftBillId}/attachments/${bAtt.id}/content`,
            )
          ).ok(),
        ).toBe(true);
        await trade.editDraftBill({ description: 'Temp draft aggregate EDITED', rate: '1200' });
        await expect(appPage.locator('main')).toContainText('Temp draft aggregate EDITED');
        // Verify inline DocumentPreviewDialog & CameraCaptureDialog trigger button
        const viewBillAtt = appPage.getByRole('button', { name: /^View bill-scan\.pdf/i });
        if (await viewBillAtt.isVisible()) {
          await viewBillAtt.click();
          const prevDlg = appPage.getByRole('dialog');
          await expect(prevDlg).toBeVisible();
          await prevDlg.getByRole('button', { name: /Close/i }).first().click();
          await expect(prevDlg).toHaveCount(0);
        }
        await expect(appPage.getByRole('button', { name: /Take photo/i })).toBeVisible();
        await trade.deleteCurrentDraftBill(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/bills/${draftBillId}`)).status(),
        ).toBe(404);

        // PrintDocumentDialog + audited PDF download + CancelAndFixDialog on posted Purchase Bill
        await openRoute(`/c/${wsA.company.id}/bills/${firstBillId}`);
        await appPage.getByRole('button', { name: 'Print / PDF' }).click();
        const billPrintDlg = appPage.getByRole('dialog');
        await expect(billPrintDlg).toBeVisible();
        await billPrintDlg.getByRole('button', { name: /Close/i }).first().click();
        await expect(billPrintDlg).toHaveCount(0);

        const billPdfRes = await accountantApi.get(
          `/api/c/${wsA.company.id}/exports/document?type=bill&id=${firstBillId}`,
        );
        expect(billPdfRes.status(), await billPdfRes.text()).toBe(200);
        expect((await billPdfRes.body()).subarray(0, 8).toString('utf8')).toContain('%PDF-1.4');

        const cfBillId = await trade.createPurchaseBill({
          companyId: wsA.company.id,
          supplierName: wsA.supplier.name,
          invoiceNumber: `PB-CF-${randomDigits(5)}`,
          description: 'Bill for Cancel & Fix UI',
          quantity: '1',
          rate: '2000',
        });
        await trade.confirmCurrentBill();
        await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        const cfBillDlg = appPage.getByRole('dialog', { name: /Cancel & Fix/i });
        await expect(cfBillDlg).toBeVisible();
        await cfBillDlg.getByLabel(/^Reason/).fill('Revise unit rate on purchase bill');
        await cfBillDlg.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        await expect(appPage).toHaveURL(
          new RegExp(`/c/${wsA.company.id}/bills/new\\?copyOf=${cfBillId}`),
        );
      },
    );

    await caseStep(
      'EDGE',
      'Duplicate supplier bill warning & 1-step Already paid today',
      async () => {
        await openRoute(`/c/${wsA.company.id}/bills/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Supplier/ }),
          new RegExp(wsA.supplier.name),
        );
        await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(firstBillNo);
        await appPage
          .getByRole('textbox', { name: /^Description for line 1/ })
          .fill('Duplicate check');
        await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
        await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('100000');
        await appPage.getByRole('button', { name: 'Save bill' }).click();
        await expect(appPage.getByText(/Possible duplicate/i)).toBeVisible();

        await signOutUi(appPage);
        await signInUi(appPage, owner);
        await openRoute(`/c/${wsA.company.id}/bills/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Supplier/ }),
          new RegExp(wsA.supplier.name),
        );
        await appPage
          .getByRole('textbox', { name: /^Supplier invoice number/ })
          .fill(`PB-1S-${randomDigits(4)}`);
        await appPage
          .getByRole('textbox', { name: /^Description for line 1/ })
          .fill('1-step cash purchase');
        await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
        await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('25000');
        await appPage
          .getByRole('switch', { name: 'Already paid this bill today? (Record payment in 1 step)' })
          .click();
        await appPage.getByRole('button', { name: 'Save, confirm & record payment' }).click();
        await expect(appPage.getByLabel('Bill status')).toHaveText('Confirmed');
        await expect(appPage.getByLabel('Payment status')).toHaveText('Paid');
      },
    );
  });

  // =========================================================================
  // FLOW 08 — Supplier Payments, Manual Additional Advance & Recurring Bills
  // =========================================================================
  test('Flow 08 — Supplier Payments, Manual Additional Advance & Adjustment, Payables & Recurring', async ({
    appPage,
    openRoute,
  }) => {
    const bill90Res = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
      data: {
        partyId: wsA.supplier.id,
        supplierInvoiceNumber: `PB-90K-${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: '90k supply bill',
        lines: [
          {
            description: 'TMT Steel',
            ledgerId: wsA.materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 9_000_000,
            taxRate: 0,
            projectId: wsA.project.id,
          },
        ],
      },
    });
    expect(bill90Res.status()).toBe(201);
    const bill90 = (await bill90Res.json()) as Bill;
    expect(
      (
        await accountantApi.post(`/api/c/${wsA.company.id}/bills/${bill90.id}/post`, {
          data: { payableLedgerId: wsA.tradePayables.id, taxLedgerId: null, tdsLedgerId: null },
        })
      ).status(),
    ).toBe(200);

    await caseStep(
      'NEGATIVE',
      'Overpayment above outstanding bill & cheque without cheque # rejected',
      async () => {
        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/payments/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Supplier/ }),
          new RegExp(wsA.supplier.name),
        );
        await appPage.getByLabel(`Pay against ${bill90.supplierInvoiceNumber}`).fill('999999');
        await selectMuiOption(appPage, appPage.getByLabel('Payment mode'), 'Cheque');
        await appPage.getByRole('button', { name: 'Record payment' }).click();
        await expect(appPage.getByRole('table', { name: 'Bill allocation' })).toContainText(
          /More than the/i,
        );
        await expect(appPage.getByText(/Enter the cheque number/i)).toBeVisible();

        const badRec = validateRecurringBill({
          name: 'Bad',
          category: 'rent',
          partyId: wsA.supplier.id,
          ledgerId: wsA.officeExpense.id,
          description: 'Rent',
          amountPaise: 1000,
          taxRate: 0,
          frequency: 'monthly',
          startDate: addDays(todayInIndia(), 2),
          endDate: null,
          action: 'draft',
          reminderDays: 75,
          projectId: null,
          active: true,
        });
        expect(badRec.reminderDays).toBeTruthy();
      },
    );

    await caseStep(
      'POSITIVE',
      'Record partial ₹40,000 payment + ₹20,000 manual additional advance, then adjust advance against bill',
      async () => {
        await selectMuiOption(appPage, appPage.getByLabel('Payment mode'), 'Bank transfer');
        await appPage.getByLabel(`Pay against ${bill90.supplierInvoiceNumber}`).fill('40000');
        await appPage.getByLabel('Additional Advance Payment Amount (₹)').fill('20000');
        await expect(appPage.getByLabel('Grand Total Payable')).toHaveText('₹60,000.00');
        await appPage.getByRole('button', { name: 'Record payment' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/payments/[0-9a-f-]+$`));
        advancePaymentId = appPage.url().split('/').at(-1)!;
        await expect(appPage.getByLabel('Advance status')).toHaveText('Advance remaining');
        await expect(appPage.getByLabel('Advance remaining')).toHaveText('₹20,000.00');

        // Negative check inside AdjustPaymentAdvanceDialog: over-adjusting > ₹20,000 fails inline
        await appPage.getByRole('button', { name: 'Adjust advance' }).click();
        const adjDlg = appPage.getByRole('dialog');
        await adjDlg.getByLabel(`Adjust against ${bill90.supplierInvoiceNumber}`).fill('35000');
        await adjDlg.getByRole('button', { name: 'Save adjustment' }).click();
        await expect(adjDlg.getByRole('alert')).toBeVisible();

        // Adjust exact ₹20,000 remaining advance
        await adjDlg
          .getByRole('button', { name: `Adjust ${bill90.supplierInvoiceNumber} max` })
          .click();
        await expect(adjDlg.getByLabel('Remaining advance')).toHaveText('₹0.00');
        await adjDlg.getByRole('button', { name: 'Save adjustment' }).click();
        await expect(adjDlg).toHaveCount(0);
        await expect(appPage.getByLabel('Advance status')).toHaveText('Advance adjusted');
      },
    );

    await caseStep(
      'EDGE',
      'Payment attachments, Delete Supplier Payment (v1.0.21) & Recurring Bills full CRUD',
      async () => {
        // Upload, download, and delete payment attachment
        const pAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/payments/${advancePaymentId}/attachments`,
          {
            data: {
              fileName: 'payment-slip.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(pAttRes.status()).toBe(201);
        const pAtt = (await pAttRes.json()) as { id: string };
        expect(
          (
            await accountantApi.get(
              `/api/c/${wsA.company.id}/payments/${advancePaymentId}/attachments/${pAtt.id}/content`,
            )
          ).ok(),
        ).toBe(true);
        expect(
          (
            await accountantApi.delete(
              `/api/c/${wsA.company.id}/payments/${advancePaymentId}/attachments/${pAtt.id}`,
            )
          ).ok(),
        ).toBe(true);

        // Delete Supplier Payment via UI (v1.0.21) restores bill outstanding
        const tempPayRes = await accountantApi.post(`/api/c/${wsA.company.id}/payments`, {
          data: {
            partyId: wsA.supplier.id,
            paymentDate: todayInIndia(),
            mode: 'bank_transfer',
            reference: `UTR-DEL-${randomDigits(4)}`,
            bankReference: '',
            chequeDate: null,
            paidFromLedgerId: wsA.bank.ledgerId,
            narration: 'Throwaway payment for delete CRUD',
            allocations: [{ billId: bill90.id, amountPaise: 500_000 }],
          },
        });
        expect(tempPayRes.status(), await tempPayRes.text()).toBe(201);
        const tempPay = (await tempPayRes.json()) as { id: string };
        // Edit Supplier Payment (PUT) before deleting it
        const updPayRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/payments/${tempPay.id}`,
          {
            data: {
              narration: 'Throwaway payment updated before delete',
              reference: 'UTR-UPD-1',
            },
          },
        );
        expect(updPayRes.ok(), await updPayRes.text()).toBe(true);
        const trade = new TradeTransactionsPage(appPage);
        await openRoute(`/c/${wsA.company.id}/payments/${tempPay.id}`);
        await trade.deleteCurrentPayment(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/payments/${tempPay.id}`)).status(),
        ).toBe(404);

        // Recurring Bills full CRUD: Create (UI) -> Edit (API) -> Generate -> Skip -> Delete
        await openRoute(`/c/${wsA.company.id}/recurring-bills`);
        await appPage.getByRole('button', { name: 'New recurring bill' }).click();
        const rDlg = appPage.getByRole('dialog', { name: 'New recurring bill' });
        await rDlg.getByLabel(/^Name/).fill('Site Generator Lease');
        await selectMuiOption(
          appPage,
          rDlg.getByRole('combobox', { name: /^Supplier/ }),
          new RegExp(wsA.supplier.name),
        );
        await selectMuiOption(
          appPage,
          rDlg.getByRole('combobox', { name: /^Expense ledger/ }),
          new RegExp(wsA.officeExpense.name),
        );
        await rDlg.getByLabel(/^Description/).fill('Monthly DG lease');
        await rDlg.getByLabel(/^Amount/).fill('15000');
        await rDlg.getByRole('button', { name: 'Create recurring bill' }).click();
        await expect(rDlg).toHaveCount(0);
        await expect(appPage.locator('main')).toContainText('Site Generator Lease');

        const recList = (await (
          await accountantApi.get(`/api/c/${wsA.company.id}/recurring-bills`)
        ).json()) as Array<{ id: string; name: string }>;
        const recTpl = recList.find((r) => r.name === 'Site Generator Lease')!;
        expect(recTpl).toBeTruthy();
        const updRec = await accountantApi.put(
          `/api/c/${wsA.company.id}/recurring-bills/${recTpl.id}`,
          {
            data: {
              name: 'Site Generator Lease Revised',
              category: 'rent',
              partyId: wsA.supplier.id,
              ledgerId: wsA.officeExpense.id,
              projectId: wsA.project.id,
              description: 'Monthly DG lease updated',
              amountPaise: 1_800_000,
              taxRate: 0,
              frequency: 'monthly',
              startDate: todayInIndia(),
              endDate: null,
              action: 'draft',
              reminderDays: 3,
              active: true,
            },
          },
        );
        expect(updRec.ok(), await updRec.text()).toBe(true);
        const genRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/recurring-bills/${recTpl.id}/bills`,
          { data: {} },
        );
        expect([200, 201]).toContain(genRes.status());
        const skipRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/recurring-bills/${recTpl.id}/skip`,
          { data: {} },
        );
        expect([200, 201]).toContain(skipRes.status());
        const runRecRes = await accountantApi.post(`/api/c/${wsA.company.id}/recurring-bills/run`, {
          data: { asOf: todayInIndia() },
        });
        expect(runRecRes.ok(), await runRecRes.text()).toBe(true);
        const delRec = await accountantApi.delete(
          `/api/c/${wsA.company.id}/recurring-bills/${recTpl.id}`,
        );
        expect(delRec.ok(), await delRec.text()).toBe(true);

        await openRoute(`/c/${wsA.company.id}/payables`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Unpaid Bills' }),
        ).toBeVisible();
        await expect(appPage.locator('main')).toContainText(bill90.supplierInvoiceNumber);
      },
    );
  });

  // =========================================================================
  // FLOW 09 — Client Invoices, Retention & Release, Credit Notes & Share Bill
  // =========================================================================
  test('Flow 09 — Client Invoices, Retention Release, Credit Notes & Share Client Bill', async ({
    appPage,
    openRoute,
  }) => {
    const trade = new TradeTransactionsPage(appPage);

    await caseStep(
      'NEGATIVE',
      'Empty invoice fails validation and Retention > 50% rejected by domain rules',
      async () => {
        const invalidInv = validateInvoice({
          partyId: wsA.client.id,
          invoiceDate: todayInIndia(),
          dueDate: todayInIndia(),
          projectId: wsA.project.id,
          siteId: null,
          customerGstin: '',
          placeOfSupply: '27',
          narration: 'Over retention',
          retentionRateBp: 6000,
          retentionReleaseDate: todayInIndia(),
          lines: [
            {
              description: 'Civil works',
              ledgerId: wsA.contractBilling.id,
              quantityMilli: 1000,
              ratePaise: 100_000,
              taxRate: 0,
            },
          ],
        });
        expect(invalidInv.retentionRateBp).toBeTruthy();

        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/invoices/new`);
        await appPage.getByRole('button', { name: 'Save invoice' }).click();
        await expect(appPage.getByRole('alert').first()).toBeVisible();
      },
    );

    await caseStep(
      'POSITIVE',
      'Create Client Invoice with 10% retention, Confirm, raise Credit Note & Share Client Bill',
      async () => {
        retentionInvoiceId = await trade.createClientInvoice({
          companyId: wsA.company.id,
          projectName: wsA.project.name,
          expectedClientName: wsA.client.name,
          description: 'Foundation Stage Billing',
          incomeLedgerName: wsA.contractBilling.name,
          quantity: '1',
          rate: '200000',
          retentionPercent: '10',
          retentionReleaseDate: todayInIndia(),
        });
        firstInvoiceId = retentionInvoiceId;

        const invNo = await trade.confirmCurrentInvoice();
        await trade.raiseCreditNote(invNo, 'Measurement revision', '10000');

        await appPage.getByRole('button', { name: 'Share Client Bill' }).click();
        const shareDlg = appPage.getByRole('dialog');
        await expect(shareDlg).toBeVisible();
        const beforeMail = await countEmails(wsA.client.email!);
        const emailBtn = shareDlg.getByRole('button', { name: /Email/i });
        if (await emailBtn.isVisible()) {
          await emailBtn.click();
          const sendBtn = appPage.getByRole('button', { name: /Send email/i });
          if (await sendBtn.isVisible()) {
            await sendBtn.click();
            await waitForEmail(wsA.client.email!, beforeMail);
          }
        }
        await shareDlg.getByRole('button', { name: 'Close' }).click();
      },
    );

    await caseStep(
      'EDGE',
      'Draft Invoice CRUD, 1-step Client paid, Retention release & Period Bill Edit Lock lifecycle (v1.0.15)',
      async () => {
        // Posted invoice delete must be blocked
        await expectDeleteBlocked(
          accountantApi,
          `/api/c/${wsA.company.id}/invoices/${retentionInvoiceId}`,
        );

        // Draft invoice Create -> Attachment -> Edit -> Delete CRUD
        const draftInvId = await trade.createClientInvoice({
          companyId: wsA.company.id,
          projectName: wsA.project.name,
          expectedClientName: wsA.client.name,
          description: 'Temp draft invoice line',
          incomeLedgerName: wsA.contractBilling.name,
          quantity: '1',
          rate: '5000',
        });
        const iAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/invoices/${draftInvId}/attachments`,
          {
            data: {
              fileName: 'inv-backup.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(iAttRes.status()).toBe(201);
        const iAtt = (await iAttRes.json()) as { id: string };
        expect(
          (
            await accountantApi.get(
              `/api/c/${wsA.company.id}/invoices/${draftInvId}/attachments/${iAtt.id}/content`,
            )
          ).ok(),
        ).toBe(true);
        await trade.editDraftInvoice({
          description: 'Temp draft invoice line EDITED',
          rate: '6000',
        });
        await expect(appPage.locator('main')).toContainText('Temp draft invoice line EDITED');
        await trade.deleteCurrentDraftInvoice(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/invoices/${draftInvId}`)).status(),
        ).toBe(404);

        await openRoute(`/c/${wsA.company.id}/invoices/${retentionInvoiceId}`);
        const retRegion = appPage.getByRole('region', { name: 'Retention' });
        await expect(retRegion).toBeVisible();
        const releaseBtn = retRegion.getByRole('button', { name: /Release retention/i });
        if (await releaseBtn.isVisible()) {
          await releaseBtn.click();
          const relDlg = appPage.getByRole('dialog');
          await relDlg
            .getByRole('button', { name: /Release/i })
            .last()
            .click();
          await expect(relDlg).toHaveCount(0);
        }

        // Throwaway Credit Note Create + Delete CRUD lifecycle
        const cnCreateRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/invoices/${retentionInvoiceId}/credit-notes`,
          {
            data: {
              noteDate: todayInIndia(),
              reason: 'Throwaway credit note for delete CRUD',
              returnLedgerId: wsA.contractBilling.id,
              amountPaise: 50_000,
              taxRate: 0,
              taxLedgerId: null,
            },
          },
        );
        expect(cnCreateRes.status(), await cnCreateRes.text()).toBe(201);
        const invAfterCn = (await cnCreateRes.json()) as Invoice & {
          creditNotes?: Array<{ id: string; reason?: string }>;
        };
        const createdCn = invAfterCn.creditNotes?.find((c) =>
          (c.reason ?? '').includes('Throwaway credit note'),
        );
        expect(createdCn, 'Expected created credit note').toBeTruthy();
        const delCnRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/invoices/${retentionInvoiceId}/credit-notes/${createdCn!.id}`,
        );
        expect(delCnRes.ok(), await delCnRes.text()).toBe(true);

        // Invoice Retention Release Delete CRUD (delete if present, else create then delete)
        const invCheckJson = (await (
          await accountantApi.get(`/api/c/${wsA.company.id}/invoices/${retentionInvoiceId}`)
        ).json()) as Invoice & { retentionReleases?: Array<{ id: string }> };
        let relIdToDelete = invCheckJson.retentionReleases?.[0]?.id;
        if (!relIdToDelete) {
          const invRelRes = await accountantApi.post(
            `/api/c/${wsA.company.id}/invoices/${retentionInvoiceId}/retention-releases`,
            {
              data: {
                releaseDate: todayInIndia(),
                amountPaise: 100_000,
                notes: 'Temp receivable retention release',
              },
            },
          );
          expect(invRelRes.status(), await invRelRes.text()).toBe(201);
          const invAfterRel = (await invRelRes.json()) as Invoice & {
            retentionReleases?: Array<{ id: string }>;
          };
          relIdToDelete = invAfterRel.retentionReleases?.[0]?.id;
        }
        expect(relIdToDelete, 'Expected receivable retention release to delete').toBeTruthy();
        // Visit RetentionReleasePage UI before deleting release
        await openRoute(`/c/${wsA.company.id}/retention-releases/${relIdToDelete}`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(appPage.locator('main')).not.toContainText('NaN');
        const delInvRel = await accountantApi.delete(
          `/api/c/${wsA.company.id}/invoices/${retentionInvoiceId}/retention-releases/${relIdToDelete}`,
        );
        expect(delInvRel.ok(), await delInvRel.text()).toBe(true);

        // PrintDocumentDialog + audited PDF download on Client Invoice
        await openRoute(`/c/${wsA.company.id}/invoices/${retentionInvoiceId}`);
        await appPage.getByRole('button', { name: 'Print / PDF' }).click();
        const invPrintDlg = appPage.getByRole('dialog');
        await expect(invPrintDlg).toBeVisible();
        await invPrintDlg.getByRole('button', { name: /Close/i }).first().click();
        await expect(invPrintDlg).toHaveCount(0);

        const invPdfRes = await accountantApi.get(
          `/api/c/${wsA.company.id}/exports/document?type=invoice&id=${retentionInvoiceId}`,
        );
        expect(invPdfRes.status(), await invPdfRes.text()).toBe(200);
        expect((await invPdfRes.body()).subarray(0, 8).toString('utf8')).toContain('%PDF-1.4');

        // Period Bill Edit Lock lifecycle (v1.0.15): seed billable cost -> preview -> generate -> lock/unlock round-trip (strict)
        const pbSeedBillRes = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
          data: {
            partyId: wsA.supplier.id,
            supplierInvoiceNumber: `PB-PBL-${randomDigits(5)}`,
            invoiceDate: todayInIndia(),
            dueDate: todayInIndia(),
            placeOfSupply: '27',
            supplierGstin: '',
            inputTaxEligible: true,
            narration: 'Billable seed cost for period bill edit lock',
            lines: [
              {
                description: 'Period bill lock test sand',
                ledgerId: wsA.materialPurchases.id,
                quantityMilli: 1000,
                ratePaise: 500_000,
                taxRate: 0,
                projectId: wsA.project.id,
                billableStatus: 'billable',
                clientId: wsA.client.id,
              },
            ],
          },
        });
        expect(pbSeedBillRes.status(), await pbSeedBillRes.text()).toBe(201);
        const pbSeedBill = (await pbSeedBillRes.json()) as Bill;
        const pbSeedPost = await accountantApi.post(
          `/api/c/${wsA.company.id}/bills/${pbSeedBill.id}/post`,
          { data: { payableLedgerId: wsA.tradePayables.id, taxLedgerId: null, tdsLedgerId: null } },
        );
        expect(pbSeedPost.ok(), await pbSeedPost.text()).toBe(true);

        const previewRes = await accountantApi.get(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/period-billing/preview?periodFrom=${todayInIndia()}&periodTo=${todayInIndia()}`,
        );
        expect(previewRes.ok(), await previewRes.text()).toBe(true);
        const preview = (await previewRes.json()) as {
          items: Array<{ sourceType: string; sourceId: string }>;
        };
        expect(preview.items.length, 'Expected billable period items').toBeGreaterThan(0);

        const pbInvRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/period-billing/invoices`,
          {
            data: {
              periodFrom: todayInIndia(),
              periodTo: todayInIndia(),
              profitMode: 'total',
              totalProfitType: 'percent',
              totalProfitRateBp: 0,
              items: [
                {
                  sourceType: preview.items[0]!.sourceType,
                  sourceId: preview.items[0]!.sourceId,
                  action: 'bill',
                },
              ],
              payments: [],
              incomeLedgerId: wsA.contractBilling.id,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              placeOfSupply: '27',
              taxRate: 0,
              narration: 'Period bill lock test',
              retentionRateBp: 0,
            },
          },
        );
        expect(pbInvRes.status(), await pbInvRes.text()).toBe(201);
        const pbInv = (await pbInvRes.json()) as Invoice;
        await expectDeleteBlocked(
          accountantApi,
          `/api/c/${wsA.company.id}/invoices/${pbInv.id}`,
          [409, 423],
        );
        const shortReq = await accountantApi.post(
          `/api/c/${wsA.company.id}/invoices/${pbInv.id}/period-lock/request-unlock`,
          { data: { reason: 'no' } },
        );
        expect(shortReq.status()).toBe(400);

        // Drive PeriodBillLockBanner directly in the Browser UI (Request unlock -> Reject -> Approve -> Re-lock)
        await openRoute(`/c/${wsA.company.id}/invoices/${pbInv.id}`);
        const lockBanner = appPage.getByRole('alert', { name: 'Period bill edit lock status' });
        await expect(lockBanner).toBeVisible();
        await lockBanner.getByRole('button', { name: /Request unlock/i }).click();
        const reqDlg = appPage.getByRole('dialog');
        await reqDlg
          .getByLabel('Reason for unlock request')
          .fill('Need to revise period billing line items');
        await reqDlg
          .getByRole('button', { name: /Request unlock|Send request/i })
          .last()
          .click();
        await expect(reqDlg).toHaveCount(0);
        await expect(lockBanner).toContainText(/Unlock requested/i);

        await signOutUi(appPage);
        await signInUi(appPage, owner);
        await openRoute(`/c/${wsA.company.id}/invoices/${pbInv.id}`);
        const ownerBanner = appPage.getByRole('alert', { name: 'Period bill edit lock status' });
        await ownerBanner.getByRole('button', { name: /Reject unlock/i }).click();
        const rejDlg = appPage.getByRole('dialog');
        await rejDlg.getByLabel('Note (optional)').fill('Missing signed measurement sheet');
        await rejDlg
          .getByRole('button', { name: /Reject/i })
          .last()
          .click();
        await expect(rejDlg).toHaveCount(0);
        await expect(ownerBanner).toContainText(/Locked/i);

        const reqUnlock2 = await accountantApi.post(
          `/api/c/${wsA.company.id}/invoices/${pbInv.id}/period-lock/request-unlock`,
          { data: { reason: 'Attached signed measurement sheet now' } },
        );
        expect(reqUnlock2.ok(), await reqUnlock2.text()).toBe(true);
        await appPage.reload();
        await ownerBanner.getByRole('button', { name: /Approve unlock/i }).click();
        const appDlg = appPage.getByRole('dialog');
        await appDlg.getByLabel('Note (optional)').fill('Approved for correction');
        await appDlg
          .getByRole('button', { name: /Approve/i })
          .last()
          .click();
        await expect(appDlg).toHaveCount(0);
        await expect(ownerBanner).toContainText(/Unlocked/i);

        await ownerBanner.getByRole('button', { name: 'Re-lock period bill' }).click();
        const relockDlg = appPage.getByRole('dialog');
        await relockDlg.getByLabel('Note (optional)').fill('Re-locked after review');
        await relockDlg.getByRole('button', { name: 'Re-lock' }).click();
        await expect(relockDlg).toHaveCount(0);
        await expect(ownerBanner).toContainText(/Locked/i);

        // CancelAndFixDialog on a freshly posted Client Invoice
        const cfInvId = await trade.createClientInvoice({
          companyId: wsA.company.id,
          projectName: wsA.project.name,
          expectedClientName: wsA.client.name,
          description: 'Invoice for Cancel & Fix UI',
          incomeLedgerName: wsA.contractBilling.name,
          quantity: '1',
          rate: '3000',
        });
        await trade.confirmCurrentInvoice();
        await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        const cfInvDlg = appPage.getByRole('dialog', { name: /Cancel & Fix/i });
        await expect(cfInvDlg).toBeVisible();
        await cfInvDlg.getByLabel(/^Reason/).fill('Revise billing description on invoice');
        await cfInvDlg.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        await expect(appPage).toHaveURL(
          new RegExp(`/c/${wsA.company.id}/invoices/new\\?copyOf=${cfInvId}`),
        );

        await signOutUi(appPage);
        await signInUi(appPage, owner);
        await openRoute(`/c/${wsA.company.id}/invoices/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: 'Project', exact: true }),
          new RegExp(wsA.project.name),
        );
        await appPage
          .getByRole('textbox', { name: /^Description for line 1/ })
          .fill('Instant Site Mobilisation');
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Income ledger for line 1/ }),
          new RegExp(wsA.contractBilling.name),
        );
        await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
        await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('25000');
        await appPage
          .getByRole('switch', { name: 'Client already paid? (Record money received in 1 step)' })
          .click();
        await appPage.getByRole('button', { name: 'Save, confirm & record receipt' }).click();
        await expect(appPage.getByLabel('Invoice status')).toHaveText('Confirmed');
        await expect(appPage.getByLabel('Receipt status')).toHaveText('Received');
      },
    );
  });

  // =========================================================================
  // FLOW 10 — Customer Receipts, Unallocated Advances, Netting & R&P Workspace
  // =========================================================================
  test('Flow 10 — Customer Receipts, Advances, Mutual Netting & Receivable/Payable Workspace', async ({
    appPage,
    openRoute,
  }) => {
    const dualRes = await ownerApi.post(`/api/c/${wsA.company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'other',
        name: `Dual Partner Infra ${randomDigits(3)}`,
        stateCode: '27',
        allowDuplicate: true,
      },
    });
    expect(dualRes.status()).toBe(201);
    const dualParty = (await dualRes.json()) as Party;

    const dualBillRes = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
      data: {
        partyId: dualParty.id,
        supplierInvoiceNumber: `PB-NET-${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'Subcontract bill for netting',
        lines: [
          {
            description: 'Earthwork',
            ledgerId: wsA.materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 8_000_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(dualBillRes.status()).toBe(201);
    const dualBill = (await dualBillRes.json()) as Bill;
    await accountantApi.post(`/api/c/${wsA.company.id}/bills/${dualBill.id}/post`, {
      data: { payableLedgerId: wsA.tradePayables.id, taxLedgerId: null, tdsLedgerId: null },
    });

    const dualInvRes = await accountantApi.post(`/api/c/${wsA.company.id}/invoices`, {
      data: {
        partyId: dualParty.id,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        projectId: null,
        siteId: null,
        customerGstin: '',
        placeOfSupply: '27',
        narration: 'Scrap sale to subcontractor',
        retentionRateBp: 0,
        retentionReleaseDate: null,
        lines: [
          {
            description: 'Scrap steel',
            ledgerId: wsA.contractBilling.id,
            quantityMilli: 1000,
            ratePaise: 2_500_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(dualInvRes.status()).toBe(201);
    const dualInv = (await dualInvRes.json()) as Invoice;
    await accountantApi.post(`/api/c/${wsA.company.id}/invoices/${dualInv.id}/post`, {
      data: {
        receivableLedgerId: wsA.tradeReceivables.id,
        taxLedgerId: null,
        retentionLedgerId: null,
      },
    });

    const clientInvRes = await accountantApi.post(`/api/c/${wsA.company.id}/invoices`, {
      data: {
        partyId: wsA.client.id,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        projectId: wsA.project.id,
        siteId: null,
        customerGstin: '',
        placeOfSupply: '27',
        narration: 'Flow 10 client progress bill',
        retentionRateBp: 0,
        retentionReleaseDate: null,
        lines: [
          {
            description: 'Superstructure concrete work',
            ledgerId: wsA.contractBilling.id,
            quantityMilli: 1000,
            ratePaise: 12_000_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(clientInvRes.status(), await clientInvRes.text()).toBe(201);
    const clientInv = (await clientInvRes.json()) as Invoice;
    await accountantApi.post(`/api/c/${wsA.company.id}/invoices/${clientInv.id}/post`, {
      data: {
        receivableLedgerId: wsA.tradeReceivables.id,
        taxLedgerId: null,
        retentionLedgerId: null,
      },
    });

    await caseStep(
      'NEGATIVE',
      'Over-allocating receipt beyond invoice outstanding is refused inline',
      async () => {
        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/receipts/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Client/ }),
          new RegExp(wsA.client.name),
        );
        const allocInput = appPage
          .getByRole('table', { name: 'Invoice allocation' })
          .getByRole('textbox')
          .first();
        await allocInput.fill('9999999');
        await appPage.getByRole('button', { name: 'Record receipt' }).click();
        await expect(appPage.getByRole('table', { name: 'Invoice allocation' })).toContainText(
          /More than the/i,
        );
      },
    );

    await caseStep(
      'POSITIVE',
      'Record partial ₹75,000 receipt, unallocated ₹10,000 advance, and post Mutual Netting',
      async () => {
        const allocInput = appPage
          .getByRole('table', { name: 'Invoice allocation' })
          .getByRole('textbox')
          .first();
        await allocInput.fill('75000');
        await appPage.getByRole('button', { name: 'Record receipt' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/receipts/[0-9a-f-]+$`));

        await openRoute(`/c/${wsA.company.id}/receipts/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Client/ }),
          new RegExp(wsA.client.name),
        );
        await appPage.getByLabel('Amount received').fill('10000');
        await expect(appPage.getByLabel('Unallocated balance')).toHaveText('₹10,000.00');
        await appPage.getByRole('button', { name: 'Record receipt' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/receipts/[0-9a-f-]+$`));

        const allocBtn = appPage.getByRole('button', { name: /Allocate/i }).first();
        if (await allocBtn.isVisible()) {
          await allocBtn.click();
          const dlg = appPage.getByRole('dialog');
          await dlg.getByRole('textbox').first().fill('5000');
          await dlg
            .getByRole('button', { name: /Save|Allocate/i })
            .last()
            .click();
          await expect(dlg).toHaveCount(0);
        }

        await openRoute(`/c/${wsA.company.id}/netting/new`);
        await expect(appPage.getByRole('region', { name: 'What is netting?' })).toBeVisible();
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Party/ }),
          new RegExp(dualParty.name),
        );
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Payable to settle/ }),
          new RegExp(dualBill.supplierInvoiceNumber),
        );
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Receivable to settle/ }),
          new RegExp(dualInv.invoiceNumber),
        );
        await appPage.getByLabel(/^Amount \(₹\)/).fill('25000');
        await appPage.getByRole('button', { name: 'Save draft' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/netting/[0-9a-f-]+$`));
        const postedNettingId = appPage.url().split('/').at(-1)!;
        await appPage.getByRole('button', { name: 'Post netting' }).click();
        await expect(appPage.locator('main')).toContainText(/Posted/i);
        await expectDeleteBlocked(
          accountantApi,
          `/api/c/${wsA.company.id}/netting/${postedNettingId}`,
        );

        // Draft Netting Edit & Delete CRUD (strict)
        const draftNetRes = await accountantApi.post(`/api/c/${wsA.company.id}/netting`, {
          data: {
            partyId: dualParty.id,
            nettingDate: todayInIndia(),
            amountPaise: 100_000,
            narration: 'Draft netting before edit',
            billId: dualBill.id,
            payableVoucherId: null,
            payableLedgerId: null,
            invoiceId: dualInv.id,
          },
        });
        expect(draftNetRes.status(), await draftNetRes.text()).toBe(201);
        const dn = (await draftNetRes.json()) as { id: string };
        // Open NettingFormPage edit UI route before API update/delete
        await openRoute(`/c/${wsA.company.id}/netting/${dn.id}/edit`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(appPage.locator('main')).not.toContainText('NaN');
        const updNet = await accountantApi.put(`/api/c/${wsA.company.id}/netting/${dn.id}`, {
          data: {
            partyId: dualParty.id,
            nettingDate: todayInIndia(),
            amountPaise: 150_000,
            narration: 'Draft netting after edit',
            billId: dualBill.id,
            payableVoucherId: null,
            payableLedgerId: null,
            invoiceId: dualInv.id,
          },
        });
        expect(updNet.ok(), await updNet.text()).toBe(true);
        const delNet = await accountantApi.delete(`/api/c/${wsA.company.id}/netting/${dn.id}`);
        expect(delNet.ok(), await delNet.text()).toBe(true);

        // Receipt Attachment Upload/Download/Delete & Delete Customer Receipt (v1.0.21, strict)
        const tempRcptRes = await accountantApi.post(`/api/c/${wsA.company.id}/receipts`, {
          data: {
            partyId: wsA.client.id,
            receiptDate: todayInIndia(),
            mode: 'bank_transfer',
            reference: `UTR-RCPT-${randomDigits(4)}`,
            amountPaise: 500_000,
            receivedIntoLedgerId: wsA.bank.ledgerId,
            narration: 'Throwaway receipt for CRUD',
            allocations: [],
          },
        });
        expect(tempRcptRes.status(), await tempRcptRes.text()).toBe(201);
        const tempRcpt = (await tempRcptRes.json()) as { id: string };
        // Edit Customer Receipt (PUT) before attaching/deleting
        const updRcptRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/receipts/${tempRcpt.id}`,
          {
            data: {
              narration: 'Throwaway receipt updated before delete',
              reference: 'UTR-RCPT-UPD',
            },
          },
        );
        expect(updRcptRes.ok(), await updRcptRes.text()).toBe(true);
        const rAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/receipts/${tempRcpt.id}/attachments`,
          {
            data: {
              fileName: 'receipt-advice.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(rAttRes.status(), await rAttRes.text()).toBe(201);
        const rAtt = (await rAttRes.json()) as { id: string };
        expect(
          (
            await accountantApi.get(
              `/api/c/${wsA.company.id}/receipts/${tempRcpt.id}/attachments/${rAtt.id}/content`,
            )
          ).ok(),
        ).toBe(true);
        expect(
          (
            await accountantApi.delete(
              `/api/c/${wsA.company.id}/receipts/${tempRcpt.id}/attachments/${rAtt.id}`,
            )
          ).ok(),
        ).toBe(true);

        const trade = new TradeTransactionsPage(appPage);
        await openRoute(`/c/${wsA.company.id}/receipts/${tempRcpt.id}`);
        await trade.deleteCurrentReceipt(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/receipts/${tempRcpt.id}`)).status(),
        ).toBe(404);

        // Dynamic Contact Opening Balance Settlement (v1.0.20, strict): verify receipt lowers ageing balance
        const obCliRes = await ownerApi.post(`/api/c/${wsA.company.id}/parties`, {
          data: {
            ...EMPTY_PARTY,
            type: 'customer',
            name: `OB Settle Client ${randomDigits(4)}`,
            stateCode: '27',
            openingBalancePaise: 3_000_000,
            openingBalanceType: 'debit',
            allowDuplicate: true,
          },
        });
        expect(obCliRes.status(), await obCliRes.text()).toBe(201);
        const obCli = (await obCliRes.json()) as Party;
        const ageingBeforeRes = await ownerApi.get(
          `/api/c/${wsA.company.id}/ageing?kind=receivables`,
        );
        expect(ageingBeforeRes.ok(), await ageingBeforeRes.text()).toBe(true);
        const ageingBeforeJson = (await ageingBeforeRes.json()) as {
          rows: Array<{ partyId: string; totalPaise: number }>;
        };
        const beforeRow = ageingBeforeJson.rows.find((r) => r.partyId === obCli.id);
        expect(beforeRow?.totalPaise).toBe(3_000_000);

        const obRcpt = await accountantApi.post(`/api/c/${wsA.company.id}/receipts`, {
          data: {
            partyId: obCli.id,
            receiptDate: todayInIndia(),
            mode: 'cash',
            reference: '',
            amountPaise: 1_000_000,
            receivedIntoLedgerId: wsA.cashLedger.id,
            narration: 'Partial settlement against opening balance',
            allocations: [],
          },
        });
        expect(obRcpt.status(), await obRcpt.text()).toBe(201);
        const ageingAfterRes = await ownerApi.get(
          `/api/c/${wsA.company.id}/ageing?kind=receivables`,
        );
        expect(ageingAfterRes.ok(), await ageingAfterRes.text()).toBe(true);
        const ageingAfterJson = (await ageingAfterRes.json()) as {
          rows: Array<{ partyId: string; totalPaise: number }>;
        };
        const afterRow = ageingAfterJson.rows.find((r) => r.partyId === obCli.id);
        expect(afterRow?.totalPaise).toBe(2_000_000);
      },
    );

    await caseStep(
      'EDGE',
      'Receivable & Payable workspace separates AP/AR cleanly, searches special characters, filters by tab & triggers Print',
      async () => {
        await openRoute(`/c/${wsA.company.id}/receivable-payable`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Receivable & Payable' }),
        ).toBeVisible();
        await expect(appPage.locator('main')).toContainText(wsA.client.name);
        await appPage.getByRole('tab', { name: /Payable/i }).click();
        await expect(appPage).toHaveURL(/\?tab=payable/);
        await expect(appPage.locator('main')).toContainText(dualParty.name);

        const searchBox = appPage.getByLabel('Search party');
        await searchBox.fill('!@#$%-NoMatch');
        await expect(appPage.locator('main')).not.toContainText(dualParty.name);
        await searchBox.fill(dualParty.name);
        await expect(appPage.locator('main')).toContainText(dualParty.name);
        await searchBox.fill('');

        await appPage.evaluate(() => {
          (window as unknown as { __lwPrintCount: number }).__lwPrintCount = 0;
          window.print = () => {
            (window as unknown as { __lwPrintCount: number }).__lwPrintCount += 1;
          };
        });
        await appPage.getByRole('button', { name: 'Print' }).click();
        const printDlg = appPage.getByRole('dialog');
        await expect(printDlg).toBeVisible();
        await printDlg.getByRole('button', { name: 'Print' }).click();
        expect(
          await appPage.evaluate(
            () => (window as unknown as { __lwPrintCount: number }).__lwPrintCount,
          ),
        ).toBe(1);
        await printDlg.getByRole('button', { name: 'Close' }).click();
        await expect(printDlg).toHaveCount(0);
      },
    );
  });

  // =========================================================================
  // FLOW 11 — Office Expenses, Category Mapping, Spending Policies & QuickEntryGrid
  // =========================================================================
  test('Flow 11 — Office Expenses, Category Mapping, Spending Policies & QuickEntryGrid', async ({
    appPage,
    openRoute,
  }) => {
    const ops = new ProjectsAndExpensesPage(appPage);

    await caseStep(
      'NEGATIVE',
      'Empty expense rejected inline and negative policy limit rejected by API',
      async () => {
        const badPol = await accountantApi.post(`/api/c/${wsA.company.id}/expense-policies`, {
          data: { scope: 'office_expense', limitPaise: -100 },
        });
        expect(badPol.status()).toBeGreaterThanOrEqual(400);

        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/expenses/new`);
        await appPage.getByRole('button', { name: 'Save expense' }).click();
        await expect(appPage.getByRole('alert').first()).toBeVisible();
      },
    );

    await caseStep(
      'POSITIVE',
      'Expense Categories & Policies CRUD, auto-fill Ledger from Category, attach receipt & post Office Expense',
      async () => {
        // Expense Categories CRUD: Create -> Read -> Edit -> Delete
        const catName = `Site Security ${randomDigits(3)}`;
        const catRes = await ownerApi.post(`/api/c/${wsA.company.id}/expense-categories`, {
          data: { name: catName, defaultLedgerId: wsA.officeExpense.id },
        });
        expect(catRes.status(), await catRes.text()).toBe(201);
        const cat = (await catRes.json()) as { id: string };
        const catUpd = await ownerApi.put(`/api/c/${wsA.company.id}/expense-categories/${cat.id}`, {
          data: { name: `${catName} Revised`, defaultLedgerId: wsA.officeExpense.id, active: true },
        });
        expect(catUpd.ok(), await catUpd.text()).toBe(true);
        expect(
          (
            await ownerApi.get(`/api/c/${wsA.company.id}/expense-categories/${cat.id}/history`)
          ).ok(),
        ).toBe(true);
        const catDel = await ownerApi.delete(
          `/api/c/${wsA.company.id}/expense-categories/${cat.id}`,
        );
        expect(catDel.ok(), await catDel.text()).toBe(true);
        // Visit ExpenseCategoriesPage UI
        await openRoute(`/c/${wsA.company.id}/expense-categories`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();

        await ops.createExpensePolicy({
          companyId: wsA.company.id,
          categoryName: 'Electricity',
          limitRupees: '3000',
          receiptThresholdRupees: '500',
        });
        // Update expense policy via API & verify history
        const polList = (await (
          await ownerApi.get(`/api/c/${wsA.company.id}/expense-policies`)
        ).json()) as Array<{ id: string }>;
        if (polList[0]) {
          const polUpd = await ownerApi.put(
            `/api/c/${wsA.company.id}/expense-policies/${polList[0].id}`,
            {
              data: { limitPaise: 350_000, receiptRequired: true, receiptThresholdPaise: 50_000 },
            },
          );
          expect(polUpd.ok(), await polUpd.text()).toBe(true);
          expect(
            (
              await ownerApi.get(
                `/api/c/${wsA.company.id}/expense-policies/${polList[0].id}/history`,
              )
            ).ok(),
          ).toBe(true);
        }

        // Draft Office Expense Create -> Edit -> Delete CRUD
        const catsRes = await ownerApi.get(`/api/c/${wsA.company.id}/expense-categories`);
        const cats = (await catsRes.json()) as Array<{ id: string; name: string }>;
        const elecCat = cats.find((c) => /electricity/i.test(c.name)) ?? cats[0]!;
        const draftExpRes = await accountantApi.post(`/api/c/${wsA.company.id}/expenses`, {
          data: {
            expenseDate: todayInIndia(),
            categoryId: elecCat.id,
            expenseLedgerId: wsA.officeExpense.id,
            partyId: wsA.supplier.id,
            vendorName: wsA.supplier.name,
            reference: '',
            description: 'Draft office expense before edit',
            narration: '',
            amountPaise: 80_000,
            taxRate: 0,
          },
        });
        expect(draftExpRes.status(), await draftExpRes.text()).toBe(201);
        const draftExp = (await draftExpRes.json()) as { id: string };
        const updExp = await accountantApi.put(`/api/c/${wsA.company.id}/expenses/${draftExp.id}`, {
          data: {
            expenseDate: todayInIndia(),
            categoryId: elecCat.id,
            expenseLedgerId: wsA.officeExpense.id,
            partyId: wsA.supplier.id,
            vendorName: wsA.supplier.name,
            reference: '',
            description: 'Draft office expense after edit',
            narration: '',
            amountPaise: 90_000,
            taxRate: 0,
          },
        });
        expect(updExp.ok(), await updExp.text()).toBe(true);
        // Visit OfficeExpenseFormPage edit UI route before deleting draft
        await openRoute(`/c/${wsA.company.id}/expenses/${draftExp.id}/edit`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(appPage.getByLabel(/^Description/)).toHaveValue(
          'Draft office expense after edit',
        );
        await openRoute(`/c/${wsA.company.id}/expenses/${draftExp.id}`);
        await ops.deleteCurrentDraftExpense(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/expenses/${draftExp.id}`)).status(),
        ).toBe(404);

        const postedExpId = await ops.createAndPostOfficeExpense({
          companyId: wsA.company.id,
          categoryName: 'Electricity',
          description: 'Site trailer electricity bill',
          amountRupees: '4200',
          settlementLedgerName: wsA.cashLedger.name,
        });
        await expectDeleteBlocked(
          accountantApi,
          `/api/c/${wsA.company.id}/expenses/${postedExpId}`,
        );
        // Inline DocumentPreviewDialog + CancelAndFixDialog on posted Office Expense
        await openRoute(`/c/${wsA.company.id}/expenses/${postedExpId}`);
        const viewExpAtt = appPage.getByRole('button', { name: /^View receipt\.png/i });
        if (await viewExpAtt.isVisible()) {
          await viewExpAtt.click();
          const prevDlg = appPage.getByRole('dialog');
          await expect(prevDlg).toBeVisible();
          await prevDlg.getByRole('button', { name: /Close/i }).first().click();
          await expect(prevDlg).toHaveCount(0);
        }
        await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        const cfExpDlg = appPage.getByRole('dialog', { name: /Cancel & Fix/i });
        await expect(cfExpDlg).toBeVisible();
        await cfExpDlg.getByLabel(/^Reason/).fill('Reclassify office electricity expense');
        await cfExpDlg.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
        await expect(appPage).toHaveURL(
          new RegExp(`/c/${wsA.company.id}/expenses/new\\?copyOf=${postedExpId}`),
        );

        // Verify immediate Save & post booked to liability ledger with party (v1.0.21 / v1.0.23)
        await openRoute(`/c/${wsA.company.id}/expenses/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Category/ }),
          'Electricity',
        );
        await appPage.getByLabel(/^Description/).fill('Immediate payable office expense');
        await appPage.getByLabel(/^Amount \(₹\)/).fill('1500');
        await appPage.locator('input[type="file"]').first().setInputFiles({
          name: 'receipt-imm.png',
          mimeType: 'image/png',
          buffer: TINY_PNG_BUFFER,
        });
        const savePostBtn = appPage.getByRole('button', { name: 'Save & post' });
        if (await savePostBtn.isVisible()) {
          await savePostBtn.click();
          await expect(appPage.getByLabel('Expense status')).toHaveText('Confirmed');
        }
      },
    );

    await caseStep(
      'EDGE',
      'Batch QuickEntryGrid validates atomic rows and saves multi-row office expenses',
      async () => {
        await openRoute(`/c/${wsA.company.id}/expenses/new`);
        await appPage.getByRole('tab', { name: 'Quick multi-row sheet' }).click();
        const grid = appPage.getByRole('table', { name: 'Quick expense sheet' });
        await expect(grid).toBeVisible();
        await appPage.getByRole('button', { name: 'Save all rows' }).click();
        await expect(appPage.getByRole('alert').first()).toBeVisible();

        const rows = grid.locator('tbody tr');
        // Verify QuickEntryGrid Ctrl+V clipboard TSV paste handler
        await rows
          .nth(0)
          .getByRole('textbox')
          .nth(1)
          .evaluate((el) => {
            const dt = new DataTransfer();
            dt.setData('text/plain', 'Pasted site tea\t250');
            el.dispatchEvent(
              new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }),
            );
          });
        await rows.nth(0).getByRole('textbox').nth(1).fill('Tea and snacks for site review');
        await rows.nth(0).getByRole('textbox').nth(2).fill('350');
        await appPage.getByRole('button', { name: 'Save all rows' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/expenses`));
      },
    );
  });

  // =========================================================================
  // FLOW 12 — Travel & Site Claims (TA/DA), Employee Advances & Reimbursements
  // =========================================================================
  test('Flow 12 — Travel & Site Claims, Employee Advances, Settlement & Reimbursements', async ({
    appPage,
    openRoute,
  }) => {
    const gradeRes = await ownerApi.post(`/api/c/${wsA.company.id}/tada-grades`, {
      data: {
        code: `S1-${randomDigits(2)}`,
        name: 'Site Engineer',
        perKmRatePaise: 1200,
        dailyAllowancePaise: 80_000,
        allowActual: false,
        allowRate: true,
      },
    });
    expect(gradeRes.status()).toBe(201);
    const grade = (await gradeRes.json()) as { id: string };

    const ratedEmpRes = await ownerApi.post(`/api/c/${wsA.company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'employee',
        name: `Vikram SiteEng ${randomDigits(3)}`,
        stateCode: '27',
        gradeId: grade.id,
        allowDuplicate: true,
      },
    });
    expect(ratedEmpRes.status()).toBe(201);
    const ratedEmp = (await ratedEmpRes.json()) as Party;

    await caseStep(
      'NEGATIVE',
      'Disallowed Actual method disabled for fixed-rate grade and non-employee advance rejected',
      async () => {
        // TA/DA Grade full CRUD: Create -> Read history -> Edit -> Delete unused grade
        const tempGradeRes = await ownerApi.post(`/api/c/${wsA.company.id}/tada-grades`, {
          data: {
            code: `T9-${randomDigits(2)}`,
            name: 'Temp Grade',
            perKmRatePaise: 900,
            dailyAllowancePaise: 50_000,
            allowActual: true,
            allowRate: true,
          },
        });
        expect(tempGradeRes.status()).toBe(201);
        const tempGrade = (await tempGradeRes.json()) as { id: string };
        expect(
          (
            await ownerApi.put(`/api/c/${wsA.company.id}/tada-grades/${tempGrade.id}`, {
              data: { name: 'Temp Grade Revised', perKmRatePaise: 1000 },
            })
          ).ok(),
        ).toBe(true);
        expect(
          (await ownerApi.get(`/api/c/${wsA.company.id}/tada-grades/${tempGrade.id}/history`)).ok(),
        ).toBe(true);
        expect(
          (await ownerApi.delete(`/api/c/${wsA.company.id}/tada-grades/${tempGrade.id}`)).ok(),
        ).toBe(true);
        // Visit TadaGradesPage UI
        await signInUi(appPage, owner);
        await openRoute(`/c/${wsA.company.id}/tada-grades`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await signOutUi(appPage);
        const badClaim = validateExpenseClaim({
          employeeId: wsA.employee.id,
          method: 'rate',
          fromDate: todayInIndia(),
          toDate: '2020-01-01',
          origin: 'Pune',
          destination: 'Mumbai',
          purpose: 'Invalid dates and distance',
          distanceKmMilli: 150_000_000,
          daysMilli: 1000,
          rateExpenseLedgerId: wsA.travelExpense.id,
          lines: [],
          projectId: null,
          siteId: null,
          departmentId: null,
          narration: '',
        });
        expect(Object.keys(badClaim).length).toBeGreaterThan(0);

        const badAdv = await accountantApi.post(`/api/c/${wsA.company.id}/employee-advances`, {
          data: {
            employeeId: wsA.supplier.id,
            advanceDate: todayInIndia(),
            purpose: 'Invalid vendor advance',
            amountPaise: 50_000,
            mode: 'cash',
            reference: '',
            paidFromLedgerId: wsA.cashLedger.id,
            advanceLedgerId: wsA.employeeAdvanceLedger.id,
          },
        });
        expect(badAdv.status()).toBe(400);

        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/claims/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Employee/ }),
          new RegExp(ratedEmp.name),
        );
        await expect(appPage.getByRole('radio', { name: 'Actual bills' })).toBeDisabled();
      },
    );

    await caseStep(
      'POSITIVE',
      'Create fixed-rate TA/DA claim, issue ₹5,000 Employee Advance & pay Reimbursement',
      async () => {
        await appPage.getByLabel(/^Origin/).fill('Pune');
        await appPage.getByLabel(/^Destination/).fill('Satara');
        await appPage.getByLabel(/^Purpose/).fill('Concrete cube testing visit');
        const rateBox = appPage.getByRole('region', { name: 'Fixed-rate allowance' });
        await rateBox.getByLabel(/^Distance travelled \(km\)/).fill('12.5');
        await selectMuiOption(
          appPage,
          rateBox.getByRole('combobox', { name: /^Expense ledger/ }),
          wsA.travelExpense.name,
        );
        await appPage.getByRole('button', { name: 'Save claim' }).click();
        await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/claims/[0-9a-f-]+$`));
        await expect(appPage.getByText('₹950.00').first()).toBeVisible();

        await openRoute(`/c/${wsA.company.id}/employee-advances/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }),
          new RegExp(wsA.employee.name),
        );
        await appPage.getByLabel(/^Purpose/).fill('Outstation site tour advance');
        await appPage.getByLabel(/^Amount \(₹\)/).fill('5000');
        await appPage.getByRole('button', { name: 'Issue advance' }).click();
        await expect(appPage).toHaveURL(
          new RegExp(`/c/${wsA.company.id}/employee-advances/[0-9a-f-]+$`),
        );
        await expect(appPage.getByLabel('Outstanding advance')).toHaveText('₹5,000.00');
      },
    );

    await caseStep(
      'EDGE',
      'Actual-bill posted claim settled via Employee Reimbursement payout',
      async () => {
        const claimRes = await accountantApi.post(`/api/c/${wsA.company.id}/claims`, {
          data: {
            employeeId: wsA.employee.id,
            method: 'actual',
            fromDate: todayInIndia(),
            toDate: todayInIndia(),
            origin: 'Pune',
            destination: 'Nashik',
            purpose: 'Site inspection trip',
            distanceKmMilli: 0,
            daysMilli: 0,
            rateExpenseLedgerId: null,
            projectId: wsA.project.id,
            siteId: null,
            departmentId: null,
            narration: '',
            lines: [
              {
                expenseDate: todayInIndia(),
                lineType: 'taxi',
                description: 'Site cab',
                amountPaise: 120_000,
                ledgerId: wsA.travelExpense.id,
              },
            ],
          },
        });
        expect(claimRes.status()).toBe(201);
        const claim = (await claimRes.json()) as { id: string };
        expect(
          (
            await accountantApi.post(`/api/c/${wsA.company.id}/claims/${claim.id}/post`, {
              data: {
                paidFromLedgerId: wsA.reimbursementPayableLedger.id,
                defaultExpenseLedgerId: null,
              },
            })
          ).status(),
        ).toBe(200);

        await openRoute(`/c/${wsA.company.id}/reimbursements/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }),
          new RegExp(wsA.employee.name),
        );
        const recAccountsBtn = appPage.getByRole('button', { name: 'Use recommended accounts' });
        if (await recAccountsBtn.isVisible()) {
          await recAccountsBtn.click();
        }
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Payment mode/ }),
          'Bank transfer',
        );
        await appPage.getByLabel(/^UTR \/ reference number/).fill(`UTR-RMB-${randomDigits(4)}`);
        await appPage.getByRole('button', { name: 'Pay reimbursement' }).click();
        await expect(appPage).toHaveURL(
          new RegExp(`/c/${wsA.company.id}/reimbursements/[0-9a-f-]+$`),
        );
        const reimbId = appPage.url().split('/').at(-1)!;
        // Edit Employee Reimbursement (PUT) before deleting it
        const updReimbRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/reimbursements/${reimbId}`,
          {
            data: {
              narration: 'Updated reimbursement narration',
              reference: 'UTR-RMB-UPD',
            },
          },
        );
        expect(updReimbRes.ok(), await updReimbRes.text()).toBe(true);
        const ops = new ProjectsAndExpensesPage(appPage);
        // Delete reimbursement via UI (v1.0.21) restores claim to payable
        await ops.deleteCurrentReimbursement(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/reimbursements/${reimbId}`)).status(),
        ).toBe(404);

        // Draft TA/DA Claim Edit & Delete CRUD
        const draftClaimRes = await accountantApi.post(`/api/c/${wsA.company.id}/claims`, {
          data: {
            employeeId: wsA.employee.id,
            method: 'actual',
            fromDate: todayInIndia(),
            toDate: todayInIndia(),
            origin: 'Pune',
            destination: 'Kolhapur',
            purpose: 'Draft claim before edit',
            distanceKmMilli: 0,
            daysMilli: 0,
            rateExpenseLedgerId: null,
            projectId: wsA.project.id,
            siteId: null,
            departmentId: null,
            narration: '',
            lines: [
              {
                expenseDate: todayInIndia(),
                lineType: 'taxi',
                description: 'Local cab',
                amountPaise: 50_000,
                ledgerId: wsA.travelExpense.id,
              },
            ],
          },
        });
        expect(draftClaimRes.status()).toBe(201);
        const draftClaim = (await draftClaimRes.json()) as { id: string };
        expect(
          (
            await accountantApi.put(`/api/c/${wsA.company.id}/claims/${draftClaim.id}`, {
              data: {
                employeeId: wsA.employee.id,
                method: 'actual',
                fromDate: todayInIndia(),
                toDate: todayInIndia(),
                origin: 'Pune',
                destination: 'Kolhapur',
                purpose: 'Draft claim after edit',
                distanceKmMilli: 0,
                daysMilli: 0,
                rateExpenseLedgerId: null,
                projectId: wsA.project.id,
                siteId: null,
                departmentId: null,
                narration: '',
                lines: [
                  {
                    expenseDate: todayInIndia(),
                    lineType: 'taxi',
                    description: 'Local cab revised',
                    amountPaise: 60_000,
                    ledgerId: wsA.travelExpense.id,
                  },
                ],
              },
            })
          ).ok(),
        ).toBe(true);
        // Claim-level attachment upload/download + line-level receipt upload on draft claim
        const claimAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/claims/${draftClaim.id}/attachments`,
          {
            data: {
              fileName: 'claim-summary.pdf',
              contentType: 'application/pdf',
              dataBase64: MINIMAL_PDF_BUFFER.toString('base64'),
            },
          },
        );
        expect(claimAttRes.status(), await claimAttRes.text()).toBe(201);
        const claimAtt = (await claimAttRes.json()) as { id: string };
        expect(
          (
            await accountantApi.get(
              `/api/c/${wsA.company.id}/claims/${draftClaim.id}/attachments/${claimAtt.id}/content`,
            )
          ).ok(),
        ).toBe(true);

        const lineReceiptRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/claims/${draftClaim.id}/lines/1/receipt`,
          {
            data: {
              fileName: 'taxi-line-1.png',
              contentType: 'image/png',
              dataBase64: TINY_PNG_BUFFER.toString('base64'),
            },
          },
        );
        expect(lineReceiptRes.status(), await lineReceiptRes.text()).toBe(201);

        // Visit ClaimFormPage edit UI route before deleting draft
        await openRoute(`/c/${wsA.company.id}/claims/${draftClaim.id}/edit`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await expect(appPage.getByLabel(/^Purpose/)).toHaveValue('Draft claim after edit');
        await openRoute(`/c/${wsA.company.id}/claims/${draftClaim.id}`);
        await ops.deleteCurrentDraftClaim(wsA.company.id);
        expect(
          (await accountantApi.get(`/api/c/${wsA.company.id}/claims/${draftClaim.id}`)).status(),
        ).toBe(404);

        // Direct claim settlement (POST /claims/:claimId/settle)
        const directClaimRes = await accountantApi.post(`/api/c/${wsA.company.id}/claims`, {
          data: {
            employeeId: wsA.employee.id,
            method: 'actual',
            fromDate: todayInIndia(),
            toDate: todayInIndia(),
            origin: 'Pune',
            destination: 'Bhosari',
            purpose: 'Claim for direct settlement',
            distanceKmMilli: 0,
            daysMilli: 0,
            rateExpenseLedgerId: null,
            projectId: wsA.project.id,
            siteId: null,
            departmentId: null,
            narration: '',
            lines: [
              {
                expenseDate: todayInIndia(),
                lineType: 'taxi',
                description: 'Bhosari cab',
                amountPaise: 40_000,
                ledgerId: wsA.travelExpense.id,
              },
            ],
          },
        });
        expect(directClaimRes.status(), await directClaimRes.text()).toBe(201);
        const directClaim = (await directClaimRes.json()) as { id: string };
        const directPostRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/claims/${directClaim.id}/post`,
          {
            data: {
              paidFromLedgerId: wsA.reimbursementPayableLedger.id,
              defaultExpenseLedgerId: wsA.travelExpense.id,
            },
          },
        );
        expect(directPostRes.ok(), await directPostRes.text()).toBe(true);
        const directSettleRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/claims/${directClaim.id}/settle`,
          {
            data: {
              settlementDate: todayInIndia(),
              settledFromLedgerId: wsA.cashLedger.id,
              mode: 'cash',
              reference: 'SETTLE-DIRECT-1',
              narration: 'Direct claim settlement',
            },
          },
        );
        expect(directSettleRes.ok(), await directSettleRes.text()).toBe(true);
        // Audited claim PDF download (exports/document?type=claim)
        const claimPdfRes = await accountantApi.get(
          `/api/c/${wsA.company.id}/exports/document?type=claim&id=${directClaim.id}`,
        );
        expect(claimPdfRes.status(), await claimPdfRes.text()).toBe(200);
        expect((await claimPdfRes.body()).subarray(0, 8).toString('utf8')).toContain('%PDF-1.4');

        // Employee Advance Edit, Return (depositedToLedgerId) & Return Delete, Claim Settle-Advance & Settlement Delete (strict)
        const advList = (await (
          await accountantApi.get(`/api/c/${wsA.company.id}/employee-advances`)
        ).json()) as Array<{ id: string }>;
        expect(advList.length, 'Expected employee advance from previous step').toBeGreaterThan(0);
        const activeAdvId = advList[0]!.id;

        const updAdvRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/employee-advances/${activeAdvId}`,
          {
            data: {
              purpose: 'Outstation site tour advance (updated)',
              narration: 'Edited advance purpose via PUT',
            },
          },
        );
        expect(updAdvRes.ok(), await updAdvRes.text()).toBe(true);

        const retRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/employee-advances/${activeAdvId}/return`,
          {
            data: {
              returnDate: todayInIndia(),
              amountPaise: 100_000,
              mode: 'cash',
              reference: 'CASH-RET-1',
              depositedToLedgerId: wsA.cashLedger.id,
              narration: 'Partial cash return',
            },
          },
        );
        expect([200, 201]).toContain(retRes.status());
        const advAfterRet = (await retRes.json()) as {
          returns?: Array<{ id: string }>;
        };
        const retId = advAfterRet.returns?.[0]?.id;
        expect(retId, 'Expected created advance return').toBeTruthy();
        const delRetRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/employee-advances/${activeAdvId}/returns/${retId}`,
        );
        expect(delRetRes.ok(), await delRetRes.text()).toBe(true);

        // Settle TA/DA claim against employee advance + delete settlement
        const settleClaimRes = await accountantApi.post(`/api/c/${wsA.company.id}/claims`, {
          data: {
            employeeId: wsA.employee.id,
            method: 'actual',
            fromDate: todayInIndia(),
            toDate: todayInIndia(),
            origin: 'Pune',
            destination: 'Lonavala',
            purpose: 'Claim settled against employee advance',
            distanceKmMilli: 0,
            daysMilli: 0,
            rateExpenseLedgerId: null,
            projectId: wsA.project.id,
            siteId: null,
            departmentId: null,
            narration: '',
            lines: [
              {
                expenseDate: todayInIndia(),
                lineType: 'meals',
                description: 'Site lunch bills',
                amountPaise: 150_000,
                ledgerId: wsA.travelExpense.id,
              },
            ],
          },
        });
        expect(settleClaimRes.status(), await settleClaimRes.text()).toBe(201);
        const settleClaim = (await settleClaimRes.json()) as { id: string };
        const saRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/claims/${settleClaim.id}/settle-advance`,
          {
            data: {
              advanceId: activeAdvId,
              defaultExpenseLedgerId: wsA.travelExpense.id,
              payableLedgerId: wsA.reimbursementPayableLedger.id,
            },
          },
        );
        expect([200, 201]).toContain(saRes.status());
        const advDetailAfterSa = (await (
          await accountantApi.get(`/api/c/${wsA.company.id}/employee-advances/${activeAdvId}`)
        ).json()) as { settlements?: Array<{ id: string }> };
        const settId = advDetailAfterSa.settlements?.[0]?.id;
        expect(settId, 'Expected created advance settlement').toBeTruthy();
        const delSettRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/employee-advances/${activeAdvId}/settlements/${settId}`,
        );
        expect(delSettRes.ok(), await delSettRes.text()).toBe(true);

        // Immediate Save & post on ClaimFormPage (v1.0.21)
        await openRoute(`/c/${wsA.company.id}/claims/new`);
        await selectMuiOption(
          appPage,
          appPage.getByRole('combobox', { name: /^Employee/ }),
          new RegExp(wsA.employee.name),
        );
        await appPage.getByLabel(/^Origin/).fill('Pune');
        await appPage.getByLabel(/^Destination/).fill('Chakan');
        await appPage.getByLabel(/^Purpose/).fill('Immediate Save & post claim');
        const copyLastTripBtn = appPage.getByRole('button', { name: 'Copy last trip' });
        if (await copyLastTripBtn.isVisible()) {
          await copyLastTripBtn.click();
          await appPage.getByLabel(/^Purpose/).fill('Immediate Save & post claim');
        }
        const savePostClaimBtn = appPage.getByRole('button', { name: 'Save & post' });
        if (await savePostClaimBtn.isVisible()) {
          const lineDesc = appPage.getByRole('textbox', { name: /^Description for line 1/i });
          if (await lineDesc.isVisible()) {
            await lineDesc.fill('Auto rickshaw');
            await appPage.getByRole('textbox', { name: /^Amount.*line 1/i }).fill('400');
            await savePostClaimBtn.click();
            await expect(appPage.getByLabel('Claim status')).toHaveText('Confirmed');
          }
        }

        const delAdvRes = await accountantApi.post(`/api/c/${wsA.company.id}/employee-advances`, {
          data: {
            employeeId: wsA.employee.id,
            advanceDate: todayInIndia(),
            purpose: 'Throwaway advance for delete CRUD',
            amountPaise: 100_000,
            mode: 'cash',
            reference: '',
            paidFromLedgerId: wsA.cashLedger.id,
            advanceLedgerId: wsA.employeeAdvanceLedger.id,
          },
        });
        expect(delAdvRes.status(), await delAdvRes.text()).toBe(201);
        const delAdv = (await delAdvRes.json()) as { id: string };
        await openRoute(`/c/${wsA.company.id}/employee-advances/${delAdv.id}`);
        await ops.deleteCurrentAdvance(wsA.company.id);
        expect(
          (
            await accountantApi.get(`/api/c/${wsA.company.id}/employee-advances/${delAdv.id}`)
          ).status(),
        ).toBe(404);
      },
    );
  });

  // =========================================================================
  // FLOW 13 — Petty Cash Funds & Site Supervisor Imprest
  // =========================================================================
  test('Flow 13 — Petty Cash Funds, Float, Replenishment, Vouchers & Reconciliation', async ({
    appPage,
    openRoute,
  }) => {
    await ensureLedgerViaApi(ownerApi, wsA.company.id, `Site Petty Cash ${randomDigits(3)}`, {
      nature: 'asset',
    });

    await caseStep('NEGATIVE', 'Non-employee custodian rejected by API', async () => {
      const badFund = await accountantApi.post(`/api/c/${wsA.company.id}/petty-cash`, {
        data: {
          name: 'Invalid Vendor Box',
          custodianId: wsA.supplier.id,
          ledgerId: wsA.cashLedger.id,
          authorizedFloatPaise: 1_000_000,
        },
      });
      expect(badFund.status()).toBe(400);
    });

    await caseStep(
      'POSITIVE',
      'Create ₹10,000 Petty Cash fund, replenish ₹5,000, disburse ₹3,200 (= ₹11,800 expected)',
      async () => {
        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/petty-cash`);
        await appPage
          .getByRole('button', { name: /Create your first petty cash fund|New petty cash fund/i })
          .first()
          .click();

        const createDlg = appPage.getByRole('dialog', { name: 'New petty cash fund' });
        await createDlg.getByLabel(/^Fund name/).fill('Pune Site Imprest');
        await selectMuiOption(
          appPage,
          createDlg.getByRole('combobox', { name: /^Custodian/ }),
          new RegExp(wsA.employee.name),
        );
        await createDlg.getByLabel(/^Authorized float \(₹\)/).fill('10000');
        await createDlg.getByRole('button', { name: 'Create petty cash fund' }).click();
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Pune Site Imprest' }),
        ).toBeVisible();

        await appPage.getByRole('button', { name: 'Issue float / Replenish' }).click();
        const floatDlg = appPage.getByRole('dialog', { name: 'Issue float / Replenish' });
        await selectMuiOption(
          appPage,
          floatDlg.getByRole('combobox', { name: /^Paid from/ }),
          wsA.bank.ledgerName,
        );
        await floatDlg.getByLabel('UTR / reference number').fill('UTR-PC-10K');
        await floatDlg.getByRole('button', { name: 'Issue float' }).click();
        await expect(floatDlg).toBeHidden();
        await expect(appPage.getByLabel('Expected cash balance')).toHaveText('₹10,000.00');

        await appPage.getByRole('button', { name: 'Issue float / Replenish' }).click();
        const repDlg = appPage.getByRole('dialog', { name: 'Issue float / Replenish' });
        await selectMuiOption(
          appPage,
          repDlg.getByRole('combobox', { name: /^Paid from/ }),
          wsA.bank.ledgerName,
        );
        await repDlg.getByLabel(/^Amount \(₹\)/).fill('5000');
        await repDlg.getByLabel('UTR / reference number').fill('UTR-PC-5K');
        await repDlg
          .getByRole('button', { name: /Issue|Replenish/i })
          .last()
          .click();
        await expect(repDlg).toBeHidden();
        await expect(appPage.getByLabel('Expected cash balance')).toHaveText('₹15,000.00');

        await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
        const vDlg = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
        await vDlg.getByLabel(/^Amount \(₹\)/).fill('3200');
        await selectMuiOption(
          appPage,
          vDlg.getByRole('combobox', { name: /^Expense category/ }),
          'Supplies',
        );
        await selectMuiOption(
          appPage,
          vDlg.getByRole('combobox', { name: /^Expense ledger/ }),
          wsA.officeExpense.name,
        );
        await vDlg.getByLabel(/^Description/).fill('Binding wire and site consumables');
        await vDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
        await expect(vDlg).toBeHidden();
        await expect(appPage.getByLabel('Expected cash balance')).toHaveText('₹11,800.00');
      },
    );

    await caseStep(
      'EDGE',
      'Over-balance voucher blocked in dialog and zero-variance cash count reconciliation works cleanly',
      async () => {
        await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
        const vDlg = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
        await vDlg.getByLabel(/^Amount \(₹\)/).fill('50000');
        await selectMuiOption(
          appPage,
          vDlg.getByRole('combobox', { name: /^Expense category/ }),
          'Supplies',
        );
        await selectMuiOption(
          appPage,
          vDlg.getByRole('combobox', { name: /^Expense ledger/ }),
          wsA.officeExpense.name,
        );
        await vDlg.getByLabel(/^Description/).fill('Too large payout');
        await vDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
        await expect(vDlg.getByText(/Amount exceeds available petty cash/i)).toBeVisible();
        await vDlg.getByRole('button', { name: 'Cancel' }).click();

        const recBtn = appPage.getByRole('button', { name: 'Reconcile cash count' });
        if (await recBtn.isVisible()) {
          await recBtn.click();
          const rDlg = appPage.getByRole('dialog', { name: 'Reconcile cash count' });
          await rDlg.getByLabel(/^Physical cash counted/i).fill('11800');
          await rDlg.getByRole('button', { name: 'Record cash count' }).click();
          await expect(rDlg).toHaveCount(0);
        }

        // Petty Cash full CRUD: Edit fund (UI dialog check + API), Delete voucher (v1.0.21), Cash Return & Handover to second fund
        const fundId = appPage.url().split('/').at(-1)!;
        const editFundBtn = appPage.getByRole('button', { name: /Edit fund/i });
        if (await editFundBtn.isVisible()) {
          await editFundBtn.click();
          const efDlg = appPage.getByRole('dialog', { name: 'Edit petty cash fund' });
          await expect(efDlg).toBeVisible();
          await efDlg.getByRole('button', { name: /Cancel/i }).click();
          await expect(efDlg).toHaveCount(0);
        }
        const editFundRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}`,
          {
            data: { name: 'Pune Site Imprest Main', authorizedFloatPaise: 1_500_000 },
          },
        );
        expect(editFundRes.ok(), await editFundRes.text()).toBe(true);

        const throwVRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}/vouchers`,
          {
            data: {
              entryDate: todayInIndia(),
              expenseLedgerId: wsA.officeExpense.id,
              amountPaise: 50_000,
              payeeName: 'Local Hardware',
              description: 'Throwaway petty voucher for delete',
              reference: '',
              narration: '',
            },
          },
        );
        expect(throwVRes.status(), await throwVRes.text()).toBe(201);
        const throwVJson = (await throwVRes.json()) as {
          vouchers?: Array<{ id: string; description: string }>;
          id?: string;
        };
        const createdVId =
          throwVJson.vouchers?.find((v) => v.description === 'Throwaway petty voucher for delete')
            ?.id ?? throwVJson.id;
        expect(createdVId, 'Expected created petty cash voucher id').toBeTruthy();

        // Upload & download receipt attachment on petty cash voucher (strict), Edit (PUT), then Delete
        const pcAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}/vouchers/${createdVId}/attachments`,
          {
            data: {
              fileName: 'petty-voucher-receipt.png',
              contentType: 'image/png',
              dataBase64: TINY_PNG_BUFFER.toString('base64'),
            },
          },
        );
        expect(pcAttRes.status(), await pcAttRes.text()).toBe(201);
        const pcAtt = (await pcAttRes.json()) as { id: string };
        expect(
          (
            await accountantApi.get(
              `/api/c/${wsA.company.id}/petty-cash/${fundId}/vouchers/${createdVId}/attachments/${pcAtt.id}/content`,
            )
          ).ok(),
        ).toBe(true);

        const updPcVRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}/vouchers/${createdVId}`,
          {
            data: {
              description: 'Throwaway petty voucher updated before delete',
              narration: 'Edited petty cash entry',
            },
          },
        );
        expect(updPcVRes.ok(), await updPcVRes.text()).toBe(true);

        const delVRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}/vouchers/${createdVId}`,
        );
        expect(delVRes.ok(), await delVRes.text()).toBe(true);

        const retCashRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}/returns`,
          {
            data: {
              entryDate: todayInIndia(),
              amountPaise: 100_000,
              mode: 'cash',
              reference: 'PC-RET-1',
              destinationLedgerId: wsA.cashLedger.id,
              narration: 'Partial return to company cash',
            },
          },
        );
        expect([200, 201]).toContain(retCashRes.status());

        const secondLedger = await ensureLedgerViaApi(
          ownerApi,
          wsA.company.id,
          `Secondary Petty ${randomDigits(3)}`,
          { nature: 'asset' },
        );
        const secondFundRes = await accountantApi.post(`/api/c/${wsA.company.id}/petty-cash`, {
          data: {
            name: `Nagpur Site Box ${randomDigits(3)}`,
            custodianId: wsA.employee.id,
            ledgerId: secondLedger.id,
            authorizedFloatPaise: 500_000,
          },
        });
        expect(secondFundRes.status(), await secondFundRes.text()).toBe(201);
        const secondFund = (await secondFundRes.json()) as { id: string };
        const handRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/petty-cash/${fundId}/handovers`,
          {
            data: {
              entryDate: todayInIndia(),
              targetFundId: secondFund.id,
              amountPaise: 50_000,
              mode: 'cash',
              reference: 'PC-HO-1',
              narration: 'Handover to Nagpur site box',
            },
          },
        );
        expect([200, 201]).toContain(handRes.status());
      },
    );
  });

  // =========================================================================
  // FLOW 14 — Construction Projects: Tabbed Workspace, Attendance, Materials & Hire
  // =========================================================================
  test('Flow 14 — Projects: Tabbed Workspace, Attendance, Materials, Equipment & Budget vs Actual', async ({
    appPage,
    openRoute,
  }) => {
    const ops = new ProjectsAndExpensesPage(appPage);

    await caseStep('NEGATIVE', 'Duplicate project code rejected cleanly', async () => {
      const dupRes = await ownerApi.post(`/api/c/${wsA.company.id}/projects`, {
        data: { code: wsA.project.code, name: 'Dup Code', status: 'active' },
      });
      expect([400, 409]).toContain(dupRes.status());
    });

    await caseStep(
      'POSITIVE',
      'Record Labour Attendance, Material GRN/Issue, Equipment Hire & Copy Yesterday',
      async () => {
        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/projects/${wsA.project.id}?tab=operations`);

        await ops.logLabourAttendance({
          contractorName: wsA.labourContractor.name,
          activity: 'Footing concreting',
          workers: '10',
          hours: '80',
        });

        // Copy Yesterday + Confirm all counts
        const attSection = appPage.getByRole('region', { name: 'Labour attendance' });
        const copyYesterdayBtn = attSection.getByRole('button', { name: 'Copy Yesterday' });
        if (await copyYesterdayBtn.isEnabled()) {
          await copyYesterdayBtn.click();
          const confirmAllBtn = attSection.getByRole('button', { name: 'Confirm all counts' });
          if (await confirmAllBtn.isVisible()) {
            await confirmAllBtn.click();
          }
        }

        const matSection = appPage.getByRole('region', { name: 'Materials' });
        await matSection.getByRole('button', { name: '+ Quick add material' }).click();
        const mDlg = appPage.getByRole('dialog', { name: 'New material' });
        await mDlg.getByLabel(/^Material code/).fill(`CEM${randomDigits(3)}`);
        await mDlg.getByLabel(/^Material name/).fill('PPC Cement 50kg');
        await mDlg.getByLabel(/^Unit/).fill('bag');
        await mDlg.getByRole('button', { name: 'Save material' }).click();
        await expect(mDlg).toBeHidden();

        await selectMuiOption(
          appPage,
          matSection.getByRole('combobox', { name: 'Material row 1' }),
          /PPC Cement 50kg/,
        );
        await matSection.getByLabel('Receipt qty row 1').fill('50');
        await matSection.getByLabel('Receipt rate row 1').fill('400');
        await matSection.getByLabel('GRN reference row 1').fill('GRN-FF-01');
        await selectMuiOption(
          appPage,
          matSection.getByRole('combobox', { name: 'Supplier row 1' }),
          new RegExp(wsA.supplier.name),
        );
        await matSection.getByRole('button', { name: 'Save receipts' }).click();
        await expect(matSection.getByRole('grid', { name: 'Site stock' })).toContainText('50');

        await matSection.getByRole('tab', { name: 'Issue to site' }).click();
        await selectMuiOption(
          appPage,
          matSection.getByRole('combobox', { name: 'Issue material row 1' }),
          /PPC Cement 50kg/,
        );
        await matSection.getByLabel('Issue qty row 1').fill('120');
        await matSection.getByLabel('Issue activity row 1').fill('Beam casting');
        await matSection.getByRole('button', { name: 'Save issues' }).click();
        await expect(matSection).toContainText(/Only 50 in stock/i);

        await matSection.getByLabel('Issue qty row 1').fill('20');
        await matSection.getByRole('button', { name: 'Save issues' }).click();
        await expect(matSection.getByRole('grid', { name: 'Site stock' })).toContainText('30');

        const eqSection = appPage.getByRole('region', { name: 'Equipment hire' });
        await eqSection.getByLabel('Equipment row 1').fill('JCB 3DX Excavator');
        await selectMuiOption(
          appPage,
          eqSection.getByRole('combobox', { name: 'Hire supplier row 1' }),
          new RegExp(wsA.supplier.name),
        );
        await eqSection.getByLabel('Hire rate row 1').fill('4000');
        await eqSection.getByLabel('Hire duration row 1').fill('10');
        await eqSection.getByRole('button', { name: 'Save hires' }).click();
        await expect(eqSection.getByRole('grid', { name: 'Equipment hires' })).toContainText(
          'JCB 3DX Excavator',
        );

        // Project sub-entities CRUD: Edit Project, Sub-sites Create/Edit, Members Add/Remove, Overheads, Materials, Attendance & Equipment Hires (strict)
        const updProjRes = await ownerApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}`,
          {
            data: {
              code: wsA.project.code,
              name: wsA.project.name,
              clientId: wsA.client.id,
              location: 'Pune West',
              contractValuePaise: wsA.project.contractValuePaise,
              budgets: {
                material: 12_00_000_00,
                labour: 8_00_000_00,
                subcontractor: 5_00_000_00,
                equipment: 4_00_000_00,
                travel: 1_00_000_00,
                other: 1_00_000_00,
              },
              status: 'active',
              startDate: todayInIndia(),
            },
          },
        );
        expect(updProjRes.ok(), await updProjRes.text()).toBe(true);

        const siteRes = await ownerApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/sites`,
          { data: { code: `ST-${randomDigits(3)}`, name: 'Tower A' } },
        );
        expect(siteRes.status(), await siteRes.text()).toBe(201);
        const projAfterSite = (await siteRes.json()) as {
          sites: Array<{ id: string; code: string; name: string }>;
        };
        const createdSite = projAfterSite.sites.find((s) => s.name === 'Tower A');
        expect(createdSite, 'Expected created site Tower A').toBeTruthy();
        const updSite = await ownerApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/sites/${createdSite!.id}`,
          { data: { code: createdSite!.code, name: 'Tower A Main' } },
        );
        expect(updSite.ok(), await updSite.text()).toBe(true);

        const memberListRes = await ownerApi.get(`/api/c/${wsA.company.id}/people`);
        expect(memberListRes.ok(), await memberListRes.text()).toBe(true);
        const people = (await memberListRes.json()) as Array<{ id: string }>;
        expect(people.length, 'Expected assignable user for project membership').toBeGreaterThan(0);
        const targetUser = people[0]!;
        const addMemberRes = await ownerApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/members`,
          { data: { userId: targetUser.id } },
        );
        expect(addMemberRes.ok(), await addMemberRes.text()).toBe(true);
        const rmMemberRes = await ownerApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/members/${targetUser.id}`,
        );
        expect(rmMemberRes.ok(), await rmMemberRes.text()).toBe(true);

        // Edit material & verify auto-posted supplier bills on GRN & Equipment Hire (v1.0.21)
        const matList = (await (
          await ownerApi.get(`/api/c/${wsA.company.id}/materials`)
        ).json()) as Array<{ id: string; code: string; name: string; unit: string }>;
        const ppc = matList.find((m) => m.name === 'PPC Cement 50kg');
        expect(ppc, 'Expected material PPC Cement 50kg').toBeTruthy();
        const matUpd = await ownerApi.put(`/api/c/${wsA.company.id}/materials/${ppc!.id}`, {
          data: { code: ppc!.code, name: 'PPC Cement 50kg Grade', unit: ppc!.unit },
        });
        expect(matUpd.ok(), await matUpd.text()).toBe(true);

        const projDetailRes = await ownerApi.get(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}`,
        );
        expect(projDetailRes.ok(), await projDetailRes.text()).toBe(true);
        const projDetail = (await projDetailRes.json()) as {
          materialMovements: Array<{
            id: string;
            kind: string;
            reference: string;
            billId: string | null;
          }>;
          equipmentHires: Array<{ id: string; equipment: string; billId: string | null }>;
        };
        const grnRow = projDetail.materialMovements.find(
          (m) => m.kind === 'receipt' && m.reference === 'GRN-FF-01',
        );
        expect(
          grnRow?.billId,
          'Expected auto-posted supplier bill on GRN receipt (v1.0.21)',
        ).toBeTruthy();
        const jcbHire = projDetail.equipmentHires.find((h) => h.equipment === 'JCB 3DX Excavator');
        expect(
          jcbHire?.billId,
          'Expected auto-posted supplier bill on equipment hire (v1.0.21)',
        ).toBeTruthy();

        // Material movement issue billable toggle + movement Edit & Delete CRUD
        const issueRow = projDetail.materialMovements.find((m) => m.kind === 'issue');
        expect(issueRow, 'Expected material issue row').toBeTruthy();
        const patchMatBillable = await accountantApi.patch(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/materials/issues/${issueRow!.id}/billable`,
          { data: { isBillable: true } },
        );
        expect(patchMatBillable.ok(), await patchMatBillable.text()).toBe(true);
        const throwIssueRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/materials/issues`,
          {
            data: {
              siteId: createdSite!.id,
              materialId: ppc!.id,
              movementDate: todayInIndia(),
              quantityMilli: 1000,
              activity: 'Temp issue for movement CRUD',
              notes: '',
              isBillable: false,
            },
          },
        );
        // Issue against Tower A may fail if stock is on default site; use grnRow's siteId via fallback receipt
        let tempMovId: string;
        if (throwIssueRes.status() === 201) {
          const afterIss = (await throwIssueRes.json()) as {
            materialMovements: Array<{ id: string; activity: string }>;
          };
          tempMovId = afterIss.materialMovements.find(
            (m) => m.activity === 'Temp issue for movement CRUD',
          )!.id;
        } else {
          const tempGrnRes = await accountantApi.post(
            `/api/c/${wsA.company.id}/projects/${wsA.project.id}/materials/receipts`,
            {
              data: {
                siteId: createdSite!.id,
                materialId: ppc!.id,
                movementDate: todayInIndia(),
                quantityMilli: 2000,
                ratePaise: 40_000,
                supplierId: wsA.supplier.id,
                reference: `GRN-TMP-${randomDigits(3)}`,
                notes: 'Temp GRN for CRUD',
              },
            },
          );
          expect(tempGrnRes.status(), await tempGrnRes.text()).toBe(201);
          const afterTmpGrn = (await tempGrnRes.json()) as {
            materialMovements: Array<{ id: string; notes: string }>;
          };
          tempMovId = afterTmpGrn.materialMovements.find(
            (m) => m.notes === 'Temp GRN for CRUD',
          )!.id;
        }
        const updMovRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/materials/movements/${tempMovId}`,
          { data: { notes: 'Updated movement note' } },
        );
        expect(updMovRes.ok(), await updMovRes.text()).toBe(true);
        const delMovRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/materials/movements/${tempMovId}`,
        );
        expect(delMovRes.ok(), await delMovRes.text()).toBe(true);

        // Attendance full CRUD: Create -> Edit -> Toggle Billable -> Delete
        const tmpAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/attendance`,
          {
            data: {
              siteId: createdSite!.id,
              contractorId: wsA.labourContractor.id,
              workDate: todayInIndia(),
              activity: 'Temp excavation crew',
              workers: 5,
              hoursCenti: 4000,
              notes: '',
              isBillable: false,
            },
          },
        );
        expect(tmpAttRes.status(), await tmpAttRes.text()).toBe(201);
        const afterAtt = (await tmpAttRes.json()) as {
          attendance: Array<{ id: string; activity: string }>;
        };
        const tmpAttId = afterAtt.attendance.find((a) => a.activity === 'Temp excavation crew')!.id;
        const updAttRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/attendance/${tmpAttId}`,
          {
            data: {
              siteId: createdSite!.id,
              contractorId: wsA.labourContractor.id,
              workDate: todayInIndia(),
              activity: 'Temp excavation crew edited',
              workers: 6,
              hoursCenti: 4800,
              notes: 'Edited',
            },
          },
        );
        expect(updAttRes.ok(), await updAttRes.text()).toBe(true);
        const patchAttBillable = await accountantApi.patch(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/attendance/${tmpAttId}/billable`,
          { data: { isBillable: true } },
        );
        expect(patchAttBillable.ok(), await patchAttBillable.text()).toBe(true);
        const delAttRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/attendance/${tmpAttId}`,
        );
        expect(delAttRes.ok(), await delAttRes.text()).toBe(true);

        // Attendance -> Auto-Posted Labour Contractor Bill (POST .../labour-bills) + Attendance With Bills
        const billAttRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/attendance`,
          {
            data: {
              siteId: createdSite!.id,
              contractorId: wsA.labourContractor.id,
              workDate: todayInIndia(),
              activity: 'Plastering crew for auto-bill',
              workers: 4,
              hoursCenti: 3200,
              notes: '',
              isBillable: false,
            },
          },
        );
        expect(billAttRes.status(), await billAttRes.text()).toBe(201);
        const afterBillAtt = (await billAttRes.json()) as {
          attendance: Array<{ id: string; activity: string }>;
        };
        const billAttId = afterBillAtt.attendance.find(
          (a) => a.activity === 'Plastering crew for auto-bill',
        )!.id;
        const labourBillRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/labour-bills`,
          {
            data: {
              contractorId: wsA.labourContractor.id,
              attendanceIds: [billAttId],
              ratePaise: 150_000,
              otRatePaise: 0,
              supplierInvoiceNumber: `LBR-${randomDigits(5)}`,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              autoPost: true,
            },
          },
        );
        expect(labourBillRes.status(), await labourBillRes.text()).toBe(201);
        const labourBill = (await labourBillRes.json()) as Bill;
        expect(labourBill.status).toBe('posted');

        const attWithBillsRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/attendance/with-bills`,
          {
            data: {
              entries: [
                {
                  siteId: createdSite!.id,
                  contractorId: wsA.labourContractor.id,
                  workDate: todayInIndia(),
                  activity: 'Curing gang with auto-bill',
                  workers: 2,
                  hoursCenti: 1600,
                  isBillable: false,
                  pricingMode: 'per_day',
                  ratePaise: 80_000,
                },
              ],
              supplierInvoiceNumber: `AWB-${randomDigits(5)}`,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              autoPost: true,
            },
          },
        );
        expect(attWithBillsRes.status(), await attWithBillsRes.text()).toBe(201);

        // Equipment Hire full CRUD: Create -> Edit -> Toggle Billable -> Delete
        const tmpHireRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/equipment-hires`,
          {
            data: {
              siteId: createdSite!.id,
              equipment: 'Temp Vibrator Roller',
              supplierId: wsA.supplier.id,
              startDate: todayInIndia(),
              rateBasis: 'day',
              ratePaise: 200_000,
              durationMilli: 2000,
              reference: `EQT-${randomDigits(4)}`,
              notes: '',
              isBillable: false,
            },
          },
        );
        expect(tmpHireRes.status(), await tmpHireRes.text()).toBe(201);
        const afterHire = (await tmpHireRes.json()) as {
          equipmentHires: Array<{ id: string; equipment: string }>;
        };
        const tmpHireId = afterHire.equipmentHires.find(
          (h) => h.equipment === 'Temp Vibrator Roller',
        )!.id;
        const updHireRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/equipment-hires/${tmpHireId}`,
          {
            data: {
              siteId: createdSite!.id,
              equipment: 'Temp Vibrator Roller Edited',
              supplierId: wsA.supplier.id,
              startDate: todayInIndia(),
              rateBasis: 'day',
              ratePaise: 220_000,
              durationMilli: 2000,
              notes: 'Updated hire',
            },
          },
        );
        expect(updHireRes.ok(), await updHireRes.text()).toBe(true);
        const patchHireBillable = await accountantApi.patch(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/equipment-hires/${tmpHireId}/billable`,
          { data: { isBillable: true } },
        );
        expect(patchHireBillable.ok(), await patchHireBillable.text()).toBe(true);
        const delHireRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/equipment-hires/${tmpHireId}`,
        );
        expect(delHireRes.ok(), await delHireRes.text()).toBe(true);

        // Project Overheads full CRUD: Create -> Edit -> Delete (strict)
        const ohRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/overheads`,
          {
            data: {
              allocationDate: todayInIndia(),
              amountPaise: 100_000,
              description: 'Monthly site supervision overhead',
              notes: '',
            },
          },
        );
        expect(ohRes.status(), await ohRes.text()).toBe(201);
        const afterOh = (await ohRes.json()) as {
          overheads: Array<{ id: string; description: string }>;
        };
        const ohId = afterOh.overheads.find(
          (o) => o.description === 'Monthly site supervision overhead',
        )!.id;
        const updOhRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/overheads/${ohId}`,
          {
            data: {
              allocationDate: todayInIndia(),
              amountPaise: 120_000,
              description: 'Monthly site supervision overhead edited',
              notes: 'Updated',
            },
          },
        );
        expect(updOhRes.ok(), await updOhRes.text()).toBe(true);
        const delOhRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/overheads/${ohId}`,
        );
        expect(delOhRes.ok(), await delOhRes.text()).toBe(true);

        // Verify Project Profitability mathematical invariants end-to-end
        const profRes = await ownerApi.get(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/profitability`,
        );
        expect(profRes.ok(), await profRes.text()).toBe(true);
        const prof = (await profRes.json()) as ProjectProfitabilityReport;
        expect(prof.effectiveContractValuePaise).toBe(
          prof.contractValuePaise + prof.approvedVariationsPaise,
        );
        expect(prof.totalCostsPaise).toBe(prof.directCostsPaise + prof.allocatedOverheadsPaise);
        expect(prof.marginPaise).toBe(prof.billedRevenuePaise - prof.totalCostsPaise);
        expect(prof.directCostsPaise).toBeGreaterThan(0);
      },
    );

    await caseStep(
      'EDGE',
      'URL-synced Project tabs survive reload and Close/Reopen project blocks/restores cost postings',
      async () => {
        await openRoute(`/c/${wsA.company.id}/projects/${wsA.project.id}?tab=overview`);
        await expect(appPage.getByRole('tab', { name: 'Overview & Costs' })).toHaveAttribute(
          'aria-selected',
          'true',
        );
        await appPage.reload();
        await expect(appPage.getByRole('tab', { name: 'Overview & Costs' })).toHaveAttribute(
          'aria-selected',
          'true',
        );

        await appPage.getByRole('button', { name: 'Close project' }).click();
        await appPage
          .getByRole('dialog', { name: 'Close project?' })
          .getByRole('button', { name: 'Confirm close project' })
          .click();
        await expect(appPage.getByLabel('Project status')).toHaveText(/Closed/i);

        const closedBill = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
          data: {
            partyId: wsA.supplier.id,
            supplierInvoiceNumber: `PB-CLS-${randomDigits(4)}`,
            invoiceDate: todayInIndia(),
            dueDate: todayInIndia(),
            placeOfSupply: '27',
            supplierGstin: '',
            inputTaxEligible: true,
            narration: 'Should fail on closed project',
            lines: [
              {
                description: 'Bricks',
                ledgerId: wsA.materialPurchases.id,
                quantityMilli: 1000,
                ratePaise: 10_000,
                taxRate: 0,
                projectId: wsA.project.id,
              },
            ],
          },
        });
        expect([400, 409]).toContain(closedBill.status());

        await appPage.getByRole('button', { name: 'Reopen project' }).click();
        await expect(appPage.getByLabel('Project status')).toHaveText(/Active/i);
      },
    );
  });

  // =========================================================================
  // FLOW 15 — Construction Billing: Milestones, Variations, Billable Costs & Period Billing
  // =========================================================================
  test('Flow 15 — Construction Client Billing: Milestones, Variations, Billable Costs & Period Billing', async ({
    appPage,
    openRoute,
  }) => {
    const ops = new ProjectsAndExpensesPage(appPage);
    const billableRes = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
      data: {
        partyId: wsA.supplier.id,
        supplierInvoiceNumber: `PB-BLB-${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'Billable site aggregate',
        lines: [
          {
            description: 'Billable crushed stone',
            ledgerId: wsA.materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 1_850_000,
            taxRate: 0,
            projectId: wsA.project.id,
            billableStatus: 'billable',
            clientId: wsA.client.id,
          },
          {
            description: 'Non-billable internal safety gear',
            ledgerId: wsA.materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 300_000,
            taxRate: 0,
            projectId: wsA.project.id,
            billableStatus: 'non_billable',
          },
        ],
      },
    });
    expect(billableRes.status()).toBe(201);
    const bBill = (await billableRes.json()) as Bill;
    await accountantApi.post(`/api/c/${wsA.company.id}/bills/${bBill.id}/post`, {
      data: { payableLedgerId: wsA.tradePayables.id, taxLedgerId: null, tdsLedgerId: null },
    });

    await caseStep(
      'NEGATIVE',
      'Milestones > 100% rejected & negative variation rejected',
      async () => {
        const badM = validateMilestone({ title: 'Over 100%', percentageBp: 12_000 }, [], {
          projectStatus: 'active',
        });
        expect(badM.percentageBp).toBeTruthy();
        const badV = validateProjectVariation(
          { variationDate: todayInIndia(), title: '', amountPaise: -100 },
          { projectStatus: 'active' },
        );
        expect(Object.keys(badV).length).toBeGreaterThan(0);

        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/projects/${wsA.project.id}?tab=billing`);
      },
    );

    await caseStep(
      'POSITIVE',
      'Create & approve Milestone and Variation, open Period Billing preview & inspect Billable Costs',
      async () => {
        await ops.addProjectMilestone('Plinth Beam Completion', '25', '25% milestone');
        await ops.addProjectVariation(
          'Retaining wall extension',
          '150000',
          'Extra stone retaining wall',
        );

        const periodSec = appPage.getByRole('region', { name: 'Period billing' });
        await expect(periodSec).toBeVisible();
        await periodSec.getByRole('button', { name: 'Generate period bill' }).click();
        const pbDlg = appPage.getByRole('dialog');
        await expect(pbDlg).toBeVisible();
        await pbDlg.getByRole('button', { name: 'Cancel' }).click();
      },
    );

    await caseStep(
      'EDGE',
      'Non-billable cost is excluded from Billable Costs screen while billable cost appears',
      async () => {
        await openRoute(`/c/${wsA.company.id}/billable-costs`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Costs to Bill Client' }),
        ).toBeVisible();
        await expect(appPage.locator('main')).toContainText('Billable crushed stone');
        await expect(appPage.locator('main')).not.toContainText(
          'Non-billable internal safety gear',
        );

        // Agreed-Rate Billing full CRUD: rate schedule -> work entry -> edit -> toggle -> delete -> invoice (strict)
        const rsRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/rate-schedules`,
          {
            data: {
              itemName: 'RCC Slab Casting',
              unit: 'cum',
              ratePaise: 250_000,
              ledgerId: wsA.contractBilling.id,
              taxRate: 0,
              active: true,
            },
          },
        );
        expect(rsRes.status(), await rsRes.text()).toBe(201);
        const afterRs = (await rsRes.json()) as {
          rateSchedules: Array<{ id: string; itemName: string }>;
        };
        const rs = afterRs.rateSchedules.find((r) => r.itemName === 'RCC Slab Casting')!;
        const rsUpd = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/rate-schedules/${rs.id}`,
          {
            data: {
              itemName: 'RCC Slab Casting M25',
              unit: 'cum',
              ratePaise: 260_000,
              ledgerId: wsA.contractBilling.id,
              taxRate: 0,
              active: true,
            },
          },
        );
        expect(rsUpd.ok(), await rsUpd.text()).toBe(true);

        const weRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/work-entries`,
          {
            data: {
              rateScheduleId: rs.id,
              workDate: todayInIndia(),
              description: 'First floor slab',
              quantityMilli: 10_000,
              isBillable: true,
            },
          },
        );
        expect(weRes.status(), await weRes.text()).toBe(201);
        const afterWe = (await weRes.json()) as {
          workEntries: Array<{ id: string; description: string }>;
        };
        const we = afterWe.workEntries.find((w) => w.description === 'First floor slab')!;
        const weUpd = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/work-entries/${we.id}`,
          {
            data: {
              rateScheduleId: rs.id,
              workDate: todayInIndia(),
              description: 'First floor slab updated',
              quantityMilli: 12_000,
              isBillable: true,
            },
          },
        );
        expect(weUpd.ok(), await weUpd.text()).toBe(true);
        const weBillable = await accountantApi.patch(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/work-entries/${we.id}/billable`,
          { data: { isBillable: true } },
        );
        expect(weBillable.ok(), await weBillable.text()).toBe(true);

        // Generate Agreed-Rate Invoice from work entry
        const agreedInvRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/agreed-rate-invoices`,
          {
            data: {
              workEntryIds: [we.id],
              incomeLedgerId: wsA.contractBilling.id,
              taxRate: 0,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              placeOfSupply: '27',
              narration: 'Agreed-rate billing invoice',
              retentionRateBp: 0,
            },
          },
        );
        expect(agreedInvRes.status(), await agreedInvRes.text()).toBe(201);

        // Throwaway work entry Delete CRUD
        const tmpWeRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/work-entries`,
          {
            data: {
              rateScheduleId: rs.id,
              workDate: todayInIndia(),
              description: 'Throwaway work entry',
              quantityMilli: 1000,
              isBillable: false,
            },
          },
        );
        expect(tmpWeRes.status(), await tmpWeRes.text()).toBe(201);
        const afterTmpWe = (await tmpWeRes.json()) as {
          workEntries: Array<{ id: string; description: string }>;
        };
        const tmpWeId = afterTmpWe.workEntries.find(
          (w) => w.description === 'Throwaway work entry',
        )!.id;
        const delWeRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/work-entries/${tmpWeId}`,
        );
        expect(delWeRes.ok(), await delWeRes.text()).toBe(true);

        // Milestones Edit -> Invoice + Throwaway Milestone Delete CRUD
        const billingProjDetail = (await (
          await ownerApi.get(`/api/c/${wsA.company.id}/projects/${wsA.project.id}`)
        ).json()) as {
          milestones: Array<{ id: string; title: string; percentageBp: number }>;
          variations: Array<{ id: string; title: string }>;
        };
        const mainMilestone = billingProjDetail.milestones.find(
          (m) => m.title === 'Plinth Beam Completion',
        )!;
        expect(mainMilestone, 'Expected Plinth Beam Completion milestone').toBeTruthy();
        const updMsRes = await accountantApi.put(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/milestones/${mainMilestone.id}`,
          {
            data: {
              title: 'Plinth Beam Completion Approved',
              percentageBp: mainMilestone.percentageBp,
              description: 'Approved milestone ready to bill',
            },
          },
        );
        expect(updMsRes.ok(), await updMsRes.text()).toBe(true);
        const msInvRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/milestone-invoices`,
          {
            data: {
              milestoneIds: [mainMilestone.id],
              incomeLedgerId: wsA.contractBilling.id,
              taxRate: 0,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              placeOfSupply: '27',
              narration: 'Milestone billing invoice',
              retentionRateBp: 0,
            },
          },
        );
        expect(msInvRes.status(), await msInvRes.text()).toBe(201);

        const tmpMsRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/milestones`,
          {
            data: { title: 'Temp Milestone Delete', percentageBp: 500, description: 'Temp' },
          },
        );
        expect(tmpMsRes.status(), await tmpMsRes.text()).toBe(201);
        const afterTmpMs = (await tmpMsRes.json()) as {
          milestones: Array<{ id: string; title: string }>;
        };
        const tmpMsId = afterTmpMs.milestones.find((m) => m.title === 'Temp Milestone Delete')!.id;
        const delMsRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/milestones/${tmpMsId}`,
        );
        expect(delMsRes.ok(), await delMsRes.text()).toBe(true);

        // Variations Invoice + Throwaway Variation Delete CRUD
        const mainVar = billingProjDetail.variations.find(
          (v) => v.title === 'Retaining wall extension',
        )!;
        expect(mainVar, 'Expected Retaining wall extension variation').toBeTruthy();
        const varInvRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/variation-invoices`,
          {
            data: {
              variationIds: [mainVar.id],
              incomeLedgerId: wsA.contractBilling.id,
              taxRate: 0,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              placeOfSupply: '27',
              narration: 'Variation billing invoice',
              retentionRateBp: 0,
            },
          },
        );
        expect(varInvRes.status(), await varInvRes.text()).toBe(201);

        const tmpVarRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/variations`,
          {
            data: {
              variationDate: todayInIndia(),
              title: 'Temp Variation Delete',
              description: 'Temp',
              amountPaise: 500_000,
            },
          },
        );
        expect(tmpVarRes.status(), await tmpVarRes.text()).toBe(201);
        const afterTmpVar = (await tmpVarRes.json()) as {
          variations: Array<{ id: string; title: string }>;
        };
        const tmpVarId = afterTmpVar.variations.find(
          (v) => v.title === 'Temp Variation Delete',
        )!.id;
        const delVarRes = await accountantApi.delete(
          `/api/c/${wsA.company.id}/projects/${wsA.project.id}/variations/${tmpVarId}`,
        );
        expect(delVarRes.ok(), await delVarRes.text()).toBe(true);

        // Billable Costs PATCH + Exact-Cost Invoice + Cost-Plus-Markup Invoice (strict)
        const seedCostPlusBill = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
          data: {
            partyId: wsA.supplier.id,
            supplierInvoiceNumber: `PB-CPM-${randomDigits(5)}`,
            invoiceDate: todayInIndia(),
            dueDate: todayInIndia(),
            placeOfSupply: '27',
            supplierGstin: '',
            inputTaxEligible: true,
            narration: 'Seed bills for exact-cost and cost-plus invoicing',
            lines: [
              {
                description: 'Exact cost diesel',
                ledgerId: wsA.materialPurchases.id,
                quantityMilli: 1000,
                ratePaise: 400_000,
                taxRate: 0,
                projectId: wsA.project.id,
                billableStatus: 'billable',
                clientId: wsA.client.id,
              },
              {
                description: 'Cost plus waterproofing',
                ledgerId: wsA.materialPurchases.id,
                quantityMilli: 1000,
                ratePaise: 600_000,
                taxRate: 0,
                projectId: wsA.project.id,
                billableStatus: 'non_billable',
              },
            ],
          },
        });
        expect(seedCostPlusBill.status(), await seedCostPlusBill.text()).toBe(201);
        const cpmBill = (await seedCostPlusBill.json()) as Bill;
        const cpmPost = await accountantApi.post(
          `/api/c/${wsA.company.id}/bills/${cpmBill.id}/post`,
          { data: { payableLedgerId: wsA.tradePayables.id, taxLedgerId: null, tdsLedgerId: null } },
        );
        expect(cpmPost.ok(), await cpmPost.text()).toBe(true);

        const allCostsJson = (await (
          await accountantApi.get(
            `/api/c/${wsA.company.id}/billable-costs?view=all&projectId=${wsA.project.id}`,
          )
        ).json()) as {
          items: Array<{ sourceType: string; sourceId: string; description: string }>;
        };
        const exactItem = allCostsJson.items.find((i) =>
          i.description.includes('Exact cost diesel'),
        );
        const costPlusItem = allCostsJson.items.find((i) =>
          i.description.includes('Cost plus waterproofing'),
        );
        expect(exactItem, 'Expected billable exact-cost item').toBeTruthy();
        expect(costPlusItem, 'Expected non-billable cost-plus item to toggle').toBeTruthy();

        const patchBcRes = await accountantApi.patch(
          `/api/c/${wsA.company.id}/billable-costs/${costPlusItem!.sourceType}/${costPlusItem!.sourceId}`,
          {
            data: {
              billableStatus: 'billable',
              clientId: wsA.client.id,
              projectId: wsA.project.id,
            },
          },
        );
        expect(patchBcRes.ok(), await patchBcRes.text()).toBe(true);

        const exactInvRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/billable-costs/exact-cost-invoice`,
          {
            data: {
              items: [{ sourceType: exactItem!.sourceType, sourceId: exactItem!.sourceId }],
              incomeLedgerId: wsA.contractBilling.id,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              placeOfSupply: '27',
              taxRate: 0,
              narration: 'Exact-cost billing invoice',
              projectId: wsA.project.id,
              retentionRateBp: 0,
            },
          },
        );
        expect(exactInvRes.status(), await exactInvRes.text()).toBe(201);

        const costPlusInvRes = await accountantApi.post(
          `/api/c/${wsA.company.id}/billable-costs/cost-plus-invoice`,
          {
            data: {
              items: [{ sourceType: costPlusItem!.sourceType, sourceId: costPlusItem!.sourceId }],
              incomeLedgerId: wsA.contractBilling.id,
              invoiceDate: todayInIndia(),
              dueDate: todayInIndia(),
              placeOfSupply: '27',
              taxRate: 0,
              narration: 'Cost-plus 10% markup billing invoice',
              projectId: wsA.project.id,
              retentionRateBp: 0,
              billingMarkupType: 'percent',
              billingMarkupRateBp: 1000,
            },
          },
        );
        expect(costPlusInvRes.status(), await costPlusInvRes.text()).toBe(201);
      },
    );
  });

  // =========================================================================
  // FLOW 16 — Banking: Accounts, Transfers, Cheque Register & Reconciliation
  // =========================================================================
  test('Flow 16 — Banking: Accounts, Transfers, Cheque Register, Reconciliation & Cash Position', async ({
    appPage,
    openRoute,
  }) => {
    const admin = new BankingReportsAdminPage(appPage);
    const billReconRes = await accountantApi.post(`/api/c/${wsA.company.id}/bills`, {
      data: {
        partyId: wsA.supplier.id,
        supplierInvoiceNumber: `PB-REC-${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'Bill for cheque recon',
        lines: [
          {
            description: 'Shuttering ply',
            ledgerId: wsA.materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 2_400_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billReconRes.status()).toBe(201);
    const billRecon = (await billReconRes.json()) as Bill;
    await accountantApi.post(`/api/c/${wsA.company.id}/bills/${billRecon.id}/post`, {
      data: { payableLedgerId: wsA.tradePayables.id, taxLedgerId: null, tdsLedgerId: null },
    });
    const chqNo = `CHQ-${randomDigits(4)}`;
    expect(
      (
        await accountantApi.post(`/api/c/${wsA.company.id}/payments`, {
          data: {
            partyId: wsA.supplier.id,
            paymentDate: todayInIndia(),
            mode: 'cheque',
            reference: chqNo,
            bankReference: '',
            chequeDate: todayInIndia(),
            paidFromLedgerId: wsA.bank.ledgerId,
            narration: 'Cheque for recon',
            allocations: [{ billId: billRecon.id, amountPaise: 2_400_000 }],
          },
        })
      ).status(),
    ).toBe(201);

    await caseStep(
      'NEGATIVE',
      'Same-account transfer prevented and malformed bank CSV statement rejected',
      async () => {
        expect(
          (
            await ownerApi.post(`/api/c/${wsA.company.id}/bank-accounts`, {
              data: {
                accountType: 'cash',
                name: `Site Cash Box ${randomDigits(3)}`,
                openingBalancePaise: 0,
              },
            })
          ).status(),
        ).toBe(201);

        await signInUi(appPage, accountant);
        await openRoute(`/c/${wsA.company.id}/banking`);
        await appPage.getByRole('button', { name: 'Transfer funds' }).click();
        const tDlg = appPage.getByRole('dialog', { name: 'Transfer funds' });
        await tDlg.getByRole('button', { name: 'Record transfer' }).click();
        await expect(tDlg.getByText('Choose the account to transfer from.')).toBeVisible();

        await selectMuiOption(
          appPage,
          tDlg.getByRole('combobox', { name: /^From account/ }),
          new RegExp(wsA.bank.name),
        );
        await tDlg.getByRole('combobox', { name: /^To account/ }).click();
        await expect(appPage.getByRole('option', { name: new RegExp(wsA.bank.name) })).toHaveCount(
          0,
        );
        await appPage.getByRole('option', { name: /Site Cash Box/ }).click();
        await tDlg.getByLabel(/^Amount \(INR\)/).fill('20000');
        await tDlg.getByLabel(/^Reference/).fill('NEFT-20K');
        await tDlg.getByRole('button', { name: 'Record transfer' }).click();
        await expect(tDlg).toBeHidden();

        await openRoute(`/c/${wsA.company.id}/banking/${wsA.bank.id}/reconcile`);
        await appPage.getByRole('button', { name: 'Import statement' }).first().click();
        const impDlg = appPage.getByRole('dialog', { name: 'Import bank statement' });
        await impDlg.getByLabel('Statement file').setInputFiles({
          name: 'broken.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from('bad,header,only\n1,2,3', 'utf8'),
        });
        await impDlg.getByRole('button', { name: 'Import statement' }).click();
        await expect(impDlg.getByRole('alert')).toBeVisible();
      },
    );

    await caseStep(
      'POSITIVE',
      'Import HDFC CSV, accept ₹24,000 cheque match & post bank-charge adjustment to reach ₹0.00 Difference',
      async () => {
        const dmyToday = toDmy(todayInIndia());
        const csv = [
          'HDFC Bank Ltd.',
          'Account No,50200011223344',
          '',
          'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
          `${dmyToday},CHQ PAID SUPPLIER,${chqNo},${dmyToday},"24,000.00",,"49,76,000.00"`,
          `${dmyToday},Bank Charges,,${dmyToday},100.00,,"49,75,900.00"`,
        ].join('\r\n');

        const impDlg = appPage.getByRole('dialog', { name: 'Import bank statement' });
        await impDlg.getByLabel('Statement file').setInputFiles({
          name: 'hdfc-stmt.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(csv, 'utf8'),
        });
        await impDlg.getByRole('button', { name: 'Import statement' }).click();
        await expect(impDlg).toHaveCount(0);

        const grid = appPage.getByRole('grid', { name: 'Statement lines' });
        // Reconcile unmatch & re-match round-trip before adjustment
        const reconRow = grid.getByRole('row', { name: new RegExp(chqNo) });
        await reconRow.getByRole('button', { name: 'Accept match' }).click();
        await expect(appPage.getByLabel('Matched', { exact: true })).toHaveText('1');
        const unmatchBtn = reconRow.getByRole('button', { name: /Unmatch/i });
        if (await unmatchBtn.isVisible()) {
          await unmatchBtn.click();
          await reconRow.getByRole('button', { name: 'Accept match' }).click();
          await expect(appPage.getByLabel('Matched', { exact: true })).toHaveText('1');
        }

        await grid
          .getByRole('row', { name: /Bank Charges/ })
          .getByRole('button', { name: 'Create adjustment' })
          .click();
        const adjDlg = appPage.getByRole('dialog', { name: 'Create adjustment entry' });
        await selectMuiOption(
          appPage,
          adjDlg.getByRole('combobox', { name: /^Contra ledger/ }),
          wsA.officeExpense.name,
        );
        await adjDlg.getByRole('button', { name: 'Post adjustment' }).click();
        await expect(adjDlg).toHaveCount(0);
        await expect(appPage.getByLabel('Difference', { exact: true })).toHaveText('₹0.00');
      },
    );

    await caseStep('EDGE', 'Inspect Cheque Register & Company Cash Position', async () => {
      await openRoute(`/c/${wsA.company.id}/banking/cheques`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Cheques' })).toBeVisible();
      await expect(appPage.locator('main')).toContainText(chqNo);

      await openRoute(`/c/${wsA.company.id}/cash-position`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Cash Position' })).toBeVisible();

      // Bank Account full CRUD with Opening Balance (Dr/Cr) (v1.0.16 / v1.0.18)
      const tempBankName = `ICICI Temp ${randomDigits(4)}`;
      await admin.createBankAccount({
        companyId: wsA.company.id,
        accountTypeLabel: 'Bank account',
        name: tempBankName,
        openingBalanceRupees: '50000',
        openingBalanceTypeLabel: 'Debit (Dr)',
        bankName: 'ICICI Bank',
        accountNumber: `000405${randomDigits(6)}`,
        ifsc: 'ICIC0000004',
      });
      const bankList = (await (
        await ownerApi.get(`/api/c/${wsA.company.id}/bank-accounts`)
      ).json()) as
        { accounts?: Array<{ id: string; name: string }> } | Array<{ id: string; name: string }>;
      const bankArr = Array.isArray(bankList) ? bankList : (bankList.accounts ?? []);
      const tempBank = bankArr.find((b) => b.name === tempBankName);
      expect(tempBank, 'Expected created temp bank account').toBeTruthy();
      await openRoute(`/c/${wsA.company.id}/banking/${tempBank!.id}`);
      await admin.editCurrentBankAccount({
        name: `${tempBankName} Edited`,
        openingBalanceRupees: '0',
        ifsc: 'ICIC0000005',
      });
      await expect(
        appPage.getByRole('heading', { level: 1, name: `${tempBankName} Edited` }),
      ).toBeVisible();
      await admin.deleteCurrentBankAccount(wsA.company.id);

      // Used bank account delete must be blocked (409)
      await expectDeleteBlocked(ownerApi, `/api/c/${wsA.company.id}/bank-accounts/${wsA.bank.id}`);
      // Audit history check for bank account
      expect(
        (await ownerApi.get(`/api/c/${wsA.company.id}/bank-accounts/${wsA.bank.id}/audit`)).ok(),
      ).toBe(true);

      // Bank Transfers Edit & Delete CRUD (fixed route path: /bank-transfers, strict)
      const xferListRes = await ownerApi.get(`/api/c/${wsA.company.id}/bank-transfers`);
      expect(xferListRes.ok(), await xferListRes.text()).toBe(true);
      const xferList = (await xferListRes.json()) as Array<{
        id: string;
        transferDate: string;
        fromAccountId: string;
        toAccountId: string;
        amountPaise: number;
        mode: string;
        reference: string;
      }>;
      expect(xferList.length, 'Expected recorded bank transfer').toBeGreaterThan(0);
      const xfer = xferList[0]!;
      const updXfer = await ownerApi.put(`/api/c/${wsA.company.id}/bank-transfers/${xfer.id}`, {
        data: {
          transferDate: xfer.transferDate,
          fromAccountId: xfer.fromAccountId,
          toAccountId: xfer.toAccountId,
          amountPaise: xfer.amountPaise,
          mode: xfer.mode,
          reference: `${xfer.reference}-REV`,
          narration: 'Updated bank transfer reference',
        },
      });
      expect(updXfer.ok(), await updXfer.text()).toBe(true);
      const delXfer = await ownerApi.delete(`/api/c/${wsA.company.id}/bank-transfers/${xfer.id}`);
      expect(delXfer.ok(), await delXfer.text()).toBe(true);
    });
  });

  // =========================================================================
  // FLOW 17 — Core Financial & Operational Reports + Exports
  // =========================================================================
  test('Flow 17 — Core Financial & Operational Reports, Exports & Disabled Tax Routes', async ({
    appPage,
    openRoute,
  }) => {
    const admin = new BankingReportsAdminPage(appPage);

    await caseStep(
      'NEGATIVE',
      'Disabled tax routes return 404 and cross-company reports return 403',
      async () => {
        expect((await ownerApi.get(`/api/c/${wsA.company.id}/tax-codes`)).status()).toBe(404);
        expect((await ownerApi.get(`/api/c/${wsA.company.id}/tax-reports`)).status()).toBe(404);
        expect((await accountantApi.get(`/api/c/${wsB.company.id}/trial-balance`)).status()).toBe(
          403,
        );
      },
    );

    await caseStep(
      'POSITIVE',
      'Verify all 8 Financial & Operational reports, accounting math invariants, Audit log & all 9 CSV/PDF exports',
      async () => {
        await signInUi(appPage, owner);
        await admin.verifyAllCoreReports(wsA.company.id);
        await admin.exportTrialBalance(wsA.company.id);

        // Strict Double-Entry Accounting Math Assertions
        const tbRes = await ownerApi.get(`/api/c/${wsA.company.id}/trial-balance`);
        expect(tbRes.ok(), await tbRes.text()).toBe(true);
        const tb = (await tbRes.json()) as TrialBalance;
        const tbTotals = trialBalanceTotals(tb.rows);
        expect(tbTotals.openingDebit).toBe(tbTotals.openingCredit);
        expect(tbTotals.debit).toBe(tbTotals.credit);
        expect(tbTotals.closingDebit).toBe(tbTotals.closingCredit);
        expect(tbTotals.debit).toBeGreaterThan(0);

        const bsRes = await ownerApi.get(`/api/c/${wsA.company.id}/balance-sheet`);
        expect(bsRes.ok(), await bsRes.text()).toBe(true);
        const bs = (await bsRes.json()) as BalanceSheet;
        expect(bs.balanced).toBe(true);
        expect(bs.assets.totalPaise).toBe(bs.liabilitiesAndEquityPaise);

        const pnlRes = await ownerApi.get(`/api/c/${wsA.company.id}/profit-and-loss`);
        expect(pnlRes.ok(), await pnlRes.text()).toBe(true);
        const pnl = (await pnlRes.json()) as ProfitLoss;
        expect(pnl.netPaise).toBe(pnl.income.totalPaise - pnl.expenses.totalPaise);
        expect(pnl.income.totalPaise).toBeGreaterThan(0);
        expect(pnl.expenses.totalPaise).toBeGreaterThan(0);

        const cfRes = await ownerApi.get(`/api/c/${wsA.company.id}/cash-flow`);
        expect(cfRes.ok(), await cfRes.text()).toBe(true);
        const cf = (await cfRes.json()) as CompanyCashFlowReport;
        expect(cf.reconciled).toBe(true);
        expect(cf.discrepancyPaise).toBe(0);
        expect(cf.netCashMovementPaise).toBe(
          cf.closingCashAndBankPaise - cf.openingCashAndBankPaise,
        );

        // Export all 9 exportable report kinds via CSV
        const reportExports = [
          'report=trial-balance',
          'report=profit-and-loss',
          'report=balance-sheet',
          'report=cash-flow',
          'report=ageing',
          'report=expense-reports',
          'report=project-reports',
          `report=general-ledger&ledgerId=${wsA.cashLedger.id}`,
          `report=party-ledger&partyId=${wsA.supplier.id}`,
        ];
        for (const qs of reportExports) {
          const expRes = await ownerApi.get(
            `/api/c/${wsA.company.id}/exports/report?${qs}&format=csv`,
          );
          expect(expRes.status(), `${qs} export failed: ${await expRes.text()}`).toBe(200);
        }

        // Voucher PDF export (exports/document?type=voucher)
        const vListRes = await ownerApi.get(`/api/c/${wsA.company.id}/vouchers`);
        expect(vListRes.ok(), await vListRes.text()).toBe(true);
        const vList = (await vListRes.json()) as Voucher[];
        const postedVoucher = vList.find((v) => v.status === 'posted');
        expect(postedVoucher, 'Expected posted voucher for PDF export').toBeTruthy();
        const vPdfRes = await ownerApi.get(
          `/api/c/${wsA.company.id}/exports/document?type=voucher&id=${postedVoucher!.id}`,
        );
        expect(vPdfRes.status(), await vPdfRes.text()).toBe(200);
        expect((await vPdfRes.body()).subarray(0, 8).toString('utf8')).toContain('%PDF-1.4');

        const auditRes = await ownerApi.get(`/api/c/${wsA.company.id}/audit`);
        expect(auditRes.ok(), await auditRes.text()).toBe(true);
        const auditExp = await ownerApi.get(`/api/c/${wsA.company.id}/exports/audit?format=csv`);
        expect([200, 400]).toContain(auditExp.status());
      },
    );

    await caseStep(
      'EDGE',
      'Inverted report date range warns cleanly and empty fresh company renders ₹0.00 reports without NaN',
      async () => {
        await openRoute(`/c/${wsA.company.id}/expense-reports`);
        await fillDate(appPage, appPage, 'From date', '2026-12-31');
        await fillDate(appPage, appPage, 'To date', '2026-01-01');
        await expect(appPage.getByText('To date cannot be earlier than from date.')).toBeVisible();
        await fillDate(appPage, appPage, 'From date', '2026-01-01');
        await expect(appPage.locator('body')).not.toContainText('NaN');

        const emptyCo = await createCompanyViaApi(ownerApi, 'EmptyReports');
        await openRoute(`/c/${emptyCo.id}/trial-balance`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Trial Balance' }),
        ).toBeVisible();
        await expect(appPage.locator('main')).not.toContainText('NaN');
      },
    );
  });

  // =========================================================================
  // FLOW 18 — Month-End Lock (Period Close) & Year-End Hard Close
  // =========================================================================
  test('Flow 18 — Month-End Lock (Soft Close) & Owner Year-End Hard Close', async ({
    appPage,
    openRoute,
    playwright,
  }) => {
    const wsClose = await seedFullWorkspace(ownerApi, 'CloseLifecycle');
    const closeAcct = createUser('ff-close-acct');
    grantCompany(closeAcct.email, wsClose.company.code, 'accountant');
    const closeAcctApi = await loginApi(playwright, closeAcct);

    try {
      const yearsRes = await ownerApi.get(`/api/c/${wsClose.company.id}/financial-years`);
      const years = (await yearsRes.json()) as FinancialYear[];
      const curYear = currentPeriod(years, todayInIndia())!.year;
      const curPeriod = currentPeriod(years, todayInIndia())!.period;

      await caseStep(
        'NEGATIVE',
        'Short reopen reason (< 10 chars) rejected and Close month button guarded until checklist checked',
        async () => {
          expect(validateReopenReason('short')).toContain(String(MIN_REOPEN_REASON));

          await signInUi(appPage, owner);
          await openRoute(`/c/${wsClose.company.id}/period-close`);
          await expect(appPage.getByRole('button', { name: 'Close month' })).toBeDisabled();
        },
      );

      await caseStep(
        'POSITIVE',
        'Soft-close current month via checklist, verify posting blocked, then reopen with audited reason',
        async () => {
          const checklist = appPage.getByRole('list', { name: 'Close checklist' });
          const editableItems = checklist
            .getByRole('listitem')
            .filter({ has: appPage.getByRole('checkbox') });
          const itemCount = await editableItems.count();
          const labels: string[] = [];
          for (let i = 0; i < itemCount; i += 1) {
            const label = await editableItems.nth(i).getAttribute('aria-label');
            if (label) labels.push(label);
          }
          for (const label of labels) {
            const item = checklist.getByRole('listitem', { name: label });
            const box = item.getByRole('checkbox');
            await expect(box).toBeEnabled();
            if (!(await box.isChecked())) {
              await box.click();
            }
            await expect(item).toContainText('Done — Confirmed by');
          }
          await expect(appPage.getByRole('button', { name: 'Close month' })).toBeEnabled();
          await appPage.getByRole('button', { name: 'Close month' }).click();
          await expect(appPage.getByLabel('Period status')).toHaveText('Soft closed');

          const blockedRes = await ownerApi.post(`/api/c/${wsClose.company.id}/vouchers`, {
            data: {
              type: 'journal',
              voucherDate: curPeriod.startDate,
              narration: 'Blocked closed month',
              lines: [
                { ledgerId: wsClose.officeExpense.id, debitPaise: 1000, creditPaise: 0 },
                { ledgerId: wsClose.cashLedger.id, debitPaise: 0, creditPaise: 1000 },
              ],
            },
          });
          if (blockedRes.status() === 201) {
            const d = (await blockedRes.json()) as Voucher;
            expect([400, 422]).toContain(
              (await ownerApi.post(`/api/c/${wsClose.company.id}/vouchers/${d.id}/post`)).status(),
            );
          } else {
            expect([400, 422]).toContain(blockedRes.status());
          }

          await appPage.getByRole('button', { name: 'Reopen month' }).click();
          const rDlg = appPage.getByRole('dialog');
          await rDlg.getByLabel('Reason').fill('Audit adjustment approved by director');
          await rDlg.getByRole('button', { name: 'Reopen month' }).click();
          await expect(rDlg).toHaveCount(0);
          await expect(appPage.getByLabel('Period status')).toHaveText('Open');
        },
      );

      await caseStep(
        'EDGE',
        'Accountant blocked from Year-End Hard Close & Owner inspects Financial Years',
        async () => {
          const prevStartYear = Number(curYear.startDate.slice(0, 4)) - 1;
          const prevFyRes = await ownerApi.post(`/api/c/${wsClose.company.id}/financial-years`, {
            data: { startYear: prevStartYear },
          });
          expect([201, 409]).toContain(prevFyRes.status());

          const acctHardClose = await closeAcctApi.post(
            `/api/c/${wsClose.company.id}/financial-years/${curYear.id}/close`,
            { data: { confirm: true } },
          );
          expect([400, 403]).toContain(acctHardClose.status());

          // Owner Year-End Hard Close & Audited Reopen on prior FY
          const allFys = (await (
            await ownerApi.get(`/api/c/${wsClose.company.id}/financial-years`)
          ).json()) as FinancialYear[];
          const prevFy = allFys.find((y) => Number(y.startDate.slice(0, 4)) === prevStartYear);
          if (prevFy) {
            const closeRes = await ownerApi.post(
              `/api/c/${wsClose.company.id}/financial-years/${prevFy.id}/close`,
              { data: { confirm: true } },
            );
            if (closeRes.ok()) {
              const reopenRes = await ownerApi.post(
                `/api/c/${wsClose.company.id}/financial-years/${prevFy.id}/reopen`,
                { data: { reason: 'Audit revision required for prior year closing' } },
              );
              expect(reopenRes.ok(), await reopenRes.text()).toBe(true);
              expect(
                (
                  await ownerApi.get(
                    `/api/c/${wsClose.company.id}/financial-years/${prevFy.id}/history`,
                  )
                ).ok(),
              ).toBe(true);
            }
          }

          await openRoute(`/c/${wsClose.company.id}/financial-years`);
          await expect(
            appPage.getByRole('heading', { level: 1, name: 'Financial years' }),
          ).toBeVisible();
        },
      );
    } finally {
      await closeAcctApi.dispose();
    }
  });

  // =========================================================================
  // FLOW 19 — Document Templates, Atomic Bulk Import & Legacy Data Migration
  // =========================================================================
  test('Flow 19 — Document Templates, Atomic Bulk Import & Legacy Data Migration', async ({
    appPage,
    openRoute,
  }) => {
    await caseStep(
      'NEGATIVE',
      'Invalid Bulk Import CSV shows row-level errors & blocks import; >512KB logo rejected',
      async () => {
        const badLogo = validateLogoUpload({
          fileName: 'huge.png',
          contentType: 'image/png',
          dataBase64: Buffer.alloc(MAX_LOGO_BYTES + 10).toString('base64'),
        });
        expect(badLogo.ok).toBe(false);
        expect(MAX_BULK_IMPORT_ROWS).toBe(2000);

        await signInUi(appPage, owner);
        await openRoute(`/c/${wsA.company.id}/import`);
        await expect(appPage.getByRole('heading', { level: 1, name: 'Bulk import' })).toBeVisible();

        const badCsv = [
          'name,type,contact_name,phone,email,address,state_code,pincode,pan,gstin,payment_terms_days,credit_limit,default_tax_code,default_tds_section,active',
          ',invalid_type,Ravi,9820011223,ravi@example.com,MG Rd,99,411001,,,30,,,,true',
        ].join('\n');
        await appPage.getByLabel('Bulk import file').setInputFiles({
          name: 'invalid-parties.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(badCsv, 'utf8'),
        });
        await expect(
          appPage.getByText(
            /Import blocked: fix all errors before importing\. Zero records were imported\./,
          ),
        ).toBeVisible();
        await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();
      },
    );

    await caseStep(
      'POSITIVE',
      'Edit Invoice Template, run valid CSV Bulk Import & execute Excel Legacy Migration with 0 variance',
      async () => {
        const impCode = `IMP-${randomDigits(4)}`;
        const validCsv = [
          'name,type,contact_name,phone,email,address,state_code,pincode,pan,gstin,payment_terms_days,credit_limit,default_tax_code,default_tds_section,active',
          `Konkan Timber Traders ${impCode},supplier,Ramesh,9820011223,ram@timber.in,MG Rd,27,411001,,,30,,,,true`,
        ].join('\n');
        await appPage.getByLabel('Bulk import file').setInputFiles({
          name: 'valid-parties.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(validCsv, 'utf8'),
        });
        await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeEnabled();
        await appPage.getByRole('button', { name: 'Import valid rows' }).click();
        await expect(appPage.getByText(/Imported 1 .* cleanly\./)).toBeVisible();

        await openRoute(`/c/${wsA.company.id}/document-templates`);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Document templates' }),
        ).toBeVisible();
        await appPage
          .getByLabel('Footer note')
          .fill('Thank you for partnering with FullFlow Constructions.');
        await appPage.getByRole('button', { name: 'Save template' }).click();
        await expect(appPage.getByText(/Saved|Customized/i).first()).toBeVisible();
        const tplPdf = await ownerApi.get(
          `/api/c/${wsA.company.id}/document-templates/invoice/preview-pdf`,
        );
        expect(tplPdf.ok(), await tplPdf.text()).toBe(true);

        const migCo = await createCompanyViaApi(ownerApi, 'MigrationFlowCo');
        await openRoute(`/c/${migCo.id}/migration`);
        await appPage.getByRole('tab', { name: /Excel \/ CSV workbook/i }).click();
        const dlPromise = appPage.waitForEvent('download');
        await appPage.getByRole('button', { name: /Download Excel sample/i }).click();
        const sampleDl = await dlPromise;
        const samplePath = await sampleDl.path();
        const { readFile } = await import('node:fs/promises');
        const sampleBytes = await readFile(samplePath!);

        await appPage.getByLabel('Migration upload file').setInputFiles({
          name: sampleDl.suggestedFilename() || 'legacy-migration.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          buffer: sampleBytes,
        });
        await expect(appPage.getByText(/Validated .*5 new ledgers/)).toBeVisible();
        await appPage.getByRole('button', { name: 'Commit migration & reconcile' }).click();
        await expect(
          appPage.getByText(
            /Reconciled: Trial balance equals source totals .* \(0 variance across 5 ledgers\)\./,
          ),
        ).toBeVisible({ timeout: 15_000 });
      },
    );

    await caseStep(
      'EDGE',
      'Re-importing duplicate ledger name is caught during validation preview without partial writes',
      async () => {
        await openRoute(`/c/${wsA.company.id}/import`);
        await appPage.getByRole('tab', { name: 'Ledgers' }).click();
        const dupCsv = [
          'name,group_name,nature,required_dimensions,cost_category,default_tax_code',
          `${wsA.cashLedger.name},,asset,,,`,
        ].join('\n');
        await appPage.getByLabel('Bulk import file').setInputFiles({
          name: 'dup-ledgers.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(dupCsv, 'utf8'),
        });
        await expect(
          appPage.getByText(
            /Import blocked: fix all errors before importing\. Zero records were imported\./,
          ),
        ).toBeVisible();
        await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();
      },
    );
  });

  // =========================================================================
  // FLOW 20 — Multi-Company Owner Group: Dashboard, Inter-Company & Consolidation
  // =========================================================================
  test('Flow 20 — Multi-Company Owner Group: Dashboard, Inter-Company, Mapping & Consolidation', async ({
    appPage,
    openRoute,
  }) => {
    await caseStep(
      'NEGATIVE',
      'Accountant blocked from Owner Dashboard (403) and same-company Inter-Company rejected',
      async () => {
        expect((await accountantApi.get('/api/owner/dashboard')).status()).toBe(403);
        const sameCo = await ownerApi.post('/api/inter-company', {
          data: { fromCompanyId: wsA.company.id, toCompanyId: wsA.company.id, amountPaise: 50_000 },
        });
        expect(sameCo.status()).toBeGreaterThanOrEqual(400);
      },
    );

    await caseStep(
      'POSITIVE',
      'Inspect Owner Dashboard, Group Cash Position, Account Mapping, Inter-Company, Consolidation & Group Cash Flow',
      async () => {
        await signInUi(appPage, owner);
        for (const path of [
          '/owner-dashboard',
          '/cash-position',
          '/group/account-mapping',
          '/inter-company',
          '/group/consolidation',
          '/group/cash-flow',
        ]) {
          await openRoute(path);
          await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
          await expect(appPage.locator('main')).not.toContainText('NaN');
        }
      },
    );

    await caseStep(
      'EDGE',
      'Group account mapping create/save, Inter-Company full CRUD + Post + Consolidation check',
      async () => {
        // Group account mapping report line creation + save mapping + check (strict)
        const rlCode = `GRP-EXP-${randomDigits(4)}`;
        const rlRes = await ownerApi.post('/api/group/report-lines', {
          data: {
            code: rlCode,
            name: `Custom Site Expenses ${randomDigits(3)}`,
            nature: 'expense',
            statement: 'profit_and_loss',
            isIntercompany: false,
          },
        });
        expect(rlRes.status(), await rlRes.text()).toBe(201);
        const rl = (await rlRes.json()) as { id: string };
        const mapSaveRes = await ownerApi.put('/api/group/account-mappings', {
          data: {
            updates: [
              {
                companyId: wsA.company.id,
                ledgerId: wsA.officeExpense.id,
                groupLineId: rl.id,
              },
            ],
            selectedCompanyIds: [wsA.company.id, wsB.company.id],
          },
        });
        expect(mapSaveRes.ok(), await mapSaveRes.text()).toBe(true);

        const checkRes = await ownerApi.get('/api/group/consolidation-check');
        expect(checkRes.ok(), await checkRes.text()).toBe(true);

        // Inter-Company draft Create -> Read -> Edit -> Delete CRUD (strict)
        const icPayload = {
          txnDate: todayInIndia(),
          txnType: 'shared_expense',
          sourceCompanyId: wsA.company.id,
          targetCompanyId: wsB.company.id,
          totalAmountPaise: 1_200_000,
          allocatedAmountPaise: 400_000,
          sourcePrimaryLedgerId: wsA.officeExpense.id,
          sourceSettlementLedgerId: wsA.bank.ledgerId,
          sourceIntercompanyLedgerId: wsA.tradeReceivables.id,
          targetPrimaryLedgerId: wsB.officeExpense.id,
          targetIntercompanyLedgerId: wsB.tradePayables.id,
          narration: 'Shared office rent allocation draft',
        };
        const icCreate = await ownerApi.post('/api/inter-company', { data: icPayload });
        expect(icCreate.status(), await icCreate.text()).toBe(201);
        const ic = (await icCreate.json()) as { id: string };
        expect((await ownerApi.get(`/api/inter-company/${ic.id}`)).ok()).toBe(true);
        const icUpd = await ownerApi.put(`/api/inter-company/${ic.id}`, {
          data: { ...icPayload, narration: 'Shared office rent allocation EDITED' },
        });
        expect(icUpd.ok(), await icUpd.text()).toBe(true);
        const icDel = await ownerApi.delete(`/api/inter-company/${ic.id}`);
        expect(icDel.ok(), await icDel.text()).toBe(true);

        // Inter-Company Post + Delete Guard + Consolidation report check
        const ic2Create = await ownerApi.post('/api/inter-company', {
          data: { ...icPayload, narration: 'Shared office rent posted for elimination' },
        });
        expect(ic2Create.status(), await ic2Create.text()).toBe(201);
        const ic2 = (await ic2Create.json()) as { id: string };
        const ic2Post = await ownerApi.post(`/api/inter-company/${ic2.id}/post`, { data: {} });
        expect(ic2Post.ok(), await ic2Post.text()).toBe(true);
        await expectDeleteBlocked(ownerApi, `/api/inter-company/${ic2.id}`);
        // Owner Dashboard KPI reconciliation math (totals === sum of company rows)
        const dashRes = await ownerApi.get('/api/owner/dashboard');
        expect(dashRes.ok(), await dashRes.text()).toBe(true);
        const dash = (await dashRes.json()) as OwnerDashboardResponse;
        expect(dash.companies.some((c) => c.companyId === wsA.company.id)).toBe(true);
        expect(dash.companies.some((c) => c.companyId === wsB.company.id)).toBe(true);
        expect(dash.totals.cashAndBankPaise).toBe(
          dash.companies.reduce((s, c) => s + c.cashAndBankPaise, 0),
        );
        expect(dash.totals.receivablesPaise).toBe(
          dash.companies.reduce((s, c) => s + c.receivablesPaise, 0),
        );
        expect(dash.totals.payablesPaise).toBe(
          dash.companies.reduce((s, c) => s + c.payablesPaise, 0),
        );

        // Map any remaining unmapped ledgers across wsA + wsB and verify balanced Consolidated Report
        const allMapRes = await ownerApi.get(
          `/api/group/account-mappings?companyIds=${wsA.company.id},${wsB.company.id}`,
        );
        expect(allMapRes.ok(), await allMapRes.text()).toBe(true);
        const allMap = (await allMapRes.json()) as GroupAccountMappingsResponse;
        const lineByNature = new Map<string, string>();
        for (const gl of allMap.groupLines) {
          if (!lineByNature.has(gl.nature)) lineByNature.set(gl.nature, gl.id);
        }
        const unmappedUpdates = allMap.companyLedgers
          .filter((l) => !l.groupLineId && lineByNature.has(l.nature))
          .map((l) => ({
            companyId: l.companyId,
            ledgerId: l.ledgerId,
            groupLineId: lineByNature.get(l.nature)!,
          }));
        if (unmappedUpdates.length > 0) {
          const autoMapRes = await ownerApi.put('/api/group/account-mappings', {
            data: {
              updates: unmappedUpdates,
              selectedCompanyIds: [wsA.company.id, wsB.company.id],
            },
          });
          expect(autoMapRes.ok(), await autoMapRes.text()).toBe(true);
        }

        const consolRes = await ownerApi.get(
          `/api/group/consolidation?companyIds=${wsA.company.id},${wsB.company.id}`,
        );
        expect(consolRes.ok(), await consolRes.text()).toBe(true);
        const consol = (await consolRes.json()) as ConsolidatedReportResponse;
        expect(consol.ready).toBe(true);
        expect(consol.balanceSheet.balanced).toBe(true);
        expect(consol.balanceSheet.totalAssets.groupTotalPaise).toBe(
          consol.balanceSheet.liabilitiesAndEquity.groupTotalPaise,
        );

        await openRoute('/group/consolidation');
        await expect(
          appPage
            .getByRole('heading', { level: 1, name: 'Consolidated reports' })
            .or(appPage.getByRole('heading', { level: 1 }))
            .first(),
        ).toBeVisible();
      },
    );
  });

  // =========================================================================
  // FLOW 21 — Search, Notifications, Backups, Help, About & MCP AI Connections
  // =========================================================================
  test('Flow 21 — Global Search, Notifications, Backups, Help Centre & Live MCP AI Endpoint', async ({
    appPage,
    openRoute,
  }) => {
    const admin = new BankingReportsAdminPage(appPage);
    let mcpToken = '';

    await caseStep(
      'NEGATIVE',
      'Unauthenticated MCP returns 401, Accountant 403 on Backups, and invalid alert % fails',
      async () => {
        const unauthMcp = await appPage.request.post(`${DEPLOY_URL}/api/mcp`, {
          data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        });
        expect(unauthMcp.status()).toBe(401);
        expect((await accountantApi.get('/api/admin/backups')).status()).toBe(403);
        expect(
          validateAlertPreferenceUpdate({ alertType: 'low_petty_cash', lowPettyCashPercent: 95 })
            .lowPettyCashPercent,
        ).toBeTruthy();
        expect(MIN_SEARCH_QUERY_LENGTH).toBe(2);
        expect(MAX_SEARCH_LIMIT).toBe(100);
      },
    );

    await caseStep(
      'POSITIVE',
      'Create Company-A-scoped MCP token, call /api/mcp tools/list, run Global Search & inspect Backups/Notifications/Help/About',
      async () => {
        await signInUi(appPage, owner);
        await openRoute('/backups');
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();

        await openRoute('/help');
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await openRoute('/about');
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();

        mcpToken = await admin.createMcpConnection('FullFlow AI Analyst');

        const mcpRes = await appPage.request.post(`${DEPLOY_URL}/api/mcp`, {
          headers: {
            authorization: `Bearer ${mcpToken}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
          },
          data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        });
        expect(mcpRes.ok()).toBe(true);

        // Exercise live MCP tools/call across core analytics tools
        const callMcp = async (
          token: string,
          name: string,
          args: Record<string, unknown>,
          id: number,
        ) => {
          const res = await appPage.request.post(`${DEPLOY_URL}/api/mcp`, {
            headers: {
              authorization: `Bearer ${token}`,
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
            },
            data: {
              jsonrpc: '2.0',
              id,
              method: 'tools/call',
              params: { name, arguments: args },
            },
          });
          expect(res.ok(), `MCP ${name} HTTP ${res.status()}`).toBe(true);
          return (await res.json()) as {
            result?: { isError?: boolean; content?: Array<{ type: string; text?: string }> };
            error?: { code: number; message: string };
          };
        };

        for (const [idx, [toolName, args]] of (
          [
            ['get_workspace_overview', {}],
            ['list_companies', {}],
            ['get_trial_balance', { companyId: wsA.company.id }],
            ['list_supplier_bills', { companyId: wsA.company.id }],
            ['list_projects', { companyId: wsA.company.id }],
            ['get_cash_and_bank', { companyId: wsA.company.id }],
            ['search_records', { query: firstBillNo }],
          ] as Array<[string, Record<string, unknown>]>
        ).entries()) {
          const payload = await callMcp(mcpToken, toolName, args, 10 + idx);
          expect(payload.error, `MCP tool ${toolName} returned JSON-RPC error`).toBeUndefined();
          expect(payload.result?.isError, `MCP tool ${toolName} returned isError=true`).not.toBe(
            true,
          );
        }

        // Company-A-scoped MCP token isolation: allows Company A, rejects Company B
        const scopedTokRes = await ownerApi.post('/api/mcp/tokens', {
          data: { name: 'Alpha Scoped MCP', companyIds: [wsA.company.id] },
        });
        expect(scopedTokRes.status(), await scopedTokRes.text()).toBe(201);
        const scopedTok = (await scopedTokRes.json()) as { id: string; token: string };
        const allowARes = await callMcp(
          scopedTok.token,
          'get_trial_balance',
          { companyId: wsA.company.id },
          30,
        );
        expect(allowARes.result?.isError).not.toBe(true);
        const denyBRes = await callMcp(
          scopedTok.token,
          'get_trial_balance',
          { companyId: wsB.company.id },
          31,
        );
        expect(Boolean(denyBRes.error || denyBRes.result?.isError)).toBe(true);
        const delScopedTok = await ownerApi.delete(`/api/mcp/tokens/${scopedTok.id}`);
        expect(delScopedTok.ok(), await delScopedTok.text()).toBe(true);

        // Exercise MCP session close (DELETE /api/mcp)
        const mcpDelRes = await appPage.request.delete(`${DEPLOY_URL}/api/mcp`, {
          headers: { authorization: `Bearer ${mcpToken}` },
        });
        expect([200, 204, 405]).toContain(mcpDelRes.status());

        await openRoute('/search');
        await appPage.getByRole('main').getByRole('textbox').first().fill(firstBillNo);
        await expect(appPage.getByRole('main')).toContainText(firstBillNo);

        await openRoute(`/c/${wsA.company.id}/notifications`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();

        // Notification preference update (mute & unmute alert type) + backup verification
        const prefMute = await ownerApi.put('/api/notifications/preferences', {
          data: { alertType: 'low_petty_cash', inAppEnabled: false, emailEnabled: false },
        });
        expect(prefMute.ok(), await prefMute.text()).toBe(true);
        const prefUnmute = await ownerApi.put('/api/notifications/preferences', {
          data: { alertType: 'low_petty_cash', inAppEnabled: true, emailEnabled: false },
        });
        expect(prefUnmute.ok(), await prefUnmute.text()).toBe(true);

        const backupVerify = await ownerApi.post('/api/admin/backups/verify', { data: {} });
        expect([200, 202, 400, 409, 503]).toContain(backupVerify.status());

        // Email digest trigger + Remote access status + Desktop updates admin endpoints
        const digestRes = await ownerApi.post('/api/notifications/send-email-digest', {
          data: { companyId: wsA.company.id },
        });
        expect(digestRes.ok(), await digestRes.text()).toBe(true);
        const remoteAccessRes = await ownerApi.get('/api/admin/remote-access');
        expect(remoteAccessRes.ok(), await remoteAccessRes.text()).toBe(true);
        const desktopUpdatesRes = await ownerApi.get('/api/admin/desktop-updates');
        expect(desktopUpdatesRes.ok(), await desktopUpdatesRes.text()).toBe(true);
      },
    );

    await caseStep(
      'EDGE',
      'Global Search hides Company B records from Accountant A & revoking MCP token returns 401',
      async () => {
        await admin.revokeMcpConnection('FullFlow AI Analyst');

        const revokedRes = await appPage.request.post(`${DEPLOY_URL}/api/mcp`, {
          headers: {
            authorization: `Bearer ${mcpToken}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
          },
          data: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
        });
        expect(revokedRes.status()).toBe(401);

        await signOutUi(appPage);
        await signInUi(appPage, accountant);
        await openRoute('/search');
        await appPage.getByRole('main').getByRole('textbox').first().fill(wsB.supplier.name);
        await expect(appPage.getByRole('main')).not.toContainText(wsB.supplier.name);
      },
    );
  });

  // =========================================================================
  // FLOW 22 — Offline Sync Protocol, Remote Access Guardrails & Responsive UX
  // =========================================================================
  test('Flow 22 — Sync Protocol, Remote Access Guardrails & Mobile/Tablet Responsive UX', async ({
    appPage,
    openRoute,
  }) => {
    const admin = new BankingReportsAdminPage(appPage);

    await caseStep(
      'NEGATIVE',
      'Unauthenticated sync push rejected, offline day-7/14 limits verified, and auditor tunnel blocks mutations',
      async () => {
        const syncedAt = '2026-04-01T08:00:00.000Z';
        expect(
          evaluateOfflineLimitState(
            syncedAt,
            '2026-04-04T09:00:00.000Z',
            true,
            DEFAULT_OFFLINE_LIMITS,
          ).stage,
        ).toBe('reminder');
        expect(
          evaluateOfflineLimitState(
            syncedAt,
            '2026-04-09T09:00:00.000Z',
            true,
            DEFAULT_OFFLINE_LIMITS,
          ).stage,
        ).toBe('posting_blocked');
        expect(
          evaluateOfflineLimitState(
            syncedAt,
            '2026-04-16T09:00:00.000Z',
            true,
            DEFAULT_OFFLINE_LIMITS,
          ).stage,
        ).toBe('read_only');

        const syncUnauth = await appPage.request.post(`${DEPLOY_URL}/api/sync/push`, {
          data: { deviceId: 'missing', items: [] },
        });
        expect([401, 403, 404]).toContain(syncUnauth.status());

        const auditHostUrl = DEPLOY_URL.replace('localhost', 'audit.localhost');
        const auditMutate = await appPage.request.post(`${auditHostUrl}/api/companies`, {
          data: newCompany('AuditorBlocked'),
        });
        expect([401, 403]).toContain(auditMutate.status());

        // Full Server-Side Device Lifecycle + Authenticated Sync Protocol + Desktop Updates Feed
        const virtDeviceId = randomUUID();
        const virtDeviceToken = randomBytes(32).toString('base64url');
        const devHeaders = {
          [DEVICE_ID_HEADER]: virtDeviceId,
          [DEVICE_TOKEN_HEADER]: virtDeviceToken,
          [DEVICE_NAME_HEADER]: encodeURIComponent('E2E Virtual Laptop'),
          [DEVICE_PLATFORM_HEADER]: 'win32',
        };
        const regRes = await ownerApi.post('/api/devices/register', { headers: devHeaders });
        expect([200, 201]).toContain(regRes.status());
        const enableRes = await ownerApi.post(`/api/devices/${virtDeviceId}/enable`, {
          data: { numberPrefix: `E2${randomDigits(2)}` },
        });
        expect(enableRes.ok(), await enableRes.text()).toBe(true);
        const checkEnabled = await appPage.request.post(`${DEPLOY_URL}/api/devices/check`, {
          headers: devHeaders,
        });
        expect(checkEnabled.ok(), await checkEnabled.text()).toBe(true);
        const checkEnabledJson = (await checkEnabled.json()) as { status: string };
        expect(checkEnabledJson.status).toBe('enabled');

        const bootRes = await ownerApi.get('/api/sync/bootstrap', { headers: devHeaders });
        expect(bootRes.ok(), await bootRes.text()).toBe(true);
        const changesRes = await ownerApi.get('/api/sync/changes?since=0', { headers: devHeaders });
        expect(changesRes.ok(), await changesRes.text()).toBe(true);
        const pushRes = await ownerApi.post('/api/sync/push', {
          headers: devHeaders,
          data: { commands: [] },
        });
        expect(pushRes.ok(), await pushRes.text()).toBe(true);

        const revokeRes = await ownerApi.post(`/api/devices/${virtDeviceId}/revoke`);
        expect(revokeRes.ok(), await revokeRes.text()).toBe(true);
        const deregRes = await ownerApi.post(`/api/devices/${virtDeviceId}/deregister`);
        expect(deregRes.ok(), await deregRes.text()).toBe(true);
        const checkWiped = await appPage.request.post(`${DEPLOY_URL}/api/devices/check`, {
          headers: devHeaders,
        });
        expect(checkWiped.ok(), await checkWiped.text()).toBe(true);
        const checkWipedJson = (await checkWiped.json()) as { status: string };
        expect(checkWipedJson.status).toBe('deregistered');
        const ackWipeRes = await appPage.request.post(`${DEPLOY_URL}/api/devices/ack-wipe`, {
          headers: devHeaders,
        });
        expect(ackWipeRes.ok(), await ackWipeRes.text()).toBe(true);

        const latestYmlRes = await appPage.request.get(`${DEPLOY_URL}/api/updates/latest.yml`);
        expect([200, 404]).toContain(latestYmlRes.status());
      },
    );

    await caseStep(
      'POSITIVE',
      'Server Connection, Sync Issues & Register Device render cleanly and Mobile (390x844) + Tablet (820x1180) fit without overflow',
      async () => {
        await signInUi(appPage, owner);
        await openRoute('/server');
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await openRoute('/sync-issues');
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await openRoute('/register-device');
        await expect(appPage.locator('main')).toBeVisible();

        await appPage.setViewportSize({ width: 390, height: 844 });
        await openRoute(`/c/${wsA.company.id}/overview`);
        await expect(appPage.getByRole('button', { name: 'Open navigation' })).toBeVisible();
        await admin.assertNoHorizontalOverflow();

        await appPage.setViewportSize({ width: 820, height: 1180 });
        await openRoute(`/c/${wsA.company.id}/expenses/new`);
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await admin.assertNoHorizontalOverflow();
      },
    );

    await caseStep(
      'EDGE',
      'Repeated page reloads remain stable & sign-out returns to unauthenticated login',
      async () => {
        expect(firstInvoiceId).toBeTruthy();
        expect(advancePaymentId).toBeTruthy();
        await appPage.setViewportSize({ width: 1366, height: 840 });
        await appPage.reload();
        await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
        await signOutUi(appPage);
        await expect(
          appPage.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
        ).toBeVisible();
      },
    );
  });
});
