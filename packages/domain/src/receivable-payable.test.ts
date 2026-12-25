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
  isWithinDateRange,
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

  it('checks inclusive date range boundaries in isWithinDateRange', () => {
    expect(isWithinDateRange('2026-10-15')).toBe(true);
    expect(isWithinDateRange('2026-10-15', null)).toBe(true);
    expect(isWithinDateRange('2026-10-15', { from: null, to: null })).toBe(true);
    expect(isWithinDateRange('2026-10-15', { from: '2026-10-15' })).toBe(true);
    expect(isWithinDateRange('2026-10-14', { from: '2026-10-15' })).toBe(false);
    expect(isWithinDateRange('2026-10-15', { to: '2026-10-15' })).toBe(true);
    expect(isWithinDateRange('2026-10-16', { to: '2026-10-15' })).toBe(false);
    expect(
      isWithinDateRange('2026-10-15', { from: '2026-10-01', to: '2026-10-31' }),
    ).toBe(true);
    expect(
      isWithinDateRange('2026-10-01', { from: '2026-10-01', to: '2026-10-31' }),
    ).toBe(true);
    expect(
      isWithinDateRange('2026-10-31', { from: '2026-10-01', to: '2026-10-31' }),
    ).toBe(true);
    expect(
      isWithinDateRange('2026-09-30', { from: '2026-10-01', to: '2026-10-31' }),
    ).toBe(false);
    expect(
      isWithinDateRange('2026-11-01', { from: '2026-10-01', to: '2026-10-31' }),
    ).toBe(false);
  });

  it('filters receivables by receivableDateRange without affecting payables', () => {
    const summary = buildReceivablePayableSummary({
      parties: [clientA, clientB, supplier],
      invoices: [
        makeInvoice({
          id: 'inv-sep',
          invoiceNumber: 'INV-SEP',
          partyId: clientA.id,
          invoiceDate: '2026-09-25',
          dueDate: '2026-10-10',
          totalPaise: 1_000_000,
          receivedPaise: 200_000,
          retentionPaise: 100_000,
        }),
        makeInvoice({
          id: 'inv-oct',
          invoiceNumber: 'INV-OCT',
          partyId: clientA.id,
          invoiceDate: '2026-10-15',
          dueDate: '2026-10-30',
          totalPaise: 2_000_000,
          receivedPaise: 500_000,
          retentionPaise: 200_000,
        }),
        makeInvoice({
          id: 'inv-nov',
          invoiceNumber: 'INV-NOV',
          partyId: clientB.id,
          invoiceDate: '2026-11-20',
          dueDate: '2026-12-10',
          totalPaise: 3_000_000,
        }),
      ],
      payables: [
        makeBill({
          billId: 'b-outside',
          partyId: supplier.id,
          partyName: 'SUP-001 · Shree Cement Co',
          partyType: 'supplier',
          invoiceDate: '2026-09-01',
          dueDate: '2026-10-01',
          outstandingPaise: 4_000_000,
        }),
      ],
      payableClaims: [],
      receipts: [
        makeReceipt({
          id: 'rcp-sep',
          partyId: clientA.id,
          receiptDate: '2026-09-28',
          unallocatedPaise: 300_000,
        }),
        makeReceipt({
          id: 'rcp-oct',
          partyId: clientA.id,
          receiptDate: '2026-10-20',
          unallocatedPaise: 150_000,
        }),
      ],
      asOf,
      receivableDateRange: { from: '2026-10-01', to: '2026-10-31' },
    });

    expect(summary.receivables.totalPaise).toBe(1_300_000);
    expect(summary.receivables.overduePaise).toBe(1_300_000);
    expect(summary.receivables.retentionHeldPaise).toBe(200_000);
    expect(summary.receivables.unallocatedReceiptsPaise).toBe(150_000);
    expect(summary.receivables.openInvoiceCount).toBe(1);
    expect(summary.receivables.clientsWithDuesCount).toBe(1);
    expect(summary.receivables.openInvoices.map((inv) => inv.invoiceNumber)).toEqual(['INV-OCT']);

    const rowA = summary.receivables.clients.find((c) => c.partyId === clientA.id)!;
    expect(rowA.totalBilledPaise).toBe(2_000_000);
    expect(rowA.receivedPaise).toBe(500_000);
    expect(rowA.receivablePaise).toBe(1_300_000);
    expect(rowA.openInvoiceCount).toBe(1);
    expect(rowA.invoices.map((inv) => inv.invoiceNumber)).toEqual(['INV-OCT']);

    const rowB = summary.receivables.clients.find((c) => c.partyId === clientB.id)!;
    expect(rowB.receivablePaise).toBe(0);
    expect(rowB.openInvoiceCount).toBe(0);

    // Payables are unaffected by receivableDateRange
    expect(summary.payables.totalPaise).toBe(4_000_000);
    expect(summary.payables.openItemCount).toBe(1);
  });

  it('filters payables by payableDateRange without affecting receivables', () => {
    const summary = buildReceivablePayableSummary({
      parties: [clientA, labour, supplier, employee],
      invoices: [
        makeInvoice({
          id: 'inv-outside',
          invoiceNumber: 'INV-OUT',
          partyId: clientA.id,
          invoiceDate: '2026-09-01',
          dueDate: '2026-10-01',
          totalPaise: 900_000,
        }),
      ],
      payables: [
        makeBill({
          billId: 'b-sep',
          partyId: labour.id,
          partyName: 'LAB-001 · Shankar Labour Gang',
          partyType: 'labour_contractor',
          supplierInvoiceNumber: 'LAB-SEP',
          invoiceDate: '2026-09-15',
          dueDate: '2026-10-05',
          outstandingPaise: 1_000_000,
        }),
        makeBill({
          billId: 'b-oct',
          partyId: supplier.id,
          partyName: 'SUP-001 · Shree Cement Co',
          partyType: 'supplier',
          supplierInvoiceNumber: 'SUP-OCT',
          invoiceDate: '2026-10-15',
          dueDate: '2026-11-01',
          outstandingPaise: 2_500_000,
        }),
      ],
      payableClaims: [
        makeClaim({
          claimId: 'clm-oct',
          claimNumber: 'CLM-OCT',
          employeeId: employee.id,
          toDate: '2026-10-25',
          payablePaise: 600_000,
        }),
        makeClaim({
          claimId: 'clm-nov',
          claimNumber: 'CLM-NOV',
          employeeId: employee.id,
          toDate: '2026-11-20',
          payablePaise: 800_000,
        }),
      ],
      asOf,
      payableDateRange: { from: '2026-10-01', to: '2026-10-31' },
    });

    expect(summary.payables.totalPaise).toBe(3_100_000);
    expect(summary.payables.overduePaise).toBe(2_500_000);
    expect(summary.payables.billPayablePaise).toBe(2_500_000);
    expect(summary.payables.claimPayablePaise).toBe(600_000);
    expect(summary.payables.openItemCount).toBe(2);
    expect(summary.payables.partiesWithDuesCount).toBe(2);
    expect(summary.payables.byCategory.map((c) => [c.partyType, c.payablePaise])).toEqual([
      ['supplier', 2_500_000],
      ['employee', 600_000],
    ]);
    expect(summary.payables.openItems.map((i) => i.documentNumber)).toEqual([
      'SUP-OCT',
      'CLM-OCT',
    ]);

    const empRow = summary.payables.parties.find((p) => p.partyId === employee.id)!;
    expect(empRow.openItemCount).toBe(1);
    expect(empRow.payablePaise).toBe(600_000);
    expect(empRow.items.map((i) => i.documentNumber)).toEqual(['CLM-OCT']);

    const labRow = summary.payables.parties.find((p) => p.partyId === labour.id)!;
    expect(labRow.openItemCount).toBe(0);
    expect(labRow.payablePaise).toBe(0);

    // Receivables are unaffected by payableDateRange
    expect(summary.receivables.totalPaise).toBe(900_000);
    expect(summary.receivables.openInvoiceCount).toBe(1);
  });

  it('combines date range filtering with client/party search, mode, and category filters', () => {
    const summary = buildReceivablePayableSummary({
      parties: [clientA, clientB, labour, supplier],
      invoices: [
        makeInvoice({
          id: 'inv-a-in',
          invoiceNumber: 'INV-A1',
          partyId: clientA.id,
          invoiceDate: '2026-10-10',
          dueDate: '2026-11-01',
          totalPaise: 1_000_000,
        }),
        makeInvoice({
          id: 'inv-b-out',
          invoiceNumber: 'INV-B1',
          partyId: clientB.id,
          invoiceDate: '2026-09-10',
          dueDate: '2026-10-01',
          totalPaise: 2_000_000,
        }),
      ],
      payables: [
        makeBill({
          billId: 'b-lab-in',
          partyId: labour.id,
          partyName: 'LAB-001 · Shankar Labour Gang',
          partyType: 'labour_contractor',
          invoiceDate: '2026-10-12',
          dueDate: '2026-11-01',
          outstandingPaise: 1_500_000,
        }),
        makeBill({
          billId: 'b-sup-in',
          partyId: supplier.id,
          partyName: 'SUP-001 · Shree Cement Co',
          partyType: 'supplier',
          invoiceDate: '2026-10-18',
          dueDate: '2026-12-01',
          outstandingPaise: 2_000_000,
        }),
      ],
      payableClaims: [],
      asOf,
      receivableDateRange: { from: '2026-10-01', to: '2026-10-31' },
      payableDateRange: { from: '2026-10-01', to: '2026-10-31' },
    });

    const matchedClients = filterClientReceivables(summary.receivables.clients, {
      mode: 'with_balance',
      search: 'apex',
    });
    expect(matchedClients.map((c) => c.partyId)).toEqual([clientA.id]);
    expect(
      filterClientReceivables(summary.receivables.clients, {
        mode: 'with_balance',
        search: 'zenith',
      }),
    ).toHaveLength(0);

    const matchedPayables = filterPartyPayables(summary.payables.parties, {
      mode: 'overdue',
      partyType: 'labour_contractor',
      search: 'shankar',
    });
    expect(matchedPayables.map((p) => p.partyId)).toEqual([labour.id]);
    expect(
      filterPartyPayables(summary.payables.parties, {
        mode: 'overdue',
        partyType: 'supplier',
      }),
    ).toHaveLength(0);
  });
});

describe('opening balances in receivable-payable summary', () => {
  it('includes client debit and supplier credit opening balances in totals and With balance filter', () => {
    const clientWithOb = makeParty({
      id: 'cli-ob',
      code: 'CLI-010',
      name: 'Greenfield Villas',
      type: 'customer',
      openingBalancePaise: 5_000_000, // ₹50,000 Dr receivable
    });
    const clientWithAdvance = makeParty({
      id: 'cli-adv',
      code: 'CLI-011',
      name: 'Advance Client',
      type: 'customer',
      openingBalancePaise: -2_000_000, // ₹20,000 Cr advance (not receivable)
    });
    const supplierWithOb = makeParty({
      id: 'sup-ob',
      code: 'SUP-010',
      name: 'Malabar Steel',
      type: 'supplier',
      openingBalancePaise: -3_500_000, // ₹35,000 Cr payable
    });
    const supplierWithAdvance = makeParty({
      id: 'sup-adv',
      code: 'SUP-011',
      name: 'Prepaid Supplier',
      type: 'supplier',
      openingBalancePaise: 1_000_000, // ₹10,000 Dr advance (not payable)
    });

    const summary = buildReceivablePayableSummary({
      parties: [clientWithOb, clientWithAdvance, supplierWithOb, supplierWithAdvance],
      invoices: [],
      payables: [],
      payableClaims: [],
      receipts: [],
      asOf: '2026-11-15',
    });

    expect(summary.receivables.totalPaise).toBe(5_000_000);
    expect(summary.receivables.clientsWithDuesCount).toBe(1);
    const activeClients = filterClientReceivables(summary.receivables.clients, {
      mode: 'with_balance',
    });
    expect(activeClients.map((c) => c.partyId)).toEqual(['cli-ob']);
    expect(activeClients[0]!.openingBalancePaise).toBe(5_000_000);
    expect(activeClients[0]!.receivablePaise).toBe(5_000_000);

    expect(summary.payables.totalPaise).toBe(3_500_000);
    expect(summary.payables.partiesWithDuesCount).toBe(1);
    const activePayables = filterPartyPayables(summary.payables.parties, {
      mode: 'with_balance',
    });
    expect(activePayables.map((p) => p.partyId)).toEqual(['sup-ob']);
    expect(activePayables[0]!.openingBalancePaise).toBe(3_500_000);
    expect(activePayables[0]!.payablePaise).toBe(3_500_000);
    expect(summary.payables.byCategory).toHaveLength(1);
    expect(summary.payables.byCategory[0]!.payablePaise).toBe(3_500_000);
    expect(summary.netPositionPaise).toBe(1_500_000);
  });

  it('reduces client opening receivable when receipts or standalone receipt vouchers are recorded, and adds new invoices', () => {
    const client = makeParty({
      id: 'cli-nizam',
      code: 'CLI-100',
      name: 'Nizam Pookiparamb',
      type: 'customer',
      openingBalancePaise: 64_845_200, // ₹6,48,452.00 Dr
    });

    // Case 1: Unallocated customer receipt of ₹4,53,900 against ₹6,48,452 opening balance
    const summary1 = buildReceivablePayableSummary({
      parties: [client],
      invoices: [],
      payables: [],
      payableClaims: [],
      receipts: [
        makeReceipt({
          id: 'rcp-nizam',
          partyId: client.id,
          amountPaise: 45_390_000,
          allocatedPaise: 0,
          unallocatedPaise: 45_390_000,
        }),
      ],
      asOf: '2026-12-25',
    });

    expect(summary1.receivables.totalPaise).toBe(19_455_200);
    expect(summary1.receivables.unallocatedReceiptsPaise).toBe(0);
    expect(summary1.netPositionPaise).toBe(19_455_200);
    const row1 = summary1.receivables.clients[0]!;
    expect(row1.openingBalancePaise).toBe(64_845_200);
    expect(row1.receivedPaise).toBe(45_390_000);
    expect(row1.receivablePaise).toBe(19_455_200);

    // Case 2: Standalone receipt voucher + a new invoice of ₹1,00,000
    const clientStandalone = {
      ...client,
      standaloneReceivableCreditPaise: 45_390_000,
    };
    const summary2 = buildReceivablePayableSummary({
      parties: [clientStandalone],
      invoices: [
        makeInvoice({
          id: 'inv-new',
          invoiceNumber: 'INV-00100',
          partyId: client.id,
          totalPaise: 10_000_000,
        }),
      ],
      payables: [],
      payableClaims: [],
      receipts: [],
      asOf: '2026-12-25',
    });
    expect(summary2.receivables.totalPaise).toBe(29_455_200);
    expect(summary2.receivables.clients[0]!.receivedPaise).toBe(45_390_000);
    expect(summary2.receivables.clients[0]!.totalBilledPaise).toBe(10_000_000);
    expect(summary2.receivables.clients[0]!.receivablePaise).toBe(29_455_200);

    // Case 3: Supplier credit opening balance reduced by unallocated payment + new bill added
    const supplier = makeParty({
      id: 'sup-pay',
      code: 'SUP-100',
      name: 'Malabar Steel',
      type: 'supplier',
      openingBalancePaise: -50_000_000, // ₹5,00,000 Cr
      unallocatedPaymentPaise: 20_000_000, // ₹2,00,000 paid
    });
    const summary3 = buildReceivablePayableSummary({
      parties: [supplier],
      invoices: [],
      payables: [
        makeBill({
          billId: 'bill-new',
          partyId: supplier.id,
          partyName: 'SUP-100 · Malabar Steel',
          partyType: 'supplier',
          supplierInvoiceNumber: 'STL-1',
          totalPaise: 10_000_000,
          outstandingPaise: 10_000_000,
        }),
      ],
      payableClaims: [],
      receipts: [],
      asOf: '2026-12-25',
    });
    expect(summary3.payables.totalPaise).toBe(40_000_000);
    expect(summary3.payables.parties[0]!.openingBalancePaise).toBe(50_000_000);
    expect(summary3.payables.parties[0]!.payablePaise).toBe(40_000_000);
  });

  it('excludes reversed invoices and reversed receipts from receivables summary', () => {
    const cli = makeParty({
      id: 'cli-rev',
      code: 'CLI-REV',
      name: 'Reversed Client',
      type: 'customer',
      openingBalancePaise: 500_000,
    });
    const summary = buildReceivablePayableSummary({
      parties: [cli],
      invoices: [
        makeInvoice({
          id: 'inv-rev',
          invoiceNumber: 'INV-REV-1',
          partyId: cli.id,
          totalPaise: 1_000_000,
          reversed: true,
        }),
        makeInvoice({
          id: 'inv-ok',
          invoiceNumber: 'INV-OK-1',
          partyId: cli.id,
          totalPaise: 1_000_000,
        }),
      ],
      payables: [],
      payableClaims: [],
      receipts: [
        makeReceipt({
          id: 'rcp-rev',
          partyId: cli.id,
          amountPaise: 300_000,
          allocatedPaise: 0,
          unallocatedPaise: 300_000,
          reversed: true,
        }),
      ],
      asOf: '2026-12-25',
    });
    expect(summary.receivables.totalPaise).toBe(1_500_000);
    expect(summary.receivables.openInvoiceCount).toBe(1);
    expect(summary.receivables.clients[0]!.receivedPaise).toBe(0);
  });
});
