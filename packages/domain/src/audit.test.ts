import { describe, expect, it } from 'vitest';
import { diffRecords } from './audit';

describe('diffRecords', () => {
  const fields = { name: 'Ledger name', nature: 'Nature' };

  it('lists every tracked field for a new record', () => {
    expect(diffRecords(null, { name: 'Site cash', nature: 'asset' }, fields)).toEqual([
      { field: 'name', label: 'Ledger name', before: null, after: 'Site cash' },
      { field: 'nature', label: 'Nature', before: null, after: 'asset' },
    ]);
  });

  it('lists only changed fields, formatted', () => {
    const changes = diffRecords(
      { name: 'Site cash', nature: 'asset' },
      { name: 'Site petty cash', nature: 'asset' },
      fields,
      (_field, value) => (value ? String(value).toUpperCase() : null),
    );
    expect(changes).toEqual([
      { field: 'name', label: 'Ledger name', before: 'SITE CASH', after: 'SITE PETTY CASH' },
    ]);
  });

  it('treats empty strings and missing values as no value', () => {
    expect(diffRecords({ name: '' }, { name: undefined }, { name: 'Name' })).toEqual([]);
  });
});
