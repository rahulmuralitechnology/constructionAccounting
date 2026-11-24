import { describe, expect, it } from 'vitest';
import type { EmployeeAdvanceSummary } from './advance';
import type { ExpenseClaimSummary } from './claim';
import type { OfficeExpenseSummary } from './expense';
import {
  buildExpenseReport,
  EXPENSE_REPORT_STATUSES,
  isExpenseReportStatus,
  resolveExpenseReportDateRange,
  scopeExpenseReportInputsToProjects,
  type ExpenseReportInputs,
  type ExpenseReportStatus,
} from './expense-report';
import type { PettyCashFund } from './petty-cash';
import type { EmployeeReimbursement, PayableClaim } from './reimbursement';

function makeSampleInputs(): ExpenseReportInputs {
  const projectLabels = new Map([
    ['proj-1', 'PRJ-01 · Metro Bridge'],
    ['proj-2', 'PRJ-02 · Highway Depot'],
  ]);
  const siteLabels = new Map([
    ['site-1', 'S-01 · North Pier'],
    ['site-2', 'S-02 · East Yard'],
  ]);

  const officeExpenses: OfficeExpenseSummary[] = [
    {
      id: 'exp-1',
      expenseNumber: 'EXP-00001',
      expenseDate: '2026-04-10',
      categoryId: 'cat-elec',
      categoryName: 'Electricity',
      expenseLedgerId: 'led-exp',
      expenseLedgerName: 'Electricity Charges',
      partyId: null,
      partyName: null,
      vendorName: 'BESCOM',
      payeeLabel: 'BESCOM',
      reference: 'EB-100',
      description: 'April site power bill',
      status: 'posted',
      amountPaise: 1_000_000,
      taxRate: 18,
      taxPaise: 180_000,
      totalPaise: 1_180_000,
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Bridge',
      siteId: 'site-1',
      siteName: 'S-01 · North Pier',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      voucher: { id: 'v-exp-1', number: 'PV/26-27/0001' },
    },
    {
      id: 'exp-2',
      expenseNumber: 'EXP-00002',
      expenseDate: '2026-05-12',
      categoryId: 'cat-stat',
      categoryName: 'Stationery',
      expenseLedgerId: 'led-exp',
      expenseLedgerName: 'Printing & Stationery',
      partyId: 'emp-1',
      partyName: 'Asha Rao',
      vendorName: '',
      payeeLabel: 'Asha Rao',
      reference: 'ST-200',
      description: 'Drawing sheets bought by engineer',
      status: 'draft',
      amountPaise: 250_000,
      taxRate: 0,
      taxPaise: 0,
      totalPaise: 250_000,
      departmentId: null,
      departmentName: null,
      projectId: 'proj-2',
      projectName: 'PRJ-02 · Highway Depot',
      siteId: 'site-2',
      siteName: 'S-02 · East Yard',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      voucher: null,
    },
    {
      id: 'exp-3',
      expenseNumber: 'EXP-00003',
      expenseDate: '2026-05-15',
      categoryId: 'cat-elec',
      categoryName: 'Electricity',
      expenseLedgerId: 'led-exp',
      expenseLedgerName: 'Electricity Charges',
      partyId: null,
      partyName: null,
      vendorName: 'DG Rentals',
      payeeLabel: 'DG Rentals',
      reference: 'DG-99',
      description: 'Rejected duplicate bill',
      status: 'rejected',
      amountPaise: 500_000,
      taxRate: 0,
      taxPaise: 0,
      totalPaise: 500_000,
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Bridge',
      siteId: 'site-1',
      siteName: 'S-01 · North Pier',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      voucher: null,
    },
  ];

  const tadaClaims: ExpenseClaimSummary[] = [
    {
      id: 'clm-1',
      claimNumber: 'CLM-00001',
      employeeId: 'emp-1',
      employeeCode: 'EMP-01',
      employeeName: 'Asha Rao',
      employeeGradeId: null,
      employeeGradeCode: null,
      employeeGradeName: null,
      method: 'actual',
      fromDate: '2026-04-14',
      toDate: '2026-04-16',
      purpose: 'Pier inspection travel',
      origin: 'Bengaluru',
      destination: 'Mysuru',
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Bridge',
      siteId: 'site-1',
      siteName: 'S-01 · North Pier',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      totalPaise: 420_000,
      advanceAppliedPaise: 0,
      lineCount: 2,
      missingReceiptCount: 0,
      status: 'settled',
      voucher: {
        id: 'v-clm-1',
        number: 'JV/26-27/0001',
        type: 'journal',
        voucherDate: '2026-04-16',
      },
      settlementVoucher: {
        id: 'v-rmb-1',
        number: 'PV/26-27/0002',
        type: 'payment',
        voucherDate: '2026-04-20',
      },
    },
    {
      id: 'clm-2',
      claimNumber: 'CLM-00002',
      employeeId: 'emp-2',
      employeeCode: 'EMP-02',
      employeeName: 'Vikram Nair',
      employeeGradeId: 'grd-1',
      employeeGradeCode: 'G1',
      employeeGradeName: 'Senior Engineer',
      method: 'rate',
      fromDate: '2026-05-08',
      toDate: '2026-05-09',
      purpose: 'Depot survey',
      origin: 'Bengaluru',
      destination: 'Tumakuru',
      departmentId: null,
      departmentName: null,
      projectId: 'proj-2',
      projectName: 'PRJ-02 · Highway Depot',
      siteId: 'site-2',
      siteName: 'S-02 · East Yard',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      totalPaise: 310_000,
      advanceAppliedPaise: 100_000,
      lineCount: 2,
      missingReceiptCount: 0,
      status: 'posted',
      voucher: {
        id: 'v-clm-2',
        number: 'JV/26-27/0002',
        type: 'journal',
        voucherDate: '2026-05-09',
      },
      settlementVoucher: null,
    },
    {
      id: 'clm-3',
      claimNumber: 'CLM-00003',
      employeeId: 'emp-1',
      employeeCode: 'EMP-01',
      employeeName: 'Asha Rao',
      employeeGradeId: null,
      employeeGradeCode: null,
      employeeGradeName: null,
      method: 'actual',
      fromDate: '2026-05-20',
      toDate: '2026-05-20',
      purpose: 'Returned cab claim',
      origin: 'Office',
      destination: 'Airport',
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Bridge',
      siteId: 'site-1',
      siteName: 'S-01 · North Pier',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      totalPaise: 90_000,
      advanceAppliedPaise: 0,
      lineCount: 1,
      missingReceiptCount: 1,
      status: 'returned',
      voucher: null,
      settlementVoucher: null,
    },
  ];

  const advances: EmployeeAdvanceSummary[] = [
    {
      id: 'adv-1',
      advanceNumber: 'ADV-00001',
      employeeId: 'emp-1',
      employeeCode: 'EMP-01',
      employeeName: 'Asha Rao',
      advanceDate: '2026-04-05',
      purpose: 'April travel float',
      amountPaise: 500_000,
      settledPaise: 500_000,
      outstandingPaise: 0,
      status: 'settled',
      mode: 'bank_transfer',
      reference: 'NEFT-101',
      paidFromLedgerId: 'led-bank',
      paidFromLedgerName: 'HDFC Current Account',
      advanceLedgerId: 'led-adv',
      advanceLedgerName: 'Employee Advances',
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Bridge',
      siteId: 'site-1',
      siteName: 'S-01 · North Pier',
      voucher: { id: 'v-adv-1', number: 'PV/26-27/0003' },
      createdAt: '2026-04-05T10:00:00.000Z',
    },
    {
      id: 'adv-2',
      advanceNumber: 'ADV-00002',
      employeeId: 'emp-2',
      employeeCode: 'EMP-02',
      employeeName: 'Vikram Nair',
      advanceDate: '2026-05-03',
      purpose: 'May survey advance',
      amountPaise: 600_000,
      settledPaise: 100_000,
      outstandingPaise: 500_000,
      status: 'part_settled',
      mode: 'bank_transfer',
      reference: 'NEFT-202',
      paidFromLedgerId: 'led-bank',
      paidFromLedgerName: 'HDFC Current Account',
      advanceLedgerId: 'led-adv',
      advanceLedgerName: 'Employee Advances',
      departmentId: null,
      departmentName: null,
      projectId: 'proj-2',
      projectName: 'PRJ-02 · Highway Depot',
      siteId: 'site-2',
      siteName: 'S-02 · East Yard',
      voucher: { id: 'v-adv-2', number: 'PV/26-27/0004' },
      createdAt: '2026-05-03T10:00:00.000Z',
    },
  ];

  const reimbursements: EmployeeReimbursement[] = [
    {
      id: 'rmb-1',
      companyId: 'comp-a',
      reimbursementNumber: 'RMB-00001',
      employeeId: 'emp-1',
      employeeCode: 'EMP-01',
      employeeName: 'Asha Rao',
      paymentDate: '2026-04-20',
      mode: 'bank_transfer',
      reference: 'UTR-7001',
      paidFromLedgerId: 'led-bank',
      paidFromLedgerName: 'HDFC Current Account',
      amountPaise: 420_000,
      claimCount: 1,
      claimNumbers: ['CLM-00001'],
      narration: '',
      voucher: { id: 'v-rmb-1', number: 'PV/26-27/0002' },
      createdAt: '2026-04-20T12:00:00.000Z',
      claims: [
        {
          id: 'rcl-1',
          claimId: 'clm-1',
          claimNumber: 'CLM-00001',
          fromDate: '2026-04-14',
          toDate: '2026-04-16',
          purpose: 'Pier inspection travel',
          claimTotalPaise: 420_000,
          advanceAppliedPaise: 0,
          amountPaise: 420_000,
        },
      ],
    },
  ];

  const payableClaims: PayableClaim[] = [
    {
      claimId: 'clm-2',
      claimNumber: 'CLM-00002',
      employeeId: 'emp-2',
      employeeCode: 'EMP-02',
      employeeName: 'Vikram Nair',
      fromDate: '2026-05-08',
      toDate: '2026-05-09',
      purpose: 'Depot survey',
      origin: 'Bengaluru',
      destination: 'Tumakuru',
      status: 'posted',
      totalPaise: 310_000,
      advanceAppliedPaise: 100_000,
      payablePaise: 210_000,
      paidFromLedgerId: 'led-emp-pay',
      paidFromLedgerName: 'Employee Reimbursements Payable',
      anyLineMissingLedger: false,
      projectId: 'proj-2',
      projectName: 'PRJ-02 · Highway Depot',
    },
  ];

  const pettyCashFunds: PettyCashFund[] = [
    {
      id: 'pcf-1',
      companyId: 'comp-a',
      name: 'North Pier Site Box',
      custodianId: 'emp-1',
      custodianCode: 'EMP-01',
      custodianName: 'Asha Rao',
      ledgerId: 'led-pc-1',
      ledgerName: 'Petty Cash - North Pier',
      authorizedFloatPaise: 1_000_000,
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'Metro Bridge',
      siteId: 'site-1',
      siteName: 'North Pier',
      active: true,
      openingBalancePaise: 0,
      totalFloatsAndReplenishmentsPaise: 1_000_000,
      totalVouchersPaise: 175_000,
      totalAdjustmentsPaise: -5_000,
      expectedBalancePaise: 820_000,
      imprestTopUpNeededPaise: 180_000,
      lastReconciledDate: '2026-04-28',
      lastCountedPaise: 820_000,
      createdAt: '2026-04-01T09:00:00.000Z',
      updatedAt: '2026-04-28T17:00:00.000Z',
      entries: [
        {
          id: 'pce-float',
          companyId: 'comp-a',
          fundId: 'pcf-1',
          entryType: 'float',
          entryNumber: 'PC-TOP-00001',
          entryDate: '2026-04-02',
          amountPaise: 1_000_000,
          mode: 'cash',
          reference: 'FLT-1',
          sourceLedgerId: 'led-bank',
          sourceLedgerName: 'HDFC Current Account',
          payeeName: '',
          partyId: null,
          partyName: null,
          categoryId: null,
          categoryName: null,
          expenseLedgerId: null,
          expenseLedgerName: null,
          description: 'Initial float',
          narration: '',
          departmentId: null,
          departmentName: null,
          projectId: null,
          projectName: null,
          siteId: null,
          siteName: null,
          billableStatus: 'non_billable',
          clientId: null,
          clientName: null,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          voucher: { id: 'v-pc-flt', number: 'PV/26-27/0005' },
          createdAt: '2026-04-02T09:00:00.000Z',
        },
        {
          id: 'pce-1',
          companyId: 'comp-a',
          fundId: 'pcf-1',
          entryType: 'expense',
          entryNumber: 'PCV-00001',
          entryDate: '2026-04-18',
          amountPaise: 120_000,
          mode: null,
          reference: 'TEA-1',
          sourceLedgerId: null,
          sourceLedgerName: null,
          payeeName: 'Site Canteen',
          partyId: null,
          partyName: null,
          categoryId: 'cat-stat',
          categoryName: 'Stationery',
          expenseLedgerId: 'led-exp',
          expenseLedgerName: 'Site Marker & Supplies',
          description: 'Site logbooks and markers',
          narration: '',
          departmentId: null,
          departmentName: null,
          projectId: null,
          projectName: null,
          siteId: null,
          siteName: null,
          billableStatus: 'non_billable',
          clientId: null,
          clientName: null,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          voucher: { id: 'v-pc-1', number: 'PV/26-27/0006' },
          createdAt: '2026-04-18T11:00:00.000Z',
        },
        {
          id: 'pce-2',
          companyId: 'comp-a',
          fundId: 'pcf-1',
          entryType: 'expense',
          entryNumber: 'PCV-00002',
          entryDate: '2026-05-19',
          amountPaise: 55_000,
          mode: null,
          reference: 'FUSE-2',
          sourceLedgerId: null,
          sourceLedgerName: null,
          payeeName: 'Local Hardware',
          partyId: null,
          partyName: null,
          categoryId: 'cat-elec',
          categoryName: 'Electricity',
          expenseLedgerId: 'led-exp',
          expenseLedgerName: 'Electricity Charges',
          description: 'Switchboard fuses',
          narration: '',
          departmentId: null,
          departmentName: null,
          projectId: 'proj-2',
          projectName: 'Highway Depot',
          siteId: 'site-2',
          siteName: 'East Yard',
          billableStatus: 'non_billable',
          clientId: null,
          clientName: null,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          voucher: { id: 'v-pc-2', number: 'PV/26-27/0007' },
          createdAt: '2026-05-19T14:00:00.000Z',
        },
      ],
      reconciliations: [
        {
          id: 'pcr-1',
          companyId: 'comp-a',
          fundId: 'pcf-1',
          reconciliationNumber: 'PCR-00001',
          countDate: '2026-04-28',
          expectedPaise: 880_000,
          countedPaise: 875_000,
          differencePaise: -5_000,
          status: 'shortage',
          adjustmentLedgerId: 'led-shortage',
          adjustmentLedgerName: 'Cash Shortage',
          notes: 'Minor coin difference',
          voucher: { id: 'v-pcr-1', number: 'AJ/26-27/0001' },
          createdAt: '2026-04-28T17:00:00.000Z',
        },
      ],
    },
  ];

  return {
    officeExpenses,
    tadaClaims,
    advances,
    reimbursements,
    payableClaims,
    pettyCashFunds,
    projectLabels,
    siteLabels,
  };
}

describe('expense-report domain builder', () => {
  it('computes unfiltered baseline totals across all 5 streams excluding rejected items', () => {
    const report = buildExpenseReport(makeSampleInputs());

    expect(report.totals).toEqual({
      officeExpenseTotalPaise: 1_430_000, // 1,180,000 + 250,000 (excludes rejected 500,000)
      officeExpenseCount: 2,
      tadaClaimTotalPaise: 820_000, // 420,000 + 310,000 + 90,000
      tadaClaimCount: 3,
      advanceIssuedPaise: 1_100_000, // 500,000 + 600,000
      advanceSettledPaise: 600_000, // 500,000 + 100,000
      advanceOutstandingPaise: 500_000,
      advanceCount: 2,
      reimbursementPaidPaise: 420_000,
      reimbursementPayablePaise: 210_000,
      reimbursementCount: 2,
      pettyCashExpensePaise: 175_000, // 120,000 + 55,000
      pettyCashReplenishmentPaise: 1_000_000,
      pettyCashAdjustmentPaise: -5_000,
      pettyCashVoucherCount: 2,
    });

    expect(report.officeExpenses.byCategory).toEqual([
      {
        categoryId: 'cat-elec',
        categoryName: 'Electricity',
        expenseCount: 1,
        amountPaise: 1_000_000,
        taxPaise: 180_000,
        totalPaise: 1_180_000,
      },
      {
        categoryId: 'cat-stat',
        categoryName: 'Stationery',
        expenseCount: 1,
        amountPaise: 250_000,
        taxPaise: 0,
        totalPaise: 250_000,
      },
    ]);

    // Petty cash entry with null project/site inherits fund project/site normalized via label map
    const pcv1 = report.pettyCash.rows.find((row) => row.entryNumber === 'PCV-00001');
    expect(pcv1?.projectName).toBe('PRJ-01 · Metro Bridge');
    expect(pcv1?.siteName).toBe('S-01 · North Pier');
  });

  it('filters all 5 streams deterministically by employee', () => {
    const inputs = makeSampleInputs();

    const emp1 = buildExpenseReport(inputs, { employeeId: 'emp-1' });
    expect(emp1.totals.officeExpenseTotalPaise).toBe(250_000); // exp-2 tagged to emp-1
    expect(emp1.totals.tadaClaimTotalPaise).toBe(510_000); // clm-1 (420k) + clm-3 (90k)
    expect(emp1.totals.advanceIssuedPaise).toBe(500_000);
    expect(emp1.totals.advanceOutstandingPaise).toBe(0);
    expect(emp1.totals.reimbursementPaidPaise).toBe(420_000);
    expect(emp1.totals.reimbursementPayablePaise).toBe(0);
    expect(emp1.totals.pettyCashExpensePaise).toBe(175_000); // custodian of pcf-1

    const emp2 = buildExpenseReport(inputs, { employeeId: 'emp-2' });
    expect(emp2.totals.officeExpenseTotalPaise).toBe(0);
    expect(emp2.totals.tadaClaimTotalPaise).toBe(310_000);
    expect(emp2.totals.advanceIssuedPaise).toBe(600_000);
    expect(emp2.totals.advanceOutstandingPaise).toBe(500_000);
    expect(emp2.totals.reimbursementPaidPaise).toBe(0);
    expect(emp2.totals.reimbursementPayablePaise).toBe(210_000);
    expect(emp2.totals.pettyCashExpensePaise).toBe(0);
  });

  it('filters office expenses and petty cash vouchers by category while zeroing non-category streams', () => {
    const inputs = makeSampleInputs();

    const elec = buildExpenseReport(inputs, { categoryId: 'cat-elec' });
    expect(elec.totals.officeExpenseTotalPaise).toBe(1_180_000);
    expect(elec.totals.pettyCashExpensePaise).toBe(55_000);
    expect(elec.totals.pettyCashReplenishmentPaise).toBe(0);
    expect(elec.totals.pettyCashAdjustmentPaise).toBe(0);
    expect(elec.totals.tadaClaimTotalPaise).toBe(0);
    expect(elec.totals.advanceIssuedPaise).toBe(0);
    expect(elec.totals.reimbursementPaidPaise).toBe(0);
    expect(elec.totals.reimbursementPayablePaise).toBe(0);

    const stat = buildExpenseReport(inputs, { categoryId: 'cat-stat' });
    expect(stat.totals.officeExpenseTotalPaise).toBe(250_000);
    expect(stat.totals.pettyCashExpensePaise).toBe(120_000);
  });

  it('filters all streams by project and site, including multi-claim reimbursements', () => {
    const inputs = makeSampleInputs();
    // Add a multi-claim reimbursement spanning proj-1 (clm-1: 420k) and proj-2 (extra claim: 150k)
    const multiInputs: ExpenseReportInputs = {
      ...inputs,
      tadaClaims: [
        ...inputs.tadaClaims,
        {
          ...inputs.tadaClaims[0]!,
          id: 'clm-4',
          claimNumber: 'CLM-00004',
          projectId: 'proj-2',
          projectName: 'PRJ-02 · Highway Depot',
          siteId: 'site-2',
          siteName: 'S-02 · East Yard',
          totalPaise: 150_000,
        },
      ],
      reimbursements: [
        {
          ...inputs.reimbursements[0]!,
          amountPaise: 570_000,
          claimCount: 2,
          claimNumbers: ['CLM-00001', 'CLM-00004'],
          claims: [
            ...inputs.reimbursements[0]!.claims,
            {
              id: 'rcl-2',
              claimId: 'clm-4',
              claimNumber: 'CLM-00004',
              fromDate: '2026-04-18',
              toDate: '2026-04-18',
              purpose: 'Depot cabling',
              claimTotalPaise: 150_000,
              advanceAppliedPaise: 0,
              amountPaise: 150_000,
            },
          ],
        },
      ],
    };

    const proj1 = buildExpenseReport(multiInputs, { projectId: 'proj-1' });
    expect(proj1.totals.officeExpenseTotalPaise).toBe(1_180_000);
    expect(proj1.totals.tadaClaimTotalPaise).toBe(510_000); // clm-1 + clm-3
    expect(proj1.totals.advanceIssuedPaise).toBe(500_000);
    expect(proj1.totals.reimbursementPaidPaise).toBe(420_000); // only clm-1 portion
    expect(proj1.totals.reimbursementPayablePaise).toBe(0);
    expect(proj1.totals.pettyCashExpensePaise).toBe(120_000); // pce-1 inherits fund proj-1; pce-2 is proj-2

    const site2 = buildExpenseReport(multiInputs, { siteId: 'site-2' });
    expect(site2.totals.officeExpenseTotalPaise).toBe(250_000);
    expect(site2.totals.tadaClaimTotalPaise).toBe(460_000); // clm-2 (310k) + clm-4 (150k)
    expect(site2.totals.advanceOutstandingPaise).toBe(500_000);
    expect(site2.totals.reimbursementPaidPaise).toBe(150_000); // clm-4 portion
    expect(site2.totals.reimbursementPayablePaise).toBe(210_000); // clm-2 payable
    expect(site2.totals.pettyCashExpensePaise).toBe(55_000); // pce-2 override to site-2
  });

  it('resolves accounting period date ranges and partitions monthly periods cleanly', () => {
    const years = [
      {
        periods: [
          {
            id: 'per-apr',
            periodNo: 1,
            label: 'Apr 2026',
            startDate: '2026-04-01',
            endDate: '2026-04-30',
            status: 'open' as const,
          },
          {
            id: 'per-may',
            periodNo: 2,
            label: 'May 2026',
            startDate: '2026-05-01',
            endDate: '2026-05-31',
            status: 'open' as const,
          },
        ],
      },
    ];

    expect(resolveExpenseReportDateRange({ periodId: 'missing' }, years)).toEqual({
      kind: 'period-not-found',
    });
    expect(
      resolveExpenseReportDateRange({ fromDate: '2026-05-10', toDate: '2026-05-01' }, years),
    ).toEqual({
      kind: 'invalid-range',
      message: 'To date cannot be earlier than from date.',
    });

    const aprRange = resolveExpenseReportDateRange({ periodId: 'per-apr' }, years);
    expect(aprRange).toEqual({
      kind: 'ok',
      periodId: 'per-apr',
      periodLabel: 'Apr 2026',
      fromDate: '2026-04-01',
      toDate: '2026-04-30',
    });

    const inputs = makeSampleInputs();
    const apr = buildExpenseReport(inputs, {
      periodId: 'per-apr',
      fromDate: '2026-04-01',
      toDate: '2026-04-30',
    });
    const may = buildExpenseReport(inputs, {
      periodId: 'per-may',
      fromDate: '2026-05-01',
      toDate: '2026-05-31',
    });

    expect(apr.totals.officeExpenseTotalPaise).toBe(1_180_000);
    expect(may.totals.officeExpenseTotalPaise).toBe(250_000);

    expect(apr.totals.tadaClaimTotalPaise).toBe(420_000);
    expect(may.totals.tadaClaimTotalPaise).toBe(400_000);

    expect(apr.totals.advanceIssuedPaise).toBe(500_000);
    expect(may.totals.advanceIssuedPaise).toBe(600_000);

    expect(apr.totals.reimbursementPaidPaise).toBe(420_000);
    expect(may.totals.reimbursementPayablePaise).toBe(210_000);

    expect(apr.totals.pettyCashExpensePaise).toBe(120_000);
    expect(may.totals.pettyCashExpensePaise).toBe(55_000);
  });

  it('partitions non-rejected statuses cleanly across all 5 streams', () => {
    const inputs = makeSampleInputs();
    const baseline = buildExpenseReport(inputs);

    const activeStatuses: ExpenseReportStatus[] = [
      'draft',
      'submitted',
      'approved',
      'posted',
      'settled',
      'outstanding',
    ];
    for (const s of EXPENSE_REPORT_STATUSES) {
      expect(isExpenseReportStatus(s)).toBe(true);
    }
    expect(isExpenseReportStatus('unknown')).toBe(false);

    let sumOffice = 0;
    let sumClaims = 0;
    let sumAdvIssued = 0;
    let sumAdvOut = 0;
    let sumRmbPaid = 0;
    let sumRmbPayable = 0;
    let sumPetty = 0;

    for (const status of activeStatuses) {
      const part = buildExpenseReport(inputs, { status });
      sumOffice += part.totals.officeExpenseTotalPaise;
      sumClaims += part.totals.tadaClaimTotalPaise;
      sumAdvIssued += part.totals.advanceIssuedPaise;
      sumAdvOut += part.totals.advanceOutstandingPaise;
      sumRmbPaid += part.totals.reimbursementPaidPaise;
      sumRmbPayable += part.totals.reimbursementPayablePaise;
      sumPetty += part.totals.pettyCashExpensePaise;
    }

    expect(sumOffice).toBe(baseline.totals.officeExpenseTotalPaise);
    expect(sumClaims).toBe(baseline.totals.tadaClaimTotalPaise);
    expect(sumAdvIssued).toBe(baseline.totals.advanceIssuedPaise);
    expect(sumAdvOut).toBe(baseline.totals.advanceOutstandingPaise);
    expect(sumRmbPaid).toBe(baseline.totals.reimbursementPaidPaise);
    expect(sumRmbPayable).toBe(baseline.totals.reimbursementPayablePaise);
    expect(sumPetty).toBe(baseline.totals.pettyCashExpensePaise);

    const rejected = buildExpenseReport(inputs, { status: 'rejected' });
    expect(rejected.totals.officeExpenseTotalPaise).toBe(500_000);
  });

  it('scopes inputs strictly to assigned projects for project-scoped roles', () => {
    const scoped = scopeExpenseReportInputsToProjects(makeSampleInputs(), new Set(['proj-1']));
    const report = buildExpenseReport(scoped);

    expect(report.totals.officeExpenseTotalPaise).toBe(1_180_000);
    expect(report.totals.tadaClaimTotalPaise).toBe(510_000);
    expect(report.totals.advanceIssuedPaise).toBe(500_000);
    expect(report.totals.reimbursementPaidPaise).toBe(420_000);
    expect(report.totals.reimbursementPayablePaise).toBe(0);
    // pce-2 on proj-2 is stripped even though pcf-1 default project is proj-1
    expect(report.totals.pettyCashExpensePaise).toBe(120_000);
  });
});
