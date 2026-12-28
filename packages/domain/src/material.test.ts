import { describe, expect, it } from 'vitest';
import { materialIssueToBillableCostItem } from './billable';
import {
  computeSiteStock,
  issueValuePaise,
  receiptValuePaise,
  resolveMaterialReceiptAmounts,
  validateMaterial,
  validateMaterialIssue,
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

  it('computes weighted average site stock', () => {
    const stock = computeSiteStock([
      mv('a', 'receipt', 100_000, 38_000, 3_800_000, { createdAt: '2026-04-10T10:00:00Z' }),
      mv('b', 'receipt', 100_000, 40_000, 4_000_000, { createdAt: '2026-04-10T11:00:00Z' }),
    ]);
    expect(stock).toHaveLength(1);
    expect(stock[0]).toMatchObject({
      quantityMilli: 200_000,
      valuePaise: 7_800_000,
      averageRatePaise: 39_000,
    });
    const value = issueValuePaise(stock[0]!, 50_000);
    expect(value).toBe(1_950_000);
    const after = computeSiteStock([
      mv('a', 'receipt', 100_000, 38_000, 3_800_000, { createdAt: '2026-04-10T10:00:00Z' }),
      mv('b', 'receipt', 100_000, 40_000, 4_000_000, { createdAt: '2026-04-10T11:00:00Z' }),
      mv('c', 'issue', 50_000, 39_000, value, { createdAt: '2026-04-10T12:00:00Z' }),
    ]);
    expect(after[0]).toMatchObject({
      receivedMilli: 200_000,
      issuedMilli: 50_000,
      quantityMilli: 150_000,
      valuePaise: 5_850_000,
    });
  });

  it('issuing everything takes the whole remaining value', () => {
    expect(issueValuePaise({ quantityMilli: 3_000, valuePaise: 1_001 }, 3_000)).toBe(1_001);
    expect(issueValuePaise({ quantityMilli: 0, valuePaise: 0 }, 1_000)).toBe(0);
  });

  it('validates materials, receipts and issues', () => {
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
          valuePaise: 0,
          reference: '',
        },
        sites,
        [{ id: 'm1', active: true }],
      ),
    ).toEqual({
      valuePaise: 'Enter the amount.',
    });
    expect(
      validateMaterialReceipt(
        {
          siteId: 's1',
          materialId: 'm1',
          movementDate: '2026-04-10',
          valuePaise: 25_000,
          supplierId: 'sup-1',
          paidFromLedgerId: 'led-cash',
        },
        sites,
        [{ id: 'm1', active: true }],
      ).supplierId,
    ).toBe('Choose either a supplier or a cash/bank account, not both.');
    expect(resolveMaterialReceiptAmounts({ valuePaise: 35_000 })).toEqual({
      quantityMilli: 0,
      ratePaise: 0,
      valuePaise: 35_000,
    });
    expect(
      resolveMaterialReceiptAmounts({ quantityMilli: 2_000, valuePaise: 50_000 }),
    ).toEqual({
      quantityMilli: 2_000,
      ratePaise: 25_000,
      valuePaise: 50_000,
    });
    const stock = computeSiteStock([mv('a', 'receipt', 10_000, 100, 1_000)]);
    expect(
      validateMaterialIssue(
        {
          siteId: 's1',
          materialId: 'm1',
          movementDate: '2026-04-10',
          quantityMilli: 12_000,
          activity: 'Slab',
        },
        sites,
        stock,
      ).quantityMilli,
    ).toBe('Only 10 bag in stock at this site.');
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

  it('ignores direct and billable receipts in site stock and hides supplier/account on client bill items', () => {
    const stock = computeSiteStock([
      mv('stock-r', 'receipt', 10_000, 100, 1_000),
      mv('lump-r', 'receipt', 0, 0, 25_000, { notes: 'Wire & bulbs' }),
      mv('billable-r', 'receipt', 5_000, 2_000, 10_000, { isBillable: true }),
    ]);
    expect(stock).toHaveLength(1);
    expect(stock[0]!.quantityMilli).toBe(10_000);

    const billableReceipt = mv('br1', 'receipt', 0, 0, 25_000, {
      materialName: 'Electrical work',
      notes: 'Wire and LED bulb',
      supplierId: 'sup-1',
      supplierName: 'SUP · Secret Hardware',
      paidFromLedgerId: 'led-pc',
      paidFromLedgerName: 'Ravi Petty Cash',
      pettyCashFundName: 'Ravi Petty Cash',
      reference: 'INTERNAL-99',
      isBillable: true,
    });
    const clientItem = materialIssueToBillableCostItem(billableReceipt, {
      name: 'Villa Project',
      clientId: 'c1',
      clientName: 'Mr. Nair',
    });
    expect(clientItem).toMatchObject({
      sourceType: 'material_issue',
      documentNumber: '',
      description: 'Electrical work — Wire and LED bulb',
      payeeLabel: '',
      quantityLabel: '',
      amountPaise: 25_000,
      billableStatus: 'billable',
    });

    const billableWithQty = mv('br2', 'receipt', 2_000, 12_500, 25_000, {
      materialName: 'Electrical work',
      unit: 'nos',
      isBillable: true,
    });
    expect(
      materialIssueToBillableCostItem(billableWithQty, {
        name: 'Villa Project',
        clientId: 'c1',
        clientName: 'Mr. Nair',
      })?.quantityLabel,
    ).toBe('2 NOS');

    // Non-billable receipts stay out of client billable items.
    expect(
      materialIssueToBillableCostItem(mv('nr', 'receipt', 0, 0, 10_000, { isBillable: false }), {
        name: 'Villa Project',
        clientId: 'c1',
        clientName: 'Mr. Nair',
      }),
    ).toBeNull();
  });

  it('counts direct site purchase receipts with positive qty and non-billable status immediately as project cost without double-counting the linked bill', () => {
    const bill: ProjectCostBillInput = {
      id: 'b-direct',
      partyId: 'sup',
      partyName: 'SUP · Cement Traders',
      supplierInvoiceNumber: 'INV-2',
      invoiceDate: '2026-04-12',
      status: 'posted',
      lines: [
        {
          lineNo: 1,
          description: 'Cement',
          ledgerId: 'l1',
          ledgerName: 'Purchases',
          amountPaise: 1_900_000,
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
    const summary = buildProjectCostSummary({
      project,
      ledgers,
      bills: [bill],
      materialMovements: [
        mv('r-direct', 'receipt', 50_000, 38_000, 1_900_000, {
          billId: 'b-direct',
          notes: '50 bags cement for slab',
          isBillable: false,
        }),
      ],
    });
    expect(summary.byCategory.material).toBe(1_900_000);
    expect(summary.entries).toHaveLength(1);
    expect(summary.entries[0]).toMatchObject({
      sourceType: 'material_issue',
      category: 'material',
      siteId: 's1',
      description: 'OPC Cement — 50 bags cement for slab',
      amountPaise: 1_900_000,
    });
  });
});
