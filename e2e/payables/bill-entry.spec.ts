import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatFileSize,
  formatIsoDate,
  formatPaise,
  type Bill,
  type Company,
  type DimensionValue,
  type Ledger,
  type Party,
  type Project,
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

/** Types a date into an MUI date field, section by section (DD/MM/YYYY). */
async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

async function expectDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  const sections = page.getByRole('group', { name: label }).getByRole('spinbutton');
  await expect(sections.nth(0)).toHaveText(day!);
  await expect(sections.nth(1)).toHaveText(month!);
  await expect(sections.nth(2)).toHaveText(year!);
}

async function selectOption(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await page.getByRole('option', { name: option }).click();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));

const invoiceCopy = {
  name: 'UTC-0417 invoice.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n% Tax invoice UTC/2026/0417, cement and steel\n%%EOF\n'),
};

test.describe('F2.07 Supplier bill entry', () => {
  test.skip(({ target }) => target !== 'web', 'Bill entry is verified in the web app.');

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let supplier: Party;
  let customer: Party;
  let project: Project;
  let site: DimensionValue;
  const ledgers: Record<string, Ledger> = {};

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
    ownerApi = await login(createUser('bill-owner', { owner: true }));
    company = await createCompanyViaApi(ownerApi, 'Supplier bills');
    accountant = createUser('bill-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    accountantApi = await login(accountant);

    for (const [key, name] of [
      ['cement', 'Cement purchases'],
      ['steel', 'Steel purchases'],
    ] as const) {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature: 'expense' },
      });
      expect(response.status()).toBe(201);
      ledgers[key] = (await response.json()) as Ledger;
    }
    const projectResponse = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: 'WKD-T2', name: 'Wakad Tower 2' },
    });
    expect(projectResponse.status()).toBe(201);
    project = (await projectResponse.json()) as Project;
    const siteResponse = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: 'WKD', name: 'Wakad site' },
    });
    expect(siteResponse.status()).toBe(201);
    site = (await siteResponse.json()) as DimensionValue;

    const party = async (code: string, name: string, type: string, terms: number | null) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type, paymentTermsDays: terms },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    supplier = await party('SUP-UTC', 'UltraTech Cement Traders', 'supplier', 30);
    customer = await party('CUS-01', 'Shree Developers', 'customer', null);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('a bill with several lines totals amount and GST, takes its due date from payment terms, and keeps the invoice copy', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await appPage
      .getByRole('list', { name: 'Your companies' })
      .getByRole('button', { name: company.legalName })
      .click();
    await appPage
      .getByRole('navigation', { name: 'Side navigation' })
      .getByRole('link', { name: 'Supplier bills' })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Supplier bills' })).toBeVisible();
    await appPage.getByRole('button', { name: 'New bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New supplier bill' }),
    ).toBeVisible();

    // Customers are not offered as suppliers.
    await appPage.getByRole('combobox', { name: /^Supplier/ }).fill('Shree');
    await expect(appPage.getByRole('option', { name: /Shree Developers/ })).toHaveCount(0);
    await appPage.keyboard.press('Escape');

    // The due date follows the supplier's 30-day terms, including when the invoice date changes.
    await chooseFrom(appPage, 'Supplier', 'UltraTech');
    await appPage.getByLabel('Supplier invoice number').fill('UTC/2026/0417');
    await fillDate(appPage, /^Invoice date/, '2026-10-01');
    await expectDate(appPage, /^Due date/, '2026-10-31');
    await expect(
      appPage.getByText(`30 days from the invoice date, from ${supplier.name}'s payment terms.`),
    ).toBeVisible();
    await fillDate(appPage, /^Invoice date/, '2026-10-15');
    await expectDate(appPage, /^Due date/, '2026-11-14');

    // Cement: 100 bags × ₹380 at 28% GST, for the Wakad site.
    await appPage.getByLabel('Description for line 1').fill('OPC 53 grade cement, 50 kg bags');
    await chooseFrom(appPage, 'Ledger for line 1', ledgers.cement!.name);
    await appPage.getByLabel('Quantity for line 1').fill('100');
    await appPage.getByLabel('Rate for line 1').fill('380');
    await selectOption(appPage, 'GST for line 1', '28%');
    await selectOption(appPage, 'Site for line 1', /Wakad site/);
    await expect(appPage.getByLabel('Amount for line 1')).toHaveText(money(38_000));

    // Steel: 2.5 tonnes × ₹62,000 at 18% GST, for Wakad Tower 2.
    await appPage.getByRole('button', { name: 'Add line' }).click();
    await appPage.getByLabel('Description for line 2').fill('TMT steel bars 12 mm (tonnes)');
    await chooseFrom(appPage, 'Ledger for line 2', ledgers.steel!.name);
    await appPage.getByLabel('Quantity for line 2').fill('2.5');
    await appPage.getByLabel('Rate for line 2').fill('62000');
    await selectOption(appPage, 'Project for line 2', /Wakad Tower 2/);
    await expect(appPage.getByLabel('Amount for line 2')).toHaveText(money(155_000));

    const totals = appPage.getByRole('region', { name: 'Bill totals' });
    await expect(totals.getByLabel('Amount before GST')).toHaveText(money(193_000));
    await expect(totals.getByLabel('GST', { exact: true })).toHaveText(money(38_540));
    await expect(totals.getByLabel('Bill total')).toHaveText(money(231_540));

    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Bill UTC/2026/0417' }),
    ).toBeVisible();
    await expect(appPage.getByText('Bill created.')).toBeVisible();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Supplier', { exact: true })).toHaveText(
      'SUP-UTC · UltraTech Cement Traders',
    );
    await expect(appPage.getByLabel('Invoice date', { exact: true })).toHaveText(
      formatIsoDate('2026-10-15'),
    );
    await expect(appPage.getByLabel('Due date', { exact: true })).toHaveText(
      formatIsoDate('2026-11-14'),
    );
    const lines = appPage.getByRole('table', { name: 'Bill lines' });
    await expect(lines.getByRole('row')).toHaveCount(3);
    await expect(lines.getByRole('row', { name: /OPC 53/ })).toContainText(
      `${money(10_640)} (28%)`,
    );
    await expect(lines.getByRole('row', { name: /TMT steel/ })).toContainText('2.5');
    await expect(lines.getByRole('row', { name: /TMT steel/ })).toContainText(
      `${money(27_900)} (18%)`,
    );
    const savedTotals = appPage.getByRole('region', { name: 'Bill totals' });
    await expect(savedTotals.getByLabel('GST', { exact: true })).toHaveText(money(38_540));
    await expect(savedTotals.getByLabel('Bill total')).toHaveText(money(231_540));

    // The server stored the same totals and the project and site of each line.
    const billId = appPage.url().split('/').pop()!;
    const stored = (await (
      await accountantApi.get(`/api/c/${company.id}/bills/${billId}`)
    ).json()) as Bill;
    expect(stored).toMatchObject({
      subtotalPaise: rupees(193_000),
      taxPaise: rupees(38_540),
      totalPaise: rupees(231_540),
      dueDate: '2026-11-14',
    });
    expect(stored.lines.map((line) => [line.siteId, line.projectId])).toEqual([
      [site.id, null],
      [null, project.id],
    ]);

    // The supplier's invoice copy is attached to the bill and can be downloaded again.
    const attachments = appPage.getByRole('region', { name: 'Attachments' });
    const table = attachments.getByRole('table', { name: 'Bill attachments' });
    await expect(table).toContainText('No documents yet.');
    await expect(attachments.getByRole('combobox', { name: /^Document type/ })).toHaveText(
      'Invoice copy',
    );
    await attachments.getByLabel('Document file').setInputFiles(invoiceCopy);
    await attachments.getByRole('button', { name: 'Upload document' }).click();
    await expect(attachments.getByRole('alert')).toHaveText(`${invoiceCopy.name} uploaded.`);
    const row = table.getByRole('row', { name: new RegExp(invoiceCopy.name) });
    await expect(row).toContainText('Invoice copy');
    await expect(row).toContainText(formatFileSize(invoiceCopy.buffer.length));
    await expect(
      appPage
        .getByRole('list', { name: 'History' })
        .getByRole('listitem')
        .filter({ hasText: `Attached ${invoiceCopy.name}` }),
    ).toBeVisible();

    const downloading = appPage.waitForEvent('download');
    await table.getByRole('button', { name: `Download ${invoiceCopy.name}` }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(invoiceCopy.name);
    expect(await readFile(await download.path())).toEqual(invoiceCopy.buffer);

    // The bill is listed with its totals.
    await appPage.getByRole('button', { name: 'All bills' }).click();
    const listed = appPage
      .getByRole('grid', { name: 'Bills' })
      .getByRole('row', { name: /UTC\/2026\/0417/ });
    await expect(listed).toContainText('UltraTech Cement Traders');
    await expect(listed).toContainText(money(231_540));
  });

  test('the server checks the supplier and computes the totals itself', async () => {
    const bill = (partyId: string) => ({
      partyId,
      supplierInvoiceNumber: `INV-${randomDigits(5)}`,
      invoiceDate: '2026-10-01',
      dueDate: '2026-10-31',
      narration: '',
      lines: [
        {
          description: 'River sand (brass)',
          ledgerId: ledgers.cement!.id,
          quantityMilli: 3_000,
          ratePaise: rupees(4_500),
          taxRate: 5,
          // Totals sent by a client are ignored.
          amountPaise: 1,
        },
      ],
      totalPaise: 1,
    });

    const forCustomer = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: bill(customer.id),
    });
    expect(forCustomer.status()).toBe(400);
    expect(await forCustomer.json()).toMatchObject({
      fieldErrors: { partyId: 'Bills are entered for suppliers, subcontractors and contractors.' },
    });

    const early = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: { ...bill(supplier.id), dueDate: '2026-09-30' },
    });
    expect(early.status()).toBe(400);
    expect(await early.json()).toMatchObject({
      fieldErrors: { dueDate: 'The due date cannot be before the invoice date.' },
    });

    const created = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: bill(supplier.id),
    });
    expect(created.status()).toBe(201);
    expect(await created.json()).toMatchObject({
      subtotalPaise: rupees(13_500),
      taxPaise: rupees(675),
      totalPaise: rupees(14_175),
    });
  });
});
