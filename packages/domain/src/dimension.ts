import type { ProjectStatus } from './project';

/** Value lists each company maintains; projects come from the project register. */
export const DIMENSION_KINDS = [
  { value: 'site', label: 'Site' },
  { value: 'department', label: 'Department' },
  { value: 'cost_code', label: 'Cost code' },
  { value: 'cost_centre', label: 'Cost centre' },
] as const;

export type DimensionKind = (typeof DIMENSION_KINDS)[number]['value'];

/** Every dimension a voucher line can carry, in display order. */
export const DIMENSIONS = [{ value: 'project', label: 'Project' }, ...DIMENSION_KINDS] as const;

export type DimensionKey = (typeof DIMENSIONS)[number]['value'];

export const dimensionLabel = (key: DimensionKey) =>
  DIMENSIONS.find((dimension) => dimension.value === key)?.label ?? key;

export const isDimensionKind = (value: unknown): value is DimensionKind =>
  DIMENSION_KINDS.some((kind) => kind.value === value);

export const isDimensionKey = (value: unknown): value is DimensionKey =>
  DIMENSIONS.some((dimension) => dimension.value === value);

/** Chosen value ids per dimension on one voucher line. */
export type LineDimensions = Partial<Record<DimensionKey, string>>;

export interface LineTag {
  dimension: DimensionKey;
  id: string;
  code: string;
  name: string;
}

export interface DimensionValueInput {
  kind: DimensionKind;
  code: string;
  name: string;
}

export interface DimensionValue extends DimensionValueInput {
  id: string;
  active: boolean;
  projectId?: string | null;
  location?: string;
  managerUserId?: string | null;
  managerName?: string | null;
  status?: ProjectStatus;
}

export function normalizeDimensionValue(input: DimensionValueInput): DimensionValueInput {
  return { kind: input.kind, code: input.code.trim().toUpperCase(), name: input.name.trim() };
}

export function validateDimensionValue(
  input: DimensionValueInput,
): Partial<Record<keyof DimensionValueInput, string>> {
  const errors: Partial<Record<keyof DimensionValueInput, string>> = {};
  if (!isDimensionKind(input.kind)) errors.kind = 'Choose the dimension.';
  if (!input.code) errors.code = 'Enter a short code.';
  else if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(input.code)) {
    errors.code = 'Use up to 20 letters, digits or hyphens.';
  }
  if (!input.name) errors.name = 'Enter the name.';
  else if (input.name.length > 120) errors.name = 'Use at most 120 characters.';
  return errors;
}

/** Required dimensions the line has no value for, in display order. */
export function missingDimensions(
  required: readonly DimensionKey[],
  chosen: LineDimensions | undefined,
): DimensionKey[] {
  return DIMENSIONS.map((dimension) => dimension.value).filter(
    (key) => required.includes(key) && !chosen?.[key],
  );
}

/** "a project", "a project and a cost code", "a site, a department and a cost centre". */
export function describeDimensions(keys: DimensionKey[]): string {
  const words = keys.map((key) => `a ${dimensionLabel(key).toLowerCase()}`);
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}
