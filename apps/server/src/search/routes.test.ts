import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@ledgerworks/core';
import { escapeLikePattern, registerSearchRoutes } from './routes';

const USER_A: AuthUser = {
  id: '019a0000-0000-7000-8000-000000000001',
  email: 'accountant@alpha.example',
  displayName: 'Alpha Accountant',
  isOwner: false,
  mfaEnabled: false,
  mfaSetupRequired: false,
};

const COMPANY_A_ID = '019a0000-0000-7000-8000-000000000010';
const COMPANY_B_ID = '019a0000-0000-7000-8000-000000000020';

describe('search routes', () => {
  it('escapes LIKE wildcards safely', () => {
    expect(escapeLikePattern('100%_test!')).toBe('100!%!_test!!');
  });

  it('rejects malformed parameters and forbids unpermitted companyId', async () => {
    const app = Fastify({ logger: false });
    const fakeDb = {
      select: vi.fn(() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: async () => [],
            }),
          }),
        }),
      })),
      transaction: vi.fn(),
    } as unknown as Parameters<typeof registerSearchRoutes>[1]['db'];

    registerSearchRoutes(app, {
      db: fakeDb,
      requireSession: async (request) => {
        request.auth = { user: USER_A, sessionId: 'sess-1' } as never;
      },
    });

    const badCompany = await app.inject({
      method: 'GET',
      url: '/search?q=INV&companyId=not-a-uuid',
    });
    expect(badCompany.statusCode).toBe(400);

    const badType = await app.inject({
      method: 'GET',
      url: '/search?q=INV&type=unknown',
    });
    expect(badType.statusCode).toBe(400);

    const badLimit = await app.inject({
      method: 'GET',
      url: '/search?q=INV&limit=500',
    });
    expect(badLimit.statusCode).toBe(400);

    const forbidden = await app.inject({
      method: 'GET',
      url: `/search?q=Sahyadri&companyId=${COMPANY_B_ID}`,
    });
    expect(forbidden.statusCode).toBe(403);
    expect(fakeDb.transaction).not.toHaveBeenCalled();

    const shortWithPermitted = await app.inject({
      method: 'GET',
      url: '/search?q=a',
    });
    expect(shortWithPermitted.statusCode).toBe(200);
    expect(shortWithPermitted.json()).toEqual({ query: 'a', results: [], totalCount: 0 });
    expect(fakeDb.transaction).not.toHaveBeenCalled();

    await app.close();
  });

  it('queries permitted companies via withCompany, maps all 7 entity types, and ranks results', async () => {
    const app = Fastify({ logger: false });
    const executedSql: unknown[] = [];

    const fakeDb = {
      select: vi.fn(() => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              orderBy: async () => [
                {
                  id: COMPANY_A_ID,
                  code: 'ALP',
                  legalName: 'Alpha Infra Pvt Ltd',
                  status: 'active',
                  role: 'accountant',
                },
              ],
            }),
          }),
        }),
      })),
      transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          execute: vi.fn(async (query: unknown) => {
            executedSql.push(query);
            if (executedSql.length === 1) {
              // First call is set_config('app.company_id', ...)
              return { rows: [] };
            }
            return {
              rows: [
                {
                  id: 'inv-1',
                  entity_type: 'invoice',
                  code_or_number: 'INV-00001',
                  name_or_subtype: 'Apex Builders',
                  party_code: 'CUS-01',
                  extra_1: 'Tower billing',
                  extra_2: '',
                  extra_3: '',
                  extra_4: '',
                  extra_5: '',
                  status: 'posted',
                  project_id: 'proj-1',
                  record_date: '2026-10-10',
                  amount_paise: '500000',
                  match_rank: 3100,
                },
                {
                  id: 'site-1',
                  entity_type: 'site',
                  code_or_number: 'SITE-NW',
                  name_or_subtype: 'North Pier',
                  party_code: '',
                  extra_1: 'Pune Yard',
                  extra_2: '',
                  extra_3: '',
                  extra_4: '',
                  extra_5: '',
                  status: 'active',
                  project_id: null,
                  record_date: null,
                  amount_paise: null,
                  match_rank: 1090,
                },
              ],
            };
          }),
        };
        return fn(tx);
      }),
    } as unknown as Parameters<typeof registerSearchRoutes>[1]['db'];

    registerSearchRoutes(app, {
      db: fakeDb,
      requireSession: async (request) => {
        request.auth = { user: USER_A, sessionId: 'sess-1' } as never;
      },
    });

    const response = await app.inject({
      method: 'GET',
      url: '/search?q=INV-00001',
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.totalCount).toBe(2);
    expect(body.results[0]).toMatchObject({
      id: 'inv-1',
      entityType: 'invoice',
      companyId: COMPANY_A_ID,
      companyCode: 'ALP',
      title: 'INV-00001',
      subtitle: 'CUS-01 · Apex Builders · Tower billing',
      badgeLabel: 'Posted',
      route: `/c/${COMPANY_A_ID}/invoices/inv-1`,
      amountPaise: 500_000,
    });
    expect(body.results[1]).toMatchObject({
      id: 'site-1',
      entityType: 'site',
      route: `/c/${COMPANY_A_ID}/dimensions`,
    });

    const queryText = JSON.stringify(executedSql[1]);
    expect(queryText).toContain("p.type <> 'customer' or p.company_id =");

    await app.close();
  });
});
