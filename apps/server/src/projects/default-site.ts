import { and, eq } from 'drizzle-orm';
import { dimensionValues, uuidv7 } from '@ledgerworks/db';
import type { ProjectDetail, ProjectSite } from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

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

  const activeSites = project.sites.filter((site) => site.status !== 'closed');
  if (activeSites.length === 1) {
    return { siteId: activeSites[0]!.id, sites: project.sites };
  }

  if (project.sites.length === 0) {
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

  return { siteId: '', sites: project.sites };
}
