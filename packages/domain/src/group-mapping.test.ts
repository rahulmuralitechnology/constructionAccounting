import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GROUP_REPORT_LINES,
  checkConsolidationReadiness,
  expectedStatementForNature,
  nextSortOrderForNature,
  validateGroupReportLineInput,
  validateLedgerMappings,
  type GroupCompanySummary,
  type GroupLedgerInfo,
  type GroupReportLine,
} from './group-mapping';

const defaultLines: GroupReportLine[] = DEFAULT_GROUP_REPORT_LINES.map((spec, index) => ({
  ...spec,
  id: `line-${index + 1}`,
  active: true,
}));

const lineByCode = (code: string) => defaultLines.find((line) => line.code === code)!;

describe('group-mapping domain', () => {
  it('derives the expected statement for every ledger nature', () => {
    expect(expectedStatementForNature('income')).toBe('pnl');
    expect(expectedStatementForNature('expense')).toBe('pnl');
    expect(expectedStatementForNature('asset')).toBe('balance_sheet');
    expect(expectedStatementForNature('liability')).toBe('balance_sheet');
    expect(expectedStatementForNature('equity')).toBe('balance_sheet');
  });

  it('includes canonical construction lines across all 5 natures with inter-company flags', () => {
    const natures = new Set(DEFAULT_GROUP_REPORT_LINES.map((line) => line.nature));
    expect(natures).toEqual(new Set(['asset', 'liability', 'equity', 'income', 'expense']));

    const icLines = DEFAULT_GROUP_REPORT_LINES.filter((line) => line.isIntercompany);
    expect(icLines.map((line) => line.name)).toEqual([
      'Inter-company Receivables',
      'Inter-company Payables',
      'Inter-company Income / Recoveries',
      'Inter-company Expenses / Charges',
    ]);

    for (const line of DEFAULT_GROUP_REPORT_LINES) {
      expect(line.statement).toBe(expectedStatementForNature(line.nature));
    }
  });

  it('validates custom group report line inputs and rejects nature-statement mismatches', () => {
    expect(
      validateGroupReportLineInput({
        code: ' grp-exp-site ',
        name: 'Site Consumables',
        nature: 'expense',
        statement: 'pnl',
      }),
    ).toEqual({});

    expect(
      validateGroupReportLineInput({
        code: 'GRP-EXP-SITE',
        name: 'Site Consumables',
        nature: 'expense',
        statement: 'balance_sheet',
      }),
    ).toEqual({
      statement: 'Expense lines must belong to Profit & Loss.',
    });

    expect(
      validateGroupReportLineInput({
        code: 'GRP-AST-SITE',
        name: 'Site Machinery',
        nature: 'asset',
        statement: 'pnl',
      }),
    ).toEqual({
      statement: 'Asset lines must belong to Balance Sheet.',
    });

    const invalidFields = validateGroupReportLineInput({
      code: '!',
      name: '   ',
      nature: 'invalid',
      sortOrder: -5,
    });
    expect(invalidFields.code).toBeDefined();
    expect(invalidFields.name).toBeDefined();
    expect(invalidFields.nature).toBeDefined();
    expect(invalidFields.sortOrder).toBeDefined();
  });

  it('computes the next sort order within a nature', () => {
    expect(nextSortOrderForNature('expense', defaultLines)).toBe(560);
    expect(nextSortOrderForNature('asset', [])).toBe(100);
  });

  it('rejects mappings across companies or with mismatched ledger nature', () => {
    const ledgersByCompany = new Map<string, GroupLedgerInfo[]>([
      [
        'comp-a',
        [
          { id: 'led-a1', name: 'HDFC Bank', nature: 'asset' },
          { id: 'led-a2', name: 'Cement Purchases', nature: 'expense' },
        ],
      ],
    ]);

    const assetToIncome = validateLedgerMappings({
      ledgersByCompany,
      mappings: [
        {
          companyId: 'comp-a',
          ledgerId: 'led-a1',
          groupLineId: lineByCode('GRP-INC-CONT').id,
        },
      ],
      groupLines: defaultLines,
    });
    expect(assetToIncome.valid).toBe(false);
    expect(assetToIncome.errors[0]?.code).toBe('VALIDATION_FAILED');
    expect(assetToIncome.errors[0]?.message).toContain('asset ledger "HDFC Bank"');
    expect(assetToIncome.errors[0]?.message).toContain('income group line');

    const foreignLedger = validateLedgerMappings({
      ledgersByCompany,
      mappings: [
        {
          companyId: 'comp-a',
          ledgerId: 'led-b1',
          groupLineId: lineByCode('GRP-AST-CASH').id,
        },
      ],
      groupLines: defaultLines,
    });
    expect(foreignLedger.valid).toBe(false);
    expect(foreignLedger.errors[0]?.message).toContain('does not belong');

    const inactiveLine: GroupReportLine = {
      ...lineByCode('GRP-EXP-MAT'),
      id: 'inactive-line',
      active: false,
    };
    const inactiveResult = validateLedgerMappings({
      ledgersByCompany,
      mappings: [{ companyId: 'comp-a', ledgerId: 'led-a2', groupLineId: 'inactive-line' }],
      groupLines: [...defaultLines, inactiveLine],
    });
    expect(inactiveResult.valid).toBe(false);
    expect(inactiveResult.errors[0]?.code).toBe('CONFLICT');

    const validResult = validateLedgerMappings({
      ledgersByCompany,
      mappings: [
        { companyId: 'comp-a', ledgerId: 'led-a1', groupLineId: lineByCode('GRP-AST-CASH').id },
        { companyId: 'comp-a', ledgerId: 'led-a2', groupLineId: null },
      ],
      groupLines: defaultLines,
    });
    expect(validResult).toEqual({ valid: true, errors: [] });
  });

  it('blocks consolidation when any ledger in selected companies is unmapped and ignores unselected companies', () => {
    const companyA: GroupCompanySummary = {
      id: 'comp-a',
      code: 'CMPA',
      legalName: 'Alpha Infra Pvt Ltd',
      status: 'active',
    };
    const companyB: GroupCompanySummary = {
      id: 'comp-b',
      code: 'CMPB',
      legalName: 'Beta Builders Pvt Ltd',
      status: 'active',
    };
    const companyC: GroupCompanySummary = {
      id: 'comp-c',
      code: 'CMPC',
      legalName: 'Gamma Unselected Ltd',
      status: 'active',
    };

    const ledgersByCompany = new Map<string, GroupLedgerInfo[]>([
      [
        'comp-a',
        [
          { id: 'a-bank', name: 'Bank A', nature: 'asset', groupName: 'Bank Accounts' },
          {
            id: 'a-sub',
            name: 'Subcontractor Payable',
            nature: 'liability',
            groupName: 'Sundry Creditors',
          },
        ],
      ],
      [
        'comp-b',
        [
          {
            id: 'b-rev',
            name: 'Contract Revenue',
            nature: 'income',
            groupName: 'Contract Revenue',
          },
          {
            id: 'b-misc',
            name: 'Site Miscellaneous',
            nature: 'expense',
            groupName: 'Site Expenses',
          },
        ],
      ],
      [
        'comp-c',
        [
          {
            id: 'c-unmapped',
            name: 'Unrelated Ledger',
            nature: 'asset',
            groupName: 'Current Assets',
          },
        ],
      ],
    ]);

    const initialMappings = [
      { companyId: 'comp-a', ledgerId: 'a-bank', groupLineId: lineByCode('GRP-AST-CASH').id },
      { companyId: 'comp-b', ledgerId: 'b-rev', groupLineId: lineByCode('GRP-INC-CONT').id },
    ];

    const blocked = checkConsolidationReadiness({
      companies: [companyA, companyB],
      ledgersByCompany,
      mappings: initialMappings,
      groupLines: defaultLines,
    });

    expect(blocked.ready).toBe(false);
    expect(blocked.totalLedgers).toBe(4);
    expect(blocked.mappedCount).toBe(2);
    expect(blocked.unmappedCount).toBe(2);
    expect(blocked.unmappedLedgers).toEqual([
      {
        companyId: 'comp-a',
        companyCode: 'CMPA',
        companyName: 'Alpha Infra Pvt Ltd',
        ledgerId: 'a-sub',
        ledgerName: 'Subcontractor Payable',
        nature: 'liability',
        groupName: 'Sundry Creditors',
      },
      {
        companyId: 'comp-b',
        companyCode: 'CMPB',
        companyName: 'Beta Builders Pvt Ltd',
        ledgerId: 'b-misc',
        ledgerName: 'Site Miscellaneous',
        nature: 'expense',
        groupName: 'Site Expenses',
      },
    ]);

    // Mapping both remaining ledgers across A & B clears the block even though Company C has an unmapped ledger.
    const fixed = checkConsolidationReadiness({
      companies: [companyA, companyB],
      ledgersByCompany,
      mappings: [
        ...initialMappings,
        { companyId: 'comp-a', ledgerId: 'a-sub', groupLineId: lineByCode('GRP-LIB-AP').id },
        { companyId: 'comp-b', ledgerId: 'b-misc', groupLineId: lineByCode('GRP-EXP-OPS').id },
      ],
      groupLines: defaultLines,
    });

    expect(fixed.ready).toBe(true);
    expect(fixed.totalLedgers).toBe(4);
    expect(fixed.mappedCount).toBe(4);
    expect(fixed.unmappedCount).toBe(0);
    expect(fixed.unmappedLedgers).toEqual([]);

    // Including Company C re-triggers the block for Company C's unmapped ledger.
    const withC = checkConsolidationReadiness({
      companies: [companyA, companyB, companyC],
      ledgersByCompany,
      mappings: [
        ...initialMappings,
        { companyId: 'comp-a', ledgerId: 'a-sub', groupLineId: lineByCode('GRP-LIB-AP').id },
        { companyId: 'comp-b', ledgerId: 'b-misc', groupLineId: lineByCode('GRP-EXP-OPS').id },
      ],
      groupLines: defaultLines,
    });
    expect(withC.ready).toBe(false);
    expect(withC.unmappedLedgers.map((item) => item.ledgerId)).toEqual(['c-unmapped']);
  });
});
