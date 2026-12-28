import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@ledgerworks/core';
import { EMPTY_PARTY } from '@ledgerworks/domain';
import {
  accountingPeriods,
  auditLog,
  financialYears,
  ledgers,
  parties,
  partyCompanySettings,
  tdsSections,
  voucherLines,
  voucherNumberSeries,
  vouchers,
} from '@ledgerworks/db';
import { createPartyInTx, toParty, updatePartyInTx } from './routes';

const COMPANY_A = '019a0000-0000-7000-8000-000000000010';
const COMPANY_B = '019a0000-0000-7000-8000-000000000020';
const PARTY_ID = '019a0000-0000-7000-8000-000000000100';
const GRADE_A = '019a0000-0000-7000-8000-000000000201';
const TAX_A = '019a0000-0000-7000-8000-000000000301';

const ACTOR: AuthUser = {
  id: '019a0000-0000-7000-8000-000000000001',
  email: 'accountant@example.com',
  displayName: 'Accountant',
  isOwner: false,
  mfaEnabled: false,
  mfaSetupRequired: false,
};

function basePartyRow(
  overrides: Partial<typeof parties.$inferSelect> = {},
): typeof parties.$inferSelect {
  const now = new Date('2026-12-01T10:00:00.000Z');
  return {
    id: PARTY_ID,
    companyId: COMPANY_A,
    code: 'EMP-01',
    name: 'Ramesh Kulkarni',
    type: 'employee',
    contactName: '',
    phone: '9820012345',
    email: 'ramesh@example.com',
    address: '',
    stateCode: '27',
    pincode: '',
    pan: '',
    gstin: '',
    paymentTermsDays: null,
    creditLimitPaise: null,
    gradeId: GRADE_A,
    defaultTaxCodeId: TAX_A,
    defaultTdsSection: null,
    active: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('party scoping helpers', () => {
  it('resolves gradeId and defaultTaxCodeId per company', () => {
    const empRow = basePartyRow();
    // Owning company falls back to row columns when no party_company_settings row exists.
    expect(toParty(empRow, COMPANY_A, null)).toMatchObject({
      gradeId: GRADE_A,
      defaultTaxCodeId: TAX_A,
    });
    // Another company does not inherit owning company grade/tax defaults without its own settings.
    expect(toParty(empRow, COMPANY_B, null)).toMatchObject({
      gradeId: null,
      defaultTaxCodeId: null,
    });
    // Explicit per-company settings override fallback (including clearing to null).
    expect(toParty(empRow, COMPANY_A, { gradeId: null, defaultTaxCodeId: null })).toMatchObject({
      gradeId: null,
      defaultTaxCodeId: null,
    });
    // Non-employees never expose gradeId even if a stale column existed.
    expect(
      toParty(basePartyRow({ type: 'supplier', code: 'SUP-01' }), COMPANY_A, {
        gradeId: GRADE_A,
        defaultTaxCodeId: TAX_A,
      }),
    ).toMatchObject({
      gradeId: null,
      defaultTaxCodeId: TAX_A,
    });
  });

  it('refuses converting a shared contact to Client when used in another company', async () => {
    const currentRow = basePartyRow({
      type: 'supplier',
      code: 'SUP-01',
      name: 'Shared Vendor',
      gradeId: null,
      defaultTaxCodeId: null,
    });
    const fakeTx = {
      select: vi.fn(() => ({
        from: (table: unknown) => {
          if (table === parties) {
            return {
              where: () => ({
                for: async () => [currentRow],
              }),
            };
          }
          if (table === partyCompanySettings) {
            return {
              where: async () => [],
            };
          }
          if (table === tdsSections) {
            return {
              where: async () => [],
            };
          }
          return { where: async () => [] };
        },
      })),
      execute: vi.fn(async () => ({ rows: [{ used: true }] })),
    } as unknown as Parameters<typeof updatePartyInTx>[0];

    await expect(
      updatePartyInTx(fakeTx, COMPANY_B, PARTY_ID, ACTOR, {
        ...EMPTY_PARTY,
        code: 'SUP-01',
        name: 'Shared Vendor',
        type: 'customer',
      }),
    ).rejects.toMatchObject({
      status: 400,
      body: {
        code: 'VALIDATION_FAILED',
        fieldErrors: {
          type: 'This contact is used in another company, so its type cannot be changed to Client.',
        },
      },
    });
  });

  it('allows converting a shared contact to Client when unused outside company and updates companyId, while preserving owner settings on shared edits', async () => {
    const currentRow = basePartyRow({
      type: 'supplier',
      code: 'SUP-01',
      name: 'Shared Vendor',
      gradeId: null,
      defaultTaxCodeId: TAX_A,
    });

    const updatedPayloads: Array<Record<string, unknown>> = [];
    const upsertedSettings: Array<Record<string, unknown>> = [];

    const makeFakeTx = (usedOutside: boolean) => {
      let partiesSelectCount = 0;
      return {
        select: vi.fn(() => ({
          from: (table: unknown) => {
            if (table === parties) {
              partiesSelectCount++;
              const callIndex = partiesSelectCount;
              return {
                where: () => {
                  if (callIndex === 1) {
                    return { for: async () => [currentRow] };
                  }
                  // duplicatesOf -> listPartiesInTx
                  return [];
                },
                leftJoin: () => ({
                  orderBy: async () => [],
                }),
              };
            }
            if (table === partyCompanySettings) {
              return { where: async () => [] };
            }
            return { where: async () => [], innerJoin: () => ({ where: async () => [] }) };
          },
        })),
        execute: vi.fn(async () => ({ rows: [{ used: usedOutside }] })),
        update: vi.fn((table: unknown) => ({
          set: (values: Record<string, unknown>) => {
            if (table === parties) updatedPayloads.push(values);
            return {
              where: () => ({
                returning: async () => [{ ...currentRow, ...values }],
              }),
            };
          },
        })),
        insert: vi.fn((table: unknown) => ({
          values: (values: Record<string, unknown>) => {
            if (table === partyCompanySettings) {
              upsertedSettings.push(values);
              return {
                onConflictDoUpdate: async () => undefined,
              };
            }
            if (table === auditLog) {
              return Promise.resolve();
            }
            return Promise.resolve();
          },
        })),
      } as unknown as Parameters<typeof updatePartyInTx>[0];
    };

    // 1. Company B edits shared supplier name -> Company A's defaultTaxCodeId on parties is NOT overwritten.
    await updatePartyInTx(makeFakeTx(false), COMPANY_B, PARTY_ID, ACTOR, {
      ...EMPTY_PARTY,
      code: 'SUP-01',
      name: 'Shared Vendor Updated',
      type: 'supplier',
    });
    expect(updatedPayloads[0]).toMatchObject({
      name: 'Shared Vendor Updated',
      type: 'supplier',
    });
    expect(updatedPayloads[0]).not.toHaveProperty('companyId');
    expect(updatedPayloads[0]).not.toHaveProperty('defaultTaxCodeId');
    expect(upsertedSettings[0]).toMatchObject({
      companyId: COMPANY_B,
      partyId: PARTY_ID,
      defaultTaxCodeId: null,
    });

    // 2. Company B converts unused shared supplier to Client -> companyId transfers to COMPANY_B.
    const converted = await updatePartyInTx(makeFakeTx(false), COMPANY_B, PARTY_ID, ACTOR, {
      ...EMPTY_PARTY,
      code: 'SUP-01',
      name: 'Now Client',
      type: 'customer',
    });
    expect(updatedPayloads[1]).toMatchObject({
      type: 'customer',
      companyId: COMPANY_B,
      defaultTaxCodeId: null,
    });
    expect(converted.type).toBe('customer');
  });

  it('preserves existing code when updatePartyInTx receives an empty code', async () => {
    const currentRow = basePartyRow({
      type: 'supplier',
      code: 'SUP-042',
      name: 'Alpha Bricks',
      gradeId: null,
      defaultTaxCodeId: null,
    });
    const updatedPayloads: Array<Record<string, unknown>> = [];
    let partiesSelectCount = 0;
    const fakeTx = {
      select: vi.fn(() => ({
        from: (table: unknown) => {
          if (table === parties) {
            partiesSelectCount++;
            const callIndex = partiesSelectCount;
            return {
              where: () => (callIndex === 1 ? { for: async () => [currentRow] } : []),
              leftJoin: () => ({ orderBy: async () => [] }),
            };
          }
          return { where: async () => [], innerJoin: () => ({ where: async () => [] }) };
        },
      })),
      update: vi.fn((table: unknown) => ({
        set: (values: Record<string, unknown>) => {
          if (table === parties) updatedPayloads.push(values);
          return {
            where: () => ({
              returning: async () => [{ ...currentRow, ...values }],
            }),
          };
        },
      })),
      insert: vi.fn((table: unknown) => ({
        values: () => {
          if (table === partyCompanySettings) {
            return { onConflictDoUpdate: async () => undefined };
          }
          return Promise.resolve();
        },
      })),
    } as unknown as Parameters<typeof updatePartyInTx>[0];

    const saved = await updatePartyInTx(fakeTx, COMPANY_A, PARTY_ID, ACTOR, {
      ...EMPTY_PARTY,
      code: '',
      name: 'Alpha Bricks & Tiles',
      type: 'supplier',
    });

    expect(updatedPayloads[0]).toMatchObject({
      code: 'SUP-042',
      name: 'Alpha Bricks & Tiles',
    });
    expect(saved.code).toBe('SUP-042');
  });
});

describe('createPartyInTx auto-code and opening balance', () => {
  const FY_ID = '019a0000-0000-7000-8000-000000000401';
  const TRADE_PAYABLES_ID = '019a0000-0000-7000-8000-000000000501';
  const TRADE_RECEIVABLES_ID = '019a0000-0000-7000-8000-000000000502';
  const OPENING_EQUITY_ID = '019a0000-0000-7000-8000-000000000503';

  function makeCreateTx(existingCodes: string[] = []) {
    const insertedParties: Array<Record<string, unknown>> = [];
    const insertedVouchers: Array<Record<string, unknown>> = [];
    const insertedVoucherLines: Array<Array<Record<string, unknown>>> = [];
    const postedUpdates: Array<Record<string, unknown>> = [];
    const auditEntries: Array<Record<string, unknown>> = [];
    let currentDraft: Record<string, unknown> | null = null;
    let currentLines: Array<Record<string, unknown>> = [];

    const fyRow = {
      id: FY_ID,
      companyId: COMPANY_A,
      label: 'FY 2026-27',
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      status: 'open' as const,
      closedBy: null,
      closedAt: null,
      closingVoucherId: null,
      createdAt: new Date('2026-04-01T00:00:00.000Z'),
    };
    const periodRow = {
      id: '019a0000-0000-7000-8000-000000000411',
      companyId: COMPANY_A,
      financialYearId: FY_ID,
      periodNo: 1,
      label: 'Apr 2026',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      status: 'open' as const,
    };
    const payablesRow = {
      id: TRADE_PAYABLES_ID,
      name: 'Trade Payables',
      nature: 'liability' as const,
      costCategory: null,
      groupId: 'grp-lib',
      requiredDimensions: [] as string[],
    };
    const receivablesRow = {
      id: TRADE_RECEIVABLES_ID,
      name: 'Trade Receivables',
      nature: 'asset' as const,
      costCategory: null,
      groupId: 'grp-ast',
      requiredDimensions: [] as string[],
    };
    const eqRow = {
      id: OPENING_EQUITY_ID,
      name: 'Opening Balance Equity',
      nature: 'equity' as const,
      groupId: 'grp-eq',
      requiredDimensions: [] as string[],
    };

    const tx = {
      select: vi.fn(() => ({
        from: (table: unknown) => {
          if (table === parties) {
            const promise = Promise.resolve(existingCodes.map((code) => ({ code }))) as Promise<
              Array<{ code: string }>
            > & {
              where: () => Promise<Array<{ id: string }>>;
              leftJoin: () => { orderBy: () => Promise<Array<unknown>> };
            };
            promise.where = async () => [];
            promise.leftJoin = () => ({ orderBy: async () => [] });
            return promise;
          }
          if (table === financialYears) {
            return {
              orderBy: async () => [fyRow],
              where: async () => [fyRow],
            };
          }
          if (table === accountingPeriods) {
            return {
              where: () => {
                const p = Promise.resolve([periodRow]) as Promise<Array<typeof periodRow>> & {
                  orderBy: () => Promise<Array<typeof periodRow>>;
                };
                p.orderBy = async () => [periodRow];
                return p;
              },
            };
          }
          if (table === ledgers) {
            const hasText = (node: unknown, needle: string): boolean => {
              if (typeof node === 'string') return node.toLowerCase().includes(needle);
              if (!node || typeof node !== 'object') return false;
              const obj = node as { value?: unknown; queryChunks?: unknown[] };
              if (typeof obj.value === 'string' && obj.value.toLowerCase().includes(needle)) {
                return true;
              }
              if (Array.isArray(obj.value) && obj.value.some((v) => hasText(v, needle))) {
                return true;
              }
              if (Array.isArray(obj.queryChunks)) {
                return obj.queryChunks.some((chunk) => hasText(chunk, needle));
              }
              return false;
            };
            return {
              where: (cond: unknown) => {
                const allRows = [payablesRow, receivablesRow, eqRow];
                const starterMatch = hasText(cond, 'trade receivables')
                  ? [receivablesRow]
                  : hasText(cond, 'trade payables')
                    ? [payablesRow]
                    : allRows;
                const result = Promise.resolve(starterMatch) as Promise<
                  Array<typeof payablesRow | typeof receivablesRow | typeof eqRow>
                > & {
                  limit: () => Promise<Array<typeof eqRow>>;
                };
                result.limit = async () => [eqRow];
                return result;
              },
            };
          }
          if (table === vouchers) {
            return {
              where: async () => (currentDraft ? [currentDraft] : []),
            };
          }
          if (table === voucherLines) {
            return {
              where: async () => currentLines,
            };
          }
          if (table === voucherNumberSeries) {
            return {
              where: () => ({
                for: async () => [
                  {
                    id: '019a0000-0000-7000-8000-000000000601',
                    companyId: COMPANY_A,
                    financialYearId: FY_ID,
                    voucherType: 'journal',
                    prefix: 'JV/26-27/',
                    padding: 4,
                    nextNumber: 1,
                    updatedAt: new Date(),
                  },
                ],
              }),
            };
          }
          return {
            where: async () => [],
            leftJoin: () => ({ orderBy: async () => [] }),
          };
        },
      })),
      insert: vi.fn((table: unknown) => ({
        values: (values: Record<string, unknown> | Array<Record<string, unknown>>) => {
          if (table === parties) {
            const row = values as Record<string, unknown>;
            insertedParties.push(row);
            const now = new Date('2026-12-01T10:00:00.000Z');
            return {
              returning: async () => [
                {
                  ...basePartyRow(),
                  ...row,
                  createdAt: now,
                  updatedAt: now,
                },
              ],
            };
          }
          if (table === vouchers) {
            const row = values as Record<string, unknown>;
            currentDraft = {
              ...row,
              number: null,
              postedAt: null,
              reversalOfId: null,
              deviceId: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            };
            insertedVouchers.push(row);
            return Promise.resolve();
          }
          if (table === voucherLines) {
            const rows = values as Array<Record<string, unknown>>;
            currentLines = rows;
            insertedVoucherLines.push(rows);
            return Promise.resolve();
          }
          if (table === voucherNumberSeries) {
            return { onConflictDoNothing: async () => undefined };
          }
          if (table === auditLog) {
            auditEntries.push(values as Record<string, unknown>);
            return Promise.resolve();
          }
          return Promise.resolve();
        },
      })),
      update: vi.fn((table: unknown) => ({
        set: (values: Record<string, unknown>) => {
          if (table === vouchers) postedUpdates.push(values);
          return { where: async () => undefined };
        },
      })),
      execute: vi.fn(async () => ({ rows: [] })),
    } as unknown as Parameters<typeof createPartyInTx>[0];

    return {
      tx,
      insertedParties,
      insertedVouchers,
      insertedVoucherLines,
      postedUpdates,
      auditEntries,
    };
  }

  it('auto-generates a unique sequential code when omitted and skips vouchers at zero opening balance', async () => {
    const { tx, insertedParties, insertedVouchers } = makeCreateTx([
      'SUP-001',
      'SUP-003',
      'CLI-001',
    ]);

    const created = await createPartyInTx(tx, COMPANY_A, ACTOR, {
      ...EMPTY_PARTY,
      code: '',
      name: 'Shree Steel',
      type: 'supplier',
      openingBalancePaise: 0,
    });

    expect(created.code).toBe('SUP-004');
    expect(insertedParties[0]).toMatchObject({ code: 'SUP-004', name: 'Shree Steel' });
    expect(insertedVouchers).toHaveLength(0);
  });

  it('posts a credit opening balance journal voucher for a supplier', async () => {
    const { tx, insertedVouchers, insertedVoucherLines, postedUpdates, auditEntries } =
      makeCreateTx();

    const created = await createPartyInTx(tx, COMPANY_A, ACTOR, {
      ...EMPTY_PARTY,
      code: '',
      name: 'Credit Supplier Co',
      type: 'supplier',
      openingBalancePaise: 250_000,
      openingBalanceType: 'credit',
    });

    expect(created.code).toBe('SUP-001');
    expect(insertedVouchers).toHaveLength(1);
    expect(insertedVouchers[0]).toMatchObject({
      type: 'journal',
      voucherDate: '2026-04-01',
      narration: 'Opening balance — Credit Supplier Co',
    });
    expect(insertedVoucherLines[0]).toEqual([
      expect.objectContaining({
        ledgerId: OPENING_EQUITY_ID,
        debitPaise: 250_000,
        creditPaise: 0,
        partyId: null,
      }),
      expect.objectContaining({
        ledgerId: TRADE_PAYABLES_ID,
        debitPaise: 0,
        creditPaise: 250_000,
        partyId: created.id,
      }),
    ]);
    expect(postedUpdates[0]).toMatchObject({ status: 'posted', number: 'JV/26-27/0001' });
    const partyAudit = auditEntries.find((e) => e.entityType === 'party');
    expect(partyAudit?.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'openingBalance',
          label: 'Opening balance',
          after: expect.stringContaining('JV/26-27/0001'),
        }),
      ]),
    );
  });

  it('posts a debit opening balance journal voucher on Trade Receivables for a client', async () => {
    const { tx, insertedVoucherLines } = makeCreateTx();

    const created = await createPartyInTx(
      tx,
      COMPANY_A,
      ACTOR,
      {
        ...EMPTY_PARTY,
        code: '',
        name: 'Metro Infra Client',
        type: 'customer',
        openingBalancePaise: 500_000,
        openingBalanceType: 'debit',
      },
      PARTY_ID,
    );

    expect(created.code).toBe('CLI-001');
    expect(insertedVoucherLines[0]).toEqual([
      expect.objectContaining({
        ledgerId: TRADE_RECEIVABLES_ID,
        debitPaise: 500_000,
        creditPaise: 0,
        partyId: PARTY_ID,
      }),
      expect.objectContaining({
        ledgerId: OPENING_EQUITY_ID,
        debitPaise: 0,
        creditPaise: 500_000,
        partyId: null,
      }),
    ]);
  });

  it('supports debit opening balance for a supplier and credit opening balance for a client', async () => {
    const sup = makeCreateTx();
    const createdSup = await createPartyInTx(sup.tx, COMPANY_A, ACTOR, {
      ...EMPTY_PARTY,
      name: 'Advance Paid Vendor',
      type: 'supplier',
      openingBalancePaise: 120_000,
      openingBalanceType: 'debit',
    });
    expect(sup.insertedVoucherLines[0]).toEqual([
      expect.objectContaining({
        ledgerId: TRADE_PAYABLES_ID,
        debitPaise: 120_000,
        creditPaise: 0,
        partyId: createdSup.id,
      }),
      expect.objectContaining({
        ledgerId: OPENING_EQUITY_ID,
        debitPaise: 0,
        creditPaise: 120_000,
        partyId: null,
      }),
    ]);

    const cli = makeCreateTx();
    const createdCli = await createPartyInTx(cli.tx, COMPANY_A, ACTOR, {
      ...EMPTY_PARTY,
      name: 'Advance Client',
      type: 'customer',
      openingBalancePaise: 300_000,
      openingBalanceType: 'credit',
    });
    expect(cli.insertedVoucherLines[0]).toEqual([
      expect.objectContaining({
        ledgerId: OPENING_EQUITY_ID,
        debitPaise: 300_000,
        creditPaise: 0,
        partyId: null,
      }),
      expect.objectContaining({
        ledgerId: TRADE_RECEIVABLES_ID,
        debitPaise: 0,
        creditPaise: 300_000,
        partyId: createdCli.id,
      }),
    ]);
  });
});
