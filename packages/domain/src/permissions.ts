import { roleLabel, type CompanyRole } from './users';

export const PERMISSION_ACTIONS = [
  'view',
  'create',
  'edit',
  'post',
  'void',
  'export',
  'admin',
] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/**
 * Groups of records that share permissions. `accounting` covers ledgers, vouchers, bills,
 * invoices and payments; `projects` covers project and site records; `documents` covers
 * stored files such as party contracts, tax certificates and bank details.
 */
export const PERMISSION_AREAS = ['accounting', 'projects', 'documents'] as const;
export type PermissionArea = (typeof PERMISSION_AREAS)[number];

const ACCOUNTANT_ACTIONS: readonly PermissionAction[] = [
  'view',
  'create',
  'edit',
  'post',
  'void',
  'export',
  'admin',
];

export const ROLE_PERMISSIONS: Record<
  CompanyRole,
  Record<PermissionArea, readonly PermissionAction[]>
> = {
  accountant: {
    accounting: ACCOUNTANT_ACTIONS,
    projects: ACCOUNTANT_ACTIONS,
    documents: ACCOUNTANT_ACTIONS,
  },
};

/** `role` is null for the Owner; both Owner and Accountant can post, edit, and manage within permitted companies. */
export function can(
  role: CompanyRole | null,
  area: PermissionArea,
  action: PermissionAction,
): boolean {
  return role === null || ROLE_PERMISSIONS[role][area].includes(action);
}

/** In the two-role model (Owner and Accountant), company access is company-scoped rather than project-subset scoped. */
export function isProjectScoped(role: CompanyRole | null): boolean {
  void role;
  return false;
}

const ACTION_VERBS: Record<PermissionAction, string> = {
  view: 'view',
  create: 'create',
  edit: 'edit',
  post: 'post',
  void: 'void',
  export: 'export',
  admin: 'manage',
};

const AREA_NOUNS: Record<PermissionArea, string> = {
  accounting: 'accounting records',
  projects: 'projects',
  documents: 'party documents',
};

export function forbiddenMessage(
  role: CompanyRole,
  area: PermissionArea,
  action: PermissionAction,
): string {
  return `Your role (${roleLabel(role)}) does not allow you to ${ACTION_VERBS[action]} ${AREA_NOUNS[area]} in this company.`;
}
