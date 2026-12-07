import { describe, expect, it } from 'vitest';
import {
  receiptValuePaise,
  validateMaterial,
  validateMaterialReceipt,
  type MaterialMovement,
} from './material';
import { buildProjectCostSummary, type ProjectCostBillInput } from './project-cost';

const base: Omit<MaterialMovement, 'id' | 'kind' | 'quantityMilli' | 'ratePaise' | 'valuePaise'> = {
  projectId: 'p1',
  siteId: 's1',
  siteCode: 'NW',
  siteName: 'North Wing',
  materialId: 'm1',
  materialCode: 'CEM',
  materialName: 'OPC Cement',
  unit: 'bag',
  movementDate: '2026-04-10',
  supplierId: null,
  supplierName: null,
  billId: null,
  reference: '',
  activity: '',
  notes: '',
  createdAt: '2026-04-10T10:00:00.000Z',
};

const mv = (
  id: string,
  kind: MaterialMovement['kind'],
  quantityMilli: number,
  ratePaise: number,
  valuePaise: number,
  extra: Partial<MaterialMovement> = {},
): MaterialMovement => ({ ...base, id, kind, quantityMilli, ratePaise, valuePaise, ...extra });

describe('material tracking', () => {
  it('values receipts at qty × rate', () => {
    expect(receiptValuePaise(100_000, 38_000)).toBe(3_800_000);
    expect(receiptValuePaise(2_500, 10_001)).toBe(25_003);
  });

  it('validates materials and receipts', () => {
    expect(validateMaterial({ code: '', name: '', unit: '' })).toEqual({
      code: 'Enter a material code.',
      name: 'Enter the material name.',
      unit: 'Enter the unit, for example bag or MT.',
    });
    expect(
      validateMaterial({ code: 'CEM', name: 'Cement', unit: 'bag' }, [{ id: 'x', code: 'cem' }])
        .code,
    ).toMatch(/already/);
    const sites = [{ id: 's1', status: 'active' as const }];
    expect(
      validateMaterialReceipt(
        {
          siteId: 's1',
          materialId: 'm1',
          movementDate: '2026-04-10',
          quantityMilli: 0,
          ratePaise: 0,
          reference: '',
        },
        sites,
        [{ id: 'm1', active: true }],
      ),
    ).toEqual({
      quantityMilli: 'Enter the quantity received.',
      ratePaise: 'Enter the rate per unit.',
      reference: 'Enter the GRN or challan number.',
    });
  });

  it('issues become project material cost; GRN-linked bills are not counted twice', () => {
    const bill: ProjectCostBillInput = {
      id: 'b1',
      partyId: 'sup',
      partyName: 'SUP · Cement Traders',
      supplierInvoiceNumber: 'INV-1',
      invoiceDate: '2026-04-10',
      status: 'posted',
      lines: [
        {
          lineNo: 1,
          description: 'Cement',
          ledgerId: 'l1',
          ledgerName: 'Purchases',
          amountPaise: 3_800_000,
          projectId: 'p1',
          siteId: 's1',
          costCategory: 'material',
        },
      ],
      debitNotes: [],
      voucher: null,
    };
    const project = {
      id: 'p1',
      code: 'P1',
      name: 'Tower',
      sites: [{ id: 's1', code: 'NW', name: 'North Wing', active: true }],
    };
    const ledgers = [
      { id: 'l1', name: 'Purchases', nature: 'expense' as const, costCategory: null },
    ];
    // Without a GRN link the bill is material cost as before.
    expect(buildProjectCostSummary({ project, ledgers, bills: [bill] }).byCategory.material).toBe(
      3_800_000,
    );
    const summary = buildProjectCostSummary({
      project,
      ledgers,
      bills: [bill],
      materialMovements: [
        mv('r', 'receipt', 100_000, 38_000, 3_800_000, { billId: 'b1' }),
        mv('i', 'issue', 40_000, 38_000, 1_520_000, { activity: 'Slab casting' }),
      ],
    });
    expect(summary.byCategory.material).toBe(1_520_000);
    expect(summary.entries).toHaveLength(1);
    expect(summary.entries[0]).toMatchObject({
      sourceType: 'material_issue',
      category: 'material',
      siteId: 's1',
      amountPaise: 1_520_000,
    });
  });
});
