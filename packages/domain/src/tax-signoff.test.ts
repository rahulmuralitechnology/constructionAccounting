import { describe, expect, it } from 'vitest';
import { diffRecords } from './audit';
import {
  evaluateTaxSignoffStatus,
  formatTaxSignoffWarning,
  normalizeTaxSignoffInput,
  TAX_SIGNOFF_AUDIT_FIELDS,
  taxSignoffAuditView,
  validateTaxSignoffInput,
  type TaxConfigSignoff,
} from './tax-signoff';

const makeSignoff = (overrides: Partial<TaxConfigSignoff> = {}): TaxConfigSignoff => ({
  id: '01950000-0000-7000-8000-000000000001',
  companyId: '01950000-0000-7000-8000-000000000099',
  caName: 'CA Meera Deshmukh',
  caMembershipNumber: '142857',
  reviewDate: '2026-10-20',
  notes: 'Verified GST slabs and 194C/194J TDS thresholds for FY 2026-27',
  signedOffBy: '01950000-0000-7000-8000-000000000002',
  signedOffByName: 'Admin User',
  signedOffAt: '2026-10-20T10:00:00.000Z',
  ...overrides,
});

describe('evaluateTaxSignoffStatus', () => {
  it('returns pending with warningRequired=true when no sign-offs exist', () => {
    const res = evaluateTaxSignoffStatus({
      signoffs: [],
      latestTaxConfigUpdatedAt: '2026-10-19T09:00:00.000Z',
    });
    expect(res).toEqual({
      status: 'pending',
      warningRequired: true,
      latestSignoff: null,
    });
    expect(formatTaxSignoffWarning(res)).toContain('sign-off is pending');
  });

  it('transitions from pending -> signed_off -> stale -> signed_off on re-sign', () => {
    const initial = evaluateTaxSignoffStatus({
      signoffs: [],
      latestTaxConfigUpdatedAt: null,
    });
    expect(initial.status).toBe('pending');
    expect(initial.warningRequired).toBe(true);

    const firstSignoff = makeSignoff({
      id: '01950000-0000-7000-8000-000000000010',
      signedOffAt: '2026-10-20T10:00:00.000Z',
    });
    const afterSignoff = evaluateTaxSignoffStatus({
      signoffs: [firstSignoff],
      latestTaxConfigUpdatedAt: '2026-10-20T09:30:00.000Z',
    });
    expect(afterSignoff).toEqual({
      status: 'signed_off',
      warningRequired: false,
      latestSignoff: firstSignoff,
    });
    expect(formatTaxSignoffWarning(afterSignoff)).toBeNull();

    // Exact timestamp equality still counts as signed_off (stale only when strictly > signedOffAt).
    const atExactTimestamp = evaluateTaxSignoffStatus({
      signoffs: [firstSignoff],
      latestTaxConfigUpdatedAt: '2026-10-20T10:00:00.000Z',
    });
    expect(atExactTimestamp.status).toBe('signed_off');
    expect(atExactTimestamp.warningRequired).toBe(false);

    // Modifying a tax code or TDS section later makes sign-off stale.
    const afterConfigChange = evaluateTaxSignoffStatus({
      signoffs: [firstSignoff],
      latestTaxConfigUpdatedAt: '2026-10-21T08:15:00.000Z',
    });
    expect(afterConfigChange.status).toBe('stale');
    expect(afterConfigChange.warningRequired).toBe(true);
    expect(afterConfigChange.latestSignoff).toEqual(firstSignoff);
    expect(formatTaxSignoffWarning(afterConfigChange)).toContain(
      'Tax configuration changed after the last CA sign-off',
    );
    expect(formatTaxSignoffWarning(afterConfigChange)).toContain('CA Meera Deshmukh');

    // Recording a new sign-off after the modification returns to signed_off (even if array is unsorted).
    const secondSignoff = makeSignoff({
      id: '01950000-0000-7000-8000-000000000020',
      reviewDate: '2026-10-22',
      signedOffAt: '2026-10-22T09:00:00.000Z',
    });
    const afterReSignoff = evaluateTaxSignoffStatus({
      signoffs: [firstSignoff, secondSignoff],
      latestTaxConfigUpdatedAt: '2026-10-21T08:15:00.000Z',
    });
    expect(afterReSignoff).toEqual({
      status: 'signed_off',
      warningRequired: false,
      latestSignoff: secondSignoff,
    });
  });

  it('stays signed_off when sign-off exists and no tax codes or TDS sections exist yet', () => {
    const signoff = makeSignoff();
    const res = evaluateTaxSignoffStatus({
      signoffs: [signoff],
      latestTaxConfigUpdatedAt: null,
    });
    expect(res.status).toBe('signed_off');
    expect(res.warningRequired).toBe(false);
  });
});

describe('validateTaxSignoffInput & normalizeTaxSignoffInput', () => {
  it('accepts valid complete and minimal inputs', () => {
    expect(
      normalizeTaxSignoffInput({
        caName: '  CA Meera Deshmukh  ',
        caMembershipNumber: '  142857 ',
        reviewDate: ' 2026-10-20 ',
        notes: '  Checked GST & TDS  ',
      }),
    ).toEqual({
      caName: 'CA Meera Deshmukh',
      caMembershipNumber: '142857',
      reviewDate: '2026-10-20',
      notes: 'Checked GST & TDS',
    });

    expect(
      validateTaxSignoffInput({
        caName: 'CA Meera Deshmukh',
        caMembershipNumber: '142857',
        reviewDate: '2026-10-20',
        notes: 'All good',
      }),
    ).toEqual({});

    expect(
      validateTaxSignoffInput({
        caName: 'R. Iyer',
        reviewDate: '2026-04-01',
      }),
    ).toEqual({});
  });

  it('rejects missing, too-short, or oversized CA names', () => {
    expect(validateTaxSignoffInput({ caName: '   ', reviewDate: '2026-10-20' }).caName).toBeTruthy();
    expect(validateTaxSignoffInput({ caName: 'A', reviewDate: '2026-10-20' }).caName).toMatch(
      /at least 2 characters/i,
    );
    expect(
      validateTaxSignoffInput({ caName: 'X'.repeat(121), reviewDate: '2026-10-20' }).caName,
    ).toMatch(/120/);
  });

  it('rejects invalid review dates and oversized optional fields', () => {
    expect(
      validateTaxSignoffInput({ caName: 'CA Meera', reviewDate: '' }).reviewDate,
    ).toBeTruthy();
    expect(
      validateTaxSignoffInput({ caName: 'CA Meera', reviewDate: '20-10-2026' }).reviewDate,
    ).toBeTruthy();
    expect(
      validateTaxSignoffInput({ caName: 'CA Meera', reviewDate: '2026-02-30' }).reviewDate,
    ).toBeTruthy();
    expect(
      validateTaxSignoffInput({
        caName: 'CA Meera',
        reviewDate: '2026-10-20',
        caMembershipNumber: '1'.repeat(51),
      }).caMembershipNumber,
    ).toBeTruthy();
    expect(
      validateTaxSignoffInput({
        caName: 'CA Meera',
        reviewDate: '2026-10-20',
        notes: 'n'.repeat(1001),
      }).notes,
    ).toBeTruthy();
  });

  it('builds audit view fields cleanly', () => {
    const view = taxSignoffAuditView(makeSignoff());
    const changes = diffRecords(null, view, TAX_SIGNOFF_AUDIT_FIELDS);
    expect(changes.map((c) => c.label)).toEqual([
      'CA name',
      'Membership #',
      'Review date',
      'Notes',
      'Status',
    ]);
  });
});
