import { describe, expect, it } from 'vitest';
import type { BankAccount } from './bank-account';
import {
  buildCompanyCashPosition,
  buildConsolidatedCashPosition,
  type CashPositionCompanyInfo,
} from './cash-position';

function makeCompany(overrides: Partial<CashPositionCompanyInfo> = {}): CashPositionCompanyInfo {
  return {
    id: 'comp-a',
    code: 'ALPHA',
    legalName: 'Alpha Infra Pvt Ltd',
    status: 'active',
    ...overrides,
  };
}

function makeAccount(overrides: Partial<BankAccount> = {}): BankAccount {
  return {
    id: 'acc-1',
    companyId: 'comp-a',
    ledgerId: 'led-1',
    ledgerName: 'HDFC Current Account',
    accountType: 'bank',
    name: 'HDFC Current Account',
    bankName: 'HDFC Bank',
    accountNumber: '50200012345678',
    ifsc: 'HDFC0001234',
    branch: 'Pune',
    notes: '',
    active: true,
    openingBalancePaise: 10_000_000,
    currentBalancePaise: 10_000_000,
    lastTransactionDate: '2026-11-20',
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

describe('cash-position domain', () => {
  describe('buildCompanyCashPosition', () => {
    it('aggregates bank, cash, and petty cash totals and sorts active accounts neatly', () => {
      const company = makeCompany();
      const position = buildCompanyCashPosition({
        company,
        asAtDate: '2026-11-20',
        accounts: [
          makeAccount({
            id: 'petty-1',
            accountType: 'petty_cash',
            name: 'Site Petty Cash',
            currentBalancePaise: 500_000,
          }),
          makeAccount({
            id: 'cash-1',
            accountType: 'cash',
            name: 'Main Cash',
            currentBalancePaise: 1_500_000,
          }),
          makeAccount({
            id: 'bank-z',
            accountType: 'bank',
            name: 'SBI Project Account',
            currentBalancePaise: 2_500_000,
          }),
          makeAccount({
            id: 'bank-a',
            accountType: 'bank',
            name: 'HDFC Current Account',
            currentBalancePaise: 12_000_000,
          }),
          makeAccount({
            id: 'bank-inactive',
            accountType: 'bank',
            name: 'Closed Bank Account',
            active: false,
            currentBalancePaise: 99_999_999,
          }),
        ],
      });

      expect(position.asAtDate).toBe('2026-11-20');
      expect(position.inactiveAccountCount).toBe(1);
      expect(position.totals).toEqual({
        bankPaise: 14_500_000,
        cashPaise: 1_500_000,
        pettyCashPaise: 500_000,
        totalPaise: 16_500_000,
        accountCount: 4,
        bankCount: 2,
        cashCount: 1,
        pettyCashCount: 1,
      });
      expect(position.accounts.map((row) => row.name)).toEqual([
        'HDFC Current Account',
        'SBI Project Account',
        'Main Cash',
        'Site Petty Cash',
      ]);
      expect(position.accounts.every((row) => row.companyCode === 'ALPHA')).toBe(true);
    });

    it('preserves negative/overdrawn bank balances accurately', () => {
      const company = makeCompany();
      const position = buildCompanyCashPosition({
        company,
        asAtDate: '2026-11-20',
        accounts: [
          makeAccount({
            id: 'bank-od',
            accountType: 'bank',
            name: 'Axis Overdraft Account',
            currentBalancePaise: -3_500_000,
          }),
          makeAccount({
            id: 'cash-1',
            accountType: 'cash',
            name: 'Main Cash',
            currentBalancePaise: 1_000_000,
          }),
        ],
      });

      expect(position.totals.bankPaise).toBe(-3_500_000);
      expect(position.totals.cashPaise).toBe(1_000_000);
      expect(position.totals.totalPaise).toBe(-2_500_000);
    });
  });

  describe('buildConsolidatedCashPosition', () => {
    const compA = makeCompany({ id: 'comp-a', code: 'ALPHA', legalName: 'Alpha Infra Pvt Ltd' });
    const compB = makeCompany({ id: 'comp-b', code: 'BETA', legalName: 'Beta Builders Pvt Ltd' });
    const compInactive = makeCompany({
      id: 'comp-c',
      code: 'GAMMA',
      legalName: 'Gamma Dormant LLP',
      status: 'inactive',
    });

    const posA = buildCompanyCashPosition({
      company: compA,
      asAtDate: '2026-11-20',
      accounts: [
        makeAccount({
          id: 'a-bank',
          companyId: 'comp-a',
          accountType: 'bank',
          name: 'HDFC Alpha',
          currentBalancePaise: 10_000_000,
        }),
        makeAccount({
          id: 'a-cash',
          companyId: 'comp-a',
          accountType: 'cash',
          name: 'Cash Alpha',
          currentBalancePaise: 2_000_000,
        }),
        makeAccount({
          id: 'a-petty',
          companyId: 'comp-a',
          accountType: 'petty_cash',
          name: 'Petty Alpha',
          currentBalancePaise: 500_000,
        }),
      ],
    });

    const posB = buildCompanyCashPosition({
      company: compB,
      asAtDate: '2026-11-20',
      accounts: [
        makeAccount({
          id: 'b-bank',
          companyId: 'comp-b',
          accountType: 'bank',
          name: 'ICICI Beta (OD)',
          currentBalancePaise: -1_500_000,
        }),
        makeAccount({
          id: 'b-petty',
          companyId: 'comp-b',
          accountType: 'petty_cash',
          name: 'Petty Beta',
          currentBalancePaise: 800_000,
        }),
      ],
    });

    const posInactive = buildCompanyCashPosition({
      company: compInactive,
      asAtDate: '2026-11-20',
      accounts: [
        makeAccount({
          id: 'c-bank',
          companyId: 'comp-c',
          accountType: 'bank',
          name: 'Closed Co Bank',
          currentBalancePaise: 50_000_000,
        }),
      ],
    });

    it('consolidates all active companies and matches individual account sums', () => {
      const consolidated = buildConsolidatedCashPosition({
        companyPositions: [posB, posA, posInactive],
        asAtDate: '2026-11-20',
      });

      expect(consolidated.selectedCompanyIds).toEqual(['comp-a', 'comp-b']);
      expect(consolidated.availableCompanies.map((c) => c.id)).toEqual(['comp-a', 'comp-b']);
      expect(consolidated.companies.map((c) => c.companyCode)).toEqual(['ALPHA', 'BETA']);

      expect(consolidated.totals).toEqual({
        bankPaise: 8_500_000,
        cashPaise: 2_000_000,
        pettyCashPaise: 1_300_000,
        totalPaise: 11_800_000,
        accountCount: 5,
        bankCount: 2,
        cashCount: 1,
        pettyCashCount: 2,
      });

      const sumOfAccounts = consolidated.accounts.reduce(
        (acc, row) => acc + row.currentBalancePaise,
        0,
      );
      expect(sumOfAccounts).toBe(consolidated.totals.totalPaise);
    });

    it('filters consolidated balances when selectedCompanyIds subsets companies', () => {
      const subset = buildConsolidatedCashPosition({
        companyPositions: [posA, posB],
        selectedCompanyIds: ['comp-b'],
        asAtDate: '2026-11-20',
      });

      expect(subset.selectedCompanyIds).toEqual(['comp-b']);
      expect(subset.availableCompanies.map((c) => c.id)).toEqual(['comp-a', 'comp-b']);
      expect(subset.companies).toHaveLength(1);
      expect(subset.totals).toEqual({
        bankPaise: -1_500_000,
        cashPaise: 0,
        pettyCashPaise: 800_000,
        totalPaise: -700_000,
        accountCount: 2,
        bankCount: 1,
        cashCount: 0,
        pettyCashCount: 1,
      });
    });

    it('handles empty selection and optional includeInactiveCompanies flag', () => {
      const empty = buildConsolidatedCashPosition({
        companyPositions: [posA, posB],
        selectedCompanyIds: [],
        asAtDate: '2026-11-20',
      });
      expect(empty.companies).toEqual([]);
      expect(empty.accounts).toEqual([]);
      expect(empty.totals.totalPaise).toBe(0);
      expect(empty.availableCompanies.map((c) => c.id)).toEqual(['comp-a', 'comp-b']);

      const withInactive = buildConsolidatedCashPosition({
        companyPositions: [posA, posInactive],
        includeInactiveCompanies: true,
        asAtDate: '2026-11-20',
      });
      expect(withInactive.selectedCompanyIds).toEqual(['comp-a', 'comp-c']);
      expect(withInactive.totals.bankPaise).toBe(60_000_000);
      expect(withInactive.totals.totalPaise).toBe(62_500_000);
    });
  });
});
