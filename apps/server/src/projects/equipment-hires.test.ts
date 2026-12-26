import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  billLines,
  bills,
  debitNotes,
  equipmentHires,
  parties,
  partyNettings,
  payableRetentionReleases,
  paymentAllocations,
  vouchers,
} from '@ledgerworks/db';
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
  insertLinesMock,
  validatePeriodAndYearMock,
  recordAuditMock,
  assertBilledInvoiceNotPeriodLockedMock,
} = vi.hoisted(() => ({
  loadProjectDetailsMock: vi.fn(),
  resolveOptionalProjectSiteMock: vi.fn(),
  ensureDefaultExpenseLedgerMock: vi.fn(),
  ensureStarterLedgerMock: vi.fn(),
  createDraftBillMock: vi.fn(),
  postBillMock: vi.fn(),
  insertLinesMock: vi.fn(),
  validatePeriodAndYearMock: vi.fn(),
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
  insertLines: insertLinesMock,
  validatePeriodAndYearForPosting: validatePeriodAndYearMock,
}));

vi.mock('../audit/audit', () => ({
  recordAudit: recordAuditMock,
}));

import {
  deleteEquipmentHireInTx,
  EquipmentHireError,
  recordEquipmentHireInTx,
  updateEquipmentHireInTx,
} from './equipment-hires';

const COMPANY_ID = '00000000-0000-4000-8000-000000000001';
const PROJECT_ID = '00000000-0000-4000-8000-000000000010';
const SITE_ID = '00000000-0000-4000-8000-000000000020';
const SUPPLIER_ID = '00000000-0000-4000-8000-000000000030';
const SUPPLIER_2_ID = '00000000-0000-4000-8000-000000000031';
const HIRE_ID = '00000000-0000-4000-8000-000000000040';
const BILL_ID = '00000000-0000-4000-8000-000000000050';
const VOUCHER_ID = '00000000-0000-4000-8000-000000000060';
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
  name: 'Warehouse Build',
  clientId: null,
  clientName: null,
  location: 'Kochi',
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
  hires: Array<Record<string, unknown>>;
  bills: Array<Record<string, unknown>>;
  billLines: Array<Record<string, unknown>>;
  vouchers: Array<Record<string, unknown>>;
  parties: Array<Record<string, unknown>>;
  paymentAllocations: Array<Record<string, unknown>>;
  debitNotes: Array<Record<string, unknown>>;
  partyNettings: Array<Record<string, unknown>>;
  payableRetentionReleases: Array<Record<string, unknown>>;
  executedSql: unknown[];
}

const pgDialect = new PgDialect();

function queryOf(expr: unknown): { sql: string; params: unknown[] } {
  if (!expr) return { sql: '', params: [] };
  return pgDialect.sqlToQuery(expr as SQL);
}

function makeFakeTx(state: FakeState): Transaction {
  const rowsForTable = (table: unknown): Array<Record<string, unknown>> => {
    if (table === equipmentHires) return state.hires;
    if (table === bills) return state.bills;
    if (table === billLines) return state.billLines;
    if (table === vouchers) return state.vouchers;
    if (table === parties) return state.parties;
    if (table === paymentAllocations) return state.paymentAllocations;
    if (table === debitNotes) return state.debitNotes;
    if (table === partyNettings) return state.partyNettings;
    if (table === payableRetentionReleases) return state.payableRetentionReleases;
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
        const { sql: sqlText, params } = queryOf(expr);
        const paramSet = new Set(params.map(String));
        if (table === parties) {
          return makeResult(state.parties.filter((p) => paramSet.has(String(p.id))));
        }
        if (table === equipmentHires) {
          if (sqlText.includes('<>')) {
            return makeResult(
              state.hires.filter(
                (h) => paramSet.has(String(h.billId)) && !paramSet.has(String(h.id)),
              ),
            );
          }
          return makeResult(state.hires.filter((h) => paramSet.has(String(h.id))));
        }
        if (table === bills) {
          if (sqlText.includes('<>')) {
            return makeResult([]);
          }
          return makeResult(
            state.bills.filter(
              (b) =>
                paramSet.has(String(b.id)) ||
                (Boolean(b.supplierInvoiceNumber) &&
                  paramSet.has(String(b.supplierInvoiceNumber))),
            ),
          );
        }
        if (table === vouchers) {
          return makeResult(state.vouchers.filter((v) => paramSet.has(String(v.id))));
        }
        if (table === paymentAllocations) {
          return makeResult(state.paymentAllocations.filter((x) => paramSet.has(String(x.billId))));
        }
        if (table === debitNotes) {
          return makeResult(state.debitNotes.filter((x) => paramSet.has(String(x.billId))));
        }
        if (table === partyNettings) {
          return makeResult(state.partyNettings.filter((x) => paramSet.has(String(x.billId))));
        }
        if (table === payableRetentionReleases) {
          return makeResult(
            state.payableRetentionReleases.filter((x) => paramSet.has(String(x.billId))),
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
    update: (table: unknown) => ({
      set: (patch: Record<string, unknown>) => ({
        where: async (expr: unknown) => {
          const { sql: sqlText, params } = queryOf(expr);
          const paramSet = new Set(params.map(String));
          for (const row of rowsForTable(table)) {
            if (table === vouchers && sqlText.includes('reversal_of_id')) {
              if (row.reversalOfId && paramSet.has(String(row.reversalOfId))) {
                Object.assign(row, patch);
              }
            } else if (paramSet.has(String(row.id))) {
              Object.assign(row, patch);
            }
          }
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async (expr: unknown) => {
        const { sql: sqlText, params } = queryOf(expr);
        const paramSet = new Set(params.map(String));
        const list = rowsForTable(table);
        for (let i = list.length - 1; i >= 0; i -= 1) {
          const row = list[i]!;
          if (table === billLines && paramSet.has(String(row.billId))) {
            list.splice(i, 1);
          } else if (table === vouchers && sqlText.includes('reversal_of_id')) {
            if (row.reversalOfId && paramSet.has(String(row.reversalOfId))) {
              list.splice(i, 1);
            }
          } else if (table === bills || table === equipmentHires || table === vouchers) {
            if (paramSet.has(String(row.id))) {
              list.splice(i, 1);
            }
          }
        }
      },
    }),
    execute: async (query: unknown) => {
      state.executedSql.push(query);
      return { rows: [] };
    },
  } as unknown as Transaction;
}

describe('equipment-hires auto supplier bill sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadProjectDetailsMock.mockResolvedValue([PROJECT]);
    resolveOptionalProjectSiteMock.mockResolvedValue({
      siteId: SITE_ID,
      sites: PROJECT.sites,
    });
    ensureDefaultExpenseLedgerMock.mockResolvedValue({
      id: EXPENSE_LEDGER_ID,
      name: 'Equipment Hire Charges',
      costCategory: 'equipment',
    });
    ensureStarterLedgerMock.mockResolvedValue({
      id: PAYABLE_LEDGER_ID,
      name: 'Trade Payables',
    });
    createDraftBillMock.mockResolvedValue({
      id: BILL_ID,
      supplierInvoiceNumber: 'EQH-20261201-000040',
    });
    postBillMock.mockResolvedValue({
      id: BILL_ID,
      supplierInvoiceNumber: 'EQH-20261201-000040',
    });
    validatePeriodAndYearMock.mockResolvedValue(undefined);
    insertLinesMock.mockResolvedValue(undefined);
    recordAuditMock.mockResolvedValue(undefined);
    assertBilledInvoiceNotPeriodLockedMock.mockResolvedValue(undefined);
  });

  function baseState(): FakeState {
    return {
      hires: [],
      bills: [],
      billLines: [],
      vouchers: [],
      parties: [
        {
          id: SUPPLIER_ID,
          code: 'SUP-001',
          name: 'JCB SHAREEF',
          type: 'supplier',
          active: true,
          paymentTermsDays: 15,
        },
        {
          id: SUPPLIER_2_ID,
          code: 'SUP-002',
          name: 'Apex Cranes',
          type: 'supplier',
          active: true,
          paymentTermsDays: 0,
        },
      ],
      paymentAllocations: [],
      debitNotes: [],
      partyNettings: [],
      payableRetentionReleases: [],
      executedSql: [],
    };
  }

  it('auto-creates and posts a non-billable supplier bill when recording hire with an active supplier', async () => {
    const state = baseState();
    const tx = makeFakeTx(state);

    await recordEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, {
      siteId: SITE_ID,
      equipment: 'JCB',
      supplierId: SUPPLIER_ID,
      startDate: '2026-12-01',
      rateBasis: 'hour',
      ratePaise: 130_000,
      durationMilli: 1_600,
      reference: '',
      notes: '',
      isBillable: false,
    });

    expect(createDraftBillMock).toHaveBeenCalledTimes(1);
    const billPayload = createDraftBillMock.mock.calls[0]![3] as Record<string, unknown>;
    expect(billPayload.partyId).toBe(SUPPLIER_ID);
    expect(billPayload.invoiceDate).toBe('2026-12-01');
    expect(billPayload.dueDate).toBe('2026-12-16');
    expect(billPayload.allowDuplicate).toBe(true);
    const lines = billPayload.lines as Array<Record<string, unknown>>;
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      ledgerId: EXPENSE_LEDGER_ID,
      quantityMilli: 1_600,
      ratePaise: 130_000,
      taxRate: 0,
      projectId: PROJECT_ID,
      siteId: SITE_ID,
      costCategory: 'equipment',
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

    expect(state.hires).toHaveLength(1);
    expect(state.hires[0]!.billId).toBe(BILL_ID);
    expect(state.hires[0]!.amountPaise).toBe(208_000);
  });

  it('does not create a supplier bill when recording equipment hire without a supplier', async () => {
    const state = baseState();
    const tx = makeFakeTx(state);

    await recordEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, {
      siteId: SITE_ID,
      equipment: 'Concrete Mixer',
      supplierId: null,
      startDate: '2026-12-01',
      rateBasis: 'day',
      ratePaise: 150_000,
      durationMilli: 2_000,
    });

    expect(createDraftBillMock).not.toHaveBeenCalled();
    expect(postBillMock).not.toHaveBeenCalled();
    expect(state.hires).toHaveLength(1);
    expect(state.hires[0]!.billId).toBeNull();
  });

  it('syncs linked bill & voucher on edit, deletes when supplier removed, and creates when supplier added', async () => {
    const state = baseState();
    state.hires.push({
      id: HIRE_ID,
      projectId: PROJECT_ID,
      siteId: SITE_ID,
      equipment: 'JCB',
      supplierId: SUPPLIER_ID,
      billId: BILL_ID,
      startDate: '2026-12-01',
      endDate: null,
      rateBasis: 'hour',
      ratePaise: 130_000,
      durationMilli: 1_600,
      amountPaise: 208_000,
      reference: '',
      notes: '',
      isBillable: false,
      billedInvoiceId: null,
    });
    state.bills.push({
      id: BILL_ID,
      partyId: SUPPLIER_ID,
      supplierInvoiceNumber: 'EQH-20261201-000040',
      invoiceDate: '2026-12-01',
      dueDate: '2026-12-16',
      status: 'posted',
      voucherId: VOUCHER_ID,
      subtotalPaise: 208_000,
      taxPaise: 0,
      totalPaise: 208_000,
    });
    state.vouchers.push({
      id: VOUCHER_ID,
      voucherDate: '2026-12-01',
      status: 'posted',
      reversalOfId: null,
    });
    const tx = makeFakeTx(state);

    // 1. Update duration and supplier -> updates bill & voucher in place
    await updateEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID, {
      durationMilli: 2_000,
      supplierId: SUPPLIER_2_ID,
    });

    expect(state.bills).toHaveLength(1);
    expect(state.bills[0]).toMatchObject({
      id: BILL_ID,
      partyId: SUPPLIER_2_ID,
      subtotalPaise: 260_000,
      totalPaise: 260_000,
      dueDate: '2026-12-01',
    });
    expect(state.billLines).toHaveLength(1);
    expect(state.billLines[0]).toMatchObject({
      billId: BILL_ID,
      quantityMilli: 2_000,
      amountPaise: 260_000,
      billableStatus: 'non_billable',
      costCategory: 'equipment',
    });
    expect(insertLinesMock).toHaveBeenCalledTimes(1);
    expect(insertLinesMock.mock.calls[0]![3]).toEqual([
      {
        ledgerId: EXPENSE_LEDGER_ID,
        debitPaise: 260_000,
        creditPaise: 0,
        dimensions: { project: PROJECT_ID, site: SITE_ID },
        partyId: null,
      },
      {
        ledgerId: PAYABLE_LEDGER_ID,
        debitPaise: 0,
        creditPaise: 260_000,
        partyId: SUPPLIER_2_ID,
      },
    ]);

    // 2. Remove supplier -> deletes linked bill & voucher
    await updateEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID, {
      supplierId: null,
    });

    expect(state.hires[0]!.billId).toBeNull();
    expect(state.bills).toHaveLength(0);
    expect(state.vouchers).toHaveLength(0);

    // 3. Re-add supplier -> creates & posts a new bill
    await updateEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID, {
      supplierId: SUPPLIER_ID,
    });

    expect(createDraftBillMock).toHaveBeenCalledTimes(1);
    expect(postBillMock).toHaveBeenCalledTimes(1);
    expect(state.hires[0]!.billId).toBe(BILL_ID);
  });

  it('blocks accounting edits and deletes when linked bill has allocations, but allows notes change', async () => {
    const state = baseState();
    state.hires.push({
      id: HIRE_ID,
      projectId: PROJECT_ID,
      siteId: SITE_ID,
      equipment: 'JCB',
      supplierId: SUPPLIER_ID,
      billId: BILL_ID,
      startDate: '2026-12-01',
      endDate: null,
      rateBasis: 'hour',
      ratePaise: 130_000,
      durationMilli: 1_600,
      amountPaise: 208_000,
      reference: '',
      notes: '',
      isBillable: false,
      billedInvoiceId: null,
    });
    state.bills.push({
      id: BILL_ID,
      partyId: SUPPLIER_ID,
      supplierInvoiceNumber: 'EQH-20261201-000040',
      invoiceDate: '2026-12-01',
      status: 'posted',
      voucherId: VOUCHER_ID,
    });
    state.paymentAllocations.push({ id: 'alloc-1', billId: BILL_ID });
    const tx = makeFakeTx(state);

    // Non-accounting edit (notes) succeeds
    await updateEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID, {
      notes: 'Operator stayed late',
    });
    expect(state.hires[0]!.notes).toBe('Operator stayed late');

    // Accounting edit throws 409
    await expect(
      updateEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID, {
        durationMilli: 3_000,
      }),
    ).rejects.toMatchObject({ status: 409 });

    // Delete throws 409
    await expect(
      deleteEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID),
    ).rejects.toSatisfy((err: unknown) => err instanceof EquipmentHireError && err.status === 409);
  });

  it('deletes both the equipment hire and its unallocated linked bill & voucher', async () => {
    const state = baseState();
    state.hires.push({
      id: HIRE_ID,
      projectId: PROJECT_ID,
      siteId: SITE_ID,
      equipment: 'JCB',
      supplierId: SUPPLIER_ID,
      billId: BILL_ID,
      startDate: '2026-12-01',
      endDate: null,
      rateBasis: 'hour',
      ratePaise: 130_000,
      durationMilli: 1_600,
      amountPaise: 208_000,
      reference: '',
      notes: '',
      isBillable: false,
      billedInvoiceId: null,
    });
    state.bills.push({
      id: BILL_ID,
      partyId: SUPPLIER_ID,
      supplierInvoiceNumber: 'EQH-20261201-000040',
      invoiceDate: '2026-12-01',
      status: 'posted',
      voucherId: VOUCHER_ID,
    });
    state.vouchers.push({
      id: VOUCHER_ID,
      voucherDate: '2026-12-01',
      status: 'posted',
      reversalOfId: null,
    });
    const tx = makeFakeTx(state);

    await deleteEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID);

    expect(state.hires).toHaveLength(0);
    expect(state.bills).toHaveLength(0);
    expect(state.vouchers).toHaveLength(0);
    expect(recordAuditMock).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ entityType: 'bill', entityId: BILL_ID, action: 'delete' }),
    );
  });

  it('derives duration from start and end meter readings and includes reading text in bill', async () => {
    const state = baseState();
    const tx = makeFakeTx(state);

    await recordEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, {
      siteId: SITE_ID,
      equipment: 'JCB 3DX',
      supplierId: SUPPLIER_ID,
      startDate: '2026-12-01',
      rateBasis: 'hour',
      ratePaise: 130_000,
      durationMilli: 0,
      startReadingMilli: 100_000,
      endReadingMilli: 101_600,
    });

    expect(state.hires).toHaveLength(1);
    expect(state.hires[0]).toMatchObject({
      startReadingMilli: 100_000,
      endReadingMilli: 101_600,
      durationMilli: 1_600,
      amountPaise: 208_000,
    });
    const billBody = createDraftBillMock.mock.calls[0]?.[3] as {
      narration: string;
      lines: Array<{ description: string }>;
    };
    expect(billBody.narration).toContain('reading 100 → 101.6');
    expect(billBody.lines[0]?.description).toContain('reading 100 → 101.6');
  });

  it('deletes paired reversal voucher when deleting an equipment hire whose bill was reversed', async () => {
    const state = baseState();
    state.hires.push({
      id: HIRE_ID,
      projectId: PROJECT_ID,
      siteId: SITE_ID,
      equipment: 'JCB',
      supplierId: SUPPLIER_ID,
      billId: BILL_ID,
      startDate: '2026-12-01',
      endDate: null,
      rateBasis: 'hour',
      ratePaise: 130_000,
      durationMilli: 1_600,
      amountPaise: 208_000,
      reference: '',
      notes: '',
      isBillable: false,
      billedInvoiceId: null,
    });
    state.bills.push({
      id: BILL_ID,
      partyId: SUPPLIER_ID,
      supplierInvoiceNumber: 'EQH-20261201-000040',
      invoiceDate: '2026-12-01',
      status: 'posted',
      voucherId: VOUCHER_ID,
    });
    state.vouchers.push(
      {
        id: VOUCHER_ID,
        voucherDate: '2026-12-01',
        status: 'posted',
        reversalOfId: null,
      },
      {
        id: '00000000-0000-4000-8000-000000000099',
        voucherDate: '2026-12-02',
        status: 'posted',
        reversalOfId: VOUCHER_ID,
      },
    );
    const tx = makeFakeTx(state);

    await deleteEquipmentHireInTx(tx, { id: COMPANY_ID }, ACTOR, PROJECT, HIRE_ID);

    expect(state.hires).toHaveLength(0);
    expect(state.bills).toHaveLength(0);
    expect(state.vouchers).toHaveLength(0);
  });
});
