import { describe, expect, it } from 'vitest';
import { ledgerGroups, ledgers, taxCodes } from '@ledgerworks/db';
import type { Transaction } from '../companies/context';
import {
  DEFAULT_EXPENSE_LEDGER_BY_CATEGORY,
  STARTER_LEDGERS,
  ensureDefaultExpenseLedgerInTx,
  ensureDefaultIncomeLedgerInTx,
} from './chart';

interface FakeGroupRow {
  id: string;
  companyId: string;
  parentId: string | null;
  name: string;
  nature: string;
  isPrimary: boolean;
}

interface FakeLedgerRow {
  id: string;
  companyId: string;
  groupId: string;
  name: string;
  nature: string;
  costCategory: string | null;
  requiredDimensions: string[];
  defaultTaxCodeId: string | null;
}

function createFakeTx(initial?: {
  groups?: FakeGroupRow[];
  ledgers?: FakeLedgerRow[];
  taxCodes?: { id: string; code: string }[];
}) {
  const groupRows: FakeGroupRow[] = [...(initial?.groups ?? [])];
  const ledgerRows: FakeLedgerRow[] = [...(initial?.ledgers ?? [])];
  const taxCodeRows = [...(initial?.taxCodes ?? [])];

  const tx = {
    select: () => ({
      from: (table: unknown) => {
        if (table === ledgerGroups) {
          const rows = [...groupRows];
          const query = Object.assign(Promise.resolve(rows), {
            where: () => Promise.resolve(rows),
          });
          return query;
        }
        if (table === ledgers) {
          const rows = [...ledgerRows];
          const query = Object.assign(Promise.resolve(rows), {
            where: () => Promise.resolve(rows),
          });
          return query;
        }
        if (table === taxCodes) {
          return Promise.resolve([...taxCodeRows]);
        }
        return Promise.resolve([]);
      },
    }),
    insert: (table: unknown) => ({
      values: (value: Record<string, unknown>) => ({
        onConflictDoNothing: () => {
          let inserted: Record<string, unknown>[] = [];
          if (table === ledgerGroups) {
            const exists = groupRows.some(
              (r) => r.companyId === value.companyId && r.name === value.name,
            );
            if (!exists) {
              const row: FakeGroupRow = {
                id: String(value.id),
                companyId: String(value.companyId),
                parentId: (value.parentId as string | null) ?? null,
                name: String(value.name),
                nature: String(value.nature),
                isPrimary: Boolean(value.isPrimary),
              };
              groupRows.push(row);
              inserted = [row as unknown as Record<string, unknown>];
            }
          } else if (table === ledgers) {
            const exists = ledgerRows.some(
              (r) => r.companyId === value.companyId && r.name === value.name,
            );
            if (!exists) {
              const row: FakeLedgerRow = {
                id: String(value.id),
                companyId: String(value.companyId),
                groupId: String(value.groupId),
                name: String(value.name),
                nature: String(value.nature),
                costCategory: (value.costCategory as string | null) ?? null,
                requiredDimensions: (value.requiredDimensions as string[]) ?? [],
                defaultTaxCodeId: (value.defaultTaxCodeId as string | null) ?? null,
              };
              ledgerRows.push(row);
              inserted = [row as unknown as Record<string, unknown>];
            }
          }
          return Object.assign(Promise.resolve(undefined), {
            returning: () => Promise.resolve(inserted),
          });
        },
      }),
    }),
  };

  return {
    tx: tx as unknown as Transaction,
    groupRows,
    ledgerRows,
  };
}

describe('starter chart self-healing defaults', () => {
  it('[FR-001] [evidence:unit_test] maps every project cost category to a defined starter ledger', () => {
    for (const [category, ledgerName] of Object.entries(DEFAULT_EXPENSE_LEDGER_BY_CATEGORY)) {
      const spec = STARTER_LEDGERS.find((s) => s.name === ledgerName);
      expect(spec, `missing spec for ${category}`).toBeDefined();
      expect(spec!.nature).toBe('expense');
      expect(spec!.costCategory).toBe(category);
    }
  });

  it('auto-creates missing groups and Site Labour Charges when a company has no ledgers', async () => {
    const { tx, groupRows, ledgerRows } = createFakeTx({
      taxCodes: [{ id: 'tc-gst0', code: 'GST0' }],
    });

    const chosen = await ensureDefaultExpenseLedgerInTx(tx, 'co-1', 'labour');

    expect(chosen.name).toBe('Site Labour Charges');
    expect(chosen.costCategory).toBe('labour');
    expect(groupRows.map((g) => g.name)).toEqual(['Expenses', 'Direct Expenses', 'Labour Charges']);
    expect(ledgerRows).toHaveLength(1);
    expect(ledgerRows[0]).toMatchObject({
      companyId: 'co-1',
      name: 'Site Labour Charges',
      nature: 'expense',
      costCategory: 'labour',
      defaultTaxCodeId: 'tc-gst0',
    });
  });

  it('auto-creates Contract Billing when no income ledger exists', async () => {
    const { tx, groupRows, ledgerRows } = createFakeTx({
      taxCodes: [{ id: 'tc-gst18', code: 'GST18' }],
    });

    const chosen = await ensureDefaultIncomeLedgerInTx(tx, 'co-1');

    expect(chosen.name).toBe('Contract Billing');
    expect(groupRows.map((g) => g.name)).toEqual(['Income', 'Contract Revenue']);
    expect(ledgerRows[0]).toMatchObject({
      name: 'Contract Billing',
      nature: 'income',
      defaultTaxCodeId: 'tc-gst18',
    });
  });

  it('includes Cash in Hand and Bank Account as asset starter ledgers', () => {
    const cashStarter = STARTER_LEDGERS.find((s) => s.name === 'Cash in Hand');
    const bankStarter = STARTER_LEDGERS.find((s) => s.name === 'Bank Account');
    expect(cashStarter).toEqual({
      name: 'Cash in Hand',
      nature: 'asset',
      groupName: 'Cash-in-Hand',
    });
    expect(bankStarter).toEqual({
      name: 'Bank Account',
      nature: 'asset',
      groupName: 'Bank Accounts',
    });
  });
});
