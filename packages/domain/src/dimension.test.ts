import { describe, expect, it } from 'vitest';
import {
  describeDimensions,
  missingDimensions,
  normalizeDimensionValue,
  validateDimensionValue,
} from './dimension';

describe('cost dimensions', () => {
  it('normalises and validates values', () => {
    const value = normalizeDimensionValue({
      kind: 'cost_code',
      code: ' cc-101 ',
      name: ' Concrete ',
    });
    expect(value).toEqual({ kind: 'cost_code', code: 'CC-101', name: 'Concrete' });
    expect(validateDimensionValue(value)).toEqual({});
    expect(validateDimensionValue({ kind: 'cost_code', code: 'CC 1', name: '' })).toEqual({
      code: 'Use up to 20 letters, digits or hyphens.',
      name: 'Enter the name.',
    });
  });

  it('finds and describes missing required dimensions', () => {
    expect(missingDimensions(['cost_code', 'project'], { project: 'p1' })).toEqual(['cost_code']);
    expect(missingDimensions(['cost_code', 'project'], undefined)).toEqual([
      'project',
      'cost_code',
    ]);
    expect(describeDimensions(['project'])).toBe('a project');
    expect(describeDimensions(['project', 'cost_code'])).toBe('a project and a cost code');
    expect(describeDimensions(['site', 'department', 'cost_centre'])).toBe(
      'a site, a department and a cost centre',
    );
  });
});
