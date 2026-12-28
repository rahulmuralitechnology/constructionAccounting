import { describe, expect, it, vi } from 'vitest';
import { dimensionValues } from '@ledgerworks/db';
import type { ProjectSite } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';
import {
  countDimensionValueReferencesInTx,
  discoverDimensionValueFkColumnsInTx,
  reassignDimensionValueReferencesInTx,
  resolveOptionalProjectSiteInTx,
} from './default-site';

interface FakeSiteRow {
  id: string;
  companyId: string;
  kind: string;
  code: string;
  name: string;
  projectId: string | null;
  location: string;
  managerUserId: string | null;
  status: string;
  active: boolean;
  createdAt: Date;
}

function createFakeTx(initialRows: FakeSiteRow[] = []) {
  const rows: FakeSiteRow[] = [...initialRows];
  const executedLocks: unknown[] = [];
  let insertCount = 0;

  const tx = {
    execute: vi.fn(async (query: unknown) => {
      executedLocks.push(query);
      return { rows: [] };
    }),
    select: vi.fn((shape: Record<string, unknown>) => ({
      from: (table: unknown) => {
        if (table !== dimensionValues) {
          throw new Error('Unexpected table queried');
        }
        return {
          where: () => {
            const isCodeOnly = 'code' in shape && !('id' in shape);
            const result = isCodeOnly
              ? rows.map((row) => ({ code: row.code }))
              : rows.map((row) => ({ ...row }));
            return {
              orderBy: async () => result,
              then: (resolve: (value: unknown) => unknown, reject?: (err: unknown) => unknown) =>
                Promise.resolve(result).then(resolve, reject),
            };
          },
        };
      },
    })),
    insert: vi.fn(() => ({
      values: async (value: Omit<FakeSiteRow, 'createdAt'>) => {
        insertCount += 1;
        rows.push({
          ...value,
          createdAt: new Date(`2026-12-28T00:00:0${insertCount}.000Z`),
        });
      },
    })),
  };

  return {
    tx: tx as unknown as Transaction,
    rows,
    executedLocks,
    getInsertCount: () => insertCount,
  };
}

const baseProject = {
  id: '01950000-0000-7000-8000-000000000001',
  code: 'PRJ-003',
  location: 'Pookiparamb',
  sites: [] as ProjectSite[],
};

describe('resolveOptionalProjectSiteInTx', () => {
  it('returns an explicit siteId immediately without querying or inserting', async () => {
    const fake = createFakeTx();
    const explicitId = '01950000-0000-7000-8000-000000000099';

    const result = await resolveOptionalProjectSiteInTx(
      fake.tx,
      'company-1',
      baseProject,
      explicitId,
    );

    expect(result).toEqual({ siteId: explicitId, sites: baseProject.sites });
    expect(fake.executedLocks).toHaveLength(0);
    expect(fake.getInsertCount()).toBe(0);
  });

  it('creates only one default site when called repeatedly with a stale empty project.sites list', async () => {
    const fake = createFakeTx();

    const first = await resolveOptionalProjectSiteInTx(fake.tx, 'company-1', baseProject, '');
    const second = await resolveOptionalProjectSiteInTx(fake.tx, 'company-1', baseProject, '');

    expect(fake.executedLocks).toHaveLength(2);
    expect(fake.getInsertCount()).toBe(1);
    expect(fake.rows).toHaveLength(1);
    expect(fake.rows[0]!.code).toBe('PRJ-003-MAIN');
    expect(first.siteId).toBe(fake.rows[0]!.id);
    expect(second.siteId).toBe(fake.rows[0]!.id);
    expect(second.sites).toHaveLength(1);
  });

  it('returns empty siteId without inserting when multiple active sites already exist in DB', async () => {
    const fake = createFakeTx([
      {
        id: 'site-1',
        companyId: 'company-1',
        kind: 'site',
        code: 'PRJ-003-A',
        name: 'Block A',
        projectId: baseProject.id,
        location: 'North',
        managerUserId: null,
        status: 'active',
        active: true,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
      },
      {
        id: 'site-2',
        companyId: 'company-1',
        kind: 'site',
        code: 'PRJ-003-B',
        name: 'Block B',
        projectId: baseProject.id,
        location: 'South',
        managerUserId: null,
        status: 'active',
        active: true,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
      },
    ]);

    const result = await resolveOptionalProjectSiteInTx(fake.tx, 'company-1', baseProject, '');

    expect(fake.getInsertCount()).toBe(0);
    expect(result.siteId).toBe('');
    expect(result.sites.map((site) => site.id)).toEqual(['site-1', 'site-2']);
  });

  it('reuses the single active site when another site is closed', async () => {
    const fake = createFakeTx([
      {
        id: 'site-active',
        companyId: 'company-1',
        kind: 'site',
        code: 'PRJ-003-MAIN',
        name: 'Main site',
        projectId: baseProject.id,
        location: 'Pookiparamb',
        managerUserId: null,
        status: 'active',
        active: true,
        createdAt: new Date('2026-12-20T00:00:00.000Z'),
      },
      {
        id: 'site-closed',
        companyId: 'company-1',
        kind: 'site',
        code: 'PRJ-003-OLD',
        name: 'Old site',
        projectId: baseProject.id,
        location: 'Old',
        managerUserId: null,
        status: 'closed',
        active: false,
        createdAt: new Date('2026-12-19T00:00:00.000Z'),
      },
    ]);

    const result = await resolveOptionalProjectSiteInTx(fake.tx, 'company-1', baseProject, '');

    expect(fake.getInsertCount()).toBe(0);
    expect(result.siteId).toBe('site-active');
    expect(result.sites).toHaveLength(2);
  });
});

function extractSqlText(query: unknown): string {
  if (!query || typeof query !== 'object') return String(query ?? '');
  const obj = query as { queryChunks?: unknown[]; value?: unknown; name?: unknown };
  if (Array.isArray(obj.queryChunks)) {
    return obj.queryChunks.map(extractSqlText).join('');
  }
  if (Array.isArray(obj.value)) {
    return obj.value.join('');
  }
  if (typeof obj.value === 'string') {
    return obj.value;
  }
  if (typeof obj.name === 'string') {
    return obj.name;
  }
  return String(query);
}

describe('dynamic dimension_values FK discovery and reassignment', () => {
  it('discovers arbitrary FK columns including future tables and counts rows', async () => {
    const executed: string[] = [];
    const tx = {
      execute: vi.fn(async (query: unknown) => {
        const text = extractSqlText(query);
        executed.push(text);
        if (text.includes('pg_constraint')) {
          return {
            rows: [
              { schema_name: 'public', table_name: 'voucher_lines', column_name: 'site_id' },
              {
                schema_name: 'public',
                table_name: 'future_site_logs',
                column_name: 'primary_site_id',
              },
              { schema_name: 'public', table_name: 'invoices', column_name: 'site_id' },
            ],
          };
        }
        if (text.includes('future_site_logs')) return { rows: [{ cnt: 3 }] };
        if (text.includes('voucher_lines')) return { rows: [{ cnt: 2 }] };
        return { rows: [{ cnt: 0 }] };
      }),
    } as unknown as Transaction;

    const { totalCount, refs } = await countDimensionValueReferencesInTx(tx, 'site-old');

    expect(totalCount).toBe(5);
    expect(refs).toEqual([
      { schemaName: 'public', tableName: 'voucher_lines', columnName: 'site_id', count: 2 },
      {
        schemaName: 'public',
        tableName: 'future_site_logs',
        columnName: 'primary_site_id',
        count: 3,
      },
      { schemaName: 'public', tableName: 'invoices', columnName: 'site_id', count: 0 },
    ]);

    executed.length = 0;
    await reassignDimensionValueReferencesInTx(tx, refs, 'site-old', 'site-new');

    expect(executed[0]).toContain("set_config('app.allow_posted_voucher_mutation', 'true', true)");
    expect(executed).toHaveLength(3); // set_config + 2 non-empty tables (invoices skipped!)
    expect(executed[1]).toContain('voucher_lines');
    expect(executed[2]).toContain('future_site_logs');
  });

  it('skips set_config and updates when all discovered tables have zero matching rows', async () => {
    const execute = vi.fn(async () => ({ rows: [] }));
    const tx = { execute } as unknown as Transaction;

    await reassignDimensionValueReferencesInTx(
      tx,
      [{ schemaName: 'public', tableName: 'invoices', columnName: 'site_id', count: 0 }],
      'site-old',
      'site-new',
    );

    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects unsafe SQL identifiers returned from catalog lookup', async () => {
    const tx = {
      execute: vi.fn(async () => ({
        rows: [
          { schema_name: 'public', table_name: 'bad; DROP TABLE users', column_name: 'site_id' },
        ],
      })),
    } as unknown as Transaction;

    await expect(discoverDimensionValueFkColumnsInTx(tx)).rejects.toThrow(
      /Unsafe SQL table identifier/,
    );
  });
});
