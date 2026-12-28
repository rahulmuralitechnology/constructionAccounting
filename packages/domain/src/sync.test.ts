import { describe, expect, it } from 'vitest';
import {
  attachOfflineVoucherPartyBalances,
  attachmentRetryDelayMs,
  buildOfflineAgeingReport,
  buildOfflineBillSummaries,
  buildOfflineInvoiceSummaries,
  buildOfflineLedgers,
  buildOfflineLedgerStatement,
  buildOfflineOpenBills,
  buildOfflinePartyLedger,
  buildOfflinePayables,
  buildOfflineProjectProfitability,
  buildOfflineProjects,
  buildOfflineTrialBalance,
  buildOfflineVoucherSummaries,
  classifySyncRejection,
  countUnsyncedPostedByCompany,
  formatUnsyncedReportMessage,
  generateOfflineId,
  isBillInProjectScope,
  isInvoiceInProjectScope,
  isSyncCommandType,
  isSyncEntityCollection,
  isVoucherDirectlyInProjectScope,
  scopeCompanyDataToProjects,
  SYNC_COMMAND_TYPES,
  SYNC_ENTITY_COLLECTIONS,
  syncCommandEntityType,
  syncCommandPermission,
  type SyncCompanyData,
} from './sync';

function sampleCompanyData(): SyncCompanyData {
  return {
    summary: {
      id: 'comp-1',
      code: 'APEX',
      legalName: 'Apex Civil Builders Pvt Ltd',
      status: 'active',
      role: 'accountant',
    },
    profile: {
      id: 'comp-1',
      code: 'APEX',
      legalName: 'Apex Civil Builders Pvt Ltd',
      tradeName: 'Apex Builders',
      entityType: 'private_limited',
      addressLine1: '12 MG Road',
      addressLine2: '',
      city: 'Bengaluru',
      stateCode: '29',
      pincode: '560001',
      pan: 'AABCA1234D',
      gstin: '29AABCA1234D1Z5',
      cin: '',
      tan: '',
      contactName: 'Ramesh Rao',
      contactEmail: 'accounts@apex.example',
      contactPhone: '9876543210',
      currency: 'INR',
      fyStartMonth: 4,
      status: 'active',
      createdAt: '2026-04-01T00:00:00.000Z',
      updatedAt: '2026-04-01T00:00:00.000Z',
    },
    assignedProjectIds: null,
    ledgerGroups: [
      {
        id: 'grp-exp',
        companyId: 'comp-1',
        name: 'Direct Expenses',
        nature: 'expense',
        parentId: null,
        isPrimary: true,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'grp-lia',
        companyId: 'comp-1',
        name: 'Current Liabilities',
        nature: 'liability',
        parentId: null,
        isPrimary: true,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'grp-ast',
        companyId: 'comp-1',
        name: 'Current Assets',
        nature: 'asset',
        parentId: null,
        isPrimary: true,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'grp-inc',
        companyId: 'comp-1',
        name: 'Direct Income',
        nature: 'income',
        parentId: null,
        isPrimary: true,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    ],
    ledgers: [
      {
        id: 'led-cement',
        companyId: 'comp-1',
        name: 'Cement & Aggregates',
        groupId: 'grp-exp',
        nature: 'expense',
        balancePaise: 0,
        requiredDimensions: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'led-ap',
        companyId: 'comp-1',
        name: 'Trade Payables',
        groupId: 'grp-lia',
        nature: 'liability',
        balancePaise: 0,
        requiredDimensions: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'led-ar',
        companyId: 'comp-1',
        name: 'Trade Receivables',
        groupId: 'grp-ast',
        nature: 'asset',
        balancePaise: 0,
        requiredDimensions: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'led-rev',
        companyId: 'comp-1',
        name: 'Contract Revenue',
        groupId: 'grp-inc',
        nature: 'income',
        balancePaise: 0,
        requiredDimensions: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    ],
    financialYears: [
      {
        id: 'fy-26-27',
        companyId: 'comp-1',
        label: 'FY 2026–27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        status: 'open',
        closedBy: null,
        closedAt: null,
        closingVoucher: null,
        createdAt: '2026-04-01T00:00:00.000Z',
        periods: [
          {
            id: 'per-nov',
            periodNo: 8,
            label: 'November 2026',
            startDate: '2026-11-01',
            endDate: '2026-11-30',
            status: 'open',
          },
        ],
      },
    ],
    periodCloses: [],
    numberingRules: {},
    openingBalances: { year: null, lines: [] },
    dimensionValues: [],
    projects: [
      {
        id: 'proj-1',
        companyId: 'comp-1',
        code: 'PRJ-01',
        name: 'Metro Viaduct Package 4',
        status: 'active',
        clientId: null,
        clientName: null,
        location: '',
        managerUserId: 'user-pm',
        managerName: 'Meera PM',
        contractValuePaise: 0,
        startDate: null,
        endDate: null,
        notes: '',
        budgets: {
          labour: 0,
          subcontractor: 0,
          material: 0,
          equipment: 0,
          travel: 0,
          other: 0,
        },
        totalBudgetPaise: 0,
        siteCount: 0,
        createdAt: '2026-04-01T00:00:00.000Z',
        members: [
          {
            userId: 'user-pm',
            displayName: 'Meera PM',
            email: 'pm@apex.example',
            role: 'accountant',
          },
        ],
        sites: [],
        attendance: [],
      },
      {
        id: 'proj-2',
        companyId: 'comp-1',
        code: 'PRJ-02',
        name: 'Highway ROB',
        status: 'active',
        clientId: null,
        clientName: null,
        location: '',
        managerUserId: null,
        managerName: null,
        contractValuePaise: 0,
        startDate: null,
        endDate: null,
        notes: '',
        budgets: {
          labour: 0,
          subcontractor: 0,
          material: 0,
          equipment: 0,
          travel: 0,
          other: 0,
        },
        totalBudgetPaise: 0,
        siteCount: 0,
        createdAt: '2026-04-01T00:00:00.000Z',
        members: [],
        sites: [],
        attendance: [],
      },
    ],
    people: [],
    parties: [
      {
        id: 'pty-sup',
        code: 'SUP-01',
        name: 'Kaveri Ready Mix Concrete',
        type: 'supplier',
        contactName: 'Suresh',
        phone: '9988776655',
        email: 'billing@kaverirmc.example',
        address: 'Peenya',
        stateCode: '29',
        pincode: '560058',
        pan: 'AABCK1111K',
        gstin: '29AABCK1111K1Z2',
        paymentTermsDays: 30,
        creditLimitPaise: null,
        gradeId: null,
        active: true,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'pty-cust',
        code: 'CUS-01',
        name: 'BMRCL Infrastructure',
        type: 'customer',
        contactName: 'Nandini',
        phone: '9900112233',
        email: 'ra@bmrcl.example',
        address: 'Shantinagar',
        stateCode: '29',
        pincode: '560027',
        pan: 'AABCB2222M',
        gstin: '29AABCB2222M1Z9',
        paymentTermsDays: 15,
        creditLimitPaise: null,
        gradeId: null,
        active: true,
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    ],
    partyDocuments: {},
    vouchers: [
      {
        id: 'vch-bill',
        type: 'journal',
        status: 'posted',
        number: 'JV/26-27/0001',
        voucherDate: '2026-11-05',
        narration: 'RMC M40 supply',
        totalPaise: 500_000,
        postedAt: '2026-11-05T10:00:00.000Z',
        reversalOf: null,
        reversedBy: null,
        lines: [
          {
            lineNo: 1,
            ledgerId: 'led-cement',
            ledgerName: 'Cement & Aggregates',
            debitPaise: 500_000,
            creditPaise: 0,
            dimensions: { project: 'proj-1' },
            tags: [
              {
                dimension: 'project',
                id: 'proj-1',
                code: 'PRJ-01',
                name: 'Metro Viaduct Package 4',
              },
            ],
            partyId: null,
            partyName: null,
          },
          {
            lineNo: 2,
            ledgerId: 'led-ap',
            ledgerName: 'Trade Payables',
            debitPaise: 0,
            creditPaise: 500_000,
            dimensions: {},
            tags: [],
            partyId: 'pty-sup',
            partyName: 'SUP-01 — Kaveri Ready Mix Concrete',
          },
        ],
      },
      {
        id: 'vch-inv',
        type: 'journal',
        status: 'posted',
        number: 'JV/26-27/0002',
        voucherDate: '2026-11-10',
        narration: 'RA Bill 1',
        totalPaise: 900_000,
        postedAt: '2026-11-10T11:00:00.000Z',
        reversalOf: null,
        reversedBy: null,
        lines: [
          {
            lineNo: 1,
            ledgerId: 'led-ar',
            ledgerName: 'Trade Receivables',
            debitPaise: 900_000,
            creditPaise: 0,
            dimensions: { project: 'proj-1' },
            tags: [],
            partyId: 'pty-cust',
            partyName: 'CUS-01 — BMRCL Infrastructure',
          },
          {
            lineNo: 2,
            ledgerId: 'led-rev',
            ledgerName: 'Contract Revenue',
            debitPaise: 0,
            creditPaise: 900_000,
            dimensions: { project: 'proj-1' },
            tags: [],
            partyId: null,
            partyName: null,
          },
        ],
      },
      {
        id: 'vch-draft',
        type: 'journal',
        status: 'draft',
        number: null,
        voucherDate: '2026-11-12',
        narration: 'Unposted draft ignored in balances',
        totalPaise: 100_000,
        postedAt: null,
        reversalOf: null,
        reversedBy: null,
        lines: [
          {
            lineNo: 1,
            ledgerId: 'led-cement',
            ledgerName: 'Cement & Aggregates',
            debitPaise: 100_000,
            creditPaise: 0,
            dimensions: {},
            tags: [],
            partyId: null,
            partyName: null,
          },
          {
            lineNo: 2,
            ledgerId: 'led-ap',
            ledgerName: 'Trade Payables',
            debitPaise: 0,
            creditPaise: 100_000,
            dimensions: {},
            tags: [],
            partyId: null,
            partyName: null,
          },
        ],
      },
    ],
    bills: [
      {
        id: 'bill-1',
        partyId: 'pty-sup',
        partyName: 'SUP-01 — Kaveri Ready Mix Concrete',
        supplierInvoiceNumber: 'KRMC/2026/108',
        invoiceDate: '2026-11-05',
        dueDate: '2026-12-05',
        status: 'posted',
        subtotalPaise: 500_000,
        taxPaise: 0,
        totalPaise: 500_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        nettedPaise: 0,
        narration: 'RMC M40 supply',
        tdsSection: null,
        tdsRateBp: 0,
        recurringBillId: null,
        createdAt: '2026-11-05T10:00:00.000Z',
        voucher: { id: 'vch-bill', number: 'PUR/26-27/0001' },
        payments: [],
        debitNotes: [],
        nettings: [],
        lines: [
          {
            lineNo: 1,
            description: 'RMC M40',
            ledgerId: 'led-cement',
            ledgerName: 'Cement & Aggregates',
            quantityMilli: 1_000,
            ratePaise: 500_000,
            taxRate: 0,
            amountPaise: 500_000,
            taxPaise: 0,
            projectId: 'proj-1',
            siteId: null,
          },
        ],
      },
    ],
    billAttachments: {},
    payments: [],
    recurringBills: [],
    invoices: [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-0001',
        partyId: 'pty-cust',
        partyName: 'CUS-01 — BMRCL Infrastructure',
        invoiceDate: '2026-11-10',
        dueDate: '2026-11-25',
        projectId: 'proj-1',
        projectName: 'PRJ-01 · Metro Viaduct Package 4',
        siteId: null,
        siteName: null,
        placeOfSupply: '29',
        interState: false,
        status: 'posted',
        narration: 'RA Bill 1',
        subtotalPaise: 900_000,
        taxPaise: 0,
        totalPaise: 900_000,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        retentionRateBp: 0,
        retentionPaise: 0,
        retentionReleaseDate: null,
        retentionReleasedPaise: 0,
        retentionLedgerId: null,
        retentionLedgerName: null,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
        createdAt: '2026-11-10T11:00:00.000Z',
        voucher: { id: 'vch-inv', number: 'SAL/26-27/0001' },
        receipts: [],
        creditNotes: [],
        retentionReleases: [],
        nettings: [],
        lines: [
          {
            lineNo: 1,
            description: 'Pier cap casting',
            ledgerId: 'led-rev',
            ledgerName: 'Contract Revenue',
            quantityMilli: 1_000,
            ratePaise: 900_000,
            taxRate: 0,
            amountPaise: 900_000,
            taxPaise: 0,
          },
        ],
      },
    ],
    invoiceAttachments: {},
    retentionReleases: [],
    receipts: [],
    nettings: [],
    expenseCategories: [],
    expensePolicies: [],
    employeeGrades: [],
    officeExpenses: [],
    expenseAttachments: {},
    expenseClaims: [],
    claimAttachments: {},
    employeeAdvances: [],
    reimbursementPayments: [],
    pettyCashFunds: [],
    pettyCashAttachments: {},
    auditEntries: [],
  };
}

describe('offline domain query projections', () => {
  it('computes posted ledger balances, statements, and trial balance while ignoring drafts', () => {
    const data = sampleCompanyData();
    const ledgers = buildOfflineLedgers(data);
    expect(ledgers.find((l) => l.id === 'led-cement')?.balancePaise).toBe(500_000);
    expect(ledgers.find((l) => l.id === 'led-ap')?.balancePaise).toBe(-500_000);
    expect(ledgers.find((l) => l.id === 'led-ar')?.balancePaise).toBe(900_000);
    expect(ledgers.find((l) => l.id === 'led-rev')?.balancePaise).toBe(-900_000);

    const statement = buildOfflineLedgerStatement(data, 'led-cement', {
      today: '2026-11-14',
    });
    expect(statement?.entries).toHaveLength(1);
    expect(statement?.closingPaise).toBe(500_000);

    const tb = buildOfflineTrialBalance(data, undefined, undefined, '2026-11-14');
    expect(tb?.rows).toHaveLength(4);
    const totalDebit = tb!.rows.reduce((sum, row) => sum + row.debitPaise, 0);
    const totalCredit = tb!.rows.reduce((sum, row) => sum + row.creditPaise, 0);
    expect(totalDebit).toBe(1_400_000);
    expect(totalCredit).toBe(1_400_000);
  });

  it('builds party ledgers, bills, payables, invoices, vouchers, and ageing offline', () => {
    const data = sampleCompanyData();
    const partyLedger = buildOfflinePartyLedger(data, 'pty-sup');
    expect(partyLedger?.entries).toHaveLength(1);
    expect(partyLedger?.payablePaise).toBe(500_000);

    expect(buildOfflineBillSummaries(data)).toHaveLength(1);
    expect(buildOfflinePayables(data)[0]?.outstandingPaise).toBe(500_000);
    expect(buildOfflineInvoiceSummaries(data)[0]?.invoiceNumber).toBe('INV-0001');
    expect(buildOfflineVoucherSummaries(data)).toHaveLength(3);

    const ageing = buildOfflineAgeingReport(data, { asAt: '2026-11-14' }, 'user-1');
    expect(ageing.kind).toBe('ok');
    if (ageing.kind === 'ok') {
      expect(ageing.report.payables.totals.totalPaise).toBe(500_000);
      expect(ageing.report.receivables.totals.totalPaise).toBe(900_000);
    }
  });

  it('scopes offline project listings when the user holds a project-scoped role', () => {
    const data = sampleCompanyData();
    expect(buildOfflineProjects(data, 'user-acc').map((p) => p.code)).toEqual(['PRJ-01', 'PRJ-02']);

    const pmData: SyncCompanyData = {
      ...data,
      summary: { ...data.summary, role: 'accountant' },
      assignedProjectIds: ['proj-1'],
    };
    expect(buildOfflineProjects(pmData, 'user-pm').map((p) => p.code)).toEqual([
      'PRJ-01',
      'PRJ-02',
    ]);

    // Add records on restricted proj-2 and verify scopeCompanyDataToProjects strips them completely.
    const withRestrictedRecords: SyncCompanyData = {
      ...pmData,
      partyDocuments: {
        'pty-sup': [
          {
            id: 'doc-1',
            category: 'contract',
            fileName: 'contract.pdf',
            contentType: 'application/pdf',
            sizeBytes: 1024,
            uploadedBy: 'Admin',
            uploadedAt: '2026-11-01T00:00:00.000Z',
          },
        ],
      },
      bills: [
        ...pmData.bills,
        {
          ...pmData.bills[0]!,
          id: 'bill-restricted',
          supplierInvoiceNumber: 'RESTRICTED/999',
          voucher: null,
          lines: [
            {
              ...pmData.bills[0]!.lines[0]!,
              projectId: 'proj-2',
            },
          ],
        },
      ],
      invoices: [
        ...pmData.invoices,
        {
          ...pmData.invoices[0]!,
          id: 'inv-restricted',
          invoiceNumber: 'INV-RESTRICTED',
          projectId: 'proj-2',
          voucher: null,
        },
      ],
      vouchers: [
        ...pmData.vouchers,
        {
          ...pmData.vouchers[0]!,
          id: 'vch-restricted',
          number: 'JV/26-27/9999',
          lines: pmData.vouchers[0]!.lines.map((line) =>
            line.dimensions.project
              ? { ...line, dimensions: { project: 'proj-2' }, tags: [] }
              : line,
          ),
        },
      ],
    };

    const scoped = scopeCompanyDataToProjects(withRestrictedRecords);
    expect(scoped.projects.map((p) => p.id)).toEqual(['proj-1', 'proj-2']);
    expect(scoped.bills.map((b) => b.id)).toEqual(['bill-1', 'bill-restricted']);
    expect(scoped.invoices.map((i) => i.id)).toEqual(['inv-1', 'inv-restricted']);
    expect(scoped.vouchers.map((v) => v.id)).toEqual(
      withRestrictedRecords.vouchers.map((v) => v.id),
    );
    expect(scoped.partyDocuments).toEqual(withRestrictedRecords.partyDocuments);

    const assignedSet = new Set(['proj-1']);
    expect(isBillInProjectScope(withRestrictedRecords.bills[0]!, assignedSet)).toBe(true);
    expect(isBillInProjectScope(withRestrictedRecords.bills[1]!, assignedSet)).toBe(false);
    expect(isInvoiceInProjectScope(withRestrictedRecords.invoices[0]!, assignedSet)).toBe(true);
    expect(isInvoiceInProjectScope(withRestrictedRecords.invoices[1]!, assignedSet)).toBe(false);
    expect(isVoucherDirectlyInProjectScope(withRestrictedRecords.vouchers[0]!, assignedSet)).toBe(
      true,
    );
    expect(isVoucherDirectlyInProjectScope(withRestrictedRecords.vouchers[2]!, assignedSet)).toBe(
      false,
    );
    expect(isVoucherDirectlyInProjectScope(withRestrictedRecords.vouchers[3]!, assignedSet)).toBe(
      false,
    );
  });

  it('generates sortable RFC 9562 UUIDv7 identifiers and maps outbox command permissions', () => {
    const earlier = generateOfflineId(1_700_000_000_000);
    const later = generateOfflineId(1_700_000_005_000);
    expect(earlier).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(later > earlier).toBe(true);

    for (const commandType of SYNC_COMMAND_TYPES) {
      expect(isSyncCommandType(commandType)).toBe(true);
      expect(syncCommandPermission(commandType).area).toBe(
        commandType === 'attendance.create' ? 'projects' : 'accounting',
      );
    }
    expect(isSyncCommandType('bill.unknown')).toBe(false);
    expect(syncCommandPermission('bill.create')).toEqual({ area: 'accounting', action: 'create' });
    expect(syncCommandPermission('bill.update')).toEqual({ area: 'accounting', action: 'edit' });
    expect(syncCommandPermission('voucher.post')).toEqual({ area: 'accounting', action: 'post' });
    expect(syncCommandPermission('voucher.create')).toEqual({
      area: 'accounting',
      action: 'create',
    });

    for (const collection of SYNC_ENTITY_COLLECTIONS) {
      expect(isSyncEntityCollection(collection)).toBe(true);
    }
    expect(isSyncEntityCollection('meta')).toBe(false);
  });

  it('classifies sync rejections into actionable Sync issues inbox categories and fix actions', () => {
    expect(syncCommandEntityType('voucher.post')).toBe('voucher');
    expect(syncCommandEntityType('bill.update')).toBe('bill');
    expect(syncCommandEntityType('invoice.update')).toBe('invoice');
    expect(syncCommandEntityType('party.update')).toBe('party');

    expect(
      classifySyncRejection({ errorCode: 'PERIOD_CLOSED', commandType: 'voucher.post' }),
    ).toEqual({
      category: 'closed_period',
      availableFixes: ['redate', 'discard'],
    });
    expect(
      classifySyncRejection({ errorCode: 'YEAR_CLOSED', commandType: 'voucher.create' }),
    ).toEqual({
      category: 'closed_period',
      availableFixes: ['redate', 'discard'],
    });
    expect(
      classifySyncRejection({
        errorCode: 'DRAFT_CONFLICT',
        commandType: 'bill.update',
        serverStillDraft: true,
      }),
    ).toEqual({
      category: 'draft_conflict',
      availableFixes: ['overwrite', 'discard'],
    });
    expect(
      classifySyncRejection({
        errorCode: 'DRAFT_CONFLICT',
        commandType: 'bill.update',
        serverStillDraft: false,
      }),
    ).toEqual({
      category: 'draft_conflict',
      availableFixes: ['discard'],
    });
    expect(classifySyncRejection({ errorCode: 'FORBIDDEN', commandType: 'voucher.post' })).toEqual({
      category: 'revoked_permission',
      availableFixes: ['discard'],
    });
    expect(
      classifySyncRejection({ errorCode: 'VALIDATION_FAILED', commandType: 'bill.create' }),
    ).toEqual({
      category: 'validation_failed',
      availableFixes: ['discard'],
    });

    expect(attachmentRetryDelayMs(1)).toBe(1_000);
    expect(attachmentRetryDelayMs(2)).toBe(2_000);
    expect(attachmentRetryDelayMs(3)).toBe(4_000);
    expect(attachmentRetryDelayMs(8)).toBe(30_000);
  });

  it('counts distinct unsynced posted entries per company and formats report banner messages', () => {
    expect(countUnsyncedPostedByCompany([])).toEqual({});
    expect(formatUnsyncedReportMessage(0)).toBeNull();
    expect(formatUnsyncedReportMessage(-1)).toBeNull();

    // Unposted drafts do not affect posted accounting reports.
    expect(
      countUnsyncedPostedByCompany([
        { companyId: 'comp-a', commandType: 'voucher.create', entityId: 'vch-draft' },
        { companyId: 'comp-a', commandType: 'voucher.update', entityId: 'vch-draft' },
        { companyId: 'comp-a', commandType: 'bill.create', entityId: 'bill-draft' },
        { companyId: 'comp-a', commandType: 'invoice.create', entityId: 'inv-draft' },
      ]),
    ).toEqual({});

    // Creating + posting 1 voucher offline enqueues two commands for the same entityId -> count is 1.
    const onePosted = countUnsyncedPostedByCompany([
      { companyId: 'comp-a', commandType: 'voucher.create', entityId: 'vch-1' },
      { companyId: 'comp-a', commandType: 'voucher.post', entityId: 'vch-1' },
    ]);
    expect(onePosted).toEqual({ 'comp-a': 1 });
    expect(onePosted['comp-b'] ?? 0).toBe(0);
    expect(formatUnsyncedReportMessage(onePosted['comp-a']!)).toBe(
      'This report includes 1 unsynced entry posted offline on this device.',
    );

    // Two distinct posted vouchers in Company A -> count is 2; Company B stays 0.
    const twoPosted = countUnsyncedPostedByCompany([
      { companyId: 'comp-a', commandType: 'voucher.create', entityId: 'vch-1' },
      { companyId: 'comp-a', commandType: 'voucher.post', entityId: 'vch-1' },
      { companyId: 'comp-a', commandType: 'voucher.create', entityId: 'vch-2' },
      { companyId: 'comp-a', commandType: 'voucher.post', entityId: 'vch-2' },
      { companyId: 'comp-b', commandType: 'voucher.create', entityId: 'vch-b-draft' },
    ]);
    expect(twoPosted).toEqual({ 'comp-a': 2 });
    expect(twoPosted['comp-b'] ?? 0).toBe(0);
    expect(formatUnsyncedReportMessage(twoPosted['comp-a']!)).toBe(
      'This report includes 2 unsynced entries posted offline on this device.',
    );

    // Excluded (e.g. sync-issue) entity keys are omitted from the count.
    expect(
      countUnsyncedPostedByCompany(
        [
          { companyId: 'comp-a', commandType: 'voucher.create', entityId: 'vch-1' },
          { companyId: 'comp-a', commandType: 'voucher.post', entityId: 'vch-1' },
        ],
        new Set(['comp-a:vch-1']),
      ),
    ).toEqual({});
  });

  it('builds offline project profitability with net billed revenue, direct costs, overheads, and project scope checks', () => {
    const data = sampleCompanyData();
    data.projects[0]!.contractValuePaise = 2_000_000;
    data.projects[0]!.overheads = [
      {
        id: 'ovh-1',
        companyId: 'comp-1',
        projectId: 'proj-1',
        allocationDate: '2026-11-12',
        description: 'Head office supervision',
        amountPaise: 100_000,
        notes: '',
        createdBy: 'user-1',
        createdAt: '2026-11-12T00:00:00.000Z',
      },
    ];
    data.invoices[0]!.creditNotes = [
      {
        id: 'cn-1',
        invoiceId: 'inv-1',
        creditNoteNumber: 'CN-00001',
        noteDate: '2026-11-11',
        reason: 'Measurement adjustment',
        returnLedgerId: 'led-rev',
        returnLedgerName: 'Contract Revenue',
        amountPaise: 100_000,
        taxRate: 18,
        taxPaise: 18_000,
        totalPaise: 118_000,
        voucher: { id: 'vch-cn', number: 'JV/26-27/0003' },
        createdAt: '2026-11-11T00:00:00.000Z',
      },
    ];
    data.invoices.push({
      ...data.invoices[0]!,
      id: 'inv-draft',
      invoiceNumber: 'INV-0002',
      status: 'draft',
      subtotalPaise: 400_000,
      totalPaise: 400_000,
      voucher: null,
      creditNotes: [],
    });

    const result = buildOfflineProjectProfitability(data, 'proj-1', 'user-1');
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;

    // inv-1 subtotal 900_000 minus credit note pre-tax 100_000 = 800_000 (draft excluded)
    // direct cost = bill-1 (500_000), overhead = 100_000 -> total cost = 600_000
    // net margin = 800_000 - 600_000 = 200_000 -> 25%
    expect(result.report).toMatchObject({
      projectId: 'proj-1',
      contractValuePaise: 2_000_000,
      billedRevenuePaise: 800_000,
      unbilledContractPaise: 1_200_000,
      directCostsPaise: 500_000,
      allocatedOverheadsPaise: 100_000,
      totalCostsPaise: 600_000,
      grossMarginPaise: 300_000,
      marginPaise: 200_000,
      marginPercent: 25,
      invoiceCount: 1,
      creditNoteCount: 1,
      overheadCount: 1,
    });

    const pmData: SyncCompanyData = {
      ...data,
      summary: { ...data.summary, role: 'accountant' },
    };
    expect(buildOfflineProjectProfitability(pmData, 'proj-1', 'user-pm').kind).toBe('ok');
    expect(buildOfflineProjectProfitability(pmData, 'proj-2', 'user-pm').kind).toBe('ok');
    expect(buildOfflineProjectProfitability(data, 'missing', 'user-1').kind).toBe('not-found');
  });

  it('includes active variations in offline profitability', () => {
    const data = sampleCompanyData();
    data.projects[0]!.contractValuePaise = 2_000_000;
    data.projects[0]!.variations = [
      {
        id: 'var-act',
        companyId: 'comp-1',
        projectId: 'proj-1',
        variationNumber: 'VAR-00001',
        variationDate: '2026-11-12',
        title: 'Active footing upgrade',
        description: '',
        amountPaise: 500_000,
        status: 'active',
        billedInvoiceId: null,
        billedInvoiceNumber: null,
        createdAt: '2026-11-12T00:00:00.000Z',
        updatedAt: '2026-11-12T05:00:00.000Z',
      },
    ];

    const result = buildOfflineProjectProfitability(data, 'proj-1', 'user-1');
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;

    expect(result.report.approvedVariationsPaise).toBe(500_000);
    expect(result.report.effectiveContractValuePaise).toBe(2_500_000);
    // inv-1 is 900_000 posted -> unbilled = 2_500_000 - 900_000 = 1_600_000
    expect(result.report.unbilledContractPaise).toBe(1_600_000);
  });

  it('buildOfflineOpenBills populates projectName, paidPaise, totalLabours, and totalHoursCenti', () => {
    const data = sampleCompanyData();
    data.bills[0]!.paidPaise = 125_000;
    data.projects[0]!.attendance = [
      {
        id: 'att-1',
        projectId: 'proj-1',
        siteId: 'site-1',
        siteCode: 'SITE-A',
        siteName: 'North Wing',
        contractorId: 'pty-sup',
        contractorCode: 'SUP-01',
        contractorName: 'Kaveri Ready Mix Concrete',
        workDate: '2026-11-04',
        activity: 'Polishing',
        workers: 5,
        hoursCenti: 4000,
        notes: '',
        createdAt: '2026-11-04T10:00:00.000Z',
        billedBillId: 'bill-1',
      },
      {
        id: 'att-2',
        projectId: 'proj-1',
        siteId: 'site-1',
        siteCode: 'SITE-A',
        siteName: 'North Wing',
        contractorId: 'pty-sup',
        contractorCode: 'SUP-01',
        contractorName: 'Kaveri Ready Mix Concrete',
        workDate: '2026-11-05',
        activity: 'Polishing',
        workers: 3,
        hoursCenti: 2400,
        notes: '',
        createdAt: '2026-11-05T10:00:00.000Z',
        billedBillId: 'bill-1',
      },
    ];

    const open = buildOfflineOpenBills(data, 'pty-sup');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      billId: 'bill-1',
      projectName: data.projects[0]!.name,
      paidPaise: 125_000,
      totalLabours: 8,
      totalHoursCenti: 6400,
      totalPaise: 500_000,
      outstandingPaise: 375_000,
    });
  });

  it('buildOfflinePartyLedger populates projectName, workType, and workers for bills and avoids worker double-counting on payments', () => {
    const data = sampleCompanyData();
    data.projects[0]!.attendance = [
      {
        id: 'att-1',
        projectId: 'proj-1',
        siteId: 'site-1',
        siteCode: 'SITE-A',
        siteName: 'North Wing',
        contractorId: 'pty-sup',
        contractorCode: 'SUP-01',
        contractorName: 'Kaveri Ready Mix Concrete',
        workDate: '2026-11-04',
        activity: 'Polishing',
        workers: 5,
        hoursCenti: 4000,
        notes: '',
        createdAt: '2026-11-04T10:00:00.000Z',
        billedBillId: 'bill-1',
      },
      {
        id: 'att-2',
        projectId: 'proj-1',
        siteId: 'site-1',
        siteCode: 'SITE-A',
        siteName: 'North Wing',
        contractorId: 'pty-sup',
        contractorCode: 'SUP-01',
        contractorName: 'Kaveri Ready Mix Concrete',
        workDate: '2026-11-05',
        activity: 'polishing',
        workers: 3,
        hoursCenti: 2400,
        notes: '',
        createdAt: '2026-11-05T10:00:00.000Z',
        billedBillId: 'bill-1',
      },
    ];
    data.vouchers.push({
      id: 'vch-pay',
      type: 'payment',
      status: 'posted',
      number: 'PV/26-27/0001',
      voucherDate: '2026-11-12',
      narration: 'Part payment against bill',
      totalPaise: 200_000,
      postedAt: '2026-11-12T10:00:00.000Z',
      reversalOf: null,
      reversedBy: null,
      lines: [
        {
          lineNo: 1,
          ledgerId: 'led-ap',
          ledgerName: 'Trade Payables',
          debitPaise: 200_000,
          creditPaise: 0,
          dimensions: {},
          tags: [],
          partyId: 'pty-sup',
          partyName: 'SUP-01 — Kaveri Ready Mix Concrete',
        },
        {
          lineNo: 2,
          ledgerId: 'led-ar',
          ledgerName: 'Bank',
          debitPaise: 0,
          creditPaise: 200_000,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
      ],
    });
    data.payments.push({
      id: 'pay-1',
      partyId: 'pty-sup',
      partyName: 'SUP-01 — Kaveri Ready Mix Concrete',
      paymentDate: '2026-11-12',
      mode: 'bank_transfer',
      reference: 'UTR-1',
      amountPaise: 200_000,
      paidFromLedgerId: 'led-ar',
      paidFromLedgerName: 'Bank',
      narration: 'Part payment against bill',
      voucher: { id: 'vch-pay', number: 'PV/26-27/0001' },
      allocations: [
        {
          billId: 'bill-1',
          supplierInvoiceNumber: 'KRMC/2026/108',
          invoiceDate: '2026-11-05',
          billTotalPaise: 500_000,
          amountPaise: 200_000,
        },
      ],
      createdAt: '2026-11-12T10:00:00.000Z',
    });

    const ledger = buildOfflinePartyLedger(data, 'pty-sup');
    expect(ledger?.entries).toHaveLength(2);
    expect(ledger?.entries[0]).toMatchObject({
      voucherId: 'vch-bill',
      projectName: 'Metro Viaduct Package 4',
      workType: 'Polishing',
      workers: 8,
      creditPaise: 500_000,
    });
    expect(ledger?.entries[1]).toMatchObject({
      voucherId: 'vch-pay',
      projectName: 'Metro Viaduct Package 4',
      workType: 'Polishing',
      workers: null,
      debitPaise: 200_000,
    });
  });

  it('attachOfflineVoucherPartyBalances computes prior old balance, received/paid, and new balance', () => {
    const data = sampleCompanyData();
    const receipt1 = {
      id: 'vch-rv-1',
      type: 'receipt' as const,
      status: 'posted' as const,
      number: 'RV/26-27/0001',
      voucherDate: '2026-11-12',
      narration: 'First receipt from client',
      totalPaise: 200_000,
      postedAt: '2026-11-12T10:00:00.000Z',
      reversalOf: null,
      reversedBy: null,
      lines: [
        {
          lineNo: 1,
          ledgerId: 'led-cash',
          ledgerName: 'Cash-in-Hand',
          debitPaise: 200_000,
          creditPaise: 0,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
        {
          lineNo: 2,
          ledgerId: 'led-ar',
          ledgerName: 'Trade Receivables',
          debitPaise: 0,
          creditPaise: 200_000,
          dimensions: {},
          tags: [],
          partyId: 'pty-cust',
          partyName: 'C001 · Alpha Builders',
        },
      ],
    };
    const laterReceipt = {
      ...receipt1,
      id: 'vch-rv-2',
      number: 'RV/26-27/0002',
      voucherDate: '2026-11-15',
      postedAt: '2026-11-15T10:00:00.000Z',
      totalPaise: 100_000,
      lines: [
        { ...receipt1.lines[0]!, debitPaise: 100_000 },
        { ...receipt1.lines[1]!, creditPaise: 100_000 },
      ],
    };
    const draftReceipt = {
      ...receipt1,
      id: 'vch-rv-draft',
      status: 'draft' as const,
      number: null,
      voucherDate: '2026-11-11',
      postedAt: null,
    };
    const monthEndBill = {
      id: 'vch-inv-nov',
      type: 'journal' as const,
      status: 'posted' as const,
      number: 'JV/26-27/0534',
      voucherDate: '2026-11-30',
      narration: 'Month-end period bill posted earlier',
      totalPaise: 50_000,
      postedAt: '2026-11-11T10:00:00.000Z',
      reversalOf: null,
      reversedBy: null,
      lines: [
        {
          lineNo: 1,
          ledgerId: 'led-ar',
          ledgerName: 'Trade Receivables',
          debitPaise: 50_000,
          creditPaise: 0,
          dimensions: {},
          tags: [],
          partyId: 'pty-cust',
          partyName: 'C001 · Alpha Builders',
        },
        {
          lineNo: 2,
          ledgerId: 'led-cash',
          ledgerName: 'Cash-in-Hand',
          debitPaise: 0,
          creditPaise: 50_000,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
      ],
    };
    data.vouchers.push(monthEndBill, receipt1, laterReceipt, draftReceipt);

    const enriched = attachOfflineVoucherPartyBalances(data, receipt1);
    expect(enriched.partyBalances).toEqual([
      {
        partyId: 'pty-cust',
        partyName: 'C001 · Alpha Builders',
        side: 'receivable',
        oldBalancePaise: 950_000,
        voucherDebitPaise: 0,
        voucherCreditPaise: 200_000,
        newBalancePaise: 750_000,
      },
    ]);

    const enrichedLater = attachOfflineVoucherPartyBalances(data, laterReceipt);
    expect(enrichedLater.partyBalances).toEqual([
      {
        partyId: 'pty-cust',
        partyName: 'C001 · Alpha Builders',
        side: 'receivable',
        oldBalancePaise: 750_000,
        voucherDebitPaise: 0,
        voucherCreditPaise: 100_000,
        newBalancePaise: 650_000,
      },
    ]);
  });
});
