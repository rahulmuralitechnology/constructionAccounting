import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BankAccount,
  type Company,
  type Ledger,
  type Party,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signInExpecting(page: Page, user: TestUser, target: RegExp) {
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(target);
}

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

test.describe('F9.03 Smart, de-duplicated entry on existing transaction forms', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let company: Company;
  let clientA: Party;
  let clientB: Party;
  let supplier: Party;
  let singleSiteProject: { id: string; code: string; name: string };
  let multiSiteProject: { id: string; code: string; name: string };
  let postedBillNumber: string;
  let postedInvoiceNumber: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('ux-f903-owner', { owner: true });
    accountant = createUser('ux-f903-acct');

    const ownerApi = await loginApi(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'SmartForms');
    grantCompany(accountant.email, company.code, 'company_admin');

    const acctApi = await loginApi(playwright, accountant);
    const today = todayInIndia();

    // Seed Client A, Client B, and a Supplier
    const clientARes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CA${randomDigits(3)}`,
        name: 'Zenith Developers',
        stateCode: '27',
      },
    });
    expect(clientARes.status(), await clientARes.text()).toBe(201);
    clientA = (await clientARes.json()) as Party;

    const clientBRes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CB${randomDigits(3)}`,
        name: 'Metro Infra Corp',
        stateCode: '27',
      },
    });
    expect(clientBRes.status(), await clientBRes.text()).toBe(201);
    clientB = (await clientBRes.json()) as Party;

    const supplierRes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SP${randomDigits(3)}`,
        name: 'Kaveri Earthmovers',
        stateCode: '27',
      },
    });
    expect(supplierRes.status(), await supplierRes.text()).toBe(201);
    supplier = (await supplierRes.json()) as Party;

    // Seed single-site project (0 sites -> Client A) & multi-site project (2 sites -> Client B)
    const p1Res = await acctApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PS-${randomDigits(3)}`,
        name: 'Single Location Villa',
        clientId: clientA.id,
        status: 'active',
        startDate: today,
      },
    });
    expect(p1Res.status(), await p1Res.text()).toBe(201);
    singleSiteProject = (await p1Res.json()) as { id: string; code: string; name: string };

    const p2Res = await acctApi.post(`/api/c/${company.id}/projects`, {
      data: {
        code: `PM-${randomDigits(3)}`,
        name: 'Metro Corridor Stretch',
        clientId: clientB.id,
        status: 'active',
        startDate: today,
        sites: [
          { code: 'ST-A', name: 'North Ramp', location: 'North' },
          { code: 'ST-B', name: 'South Pier', location: 'South' },
        ],
      },
    });
    expect(p2Res.status(), await p2Res.text()).toBe(201);
    multiSiteProject = (await p2Res.json()) as { id: string; code: string; name: string };

    // Seed bank account + one posted Purchase Bill & one posted Client Invoice for Pay/Receive Selected
    const ledgersRes = await acctApi.get(`/api/c/${company.id}/ledgers?balances=false`);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    const otherIncome = ledgers.find((l) => l.name === 'Other Income')!;
    const materialExp = ledgers.find((l) => l.name === 'Material Purchases')!;
    const contractBilling = ledgers.find((l) => l.name === 'Contract Billing')!;
    const apLedger = ledgers.find((l) => l.name === 'Trade Payables')!;
    const arLedger = ledgers.find((l) => l.name === 'Trade Receivables')!;

    const bankRes = await acctApi.post(`/api/c/${company.id}/bank-accounts`, {
      data: {
        accountType: 'bank',
        name: 'ICICI Ops Account',
        bankName: 'ICICI Bank',
        accountNumber: '000405001234',
        ifsc: 'ICIC0000004',
        openingBalancePaise: 5_00_000_00,
        openingContraLedgerId: otherIncome.id,
      },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);
    (await bankRes.json()) as BankAccount;

    postedBillNumber = `PB-${randomDigits(5)}`;
    const billRes = await acctApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: postedBillNumber,
        invoiceDate: today,
        dueDate: today,
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'Seeded bill for pay selected',
        lines: [
          {
            description: 'Gravel & Aggregates',
            ledgerId: materialExp.id,
            quantityMilli: 1000,
            ratePaise: 25_000_00,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    const createdBill = (await billRes.json()) as { id: string };
    const subBill = await acctApi.post(`/api/c/${company.id}/bills/${createdBill.id}/submit`);
    const subBillBody = (await subBill.json()) as { approval?: { id: string } };
    if (subBillBody.approval?.id) {
      await ownerApi.post(`/api/c/${company.id}/approvals/${subBillBody.approval.id}/decisions`, {
        data: { decision: 'approve', comment: '' },
      });
    }
    const postBillRes = await acctApi.post(`/api/c/${company.id}/bills/${createdBill.id}/post`, {
      data: { payableLedgerId: apLedger.id, taxLedgerId: null },
    });
    expect(postBillRes.status(), await postBillRes.text()).toBe(200);

    const invRes = await acctApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: clientA.id,
        invoiceDate: today,
        dueDate: today,
        projectId: singleSiteProject.id,
        siteId: null,
        customerGstin: '',
        placeOfSupply: '27',
        narration: 'Seeded invoice for receive selected',
        retentionRateBp: 0,
        retentionReleaseDate: null,
        lines: [
          {
            description: 'Slab stage milestone',
            ledgerId: contractBilling.id,
            quantityMilli: 1000,
            ratePaise: 40_000_00,
            taxRate: 0,
          },
        ],
      },
    });
    expect(invRes.status(), await invRes.text()).toBe(201);
    const createdInv = (await invRes.json()) as { id: string; invoiceNumber: string };
    postedInvoiceNumber = createdInv.invoiceNumber;
    const subInv = await acctApi.post(`/api/c/${company.id}/invoices/${createdInv.id}/submit`);
    const subInvBody = (await subInv.json()) as { approval?: { id: string } };
    if (subInvBody.approval?.id) {
      await ownerApi.post(`/api/c/${company.id}/approvals/${subInvBody.approval.id}/decisions`, {
        data: { decision: 'approve', comment: '' },
      });
    }
    const postInvRes = await acctApi.post(
      `/api/c/${company.id}/invoices/${createdInv.id}/post`,
      { data: { receivableLedgerId: arLedger.id, taxLedgerId: null } },
    );
    expect(postInvRes.status(), await postInvRes.text()).toBe(200);

    await acctApi.dispose();
    await ownerApi.dispose();
  });

  test('smart classification, Client derivation, Site & Tracking Tag hiding, Duplicate Last, QuickEntryGrid paste, and Pay/Receive Selected', async ({
    appPage,
    openRoute,
  }) => {
    await signInExpecting(appPage, accountant, new RegExp(`/c/${company.id}/overview$`));

    // 1. InvoiceFormPage: Single-site project hides Site and derives Client A; multi-site shows Site & derives Client B.
    await openRoute(`/c/${company.id}/invoices/new`);
    await expect(appPage.getByLabel('Site')).toHaveCount(0);

    await appPage.getByRole('combobox', { name: 'Project' }).click();
    await appPage.getByRole('option', { name: new RegExp(singleSiteProject.name) }).click();
    await expect(
      appPage.getByText(new RegExp(`Client:.*${clientA.name}.*\\(derived from project\\)`)),
    ).toBeVisible();
    await expect(appPage.getByLabel('Site')).toHaveCount(0);

    await appPage.getByRole('combobox', { name: 'Project' }).click();
    await appPage.getByRole('option', { name: new RegExp(multiSiteProject.name) }).click();
    await expect(
      appPage.getByText(new RegExp(`Client:.*${clientB.name}.*\\(derived from project\\)`)),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: 'Site' })).toBeVisible();

    // 2. Extra Tracking Tags (Department, Cost code, Cost centre) stay hidden until enabled in Settings.
    await openRoute(`/c/${company.id}/expenses/new`);
    await expect(appPage.getByLabel('Department')).toHaveCount(0);

    await openRoute(`/c/${company.id}/vouchers/new`);
    await expect(appPage.getByLabel(/Department for line/)).toHaveCount(0);
    await expect(appPage.getByLabel(/Cost code for line/)).toHaveCount(0);
    await expect(appPage.getByLabel(/Cost centre for line/)).toHaveCount(0);

    await openRoute(`/c/${company.id}/dimensions`);
    await appPage.getByRole('switch', { name: 'Enable Department on forms' }).check();
    await expect(appPage.getByText('Department enabled on transaction forms.')).toBeVisible();
    await openRoute(`/c/${company.id}/expenses/new`);
    await expect(appPage.getByRole('combobox', { name: 'Department' })).toBeVisible();

    // 3. BillFormPage: collapsed Accordions, ? tooltips, Quick Add Contact/Project preserving lines,
    //    Single-Pick Category auto-filling Ledger + Cost Category + GST + TDS, and auto-expand on reopen.
    await openRoute(`/c/${company.id}/bills/new`);

    const gstAccordionBtn = appPage.getByRole('button', { name: /GST & Place of Supply Details/ });
    const tdsAccordionBtn = appPage.getByRole('button', { name: /TDS \(Tax Deducted at Source\)/ });
    const deductionsAccordionBtn = appPage.getByRole('button', {
      name: /Deductions & Held-back \(Retention\)/,
    });
    await expect(gstAccordionBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(tdsAccordionBtn).toHaveAttribute('aria-expanded', 'false');
    await expect(deductionsAccordionBtn).toHaveAttribute('aria-expanded', 'false');

    // Type line description first, then Quick Add Contact & Quick Add Project without losing the line!
    await appPage.getByRole('textbox', { name: /^Description for line 1/ }).fill('Earthwork excavation');

    await appPage.getByRole('button', { name: 'Quick add contact' }).click();
    const contactDialog = appPage.getByRole('dialog', { name: 'Quick add contact' });
    await contactDialog.getByRole('textbox', { name: /^Contact name/ }).fill('Quick Earthworks Vendor');
    await contactDialog.getByRole('button', { name: 'Add contact' }).click();
    await expect(contactDialog).toHaveCount(0);
    await expect(appPage.getByRole('combobox', { name: /^Supplier/ })).toHaveValue(
      /Quick Earthworks Vendor/,
    );

    await appPage.getByRole('button', { name: 'Quick add project' }).click();
    const projectDialog = appPage.getByRole('dialog', { name: 'Quick add project' });
    await projectDialog.getByRole('textbox', { name: /^Project name/ }).fill('Quick Highway Package');
    await projectDialog.getByRole('button', { name: 'Add project' }).click();
    await expect(projectDialog).toHaveCount(0);
    await expect(appPage.getByRole('textbox', { name: /^Description for line 1/ })).toHaveValue(
      'Earthwork excavation',
    );

    // Pick single plain-English Category: Subcontractor Works
    await appPage.getByRole('combobox', { name: 'Category or material for line 1' }).click();
    await appPage.getByRole('option', { name: 'Subcontractor Works' }).click();

    await expect(appPage.getByRole('combobox', { name: 'Ledger for line 1' })).toHaveValue(
      'Subcontract Charges',
    );
    await expect(appPage.getByRole('combobox', { name: 'Cost category for line 1' })).toContainText(
      'Subcontractor',
    );
    await expect(appPage.getByRole('combobox', { name: 'Tax code for line 1' })).toContainText(
      'GST18',
    );
    // TDS accordion auto-expanded with 194C!
    await expect(tdsAccordionBtn).toHaveAttribute('aria-expanded', 'true');
    await expect(appPage.getByRole('combobox', { name: 'TDS section' })).toContainText('194C');

    // Fill qty & rate + a one-off Retention deduction, check ? tooltip & sticky action bar, and save draft.
    await appPage.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
    await appPage.getByRole('textbox', { name: /^Rate for line 1/ }).fill('50000');
    await appPage.getByRole('textbox', { name: /^Supplier invoice number/ }).fill('QEV-001');

    await deductionsAccordionBtn.click();
    await expect(appPage.getByRole('button', { name: 'Help: Held-back retention and deductions' })).toBeVisible();
    await appPage.getByRole('textbox', { name: /Retention \(₹\)/ }).fill('2500');

    const stickyActions = appPage.getByRole('region', { name: 'Form actions' });
    await expect(stickyActions).toBeVisible();
    await stickyActions.getByRole('button', { name: 'Save bill' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/bills/[0-9a-f-]+$`));

    // Reopen Edit and confirm TDS & Deductions accordions auto-expand when values exist.
    await appPage.getByRole('button', { name: 'Edit' }).click();
    await expect(
      appPage.getByRole('button', { name: /TDS \(Tax Deducted at Source\)/ }),
    ).toHaveAttribute('aria-expanded', 'true');
    await expect(
      appPage.getByRole('button', { name: /Deductions & Held-back \(Retention\)/ }),
    ).toHaveAttribute('aria-expanded', 'true');

    // 4. Safe Duplicate Last: clears supplier invoice number & deductions, copies recurring defaults.
    await openRoute(`/c/${company.id}/bills/new`);
    await appPage.getByRole('button', { name: 'Duplicate Last' }).click();
    await expect(appPage.getByRole('combobox', { name: /^Supplier/ })).toHaveValue(
      /Quick Earthworks Vendor/,
    );
    await expect(appPage.getByRole('textbox', { name: /^Supplier invoice number/ })).toHaveValue('');
    await expect(appPage.getByRole('textbox', { name: /^Description for line 1/ })).toHaveValue(
      'Earthwork excavation',
    );
    await expect(
      appPage.getByRole('button', { name: /Deductions & Held-back \(Retention\)/ }),
    ).toHaveAttribute('aria-expanded', 'false');

    // 5. Guided Payment entry & Full Debit/Credit Journal on VoucherFormPage.
    await openRoute(`/c/${company.id}/vouchers/new`);
    await expect(appPage.getByRole('textbox', { name: 'Debit for line 1' })).toBeVisible();

    await appPage.getByRole('combobox', { name: 'Voucher type' }).click();
    await appPage.getByRole('option', { name: 'Payment' }).click();
    await expect(appPage.getByRole('region', { name: 'Guided voucher entry' })).toBeVisible();

    await appPage.getByRole('combobox', { name: /Paid from/ }).click();
    await appPage.getByRole('option', { name: /ICICI Ops Account/ }).click();
    await appPage.getByRole('combobox', { name: /Paid for/ }).click();
    await appPage.getByRole('option', { name: /General Site Expenses/ }).click();
    await appPage.getByRole('textbox', { name: /Amount \(₹\)/ }).fill('1200');
    await appPage.getByRole('textbox', { name: 'Narration' }).fill('Site petty cash replenishment');

    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/vouchers/[0-9a-f-]+$`));

    // 6. <QuickEntryGrid>: Ctrl+V paste, atomic row error highlighting without losing valid rows, and mobile stacked cards.
    await openRoute(`/c/${company.id}/expenses/new`);
    await appPage.getByRole('tab', { name: 'Quick multi-row sheet' }).click();

    const firstDescInput = appPage.getByLabel('Description for row 1');
    await firstDescInput.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'Site tea and snacks\t500\nMissing amount row\t');
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }));
    });

    await expect(firstDescInput).toHaveValue('Site tea and snacks');
    await expect(appPage.getByLabel('Amount for row 1')).toHaveValue('500');
    await expect(appPage.getByLabel('Description for row 2')).toHaveValue('Missing amount row');

    // Atomic validation failure: row 2 fails, valid row 1 stays preserved, nothing saved.
    await appPage.getByRole('button', { name: 'Save all rows' }).click();
    await expect(
      appPage.getByText('Fix the highlighted rows before saving — nothing has been saved yet.'),
    ).toBeVisible();
    await expect(appPage.getByLabel('Amount for row 1')).toHaveValue('500');

    // Fix row 2 and verify mobile stacked-card responsive mode before saving!
    await appPage.getByLabel('Amount for row 2').fill('250');
    await appPage.setViewportSize({ width: 390, height: 844 });
    await expect(appPage.getByTestId('quick-entry-mobile-cards')).toBeVisible();
    await appPage.setViewportSize({ width: 1280, height: 800 });

    await appPage.getByRole('button', { name: 'Save all rows' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/expenses$`));

    // 7. Pay Selected & Receive Selected show full confirmation summary before posting.
    await openRoute(`/c/${company.id}/payables`);
    const billRow = appPage
      .getByRole('grid', { name: 'Outstanding bills' })
      .getByRole('row')
      .filter({ hasText: postedBillNumber });
    await billRow.getByRole('checkbox').check();
    await appPage.getByRole('button', { name: 'Pay Selected' }).click();

    const payDialog = appPage.getByRole('dialog', { name: 'Confirm Payment Summary' });
    await expect(payDialog).toBeVisible();
    await expect(payDialog.getByRole('table', { name: 'Selected bills summary' })).toContainText(
      postedBillNumber,
    );
    await expect(payDialog.getByRole('table', { name: 'Selected bills summary' })).toContainText(
      '₹25,000.00',
    );
    await payDialog.getByRole('button', { name: 'Confirm & Record Payment' }).click();
    await expect(payDialog).toHaveCount(0);
    await expect(appPage.getByText(/Recorded 1 payment/)).toBeVisible();

    await openRoute(`/c/${company.id}/invoices`);
    const invRow = appPage
      .getByRole('grid', { name: 'Invoices' })
      .getByRole('row')
      .filter({ hasText: postedInvoiceNumber });
    await invRow.getByRole('checkbox').check();
    await appPage.getByRole('button', { name: 'Receive Selected' }).click();

    const receiveDialog = appPage.getByRole('dialog', { name: 'Confirm Money Received Summary' });
    await expect(receiveDialog).toBeVisible();
    await expect(
      receiveDialog.getByRole('table', { name: 'Selected invoices summary' }),
    ).toContainText(postedInvoiceNumber);
    await expect(
      receiveDialog.getByRole('table', { name: 'Selected invoices summary' }),
    ).toContainText('₹40,000.00');
    await receiveDialog.getByRole('button', { name: 'Confirm & Record Receipt' }).click();
    await expect(receiveDialog).toHaveCount(0);
    await expect(appPage.getByText(/Recorded money received/)).toBeVisible();
  });
});
