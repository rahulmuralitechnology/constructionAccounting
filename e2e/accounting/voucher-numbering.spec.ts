import type { APIRequestContext, Page } from '@playwright/test';
import {
  defaultVoucherPrefix,
  financialYearDates,
  financialYearStartFor,
  todayInIndia,
  type Company,
  type FinancialYear,
  type Ledger,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, sql, type TestUser } from '../support/deployment';

interface PostedVoucher {
  id: string;
  status: 'draft' | 'posted';
  number: string | null;
}

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function openNumbering(page: Page, company: Company) {
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Voucher numbering' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Voucher numbering' })).toBeVisible();
}

const ruleRow = (page: Page, type: string) =>
  page
    .getByRole('table', { name: 'Numbering rules' })
    .getByRole('row', { name: new RegExp(`^${type}`) });

async function apiAs(
  playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } },
  user: TestUser,
) {
  const api = await playwright.request.newContext({ baseURL: DEPLOY_URL, ignoreHTTPSErrors: true });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok()).toBe(true);
  return api;
}

const today = todayInIndia();
const start = financialYearStartFor(today, 4);
const thisYear = financialYearDates(start, 4);
const nextYear = financialYearDates(start + 1, 4);
const jv = defaultVoucherPrefix('journal', thisYear.startDate, thisYear.endDate);
const rv = defaultVoucherPrefix('receipt', thisYear.startDate, thisYear.endDate);
const nextJv = defaultVoucherPrefix('journal', nextYear.startDate, nextYear.endDate);

test.describe('F1.03 Voucher numbering', () => {
  test.skip(({ target }) => target !== 'web', 'Voucher numbering is verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let admin: TestUser;
  let cash: Ledger;
  let revenue: Ledger;

  test.beforeAll(async ({ playwright }) => {
    const owner = createUser('num-owner', { owner: true });
    ownerApi = await apiAs(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'Numbering');
    admin = createUser('num-admin');
    grantCompany(admin.email, company.code, 'company_admin');
    const accountant = createUser('num-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await apiAs(playwright, accountant);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    cash = await ledger('Site cash', 'asset');
    revenue = await ledger('Contract revenue', 'income');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  /** A balanced draft voucher; voucher entry screens arrive with F1.04. */
  function draft(type: 'journal' | 'receipt', date: string, amountPaise = 1_000_000): string {
    return sql(`with v as (
        insert into vouchers (id, company_id, type, status, voucher_date)
        values (gen_random_uuid(), '${company.id}', '${type}', 'draft', '${date}')
        returning id
      ), l as (
        insert into voucher_lines (id, company_id, voucher_id, ledger_id, line_no, debit_paise, credit_paise)
        select gen_random_uuid(), '${company.id}', v.id, x.ledger_id, x.line_no, x.debit, x.credit
        from v cross join (values ('${cash.id}'::uuid, 1, ${amountPaise}, 0),
                                  ('${revenue.id}'::uuid, 2, 0, ${amountPaise})) as x(ledger_id, line_no, debit, credit)
      )
      select id from v`);
  }

  async function post(voucherId: string) {
    return accountantApi.post(`/api/c/${company.id}/vouchers/${voucherId}/post`);
  }

  async function postOk(voucherId: string) {
    const response = await post(voucherId);
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as PostedVoucher;
  }

  test('posted vouchers get consecutive numbers, given only at posting', async ({ appPage }) => {
    await signIn(appPage, admin);
    await openNumbering(appPage, company);
    await expect(appPage.getByRole('combobox', { name: 'Financial year' })).toHaveText(
      thisYear.label,
    );
    await expect(ruleRow(appPage, 'Journal')).toContainText(jv);
    await expect(ruleRow(appPage, 'Journal')).toContainText(`${jv}0001`);

    const first = draft('journal', today);
    const second = draft('journal', today);
    const before = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${first}`)
    ).json()) as PostedVoucher;
    expect(before).toMatchObject({ status: 'draft', number: null });

    expect(await postOk(first)).toMatchObject({ status: 'posted', number: `${jv}0001` });
    expect(await postOk(second)).toMatchObject({ status: 'posted', number: `${jv}0002` });
    expect((await post(second)).status()).toBe(409);

    // An unbalanced voucher is not posted and does not use up a number.
    const unbalanced = draft('journal', today);
    sql(
      `update voucher_lines set credit_paise = 1 where voucher_id = '${unbalanced}' and line_no = 2`,
    );
    const rejected = await post(unbalanced);
    expect(rejected.status()).toBe(422);
    expect((await rejected.json()).message).toBe(
      'Total debits must equal total credits before the voucher can be posted.',
    );

    await appPage.reload();
    await expect(ruleRow(appPage, 'Journal')).toContainText(`${jv}0003`);
  });

  test('a new financial year restarts the sequence', async ({ appPage }) => {
    const created = await ownerApi.post(`/api/c/${company.id}/financial-years`, {
      data: { startYear: start + 1 },
    });
    expect(created.status()).toBe(201);
    const year = (await created.json()) as FinancialYear;

    const voucher = draft('journal', year.startDate);
    expect(await postOk(voucher)).toMatchObject({ number: `${nextJv}0001` });

    await signIn(appPage, admin);
    await openNumbering(appPage, company);
    await appPage.getByRole('combobox', { name: 'Financial year' }).click();
    await appPage.getByRole('option', { name: nextYear.label }).click();
    await expect(ruleRow(appPage, 'Journal')).toContainText(`${nextJv}0002`);
    await appPage.getByRole('combobox', { name: 'Financial year' }).click();
    await appPage.getByRole('option', { name: thisYear.label }).click();
    await expect(ruleRow(appPage, 'Journal')).toContainText(`${jv}0003`);
  });

  test('a duplicate voucher number cannot be posted', async ({ appPage }) => {
    expect(await postOk(draft('receipt', today))).toMatchObject({ number: `${rv}0001` });

    // An administrator winds the counter back, which would reuse a number.
    await signIn(appPage, admin);
    await openNumbering(appPage, company);
    await expect(ruleRow(appPage, 'Receipt')).toContainText(`${rv}0002`);
    await appPage.getByRole('button', { name: 'Edit Receipt numbering' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Edit Receipt numbering' });
    await dialog.getByLabel('Next number').fill('1');
    await expect(dialog.getByLabel('Next voucher preview')).toHaveText(`Next voucher: ${rv}0001`);
    await dialog.getByRole('button', { name: 'Save numbering' }).click();
    await expect(dialog).toBeHidden();
    await expect(appPage.getByText('Receipt numbering saved.')).toBeVisible();
    await expect(ruleRow(appPage, 'Receipt')).toContainText(`${rv}0001`);

    const blocked = draft('receipt', today);
    const response = await post(blocked);
    expect(response.status()).toBe(409);
    expect((await response.json()).message).toBe(
      `Voucher number ${rv}0001 is already used. Change the next number in Voucher numbering, then post again.`,
    );
    const still = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${blocked}`)
    ).json()) as PostedVoucher;
    expect(still).toMatchObject({ status: 'draft', number: null });
    expect(() => sql(`update vouchers set number = '${rv}0001' where id = '${blocked}'`)).toThrow(
      /duplicate key value violates unique constraint "vouchers_company_number_key"/,
    );

    // Once the counter is past the used numbers, posting works again.
    await appPage.getByRole('button', { name: 'Edit Receipt numbering' }).click();
    await dialog.getByLabel('Next number').fill('2');
    await dialog.getByRole('button', { name: 'Save numbering' }).click();
    await expect(dialog).toBeHidden();
    expect(await postOk(blocked)).toMatchObject({ number: `${rv}0002` });
  });
});
