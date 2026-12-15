import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@ledgerworks/core';
import { EMPTY_PARTY } from '@ledgerworks/domain';
import { auditLog, parties, partyCompanySettings, tdsSections } from '@ledgerworks/db';
import { toParty, updatePartyInTx } from './routes';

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
    expect(
      toParty(empRow, COMPANY_A, { gradeId: null, defaultTaxCodeId: null }),
    ).toMatchObject({
      gradeId: null,
      defaultTaxCodeId: null,
    });
    // Non-employees never expose gradeId even if a stale column existed.
    expect(
      toParty(
        basePartyRow({ type: 'supplier', code: 'SUP-01' }),
        COMPANY_A,
        { gradeId: GRADE_A, defaultTaxCodeId: TAX_A },
      ),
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
            return { where: async () => [] };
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
});
