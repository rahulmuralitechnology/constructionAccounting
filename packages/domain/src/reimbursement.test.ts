import { describe, expect, it } from 'vitest';
import {
  defaultEmployeePayableLedger,
  employeeReimbursementAuditView,
  employeeReimbursementTotals,
  formatReimbursementNumber,
  isClaimReimbursementPayable,
  isReimbursementInProjectScope,
  nextReimbursementNumber,
  payableClaimsTotal,
  reimbursementPaymentPostingLines,
  reimbursementVoucherNarration,
  validateEmployeeReimbursement,
  type PayableClaim,
} from './reimbursement';

describe('reimbursement domain', () => {
  it('formats and increments sequential reimbursement numbers', () => {
    expect(formatReimbursementNumber(1)).toBe('RMB-00001');
    expect(nextReimbursementNumber([])).toBe('RMB-00001');
    expect(nextReimbursementNumber(['RMB-00001', 'RMB-00004', 'RMB-00002'])).toBe('RMB-00005');
  });

  it('determines which claims are payable to the employee', () => {
    // Draft and submitted claims are never payable yet
    expect(isClaimReimbursementPayable({ status: 'draft', totalPaise: 640_000 })).toBe(false);
    expect(isClaimReimbursementPayable({ status: 'submitted', totalPaise: 640_000 })).toBe(false);
    expect(isClaimReimbursementPayable({ status: 'returned', totalPaise: 640_000 })).toBe(false);
    expect(isClaimReimbursementPayable({ status: 'rejected', totalPaise: 640_000 })).toBe(false);

    // Approved out-of-pocket claim is immediately payable
    expect(isClaimReimbursementPayable({ status: 'approved', totalPaise: 640_000 })).toBe(true);

    // Posted claim accrued to a liability ledger is payable until settled
    expect(
      isClaimReimbursementPayable({
        status: 'posted',
        totalPaise: 640_000,
        advanceAppliedPaise: 200_000,
        paidFromLedgerNature: 'liability',
      }),
    ).toBe(true);

    // Posted claim paid directly from Cash/Bank asset ledger in F4.04 is not an open liability payable
    expect(
      isClaimReimbursementPayable({
        status: 'posted',
        totalPaise: 640_000,
        paidFromLedgerNature: 'asset',
      }),
    ).toBe(false);

    // Settled claims or claims completely covered by an advance are not payable
    expect(isClaimReimbursementPayable({ status: 'settled', totalPaise: 640_000 })).toBe(false);
    expect(
      isClaimReimbursementPayable({
        status: 'posted',
        totalPaise: 500_000,
        advanceAppliedPaise: 500_000,
        paidFromLedgerNature: 'liability',
      }),
    ).toBe(false);
  });

  it('validates reimbursement payment inputs and selected claims', () => {
    const openClaims: PayableClaim[] = [
      {
        claimId: 'clm-1',
        claimNumber: 'CLM-00001',
        employeeId: 'emp-1',
        employeeCode: 'EMP-01',
        employeeName: 'Priya Nair',
        fromDate: '2026-11-04',
        toDate: '2026-11-05',
        purpose: 'Site inspection',
        origin: 'Bengaluru',
        destination: 'Mysuru',
        status: 'approved',
        totalPaise: 640_000,
        advanceAppliedPaise: 0,
        payablePaise: 640_000,
        paidFromLedgerId: null,
        paidFromLedgerName: null,
        anyLineMissingLedger: true,
        projectId: null,
        projectName: null,
      },
    ];

    expect(
      validateEmployeeReimbursement(
        {
          employeeId: 'emp-1',
          paymentDate: '2026-11-02',
          mode: 'cheque',
          reference: '',
          paidFromLedgerId: 'led-bank',
          claimIds: ['clm-1'],
        },
        { openClaims, paidFromNature: 'asset' },
      ),
    ).toEqual({
      paymentDate: 'Payment date cannot be earlier than the travel start date of a selected claim.',
      reference: 'Enter the cheque number.',
      defaultExpenseLedgerId:
        'Select a travel expense ledger for lines without an assigned ledger.',
    });

    expect(
      validateEmployeeReimbursement(
        {
          employeeId: 'emp-1',
          paymentDate: '2026-11-10',
          mode: 'bank_transfer',
          reference: 'UTR-9001',
          paidFromLedgerId: 'led-bank',
          payableLedgerId: 'led-emp-payable',
          defaultExpenseLedgerId: 'led-travel',
          claimIds: ['clm-1'],
        },
        {
          openClaims,
          paidFromNature: 'asset',
          payableNature: 'liability',
          defaultExpenseNature: 'expense',
        },
      ),
    ).toEqual({});
  });

  it('builds balanced payment voucher lines and groups liability debits against the employee', () => {
    const lines = reimbursementPaymentPostingLines({
      employeeId: 'emp-1',
      paidFromLedgerId: 'led-bank',
      claims: [
        { payablePaise: 640_000, payableLedgerId: 'led-emp-payable' },
        { payablePaise: 260_000, payableLedgerId: 'led-emp-payable' },
      ],
    });

    expect(lines).toEqual([
      {
        ledgerId: 'led-emp-payable',
        debitPaise: 900_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'emp-1',
      },
      {
        ledgerId: 'led-bank',
        debitPaise: 0,
        creditPaise: 900_000,
        dimensions: {},
        partyId: null,
      },
    ]);
  });

  it('computes totals, narration, default payable ledger, scope, and audit view', () => {
    expect(payableClaimsTotal([{ payablePaise: 640_000 }, { payablePaise: 260_000 }])).toBe(
      900_000,
    );

    expect(
      employeeReimbursementTotals(
        [
          { employeeId: 'emp-1', payablePaise: 640_000 },
          { employeeId: 'emp-1', payablePaise: 260_000 },
          { employeeId: 'emp-2', payablePaise: 150_000 },
        ],
        [{ amountPaise: 500_000 }],
      ),
    ).toEqual({
      totalPayablePaise: 1_050_000,
      payableClaimCount: 3,
      payableEmployeeCount: 2,
      totalPaidPaise: 500_000,
      paidCount: 1,
    });

    expect(
      defaultEmployeePayableLedger([
        { id: '1', name: 'HDFC Bank', nature: 'asset' },
        { id: '2', name: 'Trade Payables', nature: 'liability' },
        { id: '3', name: 'Employee Payable', nature: 'liability' },
      ])?.id,
    ).toBe('3');

    expect(
      reimbursementVoucherNarration({
        reimbursementNumber: 'RMB-00001',
        employeeCode: 'EMP-01',
        employeeName: 'Priya Nair',
        claimNumbers: ['CLM-00001'],
        mode: 'bank_transfer',
        reference: 'UTR-77',
      }),
    ).toBe(
      'Employee reimbursement RMB-00001 to EMP-01 · Priya Nair (CLM-00001) — Bank transfer UTR-77',
    );

    expect(
      isReimbursementInProjectScope(
        {
          claims: [
            {
              id: 'rc-1',
              claimId: 'clm-1',
              claimNumber: 'CLM-00001',
              fromDate: '2026-11-04',
              toDate: '2026-11-05',
              purpose: 'Visit',
              claimTotalPaise: 640_000,
              advanceAppliedPaise: 0,
              amountPaise: 640_000,
            },
          ],
        },
        new Set(['clm-1']),
      ),
    ).toBe(true);

    expect(
      employeeReimbursementAuditView({
        id: 'rmb-1',
        companyId: 'comp-1',
        reimbursementNumber: 'RMB-00001',
        employeeId: 'emp-1',
        employeeCode: 'EMP-01',
        employeeName: 'Priya Nair',
        paymentDate: '2026-11-10',
        mode: 'bank_transfer',
        reference: 'UTR-77',
        paidFromLedgerId: 'led-bank',
        paidFromLedgerName: 'HDFC Bank',
        amountPaise: 640_000,
        claimCount: 1,
        claimNumbers: ['CLM-00001'],
        narration: '',
        voucher: { id: 'vch-1', number: 'PV/26-27/0001' },
        createdAt: '2026-11-10T10:00:00.000Z',
        claims: [],
      }),
    ).toMatchObject({
      reimbursementNumber: 'RMB-00001',
      amount: '₹6,400.00',
      claims: 'CLM-00001',
      voucherNumber: 'PV/26-27/0001',
    });
  });
});
