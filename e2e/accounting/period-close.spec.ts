import type { APIRequestContext, Page } from '@playwright/test';
import {
  closedPeriodMessage,
  currentPeriod,
  formatIsoDate,
  todayInIndia,
  type AccountingPeriod,
  type Company,
  type FinancialYear,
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

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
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

async function openVoucher(page: Page, company: Company, narration: string) {
  await openSection(page, company, 'Vouchers');
  await page
    .getByRole('grid', { name: 'Vouchers' })
    .getByRole('row', { name: new RegExp(narration) })
    .click();
}

const historyEntry = (page: Page, text: RegExp) =>
  page.getByRole('list', { name: 'History' }).getByRole('listitem').filter({ hasText: text });

const checkItem = (page: Page, label: string) =>
  page.getByRole('list', { name: 'Close checklist' }).getByRole('listitem', { name: label });

const MANUAL_CHECKS = [
  'Bank and cash accounts reconciled',
  'No approvals pending',
  'All devices synced',
  'Inter-company balances matched',
  'GST and TDS reviewed',
];

const today = todayInIndia();

test.describe('F1.08 Monthly soft close and lock dates', () => {
  test.skip(({ target }) => target !== 'web', 'Period close is verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let owner: TestUser;
  let accountant: TestUser;
  let approver: TestUser;
  let company: Company;
  let period: AccountingPeriod;
  let cash: Ledger;
  let revenue: Ledger;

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
    owner = createUser('close-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Period Close');
    accountant = createUser('close-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);
    approver = createUser('close-approver');
    grantCompany(approver.email, company.code, 'approver');
    approverApi = await login(approver);

    const years = (await (
      await ownerApi.get(`/api/c/${company.id}/financial-years`)
    ).json()) as FinancialYear[];
    period = currentPeriod(years, today)!.period;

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
    await approverApi.dispose();
  });

  async function draftJournal(api: APIRequestContext, narration: string) {
    const response = await api.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration,
        lines: [
          { ledgerId: cash.id, debitPaise: 250_000, creditPaise: 0 },
          { ledgerId: revenue.id, debitPaise: 0, creditPaise: 250_000 },
        ],
      },
    });
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()) as Voucher;
  }

  const periodPath = () => `/api/c/${company.id}/periods/${period.id}`;

  test('the checklist blocks close while items are pending', async ({ appPage }) => {
    const draft = await draftJournal(accountantApi, 'Unfinished site bill');

    await signIn(appPage, owner);
    await openSection(appPage, company, 'Period close');
    await expect(appPage.getByRole('combobox', { name: 'Month' })).toHaveText(period.label);
    await expect(appPage.getByLabel('Period status')).toHaveText('Open');
    await expect(appPage.getByRole('status', { name: 'Checklist status' })).toHaveText(
      `6 of 6 checklist items left before ${period.label} can be closed.`,
    );
    await expect(checkItem(appPage, 'No draft vouchers dated in the month')).toContainText(
      `Pending — 1 draft voucher dated in ${period.label}`,
    );
    const closeButton = appPage.getByRole('button', { name: 'Close month' });
    await expect(closeButton).toBeDisabled();

    // The server refuses too, naming what is left.
    const early = await ownerApi.post(`${periodPath()}/close`);
    expect(early.status()).toBe(409);
    const body = (await early.json()) as { code: string; message: string };
    expect(body.code).toBe('CHECKLIST_PENDING');
    expect(body.message).toContain('Finish the close checklist first');
    expect(body.message).toContain(`1 draft voucher dated in ${period.label}`);

    // Confirming the manual items still leaves the draft.
    for (const label of MANUAL_CHECKS) {
      await checkItem(appPage, label).getByRole('checkbox', { name: label }).check();
      await expect(checkItem(appPage, label)).toContainText(
        `Done — Confirmed by ${owner.displayName}`,
      );
    }
    await expect(appPage.getByRole('status', { name: 'Checklist status' })).toHaveText(
      `1 of 6 checklist items left before ${period.label} can be closed.`,
    );
    await expect(closeButton).toBeDisabled();
    await expect(historyEntry(appPage, /^Edited by/).first()).toContainText('Confirmed');

    // Once the draft is gone the month can be closed.
    expect((await accountantApi.delete(`/api/c/${company.id}/vouchers/${draft.id}`)).status()).toBe(
      204,
    );
    await appPage.reload();
    await expect(appPage.getByRole('status', { name: 'Checklist status' })).toHaveText(
      `Every checklist item is done. ${period.label} is ready to close.`,
    );
    await closeButton.click();
    await expect(appPage.getByLabel('Period status')).toHaveText('Soft closed');
    await expect(appPage.getByRole('status', { name: 'Checklist status' })).toContainText(
      `${period.label} was closed by ${owner.displayName}`,
    );
    await expect(historyEntry(appPage, /^Closed by/)).toContainText(`${period.label} soft closed`);
    await expect(appPage.getByRole('button', { name: 'Close month' })).toHaveCount(0);
    expect((await ownerApi.post(`${periodPath()}/close`)).status()).toBe(409);
  });

  test('a closed month rejects posting until a late entry is approved', async ({ appPage }) => {
    const draft = await draftJournal(accountantApi, 'Late running bill');
    const message = closedPeriodMessage(period.label, formatIsoDate(today));

    // The UI, the API and the database all refuse.
    await signIn(appPage, accountant);
    await openVoucher(appPage, company, 'Late running bill');
    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByRole('alert').filter({ hasText: message })).toBeVisible();
    await expect(appPage.getByLabel('Status')).toHaveText('Draft');
    const post = await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/post`);
    expect(post.status()).toBe(422);
    expect(await post.json()).toMatchObject({ code: 'PERIOD_CLOSED', message });
    expect(() => sql(`update vouchers set status = 'posted' where id = '${draft.id}'`)).toThrow(
      /is closed, so a voucher dated .* cannot be posted/,
    );

    // A late entry needs a reason...
    await appPage.getByRole('button', { name: 'Request late entry' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'Request late entry' });
    await dialog.getByRole('button', { name: 'Request late entry' }).click();
    await expect(
      dialog.getByText('Say why this entry is late (at least 10 characters).').first(),
    ).toBeVisible();
    await dialog.getByLabel('Reason').fill('Subcontractor bill received after close');
    await dialog.getByRole('button', { name: 'Request late entry' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByRole('note', { name: 'Late entry' })).toContainText(
      'Waiting for another user to approve it.',
    );
    await expect(historyEntry(appPage, /^Edited by/).first()).toContainText(
      'Late entry requested: Subcontractor bill received after close',
    );

    // ...and an approval from someone else before it posts.
    expect(
      (await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/post`)).status(),
    ).toBe(422);
    expect(
      (
        await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/late-entry/approve`)
      ).status(),
    ).toBe(403);
    await expect(appPage.getByRole('button', { name: 'Approve late entry' })).toHaveCount(0);
    await signOut(appPage);

    await signIn(appPage, approver);
    await openVoucher(appPage, company, 'Late running bill');
    await appPage.getByRole('button', { name: 'Approve late entry' }).click();
    await expect(appPage.getByRole('note', { name: 'Late entry' })).toContainText(
      `Approved by ${approver.displayName}`,
    );
    await expect(historyEntry(appPage, /^Approved by/)).toContainText('Late entry approved');
    await signOut(appPage);

    await signIn(appPage, accountant);
    await openVoucher(appPage, company, 'Late running bill');
    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByLabel('Status')).toHaveText('Posted');
    await expect(historyEntry(appPage, /^Posted by/)).toBeVisible();

    // Whoever asks for a late entry cannot approve it.
    const own = await draftJournal(ownerApi, 'Owner late adjustment');
    const requested = await ownerApi.post(`/api/c/${company.id}/vouchers/${own.id}/late-entry`, {
      data: { reason: 'Adjustment found during review' },
    });
    expect(requested.status()).toBe(200);
    const selfApproval = await ownerApi.post(
      `/api/c/${company.id}/vouchers/${own.id}/late-entry/approve`,
    );
    expect(selfApproval.status()).toBe(403);
    expect((await selfApproval.json()).message).toBe(
      'You requested this late entry, so someone else must approve it.',
    );
  });

  test('reopening needs an administrator and a reason, and is audited', async ({ appPage }) => {
    // Accountants can see the month but not reopen it.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Period close');
    await expect(appPage.getByLabel('Period status')).toHaveText('Soft closed');
    await expect(appPage.getByRole('button', { name: 'Reopen month' })).toHaveCount(0);
    await expect(appPage.getByRole('checkbox')).toHaveCount(0);
    const denied = await accountantApi.post(`${periodPath()}/reopen`, {
      data: { reason: 'Need to post a missed invoice' },
    });
    expect(denied.status()).toBe(403);
    await signOut(appPage);

    await signIn(appPage, owner);
    await openSection(appPage, company, 'Period close');
    await appPage.getByRole('button', { name: 'Reopen month' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Reopen ${period.label}` });
    await dialog.getByRole('button', { name: 'Reopen month' }).click();
    await expect(
      dialog.getByText('Say why the month is being reopened (at least 10 characters).').first(),
    ).toBeVisible();
    await dialog.getByLabel('Reason').fill('Missed retention invoice for Tower B');
    await dialog.getByRole('button', { name: 'Reopen month' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByLabel('Period status')).toHaveText('Open');
    await expect(historyEntry(appPage, /^Reopened by/)).toContainText(
      'Reason: Missed retention invoice for Tower B',
    );
    await expect(historyEntry(appPage, /^Reopened by/)).toContainText(owner.displayName);
    await expect(appPage.getByRole('button', { name: 'Close month' })).toBeVisible();

    const again = await ownerApi.post(`${periodPath()}/reopen`, {
      data: { reason: 'Second reopen attempt' },
    });
    expect(again.status()).toBe(409);
    expect((await again.json()).code).toBe('PERIOD_NOT_CLOSED');

    // Open again, so drafts in the month post normally.
    const draft = await draftJournal(accountantApi, 'After reopen');
    expect(
      (await accountantApi.post(`/api/c/${company.id}/vouchers/${draft.id}/post`)).status(),
    ).toBe(200);
  });
});
