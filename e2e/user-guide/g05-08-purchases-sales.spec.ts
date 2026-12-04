import { todayInIndia } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { startGuideRecording } from './guide-recorder';
import {
  openGuideRoute,
  quickSignIn,
  seedGuideFixtures,
  seedPostedBill,
  seedPostedInvoice,
} from './guide-seed';

test.describe('User Guides 05-08: Purchase Bills, Payments, Client Invoices, Receipts & Netting', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 360_000 });

  test('Guide 05: Recording a Supplier Purchase Bill with GST, TDS 194C & Approval', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g05bills');
    const guide = await startGuideRecording(playwright, {
      id: 'g05-purchase-bills',
      number: 5,
      title: 'Recording a Supplier Purchase Bill with GST, TDS 194C & Approval',
      category: 'Purchases & Payables',
      role: 'Accountant & Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/bills', '/c/:id/bills/new', '/c/:id/bills/:billId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/bills`);

      await guide.section(
        'Step 1 · Open Purchase Bills',
        'Every cement, steel, aggregate, or contractor invoice enters through Purchase Bills so GST input credit and project costs stay linked.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'New purchase bill' }), {
        label: 'New purchase bill',
        why: 'Opens the step-by-step supplier bill entry screen.',
        narration: 'Click New purchase bill to record an incoming supplier invoice.',
      });

      await guide.section(
        'Step 2 · Supplier & Invoice Header',
        'First choose who billed you and copy their exact tax invoice number and dates.',
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Supplier/ }),
        page.getByRole('option', { name: new RegExp(fx.supplier.name) }),
        {
          label: 'Supplier',
          valueDisplay: fx.supplier.name,
          why: 'Pulls the supplier’s GSTIN, 30-day payment terms, and default TDS 194C automatically.',
          narration:
            'Select Ultratech ReadyMix and Cement Agencies. Their GST state, due days, and default TDS section come along automatically.',
        },
      );

      await guide.explainAndFill(
        page.getByRole('textbox', { name: /^Supplier invoice number/ }),
        `INV/ULT/26-27/${randomDigits(4)}`,
        {
          label: 'Supplier invoice number',
          why: 'Printed tax bill number—required to prevent duplicate entry and match GSTR-2B.',
          narration:
            'Enter the exact invoice number printed on the supplier paper bill so duplicates are caught automatically.',
        },
      );

      await guide.explainAndFill(
        page.getByLabel('Narration'),
        'M30 Ready-Mix Concrete for Tower A podium casting',
        {
          label: 'Narration',
          why: 'Plain-English note visible in Party Ledger, Audit Log, and Search.',
          narration: 'Add a short narration describing the site delivery.',
        },
      );

      await guide.section(
        'Step 3 · Line Item, GST & Project Costing',
        'Now describe the material supplied, pick the expense ledger, enter quantity and rate, choose GST 18%, and tag the construction project.',
      );

      await guide.explainAndFill(
        page.getByRole('textbox', { name: /^Description for line 1/ }),
        'M30 Ready-Mix Concrete (Tower A Podium)',
        {
          label: 'Line description',
          why: 'Shows on project cost reports and helps engineers verify site quantities later.',
          narration: 'Describe the item supplied: M30 Ready-Mix Concrete for Tower A Podium.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Ledger for line 1/ }),
        page.getByRole('option', { name: /Materials Consumed|Material Purchases/i }).first(),
        {
          label: 'Expense ledger',
          valueDisplay: 'Materials Consumed',
          why: 'Maps the cost cleanly into Direct Material Cost inside Profit & Loss.',
          narration: 'Select Materials Consumed so project material budgets update properly.',
        },
      );

      await guide.explainAndFill(page.getByRole('textbox', { name: /^Quantity for line 1/ }), '45', {
        label: 'Quantity',
        why: 'Cubic meters or units billed; multiplied by Rate to verify supplier math.',
        narration: 'Enter quantity 45 cubic meters from the delivery challan.',
      });

      await guide.explainAndFill(page.getByRole('textbox', { name: /^Rate for line 1/ }), '5800', {
        label: 'Unit rate (₹)',
        why: 'Pre-GST price per unit.',
        narration: 'Enter the agreed unit rate of five thousand eight hundred rupees.',
      });

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Tax code for line 1/ }),
        page.getByRole('option', { name: /GST18/i }).first(),
        {
          label: 'Tax code (GST slab)',
          valueDisplay: 'GST 18%',
          why: 'Splits 9% CGST + 9% SGST (same state) cleanly into Claimable Input GST.',
          narration: 'Select GST 18% so Input CGST and SGST calculate automatically.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Project for line 1/ }),
        page.getByRole('option', { name: new RegExp(fx.project.code) }).first(),
        {
          label: 'Project tag',
          valueDisplay: `${fx.project.code} — BKC Commercial Tower`,
          why: 'Charges this concrete cost directly to BKC Commercial Tower Budget vs Actual.',
          narration: 'Tag Project BKC Commercial Tower so this expense updates live project margins.',
        },
      );

      await guide.section(
        'Step 4 · Save, Approve & Post to Ledger',
        'Review the live Summary and TDS calculation, save the draft, submit for approval, and confirm the posting.',
      );

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Confirms supplier total, GST split, TDS payable, and net payable before saving.',
        narration:
          'Check the Plain-English summary panel. When every rupee looks accurate, save the bill.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Save bill' }), {
        label: 'Save bill (Draft)',
        why: 'Stores the draft safely before approval and General Ledger posting.',
        narration: 'Click Save bill to store the draft.',
      });

      await expect(page.getByRole('button', { name: 'Submit for approval' })).toBeVisible();

      await guide.explainAndClick(page.getByRole('button', { name: 'Submit for approval' }), {
        label: 'Submit for approval',
        why: 'Sends the bill to Owner or Approver review according to company workflow.',
        narration: 'Click Submit for approval so the Owner reviews and approves it.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Approve' }), {
        label: 'Approve bill',
        why: 'Marks the supplier bill verified and ready to post into General Ledger.',
        narration: 'Click Approve and enter a brief confirmation note.',
      });

      const appDlg = page.getByRole('dialog');
      await guide.explainAndFill(appDlg.getByLabel('Comment'), 'Verified weighbridge slips', {
        label: 'Approval note',
        why: 'Recorded permanently in Audit Log next to Owner name.',
        narration: 'Enter a quick approval remark and confirm.',
      });
      await guide.explainAndClick(appDlg.getByRole('button', { name: 'Approve' }), {
        label: 'Confirm approval',
        why: 'Moves status to Approved.',
        narration: 'Confirm Approve.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Post bill' }), {
        label: 'Post bill',
        why: 'Creates the official Purchase Voucher and updates Supplier Payable & Project Actuals.',
        narration: 'Click Post bill to finalize accounting impact.',
      });

      const postDlg = page.getByRole('dialog');
      await guide.explainAndClick(postDlg.getByRole('button', { name: 'Use recommended accounts' }), {
        label: 'Use recommended accounts',
        why: 'Auto-fills Sundry Creditors, Input GST, and TDS Payable in one click.',
        narration:
          'Click Use recommended accounts so Payables, Input GST, and TDS Payable ledgers fill accurately in one click.',
      });
      await guide.explainAndClick(postDlg.getByRole('button', { name: 'Post' }), {
        label: 'Post accounting voucher',
        why: 'Locks the posted bill and generates its voucher number.',
        narration: 'Click Post. Your supplier bill is now Confirmed in the General Ledger.',
      });

      await expect(page.getByLabel('Bill status')).toHaveText('Confirmed');
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 06: Paying a Supplier, Recurring Bills & Raising a Debit Note', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g06payments');
    const bill = await seedPostedBill(fx, { ratePaise: 150_000_00, taxRate: 18 });

    const guide = await startGuideRecording(playwright, {
      id: 'g06-payments-recurring-debit-notes',
      number: 6,
      title: 'Paying a Supplier, Recurring Bills & Raising a Debit Note',
      category: 'Purchases & Payables',
      role: 'Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/payments/new', '/c/:id/recurring-bills', '/c/:id/bills/:billId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/payments/new`);

      await guide.section(
        'Step 1 · Record a Supplier Payment',
        'Pay posted supplier bills cleanly through Record Payment so bank balances and bill ageing update together.',
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Supplier/ }),
        page.getByRole('option', { name: new RegExp(fx.supplier.name) }),
        {
          label: 'Supplier',
          valueDisplay: fx.supplier.name,
          why: 'Loads all unpaid confirmed bills for this supplier below.',
          narration: 'Pick the supplier you are paying. Their open bills appear right below.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Payment mode/ }),
        page.getByRole('option', { name: 'Bank transfer' }),
        {
          label: 'Payment mode',
          valueDisplay: 'Bank transfer (NEFT / RTGS)',
          why: 'Records bank transfer type and enables UTR reconciliation matching.',
          narration: 'Select Bank transfer for NEFT or RTGS settlement.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^UTR/), 'HDFCN2604189021', {
        label: 'UTR / Reference number',
        why: 'Matches this payout automatically when importing monthly bank statements.',
        narration:
          'Enter the bank UTR reference number so Bank Reconciliation matches this payment automatically.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Use recommended account' }), {
        label: 'Use recommended account',
        why: 'Selects your primary HDFC Current Account in one click.',
        narration: 'Click Use recommended account to pick HDFC Current Account.',
      });

      await guide.explainAndFill(page.getByLabel(`Pay against ${bill.supplierInvoiceNumber}`), '100000', {
        label: 'Amount allocated to bill (₹)',
        why: 'Supports partial or full settlement against the exact supplier invoice.',
        narration:
          'Enter one lakh rupees against this invoice—you can pay partially or click Pay all open bills in full.',
      });

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Shows exact Debit to supplier and Credit from HDFC bank before posting.',
        narration: 'Confirm the plain-English accounting summary, then post.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Record payment' }), {
        label: 'Record payment',
        why: 'Posts the Payment Voucher and marks the supplier invoice Partially paid.',
        narration: 'Click Record payment to save and post the bank payout.',
      });

      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/payments/[0-9a-f-]+$`));

      await guide.section(
        'Step 2 · Schedule a Monthly Recurring Bill',
        'Set up fixed monthly site bills like generator rental or site office lease once.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/recurring-bills`);
      await guide.explainAndClick(page.getByRole('button', { name: 'New recurring bill' }), {
        label: 'New recurring bill',
        why: 'Creates an automatic monthly draft schedule with renewal reminders.',
        narration: 'On Recurring Bills, click New recurring bill.',
      });

      const rDlg = page.getByRole('dialog', { name: 'New recurring bill' });
      await guide.explainAndFill(rDlg.getByLabel(/^Name/), 'Site DG Set 125kVA Monthly Rent', {
        label: 'Schedule name',
        why: 'Appears in your Upcoming Bills reminders list each month.',
        narration: 'Name this monthly schedule Site DG Set Rent.',
      });

      await guide.explainAndSelect(
        rDlg.getByRole('combobox', { name: /^Supplier/ }),
        page.getByRole('option', { name: new RegExp(fx.supplier.name) }),
        {
          label: 'Supplier',
          valueDisplay: fx.supplier.name,
          why: 'Links generated monthly drafts to the vendor account.',
          narration: 'Choose the vendor providing the generator.',
        },
      );

      await guide.explainAndSelect(
        rDlg.getByRole('combobox', { name: /^Expense ledger/ }),
        page.getByRole('option', { name: fx.materialPurchases.name }).first(),
        {
          label: 'Expense ledger',
          valueDisplay: fx.materialPurchases.name,
          why: 'Pre-fills the expense ledger on every generated monthly bill.',
          narration: 'Choose the expense ledger to debit each month.',
        },
      );

      await guide.explainAndFill(rDlg.getByLabel(/^Description/), 'Monthly 125kVA DG hire', {
        label: 'Description',
        why: 'Line description copied into each generated monthly bill.',
        narration: 'Enter a clear monthly description.',
      });

      await guide.explainAndFill(rDlg.getByLabel(/^Amount before GST/), '35000', {
        label: 'Monthly amount before GST (₹)',
        why: 'Fixed monthly taxable amount.',
        narration: 'Enter thirty-five thousand rupees per month and save the schedule.',
      });

      await guide.explainAndClick(rDlg.getByRole('button', { name: 'Create recurring bill' }), {
        label: 'Create recurring bill',
        why: 'Activates the recurring schedule and reminder notifications.',
        narration: 'Click Create recurring bill.',
      });
      await expect(rDlg).toHaveCount(0);

      await guide.section(
        'Step 3 · Raise a Debit Note for Damaged Goods',
        'Whenever materials arrive short or damaged, raise a Debit Note against the posted bill instead of editing past vouchers.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);
      const dnSec = page.getByRole('region', { name: 'Debit notes' });
      await guide.explainAndClick(dnSec.getByRole('button', { name: 'Raise debit note' }), {
        label: 'Raise debit note',
        why: 'Reduces payable balance and adjusts Input GST cleanly via audit trail.',
        narration: 'Open the posted bill and click Raise debit note.',
      });

      const dnDlg = page.getByRole('dialog');
      await guide.explainAndFill(
        dnDlg.getByLabel(/^Reason/),
        'Returned 40 damaged cement bags at site gate',
        {
          label: 'Reason',
          why: 'Explains why supplier payable is reduced for GST & audit records.',
          narration: 'Explain the site return clearly.',
        },
      );
      await guide.explainAndFill(dnDlg.getByLabel(/^Amount before GST/), '14000', {
        label: 'Taxable debit value (₹)',
        why: 'Matches credit note / shortage value excluding GST.',
        narration: 'Enter fourteen thousand rupees taxable shortage value.',
      });

      const dnGst = dnDlg.getByRole('combobox', { name: /^Input GST ledger/ });
      if (await dnGst.isVisible()) {
        await guide.explainAndSelect(
          dnGst,
          page.getByRole('option', { name: fx.inputGst.name, exact: true }).first(),
          {
            label: 'Input GST ledger',
            valueDisplay: fx.inputGst.name,
            why: 'Reverses claimable Input GST proportionally on returned items.',
            narration: 'Confirm Input GST ledger for proportional GST reversal.',
          },
        );
      }

      await guide.explainAndClick(dnDlg.getByRole('button', { name: 'Raise debit note' }), {
        label: 'Post debit note',
        why: 'Cuts supplier payable and records a clean reversal voucher.',
        narration: 'Click Raise debit note to adjust the supplier balance immediately.',
      });
      await expect(dnDlg).toHaveCount(0);
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 07: Creating a Client RA Invoice with 5% Retention & Credit Note', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g07invoices');
    const guide = await startGuideRecording(playwright, {
      id: 'g07-client-invoices',
      number: 7,
      title: 'Creating a Client RA Invoice with GST, 5% Retention & Credit Note',
      category: 'Receivables & Billing',
      role: 'Accountant & Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/invoices/new', '/c/:id/invoices/:invoiceId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/invoices/new`);

      await guide.section(
        'Step 1 · Select Project & Client',
        'Tagging the Project first automatically fills your registered Client and tracks billing against contract value.',
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Project/ }),
        page.getByRole('option', { name: new RegExp(fx.project.code) }).first(),
        {
          label: 'Project',
          valueDisplay: `${fx.project.code} — BKC Commercial Tower`,
          why: 'Links revenue, GST, and contract retention directly to BKC Commercial Tower.',
          narration:
            'Select BKC Commercial Tower as the Project. Notice the client Pune Metro Corridor fills automatically.',
        },
      );

      await guide.explainAndFill(
        page.getByLabel('Narration'),
        'Running Account Bill 01 — Plinth & Podium Slabs completed',
        {
          label: 'Narration',
          why: 'Printed summary describing the certified work stage.',
          narration: 'Enter a clear RA bill description for the client engineering team.',
        },
      );

      await guide.section(
        'Step 2 · Add RA Work Line, Rate & GST 18%',
        'Enter the certified work description, Contract Revenue ledger, quantity, rate, and GST slab.',
      );

      await guide.explainAndFill(
        page.getByRole('textbox', { name: /^Description for line 1/ }),
        'RA Bill 01 — Plinth Beams & Podium Slab RCC',
        {
          label: 'Line description',
          why: 'Appears on the tax invoice PDF sent to the client.',
          narration: 'Enter the milestone work description on Line 1.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Income ledger for line 1/ }),
        page.getByRole('option', { name: /Contract Billing|Contract Revenue/i }).first(),
        {
          label: 'Income ledger',
          valueDisplay: 'Contract Revenue',
          why: 'Credits construction operating revenue cleanly in Profit & Loss.',
          narration: 'Select Contract Revenue so P&L reflects project turnover.',
        },
      );

      await guide.explainAndFill(page.getByRole('textbox', { name: /^Quantity for line 1/ }), '1', {
        label: 'Quantity / Lot',
        why: 'Unit count or lot multiplier for this RA bill line.',
        narration: 'Enter quantity 1 lot for this certified RA slab.',
      });

      await guide.explainAndFill(page.getByRole('textbox', { name: /^Rate for line 1/ }), '1250000', {
        label: 'Certified bill value (₹)',
        why: 'Pre-GST base work value of twelve lakh fifty thousand rupees.',
        narration: 'Enter twelve lakh fifty thousand rupees as the certified taxable value.',
      });

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Tax code for line 1/ }),
        page.getByRole('option', { name: /GST18/i }).first(),
        {
          label: 'Tax code',
          valueDisplay: 'GST 18%',
          why: 'Calculates 18% Output GST payable to the government.',
          narration: 'Choose GST 18% to compute 9% CGST and 9% SGST automatically.',
        },
      );

      await guide.section(
        'Step 3 · Configure 5% Defect-Liability Retention',
        'Indian construction contracts commonly hold back 5% retention until defect liability finishes. Retention calculates cleanly on pre-GST value.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: /Held-back \(Retention\)/ }), {
        label: 'Expand Held-back retention',
        why: 'Separates immediate receivable from long-term Retention Receivable.',
        narration: 'Expand Held-back Retention to record client security holdback.',
      });

      await guide.explainAndFill(page.getByLabel('Retention (%)'), '5', {
        label: 'Retention (%)',
        why: 'Calculates 5% on taxable value (₹62,500) so follow-up ageing tracks real net due.',
        narration: 'Enter 5 percent retention. Notice Retention calculates on the pre-GST amount.',
      });

      await guide.fillDate(page.getByRole('group', { name: 'Retention release date' }), todayInIndia(), {
        label: 'Retention release date',
        why: 'Tracks when held-back retention becomes due back from the client.',
        narration: 'Set the scheduled Retention release date for future follow-up.',
      });

      await guide.section(
        'Step 4 · Save, Confirm & Issue Credit Note',
        'Review the Plain-English summary, save, approve, post to ledger, and optionally issue a measurement Credit Note.',
      );

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Confirms Client Receivable, Retention Held Back, and Output GST split.',
        narration: 'Review the plain-English accounting summary and save the invoice.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Save invoice' }), {
        label: 'Save invoice',
        why: 'Saves the RA invoice as a draft ready for approval.',
        narration: 'Click Save invoice.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Submit for approval' }), {
        label: 'Submit for approval',
        why: 'Routes the RA bill through Owner approval.',
        narration: 'Click Submit for approval.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Approve' }), {
        label: 'Approve invoice',
        why: 'Authorizes posting to client receivable.',
        narration: 'Approve the RA bill.',
      });
      const appDlg = page.getByRole('dialog');
      await guide.explainAndFill(appDlg.getByLabel('Comment'), 'Certified by client engineer', {
        label: 'Approval note',
        why: 'Permanent approval remark.',
        narration: 'Enter a confirmation note and approve.',
      });
      await guide.explainAndClick(appDlg.getByRole('button', { name: 'Approve' }), {
        label: 'Confirm approve',
        why: 'Marks invoice Approved.',
        narration: 'Confirm Approve.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Post invoice' }), {
        label: 'Post invoice',
        why: 'Posts receivable, retention receivable, and Output GST to the General Ledger.',
        narration: 'Click Post invoice and apply recommended accounts.',
      });

      const postDlg = page.getByRole('dialog');
      await guide.explainAndClick(postDlg.getByRole('button', { name: 'Use recommended accounts' }), {
        label: 'Use recommended accounts',
        why: 'Fills Sundry Debtors, Retention Receivable, and Output GST automatically.',
        narration: 'Use recommended accounts, then click Post.',
      });
      await guide.explainAndClick(postDlg.getByRole('button', { name: 'Post' }), {
        label: 'Post invoice voucher',
        why: 'Locks the RA invoice as Confirmed.',
        narration: 'Post to confirm the client invoice.',
      });

      await expect(page.getByLabel('Invoice status')).toHaveText('Confirmed');

      const cnSec = page.getByRole('region', { name: 'Credit notes' });
      await guide.explainAndClick(cnSec.getByRole('button', { name: 'Raise credit note' }), {
        label: 'Raise credit note',
        why: 'Records agreed rate adjustments cleanly after invoice posting.',
        narration:
          'If client measurements change slightly later, click Raise credit note cleanly instead of altering posted history.',
      });

      const cnDlg = page.getByRole('dialog');
      await guide.explainAndFill(cnDlg.getByLabel(/^Reason/), 'Revised reinforcement weight', {
        label: 'Reason',
        why: 'Documents the reduction cause for GST credit note compliance.',
        narration: 'Enter the measurement reduction reason.',
      });
      await guide.explainAndFill(cnDlg.getByLabel(/^Amount before GST/), '15000', {
        label: 'Credit note base value (₹)',
        why: 'Reduces client receivable cleanly along with Output GST.',
        narration: 'Enter fifteen thousand rupees and select Output GST.',
      });
      const cnGst = cnDlg.getByRole('combobox', { name: /^Output GST ledger/ });
      if (await cnGst.isVisible()) {
        await guide.explainAndSelect(
          cnGst,
          page.getByRole('option', { name: fx.outputGst.name, exact: true }).first(),
          {
            label: 'Output GST ledger',
            valueDisplay: fx.outputGst.name,
            why: 'Reduces Output GST liability cleanly.',
            narration: 'Confirm Output GST ledger and raise the credit note.',
          },
        );
      }
      await guide.explainAndClick(cnDlg.getByRole('button', { name: 'Raise credit note' }), {
        label: 'Post credit note',
        why: 'Updates client receivable immediately.',
        narration: 'Click Raise credit note.',
      });
      await expect(cnDlg).toHaveCount(0);
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 08: Recording Client Receipts & Settling via Supplier-Client Netting', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g08receipts');
    await seedPostedInvoice(fx, { ratePaise: 600_000_00, taxRate: 18 });

    // Seed subcontractor mutual balance: ₹80,000 payable bill + ₹25,000 recoverable voucher
    await seedPostedBill(fx, {
      partyId: fx.subcontractor.id,
      supplierInvoiceNumber: `SUB/SHV/${randomDigits(4)}`,
      description: 'Shuttering & bar-bending work — Tower A',
      ratePaise: 80_000_00,
    });
    const recVRes = await fx.acctApi.post(`/api/c/${fx.company.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: todayInIndia(),
        narration: 'Cement issued from company stores recoverable from subcontractor',
        lines: [
          {
            ledgerId: fx.tradeReceivables.id,
            debitPaise: 25_000_00,
            creditPaise: 0,
            partyId: fx.subcontractor.id,
          },
          {
            ledgerId: fx.materialPurchases.id,
            debitPaise: 0,
            creditPaise: 25_000_00,
          },
        ],
      },
    });
    expect(recVRes.status(), await recVRes.text()).toBe(201);
    const recV = (await recVRes.json()) as { id: string };
    await fx.ownerApi.post(`/api/c/${fx.company.id}/vouchers/${recV.id}/post`);

    const guide = await startGuideRecording(playwright, {
      id: 'g08-receipts-netting',
      number: 8,
      title: 'Recording Client Receipts & Settling via Supplier-Client Netting',
      category: 'Receivables & Billing',
      role: 'Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/receipts/new', '/c/:id/netting/new'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/receipts/new`);

      await guide.section(
        'Step 1 · Record Incoming Client Receipt',
        'Whenever NEFT or RTGS arrives from a client, allocate it against their open RA invoices under Record Receipt.',
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Client/ }),
        page.getByRole('option', { name: new RegExp(fx.client.name) }),
        {
          label: 'Client',
          valueDisplay: fx.client.name,
          why: 'Displays all open unpaid RA bills waiting for settlement.',
          narration: 'Select Pune Metro Corridor to see their open RA invoices.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^UTR/), 'MAHB2604185540', {
        label: 'UTR / Bank reference',
        why: 'Matches incoming NEFT cleanly during monthly HDFC Bank Reconciliation.',
        narration: 'Enter the client UTR reference number for bank matching.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Use recommended accounts' }), {
        label: 'Use recommended accounts',
        why: 'Fills HDFC Current Account and Sundry Debtors automatically.',
        narration: 'Click Use recommended accounts to select your receiving bank and receivable ledger.',
      });

      await guide.explainAndClick(
        page.getByRole('button', { name: 'Receive all open invoices in full' }),
        {
          label: 'Receive all open invoices in full',
          why: 'Fills exact remaining invoice balance so zero rupees remain unallocated.',
          narration:
            'Click Receive all open invoices in full to match the entire open RA invoice balance.',
        },
      );

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Verifies money arriving in HDFC bank and closing client receivable.',
        narration: 'Verify the plain-English summary, then click Record receipt.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Record receipt' }), {
        label: 'Record receipt',
        why: 'Posts the Receipt Voucher and marks the RA bill Received.',
        narration: 'Click Record receipt to confirm settlement.',
      });
      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/receipts/[0-9a-f-]+$`));

      await guide.section(
        'Step 2 · Supplier-Client Contra Netting',
        'When a subcontractor owes you ₹25,000 for cement issued from stores while you owe them ₹80,000 for shuttering, Netting settles both cleanly without cash moving.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/netting/new`);

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Party/ }),
        page.getByRole('option', { name: new RegExp(fx.subcontractor.name) }),
        {
          label: 'Party',
          valueDisplay: fx.subcontractor.name,
          why: 'Loads both open payables and open store-material recoverables for this contractor.',
          narration: 'Select Shivneri Shuttering to view both their bill and recoverable balance.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Payable to settle/ }),
        page.getByRole('option').first(),
        {
          label: 'Payable to settle',
          valueDisplay: 'Subcontractor bill',
          why: 'Selects the ₹80,000 labour bill to reduce.',
          narration: 'Select the open subcontractor payable bill.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Receivable to settle/ }),
        page.getByRole('option').first(),
        {
          label: 'Receivable to settle',
          valueDisplay: 'Cement stores recovery',
          why: 'Selects the ₹25,000 cement issue recoverable to cancel against the bill.',
          narration: 'Select the ₹25,000 cement recovery item.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^Amount \(₹\)/), '25000', {
        label: 'Netting amount (₹)',
        why: 'Knocks off ₹25,000 mutually, leaving exactly ₹55,000 net payable.',
        narration: 'Enter twenty-five thousand rupees—the exact recoverable cement amount.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Save draft' }), {
        label: 'Save draft',
        why: 'Saves an auditable contra settlement draft linking both documents.',
        narration: 'Click Save draft to create the mutual settlement entry.',
      });

      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/netting/[0-9a-f-]+$`));
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });
});
