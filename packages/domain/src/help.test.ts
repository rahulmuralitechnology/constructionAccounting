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
  it('provides distinct role-based guide sets for Owner and Accountant', () => {
    const sets = new Map<string, string[]>();
    for (const role of ['owner', 'accountant'] as const) {
      const guides = guidesForRole(role);
      expect(guides.length).toBeGreaterThanOrEqual(2);
      sets.set(role, guides.map((g) => g.id).sort());
    }

    const values = Array.from(sets.values()).map((ids) => ids.join(','));
    expect(new Set(values).size).toBe(values.length);

    expect(sets.get('owner')).toContain('owner-group-consolidation');
    expect(sets.get('owner')).toContain('approver-workflow-limits');
    expect(sets.get('owner')).not.toContain('cashier-petty-cash');
    expect(sets.get('accountant')).toContain('cashier-petty-cash');
    expect(sets.get('accountant')).not.toContain('owner-backups-governance');
    expect(sets.get('accountant')).toContain('accountant-vouchers-ledgers');
    expect(sets.get('accountant')).toContain('pm-projects-costs');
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

  it('restricts accountants to accountant guides while letting owners browse both roles', () => {
    expect(helpRoleForMember(true, null)).toBe('owner');
    expect(helpRoleForMember(false, 'accountant')).toBe('accountant');

    expect(
      availableHelpRolesForUser({
        isOwner: false,
        activeCompanyRole: 'accountant',
        allCompanyRoles: ['accountant'],
      }),
    ).toEqual(['accountant']);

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
