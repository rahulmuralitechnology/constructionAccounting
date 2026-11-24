import { inArray } from 'drizzle-orm';
import { dimensionValues, projects, voucherLines } from '@ledgerworks/db';
import {
  DIMENSIONS,
  type DimensionKey,
  type LineDimensions,
  type LineTag,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

export const DIMENSION_COLUMNS = {
  project: 'projectId',
  site: 'siteId',
  department: 'departmentId',
  cost_code: 'costCodeId',
  cost_centre: 'costCentreId',
} as const satisfies Record<DimensionKey, keyof typeof voucherLines.$inferSelect>;

export function rowDimensions(
  row: Pick<typeof voucherLines.$inferSelect, (typeof DIMENSION_COLUMNS)[DimensionKey]>,
): LineDimensions {
  const dimensions: LineDimensions = {};
  for (const [key, column] of Object.entries(DIMENSION_COLUMNS) as [
    DimensionKey,
    (typeof DIMENSION_COLUMNS)[DimensionKey],
  ][]) {
    const id = row[column];
    if (id) dimensions[key] = id;
  }
  return dimensions;
}

export const dimensionColumns = (dimensions: LineDimensions | undefined) => ({
  projectId: dimensions?.project ?? null,
  siteId: dimensions?.site ?? null,
  departmentId: dimensions?.department ?? null,
  costCodeId: dimensions?.cost_code ?? null,
  costCentreId: dimensions?.cost_centre ?? null,
});

/** Adds the code and name of each chosen dimension value, in display order. */
export async function withTags<T extends { dimensions: LineDimensions }>(
  tx: Transaction,
  lines: T[],
): Promise<(T & { tags: LineTag[] })[]> {
  const chosen = lines.flatMap((line) => Object.entries(line.dimensions));
  const projectIds = [...new Set(chosen.filter(([key]) => key === 'project').map(([, id]) => id))];
  const valueIds = [...new Set(chosen.filter(([key]) => key !== 'project').map(([, id]) => id))];
  const names = new Map<string, { code: string; name: string }>();
  if (projectIds.length) {
    for (const project of await tx
      .select({ id: projects.id, code: projects.code, name: projects.name })
      .from(projects)
      .where(inArray(projects.id, projectIds))) {
      names.set(project.id, project);
    }
  }
  if (valueIds.length) {
    for (const value of await tx
      .select({ id: dimensionValues.id, code: dimensionValues.code, name: dimensionValues.name })
      .from(dimensionValues)
      .where(inArray(dimensionValues.id, valueIds))) {
      names.set(value.id, value);
    }
  }
  return lines.map((line) => ({
    ...line,
    tags: DIMENSIONS.flatMap(({ value: dimension }) => {
      const id = line.dimensions[dimension];
      const known = id ? names.get(id) : undefined;
      return id && known ? [{ dimension, id, ...known }] : [];
    }),
  }));
}
