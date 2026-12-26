import { describe, expect, it } from 'vitest';
import {
  equipmentHireAmountPaise,
  equipmentHireBillIds,
  equipmentReadingDurationMilli,
  hireDaysBetween,
  validateEquipmentHire,
  type EquipmentHire,
} from './equipment';
import { collectProjectCosts } from './project-cost';

const sites = [{ id: 's1', status: 'active' as const }];
const valid = {
  siteId: 's1',
  equipment: 'JCB 3DX excavator',
  startDate: '2026-11-01',
  endDate: '2026-11-10',
  rateBasis: 'day',
  ratePaise: 450_000,
  durationMilli: 10_000,
};

describe('equipment hire', () => {
  it('computes 10 days × daily rate', () => {
    expect(equipmentHireAmountPaise(10_000, 450_000)).toBe(4_500_000);
    expect(equipmentHireAmountPaise(7_500, 120_000)).toBe(900_000);
  });

  it('counts inclusive hire days', () => {
    expect(hireDaysBetween('2026-11-01', '2026-11-10')).toBe(10);
    expect(hireDaysBetween('2026-11-10', '2026-11-01')).toBeNull();
  });

  it('validates input', () => {
    expect(validateEquipmentHire(valid, sites)).toEqual({});
    const errors = validateEquipmentHire(
      {
        ...valid,
        siteId: 'x',
        equipment: ' ',
        rateBasis: 'week',
        ratePaise: 0,
        durationMilli: 0,
        endDate: '2026-10-01',
      },
      sites,
    );
    expect(Object.keys(errors).sort()).toEqual(
      ['durationMilli', 'endDate', 'equipment', 'rateBasis', 'ratePaise', 'siteId'].sort(),
    );
  });

  it('computes duration from valid meter readings and rejects invalid ranges', () => {
    expect(equipmentReadingDurationMilli(100_000, 101_600)).toBe(1_600);
    expect(equipmentReadingDurationMilli(0, 5_000)).toBe(5_000);
    expect(equipmentReadingDurationMilli(null, 5_000)).toBeNull();
    expect(equipmentReadingDurationMilli(5_000, null)).toBeNull();
    expect(equipmentReadingDurationMilli(5_000, 5_000)).toBeNull();
    expect(equipmentReadingDurationMilli(6_000, 5_000)).toBeNull();
    expect(equipmentReadingDurationMilli(-100, 5_000)).toBeNull();

    expect(
      validateEquipmentHire(
        { ...valid, rateBasis: 'hour', durationMilli: 1_600, startReadingMilli: 100_000, endReadingMilli: 101_600 },
        sites,
      ),
    ).toEqual({});
    expect(
      validateEquipmentHire(
        { ...valid, startReadingMilli: 100_000, endReadingMilli: null },
        sites,
      ),
    ).toHaveProperty('endReadingMilli');
    expect(
      validateEquipmentHire(
        { ...valid, startReadingMilli: null, endReadingMilli: 101_600 },
        sites,
      ),
    ).toHaveProperty('startReadingMilli');
    expect(
      validateEquipmentHire(
        { ...valid, startReadingMilli: 101_600, endReadingMilli: 100_000 },
        sites,
      ),
    ).toHaveProperty('endReadingMilli');
    expect(
      validateEquipmentHire(
        { ...valid, startReadingMilli: -1, endReadingMilli: 100_000 },
        sites,
      ),
    ).toHaveProperty('startReadingMilli');
  });

  it('posts hire as equipment cost and collects linked bill ids', () => {
    const hire: EquipmentHire = {
      id: 'h1',
      projectId: 'p1',
      siteId: 's1',
      siteCode: 'S1',
      siteName: 'Tower A',
      equipment: 'JCB',
      supplierId: null,
      supplierName: null,
      billId: 'b1',
      startDate: '2026-11-01',
      endDate: '2026-11-10',
      rateBasis: 'day',
      ratePaise: 450_000,
      durationMilli: 10_000,
      amountPaise: 4_500_000,
      reference: '',
      notes: '',
      createdAt: '2026-11-01T00:00:00Z',
    };
    expect([...equipmentHireBillIds([hire])]).toEqual(['b1']);
    const entries = collectProjectCosts({
      project: { id: 'p1' } as never,
      equipmentHires: [hire],
    } as never);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      sourceType: 'equipment_hire',
      category: 'equipment',
      siteId: 's1',
      amountPaise: 4_500_000,
    });
  });
});
