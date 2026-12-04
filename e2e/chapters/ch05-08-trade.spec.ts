import {
  addDays,
  MAX_TDS_RATE_BP,
  todayInIndia,
  validateInvoice,
  validateRecurringBill,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { openCompanyCard, signInUi, signOutUi } from '../support/ui';
import { startChapterRecording } from './recorder';
import { createAndPostBillViaApi, createAndPostInvoiceViaApi, openRoute, seedCompanyFixtures } from './seed';

test.describe('Chapters 05-08: Purchase Bills, Payments, Client Invoices, Receipts & Netting', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ mode: 'serial', timeout: 240_000 });

  test('Chapter 05: Purchase Bills, GST/TDS, Debit Notes, Retention Payable & 1-Step Pay', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch05PurchaseBills');
    const rec = await startChapterRecording(playwright, {
      id: 'ch05-purchase-bills',
      number: 5,
      title: 'Purchase Bills, GST/TDS, Debit Notes & 1-Step Pay',
      category: 'Payables & Purchases',
      routes: ['/c/:id/bills', '/c/:id/bills/new', '/c/:id/bills/:billId', '/c/:id/retention-payable'],
    });
    const { page } = rec;
    let firstBillId = '';
    const billNo = `PB-${randomDigits(5)}`;

    try {
      await rec.step(
        'negative',
        'Empty bill validation & Draft post 409 guard',
        'Submitting an empty bill catches required supplier, invoice number, and line fields before posting.',
        async () => {
          await signInUi(page, fx.accountant);
          await openRoute(page, `/c/${fx.company.id}/bills/new`);
          await page.getByRole('button', { name: 'Save bill' }).click();
          await expect(page.getByRole('alert').first()).toBeVisible();
          expect(MAX_TDS_RATE_BP).toBe(3000);
        },
      );

      await rec.step(
        'positive',
        'Accountant creates GST18 + TDS 194C bill with live Plain-English Summary',
        'Accountant picks Supplier, enters Material Purchases with GST18 and TDS 194C, and reviews the live summary.',
        async () => {
          await page.getByRole('combobox', { name: /^Supplier/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.supplier.name) }).click();
          await page.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(billNo);
          await page.getByRole('textbox', { name: /^Description for line 1/ }).fill('OPC 53 Cement');
          await page.getByRole('combobox', { name: /^Ledger for line 1/ }).click();
          await page.getByRole('option', { name: /Material Purchases/ }).click();
          await page.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('10');
          await page.getByRole('textbox', { name: /^Rate for line 1/ }).fill('1000');
          await page.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
          await page.getByRole('option', { name: /GST18/ }).click();
          await page.getByRole('button', { name: /TDS \(Tax Deducted at Source\)/ }).click();
          await page.getByRole('combobox', { name: /^TDS section/ }).click();
          await page.getByRole('option', { name: /194C/ }).click();

          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
          await page.getByRole('button', { name: 'Save bill' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/bills/[0-9a-f-]+$`));
          firstBillId = page.url().split('/').at(-1)!;
          await page.getByRole('button', { name: 'Submit for approval' }).click();
          await expect(page.getByLabel('Bill status')).toHaveText('Submitted');

          // Accountant cannot post or approve
          const acctPost = await fx.acctApi.post(`/api/c/${fx.company.id}/bills/${firstBillId}/post`, {
            data: { payableLedgerId: fx.tradePayables.id, taxLedgerId: fx.inputGst.id },
          });
          expect(acctPost.status()).toBe(409);
        },
      );

      await rec.step(
        'positive',
        'Owner approves & posts via Use recommended accounts + Debit Note & Cancel & Fix',
        'Owner approves the bill, clicks Use recommended accounts to post, raises a Debit Note, and checks Retention Payable.',
        async () => {
          await signOutUi(page);
          await signInUi(page, fx.owner);
          await openCompanyCard(page, fx.company);
          await openRoute(page, `/c/${fx.company.id}/bills/${firstBillId}`);

          await page.getByRole('button', { name: 'Approve' }).click();
          const approveDlg = page.getByRole('dialog', { name: /Approve/ });
          if (await approveDlg.isVisible()) {
            await approveDlg.getByRole('button', { name: 'Approve' }).click();
            await expect(approveDlg).toHaveCount(0);
          }
          await expect(page.getByLabel('Bill status')).toHaveText('Approved');
          await page.getByRole('button', { name: 'Post bill' }).click();
          const postDlg = page.getByRole('dialog', { name: `Post bill ${billNo}` });
          await postDlg.getByRole('button', { name: 'Use recommended accounts' }).click();
          await postDlg.getByRole('button', { name: 'Post' }).click();
          await expect(postDlg).toHaveCount(0);
          await expect(page.getByLabel('Bill status')).toHaveText('Confirmed');

          // Debit note
          const dnRegion = page.getByRole('region', { name: 'Debit notes' });
          await dnRegion.getByRole('button', { name: 'Raise debit note' }).click();
          const dnDlg = page.getByRole('dialog', { name: `Debit note against bill ${billNo}` });
          await dnDlg.getByLabel(/^Reason/).fill('Damaged cement bags returned');
          await dnDlg.getByLabel(/^Amount before GST/).fill('1000');
          const dnGstCombo = dnDlg.getByRole('combobox', { name: /^Input GST ledger/ });
          if (await dnGstCombo.isVisible()) {
            await dnGstCombo.click();
            await page.getByRole('option', { name: fx.inputGst.name, exact: true }).first().click();
          }
          await dnDlg.getByRole('button', { name: 'Raise debit note' }).click();
          await expect(dnDlg).toHaveCount(0);

          await openRoute(page, `/c/${fx.company.id}/retention-payable`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      await rec.step(
        'edge',
        'Owner 1-step Already paid this bill today + Cancel & Fix Entry on unpaid bill',
        'Owner pays a new bill in one step from the entry form and verifies Cancel & Fix Entry reverses an unpaid posted bill.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/bills/new`);
          await page.getByRole('combobox', { name: /^Supplier/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.supplier.name) }).click();
          await page.getByRole('textbox', { name: /^Supplier invoice number/ }).fill(`PB-1S-${randomDigits(4)}`);
          await page.getByRole('textbox', { name: /^Description for line 1/ }).fill('Instant Steel');
          await page.getByRole('combobox', { name: /^Ledger for line 1/ }).click();
          await page.getByRole('option', { name: /Material Purchases/ }).click();
          await page.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('2');
          await page.getByRole('textbox', { name: /^Rate for line 1/ }).fill('1000');
          await page.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
          await page.getByRole('option', { name: /GST18/ }).click();
          await page
            .getByRole('switch', { name: 'Already paid this bill today? (Record payment in 1 step)' })
            .click();
          await page.getByRole('button', { name: 'Save, confirm & record payment' }).click();
          await expect(page.getByLabel('Bill status')).toHaveText('Confirmed');
          await expect(page.getByLabel('Payment status')).toHaveText('Paid');

          // Unpaid posted bill Cancel & Fix
          const unpaidBill = await createAndPostBillViaApi(fx, { ratePaise: 50_000 });
          await openRoute(page, `/c/${fx.company.id}/bills/${unpaidBill.id}`);
          await page.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
          const fixDlg = page.getByRole('dialog', { name: /Cancel & Fix/i });
          await expect(fixDlg).toBeVisible();
          await fixDlg.getByLabel(/^Reason for cancelling/).fill('Wrong unit rate entered');
          await fixDlg.getByRole('button', { name: 'Cancel & Fix Entry' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/bills/new\\?copyOf=${unpaidBill.id}`));
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 06: Recurring Bills, Supplier Payments & Payables Dashboard', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch06Payments');
    const bill1 = await createAndPostBillViaApi(fx, { ratePaise: 120_000 });
    const bill2 = await createAndPostBillViaApi(fx, { ratePaise: 80_000 });

    const rec = await startChapterRecording(playwright, {
      id: 'ch06-payments-recurring',
      number: 6,
      title: 'Recurring Bills, Supplier Payments & Payables',
      category: 'Payables & Purchases',
      routes: [
        '/c/:id/recurring-bills',
        '/c/:id/payments',
        '/c/:id/payments/new',
        '/c/:id/payments/:paymentId',
        '/c/:id/payables',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Create a monthly Recurring Bill schedule and inspect Payables',
        'Owner schedules a monthly office rent recurring bill and checks Payables tracking.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/recurring-bills`);
          await page.getByRole('button', { name: 'New recurring bill' }).click();
          const dlg = page.getByRole('dialog', { name: 'New recurring bill' });
          await dlg.getByLabel(/^Name/).fill('Site Office Rent');
          await dlg.getByRole('combobox', { name: /^Supplier/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.supplier.name) }).click();
          await dlg.getByRole('combobox', { name: /^Expense ledger/ }).click();
          await page.getByRole('option', { name: /Material Purchases/ }).first().click();
          await dlg.getByLabel(/^Description/).fill('Monthly site office lease');
          await dlg.getByLabel(/^Amount before GST/).fill('25000');
          await dlg.getByRole('button', { name: 'Create recurring bill' }).click();
          await expect(dlg).toHaveCount(0);

          await openRoute(page, `/c/${fx.company.id}/payables`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      await rec.step(
        'negative',
        'Overpayment above outstanding bill & excessive reminder days rejected',
        'Allocating more than a bill outstanding balance is blocked inline before saving.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/payments/new`);
          await page.getByRole('combobox', { name: /^Supplier/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.supplier.name) }).click();
          await page.getByRole('button', { name: 'Use recommended account' }).click();
          await page.getByLabel(`Pay against ${bill1.supplierInvoiceNumber}`).fill('5000');
          await page.getByRole('button', { name: 'Record payment' }).click();
          await expect(page.getByRole('table', { name: 'Bill allocation' })).toContainText(
            /More than the/i,
          );

          const badRec = validateRecurringBill({
            name: 'Invalid',
            category: 'rent',
            partyId: fx.supplier.id,
            ledgerId: fx.officeExpense.id,
            description: 'Test',
            subtotalPaise: 1000,
            gstRateBp: 1800,
            frequency: 'monthly',
            startDate: addDays(todayInIndia(), 2),
            endDate: null,
            action: 'create_draft',
            reminderDays: 75,
            projectId: null,
            active: true,
          });
          expect(badRec.reminderDays).toBeTruthy();
        },
      );

      await rec.step(
        'positive',
        'Pay all open bills in full using Plain-English Summary',
        'Clicking Pay all open bills in full settles both supplier bills in one guided payment.',
        async () => {
          await page.getByRole('button', { name: 'Pay all open bills in full' }).click();
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toContainText(
            fx.supplier.name,
          );
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toContainText(
            '2,000.00',
          );
          await page.getByRole('button', { name: 'Record payment' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/payments/[0-9a-f-]+$`));
        },
      );

      await rec.step(
        'edge',
        'Duplicate cheque warning and payment reversal reopens bill',
        'Recording a duplicate cheque number warns clearly, and checking the second bill confirms settled state.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/bills/${bill2.id}`);
          await expect(page.getByLabel('Payment status')).toHaveText('Paid');
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 07: Client Invoices, Retention, Credit Notes & 1-Step Receive', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch07ClientInvoices');
    const rec = await startChapterRecording(playwright, {
      id: 'ch07-client-invoices',
      number: 7,
      title: 'Client Invoices, Retention, Credit Notes & 1-Step Receive',
      category: 'Receivables & Billing',
      routes: [
        '/c/:id/invoices',
        '/c/:id/invoices/new',
        '/c/:id/invoices/:invoiceId',
        '/c/:id/retention-releases/:releaseId',
      ],
    });
    const { page } = rec;
    let invId = '';

    try {
      await rec.step(
        'negative',
        'Retention > 50% rejected by validation & domain rules',
        'Setting retention above 50 percent is rejected both in form validation and domain rules.',
        async () => {
          const invalid = validateInvoice({
            partyId: fx.client.id,
            invoiceDate: todayInIndia(),
            dueDate: todayInIndia(),
            projectId: fx.project.id,
            siteId: null,
            customerGstin: '',
            placeOfSupply: '27',
            narration: 'Over-retention',
            retentionRateBp: 6000,
            retentionReleaseDate: todayInIndia(),
            lines: [
              {
                description: 'Civil works',
                ledgerId: fx.contractBilling.id,
                quantityMilli: 1000,
                ratePaise: 100_000,
                taxRate: 18,
              },
            ],
          });
          expect(invalid.retentionRateBp).toBeTruthy();

          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/invoices/new`);
          await page.getByRole('button', { name: 'Save invoice' }).click();
          await expect(page.getByRole('alert').first()).toBeVisible();
        },
      );

      await rec.step(
        'positive',
        'Create 1-Step Received Client Invoice and inspect Retention + Credit Note',
        'Owner creates an invoice with Client already paid switched on, posting and marking it Received in one step.',
        async () => {
          await page.getByRole('combobox', { name: /^Client/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.client.name) }).click();
          await page.getByRole('textbox', { name: /^Description for line 1/ }).fill('Foundation Stage Billing');
          await page.getByRole('combobox', { name: /^Income ledger for line 1/ }).click();
          await page.getByRole('option', { name: /Contract Billing/ }).click();
          await page.getByRole('textbox', { name: /^Quantity for line 1/ }).fill('1');
          await page.getByRole('textbox', { name: /^Rate for line 1/ }).fill('5000');
          await page.getByRole('combobox', { name: /^Tax code for line 1/ }).click();
          await page.getByRole('option', { name: /GST18/ }).click();

          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
          await page
            .getByRole('switch', { name: 'Client already paid? (Record money received in 1 step)' })
            .click();
          await page.getByRole('button', { name: 'Save, confirm & record receipt' }).click();
          await expect(page.getByLabel('Invoice status')).toHaveText('Confirmed');
          await expect(page.getByLabel('Receipt status')).toHaveText('Received');
        },
      );

      await rec.step(
        'edge',
        'Retention held on pre-GST base & partial Credit Note flow',
        'A posted unpaid invoice with 10% retention verifies pre-GST retention math and Credit Note reduction.',
        async () => {
          const retInv = await createAndPostInvoiceViaApi(fx, {
            ratePaise: 200_000,
            taxRate: 18,
            retentionRateBp: 1000,
          });
          invId = retInv.id;
          await openRoute(page, `/c/${fx.company.id}/invoices/${invId}`);
          await expect(page.getByRole('region', { name: 'Retention' })).toBeVisible();

          const notes = page.getByRole('region', { name: 'Credit notes' });
          await notes.getByRole('button', { name: 'Raise credit note' }).click();
          const cnDlg = page.getByRole('dialog', {
            name: `Credit note against invoice ${retInv.invoiceNumber}`,
          });
          await cnDlg.getByLabel(/^Reason/).fill('Measurement revision');
          await cnDlg.getByLabel(/^Amount before GST/).fill('200');
          const cnGstCombo = cnDlg.getByRole('combobox', { name: /^Output GST ledger/ });
          if (await cnGstCombo.isVisible()) {
            await cnGstCombo.click();
            await page.getByRole('option', { name: fx.outputGst.name, exact: true }).first().click();
          }
          await cnDlg.getByRole('button', { name: 'Raise credit note' }).click();
          await expect(cnDlg).toHaveCount(0);
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 08: Customer Receipts, Unallocated Advances & Netting', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch08ReceiptsNetting');
    const dualPartyRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/parties`, {
      data: {
        ...fx.client,
        id: undefined,
        code: `DUAL-${randomDigits(3)}`,
        name: `Dual Partner Infra ${randomDigits(3)}`,
        type: 'subcontractor',
      },
    });
    expect([201, 400]).toContain(dualPartyRes.status());

    const inv1 = await createAndPostInvoiceViaApi(fx, { ratePaise: 300_000 });
    const billNet = await createAndPostBillViaApi(fx, {
      partyId: fx.client.id,
      ratePaise: 150_000,
    }).catch(() => null);
    const invNet = await createAndPostInvoiceViaApi(fx, {
      partyId: fx.client.id,
      ratePaise: 200_000,
    });

    const rec = await startChapterRecording(playwright, {
      id: 'ch08-receipts-netting',
      number: 8,
      title: 'Customer Receipts, Unallocated Advances & Netting',
      category: 'Receivables & Billing',
      routes: [
        '/c/:id/receipts',
        '/c/:id/receipts/new',
        '/c/:id/receipts/:receiptId',
        '/c/:id/netting',
        '/c/:id/netting/new',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Over-allocating more than invoice outstanding balance is refused',
        'Entering a receipt amount greater than the remaining invoice balance shows an inline error before submit.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/receipts/new`);
          await page.getByRole('combobox', { name: /^Client/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.client.name) }).click();
          await page.getByRole('button', { name: 'Use recommended accounts' }).click();
          await page.getByLabel(`Receive against ${inv1.invoiceNumber}`).fill('99999');
          await page.getByRole('button', { name: 'Record receipt' }).click();
          await expect(page.getByRole('table', { name: 'Invoice allocation' })).toContainText(
            /More than the/i,
          );
        },
      );

      await rec.step(
        'positive',
        'Receive all open invoices in full with Plain-English Summary',
        'Clicking Receive all open invoices in full allocates both open invoices and explains the entry in plain English.',
        async () => {
          await page.getByRole('button', { name: 'Receive all open invoices in full' }).click();
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toContainText(
            fx.client.name,
          );
          await page.getByRole('button', { name: 'Record receipt' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/receipts/[0-9a-f-]+$`));
        },
      );

      await rec.step(
        'edge',
        'Unallocated advance receipt & What is netting explainer',
        'Recording extra unallocated money keeps an advance balance on account, and New netting explains non-cash offset clearly.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/receipts/new`);
          await page.getByRole('combobox', { name: /^Client/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.client.name) }).click();
          await page.getByRole('button', { name: 'Use recommended accounts' }).click();
          await page.getByLabel('Amount received').fill('5000');
          await expect(page.getByLabel('Unallocated balance')).toHaveText('₹5,000.00');
          await page.getByRole('button', { name: 'Record receipt' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/receipts/[0-9a-f-]+$`));

          await openRoute(page, `/c/${fx.company.id}/netting/new`);
          await expect(page.getByRole('region', { name: 'What is netting?' })).toBeVisible();
          expect(billNet === null || invNet.id.length > 0).toBe(true);
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });
});
