/** Built-in per-company role. The system Owner is separate (`isOwner`) and has access to every company. */
export const COMPANY_ROLES = [
  {
    value: 'accountant',
    label: 'Accountant',
    description:
      'Full operational access to assigned companies (accounting, projects, documents, and reports), except approvals.',
  },
] as const;

export type CompanyRole = (typeof COMPANY_ROLES)[number]['value'];

export const isCompanyRole = (value: string): value is CompanyRole =>
  COMPANY_ROLES.some((role) => role.value === value);

export const roleLabel = (role: CompanyRole | 'owner' | null): string => {
  if (role === null || role === 'owner') return 'Owner';
  return COMPANY_ROLES.find((option) => option.value === role)?.label ?? role;
};

export type UserStatus = 'active' | 'disabled' | 'invited';

export const USER_STATUS_LABELS: Record<UserStatus, string> = {
  active: 'Active',
  invited: 'Invited',
  disabled: 'Deactivated',
};

export interface CompanyMembership {
  companyId: string;
  companyCode: string;
  companyName: string;
  role: CompanyRole;
  /** Optional per-company posting/approval limit in paise; null when unset. */
  approvalLimitPaise?: number | null;
}

export interface ManagedUser {
  id: string;
  email: string;
  displayName: string;
  status: UserStatus;
  isOwner: boolean;
  /** Only the memberships the viewer is allowed to manage. */
  memberships: CompanyMembership[];
  createdAt: string;
}

export interface InviteUserInput {
  email: string;
  displayName: string;
  companyId: string;
  role: CompanyRole;
  approvalLimitPaise?: number | null;
}

export interface InvitationInfo {
  email: string;
  displayName: string;
}
