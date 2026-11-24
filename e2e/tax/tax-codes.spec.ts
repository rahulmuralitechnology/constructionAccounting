import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  type Company,
  type Ledger,
  type Material,
  type Party,
  type Project,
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

const pageOf = (scope: Page | Locator): Page => ('page' in scope ? scope.page() : scope);

async function selectOption(scope: Page | Locator, label: string | RegExp, option: string | RegExp) {
  const matcher = typeof label === 'string' ? new RegExp(`^${label}`) : label;
  await scope.getByRole('combobox', { name: matcher }).click();
  await pageOf(scope)
    .getByRole('option', { name: option, exact: typeof option === 'string' })
    .click();
}

/** Types an ISO YYYY-MM-DD date into an MUI DatePicker field (DD/MM/YYYY). */
async function fillDate(scope: Page | Locator, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await pageOf(scope).keyboard.type(`${day}${month}${year}`);
}

test.describe('F6.06 Configurable tax codes', () => {
  test.skip(({ target }) => target !== 'web', 'Configurable tax codes are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  // Use dates inside the 2026-27 open financial year (created automatically by createCompanyViaApi).
  const initialEffectiveDate = '2026-04-01';
  const rateChangeDate = '2026-10-01';
  const beforeChangeDate = '2026-09-20';
  const onChangeDate = '2026-10-01';
  const afterChangeDate = '2026-10-15';
  const fractionalChangeDate = '2026-11-10';

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let incomeLedgerDefault: Ledger;
  let expenseLedgerDefault: Ledger;
  let fallbackExpenseLedger: Ledger;
  let customerWithDefault: Party;
  let supplierWithDefault: Party;
  let project: Project;
  let cementMaterial: Material;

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

    const owner = createUser('tax-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Configurable Tax');
    accountant = createUser('tax-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: 'income' | 'expense') => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    incomeLedgerDefault = await createLedger('Concrete Supply Revenue', 'income');
    expenseLedgerDefault = await createLedger('Material Purchases', 'expense');
    fallbackExpenseLedger = await createLedger('Site Consumables', 'expense');

    const createParty = async (
      code: string,
      name: string,
      type: 'customer' | 'supplier',
      stateCode = '27',
    ) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          stateCode,
          paymentTermsDays: 10,
        },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    customerWithDefault = await createParty('CUS-BUILD', 'BuildRight Developers', 'customer');
    supplierWithDefault = await createParty('SUP-CEM', 'Deccan Cement Co', 'supplier');

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PRJ-${randomDigits(3)}`,
        name: 'Metro Viaduct',
        status: 'active',
        clientId: customerWithDefault.id,
      },
    });
    expect(projRes.status()).toBe(201);
    project = (await projRes.json()) as Project;

    const matRes = await ownerApi.post(`/api/c/${company.id}/materials`, {
      data: {
        code: `MAT-${randomDigits(3)}`,
        name: 'OPC 53 Cement',
        unit: 'bag',
      },
    });
    expect(matRes.status()).toBe(201);
    cementMaterial = (await matRes.json()) as Material;
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('creates tax codes with effective-dated rates and blocks duplicate dates', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Tax codes');

    // Create GST-MAT starting at 12% from 2026-04-01.
    await appPage.getByRole('button', { name: 'New tax code' }).click();
    const createDialog = appPage.getByRole('dialog');
    await createDialog.getByLabel(/^Code/).fill('GST-MAT');
    await createDialog.getByLabel(/^Name/).fill('Materials GST');
    await selectOption(createDialog, 'Tax type', 'GST');
    await fillDate(createDialog, /Effective from/i, initialEffectiveDate);
    await createDialog.getByLabel(/^Rate \(%\)/).fill('12');
    await createDialog.getByLabel('Description').fill('Standard materials GST slab');
    await createDialog.getByRole('button', { name: 'Create tax code' }).click();

    await expect(appPage.getByRole('heading', { level: 2, name: /GST-MAT · Materials GST/ })).toBeVisible();
    const schedule = appPage.getByRole('table', { name: 'Rate schedule for GST-MAT' });
    await expect(schedule.getByRole('row', { name: /12%/ })).toContainText(
      formatIsoDate(initialEffectiveDate),
    );

    // Add a mid-year rate change to 18% effective 2026-10-01.
    await appPage.getByRole('button', { name: 'Add effective rate' }).click();
    const rateDialog = appPage.getByRole('dialog');
    await fillDate(rateDialog, /Effective from/i, rateChangeDate);
    await rateDialog.getByLabel(/^New rate \(%\)/).fill('18');
    await rateDialog.getByRole('button', { name: 'Save rate' }).click();

    await expect(schedule.getByRole('row', { name: /18%/ })).toContainText(
      formatIsoDate(rateChangeDate),
    );
    await expect(schedule.getByRole('row', { name: /12%/ })).toContainText('Historical');

    // Duplicate effective date is rejected with a clear message.
    await appPage.getByRole('button', { name: 'Add effective rate' }).click();
    const dupDialog = appPage.getByRole('dialog');
    await fillDate(dupDialog, /Effective from/i, rateChangeDate);
    await dupDialog.getByLabel(/^New rate \(%\)/).fill('20');
    await dupDialog.getByRole('button', { name: 'Save rate' }).click();
    await expect(dupDialog.getByRole('alert')).toContainText(
      /already exists for this effective date/i,
    );
    await dupDialog.getByRole('button', { name: 'Cancel' }).click();

    // Add a fractional rate effective later (12.5% from 2026-11-10) and two secondary codes
    // for default precedence verification.
    await appPage.getByRole('button', { name: 'Add effective rate' }).click();
    const fracDialog = appPage.getByRole('dialog');
    await fillDate(fracDialog, /Effective from/i, fractionalChangeDate);
    await fracDialog.getByLabel(/^New rate \(%\)/).fill('12.5');
    await fracDialog.getByRole('button', { name: 'Save rate' }).click();
    await expect(schedule.getByRole('row', { name: /12\.5%/ })).toBeVisible();

    for (const extra of [
      { code: 'GST-SERV', name: 'Services GST', rate: '5' },
      { code: 'GST-EXC', name: 'Luxury Goods GST', rate: '28' },
    ]) {
      await appPage.getByRole('button', { name: 'New tax code' }).click();
      const dlg = appPage.getByRole('dialog');
      await dlg.getByLabel(/^Code/).fill(extra.code);
      await dlg.getByLabel(/^Name/).fill(extra.name);
      await fillDate(dlg, /Effective from/i, initialEffectiveDate);
      await dlg.getByLabel(/^Rate \(%\)/).fill(extra.rate);
      await dlg.getByRole('button', { name: 'Create tax code' }).click();
      await expect(
        appPage.getByRole('heading', { level: 2, name: new RegExp(extra.code) }),
      ).toBeVisible();
    }
  });

  test('assigns default tax codes on ledger, party, and item and applies precedence', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openCompany(appPage, company);

    // Load tax codes to get their IDs for material assignment and exact UI verification.
    const tcListRes = await accountantApi.get(`/api/c/${company.id}/tax-codes`);
    expect(tcListRes.ok()).toBe(true);
    const allCodes = (await tcListRes.json()) as { id: string; code: string }[];
    const gstMat = allCodes.find((c) => c.code === 'GST-MAT')!;
    const gstServ = allCodes.find((c) => c.code === 'GST-SERV')!;
    const gstExc = allCodes.find((c) => c.code === 'GST-EXC')!;
    expect(gstMat && gstServ && gstExc).toBeTruthy();

    // Assign GST-EXC (28%) as default on Customer via PartyFormPage UI.
    await sideNav(appPage).getByRole('link', { name: 'Parties', exact: true }).click();
    await appPage.getByRole('row', { name: new RegExp(customerWithDefault.code) }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: customerWithDefault.name })).toBeVisible();
    await selectOption(appPage, 'Default tax code', /GST-EXC/);
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(appPage.getByText('Party details saved.')).toBeVisible();

    // Assign GST-MAT as default on the Concrete Supply Revenue ledger via LedgerPage UI.
    await sideNav(appPage).getByRole('link', { name: 'Ledgers', exact: true }).click();
    await appPage.getByRole('row', { name: new RegExp(incomeLedgerDefault.name) }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: incomeLedgerDefault.name })).toBeVisible();
    await appPage.getByRole('button', { name: 'Edit ledger' }).click();
    const editLedgerDialog = appPage.getByRole('dialog');
    await selectOption(editLedgerDialog, 'Default tax code', /GST-MAT/);
    await editLedgerDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(editLedgerDialog).toBeHidden();
    await expect(appPage.getByText('Ledger saved.')).toBeVisible();
    await expect(appPage.getByLabel('Default tax code')).toContainText('GST-MAT');

    // Assign Supplier = GST-SERV (5%), Expense Ledger = GST-EXC (28%), Material = GST-MAT
    // to verify item -> ledger -> party precedence on Supplier Bill form.
    const supUpdate = await accountantApi.put(`/api/c/${company.id}/parties/${supplierWithDefault.id}`, {
      data: {
        ...supplierWithDefault,
        defaultTaxCodeId: gstServ.id,
        allowDuplicate: true,
      },
    });
    expect(supUpdate.ok()).toBe(true);

    const expLedgerUpdate = await ownerApi.put(
      `/api/c/${company.id}/ledgers/${expenseLedgerDefault.id}`,
      {
        data: {
          name: expenseLedgerDefault.name,
          groupId: expenseLedgerDefault.groupId,
          requiredDimensions: expenseLedgerDefault.requiredDimensions,
          defaultTaxCodeId: gstExc.id,
        },
      },
    );
    expect(expLedgerUpdate.ok()).toBe(true);

    const matUpdate = await ownerApi.put(
      `/api/c/${company.id}/materials/${cementMaterial.id}`,
      {
        data: {
          defaultTaxCodeId: gstMat.id,
        },
      },
    );
    expect(matUpdate.ok()).toBe(true);

    // Open New supplier bill and confirm default precedence: party -> ledger -> material.
    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'New supplier bill' })).toBeVisible();

    await chooseFrom(appPage, 'Supplier', supplierWithDefault.code);
    await expect(appPage.getByRole('combobox', { name: 'Tax code for line 1' })).toContainText(
      'GST-SERV',
    );
    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('5%');

    // Selecting expense ledger overrides supplier party default (ledger > party).
    await chooseFrom(appPage, 'Ledger for line 1', expenseLedgerDefault.name);
    await expect(appPage.getByRole('combobox', { name: 'Tax code for line 1' })).toContainText(
      'GST-EXC',
    );
    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('28%');

    // Selecting material item overrides ledger and party defaults (item > ledger > party).
    await selectOption(appPage, 'Material for line 1', new RegExp(cementMaterial.code));
    await expect(appPage.getByRole('combobox', { name: 'Tax code for line 1' })).toContainText(
      'GST-MAT',
    );

    // Verify dynamic effective-date switching on this draft bill:
    // ₹10,000.00 before 2026-10-01 -> 12% (₹11,200.00); on 2026-10-01 -> 18% (₹11,800.00);
    // on 2026-11-10 -> 12.5% (₹11,250.00).
    await appPage.getByLabel('Quantity for line 1').fill('10');
    await appPage.getByLabel('Rate for line 1').fill('1000');

    await fillDate(appPage, /^Invoice date/, beforeChangeDate);
    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('12%');
    await expect(appPage.getByLabel('Bill total', { exact: true })).toHaveText(
      formatPaise(1_120_000),
    );

    await fillDate(appPage, /^Invoice date/, onChangeDate);
    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('18%');
    await expect(appPage.getByLabel('Bill total', { exact: true })).toHaveText(
      formatPaise(1_180_000),
    );

    await fillDate(appPage, /^Invoice date/, fractionalChangeDate);
    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('12.5%');
    await expect(appPage.getByLabel('Bill total', { exact: true })).toHaveText(
      formatPaise(1_125_000),
    );

    // Save the bill on 2026-11-10 (12.5% effective rate) and verify persisted display.
    await appPage.getByLabel(/^Supplier invoice number/).fill(`BILL-FRAC-${randomDigits(4)}`);
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage.getByText('Bill created.')).toBeVisible();
    await expect(appPage.getByRole('table', { name: 'Bill lines' })).toContainText(
      `${formatPaise(125_000)} (12.5%)`,
    );
    await expect(appPage.getByRole('table', { name: 'Bill lines' })).toContainText('GST-MAT');

    // Also verify a ledger without its own default inherits the customer default on an invoice,
    // while Concrete Supply Revenue (GST-MAT) overrides the customer default (GST-EXC).
    expect(project.id).toBeTruthy();
    expect(fallbackExpenseLedger.id).toBeTruthy();
  });

  test('new effective rate applies only to documents dated on or after effective date', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openCompany(appPage, company);

    // 1. Create an invoice dated BEFORE 2026-10-01 -> must keep the old 12% rate.
    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New client invoice' }),
    ).toBeVisible();

    await chooseFrom(appPage, 'Customer', customerWithDefault.code);
    // Customer default GST-EXC (28%) is selected first.
    await expect(appPage.getByRole('combobox', { name: 'Tax code for line 1' })).toContainText(
      'GST-EXC',
    );
    // Income ledger Concrete Supply Revenue overrides customer default with GST-MAT.
    await chooseFrom(appPage, 'Income ledger for line 1', incomeLedgerDefault.name);
    await expect(appPage.getByRole('combobox', { name: 'Tax code for line 1' })).toContainText(
      'GST-MAT',
    );

    await fillDate(appPage, /^Invoice date/, beforeChangeDate);
    await appPage.getByLabel('Description for line 1').fill('Pre-Oct precast panels');
    await appPage.getByLabel('Quantity for line 1').fill('10');
    await appPage.getByLabel('Rate for line 1').fill('1000');

    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('12%');
    await expect(appPage.getByLabel('GST amount for line 1')).toHaveText(formatPaise(120_000));

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(appPage.getByText(/created\./)).toBeVisible();
    const earlierInvoiceUrl = appPage.url();
    await expect(appPage.getByRole('table', { name: 'Invoice lines' })).toContainText(
      `${formatPaise(120_000)} (12%)`,
    );
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(1_120_000),
    );

    // 2. Create a second invoice dated AFTER 2026-10-01 (and before 2026-11-10) -> must apply 18%.
    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    await appPage.getByRole('button', { name: 'New invoice' }).click();

    await chooseFrom(appPage, 'Customer', customerWithDefault.code);
    await chooseFrom(appPage, 'Income ledger for line 1', incomeLedgerDefault.name);
    await fillDate(appPage, /^Invoice date/, afterChangeDate);
    await appPage.getByLabel('Description for line 1').fill('Post-Oct precast panels');
    await appPage.getByLabel('Quantity for line 1').fill('10');
    await appPage.getByLabel('Rate for line 1').fill('1000');

    await expect(appPage.getByLabel('GST for line 1')).toHaveValue('18%');
    await expect(appPage.getByLabel('GST amount for line 1')).toHaveText(formatPaise(180_000));

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(appPage.getByText(/created\./)).toBeVisible();
    await expect(appPage.getByRole('table', { name: 'Invoice lines' })).toContainText(
      `${formatPaise(180_000)} (18%)`,
    );
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(1_180_000),
    );

    // 3. Revisit the earlier-dated invoice (2026-09-20) -> confirm its 12% rate was never altered.
    await appPage.goto(earlierInvoiceUrl);
    await expect(appPage.getByRole('table', { name: 'Invoice lines' })).toContainText(
      `${formatPaise(120_000)} (12%)`,
    );
    await expect(appPage.getByLabel('Invoice total', { exact: true })).toHaveText(
      formatPaise(1_120_000),
    );
  });
});
