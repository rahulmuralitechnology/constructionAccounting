import type { APIRequestContext, Page } from '@playwright/test';
import {
  defaultVoucherPrefix,
  financialYearDates,
  financialYearStartFor,
  formatPaise,
  todayInIndia,
  type Company,
  type Ledger,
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

/** Opens a voucher from the company's voucher list. */
async function openVoucher(page: Page, company: Company, rowName: string | RegExp) {
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Home' })
    .click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await page
    .getByRole('navigation', { name: 'Side navigation' })
    .getByRole('link', { name: 'Vouchers' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Vouchers' })).toBeVisible();
  await page.getByRole('grid', { name: 'Vouchers' }).getByRole('row', { name: rowName }).click();
}

const historyEntry = (page: Page, text: RegExp) =>
  page.getByRole('list', { name: 'History' }).getByRole('listitem').filter({ hasText: text });

const lineRow = (page: Page, ledger: Ledger) =>
  page
    .getByRole('table', { name: 'Voucher lines' })
    .getByRole('row', { name: new RegExp(ledger.name) });

const today = todayInIndia();
const year = financialYearDates(financialYearStartFor(today, 4), 4);
const jv = defaultVoucherPrefix('journal', year.startDate, year.endDate);

test.describe('F1.05 Corrections and reversals', () => {
  test.skip(({ target }) => target !== 'web', 'Reversals are verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let cash: Ledger;
  let revenue: Ledger;
  let original: Voucher;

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
    ownerApi = await login(createUser('rev-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Reversals');
    accountant = createUser('rev-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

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

  async function draftJournal(amountPaise: number, narration: string) {
    const response = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration,
        lines: [
          { ledgerId: cash.id, debitPaise: amountPaise, creditPaise: 0 },
          { ledgerId: revenue.id, debitPaise: 0, creditPaise: amountPaise },
        ],
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as Voucher;
  }

  async function balanceOf(ledger: Ledger) {
    const response = await accountantApi.get(`/api/c/${company.id}/ledgers/${ledger.id}`);
    return ((await response.json()) as Ledger).balancePaise;
  }

  test('a posted voucher has no edit or delete', async ({ appPage }) => {
    const draft = await draftJournal(1_000_000, 'Wrong amount billed');
    const posted = await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/post`);
    expect(posted.status()).toBe(200);
    original = (await posted.json()) as Voucher;
    expect(original.number).toBe(`${jv}0001`);

    // Drafts can be edited and deleted...
    const spare = await draftJournal(50_000, 'Duplicate entry');
    await signIn(appPage, accountant);
    await openVoucher(appPage, company, /Duplicate entry/);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Edit draft' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Edit draft voucher' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Debit for line 1')).toHaveValue('500.00');
    await appPage.getByLabel('Narration').fill('Duplicate entry, checked');
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage.getByLabel('Narration', { exact: true })).toHaveText(
      'Duplicate entry, checked',
    );
    await expect(historyEntry(appPage, /^Edited by/)).toContainText('Duplicate entry, checked');
    await appPage.getByRole('button', { name: 'Delete draft' }).click();
    await appPage
      .getByRole('dialog', { name: 'Delete draft voucher?' })
      .getByRole('button', { name: 'Delete draft' })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Vouchers' })).toBeVisible();
    expect((await accountantApi.get(`/api/c/${company.id}/vouchers/${spare.id}`)).status()).toBe(
      404,
    );

    // ...but a posted voucher is read-only.
    await openVoucher(appPage, company, new RegExp(`${jv}0001`));
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0001` })).toBeVisible();
    await expect(appPage.getByRole('note', { name: 'Read only' })).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Edit draft' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Delete draft' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Post voucher' })).toHaveCount(0);
    await appPage.goto(appPage.url() + '/edit');
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0001` })).toBeVisible();

    const voucherPath = `/api/c/${company.id}/vouchers/${original.id}`;
    const edit = await accountantApi.put(voucherPath, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration: 'Changed',
        lines: [
          { ledgerId: cash.id, debitPaise: 1, creditPaise: 0 },
          { ledgerId: revenue.id, debitPaise: 0, creditPaise: 1 },
        ],
      },
    });
    expect(edit.status()).toBe(409);
    expect((await edit.json()).message).toBe(
      'Posted vouchers cannot be edited. Reverse the voucher instead.',
    );
    const remove = await accountantApi.delete(voucherPath);
    expect(remove.status()).toBe(409);
    expect((await remove.json()).message).toBe(
      'Posted vouchers cannot be deleted. Reverse the voucher instead.',
    );
    // The database refuses too, whoever asks.
    expect(() =>
      sql(`update voucher_lines set debit_paise = 1 where voucher_id = '${original.id}'`),
    ).toThrow(/Lines of a posted voucher cannot be changed/);
    expect(() => sql(`delete from vouchers where id = '${original.id}'`)).toThrow(
      /cannot be changed\. Reverse it instead/,
    );
    expect(await balanceOf(cash)).toBe(1_000_000);
  });

  test('reversal posts a linked opposite entry and both appear in history', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openVoucher(appPage, company, new RegExp(`${jv}0001`));
    await appPage.getByRole('button', { name: 'Reverse voucher' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Reverse voucher ${jv}0001` });
    await dialog.getByLabel('Reason').fill('Billed ₹10,000 instead of ₹8,000');
    await dialog.getByRole('button', { name: 'Reverse voucher' }).click();

    // The reversal: posted, linked, with debits and credits swapped.
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0002` })).toBeVisible();
    await expect(appPage.getByLabel('Status')).toHaveText('Posted');
    await expect(appPage.getByLabel('Narration', { exact: true })).toHaveText(
      `Reversal of ${jv}0001: Billed ₹10,000 instead of ₹8,000`,
    );
    await expect(lineRow(appPage, cash).getByRole('cell').nth(4)).toHaveText(
      formatPaise(1_000_000),
    );
    await expect(lineRow(appPage, revenue).getByRole('cell').nth(3)).toHaveText(
      formatPaise(1_000_000),
    );
    await expect(historyEntry(appPage, /^Posted by/)).toContainText(`${jv}0002`);
    await expect(historyEntry(appPage, /^Created by/)).toContainText(`Reversal of ${jv}0001`);
    await expect(appPage.getByRole('button', { name: 'Reverse voucher' })).toHaveCount(0);
    expect(await balanceOf(cash)).toBe(0);
    expect(await balanceOf(revenue)).toBe(0);

    // The original links to it and records the reversal in its own history.
    await appPage
      .getByRole('note', { name: 'Reverses' })
      .getByRole('link', { name: `${jv}0001` })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0001` })).toBeVisible();
    await expect(
      appPage.getByRole('note', { name: 'Reversed by' }).getByRole('link', { name: `${jv}0002` }),
    ).toBeVisible();
    await expect(historyEntry(appPage, /^Reversed by/)).toContainText(`Reversed by ${jv}0002`);
    await expect(historyEntry(appPage, /^Posted by/)).toContainText(`${jv}0001`);
    await expect(appPage.getByRole('button', { name: 'Reverse voucher' })).toHaveCount(0);

    const again = await accountantApi.post(`/api/c/${company.id}/vouchers/${original.id}/reverse`, {
      data: { reversalDate: today, reason: '' },
    });
    expect(again.status()).toBe(409);
    expect((await again.json()).message).toBe(`This voucher is already reversed by ${jv}0002.`);

    // Optional corrected copy, prefilled from the original.
    await appPage.getByRole('button', { name: 'Create corrected copy' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
    await expect(appPage.getByText(`Corrected copy of ${jv}0001.`)).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: 'Ledger for line 1' })).toHaveValue(
      cash.name,
    );
    await appPage.getByLabel('Debit for line 1').fill('8000');
    await appPage.getByLabel('Credit for line 2').fill('8000');
    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: `${jv}0003` })).toBeVisible();
    expect(await balanceOf(cash)).toBe(800_000);

    const list = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers`)
    ).json()) as Voucher[];
    expect(list.map((voucher) => voucher.number).sort()).toEqual([
      `${jv}0001`,
      `${jv}0002`,
      `${jv}0003`,
    ]);
  });
});
