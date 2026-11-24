import { and, eq } from 'drizzle-orm';
import { ledgerGroups, uuidv7 } from '@ledgerworks/db';
import {
  CONSTRUCTION_CHART_TEMPLATE,
  LEDGER_NATURES,
  PRIMARY_GROUPS,
  type LedgerGroup,
  type LedgerNature,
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
