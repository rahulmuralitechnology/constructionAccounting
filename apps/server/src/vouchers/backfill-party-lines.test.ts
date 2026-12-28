import { describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { Database } from '../services';

const { withCompanyMock } = vi.hoisted(() => ({
  withCompanyMock: vi.fn(),
}));

vi.mock('../companies/context', () => ({
  withCompany: withCompanyMock,
}));

import { backfillCashExpenseAndClaimPartyLines } from './backfill-party-lines';

const pgDialect = new PgDialect();

describe('backfillCashExpenseAndClaimPartyLines', () => {
  it('enables audited posted-voucher mutation and runs idempotent updates per company', async () => {
    const executedSql: string[] = [];
    const fakeTx = {
      execute: vi.fn(async (query: SQL) => {
        const text = pgDialect.sqlToQuery(query).sql;
        executedSql.push(text);
        if (text.includes('from office_expenses'))
          return { rows: [{ id: 'vl-1' }, { id: 'vl-2' }] };
        if (text.includes('from expense_claims')) return { rows: [{ id: 'vl-3' }] };
        return { rows: [] };
      }),
    };
    withCompanyMock.mockImplementation(async (_db, _companyId, fn) => fn(fakeTx));

    const fakeDb = {
      select: () => ({
        from: async () => [{ id: 'c-1' }, { id: 'c-2' }],
      }),
    } as unknown as Database;

    const logger = { info: vi.fn(), warn: vi.fn() };
    const res = await backfillCashExpenseAndClaimPartyLines(fakeDb, logger);

    expect(res).toEqual({
      companiesProcessed: 2,
      expenseLinesUpdated: 4,
      claimLinesUpdated: 2,
    });
    expect(withCompanyMock).toHaveBeenCalledTimes(2);
    expect(executedSql.filter((s) => s.includes('app.allow_posted_voucher_mutation'))).toHaveLength(
      2,
    );
    expect(executedSql.filter((s) => s.includes('from office_expenses'))).toHaveLength(2);
    expect(executedSql.filter((s) => s.includes('from expense_claims'))).toHaveLength(2);
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
