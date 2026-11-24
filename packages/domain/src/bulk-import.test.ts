import { describe, expect, it } from 'vitest';
import {
  BULK_IMPORT_KINDS,
  BULK_IMPORT_TEMPLATE_HEADERS,
  buildBulkImportTemplate,
  parseAndValidateBulkImport,
  type BulkImportLedgerContext,
  type BulkImportOpeningBalanceContext,
  type BulkImportPartyContext,
  type BulkImportProjectContext,
} from './bulk-import';
import { buildXlsx, decodeUtf8, parseCsv, parseXlsx } from './spreadsheet';

const partyContext: BulkImportPartyContext = {
  kind: 'parties',
  existingPartyCodes: ['EXISTING-1'],
  taxCodes: [
    { id: 'tc-gst18', code: 'GST18', name: 'GST 18%', active: true },
    { id: 'tc-old', code: 'OLDGST', name: 'Old GST', active: false },
  ],
  tdsSections: [
    { section: '194C', active: true },
    { section: '194H', active: false },
  ],
};

const ledgerContext: BulkImportLedgerContext = {
  kind: 'ledgers',
  existingLedgerNames: ['Site Cash'],
  ledgerGroups: [
    { id: 'grp-assets', name: 'Assets', nature: 'asset', isPrimary: true },
    { id: 'grp-bank', name: 'Bank Accounts', nature: 'asset', isPrimary: false },
    { id: 'grp-exp', name: 'Expenses', nature: 'expense', isPrimary: true },
    { id: 'grp-mat', name: 'Materials Consumed', nature: 'expense', isPrimary: false },
    { id: 'grp-cap', name: 'Share Capital', nature: 'equity', isPrimary: false },
  ],
  taxCodes: [{ id: 'tc-gst18', code: 'GST18', name: 'GST 18%', active: true }],
};

const openingContext: BulkImportOpeningBalanceContext = {
  kind: 'opening_balances',
  openingYear: {
    id: 'fy-26-27',
    label: 'FY 2026-27',
    startDate: '2026-04-01',
    status: 'open',
  },
  ledgers: [
    { id: 'ldg-cash', name: 'Cash in Hand', requiredDimensions: [] },
    { id: 'ldg-cap', name: 'Share Capital', requiredDimensions: [] },
    { id: 'ldg-mat', name: 'Materials Consumed', requiredDimensions: ['project'] },
  ],
  projects: [{ id: 'prj-1', code: 'PRJ-01', name: 'Metro Tower' }],
};

const projectContext: BulkImportProjectContext = {
  kind: 'projects',
  existingProjectCodes: ['PRJ-OLD'],
  parties: [
    { id: 'p-cust', code: 'CUS-01', name: 'Metro Corp', type: 'customer', active: true },
    { id: 'p-sup', code: 'SUP-01', name: 'Cement Co', type: 'supplier', active: true },
    { id: 'p-inact', code: 'CUS-INACT', name: 'Old Client', type: 'customer', active: false },
  ],
  companyPeople: [
    { userId: 'u-pm', email: 'pm@builder.example', displayName: 'Project Manager' },
  ],
};

describe('bulk import templates', () => {
  it('generates valid CSV and multi-sheet XLSX templates with Instructions sheet for every kind', () => {
    for (const kind of BULK_IMPORT_KINDS) {
      const csvFile = buildBulkImportTemplate(kind, 'csv');
      expect(csvFile.filename).toMatch(/\.csv$/);
      const csvRows = parseCsv(decodeUtf8(csvFile.bytes));
      expect(csvRows[0]).toEqual([...BULK_IMPORT_TEMPLATE_HEADERS[kind]]);
      expect(csvRows.length).toBeGreaterThanOrEqual(2);

      const xlsxFile = buildBulkImportTemplate(kind, 'xlsx', { companyCode: 'LWC' });
      expect(xlsxFile.filename).toContain('lwc-');
      expect(xlsxFile.filename).toMatch(/\.xlsx$/);
      const workbook = parseXlsx(xlsxFile.bytes);
      expect(workbook.sheets.length).toBe(2);
      expect(workbook.sheets[1]!.name).toBe('Instructions');
      expect(workbook.sheets[0]!.rows[0]).toEqual([...BULK_IMPORT_TEMPLATE_HEADERS[kind]]);
      expect(workbook.sheets[0]!.rows.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('round-trips the generated parties and projects XLSX templates as 100% valid data', () => {
    const partyWorkbook = parseXlsx(buildBulkImportTemplate('parties', 'xlsx').bytes);
    const partyPreview = parseAndValidateBulkImport(
      'parties',
      partyWorkbook.sheets[0]!.rows,
      partyContext,
    );
    expect(partyPreview.valid).toBe(true);
    expect(partyPreview.validCount).toBe(2);
    expect(partyPreview.errorCount).toBe(0);

    const projectWorkbook = parseXlsx(buildBulkImportTemplate('projects', 'xlsx').bytes);
    const projectPreview = parseAndValidateBulkImport(
      'projects',
      projectWorkbook.sheets[0]!.rows,
      projectContext,
    );
    expect(projectPreview.valid).toBe(true);
    expect(projectPreview.validCount).toBe(1);
    expect(projectPreview.errorCount).toBe(0);
  });
});

describe('bulk import validation', () => {
  it('rejects empty files and missing required headers', () => {
    const empty = parseAndValidateBulkImport('parties', [], partyContext);
    expect(empty.valid).toBe(false);
    expect(empty.summaryErrors[0]).toMatch(/empty/i);

    const missingHeaders = parseAndValidateBulkImport(
      'parties',
      [['wrong_col', 'name'], ['P1', 'Test']],
      partyContext,
    );
    expect(missingHeaders.valid).toBe(false);
    expect(missingHeaders.summaryErrors[0]).toContain('code');
    expect(missingHeaders.summaryErrors[0]).toContain('type');
  });

  it('validates parties including GSTIN checksum, PAN/state match, tax code, TDS section, and duplicates', () => {
    const rows = [
      [...BULK_IMPORT_TEMPLATE_HEADERS.parties],
      [
        'sup-new',
        'Apex Builders',
        'supplier',
        'Amit Shah',
        '+91 9820011223',
        'APX@EXAMPLE.COM',
        'Pune',
        '7', // Single-digit Delhi code padded to 07? Wait: GSTIN below is 27, so test 27 on clean row
        '411001',
        'aapfu0939f',
        '27aapfu0939f1zv',
        '30',
        '2,50,000.50',
        'gst18',
        '194c',
        'TRUE',
      ],
      [
        'EXISTING-1',
        '',
        'vendor_unknown',
        '',
        '',
        'bad-email',
        '',
        '99',
        '123',
        'BADPAN',
        '27AAPFU0939F1ZW',
        '-5',
        '-100',
        'OLDGST',
        '194H',
        'maybe',
      ],
      [
        'SUP-NEW',
        'Duplicate Code',
        'customer',
        '',
        '',
        '',
        '',
        '27',
        '411001',
        '',
        '',
        '',
        '',
        'MISSINGTC',
        'BADTDS',
        'FALSE',
      ],
    ];
    // Fix row 1 state_code to 27 so row 1 is cleanly valid
    rows[1]![7] = '27';

    const result = parseAndValidateBulkImport('parties', rows, partyContext);
    expect(result.valid).toBe(false);
    expect(result.totalRows).toBe(3);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(2);

    const r1 = result.rows[0]!;
    expect(r1.rowNumber).toBe(2);
    expect(r1.status).toBe('valid');
    expect(r1.normalized?.input.code).toBe('SUP-NEW');
    expect(r1.normalized?.input.creditLimitPaise).toBe(25_000_050);
    expect(r1.normalized?.input.defaultTaxCodeId).toBe('tc-gst18');
    expect(r1.normalized?.input.defaultTdsSection).toBe('194C');

    const r2 = result.rows[1]!;
    expect(r2.rowNumber).toBe(3);
    expect(r2.status).toBe('error');
    const r2Cols = r2.errors.map((e) => e.column);
    expect(r2Cols).toEqual(
      expect.arrayContaining([
        'code',
        'name',
        'type',
        'email',
        'state_code',
        'pincode',
        'pan',
        'gstin',
        'payment_terms_days',
        'credit_limit',
        'default_tax_code',
        'default_tds_section',
        'active',
      ]),
    );

    const r3 = result.rows[2]!;
    expect(r3.rowNumber).toBe(4);
    expect(r3.errors.some((e) => e.column === 'code' && /Duplicate party code/i.test(e.message))).toBe(
      true,
    );
    expect(r3.errors.some((e) => e.column === 'default_tax_code')).toBe(true);
    expect(r3.errors.some((e) => e.column === 'default_tds_section')).toBe(true);

    const errCsv = parseCsv(result.downloadableErrorCsv);
    expect(errCsv[0]!.slice(0, 3)).toEqual(['row_number', 'status', 'errors']);
    expect(errCsv.length).toBe(3); // header + 2 error rows
  });

  it('pads single-digit numeric Indian state codes from Excel cells (e.g. 7 -> 07 Delhi)', () => {
    const bytes = buildXlsx([
      [...BULK_IMPORT_TEMPLATE_HEADERS.parties],
      ['DEL-01', 'Delhi Traders', 'customer', '', '', '', '', 7, '110001', '', '', '', '', '', '', 'TRUE'],
    ]);
    const parsed = parseXlsx(bytes);
    const result = parseAndValidateBulkImport('parties', parsed.sheets[0]!.rows, partyContext);
    expect(result.valid).toBe(true);
    expect(result.rows[0]!.normalized?.input.stateCode).toBe('07');
  });

  it('validates ledgers including group matching, nature fallback, dimensions, costCategory, and case-insensitive duplicates', () => {
    const rows = [
      [...BULK_IMPORT_TEMPLATE_HEADERS.ledgers],
      ['Steel Reinforcement', 'materials consumed', '', 'project, site', 'material', 'GST18'],
      ['Primary Asset Fallback', '', 'asset', '', '', ''],
      ['Site Cash', 'Bank Accounts', 'asset', '', '', ''], // already in DB
      ['Bad Ledger', 'Unknown Group', 'expense', 'bad_dim', 'material', ''],
      ['Non Expense Cost Cat', 'Bank Accounts', 'expense', '', 'labour', ''], // nature mismatch + cost category on asset
      ['steel reinforcement', 'Materials Consumed', 'expense', '', '', ''], // duplicate in file
    ];

    const result = parseAndValidateBulkImport('ledgers', rows, ledgerContext);
    expect(result.valid).toBe(false);
    expect(result.validCount).toBe(2);
    expect(result.errorCount).toBe(4);

    expect(result.rows[0]!.normalized).toMatchObject({
      name: 'Steel Reinforcement',
      groupId: 'grp-mat',
      nature: 'expense',
      requiredDimensions: ['project', 'site'],
      costCategory: 'material',
      defaultTaxCodeId: 'tc-gst18',
    });
    expect(result.rows[1]!.normalized).toMatchObject({
      groupId: 'grp-assets',
      nature: 'asset',
    });
    expect(result.rows[2]!.errors[0]!.message).toMatch(/already exists/i);
    expect(result.rows[3]!.errors.map((e) => e.column)).toEqual(
      expect.arrayContaining(['group_name', 'required_dimensions']),
    );
    expect(result.rows[4]!.errors.map((e) => e.column)).toEqual(
      expect.arrayContaining(['nature', 'cost_category']),
    );
    expect(result.rows[5]!.errors[0]!.message).toMatch(/Duplicate ledger name/i);
  });

  it('validates opening balances including required project dimension, one-side positive, duplicates, and balanced totals', () => {
    const unbalanced = parseAndValidateBulkImport(
      'opening_balances',
      [
        ['ledger_name', 'project_code', 'debit', 'credit'],
        ['Cash in Hand', '', '100000.00', '0.00'],
        ['Share Capital', '', '0.00', '80000.00'],
      ],
      openingContext,
    );
    expect(unbalanced.valid).toBe(false);
    expect(unbalanced.summaryErrors[0]).toMatch(/must be equal/i);
    expect(unbalanced.summaryErrors[0]).toContain('20,000.00');
    expect(unbalanced.downloadableErrorCsv).toContain('Batch');

    const rowErrors = parseAndValidateBulkImport(
      'opening_balances',
      [
        ['ledger_name', 'project_code', 'debit', 'credit'],
        ['Materials Consumed', '', '5000', ''], // missing required project
        ['Cash in Hand', 'NO-PRJ', '0', '0'], // unknown project + both 0
        ['Share Capital', '', '100', '200'], // both positive
        ['Unknown Ledger', '', '100', ''],
        ['Materials Consumed', '', '200', ''], // duplicate pair
      ],
      openingContext,
    );
    expect(rowErrors.valid).toBe(false);
    expect(rowErrors.errorCount).toBe(5);
    expect(rowErrors.rows[0]!.errors[0]!.column).toBe('project_code');
    expect(rowErrors.rows[1]!.errors.map((e) => e.column)).toEqual(
      expect.arrayContaining(['project_code', 'debit']),
    );
    expect(rowErrors.rows[2]!.errors[0]!.column).toBe('debit');
    expect(rowErrors.rows[3]!.errors[0]!.column).toBe('ledger_name');

    const balanced = parseAndValidateBulkImport(
      'opening_balances',
      [
        ['ledger_name', 'project_code', 'debit', 'credit'],
        ['cash in hand', '', '1,00,000.00', '0.00'],
        ['Materials Consumed', 'prj-01', '25000.00', ''],
        ['Share Capital', '', '0.00', '125000.00'],
      ],
      openingContext,
    );
    expect(balanced.valid).toBe(true);
    expect(balanced.validCount).toBe(3);
    expect(balanced.rows[1]!.normalized).toMatchObject({
      ledgerId: 'ldg-mat',
      projectId: 'prj-1',
      debitPaise: 2_500_000,
      creditPaise: 0,
    });

    const closedFy = parseAndValidateBulkImport(
      'opening_balances',
      [
        ['ledger_name', 'project_code', 'debit', 'credit'],
        ['Cash in Hand', '', '100.00', '0.00'],
        ['Share Capital', '', '0.00', '100.00'],
      ],
      {
        ...openingContext,
        openingYear: { ...openingContext.openingYear!, status: 'closed' },
      },
    );
    expect(closedFy.valid).toBe(false);
    expect(closedFy.summaryErrors[0]).toMatch(/closed/i);
  });

  it('validates projects including client_code, manager_email, dates, status, budgets, and duplicates', () => {
    const rows = [
      [...BULK_IMPORT_TEMPLATE_HEADERS.projects],
      [
        'prj-new-1',
        'Expressway Flyover',
        'cus-01',
        'Mumbai',
        'PM@BUILDER.EXAMPLE',
        '15000000.00',
        '2026-05-01',
        '2027-04-30',
        'on_hold',
        '2000000',
        '3000000',
        '4000000',
        '1000000',
        '250000',
        '250000',
        'Flyover Phase 1',
      ],
      [
        'PRJ-OLD',
        '',
        'SUP-01', // supplier cannot be client
        '',
        'nobody@example.com',
        '-50',
        '2026-10-10',
        '2026-10-01',
        'archived',
        '-10',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      [
        'PRJ-NEW-1',
        'Duplicate Code Project',
        'CUS-INACT',
        '',
        '',
        '',
        '',
        '',
        'active',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ],
    ];

    const result = parseAndValidateBulkImport('projects', rows, projectContext);
    expect(result.valid).toBe(false);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(2);

    expect(result.rows[0]!.normalized).toMatchObject({
      code: 'PRJ-NEW-1',
      clientId: 'p-cust',
      managerUserId: 'u-pm',
      status: 'on_hold',
      contractValuePaise: 1_500_000_000,
    });
    expect(result.rows[0]!.normalized?.budgets.labour).toBe(200_000_000);

    expect(result.rows[1]!.errors.map((e) => e.column)).toEqual(
      expect.arrayContaining([
        'code',
        'name',
        'client_code',
        'manager_email',
        'contract_value',
        'end_date',
        'status',
        'budget_labour',
      ]),
    );

    expect(result.rows[2]!.errors.map((e) => e.column)).toEqual(
      expect.arrayContaining(['code', 'client_code']),
    );
  });
});
