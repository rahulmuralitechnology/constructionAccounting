import { describe, expect, it } from 'vitest';
import {
  buildClientStatement,
  validateClientBillRequest,
  type ClientWorkItem,
} from './client-statement';

const work = (
  date: string,
  amountPaise: number,
  kind: ClientWorkItem['kind'] = 'labour',
): ClientWorkItem => ({
  date,
  projectCode: 'P1',
  siteCode: 'S1',
  kind,
  description: 'Mason',
  amountPaise,
});

describe('buildClientStatement', () => {
  const base = {
    from: '2026-12-01',
    to: '2026-12-31',
    detail: 'day' as const,
    work: [
      work('2026-11-20', 1_000_000), // before the period → opening
      work('2026-12-06', 300_000),
      work('2026-12-06', 50_000, 'material'),
      work('2026-12-10', 150_000, 'equipment'),
      work('2027-01-02', 999_999), // after the period → ignored
    ],
    receipts: [
      { date: '2026-11-25', projectCode: 'P1', description: 'Bank', amountPaise: 400_000 },
      { date: '2026-12-08', projectCode: 'P1', description: 'Bank', amountPaise: 200_000 },
    ],
    priorCpPaise: 100_000,
    cpRateBp: 1000,
  };

  it('puts CP at 10% of period work only, excluding the opening balance', () => {
    const s = buildClientStatement(base);
    expect(s.openingPaise).toBe(1_000_000 + 100_000 - 400_000);
    expect(s.workPaise).toBe(500_000);
    expect(s.cpPaise).toBe(50_000);
    expect(s.receivedPaise).toBe(200_000);
    expect(s.totalDebitPaise).toBe(550_000);
    expect(s.closingPaise).toBe(700_000 + 500_000 + 50_000 - 200_000);
    const last = s.rows.at(-1)!;
    expect(last.particulars).toBe('CP @ 10% on work done this period');
    expect(last.balancePaise).toBe(s.closingPaise);
  });

  it('groups one row per day, or one per item', () => {
    expect(buildClientStatement(base).rows.map((r) => r.particulars)).toEqual([
      'Opening balance',
      'Work done: Labour, Material',
      'Received (P1) · Bank',
      'Work done: Equipment',
      'CP @ 10% on work done this period',
    ]);
    expect(buildClientStatement({ ...base, detail: 'item' }).rows).toHaveLength(1 + 3 + 1 + 1);
  });

  it('uses a typed CP amount instead of the rate', () => {
    const s = buildClientStatement({ ...base, cpPaiseOverride: 12_345 });
    expect(s.cpPaise).toBe(12_345);
    expect(s.cpOverridden).toBe(true);
  });
});

describe('validateClientBillRequest', () => {
  it('checks dates and CP', () => {
    expect(
      validateClientBillRequest({
        partyId: 'c',
        projectId: null,
        from: '2026-12-31',
        to: '2026-12-01',
        detail: 'day',
        cpRateBp: 20_000,
      }),
    ).toEqual({
      to: 'The end date is before the start date.',
      cpRateBp: 'Enter a CP rate between 0 and 100%.',
    });
  });
});

describe('clientBillToDocumentPdf', () => {
  it('renders a PDF with the CP line', async () => {
    const { clientBillToDocumentPdf } = await import('./report-export');
    const statement = buildClientStatement({
      from: '2026-12-01',
      to: '2026-12-31',
      detail: 'item',
      work: [work('2026-12-06', 300_000)],
      receipts: [],
      priorCpPaise: 0,
      cpRateBp: 1000,
    });
    const file = clientBillToDocumentPdf(
      {
        id: 'b1',
        number: 'CB-202612-0001',
        partyId: 'c',
        partyName: 'C1 · Client',
        projectId: null,
        projectLabel: null,
        from: statement.from,
        to: statement.to,
        cpRateBp: 1000,
        cpPaise: statement.cpPaise,
        workPaise: statement.workPaise,
        receivedPaise: 0,
        openingPaise: 0,
        closingPaise: statement.closingPaise,
        createdAt: '2026-12-31T00:00:00Z',
        statement,
      },
      { legalName: 'SAAMS Builders', code: 'SB' },
    );
    expect(file.filename).toBe('client-bill-CB-202612-0001.pdf');
    expect(String.fromCharCode(...file.bytes.slice(0, 5))).toBe('%PDF-');
  });
});
