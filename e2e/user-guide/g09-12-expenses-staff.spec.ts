import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { EMPTY_PARTY, todayInIndia } from '@ledgerworks/domain';
import { startGuideRecording } from './guide-recorder';
import { openGuideRoute, quickSignIn, seedGuideFixtures } from './guide-seed';

test.describe('User Guides 09-12: Expenses, Petty Cash, TA/DA Claims & Reimbursements', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 360_000 });

  test('Guide 09: Recording Office Expenses, Categories & Spending Policies', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g09expenses');
    const guide = await startGuideRecording(playwright, {
      id: 'g09-office-expenses',
      number: 9,
      title: 'Recording Office Expenses, Categories & Spending Policies',
      category: 'Expenses & Staff',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/expense-policies', '/c/:id/expenses/new', '/c/:id/expenses/:expenseId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Set Up Spending Policy Control',
        'Before recording day-to-day site office bills, Owners can set monthly or per-bill receipt limits under Expense Policies.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/expense-policies`);
      await guide.explainAndClick(page.getByRole('button', { name: 'New policy rule' }), {
        label: 'New policy rule',
        why: 'Defines spending limits and mandatory receipt thresholds per category.',
        narration: 'Click New policy rule to create a clear guard for site office expenses.',
      });

      const pDlg = page.getByRole('dialog', { name: 'New policy rule' });
      await guide.explainAndSelect(
        pDlg.getByRole('combobox', { name: /^Policy scope/ }),
        page.getByRole('option', { name: 'Office expense category', exact: true }),
        {
          label: 'Policy scope',
          valueDisplay: 'Office expense category',
          why: 'Applies this spending limit across all site and head-office expenses.',
          narration: 'Select Office expense category as the scope.',
        },
      );

      await guide.explainAndSelect(
        pDlg.getByRole('combobox', { name: /^Expense category/ }),
        page.getByRole('option', { name: 'Electricity', exact: true }),
        {
          label: 'Expense category',
          valueDisplay: 'Electricity',
          why: 'Targets electricity and power-connection bills specifically.',
          narration: 'Choose Electricity so site trailer utility bills follow this rule.',
        },
      );

      await guide.explainAndFill(pDlg.getByLabel('Spending limit (₹)'), '10000', {
        label: 'Spending limit (₹)',
        why: 'Flags bills above ₹10,000 for Owner awareness before approval.',
        narration: 'Enter ten thousand rupees as the comfort spending limit.',
      });

      await guide.explainAndClick(pDlg.getByRole('checkbox', { name: 'Require receipt' }), {
        label: 'Require receipt toggle',
        why: 'Reminds site staff to attach utility slips above the threshold.',
        narration: 'Check Require receipt so proof is attached for audit.',
      });

      await guide.explainAndFill(pDlg.getByLabel('Receipt required from (₹)'), '1000', {
        label: 'Receipt required from (₹)',
        why: 'Minor bills under ₹1,000 stay fast while larger spend collects paper proof.',
        narration: 'Require receipts above one thousand rupees, then create the rule.',
      });

      await guide.explainAndClick(pDlg.getByRole('button', { name: 'Create rule' }), {
        label: 'Create rule',
        why: 'Activates this spending policy across future office expense entries.',
        narration: 'Click Create rule to save your policy.',
      });
      await expect(pDlg).toHaveCount(0);

      await guide.section(
        'Step 2 · Record an Office Expense',
        'Now open Record Office Expense to book a real BKC site cabin electricity and broadband bill.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/expenses/new`);

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Category/ }),
        page.getByRole('option', { name: 'Electricity', exact: true }),
        {
          label: 'Category',
          valueDisplay: 'Electricity',
          why: 'Tags the expense category and applies your Electricity policy limit.',
          narration: 'Pick Electricity as the expense category.',
        },
      );

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Expense ledger/ }),
        page.getByRole('option', { name: fx.officeExpense.name }).first(),
        {
          label: 'Expense ledger',
          valueDisplay: fx.officeExpense.name,
          why: 'Routes the cost cleanly into Administrative & Site Office Overheads.',
          narration: 'Choose Office Expenses as the accounting ledger.',
        },
      );

      await guide.explainAndFill(
        page.getByLabel(/^Description/),
        'BKC Site Office Adani Electricity Bill — April',
        {
          label: 'Description',
          why: 'Identifies the exact meter, month, and site office for auditors.',
          narration: 'Enter the full utility bill description including the month.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^Amount \(₹\)/), '6800', {
        label: 'Amount (₹)',
        why: 'Total bill value paid or payable for site office electricity.',
        narration: 'Enter six thousand eight hundred rupees.',
      });

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Confirms which ledger is debited and verifies compliance status before saving.',
        narration: 'Check the plain-English accounting summary on screen.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Save expense' }), {
        label: 'Save expense',
        why: 'Saves the expense ready for approval and posting.',
        narration: 'Click Save expense to record the BKC site cabin bill cleanly.',
      });

      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/expenses/[0-9a-f-]+$`));
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 10: Setting Up Site Petty Cash & Recording Vouchers', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g10petty');
    const pcRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/ledgers`, {
      data: { name: `BKC Petty Cash ${randomDigits(3)}`, nature: 'asset' },
    });
    expect(pcRes.status()).toBe(201);

    const guide = await startGuideRecording(playwright, {
      id: 'g10-petty-cash',
      number: 10,
      title: 'Setting Up Site Petty Cash (Imprest Fund) & Recording Vouchers',
      category: 'Expenses & Staff',
      role: 'Owner & Custodian',
      companyName: fx.company.legalName,
      routes: ['/c/:id/petty-cash', '/c/:id/petty-cash/:fundId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);
      await openGuideRoute(page, `/c/${fx.company.id}/petty-cash`);

      await guide.section(
        'Step 1 · Create Site Imprest Fund',
        'Construction sites need quick cash for binding wire, chalk, or gate tea. Imprest Petty Cash lets you give a site supervisor a fixed cash box and track every rupee.',
      );

      await guide.explainAndClick(
        page.getByRole('button', { name: 'Create your first petty cash fund' }),
        {
          label: 'Create petty cash fund',
          why: 'Links a custodian employee and an asset ledger to track cash in box.',
          narration: 'Click Create your first petty cash fund.',
        },
      );

      const cDlg = page.getByRole('dialog', { name: 'New petty cash fund' });
      await guide.explainAndFill(cDlg.getByLabel(/^Fund name/), 'BKC Site Imprest Box', {
        label: 'Fund name',
        why: 'Identifies which site cash box holds this money.',
        narration: 'Name this fund BKC Site Imprest Box.',
      });

      await guide.explainAndSelect(
        cDlg.getByRole('combobox', { name: /^Custodian/ }),
        page.getByRole('option', { name: new RegExp(fx.employee.name) }),
        {
          label: 'Custodian (Employee)',
          valueDisplay: fx.employee.name,
          why: 'Makes site engineer Arjun Nair accountable for receipts and physical cash count.',
          narration: 'Assign Arjun Nair as custodian responsible for keeping site bills.',
        },
      );

      await guide.explainAndFill(cDlg.getByLabel(/^Authorized float \(₹\)/), '25000', {
        label: 'Authorized float (₹)',
        why: 'Sets maximum imprest cash limit allowed inside this site box.',
        narration: 'Set twenty-five thousand rupees as the authorized site float.',
      });

      await guide.explainAndClick(cDlg.getByRole('button', { name: 'Create petty cash fund' }), {
        label: 'Save petty cash fund',
        why: 'Creates the imprest fund account ready to receive its opening cash.',
        narration: 'Click Create petty cash fund.',
      });

      await expect(
        page.getByRole('heading', { level: 1, name: 'BKC Site Imprest Box' }),
      ).toBeVisible();

      await guide.section(
        'Step 2 · Issue Opening Float from Bank',
        'Transfer ₹25,000 from HDFC Current Account into the site box.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'Issue float / Replenish' }), {
        label: 'Issue float / Replenish',
        why: 'Records the official cash withdrawal or transfer topping up the imprest box.',
        narration: 'Click Issue float to fund the cash box from HDFC bank.',
      });

      const fDlg = page.getByRole('dialog', { name: 'Issue float / Replenish' });
      await guide.explainAndSelect(
        fDlg.getByRole('combobox', { name: /^Paid from/ }),
        page.getByRole('option', { name: fx.bank.ledgerName }).first(),
        {
          label: 'Paid from account',
          valueDisplay: fx.bank.ledgerName,
          why: 'Reduces HDFC Current Account balance cleanly when cash is withdrawn.',
          narration: 'Select HDFC Current Account as the source bank account.',
        },
      );

      await guide.explainAndFill(fDlg.getByLabel('UTR / reference number'), 'CHQ-BKC-25000', {
        label: 'Reference / Cheque number',
        why: 'Links the bank statement withdrawal directly to this float issue.',
        narration: 'Enter the cheque or ATM withdrawal reference.',
      });

      await guide.explainAndClick(fDlg.getByRole('button', { name: 'Issue float' }), {
        label: 'Issue float',
        why: 'Adds ₹25,000 immediately to Expected Cash Balance.',
        narration: 'Click Issue float. Expected cash now displays twenty-five thousand rupees.',
      });
      await expect(fDlg).toBeHidden();
      await expect(page.getByLabel('Expected cash balance')).toHaveText('₹25,000.00');

      await guide.section(
        'Step 3 · Post a Site Petty Cash Voucher',
        'Record a small cash purchase at site and watch expected cash in the box update immediately.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'New petty cash voucher' }), {
        label: 'New petty cash voucher',
        why: 'Deducts spent cash from the site box and posts the site expense.',
        narration: 'Click New petty cash voucher to record a cash hardware spend.',
      });

      const vDlg = page.getByRole('dialog', { name: 'New petty cash voucher' });
      await guide.explainAndFill(vDlg.getByLabel(/^Amount \(₹\)/), '2450', {
        label: 'Amount (₹)',
        why: 'Exact cash paid per local hardware slip.',
        narration: 'Enter two thousand four hundred fifty rupees.',
      });

      await guide.explainAndSelect(
        vDlg.getByRole('combobox', { name: /^Expense category/ }),
        page.getByRole('option', { name: 'Supplies' }).first(),
        {
          label: 'Expense category',
          valueDisplay: 'Supplies',
          why: 'Groups site consumables cleanly and suggests its expense ledger.',
          narration: 'Select Supplies as the category.',
        },
      );

      await guide.explainAndSelect(
        vDlg.getByRole('combobox', { name: /^Expense ledger/ }),
        page.getByRole('option', { name: fx.officeExpense.name }).first(),
        {
          label: 'Expense ledger',
          valueDisplay: fx.officeExpense.name,
          why: 'Posts the expense cost in the General Ledger.',
          narration: 'Confirm the expense ledger.',
        },
      );

      await guide.explainAndFill(
        vDlg.getByLabel(/^Description/),
        'Binding wire, mason chalk & safety caution tape',
        {
          label: 'Description',
          why: 'Clear item detail so cash count reconciliation stays transparent.',
          narration: 'Enter Binding wire, mason chalk, and caution tape.',
        },
      );

      await guide.explainAndClick(vDlg.getByRole('button', { name: 'Post petty cash voucher' }), {
        label: 'Post petty cash voucher',
        why: 'Reduces expected cash from ₹25,000 to ₹22,550 immediately.',
        narration: 'Click Post petty cash voucher to record the spend.',
      });
      await expect(vDlg).toBeHidden();

      await guide.highlightRegion(page.getByLabel('Expected cash balance'), {
        label: 'Expected Cash Balance (₹22,550.00)',
        why: 'Tells Arjun and Owner exactly how much physical cash must remain in the cash box.',
        narration:
          'Notice Expected Cash Balance dropped to twenty-two thousand five hundred fifty rupees automatically.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 11: Setting Up TA/DA Grades & Filing Site Travel Claims', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g11claims');
    const gradeRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/tada-grades`, {
      data: {
        code: 'S1',
        name: 'Site Engineer',
        perKmRatePaise: 1200,
        dailyAllowancePaise: 80_000,
        allowActual: false,
        allowRate: true,
      },
    });
    expect(gradeRes.status()).toBe(201);
    const gradeS1 = (await gradeRes.json()) as { id: string };

    const engRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        code: 'EMP-S102',
        name: 'Vikram Gokhale',
        type: 'employee',
        gradeId: gradeS1.id,
        contactName: 'Vikram Gokhale',
        phone: '9820776655',
        email: 'vikram.gokhale@kaveriinfra.in',
        stateCode: '27',
      },
    });
    expect(engRes.status()).toBe(201);
    const eng = (await engRes.json()) as { name: string };

    const guide = await startGuideRecording(playwright, {
      id: 'g11-travel-tada-claims',
      number: 11,
      title: 'Setting Up TA/DA Grades & Filing Travel / Site Claims',
      category: 'Expenses & Staff',
      role: 'Engineer & Owner',
      companyName: fx.company.legalName,
      routes: ['/c/:id/tada-grades', '/c/:id/claims/new', '/c/:id/claims/:claimId'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Review TA/DA Grade Rules',
        'TA/DA grades set standard ₹ per kilometer bike/car allowance and fixed daily site batta so engineers never guess rates.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/tada-grades`);
      await guide.highlightRegion(page.getByRole('grid', { name: 'TA/DA grades' }), {
        label: 'TA/DA Grade Table',
        why: 'Shows Grade S1 Site Engineer allows ₹12/km travel plus ₹800 daily allowance.',
        narration:
          'Grade S1 Site Engineer pays twelve rupees per kilometer plus eight hundred rupees daily allowance automatically.',
      });

      await guide.section(
        'Step 2 · Submit a Site Travel Claim',
        'Now open New Travel Claim for Site Engineer Vikram Gokhale’s Mumbai-to-Pune pre-cast yard inspection.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/claims/new`);

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Employee/ }),
        page.getByRole('option', { name: new RegExp(eng.name) }),
        {
          label: 'Employee',
          valueDisplay: eng.name,
          why: 'Applies Grade S1 rates automatically based on Vikram’s staff profile.',
          narration: 'Pick Vikram Gokhale. His fixed-rate Grade S1 rules load immediately.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^Origin/), 'BKC Site, Mumbai', {
        label: 'Origin city / site',
        why: 'Documents the starting site location for travel audit.',
        narration: 'Enter BKC Site Mumbai as the origin.',
      });

      await guide.explainAndFill(page.getByLabel(/^Destination/), 'Pune Pre-cast Yard', {
        label: 'Destination city / site',
        why: 'Documents the visited vendor or project yard.',
        narration: 'Enter Pune Pre-cast Yard as the destination.',
      });

      await guide.explainAndFill(
        page.getByLabel(/^Purpose/),
        'Inspect tower girder reinforcement & concrete cubes',
        {
          label: 'Visit purpose',
          why: 'Clear engineering reason reviewed by Owner before approving payout.',
          narration: 'Describe the purpose: pre-cast girder reinforcement inspection.',
        },
      );

      const rateBox = page.getByRole('region', { name: 'Fixed-rate allowance' });
      await guide.explainAndFill(rateBox.getByLabel(/^Distance travelled \(km\)/), '210', {
        label: 'Distance travelled (km)',
        why: 'Multiplies 210 km by ₹12/km = ₹2,520 travel allowance.',
        narration: 'Enter 210 kilometers round trip.',
      });

      await guide.explainAndSelect(
        rateBox.getByRole('combobox', { name: /^Expense ledger/ }),
        page.getByRole('option', { name: fx.travelExpense.name }).first(),
        {
          label: 'Travel expense ledger',
          valueDisplay: fx.travelExpense.name,
          why: 'Routes travel claim cost into Travel & Conveyance ledger.',
          narration: 'Select Travel & Conveyance as the expense ledger.',
        },
      );

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Calculated TA/DA Summary',
        why: 'Verifies total payable (₹2,520 travel + ₹800 DA = ₹3,320) before saving.',
        narration:
          'Check the plain-English summary confirming exact kilometer plus daily allowance math.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Save claim' }), {
        label: 'Save claim',
        why: 'Saves the claim draft ready for Owner approval and reimbursement payout.',
        narration: 'Click Save claim to record Vikram’s site travel claim cleanly.',
      });

      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/claims/[0-9a-f-]+$`));
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 12: Issuing Employee Advances & Paying Reimbursements', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g12advances');
    await fx.ownerApi.post(`/api/c/${fx.company.id}/ledgers`, {
      data: { name: 'Employee Advances', nature: 'asset' },
    });
    await fx.ownerApi.post(`/api/c/${fx.company.id}/ledgers`, {
      data: { name: 'Employee Reimbursements Payable', nature: 'liability' },
    });

    const claimRes = await fx.acctApi.post(`/api/c/${fx.company.id}/claims`, {
      data: {
        employeeId: fx.employee.id,
        method: 'actual',
        fromDate: todayInIndia(),
        toDate: todayInIndia(),
        origin: 'Mumbai',
        destination: 'Nashik',
        purpose: 'Switchgear factory acceptance test',
        distanceKmMilli: 0,
        daysMilli: 0,
        rateExpenseLedgerId: null,
        projectId: fx.project.id,
        siteId: null,
        departmentId: null,
        narration: '',
        lines: [
          {
            expenseDate: todayInIndia(),
            lineType: 'taxi',
            description: 'Highway cab & toll',
            amountPaise: 320_000,
            ledgerId: fx.travelExpense.id,
          },
        ],
      },
    });
    expect(claimRes.status()).toBe(201);
    const claim = (await claimRes.json()) as { id: string };
    const subClaim = (await (
      await fx.acctApi.post(`/api/c/${fx.company.id}/claims/${claim.id}/submit`)
    ).json()) as { approval?: { id: string } };
    if (subClaim.approval) {
      await fx.ownerApi.post(
        `/api/c/${fx.company.id}/approvals/${subClaim.approval.id}/decisions`,
        { data: { decision: 'approve', comment: 'Approved factory visit' } },
      );
    }

    const guide = await startGuideRecording(playwright, {
      id: 'g12-advances-reimbursements',
      number: 12,
      title: 'Issuing Employee Site Advances & Paying Reimbursements',
      category: 'Expenses & Staff',
      role: 'Owner & Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/employee-advances/new', '/c/:id/reimbursements/new'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Issue a Site Advance to Staff',
        'Before a long outstation trip or site deployment, issue a tracked Employee Advance instead of mixing company cash with expenses.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/employee-advances/new`);

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }),
        page.getByRole('option', { name: new RegExp(fx.employee.name) }),
        {
          label: 'Employee',
          valueDisplay: fx.employee.name,
          why: 'Links outstanding advance balance directly to Arjun Nair’s personal account.',
          narration: 'Select Arjun Nair as the staff member receiving the site advance.',
        },
      );

      await guide.explainAndFill(
        page.getByLabel(/^Purpose/),
        'Emergency diesel & hydraulic hose purchase advance',
        {
          label: 'Advance purpose',
          why: 'Reminds Owner and Accountant what receipts are expected back.',
          narration: 'Enter a clear purpose for the cash advance.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^Amount \(₹\)/), '15000', {
        label: 'Advance amount (₹)',
        why: 'Held in Employee Advances Asset until Arjun submits final bills.',
        narration: 'Enter fifteen thousand rupees.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Use recommended account' }), {
        label: 'Use recommended account',
        why: 'Picks Cash/Bank source and Employee Advances Asset ledger automatically.',
        narration: 'Click Use recommended account so Cash and Employee Advances ledgers auto-fill.',
      });

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Confirms this is a recoverable Asset advance, not an immediate expense.',
        narration: 'Review the plain-English summary, then issue the advance.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Issue advance' }), {
        label: 'Issue advance',
        why: 'Posts the advance voucher and updates Arjun’s outstanding advance balance.',
        narration: 'Click Issue advance.',
      });
      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/employee-advances/[0-9a-f-]+$`));

      await guide.section(
        'Step 2 · Pay Approved Employee Reimbursement',
        'When an employee pays out of pocket and their TA/DA claim is approved, settle it cleanly through Reimbursements.',
      );

      await openGuideRoute(page, `/c/${fx.company.id}/reimbursements/new`);

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }),
        page.getByRole('option', { name: new RegExp(fx.employee.name) }),
        {
          label: 'Employee',
          valueDisplay: fx.employee.name,
          why: 'Automatically selects Arjun’s approved unpaid Nashik trip claim (₹3,200).',
          narration: 'Select Arjun Nair. Notice his approved travel claim selects automatically.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^UTR \/ reference number/), 'HDFCRMB26041801', {
        label: 'UTR / Transfer reference',
        why: 'Records the NEFT payout reference for bank reconciliation.',
        narration: 'Enter the NEFT UTR reference.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Use recommended accounts' }), {
        label: 'Use recommended accounts',
        why: 'Selects HDFC Current Account, Employee Payable, and Travel ledger in one click.',
        narration: 'Click Use recommended accounts so all three accounting ledgers fill cleanly.',
      });

      await guide.highlightRegion(page.getByRole('status', { name: 'Plain-English summary' }), {
        label: 'Plain-English Summary',
        why: 'Verifies total bank payout of ₹3,200 settles Arjun’s Nashik claim.',
        narration: 'Confirm the reimbursement summary and pay cleanly.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Pay reimbursement' }), {
        label: 'Pay reimbursement',
        why: 'Posts payout voucher and marks the claim Settled.',
        narration: 'Click Pay reimbursement. The travel claim is now completely settled.',
      });
      await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/reimbursements/[0-9a-f-]+$`));
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });
});
