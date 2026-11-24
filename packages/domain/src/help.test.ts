import { describe, expect, it } from 'vitest';
import {
  HELP_GUIDES,
  HELP_ROLES,
  availableHelpRolesForUser,
  findHelpGuide,
  guidesForRole,
  helpRoleForMember,
  resolveContextualHelpGuide,
  searchHelpGuides,
} from './help';

describe('Help centre and role-based guidance (F8.04)', () => {
  it('provides distinct role-based guide sets for Owner, Accountant, Cashier, Project Manager, and Approver', () => {
    const sets = new Map<string, string[]>();
    for (const role of ['owner', 'accountant', 'cashier', 'project_manager', 'approver'] as const) {
      const guides = guidesForRole(role);
      expect(guides.length).toBeGreaterThanOrEqual(2);
      sets.set(role, guides.map((g) => g.id).sort());
    }

    // No two primary operational roles share an identical guide set
    const values = Array.from(sets.values()).map((ids) => ids.join(','));
    expect(new Set(values).size).toBe(values.length);

    expect(sets.get('owner')).toContain('owner-group-consolidation');
    expect(sets.get('owner')).not.toContain('cashier-petty-cash');
    expect(sets.get('cashier')).toContain('cashier-petty-cash');
    expect(sets.get('cashier')).not.toContain('owner-backups-governance');
    expect(sets.get('accountant')).toContain('accountant-vouchers-ledgers');
    expect(sets.get('project_manager')).toContain('pm-projects-costs');
    expect(sets.get('approver')).toContain('approver-workflow-limits');
  });

  it('resolves contextual help guides for claims and other key screens', () => {
    const claims = resolveContextualHelpGuide('/c/1234/claims');
    expect(claims?.id).toBe('claims-guide');
    expect(claims?.linkLabel).toBe('Claims guide');

    const newClaim = resolveContextualHelpGuide('/c/1234/claims/new');
    expect(newClaim?.id).toBe('claims-guide');

    expect(resolveContextualHelpGuide('/c/1234/vouchers')?.id).toBe('accountant-vouchers-ledgers');
    expect(resolveContextualHelpGuide('/c/1234/petty-cash')?.id).toBe('cashier-petty-cash');
    expect(resolveContextualHelpGuide('/c/1234/approvals')?.id).toBe('approver-workflow-limits');
    expect(resolveContextualHelpGuide('/backups')?.id).toBe('owner-backups-governance');
  });

  it('restricts non-owners to their assigned role guide set while letting owners browse all roles', () => {
    expect(helpRoleForMember(true, null)).toBe('owner');
    expect(helpRoleForMember(false, 'company_admin')).toBe('owner');
    expect(helpRoleForMember(false, 'cashier')).toBe('cashier');

    expect(
      availableHelpRolesForUser({
        isOwner: false,
        activeCompanyRole: 'cashier',
        allCompanyRoles: ['cashier'],
      }),
    ).toEqual(['cashier']);

    expect(
      availableHelpRolesForUser({
        isOwner: true,
        activeCompanyRole: null,
        allCompanyRoles: [],
      }),
    ).toEqual([...HELP_ROLES]);
  });

  it('filters guides cleanly by keyword query and finds guide by slug', () => {
    expect(findHelpGuide('claims-guide')?.title).toContain('TA/DA');
    const results = searchHelpGuides(HELP_GUIDES, 'imprest');
    expect(results.map((r) => r.id)).toContain('cashier-petty-cash');
  });
});
