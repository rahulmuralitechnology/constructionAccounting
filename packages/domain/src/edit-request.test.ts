import { describe, expect, it } from 'vitest';
import { validateCreateEditRequest, validateEditRequestDecision } from './edit-request';

describe('edit request validation', () => {
  it('requires both requestedChanges and reason', () => {
    expect(validateCreateEditRequest({ requestedChanges: '', reason: '' })).toEqual({
      requestedChanges: 'Describe the changes you need to make.',
      reason: 'Explain why this approved entry needs to be edited.',
    });
    expect(
      validateCreateEditRequest({
        requestedChanges: 'Update bill line tax rate to 18%',
        reason: 'Supplier revised tax invoice',
      }),
    ).toEqual({});
  });

  it('requires a reason when rejecting an edit request', () => {
    expect(validateEditRequestDecision('approve', '')).toBeNull();
    expect(validateEditRequestDecision('reject', '  ')).toBe(
      'Explain why the edit request is rejected.',
    );
    expect(validateEditRequestDecision('reject', 'Amount exceeds approved PO')).toBeNull();
  });
});
