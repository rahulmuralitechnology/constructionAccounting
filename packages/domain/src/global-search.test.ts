import { describe, expect, it } from 'vitest';
import {
  matchSearchQuery,
  mergeGlobalSearchResults,
  SEARCH_ENTITY_TYPES,
  searchCompanyRecords,
  type GlobalSearchCompanyContext,
  type SearchableCompanyRecords,
} from './global-search';
import { buildOfflineGlobalSearch, type SyncCompanyData } from './sync';

const COMPANY_A: GlobalSearchCompanyContext = {
  id: 'comp-a',
  code: 'ALP',
  legalName: 'Alpha Infra Pvt Ltd',
  role: 'accountant',
};

const COMPANY_B: GlobalSearchCompanyContext = {
  id: 'comp-b',
  code: 'BET',
  legalName: 'Beta Build Pvt Ltd',
  role: 'accountant',
};

function sampleCompanyRecords(
  company: GlobalSearchCompanyContext = COMPANY_A,
  assignedProjectIds?: ReadonlySet<string> | null,
): SearchableCompanyRecords {
  return {
    company,
    assignedProjectIds,
    invoices: [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-00001',
        partyName: 'CUS-01 · Apex Builders',
        narration: 'Skybridge Tower milestone 1 billing',
        status: 'posted',
        projectId: 'proj-1',
        invoiceDate: '2026-10-10',
        totalPaise: 500_000,
      },
      {
        id: 'inv-2',
        invoiceNumber: 'INV-000012',
        partyName: 'CUS-02 · Orion Infra',
        narration: 'Metro depot slab work',
        status: 'draft',
        projectId: 'proj-2',
        invoiceDate: '2026-10-12',
        totalPaise: 250_000,
      },
      {
        id: 'inv-3',
        invoiceNumber: 'INV-00099',
        partyName: 'CUS-03 · General Client',
        narration: 'Consultancy INV-00001 follow-up',
        status: 'posted',
        projectId: null,
        invoiceDate: '2026-10-15',
        totalPaise: 100_000,
      },
    ],
    bills: [
      {
        id: 'bill-1',
        supplierInvoiceNumber: 'BILL-SAHYADRI-9',
        partyName: 'SUP-01 · Sahyadri Aggregates',
        narration: 'Crushed stone for Skybridge',
        status: 'posted',
        invoiceDate: '2026-10-08',
        totalPaise: 180_000,
        lines: [{ projectId: 'proj-1' }],
      },
      {
        id: 'bill-2',
        supplierInvoiceNumber: 'BILL-OTHER-4',
        partyName: 'SUP-02 · Deccan Steel',
        narration: 'TMT bars for Metro',
        status: 'submitted',
        invoiceDate: '2026-10-09',
        totalPaise: 320_000,
        lines: [{ projectId: 'proj-2' }],
      },
      {
        id: 'bill-3',
        supplierInvoiceNumber: 'BILL-MIXED-7',
        partyName: 'SUP-02 · Deccan Steel',
        narration: 'Split steel supply',
        status: 'posted',
        invoiceDate: '2026-10-11',
        totalPaise: 90_000,
        lines: [{ projectId: 'proj-1' }, { projectId: 'proj-2' }],
      },
    ],
    parties: [
      {
        id: 'pty-cust',
        code: 'CUS-01',
        name: 'Apex Builders',
        type: 'customer',
        contactName: 'Vikram Deshmukh',
        gstin: '27AAACA1111A1Z5',
        pan: 'AAACA1111A',
        phone: '9820012345',
        email: 'billing@apexbuilders.example',
      },
      {
        id: 'pty-sup',
        code: 'SUP-01',
        name: 'Sahyadri Aggregates',
        type: 'supplier',
        contactName: 'Mahesh Joshi',
        gstin: '27BBBCS2222B1Z8',
        pan: 'BBBCS2222B',
        phone: '9820099999',
        email: 'sales@sahyadri.example',
      },
      {
        id: 'pty-emp',
        code: 'EMP-01',
        name: 'Ramesh Kulkarni',
        type: 'employee',
        contactName: 'Site Engineer',
        gstin: '',
        pan: '',
        phone: '9811122233',
        email: 'ramesh.kulkarni@alpha.example',
      },
    ],
    vouchers: [
      {
        id: 'vch-1',
        type: 'journal',
        status: 'posted',
        number: 'JV/26-27/0001',
        voucherDate: '2026-10-14',
        narration: 'Skybridge mobilisation accrual',
        totalPaise: 75_000,
        lines: [{ dimensions: { project: 'proj-1' } }],
      },
      {
        id: 'vch-2',
        type: 'payment',
        status: 'posted',
        number: 'PV/26-27/0002',
        voucherDate: '2026-10-16',
        narration: 'Unassigned depot payment',
        totalPaise: 45_000,
        lines: [{ dimensions: { project: 'proj-2' } }],
      },
      {
        id: 'vch-3',
        type: 'journal',
        status: 'draft',
        number: null,
        voucherDate: '2026-10-17',
        narration: 'Head office rent adjustment',
        totalPaise: 25_000,
        lines: [{ dimensions: {} }],
      },
    ],
    projects: [
      {
        id: 'proj-1',
        code: 'PRJ-SKY',
        name: 'Skybridge Tower',
        location: 'Bandra West, Mumbai',
        status: 'active',
        clientName: 'CUS-01 · Apex Builders',
        startDate: '2026-04-01',
        contractValuePaise: 10_000_000,
      },
      {
        id: 'proj-2',
        code: 'PRJ-MET',
        name: 'Metro Depot Package',
        location: 'Thane East',
        status: 'on_hold',
        clientName: 'CUS-02 · Orion Infra',
        startDate: '2026-05-01',
        contractValuePaise: 5_000_000,
      },
    ],
    sites: [
      {
        id: 'site-1',
        kind: 'site',
        code: 'SITE-NW',
        name: 'North Pier',
        projectId: 'proj-1',
        projectCode: 'PRJ-SKY',
        projectName: 'Skybridge Tower',
        location: 'Pier 12 Bandra',
        status: 'active',
      },
      {
        id: 'site-2',
        kind: 'site',
        code: 'SITE-TD',
        name: 'Thane Yard',
        projectId: 'proj-2',
        projectCode: 'PRJ-MET',
        projectName: 'Metro Depot Package',
        location: 'Gate 4 Thane',
        status: 'active',
      },
      {
        id: 'site-global',
        kind: 'site',
        code: 'SITE-HQ',
        name: 'Central Yard',
        projectId: null,
        location: 'Pune Warehouse',
        status: 'active',
      },
      {
        id: 'dept-1',
        kind: 'department',
        code: 'DEPT-ENG',
        name: 'Engineering Dept',
        projectId: null,
        location: '',
      },
    ],
  };
}

describe('global search domain', () => {
  it('scores exact > prefix > substring matches across fields', () => {
    const exact = matchSearchQuery('INV-00001', ['INV-00001', 'Alpha']);
    const prefix = matchSearchQuery('INV-00001', ['INV-000012', 'Alpha']);
    const substring = matchSearchQuery('INV-00001', ['Other', 'See INV-00001']);
    const none = matchSearchQuery('INV-00001', ['BILL-001', 'Alpha']);

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(substring);
    expect(substring).toBeGreaterThan(0);
    expect(none).toBe(0);
    expect(matchSearchQuery('   ', ['Alpha'])).toBe(0);
  });

  it('requires at least 2 characters in searchCompanyRecords', () => {
    const records = sampleCompanyRecords();
    expect(searchCompanyRecords(records, { query: '' })).toEqual([]);
    expect(searchCompanyRecords(records, { query: 'A' })).toEqual([]);
    expect(searchCompanyRecords(records, { query: ' A ' })).toEqual([]);
  });

  it('searches all 7 entity types with accurate fields and routes', () => {
    const records = sampleCompanyRecords();

    // 1. Invoice by number (exact ranked first)
    const invResults = searchCompanyRecords(records, { query: 'INV-00001' });
    expect(invResults[0]).toMatchObject({
      id: 'inv-1',
      entityType: 'invoice',
      companyId: 'comp-a',
      companyCode: 'ALP',
      title: 'INV-00001',
      route: '/c/comp-a/invoices/inv-1',
      amountPaise: 500_000,
    });
    expect(invResults.map((r) => r.id)).toEqual(['inv-1', 'inv-2', 'inv-3']);

    // 2. Bill by supplier invoice number
    const billResults = searchCompanyRecords(records, { query: 'BILL-SAHYADRI-9' });
    expect(billResults).toHaveLength(1);
    expect(billResults[0]).toMatchObject({
      id: 'bill-1',
      entityType: 'bill',
      route: '/c/comp-a/bills/bill-1',
      amountPaise: 180_000,
    });

    // 3. Party by name, GSTIN, PAN, contactName, phone, email
    expect(
      searchCompanyRecords(records, { query: '27AAACA1111A1Z5', types: ['party'] })[0]?.id,
    ).toBe('pty-cust');
    expect(searchCompanyRecords(records, { query: 'AAACA1111A', types: ['party'] })[0]?.id).toBe(
      'pty-cust',
    );
    expect(
      searchCompanyRecords(records, { query: 'Vikram Deshmukh', types: ['party'] })[0]?.id,
    ).toBe('pty-cust');
    expect(searchCompanyRecords(records, { query: '9820012345', types: ['party'] })[0]?.id).toBe(
      'pty-cust',
    );
    expect(
      searchCompanyRecords(records, { query: 'billing@apexbuilders', types: ['party'] })[0]?.id,
    ).toBe('pty-cust');
    expect(
      searchCompanyRecords(records, { query: 'Apex Builders', types: ['party'] })[0],
    ).toMatchObject({
      id: 'pty-cust',
      entityType: 'party',
      route: '/c/comp-a/parties/pty-cust',
    });

    // 4. Employee (parties where type === 'employee')
    const empResults = searchCompanyRecords(records, { query: 'Ramesh Kulkarni' });
    expect(empResults).toHaveLength(1);
    expect(empResults[0]).toMatchObject({
      id: 'pty-emp',
      entityType: 'employee',
      badgeLabel: 'Employee',
      route: '/c/comp-a/parties/pty-emp',
    });
    expect(searchCompanyRecords(records, { query: '9811122233', types: ['employee'] })[0]?.id).toBe(
      'pty-emp',
    );

    // 5. Voucher by number & narration (including draft without number)
    const vchByNumber = searchCompanyRecords(records, { query: 'JV/26-27/0001' });
    expect(vchByNumber[0]).toMatchObject({
      id: 'vch-1',
      entityType: 'voucher',
      route: '/c/comp-a/vouchers/vch-1',
      amountPaise: 75_000,
    });
    const vchDraft = searchCompanyRecords(records, { query: 'Head office rent' });
    expect(vchDraft[0]).toMatchObject({
      id: 'vch-3',
      entityType: 'voucher',
      title: 'Draft voucher',
      route: '/c/comp-a/vouchers/vch-3',
    });

    // 6. Project by code, name, location
    const prjResults = searchCompanyRecords(records, { query: 'Bandra West' });
    expect(prjResults[0]).toMatchObject({
      id: 'proj-1',
      entityType: 'project',
      title: 'PRJ-SKY · Skybridge Tower',
      route: '/c/comp-a/projects/proj-1',
    });

    // 7. Sites (project-linked site routes to project; company-wide site routes to dimensions; non-site ignored)
    const siteProject = searchCompanyRecords(records, { query: 'North Pier' });
    expect(siteProject[0]).toMatchObject({
      id: 'site-1',
      entityType: 'site',
      route: '/c/comp-a/projects/proj-1',
    });
    const siteGlobal = searchCompanyRecords(records, { query: 'Central Yard' });
    expect(siteGlobal[0]).toMatchObject({
      id: 'site-global',
      entityType: 'site',
      route: '/c/comp-a/dimensions',
    });
    expect(searchCompanyRecords(records, { query: 'Engineering Dept' })).toEqual([]);
  });

  it('enforces project scoping for project_manager while allowing cashier, auditor, accountant, and owner', () => {
    const pmRecords = sampleCompanyRecords(
      { ...COMPANY_A, role: 'project_manager' },
      new Set(['proj-1']),
    );

    // Assigned project & site ARE visible
    expect(searchCompanyRecords(pmRecords, { query: 'Skybridge Tower', types: ['project'] }).map((r) => r.id)).toEqual([
      'proj-1',
    ]);
    expect(searchCompanyRecords(pmRecords, { query: 'North Pier', types: ['site'] }).map((r) => r.id)).toEqual([
      'site-1',
    ]);

    // Unassigned project, unassigned site, and company-wide site NEVER appear for project_manager
    expect(searchCompanyRecords(pmRecords, { query: 'Metro Depot', types: ['project'] })).toEqual([]);
    expect(searchCompanyRecords(pmRecords, { query: 'Thane Yard', types: ['site'] })).toEqual([]);
    expect(searchCompanyRecords(pmRecords, { query: 'Central Yard', types: ['site'] })).toEqual([]);

    // Assigned project invoice/bill/voucher are visible; unassigned/mixed/null-project ones NEVER appear
    expect(searchCompanyRecords(pmRecords, { query: 'INV-00001' }).map((r) => r.id)).toEqual(['inv-1']);
    expect(searchCompanyRecords(pmRecords, { query: 'Deccan Steel', types: ['bill'] })).toEqual([]);
    expect(searchCompanyRecords(pmRecords, { query: 'BILL-SAHYADRI-9', types: ['bill'] }).map((r) => r.id)).toEqual([
      'bill-1',
    ]);
    expect(searchCompanyRecords(pmRecords, { query: 'JV/26-27/0001' }).map((r) => r.id)).toEqual(['vch-1']);
    expect(searchCompanyRecords(pmRecords, { query: 'PV/26-27/0002' })).toEqual([]);
    expect(searchCompanyRecords(pmRecords, { query: 'Head office rent' })).toEqual([]);

    // Employee still visible to project_manager
    expect(searchCompanyRecords(pmRecords, { query: 'Ramesh Kulkarni' }).map((r) => r.id)).toEqual([
      'pty-emp',
    ]);

    // Project manager with NO assigned projects fails closed on projects/sites/invoices/bills/vouchers
    const pmUnassigned = sampleCompanyRecords({ ...COMPANY_A, role: 'project_manager' }, null);
    expect(searchCompanyRecords(pmUnassigned, { query: 'Skybridge' })).toEqual([]);

    // Cashier, Auditor, and Owner see full company scope across all 7 entity types
    for (const role of ['cashier', 'auditor', null] as const) {
      const roleRecords = sampleCompanyRecords({ ...COMPANY_A, role });
      expect(searchCompanyRecords(roleRecords, { query: 'Metro Depot', types: ['project'] })).toHaveLength(1);
      expect(searchCompanyRecords(roleRecords, { query: 'Central Yard', types: ['site'] })).toHaveLength(1);
      expect(searchCompanyRecords(roleRecords, { query: 'INV-000012' })).toHaveLength(1);
      expect(searchCompanyRecords(roleRecords, { query: 'BILL-MIXED-7' })).toHaveLength(1);
    }
  });

  it('merges, deduplicates, ranks across companies, and isolates unpermitted companies', () => {
    const resultsA = searchCompanyRecords(sampleCompanyRecords(COMPANY_A), { query: 'Apex' });
    const resultsB = searchCompanyRecords(sampleCompanyRecords(COMPANY_B), { query: 'Apex' });

    const merged = mergeGlobalSearchResults([resultsA, resultsB, resultsA], 'Apex');
    // Deduplicated per (entityType, companyId, id)
    const keys = merged.map((r) => `${r.entityType}:${r.companyId}:${r.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    // Exact/prefix party title ranks above invoice subtitle matches
    expect(merged[0]!.entityType).toBe('party');
    expect(merged.every((r) => r.companyId === 'comp-a' || r.companyId === 'comp-b')).toBe(true);

    // Covers all 7 SEARCH_ENTITY_TYPES
    expect(SEARCH_ENTITY_TYPES).toEqual([
      'invoice',
      'bill',
      'party',
      'voucher',
      'employee',
      'project',
      'site',
    ]);
  });

  it('buildOfflineGlobalSearch searches synced companies with role and project scoping', () => {
    const syncA: SyncCompanyData = {
      summary: {
        id: 'comp-a',
        code: 'ALP',
        legalName: 'Alpha Infra Pvt Ltd',
        status: 'active',
        role: 'project_manager',
      },
      profile: {
        id: 'comp-a',
        code: 'ALP',
        legalName: 'Alpha Infra Pvt Ltd',
        tradeName: '',
        entityType: 'private_limited',
        addressLine1: '1 MG Road',
        addressLine2: '',
        city: 'Pune',
        stateCode: '27',
        pincode: '411001',
        pan: 'AABCA1234D',
        gstin: '',
        cin: '',
        tan: '',
        contactName: '',
        contactEmail: '',
        contactPhone: '',
        currency: 'INR',
        fyStartMonth: 4,
        status: 'active',
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
      assignedProjectIds: ['proj-1'],
      ledgerGroups: [],
      ledgers: [],
      financialYears: [],
      periodCloses: [],
      numberingRules: {},
      openingBalances: { year: null, lines: [] },
      dimensionValues: [
        {
          id: 'site-1',
          kind: 'site',
          code: 'SITE-NW',
          name: 'North Pier',
          projectId: 'proj-1',
          location: 'Bandra',
          status: 'active',
          active: true,
        },
        {
          id: 'site-2',
          kind: 'site',
          code: 'SITE-SEC',
          name: 'Secret Pier',
          projectId: 'proj-2',
          location: 'Thane',
          status: 'active',
          active: true,
        },
      ],
      projects: [
        {
          id: 'proj-1',
          companyId: 'comp-a',
          code: 'PRJ-1',
          name: 'Permitted Pier',
          status: 'active',
          clientId: null,
          clientName: null,
          location: 'Bandra',
          managerUserId: null,
          managerName: null,
          contractValuePaise: 1_000_000,
          startDate: '2026-04-01',
          endDate: null,
          notes: '',
          budgets: { labour: 0, subcontractor: 0, material: 0, equipment: 0, travel: 0, other: 0 },
          totalBudgetPaise: 0,
          siteCount: 1,
          createdAt: '2026-04-01T00:00:00.000Z',
          members: [],
          sites: [],
          attendance: [],
        },
        {
          id: 'proj-2',
          companyId: 'comp-a',
          code: 'PRJ-2',
          name: 'Restricted Pier',
          status: 'active',
          clientId: null,
          clientName: null,
          location: 'Thane',
          managerUserId: null,
          managerName: null,
          contractValuePaise: 2_000_000,
          startDate: '2026-04-01',
          endDate: null,
          notes: '',
          budgets: { labour: 0, subcontractor: 0, material: 0, equipment: 0, travel: 0, other: 0 },
          totalBudgetPaise: 0,
          siteCount: 1,
          createdAt: '2026-04-01T00:00:00.000Z',
          members: [],
          sites: [],
          attendance: [],
        },
      ],
      people: [],
      parties: [
        {
          id: 'emp-1',
          code: 'EMP-1',
          name: 'Pier Supervisor',
          type: 'employee',
          contactName: '',
          phone: '9800011122',
          email: 'pier@alpha.example',
          address: '',
          stateCode: '',
          pincode: '',
          pan: '',
          gstin: '',
          paymentTermsDays: null,
          creditLimitPaise: null,
          gradeId: null,
          active: true,
          createdAt: '2026-04-01T00:00:00.000Z',
        },
      ],
      partyDocuments: {},
      vouchers: [],
      bills: [],
      billAttachments: {},
      payments: [],
      recurringBills: [],
      invoices: [
        {
          id: 'inv-1',
          invoiceNumber: 'INV-00001',
          partyId: 'pty-1',
          partyName: 'CUS-1 · Alpha Client',
          invoiceDate: '2026-10-01',
          dueDate: '2026-10-30',
          projectId: 'proj-1',
          projectName: 'PRJ-1 · Permitted Pier',
          siteId: null,
          siteName: null,
          placeOfSupply: '27',
          interState: false,
          narration: 'Pier billing',
          status: 'posted',
          subtotalPaise: 100_000,
          taxPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalPaise: 100_000,
          retentionRateBp: 0,
          retentionPaise: 0,
          retentionReleaseDate: null,
          retentionReleasedPaise: 0,
          retentionLedgerId: null,
          retentionLedgerName: null,
          receivedPaise: 0,
          creditNotePaise: 0,
          nettedPaise: 0,
          lines: [],
          createdAt: '2026-10-01T00:00:00.000Z',
          approval: null,
          voucher: null,
          creditNotes: [],
          retentionReleases: [],
          receipts: [],
          nettings: [],
        },
        {
          id: 'inv-2',
          invoiceNumber: 'INV-00002',
          partyName: 'CUS-2 · Other Client',
          partyId: 'pty-2',
          invoiceDate: '2026-10-01',
          dueDate: '2026-10-30',
          projectId: 'proj-2',
          projectName: 'PRJ-2 · Restricted Pier',
          siteId: null,
          siteName: null,
          placeOfSupply: '27',
          interState: false,
          narration: 'Restricted Pier billing',
          status: 'posted',
          subtotalPaise: 200_000,
          taxPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalPaise: 200_000,
          retentionRateBp: 0,
          retentionPaise: 0,
          retentionReleaseDate: null,
          retentionReleasedPaise: 0,
          retentionLedgerId: null,
          retentionLedgerName: null,
          receivedPaise: 0,
          creditNotePaise: 0,
          nettedPaise: 0,
          lines: [],
          createdAt: '2026-10-01T00:00:00.000Z',
          approval: null,
          voucher: null,
          creditNotes: [],
          retentionReleases: [],
          receipts: [],
          nettings: [],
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
      approvalWorkflows: [],
      approvalRequests: [],
      auditEntries: [],
    };

    const res = buildOfflineGlobalSearch([syncA], { query: 'Pier', userId: 'pm-user' });
    // Prefix matches ('Pier Supervisor', 'Pier billing') rank ahead of substring matches ('Permitted Pier', 'North Pier').
    expect(res.results.map((r) => r.id)).toEqual(['emp-1', 'inv-1', 'proj-1', 'site-1']);
    expect(res.totalCount).toBe(4);

    // Filtered by entity type & limit
    const projectsOnly = buildOfflineGlobalSearch([syncA], {
      query: 'Pier',
      userId: 'pm-user',
      type: 'project',
    });
    expect(projectsOnly.results.map((r) => r.id)).toEqual(['proj-1']);

    const limited = buildOfflineGlobalSearch([syncA], {
      query: 'Pier',
      userId: 'pm-user',
      limit: 2,
    });
    expect(limited.results).toHaveLength(2);
    expect(limited.totalCount).toBe(4);
  });
});
