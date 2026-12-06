import { todayInIndia, type Bill } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { signOutUi } from '../support/ui';
import { startGuideRecording } from './guide-recorder';
import { openGuideRoute, quickSignIn, seedGuideFixtures, seedPostedBill } from './guide-seed';

function toDmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

test.describe('User Guides 16-19: Banking, Reconciliation, Approvals & General Ledger', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 360_000 });

  test('Guide 16: Banking, Fund Transfers, Cheque Register & Cash Position', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g16banking');
    const cashBoxRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/bank-accounts`, {
      data: {
        accountType: 'cash',
        name: 'BKC Site Cash Safe',
        openingBalancePaise: 0,
      },
    });
    expect(cashBoxRes.status()).toBe(201);

    const guide = await startGuideRecording(playwright, {
      id: 'g16-banking-transfers-cheques',
      number: 16,
      title: 'Banking: Bank Accounts, Transfers, Cheques & Group Cash Position',
      category: 'Banking & Cash',
      role: 'Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/banking', '/c/:id/banking/cheques', '/c/:id/cash-position'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/banking`);

      await guide.section(
        'Step 1 · Transfer Cash Between Bank & Site Safe',
        'Whenever cash is withdrawn for a site office or shifted between bank accounts, use Transfer Funds (Contra) so net company cash stays unchanged.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'Transfer funds' }), {
        label: 'Transfer funds',
        why: 'Posts a clean Contra Voucher reducing HDFC Bank and funding Site Cash Safe.',
        narration: 'Click Transfer funds on the Banking overview screen.',
      });

      const dlg = page.getByRole('dialog', { name: 'Transfer funds' });
      await guide.explainAndSelect(
        dlg.getByRole('combobox', { name: /^From account/ }),
        page.getByRole('option', { name: new RegExp(fx.bank.name) }),
        {
          label: 'From account',
          valueDisplay: fx.bank.name,
          why: 'Credits (reduces) our main HDFC Current Account.',
          narration: 'Select HDFC Current Account as the source bank.',
        },
      );

      await guide.explainAndSelect(
        dlg.getByRole('combobox', { name: /^To account/ }),
        page.getByRole('option', { name: /BKC Site Cash Safe/ }),
        {
          label: 'To account',
          valueDisplay: 'BKC Site Cash Safe',
          why: 'Debits (increases) physical site cash safe balance automatically.',
          narration: 'Choose BKC Site Cash Safe as the destination account.',
        },
      );

      await guide.explainAndFill(dlg.getByLabel(/^Amount \(INR\)/), '50000', {
        label: 'Transfer amount (₹)',
        why: 'Exact rupees transferred from HDFC into site safe.',
        narration: 'Enter fifty thousand rupees.',
      });

      await guide.explainAndFill(dlg.getByLabel(/^Reference/), 'CHQ-SAFE-50K', {
        label: 'Cheque / Withdrawal ref',
        why: 'Appears on HDFC statement matching to clear this self-withdrawal cleanly.',
        narration: 'Enter the cheque or ATM reference and record transfer.',
      });

      await guide.explainAndClick(dlg.getByRole('button', { name: 'Record transfer' }), {
        label: 'Record transfer',
        why: 'Updates both bank and cash balances instantaneously.',
        narration: 'Click Record transfer.',
      });
      await expect(dlg).toBeHidden();

      await guide.section(
        'Step 2 · Check Cheque Register & Group Cash Position',
        'Track issued cheques and inspect real-time company liquidity across all accounts.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/banking/cheques`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Cheque Register',
        why: 'Shows every supplier or self cheque issued, cleared status, and cheque date.',
        narration: 'The Cheque Register lists every issued cheque and its clearance status.',
      });

      await openGuideRoute(page, `/c/${fx.company.id}/cash-position`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Group Cash Position',
        why: 'Live cash-on-hand plus bank balances across all accounts and companies.',
        narration: 'Group Cash Position gives the Owner real-time cash visibility in one glance.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 17: Bank Statement CSV Import & Monthly Reconciliation', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g17recon');
    const bill = await seedPostedBill(fx, {
      ratePaise: 120_000_00,
      supplierInvoiceNumber: `INV/ULT/${randomDigits(4)}`,
    });
    const payRes = await fx.acctApi.post(`/api/c/${fx.company.id}/payments`, {
      data: {
        partyId: fx.supplier.id,
        paymentDate: todayInIndia(),
        mode: 'cheque',
        reference: 'CHQ-40821',
        bankReference: '',
        chequeDate: todayInIndia(),
        paidFromLedgerId: fx.bank.ledgerId,
        narration: 'Cheque payment to Ultratech Agencies',
        allocations: [{ billId: bill.id, amountPaise: 120_000_00 }],
      },
    });
    expect(payRes.status()).toBe(201);

    const guide = await startGuideRecording(playwright, {
      id: 'g17-bank-reconciliation',
      number: 17,
      title: 'Bank Statement Import & Monthly Reconciliation',
      category: 'Banking & Cash',
      role: 'Accountant & Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/banking/:accountId/reconcile'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/banking/${fx.bank.id}/reconcile`);

      await guide.section(
        'Step 1 · Import Monthly Bank Statement CSV',
        'Upload your HDFC, ICICI, or SBI statement CSV so SAAMS automatically pairs cheques and transfers against your books.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'Import statement' }).first(), {
        label: 'Import statement',
        why: 'Opens the bank CSV upload dialog supporting Indian bank statement formats.',
        narration: 'Click Import statement on the Reconciliation workspace.',
      });

      const dmyToday = toDmy(todayInIndia());
      const csv = [
        'HDFC Bank Ltd.',
        'Account No,50200048192011',
        '',
        'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
        `${dmyToday},CLG-ULTRATECH AGENCIES,CHQ-40821,${dmyToday},"1,20,000.00",,"23,80,000.00"`,
        `${dmyToday},RTGS/SMS BANK CHARGES,,${dmyToday},236.00,,"23,79,764.00"`,
      ].join('\r\n');

      const impDlg = page.getByRole('dialog', { name: 'Import bank statement' });
      await impDlg.getByLabel('Statement file').setInputFiles({
        name: 'HDFC-BKC-Apr2026.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv, 'utf8'),
      });
      await guide.explainAndClick(impDlg.getByRole('button', { name: 'Import statement' }), {
        label: 'Upload & parse CSV',
        why: 'Reads every statement line and suggests exact cheque/UTR matches automatically.',
        narration: 'Select HDFC-BKC-Apr2026 CSV and click Import statement.',
      });
      await expect(impDlg).toHaveCount(0);

      await guide.section(
        'Step 2 · Match Cheque & Book Bank Charges to Reach Zero Difference',
        'Accept suggested matches for cheques and post minor bank fees right inside the reconciliation table until Difference is zero.',
      );

      const grid = page.getByRole('grid', { name: 'Statement lines' });
      await guide.explainAndClick(
        grid.getByRole('row', { name: /CHQ-40821/ }).getByRole('button', { name: 'Accept match' }),
        {
          label: 'Accept match (CHQ-40821)',
          why: 'Links bank clearing date directly to your ₹1,20,000 supplier cheque payment.',
          narration:
            'Look—cheque 40821 matched automatically! Click Accept match to reconcile the supplier payment.',
        },
      );
      await expect(page.getByLabel('Matched', { exact: true })).toHaveText('1');

      await guide.explainAndClick(
        grid
          .getByRole('row', { name: /BANK CHARGES/i })
          .getByRole('button', { name: 'Create adjustment' }),
        {
          label: 'Create adjustment (Bank fee)',
          why: 'Posts ₹236 bank SMS charges directly to Office/Bank Expense without leaving the screen.',
          narration: 'For unrecorded bank charges, click Create adjustment right on the row.',
        },
      );

      const adjDlg = page.getByRole('dialog', { name: 'Create adjustment entry' });
      await guide.explainAndSelect(
        adjDlg.getByRole('combobox', { name: /^Contra ledger/ }),
        page.getByRole('option', { name: fx.officeExpense.name }).first(),
        {
          label: 'Expense ledger',
          valueDisplay: fx.officeExpense.name,
          why: 'Records ₹236 bank charge properly under expenses.',
          narration: 'Select Office Expenses as the contra ledger and post.',
        },
      );
      await guide.explainAndClick(adjDlg.getByRole('button', { name: 'Post adjustment' }), {
        label: 'Post adjustment',
        why: 'Posts the bank fee voucher and brings reconciliation difference cleanly to ₹0.00.',
        narration: 'Click Post adjustment. Your bank difference is now zero.',
      });
      await expect(adjDlg).toHaveCount(0);
      await expect(page.getByLabel('Difference', { exact: true })).toHaveText('₹0.00');
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 18: Approvals, Workflows & Locked-Entry Edit Requests', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g18approvals');
    const billRes = await fx.acctApi.post(`/api/c/${fx.company.id}/bills`, {
      data: {
        partyId: fx.supplier.id,
        supplierInvoiceNumber: `INV/APR/${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'River Sand 25 Brass — Tower B',
        lines: [
          {
            description: 'Washed River Sand (Tower B)',
            ledgerId: fx.materialPurchases.id,
            quantityMilli: 25_000,
            ratePaise: 320_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status()).toBe(201);
    const bill = (await billRes.json()) as Bill;
    await fx.acctApi.post(`/api/c/${fx.company.id}/bills/${bill.id}/submit`);

    const guide = await startGuideRecording(playwright, {
      id: 'g18-approvals-edit-requests',
      number: 18,
      title: 'Approvals, Workflows & Requesting Edits on Posted Entries',
      category: 'Controls & GL',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/approval-workflows', '/c/:id/approvals', '/c/:id/bills/:billId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Review Approval Workflows & Queue',
        'Owners control who must approve bills before they hit the ledger, and review all pending items in Approvals.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/approval-workflows`);
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Approval Workflow Rules',
        why: 'Configure multi-step approval tiers by amount or project.',
        narration: 'On Approval Workflows you define approval steps by amount threshold or project.',
      });

      await openGuideRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);
      await guide.explainAndClick(page.getByRole('button', { name: 'Approve' }), {
        label: 'Approve supplier bill',
        why: 'Authorizes the bill to post into Payables.',
        narration: 'Open a pending bill from Approvals and click Approve.',
      });
      const appDlg = page.getByRole('dialog');
      await guide.explainAndFill(appDlg.getByLabel('Comment'), 'Approved river sand challan', {
        label: 'Approval note',
        why: 'Audit trail records who approved and why.',
        narration: 'Add an approval comment and confirm.',
      });
      await guide.explainAndClick(appDlg.getByRole('button', { name: 'Approve' }), {
        label: 'Confirm approve',
        why: 'Marks bill Approved.',
        narration: 'Click Approve.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Post bill' }), {
        label: 'Post bill',
        why: 'Locks the bill with an official Purchase Voucher.',
        narration: 'Click Post bill and apply recommended accounts.',
      });
      const postDlg = page.getByRole('dialog');
      await guide.explainAndClick(postDlg.getByRole('button', { name: 'Use recommended accounts' }), {
        label: 'Use recommended accounts',
        why: 'Auto-populates Sundry Creditors ledger.',
        narration: 'Use recommended accounts and click Post.',
      });
      await guide.explainAndClick(postDlg.getByRole('button', { name: 'Post' }), {
        label: 'Post bill',
        why: 'Locks bill in General Ledger.',
        narration: 'Click Post.',
      });

      await guide.section(
        'Step 2 · Accountant Raises an Edit Request on Locked Entry',
        'Once posted, accountants cannot quietly change past figures. Instead they submit a transparent Edit Request to the Owner.',
      );

      await signOutUi(page);
      await quickSignIn(page, fx.accountant);
      await openGuideRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);

      await guide.explainAndClick(page.getByRole('button', { name: 'Request edit' }), {
        label: 'Request edit',
        why: 'Sends a formal amendment request without altering posted accounting until approved.',
        narration:
          'Signed in as Accountant Priya Deshmukh, click Request edit on the locked bill.',
      });

      const reqDlg = page.getByRole('dialog', {
        name: new RegExp(`Request edit for ${bill.supplierInvoiceNumber}`),
      });
      await guide.explainAndFill(
        reqDlg.getByLabel(/^Reason for edit/),
        'Site challan revised from 25 to 23 brass',
        {
          label: 'Reason for edit',
          why: 'Explains clearly why an already-posted figure needs revision.',
          narration: 'State the reason clearly: site challan quantity correction.',
        },
      );
      await guide.explainAndFill(
        reqDlg.getByLabel(/^Requested changes/),
        'Reduce line 1 quantity from 25 to 23 units as per weighbridge slip #884.',
        {
          label: 'Exact requested changes',
          why: 'Gives Owner exact before-and-after clarity before unlocking.',
          narration: 'Detail the exact change requested and click Submit edit request.',
        },
      );
      await guide.explainAndClick(reqDlg.getByRole('button', { name: 'Submit edit request' }), {
        label: 'Submit edit request',
        why: 'Notifies Owner in their Approvals queue.',
        narration: 'Click Submit edit request.',
      });
      await expect(reqDlg).toHaveCount(0);

      await guide.section(
        'Step 3 · Owner Approves Edit Request',
        'Owner reviews the request and unlocks a single audited Cancel & Fix amendment cycle.',
      );

      await signOutUi(page);
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);
      await guide.explainAndClick(page.getByRole('button', { name: 'Approve edit request' }), {
        label: 'Approve edit request',
        why: 'Unlocks safe Cancel & Fix reversal while keeping full original history.',
        narration: 'As Owner, review Priya’s reason and click Approve edit request.',
      });
      const decDlg = page.getByRole('dialog', { name: 'Approve edit request?' });
      await guide.explainAndFill(
        decDlg.getByLabel('Comment (optional)'),
        'Approved — attach slip #884 after correction',
        {
          label: 'Approval note',
          why: 'Recorded alongside Owner signature.',
          narration: 'Add a quick note and confirm.',
        },
      );
      await guide.explainAndClick(decDlg.getByRole('button', { name: 'Approve edit request' }), {
        label: 'Confirm approve edit request',
        why: 'Completes the controlled edit authorization cleanly.',
        narration: 'Click Approve edit request.',
      });
      await expect(decDlg).toHaveCount(0);
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 19: Chart of Accounts, Custom Ledgers & Manual Journal Vouchers', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g19vouchers');
    const guide = await startGuideRecording(playwright, {
      id: 'g19-chart-ledgers-vouchers',
      number: 19,
      title: 'Chart of Accounts, Custom Ledgers & Balanced Manual Vouchers',
      category: 'Controls & GL',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/chart', '/c/:id/vouchers/new', '/c/:id/vouchers/:voucherId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Chart of Accounts & Add Custom Ledger',
        'SAAMS starts with Indian construction accounts ready. Whenever you need an extra expense head, add a Ledger in two clicks.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/chart`);
      await expect(page.getByRole('list', { name: 'Chart of accounts' })).toBeVisible();

      await guide.explainAndClick(page.getByRole('button', { name: 'New ledger' }), {
        label: 'New ledger',
        why: 'Adds a new General Ledger account mapped under Assets, Liabilities, Income, or Expenses.',
        narration: 'On Chart of Accounts, click New ledger.',
      });

      const lDlg = page.getByRole('dialog', { name: 'New ledger' });
      const customLedger = `Site Watchman & Security ${randomDigits(3)}`;
      await guide.explainAndFill(lDlg.getByLabel(/^Ledger name/), customLedger, {
        label: 'Ledger name',
        why: 'Clear accounting head appearing cleanly in Expense and P&L schedules.',
        narration: 'Name this new ledger Site Watchman and Security.',
      });

      await guide.explainAndSelect(
        lDlg.getByRole('combobox', { name: /^Group/ }),
        page.getByRole('option', { name: /Indirect Expenses/i }).first(),
        {
          label: 'Account group',
          valueDisplay: 'Indirect Expenses',
          why: 'Places this ledger cleanly inside Overhead Expenses on the Profit & Loss report.',
          narration: 'Place it under Indirect Expenses and create the ledger.',
        },
      );

      await guide.explainAndClick(lDlg.getByRole('button', { name: 'Create ledger' }), {
        label: 'Create ledger',
        why: 'Saves the ledger immediately for vouchers and bills.',
        narration: 'Click Create ledger.',
      });
      await expect(lDlg).toBeHidden();

      await guide.section(
        'Step 2 · Post a Balanced Manual Journal Voucher',
        'For year-end accruals or internal adjustments, use Manual Vouchers where Total Debit must always match Total Credit.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/vouchers/new`);
      await guide.explainAndFill(
        page.getByLabel('Narration'),
        'Monthly site security agency expense entry — April',
        {
          label: 'Voucher narration',
          why: 'Explains why this manual journal entry was recorded.',
          narration: 'Enter a clear narration explaining the security payment entry.',
        },
      );

      const lines = page.getByRole('table', { name: 'Voucher lines' });
      await guide.explainAndSelect(
        lines.getByRole('combobox', { name: 'Ledger for line 1' }),
        page.getByRole('option', { name: customLedger, exact: true }),
        {
          label: 'Line 1 Debit ledger',
          valueDisplay: customLedger,
          why: 'Debits (increases) your new Site Watchman & Security expense account.',
          narration: 'On Line 1, pick your newly created Site Watchman ledger.',
        },
      );

      await guide.explainAndFill(lines.getByLabel('Debit for line 1'), '18500', {
        label: 'Debit amount (₹)',
        why: 'Expense charge of ₹18,500.',
        narration: 'Enter eighteen thousand five hundred rupees in Debit.',
      });

      await guide.explainAndSelect(
        lines.getByRole('combobox', { name: 'Ledger for line 2' }),
        page.getByRole('option', { name: fx.cashLedger.name, exact: true }),
        {
          label: 'Line 2 Credit ledger',
          valueDisplay: fx.cashLedger.name,
          why: 'Credits (reduces) Cash in Hand by the matching amount.',
          narration: 'On Line 2, select Cash in Hand as the Credit ledger.',
        },
      );

      await guide.explainAndFill(lines.getByLabel('Credit for line 2'), '18500', {
        label: 'Credit amount (₹)',
        why: 'Matches ₹18,500 Debit so double-entry totals balance to zero difference.',
        narration: 'Enter eighteen thousand five hundred rupees in Credit so the voucher balances.',
      });

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Confirms Total Debit = Total Credit and translates Debit/Credit into clear English.',
        narration: 'Review the plain-English summary verifying both sides balance.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Post voucher' }), {
        label: 'Post voucher',
        why: 'Confirms the double-entry journal immediately into Trial Balance and P&L.',
        narration: 'Click Post voucher. The voucher confirms immediately in the General Ledger.',
      });
      await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });
});
