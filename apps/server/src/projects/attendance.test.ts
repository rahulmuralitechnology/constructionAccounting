import { describe, expect, it, vi } from 'vitest';
import { auditLog, billLines, bills, labourAttendance, parties } from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { ProjectDetail } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

const {
  loadProjectDetailsMock,
  ensureDefaultExpenseLedgerMock,
  ensureStarterLedgerMock,
  createDraftBillMock,
  postBillMock,
} = vi.hoisted(() => ({
  loadProjectDetailsMock: vi.fn(),
  ensureDefaultExpenseLedgerMock: vi.fn(),
  ensureStarterLedgerMock: vi.fn(),
  createDraftBillMock: vi.fn(),
  postBillMock: vi.fn(),
}));

vi.mock('./routes', () => ({
  loadProjectDetailsInTx: loadProjectDetailsMock,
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

import {
  AttendanceError,
  createAttendanceWithBillsInTx,
  toggleAttendanceBillableInTx,
} from './attendance';

interface FakeAttendanceRow {
  id: string;
  companyId: string;
  projectId: string;
  siteId: string;
  contractorId: string;
  workDate: string;
  activity: string;
  workers: number;
  hoursCenti: number;
  otRatePaise?: number;
  notes: string;
  isBillable: boolean;
  billedBillId: string | null;
  billedBillLineId: string | null;
  billedOtBillLineId: string | null;
}

interface FakeBillRow {
  id: string;
  status: string;
  updatedAt: Date;
}

interface FakeBillLineRow {
  id: string;
  billId: string;
  lineNo: number;
  description: string;
  siteId: string | null;
  billableStatus: string;
  clientId: string | null;
  billedInvoiceId: string | null;
}

interface FakePartyRow {
  id: string;
  type: string;
  active: boolean;
}

const PROJECT_ID = '01950000-0000-7000-8000-000000000001';
const COMPANY_ID = '01950000-0000-7000-8000-000000000002';
const CLIENT_ID = '01950000-0000-7000-8000-000000000003';
const SITE_ID = '01950000-0000-7000-8000-000000000004';
const CONTRACTOR_ID = '01950000-0000-7000-8000-000000000005';
const BILL_ID = '01950000-0000-7000-8000-000000000006';
const LINE_1_ID = '01950000-0000-7000-8000-000000000007';
const LINE_2_ID = '01950000-0000-7000-8000-000000000008';
const ATT_1_ID = '01950000-0000-7000-8000-000000000011';
const ATT_2_ID = '01950000-0000-7000-8000-000000000012';
const INVOICE_ID = '01950000-0000-7000-8000-000000000099';

const ACTOR: AuthUser = {
  id: '01950000-0000-7000-8000-000000000010',
  email: 'accountant@example.com',
  displayName: 'Test Accountant',
  mfaEnabled: false,
  mfaSetupRequired: false,
  isOwner: false,
};

const PROJECT: ProjectDetail = {
  id: PROJECT_ID,
  code: 'PR-1',
  name: 'Test Project',
  clientId: CLIENT_ID,
  clientName: 'C1 · Test Client',
  status: 'active',
} as ProjectDetail;

function createFakeTx(seed: {
  attendance: FakeAttendanceRow[];
  bills: FakeBillRow[];
  billLines: FakeBillLineRow[];
  parties: FakePartyRow[];
}) {
  const attendanceRows = seed.attendance.map((r) => ({ ...r }));
  const billRows = seed.bills.map((r) => ({ ...r }));
  const billLineRows = seed.billLines.map((r) => ({ ...r }));
  const partyRows = seed.parties.map((r) => ({ ...r }));
  const audits: Record<string, unknown>[] = [];

  // Map tables to simple sequential query filters based on current call order / table
  let lastSelectTable: unknown = null;
  const lastWhereContext: { table: unknown; rows: unknown[] } | null = null;

  const makeSelectChain = (rows: unknown[]) => {
    const chain = Object.assign(Promise.resolve(rows), {
      where: () => {
        // Infer exact subset by inspecting call site args via global/test-level or table heuristics
        return makeWhereChain(rows);
      },
      orderBy: () => makeWhereChain(rows),
      for: () => Promise.resolve(rows),
    });
    return chain;
  };

  // Better: inspect Drizzle SQL expression chunks recursively for UUIDs / literals so where() filters accurately.
  const extractStrings = (node: unknown, out: string[] = []): string[] => {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const item of node) extractStrings(item, out);
      return out;
    }
    const rec = node as Record<string, unknown>;
    if ('value' in rec) {
      if (Array.isArray(rec.value)) {
        for (const item of rec.value) {
          if (typeof item === 'string' || typeof item === 'boolean') out.push(String(item));
        }
      } else if (typeof rec.value === 'string' || typeof rec.value === 'boolean') {
        out.push(String(rec.value));
      }
    }
    if ('queryChunks' in rec) extractStrings(rec.queryChunks, out);
    return out;
  };

  const extractColumns = (node: unknown, out: string[] = []): string[] => {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const item of node) extractColumns(item, out);
      return out;
    }
    const rec = node as Record<string, unknown>;
    if ('name' in rec && typeof rec.name === 'string' && 'table' in rec) {
      out.push(rec.name);
    }
    if ('queryChunks' in rec) extractColumns(rec.queryChunks, out);
    return out;
  };

  const filterRows = (table: unknown, cond: unknown): unknown[] => {
    const vals = extractStrings(cond);
    const cols = extractColumns(cond);

    if (table === labourAttendance) {
      return attendanceRows.filter((r) => {
        if (cols.includes('id') && cols.includes('project_id')) {
          return vals.includes(r.id) && vals.includes(r.projectId);
        }
        if (cols.includes('billed_bill_id') && cols.includes('is_billable')) {
          // sibling query: billedBillId = ..., isBillable = true, id != ...
          return (
            r.billedBillId !== null &&
            vals.includes(r.billedBillId) &&
            r.isBillable === true &&
            !vals.includes(r.id)
          );
        }
        if (cols.includes('id')) {
          return vals.includes(r.id);
        }
        return true;
      });
    }
    if (table === bills) {
      return billRows.filter((r) => !cols.includes('id') || vals.includes(r.id));
    }
    if (table === billLines) {
      return billLineRows.filter((r) => {
        if (cols.includes('id')) return vals.includes(r.id);
        if (cols.includes('bill_id')) return vals.includes(r.billId);
        return true;
      });
    }
    if (table === parties) {
      return partyRows.filter((r) => !cols.includes('id') || vals.includes(r.id));
    }
    return [];
  };

  const makeWhereChain = (rows: unknown[]) =>
    Object.assign(Promise.resolve(rows), {
      orderBy: () => makeWhereChain(rows),
      for: () => Promise.resolve(rows),
    });

  const tx = {
    select: () => ({
      from: (table: unknown) => {
        lastSelectTable = table;
        const all =
          table === labourAttendance
            ? attendanceRows
            : table === bills
              ? billRows
              : table === billLines
                ? billLineRows
                : table === parties
                  ? partyRows
                  : [];
        void lastSelectTable;
        void lastWhereContext;
        return {
          where: (cond: unknown) => makeWhereChain(filterRows(table, cond)),
          orderBy: () => makeWhereChain(all),
          for: () => Promise.resolve(all),
        };
      },
    }),
    update: (table: unknown) => ({
      set: (patch: Record<string, unknown>) => ({
        where: async (cond: unknown) => {
          const matched = filterRows(table, cond);
          for (const item of matched) {
            Object.assign(item as Record<string, unknown>, patch);
          }
          return matched;
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: async (row: Record<string, unknown>) => {
        if (table === auditLog) audits.push(row);
        if (table === labourAttendance) {
          attendanceRows.push({
            ...(row as unknown as FakeAttendanceRow),
            billedBillId: (row.billedBillId as string | null | undefined) ?? null,
            billedBillLineId: (row.billedBillLineId as string | null | undefined) ?? null,
            billedOtBillLineId: (row.billedOtBillLineId as string | null | undefined) ?? null,
          });
        }
      },
    }),
  } as unknown as Transaction;

  void makeSelectChain;
  return { tx, attendanceRows, billRows, billLineRows, audits };
}

describe('toggleAttendanceBillableInTx', () => {
  it('syncs bill_lines billableStatus and clientId when toggling a billed attendance row', async () => {
    loadProjectDetailsMock.mockResolvedValue([PROJECT]);
    const state = createFakeTx({
      attendance: [
        {
          id: ATT_1_ID,
          companyId: COMPANY_ID,
          projectId: PROJECT_ID,
          siteId: SITE_ID,
          contractorId: CONTRACTOR_ID,
          workDate: '2026-12-04',
          activity: 'POLISHING',
          workers: 8,
          hoursCenti: 4000,
          notes: '',
          isBillable: false,
          billedBillId: BILL_ID,
          billedBillLineId: LINE_1_ID,
          billedOtBillLineId: null,
        },
      ],
      bills: [{ id: BILL_ID, status: 'posted', updatedAt: new Date('2026-12-04T00:00:00Z') }],
      billLines: [
        {
          id: LINE_1_ID,
          billId: BILL_ID,
          lineNo: 1,
          description: 'POLISHING · S1 · labour man-days',
          siteId: SITE_ID,
          billableStatus: 'non_billable',
          clientId: null,
          billedInvoiceId: null,
        },
      ],
      parties: [{ id: CLIENT_ID, type: 'customer', active: true }],
    });

    await toggleAttendanceBillableInTx(
      state.tx,
      { id: COMPANY_ID },
      ACTOR,
      PROJECT,
      ATT_1_ID,
      { isBillable: true },
    );

    expect(state.attendanceRows[0]!.isBillable).toBe(true);
    expect(state.billLineRows[0]).toMatchObject({
      billableStatus: 'billable',
      clientId: CLIENT_ID,
    });

    await toggleAttendanceBillableInTx(
      state.tx,
      { id: COMPANY_ID },
      ACTOR,
      PROJECT,
      ATT_1_ID,
      { isBillable: false },
    );

    expect(state.attendanceRows[0]!.isBillable).toBe(false);
    expect(state.billLineRows[0]).toMatchObject({
      billableStatus: 'non_billable',
      clientId: null,
    });
  });

  it('matches legacy rows without billedBillLineId and keeps line billable if another sibling is billable', async () => {
    loadProjectDetailsMock.mockResolvedValue([PROJECT]);
    const state = createFakeTx({
      attendance: [
        {
          id: ATT_1_ID,
          companyId: COMPANY_ID,
          projectId: PROJECT_ID,
          siteId: SITE_ID,
          contractorId: CONTRACTOR_ID,
          workDate: '2026-12-04',
          activity: 'POLISHING',
          workers: 8,
          hoursCenti: 4000,
          notes: '',
          isBillable: false,
          billedBillId: BILL_ID,
          billedBillLineId: null,
          billedOtBillLineId: null,
        },
        {
          id: ATT_2_ID,
          companyId: COMPANY_ID,
          projectId: PROJECT_ID,
          siteId: SITE_ID,
          contractorId: CONTRACTOR_ID,
          workDate: '2026-12-04',
          activity: 'POLISHING',
          workers: 5,
          hoursCenti: 4000,
          notes: '',
          isBillable: true,
          billedBillId: BILL_ID,
          billedBillLineId: null,
          billedOtBillLineId: null,
        },
      ],
      bills: [{ id: BILL_ID, status: 'posted', updatedAt: new Date('2026-12-04T00:00:00Z') }],
      billLines: [
        {
          id: LINE_1_ID,
          billId: BILL_ID,
          lineNo: 1,
          description: 'POLISHING · S1 · labour man-days',
          siteId: SITE_ID,
          billableStatus: 'non_billable',
          clientId: null,
          billedInvoiceId: null,
        },
        {
          id: LINE_2_ID,
          billId: BILL_ID,
          lineNo: 2,
          description: 'HELPER · S1 · labour man-days',
          siteId: SITE_ID,
          billableStatus: 'non_billable',
          clientId: null,
          billedInvoiceId: null,
        },
      ],
      parties: [{ id: CLIENT_ID, type: 'customer', active: true }],
    });

    await toggleAttendanceBillableInTx(
      state.tx,
      { id: COMPANY_ID },
      ACTOR,
      PROJECT,
      ATT_1_ID,
      { isBillable: true },
    );

    expect(state.attendanceRows[0]!.billedBillLineId).toBe(LINE_1_ID);
    expect(state.billLineRows[0]).toMatchObject({
      billableStatus: 'billable',
      clientId: CLIENT_ID,
    });
    expect(state.billLineRows[1]).toMatchObject({
      billableStatus: 'non_billable',
      clientId: null,
    });

    // Toggling ATT_1_ID back to false should keep LINE_1_ID billable because ATT_2_ID is still billable.
    await toggleAttendanceBillableInTx(
      state.tx,
      { id: COMPANY_ID },
      ACTOR,
      PROJECT,
      ATT_1_ID,
      { isBillable: false },
    );

    expect(state.attendanceRows[0]!.isBillable).toBe(false);
    expect(state.billLineRows[0]).toMatchObject({
      billableStatus: 'billable',
      clientId: CLIENT_ID,
    });
  });

  it('rejects toggling when the linked bill line has already been billed on a client invoice', async () => {
    loadProjectDetailsMock.mockResolvedValue([PROJECT]);
    const state = createFakeTx({
      attendance: [
        {
          id: ATT_1_ID,
          companyId: COMPANY_ID,
          projectId: PROJECT_ID,
          siteId: SITE_ID,
          contractorId: CONTRACTOR_ID,
          workDate: '2026-12-04',
          activity: 'POLISHING',
          workers: 8,
          hoursCenti: 4000,
          notes: '',
          isBillable: true,
          billedBillId: BILL_ID,
          billedBillLineId: LINE_1_ID,
          billedOtBillLineId: null,
        },
      ],
      bills: [{ id: BILL_ID, status: 'posted', updatedAt: new Date('2026-12-04T00:00:00Z') }],
      billLines: [
        {
          id: LINE_1_ID,
          billId: BILL_ID,
          lineNo: 1,
          description: 'POLISHING · S1 · labour man-days',
          siteId: SITE_ID,
          billableStatus: 'billable',
          clientId: CLIENT_ID,
          billedInvoiceId: INVOICE_ID,
        },
      ],
      parties: [{ id: CLIENT_ID, type: 'customer', active: true }],
    });

    await expect(
      toggleAttendanceBillableInTx(state.tx, { id: COMPANY_ID }, ACTOR, PROJECT, ATT_1_ID, {
        isBillable: false,
      }),
    ).rejects.toMatchObject({
      status: 409,
    } satisfies Partial<AttendanceError>);
  });

  it('syncs both billedBillLineId and billedOtBillLineId when toggling billable and blocks if OT line is invoiced', async () => {
    loadProjectDetailsMock.mockResolvedValue([PROJECT]);
    const state = createFakeTx({
      attendance: [
        {
          id: ATT_1_ID,
          companyId: COMPANY_ID,
          projectId: PROJECT_ID,
          siteId: SITE_ID,
          contractorId: CONTRACTOR_ID,
          workDate: '2026-12-08',
          activity: 'POLISHING',
          workers: 8,
          hoursCenti: 1000,
          otRatePaise: 20_000,
          notes: '',
          isBillable: false,
          billedBillId: BILL_ID,
          billedBillLineId: LINE_1_ID,
          billedOtBillLineId: LINE_2_ID,
        },
      ],
      bills: [{ id: BILL_ID, status: 'posted', updatedAt: new Date('2026-12-08T00:00:00Z') }],
      billLines: [
        {
          id: LINE_1_ID,
          billId: BILL_ID,
          lineNo: 1,
          description: 'POLISHING · S1 · labour man-days',
          siteId: SITE_ID,
          billableStatus: 'non_billable',
          clientId: null,
          billedInvoiceId: null,
        },
        {
          id: LINE_2_ID,
          billId: BILL_ID,
          lineNo: 2,
          description: 'POLISHING · S1 · OT hours',
          siteId: SITE_ID,
          billableStatus: 'non_billable',
          clientId: null,
          billedInvoiceId: null,
        },
      ],
      parties: [{ id: CLIENT_ID, type: 'customer', active: true }],
    });

    await toggleAttendanceBillableInTx(
      state.tx,
      { id: COMPANY_ID },
      ACTOR,
      PROJECT,
      ATT_1_ID,
      { isBillable: true },
    );

    expect(state.billLineRows[0]).toMatchObject({ billableStatus: 'billable', clientId: CLIENT_ID });
    expect(state.billLineRows[1]).toMatchObject({ billableStatus: 'billable', clientId: CLIENT_ID });

    state.billLineRows[1]!.billedInvoiceId = INVOICE_ID;
    await expect(
      toggleAttendanceBillableInTx(state.tx, { id: COMPANY_ID }, ACTOR, PROJECT, ATT_1_ID, {
        isBillable: false,
      }),
    ).rejects.toMatchObject({ status: 409 } satisfies Partial<AttendanceError>);
  });
});

describe('createAttendanceWithBillsInTx', () => {
  it('creates base and OT bill lines and links billedBillLineId and billedOtBillLineId accurately', async () => {
    const projectWithSite: ProjectDetail = {
      ...PROJECT,
      sites: [
        {
          id: SITE_ID,
          projectId: PROJECT_ID,
          code: 'S1',
          name: 'Tower A',
          location: 'Block A',
          managerUserId: null,
          managerName: null,
          status: 'active',
          active: true,
          createdAt: '2026-12-01T00:00:00Z',
        },
      ],
    };
    loadProjectDetailsMock.mockResolvedValue([projectWithSite]);
    ensureDefaultExpenseLedgerMock.mockResolvedValue({
      id: '01950000-0000-7000-8000-000000000050',
      name: 'Labour Charges',
      costCategory: 'labour',
    });
    createDraftBillMock.mockImplementation(async (_tx, _companyId, _actor, payload) => ({
      id: BILL_ID,
      supplierInvoiceNumber: payload.supplierInvoiceNumber,
      lines: payload.lines.map((l: Record<string, unknown>, idx: number) => ({
        ...l,
        id: `01950000-0000-7000-8000-00000000010${idx + 1}`,
        lineNo: idx + 1,
      })),
    }));

    const state = createFakeTx({
      attendance: [],
      bills: [],
      billLines: [],
      parties: [
        {
          id: CONTRACTOR_ID,
          code: 'LC-1',
          name: 'Test Gang',
          type: 'labour_contractor',
          active: true,
        } as FakePartyRow,
      ],
    });

    const res = await createAttendanceWithBillsInTx(
      state.tx,
      { id: COMPANY_ID, role: 'accountant' },
      ACTOR,
      projectWithSite,
      {
        invoiceDate: '2026-12-08',
        dueDate: '2026-12-08',
        entries: [
          {
            siteId: SITE_ID,
            contractorId: CONTRACTOR_ID,
            workDate: '2026-12-08',
            activity: 'Shuttering',
            workers: 10,
            hoursCenti: 1250,
            pricingMode: 'per_day',
            ratePaise: 80_000,
            otRatePaise: 20_000,
            isBillable: true,
          },
          {
            siteId: SITE_ID,
            contractorId: CONTRACTOR_ID,
            workDate: '2026-12-08',
            activity: 'Brickwork',
            workers: 4,
            hoursCenti: 0,
            pricingMode: 'fixed',
            ratePaise: 300_000,
            otRatePaise: 0,
            isBillable: false,
          },
        ],
      },
    );

    expect(res.bills).toHaveLength(1);
    expect(createDraftBillMock).toHaveBeenCalledTimes(1);
    const billPayload = createDraftBillMock.mock.calls[0]![3] as {
      lines: Array<{ description: string; quantityMilli: number; ratePaise: number }>;
    };
    expect(billPayload.lines).toHaveLength(3);
    expect(billPayload.lines[0]).toMatchObject({
      description: 'Shuttering · S1 · labour man-days',
      quantityMilli: 10_000,
      ratePaise: 80_000,
    });
    expect(billPayload.lines[1]).toMatchObject({
      description: 'Shuttering · S1 · OT hours',
      quantityMilli: 12_500,
      ratePaise: 20_000,
    });
    expect(billPayload.lines[2]).toMatchObject({
      description: 'Brickwork · S1 · 4 workers',
      quantityMilli: 1_000,
      ratePaise: 300_000,
    });

    expect(state.attendanceRows).toHaveLength(2);
    expect(state.attendanceRows[0]).toMatchObject({
      activity: 'Shuttering',
      otRatePaise: 20_000,
      billedBillId: BILL_ID,
      billedBillLineId: '01950000-0000-7000-8000-000000000101',
      billedOtBillLineId: '01950000-0000-7000-8000-000000000102',
    });
    expect(state.attendanceRows[1]).toMatchObject({
      activity: 'Brickwork',
      otRatePaise: 0,
      billedBillId: BILL_ID,
      billedBillLineId: '01950000-0000-7000-8000-000000000103',
      billedOtBillLineId: null,
    });
    expect(postBillMock).not.toHaveBeenCalled();
  });

  it('auto-posts created labour bills when autoPost is true', async () => {
    const PAYABLE_LEDGER_ID = '01950000-0000-7000-8000-000000000222';
    loadProjectDetailsMock.mockReset();
    ensureDefaultExpenseLedgerMock.mockReset();
    ensureStarterLedgerMock.mockReset();
    createDraftBillMock.mockReset();
    postBillMock.mockReset();

    const projectWithSite = {
      ...PROJECT,
      sites: [
        {
          id: SITE_ID,
          code: 'S1',
          name: 'Main Site',
          location: '',
          status: 'active',
        },
      ],
    } as unknown as ProjectDetail;

    loadProjectDetailsMock.mockResolvedValue([projectWithSite]);
    ensureDefaultExpenseLedgerMock.mockResolvedValue({
      id: '01950000-0000-7000-8000-000000000099',
      name: 'Site Labour Charges',
      costCategory: 'labour',
    });
    ensureStarterLedgerMock.mockResolvedValue({
      id: PAYABLE_LEDGER_ID,
      name: 'Trade Payables',
    });
    createDraftBillMock.mockResolvedValue({
      id: BILL_ID,
      supplierInvoiceNumber: 'ATT-20261208-LC-1-AUTO',
      status: 'draft',
      lines: [{ id: '01950000-0000-7000-8000-000000000101' }],
    });
    postBillMock.mockResolvedValue({
      id: BILL_ID,
      supplierInvoiceNumber: 'ATT-20261208-LC-1-AUTO',
      status: 'posted',
      lines: [{ id: '01950000-0000-7000-8000-000000000101' }],
    });

    const state = createFakeTx({
      attendance: [],
      bills: [],
      billLines: [],
      parties: [
        {
          id: CONTRACTOR_ID,
          code: 'LC-1',
          name: 'Test Gang',
          type: 'labour_contractor',
          active: true,
        } as FakePartyRow,
      ],
    });

    const res = await createAttendanceWithBillsInTx(
      state.tx,
      { id: COMPANY_ID, role: 'accountant' },
      ACTOR,
      projectWithSite,
      {
        invoiceDate: '2026-12-08',
        dueDate: '2026-12-08',
        autoPost: true,
        entries: [
          {
            siteId: SITE_ID,
            contractorId: CONTRACTOR_ID,
            workDate: '2026-12-08',
            activity: 'Shuttering',
            workers: 10,
            hoursCenti: 0,
            pricingMode: 'per_day',
            ratePaise: 80_000,
            otRatePaise: 0,
            isBillable: false,
          },
        ],
      },
    );

    expect(createDraftBillMock).toHaveBeenCalledTimes(1);
    expect(postBillMock).toHaveBeenCalledTimes(1);
    expect(postBillMock.mock.calls[0]![2]).toBe(BILL_ID);
    expect(postBillMock.mock.calls[0]![3]).toMatchObject({
      payableLedgerId: PAYABLE_LEDGER_ID,
      taxLedgerId: null,
      tdsLedgerId: null,
    });
    expect(postBillMock.mock.calls[0]![6]).toMatchObject({ system: true });
    expect(res.bills[0]).toMatchObject({ id: BILL_ID, status: 'posted' });
  });
});
