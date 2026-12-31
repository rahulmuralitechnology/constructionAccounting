import { describe, expect, it } from 'vitest';
import {
  BILLABLE_STATUS_LABELS,
  billLineToBillableCostItem,
  buildBillableCostsResponse,
  buildCostPlusInvoiceInput,
  buildExactCostInvoiceInput,
  calculateCostPlusMarkupPaise,
  computeCostPlusBreakdown,
  expenseClaimToBillableCostItem,
  normalizeBillableStatus,
  officeExpenseToBillableCostItem,
  pettyCashEntryToBillableCostItem,
  supplierPaymentToBillableCostItem,
  summarizeExactCostSelection,
  validateBillableFields,
  validateCostPlusBilling,
  validateExactCostBilling,
} from './billable';
import { validateBill, type Bill } from './bill';
import { validateExpenseClaim, type ExpenseClaimSummary } from './claim';
import { validateOfficeExpense, type OfficeExpenseSummary } from './expense';
import { invoiceTotals } from './invoice';
import { validatePettyCashVoucher, type PettyCashEntry } from './petty-cash';

const baseOfficeExpense = (
  overrides: Partial<OfficeExpenseSummary> = {},
): OfficeExpenseSummary => ({
  id: 'exp-1',
  expenseNumber: 'EXP-00001',
  expenseDate: '2026-11-10',
  categoryId: 'cat-1',
  categoryName: 'Supplies',
  expenseLedgerId: 'led-exp',
  expenseLedgerName: 'Site Expenses',
  partyId: null,
  partyName: null,
  vendorName: 'GeoLab Testing',
  payeeLabel: 'GeoLab Testing',
  reference: 'INV-101',
  description: 'Concrete cube testing',
  status: 'posted',
  amountPaise: 850_000,
  taxRate: 0,
  taxPaise: 0,
  totalPaise: 850_000,
  departmentId: null,
  departmentName: null,
  projectId: 'proj-1',
  projectName: 'PRJ-01 · Metro Viaduct',
  siteId: null,
  siteName: null,
  billableStatus: 'billable',
  clientId: 'cli-1',
  clientName: 'CUS-01 — Metro Rail Corp',
  billedInvoiceId: null,
  billedInvoiceNumber: null,
  voucher: { id: 'v-1', number: 'JV/26-27/0001' },
  ...overrides,
});

const baseClaim = (overrides: Partial<ExpenseClaimSummary> = {}): ExpenseClaimSummary => ({
  id: 'clm-1',
  claimNumber: 'CLM-00001',
  employeeId: 'emp-1',
  employeeCode: 'EMP-01',
  employeeName: 'Rohan Sharma',
  employeeGradeId: null,
  employeeGradeCode: null,
  employeeGradeName: null,
  method: 'actual',
  fromDate: '2026-11-11',
  toDate: '2026-11-12',
  purpose: 'Client site audit',
  origin: 'Mumbai',
  destination: 'Pune',
  departmentId: null,
  departmentName: null,
  projectId: 'proj-1',
  projectName: 'PRJ-01 · Metro Viaduct',
  siteId: null,
  siteName: null,
  billableStatus: 'billable',
  clientId: 'cli-1',
  clientName: 'CUS-01 — Metro Rail Corp',
  billedInvoiceId: null,
  billedInvoiceNumber: null,
  totalPaise: 420_000,
  advanceAppliedPaise: 0,
  lineCount: 2,
  missingReceiptCount: 0,
  status: 'posted',
  voucher: null,
  settlementVoucher: null,
  ...overrides,
});

const basePettyCashEntry = (overrides: Partial<PettyCashEntry> = {}): PettyCashEntry => ({
  id: 'pc-1',
  companyId: 'comp-1',
  fundId: 'fund-1',
  entryType: 'expense',
  entryNumber: 'PCV-00001',
  entryDate: '2026-11-13',
  amountPaise: 150_000,
  mode: null,
  reference: '',
  sourceLedgerId: null,
  sourceLedgerName: null,
  payeeName: 'BluePrint Copy Centre',
  partyId: null,
  partyName: null,
  categoryId: 'cat-1',
  categoryName: 'Stationery',
  expenseLedgerId: 'led-exp',
  expenseLedgerName: 'Site Expenses',
  description: 'A0 structural drawing prints',
  narration: '',
  departmentId: null,
  departmentName: null,
  projectId: 'proj-1',
  projectName: 'PRJ-01 · Metro Viaduct',
  siteId: null,
  siteName: null,
  billableStatus: 'billable',
  clientId: 'cli-1',
  clientName: 'CUS-01 — Metro Rail Corp',
  billedInvoiceId: null,
  billedInvoiceNumber: null,
  voucher: { id: 'v-2', number: 'PV/26-27/0001' },
  createdAt: '2026-11-13T00:00:00Z',
  ...overrides,
});

describe('supplierPaymentToBillableCostItem', () => {
  const project = {
    name: 'Metro Viaduct',
    clientId: 'cli-1',
    clientName: 'CUS-01 — Metro Rail Corp',
  };

  it('maps billable advance/direct payments and marks readyToBill accurately', () => {
    const advanceItem = supplierPaymentToBillableCostItem(
      {
        id: 'pay-1',
        partyName: 'SUP-01 — Mason Team',
        paymentDate: '2026-12-31',
        reference: '',
        narration: 'Site advance for block A',
        amountPaise: 1_000_000,
        advancePaise: 400_000,
        projectId: 'proj-1',
        isBillable: true,
        billedInvoiceId: null,
        billedInvoiceNumber: null,
        voucher: { id: 'v-1', number: 'PV/26-27/0012' },
      },
      project,
    );
    expect(advanceItem).toMatchObject({
      id: 'supplier_payment:pay-1',
      sourceType: 'supplier_payment',
      sourceId: 'pay-1',
      documentNumber: 'PV/26-27/0012',
      categoryOrType: 'Advance payment',
      description: 'Site advance for block A',
      amountPaise: 400_000,
      billableStatus: 'billable',
      readyToBill: true,
      clientId: 'cli-1',
      projectId: 'proj-1',
    });

    const nonBillable = supplierPaymentToBillableCostItem(
      {
        id: 'pay-2',
        partyName: 'SUP-01 — Mason Team',
        paymentDate: '2026-12-31',
        reference: '',
        narration: '',
        amountPaise: 250_000,
        advancePaise: 0,
        projectId: 'proj-1',
        isBillable: false,
        billedInvoiceId: null,
        billedInvoiceNumber: null,
        voucher: { id: 'v-2', number: 'PV/26-27/0013' },
      },
      project,
    );
    expect(nonBillable?.billableStatus).toBe('non_billable');
    expect(nonBillable?.readyToBill).toBe(false);

    const noProject = supplierPaymentToBillableCostItem(
      {
        id: 'pay-3',
        partyName: 'SUP-01 — Mason Team',
        paymentDate: '2026-12-31',
        reference: '',
        narration: '',
        amountPaise: 250_000,
        advancePaise: 0,
        projectId: null,
        isBillable: false,
        billedInvoiceId: null,
        billedInvoiceNumber: null,
        voucher: { id: 'v-3', number: 'PV/26-27/0014' },
      },
      project,
    );
    expect(noProject).toBeNull();
  });

  it('excludes already billed or clientless projects from readyToBill', () => {
    const billed = supplierPaymentToBillableCostItem(
      {
        id: 'pay-4',
        partyName: 'SUP-01 — Mason Team',
        paymentDate: '2026-12-31',
        reference: '',
        narration: '',
        amountPaise: 300_000,
        advancePaise: 300_000,
        projectId: 'proj-1',
        isBillable: true,
        billedInvoiceId: 'inv-1',
        billedInvoiceNumber: 'INV/26-27/0001',
        voucher: { id: 'v-4', number: 'PV/26-27/0015' },
      },
      project,
    );
    expect(billed?.readyToBill).toBe(false);

    const noClient = supplierPaymentToBillableCostItem(
      {
        id: 'pay-5',
        partyName: 'SUP-01 — Mason Team',
        paymentDate: '2026-12-31',
        reference: '',
        narration: '',
        amountPaise: 300_000,
        advancePaise: 300_000,
        projectId: 'proj-1',
        isBillable: true,
        billedInvoiceId: null,
        billedInvoiceNumber: null,
        voucher: { id: 'v-5', number: 'PV/26-27/0016' },
      },
      { name: 'Internal Yard', clientId: null, clientName: null },
    );
    expect(noClient?.readyToBill).toBe(false);
  });
});

describe('billable expense flag & cost list (F4.11, Req 8.13, Ex 11)', () => {
  it('defaults omitted billableStatus to non_billable and exposes expected labels', () => {
    expect(normalizeBillableStatus(undefined)).toBe('non_billable');
    expect(normalizeBillableStatus(null)).toBe('non_billable');
    expect(normalizeBillableStatus('billable')).toBe('billable');
    expect(normalizeBillableStatus('pending_review')).toBe('pending_review');
    expect(BILLABLE_STATUS_LABELS).toEqual({
      non_billable: 'Non-billable',
      billable: 'Billable',
      pending_review: 'Pending review',
    });
  });

  it('requires both clientId and projectId when billableStatus is billable across expenses, claims, and petty cash', () => {
    expect(validateBillableFields({})).toEqual({});
    expect(validateBillableFields({ billableStatus: 'non_billable' })).toEqual({});
    expect(validateBillableFields({ billableStatus: 'pending_review' })).toEqual({});

    expect(
      validateBillableFields({
        billableStatus: 'billable',
        projectId: null,
        clientId: null,
      }),
    ).toEqual({
      projectId: 'Select a project for a billable expense.',
      clientId: 'Select a client for a billable expense.',
    });

    expect(
      validateOfficeExpense({
        expenseDate: '2026-11-10',
        categoryId: 'cat-1',
        expenseLedgerId: 'led-1',
        partyId: null,
        vendorName: 'Vendor',
        reference: '',
        description: 'Testing',
        narration: '',
        amountPaise: 300_000,
        taxRate: 0,
        departmentId: null,
        projectId: null,
        siteId: null,
        billableStatus: 'billable',
        clientId: 'cli-1',
      }),
    ).toEqual({
      projectId: 'Select a project for a billable expense.',
    });

    expect(
      validateExpenseClaim({
        employeeId: 'emp-1',
        method: 'rate',
        fromDate: '2026-11-10',
        toDate: '2026-11-11',
        purpose: 'Client meeting',
        origin: 'Mumbai',
        destination: 'Pune',
        distanceKmMilli: 120_000,
        daysMilli: 1_000,
        lines: [],
        billableStatus: 'billable',
        projectId: 'proj-1',
        clientId: null,
      }),
    ).toEqual({
      clientId: 'Select a client for a billable expense.',
    });

    expect(
      validatePettyCashVoucher(
        {
          entryDate: '2026-11-10',
          categoryId: 'cat-1',
          expenseLedgerId: 'led-exp',
          amountPaise: 50_000,
          description: 'Site courier',
          billableStatus: 'billable',
          projectId: null,
          clientId: null,
        },
        {
          fundLedgerId: 'led-pc',
          fundActive: true,
          categoryActive: true,
          expenseLedger: { id: 'led-exp', nature: 'expense' },
        },
      ),
    ).toEqual({
      projectId: 'Select a project for a billable expense.',
      clientId: 'Select a client for a billable expense.',
    });
  });

  it('Ex 11: excludes ₹3,000 non-billable meeting expense and pending-review items from billable cost list', () => {
    const billableTesting = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-billable',
        expenseNumber: 'EXP-00001',
        description: 'Site soil testing',
        amountPaise: 850_000,
        totalPaise: 850_000,
        billableStatus: 'billable',
      }),
    );

    // Ex 11: ₹3,000 non-billable meeting expense, even when tagged to the same project!
    const nonBillableMeeting = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-meeting',
        expenseNumber: 'EXP-00002',
        description: 'Internal team meeting lunch',
        amountPaise: 300_000,
        totalPaise: 300_000,
        billableStatus: 'non_billable',
        clientId: null,
        clientName: null,
      }),
    );

    const pendingPrintouts = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-pending',
        expenseNumber: 'EXP-00003',
        description: 'Drawing printouts awaiting PM review',
        amountPaise: 180_000,
        totalPaise: 180_000,
        billableStatus: 'pending_review',
        clientId: null,
        clientName: null,
      }),
    );

    const draftExpense = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-draft',
        status: 'draft',
        amountPaise: 500_000,
        totalPaise: 500_000,
      }),
    );
    expect(draftExpense?.readyToBill).toBe(false);

    const billableClaim = expenseClaimToBillableCostItem(baseClaim());
    const billablePettyCash = pettyCashEntryToBillableCostItem(basePettyCashEntry(), {
      id: 'fund-1',
      name: 'Site Imprest',
    });
    const floatEntry = pettyCashEntryToBillableCostItem(
      basePettyCashEntry({ entryType: 'float', billableStatus: 'non_billable' }),
      { id: 'fund-1', name: 'Site Imprest' },
    );
    expect(floatEntry).toBeNull();

    const billableView = buildBillableCostsResponse([
      billableTesting,
      nonBillableMeeting,
      pendingPrintouts,
      billableClaim,
      billablePettyCash,
    ]);

    expect(billableView.items.map((i) => i.documentNumber)).toEqual([
      'PCV-00001',
      'CLM-00001',
      'EXP-00001',
    ]);
    // ₹3,000 meeting expense (EXP-00002) and pending review (EXP-00003) are strictly excluded!
    expect(billableView.items.some((i) => i.documentNumber === 'EXP-00002')).toBe(false);
    expect(billableView.items.some((i) => i.documentNumber === 'EXP-00003')).toBe(false);
    expect(billableView.summary).toEqual({
      billableCount: 3,
      totalBillablePaise: 850_000 + 420_000 + 150_000,
      readyToBillCount: 3,
      readyToBillPaise: 850_000 + 420_000 + 150_000,
      unbilledPaise: 850_000 + 420_000 + 150_000,
      billedCount: 0,
      billedPaise: 0,
      pendingReviewCount: 1,
      pendingReviewPaise: 180_000,
    });

    const pendingView = buildBillableCostsResponse(
      [billableTesting, nonBillableMeeting, pendingPrintouts, billableClaim, billablePettyCash],
      { view: 'pending_review' },
    );
    expect(pendingView.items.map((i) => i.documentNumber)).toEqual(['EXP-00003']);
  });
});

const baseBill = (overrides: Partial<Bill> = {}): Bill => ({
  id: 'bill-1',
  partyId: 'sup-1',
  partyName: 'SUP-01 — GeoLab Supplies',
  supplierInvoiceNumber: 'GL/2026/014',
  invoiceDate: '2026-11-09',
  dueDate: '2026-11-24',
  status: 'posted',
  subtotalPaise: 450_000,
  taxPaise: 81_000,
  totalPaise: 531_000,
  tdsPaise: 0,
  deductionsPaise: 0,
  paidPaise: 0,
  debitNotePaise: 0,
  nettedPaise: 0,
  retentionReleasedPaise: 0,
  narration: '',
  tdsSection: null,
  tdsRateBp: 0,
  recurringBillId: null,
  createdAt: '2026-11-09T00:00:00Z',
  voucher: { id: 'v-bill-1', number: 'JV/26-27/0009' },
  payments: [],
  deductions: {
    advanceRecoveryPaise: 0,
    retentionPaise: 0,
    recoveryPaise: 0,
    otherDeductionPaise: 0,
    otherDeductionNote: '',
  },
  retentionReleases: [],
  debitNotes: [],
  nettings: [],
  lines: [
    {
      id: 'bl-1',
      lineNo: 1,
      description: 'Core drilling & test cylinder supply',
      ledgerId: 'led-mat',
      ledgerName: 'Site Materials',
      quantityMilli: 1_000,
      ratePaise: 450_000,
      taxRate: 18,
      amountPaise: 450_000,
      taxPaise: 81_000,
      projectId: 'proj-1',
      siteId: null,
      costCategory: 'material',
      billableStatus: 'billable',
      clientId: 'cli-1',
      clientName: 'CUS-01 — Metro Rail Corp',
      billedInvoiceId: null,
      billedInvoiceNumber: null,
    },
  ],
  ...overrides,
});

describe('exact-cost billing (F5.10, Req 7.2, Ex 8)', () => {
  it('validates billable supplier bill lines requiring project even without a client', () => {
    expect(
      validateBill({
        partyId: 'sup-1',
        supplierInvoiceNumber: 'SUP-01',
        invoiceDate: '2026-11-10',
        dueDate: '2026-11-25',
        narration: '',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Testing',
            ledgerId: 'led-1',
            quantityMilli: 1_000,
            ratePaise: 500_000,
            taxRate: 18,
            billableStatus: 'billable',
            projectId: null,
            clientId: null,
          },
        ],
      }),
    ).toEqual({
      'lines.0.projectId': 'Select a project for a billable expense.',
    });
  });

  it('builds an exact-cost draft invoice for Ex 8 (₹18,500) across expenses, claims, petty cash, and supplier bill lines', () => {
    // Ex 8 total = ₹8,500 + ₹4,000 + ₹1,500 + ₹4,500 = ₹18,500 (1,850,000 paise)
    const expItem = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-1',
        expenseNumber: 'EXP-00001',
        expenseDate: '2026-11-10',
        description: 'Concrete cube testing',
        amountPaise: 850_000,
        taxRate: 18,
        taxPaise: 153_000,
        totalPaise: 1_003_000,
        status: 'posted',
      }),
    )!;
    const claimItem = expenseClaimToBillableCostItem(
      baseClaim({
        id: 'clm-1',
        claimNumber: 'CLM-00001',
        toDate: '2026-11-12',
        purpose: 'Site inspection travel',
        totalPaise: 400_000,
        status: 'settled',
      }),
    )!;
    const pcItem = pettyCashEntryToBillableCostItem(
      basePettyCashEntry({
        id: 'pc-1',
        entryNumber: 'PCV-00001',
        entryDate: '2026-11-13',
        description: 'Blueprint prints',
        amountPaise: 150_000,
      }),
      { id: 'fund-1', name: 'Site Imprest' },
    )!;
    const bill = baseBill();
    const billItem = billLineToBillableCostItem(bill, bill.lines[0]!, {
      projectName: 'PRJ-01 · Metro Viaduct',
    })!;

    const selection = summarizeExactCostSelection([expItem, claimItem, pcItem, billItem]);
    expect(selection).toEqual({
      count: 4,
      subtotalPaise: 1_850_000,
      clientIds: ['cli-1'],
      projectIds: ['proj-1'],
      singleClientId: 'cli-1',
      singleProjectId: 'proj-1',
      singleSiteId: null,
      hasMixedClients: false,
      hasIneligibleItems: false,
      canBill: true,
      validationError: null,
    });

    const validation = validateExactCostBilling([expItem, claimItem, pcItem, billItem], {
      incomeLedgerId: 'led-inc',
      invoiceDate: '2026-11-15',
      dueDate: '2026-12-15',
      placeOfSupply: '27',
      taxRate: 18,
      narration: 'Ex 8 exact-cost recovery',
    });

    expect(validation.fieldErrors).toEqual({});
    expect(validation.conflictMessage).toBeNull();
    expect(validation.invoiceInput).not.toBeNull();

    const invoiceInput = validation.invoiceInput!;
    expect(invoiceInput.partyId).toBe('cli-1');
    expect(invoiceInput.projectId).toBe('proj-1');
    expect(invoiceInput.lines).toHaveLength(4);
    expect(invoiceInput.lines.map((l) => l.ratePaise)).toEqual([
      450_000, 850_000, 400_000, 150_000,
    ]);
    expect(invoiceInput.lines.every((l) => l.quantityMilli === 1_000)).toBe(true);

    const totals = invoiceTotals(invoiceInput.lines, false);
    expect(totals.subtotalPaise).toBe(1_850_000);
    expect(totals.taxPaise).toBe(333_000);
    expect(totals.totalPaise).toBe(2_183_000);
  });

  it('excludes billed costs from ready_to_bill and includes them in billed view', () => {
    const billedExpense = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-billed',
        billedInvoiceId: 'inv-1',
        billedInvoiceNumber: 'INV-00001',
      }),
    )!;
    const unbilledClaim = expenseClaimToBillableCostItem(baseClaim())!;
    const draftExpense = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-draft',
        expenseNumber: 'EXP-00002',
        status: 'draft',
        amountPaise: 200_000,
        totalPaise: 200_000,
      }),
    )!;

    expect(billedExpense.readyToBill).toBe(false);
    expect(draftExpense.readyToBill).toBe(false);
    expect(unbilledClaim.readyToBill).toBe(true);

    const readyResp = buildBillableCostsResponse([billedExpense, unbilledClaim, draftExpense], {
      view: 'ready_to_bill',
    });
    expect(readyResp.items.map((i) => i.id)).toEqual(['claim:clm-1']);
    expect(readyResp.summary.readyToBillCount).toBe(1);
    expect(readyResp.summary.readyToBillPaise).toBe(420_000);
    expect(readyResp.summary.billedCount).toBe(1);
    expect(readyResp.summary.billedPaise).toBe(850_000);

    const billedResp = buildBillableCostsResponse([billedExpense, unbilledClaim, draftExpense], {
      view: 'billed',
    });
    expect(billedResp.items.map((i) => i.id)).toEqual(['expense:exp-billed']);
  });

  it('rejects already-billed, unapproved, non-billable, mixed-client, and project-mismatched costs', () => {
    const valid = officeExpenseToBillableCostItem(baseOfficeExpense())!;
    const alreadyBilled = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-2',
        expenseNumber: 'EXP-00002',
        billedInvoiceId: 'inv-1',
        billedInvoiceNumber: 'INV-00001',
      }),
    )!;
    const draft = officeExpenseToBillableCostItem(
      baseOfficeExpense({ id: 'exp-3', expenseNumber: 'EXP-00003', status: 'draft' }),
    )!;
    const otherClient = expenseClaimToBillableCostItem(
      baseClaim({ id: 'clm-2', claimNumber: 'CLM-00002', clientId: 'cli-2' }),
    )!;
    const pendingReview = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-4',
        expenseNumber: 'EXP-00004',
        billableStatus: 'pending_review',
      }),
    )!;

    const baseOpts = {
      incomeLedgerId: 'led-inc',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
      taxRate: 0,
    };

    const resBilled = validateExactCostBilling([alreadyBilled], baseOpts);
    expect(resBilled.conflictMessage).toContain('EXP-00002');
    expect(resBilled.conflictMessage).toContain('INV-00001');
    expect(resBilled.invoiceInput).toBeNull();

    const resDraft = validateExactCostBilling([draft], baseOpts);
    expect(resDraft.conflictMessage).toContain('EXP-00003');
    expect(resDraft.invoiceInput).toBeNull();

    const resPending = validateExactCostBilling([pendingReview], baseOpts);
    expect(resPending.fieldErrors.items).toContain('EXP-00004');
    expect(resPending.invoiceInput).toBeNull();

    const resMixed = validateExactCostBilling([valid, otherClient], baseOpts);
    expect(resMixed.fieldErrors.items).toBe(
      'All selected costs in an exact-cost invoice must belong to the same client.',
    );

    const resProjMismatch = validateExactCostBilling([valid], {
      ...baseOpts,
      projectId: 'proj-other',
    });
    expect(resProjMismatch.fieldErrors.projectId).toBe(
      'All selected costs must belong to the chosen project.',
    );

    const resEmpty = validateExactCostBilling([], baseOpts);
    expect(resEmpty.fieldErrors.items).toBe('Select at least one billable cost to invoice.');
  });

  it('truncates long exact-cost line descriptions safely to 300 characters', () => {
    const longItem = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        description: 'A'.repeat(350),
      }),
    )!;
    const built = buildExactCostInvoiceInput([longItem], {
      incomeLedgerId: 'led-inc',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
      taxRate: 0,
    });
    expect(built.lines[0]!.description.length).toBe(300);
    expect(built.lines[0]!.description.endsWith('…')).toBe(true);
  });
});

describe('cost-plus-markup billing (F5.11, Req 7.3, Ex 7)', () => {
  it('verifies Ex 7: ₹100,000 + 10% markup = ₹110,000 pre-tax, with 18% GST calculated after markup (₹19,800 -> ₹129,800)', () => {
    const expItem = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-cp-1',
        expenseNumber: 'EXP-00010',
        expenseDate: '2026-11-05',
        description: 'Foundation dewatering & shoring',
        amountPaise: 4_500_000, // ₹45,000
        totalPaise: 4_500_000,
      }),
    )!;
    const claimItem = expenseClaimToBillableCostItem(
      baseClaim({
        id: 'clm-cp-1',
        claimNumber: 'CLM-00010',
        toDate: '2026-11-07',
        purpose: 'Structural engineer site supervision travel',
        totalPaise: 1_200_000, // ₹12,000
      }),
    )!;
    const pcItem = pettyCashEntryToBillableCostItem(
      basePettyCashEntry({
        id: 'pc-cp-1',
        entryNumber: 'PCV-00010',
        entryDate: '2026-11-08',
        description: 'Temporary barricading consumables',
        amountPaise: 800_000, // ₹8,000
      }),
      { id: 'fund-1', name: 'Site Imprest' },
    )!;
    const bill = baseBill({
      lines: [
        {
          ...baseBill().lines[0]!,
          id: 'bl-cp-1',
          description: 'Ready-mix concrete M40 batch',
          amountPaise: 3_500_000, // ₹35,000
          ratePaise: 3_500_000,
          taxPaise: 0,
        },
      ],
    });
    const billItem = billLineToBillableCostItem(bill, bill.lines[0]!, {
      projectName: 'PRJ-01 · Metro Viaduct',
    })!;

    // ₹45,000 + ₹12,000 + ₹8,000 + ₹35,000 = ₹100,000 (10,000,000 paise)
    const breakdown = computeCostPlusBreakdown(10_000_000, {
      billingMarkupType: 'percent',
      billingMarkupRateBp: 1000,
    });
    expect(breakdown).toEqual({
      costSubtotalPaise: 10_000_000,
      markupType: 'percent',
      markupRateBp: 1000,
      markupFixedPaise: 0,
      markupPaise: 1_000_000,
      preTaxSubtotalPaise: 11_000_000,
    });

    const validation = validateCostPlusBilling(
      [expItem, claimItem, pcItem, billItem],
      {
        incomeLedgerId: 'led-inc',
        invoiceDate: '2026-11-15',
        dueDate: '2026-11-30',
        placeOfSupply: '27',
        taxRate: 18,
        narration: 'Ex 7 cost-plus billing',
        billingMarkupType: 'percent',
        billingMarkupRateBp: 1000,
      },
      { requireMarkup: true },
    );

    expect(validation.fieldErrors).toEqual({});
    expect(validation.conflictMessage).toBeNull();
    expect(validation.breakdown.preTaxSubtotalPaise).toBe(11_000_000);
    expect(validation.invoiceInput).not.toBeNull();

    const invoiceInput = validation.invoiceInput!;
    expect(invoiceInput.lines).toHaveLength(5);
    expect(invoiceInput.lines[4]).toEqual({
      description: 'Cost-plus markup (10%)',
      ledgerId: 'led-inc',
      quantityMilli: 1_000,
      ratePaise: 1_000_000,
      taxRate: 18,
    });

    const totals = invoiceTotals(invoiceInput.lines, false);
    // Pre-tax ₹110,000 + 18% GST ₹19,800 (CGST ₹9,900 + SGST ₹9,900) = ₹129,800
    expect(totals.subtotalPaise).toBe(11_000_000);
    expect(totals.taxPaise).toBe(1_980_000);
    expect(totals.cgstPaise).toBe(990_000);
    expect(totals.sgstPaise).toBe(990_000);
    expect(totals.totalPaise).toBe(12_980_000);
  });

  it('supports fixed-amount markup per contract with tax calculated after markup (and IGST inter-state)', () => {
    const expItem = officeExpenseToBillableCostItem(
      baseOfficeExpense({
        id: 'exp-fixed-1',
        amountPaise: 5_000_000, // ₹50,000
        totalPaise: 5_000_000,
      }),
    )!;

    expect(
      calculateCostPlusMarkupPaise(5_000_000, {
        billingMarkupType: 'fixed',
        billingMarkupFixedPaise: 1_500_000,
      }),
    ).toBe(1_500_000);

    const { invoiceInput, breakdown } = buildCostPlusInvoiceInput([expItem], {
      incomeLedgerId: 'led-inc',
      markupLedgerId: 'led-markup',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
      placeOfSupply: '29',
      taxRate: 18,
      billingMarkupType: 'fixed',
      billingMarkupFixedPaise: 1_500_000, // ₹15,000
    });

    expect(breakdown.markupPaise).toBe(1_500_000);
    expect(breakdown.preTaxSubtotalPaise).toBe(6_500_000);
    expect(invoiceInput.lines[1]).toEqual({
      description: 'Cost-plus fixed contract markup',
      ledgerId: 'led-markup',
      quantityMilli: 1_000,
      ratePaise: 1_500_000,
      taxRate: 18,
    });

    // Inter-state 18% IGST on ₹65,000 = ₹11,700 -> total ₹76,700
    const totals = invoiceTotals(invoiceInput.lines, true);
    expect(totals.subtotalPaise).toBe(6_500_000);
    expect(totals.igstPaise).toBe(1_170_000);
    expect(totals.taxPaise).toBe(1_170_000);
    expect(totals.totalPaise).toBe(7_670_000);
  });

  it('rejects invalid markup inputs and multi-project selections in cost-plus billing', () => {
    const p1Item = officeExpenseToBillableCostItem(
      baseOfficeExpense({ id: 'exp-p1', projectId: 'proj-1' }),
    )!;
    const p2Item = officeExpenseToBillableCostItem(
      baseOfficeExpense({ id: 'exp-p2', projectId: 'proj-2' }),
    )!;

    const multiProj = validateCostPlusBilling([p1Item, p2Item], {
      incomeLedgerId: 'led-inc',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
      taxRate: 18,
      billingMarkupType: 'percent',
      billingMarkupRateBp: 1000,
    });
    expect(multiProj.fieldErrors.items).toBe(
      'All selected costs in a cost-plus invoice must belong to the same project.',
    );

    const missingMarkup = validateCostPlusBilling(
      [p1Item],
      {
        incomeLedgerId: 'led-inc',
        invoiceDate: '2026-11-15',
        dueDate: '2026-11-30',
        taxRate: 18,
        billingMarkupType: 'none',
      },
      { requireMarkup: true },
    );
    expect(missingMarkup.fieldErrors.billingMarkupType).toBe(
      'Configure a cost-plus markup on the project or specify markup terms.',
    );

    const badPercent = validateCostPlusBilling([p1Item], {
      incomeLedgerId: 'led-inc',
      invoiceDate: '2026-11-15',
      dueDate: '2026-11-30',
      taxRate: 18,
      billingMarkupType: 'percent',
      billingMarkupRateBp: 0,
    });
    expect(badPercent.fieldErrors.billingMarkupRateBp).toBe(
      'Enter a markup percentage greater than 0% (up to 1,000%).',
    );
  });
});
