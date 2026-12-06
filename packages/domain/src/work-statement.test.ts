import { describe, expect, it } from 'vitest';
import {
  groupWorkCredit,
  summarizeWorkStatement,
  validateWorkCreditRequest,
  workCreditReference,
  type WorkStatementEntry,
} from './work-statement';

const entry = (over: Partial<WorkStatementEntry>): WorkStatementEntry => ({
  kind: 'labour',
  id: 'a',
  date: '2026-12-01',
  projectId: 'p',
  projectCode: 'P1',
  projectName: 'Tower',
  siteId: 's1',
  siteCode: 'S1',
  siteName: 'Block A',
  work: 'Mason',
  detail: '',
  workers: 2,
  ratePaise: 120_000,
  otPaise: 60_000,
  amountPaise: 300_000,
  creditedBillId: null,
  ...over,
});

const entries = [
  entry({ id: 'a' }),
  entry({ id: 'b', siteId: 's2', siteCode: 'S2', date: '2026-12-02', amountPaise: 100_000 }),
  entry({ id: 'c', creditedBillId: 'bill', amountPaise: 50_000 }),
];

describe('work statement', () => {
  it('totals credited and pending', () => {
    expect(summarizeWorkStatement('x', entries).totals).toEqual({
      amountPaise: 450_000,
      creditedPaise: 50_000,
      pendingPaise: 400_000,
    });
  });

  it('groups site-wise or into one total', () => {
    const open = entries.slice(0, 2);
    expect(groupWorkCredit(open, 'site').map((g) => [g.siteCode, g.amountPaise])).toEqual([
      ['S1', 300_000],
      ['S2', 100_000],
    ]);
    expect(groupWorkCredit(open, 'total')).toHaveLength(1);
    expect(groupWorkCredit(open, 'total')[0]!.amountPaise).toBe(400_000);
  });

  it('rejects already-credited, unknown and zero-amount work', () => {
    const base = { mode: 'total' as const, invoiceDate: '2026-12-06' };
    expect(
      validateWorkCreditRequest({ ...base, entries: [{ kind: 'labour', id: 'c' }] }, entries),
    ).toHaveProperty('entries', 'Some selected work is already credited.');
    expect(
      validateWorkCreditRequest({ ...base, entries: [{ kind: 'material', id: 'a' }] }, entries),
    ).toHaveProperty('entries');
    expect(
      validateWorkCreditRequest({ ...base, entries: [{ kind: 'labour', id: 'z' }] }, [
        entry({ id: 'z', amountPaise: 0 }),
      ]),
    ).toHaveProperty('entries');
    expect(
      validateWorkCreditRequest({ ...base, entries: [{ kind: 'labour', id: 'a' }] }, entries),
    ).toEqual({});
  });

  it('builds a default reference', () => {
    expect(workCreditReference('2026-12-06', 'S1')).toBe('WS-20261206-S1');
    expect(workCreditReference('2026-12-06', null)).toBe('WS-20261206-ALL');
  });
});
