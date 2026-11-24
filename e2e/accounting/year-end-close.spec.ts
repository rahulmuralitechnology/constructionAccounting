import type { APIRequestContext, Page } from '@playwright/test';
import {
  currentPeriod,
  defaultVoucherPrefix,
  formatBalance,
  formatIsoDate,
  formatPaise,
  lockedPeriodMessage,
  todayInIndia,
  type Company,
  type FinancialYear,
  type Ledger,
  type TrialBalance,
  type Voucher,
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

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

async function openSection(page: Page, company: Company, section: string) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

const historyEntry = (scope: ReturnType<Page['getByRole']>, text: RegExp) =>
  scope.getByRole('list', { name: 'History' }).getByRole('listitem').filter({ hasText: text });

const rupees = (amount: number) => amount * 100;
const balance = (amount: number) => formatBalance(rupees(amount), formatPaise);

test.describe('F1.13 Year-end hard close', () => {
  test.skip(({ target }) => target !== 'web', 'The year-end close is verified in the web app.');

  let ownerApi: APIRequestContext;
  let adminApi: APIRequestContext;
  let owner: TestUser;
  let admin: TestUser;
  let company: Company;
  let year: FinancialYear;
  let previous: FinancialYear;
  let bank: Ledger;
  let capital: Ledger;
  let revenue: Ledger;
  let wages: Ledger;
  let materials: Ledger;
  let draft: Voucher;
  let jv: string;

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
    owner = createUser('ye-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Year End');
    admin = createUser('ye-admin');
    grantCompany(admin.email, company.code, 'company_admin');
    adminApi = await login(admin);

    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    year = currentPeriod(years, todayInIndia())!.year;
    const created = await ownerApi.post(`/api/c/${company.id}/financial-years`, {
      data: { startYear: Number(year.startDate.slice(0, 4)) - 1 },
    });
    expect(created.status(), await created.text()).toBe(201);
    previous = (await created.json()) as FinancialYear;
    jv = defaultVoucherPrefix('journal', previous.startDate, previous.endDate);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    bank = await ledger('Axis current account', 'asset');
    capital = await ledger('Founder capital', 'equity');
    revenue = await ledger('Contract revenue', 'income');
    wages = await ledger('Site wages', 'expense');
    materials = await ledger('Materials consumed', 'expense');

    const openings = await ownerApi.put(`/api/c/${company.id}/opening-balances`, {
      data: {
        lines: [
          { ledgerId: bank.id, debitPaise: rupees(100_000), creditPaise: 0 },
          { ledgerId: capital.id, debitPaise: 0, creditPaise: rupees(100_000) },
        ],
      },
    });
    expect(openings.status(), await openings.text()).toBe(200);

    const journal = async (
      voucherDate: string,
      debit: Ledger,
      credit: Ledger,
      amount: number,
      post = true,
    ) => {
      const response = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate,
          narration: `${debit.name} / ${credit.name}`,
          lines: [
            { ledgerId: debit.id, debitPaise: rupees(amount), creditPaise: 0 },
            { ledgerId: credit.id, debitPaise: 0, creditPaise: rupees(amount) },
          ],
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      const voucher = (await response.json()) as Voucher;
      if (post) {
        const posted = await ownerApi.post(`/api/c/${company.id}/vouchers/${voucher.id}/post`);
        expect(posted.status(), await posted.text()).toBe(200);
      }
      return voucher;
    };
    // Last year: ₹60,000 billed, ₹20,000 spent, so ₹40,000 profit.
    await journal(previous.periods[2]!.startDate, bank, revenue, 60_000);
    await journal(previous.periods[3]!.startDate, wages, bank, 15_000);
    await journal(previous.periods[3]!.endDate, materials, bank, 5_000);
    draft = await journal(previous.periods[4]!.startDate, bank, revenue, 1_234, false);
    // This year so far.
    await journal(year.periods[0]!.startDate, bank, revenue, 10_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await adminApi.dispose();
  });

  const yearRegion = (page: Page, label: string) => page.getByRole('region', { name: label });

  async function trialBalance(yearId: string) {
    const response = await ownerApi.get(`/api/c/${company.id}/trial-balance?year=${yearId}`);
    return (await response.json()) as TrialBalance;
  }
  const closingOf = (report: TrialBalance, ledgerName: string) =>
    report.rows.find((row) => row.ledgerName === ledgerName)?.closingPaise ?? 0;

  test('only the owner can close a year', async ({ appPage }) => {
    await signIn(appPage, admin);
    await openSection(appPage, company, 'Financial years');
    const region = yearRegion(appPage, previous.label);
    await expect(region.getByLabel('Year status')).toHaveText('Open');
    await expect(appPage.getByRole('button', { name: 'Close year' })).toHaveCount(0);

    const denied = await adminApi.post(`/api/c/${company.id}/financial-years/${previous.id}/close`);
    expect(denied.status()).toBe(403);
    expect((await denied.json()).message).toBe('Only the owner can close a financial year.');

    // Years close in order.
    const outOfOrder = await ownerApi.post(`/api/c/${company.id}/financial-years/${year.id}/close`);
    expect(outOfOrder.status()).toBe(409);
    expect((await outOfOrder.json()).message).toBe(`Close ${previous.label} first.`);
  });

  test('closing moves profit to retained earnings, carries balances forward and locks the year', async ({
    appPage,
  }) => {
    await signIn(appPage, owner);
    await openSection(appPage, company, 'Financial years');
    const region = yearRegion(appPage, previous.label);

    // A draft dated in the year blocks the close.
    await region.getByRole('button', { name: 'Close year' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Close ${previous.label}` });
    await dialog.getByRole('button', { name: 'Close year' }).click();
    await expect(dialog.getByRole('alert')).toHaveText(
      `1 draft voucher is dated in ${previous.label}. Post or delete it before closing the year.`,
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect((await ownerApi.delete(`/api/c/${company.id}/vouchers/${draft.id}`)).status()).toBe(204);

    await region.getByRole('button', { name: 'Close year' }).click();
    await dialog.getByRole('button', { name: 'Close year' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByText(`${previous.label} closed.`)).toBeVisible();
    await expect(region.getByLabel('Year status')).toHaveText('Closed');
    const note = region.getByRole('note', { name: 'Year close' });
    await expect(note).toContainText(`Closed by ${owner.displayName}`);
    await expect(note.getByRole('link', { name: `${jv}0004` })).toBeVisible();
    await expect(historyEntry(region, /^Closed by/)).toContainText(
      `Profit of ${formatPaise(rupees(40_000))} transferred to Retained earnings by ${jv}0004`,
    );
    await expect(
      region.getByRole('table', { name: `Periods of ${previous.label}` }),
    ).not.toContainText('Open');

    // Last year ends with income and expenses at zero and the profit in retained earnings.
    const old = await trialBalance(previous.id);
    expect(closingOf(old, revenue.name)).toBe(0);
    expect(closingOf(old, wages.name)).toBe(0);
    expect(closingOf(old, 'Retained earnings')).toBe(-rupees(40_000));

    // This year opens with the carried-forward balances.
    await openSection(appPage, company, 'Trial balance');
    await expect(appPage.getByRole('combobox', { name: /^Financial year/ })).toHaveText(year.label);
    const row = (name: string) =>
      appPage
        .getByRole('grid', { name: 'Trial balance' })
        .getByRole('row', { name: new RegExp(name) });
    await expect(row('Retained earnings').getByRole('gridcell').nth(2)).toHaveText(
      balance(-40_000),
    );
    await expect(row(bank.name).getByRole('gridcell').nth(2)).toHaveText(balance(140_000));
    await expect(row(capital.name).getByRole('gridcell').nth(2)).toHaveText(balance(-100_000));
    await expect(row(revenue.name).getByRole('gridcell').nth(2)).toHaveText(balance(0));
    await expect(row(revenue.name).getByRole('gridcell').nth(4)).toHaveText(
      formatPaise(rupees(10_000)),
    );
    await expect(row(wages.name)).toHaveCount(0);
    await expect(
      appPage
        .getByRole('table', { name: 'Trial balance totals' })
        .getByRole('row', { name: /^Opening/ }),
    ).toHaveText(`Opening${formatPaise(rupees(140_000))}${formatPaise(rupees(140_000))}`);

    // The old year is locked everywhere.
    const lateDate = previous.periods[5]!.startDate;
    const late = await ownerApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: lateDate,
        narration: 'Missed bill',
        lines: [
          { ledgerId: wages.id, debitPaise: 100, creditPaise: 0 },
          { ledgerId: bank.id, debitPaise: 0, creditPaise: 100 },
        ],
      },
    });
    expect(late.status()).toBe(201);
    const lateVoucher = (await late.json()) as Voucher;
    const post = await ownerApi.post(`/api/c/${company.id}/vouchers/${lateVoucher.id}/post`);
    expect(post.status()).toBe(422);
    expect(await post.json()).toMatchObject({
      code: 'YEAR_CLOSED',
      message: lockedPeriodMessage(previous.periods[5]!.label, formatIsoDate(lateDate)),
    });
    const lateEntry = await ownerApi.post(
      `/api/c/${company.id}/vouchers/${lateVoucher.id}/late-entry`,
      { data: { reason: 'Bill found after the close' } },
    );
    expect(lateEntry.status()).toBe(409);
    expect(() =>
      sql(
        `update vouchers set status = 'posted', late_entry_approved_at = now() where id = '${lateVoucher.id}'`,
      ),
    ).toThrow(/locked by the year-end close/);
    const monthReopen = await ownerApi.post(
      `/api/c/${company.id}/periods/${previous.periods[5]!.id}/reopen`,
      { data: { reason: 'Trying to sneak in a bill' } },
    );
    expect(monthReopen.status()).toBe(409);
    expect((await monthReopen.json()).code).toBe('YEAR_CLOSED');
    const openingEdit = await ownerApi.put(`/api/c/${company.id}/opening-balances`, {
      data: { lines: [] },
    });
    expect(openingEdit.status()).toBe(409);
    expect((await openingEdit.json()).code).toBe('YEAR_CLOSED');
    expect(
      (await ownerApi.delete(`/api/c/${company.id}/vouchers/${lateVoucher.id}`)).status(),
    ).toBe(204);
  });

  test('only the owner can reopen, with a reason, and the close is reversed', async ({
    appPage,
  }) => {
    const denied = await adminApi.post(
      `/api/c/${company.id}/financial-years/${previous.id}/reopen`,
      { data: { reason: 'Admin wants to post more' } },
    );
    expect(denied.status()).toBe(403);

    await signIn(appPage, owner);
    await openSection(appPage, company, 'Financial years');
    const region = yearRegion(appPage, previous.label);
    await region.getByRole('button', { name: 'Reopen year' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Reopen ${previous.label}` });
    await dialog.getByRole('button', { name: 'Reopen year' }).click();
    await expect(
      dialog
        .getByText('Say why the financial year is being reopened (at least 10 characters).')
        .first(),
    ).toBeVisible();
    await dialog.getByLabel('Reason').fill('Auditor found an unrecorded retention bill');
    await dialog.getByRole('button', { name: 'Reopen year' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(region.getByLabel('Year status')).toHaveText('Open');
    await expect(region.getByRole('note', { name: 'Year close' })).toHaveCount(0);
    const reopened = historyEntry(region, /^Reopened by/);
    await expect(reopened).toContainText(owner.displayName);
    await expect(reopened).toContainText(
      `Reason: Auditor found an unrecorded retention bill (closing journal reversed by ${jv}0005)`,
    );
    await expect(
      region.getByRole('table', { name: `Periods of ${previous.label}` }).getByRole('row', {
        name: new RegExp(previous.periods[5]!.label),
      }),
    ).toContainText('Soft closed');

    // Income and expenses are back; retained earnings are empty again.
    const old = await trialBalance(previous.id);
    expect(closingOf(old, revenue.name)).toBe(-rupees(60_000));
    expect(closingOf(old, wages.name)).toBe(rupees(15_000));
    expect(closingOf(old, 'Retained earnings')).toBe(0);
  });
});
