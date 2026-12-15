import { and, eq, sql } from 'drizzle-orm';
import { ledgerGroups, ledgers, taxCodes, uuidv7 } from '@ledgerworks/db';
import type { AuthUser } from '@ledgerworks/core';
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
import { recordAudit } from '../audit/audit';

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

export interface StarterLedgerSpec {
  name: string;
  nature: LedgerNature;
  groupName: string;
  costCategory?: ProjectCostCategory | null;
  defaultTaxCode?: string;
}

export const DEFAULT_EXPENSE_LEDGER_BY_CATEGORY: Record<ProjectCostCategory, string> = {
  labour: 'Site Labour Charges',
  subcontractor: 'Subcontract Charges',
  material: 'Material Purchases',
  equipment: 'Equipment Hire Charges',
  travel: 'Staff Travel & Conveyance',
  other: 'General Site Expenses',
};

export const STARTER_LEDGERS: readonly StarterLedgerSpec[] = [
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
  { name: 'Cash in Hand', nature: 'asset', groupName: 'Cash-in-Hand' },
  { name: 'Bank Account', nature: 'asset', groupName: 'Bank Accounts' },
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

function findTemplateGroupPath(
  groups: readonly TemplateGroup[],
  targetNameLower: string,
): string[] | null {
  for (const group of groups) {
    if (group.name.toLowerCase() === targetNameLower) {
      return [group.name];
    }
    if (group.children?.length) {
      const childPath = findTemplateGroupPath(group.children, targetNameLower);
      if (childPath) return [group.name, ...childPath];
    }
  }
  return null;
}

async function loadCompanyTaxCodeIds(tx: Transaction): Promise<Map<string, string>> {
  const rows = await tx.select({ id: taxCodes.id, code: taxCodes.code }).from(taxCodes);
  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.code.toUpperCase(), row.id);
  }
  return map;
}

/**
 * Finds a ledger group by name (case-insensitive) for `nature`, or creates the primary group and
 * any missing template path downward so starter ledgers always have a valid parent group.
 */
export async function findOrCreateGroupInTx(
  tx: Transaction,
  companyId: string,
  nature: LedgerNature,
  groupName: string,
): Promise<string> {
  const targetLower = groupName.trim().toLowerCase();
  const loadGroups = () =>
    tx
      .select({
        id: ledgerGroups.id,
        name: ledgerGroups.name,
        isPrimary: ledgerGroups.isPrimary,
      })
      .from(ledgerGroups)
      .where(eq(ledgerGroups.nature, nature));

  let existing = await loadGroups();
  const direct = existing.find((row) => row.name.toLowerCase() === targetLower);
  if (direct) return direct.id;

  let primary = existing.find((row) => row.isPrimary);
  if (!primary) {
    await tx
      .insert(ledgerGroups)
      .values({
        id: uuidv7(),
        companyId,
        parentId: null,
        name: PRIMARY_GROUPS[nature],
        nature,
        isPrimary: true,
      })
      .onConflictDoNothing();
    existing = await loadGroups();
    primary = existing.find((row) => row.isPrimary);
  }
  if (!primary) {
    throw new Error(`Unable to resolve primary ledger group for nature "${nature}".`);
  }

  const path = findTemplateGroupPath(CONSTRUCTION_CHART_TEMPLATE[nature], targetLower) ?? [
    groupName.trim(),
  ];
  let parentId = primary.id;
  for (const stepName of path) {
    const stepLower = stepName.toLowerCase();
    let match = existing.find((row) => row.name.toLowerCase() === stepLower);
    if (!match) {
      await tx
        .insert(ledgerGroups)
        .values({
          id: uuidv7(),
          companyId,
          parentId,
          name: stepName,
          nature,
        })
        .onConflictDoNothing();
      existing = await loadGroups();
      match = existing.find((row) => row.name.toLowerCase() === stepLower);
    }
    if (match) {
      parentId = match.id;
    }
  }
  return parentId;
}

/**
 * Idempotently seeds ready-to-use construction Accounts (`ledgers`) under the seeded chart groups
 * (auto-creating missing groups if needed) and returns a map of ledger name → ledgerId.
 */
export async function seedStarterLedgers(
  tx: Transaction,
  companyId: string,
  taxCodeIdsByCode?: Map<string, string>,
): Promise<Map<string, string>> {
  const [groupRows, existingLedgers, resolvedTaxCodes] = await Promise.all([
    tx
      .select({ id: ledgerGroups.id, name: ledgerGroups.name, nature: ledgerGroups.nature })
      .from(ledgerGroups),
    tx.select({ id: ledgers.id, name: ledgers.name }).from(ledgers),
    taxCodeIdsByCode ? Promise.resolve(taxCodeIdsByCode) : loadCompanyTaxCodeIds(tx),
  ]);

  const groupIdByKey = new Map<string, string>();
  for (const row of groupRows) {
    groupIdByKey.set(`${row.nature}:${row.name.toLowerCase()}`, row.id);
  }

  const byName = new Map<string, string>();
  const existingByLowerName = new Map<string, string>();
  for (const row of existingLedgers) {
    byName.set(row.name, row.id);
    existingByLowerName.set(row.name.toLowerCase(), row.id);
  }

  for (const spec of STARTER_LEDGERS) {
    const lowerName = spec.name.toLowerCase();
    const existingId = existingByLowerName.get(lowerName);
    if (existingId) {
      byName.set(spec.name, existingId);
      continue;
    }
    const groupKey = `${spec.nature}:${spec.groupName.toLowerCase()}`;
    let groupId = groupIdByKey.get(groupKey);
    if (!groupId) {
      groupId = await findOrCreateGroupInTx(tx, companyId, spec.nature, spec.groupName);
      groupIdByKey.set(groupKey, groupId);
    }
    const id = uuidv7();
    const [inserted] = await tx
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
          ? (resolvedTaxCodes.get(spec.defaultTaxCode) ??
            resolvedTaxCodes.get(spec.defaultTaxCode.toUpperCase()) ??
            null)
          : null,
      })
      .onConflictDoNothing()
      .returning({ id: ledgers.id });
    const resolvedId = inserted?.id ?? id;
    byName.set(spec.name, resolvedId);
    existingByLowerName.set(lowerName, resolvedId);
  }

  return byName;
}

/**
 * Ensures the named starter ledger exists for `companyId`, auto-creating its group (if missing)
 * and the ledger itself on demand. Safe against concurrent inserts.
 */
export async function ensureStarterLedgerInTx(
  tx: Transaction,
  companyId: string,
  specName: string,
): Promise<{ id: string; name: string; nature: LedgerNature; costCategory: string | null }> {
  const spec = STARTER_LEDGERS.find(
    (entry) => entry.name.toLowerCase() === specName.trim().toLowerCase(),
  );
  if (!spec) {
    throw new Error(`Unknown starter ledger "${specName}".`);
  }

  const findExisting = async () => {
    const rows = await tx
      .select({
        id: ledgers.id,
        name: ledgers.name,
        nature: ledgers.nature,
        costCategory: ledgers.costCategory,
      })
      .from(ledgers)
      .where(
        and(
          eq(ledgers.nature, spec.nature),
          sql`lower(${ledgers.name}) = ${spec.name.toLowerCase()}`,
        ),
      );
    return rows[0] ?? null;
  };

  const existing = await findExisting();
  if (existing) return existing;

  const [groupId, resolvedTaxCodes] = await Promise.all([
    findOrCreateGroupInTx(tx, companyId, spec.nature, spec.groupName),
    spec.defaultTaxCode ? loadCompanyTaxCodeIds(tx) : Promise.resolve(new Map<string, string>()),
  ]);

  await tx
    .insert(ledgers)
    .values({
      id: uuidv7(),
      companyId,
      groupId,
      name: spec.name,
      nature: spec.nature,
      costCategory: spec.costCategory ?? null,
      requiredDimensions: [],
      defaultTaxCodeId: spec.defaultTaxCode
        ? (resolvedTaxCodes.get(spec.defaultTaxCode.toUpperCase()) ?? null)
        : null,
    })
    .onConflictDoNothing();

  const created = await findExisting();
  if (!created) {
    throw new Error(`Unable to ensure starter ledger "${spec.name}".`);
  }
  return created;
}

/**
 * Resolves a company expense ledger for `preferredCategory`, matching by `costCategory` first,
 * then canonical ledger name, and auto-creating the corresponding starter ledger if absent.
 */
export async function ensureDefaultExpenseLedgerInTx(
  tx: Transaction,
  companyId: string,
  preferredCategory: ProjectCostCategory,
): Promise<{ id: string; name: string; costCategory: string | null }> {
  const expenseLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name, costCategory: ledgers.costCategory })
    .from(ledgers)
    .where(eq(ledgers.nature, 'expense'));

  const byCategory = expenseLedgers.find((l) => l.costCategory === preferredCategory);
  if (byCategory) return byCategory;

  const starterName = DEFAULT_EXPENSE_LEDGER_BY_CATEGORY[preferredCategory];
  const nameMatches =
    preferredCategory === 'labour'
      ? ['labour charges', 'site labour charges']
      : [starterName.toLowerCase()];
  const byName = expenseLedgers.find((l) => nameMatches.includes(l.name.toLowerCase()));
  if (byName) return byName;

  return ensureStarterLedgerInTx(tx, companyId, starterName);
}

/**
 * Resolves a company income ledger (preferring "Contract Billing"), auto-creating "Contract
 * Billing" if the company has no income ledgers yet.
 */
export async function ensureDefaultIncomeLedgerInTx(
  tx: Transaction,
  companyId: string,
): Promise<{ id: string; name: string }> {
  const incomeLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name })
    .from(ledgers)
    .where(eq(ledgers.nature, 'income'));

  if (incomeLedgers.length > 0) {
    return (
      incomeLedgers.find((l) => l.name.toLowerCase() === 'contract billing') ?? incomeLedgers[0]!
    );
  }

  return ensureStarterLedgerInTx(tx, companyId, 'Contract Billing');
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

/**
 * Finds or creates the "Opening Balance Equity" equity ledger for `companyId`, creating the
 * primary Equity group if missing. Safe against concurrent inserts.
 */
export async function findOrCreateOpeningEquityLedgerInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
): Promise<{ id: string; name: string; nature: LedgerNature }> {
  const findExisting = async () => {
    const [row] = await tx
      .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
      .from(ledgers)
      .where(sql`lower(${ledgers.name}) = 'opening balance equity'`)
      .limit(1);
    return row ?? null;
  };

  const existing = await findExisting();
  if (existing) return existing;

  const groupId = await findOrCreateGroupInTx(tx, companyId, 'equity', PRIMARY_GROUPS.equity);
  const [created] = await tx
    .insert(ledgers)
    .values({
      id: uuidv7(),
      companyId,
      groupId,
      name: 'Opening Balance Equity',
      nature: 'equity',
      requiredDimensions: [],
    })
    .onConflictDoNothing()
    .returning({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature });

  if (created) {
    await recordAudit(tx, {
      companyId,
      entityType: 'ledger',
      entityId: created.id,
      action: 'create',
      actor,
      changes: [
        { field: 'name', label: 'Ledger name', before: null, after: created.name },
        { field: 'group', label: 'Group', before: null, after: PRIMARY_GROUPS.equity },
        { field: 'nature', label: 'Nature', before: null, after: 'Equity' },
      ],
    });
    return created;
  }

  const resolved = await findExisting();
  if (!resolved) {
    throw new Error('Unable to resolve Opening Balance Equity ledger.');
  }
  return resolved;
}
