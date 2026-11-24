import type { APIRequestContext, Page } from '@playwright/test';
import {
  addDays,
  EMPTY_PARTY,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type Company,
  type Invoice,
  type Ledger,
  type OpenInvoice,
  type Party,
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

async function openLedger(page: Page, company: Company, ledger: Ledger) {
  await openCompany(page, company);
  await page
    .getByRole('grid', { name: 'Ledgers' })
    .getByRole('row', { name: new RegExp(ledger.name) })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: ledger.name })).toBeVisible();
}

async function chooseFrom(page: Page, label: string, text: string) {
  await page.getByRole('combobox', { name: new RegExp(`^${label}`) }).fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).click();
}

/** Types a date into an MUI date field, section by section (DD/MM/YYYY). */
async function fillDate(page: Page, label: RegExp, iso: string) {
  const [year, month, day] = iso.split('-');
  await page.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

/** Simulates the calendar date in the browser so scheduled retention becomes due on its date. */
async function simulateDate(page: Page, iso: string) {
  await page.clock.setFixedTime(new Date(`${iso}T12:00:00+05:30`));
}

const rupees = (amount: number) => formatPaise(Math.round(amount * 100));

test.describe('F2.16 Credit notes and retention', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Credit notes and retention are verified in the web app.',
  );
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  const scheduledReleaseDate = addDays(today, 10);
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let revenue: Ledger;
  let salesReturns: Ledger;
  let debtors: Ledger;
  let retentionReceivable: Ledger;
  let bank: Ledger;
  let outputGst: Ledger;
  let customer: Party;
  let retentionCustomer: Party;
  let invoice: Invoice;

  /** Raises an invoice for `customer`: 1,000 sq m at ₹500 with 18% GST = ₹5,90,000. */
  const slabInvoice = async (stopAt: 'draft' | 'approved' | 'posted' = 'posted') => {
    const created = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: customer.id,
        invoiceDate: today,
        dueDate: today,
        projectId: null,
        siteId: null,
        placeOfSupply: '27',
        narration: '',
        lines: [
          {
            description: 'RCC podium slab concreting',
            ledgerId: revenue.id,
            quantityMilli: 1_000_000,
            ratePaise: 50_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const draft = (await created.json()) as Invoice;
    if (stopAt === 'draft') return draft;
    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/submit`)
    ).json()) as Invoice;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: '' } },
        )
      ).status(),
    ).toBe(200);
    if (stopAt === 'approved') return submitted;
    const posted = await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/post`, {
      data: {
        receivableLedgerId: debtors.id,
        taxLedgerId: outputGst.id,
        retentionLedgerId: null,
      },
    });
    expect(posted.status()).toBe(200);
    return (await posted.json()) as Invoice;
  };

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
    const owner = createUser('cn-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Credit notes and retention');
    accountant = createUser('cn-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    const approver = createUser('cn-approver');
    grantCompany(approver.email, company.code, 'approver');
    accountantApi = await login(accountant);
    approverApi = await login(approver);

    const ledger = async (name: string, nature: string) => {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Ledger;
    };
    revenue = await ledger('Contract revenue', 'income');
    salesReturns = await ledger('Sales returns', 'income');
    debtors = await ledger('Sundry debtors', 'asset');
    retentionReceivable = await ledger('Retention money receivable', 'asset');
    bank = await ledger('HDFC current account', 'asset');
    outputGst = await ledger('Output GST', 'liability');

    const createCustomer = async (code: string, name: string) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type: 'customer', stateCode: '27' },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as Party;
    };
    customer = await createCustomer('CUS-SHREE', 'Shree Infra Ltd');
    retentionCustomer = await createCustomer('CUS-METRO', 'Metro Rail Corp');

    invoice = await slabInvoice();
    expect(invoice.totalPaise).toBe(59_000_000);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('a credit note against an invoice reduces its receivable balance and appears in the party ledger', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Client invoices');
    await appPage
      .getByRole('grid', { name: 'Invoices' })
      .getByRole('row', { name: new RegExp(invoice.invoiceNumber) })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoice.invoiceNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(rupees(590_000));
    const receipts = appPage.getByRole('region', { name: 'Receipts' });
    await expect(receipts.getByLabel('Remaining receivable')).toHaveText(rupees(590_000));

    // Rate revision for 100 sq m at ₹500: ₹50,000 plus 18% GST = ₹59,000.
    const notes = appPage.getByRole('region', { name: 'Credit notes' });
    await notes.getByRole('button', { name: 'Raise credit note' }).click();
    const dialog = appPage.getByRole('dialog', {
      name: `Credit note against invoice ${invoice.invoiceNumber}`,
    });
    await expect(dialog).toContainText(
      `${rupees(590_000)} is currently receivable on this invoice.`,
    );
    await dialog.getByLabel(/^Reason/).fill('Rate revision for level 2 slab');
    await appPage.getByRole('combobox', { name: /^Debit to ledger/ }).clear();
    await chooseFrom(appPage, 'Debit to ledger', salesReturns.name);
    await expect(appPage.getByRole('combobox', { name: /^GST rate/ })).toHaveText('18%');

    const amount = dialog.getByLabel(/^Amount before GST/);
    await amount.fill('510000');
    await chooseFrom(appPage, 'Output GST ledger', outputGst.name);
    await dialog.getByRole('button', { name: 'Raise credit note' }).click();
    await expect(
      dialog.getByText(
        `With GST this is more than the ${rupees(590_000)} outstanding on the invoice.`,
      ),
    ).toBeVisible();

    await amount.fill('50000');
    await expect(dialog.getByLabel('Credit note total')).toHaveText(rupees(59_000));
    await dialog.getByRole('button', { name: 'Raise credit note' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByText(/^Credit note CN-00001 \(JV\/.+\) raised\.$/)).toBeVisible();

    const row = notes.getByRole('table', { name: 'Invoice credit notes' }).getByRole('row', {
      name: /Rate revision for level 2 slab/,
    });
    await expect(row).toContainText('CN-00001');
    await expect(row).toContainText(salesReturns.name);
    await expect(row).toContainText(rupees(59_000));
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(rupees(531_000));
    await expect(receipts.getByLabel('Credit notes')).toHaveText(rupees(59_000));
    await expect(receipts.getByLabel('Remaining receivable')).toHaveText(rupees(531_000));
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Unpaid');

    // Invoices list and customer receipt allocation reflect the reduced balance.
    await openSection(appPage, company, 'Client invoices');
    await expect(
      appPage
        .getByRole('grid', { name: 'Invoices' })
        .getByRole('row', { name: new RegExp(invoice.invoiceNumber) }),
    ).toContainText(rupees(531_000));

    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await chooseFrom(appPage, 'Customer', 'Shree Infra');
    await expect(
      appPage
        .getByRole('table', { name: 'Invoice allocation' })
        .getByRole('row', { name: new RegExp(invoice.invoiceNumber) }),
    ).toContainText(rupees(531_000));

    // Party ledger shows the credit note and the lower receivable.
    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: /^CUS-SHREE/ })
      .click();
    const partyLedger = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(partyLedger.getByLabel('Receivable from party')).toHaveText(rupees(531_000));
    const entry = partyLedger
      .getByRole('grid', { name: 'Party transactions' })
      .getByRole('row', { name: /Credit note CN-00001/ });
    await expect(entry).toContainText(
      `Credit note CN-00001 against invoice ${invoice.invoiceNumber}: Rate revision for level 2 slab`,
    );
    await expect(entry).toContainText(rupees(59_000));

    // Sales returns is debited the amount before GST, and output GST is reduced by ₹9,000.
    await openLedger(appPage, company, salesReturns);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${rupees(50_000)} Dr`);
    await openLedger(appPage, company, outputGst);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${rupees(81_000)} Cr`);
  });

  test('retention is held separately on an invoice and released on its release date with a release document', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Client invoices');
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New client invoice' }),
    ).toBeVisible();

    await chooseFrom(appPage, 'Customer', 'Metro Rail');
    await appPage.getByLabel('Description for line 1').fill('Station concourse civil works');
    await chooseFrom(appPage, 'Income ledger for line 1', revenue.name);
    await appPage.getByLabel('Quantity for line 1').fill('1');
    await appPage.getByLabel('Rate for line 1').fill('200000');

    // 10% retention on ₹2,00,000 work before GST = ₹20,000 held back; ₹2,16,000 due now.
    await appPage.getByLabel('Retention (%)').fill('10');
    await expect(
      appPage.getByText(`${rupees(20_000)} held back on work before GST.`),
    ).toBeVisible();
    const totals = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(totals.getByLabel('Invoice total')).toHaveText(rupees(236_000));
    await expect(totals.getByLabel('Retention holdback')).toHaveText(rupees(20_000));
    await expect(totals.getByLabel('Net due now')).toHaveText(rupees(216_000));

    // Release date is required whenever retention is configured.
    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(appPage.getByText('Enter the retention release date.')).toBeVisible();

    await fillDate(appPage, /^Retention release date/, scheduledReleaseDate);
    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Invoice INV-/ })).toBeVisible();
    const headingText = await appPage.getByRole('heading', { level: 1 }).textContent();
    const invoiceNumber = headingText!.replace('Invoice ', '').trim();
    const invoiceId = appPage.url().split('/').at(-1)!;

    const retention = appPage.getByRole('region', { name: 'Retention' });
    await expect(retention.getByLabel('Retention status')).toHaveText('Pending posting');
    await expect(retention.getByLabel('Retention rate')).toHaveText('10%');
    await expect(retention.getByLabel('Scheduled release date')).toHaveText(
      formatIsoDate(scheduledReleaseDate),
    );
    await expect(retention.getByLabel('Retention held')).toHaveText(rupees(20_000));

    // Submit, approve and post to both customer receivable and retention receivable ledgers.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    const submitted = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: '' } },
        )
      ).status(),
    ).toBe(200);
    await appPage.reload();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Approved');

    await appPage.getByRole('button', { name: 'Post invoice' }).click();
    const postDialog = appPage.getByRole('dialog', { name: `Post invoice ${invoiceNumber}` });
    await expect(postDialog).toContainText(
      `debits ${rupees(216_000)} to the customer receivable against CUS-METRO · Metro Rail Corp and ${rupees(20_000)} separately to retention receivable`,
    );
    await chooseFrom(appPage, 'Customer receivable ledger', debtors.name);
    await chooseFrom(appPage, 'Retention receivable ledger', retentionReceivable.name);
    await chooseFrom(appPage, 'Output GST ledger', outputGst.name);
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);

    await expect(appPage.getByLabel('Invoice status')).toHaveText('Posted');
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(rupees(216_000));
    await expect(retention.getByLabel('Retention status')).toHaveText('Held');
    await expect(retention.getByLabel('Retention held')).toHaveText(rupees(20_000));
    await expect(retention.getByLabel('Retention released')).toHaveText(rupees(0));
    await expect(retention).toContainText(retentionReceivable.name);

    // Before the scheduled release date, releasing retention is refused.
    await retention.getByRole('button', { name: 'Release retention' }).click();
    const earlyDialog = appPage.getByRole('dialog', {
      name: `Release retention on invoice ${invoiceNumber}`,
    });
    await earlyDialog.getByRole('button', { name: 'Release retention' }).click();
    await expect(
      earlyDialog.getByText('Retention cannot be released before its scheduled release date.'),
    ).toBeVisible();
    await earlyDialog.getByRole('button', { name: 'Cancel' }).click();

    // Retention is held in the separate Retention Receivable ledger and excluded from current AR.
    await openLedger(appPage, company, retentionReceivable);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${rupees(20_000)} Dr`);

    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: /^CUS-METRO/ })
      .click();
    await expect(
      appPage.getByRole('region', { name: 'Party ledger' }).getByLabel('Receivable from party'),
    ).toHaveText(rupees(216_000));

    // Customer receipts only allow collecting up to the non-retained ₹2,16,000.
    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await chooseFrom(appPage, 'Customer', 'Metro Rail');
    const allocationRow = appPage
      .getByRole('table', { name: 'Invoice allocation' })
      .getByRole('row', { name: new RegExp(invoiceNumber) });
    await expect(allocationRow).toContainText(rupees(216_000));
    await appPage.getByLabel('UTR / reference number').fill('METROREC001');
    await chooseFrom(appPage, 'Receive into', bank.name);
    const receiveInput = appPage.getByLabel(`Receive against ${invoiceNumber}`);
    await receiveInput.fill('236000');
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(allocationRow).toContainText(
      `More than the ${rupees(216_000)} outstanding on this invoice.`,
    );

    // Collect the currently due ₹2,16,000; the ₹20,000 retention stays held separately.
    await receiveInput.fill('216000');
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Receipt RV\// })).toBeVisible();
    await appPage
      .getByRole('table', { name: 'Invoices settled' })
      .getByRole('row', { name: new RegExp(invoiceNumber) })
      .click();
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(rupees(0));
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Received');
    await expect(retention.getByLabel('Retention status')).toHaveText('Held');
    await expect(retention.getByLabel('Retention held')).toHaveText(rupees(20_000));

    // Advance calendar to the scheduled release date: retention is flagged due for release.
    await simulateDate(appPage, scheduledReleaseDate);
    await openSection(appPage, company, 'Client invoices');
    const dueAlert = appPage.getByRole('alert', { name: 'Retention due for release' });
    await expect(dueAlert).toContainText(
      `Retention is due for release on ${invoiceNumber} (${rupees(20_000)}).`,
    );
    await dueAlert.getByRole('link', { name: invoiceNumber }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoiceNumber}` }),
    ).toBeVisible();
    await expect(retention.getByLabel('Retention status')).toHaveText('Due for release');

    // Release the retention on the scheduled release date with a completion certificate note.
    await retention.getByRole('button', { name: 'Release retention' }).click();
    const releaseDialog = appPage.getByRole('dialog', {
      name: `Release retention on invoice ${invoiceNumber}`,
    });
    await expect(releaseDialog.getByLabel(/^Amount to release/)).toHaveValue('20000.00');
    await releaseDialog
      .getByLabel('Certificate or release notes')
      .fill('DLP completion certificate #DLP-44');
    await releaseDialog.getByRole('button', { name: 'Release retention' }).click();
    await expect(releaseDialog).toHaveCount(0);
    await expect(
      appPage.getByText(/^Retention release RET-00001 \(JV\/.+\) posted\.$/),
    ).toBeVisible();

    await expect(retention.getByLabel('Retention status')).toHaveText('Released');
    await expect(retention.getByLabel('Retention held')).toHaveText(rupees(0));
    await expect(retention.getByLabel('Retention released')).toHaveText(rupees(20_000));
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(rupees(20_000));
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Part received');

    const releaseRow = retention
      .getByRole('table', { name: 'Retention releases' })
      .getByRole('row', { name: /RET-00001/ });
    await expect(releaseRow).toContainText(formatIsoDate(scheduledReleaseDate));
    await expect(releaseRow).toContainText('DLP completion certificate #DLP-44');
    await expect(releaseRow).toContainText(rupees(20_000));

    // Open the standalone retention release document and verify its links and accounting details.
    await releaseRow.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Retention release RET-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Release document status')).toHaveText('Posted');
    await expect(appPage.getByLabel('Invoice', { exact: true })).toHaveText(invoiceNumber);
    await expect(appPage.getByLabel('Customer', { exact: true })).toHaveText(
      'CUS-METRO · Metro Rail Corp',
    );
    await expect(appPage.getByLabel('Release date', { exact: true })).toHaveText(
      formatIsoDate(scheduledReleaseDate),
    );
    await expect(appPage.getByLabel('Amount released')).toHaveText(rupees(20_000));
    await expect(appPage.getByLabel('Moved to receivable')).toHaveText(debtors.name);
    await expect(appPage.getByLabel('Released from')).toHaveText(retentionReceivable.name);
    await expect(appPage.getByLabel('Notes', { exact: true })).toHaveText(
      'DLP completion certificate #DLP-44',
    );

    // Retention Receivable drops to ₹0; Party Ledger and Customer Receipts reflect the released ₹20,000.
    await openLedger(appPage, company, retentionReceivable);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(rupees(0));

    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: /^CUS-METRO/ })
      .click();
    const metroLedger = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(metroLedger.getByLabel('Receivable from party')).toHaveText(rupees(20_000));
    await expect(
      metroLedger
        .getByRole('grid', { name: 'Party transactions' })
        .getByRole('row', { name: /Retention release RET-00001/ }),
    ).toContainText(rupees(20_000));

    await openSection(appPage, company, 'Customer receipts');
    await appPage.getByRole('button', { name: 'New receipt' }).click();
    await chooseFrom(appPage, 'Customer', 'Metro Rail');
    await expect(
      appPage
        .getByRole('table', { name: 'Invoice allocation' })
        .getByRole('row', { name: new RegExp(invoiceNumber) }),
    ).toContainText(rupees(20_000));
  });

  test('the server validates credit notes, retention posting accounts and retention releases', async () => {
    const raiseNote = (target: Invoice, overrides: Record<string, unknown> = {}) =>
      accountantApi.post(`/api/c/${company.id}/invoices/${target.id}/credit-notes`, {
        data: {
          noteDate: today,
          reason: 'Short measurement adjustment',
          returnLedgerId: salesReturns.id,
          amountPaise: 1_000_000,
          taxRate: 0,
          taxLedgerId: null,
          ...overrides,
        },
      });

    for (const unposted of [await slabInvoice('draft'), await slabInvoice('approved')]) {
      const refused = await raiseNote(unposted);
      expect(refused.status()).toBe(409);
      expect(await refused.json()).toMatchObject({
        message: 'Credit notes can only be raised against posted invoices.',
      });
    }

    const earlyNote = await raiseNote(invoice, { noteDate: '2020-01-01' });
    expect(await earlyNote.json()).toMatchObject({
      fieldErrors: { noteDate: 'The credit note cannot be dated before the invoice.' },
    });
    const wrongLedger = await raiseNote(invoice, { returnLedgerId: debtors.id });
    expect(await wrongLedger.json()).toMatchObject({
      fieldErrors: { returnLedgerId: 'Choose an income or expense ledger to debit.' },
    });
    const missingGst = await raiseNote(invoice, { taxRate: 18 });
    expect(await missingGst.json()).toMatchObject({
      fieldErrors: { taxLedgerId: 'Choose the output GST ledger.' },
    });

    // Create an invoice with 10% retention via API to verify posting and release checks.
    const retentionDraftRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: retentionCustomer.id,
        invoiceDate: today,
        dueDate: today,
        projectId: null,
        siteId: null,
        placeOfSupply: '27',
        narration: '',
        retentionRateBp: 1000,
        retentionReleaseDate: scheduledReleaseDate,
        lines: [
          {
            description: 'Platform finishing works',
            ledgerId: revenue.id,
            quantityMilli: 1000,
            ratePaise: 10_000_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(retentionDraftRes.status()).toBe(201);
    const retentionDraft = (await retentionDraftRes.json()) as Invoice;

    const draftRelease = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/retention-releases`,
      { data: { releaseDate: scheduledReleaseDate, amountPaise: 1_000_000, notes: '' } },
    );
    expect(draftRelease.status()).toBe(409);

    const submitted = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${retentionDraft.id}/submit`)
    ).json()) as Invoice;
    expect(
      (
        await approverApi.post(
          `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
          { data: { decision: 'approve', comment: '' } },
        )
      ).status(),
    ).toBe(200);

    const missingRetentionLedger = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/post`,
      { data: { receivableLedgerId: debtors.id, taxLedgerId: null, retentionLedgerId: null } },
    );
    expect(missingRetentionLedger.status()).toBe(400);
    expect(await missingRetentionLedger.json()).toMatchObject({
      fieldErrors: { retentionLedgerId: 'Choose the retention receivable ledger.' },
    });

    const sameLedger = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/post`,
      {
        data: {
          receivableLedgerId: debtors.id,
          taxLedgerId: null,
          retentionLedgerId: debtors.id,
        },
      },
    );
    expect(sameLedger.status()).toBe(400);

    const postedRes = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/post`,
      {
        data: {
          receivableLedgerId: debtors.id,
          taxLedgerId: null,
          retentionLedgerId: retentionReceivable.id,
        },
      },
    );
    expect(postedRes.status()).toBe(200);

    const earlyRelease = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/retention-releases`,
      { data: { releaseDate: today, amountPaise: 1_000_000, notes: '' } },
    );
    expect(earlyRelease.status()).toBe(400);
    expect(await earlyRelease.json()).toMatchObject({
      fieldErrors: {
        releaseDate: 'Retention cannot be released before its scheduled release date.',
      },
    });

    const overRelease = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/retention-releases`,
      { data: { releaseDate: scheduledReleaseDate, amountPaise: 1_000_001, notes: '' } },
    );
    expect(overRelease.status()).toBe(400);

    const validRelease = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/retention-releases`,
      {
        data: {
          releaseDate: scheduledReleaseDate,
          amountPaise: 1_000_000,
          notes: 'Final release',
        },
      },
    );
    expect(validRelease.status()).toBe(201);

    const secondRelease = await accountantApi.post(
      `/api/c/${company.id}/invoices/${retentionDraft.id}/retention-releases`,
      { data: { releaseDate: scheduledReleaseDate, amountPaise: 100, notes: '' } },
    );
    expect(secondRelease.status()).toBe(409);
    expect(await secondRelease.json()).toMatchObject({
      message: 'All retention on this invoice has already been released.',
    });

    const open = (await (
      await accountantApi.get(
        `/api/c/${company.id}/receipts/open-invoices?partyId=${retentionCustomer.id}`,
      )
    ).json()) as OpenInvoice[];
    expect(open.find((entry) => entry.invoiceId === retentionDraft.id)?.outstandingPaise).toBe(
      10_000_000,
    );
  });
});
