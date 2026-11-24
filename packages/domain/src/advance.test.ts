import { describe, expect, it } from 'vitest';
import {
  advanceEmployeeLabel,
  advanceOutstanding,
  advancePostingLines,
  advanceReturnPostingLines,
  advanceReturnVoucherNarration,
  advanceStatus,
  advanceVoucherNarration,
  computeAdvanceSettlement,
  defaultEmployeeAdvanceLedger,
  employeeAdvanceTotals,
  formatAdvanceNumber,
  isAdvanceInProjectScope,
  nextAdvanceNumber,
  validateAdvanceReturn,
  validateEmployeeAdvance,
  type EmployeeAdvanceInput,
} from './advance';

const validInput = (): EmployeeAdvanceInput => ({
  employeeId: 'emp-1',
  advanceDate: '2026-11-15',
  purpose: 'Site visit & material purchase',
  amountPaise: 500_000,
  mode: 'cash',
  reference: '',
  paidFromLedgerId: 'led-cash',
  advanceLedgerId: 'led-emp-adv',
  departmentId: 'dept-1',
  projectId: 'proj-1',
  siteId: 'site-1',
  narration: '',
});

describe('employee advances domain', () => {
  it('formats and advances sequential advance numbers', () => {
    expect(formatAdvanceNumber(1)).toBe('ADV-00001');
    expect(nextAdvanceNumber([])).toBe('ADV-00001');
    expect(nextAdvanceNumber(['ADV-00001', 'ADV-00004', 'ADV-00002'])).toBe('ADV-00005');
  });

  it('computes outstanding balance and advance status cleanly for F4.07 and F4.08', () => {
    expect(advanceOutstanding(500_000, 0)).toBe(500_000);
    expect(advanceStatus(500_000, 0)).toBe('open');

    expect(advanceOutstanding(500_000, 200_000)).toBe(300_000);
    expect(advanceStatus(500_000, 200_000)).toBe('part_settled');

    expect(advanceOutstanding(500_000, 500_000)).toBe(0);
    expect(advanceStatus(500_000, 500_000)).toBe('settled');
  });

  it('validates employee advance fields, cheque reference, and distinct ledgers', () => {
    expect(validateEmployeeAdvance(validInput())).toEqual({});

    expect(validateEmployeeAdvance({ ...validInput(), employeeId: '' }).employeeId).toBeDefined();
    expect(
      validateEmployeeAdvance({ ...validInput(), advanceDate: 'bad-date' }).advanceDate,
    ).toBeDefined();
    expect(validateEmployeeAdvance({ ...validInput(), purpose: '   ' }).purpose).toBeDefined();
    expect(
      validateEmployeeAdvance({ ...validInput(), purpose: 'x'.repeat(301) }).purpose,
    ).toBeDefined();
    expect(validateEmployeeAdvance({ ...validInput(), amountPaise: 0 }).amountPaise).toBeDefined();
    expect(
      validateEmployeeAdvance({ ...validInput(), amountPaise: -100 }).amountPaise,
    ).toBeDefined();
    expect(
      validateEmployeeAdvance({ ...validInput(), mode: 'cheque', reference: '' }).reference,
    ).toBe('Enter the cheque number.');
    expect(
      validateEmployeeAdvance({ ...validInput(), mode: 'cheque', reference: 'CHQ-1002' }),
    ).toEqual({});
    expect(
      validateEmployeeAdvance({ ...validInput(), paidFromLedgerId: '' }).paidFromLedgerId,
    ).toBeDefined();
    expect(
      validateEmployeeAdvance({ ...validInput(), advanceLedgerId: '' }).advanceLedgerId,
    ).toBeDefined();
    expect(
      validateEmployeeAdvance({
        ...validInput(),
        paidFromLedgerId: 'led-cash',
        advanceLedgerId: 'led-cash',
      }).advanceLedgerId,
    ).toContain('different');
  });

  it('builds balanced payment voucher lines debiting Employee Advance with partyId and crediting Cash/Bank', () => {
    const lines = advancePostingLines(validInput());
    expect(lines).toEqual([
      {
        ledgerId: 'led-emp-adv',
        debitPaise: 500_000,
        creditPaise: 0,
        dimensions: {
          department: 'dept-1',
          project: 'proj-1',
          site: 'site-1',
        },
        partyId: 'emp-1',
      },
      {
        ledgerId: 'led-cash',
        debitPaise: 0,
        creditPaise: 500_000,
        dimensions: {},
        partyId: null,
      },
    ]);
  });

  it('picks a default Employee Advances asset ledger and aggregates advance totals', () => {
    const ledgers = [
      { id: 'l1', name: 'Site Cash-in-Hand', nature: 'asset' as const },
      { id: 'l2', name: 'Employee Advances', nature: 'asset' as const },
      { id: 'l3', name: 'Employee Advances Expense', nature: 'expense' as const },
    ];
    expect(defaultEmployeeAdvanceLedger(ledgers)?.id).toBe('l2');

    expect(
      advanceVoucherNarration({
        advanceNumber: 'ADV-00001',
        employeeCode: 'EMP-01',
        employeeName: 'Suresh Menon',
        purpose: 'Site visit',
      }),
    ).toBe('Employee advance ADV-00001 to EMP-01 · Suresh Menon — Site visit');

    expect(advanceEmployeeLabel({ employeeCode: 'EMP-01', employeeName: 'Suresh Menon' })).toBe(
      'EMP-01 · Suresh Menon',
    );

    expect(isAdvanceInProjectScope({ projectId: 'proj-1' }, new Set(['proj-1']))).toBe(true);
    expect(isAdvanceInProjectScope({ projectId: null }, new Set(['proj-1']))).toBe(false);

    expect(
      employeeAdvanceTotals([
        { amountPaise: 500_000, settledPaise: 0, outstandingPaise: 500_000, status: 'open' },
        {
          amountPaise: 1_200_000,
          settledPaise: 200_000,
          outstandingPaise: 1_000_000,
          status: 'part_settled',
        },
        { amountPaise: 300_000, settledPaise: 300_000, outstandingPaise: 0, status: 'settled' },
      ]),
    ).toEqual({
      totalIssuedPaise: 2_000_000,
      totalSettledPaise: 500_000,
      totalOutstandingPaise: 1_500_000,
      openCount: 2,
    });
  });

  it('computes Ex 3 advance settlement breakdown and validates advance returns (F4.08)', () => {
    // Ex 3a: ₹5,000 advance with ₹4,200 expenses -> ₹4,200 applied, ₹800 to return, ₹0 payable
    expect(computeAdvanceSettlement(500_000, 420_000)).toEqual({
      advanceOutstandingPaise: 500_000,
      claimTotalPaise: 420_000,
      appliedPaise: 420_000,
      returnDuePaise: 80_000,
      reimbursementPayablePaise: 0,
    });

    // Ex 3b: ₹5,000 advance with ₹5,700 expenses -> ₹5,000 applied, ₹0 to return, ₹700 payable
    expect(computeAdvanceSettlement(500_000, 570_000)).toEqual({
      advanceOutstandingPaise: 500_000,
      claimTotalPaise: 570_000,
      appliedPaise: 500_000,
      returnDuePaise: 0,
      reimbursementPayablePaise: 70_000,
    });

    // Exact match: ₹5,000 advance with ₹5,000 expenses -> ₹5,000 applied, ₹0 to return, ₹0 payable
    expect(computeAdvanceSettlement(500_000, 500_000)).toEqual({
      advanceOutstandingPaise: 500_000,
      claimTotalPaise: 500_000,
      appliedPaise: 500_000,
      returnDuePaise: 0,
      reimbursementPayablePaise: 0,
    });

    // Advance return validation
    const context = {
      maxReturnPaise: 80_000,
      advanceDate: '2026-11-10',
      advanceLedgerId: 'led-emp-adv',
      depositedToNature: 'asset' as const,
    };
    expect(
      validateAdvanceReturn(
        {
          returnDate: '2026-11-15',
          amountPaise: 80_000,
          mode: 'cash',
          reference: '',
          depositedToLedgerId: 'led-cash',
        },
        context,
      ),
    ).toEqual({});

    expect(
      validateAdvanceReturn(
        {
          returnDate: '2026-11-09',
          amountPaise: 90_000,
          mode: 'cheque',
          reference: '',
          depositedToLedgerId: 'led-emp-adv',
        },
        context,
      ),
    ).toEqual({
      returnDate: 'Return date cannot be earlier than the advance date.',
      amountPaise: 'Return amount cannot exceed the outstanding advance balance.',
      reference: 'Enter the cheque number.',
      depositedToLedgerId:
        'Cash or bank ledger must be different from the employee advance ledger.',
    });

    expect(
      advanceReturnPostingLines({
        employeeId: 'emp-1',
        advanceLedgerId: 'led-emp-adv',
        depositedToLedgerId: 'led-cash',
        amountPaise: 80_000,
        projectId: 'proj-1',
        siteId: 'site-1',
      }),
    ).toEqual([
      {
        ledgerId: 'led-cash',
        debitPaise: 80_000,
        creditPaise: 0,
        dimensions: {},
        partyId: null,
      },
      {
        ledgerId: 'led-emp-adv',
        debitPaise: 0,
        creditPaise: 80_000,
        dimensions: { project: 'proj-1', site: 'site-1' },
        partyId: 'emp-1',
      },
    ]);

    expect(
      advanceReturnVoucherNarration({
        advanceNumber: 'ADV-00001',
        employeeCode: 'EMP-01',
        employeeName: 'Suresh Menon',
        mode: 'cash',
      }),
    ).toBe('Return of employee advance ADV-00001 from EMP-01 · Suresh Menon — Cash');
  });
});
