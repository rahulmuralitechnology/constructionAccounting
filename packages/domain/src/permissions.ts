import { roleLabel, type CompanyRole } from './users';

export const PERMISSION_ACTIONS = [
  'view',
  'create',
  'edit',
  'approve',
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

const ALL: readonly PermissionAction[] = PERMISSION_ACTIONS;

export const ROLE_PERMISSIONS: Record<
  CompanyRole,
  Record<PermissionArea, readonly PermissionAction[]>
> = {
  company_admin: { accounting: ALL, projects: ALL, documents: ALL },
  accountant: {
    accounting: ['view', 'create', 'edit', 'post', 'void', 'export'],
    projects: ['view', 'export'],
    documents: ['view', 'create', 'edit', 'export'],
  },
  project_manager: {
    accounting: ['view'],
    projects: ['view', 'edit', 'export'],
    documents: [],
  },
  approver: {
    accounting: ['view', 'approve', 'export'],
    projects: ['view', 'approve'],
    documents: ['view'],
  },
  cashier: {
    accounting: ['view', 'create'],
    projects: ['view'],
    documents: ['view'],
  },
  auditor: {
    accounting: ['view', 'export'],
    projects: ['view', 'export'],
    documents: ['view', 'export'],
  },
};

/** `role` is null for the group owner, who may do everything. */
export function can(
  role: CompanyRole | null,
  area: PermissionArea,
  action: PermissionAction,
): boolean {
  return role === null || ROLE_PERMISSIONS[role][area].includes(action);
}

/** Roles that only see the projects they are assigned to. */
export function isProjectScoped(role: CompanyRole | null): boolean {
  return role === 'project_manager';
}

const ACTION_VERBS: Record<PermissionAction, string> = {
  view: 'view',
  create: 'create',
  edit: 'edit',
  approve: 'approve',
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
