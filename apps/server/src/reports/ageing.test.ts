import { describe, expect, it } from 'vitest';
import type { AgeingBillInput } from '@ledgerworks/domain';
import { applyRemainingPayableSettlements } from './ageing';

const baseItem = (
  billId: string,
  partyId: string,
  totalPaise: number,
  invoiceDate: string,
): AgeingBillInput => ({
  billId,
  partyId,
  partyName: 'Vendor',
  partyType: 'supplier',
  supplierInvoiceNumber: billId,
  invoiceDate,
  dueDate: invoiceDate,
  totalPaise,
  tdsPaise: 0,
  paidPaise: 0,
  debitNotePaise: 0,
  nettedPaise: 0,
  lines: [],
});

describe('applyRemainingPayableSettlements', () => {
  it('[FR-010] [evidence:unit_test] applies remaining vendor settlement pool FIFO across expense items and leaves claims untouched', () => {
    const items: AgeingBillInput[] = [
      baseItem('expense:1', 'p-1', 100_000, '2026-11-01'),
      baseItem('expense:2', 'p-1', 80_000, '2026-11-05'),
      baseItem('expense:3', 'p-1', 50_000, '2026-11-10'),
      baseItem('claim:1', 'p-1', 40_000, '2026-11-02'),
      baseItem('expense:4', 'p-2', 60_000, '2026-11-03'),
    ];
    const remaining = new Map<string, number>([['p-1', 130_000]]);

    const result = applyRemainingPayableSettlements(items, remaining);

    expect(result.map((r) => r.billId)).toEqual(['expense:2', 'expense:3', 'claim:1', 'expense:4']);
    expect(result[0]!.paidPaise).toBe(30_000);
    expect(result[1]!.paidPaise).toBe(0);
    expect(result[2]!.paidPaise).toBe(0);
    expect(result[3]!.paidPaise).toBe(0);
  });
});
