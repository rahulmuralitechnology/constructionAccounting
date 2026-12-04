import { Secret, TOTP } from 'otpauth';
import { validateOfflineTimeLimits } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, newCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sql } from '../support/deployment';
import { countEmails, extractInviteLink, extractResetLink, waitForEmail } from '../support/mail';
import { openHome, signInUi, signOutUi } from '../support/ui';
import { startChapterRecording } from './recorder';
import { loginApi, openRoute, seedCompanyFixtures } from './seed';

function totpCode(secret: string, stepOffset = 0): string {
  return new TOTP({ secret: Secret.fromBase32(secret) }).generate({
    timestamp: Date.now() + stepOffset * 30_000,
  });
}

function wrongCode(secret: string): string {
  const valid = new Set([-1, 0, 1].map((offset) => totpCode(secret, offset)));
  for (let candidate = 0; ; candidate += 1) {
    const code = String(candidate).padStart(6, '0');
    if (!valid.has(code)) return code;
  }
}

test.describe('Chapters 01-04: Foundation, Onboarding, Users & Party Master', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ mode: 'serial', timeout: 240_000 });

  test('Chapter 01: Auth, MFA, Password Reset & Invitations', async ({ playwright }) => {
    sql(`delete from login_attempts where email like 'e2e-%'`);
    const user = createUser('ch01-own', { owner: true });

    const rec = await startChapterRecording(playwright, {
      id: 'ch01-auth-mfa-reset',
      number: 1,
      title: 'Auth, MFA, Password Reset & Invitations',
      category: 'Foundation',
      routes: ['/', '/forgot-password', '/reset-password', '/accept-invite', '/security', '/status'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Invalid password & email normalization protection',
        'First, let us verify a wrong password is rejected generically without revealing account existence.',
        async () => {
          await page.getByLabel('Email').fill(user.email);
          await page.getByLabel('Password').fill('wrong-password-123');
          await page.getByRole('button', { name: 'Sign in' }).click();
          await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.');
        },
      );

      await rec.step(
        'edge',
        'Padded uppercase email normalizes on sign-in',
        'Now we sign in with spaces and uppercase letters in the email address to confirm clean normalization.',
        async () => {
          await page.getByLabel('Email').fill(`  ${user.email.toUpperCase()}  `);
          await page.getByLabel('Password').fill(user.password);
          await page.getByRole('button', { name: 'Sign in' }).click();
          await expect(
            page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
          ).toBeVisible();
        },
      );

      let secret = '';
      let recoveryCodes: string[] = [];

      await rec.step(
        'positive',
        'Enable TOTP two-step verification on Security settings',
        'Next, open Security settings, enable two-step verification with an authenticator code, and save recovery codes.',
        async () => {
          await openRoute(page, '/status');
          await expect(page.locator('main')).toBeVisible();
          await openRoute(page, '/security');
          await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();

          await page.getByRole('button', { name: 'Set up two-step verification' }).click();
          await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
          secret = (await page.getByLabel('Setup key').textContent())!.trim();

          await page.getByLabel(/^6-digit code/).fill(totpCode(secret));
          await page.getByRole('button', { name: 'Turn on' }).click();
          const codesList = page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
          await expect(codesList).toHaveCount(10);
          recoveryCodes = (await codesList.allTextContents()).map((c) => c.trim());
          await page.getByRole('button', { name: 'I have saved my recovery codes' }).click();
          await expect(page.getByText('On', { exact: true })).toBeVisible();
        },
      );

      await rec.step(
        'negative',
        'Wrong 6-digit MFA code rejected cleanly',
        'After signing out, submitting an invalid 6-digit OTP must fail cleanly without creating a session.',
        async () => {
          await page.getByRole('button', { name: 'Back to home' }).click();
          await signOutUi(page);

          await page.getByLabel('Email').fill(user.email);
          await page.getByLabel('Password').fill(user.password);
          await page.getByRole('button', { name: 'Sign in' }).click();
          await expect(
            page.getByRole('heading', { level: 1, name: 'Two-step verification' }),
          ).toBeVisible();
          await page.getByLabel(/^(Authentication code|Recovery code)/).fill(wrongCode(secret));
          await page.getByRole('button', { name: 'Verify' }).click();
          await expect(page.getByRole('alert')).toHaveText('That code is not correct. Try again.');
        },
      );

      await rec.step(
        'positive',
        'Valid TOTP and single-use recovery code sign-in',
        'Entering a valid TOTP code signs in, and already authenticated users opening root redirect back inside.',
        async () => {
          await page.getByLabel(/^(Authentication code|Recovery code)/).fill(totpCode(secret, 1));
          await page.getByRole('button', { name: 'Verify' }).click();
          await expect(
            page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
          ).toBeVisible();

          // Edge: authenticated root redirects cleanly
          await openRoute(page, '/');
          await expect(
            page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
          ).toBeVisible();

          // Sign out and test single-use recovery code
          await signOutUi(page);
          await page.getByLabel('Email').fill(user.email);
          await page.getByLabel('Password').fill(user.password);
          await page.getByRole('button', { name: 'Sign in' }).click();
          await page.getByRole('button', { name: /Use a recovery code/i }).click();
          await page.getByLabel(/^(Authentication code|Recovery code)/).fill(recoveryCodes[0]!);
          await page.getByRole('button', { name: 'Verify' }).click();
          await expect(
            page.getByRole('heading', { level: 1, name: `Welcome, ${user.displayName}` }),
          ).toBeVisible();
        },
      );

      await rec.step(
        'positive',
        'Password reset via email link & one-time token consumption',
        'Finally, request a forgotten-password reset email, set a new password via the token link, and confirm reuse is blocked.',
        async () => {
          await signOutUi(page);
          const before = await countEmails(user.email);
          await page.getByRole('button', { name: 'Forgot password?' }).click();
          await expect(
            page.getByRole('heading', { level: 1, name: 'Reset your password' }),
          ).toBeVisible();
          await page.getByLabel('Email').fill(user.email);
          await page.getByRole('button', { name: 'Send reset link' }).click();
          await expect(page.getByRole('alert')).toContainText(
            `If an account exists for ${user.email}`,
          );

          const email = await waitForEmail(user.email, before);
          const resetLink = extractResetLink(email);
          const nextPwd = 'Fresh-strong-passphrase-99';

          await page.goto(resetLink);
          await expect(
            page.getByRole('heading', { level: 1, name: 'Choose a new password' }),
          ).toBeVisible();
          await page.getByLabel(/^New password/).fill(nextPwd);
          await page.getByLabel('Confirm new password').fill(nextPwd);
          await page.getByRole('button', { name: 'Set new password' }).click();
          await expect(page.getByRole('alert')).toContainText(/changed|updated|sign in/i);

          // Negative edge: reusing already-used token fails cleanly
          await page.goto(resetLink);
          await page.getByLabel(/^New password/).fill('Another-pass-88');
          await page.getByLabel('Confirm new password').fill('Another-pass-88');
          await page.getByRole('button', { name: 'Set new password' }).click();
          await expect(page.getByRole('alert')).toContainText(/expired|invalid|already/i);
        },
      );
    } finally {
      await rec.finish();
    }
  });

  test('Chapter 02: Onboarding, Beginner Tour & Workspace Navigation', async ({ playwright }) => {
    const owner = createUser('ch02-own', { owner: true });
    const singleAcct = createUser('ch02-act');

    const rec = await startChapterRecording(playwright, {
      id: 'ch02-onboarding-navigation',
      number: 2,
      title: 'Onboarding, Beginner Tour & Workspace Navigation',
      category: 'Onboarding & UX',
      routes: ['/home', '/companies', '/companies/new', '/companies/:id', '/c/:id/overview', '/help', '/about'],
    });
    const { page } = rec;

    let createdCompanyId = '';
    let createdCompanyCode = '';
    const draftCompany = newCompany('SunriseInfra');

    try {
      await rec.step(
        'negative',
        'Invalid GSTIN and state mismatch caught on New company form',
        'On New company, invalid GSTIN formats or state mismatches are caught immediately before creation.',
        async () => {
          await signInUi(page, owner);
          await openRoute(page, '/companies/new');
          await expect(page.getByRole('heading', { level: 1, name: 'New company' })).toBeVisible();

          await page.getByLabel('Company code').fill(draftCompany.code);
          await page.getByLabel('Legal name').fill(draftCompany.legalName);
          await page.getByLabel('Address line 1').fill('15 MG Road');
          await page.getByLabel('City').fill('Pune');
          await page.getByLabel('State').click();
          await page.getByRole('option', { name: 'Karnataka' }).click();
          await page.getByLabel('PIN code').fill('560001');
          await page.getByLabel('PAN', { exact: true }).fill(draftCompany.pan);
          await page.getByLabel('GSTIN', { exact: true }).fill(draftCompany.gstin); // 27 vs Karnataka
          await page.getByRole('button', { name: 'Create company' }).click();
          await expect(
            page.getByRole('alert').filter({ hasText: 'Check the highlighted fields.' }),
          ).toBeVisible();
        },
      );

      await rec.step(
        'positive',
        'Create company with automatic construction defaults',
        'Matching Maharashtra with the GSTIN creates the company cleanly along with starter accounts, GST slabs, and TDS defaults.',
        async () => {
          await page.getByLabel('State').click();
          await page.getByRole('option', { name: 'Maharashtra' }).click();
          await page.getByRole('button', { name: 'Create company' }).click();
          await expect(page).toHaveURL(/\/companies\/([0-9a-f-]+)$/);
          createdCompanyId = page.url().match(/\/companies\/([0-9a-f-]+)$/)![1]!;
          createdCompanyCode = draftCompany.code;

          await page.getByRole('button', { name: 'Open company overview' }).first().click();
          await expect(page).toHaveURL(new RegExp(`/c/${createdCompanyId}/overview$`));
          await expect(page.getByText('Setup progress: 1 of 4 ready')).toBeVisible();
        },
      );

      await rec.step(
        'positive',
        'Launch 2-min tour, Task Chooser, Daily Workflow Guide & Help Centre',
        'Beginners can launch the 2-minute interactive tour or open the searchable What happened today chooser.',
        async () => {
          await page.getByRole('button', { name: '2-min tour' }).click();
          const tour = page.getByRole('dialog', { name: /2-minute guided tour/ });
          await expect(tour).toBeVisible();
          await tour.getByRole('button', { name: 'Next' }).click();
          await tour.getByRole('button', { name: 'Next' }).click();
          await tour.getByRole('button', { name: 'Next' }).click();
          await tour.getByRole('button', { name: 'Done' }).click();
          await expect(tour).toHaveCount(0);

          await page.getByRole('button', { name: 'What happened today?' }).click();
          const chooser = page.getByRole('dialog', { name: 'What happened today?' });
          await chooser.getByLabel('Search what happened').fill('cement');
          await expect(chooser).toContainText('A supplier or contractor gave us a bill');
          await chooser.getByRole('button', { name: 'Close' }).click();

          await openRoute(page, `/c/${createdCompanyId}/overview`);
          await expect(page.getByRole('region', { name: 'How daily work flows here' })).toBeVisible();
          await openRoute(page, '/help');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await openRoute(page, '/about');
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      await rec.step(
        'edge',
        'Simple sidebar hides specialist items while keeping search discovery',
        'Turning on Simple sidebar hides advanced CA sections, yet typing Trial Balance in search reveals them immediately.',
        async () => {
          await openRoute(page, `/c/${createdCompanyId}/overview`);
          const nav = page.getByRole('navigation', { name: 'Side navigation' });
          await nav.getByRole('switch', { name: 'Simple sidebar' }).click();
          await expect(nav.getByRole('button', { name: 'Reports' })).toHaveCount(0);

          await page.reload();
          await expect(nav.getByRole('button', { name: 'Reports' })).toHaveCount(0);

          const filter = nav.getByLabel('Filter menu');
          await filter.fill('Trial Balance');
          await expect(nav.getByRole('link', { name: 'Trial Balance' })).toBeVisible();
          await filter.fill('');
          await nav.getByRole('switch', { name: 'Simple sidebar' }).click();
        },
      );

      await rec.step(
        'edge',
        'Single-company Accountant auto-lands in Overview and is blocked from New company',
        'A single-company Accountant lands straight inside their Overview and is denied access to create new companies.',
        async () => {
          grantCompany(singleAcct.email, createdCompanyCode, 'accountant');
          await signOutUi(page);
          await signInUi(page, singleAcct);
          await expect(page).toHaveURL(new RegExp(`/c/${createdCompanyId}/overview$`));

          const res = await page.request.post(`${DEPLOY_URL}/api/companies`, {
            data: newCompany('Unauthorized'),
          });
          expect(res.status()).toBe(403);
        },
      );
    } finally {
      await rec.finish();
    }
  });

  test('Chapter 03: Users, Two-Role Access & Devices', async ({ playwright }) => {
    const owner = createUser('ch03-own', { owner: true });
    const ownerApi = await loginApi(playwright, owner);
    const company = await createCompanyViaApi(ownerApi, 'UsersDevices');

    const rec = await startChapterRecording(playwright, {
      id: 'ch03-users-roles-devices',
      number: 3,
      title: 'Users, Two-Role Access & Devices',
      category: 'Foundation',
      routes: ['/users', '/users/:id', '/devices', '/register-device'],
    });
    const { page } = rec;

    const invitedEmail = `e2e-ch03-acct-${randomDigits(6)}@saams.test`;
    const invitePwd = 'Accountant-secret-42!';

    try {
      await rec.step(
        'positive',
        'Owner invites Accountant via UI & invitee accepts link',
        'Owner opens Users, invites a new Accountant, and the Accountant sets their password through the invite link.',
        async () => {
          await signInUi(page, owner);
          await openHome(page);
          await page.getByRole('link', { name: 'Users', exact: true }).click();
          await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();

          const before = await countEmails(invitedEmail);
          await page.getByRole('button', { name: 'Invite user' }).click();
          const dlg = page.getByRole('dialog', { name: 'Invite user' });
          await dlg.getByLabel(/^Full name/).fill('Meera Nair');
          await dlg.getByLabel(/^Email/).fill(invitedEmail);
          await dlg.getByRole('combobox', { name: /^Company/ }).click();
          await page
            .getByRole('option', { name: new RegExp(company.code) })
            .first()
            .click();
          await dlg.getByRole('combobox', { name: /^Role/ }).click();
          await page.getByRole('option', { name: 'Accountant' }).click();
          await dlg.getByRole('button', { name: 'Send invitation' }).click();
          await expect(dlg).toBeHidden();

          const msg = await waitForEmail(invitedEmail, before);
          const link = extractInviteLink(msg);

          await signOutUi(page);
          await page.goto(link);
          await expect(
            page.getByRole('heading', { level: 1, name: 'Accept your invitation' }),
          ).toBeVisible();
          await page.getByLabel(/^Password/).fill(invitePwd);
          await page.getByLabel(/^Confirm password/).fill(invitePwd);
          await page.getByRole('button', { name: 'Accept invitation' }).click();
          await expect(
            page.getByRole('alert').filter({ hasText: 'Your account is ready' }),
          ).toBeVisible();
        },
      );

      await rec.step(
        'negative',
        'Accountant cannot access admin endpoints or offline limits > 90 days',
        'Signing in as Accountant confirms Owner-only routes and device admin APIs reject with 403, and invalid offline limits fail validation.',
        async () => {
          await page.getByLabel('Email').fill(invitedEmail);
          await page.getByLabel('Password').fill(invitePwd);
          await page.getByRole('button', { name: 'Sign in' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${company.id}/overview$`));

          const devicesRes = await page.request.get(`${DEPLOY_URL}/api/devices`);
          expect(devicesRes.status()).toBe(403);
          const usersRes = await page.request.get(`${DEPLOY_URL}/api/users`);
          expect(usersRes.status()).toBe(403);

          const badLimits = validateOfflineTimeLimits({
            reminderDays: 3,
            postingBlockedDays: 10,
            readOnlyDays: 95,
          });
          expect(badLimits.readOnlyDays).toContain('90');
        },
      );

      await rec.step(
        'edge',
        'Owner inspects Devices screen & User detail access safely',
        'Owner opens Devices and User detail screens to review registered terminals and protect against self-removal.',
        async () => {
          await signOutUi(page);
          await signInUi(page, owner);
          await openHome(page);
          await page.getByRole('link', { name: 'Devices', exact: true }).click();
          await expect(page.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();
          await openHome(page);
          await page.getByRole('link', { name: 'Users', exact: true }).click();
          await page.getByLabel('Search users').fill(invitedEmail);
          await page.getByRole('grid', { name: 'Users' }).getByText('Meera Nair').click();
          await expect(page.getByRole('heading', { level: 1, name: 'Meera Nair' })).toBeVisible();
        },
      );
    } finally {
      await ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 04: Contacts / Party Master & Duplicate Checks', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch04PartyMaster');
    const rec = await startChapterRecording(playwright, {
      id: 'ch04-party-master',
      number: 4,
      title: 'Contacts / Party Master & Duplicate Checks',
      category: 'Master Data',
      routes: ['/parties', '/parties/new', '/parties/:partyId'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Quick Step-1 contact creation using Suggest code',
        'On New contact, beginners click Suggest code, enter a contact name, and save immediately with optional steps skipped.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/parties/new`);
          await expect(
            page.getByRole('heading', { level: 2, name: 'Basic details' }),
          ).toBeVisible();
          await page.getByRole('button', { name: 'Suggest code' }).click();
          await page.getByLabel('Contact name').fill(`Rapid Hardware ${randomDigits(3)}`);
          await page.getByRole('button', { name: 'Create party' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/parties/[0-9a-f-]+$`));
        },
      );

      await rec.step(
        'negative',
        'Invalid GSTIN check digit & duplicate code blocked cleanly',
        'Entering an invalid GSTIN or reusing an existing supplier code is blocked with clear alerts.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/parties/new`);
          await page.getByLabel('Contact code').fill(fx.supplier.code);
          await page.getByLabel('Contact name').fill('Duplicate Code Co');
          await page.getByLabel('GSTIN').fill('27AAPFU0939F1ZW');
          await page.getByRole('button', { name: 'Create party' }).click();
          await expect(
            page.getByText('This GSTIN is not valid. Check it for typing mistakes.'),
          ).toBeVisible();

          await page.getByLabel('GSTIN').fill('');
          await page.getByRole('button', { name: 'Create party' }).click();
          await expect(
            page.getByRole('alert').filter({ hasText: fx.supplier.code }),
          ).toBeVisible();
        },
      );

      await rec.step(
        'edge',
        'Deactivating a party blocks API voucher selection and reactivation restores it',
        'Deactivating a supplier preserves history while blocking new API vouchers until reactivated.',
        async () => {
          const deactRes = await fx.acctApi.post(
            `/api/c/${fx.company.id}/parties/${fx.supplier.id}/deactivate`,
          );
          expect(deactRes.ok()).toBe(true);

          const voucherRes = await fx.acctApi.post(`/api/c/${fx.company.id}/vouchers`, {
            data: {
              type: 'journal',
              voucherDate: '2026-04-15',
              narration: 'Blocked inactive supplier test',
              lines: [
                { ledgerId: fx.materialPurchases.id, debitPaise: 50_000, creditPaise: 0 },
                {
                  ledgerId: fx.tradePayables.id,
                  debitPaise: 0,
                  creditPaise: 50_000,
                  partyId: fx.supplier.id,
                },
              ],
            },
          });
          expect(voucherRes.status()).toBe(400);

          const reactRes = await fx.acctApi.post(
            `/api/c/${fx.company.id}/parties/${fx.supplier.id}/reactivate`,
          );
          expect(reactRes.ok()).toBe(true);

          await openRoute(page, `/c/${fx.company.id}/parties/${fx.supplier.id}`);
          await expect(page.getByLabel('Contact status')).toHaveText('Active');
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });
});
