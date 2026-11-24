import { describe, expect, it } from 'vitest';
import {
  buildAgreedRateBillingPreview,
  isWorkEntryEligibleForBilling,
  validateAgreedRateSelection,
  type ProjectRateSchedule,
  type ProjectWorkEntry,
} from './agreed-rate';
import type { Bill } from './bill';
import {
  billableCostKey,
  billLineToBillableCostItem,
  buildBillableCostsResponse,
  collectNonBillableProjectItems,
  equipmentHireToBillableCostItem,
  expenseClaimToBillableCostItem,
  materialIssueToBillableCostItem,
  officeExpenseToBillableCostItem,
  pettyCashEntryToBillableCostItem,
  validateCostPlusBilling,
  validateExactCostBilling,
  validateExactCostSelection,
} from './billable';
import type { ExpenseClaimSummary } from './claim';
import type { EquipmentHire } from './equipment';
import type { OfficeExpenseSummary } from './expense';
import { buildLabourAttendance } from './labour';
import type { MaterialMovement } from './material';
import type { PettyCashEntry, PettyCashFund } from './petty-cash';
import type { ProjectDetail } from './project';
import {
  buildProjectCostSummary,
  collectProjectCosts,
  type ProjectCostInputs,
} from './project-cost';
import { buildProjectProfitability } from './project-profitability';

function makeProject(): ProjectDetail {
  return {
    id: 'proj-1',
    companyId: 'comp-1',
    code: 'PRJ-01',
    name: 'Metro Viaduct Phase II',
    status: 'active',
    clientId: 'cli-1',
    clientName: 'CUS-01 · Metro Rail Corp',
    location: 'Bengaluru',
    managerUserId: null,
    managerName: null,
    contractValuePaise: 50_000_000,
    startDate: '2026-04-01',
    endDate: '2027-03-31',
    notes: '',
    budgets: {
      labour: 0,
      subcontractor: 0,
      material: 0,
      equipment: 0,
      travel: 0,
      other: 0,
    },
    totalBudgetPaise: 0,
    siteCount: 1,
    createdAt: '2026-04-01T00:00:00Z',
    members: [],
    attendance: [],
    sites: [
      {
        id: 'site-1',
        projectId: 'proj-1',
        code: 'S1',
        name: 'Pier P1',
        location: 'KM 10',
        managerUserId: null,
        managerName: null,
        status: 'active',
        active: true,
        createdAt: '2026-04-01T00:00:00Z',
      },
    ],
  };
}

const projectLabels = {
  name: 'PRJ-01 · Metro Viaduct Phase II',
  clientId: 'cli-1',
  clientName: 'CUS-01 · Metro Rail Corp',
};

describe('F5.14 Non-billable work', () => {
  it('excludes non-billable costs of every type from all billable views', () => {
    const nonBillableExpense: OfficeExpenseSummary = {
      id: 'exp-nb',
      expenseNumber: 'EXP-0001',
      expenseDate: '2026-11-10',
      categoryId: 'cat-1',
      categoryName: 'Site Overhead',
      expenseLedgerId: 'led-exp',
      expenseLedgerName: 'Site Expenses',
      partyId: null,
      partyName: null,
      vendorName: 'Internal Stores',
      payeeLabel: 'Internal Stores',
      reference: 'NB-EXP-1',
      description: 'Non-billable safety signage',
      status: 'posted',
      amountPaise: 150_000,
      taxRate: 0,
      taxPaise: 0,
      totalPaise: 150_000,
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Viaduct Phase II',
      siteId: 'site-1',
      siteName: 'S1 · Pier P1',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      voucher: { id: 'v-exp', number: 'JV/26-27/001' },
    };

    const billableExpense: OfficeExpenseSummary = {
      ...nonBillableExpense,
      id: 'exp-b',
      expenseNumber: 'EXP-0002',
      description: 'Billable core soil testing',
      amountPaise: 250_000,
      totalPaise: 250_000,
      billableStatus: 'billable',
      clientId: 'cli-1',
      clientName: 'CUS-01 · Metro Rail Corp',
    };

    const nonBillableClaim: ExpenseClaimSummary = {
      id: 'clm-nb',
      claimNumber: 'CLM-0001',
      employeeId: 'emp-1',
      employeeCode: 'EMP-01',
      employeeName: 'Arjun Nair',
      employeeGradeId: null,
      employeeGradeCode: null,
      employeeGradeName: null,
      method: 'actual',
      fromDate: '2026-11-08',
      toDate: '2026-11-08',
      origin: 'Office',
      destination: 'Pier P1',
      purpose: 'Internal audit site visit',
      status: 'approved',
      totalPaise: 120_000,
      lineCount: 1,
      missingReceiptCount: 0,
      advanceAppliedPaise: 0,
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Viaduct Phase II',
      siteId: 'site-1',
      siteName: 'S1 · Pier P1',
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      voucher: null,
      settlementVoucher: null,
    };

    const fund: Pick<PettyCashFund, 'id' | 'name' | 'projectId' | 'projectName'> = {
      id: 'pc-fund-1',
      name: 'Site Imprest',
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Viaduct Phase II',
    };
    const nonBillablePetty: PettyCashEntry = {
      id: 'pc-nb',
      companyId: 'comp-1',
      fundId: 'pc-fund-1',
      entryType: 'expense',
      entryNumber: 'PCV-0001',
      entryDate: '2026-11-09',
      amountPaise: 60_000,
      mode: null,
      reference: '',
      sourceLedgerId: null,
      sourceLedgerName: null,
      payeeName: 'Site Pantry',
      partyId: null,
      partyName: null,
      categoryId: 'cat-1',
      categoryName: 'Welfare',
      expenseLedgerId: 'led-exp',
      expenseLedgerName: 'Site Expenses',
      description: 'Internal crew drinking water',
      narration: '',
      departmentId: null,
      departmentName: null,
      projectId: 'proj-1',
      projectName: 'PRJ-01 · Metro Viaduct Phase II',
      siteId: 'site-1',
      siteName: 'S1 · Pier P1',
      voucher: { id: 'v-pc', number: 'JV/26-27/002' },
      billableStatus: 'non_billable',
      clientId: null,
      clientName: null,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      createdAt: '2026-11-09T09:00:00Z',
    };

    const supplierBill: Pick<
      Bill,
      'id' | 'supplierInvoiceNumber' | 'invoiceDate' | 'partyName' | 'status' | 'voucher'
    > & { lines: Bill['lines'] } = {
      id: 'bill-1',
      supplierInvoiceNumber: 'SUP-NB-1',
      invoiceDate: '2026-11-11',
      partyName: 'SUP-01 · Concrete Works',
      status: 'posted',
      voucher: { id: 'v-bill', number: 'PUR/26-27/001' },
      lines: [
        {
          id: 'bl-nb',
          lineNo: 1,
          ledgerId: 'led-exp',
          ledgerName: 'Site Expenses',
          description: 'Non-billable formwork rework',
          quantityMilli: 1_000,
          ratePaise: 300_000,
          taxRate: 0,
          amountPaise: 300_000,
          taxPaise: 0,
          projectId: 'proj-1',
          siteId: 'site-1',
          costCategory: 'subcontractor',
          billableStatus: 'non_billable',
          clientId: null,
          clientName: null,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
        },
      ],
    };

    const materialReceipt: MaterialMovement = {
      id: 'mat-rcpt',
      projectId: 'proj-1',
      siteId: 'site-1',
      siteCode: 'S1',
      siteName: 'Pier P1',
      materialId: 'mat-1',
      materialCode: 'CEM',
      materialName: 'OPC Cement',
      unit: 'Bag',
      kind: 'receipt',
      movementDate: '2026-11-05',
      quantityMilli: 100_000,
      ratePaise: 40_000,
      valuePaise: 4_000_000,
      supplierId: null,
      supplierName: null,
      billId: null,
      reference: 'GRN-01',
      activity: '',
      notes: '',
      isBillable: false,
      createdAt: '2026-11-05T00:00:00Z',
    };
    expect(materialIssueToBillableCostItem(materialReceipt, projectLabels)).toBeNull();

    const nonBillableIssue: MaterialMovement = {
      ...materialReceipt,
      id: 'mat-iss-nb',
      kind: 'issue',
      movementDate: '2026-11-12',
      quantityMilli: 10_000,
      valuePaise: 400_000,
      reference: '',
      activity: 'Non-billable rectification grouting',
      isBillable: false,
    };
    const billableIssue: MaterialMovement = {
      ...nonBillableIssue,
      id: 'mat-iss-b',
      activity: 'Billable client ramp concrete',
      isBillable: true,
    };

    const nonBillableHire: EquipmentHire = {
      id: 'hire-nb',
      projectId: 'proj-1',
      siteId: 'site-1',
      siteCode: 'S1',
      siteName: 'Pier P1',
      equipment: 'Dewatering Pump (Internal Fix)',
      supplierId: null,
      supplierName: null,
      billId: null,
      startDate: '2026-11-12',
      endDate: null,
      rateBasis: 'day',
      ratePaise: 150_000,
      durationMilli: 2_000,
      amountPaise: 300_000,
      reference: 'LOG-NB-1',
      notes: '',
      isBillable: false,
      createdAt: '2026-11-12T00:00:00Z',
    };
    const billableHire: EquipmentHire = {
      ...nonBillableHire,
      id: 'hire-b',
      equipment: 'Tower Crane Client Extension',
      reference: 'LOG-B-1',
      isBillable: true,
    };

    const candidates = [
      officeExpenseToBillableCostItem(nonBillableExpense),
      officeExpenseToBillableCostItem(billableExpense),
      expenseClaimToBillableCostItem(nonBillableClaim),
      pettyCashEntryToBillableCostItem(nonBillablePetty, fund),
      billLineToBillableCostItem(supplierBill, supplierBill.lines[0]!),
      materialIssueToBillableCostItem(nonBillableIssue, projectLabels),
      materialIssueToBillableCostItem(billableIssue, projectLabels),
      equipmentHireToBillableCostItem(nonBillableHire, projectLabels),
      equipmentHireToBillableCostItem(billableHire, projectLabels),
    ];

    for (const view of ['billable', 'ready_to_bill', 'billed', 'pending_review'] as const) {
      const resp = buildBillableCostsResponse(candidates, { view });
      const ids = resp.items.map((item) => item.id);
      expect(ids).not.toContain('expense:exp-nb');
      expect(ids).not.toContain('claim:clm-nb');
      expect(ids).not.toContain('petty_cash:pc-nb');
      expect(ids).not.toContain('bill_line:bl-nb');
      expect(ids).not.toContain('material_issue:mat-iss-nb');
      expect(ids).not.toContain('equipment_hire:hire-nb');
    }

    const ready = buildBillableCostsResponse(candidates, { view: 'ready_to_bill' });
    expect(ready.items.map((i) => i.id)).toEqual(
      expect.arrayContaining(['expense:exp-b', 'material_issue:mat-iss-b', 'equipment_hire:hire-b']),
    );
    expect(ready.items).toHaveLength(3);

    const byKey = new Map(
      candidates.filter((c): c is NonNullable<typeof c> => Boolean(c)).map((c) => [billableCostKey(c), c]),
    );

    for (const ref of [
      { sourceType: 'expense' as const, sourceId: 'exp-nb' },
      { sourceType: 'claim' as const, sourceId: 'clm-nb' },
      { sourceType: 'petty_cash' as const, sourceId: 'pc-nb' },
      { sourceType: 'bill_line' as const, sourceId: 'bl-nb' },
      { sourceType: 'material_issue' as const, sourceId: 'mat-iss-nb' },
      { sourceType: 'equipment_hire' as const, sourceId: 'hire-nb' },
    ]) {
      const item = byKey.get(billableCostKey(ref))!;
      const sel = validateExactCostSelection([ref], byKey);
      expect(sel.fieldErrors.items).toMatch(/non-billable/i);

      const exact = validateExactCostBilling([item], {
        projectId: 'proj-1',
        siteId: null,
        invoiceDate: '2026-11-15',
        dueDate: '2026-11-30',
        incomeLedgerId: 'led-inc',
        taxRate: 18,
        narration: '',
      });
      expect(exact.fieldErrors.items).toMatch(/non-billable/i);

      const costPlus = validateCostPlusBilling([item], {
        projectId: 'proj-1',
        siteId: null,
        invoiceDate: '2026-11-15',
        dueDate: '2026-11-30',
        incomeLedgerId: 'led-inc',
        taxRate: 18,
        narration: '',
        billingMarkupType: 'percent',
        billingMarkupRateBp: 1000,
        billingMarkupFixedPaise: 0,
      });
      expect(costPlus.fieldErrors.items).toMatch(/non-billable/i);
    }
  });

  it('excludes non-billable agreed-rate work entries and collects non-billable project audit items', () => {
    const schedule: ProjectRateSchedule = {
      id: 'sched-1',
      companyId: 'comp-1',
      projectId: 'proj-1',
      itemName: 'Concrete Grouting',
      unit: 'Cum',
      ratePaise: 500_000,
      ledgerId: 'led-inc',
      ledgerName: 'Contract Revenue',
      taxRate: 18,
      active: true,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    };
    const billableWork: ProjectWorkEntry = {
      id: 'we-b',
      companyId: 'comp-1',
      projectId: 'proj-1',
      siteId: 'site-1',
      siteCode: 'S1',
      siteName: 'Pier P1',
      rateScheduleId: 'sched-1',
      itemName: schedule.itemName,
      unit: schedule.unit,
      ratePaise: schedule.ratePaise,
      defaultLedgerId: schedule.ledgerId,
      defaultTaxRate: schedule.taxRate,
      workDate: '2026-11-12',
      description: 'Main pier foundation',
      quantityMilli: 5_000,
      amountPaise: 2_500_000,
      status: 'approved',
      isBillable: true,
      billedInvoiceId: null,
      billedInvoiceNumber: null,
      approvedAt: '2026-11-12T10:00:00Z',
      createdAt: '2026-11-12T09:00:00Z',
      updatedAt: '2026-11-12T10:00:00Z',
    };
    const nonBillableWork: ProjectWorkEntry = {
      ...billableWork,
      id: 'we-nb',
      description: 'Rework due to site misalignment',
      isBillable: false,
    };

    expect(isWorkEntryEligibleForBilling(billableWork)).toBe(true);
    expect(isWorkEntryEligibleForBilling(nonBillableWork)).toBe(false);

    const preview = buildAgreedRateBillingPreview(
      [billableWork, nonBillableWork].filter(isWorkEntryEligibleForBilling),
    );
    expect(preview.lines.map((l) => l.description)).toEqual([
      'Concrete Grouting (Cum) · S1 — Main pier foundation',
    ]);

    const selError = validateAgreedRateSelection(
      ['we-nb'],
      new Map([
        ['we-b', billableWork],
        ['we-nb', nonBillableWork],
      ]),
    );
    expect(selError.fieldErrors.workEntryIds).toMatch(/non-billable/i);

    const nonBillableAttendance = buildLabourAttendance(
      'att-nb',
      'proj-1',
      {
        siteId: 'site-1',
        contractorId: 'party-lab',
        workDate: '2026-11-12',
        activity: 'Site housekeeping (non-billable)',
        workers: 4,
        hoursCenti: 3200,
        isBillable: false,
      },
      { id: 'site-1', code: 'S1', name: 'Pier P1' },
      { id: 'party-lab', code: 'LAB-01', name: 'Metro Workforce' },
      '2026-11-12T08:00:00Z',
    );
    expect(nonBillableAttendance.isBillable).toBe(false);

    const billableAttendanceRow = buildLabourAttendance(
      'att-b',
      'proj-1',
      {
        siteId: 'site-1',
        contractorId: 'party-lab',
        workDate: '2026-11-12',
        activity: 'Reinforcement fixing',
        workers: 6,
        hoursCenti: 4800,
        isBillable: true,
      },
      { id: 'site-1', code: 'S1', name: 'Pier P1' },
      { id: 'party-lab', code: 'LAB-01', name: 'Metro Workforce' },
      '2026-11-12T08:00:00Z',
    );
    expect(billableAttendanceRow.isBillable).toBe(true);

    const nonBillableAudit = collectNonBillableProjectItems({
      workEntries: [billableWork, nonBillableWork],
      attendance: [nonBillableAttendance, billableAttendanceRow],
      materialMovements: [
        {
          id: 'mat-iss-nb',
          projectId: 'proj-1',
          siteId: 'site-1',
          siteCode: 'S1',
          siteName: 'Pier P1',
          materialId: 'm1',
          materialCode: 'CEM',
          materialName: 'OPC Cement',
          unit: 'Bag',
          kind: 'issue',
          movementDate: '2026-11-13',
          quantityMilli: 10_000,
          ratePaise: 40_000,
          valuePaise: 400_000,
          supplierId: null,
          supplierName: null,
          billId: null,
          reference: '',
          activity: 'Rectification patch',
          notes: '',
          isBillable: false,
          createdAt: '2026-11-13T00:00:00Z',
        },
      ],
      equipmentHires: [
        {
          id: 'eh-nb',
          projectId: 'proj-1',
          siteId: 'site-1',
          siteCode: 'S1',
          siteName: 'Pier P1',
          equipment: 'Concrete Breaker',
          supplierId: null,
          supplierName: null,
          billId: null,
          startDate: '2026-11-13',
          endDate: null,
          rateBasis: 'hour',
          ratePaise: 100_000,
          durationMilli: 5_000,
          amountPaise: 500_000,
          reference: '',
          notes: '',
          isBillable: false,
          createdAt: '2026-11-13T00:00:00Z',
        },
      ],
    });
    expect(nonBillableAudit.map((i) => i.id)).toEqual([
      'equipment_hire:eh-nb',
      'material_issue:mat-iss-nb',
      'attendance:att-nb',
      'work_entry:we-nb',
    ]);
  });

  it('keeps posted non-billable costs inside project cost tracking and reduces project profitability', () => {
    const project = makeProject();
    const costInputs: ProjectCostInputs = {
      project,
      bills: [],
      officeExpenses: [
        {
          id: 'exp-nb',
          expenseNumber: 'EXP-0010',
          expenseDate: '2026-11-10',
          categoryId: 'cat-1',
          categoryName: 'Supplies',
          expenseLedgerId: 'led-exp',
          expenseLedgerName: 'Site Expenses',
          partyId: null,
          partyName: null,
          vendorName: 'Internal Vendor',
          payeeLabel: 'Internal Vendor',
          description: 'Non-billable safety net',
          status: 'posted',
          amountPaise: 1_000_000,
          projectId: 'proj-1',
          siteId: 'site-1',
          voucher: null,
        },
      ],
      expenseClaims: [],
      pettyCashFunds: [],
      vouchers: [],
      materialMovements: [
        {
          id: 'mat-iss-nb',
          projectId: 'proj-1',
          siteId: 'site-1',
          siteCode: 'S1',
          siteName: 'Pier P1',
          materialId: 'm1',
          materialCode: 'CEM',
          materialName: 'OPC Cement',
          unit: 'Bag',
          kind: 'issue',
          movementDate: '2026-11-12',
          quantityMilli: 10_000,
          ratePaise: 50_000,
          valuePaise: 500_000,
          supplierId: null,
          supplierName: null,
          billId: null,
          reference: '',
          activity: 'Non-billable plinth repair',
          notes: '',
          isBillable: false,
          createdAt: '2026-11-12T00:00:00Z',
        },
      ],
      equipmentHires: [
        {
          id: 'hire-nb',
          projectId: 'proj-1',
          siteId: 'site-1',
          siteCode: 'S1',
          siteName: 'Pier P1',
          equipment: 'Generator Set',
          supplierId: null,
          supplierName: null,
          billId: null,
          startDate: '2026-11-12',
          endDate: null,
          rateBasis: 'day',
          ratePaise: 250_000,
          durationMilli: 2_000,
          amountPaise: 500_000,
          reference: '',
          notes: '',
          isBillable: false,
          createdAt: '2026-11-12T00:00:00Z',
        },
      ],
      ledgers: [{ id: 'led-exp', name: 'Site Expenses', nature: 'expense', costCategory: null }],
    };

    const entries = collectProjectCosts(costInputs);
    expect(entries).toHaveLength(3);

    const costSummary = buildProjectCostSummary(costInputs);
    expect(costSummary.totalCostPaise).toBe(2_000_000);

    const profitability = buildProjectProfitability({
      contractValuePaise: project.contractValuePaise,
      postedInvoices: [
        {
          id: 'inv-1',
          subtotalPaise: 10_000_000,
          status: 'posted',
        },
      ],
      postedCreditNotes: [],
      directCostPaise: costSummary.totalCostPaise,
      overheads: [],
    });
    expect(profitability.directCostsPaise).toBe(2_000_000);
    expect(profitability.grossMarginPaise).toBe(8_000_000);
    expect(profitability.marginPaise).toBe(8_000_000);
  });
});
