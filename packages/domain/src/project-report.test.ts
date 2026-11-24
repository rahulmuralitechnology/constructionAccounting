import { describe, expect, it } from 'vitest';
import type { BillableCostItem } from './billable';
import { normalizeProjectBudgets, type ProjectDetail } from './project';
import { UNASSIGNED_PROJECT_SITE_FILTER } from './project-cost';
import {
  buildEmptyProjectReportPack,
  buildProjectReportPack,
  type ProjectReportBillInput,
  type ProjectReportInvoiceInput,
} from './project-report';

function makeProject(overrides: Partial<ProjectDetail> = {}): ProjectDetail {
  return {
    id: 'proj-1',
    companyId: 'comp-1',
    code: 'PRJ-01',
    name: 'Metro Depot Phase 1',
    status: 'active',
    clientId: 'party-client',
    clientName: 'Metro Rail Corp',
    location: 'Mumbai',
    managerUserId: 'user-pm',
    managerName: 'Asha PM',
    contractValuePaise: 100_000_000, // ₹10,00,000
    billingMarkupType: 'percent',
    billingMarkupRateBp: 1000,
    billingMarkupFixedPaise: 0,
    startDate: '2025-04-01',
    endDate: '2026-03-31',
    notes: '',
    budgets: {
      material: 30_000_000,
      labour: 15_000_000,
      subcontractor: 20_000_000,
      equipment: 5_000_000,
      travel: 2_000_000,
      other: 3_000_000,
    },
    totalBudgetPaise: 75_000_000,
    siteCount: 2,
    createdAt: '2025-04-01T00:00:00Z',
    members: [
      {
        userId: 'user-pm',
        displayName: 'Asha PM',
        email: 'asha@example.com',
        role: 'project_manager',
      },
    ],
    sites: [
      {
        id: 'site-north',
        projectId: 'proj-1',
        code: 'NORTH',
        name: 'Site North',
        location: 'Thane',
        managerUserId: 'user-pm',
        managerName: 'Asha PM',
        status: 'active',
        active: true,
        createdAt: '2025-04-01T00:00:00Z',
      },
      {
        id: 'site-south',
        projectId: 'proj-1',
        code: 'SOUTH',
        name: 'Site South',
        location: 'Panvel',
        managerUserId: 'user-pm',
        managerName: 'Asha PM',
        status: 'active',
        active: true,
        createdAt: '2025-04-01T00:00:00Z',
      },
    ],
    attendance: [],
    materialMovements: [],
    equipmentHires: [],
    overheads: [],
    rateSchedules: [],
    workEntries: [],
    milestones: [],
    variations: [],
    ...overrides,
  };
}

function makeReadyBillableCost(overrides: Partial<BillableCostItem> = {}): BillableCostItem {
  return {
    id: 'expense:exp-billable',
    sourceType: 'expense',
    sourceId: 'exp-billable',
    fundId: null,
    billId: null,
    documentNumber: 'OE-002',
    costDate: '2025-05-12',
    categoryOrType: 'Site survey',
    description: 'Soil testing charges',
    payeeLabel: 'Geo Lab',
    amountPaise: 1_500_000,
    taxPaise: 270_000,
    totalPaise: 1_770_000,
    status: 'posted',
    statusLabel: 'Posted',
    readyToBill: true,
    billableStatus: 'billable',
    clientId: 'party-client',
    clientName: 'Metro Rail Corp',
    projectId: 'proj-1',
    projectName: 'PRJ-01 · Metro Depot Phase 1',
    siteId: 'site-north',
    siteName: 'NORTH · Site North',
    billedInvoiceId: null,
    billedInvoiceNumber: null,
    voucher: { id: 'v-oe-2', number: 'PAY-002' },
    ...overrides,
  };
}

describe('buildProjectReportPack', () => {
  it('computes all 5 report sections accurately from underlying project data', () => {
    const project = makeProject({
      materialMovements: [
        // GRN receipt linked to bill-grn (does not directly hit cost; prevents double counting bill-grn)
        {
          id: 'mm-grn',
          projectId: 'proj-1',
          siteId: 'site-north',
          siteCode: 'NORTH',
          siteName: 'Site North',
          materialId: 'mat-cement',
          materialCode: 'CEM',
          materialName: 'Cement 50kg',
          unit: 'bag',
          kind: 'receipt',
          movementDate: '2025-05-02',
          quantityMilli: 100_000,
          ratePaise: 40_000,
          valuePaise: 4_000_000,
          supplierId: 'party-mat',
          supplierName: 'BuildMart',
          billId: 'bill-grn',
          reference: 'GRN-01',
          activity: '',
          notes: '',
          createdAt: '2025-05-02T00:00:00Z',
        },
        // Material issue charged to Site North (material cost = ₹80,000)
        {
          id: 'mm-issue',
          projectId: 'proj-1',
          siteId: 'site-north',
          siteCode: 'NORTH',
          siteName: 'Site North',
          materialId: 'mat-cement',
          materialCode: 'CEM',
          materialName: 'Cement 50kg',
          unit: 'bag',
          kind: 'issue',
          movementDate: '2025-05-05',
          quantityMilli: 20_000,
          ratePaise: 400_000,
          valuePaise: 8_000_000,
          supplierId: null,
          supplierName: null,
          billId: null,
          reference: 'ISS-01',
          activity: 'Footing concrete',
          notes: '',
          createdAt: '2025-05-05T00:00:00Z',
        },
      ],
      equipmentHires: [
        {
          id: 'eh-1',
          projectId: 'proj-1',
          siteId: 'site-south',
          siteCode: 'SOUTH',
          siteName: 'Site South',
          equipment: 'Excavator 20T',
          supplierId: 'party-mat',
          supplierName: 'BuildMart',
          billId: 'bill-hire',
          startDate: '2025-05-06',
          endDate: '2025-05-10',
          rateBasis: 'day',
          ratePaise: 1_000_000,
          durationMilli: 6_000,
          amountPaise: 6_000_000, // ₹60,000 (> budget 50,000 => over!)
          reference: 'EH-01',
          notes: '',
          isBillable: false,
          createdAt: '2025-05-06T00:00:00Z',
        },
      ],
      overheads: [
        {
          id: 'oh-1',
          companyId: 'comp-1',
          projectId: 'proj-1',
          allocationDate: '2025-05-31',
          description: 'HO supervision share May',
          amountPaise: 4_000_000, // ₹40,000
          notes: '',
          createdBy: 'user-pm',
          createdAt: '2025-05-31T00:00:00Z',
        },
      ],
      workEntries: [
        {
          id: 'we-unbilled',
          companyId: 'comp-1',
          projectId: 'proj-1',
          siteId: 'site-north',
          siteCode: 'NORTH',
          siteName: 'Site North',
          rateScheduleId: 'rs-1',
          itemName: 'Excavation',
          unit: 'cum',
          ratePaise: 50_000,
          defaultLedgerId: 'led-rev',
          defaultTaxRate: 1800,
          workDate: '2025-05-15',
          description: 'North trench',
          quantityMilli: 100_000,
          amountPaise: 5_000_000, // ₹50,000 approved unbilled
          status: 'approved',
          isBillable: true,
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          approvedAt: '2025-05-16T00:00:00Z',
          createdAt: '2025-05-15T00:00:00Z',
          updatedAt: '2025-05-16T00:00:00Z',
        },
        {
          id: 'we-billed',
          companyId: 'comp-1',
          projectId: 'proj-1',
          siteId: 'site-north',
          siteCode: 'NORTH',
          siteName: 'Site North',
          rateScheduleId: 'rs-1',
          itemName: 'Excavation',
          unit: 'cum',
          ratePaise: 50_000,
          defaultLedgerId: 'led-rev',
          defaultTaxRate: 1800,
          workDate: '2025-05-10',
          description: 'South trench already billed',
          quantityMilli: 40_000,
          amountPaise: 2_000_000,
          status: 'approved',
          isBillable: true,
          billedInvoiceId: 'inv-1',
          billedInvoiceNumber: 'INV-001',
          approvedAt: '2025-05-11T00:00:00Z',
          createdAt: '2025-05-10T00:00:00Z',
          updatedAt: '2025-05-11T00:00:00Z',
        },
      ],
      milestones: [
        {
          id: 'ms-1',
          companyId: 'comp-1',
          projectId: 'proj-1',
          sequenceNo: 1,
          title: 'Foundation complete',
          description: '',
          percentageBp: 2000,
          amountPaise: 20_000_000,
          dueDate: '2025-05-15',
          claimSubmittedAt: '2025-05-15T00:00:00Z',
          claimNotes: '',
          status: 'billed',
          approvedBy: 'user-pm',
          approvedAt: '2025-05-16T00:00:00Z',
          billedInvoiceId: 'inv-2',
          billedInvoiceNumber: 'INV-002',
          createdAt: '2025-04-01T00:00:00Z',
          updatedAt: '2025-05-20T00:00:00Z',
        },
        {
          id: 'ms-2',
          companyId: 'comp-1',
          projectId: 'proj-1',
          sequenceNo: 2,
          title: 'Plinth level complete',
          description: '',
          percentageBp: 1500,
          amountPaise: 15_000_000, // ₹1,50,000 approved unbilled
          dueDate: '2025-06-01',
          claimSubmittedAt: '2025-05-25T00:00:00Z',
          claimNotes: '',
          status: 'approved',
          approvedBy: 'user-pm',
          approvedAt: '2025-05-26T00:00:00Z',
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          createdAt: '2025-04-01T00:00:00Z',
          updatedAt: '2025-05-26T00:00:00Z',
        },
      ],
      variations: [
        {
          id: 'var-approved',
          companyId: 'comp-1',
          projectId: 'proj-1',
          variationNumber: 'VO-01',
          variationDate: '2025-05-18',
          title: 'Extra retaining wall',
          description: '',
          amountPaise: 15_000_000, // +₹1,50,000 approved & unbilled
          status: 'approved',
          approvedBy: 'user-pm',
          approvedAt: '2025-05-19T00:00:00Z',
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: '',
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          createdAt: '2025-05-18T00:00:00Z',
          updatedAt: '2025-05-19T00:00:00Z',
        },
        {
          id: 'var-billed',
          companyId: 'comp-1',
          projectId: 'proj-1',
          variationNumber: 'VO-02',
          variationDate: '2025-05-20',
          title: 'Boundary drainage',
          description: '',
          amountPaise: 5_000_000, // +₹50,000 approved & already billed
          status: 'billed',
          approvedBy: 'user-pm',
          approvedAt: '2025-05-20T00:00:00Z',
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: '',
          billedInvoiceId: 'inv-3',
          billedInvoiceNumber: 'INV-003',
          createdAt: '2025-05-20T00:00:00Z',
          updatedAt: '2025-05-21T00:00:00Z',
        },
        {
          id: 'var-pending',
          companyId: 'comp-1',
          projectId: 'proj-1',
          variationNumber: 'VO-03',
          variationDate: '2025-05-28',
          title: 'Slope pitching draft',
          description: '',
          amountPaise: 9_000_000, // must be excluded from contract value & unbilled variations!
          status: 'pending',
          approvedBy: null,
          approvedAt: null,
          rejectedBy: null,
          rejectedAt: null,
          rejectionReason: '',
          billedInvoiceId: null,
          billedInvoiceNumber: null,
          createdAt: '2025-05-28T00:00:00Z',
          updatedAt: '2025-05-28T00:00:00Z',
        },
      ],
    });

    const ledgers = [
      { id: 'led-mat', name: 'Site Material', nature: 'expense' as const, costCategory: 'material' as const },
      { id: 'led-lab', name: 'Direct Labour', nature: 'expense' as const, costCategory: 'labour' as const },
      { id: 'led-sub', name: 'Subcontract Works', nature: 'expense' as const, costCategory: 'subcontractor' as const },
      { id: 'led-eq', name: 'Equipment Hire', nature: 'expense' as const, costCategory: 'equipment' as const },
      { id: 'led-trv', name: 'Site Travel', nature: 'expense' as const, costCategory: 'travel' as const },
      { id: 'led-oth', name: 'Site Misc', nature: 'expense' as const, costCategory: 'other' as const },
    ];

    const parties = [
      { id: 'party-client', code: 'CUST-1', name: 'Metro Rail Corp', type: 'customer' as const },
      { id: 'party-mat', code: 'SUP-1', name: 'BuildMart', type: 'supplier' as const },
      { id: 'party-lab', code: 'LC-1', name: 'Ramesh Labour Gang', type: 'labour_contractor' as const },
      { id: 'party-sub', code: 'SC-1', name: 'Apex Civil Contractors', type: 'subcontractor' as const },
    ];

    const bills: ProjectReportBillInput[] = [
      // GRN-linked bill: must NOT double-count into material costs or committed
      {
        id: 'bill-grn',
        partyId: 'party-mat',
        partyName: 'BuildMart',
        partyType: 'supplier',
        supplierInvoiceNumber: 'BM-GRN-1',
        invoiceDate: '2025-05-02',
        dueDate: '2025-06-01',
        status: 'posted',
        subtotalPaise: 4_000_000,
        taxPaise: 720_000,
        totalPaise: 4_720_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        lines: [
          {
            lineNo: 1,
            description: 'Cement stock receipt',
            ledgerId: 'led-mat',
            ledgerName: 'Site Material',
            amountPaise: 4_000_000,
            taxPaise: 720_000,
            projectId: 'proj-1',
            siteId: 'site-north',
            costCategory: 'material',
          },
        ],
      },
      // Equipment-hire-linked bill: must NOT double-count into equipment costs
      {
        id: 'bill-hire',
        partyId: 'party-mat',
        partyName: 'BuildMart',
        partyType: 'supplier',
        supplierInvoiceNumber: 'BM-EQ-1',
        invoiceDate: '2025-05-10',
        dueDate: '2025-06-09',
        status: 'posted',
        subtotalPaise: 6_000_000,
        taxPaise: 1_080_000,
        totalPaise: 7_080_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        lines: [
          {
            lineNo: 1,
            description: 'Excavator hire bill',
            ledgerId: 'led-eq',
            ledgerName: 'Equipment Hire',
            amountPaise: 6_000_000,
            taxPaise: 1_080_000,
            projectId: 'proj-1',
            siteId: 'site-south',
            costCategory: 'equipment',
          },
        ],
      },
      // Posted supplier bill (Material) with debit note reducing project material cost!
      {
        id: 'bill-sup-mat',
        partyId: 'party-mat',
        partyName: 'BuildMart',
        partyType: 'supplier',
        supplierInvoiceNumber: 'BM-101',
        invoiceDate: '2025-05-08',
        dueDate: '2025-06-07',
        status: 'posted',
        subtotalPaise: 10_000_000,
        taxPaise: 1_800_000,
        totalPaise: 11_800_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 2_360_000,
        lines: [
          {
            lineNo: 1,
            description: 'Steel bars Site South',
            ledgerId: 'led-mat',
            ledgerName: 'Site Material',
            amountPaise: 10_000_000, // ₹1,00,000 - ₹20,000 DN = ₹80,000 net posted bill material
            taxPaise: 1_800_000,
            projectId: 'proj-1',
            siteId: 'site-south',
            costCategory: 'material',
          },
        ],
        debitNotes: [
          {
            id: 'dn-1',
            noteDate: '2025-05-09',
            reason: 'Damaged bars returned',
            returnLedgerId: 'led-mat',
            returnLedgerName: 'Site Material',
            amountPaise: 2_000_000, // ₹20,000 pre-tax credit
            voucher: { id: 'v-dn-1', number: 'DN-01' },
          },
        ],
        voucher: { id: 'v-bill-sup', number: 'PUR-001' },
      },
      // Labour contractor bill 100% in proj-1 with all deductions, TDS, partial payment, partial retention release
      {
        id: 'bill-lc',
        partyId: 'party-lab',
        partyName: 'Ramesh Labour Gang',
        partyType: 'labour_contractor',
        supplierInvoiceNumber: 'RLG-01',
        invoiceDate: '2025-05-14',
        dueDate: '2025-06-13',
        status: 'posted',
        subtotalPaise: 10_000_000, // ₹1,00,000
        taxPaise: 0,
        totalPaise: 10_000_000,
        tdsPaise: 200_000, // ₹2,000
        deductions: {
          advanceRecoveryPaise: 500_000, // ₹5,000
          retentionPaise: 1_000_000, // ₹10,000 held
          recoveryPaise: 250_000, // ₹2,500
          otherDeductionPaise: 50_000, // ₹500
          otherDeductionNote: 'Safety gear',
        },
        paidPaise: 5_000_000,
        debitNotePaise: 0,
        nettedPaise: 0,
        retentionReleasedPaise: 400_000,
        lines: [
          {
            lineNo: 1,
            description: 'Masonry labour North',
            ledgerId: 'led-lab',
            ledgerName: 'Direct Labour',
            amountPaise: 10_000_000,
            taxPaise: 0,
            projectId: 'proj-1',
            siteId: 'site-north',
            costCategory: 'labour',
          },
        ],
        voucher: { id: 'v-bill-lc', number: 'PUR-002' },
      },
      // Subcontractor bill spanning proj-1 (50% = ₹1,00,000) and another project (50% = ₹1,00,000)
      {
        id: 'bill-sub',
        partyId: 'party-sub',
        partyName: 'Apex Civil Contractors',
        partyType: 'subcontractor',
        supplierInvoiceNumber: 'APEX-07',
        invoiceDate: '2025-05-18',
        dueDate: '2025-06-17',
        status: 'posted',
        subtotalPaise: 20_000_000, // ₹2,00,000
        taxPaise: 3_600_000, // ₹36,000
        totalPaise: 23_600_000, // ₹2,36,000 gross
        tdsPaise: 400_000, // ₹4,000
        deductions: {
          advanceRecoveryPaise: 0,
          retentionPaise: 2_000_000, // ₹20,000 total -> ₹10,000 proj-1
          recoveryPaise: 0,
          otherDeductionPaise: 0,
          otherDeductionNote: '',
        },
        paidPaise: 10_000_000, // ₹1,00,000 total -> ₹50,000 proj-1
        debitNotePaise: 0,
        nettedPaise: 0,
        retentionReleasedPaise: 0,
        lines: [
          {
            lineNo: 1,
            description: 'Piling South',
            ledgerId: 'led-sub',
            ledgerName: 'Subcontract Works',
            amountPaise: 10_000_000,
            taxPaise: 1_800_000,
            projectId: 'proj-1',
            siteId: 'site-south',
            costCategory: 'subcontractor',
          },
          {
            lineNo: 2,
            description: 'Other project piling',
            ledgerId: 'led-sub',
            ledgerName: 'Subcontract Works',
            amountPaise: 10_000_000,
            taxPaise: 1_800_000,
            projectId: 'proj-2',
            siteId: null,
            costCategory: 'subcontractor',
          },
        ],
        voucher: { id: 'v-bill-sub', number: 'PUR-003' },
      },
      // Draft / Approved unposted bills => Committed costs!
      {
        id: 'bill-draft-mat',
        partyId: 'party-mat',
        partyName: 'BuildMart',
        partyType: 'supplier',
        supplierInvoiceNumber: 'BM-DRAFT-1',
        invoiceDate: '2025-05-22',
        dueDate: '2025-06-21',
        status: 'approved',
        subtotalPaise: 5_000_000,
        taxPaise: 900_000,
        totalPaise: 5_900_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        lines: [
          {
            lineNo: 1,
            description: 'Pending steel order',
            ledgerId: 'led-mat',
            ledgerName: 'Site Material',
            amountPaise: 5_000_000, // ₹50,000 committed Material
            taxPaise: 900_000,
            projectId: 'proj-1',
            siteId: 'site-north',
            costCategory: 'material',
          },
        ],
      },
      {
        id: 'bill-rejected',
        partyId: 'party-mat',
        partyName: 'BuildMart',
        partyType: 'supplier',
        supplierInvoiceNumber: 'BM-REJ-1',
        invoiceDate: '2025-05-23',
        dueDate: '2025-06-22',
        status: 'rejected',
        subtotalPaise: 9_000_000,
        taxPaise: 0,
        totalPaise: 9_000_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        lines: [
          {
            lineNo: 1,
            description: 'Rejected bill must not enter actual or committed',
            ledgerId: 'led-mat',
            ledgerName: 'Site Material',
            amountPaise: 9_000_000,
            taxPaise: 0,
            projectId: 'proj-1',
            siteId: 'site-north',
            costCategory: 'material',
          },
        ],
      },
    ];

    const invoices: ProjectReportInvoiceInput[] = [
      // Posted cost-plus invoice with a linked credit note
      {
        id: 'inv-1',
        invoiceNumber: 'INV-001',
        invoiceDate: '2025-05-12',
        dueDate: '2025-06-11',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: 'site-north',
        siteName: 'NORTH · Site North',
        status: 'posted',
        billingMode: 'cost_plus',
        markupPaise: 200_000,
        subtotalPaise: 2_200_000, // ₹22,000
        taxPaise: 396_000,
        totalPaise: 2_596_000,
        retentionPaise: 200_000,
        retentionReleasedPaise: 50_000,
        receivedPaise: 1_500_000,
        creditNotePaise: 236_000,
        nettedPaise: 0,
        creditNotes: [
          {
            id: 'cn-1',
            creditNoteNumber: 'CN-001',
            noteDate: '2025-05-15',
            reason: 'Rate adjustment',
            amountPaise: 200_000, // ₹2,000 pre-tax credit
            taxPaise: 36_000,
            totalPaise: 236_000,
          },
        ],
      },
      // Posted milestone invoice
      {
        id: 'inv-2',
        invoiceNumber: 'INV-002',
        invoiceDate: '2025-05-20',
        dueDate: '2025-06-19',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: null,
        siteName: null,
        status: 'posted',
        billingMode: 'milestone',
        subtotalPaise: 20_000_000, // ₹2,00,000
        taxPaise: 3_600_000,
        totalPaise: 23_600_000,
        retentionPaise: 1_000_000,
        retentionReleasedPaise: 0,
        receivedPaise: 20_000_000,
        creditNotePaise: 0,
        nettedPaise: 0,
        creditNotes: [],
      },
      // Posted variation invoice
      {
        id: 'inv-3',
        invoiceNumber: 'INV-003',
        invoiceDate: '2025-05-22',
        dueDate: '2025-06-21',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: null,
        siteName: null,
        status: 'posted',
        billingMode: 'variation',
        subtotalPaise: 5_000_000, // ₹50,000
        taxPaise: 900_000,
        totalPaise: 5_900_000,
        retentionPaise: 0,
        retentionReleasedPaise: 0,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
        creditNotes: [],
      },
      // Draft invoice (must appear in unposted, excluded from posted revenue & profitability)
      {
        id: 'inv-draft',
        invoiceNumber: 'INV-DRAFT',
        invoiceDate: '2025-05-29',
        dueDate: '2025-06-28',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: 'site-south',
        siteName: 'SOUTH · Site South',
        status: 'draft',
        billingMode: 'standard',
        subtotalPaise: 3_000_000,
        taxPaise: 540_000,
        totalPaise: 3_540_000,
        retentionPaise: 0,
        retentionReleasedPaise: 0,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
      },
      // Rejected invoice (excluded completely)
      {
        id: 'inv-rej',
        invoiceNumber: 'INV-REJ',
        invoiceDate: '2025-05-29',
        dueDate: '2025-06-28',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: null,
        status: 'rejected',
        billingMode: 'standard',
        subtotalPaise: 9_900_000,
        taxPaise: 0,
        totalPaise: 9_900_000,
        retentionPaise: 0,
        retentionReleasedPaise: 0,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
      },
    ];

    const pack = buildProjectReportPack({
      project,
      ledgers,
      parties,
      bills,
      expenseClaims: [
        {
          id: 'claim-1',
          claimNumber: 'EC-001',
          employeeId: 'party-emp',
          employeeCode: 'EMP-1',
          employeeName: 'Site Engineer',
          fromDate: '2025-05-11',
          toDate: '2025-05-11',
          purpose: 'Site inspection',
          origin: 'Office',
          destination: 'Site North',
          projectId: 'proj-1',
          siteId: 'site-north',
          totalPaise: 1_200_000, // ₹12,000
          status: 'settled',
          voucher: {
            id: 'v-ec-1',
            number: 'JV-010',
            type: 'journal',
            voucherDate: '2025-05-11',
          },
          settlementVoucher: null,
          lines: [{ ledgerId: 'led-trv', ledgerName: 'Site Travel' }],
        },
      ],
      officeExpenses: [
        {
          id: 'oe-2',
          expenseNumber: 'OE-002',
          expenseDate: '2025-05-12',
          categoryId: 'cat-survey',
          categoryName: 'Site survey',
          expenseLedgerId: 'led-oth',
          expenseLedgerName: 'Site Misc',
          partyId: null,
          partyName: null,
          vendorName: 'Geo Lab',
          payeeLabel: 'Geo Lab',
          description: 'Soil testing charges',
          status: 'posted',
          amountPaise: 1_500_000, // ₹15,000 Other
          projectId: 'proj-1',
          siteId: 'site-north',
          costCategory: 'other',
          voucher: { id: 'v-oe-2', number: 'PAY-002' },
        },
      ],
      invoices,
      readyBillableCosts: [makeReadyBillableCost()],
      periodLabel: 'FY 2025-26',
    });

    // 1. Costs across all 6 categories
    // Material = 8,000,000 (issue) + (10,000,000 - 2,000,000 DN) = 16,000,000 (bill-grn excluded!)
    // Labour = 10,000,000 (bill-lc)
    // Subcontractor = 10,000,000 (50% of bill-sub for proj-1)
    // Equipment = 6,000,000 (eh-1; bill-hire excluded!)
    // Travel = 1,200,000 (EC-001)
    // Other = 1,500,000 (OE-002)
    // Total Direct Costs = 44,700,000 (₹4,47,000)
    expect(pack.costs.byCategory).toMatchObject({
      material: 16_000_000,
      labour: 10_000_000,
      subcontractor: 10_000_000,
      equipment: 6_000_000,
      travel: 1_200_000,
      other: 1_500_000,
    });
    expect(pack.costs.totalCostPaise).toBe(44_700_000);
    // North = 8M (issue) + 10M (bill-lc) + 1.2M (EC) + 1.5M (OE) = 20.7M
    expect(pack.costs.bySite.find((s) => s.siteId === 'site-north')?.totalPaise).toBe(20_700_000);
    // South = 6M (eh-1) + 8M (bill-sup-mat - DN) + 10M (50% bill-sub) = 24M
    expect(pack.costs.bySite.find((s) => s.siteId === 'site-south')?.totalPaise).toBe(24_000_000);

    // 2. Budget variance + committed
    expect(pack.budgetVariance.total.budgetPaise).toBe(75_000_000);
    expect(pack.budgetVariance.total.actualPaise).toBe(44_700_000);
    expect(pack.budgetVariance.total.committedPaise).toBe(5_000_000);
    expect(pack.budgetVariance.committedBillCount).toBe(1);
    const matBudgetRow = pack.budgetVariance.rows.find((c) => c.category === 'material');
    expect(matBudgetRow).toMatchObject({
      budgetPaise: 30_000_000,
      actualPaise: 16_000_000,
      committedPaise: 5_000_000,
      variancePaise: -14_000_000,
      status: 'under',
    });
    const eqBudgetRow = pack.budgetVariance.rows.find((c) => c.category === 'equipment');
    expect(eqBudgetRow).toMatchObject({
      budgetPaise: 5_000_000,
      actualPaise: 6_000_000,
      variancePaise: 1_000_000,
      status: 'over',
    });

    // 3. Billing + unbilled backlog
    expect(pack.billing.postedCount).toBe(3);
    expect(pack.billing.unpostedCount).toBe(1);
    expect(pack.billing.grossBilledSubtotalPaise).toBe(27_200_000);
    expect(pack.billing.creditNoteSubtotalPaise).toBe(200_000);
    expect(pack.billing.netBilledRevenuePaise).toBe(27_000_000);
    expect(pack.billing.postedTaxPaise).toBe(4_896_000);
    expect(pack.billing.postedRetentionHeldPaise).toBe(1_150_000);
    expect(pack.billing.unbilledBacklog).toEqual({
      billableCostsCount: 1,
      billableCostsPaise: 1_500_000,
      agreedRateCount: 1,
      agreedRatePaise: 5_000_000,
      milestonesCount: 1,
      milestonesPaise: 15_000_000,
      variationsCount: 1,
      variationsPaise: 15_000_000,
      totalCount: 4,
      totalPaise: 36_500_000,
    });

    // 4. Contractor costs (single-project bill-lc + 50% allocated bill-sub)
    expect(pack.contractorCosts.totals).toEqual({
      billCount: 2,
      subtotalPaise: 20_000_000,
      taxPaise: 1_800_000,
      grossTotalPaise: 21_800_000,
      advanceRecoveryPaise: 500_000,
      retentionHeldPaise: 2_000_000,
      recoveryPaise: 250_000,
      otherDeductionPaise: 50_000,
      totalDeductionsPaise: 2_800_000,
      tdsPaise: 400_000,
      netPayablePaise: 18_600_000,
      paidPaise: 10_000_000,
      debitNotePaise: 0,
      nettedPaise: 0,
      outstandingPaise: 9_000_000,
      retentionReleasedPaise: 400_000,
      retentionBalancePaise: 1_600_000,
    });
    expect(pack.contractorCosts.bills.find((b) => b.billId === 'bill-sub')?.allocated).toBe(true);
    expect(pack.contractorCosts.bills.find((b) => b.billId === 'bill-lc')?.allocated).toBe(false);

    // 5. Profitability (variations = 15M + 5M = 20M; pending 9M excluded)
    expect(pack.profitability).toMatchObject({
      contractValuePaise: 100_000_000,
      approvedVariationsPaise: 20_000_000,
      effectiveContractValuePaise: 120_000_000,
      billedRevenuePaise: 27_000_000,
      unbilledContractPaise: 93_000_000,
      directCostsPaise: 44_700_000,
      allocatedOverheadsPaise: 4_000_000,
      totalCostsPaise: 48_700_000,
      grossMarginPaise: -17_700_000,
      marginPaise: -21_700_000,
    });
    expect(pack.summary.marginPercent).toBe(-80.37);
  });

  it('applies site and date filters consistently across costs, budgets, billing, and contractor sections', () => {
    const project = makeProject({
      materialMovements: [
        {
          id: 'mm-1',
          projectId: 'proj-1',
          siteId: 'site-north',
          siteCode: 'NORTH',
          siteName: 'Site North',
          materialId: 'm1',
          materialCode: 'M1',
          materialName: 'Sand',
          unit: 'cum',
          kind: 'issue',
          movementDate: '2025-05-05',
          quantityMilli: 10_000,
          ratePaise: 200_000,
          valuePaise: 2_000_000,
          supplierId: null,
          supplierName: null,
          billId: null,
          reference: 'I1',
          activity: 'Slab',
          notes: '',
          createdAt: '2025-05-05T00:00:00Z',
        },
        {
          id: 'mm-2',
          projectId: 'proj-1',
          siteId: 'site-south',
          siteCode: 'SOUTH',
          siteName: 'Site South',
          materialId: 'm1',
          materialCode: 'M1',
          materialName: 'Sand',
          unit: 'cum',
          kind: 'issue',
          movementDate: '2025-06-10',
          quantityMilli: 10_000,
          ratePaise: 300_000,
          valuePaise: 3_000_000,
          supplierId: null,
          supplierName: null,
          billId: null,
          reference: 'I2',
          activity: 'Beam',
          notes: '',
          createdAt: '2025-06-10T00:00:00Z',
        },
      ],
      overheads: [
        {
          id: 'oh-may',
          companyId: 'comp-1',
          projectId: 'proj-1',
          allocationDate: '2025-05-31',
          description: 'May OH',
          amountPaise: 1_000_000,
          notes: '',
          createdBy: null,
          createdAt: '2025-05-31T00:00:00Z',
        },
        {
          id: 'oh-jun',
          companyId: 'comp-1',
          projectId: 'proj-1',
          allocationDate: '2025-06-30',
          description: 'June OH',
          amountPaise: 2_000_000,
          notes: '',
          createdBy: null,
          createdAt: '2025-06-30T00:00:00Z',
        },
      ],
    });

    const invoices: ProjectReportInvoiceInput[] = [
      {
        id: 'inv-may',
        invoiceNumber: 'INV-MAY',
        invoiceDate: '2025-05-15',
        dueDate: '2025-06-14',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: 'site-north',
        status: 'posted',
        billingMode: 'standard',
        subtotalPaise: 10_000_000,
        taxPaise: 1_800_000,
        totalPaise: 11_800_000,
        retentionPaise: 0,
        retentionReleasedPaise: 0,
        receivedPaise: 0,
        creditNotePaise: 1_180_000,
        nettedPaise: 0,
        // Credit note dated in June (Period 2), even though parent invoice is in May!
        creditNotes: [
          {
            id: 'cn-jun',
            creditNoteNumber: 'CN-JUN',
            noteDate: '2025-06-05',
            reason: 'June rebate',
            amountPaise: 1_000_000,
            taxPaise: 180_000,
            totalPaise: 1_180_000,
          },
        ],
      },
      {
        id: 'inv-unassigned',
        invoiceNumber: 'INV-GEN',
        invoiceDate: '2025-06-02',
        dueDate: '2025-07-02',
        partyId: 'party-client',
        partyName: 'Metro Rail Corp',
        projectId: 'proj-1',
        siteId: null,
        status: 'posted',
        billingMode: 'milestone',
        subtotalPaise: 4_000_000,
        taxPaise: 720_000,
        totalPaise: 4_720_000,
        retentionPaise: 0,
        retentionReleasedPaise: 0,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
      },
    ];

    const northMay = buildProjectReportPack(
      { project, invoices },
      { siteId: 'site-north', fromDate: '2025-05-01', toDate: '2025-05-31' },
    );
    expect(northMay.costs.totalCostPaise).toBe(2_000_000);
    expect(northMay.billing.postedCount).toBe(1);
    expect(northMay.billing.creditNoteCount).toBe(0);
    expect(northMay.billing.netBilledRevenuePaise).toBe(10_000_000);
    expect(northMay.profitability.allocatedOverheadsPaise).toBe(1_000_000);

    // Filtering June-only for North picks up the June credit note against the May North invoice!
    const northJune = buildProjectReportPack(
      { project, invoices },
      { siteId: 'site-north', fromDate: '2025-06-01', toDate: '2025-06-30' },
    );
    expect(northJune.costs.totalCostPaise).toBe(0);
    expect(northJune.billing.postedCount).toBe(0);
    expect(northJune.billing.creditNoteCount).toBe(1);
    expect(northJune.billing.netBilledRevenuePaise).toBe(-1_000_000);
    expect(northJune.profitability.allocatedOverheadsPaise).toBe(2_000_000);

    // Unassigned site filter matches site-less invoices cleanly
    const unassignedOnly = buildProjectReportPack(
      { project, invoices },
      { siteId: UNASSIGNED_PROJECT_SITE_FILTER },
    );
    expect(unassignedOnly.billing.postedCount).toBe(1);
    expect(unassignedOnly.billing.netBilledRevenuePaise).toBe(4_000_000);
  });

  it('handles zero-revenue projects and empty report packs without division by zero', () => {
    const zeroProject = makeProject({
      contractValuePaise: 50_000_000,
      budgets: normalizeProjectBudgets(),
      totalBudgetPaise: 0,
      sites: [],
    });
    const zeroPack = buildProjectReportPack({ project: zeroProject });
    expect(zeroPack.billing.netBilledRevenuePaise).toBe(0);
    expect(zeroPack.profitability.marginPercent).toBeNull();
    expect(zeroPack.summary.marginPercent).toBeNull();
    expect(zeroPack.contractorCosts.totals.billCount).toBe(0);

    const empty = buildEmptyProjectReportPack({ projectId: 'missing' }, 'FY 2025-26');
    expect(empty.project).toBeNull();
    expect(empty.periodLabel).toBe('FY 2025-26');
    expect(empty.summary.totalCostsPaise).toBe(0);
    expect(empty.profitability.marginPercent).toBeNull();
  });
});
