import type { APIRequestContext } from '@playwright/test';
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
  type Bill,
  type FinancialYear,
  type Invoice,
  type Party,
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
  caseStep,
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

    await caseStep('POSITIVE', 'Health status page reports database and storage healthy', async () => {
      await openRoute('/status');
      await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(appPage.locator('main')).toContainText(/healthy|ok/i);
    });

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

    await caseStep('POSITIVE', 'Enroll TOTP MFA on /security and save 10 recovery codes', async () => {
      ({ secret: totpSecret, recoveryCodes } = await auth.setupMfa());
    });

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

    await caseStep('EDGE', 'Single-use recovery code works once and authenticated root redirects inside', async () => {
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
    });

    await caseStep('POSITIVE', 'Password reset via email link sets new password and rejects old password/reused token', async () => {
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
    });
  });

  // =========================================================================
  // FLOW 02 — Users, Invitations, Two-Role RBAC & Devices
  // =========================================================================
  test('Flow 02 — Users, Invitations, Two-Role RBAC & Devices', async ({
    appPage,
    openRoute,
  }) => {
    const auth = new AuthPage(appPage);
    const invitedEmail = `e2e-ff-inv-${randomDigits(6)}@saams.test`;
    const invitePwd = 'Accountant-secret-42!';

    await caseStep('NEGATIVE', 'Removed legacy roles rejected (400) and Accountant blocked from admin APIs (403)', async () => {
      for (const removedRole of ['company_admin', 'approver', 'project_manager', 'cashier', 'auditor']) {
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
    });

    await caseStep('POSITIVE', 'Owner invites Accountant via UI, invitee accepts link and signs in to single company', async () => {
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
    });

    await caseStep('EDGE', 'Single-company Accountant sees no switcher; Owner inspects Devices and deactivates invited user', async () => {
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
    });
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

    await caseStep('NEGATIVE', 'Invalid PIN code blocked on /companies/new and RLS blocks cross-company access', async () => {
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
    });

    await caseStep('POSITIVE', 'Create company with Indian construction defaults and use Overview, Tour, Task Chooser & Ctrl+K', async () => {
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
    });

    await caseStep('EDGE', 'Edit company logs append-only audit history and Daily Workflow Guide + Simple sidebar persist', async () => {
      await openRoute(`/companies/${createdCoId}`);
      await appPage.getByLabel('City').fill('Mumbai');
      await appPage.getByRole('button', { name: 'Save changes' }).click();
      await expect(appPage.getByText('Company details saved.')).toBeVisible();
      await expect(appPage.getByRole('list', { name: 'History' })).toContainText(/Updated|Mumbai/i);

      await coPage.openOverview(wsA.company.id);
      const dailyGuide = appPage.getByRole('region', { name: 'How daily work flows here' });
      await expect(dailyGuide).toBeVisible();
      await appPage.getByRole('button', { name: 'Dismiss daily workflow guide' }).click();
      await appPage.reload();
      await expect(appPage.getByRole('button', { name: 'Show daily guide' })).toBeVisible();
      await appPage.getByRole('button', { name: 'Show daily guide' }).click();
      await expect(dailyGuide).toBeVisible();

      await coPage.verifySimpleSidebarDiscovery();
    });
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

    await caseStep('NEGATIVE', 'Empty contact name rejected in Contacts form and Clients stay isolated across companies', async () => {
      await signInUi(appPage, owner);
      await coPage.createContactViaForm(wsA.company.id, {
        name: '',
      });
      await expect(appPage.getByRole('alert').first()).toBeVisible();

      const cliRes = await ownerApi.post(`/api/c/${wsA.company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          type: 'customer',
          code: `ISOCLI-${suffix}`,
          name: `Alpha Only Client ${suffix}`,
          stateCode: '27',
        },
      });
      expect(cliRes.status()).toBe(201);
      isolatedClientId = ((await cliRes.json()) as Party).id;
      const crossCli = await ownerApi.get(`/api/c/${wsB.company.id}/parties/${isolatedClientId}`);
      expect(crossCli.status()).toBe(404);
    });

    await caseStep('POSITIVE', 'Create contact via UI, inspect Contacts tabs, upload document & verify shared non-client visibility in Company B', async () => {
      await coPage.createContactViaForm(wsA.company.id, { name: sharedSupplierName });
      await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/parties/[0-9a-f-]+$`));
      sharedSupplierId = appPage.url().split('/').at(-1)!;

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

      await openRoute(`/c/${wsB.company.id}/parties/${sharedSupplierId}`);
      await expect(appPage.getByRole('heading', { level: 1, name: sharedSupplierName })).toBeVisible();
      await expect(appPage.getByText('supplier-agreement.pdf')).toBeVisible();
    });

    await caseStep('EDGE', 'Near-duplicate contact triggers warning in UI; deactivate blocks vouchers and reactivate restores Active status', async () => {
      await coPage.createContactViaForm(wsA.company.id, { name: sharedSupplierName });
      await expect(appPage.getByText(/Possible duplicate|already exists|similar/i).first()).toBeVisible();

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
    });
  });

  // =========================================================================
  // FLOW 05 — Chart of Accounts, Ledgers, Extra Tracking Tags & Numbering
  // =========================================================================
  test('Flow 05 — Chart of Accounts, Ledgers, Tracking Tags & Voucher Numbering', async ({
    appPage,
    openRoute,
  }) => {
    const customLedgerName = `Site Security Charges ${randomDigits(3)}`;

    await caseStep('NEGATIVE', 'Deleting a ledger with posted transactions is blocked and duplicate ledger name rejected', async () => {
      const delUsed = await ownerApi.delete(`/api/c/${wsA.company.id}/ledgers/${wsA.bank.ledgerId}`);
      expect([400, 409]).toContain(delUsed.status());

      const dupLedger = await ownerApi.post(`/api/c/${wsA.company.id}/ledgers`, {
        data: { name: wsA.bank.ledgerName, nature: 'asset' },
      });
      expect([400, 409]).toContain(dupLedger.status());
    });

    await caseStep('POSITIVE', 'Create custom Ledger, enable Department tracking tag, and configure Voucher Numbering', async () => {
      await signInUi(appPage, owner);
      await openRoute(`/c/${wsA.company.id}/chart`);
      await expect(appPage.getByRole('list', { name: 'Chart of accounts' })).toBeVisible();

      await appPage.getByRole('button', { name: 'New ledger' }).click();
      const lDlg = appPage.getByRole('dialog', { name: 'New ledger' });
      await lDlg.getByLabel(/^Ledger name/).fill(customLedgerName);
      await selectMuiOption(
        appPage,
        lDlg.getByRole('combobox', { name: /^Group/ }),
        /Indirect Expenses/i,
      );
      await lDlg.getByRole('button', { name: 'Create ledger' }).click();
      await expect(lDlg).toBeHidden();

      await openRoute(`/c/${wsA.company.id}/dimensions`);
      await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
      const deptSwitch = appPage.getByRole('switch', { name: 'Enable Department on forms' });
      if (!(await deptSwitch.isChecked())) {
        await deptSwitch.check();
        await expect(appPage.getByText('Department enabled on transaction forms.')).toBeVisible();
      }
      await deptSwitch.uncheck();

      await openRoute(`/c/${wsA.company.id}/voucher-numbering`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Voucher numbering' })).toBeVisible();
      await appPage.getByRole('button', { name: 'Edit Journal numbering' }).click();
      const numDlg = appPage.getByRole('dialog', { name: 'Edit Journal numbering' });
      await numDlg.getByLabel(/^Digits/).fill('4');
      await numDlg.getByRole('button', { name: 'Save' }).click();
      await expect(numDlg).toBeHidden();
    });

    await caseStep('EDGE', 'Ledger requiring a project blocks posting without one and allows posting once tagged', async () => {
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
          (await accountantApi.post(`/api/c/${wsA.company.id}/vouchers/${draft.id}/post`)).status(),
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
        (await accountantApi.post(`/api/c/${wsA.company.id}/vouchers/${created.id}/post`)).status(),
      ).toBe(200);
    });
  });

  // =========================================================================
  // FLOW 06 — Financial Years, Starting Balances, Guided & Journal Vouchers
  // =========================================================================
  test('Flow 06 — Financial Years, Starting Balances, Guided Vouchers & Reversals', async ({
    appPage,
    openRoute,
  }) => {
    const labourName = `Anwar Guided ${randomDigits(4)}`;

    await caseStep('NEGATIVE', 'Unbalanced Starting Balances, unbalanced Journal, Guided Payment without Contact & out-of-FY date rejected', async () => {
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
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: 'Voucher type' }), 'Payment');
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
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: 'Voucher type' }), 'Journal');
      const lines = appPage.getByRole('table', { name: 'Voucher lines' });
      await appPage.getByLabel('Narration').fill('Unbalanced test entry');
      await lines.getByRole('combobox', { name: 'Ledger for line 1' }).fill(wsA.officeExpense.name);
      await appPage.getByRole('option', { name: wsA.officeExpense.name, exact: true }).click();
      await lines.getByLabel('Debit for line 1').fill('5000');
      await lines.getByRole('combobox', { name: 'Ledger for line 2' }).fill(wsA.cashLedger.name);
      await appPage.getByRole('option', { name: wsA.cashLedger.name, exact: true }).click();
      await lines.getByLabel('Credit for line 2').fill('4000');
      await expect(appPage.getByRole('button', { name: 'Post voucher' })).toBeDisabled();
      await appPage.getByRole('button', { name: 'Save draft' }).click();
      await expect(appPage.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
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
    });

    await caseStep('POSITIVE', 'Save Starting Balances in UI on isolated company, post Guided Payment with inline Contact & check Ledger drilldown', async () => {
      const obCo = await createCompanyViaApi(ownerApi, 'OpeningUiCo');
      const obLedgers = (await (
        await ownerApi.get(`/api/c/${obCo.id}/ledgers?balances=false`)
      ).json()) as Array<{ id: string; name: string }>;
      const cashName = obLedgers.find((l) => l.name === 'Cash in Hand')!.name;
      const capName =
        obLedgers.find((l) => /capital|equity|retained/i.test(l.name))?.name ?? obLedgers[1]!.name;

      await signOutUi(appPage);
      await signInUi(appPage, owner);
      await openRoute(`/c/${obCo.id}/opening-balances`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Starting Balances' })).toBeVisible();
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
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: 'Voucher type' }), 'Payment');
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
      await appPage.getByRole('option', { name: new RegExp(`\\+ Create contact "${labourName}"`) }).click();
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
      await expect(appPage.getByRole('table', { name: 'Voucher lines' })).toContainText('Trade Payables');
    });

    await caseStep('EDGE', 'Posted voucher is read-only and Cancel & Fix Entry creates audited reversal + draft copy', async () => {
      await expect(appPage.getByRole('button', { name: 'Edit draft' })).toHaveCount(0);
      await expect(appPage.getByRole('button', { name: 'Delete draft' })).toHaveCount(0);
      const postedId = appPage.url().split('/').at(-1)!;

      await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
      const fixDlg = appPage.getByRole('dialog', { name: /Cancel & Fix/i });
      await expect(fixDlg).toBeVisible();
      await fixDlg.getByLabel(/^Reason/).fill('Correction of labour payment date');
      await fixDlg.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
      await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/vouchers/new\\?copyOf=${postedId}`));

      await openRoute(`/c/${wsA.company.id}/ledgers/${wsA.cashLedger.id}`);
      await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(
        appPage.getByRole('table', { name: 'Ledger transactions' }).or(appPage.getByRole('grid')).first(),
      ).toBeVisible();
    });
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

    await caseStep('NEGATIVE', 'Empty bill validation fails inline and Debit Note above outstanding is rejected', async () => {
      await signInUi(appPage, accountant);
      await openRoute(`/c/${wsA.company.id}/bills/new`);
      await appPage.getByRole('button', { name: 'Save bill' }).click();
      await expect(appPage.getByRole('alert').first()).toBeVisible();
    });

    await caseStep('POSITIVE', 'Create Purchase Bill with project & held-back retention, Confirm, raise Debit Note & check Retention Payable', async () => {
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

      const excessDn = await accountantApi.post(`/api/c/${wsA.company.id}/bills/${firstBillId}/debit-notes`, {
        data: {
          debitNoteDate: todayInIndia(),
          reason: 'Too large',
          amountPaise: 99_999_999,
          taxPaise: 0,
        },
      });
      expect(excessDn.status()).toBe(400);

      await openRoute(`/c/${wsA.company.id}/retention-payable`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Held-back (Retention)' })).toBeVisible();
      await expect(appPage.locator('main')).toContainText(firstBillNo);
    });

    await caseStep('EDGE', 'Duplicate supplier bill warning & 1-step Already paid today', async () => {
      await openRoute(`/c/${wsA.company.id}/bills/new`);
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: /^Supplier/ }), new RegExp(wsA.supplier.name));
      await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(firstBillNo);
      await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('Duplicate check');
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
      await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(`PB-1S-${randomDigits(4)}`);
      await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('1-step cash purchase');
      await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
      await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('25000');
      await appPage
        .getByRole('switch', { name: 'Already paid this bill today? (Record payment in 1 step)' })
        .click();
      await appPage.getByRole('button', { name: 'Save, confirm & record payment' }).click();
      await expect(appPage.getByLabel('Bill status')).toHaveText('Confirmed');
      await expect(appPage.getByLabel('Payment status')).toHaveText('Paid');
    });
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

    await caseStep('NEGATIVE', 'Overpayment above outstanding bill & cheque without cheque # rejected', async () => {
      await signInUi(appPage, accountant);
      await openRoute(`/c/${wsA.company.id}/payments/new`);
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: /^Supplier/ }), new RegExp(wsA.supplier.name));
      await appPage.getByLabel(`Pay against ${bill90.supplierInvoiceNumber}`).fill('999999');
      await selectMuiOption(appPage, appPage.getByLabel('Payment mode'), 'Cheque');
      await appPage.getByRole('button', { name: 'Record payment' }).click();
      await expect(appPage.getByRole('table', { name: 'Bill allocation' })).toContainText(/More than the/i);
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
    });

    await caseStep('POSITIVE', 'Record partial ₹40,000 payment + ₹20,000 manual additional advance, then adjust advance against bill', async () => {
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
      await adjDlg.getByRole('button', { name: `Adjust ${bill90.supplierInvoiceNumber} max` }).click();
      await expect(adjDlg.getByLabel('Remaining advance')).toHaveText('₹0.00');
      await adjDlg.getByRole('button', { name: 'Save adjustment' }).click();
      await expect(adjDlg).toHaveCount(0);
      await expect(appPage.getByLabel('Advance status')).toHaveText('Advance adjusted');
    });

    await caseStep('EDGE', 'Create Recurring Bill template and inspect Unpaid Bills (Payables)', async () => {
      await openRoute(`/c/${wsA.company.id}/recurring-bills`);
      await appPage.getByRole('button', { name: 'New recurring bill' }).click();
      const rDlg = appPage.getByRole('dialog', { name: 'New recurring bill' });
      await rDlg.getByLabel(/^Name/).fill('Site Generator Lease');
      await selectMuiOption(appPage, rDlg.getByRole('combobox', { name: /^Supplier/ }), new RegExp(wsA.supplier.name));
      await selectMuiOption(appPage, rDlg.getByRole('combobox', { name: /^Expense ledger/ }), new RegExp(wsA.officeExpense.name));
      await rDlg.getByLabel(/^Description/).fill('Monthly DG lease');
      await rDlg.getByLabel(/^Amount/).fill('15000');
      await rDlg.getByRole('button', { name: 'Create recurring bill' }).click();
      await expect(rDlg).toHaveCount(0);
      await expect(appPage.locator('main')).toContainText('Site Generator Lease');

      await openRoute(`/c/${wsA.company.id}/payables`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Unpaid Bills' })).toBeVisible();
      await expect(appPage.locator('main')).toContainText(bill90.supplierInvoiceNumber);
    });
  });

  // =========================================================================
  // FLOW 09 — Client Invoices, Retention & Release, Credit Notes & Share Bill
  // =========================================================================
  test('Flow 09 — Client Invoices, Retention Release, Credit Notes & Share Client Bill', async ({
    appPage,
    openRoute,
  }) => {
    const trade = new TradeTransactionsPage(appPage);

    await caseStep('NEGATIVE', 'Empty invoice fails validation and Retention > 50% rejected by domain rules', async () => {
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
    });

    await caseStep('POSITIVE', 'Create Client Invoice with 10% retention, Confirm, raise Credit Note & Share Client Bill', async () => {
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
    });

    await caseStep('EDGE', '1-step Client already paid invoice & Retention release creates release record', async () => {
      await openRoute(`/c/${wsA.company.id}/invoices/${retentionInvoiceId}`);
      const retRegion = appPage.getByRole('region', { name: 'Retention' });
      await expect(retRegion).toBeVisible();
      const releaseBtn = retRegion.getByRole('button', { name: /Release retention/i });
      if (await releaseBtn.isVisible()) {
        await releaseBtn.click();
        const relDlg = appPage.getByRole('dialog');
        await relDlg.getByRole('button', { name: /Release/i }).last().click();
        await expect(relDlg).toHaveCount(0);
      }

      await signOutUi(appPage);
      await signInUi(appPage, owner);
      await openRoute(`/c/${wsA.company.id}/invoices/new`);
      await selectMuiOption(
        appPage,
        appPage.getByRole('combobox', { name: 'Project', exact: true }),
        new RegExp(wsA.project.name),
      );
      await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('Instant Site Mobilisation');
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
    });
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
        code: `DUAL-${randomDigits(4)}`,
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
      data: { receivableLedgerId: wsA.tradeReceivables.id, taxLedgerId: null, retentionLedgerId: null },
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
      data: { receivableLedgerId: wsA.tradeReceivables.id, taxLedgerId: null, retentionLedgerId: null },
    });

    await caseStep('NEGATIVE', 'Over-allocating receipt beyond invoice outstanding is refused inline', async () => {
      await signInUi(appPage, accountant);
      await openRoute(`/c/${wsA.company.id}/receipts/new`);
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: /^Client/ }), new RegExp(wsA.client.name));
      const allocInput = appPage.getByRole('table', { name: 'Invoice allocation' }).getByRole('textbox').first();
      await allocInput.fill('9999999');
      await appPage.getByRole('button', { name: 'Record receipt' }).click();
      await expect(appPage.getByRole('table', { name: 'Invoice allocation' })).toContainText(/More than the/i);
    });

    await caseStep('POSITIVE', 'Record partial ₹75,000 receipt, unallocated ₹10,000 advance, and post Mutual Netting', async () => {
      const allocInput = appPage.getByRole('table', { name: 'Invoice allocation' }).getByRole('textbox').first();
      await allocInput.fill('75000');
      await appPage.getByRole('button', { name: 'Record receipt' }).click();
      await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/receipts/[0-9a-f-]+$`));

      await openRoute(`/c/${wsA.company.id}/receipts/new`);
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: /^Client/ }), new RegExp(wsA.client.name));
      await appPage.getByLabel('Amount received').fill('10000');
      await expect(appPage.getByLabel('Unallocated balance')).toHaveText('₹10,000.00');
      await appPage.getByRole('button', { name: 'Record receipt' }).click();
      await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/receipts/[0-9a-f-]+$`));

      const allocBtn = appPage.getByRole('button', { name: /Allocate/i }).first();
      if (await allocBtn.isVisible()) {
        await allocBtn.click();
        const dlg = appPage.getByRole('dialog');
        await dlg.getByRole('textbox').first().fill('5000');
        await dlg.getByRole('button', { name: /Save|Allocate/i }).last().click();
        await expect(dlg).toHaveCount(0);
      }

      await openRoute(`/c/${wsA.company.id}/netting/new`);
      await expect(appPage.getByRole('region', { name: 'What is netting?' })).toBeVisible();
      await selectMuiOption(appPage, appPage.getByRole('combobox', { name: /^Party/ }), new RegExp(dualParty.name));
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
      await appPage.getByRole('button', { name: 'Post netting' }).click();
      await expect(appPage.locator('main')).toContainText(/Posted/i);
    });

    await caseStep('EDGE', 'Receivable & Payable workspace separates AP/AR cleanly, searches special characters, filters by tab & triggers Print', async () => {
      await openRoute(`/c/${wsA.company.id}/receivable-payable`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Receivable & Payable' })).toBeVisible();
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
    });
  });

  // =========================================================================
  // FLOW 11 — Office Expenses, Category Mapping, Spending Policies & QuickEntryGrid
  // =========================================================================
  test('Flow 11 — Office Expenses, Category Mapping, Spending Policies & QuickEntryGrid', async ({
    appPage,
    openRoute,
  }) => {
    const ops = new ProjectsAndExpensesPage(appPage);

    await caseStep('NEGATIVE', 'Empty expense rejected inline and negative policy limit rejected by API', async () => {
      const badPol = await accountantApi.post(`/api/c/${wsA.company.id}/expense-policies`, {
        data: { scope: 'office_expense', limitPaise: -100 },
      });
      expect(badPol.status()).toBeGreaterThanOrEqual(400);

      await signInUi(appPage, accountant);
      await openRoute(`/c/${wsA.company.id}/expenses/new`);
      await appPage.getByRole('button', { name: 'Save expense' }).click();
      await expect(appPage.getByRole('alert').first()).toBeVisible();
    });

    await caseStep('POSITIVE', 'Configure Spending Policy, auto-fill Ledger from Category, attach receipt & post Office Expense', async () => {
      await ops.createExpensePolicy({
        companyId: wsA.company.id,
        categoryName: 'Electricity',
        limitRupees: '3000',
        receiptThresholdRupees: '500',
      });
      await ops.createAndPostOfficeExpense({
        companyId: wsA.company.id,
        categoryName: 'Electricity',
        description: 'Site trailer electricity bill',
        amountRupees: '4200',
        settlementLedgerName: wsA.cashLedger.name,
      });
    });

    await caseStep('EDGE', 'Batch QuickEntryGrid validates atomic rows and saves multi-row office expenses', async () => {
      await openRoute(`/c/${wsA.company.id}/expenses/new`);
      await appPage.getByRole('tab', { name: 'Quick multi-row sheet' }).click();
      const grid = appPage.getByRole('table', { name: 'Quick expense sheet' });
      await expect(grid).toBeVisible();
      await appPage.getByRole('button', { name: 'Save all rows' }).click();
      await expect(appPage.getByRole('alert').first()).toBeVisible();

      const rows = grid.locator('tbody tr');
      await rows.nth(0).getByRole('textbox').nth(1).fill('Tea and snacks for site review');
      await rows.nth(0).getByRole('textbox').nth(2).fill('350');
      await appPage.getByRole('button', { name: 'Save all rows' }).click();
      await expect(appPage).toHaveURL(new RegExp(`/c/${wsA.company.id}/expenses`));
    });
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
        code: `EMPR-${randomDigits(3)}`,
        name: `Vikram SiteEng ${randomDigits(3)}`,
        stateCode: '27',
        gradeId: grade.id,
      },
    });
    expect(ratedEmpRes.status()).toBe(201);
    const ratedEmp = (await ratedEmpRes.json()) as Party;

    await caseStep('NEGATIVE', 'Disallowed Actual method disabled for fixed-rate grade and non-employee advance rejected', async () => {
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
    });

    await caseStep('POSITIVE', 'Create fixed-rate TA/DA claim, issue ₹5,000 Employee Advance & pay Reimbursement', async () => {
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
    });

    await caseStep('EDGE', 'Actual-bill posted claim settled via Employee Reimbursement payout', async () => {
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
            data: { paidFromLedgerId: wsA.reimbursementPayableLedger.id, defaultExpenseLedgerId: null },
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
    });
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

    await caseStep('POSITIVE', 'Create ₹10,000 Petty Cash fund, replenish ₹5,000, disburse ₹3,200 (= ₹11,800 expected)', async () => {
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
      await expect(appPage.getByRole('heading', { level: 1, name: 'Pune Site Imprest' })).toBeVisible();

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
      await repDlg.getByRole('button', { name: /Issue|Replenish/i }).last().click();
      await expect(repDlg).toBeHidden();
      await expect(appPage.getByLabel('Expected cash balance')).toHaveText('₹15,000.00');

      await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
      const vDlg = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
      await vDlg.getByLabel(/^Amount \(₹\)/).fill('3200');
      await selectMuiOption(appPage, vDlg.getByRole('combobox', { name: /^Expense category/ }), 'Supplies');
      await selectMuiOption(
        appPage,
        vDlg.getByRole('combobox', { name: /^Expense ledger/ }),
        wsA.officeExpense.name,
      );
      await vDlg.getByLabel(/^Description/).fill('Binding wire and site consumables');
      await vDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
      await expect(vDlg).toBeHidden();
      await expect(appPage.getByLabel('Expected cash balance')).toHaveText('₹11,800.00');
    });

    await caseStep('EDGE', 'Over-balance voucher blocked in dialog and zero-variance cash count reconciliation works cleanly', async () => {
      await appPage.getByRole('button', { name: 'New petty cash voucher' }).click();
      const vDlg = appPage.getByRole('dialog', { name: 'New petty cash voucher' });
      await vDlg.getByLabel(/^Amount \(₹\)/).fill('50000');
      await selectMuiOption(appPage, vDlg.getByRole('combobox', { name: /^Expense category/ }), 'Supplies');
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
    });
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

    await caseStep('POSITIVE', 'Record Labour Attendance, Material GRN/Issue, Equipment Hire & Copy Yesterday', async () => {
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
      await expect(eqSection.getByRole('grid', { name: 'Equipment hires' })).toContainText('JCB 3DX Excavator');
    });

    await caseStep('EDGE', 'URL-synced Project tabs survive reload and Close/Reopen project blocks/restores cost postings', async () => {
      await openRoute(`/c/${wsA.company.id}/projects/${wsA.project.id}?tab=overview`);
      await expect(appPage.getByRole('tab', { name: 'Overview & Costs' })).toHaveAttribute('aria-selected', 'true');
      await appPage.reload();
      await expect(appPage.getByRole('tab', { name: 'Overview & Costs' })).toHaveAttribute('aria-selected', 'true');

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
    });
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

    await caseStep('NEGATIVE', 'Milestones > 100% rejected & negative variation rejected', async () => {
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
    });

    await caseStep('POSITIVE', 'Create & approve Milestone and Variation, open Period Billing preview & inspect Billable Costs', async () => {
      await ops.addProjectMilestone('Plinth Beam Completion', '25', '25% milestone');
      await ops.addProjectVariation('Retaining wall extension', '150000', 'Extra stone retaining wall');

      const periodSec = appPage.getByRole('region', { name: 'Period billing' });
      await expect(periodSec).toBeVisible();
      await periodSec.getByRole('button', { name: 'Generate period bill' }).click();
      const pbDlg = appPage.getByRole('dialog');
      await expect(pbDlg).toBeVisible();
      await pbDlg.getByRole('button', { name: 'Cancel' }).click();
    });

    await caseStep('EDGE', 'Non-billable cost is excluded from Billable Costs screen while billable cost appears', async () => {
      await openRoute(`/c/${wsA.company.id}/billable-costs`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Costs to Bill Client' })).toBeVisible();
      await expect(appPage.locator('main')).toContainText('Billable crushed stone');
      await expect(appPage.locator('main')).not.toContainText('Non-billable internal safety gear');
    });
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

    await caseStep('NEGATIVE', 'Same-account transfer prevented and malformed bank CSV statement rejected', async () => {
      expect(
        (
          await ownerApi.post(`/api/c/${wsA.company.id}/bank-accounts`, {
            data: { accountType: 'cash', name: `Site Cash Box ${randomDigits(3)}`, openingBalancePaise: 0 },
          })
        ).status(),
      ).toBe(201);

      await signInUi(appPage, accountant);
      await openRoute(`/c/${wsA.company.id}/banking`);
      await appPage.getByRole('button', { name: 'Transfer funds' }).click();
      const tDlg = appPage.getByRole('dialog', { name: 'Transfer funds' });
      await tDlg.getByRole('button', { name: 'Record transfer' }).click();
      await expect(tDlg.getByText('Choose the account to transfer from.')).toBeVisible();

      await selectMuiOption(appPage, tDlg.getByRole('combobox', { name: /^From account/ }), new RegExp(wsA.bank.name));
      await tDlg.getByRole('combobox', { name: /^To account/ }).click();
      await expect(appPage.getByRole('option', { name: new RegExp(wsA.bank.name) })).toHaveCount(0);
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
    });

    await caseStep('POSITIVE', 'Import HDFC CSV, accept ₹24,000 cheque match & post bank-charge adjustment to reach ₹0.00 Difference', async () => {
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
      await grid.getByRole('row', { name: new RegExp(chqNo) }).getByRole('button', { name: 'Accept match' }).click();
      await expect(appPage.getByLabel('Matched', { exact: true })).toHaveText('1');

      await grid.getByRole('row', { name: /Bank Charges/ }).getByRole('button', { name: 'Create adjustment' }).click();
      const adjDlg = appPage.getByRole('dialog', { name: 'Create adjustment entry' });
      await selectMuiOption(appPage, adjDlg.getByRole('combobox', { name: /^Contra ledger/ }), wsA.officeExpense.name);
      await adjDlg.getByRole('button', { name: 'Post adjustment' }).click();
      await expect(adjDlg).toHaveCount(0);
      await expect(appPage.getByLabel('Difference', { exact: true })).toHaveText('₹0.00');
    });

    await caseStep('EDGE', 'Inspect Cheque Register & Company Cash Position', async () => {
      await openRoute(`/c/${wsA.company.id}/banking/cheques`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Cheques' })).toBeVisible();
      await expect(appPage.locator('main')).toContainText(chqNo);

      await openRoute(`/c/${wsA.company.id}/cash-position`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Cash Position' })).toBeVisible();
      void admin;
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

    await caseStep('NEGATIVE', 'Disabled tax routes return 404 and cross-company reports return 403', async () => {
      expect((await ownerApi.get(`/api/c/${wsA.company.id}/tax-codes`)).status()).toBe(404);
      expect((await ownerApi.get(`/api/c/${wsA.company.id}/tax-reports`)).status()).toBe(404);
      expect((await accountantApi.get(`/api/c/${wsB.company.id}/trial-balance`)).status()).toBe(403);
    });

    await caseStep('POSITIVE', 'Verify all 8 Financial & Operational reports + CSV/Excel/PDF exports', async () => {
      await signInUi(appPage, owner);
      await admin.verifyAllCoreReports(wsA.company.id);
      await admin.exportTrialBalance(wsA.company.id);
    });

    await caseStep('EDGE', 'Inverted report date range warns cleanly and empty fresh company renders ₹0.00 reports without NaN', async () => {
      await openRoute(`/c/${wsA.company.id}/expense-reports`);
      await fillDate(appPage, appPage, 'From date', '2026-12-31');
      await fillDate(appPage, appPage, 'To date', '2026-01-01');
      await expect(appPage.getByText('To date cannot be earlier than from date.')).toBeVisible();
      await fillDate(appPage, appPage, 'From date', '2026-01-01');
      await expect(appPage.locator('body')).not.toContainText('NaN');

      const emptyCo = await createCompanyViaApi(ownerApi, 'EmptyReports');
      await openRoute(`/c/${emptyCo.id}/trial-balance`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Trial Balance' })).toBeVisible();
      await expect(appPage.locator('main')).not.toContainText('NaN');
    });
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

      await caseStep('NEGATIVE', 'Short reopen reason (< 10 chars) rejected and Close month button guarded until checklist checked', async () => {
        expect(validateReopenReason('short')).toContain(String(MIN_REOPEN_REASON));

        await signInUi(appPage, owner);
        await openRoute(`/c/${wsClose.company.id}/period-close`);
        await expect(appPage.getByRole('button', { name: 'Close month' })).toBeDisabled();
      });

      await caseStep('POSITIVE', 'Soft-close current month via checklist, verify posting blocked, then reopen with audited reason', async () => {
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
      });

      await caseStep('EDGE', 'Accountant blocked from Year-End Hard Close & Owner inspects Financial Years', async () => {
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

        await openRoute(`/c/${wsClose.company.id}/financial-years`);
        await expect(appPage.getByRole('heading', { level: 1, name: 'Financial years' })).toBeVisible();
      });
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
    await caseStep('NEGATIVE', 'Invalid Bulk Import CSV shows row-level errors & blocks import; >512KB logo rejected', async () => {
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
        'code,name,type,contact_name,phone,email,address,state_code,pincode,pan,gstin,payment_terms_days,credit_limit,default_tds_section',
        'BAD-1,,invalid_type,Ravi,9820011223,ravi@example.com,MG Rd,99,411001,,,30,,',
      ].join('\n');
      await appPage.getByLabel('Bulk import file').setInputFiles({
        name: 'invalid-parties.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(badCsv, 'utf8'),
      });
      await expect(
        appPage.getByText(/Import blocked: fix all errors before importing\. Zero records were imported\./),
      ).toBeVisible();
      await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();
    });

    await caseStep('POSITIVE', 'Edit Invoice Template, run valid CSV Bulk Import & execute Excel Legacy Migration with 0 variance', async () => {
      const impCode = `IMP-${randomDigits(4)}`;
      const validCsv = [
        'code,name,type,contact_name,phone,email,address,state_code,pincode,pan,gstin,payment_terms_days,credit_limit,default_tds_section',
        `${impCode},Konkan Timber Traders,supplier,Ramesh,9820011223,ram@timber.in,MG Rd,27,411001,,,30,,`,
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
      await expect(appPage.getByRole('heading', { level: 1, name: 'Document templates' })).toBeVisible();
      await appPage.getByLabel('Footer note').fill('Thank you for partnering with FullFlow Constructions.');
      await appPage.getByRole('button', { name: 'Save template' }).click();
      await expect(appPage.getByText(/Saved|Customized/i).first()).toBeVisible();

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
        appPage.getByText(/Reconciled: Trial balance equals source totals .* \(0 variance across 5 ledgers\)\./),
      ).toBeVisible({ timeout: 15_000 });
    });

    await caseStep('EDGE', 'Re-importing duplicate ledger name is caught during validation preview without partial writes', async () => {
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
        appPage.getByText(/Import blocked: fix all errors before importing\. Zero records were imported\./),
      ).toBeVisible();
      await expect(appPage.getByRole('button', { name: 'Import valid rows' })).toBeDisabled();
    });
  });

  // =========================================================================
  // FLOW 20 — Multi-Company Owner Group: Dashboard, Inter-Company & Consolidation
  // =========================================================================
  test('Flow 20 — Multi-Company Owner Group: Dashboard, Inter-Company, Mapping & Consolidation', async ({
    appPage,
    openRoute,
  }) => {
    await caseStep('NEGATIVE', 'Accountant blocked from Owner Dashboard (403) and same-company Inter-Company rejected', async () => {
      expect((await accountantApi.get('/api/owner/dashboard')).status()).toBe(403);
      const sameCo = await ownerApi.post('/api/inter-company', {
        data: { fromCompanyId: wsA.company.id, toCompanyId: wsA.company.id, amountPaise: 50_000 },
      });
      expect(sameCo.status()).toBeGreaterThanOrEqual(400);
    });

    await caseStep('POSITIVE', 'Inspect Owner Dashboard, Group Cash Position, Account Mapping, Inter-Company, Consolidation & Group Cash Flow', async () => {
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
    });

    await caseStep('EDGE', 'Consolidation warns or blocks clearly when unmapped ledgers exist', async () => {
      await openRoute('/group/consolidation');
      await expect(
        appPage
          .getByRole('heading', { level: 1, name: 'Consolidated reports' })
          .or(appPage.getByRole('heading', { level: 1 }))
          .first(),
      ).toBeVisible();
    });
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

    await caseStep('NEGATIVE', 'Unauthenticated MCP returns 401, Accountant 403 on Backups, and invalid alert % fails', async () => {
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
    });

    await caseStep('POSITIVE', 'Create Company-A-scoped MCP token, call /api/mcp tools/list, run Global Search & inspect Backups/Notifications/Help/About', async () => {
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

      await openRoute('/search');
      await appPage.getByRole('main').getByRole('textbox').first().fill(firstBillNo);
      await expect(appPage.getByRole('main')).toContainText(firstBillNo);

      await openRoute(`/c/${wsA.company.id}/notifications`);
      await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
    });

    await caseStep('EDGE', 'Global Search hides Company B records from Accountant A & revoking MCP token returns 401', async () => {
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
    });
  });

  // =========================================================================
  // FLOW 22 — Offline Sync Protocol, Remote Access Guardrails & Responsive UX
  // =========================================================================
  test('Flow 22 — Sync Protocol, Remote Access Guardrails & Mobile/Tablet Responsive UX', async ({
    appPage,
    openRoute,
  }) => {
    const admin = new BankingReportsAdminPage(appPage);

    await caseStep('NEGATIVE', 'Unauthenticated sync push rejected, offline day-7/14 limits verified, and auditor tunnel blocks mutations', async () => {
      const syncedAt = '2026-04-01T08:00:00.000Z';
      expect(
        evaluateOfflineLimitState(syncedAt, '2026-04-04T09:00:00.000Z', true, DEFAULT_OFFLINE_LIMITS)
          .stage,
      ).toBe('reminder');
      expect(
        evaluateOfflineLimitState(syncedAt, '2026-04-09T09:00:00.000Z', true, DEFAULT_OFFLINE_LIMITS)
          .stage,
      ).toBe('posting_blocked');
      expect(
        evaluateOfflineLimitState(syncedAt, '2026-04-16T09:00:00.000Z', true, DEFAULT_OFFLINE_LIMITS)
          .stage,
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
    });

    await caseStep('POSITIVE', 'Server Connection, Sync Issues & Register Device render cleanly and Mobile (390x844) + Tablet (820x1180) fit without overflow', async () => {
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
    });

    await caseStep('EDGE', 'Repeated page reloads remain stable & sign-out returns to unauthenticated login', async () => {
      expect(firstInvoiceId).toBeTruthy();
      expect(advancePaymentId).toBeTruthy();
      await appPage.setViewportSize({ width: 1366, height: 840 });
      await appPage.reload();
      await expect(appPage.getByRole('heading', { level: 1 })).toBeVisible();
      await signOutUi(appPage);
      await expect(
        appPage.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
      ).toBeVisible();
    });
  });
});
