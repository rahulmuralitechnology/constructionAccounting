import { describe, expect, it } from 'vitest';
import {
  buildChart,
  CONSTRUCTION_CHART_TEMPLATE,
  flattenChart,
  groupPath,
  PRIMARY_GROUPS,
  validateLedgerGroup,
  type LedgerGroup,
  type TemplateGroup,
} from './chart';
import type { Ledger } from './ledger';

const group = (id: string, name: string, parentId: string | null, nature = 'asset'): LedgerGroup =>
  ({
    id,
    name,
    parentId,
    nature,
    isPrimary: !parentId,
    companyId: 'c',
    createdAt: '',
  }) as LedgerGroup;
const ledger = (id: string, name: string, groupId: string): Ledger =>
  ({ id, name, groupId, nature: 'asset', companyId: 'c', createdAt: '' }) as Ledger;

const groups = [
  group('exp', 'Expenses', null, 'expense'),
  group('ast', 'Assets', null),
  group('cur', 'Current Assets', 'ast'),
  group('bank', 'Bank Accounts', 'cur'),
  group('cash', 'Cash-in-Hand', 'cur'),
];

describe('buildChart', () => {
  it('nests groups and ledgers, primary groups in nature order', () => {
    const chart = buildChart(groups, [
      ledger('l1', 'HDFC current', 'bank'),
      ledger('l2', 'Axis', 'bank'),
    ]);
    expect(chart.map((node) => node.group.name)).toEqual(['Assets', 'Expenses']);
    const current = chart[0]!.groups[0]!;
    expect(current.groups.map((node) => node.group.name)).toEqual([
      'Bank Accounts',
      'Cash-in-Hand',
    ]);
    expect(current.groups[0]!.ledgers.map((l) => l.name)).toEqual(['Axis', 'HDFC current']);
    expect(flattenChart(chart).map(({ group: g, depth }) => `${depth}:${g.name}`)).toEqual([
      '0:Assets',
      '1:Current Assets',
      '2:Bank Accounts',
      '2:Cash-in-Hand',
      '0:Expenses',
    ]);
  });

  it('describes where a group sits', () => {
    expect(groupPath(groups, 'bank')).toBe('Assets › Current Assets › Bank Accounts');
  });
});

describe('construction template', () => {
  it('uses each group name once, so it fits the unique name rule', () => {
    const names = (items: TemplateGroup[]): string[] =>
      items.flatMap((item) => [item.name, ...names(item.children ?? [])]);
    const all = [
      ...Object.values(PRIMARY_GROUPS),
      ...Object.values(CONSTRUCTION_CHART_TEMPLATE).flatMap(names),
    ];
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain('Retention Receivable');
  });
});

describe('validateLedgerGroup', () => {
  it('requires a name and a parent group', () => {
    expect(validateLedgerGroup({ name: ' ', parentId: '' })).toEqual({
      name: 'Enter the group name.',
      parentId: 'Choose the group this belongs under.',
    });
  });
});
