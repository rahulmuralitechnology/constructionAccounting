import { LEDGER_NATURES, type Ledger, type LedgerNature } from './ledger';

export interface LedgerGroupInput {
  name: string;
  parentId: string;
}

export interface LedgerGroup {
  id: string;
  companyId: string;
  name: string;
  /** Inherited from the primary group at the top of the tree. */
  nature: LedgerNature;
  /** Null only for the five primary groups. */
  parentId: string | null;
  isPrimary: boolean;
  createdAt: string;
}

/** Top-level groups every company has, one per nature. */
export const PRIMARY_GROUPS: Record<LedgerNature, string> = {
  asset: 'Assets',
  liability: 'Liabilities',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expenses',
};

export interface TemplateGroup {
  name: string;
  children?: TemplateGroup[];
}

const leaves = (...names: string[]): TemplateGroup[] => names.map((name) => ({ name }));

/** Default sub-groups for an Indian construction company, created with every new company. */
export const CONSTRUCTION_CHART_TEMPLATE: Record<LedgerNature, TemplateGroup[]> = {
  asset: [
    { name: 'Fixed Assets' },
    { name: 'Capital Work-in-Progress' },
    {
      name: 'Current Assets',
      children: leaves(
        'Bank Accounts',
        'Cash-in-Hand',
        'Sundry Debtors',
        'Stock-in-Hand',
        'Unbilled Work',
        'Retention Receivable',
        'Deposits and Advances',
        'GST Input Credit',
        'TDS Receivable',
      ),
    },
  ],
  liability: [
    {
      name: 'Current Liabilities',
      children: leaves(
        'Sundry Creditors',
        'Duties and Taxes',
        'Retention Payable',
        'Advances from Clients',
        'Provisions',
      ),
    },
    { name: 'Loans (Liability)', children: leaves('Secured Loans', 'Unsecured Loans') },
  ],
  equity: leaves('Share Capital', 'Reserves and Surplus'),
  income: leaves('Contract Revenue', 'Other Income'),
  expense: [
    {
      name: 'Direct Expenses',
      children: leaves(
        'Materials Consumed',
        'Subcontractor Charges',
        'Labour Charges',
        'Equipment Hire',
        'Site Expenses',
      ),
    },
    {
      name: 'Indirect Expenses',
      children: leaves(
        'Administrative Expenses',
        'Employee Costs',
        'Finance Costs',
        'Depreciation',
      ),
    },
  ],
};

export function validateLedgerGroup(
  input: LedgerGroupInput,
): Partial<Record<keyof LedgerGroupInput, string>> {
  const errors: Partial<Record<keyof LedgerGroupInput, string>> = {};
  if (!input.name.trim()) errors.name = 'Enter the group name.';
  else if (input.name.trim().length > 120) errors.name = 'Use at most 120 characters.';
  if (!input.parentId) errors.parentId = 'Choose the group this belongs under.';
  return errors;
}

export interface ChartNode {
  group: LedgerGroup;
  groups: ChartNode[];
  ledgers: Ledger[];
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en-IN');
const natureOrder = (nature: LedgerNature) =>
  LEDGER_NATURES.findIndex((option) => option.value === nature);

/** Arranges groups and ledgers as a tree: primary groups in nature order, the rest by name. */
export function buildChart(groups: LedgerGroup[], ledgers: Ledger[]): ChartNode[] {
  const nodes = new Map(
    groups.map((group) => [group.id, { group, groups: [], ledgers: [] } as ChartNode]),
  );
  const roots: ChartNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.group.parentId ? nodes.get(node.group.parentId) : undefined;
    (parent ? parent.groups : roots).push(node);
  }
  for (const ledger of ledgers) nodes.get(ledger.groupId)?.ledgers.push(ledger);
  for (const node of nodes.values()) {
    node.groups.sort((a, b) => byName(a.group, b.group));
    node.ledgers.sort(byName);
  }
  return roots.sort((a, b) => natureOrder(a.group.nature) - natureOrder(b.group.nature));
}

/** Every group with its depth, in tree order; used for group pickers. */
export function flattenChart(
  nodes: ChartNode[],
  depth = 0,
): { group: LedgerGroup; depth: number }[] {
  return nodes.flatMap((node) => [
    { group: node.group, depth },
    ...flattenChart(node.groups, depth + 1),
  ]);
}

/** "Assets › Current Assets › Bank Accounts" */
export function groupPath(groups: LedgerGroup[], groupId: string): string {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const names: string[] = [];
  for (
    let group = byId.get(groupId);
    group;
    group = group.parentId ? byId.get(group.parentId) : undefined
  ) {
    names.unshift(group.name);
    if (names.length > 50) break;
  }
  return names.join(' › ');
}
