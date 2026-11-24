/** Built-in per-company roles. The group Owner is separate and has access to every company. */
export const COMPANY_ROLES = [
  {
    value: 'company_admin',
    label: 'Company Administrator',
    description: 'Manages users, settings and all records of the company.',
  },
  {
    value: 'accountant',
    label: 'Accountant',
    description: 'Records and posts vouchers, bills, invoices and payments.',
  },
  {
    value: 'project_manager',
    label: 'Project Manager',
    description: 'Manages assigned projects, budgets and site expenses.',
  },
  {
    value: 'approver',
    label: 'Approver',
    description: 'Approves expenses, bills, payments and journals within limits.',
  },
  {
    value: 'cashier',
    label: 'Cashier',
    description: 'Records petty cash and cash receipts.',
  },
  {
    value: 'auditor',
    label: 'Read-only Auditor',
    description: 'Views records and reports without changing anything.',
  },
] as const;

export type CompanyRole = (typeof COMPANY_ROLES)[number]['value'];

export const isCompanyRole = (value: string): value is CompanyRole =>
  COMPANY_ROLES.some((role) => role.value === value);

export const roleLabel = (role: CompanyRole) =>
  COMPANY_ROLES.find((option) => option.value === role)?.label ?? role;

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
