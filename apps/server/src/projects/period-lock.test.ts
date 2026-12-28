import { describe, expect, it } from 'vitest';
import {
  auditLog,
  billLines,
  bills,
  creditNotes,
  customerReceipts,
  debitNotes,
  expenseClaims,
  invoicePeriodPayments,
  invoices,
  officeExpenses,
  partyNettings,
  payableRetentionReleases,
  pettyCashEntries,
  retentionReleases,
  users,
} from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
import type { PeriodEditLockStatus } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import {
  approvePeriodBillUnlockInTx,
  assertAttendanceNotPeriodLockedInTx,
  assertBillNotPeriodLockedInTx,
  assertBilledInvoiceNotPeriodLockedInTx,
  assertInvoiceNotPeriodLockedInTx,
  assertReceiptNotPeriodLockedInTx,
  assertVoucherNotPeriodLockedInTx,
  loadPeriodEditLockInfoInTx,
  PeriodBillLockError,
  rejectPeriodBillUnlockInTx,
  relockPeriodBillInTx,
  requestPeriodBillUnlockInTx,
} from './period-lock';

const COMPANY_ID = '01950000-0000-7000-8000-000000000001';
const PROJECT_ID = '01950000-0000-7000-8000-000000000002';
const PERIOD_INV_ID = '01950000-0000-7000-8000-000000000010';
const STD_INV_ID = '01950000-0000-7000-8000-000000000011';
const BILL_ID = '01950000-0000-7000-8000-000000000020';
const BILL_LINE_ID = '01950000-0000-7000-8000-000000000021';
const RECEIPT_ID = '01950000-0000-7000-8000-000000000030';

const V_PERIOD = '01950000-0000-7000-8000-000000000101';
const V_CN = '01950000-0000-7000-8000-000000000102';
const V_RET = '01950000-0000-7000-8000-000000000103';
const V_BILL = '01950000-0000-7000-8000-000000000104';
const V_DN = '01950000-0000-7000-8000-000000000105';
const V_PAY_RET = '01950000-0000-7000-8000-000000000106';
const V_EXP = '01950000-0000-7000-8000-000000000107';
const V_CLM = '01950000-0000-7000-8000-000000000108';
const V_PC = '01950000-0000-7000-8000-000000000109';
const V_RCPT = '01950000-0000-7000-8000-000000000110';
const V_NET_INV = '01950000-0000-7000-8000-000000000111';
const V_NET_BILL = '01950000-0000-7000-8000-000000000112';
const V_UNLINKED = '01950000-0000-7000-8000-000000000199';

const ACCOUNTANT: AuthUser = {
  id: '01950000-0000-7000-8000-000000000901',
  email: 'accountant@example.com',
  displayName: 'Asha Accountant',
  mfaEnabled: false,
  mfaSetupRequired: false,
  isOwner: false,
};

const OWNER: AuthUser = {
  id: '01950000-0000-7000-8000-000000000902',
  email: 'owner@example.com',
  displayName: 'Ravi Owner',
  mfaEnabled: false,
  mfaSetupRequired: false,
  isOwner: true,
};

type FakeInvoiceRow = {
  id: string;
  invoiceNumber: string;
  projectId: string | null;
  billingMode: string;
  voucherId: string | null;
  periodEditLockStatus: PeriodEditLockStatus;
  periodUnlockRequestedBy: string | null;
  periodUnlockRequestedAt: Date | null;
  periodUnlockRequestReason: string;
  periodUnlockedBy: string | null;
  periodUnlockedAt: Date | null;
  periodUnlockDecisionNote: string;
  updatedAt?: Date;
};

type SqlExpr = { queryChunks?: unknown[] };

function extractPredicateStrings(expr: unknown): string[] {
  const values: string[] = [];
  const walk = (node: unknown) => {
    if (node == null) return;
    if (typeof node === 'string') {
      values.push(node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node === 'object') {
      const obj = node as Record<string, unknown>;
      if ('value' in obj) {
        walk(obj.value);
      }
      if ('queryChunks' in obj) {
        walk((obj as SqlExpr).queryChunks);
      }
    }
  };
  walk(expr);
  return values;
}

function getColumnName(col: unknown): string | null {
  if (
    col &&
    typeof col === 'object' &&
    'name' in col &&
    typeof (col as { name: unknown }).name === 'string'
  ) {
    return (col as { name: string }).name;
  }
  return null;
}

const SNAKE_TO_CAMEL = new Map<string, string>([
  ['id', 'id'],
  ['invoice_id', 'invoiceId'],
  ['bill_id', 'billId'],
  ['receipt_id', 'receiptId'],
  ['voucher_id', 'voucherId'],
  ['billed_invoice_id', 'billedInvoiceId'],
  ['billing_mode', 'billingMode'],
  ['period_edit_lock_status', 'periodEditLockStatus'],
  ['period_unlock_requested_by', 'periodUnlockRequestedBy'],
  ['period_unlocked_by', 'periodUnlockedBy'],
]);

function extractColumnFilters(whereExpr: unknown): Map<string, Set<string>> {
  const filters = new Map<string, Set<string>>();

  const addFilter = (colName: string, vals: string[]) => {
    const key = SNAKE_TO_CAMEL.get(colName) ?? colName;
    const set = filters.get(key) ?? new Set<string>();
    for (const v of vals) set.add(v);
    filters.set(key, set);
  };

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const chunks = (node as SqlExpr).queryChunks;
    if (!Array.isArray(chunks)) return;

    // Look for `col = param` or `col in (...)`
    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      if (chunk && typeof chunk === 'object' && 'queryChunks' in chunk) {
        walk(chunk);
        continue;
      }
      const colName = getColumnName(chunk);
      if (colName && i + 2 < chunks.length) {
        const opChunk = chunks[i + 1] as SqlExpr | undefined;
        const opText = extractPredicateStrings(opChunk).join('').trim().toLowerCase();
        if (opText === '=' || opText.startsWith('in')) {
          const rhsVals = extractPredicateStrings(chunks[i + 2]);
          if (rhsVals.length > 0 && !rhsVals.every((v) => v.trim() === '')) {
            addFilter(colName, rhsVals);
          }
        }
      }
    }
  };
  walk(whereExpr);
  return filters;
}

function createFakeStore(initialStatus: PeriodEditLockStatus = 'locked') {
  const invoiceRows: FakeInvoiceRow[] = [
    {
      id: PERIOD_INV_ID,
      invoiceNumber: 'INV-00027',
      projectId: PROJECT_ID,
      billingMode: 'project_period',
      voucherId: V_PERIOD,
      periodEditLockStatus: initialStatus,
      periodUnlockRequestedBy: null,
      periodUnlockRequestedAt: null,
      periodUnlockRequestReason: '',
      periodUnlockedBy: null,
      periodUnlockedAt: null,
      periodUnlockDecisionNote: '',
    },
    {
      id: STD_INV_ID,
      invoiceNumber: 'INV-00028',
      projectId: PROJECT_ID,
      billingMode: 'standard',
      voucherId: null,
      periodEditLockStatus: 'locked',
      periodUnlockRequestedBy: null,
      periodUnlockRequestedAt: null,
      periodUnlockRequestReason: '',
      periodUnlockedBy: null,
      periodUnlockedAt: null,
      periodUnlockDecisionNote: '',
    },
  ];

  const data = new Map<unknown, Record<string, unknown>[]>([
    [invoices, invoiceRows as unknown as Record<string, unknown>[]],
    [billLines, [{ id: BILL_LINE_ID, billId: BILL_ID, billedInvoiceId: PERIOD_INV_ID }]],
    [bills, [{ id: BILL_ID, voucherId: V_BILL }]],
    [creditNotes, [{ invoiceId: PERIOD_INV_ID, voucherId: V_CN }]],
    [retentionReleases, [{ invoiceId: PERIOD_INV_ID, voucherId: V_RET }]],
    [debitNotes, [{ billId: BILL_ID, voucherId: V_DN }]],
    [payableRetentionReleases, [{ billId: BILL_ID, voucherId: V_PAY_RET }]],
    [officeExpenses, [{ billedInvoiceId: PERIOD_INV_ID, voucherId: V_EXP }]],
    [expenseClaims, [{ billedInvoiceId: PERIOD_INV_ID, voucherId: V_CLM }]],
    [pettyCashEntries, [{ billedInvoiceId: PERIOD_INV_ID, voucherId: V_PC }]],
    [customerReceipts, [{ id: RECEIPT_ID, voucherId: V_RCPT }]],
    [invoicePeriodPayments, [{ invoiceId: PERIOD_INV_ID, receiptId: RECEIPT_ID }]],
    [
      partyNettings,
      [
        { invoiceId: PERIOD_INV_ID, billId: null, voucherId: V_NET_INV },
        { invoiceId: null, billId: BILL_ID, voucherId: V_NET_BILL },
      ],
    ],
    [
      users,
      [
        { id: ACCOUNTANT.id, displayName: ACCOUNTANT.displayName },
        { id: OWNER.id, displayName: OWNER.displayName },
      ],
    ],
  ]);

  const audits: Record<string, unknown>[] = [];

  const filterRows = (table: unknown, whereExpr: unknown) => {
    const rows = data.get(table) ?? [];
    if (!whereExpr) return [...rows];
    const filters = extractColumnFilters(whereExpr);
    return rows.filter((row) => {
      for (const [key, allowed] of filters.entries()) {
        const val = row[key];
        if (val === undefined) continue;
        if (val === null || !allowed.has(String(val))) return false;
      }
      return true;
    });
  };

  const mapProjection = (rows: Record<string, unknown>[], projection?: Record<string, unknown>) => {
    if (!projection) return rows.map((r) => ({ ...r }));
    return rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const [outKey, colDef] of Object.entries(projection)) {
        const colName = getColumnName(colDef);
        const camelKey = colName ? (SNAKE_TO_CAMEL.get(colName) ?? outKey) : outKey;
        if (outKey === 'status' && row.periodEditLockStatus !== undefined) {
          out[outKey] = row.periodEditLockStatus;
        } else if (outKey === 'invoiceId' && row.invoiceId !== undefined) {
          out[outKey] = row.invoiceId;
        } else if (outKey === 'invoiceNumber' && row.invoiceNumber !== undefined) {
          out[outKey] = row.invoiceNumber;
        } else if (row[outKey] !== undefined) {
          out[outKey] = row[outKey];
        } else {
          out[outKey] = row[camelKey];
        }
      }
      return out;
    });
  };

  const tx = {
    select(projection?: Record<string, unknown>) {
      let currentTable: unknown = null;
      let joinedRows: Record<string, unknown>[] | null = null;

      const chain = {
        from(table: unknown) {
          currentTable = table;
          return chain;
        },
        innerJoin(joinTable: unknown) {
          if (currentTable === invoicePeriodPayments && joinTable === invoices) {
            const payments = data.get(invoicePeriodPayments) ?? [];
            joinedRows = payments.flatMap((p) =>
              invoiceRows
                .filter((inv) => inv.id === p.invoiceId)
                .map((inv) => ({
                  invoiceId: inv.id,
                  invoiceNumber: inv.invoiceNumber,
                  status: inv.periodEditLockStatus,
                  periodEditLockStatus: inv.periodEditLockStatus,
                  billingMode: inv.billingMode,
                  receiptId: p.receiptId,
                })),
            );
          }
          return chain;
        },
        where(whereExpr: unknown) {
          const sourceRows = joinedRows
            ? (() => {
                const filters = extractColumnFilters(whereExpr);
                return joinedRows.filter((row) => {
                  for (const [key, allowed] of filters.entries()) {
                    const val = row[key];
                    if (val === undefined) continue;
                    if (val === null || !allowed.has(String(val))) return false;
                  }
                  return true;
                });
              })()
            : filterRows(currentTable, whereExpr);
          const result = mapProjection(sourceRows, projection);
          const promise = Promise.resolve(result) as Promise<Record<string, unknown>[]> & {
            for: () => Promise<Record<string, unknown>[]>;
          };
          promise.for = () => Promise.resolve(result);
          return promise;
        },
      };
      return chain;
    },
    update(table: unknown) {
      return {
        set(values: Record<string, unknown>) {
          return {
            where(whereExpr: unknown) {
              const matched = filterRows(table, whereExpr);
              if (table === invoices) {
                const ids = new Set(matched.map((m) => m.id));
                for (const inv of invoiceRows) {
                  if (ids.has(inv.id)) Object.assign(inv, values);
                }
              }
              return Promise.resolve(matched);
            },
          };
        },
      };
    },
    insert(table: unknown) {
      return {
        values(values: Record<string, unknown>) {
          if (table === auditLog) {
            audits.push(values);
          }
          return Promise.resolve([values]);
        },
      };
    },
  };

  return {
    tx: tx as unknown as Transaction,
    invoice: invoiceRows[0]!,
    audits,
  };
}

describe('period bill edit lock guards', () => {
  it('[SEC-004] [evidence:unit_test] blocks accountant on locked and unlock_requested period bills, allows unlocked, standard, and owner', async () => {
    const locked = createFakeStore('locked');
    await expect(
      assertInvoiceNotPeriodLockedInTx(
        locked.tx,
        ACCOUNTANT,
        PERIOD_INV_ID,
        'edit this period bill',
      ),
    ).rejects.toMatchObject({
      status: 403,
      body: { code: 'PERIOD_BILL_LOCKED' },
    });
    // Owner always allowed
    await expect(
      assertInvoiceNotPeriodLockedInTx(locked.tx, OWNER, PERIOD_INV_ID, 'edit this period bill'),
    ).resolves.toBeUndefined();
    // Standard invoice always allowed
    await expect(
      assertInvoiceNotPeriodLockedInTx(locked.tx, ACCOUNTANT, STD_INV_ID, 'edit this invoice'),
    ).resolves.toBeUndefined();

    const requested = createFakeStore('unlock_requested');
    await expect(
      assertInvoiceNotPeriodLockedInTx(
        requested.tx,
        ACCOUNTANT,
        PERIOD_INV_ID,
        'delete this period bill',
      ),
    ).rejects.toMatchObject({ status: 403, body: { code: 'PERIOD_BILL_LOCKED' } });

    const unlocked = createFakeStore('unlocked');
    await expect(
      assertInvoiceNotPeriodLockedInTx(
        unlocked.tx,
        ACCOUNTANT,
        PERIOD_INV_ID,
        'edit this period bill',
      ),
    ).resolves.toBeUndefined();
  });

  it('blocks accountant on linked records (billedInvoiceId, bill, receipt, attendance) when locked', async () => {
    const locked = createFakeStore('locked');
    await expect(
      assertBilledInvoiceNotPeriodLockedInTx(
        locked.tx,
        ACCOUNTANT,
        [PERIOD_INV_ID],
        'edit expense',
      ),
    ).rejects.toBeInstanceOf(PeriodBillLockError);
    await expect(
      assertBillNotPeriodLockedInTx(locked.tx, ACCOUNTANT, BILL_ID, 'raise debit note'),
    ).rejects.toMatchObject({ status: 403, body: { code: 'PERIOD_BILL_LOCKED' } });
    await expect(
      assertReceiptNotPeriodLockedInTx(locked.tx, ACCOUNTANT, RECEIPT_ID, 'allocate receipt'),
    ).rejects.toMatchObject({ status: 403, body: { code: 'PERIOD_BILL_LOCKED' } });
    await expect(
      assertAttendanceNotPeriodLockedInTx(
        locked.tx,
        ACCOUNTANT,
        { billedBillId: BILL_ID, billedBillLineId: BILL_LINE_ID, billedOtBillLineId: null },
        'toggle billable',
      ),
    ).rejects.toMatchObject({ status: 403, body: { code: 'PERIOD_BILL_LOCKED' } });

    const unlocked = createFakeStore('unlocked');
    await expect(
      assertBillNotPeriodLockedInTx(unlocked.tx, ACCOUNTANT, BILL_ID, 'raise debit note'),
    ).resolves.toBeUndefined();
    await expect(
      assertReceiptNotPeriodLockedInTx(unlocked.tx, ACCOUNTANT, RECEIPT_ID, 'allocate receipt'),
    ).resolves.toBeUndefined();
  });

  it('blocks voucher reversal across all linked document tables when locked', async () => {
    const locked = createFakeStore('locked');
    const linkedVouchers = [
      V_PERIOD,
      V_CN,
      V_RET,
      V_BILL,
      V_DN,
      V_PAY_RET,
      V_EXP,
      V_CLM,
      V_PC,
      V_RCPT,
      V_NET_INV,
      V_NET_BILL,
    ];
    for (const voucherId of linkedVouchers) {
      await expect(
        assertVoucherNotPeriodLockedInTx(locked.tx, ACCOUNTANT, voucherId, 'reverse this voucher'),
      ).rejects.toMatchObject({ status: 403, body: { code: 'PERIOD_BILL_LOCKED' } });
      await expect(
        assertVoucherNotPeriodLockedInTx(locked.tx, OWNER, voucherId, 'reverse this voucher'),
      ).resolves.toBeUndefined();
    }
    await expect(
      assertVoucherNotPeriodLockedInTx(locked.tx, ACCOUNTANT, V_UNLINKED, 'reverse this voucher'),
    ).resolves.toBeUndefined();

    const unlocked = createFakeStore('unlocked');
    for (const voucherId of linkedVouchers) {
      await expect(
        assertVoucherNotPeriodLockedInTx(
          unlocked.tx,
          ACCOUNTANT,
          voucherId,
          'reverse this voucher',
        ),
      ).resolves.toBeUndefined();
    }
  });
});

describe('period bill unlock request workflow & RBAC', () => {
  it('validates request reason and blocks owner from submitting a request', async () => {
    const store = createFakeStore('locked');
    await expect(
      requestPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {
        reason: 'no',
      }),
    ).rejects.toMatchObject({ status: 400, body: { code: 'VALIDATION_FAILED' } });
    await expect(
      requestPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, OWNER, {
        reason: 'Owner wants edit',
      }),
    ).rejects.toMatchObject({ status: 409, body: { code: 'CONFLICT' } });
  });

  it('runs request -> reject -> re-request -> approve -> re-lock with RBAC and audit trail', async () => {
    const store = createFakeStore('locked');

    // Accountant requests unlock
    await requestPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {
      reason: 'Need to correct supplier bill line',
    });
    expect(store.invoice.periodEditLockStatus).toBe('unlock_requested');
    expect(store.audits.map((a) => a.action)).toEqual(['submit', 'submit']);

    // Duplicate request rejected
    await expect(
      requestPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {
        reason: 'Asking again for unlock',
      }),
    ).rejects.toMatchObject({ status: 409, body: { code: 'CONFLICT' } });

    // Non-owner cannot approve, reject, or re-lock
    await expect(
      approvePeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {}),
    ).rejects.toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    await expect(
      rejectPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {}),
    ).rejects.toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    await expect(
      relockPeriodBillInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {}),
    ).rejects.toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });

    // Owner rejects
    await rejectPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, OWNER, {
      note: 'Client already approved statement',
    });
    expect(store.invoice.periodEditLockStatus).toBe('locked');
    expect(store.audits.slice(-2).map((a) => a.action)).toEqual(['reject', 'reject']);

    // Accountant re-requests, Owner approves
    await requestPeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, ACCOUNTANT, {
      reason: 'Confirmed updated invoice with client',
    });
    await approvePeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, OWNER, {
      note: 'Approved for one adjustment',
    });
    expect(store.invoice.periodEditLockStatus).toBe('unlocked');
    expect(store.audits.slice(-2).map((a) => a.action)).toEqual(['approve', 'approve']);

    const info = await loadPeriodEditLockInfoInTx(store.tx, store.invoice);
    expect(info.status).toBe('unlocked');
    expect(info.requestedByName).toBe(ACCOUNTANT.displayName);
    expect(info.unlockedByName).toBe(OWNER.displayName);
    expect(info.decisionNote).toBe('Approved for one adjustment');

    // Accountant allowed while unlocked
    await expect(
      assertInvoiceNotPeriodLockedInTx(
        store.tx,
        ACCOUNTANT,
        PERIOD_INV_ID,
        'edit this period bill',
      ),
    ).resolves.toBeUndefined();

    // Owner re-locks
    await relockPeriodBillInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, OWNER, {
      note: 'Done editing',
    });
    expect(store.invoice.periodEditLockStatus).toBe('locked');
    expect(store.invoice.periodUnlockRequestedBy).toBeNull();
    expect(store.invoice.periodUnlockedBy).toBeNull();
    expect(store.audits.slice(-2).map((a) => a.action)).toEqual(['close', 'close']);

    // Accountant blocked again
    await expect(
      assertInvoiceNotPeriodLockedInTx(
        store.tx,
        ACCOUNTANT,
        PERIOD_INV_ID,
        'edit this period bill',
      ),
    ).rejects.toMatchObject({ status: 403, body: { code: 'PERIOD_BILL_LOCKED' } });
  });

  it('supports direct owner unlock from locked state with reopen audit action', async () => {
    const store = createFakeStore('locked');
    await approvePeriodBillUnlockInTx(store.tx, COMPANY_ID, PERIOD_INV_ID, OWNER, {
      note: 'Direct unlock',
    });
    expect(store.invoice.periodEditLockStatus).toBe('unlocked');
    expect(store.audits.map((a) => a.action)).toEqual(['reopen', 'reopen']);
  });
});
