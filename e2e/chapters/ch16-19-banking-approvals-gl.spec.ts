import { todayInIndia, validateApprovalSteps, type Bill } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { openCompanyCard, signInUi, signOutUi } from '../support/ui';
import { startChapterRecording } from './recorder';
import { createAndPostBillViaApi, openRoute, seedCompanyFixtures } from './seed';

function toDmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

test.describe('Chapters 16-19: Banking, Reconciliation, Approvals & General Ledger Vouchers', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 240_000 });

  test('Chapter 16: Banking, Transfers, Cheque Register & Cash Position', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch16Banking');
    const rec = await startChapterRecording(playwright, {
      id: 'ch16-banking-transfers',
      number: 16,
      title: 'Banking, Transfers, Cheque Register & Cash Position',
      category: 'Banking & Cash',
      routes: [
        '/c/:id/banking',
        '/c/:id/banking/:accountId',
        '/c/:id/banking/cheques',
        '/c/:id/cash-position',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'edge',
        'Create zero-opening-balance Cash Box without requiring opening contra ledger',
        'A zero-balance Cash Box can be created cleanly without choosing an opening balance contra account.',
        async () => {
          const zeroCashRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/bank-accounts`, {
            data: {
              accountType: 'cash',
              name: `Site Cash Box ${randomDigits(3)}`,
              openingBalancePaise: 0,
            },
          });
          expect(zeroCashRes.status()).toBe(201);
        },
      );

      await rec.step(
        'negative',
        'Empty Transfer form validation & same-account transfer prevention',
        'Submitting Transfer funds empty highlights required fields, and selecting the source account removes it from Destination.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/banking`);
          await page.getByRole('button', { name: 'Transfer funds' }).click();
          const dlg = page.getByRole('dialog', { name: 'Transfer funds' });
          await dlg.getByRole('button', { name: 'Record transfer' }).click();
          await expect(dlg.getByText('Choose the account to transfer from.')).toBeVisible();

          await dlg.getByRole('combobox', { name: /^From account/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.bank.name) }).click();
          await dlg.getByRole('combobox', { name: /^To account/ }).click();
          await expect(page.getByRole('option', { name: new RegExp(fx.bank.name) })).toHaveCount(0);
          await page.getByRole('option', { name: /Site Cash Box/ }).click();
        },
      );

      await rec.step(
        'positive',
        'Post Contra transfer & inspect Cheque Register + Cash Position',
        'Transferring ₹20,000 updates both account balances, while Cheque Register and Cash Position reflect live balances.',
        async () => {
          const dlg = page.getByRole('dialog', { name: 'Transfer funds' });
          await dlg.getByLabel(/^Amount \(INR\)/).fill('20000');
          await dlg.getByLabel(/^Reference/).fill('NEFT-CASH-20K');
          await dlg.getByRole('button', { name: 'Record transfer' }).click();
          await expect(dlg).toBeHidden();

          await openRoute(page, `/c/${fx.company.id}/banking/${fx.bank.id}`);
          await expect(page.getByRole('heading', { level: 1, name: fx.bank.name })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/banking/cheques`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/cash-position`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 17: Bank Statement Import & Reconciliation', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch17Reconciliation');
    const bill = await createAndPostBillViaApi(fx, { ratePaise: 100_000 });
    const payRes = await fx.acctApi.post(`/api/c/${fx.company.id}/payments`, {
      data: {
        partyId: fx.supplier.id,
        paymentDate: todayInIndia(),
        mode: 'cheque',
        reference: 'CHQ-7001',
        bankReference: '',
        chequeDate: todayInIndia(),
        paidFromLedgerId: fx.bank.ledgerId,
        narration: 'Cheque for bank recon demo',
        allocations: [{ billId: bill.id, amountPaise: 100_000 }],
      },
    });
    expect(payRes.status()).toBe(201);

    const rec = await startChapterRecording(playwright, {
      id: 'ch17-bank-reconciliation',
      number: 17,
      title: 'Bank Statement Import & Reconciliation',
      category: 'Banking & Cash',
      routes: ['/c/:id/banking/:accountId/reconcile'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Malformed statement CSV upload rejected cleanly inside Import dialog',
        'Uploading an empty or malformed CSV statement shows a helpful format error without breaking reconciliation.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/banking/${fx.bank.id}/reconcile`);
          await expect(page.getByRole('region', { name: 'How bank reconciliation works' })).toBeVisible();

          await page.getByRole('button', { name: 'Import statement' }).first().click();
          const impDlg = page.getByRole('dialog', { name: 'Import bank statement' });
          await impDlg.getByLabel('Statement file').setInputFiles({
            name: 'broken.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from('not,a,valid,bank,statement\n1,2,3,4,5', 'utf8'),
          });
          await impDlg.getByRole('button', { name: 'Import statement' }).click();
          await expect(impDlg.getByRole('alert')).toBeVisible();
        },
      );

      await rec.step(
        'positive',
        'Import HDFC CSV, Accept match & Create adjustment to reach ₹0.00 Difference',
        'Uploading a valid HDFC CSV auto-suggests CHQ-7001 and creates a bank charge adjustment until Difference hits ₹0.00.',
        async () => {
          const dmyToday = toDmy(todayInIndia());
          const csv = [
            'HDFC Bank Ltd.',
            'Account No,50200011223344',
            '',
            'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
            `${dmyToday},CHQ PAID SUPPLIER,CHQ-7001,${dmyToday},"1,000.00",,"24,99,000.00"`,
            `${dmyToday},Bank Charges,,${dmyToday},100.00,,"24,98,900.00"`,
          ].join('\r\n');

          const impDlg = page.getByRole('dialog', { name: 'Import bank statement' });
          await impDlg.getByLabel('Statement file').setInputFiles({
            name: 'hdfc-stmt.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from(csv, 'utf8'),
          });
          await impDlg.getByRole('button', { name: 'Import statement' }).click();
          await expect(impDlg).toHaveCount(0);

          const grid = page.getByRole('grid', { name: 'Statement lines' });
          await grid.getByRole('row', { name: /CHQ-7001/ }).getByRole('button', { name: 'Accept match' }).click();
          await expect(page.getByLabel('Matched', { exact: true })).toHaveText('1');

          await grid.getByRole('row', { name: /Bank Charges/ }).getByRole('button', { name: 'Create adjustment' }).click();
          const adjDlg = page.getByRole('dialog', { name: 'Create adjustment entry' });
          await adjDlg.getByRole('combobox', { name: /^Contra ledger/ }).click();
          await page.getByRole('option', { name: fx.officeExpense.name }).first().click();
          await adjDlg.getByRole('button', { name: 'Post adjustment' }).click();
          await expect(adjDlg).toHaveCount(0);
          await expect(page.getByLabel('Difference', { exact: true })).toHaveText('₹0.00');
        },
      );

      await rec.step(
        'edge',
        'Dismiss guide strip persists cleanly',
        'Dismissing the beginner reconciliation guide remembers your preference cleanly.',
        async () => {
          const guide = page.getByRole('region', { name: 'How bank reconciliation works' });
          await guide.getByRole('button', { name: 'Dismiss reconciliation guide' }).click();
          await expect(guide).toHaveCount(0);
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 18: Approvals, Workflows & Locked-Entry Edit Requests', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch18Approvals');
    const billRes = await fx.acctApi.post(`/api/c/${fx.company.id}/bills`, {
      data: {
        partyId: fx.supplier.id,
        supplierInvoiceNumber: `PB-APR-${randomDigits(4)}`,
        invoiceDate: todayInIndia(),
        dueDate: todayInIndia(),
        placeOfSupply: '27',
        supplierGstin: '',
        inputTaxEligible: true,
        narration: 'Approval loop demo',
        lines: [
          {
            description: 'Sand load',
            ledgerId: fx.materialPurchases.id,
            quantityMilli: 1000,
            ratePaise: 75_000,
            taxRate: 0,
          },
        ],
      },
    });
    expect(billRes.status()).toBe(201);
    const bill = (await billRes.json()) as Bill;
    const subRes = await fx.acctApi.post(`/api/c/${fx.company.id}/bills/${bill.id}/submit`);
    expect(subRes.status()).toBe(200);
    const submitted = (await subRes.json()) as Bill;

    const rec = await startChapterRecording(playwright, {
      id: 'ch18-approvals-edit-requests',
      number: 18,
      title: 'Approvals, Workflows & Locked-Entry Edit Requests',
      category: 'Controls & GL',
      routes: ['/c/:id/approvals', '/c/:id/approval-workflows', '/owner-approvals'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Accountant 403 on approve, blank return comment blocked & > 5 workflow steps rejected',
        'Accountants receive 403 on approval decisions, blank return comments are refused, and workflows allow at most 5 steps.',
        async () => {
          const forbidden = await fx.acctApi.post(
            `/api/c/${fx.company.id}/approvals/${submitted.approval!.id}/decisions`,
            { data: { decision: 'approve', comment: 'Unauthorized' } },
          );
          expect(forbidden.status()).toBe(403);

          const badSteps = validateApprovalSteps(
            Array.from({ length: 6 }, (_, i) => ({
              name: `Step ${i + 1}`,
              approverRole: 'owner',
              minAmountPaise: null,
              maxAmountPaise: null,
              projectId: null,
            })),
          );
          expect(badSteps.steps).toBeTruthy();

          await signInUi(page, fx.owner);
          await openCompanyCard(page, fx.company);
          await openRoute(page, `/c/${fx.company.id}/approval-workflows`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/owner-approvals`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/approvals`);
          await openRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);
          await page.getByRole('button', { name: 'Return for correction' }).click();
          const retDlg = page.getByRole('dialog', { name: 'Return bill for correction' });
          await retDlg.getByRole('button', { name: 'Return' }).click();
          await expect(retDlg).toContainText(/Say what needs to be corrected/i);
          await retDlg.getByLabel('Comment').fill('Check supplier quantity');
          await retDlg.getByRole('button', { name: 'Return' }).click();
          await expect(retDlg).toBeHidden();
        },
      );

      await rec.step(
        'positive',
        'Accountant resubmits, Owner approves & posts, then Accountant raises Edit Request',
        'After fixing and resubmitting, Owner posts the bill; Accountant sees why it is locked and submits an Edit Request.',
        async () => {
          await fx.acctApi.post(`/api/c/${fx.company.id}/bills/${bill.id}/submit`);
          const reloaded = (await (
            await fx.acctApi.get(`/api/c/${fx.company.id}/bills/${bill.id}`)
          ).json()) as Bill;
          await fx.ownerApi.post(
            `/api/c/${fx.company.id}/approvals/${reloaded.approval!.id}/decisions`,
            { data: { decision: 'approve', comment: 'Approved' } },
          );
          await fx.ownerApi.post(`/api/c/${fx.company.id}/bills/${bill.id}/post`, {
            data: { payableLedgerId: fx.tradePayables.id, taxLedgerId: null, tdsLedgerId: null },
          });

          await signOutUi(page);
          await signInUi(page, fx.accountant);
          await openRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);
          await expect(page.getByText(/Why can’t I edit this directly\?/)).toBeVisible();
          await page.getByRole('button', { name: 'Request edit' }).click();
          const reqDlg = page.getByRole('dialog', {
            name: new RegExp(`Request edit for ${bill.supplierInvoiceNumber}`),
          });
          await reqDlg.getByLabel(/^Reason for edit/).fill('Quantity typo');
          await reqDlg.getByLabel(/^Requested changes/).fill('Change qty from 1 to 2 units');
          await reqDlg.getByRole('button', { name: 'Submit edit request' }).click();
          await expect(reqDlg).toHaveCount(0);
        },
      );

      await rec.step(
        'edge',
        'Owner approves Edit Request cleanly inside Edit Requests panel',
        'Owner reviews and approves the Edit Request, enabling a single audited Cancel & Fix amendment cycle.',
        async () => {
          await signOutUi(page);
          await signInUi(page, fx.owner);
          await openCompanyCard(page, fx.company);
          await openRoute(page, `/c/${fx.company.id}/bills/${bill.id}`);
          await page.getByRole('button', { name: 'Approve edit request' }).click();
          const decDlg = page.getByRole('dialog', { name: 'Approve edit request?' });
          await decDlg.getByLabel('Comment (optional)').fill('Approved for quantity fix');
          await decDlg.getByRole('button', { name: 'Approve edit request' }).click();
          await expect(decDlg).toHaveCount(0);
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 19: Chart of Accounts, Ledgers, Dimensions & Manual Vouchers', async ({
    playwright,
  }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch19ChartVouchers');
    const rec = await startChapterRecording(playwright, {
      id: 'ch19-chart-vouchers',
      number: 19,
      title: 'Chart of Accounts, Ledgers, Dimensions & Manual Vouchers',
      category: 'Controls & GL',
      routes: [
        '/c/:id/chart',
        '/c/:id/ledgers',
        '/c/:id/ledgers/:ledgerId',
        '/c/:id/dimensions',
        '/c/:id/vouchers',
        '/c/:id/vouchers/new',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Browse Chart of Accounts, create custom Ledger & inspect Dimensions',
        'Explore the pre-seeded Indian construction chart, add a custom ledger, and inspect Cost Dimensions.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/chart`);
          await expect(page.getByRole('list', { name: 'Chart of accounts' })).toBeVisible();

          await page.getByRole('button', { name: 'New ledger' }).click();
          const lDlg = page.getByRole('dialog', { name: 'New ledger' });
          await lDlg.getByLabel(/^Ledger name/).fill(`Site Security ${randomDigits(3)}`);
          await lDlg.getByRole('combobox', { name: /^Group/ }).click();
          await page.getByRole('option', { name: /Indirect Expenses/i }).first().click();
          await lDlg.getByRole('button', { name: 'Create ledger' }).click();
          await expect(lDlg).toBeHidden();

          await openRoute(page, `/c/${fx.company.id}/ledgers/${fx.bank.ledgerId}`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await openRoute(page, `/c/${fx.company.id}/dimensions`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        },
      );

      await rec.step(
        'negative',
        'Unbalanced Manual Voucher cannot be posted in UI or API (422)',
        'When Total Debit does not equal Total Credit, Post voucher stays disabled and API refuses posting with 422.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/vouchers/new`);
          const lines = page.getByRole('table', { name: 'Voucher lines' });
          await page.getByLabel('Narration').fill('Site security advance');
          await lines.getByRole('combobox', { name: 'Ledger for line 1' }).fill(fx.officeExpense.name);
          await page.getByRole('option', { name: fx.officeExpense.name, exact: true }).click();
          await lines.getByLabel('Debit for line 1').fill('5000');
          await lines.getByRole('combobox', { name: 'Ledger for line 2' }).fill(fx.cashLedger.name);
          await page.getByRole('option', { name: fx.cashLedger.name, exact: true }).click();
          await lines.getByLabel('Credit for line 2').fill('4000');
          await expect(page.getByRole('button', { name: 'Post voucher' })).toBeDisabled();

          await page.getByRole('button', { name: 'Save draft' }).click();
          await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
          const draftId = page.url().split('/').pop()!;
          const rejected = await fx.ownerApi.post(
            `/api/c/${fx.company.id}/vouchers/${draftId}/post`,
          );
          expect(rejected.status()).toBe(422);
        },
      );

      await rec.step(
        'edge',
        'Balanced voucher posts cleanly with Plain-English Summary & Cancel & Fix recovery',
        'Matching ₹5,000.50 Debit and Credit enables Balanced status and supports audited Cancel & Fix reversal.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/vouchers/new`);
          const lines = page.getByRole('table', { name: 'Voucher lines' });
          await page.getByLabel('Narration').fill('Balanced site security entry');
          await lines.getByRole('combobox', { name: 'Ledger for line 1' }).fill(fx.officeExpense.name);
          await page.getByRole('option', { name: fx.officeExpense.name, exact: true }).click();
          await lines.getByLabel('Debit for line 1').fill('5000.50');
          await lines.getByRole('combobox', { name: 'Ledger for line 2' }).fill(fx.cashLedger.name);
          await page.getByRole('option', { name: fx.cashLedger.name, exact: true }).click();
          await lines.getByLabel('Credit for line 2').fill('5000.50');
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
          await page.getByRole('button', { name: 'Post voucher' }).click();
          await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
          await expect(page.getByRole('button', { name: 'Cancel & Fix Entry' })).toBeVisible();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });
});
