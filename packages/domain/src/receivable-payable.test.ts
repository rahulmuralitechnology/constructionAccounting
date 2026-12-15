import { describe, expect, it } from 'vitest';
import { EMPTY_PARTY, type Party } from './party';
import type { InvoiceSummary } from './invoice';
import type { PayableBill } from './payables';
import type { ReceiptSummary } from './receipt';
import type { PayableClaim } from './reimbursement';
import {
  buildReceivablePayableSummary,
  filterClientReceivables,
  filterPartyPayables,
} from './receivable-payable';

const makeParty = (overrides: Partial<Party> & Pick<Party, 'id' | 'code' | 'name' | 'type'>): Party => ({
  ...EMPTY_PARTY,
  active: true,
  createdAt: '2026-04-01T00:00:00Z',
  ...overrides,
});

const makeInvoice = (
  overrides: Partial<InvoiceSummary> & Pick<InvoiceSummary, 'id' | 'invoiceNumber' | 'partyId'>,
): InvoiceSummary => ({
  partyName: '',
  invoiceDate: '2026-10-01',
  dueDate: '2026-10-31',
  projectId: null,
  projectName: null,
  status: 'posted',
  subtotalPaise: 100_000,
  taxPaise: 0,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 0,
  totalPaise: 100_000,
  retentionPaise: 0,
  retentionRateBp: 0,
  retentionReleaseDate: null,
  retentionReleasedPaise: 0,
  receivedPaise: 0,
  creditNotePaise: 0,
  nettedPaise: 0,
  ...overrides,
});

const makeBill = (
  overrides: Partial<PayableBill> & Pick<PayableBill, 'billId' | 'partyId' | 'partyName' | 'partyType'>,
): PayableBill => ({
  supplierInvoiceNumber: 'BILL-001',
  invoiceDate: '2026-10-01',
  dueDate: '2026-10-31',
  totalPaise: 100_000,
  tdsPaise: 0,
  paidPaise: 0,
  outstandingPaise: 100_000,
  ...overrides,
});

const makeClaim = (
  overrides: Partial<PayableClaim> & Pick<PayableClaim, 'claimId' | 'claimNumber' | 'employeeId'>,
): PayableClaim => ({
  employeeCode: 'EMP-001',
  employeeName: 'Ramesh Site Eng',
  fromDate: '2026-11-01',
  toDate: '2026-11-03',
  purpose: 'Site travel',
  origin: 'Pune',
  destination: 'Mumbai',
  status: 'posted',
  totalPaise: 500_000,
  advanceAppliedPaise: 0,
  payablePaise: 500_000,
  paidFromLedgerId: null,
  paidFromLedgerName: null,
  anyLineMissingLedger: false,
  projectId: null,
  projectName: null,
  ...overrides,
});

const makeReceipt = (
  overrides: Partial<ReceiptSummary> & Pick<ReceiptSummary, 'id' | 'partyId'>,
): ReceiptSummary => ({
  partyName: '',
  receiptDate: '2026-11-05',
  mode: 'bank_transfer',
  reference: 'UTR1',
  amountPaise: 100_000,
  allocatedPaise: 0,
  unallocatedPaise: 100_000,
  voucher: { id: 'v1', number: 'RCP-001' },
  ...overrides,
});

const asOf = '2026-11-15';

describe('buildReceivablePayableSummary', () => {
  const clientA = makeParty({
    id: 'cli-a',
    code: 'CLI-001',
    name: 'Apex Builders',
    type: 'customer',
    phone: '9820011111',
  });
  const clientB = makeParty({
    id: 'cli-b',
    code: 'CLI-002',
    name: 'Zenith Homes',
    type: 'customer',
    phone: '9820022222',
  });
  const labour = makeParty({
    id: 'lab-1',
    code: 'LAB-001',
    name: 'Shankar Labour Gang',
    type: 'labour_contractor',
    phone: '9820033333',
  });
  const supplier = makeParty({
    id: 'sup-1',
    code: 'SUP-001',
    name: 'Shree Cement Co',
    type: 'supplier',
    phone: '9820044444',
  });
  const subcon = makeParty({
    id: 'sub-1',
    code: 'SUB-001',
    name: 'Metro Electricals',
    type: 'subcontractor',
  });
  const employee = makeParty({
    id: 'emp-1',
    code: 'EMP-001',
    name: 'Ramesh Site Eng',
    type: 'employee',
  });
  const dualParty = makeParty({
    id: 'oth-1',
    code: 'CON-001',
    name: 'Dual Infra Partner',
    type: 'other',
  });

  it('aggregates client receivables with retention, partial receipts, credit notes, drafts excluded, and unallocated receipts', () => {
    const summary = buildReceivablePayableSummary({
      parties: [clientA, clientB],
      invoices: [
        // Overdue partial invoice with retention (1,00,000 total - 10,000 retention held - 25,000 received = 65,000 due)
        makeInvoice({
          id: 'inv-1',
          invoiceNumber: 'INV-00001',
          partyId: clientA.id,
          partyName: 'CLI-001 · Apex Builders',
          dueDate: '2026-11-01',
          totalPaise: 10_000_000,
          retentionPaise: 1_000_000,
          retentionReleasedPaise: 0,
          receivedPaise: 2_500_000,
          projectName: 'Tower A',
        }),
        // Current invoice with credit note & partial retention release: 50,000 - (5,000 - 2,000) - 10,000 = 37,000
        makeInvoice({
          id: 'inv-2',
          invoiceNumber: 'INV-00002',
          partyId: clientA.id,
          partyName: 'CLI-001 · Apex Builders',
          dueDate: '2026-11-30',
          totalPaise: 5_000_000,
          retentionPaise: 500_000,
          retentionReleasedPaise: 200_000,
          creditNotePaise: 1_000_000,
        }),
        // Draft invoice should be ignored
        makeInvoice({
          id: 'inv-draft',
          invoiceNumber: 'INV-00003',
          partyId: clientB.id,
          status: 'draft',
          totalPaise: 9_000_000,
        }),
      ],
      payables: [],
      payableClaims: [],
      receipts: [
        makeReceipt({
          id: 'rcp-1',
          partyId: clientA.id,
          amountPaise: 1_500_000,
          allocatedPaise: 1_000_000,
          unallocatedPaise: 500_000,
        }),
      ],
      asOf,
    });

    expect(summary.receivables.totalPaise).toBe(10_200_000);
    expect(summary.receivables.overduePaise).toBe(6_500_000);
    expect(summary.receivables.retentionHeldPaise).toBe(1_300_000);
    expect(summary.receivables.unallocatedReceiptsPaise).toBe(500_000);
    expect(summary.receivables.openInvoiceCount).toBe(2);
    expect(summary.receivables.clientsWithDuesCount).toBe(1);

    const rowA = summary.receivables.clients.find((c) => c.partyId === clientA.id)!;
    expect(rowA.receivablePaise).toBe(10_200_000);
    expect(rowA.overduePaise).toBe(6_500_000);
    expect(rowA.receivedPaise).toBe(3_500_000);
    expect(rowA.unallocatedReceiptPaise).toBe(500_000);
    expect(rowA.oldestDueDate).toBe('2026-11-01');
    expect(rowA.invoices.map((i) => i.invoiceNumber)).toEqual(['INV-00001', 'INV-00002']);

    const rowB = summary.receivables.clients.find((c) => c.partyId === clientB.id)!;
    expect(rowB.receivablePaise).toBe(0);
    expect(rowB.openInvoiceCount).toBe(0);
  });

  it('aggregates payables across labour contractors, suppliers, subcontractors, employees, and others', () => {
    const summary = buildReceivablePayableSummary({
      parties: [labour, supplier, subcon, employee, dualParty],
      invoices: [],
      payables: [
        makeBill({
          billId: 'b-lab',
          partyId: labour.id,
          partyName: 'LAB-001 · Shankar Labour Gang',
          partyType: 'labour_contractor',
          supplierInvoiceNumber: 'LAB-INV-1',
          dueDate: '2026-11-05',
          totalPaise: 12_000_000,
          outstandingPaise: 12_000_000,
        }),
        makeBill({
          billId: 'b-sup',
          partyId: supplier.id,
          partyName: 'SUP-001 · Shree Cement Co',
          partyType: 'supplier',
          supplierInvoiceNumber: 'CEM-99',
          dueDate: '2026-11-25',
          totalPaise: 8_500_000,
          paidPaise: 2_500_000,
          outstandingPaise: 6_000_000,
        }),
        makeBill({
          billId: 'b-sub',
          partyId: subcon.id,
          partyName: 'SUB-001 · Metro Electricals',
          partyType: 'subcontractor',
          supplierInvoiceNumber: 'ELEC-12',
          dueDate: '2026-11-10',
          totalPaise: 4_000_000,
          outstandingPaise: 4_000_000,
        }),
      ],
      payableClaims: [
        makeClaim({
          claimId: 'clm-1',
          claimNumber: 'CLM-00001',
          employeeId: employee.id,
          totalPaise: 700_000,
          advanceAppliedPaise: 200_000,
          payablePaise: 500_000,
          purpose: 'Cement sample transport',
        }),
      ],
      asOf,
    });

    expect(summary.payables.totalPaise).toBe(22_500_000);
    expect(summary.payables.overduePaise).toBe(16_000_000);
    expect(summary.payables.billPayablePaise).toBe(22_000_000);
    expect(summary.payables.claimPayablePaise).toBe(500_000);
    expect(summary.payables.partiesWithDuesCount).toBe(4);
    expect(summary.payables.openItemCount).toBe(4);
    expect(summary.payables.byCategory.map((c) => [c.partyType, c.payablePaise])).toEqual([
      ['labour_contractor', 12_000_000],
      ['supplier', 6_000_000],
      ['subcontractor', 4_000_000],
      ['employee', 500_000],
    ]);

    const empRow = summary.payables.parties.find((p) => p.partyId === employee.id)!;
    expect(empRow.openClaimCount).toBe(1);
    expect(empRow.claimPayablePaise).toBe(500_000);
    expect(empRow.items[0]?.source).toBe('claim');
  });

  it('keeps payable and receivable balances strictly separate for a dual-sided party', () => {
    const summary = buildReceivablePayableSummary({
      parties: [dualParty],
      invoices: [
        makeInvoice({
          id: 'inv-dual',
          invoiceNumber: 'INV-00010',
          partyId: dualParty.id,
          partyName: 'CON-001 · Dual Infra Partner',
          totalPaise: 2_500_000,
        }),
      ],
      payables: [
        makeBill({
          billId: 'bill-dual',
          partyId: dualParty.id,
          partyName: 'CON-001 · Dual Infra Partner',
          partyType: 'other',
          totalPaise: 8_000_000,
          outstandingPaise: 8_000_000,
        }),
      ],
      payableClaims: [],
      asOf,
    });

    expect(summary.receivables.totalPaise).toBe(2_500_000);
    expect(summary.payables.totalPaise).toBe(8_000_000);
    expect(summary.netPositionPaise).toBe(-5_500_000);
    expect(summary.receivables.clients).toHaveLength(1);
    expect(summary.receivables.clients[0]?.receivablePaise).toBe(2_500_000);
    expect(summary.payables.parties).toHaveLength(1);
    expect(summary.payables.parties[0]?.payablePaise).toBe(8_000_000);
  });

  it('filters client receivables and party payables by search, mode, and category', () => {
    const summary = buildReceivablePayableSummary({
      parties: [clientA, clientB, labour, supplier, employee],
      invoices: [
        makeInvoice({
          id: 'inv-a',
          invoiceNumber: 'INV-1',
          partyId: clientA.id,
          dueDate: '2026-11-01',
          totalPaise: 1_000_000,
        }),
      ],
      payables: [
        makeBill({
          billId: 'b-lab',
          partyId: labour.id,
          partyName: 'LAB-001 · Shankar Labour Gang',
          partyType: 'labour_contractor',
          dueDate: '2026-11-01',
          outstandingPaise: 1_000_000,
        }),
        makeBill({
          billId: 'b-sup',
          partyId: supplier.id,
          partyName: 'SUP-001 · Shree Cement Co',
          partyType: 'supplier',
          dueDate: '2026-12-01',
          outstandingPaise: 2_000_000,
        }),
      ],
      payableClaims: [],
      asOf,
    });

    expect(filterClientReceivables(summary.receivables.clients, { mode: 'with_balance' })).toHaveLength(1);
    expect(filterClientReceivables(summary.receivables.clients, { mode: 'all' })).toHaveLength(2);
    expect(
      filterClientReceivables(summary.receivables.clients, { mode: 'all', search: 'zenith' }).map(
        (c) => c.partyId,
      ),
    ).toEqual([clientB.id]);

    expect(filterPartyPayables(summary.payables.parties, { mode: 'with_balance' })).toHaveLength(2);
    expect(filterPartyPayables(summary.payables.parties, { mode: 'overdue' }).map((p) => p.partyId)).toEqual([
      labour.id,
    ]);
    expect(
      filterPartyPayables(summary.payables.parties, {
        mode: 'with_balance',
        partyType: 'labour_contractor',
      }).map((p) => p.partyId),
    ).toEqual([labour.id]);
    expect(
      filterPartyPayables(summary.payables.parties, { mode: 'all', search: '9820044444' }).map(
        (p) => p.partyId,
      ),
    ).toEqual([supplier.id]);
  });
});
