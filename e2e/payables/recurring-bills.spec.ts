import type { APIRequestContext, Page } from '@playwright/test';
import {
  addDays,
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  occurrenceDate,
  todayInIndia,
  type Company,
  type Ledger,
  type Party,
  type RecurringBill,
  type RecurringBillDetail,
  type RecurringBillReminder,
  type RecurringRunResult,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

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

async function openSection(page: Page, company: Company, section: string) {
  await openCompany(page, company);
  await sideNav(page).getByRole('link', { name: section, exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

async function selectOption(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}

/** Types a date into an MUI date field, section by section (DD/MM/YYYY). */
async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

/**
 * Simulates the calendar date in the browser: the apps generate recurring bills as of the
 * user's today, so moving the browser clock moves the schedule.
 */
async function simulateDate(page: Page, iso: string) {
  await page.clock.setFixedTime(new Date(`${iso}T12:00:00+05:30`));
}

const rupees = (amount: number) => formatPaise(Math.round(amount * 100));

test.describe('F2.13 Recurring expense bills', () => {
  test.skip(({ target }) => target !== 'web', 'Recurring bills are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  const rentStart = addDays(today, 5);
  const rentReference = `RENT-${rentStart.slice(0, 7)}`;
  const internetStart = addDays(today, 3);
  const internetReference = `SUBS-${internetStart.slice(0, 7)}`;
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let auditorApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let rentLedger: Ledger;
  let internetLedger: Ledger;
  let landlord: Party;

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
    const owner = createUser('rb-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Recurring bills');
    accountant = createUser('rb-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const auditor = createUser('rb-auditor');
    grantCompany(auditor.email, company.code, 'auditor');
    accountantApi = await login(accountant);
    auditorApi = await login(auditor);

    const ledger = async (name: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature: 'expense' },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    rentLedger = await ledger('Rent');
    internetLedger = await ledger('Internet charges');

    const party = async (code: string, name: string, paymentTermsDays: number | null) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type: 'supplier', paymentTermsDays },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    landlord = await party('LL-SHARMA', 'Sharma Estates', 10);
    await party('SUP-NET', 'Skyline Broadband', null);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await auditorApi.dispose();
  });

  test('a monthly template generates a draft bill on its schedule', async ({ appPage }) => {
    await simulateDate(appPage, today);
    await appPage.reload();
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Recurring bills');

    await appPage.getByRole('button', { name: 'New recurring bill' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New recurring bill' });
    await dialog.getByLabel(/^Name/).fill('Site office rent');
    await expect(appPage.getByRole('combobox', { name: /^Category/ })).toHaveText('Rent');
    await chooseFrom(appPage, 'Supplier', 'Sharma Estates');
    await chooseFrom(appPage, 'Expense ledger', rentLedger.name);
    await dialog.getByLabel(/^Description/).fill('Rent for Baner site office');
    await dialog.getByLabel(/^Amount before GST/).fill('45000');
    await expect(appPage.getByRole('combobox', { name: /^GST rate/ })).toHaveText('18%');
    await expect(appPage.getByRole('combobox', { name: /^Frequency/ })).toHaveText('Monthly');
    await fillDate(appPage, /^First bill date/, rentStart);
    await expect(appPage.getByRole('combobox', { name: /^On each bill date/ })).toHaveText(
      'Create draft bill',
    );
    await dialog.getByLabel(/^Remind days before/).fill('7');
    await expect(dialog.getByLabel('Total per bill')).toHaveText(rupees(53_100));
    await dialog.getByRole('button', { name: 'Create recurring bill' }).click();
    await expect(dialog).toHaveCount(0);

    const row = appPage
      .getByRole('grid', { name: 'Recurring bills' })
      .getByRole('row', { name: /Site office rent/ });
    await expect(row).toContainText(formatIsoDate(rentStart));
    await expect(row).toContainText('Monthly');
    await expect(row).toContainText(rupees(53_100));
    await expect(row).toContainText('Active');

    // Five days ahead with a seven-day window: the upcoming bill is flagged, nothing is created.
    const reminders = appPage.getByRole('region', { name: 'Recurring bill reminders' });
    await expect(
      reminders.getByRole('alert', { name: 'Reminder: Site office rent' }),
    ).toContainText(
      `Site office rent for LL-SHARMA · Sharma Estates: a draft bill will be created on ${formatIsoDate(rentStart)}.`,
    );
    await openSection(appPage, company, 'Supplier bills');
    await expect(appPage.getByRole('alert', { name: 'Recurring bills generated' })).toHaveCount(0);
    await expect(appPage.getByRole('grid', { name: 'Bills' })).toContainText('No bills yet.');

    // The bill date arrives.
    await simulateDate(appPage, rentStart);
    await openSection(appPage, company, 'Supplier bills');
    await expect(appPage.getByRole('alert', { name: 'Recurring bills generated' })).toHaveText(
      `Created 1 draft bill from recurring bills: ${rentReference}.`,
    );
    const bills = appPage.getByRole('grid', { name: 'Bills' });
    const generated = bills.getByRole('row', { name: new RegExp(rentReference) });
    await expect(generated).toHaveCount(1);
    await expect(generated).toContainText('Sharma Estates');
    await expect(generated).toContainText(formatIsoDate(rentStart));
    await expect(generated).toContainText(formatIsoDate(addDays(rentStart, 10)));
    await expect(generated).toContainText(rupees(53_100));
    await expect(generated).toContainText('Draft');

    await generated.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${rentReference}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');
    await expect(
      appPage.getByRole('alert', { name: 'Generated from a recurring bill' }),
    ).toBeVisible();
    await expect(appPage.getByRole('table', { name: 'Bill lines' })).toContainText(
      'Rent for Baner site office',
    );
    await expect(appPage.getByRole('button', { name: 'Submit for approval' })).toBeVisible();

    // Opening bills again on the same day does not generate the bill twice.
    await appPage.reload();
    await openSection(appPage, company, 'Supplier bills');
    await expect(appPage.getByRole('alert', { name: 'Recurring bills generated' })).toHaveCount(0);
    await expect(bills.getByRole('row', { name: new RegExp(rentReference) })).toHaveCount(1);

    // The template moves on to next month's bill.
    await openSection(appPage, company, 'Recurring bills');
    await expect(row).toContainText(formatIsoDate(occurrenceDate(rentStart, 'monthly', 1)));
    await expect(appPage.getByRole('alert', { name: 'Reminder: Site office rent' })).toHaveCount(0);
  });

  test('a reminder-only template shows a reminder when the bill is due', async ({ appPage }) => {
    await simulateDate(appPage, today);
    await appPage.reload();
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Recurring bills');

    await appPage.getByRole('button', { name: 'New recurring bill' }).click();
    const dialog = appPage.getByRole('dialog', { name: 'New recurring bill' });
    await dialog.getByLabel(/^Name/).fill('Site internet');
    await selectOption(appPage, 'Category', 'Subscription');
    await chooseFrom(appPage, 'Supplier', 'Skyline Broadband');
    await chooseFrom(appPage, 'Expense ledger', internetLedger.name);
    await dialog.getByLabel(/^Description/).fill('100 Mbps leased line');
    await dialog.getByLabel(/^Amount before GST/).fill('2500');
    await fillDate(appPage, /^First bill date/, internetStart);
    await selectOption(appPage, 'On each bill date', 'Remind me');
    await dialog.getByLabel(/^Remind days before/).fill('2');
    await expect(dialog.getByLabel('Total per bill')).toHaveText(rupees(2_950));
    await dialog.getByRole('button', { name: 'Create recurring bill' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      appPage
        .getByRole('grid', { name: 'Recurring bills' })
        .getByRole('row', { name: /Site internet/ }),
    ).toContainText('Remind me');
    // Three days out with a two-day window: no reminder yet.
    await expect(appPage.getByRole('alert', { name: 'Reminder: Site internet' })).toHaveCount(0);

    // Two days before: an upcoming reminder.
    await simulateDate(appPage, addDays(internetStart, -2));
    await openSection(appPage, company, 'Recurring bills');
    await expect(appPage.getByRole('alert', { name: 'Reminder: Site internet' })).toContainText(
      `Site internet for SUP-NET · Skyline Broadband is due on ${formatIsoDate(internetStart)}.`,
    );

    // A day after the bill date: the reminder is shown with the bills, and no bill was created.
    await simulateDate(appPage, addDays(internetStart, 1));
    await openSection(appPage, company, 'Supplier bills');
    const reminder = appPage
      .getByRole('region', { name: 'Recurring bill reminders' })
      .getByRole('alert', { name: 'Reminder: Site internet' });
    await expect(reminder).toContainText(
      `Site internet for SUP-NET · Skyline Broadband was due on ${formatIsoDate(internetStart)}. Enter the bill.`,
    );
    await expect(reminder).toContainText(`${rupees(2_950)} including GST.`);
    const bills = appPage.getByRole('grid', { name: 'Bills' });
    await expect(bills.getByRole('row', { name: new RegExp(internetReference) })).toHaveCount(0);

    // Acting on the reminder creates the draft bill and clears the reminder.
    await reminder.getByRole('button', { name: 'Create draft bill for Site internet' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${internetReference}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');
    await openSection(appPage, company, 'Supplier bills');
    await expect(bills.getByRole('row', { name: new RegExp(internetReference) })).toContainText(
      rupees(2_950),
    );
    await expect(appPage.getByRole('alert', { name: 'Reminder: Site internet' })).toHaveCount(0);
  });

  test('the server checks permissions, run dates and schedule changes', async () => {
    const base = `/api/c/${company.id}/recurring-bills`;
    const templates = (await (await accountantApi.get(base)).json()) as RecurringBill[];
    const rent = templates.find((template) => template.name === 'Site office rent')!;
    expect(rent).toMatchObject({
      partyId: landlord.id,
      nextIndex: 1,
      generatedCount: 1,
      totalPaise: 5_310_000,
    });

    // Auditors see reminders but cannot add templates or generate bills.
    const nextRent = occurrenceDate(rentStart, 'monthly', 1);
    const reminders = await auditorApi.get(`${base}/reminders?asOf=${addDays(nextRent, -3)}`);
    expect(reminders.status()).toBe(200);
    expect(
      ((await reminders.json()) as RecurringBillReminder[]).find(
        (reminder) => reminder.recurringBillId === rent.id,
      ),
    ).toMatchObject({ kind: 'upcoming', date: nextRent, action: 'draft' });
    expect((await auditorApi.post(`${base}/run`, { data: { asOf: today } })).status()).toBe(403);
    const { id: _id, ...input } = rent;
    void _id;
    expect((await auditorApi.post(base, { data: input })).status()).toBe(403);

    // Generation cannot run far ahead, and repeating a run creates nothing new.
    const ahead = await accountantApi.post(`${base}/run`, {
      data: { asOf: addDays(today, 120) },
    });
    expect(ahead.status()).toBe(400);
    expect(await ahead.json()).toMatchObject({
      message: 'Bills can be generated at most 90 days ahead.',
    });
    const again = await accountantApi.post(`${base}/run`, { data: { asOf: rentStart } });
    expect(((await again.json()) as RecurringRunResult).created).toEqual([]);

    // Once bills exist the schedule is fixed; other fields can still change.
    const moved = await accountantApi.put(`${base}/${rent.id}`, {
      data: { ...input, startDate: addDays(rentStart, 1) },
    });
    expect(moved.status()).toBe(400);
    const raised = await accountantApi.put(`${base}/${rent.id}`, {
      data: { ...input, amountPaise: 4_800_000 },
    });
    expect(raised.status()).toBe(200);
    expect(((await raised.json()) as RecurringBill).totalPaise).toBe(5_664_000);

    // A month can be skipped, and the history records generation, edits and skips.
    const skipped = await accountantApi.post(`${base}/${rent.id}/skip`);
    expect(((await skipped.json()) as RecurringBill).nextDate).toBe(
      occurrenceDate(rentStart, 'monthly', 2),
    );
    const detail = (await (
      await accountantApi.get(`${base}/${rent.id}`)
    ).json()) as RecurringBillDetail;
    expect(detail.bills.map((bill) => [bill.supplierInvoiceNumber, bill.status])).toEqual([
      [rentReference, 'draft'],
    ]);
    expect(detail.history.map((entry) => entry.action)).toEqual([
      'skip',
      'edit',
      'generate',
      'create',
    ]);
  });
});
