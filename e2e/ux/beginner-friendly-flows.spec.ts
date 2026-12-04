import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BankAccount,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openCompanyCard, signInUi, signOutUi } from '../support/ui';

async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { origin: DEPLOY_URL },
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

test.describe('Beginner-friendly UX flows (Task Chooser, Daily Guide, Empty States, Form Summaries)', () => {
  test.skip(({ target }) => target !== 'web', 'Verified in web app.');
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let company: Company;
  let ownerApi: APIRequestContext;
  let acctApi: APIRequestContext;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('ux-beg-owner', { owner: true });
    accountant = createUser('ux-beg-acct');
    ownerApi = await loginApi(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'Beginner UX');
    grantCompany(accountant.email, company.code, 'accountant');
    acctApi = await loginApi(playwright, accountant);
  });

  test.afterAll(async () => {
    await acctApi?.dispose();
    await ownerApi?.dispose();
  });

  test('top-bar + New descriptions, Task Chooser search, and role-tailored Daily Workflow Guide', async ({
    appPage,
    openRoute,
  }) => {
    await signInUi(appPage, accountant);
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/overview$`));

    // 1. Role-tailored Daily Workflow Guide for Accountant + dismiss/restore persistence.
    const dailyGuide = appPage.getByRole('region', { name: 'How daily work flows here' });
    await expect(dailyGuide).toBeVisible();
    await expect(dailyGuide).toContainText('Add Contacts & Projects');
    await expect(dailyGuide).toContainText('Send to Owner');

    await appPage.getByRole('button', { name: 'Dismiss daily workflow guide' }).click();
    await expect(dailyGuide).toHaveCount(0);
    await expect(appPage.getByRole('button', { name: 'Show daily guide' })).toBeVisible();
    await appPage.reload();
    await expect(appPage.getByRole('button', { name: 'Show daily guide' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Show daily guide' }).click();
    await expect(dailyGuide).toBeVisible();

    // 2. Top-bar + New menu shows plain-English descriptions and opens Task Chooser.
    await appPage.getByRole('button', { name: 'Quick create' }).click();
    await expect(
      appPage.getByText('GST/TDS bill received from a supplier or contractor'),
    ).toBeVisible();
    await appPage.getByRole('menuitem', { name: /Not sure which one\? Help me choose/ }).click();

    const chooser = appPage.getByRole('dialog', { name: 'What happened today?' });
    await expect(chooser).toBeVisible();

    const searchInput = chooser.getByLabel('Search what happened');
    await searchInput.fill('taxi');
    await expect(chooser).toContainText('Travel & Site Claim');
    await expect(chooser).not.toContainText('A supplier or contractor gave us a bill');

    await searchInput.fill('cement');
    await expect(chooser).toContainText('A supplier or contractor gave us a bill');
    await chooser.getByText('A supplier or contractor gave us a bill').click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/bills/new$`));

    // 3. Overview "What happened today?" button also opens Task Chooser.
    await openRoute(`/c/${company.id}/overview`);
    await appPage.getByRole('button', { name: 'What happened today?' }).click();
    await expect(appPage.getByRole('dialog', { name: 'What happened today?' })).toBeVisible();
    await appPage.getByRole('button', { name: 'Close' }).click();

    // 4. Owner sees Owner-specific 4-step Daily Workflow Guide.
    await signOutUi(appPage);
    await signInUi(appPage, owner);
    await openCompanyCard(appPage, company);
    const ownerGuide = appPage.getByRole('region', { name: 'How daily work flows here' });
    await expect(ownerGuide).toBeVisible();
    await expect(ownerGuide).toContainText('Check Cash & Dues');
    await expect(ownerGuide).toContainText('Review Approvals');
  });

  test('empty list screens show guided empty states with examples and clickable first-action buttons', async ({
    appPage,
    openRoute,
  }) => {
    await signInUi(appPage, accountant);

    // Purchase Bills empty state -> navigates to /bills/new
    await openRoute(`/c/${company.id}/bills`);
    await expect(appPage.getByRole('grid', { name: 'Bills' })).toBeVisible();
    await expect(appPage.getByText('No bills yet.')).toBeVisible();
    await expect(appPage.getByText(/Example: e\.g\. a cement, steel/)).toBeVisible();
    await appPage.getByRole('button', { name: 'Add your first purchase bill' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/bills/new$`));

    // Client Invoices empty state
    await openRoute(`/c/${company.id}/invoices`);
    await expect(appPage.getByRole('grid', { name: 'Invoices' })).toBeVisible();
    await expect(appPage.getByText('No invoices yet.')).toBeVisible();
    await expect(
      appPage.getByRole('button', { name: 'Create your first client invoice' }),
    ).toBeVisible();

    // Office Expenses empty state
    await openRoute(`/c/${company.id}/expenses`);
    await expect(appPage.getByRole('grid', { name: 'Office expenses' })).toBeVisible();
    await expect(appPage.getByText('No office expenses recorded yet.')).toBeVisible();
    await expect(
      appPage.getByRole('button', { name: 'Record your first office expense' }),
    ).toBeVisible();

    // Contacts empty state
    await openRoute(`/c/${company.id}/parties`);
    await expect(appPage.getByRole('grid', { name: 'Contacts' })).toBeVisible();
    await expect(appPage.getByText('No contacts yet.')).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Add your first contact' })).toBeVisible();

    // Projects empty state -> opens New project dialog
    await openRoute(`/c/${company.id}/projects`);
    await expect(appPage.getByRole('grid', { name: 'Projects' })).toBeVisible();
    await expect(appPage.getByText('No projects in this company yet.')).toBeVisible();
    await appPage.getByRole('button', { name: 'Create your first project' }).click();
    await expect(appPage.getByRole('dialog', { name: 'New project' })).toBeVisible();
  });

  test('form numbered steps, live Plain-English summary, StatusChip tooltips, and calm lock explanation', async ({
    appPage,
    openRoute,
  }) => {
    const supRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SUP${randomDigits(3)}`,
        name: 'Malabar Cement Co',
        stateCode: '27',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    const supplier = (await supRes.json()) as Party;

    const ledgersRes = await ownerApi.get(`/api/c/${company.id}/ledgers?balances=false`);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    expect(ledgers.length).toBeGreaterThan(0);

    await signInUi(appPage, accountant);
    await openRoute(`/c/${company.id}/bills/new`);

    // 1. Numbered step headings
    await expect(appPage.getByRole('heading', { level: 2, name: 'Who & when' })).toBeVisible();
    await expect(appPage.getByRole('heading', { level: 2, name: 'What you bought' })).toBeVisible();
    await expect(
      appPage.getByRole('heading', { level: 2, name: 'Optional extras & review' }),
    ).toBeVisible();

    // 2. Live Plain-English summary updates as amounts are entered
    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: new RegExp(supplier.name) }).click();
    const billNo = `PB-${randomDigits(5)}`;
    await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(billNo);
    await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('OPC 53 Cement');
    await appPage.getByRole('combobox', { name: /^Ledger for line 1/ }).click();
    await appPage.getByRole('option', { name: /Material Purchases/ }).click();
    await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('10');
    await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('1000');
    await appPage.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
    await appPage.getByRole('option', { name: /GST18/ }).click();

    const summary = appPage.getByRole('status', { name: 'Plain-English summary' });
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('You will owe Malabar Cement Co');
    await expect(summary).toContainText('₹11,800.00');

    // Save draft and verify Draft StatusChip tooltip
    await appPage.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/bills/[0-9a-f-]+$`));
    const billId = appPage.url().split('/').pop()!;

    const draftChip = appPage.getByLabel('Bill status');
    await expect(draftChip).toHaveText('Draft');
    await draftChip.hover();
    await expect(
      appPage.getByRole('tooltip', {
        name: 'Saved as a draft — not yet sent for approval or counted in accounts',
      }),
    ).toBeVisible();

    // 3. Submit & Owner approve -> Accountant sees calm "Why can't I edit this directly?" explanation
    const submitRes = await acctApi.post(`/api/c/${company.id}/bills/${billId}/submit`);
    expect(submitRes.status(), await submitRes.text()).toBe(200);
    const submitted = (await submitRes.json()) as Bill;
    const approveRes = await ownerApi.post(
      `/api/c/${company.id}/approvals/${submitted.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Looks good' } },
    );
    expect(approveRes.status(), await approveRes.text()).toBe(200);

    await appPage.reload();
    await expect(appPage.getByLabel('Bill status')).toHaveText('Approved');
    await expect(appPage.getByText(/Why can’t I edit this directly\?/)).toBeVisible();
  });

  test('Simple sidebar toggle, 2-min tour, Spending screen guide, 1-step pay/receive, and Use recommended accounts', async ({
    appPage,
    openRoute,
  }) => {
    const ledgersRes = await ownerApi.get(`/api/c/${company.id}/ledgers?balances=false`);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    const otherIncome =
      ledgers.find((l) => l.name === 'Other Income') ?? ledgers.find((l) => l.nature === 'income')!;
    const materialPurchases =
      ledgers.find((l) => l.name === 'Material Purchases') ??
      ledgers.find((l) => l.nature === 'expense')!;

    // Ensure a bank account, supplier, and client exist.
    const bankRes = await ownerApi.post(`/api/c/${company.id}/bank-accounts`, {
      data: {
        accountType: 'bank',
        name: 'HDFC Main Current',
        bankName: 'HDFC Bank',
        accountNumber: `5020${randomDigits(8)}`,
        ifsc: 'HDFC0000123',
        openingBalancePaise: 5_00_000_00,
        openingContraLedgerId: otherIncome.id,
      },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);

    const supRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SUP${randomDigits(4)}`,
        name: 'Kochi Steel Depot',
        stateCode: '27',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    const supplier = (await supRes.json()) as Party;

    const cliRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CLI${randomDigits(4)}`,
        name: 'Sahyadri Infra Client',
        stateCode: '27',
      },
    });
    expect(cliRes.status(), await cliRes.text()).toBe(201);
    const client = (await cliRes.json()) as Party;

    // 1. Simple sidebar toggle (Accountant) + persistence across reload
    await signInUi(appPage, accountant);
    const nav = appPage.getByRole('navigation', { name: 'Side navigation' });
    await expect(nav.getByRole('button', { name: 'Reports' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Settings & Setup' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Money In / Out & Journals' })).toBeVisible();

    const simpleSwitch = nav.getByRole('switch', { name: 'Simple sidebar' });
    await simpleSwitch.click();
    await expect(nav.getByRole('button', { name: 'Reports' })).toHaveCount(0);
    await expect(nav.getByRole('button', { name: 'Settings & Setup' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Money In / Out & Journals' })).toHaveCount(0);

    await appPage.reload();
    await expect(nav.getByRole('button', { name: 'Reports' })).toHaveCount(0);
    await nav.getByRole('switch', { name: 'Simple sidebar' }).click();
    await expect(nav.getByRole('button', { name: 'Reports' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Settings & Setup' })).toBeVisible();

    // 2. 2-min guided tour from Overview
    await appPage.getByRole('button', { name: '2-min tour' }).click();
    const tourDialog = appPage.getByRole('dialog', { name: /2-minute guided tour/ });
    await expect(tourDialog).toBeVisible();
    await expect(tourDialog).toContainText('Only 3 everyday concepts to know');
    await tourDialog.getByRole('button', { name: 'Next' }).click();
    await expect(tourDialog).toContainText('10-second cheat sheet');
    await tourDialog.getByRole('button', { name: 'Next' }).click();
    await expect(tourDialog).toContainText('How approvals and mistake fixes stay safe');
    await tourDialog.getByRole('button', { name: 'Next' }).click();
    await expect(tourDialog).toContainText('Everyday speed tips for beginners');
    await tourDialog.getByRole('button', { name: 'Done' }).click();
    await expect(tourDialog).toHaveCount(0);

    // 3. Spending screen guide strip
    await openRoute(`/c/${company.id}/expenses`);
    const spendingStrip = appPage.getByRole('alert', { name: 'Spending screen guide' });
    await expect(spendingStrip).toBeVisible();
    await spendingStrip.getByRole('link', { name: 'Purchase Bills' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/bills$`));

    // 4. Owner 1-step "Already paid?" on Purchase Bill & "Client already paid?" on Client Invoice
    await signOutUi(appPage);
    await signInUi(appPage, owner);
    await openCompanyCard(appPage, company);

    await openRoute(`/c/${company.id}/bills/new`);
    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: new RegExp(supplier.name) }).click();
    const instantBillNo = `PB-INST-${randomDigits(4)}`;
    await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(instantBillNo);
    await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('TMT Steel');
    await appPage.getByRole('combobox', { name: /^Ledger for line 1/ }).click();
    await appPage.getByRole('option', { name: /Material Purchases/ }).click();
    await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('5');
    await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('1000');
    await appPage.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
    await appPage.getByRole('option', { name: /GST18/ }).click();

    await appPage
      .getByRole('switch', { name: 'Already paid this bill today? (Record payment in 1 step)' })
      .click();
    await appPage.getByRole('button', { name: 'Save, confirm & record payment' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/bills/[0-9a-f-]+$`));
    await expect(appPage.getByLabel('Bill status')).toHaveText('Confirmed');
    await expect(appPage.getByLabel('Payment status')).toHaveText('Paid');

    await openRoute(`/c/${company.id}/invoices/new`);
    await appPage.getByRole('combobox', { name: /^Client/ }).click();
    await appPage.getByRole('option', { name: new RegExp(client.name) }).click();
    await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('Site Mobilisation');
    await appPage.getByRole('combobox', { name: /^Income ledger for line 1/ }).click();
    await appPage.getByRole('option', { name: /Contract Billing/ }).click();
    await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
    await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('8000');
    await appPage.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
    await appPage.getByRole('option', { name: /GST18/ }).click();

    await appPage
      .getByRole('switch', { name: 'Client already paid? (Record money received in 1 step)' })
      .click();
    await appPage.getByRole('button', { name: 'Save, confirm & record receipt' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/invoices/[0-9a-f-]+$`));
    await expect(appPage.getByLabel('Invoice status')).toHaveText('Confirmed');
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Received');

    // 5. 1-click "Use recommended accounts" in PostBillDialog
    const recBillNo = `PB-REC-${randomDigits(4)}`;
    const bill2Res = await acctApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: recBillNo,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: '',
        lines: [
          {
            description: 'River Sand',
            ledgerId: materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 200_000,
            taxRate: 18,
          },
        ],
      },
    });
    expect(bill2Res.status(), await bill2Res.text()).toBe(201);
    const bill2 = (await bill2Res.json()) as Bill;
    const sub2Res = await acctApi.post(`/api/c/${company.id}/bills/${bill2.id}/submit`);
    expect(sub2Res.status(), await sub2Res.text()).toBe(200);
    const sub2 = (await sub2Res.json()) as Bill;
    const app2Res = await ownerApi.post(
      `/api/c/${company.id}/approvals/${sub2.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(app2Res.status(), await app2Res.text()).toBe(200);

    await openRoute(`/c/${company.id}/bills/${bill2.id}`);
    await appPage.getByRole('button', { name: 'Post bill' }).click();
    const postDialog = appPage.getByRole('dialog', { name: `Post bill ${recBillNo}` });
    await postDialog.getByRole('button', { name: 'Use recommended accounts' }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();
    await expect(postDialog).toHaveCount(0);
    await expect(appPage.getByLabel('Bill status')).toHaveText('Confirmed');
  });

  test('PartyFormPage, PaymentFormPage, ReceiptFormPage, ProjectPage guide, and secondary beginner helpers', async ({
    appPage,
    openRoute,
  }) => {
    const ledgersRes = await ownerApi.get(`/api/c/${company.id}/ledgers?balances=false`);
    expect(ledgersRes.ok(), await ledgersRes.text()).toBe(true);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    const otherIncome = ledgers.find((l) => l.name === 'Other Income')!;
    const materialPurchases = ledgers.find((l) => l.name === 'Material Purchases')!;
    const contractBilling = ledgers.find((l) => l.name === 'Contract Billing')!;
    const tradePayables = ledgers.find((l) => l.name === 'Trade Payables')!;
    const tradeReceivables = ledgers.find((l) => l.name === 'Trade Receivables')!;

    const bankRes = await ownerApi.post(`/api/c/${company.id}/bank-accounts`, {
      data: {
        accountType: 'bank',
        name: `ICICI Site Bank ${randomDigits(3)}`,
        bankName: 'ICICI Bank',
        accountNumber: `6020${randomDigits(8)}`,
        ifsc: 'ICIC0000123',
        openingBalancePaise: 5_00_000_00,
        openingContraLedgerId: otherIncome.id,
      },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);
    const bank = (await bankRes.json()) as BankAccount;

    const supRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SUP-${randomDigits(4)}`,
        name: `Malabar Bricks ${randomDigits(3)}`,
        stateCode: '27',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    const supplier = (await supRes.json()) as Party;

    const cliRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CLI-${randomDigits(4)}`,
        name: `Crestline Builders ${randomDigits(3)}`,
        stateCode: '27',
      },
    });
    expect(cliRes.status(), await cliRes.text()).toBe(201);
    const client = (await cliRes.json()) as Party;

    const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PRJ-${randomDigits(4)}`,
        name: `Kochi Villa ${randomDigits(3)}`,
        clientId: client.id,
        status: 'active',
        startDate: todayInIndia(),
      },
    });
    expect(projRes.status(), await projRes.text()).toBe(201);
    const project = (await projRes.json()) as Project;

    // Seed 1 posted Purchase Bill and 1 posted Client Invoice
    const billRes = await acctApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: `PB-PAY-${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'Clay bricks load',
        lines: [
          {
            description: 'Wire-cut bricks',
            ledgerId: materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 150_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    const bill = (await billRes.json()) as Bill;
    const subBill = (await (await acctApi.post(`/api/c/${company.id}/bills/${bill.id}/submit`)).json()) as Bill;
    const appBillRes = await ownerApi.post(`/api/c/${company.id}/approvals/${subBill.approval!.id}/decisions`, {
      data: { decision: 'approve', comment: 'Approved' },
    });
    expect(appBillRes.status(), await appBillRes.text()).toBe(200);
    const postBillRes = await ownerApi.post(`/api/c/${company.id}/bills/${bill.id}/post`, {
      data: { payableLedgerId: tradePayables.id, taxLedgerId: null, tdsLedgerId: null },
    });
    expect(postBillRes.status(), await postBillRes.text()).toBe(200);

    const invRes = await acctApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: client.id,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        projectId: project.id,
        siteId: null,
        customerGstin: '',
        placeOfSupply: '27',
        narration: 'Site excavation milestone',
        retentionRateBp: 0,
        lines: [
          {
            description: 'Excavation milestone',
            ledgerId: contractBilling.id,
            quantityMilli: 1000,
            ratePaise: 250_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(invRes.status(), await invRes.text()).toBe(201);
    const invoice = (await invRes.json()) as Invoice;
    const subInv = (await (await acctApi.post(`/api/c/${company.id}/invoices/${invoice.id}/submit`)).json()) as Invoice;
    const appInvRes = await ownerApi.post(`/api/c/${company.id}/approvals/${subInv.approval!.id}/decisions`, {
      data: { decision: 'approve', comment: 'Approved' },
    });
    expect(appInvRes.status(), await appInvRes.text()).toBe(200);
    const postInvRes = await ownerApi.post(`/api/c/${company.id}/invoices/${invoice.id}/post`, {
      data: {
        receivableLedgerId: tradeReceivables.id,
        taxLedgerId: null,
        retentionLedgerId: null,
      },
    });
    expect(postInvRes.status(), await postInvRes.text()).toBe(200);

    await signInUi(appPage, owner);
    await openCompanyCard(appPage, company);

    // 1. PartyFormPage: numbered steps, Suggest code, and quick Step-1-only create
    await openRoute(`/c/${company.id}/parties/new`);
    await expect(appPage.getByRole('heading', { level: 2, name: 'Basic details' })).toBeVisible();
    await expect(appPage.getByRole('heading', { level: 2, name: 'Contact & address' })).toBeVisible();
    await expect(
      appPage.getByRole('heading', { level: 2, name: 'Tax details (GST & TDS)' }),
    ).toBeVisible();
    await expect(
      appPage.getByRole('heading', { level: 2, name: 'Payment terms & credit limit' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Suggest code' }).click();
    await expect(appPage.getByLabel('Contact code')).not.toHaveValue('');
    await appPage.getByLabel('Contact name').fill(`Quick Brick Traders ${randomDigits(3)}`);
    await appPage.getByRole('button', { name: 'Create party' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/parties/[0-9a-f-]+$`));

    // 2. PaymentFormPage: Use recommended account, Pay all open bills in full, Plain-English summary
    await openRoute(`/c/${company.id}/payments/new`);
    await appPage.getByRole('combobox', { name: /^Supplier/ }).click();
    await appPage.getByRole('option', { name: new RegExp(supplier.name) }).click();
    await appPage.getByRole('button', { name: 'Use recommended account' }).click();
    await appPage.getByRole('button', { name: 'Pay all open bills in full' }).click();
    await expect(appPage.getByRole('status', { name: 'Plain-English summary' })).toContainText(
      supplier.name,
    );
    await expect(appPage.getByRole('status', { name: 'Plain-English summary' })).toContainText(
      '1,500.00',
    );
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/payments/[0-9a-f-]+$`));

    // 3. ReceiptFormPage: Use recommended accounts, Receive all open invoices in full, Plain-English summary
    await openRoute(`/c/${company.id}/receipts/new`);
    await appPage.getByRole('combobox', { name: /^Client/ }).click();
    await appPage.getByRole('option', { name: new RegExp(client.name) }).click();
    await appPage.getByRole('button', { name: 'Use recommended accounts' }).click();
    await appPage.getByRole('button', { name: 'Receive all open invoices in full' }).click();
    await expect(appPage.getByRole('status', { name: 'Plain-English summary' })).toContainText(
      client.name,
    );
    await expect(appPage.getByRole('status', { name: 'Plain-English summary' })).toContainText(
      '2,500.00',
    );
    await appPage.getByRole('button', { name: 'Record receipt' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/receipts/[0-9a-f-]+$`));

    // 4. ProjectPage workspace guide & quick-jump buttons + dismiss
    await openRoute(`/c/${company.id}/projects/${project.id}`);
    const projectGuide = appPage.getByRole('region', { name: 'Project workspace guide' });
    await expect(projectGuide).toBeVisible();
    await projectGuide.getByRole('button', { name: 'Log labour attendance' }).click();
    await expect(appPage).toHaveURL(new RegExp(`\\?tab=operations$`));
    await expect(appPage.getByRole('tab', { name: 'Site Operations' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await projectGuide.getByRole('button', { name: 'Dismiss project guide' }).click();
    await expect(projectGuide).toHaveCount(0);

    // 5. Netting plain-English card
    await openRoute(`/c/${company.id}/netting/new`);
    await expect(appPage.getByRole('region', { name: 'What is netting?' })).toBeVisible();

    // 6. Employee advance recommended account + Plain-English summary
    await openRoute(`/c/${company.id}/employee-advances/new`);
    await expect(appPage.getByRole('button', { name: 'Use recommended account' })).toBeVisible();
    await expect(appPage.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();

    // 7. Bank reconciliation 3-step guide + dismiss
    await openRoute(`/c/${company.id}/banking/${bank.id}/reconcile`);
    const brsGuide = appPage.getByRole('region', { name: 'How bank reconciliation works' });
    await expect(brsGuide).toBeVisible();
    await brsGuide.getByRole('button', { name: 'Dismiss reconciliation guide' }).click();
    await expect(brsGuide).toHaveCount(0);
  });
});
