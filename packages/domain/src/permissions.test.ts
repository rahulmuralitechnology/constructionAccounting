import { describe, expect, it } from 'vitest';
import { can, forbiddenMessage, isProjectScoped } from './permissions';
import { normalizeProjectInput, validateProject } from './project';

describe('can', () => {
  it('lets the owner do everything', () => {
    expect(can(null, 'accounting', 'void')).toBe(true);
    expect(can(null, 'projects', 'admin')).toBe(true);
  });

  it('keeps the auditor read-only', () => {
    expect(can('auditor', 'accounting', 'view')).toBe(true);
    expect(can('auditor', 'accounting', 'export')).toBe(true);
    expect(can('auditor', 'accounting', 'create')).toBe(false);
    expect(can('auditor', 'projects', 'edit')).toBe(false);
  });

  it('separates recording from approving', () => {
    expect(can('accountant', 'accounting', 'post')).toBe(true);
    expect(can('accountant', 'accounting', 'approve')).toBe(false);
    expect(can('approver', 'accounting', 'approve')).toBe(true);
    expect(can('approver', 'accounting', 'create')).toBe(false);
  });

  it('limits project managers to editing their projects', () => {
    expect(can('project_manager', 'projects', 'edit')).toBe(true);
    expect(can('project_manager', 'projects', 'create')).toBe(false);
    expect(can('project_manager', 'accounting', 'create')).toBe(false);
    expect(isProjectScoped('project_manager')).toBe(true);
    expect(isProjectScoped('accountant')).toBe(false);
    expect(isProjectScoped(null)).toBe(false);
  });

  it('keeps party documents away from project managers', () => {
    expect(can('project_manager', 'documents', 'view')).toBe(false);
    expect(can('accountant', 'documents', 'create')).toBe(true);
    expect(can('auditor', 'documents', 'create')).toBe(false);
  });
});

describe('forbiddenMessage', () => {
  it('names the role and the action', () => {
    expect(forbiddenMessage('auditor', 'accounting', 'create')).toBe(
      'Your role (Read-only Auditor) does not allow you to create accounting records in this company.',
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
      code: 'Enter a short project code.',
      name: 'Enter the project name.',
    });
    expect(validateProject({ code: 'BAD CODE', name: 'X' }).code).toBe(
      'Use up to 20 letters, digits or hyphens.',
    );
    expect(validateProject({ code: 'PUNE-01', name: 'Tower A' })).toEqual({});
  });
});
