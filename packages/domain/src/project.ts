import type { CompanyRole } from './users';

export type ProjectStatus = 'active' | 'closed';

export interface ProjectInput {
  code: string;
  name: string;
}

export interface Project extends ProjectInput {
  id: string;
  companyId: string;
  status: ProjectStatus;
  createdAt: string;
}

export interface ProjectMember {
  userId: string;
  displayName: string;
  email: string;
  role: CompanyRole;
}

export interface ProjectDetail extends Project {
  members: ProjectMember[];
}

export function normalizeProjectInput(input: ProjectInput): ProjectInput {
  return { code: input.code.trim().toUpperCase(), name: input.name.trim() };
}

export function validateProject(input: ProjectInput): Partial<Record<keyof ProjectInput, string>> {
  const errors: Partial<Record<keyof ProjectInput, string>> = {};
  if (!input.code) errors.code = 'Enter a short project code.';
  else if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(input.code)) {
    errors.code = 'Use up to 20 letters, digits or hyphens.';
  }
  if (!input.name) errors.name = 'Enter the project name.';
  else if (input.name.length > 200) errors.name = 'Use at most 200 characters.';
  return errors;
}
