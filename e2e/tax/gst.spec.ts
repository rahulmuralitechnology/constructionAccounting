import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  gstinCheckCharacter,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type OfficeExpense,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const pageOf = (scope: Page | Locator): Page => ('page' in scope ? scope.page() : scope);

function buildValidGstin(stateCode: string, panCore: string): string {
  const first14 = `${stateCode}${panCore}1Z`;
  return first14 + gstinCheckCharacter(first14);
}

function corruptGstinChecksum(validGstin: string): string {
  const last = validGstin.slice(-1);
  const replacement = last === 'Z' ? 'A' : 'Z';
  return `${validGstin.slice(0, 14)}${replacement}`;
}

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

/** Scrolls an MUI DataGrid horizontally to reveal rightmost virtualized columns. */
async function scrollGridRight(grid: Locator) {
  const scroller = grid.locator('.MuiDataGrid-virtualScroller');
  await expect(scroller).toBeVisible();
  await scroller.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
}

test.describe('F6.07 GST details', () => {
  test.skip(({ target }) => target !== 'web', 'GST details are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const docDate = '2026-10-15';

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let incomeLedger: Ledger;
  let subcontractLedger: Ledger;
  let expenseLedger: Ledger;

  let mhCustomer: Party;
  let kaCustomer: Party;
  let kaSupplier: Party;
  let mhVendor: Party;

  let mhCustomerGstin: string;
  let kaCustomerGstin: string;
  let kaSupplierGstin: string;
  let mhVendorGstin: string;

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

    const owner = createUser('gst-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'GST Details');

    accountant = createUser('gst-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (name: string, nature: 'income' | 'expense') => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    incomeLedger = await createLedger('Contract Billing Revenue', 'income');
    subcontractLedger = await createLedger('Site Subcontracting', 'expense');
    expenseLedger = await createLedger('Office Utilities', 'expense');

    mhCustomerGstin = buildValidGstin('27', 'AABCM1234K');
    kaCustomerGstin = buildValidGstin('29', 'AABCK5678M');
    kaSupplierGstin = buildValidGstin('29', 'AADCS9012P');
    mhVendorGstin = buildValidGstin('27', 'AAFCV3456R');

    const createParty = async (
      code: string,
      name: string,
      type: 'customer' | 'supplier',
      stateCode: string,
      gstin: string,
    ) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: {
          ...EMPTY_PARTY,
          code,
          name,
          type,
          stateCode,
          gstin,
          paymentTermsDays: 10,
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };

    mhCustomer = await createParty(
      `CUS-MH-${randomDigits(3)}`,
      'Sahyadri Infra Developers',
      'customer',
      '27',
      mhCustomerGstin,
    );
    kaCustomer = await createParty(
      `CUS-KA-${randomDigits(3)}`,
      'Bengaluru Metro Infra Pvt Ltd',
      'customer',
      '29',
      kaCustomerGstin,
    );
    kaSupplier = await createParty(
      `SUP-KA-${randomDigits(3)}`,
      'Deccan Fleet Rentals LLP',
      'supplier',
      '29',
      kaSupplierGstin,
    );
    mhVendor = await createParty(
      `VEN-MH-${randomDigits(3)}`,
      'Pune Hospitality Services',
      'supplier',
      '27',
      mhVendorGstin,
    );
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('intra-state invoice splits CGST/SGST and inter-state invoice charges IGST with GSTIN & place of supply', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Client invoices');

    // 1. Intra-state invoice (Maharashtra 27 -> Maharashtra 27): 18% GST on ₹1,00,000 -> ₹9,000 CGST + ₹9,000 SGST.
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New client invoice' }),
    ).toBeVisible();

    await chooseFrom(appPage, 'Customer', mhCustomer.code);
    await expect(appPage.getByLabel('Customer GSTIN')).toHaveValue(mhCustomerGstin);
    await expect(appPage.getByRole('combobox', { name: /^Place of supply/ })).toContainText(
      'Maharashtra',
    );
    await expect(appPage.getByLabel('Supply type')).toHaveText('Intra-state (CGST + SGST)');

    // Invalid GSTIN check character is rejected before save.
    await appPage.getByLabel('Customer GSTIN').fill(corruptGstinChecksum(mhCustomerGstin));
    await fillDate(appPage, /^Invoice date/, docDate);
    await appPage.getByLabel('Description for line 1').fill('RCC retaining wall package');
    await chooseFrom(appPage, 'Income ledger for line 1', incomeLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('100');
    await appPage.getByLabel('Rate for line 1').fill('1000');
    await selectOption(appPage, 'GST for line 1', '18%');

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(appPage.getByText(/GSTIN check digit is invalid/i)).toBeVisible();

    // Restore valid GSTIN and verify live CGST/SGST split in InvoiceTotals.
    await appPage.getByLabel('Customer GSTIN').fill(mhCustomerGstin);
    const liveInvoiceTotals = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(liveInvoiceTotals.getByLabel('Amount before GST')).toHaveText(
      formatPaise(10_000_000),
    );
    await expect(liveInvoiceTotals.getByLabel('CGST')).toHaveText(formatPaise(900_000));
    await expect(liveInvoiceTotals.getByLabel('SGST')).toHaveText(formatPaise(900_000));
    await expect(liveInvoiceTotals.getByLabel('IGST')).toHaveCount(0);
    await expect(liveInvoiceTotals.getByLabel('Total GST')).toHaveText(formatPaise(1_800_000));
    await expect(liveInvoiceTotals.getByLabel('Invoice total')).toHaveText(
      formatPaise(11_800_000),
    );

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Invoice INV-\d+$/ }),
    ).toBeVisible();

    await expect(appPage.getByLabel('Supply type').first()).toHaveText('Intra-state (CGST + SGST)');
    await expect(appPage.getByLabel('Company GSTIN')).toHaveText(company.gstin);
    await expect(appPage.getByLabel('Customer GSTIN')).toHaveText(mhCustomerGstin);
    await expect(appPage.getByLabel('Place of supply')).toHaveText('Maharashtra');
    await expect(appPage.getByLabel('Taxable value')).toHaveText(formatPaise(10_000_000));

    const savedIntraTotals = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(savedIntraTotals.getByLabel('CGST')).toHaveText(formatPaise(900_000));
    await expect(savedIntraTotals.getByLabel('SGST')).toHaveText(formatPaise(900_000));
    await expect(savedIntraTotals.getByLabel('IGST')).toHaveCount(0);
    await expect(savedIntraTotals.getByLabel('Invoice total')).toHaveText(formatPaise(11_800_000));

    const intraId = appPage.url().split('/').at(-1)!;
    const intraApiRes = await accountantApi.get(`/api/c/${company.id}/invoices/${intraId}`);
    expect(intraApiRes.ok()).toBe(true);
    const intraJson = (await intraApiRes.json()) as Invoice;
    expect(intraJson.interState).toBe(false);
    expect(intraJson.customerGstin).toBe(mhCustomerGstin);
    expect(intraJson.placeOfSupply).toBe('27');
    expect(intraJson.subtotalPaise).toBe(10_000_000);
    expect(intraJson.cgstPaise).toBe(900_000);
    expect(intraJson.sgstPaise).toBe(900_000);
    expect(intraJson.igstPaise).toBe(0);

    // 2. Inter-state invoice (Maharashtra 27 -> Karnataka 29): 18% GST on ₹1,00,000 -> ₹18,000 IGST.
    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    await appPage.getByRole('button', { name: 'New invoice' }).click();

    await chooseFrom(appPage, 'Customer', kaCustomer.code);
    await expect(appPage.getByLabel('Customer GSTIN')).toHaveValue(kaCustomerGstin);
    await expect(appPage.getByRole('combobox', { name: /^Place of supply/ })).toContainText(
      'Karnataka',
    );
    await expect(appPage.getByLabel('Supply type')).toHaveText('Inter-state (IGST)');

    await fillDate(appPage, /^Invoice date/, docDate);
    await appPage.getByLabel('Description for line 1').fill('Precast girder supply');
    await chooseFrom(appPage, 'Income ledger for line 1', incomeLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('100');
    await appPage.getByLabel('Rate for line 1').fill('1000');
    await selectOption(appPage, 'GST for line 1', '18%');

    const liveInterTotals = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(liveInterTotals.getByLabel('Amount before GST')).toHaveText(
      formatPaise(10_000_000),
    );
    await expect(liveInterTotals.getByLabel('IGST')).toHaveText(formatPaise(1_800_000));
    await expect(liveInterTotals.getByLabel('CGST')).toHaveCount(0);
    await expect(liveInterTotals.getByLabel('SGST')).toHaveCount(0);
    await expect(liveInterTotals.getByLabel('Total GST')).toHaveText(formatPaise(1_800_000));
    await expect(liveInterTotals.getByLabel('Invoice total')).toHaveText(
      formatPaise(11_800_000),
    );

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Invoice INV-\d+$/ }),
    ).toBeVisible();

    await expect(appPage.getByLabel('Supply type').first()).toHaveText('Inter-state (IGST)');
    await expect(appPage.getByLabel('Customer GSTIN')).toHaveText(kaCustomerGstin);
    await expect(appPage.getByLabel('Place of supply')).toHaveText('Karnataka');
    await expect(appPage.getByLabel('Taxable value')).toHaveText(formatPaise(10_000_000));

    const savedInterTotals = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(savedInterTotals.getByLabel('IGST')).toHaveText(formatPaise(1_800_000));
    await expect(savedInterTotals.getByLabel('CGST')).toHaveCount(0);
    await expect(savedInterTotals.getByLabel('SGST')).toHaveCount(0);
    await expect(savedInterTotals.getByLabel('Invoice total')).toHaveText(formatPaise(11_800_000));

    const interId = appPage.url().split('/').at(-1)!;
    const interApiRes = await accountantApi.get(`/api/c/${company.id}/invoices/${interId}`);
    expect(interApiRes.ok()).toBe(true);
    const interJson = (await interApiRes.json()) as Invoice;
    expect(interJson.interState).toBe(true);
    expect(interJson.customerGstin).toBe(kaCustomerGstin);
    expect(interJson.placeOfSupply).toBe('29');
    expect(interJson.cgstPaise).toBe(0);
    expect(interJson.sgstPaise).toBe(0);
    expect(interJson.igstPaise).toBe(1_800_000);

    // Register displays GST type per invoice row.
    await sideNav(appPage).getByRole('link', { name: 'Client invoices', exact: true }).click();
    const invoiceGrid = appPage.getByRole('grid', { name: 'Invoices' });
    await scrollGridRight(invoiceGrid);
    await expect(invoiceGrid.locator(`[data-id="${intraId}"]`)).toContainText('CGST/SGST');
    await expect(invoiceGrid.locator(`[data-id="${interId}"]`)).toContainText('IGST');
  });

  test('flags ineligible input tax on supplier bills and office expenses alongside GST splits', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Supplier bills');

    // 1. Inter-state supplier bill (Karnataka 29) marked Ineligible ITC.
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();

    await chooseFrom(appPage, 'Supplier', kaSupplier.code);
    await expect(appPage.getByLabel('Supplier GSTIN')).toHaveValue(kaSupplierGstin);
    await expect(appPage.getByRole('combobox', { name: /^Place of supply/ })).toContainText(
      'Karnataka',
    );
    await expect(appPage.getByLabel('Supply type')).toHaveText('Inter-state (IGST)');

    const blockedBillNo = `BILL-BLK-${randomDigits(4)}`;
    await appPage.getByLabel(/^Supplier invoice number/).fill(blockedBillNo);
    await fillDate(appPage, /^Invoice date/, docDate);
    await appPage.getByLabel('Description for line 1').fill('Passenger van hire');
    await chooseFrom(appPage, 'Ledger for line 1', subcontractLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('50000');
    await selectOption(appPage, 'GST for line 1', '18%');

    // Verify invalid Supplier GSTIN is rejected before saving.
    await appPage.getByLabel('Supplier GSTIN').fill(corruptGstinChecksum(kaSupplierGstin));
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage.getByText(/GSTIN check digit is invalid/i)).toBeVisible();
    await appPage.getByLabel('Supplier GSTIN').fill(kaSupplierGstin);

    // Uncheck Input tax (ITC) eligible -> reveals warning alert, reason field, and Ineligible ITC chip.
    await appPage.getByRole('checkbox', { name: 'Input tax (ITC) eligible' }).uncheck();
    await expect(appPage.getByLabel('Ineligible input tax notice')).toBeVisible();
    await appPage
      .getByLabel('Ineligible ITC reason')
      .fill('Section 17(5) blocked credit — motor vehicle hire');

    const liveBillTotals = appPage.getByRole('region', { name: 'Bill totals' });
    await expect(liveBillTotals.getByLabel('Input tax status')).toHaveText('Ineligible ITC');
    await expect(liveBillTotals.getByLabel('Amount before GST')).toHaveText(
      formatPaise(5_000_000),
    );
    await expect(liveBillTotals.getByLabel('IGST')).toHaveText(formatPaise(900_000));
    await expect(liveBillTotals.getByLabel('CGST')).toHaveCount(0);
    await expect(liveBillTotals.getByLabel('Bill total')).toHaveText(formatPaise(5_900_000));

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage.getByText('Bill created.')).toBeVisible();

    await expect(appPage.getByLabel('Supply type').first()).toHaveText('Inter-state (IGST)');
    await expect(appPage.getByLabel('Input tax eligibility')).toHaveText('Ineligible ITC');
    await expect(appPage.getByLabel('Ineligible input tax')).toContainText(formatPaise(900_000));
    await expect(appPage.getByLabel('Ineligible input tax')).toContainText(
      'Section 17(5) blocked credit — motor vehicle hire',
    );
    await expect(appPage.getByLabel('Supplier GSTIN')).toHaveText(kaSupplierGstin);
    await expect(appPage.getByLabel('Place of supply')).toHaveText('Karnataka');
    await expect(appPage.getByLabel('Taxable value')).toHaveText(formatPaise(5_000_000));

    const blockedBillId = appPage.url().split('/').at(-1)!;
    const blockedBillRes = await accountantApi.get(`/api/c/${company.id}/bills/${blockedBillId}`);
    expect(blockedBillRes.ok()).toBe(true);
    const blockedBillJson = (await blockedBillRes.json()) as Bill;
    expect(blockedBillJson.interState).toBe(true);
    expect(blockedBillJson.supplierGstin).toBe(kaSupplierGstin);
    expect(blockedBillJson.placeOfSupply).toBe('29');
    expect(blockedBillJson.cgstPaise).toBe(0);
    expect(blockedBillJson.sgstPaise).toBe(0);
    expect(blockedBillJson.igstPaise).toBe(900_000);
    expect(blockedBillJson.inputTaxEligible).toBe(false);
    expect(blockedBillJson.inputTaxIneligibleReason).toBe(
      'Section 17(5) blocked credit — motor vehicle hire',
    );

    // 2. Intra-state supplier bill left eligible -> confirm Eligible ITC badge and CGST/SGST split,
    //    plus draft edit toggle to Ineligible ITC and back.
    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    await appPage.getByRole('button', { name: 'New bill' }).click();

    await chooseFrom(appPage, 'Supplier', mhVendor.code);
    await expect(appPage.getByLabel('Supplier GSTIN')).toHaveValue(mhVendorGstin);
    await expect(appPage.getByLabel('Supply type')).toHaveText('Intra-state (CGST + SGST)');
    const eligibleBillNo = `BILL-ELG-${randomDigits(4)}`;
    await appPage.getByLabel(/^Supplier invoice number/).fill(eligibleBillNo);
    await fillDate(appPage, /^Invoice date/, docDate);
    await appPage.getByLabel('Description for line 1').fill('Scaffolding rental');
    await chooseFrom(appPage, 'Ledger for line 1', subcontractLedger.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('20000');
    await selectOption(appPage, 'GST for line 1', '18%');

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(`^Bill ${eligibleBillNo}$`) }),
    ).toBeVisible();
    const eligibleBillId = appPage.url().split('/').at(-1)!;
    await expect(appPage.getByLabel('Input tax eligibility')).toHaveText('Eligible ITC');
    await expect(appPage.getByRole('region', { name: 'Bill totals' }).getByLabel('CGST')).toHaveText(
      formatPaise(180_000),
    );
    await expect(appPage.getByRole('region', { name: 'Bill totals' }).getByLabel('SGST')).toHaveText(
      formatPaise(180_000),
    );

    // Edit draft bill and verify toggling ITC eligibility updates state and reverts cleanly.
    await appPage.getByRole('button', { name: 'Edit bill' }).click();
    await appPage.getByRole('checkbox', { name: 'Input tax (ITC) eligible' }).uncheck();
    await appPage.getByLabel('Ineligible ITC reason').fill('Missing tax invoice copy');
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(`^Bill ${eligibleBillNo}$`) }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Input tax eligibility')).toHaveText('Ineligible ITC');

    await appPage.getByRole('button', { name: 'Edit bill' }).click();
    await appPage.getByRole('checkbox', { name: 'Input tax (ITC) eligible' }).check();
    await appPage.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: new RegExp(`^Bill ${eligibleBillNo}$`) }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Input tax eligibility')).toHaveText('Eligible ITC');

    // Supplier bills register distinguishes Ineligible ITC vs Eligible ITC rows.
    await sideNav(appPage).getByRole('link', { name: 'Supplier bills', exact: true }).click();
    const billGrid = appPage.getByRole('grid', { name: 'Bills' });
    await scrollGridRight(billGrid);
    await expect(billGrid.locator(`[data-id="${blockedBillId}"]`)).toContainText('Ineligible ITC');
    await expect(billGrid.locator(`[data-id="${eligibleBillId}"]`)).toContainText('Eligible ITC');

    // 3. Office expense (Intra-state MH 27) marked Ineligible ITC + eligible control expense.
    await sideNav(appPage).getByRole('link', { name: 'Office expenses', exact: true }).click();
    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New office expense' }),
    ).toBeVisible();

    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: expenseLedger.name }).click();
    await chooseFrom(appPage, 'Supplier or party', mhVendor.code);

    await expect(appPage.getByLabel('Vendor GSTIN')).toHaveValue(mhVendorGstin);
    await expect(appPage.getByRole('combobox', { name: /^Place of supply/ })).toContainText(
      'Maharashtra',
    );

    await fillDate(appPage, /^Expense date/, docDate);
    await appPage.getByLabel(/^Description/).fill('Team lunch catering');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('10000');
    await selectOption(appPage, 'GST rate', '18%');

    // Live totals display CGST ₹900 + SGST ₹900 (no IGST).
    await expect(appPage.getByLabel('Base amount')).toHaveText(formatPaise(1_000_000));
    await expect(appPage.getByLabel('CGST')).toHaveText(formatPaise(90_000));
    await expect(appPage.getByLabel('SGST')).toHaveText(formatPaise(90_000));
    await expect(appPage.getByLabel('IGST')).toHaveCount(0);
    await expect(appPage.getByLabel('Expense total')).toHaveText(formatPaise(1_180_000));

    // Uncheck Input tax (ITC) eligible and enter reason.
    await appPage.getByRole('checkbox', { name: 'Input tax (ITC) eligible' }).uncheck();
    await expect(appPage.getByLabel('Input tax status')).toHaveText('Ineligible ITC');
    await appPage.getByLabel('Ineligible ITC reason').fill('Section 17(5) food and beverages');

    await appPage.getByRole('button', { name: 'Save expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-\d+$/ }),
    ).toBeVisible();

    await expect(appPage.getByLabel('Supply type').first()).toHaveText('Intra-state (CGST + SGST)');
    await expect(appPage.getByLabel('Input tax eligibility')).toHaveText('Ineligible ITC');
    await expect(appPage.getByLabel('Ineligible input tax')).toContainText(formatPaise(180_000));
    await expect(appPage.getByLabel('Ineligible input tax')).toContainText(
      'Section 17(5) food and beverages',
    );
    await expect(appPage.getByLabel('Vendor GSTIN')).toHaveText(mhVendorGstin);
    await expect(appPage.getByLabel('Place of supply')).toHaveText('Maharashtra');
    await expect(appPage.getByLabel('Taxable value')).toHaveText(formatPaise(1_000_000));
    await expect(appPage.getByRole('table', { name: 'Expense details' })).toContainText(
      `CGST ${formatPaise(90_000)} · SGST ${formatPaise(90_000)}`,
    );

    const blockedExpId = appPage.url().split('/').at(-1)!;
    const blockedExpRes = await accountantApi.get(
      `/api/c/${company.id}/expenses/${blockedExpId}`,
    );
    expect(blockedExpRes.ok()).toBe(true);
    const blockedExpJson = (await blockedExpRes.json()) as OfficeExpense;
    expect(blockedExpJson.interState).toBe(false);
    expect(blockedExpJson.vendorGstin).toBe(mhVendorGstin);
    expect(blockedExpJson.placeOfSupply).toBe('27');
    expect(blockedExpJson.cgstPaise).toBe(90_000);
    expect(blockedExpJson.sgstPaise).toBe(90_000);
    expect(blockedExpJson.igstPaise).toBe(0);
    expect(blockedExpJson.inputTaxEligible).toBe(false);
    expect(blockedExpJson.inputTaxIneligibleReason).toBe('Section 17(5) food and beverages');

    // Control eligible office expense (Inter-state KA 29).
    await sideNav(appPage).getByRole('link', { name: 'Office expenses', exact: true }).click();
    await appPage.getByRole('button', { name: 'New office expense' }).click();
    await appPage.getByRole('combobox', { name: /^Category/ }).click();
    await appPage.getByRole('option', { name: 'Electricity', exact: true }).click();
    await appPage.getByRole('combobox', { name: /^Expense ledger/ }).click();
    await appPage.getByRole('option', { name: expenseLedger.name }).click();
    await chooseFrom(appPage, 'Supplier or party', kaSupplier.code);
    await fillDate(appPage, /^Expense date/, docDate);
    await appPage.getByLabel(/^Description/).fill('Site office broadband link');
    await appPage.getByLabel(/^Amount \(₹\)/).fill('5000');
    await selectOption(appPage, 'GST rate', '18%');
    await expect(appPage.getByLabel('IGST')).toHaveText(formatPaise(90_000));
    await appPage.getByRole('button', { name: 'Save expense' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Office expense EXP-\d+$/ }),
    ).toBeVisible();
    const eligibleExpId = appPage.url().split('/').at(-1)!;
    await expect(appPage.getByLabel('Input tax eligibility')).toHaveText('Eligible ITC');

    // Register displays Ineligible ITC vs Eligible ITC per expense row.
    await sideNav(appPage).getByRole('link', { name: 'Office expenses', exact: true }).click();
    const expGrid = appPage.getByRole('grid', { name: 'Office expenses' });
    await scrollGridRight(expGrid);
    await expect(expGrid.locator(`[data-id="${blockedExpId}"]`)).toContainText('Ineligible ITC');
    await expect(expGrid.locator(`[data-id="${eligibleExpId}"]`)).toContainText('Eligible ITC');
  });
});
