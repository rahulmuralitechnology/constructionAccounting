import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  formatIsoDate,
  type AuditEntry,
  type Company,
  type TaxCode,
  type TaxSignoffState,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sqlAsApp, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const pageOf = (scope: Page | Locator): Page => ('page' in scope ? scope.page() : scope);

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openCompany(page: Page, company: Company) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ledgers' })).toBeVisible();
}

async function fillDate(scope: Page | Locator, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await pageOf(scope).keyboard.type(`${day}${month}${year}`);
}

const signoffWarning = (page: Page) =>
  page.getByRole('alert', { name: 'Tax configuration sign-off warning' });

const signoffSection = (page: Page) =>
  page.getByRole('region', { name: 'Tax configuration sign-off' });

test.describe('F6.10 Tax configuration sign-off', () => {
  test.skip(({ target }) => target !== 'web', 'Tax configuration sign-off is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let adminApi: APIRequestContext;
  let accountantApi: APIRequestContext;

  let company: Company;
  let admin: TestUser;
  let accountant: TestUser;
  let gstTestCode: TaxCode;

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

    const owner = createUser('signoff-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Tax Signoff');

    admin = createUser('signoff-admin');
    grantCompany(admin.email, company.code, 'company_admin');
    adminApi = await login(admin);

    accountant = createUser('signoff-acct');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    // Seed initial tax configuration (one GST tax code + statutory TDS sections) for CA review.
    const taxCodeRes = await adminApi.post(`/api/c/${company.id}/tax-codes`, {
      data: {
        code: 'GST-TEST',
        name: `Standard GST 18% ${randomDigits(3)}`,
        taxType: 'gst',
        description: 'Standard construction GST slab',
        effectiveFrom: '2026-04-01',
        rateBp: 1800,
      },
    });
    expect(taxCodeRes.status(), await taxCodeRes.text()).toBe(201);
    gstTestCode = (await taxCodeRes.json()) as TaxCode;

    const tdsSeedRes = await adminApi.post(`/api/c/${company.id}/tds-sections/seed-defaults`);
    expect(tdsSeedRes.ok(), await tdsSeedRes.text()).toBe(true);

    const initialSignoffRes = await adminApi.get(`/api/c/${company.id}/tax-signoff`);
    expect(initialSignoffRes.ok()).toBe(true);
    const initialSignoff = (await initialSignoffRes.json()) as TaxSignoffState;
    expect(initialSignoff.status).toBe('pending');
    expect(initialSignoff.warningRequired).toBe(true);
    expect(initialSignoff.latestSignoff).toBeNull();
    expect(initialSignoff.history).toEqual([]);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await adminApi.dispose();
    await accountantApi.dispose();
  });

  test('shows non-blocking warning to Accountant across all tax screens and blocks non-admin sign-off', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openCompany(appPage, company);

    // 1. Tax codes
    await sideNav(appPage).getByRole('link', { name: 'Tax codes', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax codes' })).toBeVisible();
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(signoffWarning(appPage)).toContainText(
      'Chartered accountant tax configuration sign-off is pending',
    );
    await expect(appPage.getByRole('button', { name: 'Record CA sign-off' })).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Pending CA sign-off');

    // 2. TDS & summaries
    await sideNav(appPage).getByRole('link', { name: 'TDS & summaries', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TDS configuration and summary' }),
    ).toBeVisible();
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Record CA sign-off' })).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Pending CA sign-off');

    // 3. Tax reports
    await sideNav(appPage).getByRole('link', { name: 'Tax reports', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax reports' })).toBeVisible();
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Record CA sign-off' })).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Pending CA sign-off');

    // 4. New supplier bill (non-blocking: Save bill remains enabled)
    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Record CA sign-off' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Save bill' })).toBeEnabled();

    // 5. New client invoice (non-blocking: Save invoice remains enabled)
    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New client invoice' }),
    ).toBeVisible();
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Record CA sign-off' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Save invoice' })).toBeEnabled();

    // Backend enforces accounting:admin permission (403 for Accountant).
    const forbiddenRes = await accountantApi.post(`/api/c/${company.id}/tax-signoff`, {
      data: {
        caName: 'CA Unauthorized',
        reviewDate: '2026-10-20',
      },
    });
    expect(forbiddenRes.status()).toBe(403);
  });

  test('Company Admin records CA sign-off, warning disappears everywhere, and sign-off is audited', async ({
    appPage,
  }) => {
    const firstCaName = 'CA Meera Deshmukh';
    const firstMembership = '142857';
    const firstReviewDate = '2026-10-20';
    const firstNotes = 'Verified GST slabs and 194C/194J TDS thresholds for FY 2026-27';

    await signIn(appPage, admin);
    await openCompany(appPage, company);

    await sideNav(appPage).getByRole('link', { name: 'Tax reports', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax reports' })).toBeVisible();
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(signoffSection(appPage)).toContainText('Pending CA sign-off');

    await signoffWarning(appPage).getByRole('button', { name: 'Record CA sign-off' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Record CA tax configuration sign-off' });
    await expect(dialog).toBeVisible();

    // Validate missing CA name is refused before submission.
    await dialog.getByRole('button', { name: 'Record sign-off' }).click();
    await expect(dialog.getByText('Enter the chartered accountant name.')).toBeVisible();
    await expect(dialog).toBeVisible();

    // Fill CA review details and submit.
    await dialog.getByLabel(/^Chartered accountant name/).fill(firstCaName);
    await dialog.getByLabel(/^ICAI membership number/).fill(firstMembership);
    await fillDate(dialog, /^Review date/, firstReviewDate);
    await dialog.getByLabel(/^Review notes/).fill(firstNotes);
    await dialog.getByRole('button', { name: 'Record sign-off' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByText('CA tax configuration sign-off recorded.')).toBeVisible();

    // Warning disappears immediately on Tax reports, and section + audit history show the sign-off.
    await expect(signoffWarning(appPage)).toHaveCount(0);
    const section = signoffSection(appPage);
    await expect(section).toContainText('Signed off');
    await expect(section).toContainText(firstCaName);
    await expect(section).toContainText(firstMembership);
    await expect(section).toContainText(formatIsoDate(firstReviewDate));
    await expect(section).toContainText(firstNotes);

    const historyList = section.getByRole('list', { name: 'History' });
    await expect(historyList).toContainText(`Approved by ${admin.displayName}`);
    await expect(historyList).toContainText(firstCaName);
    await expect(historyList).toContainText(firstMembership);
    await expect(historyList).toContainText(firstReviewDate);
    await expect(historyList).toContainText(firstNotes);
    await expect(historyList).toContainText('Signed off');

    // Persists across full browser reload.
    await appPage.reload();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax reports' })).toBeVisible();
    await expect(signoffWarning(appPage)).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Signed off');
    await expect(signoffSection(appPage)).toContainText(firstCaName);

    // Warning also stays gone across Tax codes, TDS & summaries, New supplier bill, and New client invoice.
    await sideNav(appPage).getByRole('link', { name: 'Tax codes', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax codes' })).toBeVisible();
    await expect(signoffWarning(appPage)).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Signed off');

    await sideNav(appPage).getByRole('link', { name: 'TDS & summaries', exact: true }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'TDS configuration and summary' }),
    ).toBeVisible();
    await expect(signoffWarning(appPage)).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Signed off');

    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();
    await expect(signoffWarning(appPage)).toHaveCount(0);

    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New client invoice' }),
    ).toBeVisible();
    await expect(signoffWarning(appPage)).toHaveCount(0);

    // Verify API & audit_log persistence.
    const stateRes = await adminApi.get(`/api/c/${company.id}/tax-signoff`);
    expect(stateRes.ok()).toBe(true);
    const state = (await stateRes.json()) as TaxSignoffState;
    expect(state.status).toBe('signed_off');
    expect(state.warningRequired).toBe(false);
    expect(state.latestSignoff?.caName).toBe(firstCaName);
    expect(state.latestSignoff?.caMembershipNumber).toBe(firstMembership);
    expect(state.latestSignoff?.reviewDate).toBe(firstReviewDate);
    expect(state.latestSignoff?.notes).toBe(firstNotes);

    const historyRes = await adminApi.get(`/api/c/${company.id}/tax-signoff/history`);
    expect(historyRes.ok()).toBe(true);
    const historyEntries = (await historyRes.json()) as AuditEntry[];
    expect(historyEntries).toHaveLength(1);
    expect(historyEntries[0]?.action).toBe('approve');
    expect(historyEntries[0]?.changes.map((c) => c.label)).toEqual([
      'CA name',
      'Membership #',
      'Review date',
      'Notes',
      'Status',
    ]);

    const auditCount = sqlAsApp(
      company.id,
      `select count(*) from audit_log where entity_type = 'tax_signoff' and action = 'approve'`,
    );
    expect(auditCount).toBe('1');
  });

  test('modifying tax configuration transitions sign-off to stale until re-signed', async ({
    appPage,
  }) => {
    await signIn(appPage, admin);
    await openCompany(appPage, company);

    await sideNav(appPage).getByRole('link', { name: 'Tax codes', exact: true }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Tax codes' })).toBeVisible();
    await expect(signoffWarning(appPage)).toHaveCount(0);
    await expect(signoffSection(appPage)).toContainText('Signed off');

    // Select GST-TEST and add a new effective-dated rate, changing tax configuration.
    await appPage
      .getByRole('grid', { name: 'Tax codes' })
      .getByRole('row', { name: new RegExp(gstTestCode.code) })
      .click();
    await appPage.getByRole('button', { name: 'Add effective rate' }).click();

    const rateDialog = appPage.getByRole('dialog', {
      name: `Add effective rate · ${gstTestCode.code}`,
    });
    await expect(rateDialog).toBeVisible();
    await fillDate(rateDialog, /^Effective from/, '2026-11-01');
    await rateDialog.getByLabel(/^New rate/).fill('12');
    await rateDialog.getByRole('button', { name: 'Save rate' }).click();

    await expect(rateDialog).toHaveCount(0);
    await expect(appPage.getByText(`New rate added for ${gstTestCode.code}.`)).toBeVisible();

    // Sign-off status transitions to stale and warning banner re-surfaces.
    await expect(signoffWarning(appPage)).toBeVisible();
    await expect(signoffWarning(appPage)).toContainText(
      'Tax configuration changed after the last CA sign-off',
    );
    await expect(signoffWarning(appPage)).toContainText('CA Meera Deshmukh');
    await expect(signoffSection(appPage)).toContainText('Needs re-review');

    // Warning also re-surfaces on production screens like New client invoice.
    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(signoffWarning(appPage)).toBeVisible();

    // Re-record CA sign-off directly from the warning banner.
    const secondCaName = 'CA Vikram Kulkarni';
    const secondMembership = '198432';
    const secondReviewDate = '2026-11-02';
    const secondNotes = 'Reviewed updated 12% GST slab on GST-TEST effective 01 Nov 2026';

    await signoffWarning(appPage).getByRole('button', { name: 'Record CA sign-off' }).click();
    const signoffDialog = appPage.getByRole('dialog', {
      name: 'Record CA tax configuration sign-off',
    });
    await signoffDialog.getByLabel(/^Chartered accountant name/).fill(secondCaName);
    await signoffDialog.getByLabel(/^ICAI membership number/).fill(secondMembership);
    await fillDate(signoffDialog, /^Review date/, secondReviewDate);
    await signoffDialog.getByLabel(/^Review notes/).fill(secondNotes);
    await signoffDialog.getByRole('button', { name: 'Record sign-off' }).click();

    await expect(signoffDialog).toHaveCount(0);
    await expect(signoffWarning(appPage)).toHaveCount(0);

    // Navigate back to Tax reports and verify latest sign-off + both audited entries.
    await sideNav(appPage).getByRole('link', { name: 'Tax reports', exact: true }).click();
    await expect(signoffWarning(appPage)).toHaveCount(0);

    const section = signoffSection(appPage);
    await expect(section).toContainText('Signed off');
    await expect(section).toContainText(secondCaName);
    await expect(section).toContainText(secondNotes);

    const logTable = section.getByRole('table', { name: 'CA sign-off log' });
    await expect(logTable.getByRole('row')).toHaveCount(3); // header + 2 sign-offs
    await expect(logTable).toContainText('CA Meera Deshmukh');
    await expect(logTable).toContainText(secondCaName);

    const historyItems = section.getByRole('list', { name: 'History' }).getByRole('listitem');
    await expect(historyItems).toHaveCount(2);
    await expect(historyItems.nth(0)).toContainText(secondCaName);
    await expect(historyItems.nth(1)).toContainText('CA Meera Deshmukh');

    const auditCount = sqlAsApp(
      company.id,
      `select count(*) from audit_log where entity_type = 'tax_signoff' and action = 'approve'`,
    );
    expect(auditCount).toBe('2');
  });
});
