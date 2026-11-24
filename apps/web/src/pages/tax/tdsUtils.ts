import {
  formatPaise,
  formatTdsRate,
  TDS_SECTIONS,
  tdsSectionConfigLabel,
  type TdsSectionConfig,
} from '@ledgerworks/domain';
import type { TdsThresholdCheckResult } from '../../api';

export interface TdsSectionOption {
  value: string;
  label: string;
  description: string;
  rateBp: number;
  configured: TdsSectionConfig | null;
}

/**
 * Merges company-configured TDS sections with built-in defaults (`TDS_SECTIONS`) so users can
 * pick configured sections (including custom codes) and fall back to built-in sections before
 * company rules are created.
 */
export function mergeTdsSectionOptions(
  configuredSections: readonly TdsSectionConfig[],
  preservedSection?: string | null,
): TdsSectionOption[] {
  const byCode = new Map<string, TdsSectionOption>();

  for (const cfg of configuredSections) {
    const code = cfg.section.toUpperCase();
    if (!cfg.active && code !== (preservedSection ?? '').toUpperCase()) continue;
    byCode.set(code, {
      value: cfg.section,
      label: tdsSectionConfigLabel(cfg),
      description: cfg.description,
      rateBp: cfg.rateBp,
      configured: cfg,
    });
  }

  for (const builtIn of TDS_SECTIONS) {
    const code = builtIn.value.toUpperCase();
    const existingCfg = configuredSections.find((cfg) => cfg.section.toUpperCase() === code);
    if (existingCfg) continue;
    const [, desc] = builtIn.label.split(' · ');
    byCode.set(code, {
      value: builtIn.value,
      label: builtIn.label,
      description: desc ?? builtIn.label,
      rateBp: builtIn.rateBp,
      configured: null,
    });
  }

  return [...byCode.values()].sort((a, b) => a.value.localeCompare(b.value));
}

export function formatTdsThresholdNotice(result: TdsThresholdCheckResult): string {
  const limits: string[] = [];
  if (result.singleThresholdPaise > 0) {
    limits.push(`Single bill limit: ${formatPaise(result.singleThresholdPaise)}`);
  }
  if (result.annualThresholdPaise > 0) {
    limits.push(`Annual limit: ${formatPaise(result.annualThresholdPaise)}`);
  }
  const limitsSuffix = limits.length > 0 ? ` (${limits.join(', ')})` : '';

  if (!result.triggered) {
    if (!result.active) {
      return `TDS section ${result.section} is inactive — no TDS auto-applied.`;
    }
    return `Below threshold — no TDS auto-applied (Prior FY ${result.fyLabel}: ${formatPaise(result.priorFyGrossPaise)}, This bill: ${formatPaise(result.currentSubtotalPaise)}, Cumulative FY: ${formatPaise(result.cumulativeGrossPaise)}${limitsSuffix}).`;
  }

  const crossedParts: string[] = [];
  if (result.reason === 'single_bill' || result.reason === 'both') {
    crossedParts.push(
      result.singleThresholdPaise > 0
        ? `Single bill ${formatPaise(result.currentSubtotalPaise)} exceeds ${formatPaise(result.singleThresholdPaise)}`
        : 'No threshold exemption configured',
    );
  }
  if (result.reason === 'annual_aggregate' || result.reason === 'both') {
    crossedParts.push(
      `Annual FY ${result.fyLabel} cumulative ${formatPaise(result.cumulativeGrossPaise)} exceeds ${formatPaise(result.annualThresholdPaise)} (Prior FY: ${formatPaise(result.priorFyGrossPaise)})`,
    );
  }

  return `TDS threshold crossed (${crossedParts.join('; ')}): ${result.section} @ ${formatTdsRate(result.suggestedRateBp)} triggered — ${formatPaise(result.suggestedTdsPaise)}.`;
}
