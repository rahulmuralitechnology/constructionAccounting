import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  type Bill,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function newParty(page: Page, company: Company) {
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
    .getByRole('link', { name: 'Parties' })
    .click();
  await page.getByRole('button', { name: 'New party' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'New party' })).toBeVisible();
}

test.describe('F2.03 Duplicate warnings', () => {
  test.skip(({ target }) => target !== 'web', 'Duplicate warnings are verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let existing: Party;
  let materials: Ledger;
  let firstBill: Bill;

  /** 10 bags of cement at ₹400 with 28% GST: ₹5,120 in all. */
  const cementBill = (supplierInvoiceNumber: string, ratePaise = 40_000) => ({
    partyId: existing.id,
    supplierInvoiceNumber,
    invoiceDate: '2026-10-05',
    dueDate: '2026-10-05',
    narration: '',
    lines: [
      {
        description: 'PPC cement bags',
        ledgerId: materials.id,
        quantityMilli: 10_000,
        ratePaise,
        taxRate: 28,
      },
    ],
  });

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
    ownerApi = await login(createUser('dup-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Duplicates');
    accountant = createUser('dup-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const created = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUP-001',
        name: 'Shree Cement Traders Pvt Ltd',
        pan: 'AAPFU0939F',
        phone: '+91 98200 12345',
      },
    });
    expect(created.status()).toBe(201);
    existing = (await created.json()) as Party;

    const ledger = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name: `Construction materials ${randomDigits(4)}`, nature: 'expense' },
    });
    expect(ledger.status()).toBe(201);
    materials = (await ledger.json()) as Ledger;
    const bill = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: cementBill('SCT/1024'),
    });
    expect(bill.status()).toBe(201);
    firstBill = (await bill.json()) as Bill;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('a near-duplicate party shows a warning before it is created', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await newParty(appPage, company);
    const warning = appPage.getByRole('alert', { name: 'Possible duplicate' });

    // Same business written differently.
    await appPage.getByLabel('Party code').fill('SUP-002');
    await appPage.getByLabel('Party name').fill('M/s. Shree Cement Traders');
    await appPage.getByRole('button', { name: 'Create party' }).click();
    await expect(warning).toContainText(`SUP-001 · ${existing.name} (similar name)`);
    await appPage.getByRole('button', { name: 'Keep editing' }).click();
    await expect(warning).toHaveCount(0);

    // A different name but the same phone number.
    await appPage.getByLabel('Party name').fill('Shree Hardware Mart');
    await appPage.getByLabel('Phone').fill('098200 12345');
    await appPage.getByRole('button', { name: 'Create party' }).click();
    await expect(warning).toContainText(`SUP-001 · ${existing.name} (same phone)`);
    await expect(warning.getByRole('link', { name: /^SUP-001/ })).toHaveAttribute(
      'href',
      `/c/${company.id}/parties/${existing.id}`,
    );

    // The user confirms it is a different business; the history records the review.
    await appPage.getByRole('button', { name: 'Create anyway' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Shree Hardware Mart' }),
    ).toBeVisible();
    await expect(
      appPage
        .getByRole('list', { name: 'History' })
        .getByRole('listitem')
        .filter({ hasText: /^Created by/ }),
    ).toContainText('Saved after reviewing possible duplicates: SUP-001');

    // An unrelated party is created without a warning.
    await newParty(appPage, company);
    await appPage.getByLabel('Party code').fill('SUP-003');
    await appPage.getByLabel('Party name').fill('Ganesh Steel');
    await appPage.getByRole('button', { name: 'Create party' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Ganesh Steel' })).toBeVisible();
  });

  test('the server refuses an unreviewed duplicate', async () => {
    const party = {
      ...EMPTY_PARTY,
      code: 'SUP-004',
      name: 'Laxmi Building Supplies',
      pan: existing.pan,
    };
    const refused = await accountantApi.post(`/api/c/${company.id}/parties`, { data: party });
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({
      code: 'POSSIBLE_DUPLICATE',
      message: `This may be a duplicate of SUP-001 · ${existing.name} (same PAN).`,
    });
    const confirmed = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: { ...party, allowDuplicate: true },
    });
    expect(confirmed.status()).toBe(201);
  });

  test('entering the same supplier invoice twice is flagged', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await appPage
      .getByRole('navigation', { name: 'Side navigation' })
      .getByRole('link', { name: 'Supplier bills' })
      .click();
    await appPage.getByRole('button', { name: 'New bill' }).click();

    // The same invoice, typed with different punctuation, for the same amount.
    await appPage.getByRole('combobox', { name: /^Supplier/ }).fill('SUP-001');
    await appPage.getByRole('option', { name: /SUP-001/ }).click();
    await appPage.getByLabel('Supplier invoice number').fill('sct 1024');
    const [year, month, day] = '2026-10-05'.split('-');
    await appPage
      .getByRole('group', { name: /^Invoice date/ })
      .getByRole('spinbutton')
      .first()
      .click();
    await appPage.keyboard.type(`${day}${month}${year}`);
    await appPage.getByLabel('Description for line 1').fill('PPC cement bags');
    await appPage.getByRole('combobox', { name: /^Ledger for line 1/ }).fill(materials.name);
    await appPage.getByRole('option', { name: materials.name }).click();
    await appPage.getByLabel('Quantity for line 1').fill('10');
    await appPage.getByLabel('Rate for line 1').fill('400');
    await appPage.getByRole('combobox', { name: /^GST for line 1/ }).click();
    await appPage.getByRole('option', { name: '28%' }).click();
    await expect(
      appPage.getByRole('region', { name: 'Bill totals' }).getByLabel('Bill total'),
    ).toHaveText(formatPaise(512_000));

    const warning = appPage.getByRole('alert', { name: 'Possible duplicate' });
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(warning).toContainText(
      `This supplier invoice may already be entered: SCT/1024 dated 05 Oct 2026 for ${formatPaise(512_000)}.`,
    );
    await appPage.getByRole('button', { name: 'Keep editing' }).click();
    await expect(warning).toHaveCount(0);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();

    // Saving it anyway is recorded in the bill's history.
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await appPage.getByRole('button', { name: 'Save anyway' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Bill sct 1024' })).toBeVisible();
    await expect(
      appPage
        .getByRole('list', { name: 'History' })
        .getByRole('listitem')
        .filter({ hasText: /^Created by/ }),
    ).toContainText('Saved after reviewing a possible duplicate: SCT/1024 dated 05 Oct 2026');
  });

  test('the server refuses an unreviewed duplicate bill but not a different amount', async () => {
    const refused = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: cementBill('SCT-1024'),
    });
    expect(refused.status()).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'POSSIBLE_DUPLICATE' });

    // Another amount on the same invoice number is a different bill.
    const otherAmount = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: cementBill('SCT/1024', 41_000),
    });
    expect(otherAmount.status()).toBe(201);

    // A bill is not flagged against itself when it is edited.
    const unique = (await otherAmount.json()) as Bill;
    const edited = await accountantApi.put(`/api/c/${company.id}/bills/${unique.id}`, {
      data: { ...cementBill('SCT/1024', 41_000), narration: 'Delivered to Wakad site' },
    });
    expect(edited.status()).toBe(200);

    // Changing another bill to match the first is flagged.
    const matched = await accountantApi.put(`/api/c/${company.id}/bills/${unique.id}`, {
      data: cementBill('SCT/1024'),
    });
    expect(matched.status()).toBe(409);
    expect(await matched.json()).toMatchObject({
      code: 'POSSIBLE_DUPLICATE',
      message: expect.stringContaining(
        `SCT/1024 dated 05 Oct 2026 for ${formatPaise(firstBill.totalPaise)}`,
      ),
    });
  });
});
