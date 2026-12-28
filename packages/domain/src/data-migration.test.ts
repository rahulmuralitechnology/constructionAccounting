import { describe, expect, it } from 'vitest';
import { CONSTRUCTION_CHART_TEMPLATE, PRIMARY_GROUPS } from './chart';
import {
  buildMigrationReconciliation,
  buildMigrationTemplate,
  exportMigrationReconciliation,
  normalizeTallyGroupAlias,
  parseAndValidateDataMigration,
  type MigrationCompanyContext,
} from './data-migration';
import type { FinancialYear } from './financial-year';
import { LEDGER_NATURES } from './ledger';
import type { TrialBalance } from './opening-balance';
import { decodeUtf8, encodeUtf8 } from './spreadsheet';

function sampleContext(): MigrationCompanyContext {
  const ledgerGroups: MigrationCompanyContext['ledgerGroups'][number][] = [];
  let idx = 1;
  for (const { value: nature } of LEDGER_NATURES) {
    ledgerGroups.push({
      id: `grp-${idx++}`,
      name: PRIMARY_GROUPS[nature],
      nature,
      isPrimary: true,
    });
    const addLeaves = (groups: (typeof CONSTRUCTION_CHART_TEMPLATE)[typeof nature]) => {
      for (const g of groups) {
        ledgerGroups.push({
          id: `grp-${idx++}`,
          name: g.name,
          nature,
          isPrimary: false,
        });
        if (g.children) addLeaves(g.children);
      }
    };
    addLeaves(CONSTRUCTION_CHART_TEMPLATE[nature]);
  }
  return {
    financialYear: {
      id: 'fy-2025',
      label: 'FY 2025-26',
      startDate: '2025-04-01',
      endDate: '2026-03-31',
      status: 'open',
    },
    openPeriods: [
      { id: 'p-apr', startDate: '2025-04-01', endDate: '2025-04-30', status: 'open' },
      { id: 'p-may', startDate: '2025-05-01', endDate: '2025-05-31', status: 'open' },
    ],
    ledgerGroups,
    existingLedgers: [{ id: 'led-cash', name: 'Cash', nature: 'asset', groupName: 'Cash-in-Hand' }],
    existingParties: [],
    existingProjects: [],
    taxCodes: [{ id: 'tc-18', code: 'GST18', name: 'GST 18%', active: true }],
    tdsSections: [{ section: '194C', active: true }],
    companyPeople: [],
  };
}

describe('Data migration domain (F8.03)', () => {
  it('[NFR-002] [evidence:unit_test] normalizes Tally Ledger Group aliases to LedgerWorks COA groups', () => {
    expect(normalizeTallyGroupAlias('Capital Account')).toBe('Share Capital');
    expect(normalizeTallyGroupAlias('Duties & Taxes')).toBe('Duties and Taxes');
    expect(normalizeTallyGroupAlias('Sales Accounts')).toBe('Contract Revenue');
    expect(normalizeTallyGroupAlias('Purchase Accounts')).toBe('Materials Consumed');
  });

  it('parses and validates the Excel migration workbook sample including SourceTotals', () => {
    const template = buildMigrationTemplate('excel_workbook', {
      companyCode: 'MIG',
      voucherDate: '2025-04-15',
    });
    const preview = parseAndValidateDataMigration({
      format: 'excel_workbook',
      fileName: template.filename,
      bytes: template.bytes,
      context: sampleContext(),
    });

    expect(preview.valid).toBe(true);
    expect(preview.issues).toEqual([]);
    expect(preview.summary.newLedgersCount).toBe(5);
    expect(preview.summary.newPartiesCount).toBe(2);
    expect(preview.summary.newProjectsCount).toBe(1);
    expect(preview.summary.openingRowsCount).toBe(4);
    expect(preview.summary.vouchersCount).toBe(2);
    expect(preview.summary.openingDebitPaise).toBe(130_000_000);
    expect(preview.summary.openingCreditPaise).toBe(130_000_000);
    expect(preview.summary.periodDebitPaise).toBe(27_500_000);
    expect(preview.summary.closingDebitPaise).toBe(preview.summary.closingCreditPaise);
    expect(preview.summary.closingDebitPaise).toBe(142_500_000);
  });

  it('parses and validates a Tally XML export with signed opening balances and vouchers', () => {
    const sample = buildMigrationTemplate('tally_xml', {
      companyCode: 'TLY',
      voucherDate: '2025-04-15',
    });
    const preview = parseAndValidateDataMigration({
      format: 'tally_xml',
      fileName: sample.filename,
      bytes: sample.bytes,
      context: sampleContext(),
    });

    expect(preview.issues).toEqual([]);
    expect(preview.valid).toBe(true);
    expect(preview.summary.newLedgersCount).toBe(5);
    expect(preview.summary.newPartiesCount).toBe(2);
    expect(preview.summary.newProjectsCount).toBe(1);
    expect(preview.summary.openingRowsCount).toBe(4);
    expect(preview.summary.vouchersCount).toBe(2);
    expect(preview.summary.openingDebitPaise).toBe(160_000_000);
    expect(preview.summary.openingCreditPaise).toBe(160_000_000);
    expect(preview.summary.periodDebitPaise).toBe(43_000_000);
    expect(preview.summary.closingDebitPaise).toBe(preview.summary.closingCreditPaise);
  });

  it('detects out-of-balance opening balances and internal source mismatch errors', () => {
    const xml = `<ENVELOPE><BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE>
      <LEDGER NAME="Cash"><PARENT>Cash-in-Hand</PARENT><OPENINGBALANCE>-1000.00</OPENINGBALANCE></LEDGER>
      <LEDGER NAME="Legacy Owners Capital"><PARENT>Capital Account</PARENT><OPENINGBALANCE>500.00</OPENINGBALANCE></LEDGER>
    </TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>`;
    const preview = parseAndValidateDataMigration({
      format: 'tally_xml',
      fileName: 'broken.xml',
      bytes: encodeUtf8(xml),
      context: sampleContext(),
    });

    expect(preview.valid).toBe(false);
    expect(preview.issues.some((i) => i.section === 'opening_balance')).toBe(true);
  });

  it('builds a zero-variance reconciliation report when Target Trial Balance matches source totals and exports CSV/XLSX', () => {
    const template = buildMigrationTemplate('tally_xml', {
      companyCode: 'REC',
      voucherDate: '2025-04-15',
    });
    const preview = parseAndValidateDataMigration({
      format: 'tally_xml',
      fileName: template.filename,
      bytes: template.bytes,
      context: sampleContext(),
    });
    expect(preview.issues).toEqual([]);
    expect(preview.valid).toBe(true);

    const fy: FinancialYear = {
      id: 'fy-2025',
      companyId: 'comp-1',
      label: 'FY 2025-26',
      startDate: '2025-04-01',
      endDate: '2026-03-31',
      status: 'open',
      closedBy: null,
      closedAt: null,
      closingVoucher: null,
      periods: [],
      createdAt: '2025-04-01T00:00:00.000Z',
    };
    const tb: TrialBalance = {
      year: fy,
      period: null,
      from: fy.startDate,
      to: fy.endDate,
      rows: preview.summary.ledgerTotals.map((l, idx) => ({
        ledgerId: `led-${idx}`,
        ledgerName: l.ledgerName,
        groupName: l.groupName,
        nature: l.nature,
        openingPaise: l.openingPaise,
        debitPaise: l.periodDebitPaise,
        creditPaise: l.periodCreditPaise,
        closingPaise: l.closingPaise,
      })),
    };

    const report = buildMigrationReconciliation({
      batchId: 'batch-1',
      companyId: 'comp-1',
      financialYearId: fy.id,
      financialYearLabel: fy.label,
      sourceFormat: 'tally_xml',
      sourceFileName: template.filename,
      committedAt: '2026-11-21T00:00:00.000Z',
      sourceSummary: preview.summary,
      trialBalance: tb,
    });

    expect(report.reconciled).toBe(true);
    expect(report.mismatchedCount).toBe(0);
    expect(report.totalVariancePaise).toBe(0);
    expect(report.targetClosingDebitPaise).toBe(report.sourceClosingDebitPaise);
    expect(report.targetClosingCreditPaise).toBe(report.sourceClosingCreditPaise);

    const csv = exportMigrationReconciliation(report, 'csv');
    expect(decodeUtf8(csv.bytes)).toContain('RECONCILED');
    const xlsx = exportMigrationReconciliation(report, 'xlsx');
    expect(xlsx.bytes.length).toBeGreaterThan(200);
  });
});
