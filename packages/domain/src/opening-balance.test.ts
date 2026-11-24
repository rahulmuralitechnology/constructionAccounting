import { describe, expect, it } from 'vitest';
import {
  openingMismatch,
  openingTemplateCsv,
  parseCsv,
  readOpeningCsv,
  trialBalanceTotals,
  validateOpeningBalances,
  type TrialBalanceRow,
} from './opening-balance';

const format = (paise: number) => `₹${(paise / 100).toFixed(2)}`;

describe('opening balances', () => {
  it('validates rows and rejects the same ledger and project twice', () => {
    expect(
      validateOpeningBalances([
        { ledgerId: 'cash', projectId: null, debitPaise: 100, creditPaise: 0 },
        { ledgerId: 'retention', projectId: 'p1', debitPaise: 100, creditPaise: 0 },
        { ledgerId: 'retention', projectId: 'p2', debitPaise: 100, creditPaise: 0 },
        { ledgerId: 'cash', projectId: null, debitPaise: 0, creditPaise: 300 },
        { ledgerId: '', projectId: null, debitPaise: 5, creditPaise: 5 },
      ]),
    ).toEqual({
      'lines.3.ledgerId': 'This ledger and project are already on row 1.',
      'lines.4.ledgerId': 'Choose a ledger.',
      'lines.4.amount': 'Enter either a debit or a credit.',
    });
  });

  it('explains a mismatch', () => {
    expect(
      openingMismatch(
        [
          { debitPaise: 500, creditPaise: 0 },
          { debitPaise: 0, creditPaise: 500 },
        ],
        format,
      ),
    ).toBeNull();
    expect(
      openingMismatch(
        [
          { debitPaise: 500, creditPaise: 0 },
          { debitPaise: 0, creditPaise: 300 },
        ],
        format,
      ),
    ).toBe('Opening debits (₹5.00) and credits (₹3.00) must be equal. The difference is ₹2.00.');
  });
});

describe('opening balance template', () => {
  it('round-trips through CSV, including quoted names', () => {
    const csv = openingTemplateCsv(['Cash', 'Sharma, Sons & "Co"']);
    expect(csv.split('\r\n')[0]).toBe('Ledger,Project code,Debit,Credit');
    expect(parseCsv(csv)).toEqual([
      ['Ledger', 'Project code', 'Debit', 'Credit'],
      ['Cash', '', '', ''],
      ['Sharma, Sons & "Co"', '', '', ''],
    ]);
  });

  it('reads filled rows and skips empty ones', () => {
    const { rows, error } = readOpeningCsv(
      'Ledger,Project code,Debit,Credit\nCash,,"1,000.50",\nUnused,,,\nCapital,, ,1000.50\n',
    );
    expect(error).toBeNull();
    expect(rows).toEqual([
      { rowNo: 2, ledger: 'Cash', projectCode: '', debit: '1,000.50', credit: '' },
      { rowNo: 4, ledger: 'Capital', projectCode: '', debit: '', credit: '1000.50' },
    ]);
    expect(readOpeningCsv('Name,Amount\nCash,5').error).toBe(
      'The first row must be the template header: Ledger,Project code,Debit,Credit.',
    );
  });
});

describe('trial balance totals', () => {
  it('splits signed balances into debit and credit columns', () => {
    const row = (
      openingPaise: number,
      debitPaise: number,
      creditPaise: number,
    ): TrialBalanceRow => ({
      ledgerId: String(openingPaise),
      ledgerName: '',
      groupName: '',
      nature: 'asset',
      openingPaise,
      debitPaise,
      creditPaise,
      closingPaise: openingPaise + debitPaise - creditPaise,
    });
    expect(trialBalanceTotals([row(1000, 200, 0), row(-1000, 0, 200)])).toEqual({
      openingDebit: 1000,
      openingCredit: 1000,
      debit: 200,
      credit: 200,
      closingDebit: 1200,
      closingCredit: 1200,
    });
  });
});
