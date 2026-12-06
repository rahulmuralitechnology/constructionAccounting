import { describe, expect, it } from 'vitest';
import { dailyWorkTotals } from './work-book';
import type { ProjectDetail } from './project';

describe('dailyWorkTotals', () => {
  const project = {
    attendance: [
      { workDate: '2026-12-06', siteId: 's1', amountPaise: 300_000 },
      { workDate: '2026-12-05', siteId: 's1', amountPaise: 99_900 },
    ],
    materialMovements: [
      { kind: 'receipt', movementDate: '2026-12-06', siteId: 's2', valuePaise: 50_000 },
      { kind: 'issue', movementDate: '2026-12-06', siteId: 's1', valuePaise: 70_000 },
    ],
    equipmentHires: [{ startDate: '2026-12-06', siteId: 's1', amountPaise: 20_000 }],
  } as unknown as ProjectDetail;

  it('sums labour, material receipts and equipment for the day', () => {
    expect(dailyWorkTotals(project, '2026-12-06')).toEqual({
      labourPaise: 300_000,
      materialPaise: 50_000,
      equipmentPaise: 20_000,
      totalPaise: 370_000,
    });
  });

  it('filters by site', () => {
    expect(dailyWorkTotals(project, '2026-12-06', 's1').totalPaise).toBe(320_000);
  });
});
