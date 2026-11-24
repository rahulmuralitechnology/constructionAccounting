import { checkGstin, isIndianStateCode, stateName } from './india';

/** How GST on a document is charged: CGST and SGST within the state, IGST across states. */
export interface GstSplit {
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

export type GstSupplyType = 'intra_state' | 'inter_state';

/** Inter-state when both states are known and differ. */
export const isInterState = (companyState: string, placeOfSupply: string): boolean =>
  Boolean(companyState && placeOfSupply && companyState !== placeOfSupply);

/** Splits GST into CGST and SGST halves (SGST takes any odd paisa), or charges it all as IGST. */
export function splitGst(taxPaise: number, interState: boolean): GstSplit {
  if (interState) return { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise };
  const cgstPaise = Math.floor(taxPaise / 2);
  return { cgstPaise, sgstPaise: taxPaise - cgstPaise, igstPaise: 0 };
}

/** Resolves a stored GST split, falling back to `splitGst` for legacy or unsplit rows. */
export function resolveStoredGstSplit(
  taxPaise: number,
  interState: boolean,
  stored?: Partial<GstSplit> | null,
): GstSplit {
  if (
    stored &&
    typeof stored.cgstPaise === 'number' &&
    typeof stored.sgstPaise === 'number' &&
    typeof stored.igstPaise === 'number' &&
    (taxPaise === 0 || stored.cgstPaise + stored.sgstPaise + stored.igstPaise === taxPaise)
  ) {
    return {
      cgstPaise: stored.cgstPaise,
      sgstPaise: stored.sgstPaise,
      igstPaise: stored.igstPaise,
    };
  }
  return splitGst(taxPaise, interState);
}

/** Normalises a GSTIN input by trimming whitespace and upper-casing characters. */
export function normalizeGstin(gstin: string | null | undefined): string {
  return (gstin ?? '').trim().toUpperCase();
}

/**
 * Validates an optional document GSTIN via `checkGstin`, returning a clear message for format,
 * state-code, or check-digit errors, or `null` when empty or valid.
 */
export function gstinError(gstin: string | null | undefined): string | null {
  const normalized = normalizeGstin(gstin);
  if (!normalized) return null;
  const problem = checkGstin(normalized);
  if (problem === 'format') {
    return 'Enter a 15-character GSTIN, e.g. 27AAACL1234F1Z5.';
  }
  if (problem === 'state') {
    return 'The GSTIN state code is not a valid Indian GST state code.';
  }
  if (problem === 'checksum') {
    return 'The GSTIN check digit is invalid. Check it for typing mistakes.';
  }
  return null;
}

/**
 * Non-blocking hint when a valid GSTIN's state prefix differs from the chosen place of supply
 * (for example, interstate ship-to or site delivery).
 */
export function gstinStateMismatchHint(
  gstin: string | null | undefined,
  placeOfSupply: string | null | undefined,
): string | null {
  const normalized = normalizeGstin(gstin);
  const pos = (placeOfSupply ?? '').trim();
  if (!normalized || !pos || gstinError(normalized) !== null || !isIndianStateCode(pos)) {
    return null;
  }
  const gstinState = normalized.slice(0, 2);
  if (gstinState === pos) return null;
  const gstinStateLabel = stateName(gstinState) ?? gstinState;
  const posLabel = stateName(pos) ?? pos;
  return `Note: GSTIN state (${gstinStateLabel}) differs from place of supply (${posLabel}).`;
}

/** Resolves effective place of supply: explicit -> party state -> company state. */
export function resolvePlaceOfSupply(
  explicitPlaceOfSupply: string | null | undefined,
  partyStateCode?: string | null,
  companyStateCode?: string | null,
): string {
  const explicit = (explicitPlaceOfSupply ?? '').trim();
  if (explicit) return explicit;
  const party = (partyStateCode ?? '').trim();
  if (party) return party;
  return (companyStateCode ?? '').trim();
}

export interface GstDetailsInput {
  companyStateCode: string;
  placeOfSupply?: string | null;
  partyStateCode?: string | null;
  gstin?: string | null;
  taxablePaise: number;
  taxPaise: number;
  inputTaxEligible?: boolean;
  inputTaxIneligibleReason?: string | null;
}

export interface GstDetails extends GstSplit {
  gstin: string;
  gstinError: string | null;
  gstinStateHint: string | null;
  placeOfSupply: string;
  placeOfSupplyName: string | null;
  interState: boolean;
  supplyType: GstSupplyType;
  taxablePaise: number;
  taxPaise: number;
  inputTaxEligible: boolean;
  inputTaxIneligibleReason: string;
  eligibleInputTaxPaise: number;
  ineligibleInputTaxPaise: number;
}

/** Pure GST breakdown helper for invoices, supplier bills, and office expenses. */
export function computeGstDetails(input: GstDetailsInput): GstDetails {
  const gstin = normalizeGstin(input.gstin);
  const placeOfSupply = resolvePlaceOfSupply(
    input.placeOfSupply,
    input.partyStateCode,
    input.companyStateCode,
  );
  const interState = isInterState(input.companyStateCode, placeOfSupply);
  const split = splitGst(input.taxPaise, interState);
  const inputTaxEligible = input.inputTaxEligible ?? true;
  const inputTaxIneligibleReason = inputTaxEligible
    ? ''
    : (input.inputTaxIneligibleReason ?? '').trim();
  return {
    gstin,
    gstinError: gstinError(gstin),
    gstinStateHint: gstinStateMismatchHint(gstin, placeOfSupply),
    placeOfSupply,
    placeOfSupplyName: placeOfSupply ? (stateName(placeOfSupply) ?? null) : null,
    interState,
    supplyType: interState ? 'inter_state' : 'intra_state',
    taxablePaise: input.taxablePaise,
    taxPaise: input.taxPaise,
    ...split,
    inputTaxEligible,
    inputTaxIneligibleReason,
    eligibleInputTaxPaise: inputTaxEligible ? input.taxPaise : 0,
    ineligibleInputTaxPaise: inputTaxEligible ? 0 : input.taxPaise,
  };
}

export function inputTaxStatusLabel(inputTaxEligible: boolean | undefined): string {
  return inputTaxEligible === false ? 'Ineligible ITC' : 'Eligible ITC';
}
