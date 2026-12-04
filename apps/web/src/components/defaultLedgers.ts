import type { Ledger, PaymentMode } from '@ledgerworks/domain';

function findByExactOrPattern(
  ledgers: readonly Ledger[],
  nature: Ledger['nature'],
  exactName: string,
  pattern: RegExp,
): Ledger | null {
  const byNature = ledgers.filter((l) => l.nature === nature);
  return (
    byNature.find((l) => l.name.toLowerCase() === exactName.toLowerCase()) ??
    byNature.find((l) => pattern.test(l.name)) ??
    null
  );
}

export function findPayableLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(
    ledgers,
    'liability',
    'Trade Payables',
    /trade payables|sundry creditors|accounts payable/i,
  );
}

export function findInputGstLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(
    ledgers,
    'asset',
    'Input GST (Claimable)',
    /input gst|gst input/i,
  );
}

export function findTdsPayableLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(ledgers, 'liability', 'TDS Payable', /tds payable/i);
}

export function findRetentionPayableLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(ledgers, 'liability', 'Retention Payable', /retention payable/i);
}

export function findAdvanceAssetLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(
    ledgers,
    'asset',
    'Site Advances',
    /site advance|mobilisation advance|supplier advance/i,
  );
}

export function findReceivableLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(
    ledgers,
    'asset',
    'Trade Receivables',
    /trade receivables|sundry debtors|accounts receivable/i,
  );
}

export function findOutputGstLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(
    ledgers,
    'liability',
    'Output GST Payable',
    /output gst|gst output/i,
  );
}

export function findRetentionReceivableLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(
    ledgers,
    'asset',
    'Retention Receivable',
    /retention receivable/i,
  );
}

/** Find a suitable bank or cash asset ledger based on payment mode. */
export function findBankOrCashLedger(
  ledgers: readonly Ledger[],
  mode?: PaymentMode,
): Ledger | null {
  const candidates = ledgers.filter(
    (l) =>
      l.nature === 'asset' &&
      !/advance|receivable|gst|input|stock|inventory|retention|tds/i.test(l.name),
  );
  if (candidates.length === 0) return null;
  if (mode === 'cash') {
    return candidates.find((l) => /cash in hand|petty cash|\bcash\b/i.test(l.name)) ?? candidates[0]!;
  }
  return (
    candidates.find((l) => /bank|hdfc|icici|sbi|axis|kotak|current account|savings/i.test(l.name)) ??
    candidates.find((l) => /cash in hand|petty cash|\bcash\b/i.test(l.name)) ??
    candidates[0]!
  );
}

/** Find the starter or closest travel/conveyance expense ledger. */
export function findTravelExpenseLedger(ledgers: readonly Ledger[]): Ledger | null {
  const expenses = ledgers.filter((l) => l.nature === 'expense');
  if (expenses.length === 0) return null;
  return (
    expenses.find((l) => l.name.toLowerCase() === 'travel & conveyance') ??
    expenses.find((l) => /travel|conveyance|fuel|site expense|office expense/i.test(l.name)) ??
    expenses[0]!
  );
}
