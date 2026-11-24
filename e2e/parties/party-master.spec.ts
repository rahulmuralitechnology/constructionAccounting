import type { APIRequestContext, Page } from '@playwright/test';
import {
  formatPaise,
  inactivePartyMessage,
  PARTY_TYPES,
  todayInIndia,
  type Company,
  type Ledger,
  type Party,
  type PartyInput,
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

async function openSection(page: Page, company: Company, section: string) {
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
    .getByRole('link', { name: section })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: section })).toBeVisible();
}

async function choose(page: Page, label: RegExp, option: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click();
  await page
    .getByRole(
      'option',
      typeof option === 'string' ? { name: option, exact: true } : { name: option },
    )
    .click();
}

const partiesGrid = (page: Page) => page.getByRole('grid', { name: 'Parties' });
const partyRow = (page: Page, code: string) =>
  partiesGrid(page).getByRole('row', { name: new RegExp(`^${code}`) });
const historyEntry = (page: Page, text: RegExp) =>
  page.getByRole('list', { name: 'History' }).getByRole('listitem').filter({ hasText: text });

test.describe('F2.01 Party master records', () => {
  test.skip(({ target }) => target !== 'web', 'Party records are verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let materials: Ledger;
  let creditors: Ledger;

  const partyInput = (code: string, name: string): PartyInput => ({
    code,
    name,
    type: 'supplier',
    contactName: '',
    phone: '',
    email: '',
    address: '',
    stateCode: '',
    pincode: '',
    pan: '',
    gstin: '',
    paymentTermsDays: null,
    creditLimitPaise: null,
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
    ownerApi = await login(createUser('party-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Parties');
    accountant = createUser('party-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(5)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    materials = await ledger('Cement purchases', 'expense');
    creditors = await ledger('Trade creditors', 'liability');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('every party type can be created with terms and tax identifiers', async ({ appPage }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Parties');
    await expect(partiesGrid(appPage)).toContainText('No parties match these filters.');

    // A supplier with full details, after fixing an invalid GSTIN.
    await appPage.getByRole('button', { name: 'New party' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New party' })).toBeVisible();
    await appPage.getByLabel('Party code').fill('sup-001');
    await appPage.getByLabel('Party name').fill('Shree Cement Traders');
    await choose(appPage, /^Party type/, 'Supplier');
    await appPage.getByLabel('Contact person').fill('Anil Shah');
    await appPage.getByLabel('Phone').fill('+91 98200 12345');
    await appPage.getByLabel('Email').fill('Accounts@ShreeCement.in');
    await choose(appPage, /^State/, 'Maharashtra');
    await appPage.getByLabel('PAN', { exact: true }).fill('aapfu0939f');
    await appPage.getByLabel('GSTIN').fill('27AAPFU0939F1ZW');
    await appPage.getByLabel('Payment terms (days)').fill('30');
    await appPage.getByLabel('Credit limit (₹)').fill('500000');
    await appPage.getByRole('button', { name: 'Create party' }).click();
    await expect(
      appPage.getByText('This GSTIN is not valid. Check it for typing mistakes.'),
    ).toBeVisible();
    await appPage.getByLabel('GSTIN').fill('27aapfu0939f1zv');
    await appPage.getByRole('button', { name: 'Create party' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Shree Cement Traders' }),
    ).toBeVisible();
    await expect(appPage.getByText('Party created.')).toBeVisible();
    await expect(appPage.getByLabel('Party status')).toHaveText('Active');
    await expect(appPage.getByLabel('Party code')).toHaveValue('SUP-001');
    await expect(appPage.getByLabel('GSTIN')).toHaveValue('27AAPFU0939F1ZV');
    await expect(appPage.getByLabel('Email')).toHaveValue('accounts@shreecement.in');
    await expect(historyEntry(appPage, /^Created by/)).toContainText('30 days');
    await expect(historyEntry(appPage, /^Created by/)).toContainText(formatPaise(50_000_000));

    // Editing the terms is recorded in the history.
    await appPage.getByLabel('Payment terms (days)').fill('45');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Party details saved.')).toBeVisible();
    const edited = historyEntry(appPage, /^Edited by/);
    await expect(edited).toContainText('Payment terms');
    await expect(edited).toContainText('45 days');

    // One party of every other type.
    const others = PARTY_TYPES.filter((type) => type.value !== 'supplier');
    for (const [index, type] of others.entries()) {
      await appPage.getByRole('button', { name: 'All parties' }).click();
      await appPage.getByRole('button', { name: 'New party' }).click();
      await appPage.getByLabel('Party code').fill(`P-${index + 2}`);
      await appPage.getByLabel('Party name').fill(`${type.label} party`);
      await choose(appPage, /^Party type/, type.label);
      await appPage.getByRole('button', { name: 'Create party' }).click();
      await expect(
        appPage.getByRole('heading', { level: 1, name: `${type.label} party` }),
      ).toBeVisible();
    }

    // A second party cannot reuse a code.
    await appPage.getByRole('button', { name: 'All parties' }).click();
    await appPage.getByRole('button', { name: 'New party' }).click();
    await appPage.getByLabel('Party code').fill('SUP-001');
    await appPage.getByLabel('Party name').fill('Another supplier');
    await appPage.getByRole('button', { name: 'Create party' }).click();
    await expect(appPage.getByRole('alert')).toHaveText(
      'This company already has a party with code SUP-001.',
    );

    // The register lists all six types and filters by type.
    await appPage.getByRole('button', { name: 'All parties' }).click();
    await expect(partiesGrid(appPage).getByRole('row')).toHaveCount(PARTY_TYPES.length + 1);
    const supplier = partyRow(appPage, 'SUP-001');
    await expect(supplier).toContainText('Shree Cement Traders');
    await expect(supplier).toContainText('Supplier');
    await expect(supplier).toContainText('45 days');
    await expect(supplier).toContainText(formatPaise(50_000_000));
    for (const [index, type] of others.entries()) {
      await expect(partyRow(appPage, `P-${index + 2}`)).toContainText(type.label);
    }
    await choose(appPage, /^Party type/, 'Labour contractor');
    await expect(partiesGrid(appPage).getByRole('row')).toHaveCount(2);
    await expect(partiesGrid(appPage)).toContainText('Labour contractor party');
  });

  test('an inactive party cannot be selected on new documents', async ({ appPage }) => {
    const create = async (input: PartyInput) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, { data: input });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    const active = await create(partyInput('ACT-1', 'Ganesh Steel'));
    const retired = await create(partyInput('OLD-1', 'Closed Hardware Co'));

    // The accountant deactivates the old supplier.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Parties');
    await partyRow(appPage, 'OLD-1').click();
    await expect(appPage.getByRole('heading', { level: 1, name: retired.name })).toBeVisible();
    await appPage.getByRole('button', { name: 'Deactivate party' }).click();
    await appPage
      .getByRole('dialog', { name: `Deactivate ${retired.name}?` })
      .getByRole('button', { name: 'Deactivate' })
      .click();
    await expect(appPage.getByLabel('Party status')).toHaveText('Inactive');
    await expect(appPage.getByText('This party is inactive.')).toBeVisible();
    await expect(historyEntry(appPage, /^Deactivated by/)).toBeVisible();

    // The register hides inactive parties unless asked.
    await appPage.getByRole('button', { name: 'All parties' }).click();
    await expect(partyRow(appPage, 'ACT-1')).toBeVisible();
    await expect(partyRow(appPage, 'OLD-1')).toHaveCount(0);
    await choose(appPage, /^Status/, 'Inactive');
    await expect(partyRow(appPage, 'OLD-1')).toBeVisible();
    await expect(partyRow(appPage, 'ACT-1')).toHaveCount(0);

    // A new voucher offers only active parties.
    await openSection(appPage, company, 'Vouchers');
    await appPage.getByRole('button', { name: 'New voucher' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
    await appPage.getByLabel('Narration').fill('Steel purchase on credit');
    const lines = appPage.getByRole('table', { name: 'Voucher lines' });
    await lines.getByRole('combobox', { name: 'Ledger for line 1' }).fill(materials.name);
    await appPage.getByRole('option', { name: materials.name, exact: true }).click();
    await lines.getByLabel('Debit for line 1').fill('25000');
    await lines.getByRole('combobox', { name: 'Ledger for line 2' }).fill(creditors.name);
    await appPage.getByRole('option', { name: creditors.name, exact: true }).click();
    await lines.getByLabel('Credit for line 2').fill('25000');
    await appPage.getByRole('combobox', { name: /^Party for line 2/ }).click();
    const listbox = appPage.getByRole('listbox');
    await expect(listbox.getByRole('option', { name: 'ACT-1 · Ganesh Steel' })).toBeVisible();
    await expect(listbox.getByRole('option', { name: /OLD-1/ })).toHaveCount(0);
    await listbox.getByRole('option', { name: 'ACT-1 · Ganesh Steel' }).click();
    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByLabel('Status')).toHaveText('Posted');
    await expect(lines.getByRole('row', { name: new RegExp(creditors.name) })).toContainText(
      'ACT-1 · Ganesh Steel',
    );

    // The server refuses the inactive party even if it is sent directly.
    const voucher = (partyId: string) => ({
      type: 'journal',
      voucherDate: todayInIndia(),
      narration: 'Hardware bill',
      lines: [
        { ledgerId: materials.id, debitPaise: 100_000, creditPaise: 0 },
        { ledgerId: creditors.id, debitPaise: 0, creditPaise: 100_000, partyId },
      ],
    });
    const refused = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: voucher(retired.id),
    });
    expect(refused.status()).toBe(400);
    expect(await refused.json()).toMatchObject({
      message: inactivePartyMessage(retired),
      fieldErrors: { 'lines.1.partyId': inactivePartyMessage(retired) },
    });

    // Reactivating makes it available again.
    const reactivated = await accountantApi.post(
      `/api/c/${company.id}/parties/${retired.id}/reactivate`,
    );
    expect(((await reactivated.json()) as Party).active).toBe(true);
    const accepted = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: voucher(retired.id),
    });
    expect(accepted.status()).toBe(201);
    expect(active.active).toBe(true);
  });
});
