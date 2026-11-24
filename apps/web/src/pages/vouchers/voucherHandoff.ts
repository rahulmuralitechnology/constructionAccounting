import type { CompanySummary, Ledger, LedgerGroup, Voucher } from '@ledgerworks/domain';

export interface SavedVoucherNavigationHandoff {
  company: CompanySummary;
  voucher: Voucher;
  ledgers: Ledger[];
  ledgerGroups: LedgerGroup[];
  savedAt: number;
}

const HANDOFF_TTL_MS = 2_000;

let pendingHandoff: SavedVoucherNavigationHandoff | null = null;

/**
 * Caches freshly returned server voucher details across the immediate post-save
 * route transition so `/c/:companyId/vouchers/:voucherId` skips redundant re-fetches
 * of immutable/just-returned data while preserving full reload/deep-link fetches.
 */
export function primeSavedVoucherNavigation(
  handoff: Omit<SavedVoucherNavigationHandoff, 'savedAt'>,
): void {
  pendingHandoff = { ...handoff, savedAt: Date.now() };
}

export function consumeSavedVoucherNavigation(
  companyId: string,
  voucherId: string,
): SavedVoucherNavigationHandoff | null {
  const current = pendingHandoff;
  pendingHandoff = null;
  if (!current) return null;
  if (
    current.company.id !== companyId ||
    current.voucher.id !== voucherId ||
    Date.now() - current.savedAt > HANDOFF_TTL_MS
  ) {
    return null;
  }
  return current;
}
