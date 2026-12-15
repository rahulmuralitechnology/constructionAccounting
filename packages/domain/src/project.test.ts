import { describe, expect, it } from 'vitest';
import {
  checkClosedProjectOrSiteForCost,
  checkSiteProjectMatch,
  closedProjectMessage,
  closedSiteMessage,
  EMPTY_PROJECT_BUDGETS,
  formatProjectBillingMarkup,
  normalizeProjectInput,
  normalizeProjectSiteInput,
  parseBillingMarkupRate,
  PROJECT_COST_CATEGORIES,
  projectLabel,
  projectOptionLabel,
  toProjectAuditView,
  totalProjectBudgetPaise,
  validateProject,
  validateProjectSite,
  type CostProjectRef,
  type CostSiteRef,
} from './project';

describe('project and site domain logic', () => {
  it('normalises minimal project input with sensible defaults', () => {
    const normalized = normalizeProjectInput({ code: ' pune-t1 ', name: ' Pune Tower 1 ' });
    expect(normalized).toEqual({
      code: 'PUNE-T1',
      name: 'Pune Tower 1',
      clientId: null,
      location: '',
      managerUserId: null,
      contractValuePaise: 0,
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      billingMarkupFixedPaise: 0,
      startDate: null,
      endDate: null,
      status: 'active',
      notes: '',
      budgets: EMPTY_PROJECT_BUDGETS,
      sites: [],
    });
    expect(validateProject(normalized)).toEqual({});
  });

  it('normalizes, validates, formats, and audits cost-plus contract markup terms (F5.11)', () => {
    expect(parseBillingMarkupRate('')).toBe(0);
    expect(parseBillingMarkupRate('10')).toBe(1000);
    expect(parseBillingMarkupRate('12.5')).toBe(1250);
    expect(parseBillingMarkupRate('bad')).toBeNaN();

    const pct = normalizeProjectInput({
      code: 'cp-1',
      name: 'Cost Plus Tower',
      billingMarkupType: 'percent',
      billingMarkupRateBp: 1000,
      billingMarkupFixedPaise: 500_000,
    });
    expect(pct.billingMarkupType).toBe('percent');
    expect(pct.billingMarkupRateBp).toBe(1000);
    expect(pct.billingMarkupFixedPaise).toBe(0);
    expect(validateProject(pct)).toEqual({});
    expect(formatProjectBillingMarkup(pct)).toBe('Cost-plus 10% markup');

    const fixed = normalizeProjectInput({
      code: 'cp-2',
      name: 'Fixed Fee Depot',
      billingMarkupType: 'fixed',
      billingMarkupRateBp: 1000,
      billingMarkupFixedPaise: 1_500_000,
    });
    expect(fixed.billingMarkupType).toBe('fixed');
    expect(fixed.billingMarkupRateBp).toBe(0);
    expect(fixed.billingMarkupFixedPaise).toBe(1_500_000);
    expect(validateProject(fixed)).toEqual({});
    expect(formatProjectBillingMarkup(fixed)).toBe('Cost-plus ₹15,000.00 fixed markup');

    expect(
      validateProject({
        code: 'CP-ERR1',
        name: 'Bad Percent',
        billingMarkupType: 'percent',
        billingMarkupRateBp: 0,
      }).billingMarkupRateBp,
    ).toBe('Enter a markup percentage greater than 0% (up to 1,000%).');

    expect(
      validateProject({
        code: 'CP-ERR2',
        name: 'Bad Fixed',
        billingMarkupType: 'fixed',
        billingMarkupFixedPaise: 0,
      }).billingMarkupFixedPaise,
    ).toBe('Enter a fixed markup amount greater than zero.');

    const audit = toProjectAuditView({
      ...pct,
      clientName: null,
      managerName: null,
    });
    expect(audit.billingMarkup).toBe('Percentage (10%)');
  });

  it('computes total budget across all 6 canonical cost categories', () => {
    expect(PROJECT_COST_CATEGORIES.map((c) => c.value)).toEqual([
      'labour',
      'subcontractor',
      'material',
      'equipment',
      'travel',
      'other',
    ]);
    const budgets = {
      labour: 15_000_00,
      subcontractor: 25_000_00,
      material: 40_000_00,
      equipment: 10_000_00,
      travel: 3_000_00,
      other: 2_000_00,
    };
    expect(totalProjectBudgetPaise(budgets)).toBe(95_000_00);
  });

  it('validates dates, contract value, budgets and initial sites', () => {
    const errors = validateProject({
      code: 'bad code',
      name: '',
      contractValuePaise: -100,
      startDate: '2026-11-20',
      endDate: '2026-11-10',
      budgets: { labour: -50 },
      sites: [
        { code: 's-1', name: 'Site 1' },
        { code: 'S-1', name: '' },
      ],
    });
    expect(errors.code).toBe('Use up to 20 letters, digits or hyphens.');
    expect(errors.name).toBe('Enter the project name.');
    expect(errors.contractValuePaise).toBe('Enter a valid contract value.');
    expect(errors.endDate).toBe('End date must be on or after the start date.');
    expect(errors['budgets.labour']).toBe('Enter a valid labour budget.');
    expect(errors['sites.1.name']).toBe('Enter the site name.');
    expect(errors['sites.1.code']).toBe('Duplicate site code S-1.');
  });

  it('normalises and validates project site records', () => {
    const site = normalizeProjectSiteInput({
      code: ' blk-a ',
      name: ' Block A Foundation ',
      location: ' Hinjewadi Phase 2 ',
      status: 'on_hold',
    });
    expect(site).toEqual({
      code: 'BLK-A',
      name: 'Block A Foundation',
      location: 'Hinjewadi Phase 2',
      managerUserId: null,
      status: 'on_hold',
    });
    expect(validateProjectSite(site)).toEqual({});
  });

  it('blocks new costs on closed projects and sites belonging to closed projects', () => {
    const activeProject = {
      id: 'p-active',
      code: 'P-ACT',
      name: 'Active Tower',
      status: 'active' as const,
    };
    const closedProject = {
      id: 'p-closed',
      code: 'P-CLS',
      name: 'Closed Bridge',
      status: 'closed' as const,
    };
    const projectsById = new Map<string, CostProjectRef>([
      [activeProject.id, activeProject],
      [closedProject.id, closedProject],
    ]);

    const siteUnderClosedProject = {
      id: 's-1',
      code: 'S-CLS-1',
      name: 'Pier 4',
      active: true,
      status: 'active' as const,
      projectId: closedProject.id,
    };
    const closedStandaloneSite = {
      id: 's-2',
      code: 'S-OLD',
      name: 'Old Yard',
      active: false,
      status: 'closed' as const,
      projectId: activeProject.id,
    };
    const activeSite = {
      id: 's-3',
      code: 'S-ACT',
      name: 'North Wing',
      active: true,
      status: 'active' as const,
      projectId: activeProject.id,
    };
    const sitesById = new Map<string, CostSiteRef>([
      [siteUnderClosedProject.id, siteUnderClosedProject],
      [closedStandaloneSite.id, closedStandaloneSite],
      [activeSite.id, activeSite],
    ]);

    expect(
      checkClosedProjectOrSiteForCost({
        projectIds: [activeProject.id],
        siteIds: [activeSite.id],
        projectsById,
        sitesById,
      }),
    ).toBeNull();

    expect(
      checkClosedProjectOrSiteForCost({
        projectIds: [closedProject.id],
        siteIds: [],
        projectsById,
        sitesById,
      }),
    ).toEqual({
      target: 'project',
      id: closedProject.id,
      projectId: closedProject.id,
      message: closedProjectMessage(closedProject),
    });

    expect(
      checkClosedProjectOrSiteForCost({
        projectIds: [],
        siteIds: [siteUnderClosedProject.id],
        projectsById,
        sitesById,
      }),
    ).toEqual({
      target: 'site',
      id: siteUnderClosedProject.id,
      projectId: closedProject.id,
      message: closedSiteMessage(siteUnderClosedProject, closedProject),
    });

    expect(
      checkClosedProjectOrSiteForCost({
        projectIds: [activeProject.id],
        siteIds: [closedStandaloneSite.id],
        projectsById,
        sitesById,
      }),
    ).toEqual({
      target: 'site',
      id: closedStandaloneSite.id,
      projectId: activeProject.id,
      message: closedSiteMessage(closedStandaloneSite, activeProject),
    });

    expect(checkSiteProjectMatch(activeProject.id, siteUnderClosedProject)).toBe(
      'Site S-CLS-1 · Pier 4 belongs to another project.',
    );
    expect(checkSiteProjectMatch(activeProject.id, activeSite)).toBeNull();
  });

  it('allows creating and validating projects without a project code while keeping name mandatory', () => {
    const normalized = normalizeProjectInput({ name: ' Pune Tower 1 ' });
    expect(normalized.code).toBe('');
    expect(normalized.name).toBe('Pune Tower 1');
    expect(validateProject({ name: 'Pune Tower 1' })).toEqual({});
    expect(validateProject({ name: '' })).toEqual({ name: 'Enter the project name.' });

    expect(projectLabel({ code: '', name: 'Tower A' })).toBe('Tower A');
    expect(projectOptionLabel({ code: '', name: 'Tower A', status: 'closed' })).toBe(
      'Tower A (Closed)',
    );
  });
});
