import { describe, expect, it } from 'vitest';
import { billOutstanding } from './debit-note';
import { invoiceOutstanding } from './invoice';
import {
  maxNettablePaise,
  nettingPostingLines,
  nextNettingNumber,
  openPayableKey,
  openReceivableKey,
  validateNetting,
  type NettingInput,
  type OpenPayableItem,
  type OpenReceivableItem,
} from './netting';
import { buildPartyLedger } from './party-ledger';

const rccPayableBill: OpenPayableItem = {
  key: openPayableKey({
    source: 'bill',
    billId: 'bill-1',
    voucherId: 'jv-bill-1',
    ledgerId: 'creditors',
  }),
  source: 'bill',
  billId: 'bill-1',
  voucherId: 'jv-bill-1',
  label: 'Bill RCC/2026/03',
  documentNumber: 'RCC/2026/03',
  documentDate: '2026-10-08',
  narration: 'RCC slab casting — Block B',
  ledgerId: 'creditors',
  ledgerName: 'Sundry Creditors',
  projectIds: ['proj-1'],
  originalPaise: 8_000_000,
  outstandingPaise: 8_000_000,
};

const cementReceivableVoucher: OpenReceivableItem = {
  key: openReceivableKey({
    source: 'voucher',
    invoiceId: null,
    voucherId: 'jv-cement-1',
    ledgerId: 'recoverable',
  }),
  source: 'voucher',
  invoiceId: null,
  voucherId: 'jv-cement-1',
  label: 'Voucher JV/26-27/0002',
  documentNumber: 'JV/26-27/0002',
  documentDate: '2026-10-12',
  narration: 'Cement issued to contractor from site stores',
  ledgerId: 'recoverable',
  ledgerName: 'Material recoverable from contractors',
  projectIds: ['proj-1'],
  originalPaise: 2_500_000,
  outstandingPaise: 2_500_000,
};

const makeInput = (overrides: Partial<NettingInput> = {}): NettingInput => ({
  partyId: 'party-sai',
  nettingDate: '2026-10-15',
  amountPaise: 2_500_000,
  narration: 'Net cement issue against RCC bill',
  billId: 'bill-1',
  payableVoucherId: null,
  payableLedgerId: null,
  invoiceId: null,
  receivableVoucherId: 'jv-cement-1',
  receivableLedgerId: 'recoverable',
  ...overrides,
});

describe('payable/receivable netting', () => {
  it('[FR-006] [evidence:unit_test] assigns sequential NET-00001 numbers', () => {
    expect(nextNettingNumber([])).toBe('NET-00001');
    expect(nextNettingNumber(['NET-00001', 'NET-00004'])).toBe('NET-00005');
  });

  it('caps nettable amount at the smaller of open payable and open receivable', () => {
    expect(maxNettablePaise(rccPayableBill, cementReceivableVoucher)).toBe(2_500_000);
    expect(maxNettablePaise(null, cementReceivableVoucher)).toBe(0);
  });

  it('accepts a valid Ex 2 netting of ₹25,000 against ₹80,000 payable and ₹25,000 receivable', () => {
    expect(validateNetting(makeInput(), [rccPayableBill], [cementReceivableVoucher])).toEqual({});
  });

  it('rejects netting above open receivable or open payable, or dated before linked documents', () => {
    expect(
      validateNetting(
        makeInput({ amountPaise: 3_000_000, nettingDate: '2026-10-10' }),
        [rccPayableBill],
        [cementReceivableVoucher],
      ),
    ).toEqual({
      nettingDate: 'The netting date cannot be before the receivable document date.',
      amountPaise: 'More than the ₹25,000.00 open on the receivable.',
    });

    expect(
      validateNetting(
        makeInput({ amountPaise: 9_000_000 }),
        [rccPayableBill],
        [{ ...cementReceivableVoucher, outstandingPaise: 9_500_000 }],
      ),
    ).toEqual({
      amountPaise: 'More than the ₹80,000.00 open on the payable.',
    });
  });

  it('requires choosing both an open payable and an open receivable', () => {
    expect(
      validateNetting(
        makeInput({ billId: null, payableVoucherId: null, receivableVoucherId: null }),
        [rccPayableBill],
        [cementReceivableVoucher],
      ),
    ).toEqual({
      payable: 'Choose the payable bill or voucher to settle.',
      receivable: 'Choose the receivable invoice or voucher to settle.',
    });
  });

  it('posts balanced adjustment lines that turn ₹80,000 payable and ₹25,000 receivable into ₹55,000 and ₹0', () => {
    const lines = nettingPostingLines({
      partyId: 'party-sai',
      payableLedgerId: 'creditors',
      receivableLedgerId: 'recoverable',
      amountPaise: 2_500_000,
    });
    expect(lines).toEqual([
      {
        ledgerId: 'creditors',
        debitPaise: 2_500_000,
        creditPaise: 0,
        dimensions: {},
        partyId: 'party-sai',
      },
      {
        ledgerId: 'recoverable',
        debitPaise: 0,
        creditPaise: 2_500_000,
        dimensions: {},
        partyId: 'party-sai',
      },
    ]);

    const partyLedger = buildPartyLedger([
      {
        voucherId: 'jv-bill-1',
        voucherNumber: 'JV/26-27/0001',
        voucherType: 'journal',
        voucherDate: '2026-10-08',
        narration: 'RCC slab casting — Block B',
        lineNo: 1,
        ledgerName: 'Sundry Creditors',
        ledgerNature: 'liability',
        debitPaise: 0,
        creditPaise: 8_000_000,
      },
      {
        voucherId: 'jv-cement-1',
        voucherNumber: 'JV/26-27/0002',
        voucherType: 'journal',
        voucherDate: '2026-10-12',
        narration: 'Cement issued to contractor from site stores',
        lineNo: 1,
        ledgerName: 'Material recoverable from contractors',
        ledgerNature: 'asset',
        debitPaise: 2_500_000,
        creditPaise: 0,
      },
      {
        voucherId: 'aj-net-1',
        voucherNumber: 'AJ/26-27/0001',
        voucherType: 'adjustment',
        voucherDate: '2026-10-15',
        narration: 'Netting NET-00001',
        lineNo: 1,
        ledgerName: 'Sundry Creditors',
        ledgerNature: 'liability',
        debitPaise: 2_500_000,
        creditPaise: 0,
      },
      {
        voucherId: 'aj-net-1',
        voucherNumber: 'AJ/26-27/0001',
        voucherType: 'adjustment',
        voucherDate: '2026-10-15',
        narration: 'Netting NET-00001',
        lineNo: 2,
        ledgerName: 'Material recoverable from contractors',
        ledgerNature: 'asset',
        debitPaise: 0,
        creditPaise: 2_500_000,
      },
    ]);

    expect(partyLedger.payablePaise).toBe(5_500_000);
    expect(partyLedger.receivablePaise).toBe(0);
  });

  it('reduces billOutstanding and invoiceOutstanding by posted nettings', () => {
    expect(
      billOutstanding({
        totalPaise: 8_000_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        nettedPaise: 2_500_000,
      }),
    ).toBe(5_500_000);

    expect(
      invoiceOutstanding({
        totalPaise: 2_500_000,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 2_500_000,
      }),
    ).toBe(0);
  });
});
