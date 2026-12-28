import { describe, expect, it } from 'vitest';
import { can, forbiddenMessage, isProjectScoped } from './permissions';
import { normalizeProjectInput, validateProject } from './project';

describe('can', () => {
  it('[SEC-004] [evidence:unit_test] lets the owner do everything', () => {
    expect(can(null, 'accounting', 'void')).toBe(true);
    expect(can(null, 'accounting', 'post')).toBe(true);
    expect(can(null, 'projects', 'edit')).toBe(true);
    expect(can(null, 'projects', 'admin')).toBe(true);
  });

  it('gives the accountant full operational access across accounting, projects, and documents', () => {
    for (const area of ['accounting', 'projects', 'documents'] as const) {
      expect(can('accountant', area, 'view')).toBe(true);
      expect(can('accountant', area, 'create')).toBe(true);
      expect(can('accountant', area, 'edit')).toBe(true);
      expect(can('accountant', area, 'post')).toBe(true);
      expect(can('accountant', area, 'void')).toBe(true);
      expect(can('accountant', area, 'export')).toBe(true);
      expect(can('accountant', area, 'admin')).toBe(true);
    }
    expect(isProjectScoped('accountant')).toBe(false);
    expect(isProjectScoped(null)).toBe(false);
  });
});

describe('forbiddenMessage', () => {
  it('names the role and the action', () => {
    expect(forbiddenMessage('accountant', 'accounting', 'void')).toBe(
      'Your role (Accountant) does not allow you to void accounting records in this company.',
    );
  });
});

describe('validateProject', () => {
  it('normalises and checks the code and name', () => {
    expect(normalizeProjectInput({ code: ' pune-01 ', name: ' Tower A ' })).toMatchObject({
      code: 'PUNE-01',
      name: 'Tower A',
      status: 'active',
    });
    expect(validateProject({ code: '', name: '' })).toEqual({
      name: 'Enter the project name.',
    });
    expect(validateProject({ name: 'Tower A' })).toEqual({});
    expect(validateProject({ code: 'BAD CODE', name: 'X' }).code).toBe(
      'Use up to 20 letters, digits or hyphens.',
    );
    expect(validateProject({ code: 'PUNE-01', name: 'Tower A' })).toEqual({});
  });
});
