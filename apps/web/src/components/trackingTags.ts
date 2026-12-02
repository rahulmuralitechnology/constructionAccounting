import type { DimensionValue } from '@ledgerworks/domain';

export type OptionalTrackingTag = 'department' | 'cost_code' | 'cost_centre';

export const OPTIONAL_TRACKING_TAGS: ReadonlyArray<{
  kind: OptionalTrackingTag;
  label: string;
  description: string;
}> = [
  {
    kind: 'department',
    label: 'Department',
    description: 'Track bills, expenses, claims, and journals by company department.',
  },
  {
    kind: 'cost_code',
    label: 'Cost code',
    description: 'Show internal BOQ/activity cost codes on journal and voucher lines.',
  },
  {
    kind: 'cost_centre',
    label: 'Cost centre',
    description: 'Show profit or cost centre tags on journal and voucher lines.',
  },
];

function storageKey(companyId: string): string {
  return `ledgerworks.trackingTags.${companyId}`;
}

export function readTrackingTagPrefs(
  companyId: string,
): Partial<Record<OptionalTrackingTag, boolean>> {
  try {
    const raw = window.localStorage.getItem(storageKey(companyId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object') {
      return parsed as Partial<Record<OptionalTrackingTag, boolean>>;
    }
  } catch {
    // Ignore storage read errors.
  }
  return {};
}

export function setTrackingTagEnabled(
  companyId: string,
  kind: OptionalTrackingTag,
  enabled: boolean,
): void {
  const next = { ...readTrackingTagPrefs(companyId), [kind]: enabled };
  try {
    window.localStorage.setItem(storageKey(companyId), JSON.stringify(next));
  } catch {
    // Ignore storage write errors.
  }
}

/**
 * Keeps optional tracking dimensions (`Department`, `Cost code`, `Cost centre`) hidden on forms
 * unless enabled in company Settings, unless active values already exist cleanly or an existing
 * document line already uses that dimension.
 */
export function isTrackingTagEnabled(
  companyId: string,
  kind: OptionalTrackingTag,
  values: readonly DimensionValue[],
  existingValue?: string | null,
): boolean {
  if (existingValue) return true;
  const prefs = readTrackingTagPrefs(companyId);
  if (typeof prefs[kind] === 'boolean') return prefs[kind]!;
  return values.some((value) => value.kind === kind && value.active);
}
