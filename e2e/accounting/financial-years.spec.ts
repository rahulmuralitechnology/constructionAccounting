import type { APIRequestContext, Page } from '@playwright/test';
import {
  financialYearDates,
  financialYearStartFor,
  monthlyPeriods,
  todayInIndia,
  type Company,
  type Ledger,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sql, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openFinancialYears(page: Page, company: Company) {
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Financial years' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Financial years' })).toBeVisible();
}

const periodRows = (page: Page, label: string) =>
  page.getByRole('table', { name: `Periods of ${label}` }).getByRole('row');

const today = todayInIndia();
const currentStart = financialYearStartFor(today, 4);
const currentYear = financialYearDates(currentStart, 4);
const nextYear = financialYearDates(currentStart + 1, 4);
const currentMonth = monthlyPeriods(currentStart, 4).find(
  (period) => period.startDate <= today && today <= period.endDate,
)!;

test.describe('F1.02 Financial years and periods', () => {
  test.skip(({ target }) => target !== 'web', 'Financial years are verified in the web app.');

  let ownerApi: APIRequestContext;
  let company: Company;
  let admin: TestUser;

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('fy-owner', { owner: true });
    ownerApi = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await ownerApi.post('/api/auth/login', {
      data: { email: owner.email, password: owner.password },
    });
    company = await createCompanyViaApi(ownerApi, 'Years');
    admin = createUser('fy-admin');
    grantCompany(admin.email, company.code, 'company_admin');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
  });

  test('a new company has the current year, with the current period marked', async ({
    appPage,
  }) => {
    await signIn(appPage, admin);
    await openFinancialYears(appPage, company);

    await expect(appPage.getByRole('status', { name: 'Current period' })).toHaveText(
      `Current period: ${currentMonth.label} in ${currentYear.label}`,
    );
    const section = appPage.getByRole('region', { name: currentYear.label });
    await expect(section).toContainText('Current year');
    await expect(periodRows(appPage, currentYear.label)).toHaveCount(13);
    await expect(
      periodRows(appPage, currentYear.label).filter({ hasText: 'Current' }),
    ).toContainText(currentMonth.label);
  });

  test('creating a financial year generates its twelve monthly periods', async ({ appPage }) => {
    await signIn(appPage, admin);
    await openFinancialYears(appPage, company);

    await appPage.getByRole('button', { name: 'New financial year' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New financial year' });
    await dialog.getByRole('combobox', { name: 'Financial year' }).click();
    await appPage.getByRole('option', { name: nextYear.label }).click();
    await dialog.getByRole('button', { name: 'Create financial year' }).click();
    await expect(dialog).toBeHidden();
    await expect(
      appPage.getByText(`${nextYear.label} created with 12 monthly periods.`),
    ).toBeVisible();

    const rows = periodRows(appPage, nextYear.label);
    await expect(rows).toHaveCount(13);
    const months = monthlyPeriods(currentStart + 1, 4);
    await expect(rows.nth(1)).toHaveText(
      new RegExp(
        `${months[0]!.label}\\s*01 Apr ${currentStart + 1}\\s*30 Apr ${currentStart + 1}\\s*Open`,
      ),
    );
    await expect(rows.nth(12)).toHaveText(
      new RegExp(
        `${months[11]!.label}\\s*01 Mar ${currentStart + 2}\\s*31 Mar ${currentStart + 2}\\s*Open`,
      ),
    );
    await expect(appPage.getByRole('region', { name: nextYear.label })).toContainText(
      `01 Apr ${currentStart + 1} to 31 Mar ${currentStart + 2}`,
    );

    // The same year cannot be created twice.
    await appPage.getByRole('button', { name: 'New financial year' }).click();
    await dialog.getByRole('combobox', { name: 'Financial year' }).click();
    await expect(appPage.getByRole('option', { name: nextYear.label })).toHaveCount(0);
    await appPage.keyboard.press('Escape');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    const duplicate = await ownerApi.post(`/api/c/${company.id}/financial-years`, {
      data: { startYear: currentStart + 1 },
    });
    expect(duplicate.status()).toBe(409);
  });

  test('accountants see the years but cannot create them', async ({ appPage, playwright }) => {
    const accountant = createUser('fy-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    await signIn(appPage, accountant);
    await openFinancialYears(appPage, company);
    await expect(appPage.getByRole('region', { name: currentYear.label })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'New financial year' })).toHaveCount(0);

    const api = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await api.post('/api/auth/login', {
      data: { email: accountant.email, password: accountant.password },
    });
    const response = await api.post(`/api/c/${company.id}/financial-years`, {
      data: { startYear: currentStart - 1 },
    });
    expect(response.status()).toBe(403);
    await api.dispose();
  });

  test('a voucher dated outside every financial year cannot be posted', async () => {
    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    const cash = await ledger('Site cash', 'asset');
    const revenue = await ledger('Running bill revenue', 'income');

    // Lines go on a draft; posted vouchers' lines are read-only.
    const insertDraft = (date: string) =>
      sql(`with v as (
             insert into vouchers (id, company_id, type, status, voucher_date)
             values (gen_random_uuid(), '${company.id}', 'receipt', 'draft', '${date}')
             returning id
           ), l as (
             insert into voucher_lines (id, company_id, voucher_id, ledger_id, line_no, debit_paise, credit_paise)
             select gen_random_uuid(), '${company.id}', v.id, x.ledger_id, x.line_no, x.debit, x.credit
             from v cross join (values ('${cash.id}'::uuid, 1, 150000, 0),
                                       ('${revenue.id}'::uuid, 2, 0, 150000)) as x(ledger_id, line_no, debit, credit)
           )
           select id from v`);

    const post = (id: string) =>
      sql(`update vouchers set status = 'posted' where id = '${id}' returning status`).split(
        '\n',
      )[0];

    // A draft may carry any date, but cannot be posted until a year covers it.
    const outside = insertDraft('2015-06-15');
    expect(outside).toMatch(/^[0-9a-f-]{36}$/);
    expect(() => post(outside)).toThrow(
      /The posting date 2015-06-15 is not in any financial year of this company/,
    );
    expect(post(insertDraft(today))).toBe('posted');
  });
});
