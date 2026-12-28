import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { bills, materialMovements, materials, parties } from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { ProjectDetail } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

const {
  loadProjectDetailsMock,
  resolveOptionalProjectSiteMock,
  ensureDefaultExpenseLedgerMock,
  ensureStarterLedgerMock,
  createDraftBillMock,
  postBillMock,
  recordAuditMock,
  assertBilledInvoiceNotPeriodLockedMock,
} = vi.hoisted(() => ({
  loadProjectDetailsMock: vi.fn(),
  resolveOptionalProjectSiteMock: vi.fn(),
  ensureDefaultExpenseLedgerMock: vi.fn(),
  ensureStarterLedgerMock: vi.fn(),
  createDraftBillMock: vi.fn(),
  postBillMock: vi.fn(),
  recordAuditMock: vi.fn(),
  assertBilledInvoiceNotPeriodLockedMock: vi.fn(),
}));

vi.mock('./routes', () => ({
  loadProjectDetailsInTx: loadProjectDetailsMock,
}));

vi.mock('./default-site', () => ({
  resolveOptionalProjectSiteInTx: resolveOptionalProjectSiteMock,
}));

vi.mock('./period-lock', () => ({
  assertBilledInvoiceNotPeriodLockedInTx: assertBilledInvoiceNotPeriodLockedMock,
}));

vi.mock('../chart/chart', () => ({
  ensureDefaultExpenseLedgerInTx: ensureDefaultExpenseLedgerMock,
  ensureStarterLedgerInTx: ensureStarterLedgerMock,
}));

vi.mock('../bills/routes', () => ({
  BillError: class BillError extends Error {
    constructor(
      readonly status: number,
      readonly body: { code: string; message: string },
    ) {
      super(body.message);
    }
  },
  createDraftBillInTx: createDraftBillMock,
  postBillInTx: postBillMock,
}));

vi.mock('../vouchers/routes', () => ({
  PostingError: class PostingError extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

vi.mock('../audit/audit', () => ({
  recordAudit: recordAuditMock,
}));

import { recordMaterialReceiptInTx } from './materials';

const COMPANY_ID = '00000000-0000-4000-8000-000000000001';
const PROJECT_ID = '00000000-0000-4000-8000-000000000010';
const SITE_ID = '00000000-0000-4000-8000-000000000020';
const MATERIAL_ID = '00000000-0000-4000-8000-000000000025';
const SUPPLIER_ID = '00000000-0000-4000-8000-000000000030';
const BILL_ID = '00000000-0000-4000-8000-000000000050';
const EXISTING_BILL_ID = '00000000-0000-4000-8000-000000000051';
const EXPENSE_LEDGER_ID = '00000000-0000-4000-8000-000000000070';
const PAYABLE_LEDGER_ID = '00000000-0000-4000-8000-000000000071';

const ACTOR: AuthUser = {
  id: '00000000-0000-4000-8000-000000000099',
  email: 'accountant@example.com',
  displayName: 'Accountant',
  mfaEnabled: false,
  mfaSetupRequired: false,
  isOwner: false,
};

const PROJECT: ProjectDetail = {
  id: PROJECT_ID,
  companyId: COMPANY_ID,
  code: 'PRJ-1',
  name: 'Baner Heights',
  clientId: null,
  clientName: null,
  location: 'Pune',
  startDate: '2026-01-01',
  endDate: null,
  contractValuePaise: 1_000_000_00,
  status: 'active',
  managerUserId: ACTOR.id,
  managerName: ACTOR.displayName,
  notes: '',
  sites: [
    {
      id: SITE_ID,
      projectId: PROJECT_ID,
      code: 'MAIN',
      name: 'Main Site',
      location: '',
      status: 'active',
      managerUserId: null,
      managerName: null,
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  siteCount: 1,
  attendance: [],
  members: [],
  budgets: { labour: 0, subcontractor: 0, material: 0, equipment: 0, travel: 0, other: 0 },
  totalBudgetPaise: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

interface FakeState {
  materials: Array<Record<string, unknown>>;
  movements: Array<Record<string, unknown>>;
  parties: Array<Record<string, unknown>>;
  bills: Array<Record<string, unknown>>;
}

const pgDialect = new PgDialect();

function queryOf(expr: unknown): { sql: string; params: unknown[] } {
  if (!expr) return { sql: '', params: [] };
  return pgDialect.sqlToQuery(expr as SQL);
}

function makeFakeTx(state: FakeState): Transaction {
  const rowsForTable = (table: unknown): Array<Record<string, unknown>> => {
    if (table === materials) return state.materials;
    if (table === materialMovements) return state.movements;
    if (table === parties) return state.parties;
    if (table === bills) return state.bills;
    return [];
  };

  const selectChain = (table: unknown) => {
    const makeResult = (rows: Array<Record<string, unknown>>) => {
      const p = Promise.resolve(rows) as Promise<Array<Record<string, unknown>>> & {
        for: () => unknown;
        limit: () => unknown;
      };
      p.for = () => p;
      p.limit = () => p;
      return p;
    };
    const chain: Record<string, unknown> = {
      from: (t: unknown) => selectChain(t),
      where: (expr: unknown) => {
        const { params } = queryOf(expr);
        const paramSet = new Set(params.map(String));
        if (table === materials) {
          return makeResult(state.materials.filter((m) => paramSet.has(String(m.id))));
        }
        if (table === parties) {
          return makeResult(state.parties.filter((p) => paramSet.has(String(p.id))));
        }
        if (table === bills) {
          return makeResult(
            state.bills.filter(
              (b) =>
                paramSet.has(String(b.id)) ||
                (Boolean(b.supplierInvoiceNumber) && paramSet.has(String(b.supplierInvoiceNumber))),
            ),
          );
        }
        return makeResult(rowsForTable(table));
      },
      for: () => chain,
      limit: () => chain,
    };
    return chain;
  };

  return {
    select: () => selectChain(null),
    insert: (table: unknown) => ({
      values: async (val: Record<string, unknown>) => {
        rowsForTable(table).push({ ...val });
      },
    }),
  } as unknown as Transaction;
}

describe('materials receipt auto supplier bill sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadProjectDetailsMock.mockResolvedValue([PROJECT]);
    resolveOptionalProjectSiteMock.mockResolvedValue({
      siteId: SITE_ID,
      sites: PROJECT.sites,
    });
    ensureDefaultExpenseLedgerMock.mockResolvedValue({
      id: EXPENSE_LEDGER_ID,
      name: 'Material Purchases',
      costCategory: 'material',
    });
    ensureStarterLedgerMock.mockResolvedValue({
      id: PAYABLE_LEDGER_ID,
      name: 'Trade Payables',
    });
    createDraftBillMock.mockResolvedValue({
      id: BILL_ID,
      supplierInvoiceNumber: 'GRN-101',
    });
    postBillMock.mockResolvedValue({
      id: BILL_ID,
      supplierInvoiceNumber: 'GRN-101',
    });
    recordAuditMock.mockResolvedValue(undefined);
    assertBilledInvoiceNotPeriodLockedMock.mockResolvedValue(undefined);
  });

  function baseState(): FakeState {
    return {
      materials: [
        {
          id: MATERIAL_ID,
          code: 'CEM-OPC',
          name: 'OPC 53 Cement',
          unit: 'bag',
          active: true,
        },
      ],
      movements: [],
      parties: [
        {
          id: SUPPLIER_ID,
          code: 'SUP-001',
          name: 'Deccan Cement Traders',
          type: 'supplier',
          active: true,
          paymentTermsDays: 30,
        },
      ],
      bills: [
        {
          id: EXISTING_BILL_ID,
          partyId: SUPPLIER_ID,
          supplierInvoiceNumber: 'SUP-INV-99',
        },
      ],
    };
  }

  it('[FR-009] [evidence:unit_test] auto-creates and posts a non-billable supplier bill when recording GRN with an active supplier', async () => {
    const state = baseState();
    const tx = makeFakeTx(state);

    await recordMaterialReceiptInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, {
      siteId: SITE_ID,
      materialId: MATERIAL_ID,
      movementDate: '2026-12-01',
      quantityMilli: 100_000,
      ratePaise: 40_000,
      supplierId: SUPPLIER_ID,
      reference: 'GRN-101',
      notes: '',
    });

    expect(createDraftBillMock).toHaveBeenCalledTimes(1);
    const billPayload = createDraftBillMock.mock.calls[0]![3] as Record<string, unknown>;
    expect(billPayload.partyId).toBe(SUPPLIER_ID);
    expect(billPayload.supplierInvoiceNumber).toBe('GRN-101');
    expect(billPayload.invoiceDate).toBe('2026-12-01');
    expect(billPayload.dueDate).toBe('2026-12-31');
    expect(billPayload.allowDuplicate).toBe(true);
    const lines = billPayload.lines as Array<Record<string, unknown>>;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      ledgerId: EXPENSE_LEDGER_ID,
      quantityMilli: 100_000,
      ratePaise: 40_000,
      taxRate: 0,
      projectId: PROJECT_ID,
      siteId: SITE_ID,
      costCategory: 'material',
      billableStatus: 'non_billable',
      clientId: null,
    });

    expect(postBillMock).toHaveBeenCalledTimes(1);
    expect(postBillMock.mock.calls[0]![2]).toBe(BILL_ID);
    expect(postBillMock.mock.calls[0]![3]).toMatchObject({
      payableLedgerId: PAYABLE_LEDGER_ID,
      taxLedgerId: null,
      tdsLedgerId: null,
    });
    expect(postBillMock.mock.calls[0]![6]).toMatchObject({ system: true });

    expect(state.movements).toHaveLength(1);
    expect(state.movements[0]!.billId).toBe(BILL_ID);
    expect(state.movements[0]!.valuePaise).toBe(4_000_000);
  });

  it('does not create a supplier bill when recording GRN without a supplier', async () => {
    const state = baseState();
    const tx = makeFakeTx(state);

    await recordMaterialReceiptInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, {
      siteId: SITE_ID,
      materialId: MATERIAL_ID,
      movementDate: '2026-12-01',
      quantityMilli: 50_000,
      ratePaise: 40_000,
      supplierId: null,
      reference: 'GRN-102',
    });

    expect(createDraftBillMock).not.toHaveBeenCalled();
    expect(postBillMock).not.toHaveBeenCalled();
    expect(state.movements).toHaveLength(1);
    expect(state.movements[0]!.billId).toBeNull();
  });

  it('links an explicit billId without creating a duplicate supplier bill', async () => {
    const state = baseState();
    const tx = makeFakeTx(state);

    await recordMaterialReceiptInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, {
      siteId: SITE_ID,
      materialId: MATERIAL_ID,
      movementDate: '2026-12-01',
      quantityMilli: 50_000,
      ratePaise: 40_000,
      supplierId: SUPPLIER_ID,
      billId: EXISTING_BILL_ID,
      reference: 'GRN-103',
    });

    expect(createDraftBillMock).not.toHaveBeenCalled();
    expect(postBillMock).not.toHaveBeenCalled();
    expect(state.movements).toHaveLength(1);
    expect(state.movements[0]!.billId).toBe(EXISTING_BILL_ID);
  });
});
