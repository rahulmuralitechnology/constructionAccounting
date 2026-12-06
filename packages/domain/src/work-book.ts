import type { ProjectDetail } from './project';

export interface DailyWorkTotals {
  labourPaise: number;
  materialPaise: number;
  equipmentPaise: number;
  totalPaise: number;
}

/**
 * Work done on a project for one day (optionally one site): labour wages incl. OT, materials
 * received (GRN value) and equipment hired starting that day. Amounts are integer paise.
 */
export function dailyWorkTotals(
  project: Pick<ProjectDetail, 'attendance' | 'materialMovements' | 'equipmentHires'>,
  date: string,
  siteId?: string,
): DailyWorkTotals {
  const onSite = (id: string) => !siteId || id === siteId;
  const labourPaise = (project.attendance ?? [])
    .filter((r) => r.workDate === date && onSite(r.siteId))
    .reduce((sum, r) => sum + (r.amountPaise ?? 0), 0);
  const materialPaise = (project.materialMovements ?? [])
    .filter((m) => m.kind === 'receipt' && m.movementDate === date && onSite(m.siteId))
    .reduce((sum, m) => sum + m.valuePaise, 0);
  const equipmentPaise = (project.equipmentHires ?? [])
    .filter((h) => h.startDate === date && onSite(h.siteId))
    .reduce((sum, h) => sum + h.amountPaise, 0);
  return {
    labourPaise,
    materialPaise,
    equipmentPaise,
    totalPaise: labourPaise + materialPaise + equipmentPaise,
  };
}
