import type { APIRequestContext, Page } from '@playwright/test';
import {
  EMPTY_PARTY,
  formatPaise,
  todayInIndia,
  type AgeingReport,
  type ApprovalRequest,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type Netting,
  type Party,
  type PartyLedger,
  type Voucher,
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

async function openSection(page: Page, company: Company, section: string, heading = section) {
  await sideNav(page).getByRole('link', { name: 'Home' }).click();
  await page
    .getByRole('list', { name: 'Your companies' })
    .getByRole('button', { name: company.legalName })
    .click();
  await sideNav(page).getByRole('link', { name: section }).click();
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

test.describe('F2.18 Explicit payable/receivable netting', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Payable/receivable netting is verified in the web app.',
  );
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;
  let approverApi: APIRequestContext;
  let company: Company;
  let accountant: TestUser;
  let approver: TestUser;
  let contractor: Party;
  let rccBill: Bill;
  let cementVoucher: Voucher;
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

    const owner = createUser('net-owner', { owner: true });
    ownerApi = await login(owner);
    company = await createCompanyViaApi(ownerApi, 'Party netting');

    accountant = createUser('net-accountant');
    grantCompany(accountant.email, company.code, 'accountant');
    approver = createUser('net-approver');
    grantCompany(approver.email, company.code, 'approver');

    accountantApi = await login(accountant);
    approverApi = await login(approver);

    for (const [key, name, nature] of [
      ['charges', 'Subcontract charges', 'expense'],
      ['payables', 'Subcontractor payables', 'liability'],
      ['recoverable', 'Material recoverable from contractors', 'asset'],
      ['stores', 'Site stores', 'asset'],
      ['revenue', 'Contract billing revenue', 'income'],
      ['receivables', 'Client trade receivables', 'asset'],
    ] as const) {
      const response = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(response.status(), await response.text()).toBe(201);
      ledgers[key] = (await response.json()) as Ledger;
    }

    const createdParty = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'SUB-RCC',
        name: 'Sai RCC Contractors',
        type: 'subcontractor',
      },
    });
    expect(createdParty.status()).toBe(201);
    contractor = (await createdParty.json()) as Party;

    const docDate = todayInIndia();

    // Ex 2 payable: ₹80,000 posted supplier bill for RCC work done.
    const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: contractor.id,
        supplierInvoiceNumber: `RCC/2026/${randomDigits(3)}`,
        invoiceDate: docDate,
        dueDate: docDate,
        narration: 'RCC slab 3 casting',
        lines: [
          {
            description: 'RCC slab 3 labour and shuttering',
            ledgerId: ledgers.charges!.id,
            quantityMilli: 1_000,
            ratePaise: 8_000_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status(), await billRes.text()).toBe(201);
    const draftBill = (await billRes.json()) as Bill;
    const subBillRes = await accountantApi.post(
      `/api/c/${company.id}/bills/${draftBill.id}/submit`,
    );
    expect(subBillRes.ok()).toBe(true);
    const submittedBill = (await subBillRes.json()) as Bill;
    const appBillRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${submittedBill.approval!.id}/decisions`,
      { data: { decision: 'approve', comment: 'Verified measurement sheet' } },
    );
    expect(appBillRes.ok()).toBe(true);
    const postBillRes = await accountantApi.post(
      `/api/c/${company.id}/bills/${draftBill.id}/post`,
      { data: { payableLedgerId: ledgers.payables!.id } },
    );
    expect(postBillRes.ok(), await postBillRes.text()).toBe(true);
    rccBill = (await postBillRes.json()) as Bill;

    // Ex 2 receivable: ₹25,000 posted journal voucher for cement issued from site stores.
    const voucherRes = await accountantApi.post(`/api/c/${company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: docDate,
        narration: 'Cement issued to contractor from site stores',
        lines: [
          {
            ledgerId: ledgers.recoverable!.id,
            debitPaise: 2_500_000,
            creditPaise: 0,
            partyId: contractor.id,
          },
          {
            ledgerId: ledgers.stores!.id,
            debitPaise: 0,
            creditPaise: 2_500_000,
            partyId: null,
          },
        ],
      },
    });
    expect(voucherRes.status(), await voucherRes.text()).toBe(201);
    const draftVoucher = (await voucherRes.json()) as Voucher;
    const postVoucherRes = await accountantApi.post(
      `/api/c/${company.id}/vouchers/${draftVoucher.id}/post`,
    );
    expect(postVoucherRes.ok(), await postVoucherRes.text()).toBe(true);
    cementVoucher = (await postVoucherRes.json()) as Voucher;
  });

  test.afterAll(async () => {
    for (const api of [ownerApi, accountantApi, approverApi]) await api.dispose();
  });

  test('Ex 2: netting ₹25,000 requires approval; after posting, payable is ₹55,000 and receivable is ₹0 with links shown', async ({
    appPage,
  }) => {
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Parties');
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: /^SUB-RCC/ })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: contractor.name })).toBeVisible();

    // Before netting: ₹80,000 payable and ₹25,000 receivable stay separate.
    const ledgerSection = appPage.getByRole('region', { name: 'Party ledger' });
    await expect(ledgerSection.getByLabel('Payable to party')).toHaveText(formatPaise(8_000_000));
    await expect(ledgerSection.getByLabel('Receivable from party')).toHaveText(
      formatPaise(2_500_000),
    );

    // Start netting directly from the party page.
    const nettingsSection = appPage.getByRole('region', {
      name: 'Payable/receivable nettings',
    });
    await nettingsSection.getByRole('button', { name: 'New netting' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'New payable/receivable netting' }),
    ).toBeVisible();

    await appPage.getByLabel('Payable to settle').click();
    await appPage
      .getByRole('option', { name: new RegExp(`Bill ${rccBill.supplierInvoiceNumber}`) })
      .click();

    await appPage.getByLabel('Receivable to settle').click();
    await appPage
      .getByRole('option', { name: new RegExp(`Voucher ${cementVoucher.number}`) })
      .click();

    await expect(appPage.getByLabel('Open payable')).toHaveText(formatPaise(8_000_000));
    await expect(appPage.getByLabel('Open receivable')).toHaveText(formatPaise(2_500_000));
    await expect(appPage.getByLabel('Maximum nettable')).toHaveText(formatPaise(2_500_000));
    await expect(appPage.getByLabel('Amount (₹)')).toHaveValue('25000.00');

    // Over-settling above the ₹25,000 receivable is rejected.
    await appPage.getByLabel('Amount (₹)').fill('30000');
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(
      appPage.getByText('More than the ₹25,000.00 open on the receivable.').first(),
    ).toBeVisible();

    // Save the valid ₹25,000 netting draft.
    await appPage.getByLabel('Amount (₹)').fill('25000');
    await appPage
      .getByLabel('Narration')
      .fill('Offset cement issued from stores against RCC slab 3 bill');
    await appPage.getByRole('button', { name: 'Save draft' }).click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Netting NET-00001' }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Netting status')).toHaveText('Draft');
    await expect(appPage.getByRole('button', { name: 'Post netting' })).toHaveCount(0);

    const nettingId = appPage.url().split('/').at(-1)!;

    // Attempting to post a draft via the API is refused with 409.
    const postDraftAttempt = await accountantApi.post(
      `/api/c/${company.id}/netting/${nettingId}/post`,
    );
    expect(postDraftAttempt.status()).toBe(409);

    // Submit for approval: status moves to Submitted, still cannot be posted, and balances have not moved yet.
    await appPage.getByRole('button', { name: 'Submit for approval' }).click();
    await expect(appPage.getByText('Submitted for approval.', { exact: true })).toBeVisible();
    await expect(appPage.getByLabel('Netting status')).toHaveText('Submitted');
    await expect(appPage.getByRole('button', { name: 'Post netting' })).toHaveCount(0);
    const approvalRegion = appPage.getByRole('region', { name: 'Approval' });
    await expect(approvalRegion.getByLabel('Approval status')).toHaveText('Awaiting approval');

    const postSubmittedAttempt = await accountantApi.post(
      `/api/c/${company.id}/netting/${nettingId}/post`,
    );
    expect(postSubmittedAttempt.status()).toBe(409);

    const prePostLedger = (await (
      await accountantApi.get(`/api/c/${company.id}/parties/${contractor.id}/ledger`)
    ).json()) as PartyLedger;
    expect([prePostLedger.payablePaise, prePostLedger.receivablePaise]).toEqual([
      8_000_000, 2_500_000,
    ]);

    await signOut(appPage);

    // Approver reviews and approves NET-00001 from the Approvals inbox.
    await signIn(appPage, approver);
    await openSection(appPage, company, 'Approvals');
    const inboxRow = appPage
      .getByRole('grid', { name: 'Approval inbox' })
      .getByRole('row', { name: /NET-00001/ });
    await expect(inboxRow).toContainText('Payable/receivable nettings');
    await expect(inboxRow).toContainText(formatPaise(2_500_000));
    await inboxRow.click();

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Netting NET-00001' }),
    ).toBeVisible();
    await appPage
      .getByRole('region', { name: 'Approval' })
      .getByRole('button', { name: 'Approve' })
      .click();
    const dialog = appPage.getByRole('dialog', { name: 'Approve netting' });
    await dialog.getByLabel('Comment').fill('Approved store recovery against slab 3 bill');
    await dialog.getByRole('button', { name: 'Approve' }).click();
    await expect(appPage.getByLabel('Netting status')).toHaveText('Approved');

    await signOut(appPage);

    // Accountant posts the approved netting document.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Party netting');
    await appPage
      .getByRole('grid', { name: 'Netting documents' })
      .getByRole('row', { name: /NET-00001/ })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Netting NET-00001' }),
    ).toBeVisible();
    await appPage.getByRole('button', { name: 'Post netting' }).click();

    await expect(appPage.getByLabel('Netting status')).toHaveText('Posted');
    await expect(appPage.getByLabel('Voucher')).toHaveText(/^AJ\//);
    const settledDocs = appPage.getByRole('region', { name: 'Settled documents' });
    await expect(settledDocs.getByLabel('Remaining payable')).toHaveText(formatPaise(5_500_000));
    await expect(settledDocs.getByLabel('Remaining receivable')).toHaveText(formatPaise(0));

    // Follow the settled payable link to the supplier bill and verify remaining balance + link back.
    await settledDocs.getByLabel('Settled payable').click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Bill ${rccBill.supplierInvoiceNumber}` }),
    ).toBeVisible();
    const billPayments = appPage.getByRole('region', { name: 'Payments' });
    await expect(billPayments.getByLabel('Netted')).toHaveText(formatPaise(2_500_000));
    await expect(billPayments.getByLabel('Remaining payable')).toHaveText(formatPaise(5_500_000));
    const billNettingsTable = billPayments.getByRole('table', { name: 'Bill nettings' });
    await expect(billNettingsTable).toContainText('NET-00001');
    await expect(billNettingsTable).toContainText(`Voucher ${cementVoucher.number}`);
    await billNettingsTable.getByRole('link', { name: 'NET-00001' }).click();

    // Follow the settled receivable link to the cement issue voucher.
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Netting NET-00001' }),
    ).toBeVisible();
    await settledDocs.getByLabel('Settled receivable').click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: cementVoucher.number! }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Status', { exact: true })).toHaveText('Posted');
    await expect(appPage.getByLabel('Narration', { exact: true })).toHaveText(
      'Cement issued to contractor from site stores',
    );

    // Open the party page: payable is now ₹55,000, receivable is ₹0, and the netting links are shown.
    await sideNav(appPage).getByRole('link', { name: 'Parties' }).click();
    await appPage
      .getByRole('grid', { name: 'Parties' })
      .getByRole('row', { name: /^SUB-RCC/ })
      .click();
    await expect(appPage.getByRole('heading', { level: 1, name: contractor.name })).toBeVisible();

    await expect(ledgerSection.getByLabel('Payable to party')).toHaveText(formatPaise(5_500_000));
    await expect(ledgerSection.getByLabel('Receivable from party')).toHaveText(formatPaise(0));

    const partyNettingsGrid = nettingsSection.getByRole('grid', { name: 'Party nettings' });
    const partyNettingRow = partyNettingsGrid.getByRole('row', { name: /NET-00001/ });
    await expect(partyNettingRow.getByRole('link', { name: 'NET-00001' })).toBeVisible();
    await expect(
      partyNettingRow.getByRole('link', { name: `Bill ${rccBill.supplierInvoiceNumber}` }),
    ).toBeVisible();
    await expect(
      partyNettingRow.getByRole('link', { name: `Voucher ${cementVoucher.number}` }),
    ).toBeVisible();
    await expect(partyNettingRow.getByRole('link', { name: /^AJ\// })).toBeVisible();
  });

  test('settling a supplier bill against a client invoice updates both documents and ageing reports', async ({
    appPage,
  }) => {
    const docDate = todayInIndia();
    const partyRes = await accountantApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'PTY-DUAL',
        name: 'Deccan Infra Associates',
        type: 'other',
      },
    });
    expect(partyRes.status()).toBe(201);
    const dualParty = (await partyRes.json()) as Party;

    // Posted supplier bill for ₹80,000.
    const billRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
      data: {
        partyId: dualParty.id,
        supplierInvoiceNumber: `DIA/2026/${randomDigits(3)}`,
        invoiceDate: docDate,
        dueDate: docDate,
        narration: 'Plant hire charges',
        lines: [
          {
            description: 'Excavator hire',
            ledgerId: ledgers.charges!.id,
            quantityMilli: 1_000,
            ratePaise: 8_000_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status()).toBe(201);
    const draftBill = (await billRes.json()) as Bill;
    const subBill = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${draftBill.id}/submit`)
    ).json()) as Bill;
    await approverApi.post(`/api/c/${company.id}/approvals/${subBill.approval!.id}/decisions`, {
      data: { decision: 'approve', comment: 'OK' },
    });
    const postedBill = (await (
      await accountantApi.post(`/api/c/${company.id}/bills/${draftBill.id}/post`, {
        data: { payableLedgerId: ledgers.payables!.id },
      })
    ).json()) as Bill;

    // Posted client invoice for ₹25,000.
    const invRes = await accountantApi.post(`/api/c/${company.id}/invoices`, {
      data: {
        partyId: dualParty.id,
        invoiceDate: docDate,
        dueDate: docDate,
        narration: 'Diesel back-charge invoice',
        lines: [
          {
            description: 'HSD supplied at site',
            ledgerId: ledgers.revenue!.id,
            quantityMilli: 1_000,
            ratePaise: 2_500_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(invRes.status()).toBe(201);
    const draftInv = (await invRes.json()) as Invoice;
    const subInv = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${draftInv.id}/submit`)
    ).json()) as Invoice;
    await approverApi.post(`/api/c/${company.id}/approvals/${subInv.approval!.id}/decisions`, {
      data: { decision: 'approve', comment: 'OK' },
    });
    const postedInvoice = (await (
      await accountantApi.post(`/api/c/${company.id}/invoices/${draftInv.id}/post`, {
        data: { receivableLedgerId: ledgers.receivables!.id },
      })
    ).json()) as Invoice;

    // Create, submit, approve and post a ₹25,000 netting between the bill and client invoice.
    const createNetRes = await accountantApi.post(`/api/c/${company.id}/netting`, {
      data: {
        partyId: dualParty.id,
        nettingDate: docDate,
        amountPaise: 2_500_000,
        narration: 'Net diesel invoice against excavator hire bill',
        billId: postedBill.id,
        invoiceId: postedInvoice.id,
      },
    });
    expect(createNetRes.status(), await createNetRes.text()).toBe(201);
    const draftNetting = (await createNetRes.json()) as Netting;

    const subNetRes = await accountantApi.post(
      `/api/c/${company.id}/netting/${draftNetting.id}/submit`,
    );
    expect(subNetRes.ok()).toBe(true);
    const submittedNetting = (await subNetRes.json()) as Netting;
    const approvalReq = submittedNetting.approval as ApprovalRequest;

    const appNetRes = await approverApi.post(
      `/api/c/${company.id}/approvals/${approvalReq.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(appNetRes.ok()).toBe(true);

    const postNetRes = await accountantApi.post(
      `/api/c/${company.id}/netting/${draftNetting.id}/post`,
    );
    expect(postNetRes.ok(), await postNetRes.text()).toBe(true);
    const postedNetting = (await postNetRes.json()) as Netting;

    // Verify Invoice UI shows Netted ₹25,000, Remaining receivable ₹0, and link to NET-00002.
    await signIn(appPage, accountant);
    await openSection(appPage, company, 'Client invoices');
    await appPage
      .getByRole('grid', { name: 'Invoices' })
      .getByRole('row', { name: new RegExp(postedInvoice.invoiceNumber) })
      .click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: `Invoice ${postedInvoice.invoiceNumber}` }),
    ).toBeVisible();
    await expect(appPage.getByLabel('Receipt status')).toHaveText('Received');
    const receiptsSection = appPage.getByRole('region', { name: 'Receipts' });
    await expect(receiptsSection.getByLabel('Netted')).toHaveText(formatPaise(2_500_000));
    await expect(receiptsSection.getByLabel('Remaining receivable')).toHaveText(formatPaise(0));
    const invoiceNettingsTable = receiptsSection.getByRole('table', { name: 'Invoice nettings' });
    await expect(
      invoiceNettingsTable.getByRole('link', { name: postedNetting.nettingNumber }),
    ).toBeVisible();
    await expect(invoiceNettingsTable).toContainText(`Bill ${postedBill.supplierInvoiceNumber}`);

    // Verify ageing report reflects ₹55,000 open payable and ₹0 open receivable for this party.
    const ageingRes = await accountantApi.get(
      `/api/c/${company.id}/ageing?asAt=${docDate}&partyId=${dualParty.id}`,
    );
    expect(ageingRes.ok()).toBe(true);
    const ageing = (await ageingRes.json()) as AgeingReport;
    expect(ageing.payables.totals.totalPaise).toBe(5_500_000);
    expect(ageing.receivables.totals.totalPaise).toBe(0);
  });
});
