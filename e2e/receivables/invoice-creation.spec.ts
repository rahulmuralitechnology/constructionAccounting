import type { APIRequestContext, Page } from '@playwright/test';
import {
  dueDateFor,
  EMPTY_PARTY,
  formatFileSize,
  formatIsoDate,
  formatPaise,
  todayInIndia,
  type Company,
  type DimensionValue,
  type Invoice,
  type Ledger,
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

async function signOut(page: Page) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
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
  await sideNav(page).getByRole('link', { name: section }).click();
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

async function openInvoice(page: Page, company: Company, invoiceNumber: string) {
  await openSection(page, company, 'Client invoices');
  await page
    .getByRole('grid', { name: 'Invoices' })
    .getByRole('row', { name: new RegExp(invoiceNumber) })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: `Invoice ${invoiceNumber}` }),
  ).toBeVisible();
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

const rupees = (amount: number) => Math.round(amount * 100);
const money = (amount: number) => formatPaise(rupees(amount));

const measurementSheet = {
  name: 'RA bill 3 measurement sheet.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n% Measurement sheet, RCC slab level 4\n%%EOF\n'),
};

test.describe('F2.14 Client invoice creation', () => {
  test.skip(({ target }) => target !== 'web', 'Client invoices are verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();
  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let revenue: Ledger;
  let debtors: Ledger;
  let outputGst: Ledger;
  let materials: Ledger;
  let customer: Party;
  let karnatakaCustomer: Party;
  let supplier: Party;
  let project: Project;
  let site: DimensionValue;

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
    ownerApi = await login(createUser('invoice-owner', { owner: true }));
    // The company is registered in Maharashtra (state 27).
    company = await createCompanyViaApi(ownerApi, 'Client invoices');
    accountant = createUser('invoice-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('invoice-approver');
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
    debtors = await ledger('Sundry debtors', 'asset');
    outputGst = await ledger('Output GST payable', 'liability');
    materials = await ledger('Site materials', 'expense');

    const projectResponse = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: { code: 'BAN-T1', name: 'Baner Tower 1' },
    });
    expect(projectResponse.status()).toBe(201);
    project = (await projectResponse.json()) as Project;
    const siteResponse = await ownerApi.post(`/api/c/${company.id}/dimensions`, {
      data: { kind: 'site', code: 'BAN', name: 'Baner site' },
    });
    expect(siteResponse.status()).toBe(201);
    site = (await siteResponse.json()) as DimensionValue;

    const party = async (
      code: string,
      name: string,
      type: string,
      stateCode: string,
      terms: number | null,
    ) => {
      const response = await accountantApi.post(`/api/c/${company.id}/parties`, {
        data: { ...EMPTY_PARTY, code, name, type, stateCode, paymentTermsDays: terms },
      });
      expect(response.status(), await response.text()).toBe(201);
      return (await response.json()) as Party;
    };
    customer = await party('CUS-SHREE', 'Shree Developers', 'customer', '27', 30);
    karnatakaCustomer = await party('CUS-PRES', 'Prestige Estates', 'customer', '29', 15);
    supplier = await party('SUP-ACC', 'ACC Cement Traders', 'supplier', '27', 30);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
    await approverApi.dispose();
  });

  test('an invoice totals quantity × rate with GST split into CGST and SGST, and posting it creates the receivable', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Client invoices');
    await expect(appPage.getByRole('grid', { name: 'Invoices' })).toContainText('No invoices yet.');
    await appPage.getByRole('button', { name: 'New invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New client invoice' }),
    ).toBeVisible();

    // Suppliers are not offered as customers.
    await appPage.getByRole('combobox', { name: /^Customer/ }).fill('ACC');
    await expect(appPage.getByRole('option', { name: /ACC Cement/ })).toHaveCount(0);
    await appPage.keyboard.press('Escape');

    // The customer's state becomes the place of supply and its terms set the due date.
    await chooseFrom(appPage, 'Customer', 'Shree Developers');
    await expect(appPage.getByRole('combobox', { name: /^Place of supply/ })).toHaveText(
      'Maharashtra',
    );
    await expect(appPage.getByText('Same state: CGST and SGST.')).toBeVisible();
    await expectDate(appPage, /^Due date/, dueDateFor(today, 30));
    await selectOption(appPage, 'Project', /Baner Tower 1/);
    await selectOption(appPage, 'Site', /Baner site/);
    await appPage.getByLabel('Narration').fill('RA bill 3 for October works');

    // Line 1: 120.5 cum of RCC slab at ₹4,500, 18% GST.
    await appPage.getByLabel('Description for line 1').fill('RCC slab, level 4 (cum)');
    await chooseFrom(appPage, 'Income ledger for line 1', revenue.name);
    await appPage.getByLabel('Quantity for line 1').fill('120.5');
    await appPage.getByLabel('Rate for line 1').fill('4500');
    await expect(appPage.getByLabel('Amount for line 1', { exact: true })).toHaveText(
      money(542_250),
    );
    await expect(appPage.getByLabel('GST amount for line 1')).toHaveText(money(97_605));

    // Line 2: 2 months of shuttering hire at ₹25,000, 12% GST.
    await appPage.getByRole('button', { name: 'Add line' }).click();
    await appPage.getByLabel('Description for line 2').fill('Shuttering hire (months)');
    await chooseFrom(appPage, 'Income ledger for line 2', revenue.name);
    await appPage.getByLabel('Quantity for line 2').fill('2');
    await appPage.getByLabel('Rate for line 2').fill('25000');
    await selectOption(appPage, 'GST for line 2', '12%');
    await expect(appPage.getByLabel('Amount for line 2', { exact: true })).toHaveText(
      money(50_000),
    );
    await expect(appPage.getByLabel('GST amount for line 2')).toHaveText(money(6_000));

    // Within Maharashtra the ₹1,03,605 of GST is half CGST, half SGST.
    const totals = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(totals.getByLabel('Amount before GST')).toHaveText(money(592_250));
    await expect(totals.getByLabel('CGST')).toHaveText(money(51_802.5));
    await expect(totals.getByLabel('SGST')).toHaveText(money(51_802.5));
    await expect(totals.getByLabel('IGST')).toHaveCount(0);
    await expect(totals.getByLabel('Total GST')).toHaveText(money(103_605));
    await expect(totals.getByLabel('Invoice total')).toHaveText(money(695_855));

    // Supplied to another state, the same GST is charged as IGST.
    await selectOption(appPage, 'Place of supply', 'Karnataka');
    await expect(appPage.getByText('Another state: IGST is charged.')).toBeVisible();
    await expect(totals.getByLabel('IGST')).toHaveText(money(103_605));
    await expect(totals.getByLabel('CGST')).toHaveCount(0);
    await expect(totals.getByLabel('Invoice total')).toHaveText(money(695_855));
    await selectOption(appPage, 'Place of supply', 'Maharashtra');

    await appPage.getByRole('button', { name: 'Save invoice' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: /^Invoice INV-\d{5}$/ }),
    ).toBeVisible();
    const invoiceNumber = (await appPage.getByRole('heading', { level: 1 }).textContent())!.replace(
      'Invoice ',
      '',
    );
    expect(invoiceNumber).toBe('INV-00001');
    await expect(appPage.getByText(`Invoice ${invoiceNumber} created.`)).toBeVisible();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Draft');
    await expect(appPage.getByLabel('Customer', { exact: true })).toHaveText(
      'CUS-SHREE · Shree Developers',
    );
    await expect(appPage.getByLabel('Due date', { exact: true })).toHaveText(
      formatIsoDate(dueDateFor(today, 30)),
    );
    await expect(appPage.getByLabel('Place of supply', { exact: true })).toHaveText('Maharashtra');
    await expect(appPage.getByLabel('Project', { exact: true })).toHaveText(
      'BAN-T1 · Baner Tower 1',
    );
    await expect(appPage.getByLabel('Site', { exact: true })).toHaveText('BAN · Baner site');
    const lines = appPage.getByRole('table', { name: 'Invoice lines' });
    await expect(lines.getByRole('row')).toHaveCount(3);
    await expect(lines.getByRole('row', { name: /RCC slab/ })).toContainText('120.5');
    await expect(lines.getByRole('row', { name: /RCC slab/ })).toContainText(
      `${money(97_605)} (18%)`,
    );
    await expect(lines.getByRole('row', { name: /Shuttering/ })).toContainText(
      `${money(6_000)} (12%)`,
    );
    const saved = appPage.getByRole('region', { name: 'Invoice totals' });
    await expect(saved.getByLabel('Amount before GST')).toHaveText(money(592_250));
    await expect(saved.getByLabel('CGST')).toHaveText(money(51_802.5));
    await expect(saved.getByLabel('SGST')).toHaveText(money(51_802.5));
    await expect(saved.getByLabel('Invoice total')).toHaveText(money(695_855));

    // The server stored the same totals.
    const invoiceId = appPage.url().split('/').pop()!;
    const stored = (await (
      await accountantApi.get(`/api/c/${company.id}/invoices/${invoiceId}`)
    ).json()) as Invoice;
    expect(stored).toMatchObject({
      invoiceNumber,
      subtotalPaise: rupees(592_250),
      taxPaise: rupees(103_605),
      cgstPaise: rupees(51_802.5),
      sgstPaise: rupees(51_802.5),
      igstPaise: 0,
      totalPaise: rupees(695_855),
      projectId: project.id,
      siteId: site.id,
      interState: false,
    });

    // The measurement sheet is attached to the invoice.
    const attachments = appPage.getByRole('region', { name: 'Attachments' });
    const table = attachments.getByRole('table', { name: 'Invoice attachments' });
    await expect(table).toContainText('No documents yet.');
    await attachments.getByLabel('Document file').setInputFiles(measurementSheet);
    await attachments.getByRole('button', { name: 'Upload document' }).click();
    await expect(attachments.getByRole('alert')).toHaveText(`${measurementSheet.name} uploaded.`);
    await expect(table.getByRole('row', { name: new RegExp(measurementSheet.name) })).toContainText(
      formatFileSize(measurementSheet.buffer.length),
    );

    // Nothing is receivable while the invoice is a draft.
    const partyReceivable = async (expected: number) => {
      await openSection(appPage, company, 'Parties');
      await appPage
        .getByRole('grid', { name: 'Parties' })
        .getByRole('row', { name: new RegExp(`^${customer.code}`) })
        .click();
      await expect(appPage.getByRole('heading', { level: 1, name: customer.name })).toBeVisible();
      const partyLedger = appPage.getByRole('region', { name: 'Party ledger' });
      await expect(partyLedger.getByLabel('Receivable from party')).toHaveText(
        formatPaise(expected),
      );
      return partyLedger;
    };
    await partyReceivable(0);

    // Submitted for approval: it can no longer be edited or posted.
    await openInvoice(appPage, company, invoiceNumber);
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.')).toBeVisible();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Submitted');
    await expect(appPage.getByRole('button', { name: 'Edit invoice' })).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Post invoice' })).toHaveCount(0);
    await signOut(appPage);

    // The approver finds it in the approval inbox and approves it.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const row = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: new RegExp(invoiceNumber) });
    await expect(row).toContainText('Client invoices');
    await expect(row).toContainText(money(695_855));
    await row.click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${invoiceNumber}` }),
    ).toBeVisible();
    const approval = appPage.getByRole('region', { name: 'Approval' });
    await approval.getByRole('button', { name: 'Approve' }).click();
    const decision = appPage.getByRole('dialog', { name: 'Approve invoice' });
    await decision.getByLabel('Comment').fill('Quantities match the measurement sheet.');
    await decision.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Approved');
    await signOut(appPage);

    // The accountant posts it to the receivable and output GST ledgers.
    await signIn(appPage, accountant);
    await partyReceivable(0);
    await openInvoice(appPage, company, invoiceNumber);
    await appPage.getByRole('button', { name: 'Post invoice' }).click();
    const dialog = appPage.getByRole('dialog', { name: `Post invoice ${invoiceNumber}` });
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog.getByText('Choose the customer receivable ledger.')).toBeVisible();
    await expect(dialog.getByText('Choose the output GST ledger.')).toBeVisible();
    await dialog.getByRole('combobox', { name: /^Customer receivable ledger/ }).click();
    await appPage.getByRole('option', { name: debtors.name }).click();
    await dialog.getByRole('combobox', { name: /^Output GST ledger/ }).click();
    await appPage.getByRole('option', { name: outputGst.name }).click();
    await dialog.getByRole('button', { name: 'Post' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(appPage.getByText(/^Posted as voucher .+\.$/)).toBeVisible();
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Posted');
    await expect(appPage.getByLabel('Receivable', { exact: true })).toHaveText(money(695_855));
    const voucherNumber = (await appPage
      .getByRole('link', { name: 'Voucher', exact: true })
      .textContent())!;
    expect(voucherNumber).not.toBe('');

    // The customer now owes the invoice total through the receivable ledger.
    const partyLedger = await partyReceivable(rupees(695_855));
    const receivable = partyLedger
      .getByRole('grid', { name: 'Party transactions' })
      .getByRole('row', { name: new RegExp(voucherNumber) });
    await expect(receivable).toContainText(debtors.name);
    await expect(receivable).toContainText('Receivable');
    await expect(receivable).toContainText(money(695_855));

    // Income and output GST are credited, the debtors ledger debited.
    await openLedger(appPage, company, debtors);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${money(695_855)} Dr`);
    await openLedger(appPage, company, revenue);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${money(592_250)} Cr`);
    // One credit per invoice line, tagged with the invoice's project and site.
    const revenueEntries = appPage
      .getByRole('grid', { name: 'Ledger entries' })
      .getByRole('row', { name: new RegExp(voucherNumber) });
    await expect(revenueEntries).toHaveCount(2);
    for (const [index, amount] of [542_250, 50_000].entries()) {
      const entry = revenueEntries.nth(index);
      await expect(entry).toContainText(`Invoice ${invoiceNumber} to CUS-SHREE · Shree Developers`);
      await expect(entry).toContainText('Project: BAN-T1');
      await expect(entry).toContainText('Site: BAN');
      await expect(entry).toContainText(money(amount));
    }
    await openLedger(appPage, company, outputGst);
    await expect(appPage.getByLabel('Closing balance')).toHaveText(`${money(103_605)} Cr`);

    // The invoice list shows what is receivable.
    await openSection(appPage, company, 'Client invoices');
    const listed = appPage
      .getByRole('grid', { name: 'Invoices' })
      .getByRole('row', { name: new RegExp(invoiceNumber) });
    await expect(listed).toContainText('Shree Developers');
    // Total and receivable columns both show the full amount.
    await expect(listed).toContainText(`${money(695_855)}${money(695_855)}`);
  });

  test('the server computes totals and IGST itself and posts only approved invoices to an asset receivable', async () => {
    const body = (partyId: string) => ({
      partyId,
      invoiceDate: today,
      dueDate: dueDateFor(today, 15),
      projectId: project.id,
      siteId: null,
      placeOfSupply: '29',
      narration: '',
      lines: [
        {
          description: 'Structural steel erection (tonnes)',
          ledgerId: revenue.id,
          quantityMilli: 3_250,
          ratePaise: rupees(18_000),
          taxRate: 18,
          // Totals sent by a client are ignored.
          amountPaise: 1,
        },
      ],
      totalPaise: 1,
    });

    const forSupplier = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: body(supplier.id),
    });
    expect(forSupplier.status()).toBe(400);
    expect(await forSupplier.json()).toMatchObject({
      fieldErrors: { partyId: 'Invoices are raised for customers.' },
    });

    const expenseLine = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        ...body(karnatakaCustomer.id),
        lines: [{ ...body(karnatakaCustomer.id).lines[0], ledgerId: materials.id }],
      },
    });
    expect(expenseLine.status()).toBe(400);
    expect(await expenseLine.json()).toMatchObject({
      fieldErrors: { 'lines.0.ledgerId': 'Choose an income ledger.' },
    });

    // 3.25 t × ₹18,000 = ₹58,500; supplied to Karnataka, so ₹10,530 IGST.
    const created = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: body(karnatakaCustomer.id),
    });
    expect(created.status()).toBe(201);
    const draft = (await created.json()) as Invoice;
    expect(draft).toMatchObject({
      invoiceNumber: 'INV-00002',
      status: 'draft',
      subtotalPaise: rupees(58_500),
      taxPaise: rupees(10_530),
      igstPaise: rupees(10_530),
      cgstPaise: 0,
      sgstPaise: 0,
      totalPaise: rupees(69_030),
      interState: true,
    });

    const accounts = { receivableLedgerId: debtors.id, taxLedgerId: outputGst.id };
    const post = () =>
      accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/post`, { data: accounts });
    const early = await post();
    expect(early.status()).toBe(409);
    expect(await early.json()).toMatchObject({ message: 'Only approved invoices can be posted.' });

    const submitted = await accountantApi.post(`/api/c/${company.id}/invoices/${draft.id}/submit`);
    expect(submitted.status()).toBe(200);
    const request = ((await submitted.json()) as Invoice).approval!;
    const approved = await approverApi.post(
      `/api/c/${company.id}/approvals/${request.id}/decisions`,
      { data: { decision: 'approve', comment: '' } },
    );
    expect(approved.status()).toBe(200);

    const wrongReceivable = await accountantApi.post(
      `/api/c/${company.id}/invoices/${draft.id}/post`,
      { data: { ...accounts, receivableLedgerId: revenue.id } },
    );
    expect(wrongReceivable.status()).toBe(400);
    expect(await wrongReceivable.json()).toMatchObject({
      fieldErrors: { receivableLedgerId: 'Choose an asset ledger for the customer receivable.' },
    });

    const posted = await post();
    expect(posted.status()).toBe(200);
    const invoice = (await posted.json()) as Invoice;
    expect(invoice.status).toBe('posted');
    const voucher = (await (
      await accountantApi.get(`/api/c/${company.id}/vouchers/${invoice.voucher!.id}`)
    ).json()) as {
      status: string;
      lines: {
        ledgerId: string;
        debitPaise: number;
        creditPaise: number;
        partyId: string | null;
      }[];
    };
    expect(voucher.status).toBe('posted');
    expect(
      voucher.lines.map(({ ledgerId, debitPaise, creditPaise, partyId }) => ({
        ledgerId,
        debitPaise,
        creditPaise,
        partyId,
      })),
    ).toEqual([
      {
        ledgerId: debtors.id,
        debitPaise: rupees(69_030),
        creditPaise: 0,
        partyId: karnatakaCustomer.id,
      },
      { ledgerId: revenue.id, debitPaise: 0, creditPaise: rupees(58_500), partyId: null },
      { ledgerId: outputGst.id, debitPaise: 0, creditPaise: rupees(10_530), partyId: null },
    ]);

    const ledger = (await (
      await accountantApi.get(`/api/c/${company.id}/parties/${karnatakaCustomer.id}/ledger`)
    ).json()) as { receivablePaise: number };
    expect(ledger.receivablePaise).toBe(rupees(69_030));

    const again = await post();
    expect(again.status()).toBe(409);
    expect(await again.json()).toMatchObject({ message: 'This invoice is already posted.' });
  });
});
