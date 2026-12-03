import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BankAccount,
  type Company,
  type ExpenseCategory,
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

test.describe('F9.04 Visual document flow, breadcrumbs and guided mistake recovery', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let accountant: TestUser;
  let company: Company;
  let bankAccount: BankAccount;
  let supplier: Party;
  let client: Party;
  let draftBillId: string;
  let draftBillNumber: string;
  let postedInvoiceId: string;
  let postedInvoiceNumber: string;
  let postedExpenseId: string;
  let postedExpenseNumber: string;
  let postedVoucherId: string;
  let postedVoucherNumber: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('ux-f904-owner', { owner: true });
    accountant = createUser('ux-f904-acct');

    const ownerApi = await loginApi(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'FlowRecovery');
    grantCompany(accountant.email, company.code, 'accountant');

    const acctApi = await loginApi(playwright, accountant);
    const today = todayInIndia();

    // Seed supplier & client
    const supRes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'supplier',
        code: `SP${randomDigits(3)}`,
        name: 'Shakti Cement Traders',
        stateCode: '27',
      },
    });
    expect(supRes.status(), await supRes.text()).toBe(201);
    supplier = (await supRes.json()) as Party;

    const cliRes = await acctApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type: 'customer',
        code: `CL${randomDigits(3)}`,
        name: 'Horizon Buildcon',
        stateCode: '27',
      },
    });
    expect(cliRes.status(), await cliRes.text()).toBe(201);
    client = (await cliRes.json()) as Party;

    const ledgersRes = await acctApi.get(`/api/c/${company.id}/ledgers?balances=false`);
    const ledgers = (await ledgersRes.json()) as Ledger[];
    const otherIncome = ledgers.find((l) => l.name === 'Other Income')!;
    const materialExp = ledgers.find((l) => l.name === 'Material Purchases')!;
    const contractBilling = ledgers.find((l) => l.name === 'Contract Billing')!;
    const apLedger = ledgers.find((l) => l.name === 'Trade Payables')!;
    const arLedger = ledgers.find((l) => l.name === 'Trade Receivables')!;

    // Seed Bank account with opening balance for bill payment & manual voucher
    const bankRes = await acctApi.post(`/api/c/${company.id}/bank-accounts`, {
      data: {
        accountType: 'bank',
        name: 'HDFC Main Bank',
        bankName: 'HDFC Bank',
        accountNumber: '502000123456',
        ifsc: 'HDFC0000123',
        openingBalancePaise: 5_00_000_00,
        openingContraLedgerId: otherIncome.id,
      },
    });
    expect(bankRes.status(), await bankRes.text()).toBe(201);
    bankAccount = (await bankRes.json()) as BankAccount;

    // 1. Draft Purchase Bill (will walk through Draft -> Submitted -> Approved -> Confirmed -> Paid)
    draftBillNumber = `PB-${randomDigits(5)}`;
    const billRes = await acctApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: supplier.id,
        supplierInvoiceNumber: draftBillNumber,
        invoiceDate: today,
        dueDate: today,
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'OPC Cement 50kg bags',
        lines: [
          {
            description: 'OPC 53 Grade Cement',
            ledgerId: materialExp.id,
            quantityMilli: 1000,
            ratePaise: 32_000_00,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    draftBillId = ((await billRes.json()) as { id: string }).id;

    // 2. Posted Client Invoice (will test Cancel & Fix Entry)
    const invRes = await acctApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: client.id,
        invoiceDate: today,
        dueDate: today,
        projectId: null,
        siteId: null,
        customerGstin: '',
        placeOfSupply: '27',
        narration: 'Structural steel work billing',
        retentionRateBp: 0,
        retentionReleaseDate: null,
        lines: [
          {
            description: 'Structural steel milestone',
            ledgerId: contractBilling.id,
            quantityMilli: 1000,
            ratePaise: 45_000_00,
            taxRate: 0,
          },
        ],
      },
    });
    expect(invRes.status(), await invRes.text()).toBe(201);
    const createdInv = (await invRes.json()) as { id: string; invoiceNumber: string };
    postedInvoiceId = createdInv.id;
    postedInvoiceNumber = createdInv.invoiceNumber;
    const subInv = await acctApi.post(`/api/c/${company.id}/invoices/${postedInvoiceId}/submit`);
    const subInvBody = (await subInv.json()) as { approval?: { id: string } };
    if (subInvBody.approval?.id) {
      await ownerApi.post(`/api/c/${company.id}/approvals/${subInvBody.approval.id}/decisions`, {
        data: { decision: 'approve', comment: '' },
      });
    }
    const postInv = await acctApi.post(`/api/c/${company.id}/invoices/${postedInvoiceId}/post`, {
      data: { receivableLedgerId: arLedger.id, taxLedgerId: null },
    });
    expect(postInv.status(), await postInv.text()).toBe(200);

    // 3. Posted Office Expense
    const catsRes = await acctApi.get(`/api/c/${company.id}/expense-categories`);
    const cats = (await catsRes.json()) as ExpenseCategory[];
    const electricityCat = cats[0]!;
    const expRes = await acctApi.post(`/api/c/${company.id}/expenses`, {
      data: {
        categoryId: electricityCat.id,
        expenseLedgerId: electricityCat.defaultLedgerId,
        expenseDate: today,
        description: 'Site office utility bill',
        amountPaise: 3_500_00,
        taxRate: 0,
        taxCodeId: null,
        partyId: null,
        vendorName: 'MSEB',
        vendorGstin: '',
        placeOfSupply: '27',
        inputTaxEligible: true,
        inputTaxIneligibleReason: '',
        reference: 'UTL-01',
        departmentId: null,
        projectId: null,
        siteId: null,
        costCategory: null,
        billableStatus: 'non_billable',
        clientId: null,
        narration: 'Monthly utility',
      },
    });
    expect(expRes.status(), await expRes.text()).toBe(201);
    const createdExp = (await expRes.json()) as { id: string; expenseNumber: string };
    postedExpenseId = createdExp.id;
    postedExpenseNumber = createdExp.expenseNumber;
    const subExp = await acctApi.post(`/api/c/${company.id}/expenses/${postedExpenseId}/submit`);
    const subExpBody = (await subExp.json()) as { approval?: { id: string } };
    if (subExpBody.approval?.id) {
      await ownerApi.post(`/api/c/${company.id}/approvals/${subExpBody.approval.id}/decisions`, {
        data: { decision: 'approve', comment: '' },
      });
    }
    const postExp = await acctApi.post(`/api/c/${company.id}/expenses/${postedExpenseId}/post`, {
      data: { paidFromLedgerId: bankAccount.ledgerId, taxLedgerId: null },
    });
    expect(postExp.status(), await postExp.text()).toBe(200);

    // 4. Posted manual Voucher (for Voucher Cancel & Fix Entry)
    const vouRes = await acctApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration: 'Initial adjustment entry to fix',
        lines: [
          {
            ledgerId: materialExp.id,
            partyId: null,
            debitPaise: 5_000_00,
            creditPaise: 0,
            dimensions: {},
          },
          {
            ledgerId: apLedger.id,
            partyId: supplier.id,
            debitPaise: 0,
            creditPaise: 5_000_00,
            dimensions: {},
          },
        ],
      },
    });
    expect(vouRes.status(), await vouRes.text()).toBe(201);
    postedVoucherId = ((await vouRes.json()) as { id: string }).id;
    const postVou = await ownerApi.post(`/api/c/${company.id}/vouchers/${postedVoucherId}/post`);
    expect(postVou.status(), await postVou.text()).toBe(200);
    postedVoucherNumber = ((await postVou.json()) as { number: string }).number;

    // Owner approves edit requests for postedInvoice, postedExpense, and postedVoucher so
    // the Accountant can use Cancel & Fix Entry safely per the edit-approval workflow.
    for (const target of [
      { documentType: 'invoice', documentId: postedInvoiceId },
      { documentType: 'expense', documentId: postedExpenseId },
      { documentType: 'journal', documentId: postedVoucherId },
    ] as const) {
      const erRes = await acctApi.post(`/api/c/${company.id}/edit-requests`, {
        data: {
          ...target,
          reason: 'Fixture correction required',
          requestedChanges: 'Reverse and re-enter corrected document',
        },
      });
      expect(erRes.status(), await erRes.text()).toBe(201);
      const er = (await erRes.json()) as { id: string };
      const decRes = await ownerApi.post(`/api/c/${company.id}/edit-requests/${er.id}/decisions`, {
        data: { decision: 'approve', comment: 'Approved for fixture fix' },
      });
      expect(decRes.status(), await decRes.text()).toBe(200);
    }

    await acctApi.dispose();
    await ownerApi.dispose();
  });

  test('Purchase Bill breadcrumbs, visual lifecycle stepper Draft through Paid, tooltip, and linked records', async ({
    appPage,
    openRoute,
    playwright,
  }) => {
    await signInExpecting(appPage, accountant, new RegExp(`/c/${company.id}/overview$`));
    await openRoute(`/c/${company.id}/bills/${draftBillId}`);

    const breadcrumbs = appPage.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumbs).toContainText('Overview');
    await expect(breadcrumbs).toContainText('Purchases');
    await expect(breadcrumbs).toContainText('Purchase Bills');
    await expect(breadcrumbs).toContainText(`Bill ${draftBillNumber}`);

    const stepper = appPage.getByRole('region', { name: 'Document lifecycle' });
    await expect(stepper).toContainText('Draft');
    await expect(stepper).toContainText('Waiting for Approval');
    await expect(stepper).toContainText('Confirmed');
    await expect(stepper).toContainText('Paid / Settled');
    await expect(stepper).toContainText(
      'Draft saved. Submit this purchase bill for approval when ready.',
    );

    // Primary CTA: Submit for approval
    await stepper.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(stepper).toContainText(
      'Waiting for approval before it can be confirmed into accounts.',
    );

    // Approve via owner API and reload
    const ownerApi = await loginApi(playwright, owner);
    const billRes = await ownerApi.get(`/api/c/${company.id}/bills/${draftBillId}`);
    const billData = (await billRes.json()) as { approval?: { id: string } };
    if (billData.approval?.id) {
      await ownerApi.post(`/api/c/${company.id}/approvals/${billData.approval.id}/decisions`, {
        data: { decision: 'approve', comment: '' },
      });
    }
    await ownerApi.dispose();

    await appPage.reload();
    await expect(stepper).toContainText(
      'Approved. Confirm (Post to accounts) to record it in the ledgers.',
    );

    // Confirm (Post to accounts) via stepper button
    await stepper.getByRole('button', { name: 'Confirm (Post to accounts)' }).click();
    const postDialog = appPage.getByRole('dialog', { name: `Post bill ${draftBillNumber}` });
    await postDialog.getByRole('combobox', { name: /^Supplier payable ledger/ }).click();
    await appPage.getByRole('option', { name: 'Trade Payables' }).click();
    await postDialog.getByRole('button', { name: 'Post' }).click();

    await expect(stepper).toContainText('Confirmed (Posted to accounts)');
    await expect(stepper.getByRole('link', { name: /^Voucher / })).toBeVisible();

    // Hover over Confirmed to verify "Posted to accounts" tooltip
    await stepper.getByText('Confirmed', { exact: true }).hover();
    await expect(appPage.getByRole('tooltip', { name: 'Posted to accounts' })).toBeVisible();

    // Pay bill directly from stepper primary CTA
    await stepper.getByRole('button', { name: 'Pay bill' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/payments/new`));
    await appPage.getByLabel('UTR / reference number').fill('NEFT-F904-1');
    await appPage.getByRole('combobox', { name: /^Pay from/ }).click();
    await appPage.getByRole('option', { name: bankAccount.name }).click();
    await appPage.getByRole('button', { name: 'Record payment' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: /^Payment PV\// })).toBeVisible();

    // Return to BillPage and confirm stepper reaches Paid / Settled with linked Payment
    await openRoute(`/c/${company.id}/bills/${draftBillId}`);
    await expect(stepper).toContainText('Confirmed (Posted to accounts) and paid in full.');
    await expect(stepper.getByRole('link', { name: /^Payment / })).toBeVisible();
  });

  test('Client Invoice breadcrumbs and Cancel & Fix Entry reversal + pre-filled copy', async ({
    appPage,
    openRoute,
  }) => {
    await signInExpecting(appPage, accountant, new RegExp(`/c/${company.id}/overview$`));
    await openRoute(`/c/${company.id}/invoices/${postedInvoiceId}`);

    const breadcrumbs = appPage.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(breadcrumbs).toContainText('Overview');
    await expect(breadcrumbs).toContainText('Sales');
    await expect(breadcrumbs).toContainText('Client Invoices');
    await expect(breadcrumbs).toContainText(`Invoice ${postedInvoiceNumber}`);

    const stepper = appPage.getByRole('region', { name: 'Document lifecycle' });
    await expect(stepper).toContainText('Confirmed (Posted to accounts)');
    await stepper.getByText('Confirmed', { exact: true }).hover();
    await expect(appPage.getByRole('tooltip', { name: 'Posted to accounts' })).toBeVisible();

    // Trigger Cancel & Fix Entry
    await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
    const cancelDialog = appPage.getByRole('dialog', {
      name: `Cancel & Fix Entry — Invoice ${postedInvoiceNumber}`,
    });
    await expect(cancelDialog).toContainText('never silently deletes history');
    await cancelDialog.getByLabel(/^Reason for cancelling/).fill('Wrong milestone rate');
    await cancelDialog.getByRole('button', { name: 'Cancel & Fix Entry' }).click();

    await expect(appPage).toHaveURL(
      new RegExp(`/c/${company.id}/invoices/new\\?copyOf=${postedInvoiceId}`),
    );
    await expect(
      appPage.getByText(`Corrected copy of Invoice ${postedInvoiceNumber}`),
    ).toBeVisible();
    await expect(appPage.getByRole('combobox', { name: /^Client/ })).toHaveValue(
      new RegExp(client.name),
    );

    // Navigating back to the cancelled invoice shows reversal alert and hides Cancel & Fix Entry
    await openRoute(`/c/${company.id}/invoices/${postedInvoiceId}`);
    await expect(
      appPage.getByText(/This client invoice was cancelled via reversal voucher/),
    ).toBeVisible();
    await expect(appPage.getByRole('button', { name: 'Cancel & Fix Entry' })).toHaveCount(0);
  });

  test('Office Expense & Voucher breadcrumbs, stepper, and Voucher Cancel & Fix Entry', async ({
    appPage,
    openRoute,
  }) => {
    await signInExpecting(appPage, accountant, new RegExp(`/c/${company.id}/overview$`));

    // Office Expense detail check
    await openRoute(`/c/${company.id}/expenses/${postedExpenseId}`);
    const expBreadcrumbs = appPage.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(expBreadcrumbs).toContainText('Overview');
    await expect(expBreadcrumbs).toContainText('Expenses');
    await expect(expBreadcrumbs).toContainText('Office Expenses');
    await expect(expBreadcrumbs).toContainText(`Expense ${postedExpenseNumber}`);

    const expStepper = appPage.getByRole('region', { name: 'Document lifecycle' });
    await expect(expStepper).toContainText('Confirmed (Posted to accounts)');
    await expect(appPage.getByRole('button', { name: 'Cancel & Fix Entry' })).toBeVisible();

    // Voucher detail check & Cancel & Fix Entry
    await openRoute(`/c/${company.id}/vouchers/${postedVoucherId}`);
    const vouBreadcrumbs = appPage.getByRole('navigation', { name: 'Breadcrumb' });
    await expect(vouBreadcrumbs).toContainText('Overview');
    await expect(vouBreadcrumbs).toContainText('Money In / Out & Journals');
    await expect(vouBreadcrumbs).toContainText(postedVoucherNumber);

    await expect(appPage.getByRole('region', { name: 'Document lifecycle' })).toContainText(
      'Confirmed (Posted to accounts)',
    );
    await appPage.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
    const cancelDialog = appPage.getByRole('dialog', {
      name: `Cancel & Fix Entry — Voucher ${postedVoucherNumber}`,
    });
    await cancelDialog.getByLabel(/^Reason for cancelling/).fill('Wrong amount booked');
    await cancelDialog.getByRole('button', { name: 'Cancel & Fix Entry' }).click();

    await expect(appPage).toHaveURL(
      new RegExp(`/c/${company.id}/vouchers/new\\?copyOf=${postedVoucherId}`),
    );
    await expect(
      appPage.getByRole('alert').filter({ hasText: `Corrected copy of ${postedVoucherNumber}` }),
    ).toBeVisible();
  });
});
