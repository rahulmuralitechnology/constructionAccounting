import { describe, expect, it } from 'vitest';
import {
  checklistMessage,
  isManualCheck,
  validateReopenReason,
  type CloseCheck,
} from './period-close';

describe('period close', () => {
  it('summarises the pending checklist items', () => {
    const checks: CloseCheck[] = [
      {
        key: 'drafts',
        label: 'No drafts',
        automatic: true,
        done: false,
        detail: '2 draft vouchers dated in April 2026',
      },
      {
        key: 'tax_review',
        label: 'GST and TDS reviewed',
        automatic: false,
        done: false,
        detail: null,
      },
      {
        key: 'devices',
        label: 'All devices synced',
        automatic: false,
        done: true,
        detail: 'Confirmed by Asha',
      },
    ];
    expect(checklistMessage(checks)).toBe(
      'Finish the close checklist first: 2 draft vouchers dated in April 2026; GST and TDS reviewed.',
    );
    expect(checklistMessage(checks.map((check) => ({ ...check, done: true })))).toBeNull();
  });

  it('knows which checks are confirmed by hand', () => {
    expect(isManualCheck('tax_review')).toBe(true);
    expect(isManualCheck('drafts')).toBe(false);
    expect(isManualCheck('nonsense')).toBe(false);
  });

  it('requires a real reason to reopen', () => {
    expect(validateReopenReason('  oops  ')).toBe(
      'Say why the month is being reopened (at least 10 characters).',
    );
    expect(validateReopenReason('Missed a supplier bill for cement')).toBeNull();
  });
});
