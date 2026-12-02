import { and, eq } from 'drizzle-orm';
import { ledgerGroups, ledgers, uuidv7 } from '@ledgerworks/db';
import {
  CONSTRUCTION_CHART_TEMPLATE,
  LEDGER_NATURES,
  PRIMARY_GROUPS,
  type LedgerGroup,
  type LedgerNature,
  type ProjectCostCategory,
  type TemplateGroup,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export function toLedgerGroup(row: typeof ledgerGroups.$inferSelect): LedgerGroup {
  return {
    id: row.id,
    companyId: row.companyId,
    name: row.name,
    nature: row.nature,
    parentId: row.parentId,
    isPrimary: row.isPrimary,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Creates the primary groups and the construction template for a new company. */
export async function seedChartOfAccounts(tx: Transaction, companyId: string) {
  const rows: (typeof ledgerGroups.$inferInsert)[] = [];
  const add = (nature: LedgerNature, parentId: string, groups: TemplateGroup[]) => {
    for (const group of groups) {
      const id = uuidv7();
      rows.push({ id, companyId, parentId, name: group.name, nature });
      add(nature, id, group.children ?? []);
    }
  };
  for (const { value: nature } of LEDGER_NATURES) {
    const id = uuidv7();
    rows.push({
      id,
      companyId,
      parentId: null,
      name: PRIMARY_GROUPS[nature],
      nature,
      isPrimary: true,
    });
    add(nature, id, CONSTRUCTION_CHART_TEMPLATE[nature]);
  }
  // Parents come before their children, which the nature trigger relies on.
  for (const row of rows) await tx.insert(ledgerGroups).values(row);
}

interface StarterLedgerSpec {
  name: string;
  nature: LedgerNature;
  groupName: string;
  costCategory?: ProjectCostCategory | null;
  defaultTaxCode?: string;
}

const STARTER_LEDGERS: readonly StarterLedgerSpec[] = [
  // Expense accounts
  {
    name: 'Material Purchases',
    nature: 'expense',
    groupName: 'Materials Consumed',
    costCategory: 'material',
    defaultTaxCode: 'GST18',
  },
  {
    name: 'Subcontract Charges',
    nature: 'expense',
    groupName: 'Subcontractor Charges',
    costCategory: 'subcontractor',
    defaultTaxCode: 'GST18',
  },
  {
    name: 'Site Labour Charges',
    nature: 'expense',
    groupName: 'Labour Charges',
    costCategory: 'labour',
    defaultTaxCode: 'GST0',
  },
  {
    name: 'Equipment Hire Charges',
    nature: 'expense',
    groupName: 'Equipment Hire',
    costCategory: 'equipment',
    defaultTaxCode: 'GST18',
  },
  {
    name: 'General Site Expenses',
    nature: 'expense',
    groupName: 'Site Expenses',
    costCategory: 'other',
    defaultTaxCode: 'GST18',
  },
  {
    name: 'Office & Admin Expenses',
    nature: 'expense',
    groupName: 'Administrative Expenses',
    costCategory: 'other',
    defaultTaxCode: 'GST18',
  },
  {
    name: 'Staff Travel & Conveyance',
    nature: 'expense',
    groupName: 'Employee Costs',
    costCategory: 'travel',
    defaultTaxCode: 'GST5',
  },
  // Income accounts
  {
    name: 'Contract Billing',
    nature: 'income',
    groupName: 'Contract Revenue',
    defaultTaxCode: 'GST18',
  },
  {
    name: 'Other Income',
    nature: 'income',
    groupName: 'Other Income',
    defaultTaxCode: 'GST18',
  },
  // Asset accounts
  { name: 'Trade Receivables', nature: 'asset', groupName: 'Sundry Debtors' },
  { name: 'Input GST (Claimable)', nature: 'asset', groupName: 'GST Input Credit' },
  { name: 'TDS Receivable', nature: 'asset', groupName: 'TDS Receivable' },
  { name: 'Retention Receivable', nature: 'asset', groupName: 'Retention Receivable' },
  { name: 'Site Advances', nature: 'asset', groupName: 'Deposits and Advances' },
  // Liability accounts
  { name: 'Trade Payables', nature: 'liability', groupName: 'Sundry Creditors' },
  { name: 'Output GST Payable', nature: 'liability', groupName: 'Duties and Taxes' },
  { name: 'TDS Payable', nature: 'liability', groupName: 'Duties and Taxes' },
  { name: 'Retention Payable', nature: 'liability', groupName: 'Retention Payable' },
  { name: 'Client Advances', nature: 'liability', groupName: 'Advances from Clients' },
];

/**
 * Idempotently seeds ready-to-use construction Accounts (`ledgers`) under the seeded chart groups
 * and returns a map of ledger name → ledgerId.
 */
export async function seedStarterLedgers(
  tx: Transaction,
  companyId: string,
  taxCodeIdsByCode?: Map<string, string>,
): Promise<Map<string, string>> {
  const [groupRows, existingLedgers] = await Promise.all([
    tx
      .select({ id: ledgerGroups.id, name: ledgerGroups.name, nature: ledgerGroups.nature })
      .from(ledgerGroups),
    tx.select({ id: ledgers.id, name: ledgers.name }).from(ledgers),
  ]);

  const groupIdByKey = new Map<string, string>();
  for (const row of groupRows) {
    groupIdByKey.set(`${row.nature}:${row.name}`, row.id);
  }

  const byName = new Map<string, string>();
  for (const row of existingLedgers) {
    byName.set(row.name, row.id);
  }

  for (const spec of STARTER_LEDGERS) {
    if (byName.has(spec.name)) continue;
    const groupId = groupIdByKey.get(`${spec.nature}:${spec.groupName}`);
    if (!groupId) continue;
    const id = uuidv7();
    await tx
      .insert(ledgers)
      .values({
        id,
        companyId,
        groupId,
        name: spec.name,
        nature: spec.nature,
        costCategory: spec.costCategory ?? null,
        requiredDimensions: [],
        defaultTaxCodeId: spec.defaultTaxCode
          ? (taxCodeIdsByCode?.get(spec.defaultTaxCode) ?? null)
          : null,
      })
      .onConflictDoNothing();
    byName.set(spec.name, id);
  }

  return byName;
}

export async function findGroup(tx: Transaction, groupId: string) {
  const [row] = await tx.select().from(ledgerGroups).where(eq(ledgerGroups.id, groupId));
  return row;
}

export async function findPrimaryGroup(tx: Transaction, nature: LedgerNature) {
  const [row] = await tx
    .select()
    .from(ledgerGroups)
    .where(and(eq(ledgerGroups.nature, nature), eq(ledgerGroups.isPrimary, true)));
  return row;
}
