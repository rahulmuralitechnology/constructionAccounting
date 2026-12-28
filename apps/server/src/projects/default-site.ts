import { and, asc, eq, sql } from 'drizzle-orm';
import { dimensionValues, uuidv7 } from '@ledgerworks/db';
import type { ProjectDetail, ProjectSite } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export interface DimensionValueFkRef {
  schemaName: string;
  tableName: string;
  columnName: string;
  count: number;
}

const SQL_IDENT_RE = /^[a-z_][a-z0-9_]*$/;

function extractExecuteRows(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>;
  }
  return [];
}

function assertSafeIdentifier(value: string, label: string): string {
  if (!SQL_IDENT_RE.test(value)) {
    throw new Error(`Unsafe SQL ${label} identifier: ${value}`);
  }
  return value;
}

/**
 * Dynamically discovers every foreign-key column referencing `public.dimension_values`
 * from PostgreSQL's `pg_constraint` catalog so site merges/deletes stay complete even
 * when new migrations add site-scoped tables.
 */
export async function discoverDimensionValueFkColumnsInTx(
  tx: Transaction,
): Promise<Array<{ schemaName: string; tableName: string; columnName: string }>> {
  const result = await tx.execute(sql`
    SELECT n.nspname AS schema_name, cls.relname AS table_name, a.attname AS column_name
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cls.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.dimension_values'::regclass
    ORDER BY n.nspname, cls.relname, a.attname
  `);
  const rows = extractExecuteRows(result);
  return rows.map((row) => ({
    schemaName: assertSafeIdentifier(String(row.schema_name ?? ''), 'schema'),
    tableName: assertSafeIdentifier(String(row.table_name ?? ''), 'table'),
    columnName: assertSafeIdentifier(String(row.column_name ?? ''), 'column'),
  }));
}

/**
 * Counts every row across all discovered foreign-key columns referencing `sourceSiteId`.
 */
export async function countDimensionValueReferencesInTx(
  tx: Transaction,
  sourceSiteId: string,
): Promise<{ totalCount: number; refs: DimensionValueFkRef[] }> {
  const columns = await discoverDimensionValueFkColumnsInTx(tx);
  const refs: DimensionValueFkRef[] = [];
  let totalCount = 0;

  for (const col of columns) {
    const res = await tx.execute(
      sql`SELECT count(*)::int AS cnt FROM ${sql.identifier(col.schemaName)}.${sql.identifier(col.tableName)} WHERE ${sql.identifier(col.columnName)} = ${sourceSiteId}`,
    );
    const [first] = extractExecuteRows(res);
    const count = Number(first?.cnt ?? 0);
    refs.push({ ...col, count });
    totalCount += count;
  }

  return { totalCount, refs };
}

/**
 * Reassigns all referencing rows discovered by `countDimensionValueReferencesInTx`
 * from `sourceSiteId` to `targetSiteId`, skipping tables with zero matching rows.
 * Enables transaction-scoped `app.allow_posted_voucher_mutation` before updating so
 * posted `voucher_lines` can move safely.
 */
export async function reassignDimensionValueReferencesInTx(
  tx: Transaction,
  refs: readonly DimensionValueFkRef[],
  sourceSiteId: string,
  targetSiteId: string,
): Promise<void> {
  const nonEmpty = refs.filter((ref) => ref.count > 0);
  if (nonEmpty.length === 0) return;

  await tx.execute(sql`SELECT set_config('app.allow_posted_voucher_mutation', 'true', true)`);

  for (const ref of nonEmpty) {
    const schemaName = assertSafeIdentifier(ref.schemaName, 'schema');
    const tableName = assertSafeIdentifier(ref.tableName, 'table');
    const columnName = assertSafeIdentifier(ref.columnName, 'column');
    await tx.execute(
      sql`UPDATE ${sql.identifier(schemaName)}.${sql.identifier(tableName)} SET ${sql.identifier(columnName)} = ${targetSiteId} WHERE ${sql.identifier(columnName)} = ${sourceSiteId}`,
    );
  }
}

/**
 * Resolves the target siteId for attendance, material, or equipment-hire entries when
 * single-location projects have 0 or 1 sub-site, auto-creating a single hidden default
 * site row inside `dimensionValues` on first entry so sub-sites remain strictly optional.
 */
export async function resolveOptionalProjectSiteInTx(
  tx: Transaction,
  companyId: string,
  project: Pick<ProjectDetail, 'id' | 'code' | 'location' | 'sites'>,
  requestedSiteId: string,
): Promise<{ siteId: string; sites: ProjectSite[] }> {
  const trimmed = requestedSiteId.trim();
  if (trimmed) {
    return { siteId: trimmed, sites: project.sites };
  }

  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${`project-default-site:${project.id}`}))`,
  );

  const knownManagerNames = new Map(
    project.sites.map((site) => [site.id, site.managerName] as const),
  );
  const liveRows = await tx
    .select({
      id: dimensionValues.id,
      code: dimensionValues.code,
      name: dimensionValues.name,
      projectId: dimensionValues.projectId,
      location: dimensionValues.location,
      managerUserId: dimensionValues.managerUserId,
      status: dimensionValues.status,
      active: dimensionValues.active,
      createdAt: dimensionValues.createdAt,
    })
    .from(dimensionValues)
    .where(
      and(
        eq(dimensionValues.companyId, companyId),
        eq(dimensionValues.kind, 'site'),
        eq(dimensionValues.projectId, project.id),
      ),
    )
    .orderBy(asc(dimensionValues.createdAt), asc(dimensionValues.code));

  const liveSites: ProjectSite[] = liveRows.map((row) => ({
    id: row.id,
    code: row.code,
    name: row.name,
    projectId: row.projectId ?? project.id,
    location: row.location ?? '',
    managerUserId: row.managerUserId,
    managerName: knownManagerNames.get(row.id) ?? null,
    status: row.status as ProjectSite['status'],
    active: row.active,
    createdAt: row.createdAt.toISOString(),
  }));

  const liveActiveSites = liveSites.filter((site) => site.status !== 'closed');
  if (liveActiveSites.length === 1) {
    return { siteId: liveActiveSites[0]!.id, sites: liveSites };
  }

  if (liveSites.length === 0) {
    const existing = await tx
      .select({ code: dimensionValues.code })
      .from(dimensionValues)
      .where(and(eq(dimensionValues.companyId, companyId), eq(dimensionValues.kind, 'site')));
    const used = new Set(existing.map((row) => row.code.toUpperCase()));
    const prefix =
      project.code
        .toUpperCase()
        .replace(/[^A-Z0-9-]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 14) || 'PRJ';
    let code = `${prefix}-MAIN`;
    let suffix = 2;
    while (used.has(code)) {
      code = `${prefix}-MAIN-${suffix++}`;
    }

    const id = uuidv7();
    const name = project.location.trim() || 'Main site';
    await tx.insert(dimensionValues).values({
      id,
      companyId,
      kind: 'site',
      code,
      name,
      projectId: project.id,
      location: project.location ?? '',
      managerUserId: null,
      status: 'active',
      active: true,
    });

    const created: ProjectSite = {
      id,
      code,
      name,
      projectId: project.id,
      location: project.location ?? '',
      managerUserId: null,
      managerName: null,
      status: 'active',
      active: true,
      createdAt: new Date().toISOString(),
    };
    return { siteId: id, sites: [created] };
  }

  return { siteId: '', sites: liveSites };
}
