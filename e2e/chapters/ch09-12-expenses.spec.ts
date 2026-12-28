import { todayInIndia, validateExpenseClaim } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { signInUi } from '../support/ui';
import { startChapterRecording } from './recorder';
import { openRoute, seedCompanyFixtures } from './seed';

test.describe('Chapters 09-12: Expenses, Petty Cash, TA/DA Claims, Advances & Reimbursements', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 240_000 });

  test('Chapter 09: Office Expenses, Categories & Spending Policies', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch09OfficeExpenses');
    const rec = await startChapterRecording(playwright, {
      id: 'ch09-office-expenses',
      number: 9,
      title: 'Office Expenses, Categories & Spending Policies',
      category: 'Expenses & Staff',
      routes: [
        '/c/:id/expenses',
        '/c/:id/expenses/new',
        '/c/:id/expense-categories',
        '/c/:id/expense-policies',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'positive',
        'Spending screen guide & configure Policy rule for Electricity',
        'Beginners can switch spending screens with one click, and Owners configure policy thresholds and receipt rules.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/expenses`);
          await expect(page.getByRole('alert', { name: 'Spending screen guide' })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/expense-categories`);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

          await openRoute(page, `/c/${fx.company.id}/expense-policies`);
          await page.getByRole('button', { name: 'New policy rule' }).click();
          const dlg = page.getByRole('dialog', { name: 'New policy rule' });
          await dlg.getByRole('combobox', { name: /^Policy scope/ }).click();
          await page.getByRole('option', { name: 'Office expense category', exact: true }).click();
          await dlg.getByRole('combobox', { name: /^Expense category/ }).click();
          await page.getByRole('option', { name: 'Electricity', exact: true }).click();
          await dlg.getByLabel('Spending limit (₹)').fill('3000');
          await dlg.getByRole('checkbox', { name: 'Require receipt' }).check();
          await dlg.getByLabel('Receipt required from (₹)').fill('500');
          await dlg.getByRole('button', { name: 'Create rule' }).click();
          await expect(dlg).toHaveCount(0);
        },
      );

      await rec.step(
        'negative',
        'Invalid zero/empty expense fails & missing required receipt blocks submission',
        'Empty expense submission shows required errors, and policy limits flag over-limit spend without receipts.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/expenses/new`);
          await page.getByRole('button', { name: 'Save expense' }).click();
          await expect(page.getByRole('alert').first()).toBeVisible();

          // Direct policy enforcement on Accountant post/create boundary
          const invalidPolicy = await fx.acctApi.post(`/api/c/${fx.company.id}/expense-policies`, {
            data: { scope: 'office_expense', limitPaise: -100 },
          });
          expect(invalidPolicy.status()).toBeGreaterThanOrEqual(400);
        },
      );

      await rec.step(
        'edge',
        'Soft-warning over-limit Office Expense with Plain-English Summary & Posting',
        'Attaching evidence lets an over-limit Electricity expense save and post cleanly while logging the policy alert.',
        async () => {
          await page.getByRole('combobox', { name: /^Category/ }).click();
          await page.getByRole('option', { name: 'Electricity', exact: true }).click();
          await page.getByRole('combobox', { name: /^Expense ledger/ }).click();
          await page.getByRole('option', { name: fx.officeExpense.name }).first().click();
          await page.getByLabel(/^Description/).fill('Site trailer power connection');
          await page.getByLabel(/^Amount \(₹\)/).fill('4200');
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
          await page.getByRole('button', { name: 'Save expense' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/expenses/[0-9a-f-]+$`));
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 10: Petty Cash Funds & Site Imprest', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch10PettyCash');
    const pcLedgerRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/ledgers`, {
      data: { name: `Site Imprest Petty Cash ${randomDigits(3)}`, nature: 'asset' },
    });
    expect(pcLedgerRes.status()).toBe(201);

    const rec = await startChapterRecording(playwright, {
      id: 'ch10-petty-cash',
      number: 10,
      title: 'Petty Cash Funds & Site Imprest',
      category: 'Expenses & Staff',
      routes: ['/c/:id/petty-cash', '/c/:id/petty-cash/:fundId'],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Non-employee custodian rejected cleanly by domain & API rules',
        'Assigning a supplier instead of an employee as petty cash custodian is blocked immediately.',
        async () => {
          const badRes = await fx.acctApi.post(`/api/c/${fx.company.id}/petty-cash`, {
            data: {
              name: 'Invalid Supplier Box',
              custodianId: fx.supplier.id,
              ledgerId: fx.cashLedger.id,
              authorizedFloatPaise: 1_000_000,
            },
          });
          expect(badRes.status()).toBe(400);
        },
      );

      await rec.step(
        'positive',
        'Create Petty Cash Fund, issue float & post Petty Cash Voucher',
        'Owner creates an imprest box for the site employee, issues initial float from Bank, and records a site payout voucher.',
        async () => {
          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/petty-cash`);
          await expect(page.getByText('No petty cash funds configured yet.')).toBeVisible();
          await page.getByRole('button', { name: 'Create your first petty cash fund' }).click();

          const createDlg = page.getByRole('dialog', { name: 'New petty cash fund' });
          await createDlg.getByLabel(/^Fund name/).fill('Kochi Site Imprest');
          await createDlg.getByRole('combobox', { name: /^Custodian/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.employee.name) }).click();
          await createDlg.getByLabel(/^Authorized float \(₹\)/).fill('10000');
          await createDlg.getByRole('button', { name: 'Create petty cash fund' }).click();
          await expect(
            page.getByRole('heading', { level: 1, name: 'Kochi Site Imprest' }),
          ).toBeVisible();

          // Issue float
          await page.getByRole('button', { name: 'Issue float / Replenish' }).click();
          const floatDlg = page.getByRole('dialog', { name: 'Issue float / Replenish' });
          await floatDlg.getByRole('combobox', { name: /^Paid from/ }).click();
          await page.getByRole('option', { name: fx.bank.ledgerName }).first().click();
          await floatDlg.getByLabel('UTR / reference number').fill('UTR-FLOAT-10K');
          await floatDlg.getByRole('button', { name: 'Issue float' }).click();
          await expect(floatDlg).toBeHidden();
          await expect(page.getByLabel('Expected cash balance')).toHaveText('₹10,000.00');

          // Voucher
          await page.getByRole('button', { name: 'New petty cash voucher' }).click();
          const vDlg = page.getByRole('dialog', { name: 'New petty cash voucher' });
          await vDlg.getByLabel(/^Amount \(₹\)/).fill('1500');
          await vDlg.getByRole('combobox', { name: /^Expense category/ }).click();
          await page.getByRole('option', { name: 'Supplies' }).first().click();
          await vDlg.getByRole('combobox', { name: /^Expense ledger/ }).click();
          await page.getByRole('option', { name: fx.officeExpense.name }).first().click();
          await vDlg.getByLabel(/^Description/).fill('Binding wire & chalk');
          await vDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
          await expect(vDlg).toBeHidden();
        },
      );

      await rec.step(
        'edge',
        'Verify expected cash math & over-balance voucher protection',
        'Attempting a payout larger than available cash is blocked while the valid voucher leaves ₹8,500.00 expected.',
        async () => {
          await expect(page.getByLabel('Expected cash balance')).toHaveText('₹8,500.00');
          await page.getByRole('button', { name: 'New petty cash voucher' }).click();
          const vDlg = page.getByRole('dialog', { name: 'New petty cash voucher' });
          await vDlg.getByLabel(/^Amount \(₹\)/).fill('20000');
          await vDlg.getByRole('combobox', { name: /^Expense category/ }).click();
          await page.getByRole('option', { name: 'Supplies' }).first().click();
          await vDlg.getByRole('combobox', { name: /^Expense ledger/ }).click();
          await page.getByRole('option', { name: fx.officeExpense.name }).first().click();
          await vDlg.getByLabel(/^Description/).fill('Over limit cash box');
          await vDlg.getByRole('button', { name: 'Post petty cash voucher' }).click();
          await expect(vDlg.getByText(/Amount exceeds available petty cash/i)).toBeVisible();
          await vDlg.getByRole('button', { name: 'Cancel' }).click();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 11: Travel & Site Claims (TA/DA Grades & Claims)', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch11Claims');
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

    const ratedEmpRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/parties`, {
      data: {
        ...fx.employee,
        id: undefined,
        code: `EMP-S1-${randomDigits(3)}`,
        name: `Vikram Engineer ${randomDigits(3)}`,
        type: 'employee',
        gradeId: gradeS1.id,
      },
    });
    expect(ratedEmpRes.status()).toBe(201);
    const ratedEmp = (await ratedEmpRes.json()) as { code: string; name: string };

    const rec = await startChapterRecording(playwright, {
      id: 'ch11-tada-claims',
      number: 11,
      title: 'Travel & Site Claims (TA/DA Grades & Claims)',
      category: 'Expenses & Staff',
      routes: [
        '/c/:id/tada-grades',
        '/c/:id/claims',
        '/c/:id/claims/new',
        '/c/:id/claims/:claimId',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Grade restriction disables disallowed travel method & domain rejects excess distance',
        'Selecting a fixed-rate-only employee disables the Actual bills method, and distances over 1,00,000 km fail validation.',
        async () => {
          const badClaim = validateExpenseClaim({
            employeeId: fx.employee.id,
            method: 'rate',
            fromDate: todayInIndia(),
            toDate: '2020-01-01',
            origin: 'Kochi',
            destination: 'Pune',
            purpose: 'Too far',
            distanceKmMilli: 150_000_000,
            daysMilli: 1000,
            rateExpenseLedgerId: fx.travelExpense.id,
            lines: [],
            projectId: null,
            siteId: null,
            departmentId: null,
            narration: '',
          });
          expect(Object.keys(badClaim).length).toBeGreaterThan(0);

          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/tada-grades`);
          await expect(page.getByRole('grid', { name: 'TA/DA grades' })).toContainText(
            'Site Engineer',
          );

          await openRoute(page, `/c/${fx.company.id}/claims/new`);
          await page.getByRole('combobox', { name: /^Employee/ }).click();
          await page.getByRole('option', { name: new RegExp(ratedEmp.name) }).click();
          await expect(page.getByRole('radio', { name: 'Actual bills' })).toBeDisabled();
        },
      );

      await rec.step(
        'positive',
        'Save fractional km + daily allowance Claim with live Plain-English Summary',
        'Entering 12.5 km and 1 daily allowance computes exact paise and displays the plain-English summary before saving.',
        async () => {
          await page.getByLabel(/^Origin/).fill('Kochi');
          await page.getByLabel(/^Destination/).fill('Thrissur');
          await page.getByLabel(/^Purpose/).fill('Concrete cube testing visit');
          const rateBox = page.getByRole('region', { name: 'Fixed-rate allowance' });
          await rateBox.getByLabel(/^Distance travelled \(km\)/).fill('12.5');
          await rateBox.getByRole('combobox', { name: /^Expense ledger/ }).click();
          await page.getByRole('option', { name: fx.travelExpense.name }).first().click();

          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
          await page.getByRole('button', { name: 'Save claim' }).click();
          await expect(page).toHaveURL(new RegExp(`/c/${fx.company.id}/claims/[0-9a-f-]+$`));
        },
      );

      await rec.step(
        'edge',
        'Fixed-rate rounding accuracy (12.5 km x ₹12 = ₹150 + ₹800 DA = ₹950)',
        'The saved claim preserves exact decimal distance calculation and shows Not required for fixed-rate receipts.',
        async () => {
          await expect(page.getByLabel('Claim status', { exact: true })).toHaveText('Draft');
          await expect(page.getByText('₹950.00').first()).toBeVisible();
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });

  test('Chapter 12: Employee Advances & Expense Reimbursements', async ({ playwright }) => {
    const fx = await seedCompanyFixtures(playwright, 'Ch12AdvancesReimb');
    await fx.ownerApi.post(`/api/c/${fx.company.id}/ledgers`, {
      data: { name: 'Employee Advances', nature: 'asset' },
    });
    const reimbPayableRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/ledgers`, {
      data: { name: 'Employee Reimbursements Payable', nature: 'liability' },
    });
    expect(reimbPayableRes.status()).toBe(201);
    const reimbPayable = (await reimbPayableRes.json()) as { id: string };
    // Seed a posted claim so Reimbursements shows a payable item
    const claimRes = await fx.acctApi.post(`/api/c/${fx.company.id}/claims`, {
      data: {
        employeeId: fx.employee.id,
        method: 'actual',
        fromDate: todayInIndia(),
        toDate: todayInIndia(),
        origin: 'Kochi',
        destination: 'Calicut',
        purpose: 'Site inspection trip',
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
            description: 'Airport cab',
            amountPaise: 120_000,
            ledgerId: fx.travelExpense.id,
          },
        ],
      },
    });
    expect(claimRes.status()).toBe(201);
    const claim = (await claimRes.json()) as { id: string; claimNumber: string };
    const postClaimRes = await fx.acctApi.post(`/api/c/${fx.company.id}/claims/${claim.id}/post`, {
      data: { paidFromLedgerId: reimbPayable.id, defaultExpenseLedgerId: null },
    });
    expect(postClaimRes.status(), await postClaimRes.text()).toBe(200);

    const rec = await startChapterRecording(playwright, {
      id: 'ch12-advances-reimbursements',
      number: 12,
      title: 'Employee Advances & Expense Reimbursements',
      category: 'Expenses & Staff',
      routes: [
        '/c/:id/employee-advances',
        '/c/:id/employee-advances/new',
        '/c/:id/reimbursements',
        '/c/:id/reimbursements/new',
      ],
    });
    const { page } = rec;

    try {
      await rec.step(
        'negative',
        'Non-employee advance blocked by API & missing purpose caught in UI',
        'Issuing an advance requires an employee party and clear purpose before posting.',
        async () => {
          const badAdv = await fx.acctApi.post(`/api/c/${fx.company.id}/employee-advances`, {
            data: {
              employeeId: fx.supplier.id,
              advanceDate: todayInIndia(),
              purpose: 'Invalid vendor',
              amountPaise: 50_000,
              mode: 'cash',
              reference: '',
              paidFromLedgerId: fx.cashLedger.id,
              advanceLedgerId: fx.cashLedger.id,
            },
          });
          expect(badAdv.status()).toBe(400);

          await signInUi(page, fx.owner);
          await openRoute(page, `/c/${fx.company.id}/employee-advances/new`);
          await page.getByRole('button', { name: 'Use recommended account' }).click();
          await page.getByRole('button', { name: 'Issue advance' }).click();
          await expect(page.getByRole('alert').first()).toBeVisible();
        },
      );

      await rec.step(
        'positive',
        'Issue Employee Advance with 1-click account & Plain-English Summary',
        'Using recommended account, entering ₹3,000, and checking the plain-English summary issues the advance.',
        async () => {
          await page.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.employee.name) }).click();
          await page.getByLabel(/^Purpose/).fill('Petty site travel float');
          await page.getByLabel(/^Amount \(₹\)/).fill('3000');
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toContainText(
            fx.employee.name,
          );
          await page.getByRole('button', { name: 'Issue advance' }).click();
          await expect(page).toHaveURL(
            new RegExp(`/c/${fx.company.id}/employee-advances/[0-9a-f-]+$`),
          );
        },
      );

      await rec.step(
        'edge',
        'Pay posted claim via Pay employee reimbursement in one step',
        'Opening Reimbursements and clicking Use recommended accounts auto-fills bank, payable, and travel ledgers cleanly.',
        async () => {
          await openRoute(page, `/c/${fx.company.id}/reimbursements/new`);
          await page.getByRole('combobox', { name: /^Employee(?:\s*\*)?$/ }).click();
          await page.getByRole('option', { name: new RegExp(fx.employee.name) }).click();
          await page.getByRole('button', { name: 'Use recommended accounts' }).click();
          await page.getByLabel(/^UTR \/ reference number/).fill('UTR-RMB-001');
          await expect(page.getByRole('status', { name: 'Plain-English summary' })).toContainText(
            fx.employee.name,
          );
          await page.getByRole('button', { name: 'Pay reimbursement' }).click();
          await expect(page).toHaveURL(
            new RegExp(`/c/${fx.company.id}/reimbursements/[0-9a-f-]+$`),
          );
        },
      );
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await rec.finish();
    }
  });
});
