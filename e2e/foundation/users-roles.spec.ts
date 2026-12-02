import type { Browser, Locator, Page } from '@playwright/test';
import type { Company } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { countEmails, extractInviteLink, waitForEmail } from '../support/mail';
import { openHome, waitForSignedIn } from '../support/ui';

const INVITEE_PASSWORD = 'Invited-site-ledger-pass-42';
const INVALID_INVITATION =
  'This invitation link is invalid, has expired or has already been used. Ask your administrator to send a new one.';
const DEACTIVATED = 'This account has been deactivated. Contact your administrator.';

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function expectHome(page: Page) {
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

/** A second person on their own browser profile. */
async function otherBrowser(browser: Browser) {
  const context = await browser.newContext({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
  return context.newPage();
}

async function choose(page: Page, scope: Page | Locator, label: RegExp, option: string) {
  await scope.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

async function findUser(page: Page, email: string) {
  await page.getByLabel('Search users').fill(email);
  return page.getByRole('grid', { name: 'Users' }).getByRole('row').filter({ hasText: email });
}

async function openUsers(page: Page) {
  await page.getByRole('button', { name: 'Users', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
}

async function inviteViaUi(
  page: Page,
  input: { name: string; email: string; company: Company; role: string },
) {
  const before = await countEmails(input.email);
  await page.getByRole('button', { name: 'Invite user' }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite user' });
  await dialog.getByLabel(/^Full name/).fill(input.name);
  await dialog.getByLabel(/^Email/).fill(input.email);
  await choose(page, dialog, /^Company/, `${input.company.legalName} (${input.company.code})`);
  await choose(page, dialog, /^Role/, input.role);
  await dialog.getByRole('button', { name: 'Send invitation' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(`Invitation sent to ${input.email}.`)).toBeVisible();

  const message = await waitForEmail(input.email, before);
  expect(message.Subject).toBe('You have been invited to LedgerWorks');
  expect(message.Text).toContain(`as ${input.role} for ${input.company.legalName}`);
  return extractInviteLink(message);
}

async function acceptInvite(page: Page, link: string, password: string) {
  await page.goto(link);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Accept your invitation' }),
  ).toBeVisible();
  await page.getByLabel(/^Password/).fill(password);
  await page.getByLabel(/^Confirm password/).fill(password);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Your account is ready. Sign in with your new password.',
  );
}

const newEmail = (label: string) => `e2e-${label}-${randomDigits(8)}@ledgerworks.test`;

test.describe('F0.08 User and role management', () => {
  test.skip(({ target }) => target !== 'web', 'User management is verified in the web app.');

  let owner: TestUser;
  let company: Company;
  let otherCompany: Company;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('roles-owner', { owner: true });
    const api = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await api.post('/api/auth/login', { data: { email: owner.email, password: owner.password } });
    company = await createCompanyViaApi(api, 'roles-a');
    otherCompany = await createCompanyViaApi(api, 'roles-b');
    await api.dispose();
  });

  test('admin invites a user with a role; the user accepts and signs in', async ({ appPage }) => {
    const email = newEmail('invitee');
    await signIn(appPage, owner.email, owner.password);
    await expectHome(appPage);
    await openUsers(appPage);

    const link = await inviteViaUi(appPage, {
      name: 'Meera Accountant',
      email,
      company,
      role: 'Accountant',
    });
    await expect(await findUser(appPage, email)).toContainText(`${company.code} · Accountant`);
    await expect(await findUser(appPage, email)).toContainText('Invited');

    // Not usable before the invitation is accepted.
    const invitee = await otherBrowser(appPage.context().browser()!);
    await invitee.goto('/');
    await signIn(invitee, email, INVITEE_PASSWORD);
    await expect(invitee.getByRole('alert')).toHaveText('Incorrect email or password.');

    await acceptInvite(invitee, link, INVITEE_PASSWORD);
    await signIn(invitee, email, INVITEE_PASSWORD);
    await waitForSignedIn(invitee);
    await openHome(invitee);
    const companies = invitee.getByLabel('Your companies');
    await expect(companies.getByRole('button')).toHaveCount(1);
    await expect(companies).toContainText(company.legalName);
    await expect(companies).toContainText(`${company.code} · Accountant`);
    await expect(invitee.getByRole('button', { name: 'Users' })).toHaveCount(0);

    // The link works once.
    await invitee.goto(link);
    await expect(invitee.getByRole('alert')).toHaveText(INVALID_INVITATION);
    await expect(invitee.getByLabel(/^Password/)).toHaveCount(0);

    await appPage.reload();
    await expect(await findUser(appPage, email)).toContainText('Active');
    await invitee.context().close();
  });

  test('admin assigns and changes roles across companies', async ({ appPage }) => {
    const email = newEmail('roles');
    await signIn(appPage, owner.email, owner.password);
    await expectHome(appPage);
    await openUsers(appPage);
    const link = await inviteViaUi(appPage, {
      name: 'Ravi Site Manager',
      email,
      company,
      role: 'Read-only Auditor',
    });

    await (await findUser(appPage, email)).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Ravi Site Manager' }),
    ).toBeVisible();
    const access = appPage.getByRole('table', { name: 'Company access' });
    await expect(access).toContainText('Read-only Auditor');

    await choose(appPage, appPage, /^Company/, `${company.legalName} (${company.code})`);
    await choose(appPage, appPage, /^Role/, 'Approver');
    await appPage.getByRole('button', { name: 'Save access' }).click();
    await expect(
      appPage.getByText(`Ravi Site Manager is now Approver for ${company.legalName}.`),
    ).toBeVisible();
    await expect(access.getByRole('row').filter({ hasText: company.code })).toContainText(
      'Approver',
    );

    await choose(appPage, appPage, /^Company/, `${otherCompany.legalName} (${otherCompany.code})`);
    await choose(appPage, appPage, /^Role/, 'Project Manager');
    await appPage.getByRole('button', { name: 'Save access' }).click();
    await expect(access.getByRole('row').filter({ hasText: otherCompany.code })).toContainText(
      'Project Manager',
    );

    const invitee = await otherBrowser(appPage.context().browser()!);
    await acceptInvite(invitee, link, INVITEE_PASSWORD);
    await signIn(invitee, email, INVITEE_PASSWORD);
    await expectHome(invitee);
    const companies = invitee.getByLabel('Your companies');
    await expect(companies).toContainText(`${company.code} · Approver`);
    await expect(companies).toContainText(`${otherCompany.code} · Project Manager`);

    await appPage
      .getByRole('button', { name: `Remove access to ${otherCompany.legalName}` })
      .click();
    await expect(access).not.toContainText(otherCompany.code);
    await invitee.goto('/home');
    await openHome(invitee);
    await expect(companies.getByRole('button')).toHaveCount(1);
    await expect(companies).not.toContainText(otherCompany.legalName);
    await invitee.context().close();
  });

  test('a deactivated user is signed out and cannot sign in until reactivated', async ({
    appPage,
  }) => {
    const member = createUser('deactivate');
    grantCompany(member.email, company.code, 'cashier');

    const memberPage = await otherBrowser(appPage.context().browser()!);
    await memberPage.goto('/');
    await signIn(memberPage, member.email, member.password);
    await waitForSignedIn(memberPage);

    await signIn(appPage, owner.email, owner.password);
    await expectHome(appPage);
    await openUsers(appPage);
    await (await findUser(appPage, member.email)).click();
    await appPage.getByRole('button', { name: 'Deactivate user' }).click();
    const confirm = appPage.getByRole('dialog', { name: /^Deactivate/ });
    await confirm.getByRole('button', { name: 'Deactivate' }).click();
    await expect(appPage.getByText('User deactivated.')).toBeVisible();
    await expect(appPage.getByText('This user is deactivated and cannot sign in.')).toBeVisible();

    // The open session ends at the next request.
    await memberPage.reload();
    await expect(memberPage.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await signIn(memberPage, member.email, member.password);
    await expect(memberPage.getByRole('alert')).toHaveText(DEACTIVATED);
    await expect(memberPage.getByRole('heading', { level: 1, name: /^Welcome/ })).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Back to users' }).click();
    await expect(await findUser(appPage, member.email)).toContainText('Deactivated');
    await (await findUser(appPage, member.email)).click();
    await appPage.getByRole('button', { name: 'Reactivate user' }).click();
    await expect(appPage.getByText('User reactivated.')).toBeVisible();

    await signIn(memberPage, member.email, member.password);
    await waitForSignedIn(memberPage);
    await memberPage.context().close();
  });

  test('a company administrator manages users only for their own company', async ({
    appPage,
    openRoute,
  }) => {
    const admin = createUser('company-admin');
    grantCompany(admin.email, company.code, 'company_admin');
    const outsider = createUser('outsider');
    grantCompany(outsider.email, otherCompany.code, 'accountant');

    await signIn(appPage, admin.email, admin.password);
    await waitForSignedIn(appPage);
    await openHome(appPage);
    await expect(appPage.getByRole('button', { name: 'Companies' })).toHaveCount(0);
    await openUsers(appPage);
    await expect(await findUser(appPage, admin.email)).toContainText('Company Administrator');
    await expect(await findUser(appPage, outsider.email)).toHaveCount(0);

    await appPage.getByRole('button', { name: 'Invite user' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Invite user' });
    await dialog.getByRole('combobox', { name: /^Company/ }).click();
    await expect(appPage.getByRole('option')).toHaveCount(1);
    await expect(appPage.getByRole('option')).toHaveText(`${company.legalName} (${company.code})`);
    await appPage.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Cancel' }).click();

    // Their own row cannot be edited, and owner-only account actions are absent.
    await (await findUser(appPage, admin.email)).click();
    await expect(appPage.getByRole('button', { name: 'Save access' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Deactivate user' })).toHaveCount(0);

    const outsiderLookup = await appPage.request.get(`${DEPLOY_URL}/api/users`);
    const visible = (await outsiderLookup.json()) as { email: string }[];
    expect(visible.map((user) => user.email)).not.toContain(outsider.email);
    const crossInvite = await appPage.request.post(`${DEPLOY_URL}/api/users/invitations`, {
      data: {
        email: newEmail('cross'),
        displayName: 'Cross Company',
        companyId: otherCompany.id,
        role: 'accountant',
      },
    });
    expect(crossInvite.status()).toBe(403);

    // A member without the administrator role cannot open user management.
    await appPage.getByRole('button', { name: 'Back to users' }).click();
    await appPage.getByRole('button', { name: 'Back to home' }).click();
    await appPage.getByRole('button', { name: 'Sign out', exact: true }).click();
    await signIn(appPage, outsider.email, outsider.password);
    await waitForSignedIn(appPage);
    await expect(appPage.getByRole('button', { name: 'Users' })).toHaveCount(0);
    await openRoute('/users');
    await waitForSignedIn(appPage);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Users' })).toHaveCount(0);
    expect((await appPage.request.get(`${DEPLOY_URL}/api/users`)).status()).toBe(403);
  });
});
