import {
  defaultEmployeePayableLedger,
  partyTypeLabel,
  type BankAccount,
  type Bill,
  type Ledger,
  type LedgerGroup,
  type Party,
  type PaymentMode,
} from '@ledgerworks/domain';

export const NO_CASH_BANK_LEDGER_TEXT =
  'No cash or bank ledgers found — add one in Banking or Chart of Accounts';
export const NO_INPUT_GST_LEDGER_TEXT =
  'No Input GST asset ledger found — create one in Chart of Accounts';
export const NO_RECEIVABLE_LEDGER_TEXT =
  'No receivable asset ledger found — create one in Chart of Accounts';
export const NO_RETENTION_RECEIVABLE_LEDGER_TEXT =
  'No retention receivable ledger found — create one in Chart of Accounts';
export const NO_ADVANCE_ASSET_LEDGER_TEXT =
  'No advance asset ledger found — create one in Chart of Accounts';

const CASH_BANK_GROUPS = new Set(['bank accounts', 'cash-in-hand']);
const CASH_GROUP_NAME_PATTERN =
  /\b(cash-in-hand|cash\s+in\s+hand|petty\s*cash|imprest|cash\s+accounts?|\bcash\b)\b/i;
const CASH_GROUP_EXCLUDE_PATTERN = /discount|sales|purchase|expense/i;
const PETTY_CASH_PATTERN = /petty\s*cash|imprest/i;
const BANK_GROUP_NAME_PATTERN = /\b(bank|overdraft|bank\s*od|bank\s*occ)\b/i;
const BANK_GROUP_EXCLUDE_PATTERN = /charge|fee|interest|expense/i;
const NON_CASH_BANK_GROUPS = new Set([
  'sundry debtors',
  'gst input credit',
  'tds receivable',
  'retention receivable',
  'deposits and advances',
  'stock-in-hand',
  'unbilled work',
  'fixed assets',
  'capital work-in-progress',
]);
const NON_CASH_BANK_ASSET_PATTERN =
  /advance|receivable|debtor|\bgst\b|cgst|sgst|igst|input\s*tax|tax\s*credit|\bitc\b|retention|\btds\b|stock|inventory|unbilled|prepay|security\s*deposit|due\s+from|inter-?company|fixed\s+asset|work-in-progress|\bcwip\b/i;

type GroupLike = Pick<LedgerGroup, 'id' | 'name'> & { parentId?: string | null };

function classifyGroupHierarchy(
  groupId: string,
  groups?: readonly GroupLike[],
): 'petty_cash' | 'cash' | 'bank' | 'non_cash_bank' | null {
  if (!groups || groups.length === 0) return null;
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const visited = new Set<string>();
  let currentId: string | null | undefined = groupId;
  let matchedCash = false;
  let matchedBank = false;

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const group = groupById.get(currentId);
    if (!group) break;
    const lower = group.name.toLowerCase();
    if (NON_CASH_BANK_GROUPS.has(lower)) return 'non_cash_bank';
    if (PETTY_CASH_PATTERN.test(group.name) && !CASH_GROUP_EXCLUDE_PATTERN.test(group.name)) {
      return 'petty_cash';
    }
    if (
      lower === 'cash-in-hand' ||
      (CASH_GROUP_NAME_PATTERN.test(group.name) && !CASH_GROUP_EXCLUDE_PATTERN.test(group.name))
    ) {
      matchedCash = true;
    } else if (
      lower === 'bank accounts' ||
      (BANK_GROUP_NAME_PATTERN.test(group.name) && !BANK_GROUP_EXCLUDE_PATTERN.test(group.name))
    ) {
      matchedBank = true;
    }
    currentId = group.parentId;
  }

  if (matchedCash) return 'cash';
  if (matchedBank) return 'bank';
  return null;
}

export function isCashOrBankLedger(
  ledger: Pick<Ledger, 'name' | 'nature' | 'groupId'>,
  groups?: readonly GroupLike[],
): boolean {
  if (ledger.nature !== 'asset') return false;
  if (groups && groups.length > 0) {
    const hierarchy = classifyGroupHierarchy(ledger.groupId, groups);
    if (hierarchy === 'petty_cash' || hierarchy === 'cash' || hierarchy === 'bank') return true;
    if (hierarchy === 'non_cash_bank') return false;
    const group = groups.find((g) => g.id === ledger.groupId);
    if (group && CASH_BANK_GROUPS.has(group.name.toLowerCase())) return true;
  }
  return !NON_CASH_BANK_ASSET_PATTERN.test(ledger.name);
}

export function filterCashAndBankLedgers(
  ledgers: readonly Ledger[],
  groups?: readonly GroupLike[],
): Ledger[] {
  return ledgers.filter((l) => isCashOrBankLedger(l, groups));
}

export interface CashOrBankAccountOption {
  ledgerId: string;
  label: string;
  category: 'bank' | 'cash';
  accountType?: BankAccount['accountType'];
  fromBankAccount: boolean;
}

export interface CategorizedCashBankOption {
  ledgerId: string;
  label: string;
  category: 'petty_cash' | 'cash' | 'bank';
  accountType?: BankAccount['accountType'];
  fromBankAccount: boolean;
}

const CASH_LEDGER_NAME_PATTERN = /petty\s*cash|cash\s+in\s+hand|imprest|\bcash\b/i;
const BANK_LEDGER_NAME_PATTERN =
  /\b(bank|hdfc|icici|sbi|axis|kotak|idbi|kgb|federal|canara|bob|pnb|union|indian|current\s*account|savings|od|overdraft|cc\s*account)\b/i;

function classifyCashBankCategory({
  ledger,
  ledgerGroups,
}: {
  ledger: Pick<Ledger, 'name' | 'groupId'>;
  ledgerGroups?: readonly GroupLike[];
}): 'petty_cash' | 'cash' | 'bank' | 'unknown' {
  const hierarchy = classifyGroupHierarchy(ledger.groupId, ledgerGroups);
  if (PETTY_CASH_PATTERN.test(ledger.name) || hierarchy === 'petty_cash') {
    return 'petty_cash';
  }
  if (hierarchy === 'cash') return 'cash';
  if (hierarchy === 'bank') return 'bank';
  if (CASH_LEDGER_NAME_PATTERN.test(ledger.name)) return 'cash';
  if (BANK_LEDGER_NAME_PATTERN.test(ledger.name)) return 'bank';
  return 'unknown';
}

/**
 * Dynamically lists all active cash, petty cash, and bank accounts (plus `includeLedgerId`
 * if inactive), classifying unlinked ledgers by walking the entire `ledgerGroups` parent chain.
 * Never cross-contaminates bank accounts into cash or vice versa.
 */
export function listCategorizedCashAndBankOptions({
  ledgers,
  ledgerGroups,
  bankAccounts,
  includeLedgerId,
}: {
  ledgers: readonly Ledger[];
  ledgerGroups?: readonly GroupLike[];
  bankAccounts?: readonly BankAccount[];
  includeLedgerId?: string | null;
}): CategorizedCashBankOption[] {
  const bankByLedgerId = new Map<string, BankAccount>();
  for (const account of bankAccounts ?? []) {
    bankByLedgerId.set(account.ledgerId, account);
  }

  const registered: CategorizedCashBankOption[] = [];
  const unlinked: CategorizedCashBankOption[] = [];
  const seenLedgerIds = new Set<string>();

  for (const account of bankAccounts ?? []) {
    if (!account.active && account.ledgerId !== includeLedgerId) continue;
    if (seenLedgerIds.has(account.ledgerId)) continue;
    seenLedgerIds.add(account.ledgerId);
    registered.push({
      ledgerId: account.ledgerId,
      label: account.name,
      category:
        account.accountType === 'petty_cash'
          ? 'petty_cash'
          : account.accountType === 'cash'
            ? 'cash'
            : 'bank',
      accountType: account.accountType,
      fromBankAccount: true,
    });
  }

  for (const ledger of ledgers) {
    if (bankByLedgerId.has(ledger.id)) continue;
    if (seenLedgerIds.has(ledger.id)) continue;
    if (!isCashOrBankLedger(ledger, ledgerGroups)) continue;
    seenLedgerIds.add(ledger.id);

    const rawCategory = classifyCashBankCategory({ ledger, ledgerGroups });
    unlinked.push({
      ledgerId: ledger.id,
      label: ledger.name,
      category: rawCategory === 'unknown' ? 'bank' : rawCategory,
      fromBankAccount: false,
    });
  }

  const byLabel = (a: CategorizedCashBankOption, b: CategorizedCashBankOption) =>
    a.label.localeCompare(b.label);
  registered.sort(byLabel);
  unlinked.sort(byLabel);
  return [...registered, ...unlinked];
}

/**
 * Returns mode-filtered cash/bank account options for payment and receipt pickers.
 * Prefers registered Cash & Bank accounts (`bankAccounts`) and deduplicates by `ledgerId`.
 * Excludes inactive registered accounts unless explicitly preserved via `includeLedgerId`.
 */
export function cashOrBankOptionsForMode({
  mode,
  ledgers,
  ledgerGroups,
  bankAccounts,
  includeLedgerId,
}: {
  mode: PaymentMode;
  ledgers: readonly Ledger[];
  ledgerGroups?: readonly GroupLike[];
  bankAccounts?: readonly BankAccount[];
  includeLedgerId?: string | null;
}): CashOrBankAccountOption[] {
  const allCandidates = listCategorizedCashAndBankOptions({
    ledgers,
    ledgerGroups,
    bankAccounts,
  });

  const filtered =
    mode === 'cash'
      ? allCandidates.filter((item) => item.category === 'cash' || item.category === 'petty_cash')
      : mode === 'other'
        ? allCandidates
        : allCandidates.filter((item) => item.category === 'bank');

  const chosen = filtered.length > 0 ? filtered : allCandidates;
  const result: CashOrBankAccountOption[] = chosen.map((item) => ({
    ledgerId: item.ledgerId,
    label: item.label,
    category: item.category === 'bank' ? 'bank' : 'cash',
    accountType: item.accountType,
    fromBankAccount: item.fromBankAccount,
  }));

  if (includeLedgerId && !result.some((item) => item.ledgerId === includeLedgerId)) {
    const bankMatch = (bankAccounts ?? []).find((a) => a.ledgerId === includeLedgerId);
    if (bankMatch) {
      result.push({
        ledgerId: bankMatch.ledgerId,
        label: bankMatch.name,
        category: bankMatch.accountType === 'bank' ? 'bank' : 'cash',
        accountType: bankMatch.accountType,
        fromBankAccount: true,
      });
    } else {
      const ledgerMatch = ledgers.find((l) => l.id === includeLedgerId);
      if (ledgerMatch) {
        const rawCategory = classifyCashBankCategory({ ledger: ledgerMatch, ledgerGroups });
        result.push({
          ledgerId: ledgerMatch.id,
          label: ledgerMatch.name,
          category: rawCategory === 'cash' || rawCategory === 'petty_cash' ? 'cash' : 'bank',
          fromBankAccount: false,
        });
      }
    }
  }

  return result;
}

export function cashOrBankHelperText(mode: PaymentMode, direction: 'in' | 'out'): string {
  if (mode === 'cash') {
    return direction === 'in'
      ? 'Choose which cash or petty cash account received this money.'
      : 'Choose which cash or petty cash account you paid from.';
  }
  if (mode === 'other') {
    return direction === 'in'
      ? 'Choose which cash or bank account received this money.'
      : 'Choose which cash or bank account you paid from.';
  }
  return direction === 'in'
    ? 'Choose which bank account received this money.'
    : 'Choose which bank account you paid from.';
}

export function filterInputGstLedgers(ledgers: readonly Ledger[]): Ledger[] {
  return ledgers.filter(
    (l) =>
      l.nature === 'asset' &&
      /\bgst\b|cgst|sgst|igst|input\s*tax|tax\s*credit|\bitc\b|vat|cess/i.test(l.name),
  );
}

export function filterReceivableLedgers(ledgers: readonly Ledger[]): Ledger[] {
  return ledgers.filter(
    (l) =>
      l.nature === 'asset' &&
      /receivable|debtor|\bar\b/i.test(l.name) &&
      !/retention|\btds\b|\bgst\b|input\s*tax|advance/i.test(l.name),
  );
}

export function filterRetentionReceivableLedgers(ledgers: readonly Ledger[]): Ledger[] {
  return ledgers.filter((l) => l.nature === 'asset' && /retention/i.test(l.name));
}

export function filterAdvanceAssetLedgers(ledgers: readonly Ledger[]): Ledger[] {
  return ledgers.filter(
    (l) =>
      l.nature === 'asset' &&
      /advance|staff\s+loan|loan\s+to\s+(?:staff|employee)|mobilisation/i.test(l.name),
  );
}

export function filterIntercompanyReceivableLedgers(ledgers: readonly Ledger[]): Ledger[] {
  return ledgers.filter(
    (l) =>
      l.nature === 'asset' &&
      !/\b(bank|cash|petty|imprest|hdfc|icici|sbi|axis|kotak|current\s*account|savings)\b/i.test(
        l.name,
      ) &&
      !/\bgst\b|cgst|sgst|igst|input\s*tax|tax\s*credit|\bitc\b|\btds\b|retention|sundry\s+debtor|trade\s+receivable|site\s+advance|employee\s+advance|supplier\s+advance/i.test(
        l.name,
      ),
  );
}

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
  return findByExactOrPattern(ledgers, 'asset', 'Input GST (Claimable)', /input gst|gst input/i);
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
  return findByExactOrPattern(ledgers, 'liability', 'Output GST Payable', /output gst|gst output/i);
}

export function findRetentionReceivableLedger(ledgers: readonly Ledger[]): Ledger | null {
  return findByExactOrPattern(ledgers, 'asset', 'Retention Receivable', /retention receivable/i);
}

/** Find a suitable bank or cash asset ledger based on payment mode. */
export function findBankOrCashLedger(
  ledgers: readonly Ledger[],
  mode?: PaymentMode,
): Ledger | null {
  const candidates = filterCashAndBankLedgers(ledgers);
  if (candidates.length === 0) return null;
  if (mode === 'cash') {
    return (
      candidates.find((l) => /cash in hand|petty cash|\bcash\b/i.test(l.name)) ?? candidates[0]!
    );
  }
  return (
    candidates.find((l) =>
      /bank|hdfc|icici|sbi|axis|kotak|current account|savings/i.test(l.name),
    ) ??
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

/**
 * Resolve a cash or bank ledger matching the payment mode, seeding starter defaults via
 * `ensureLedgers` if the company does not have one yet.
 */
export async function resolveCashOrBankLedger(
  ledgers: readonly Ledger[],
  mode: PaymentMode,
  ensureLedgers: () => Promise<Ledger[]>,
  excludeLedgerId?: string,
): Promise<{ ledger: Ledger | null; ledgers: readonly Ledger[] }> {
  const pick = (list: readonly Ledger[]) => {
    const candidates = filterCashAndBankLedgers(list).filter((l) => l.id !== excludeLedgerId);
    return findBankOrCashLedger(candidates, mode);
  };
  const direct = pick(ledgers);
  if (direct) return { ledger: direct, ledgers };
  const refreshed = await ensureLedgers();
  return { ledger: pick(refreshed), ledgers: refreshed };
}

/**
 * Resolve the customer receivable ledger (preferring `preferredLedgerId`), seeding starter
 * defaults via `ensureLedgers` if needed.
 */
export async function resolveReceivableLedger(
  ledgers: readonly Ledger[],
  preferredLedgerId: string | null | undefined,
  ensureLedgers: () => Promise<Ledger[]>,
): Promise<{ ledger: Ledger | null; ledgers: readonly Ledger[] }> {
  const pick = (list: readonly Ledger[]) => {
    if (preferredLedgerId) {
      const matched = list.find((l) => l.id === preferredLedgerId);
      if (matched) return matched;
    }
    return findReceivableLedger(list);
  };
  const direct = pick(ledgers);
  if (direct) return { ledger: direct, ledgers };
  const refreshed = await ensureLedgers();
  return { ledger: pick(refreshed), ledgers: refreshed };
}

/**
 * Resolve an employee/site advance asset ledger (excluding `excludeLedgerId`), seeding starter
 * defaults via `ensureLedgers` if needed.
 */
export async function resolveAdvanceAssetLedger(
  ledgers: readonly Ledger[],
  ensureLedgers: () => Promise<Ledger[]>,
  excludeLedgerId?: string,
): Promise<{ ledger: Ledger | null; ledgers: readonly Ledger[] }> {
  const pick = (list: readonly Ledger[]) => {
    const eligible = list.filter((l) => l.nature === 'asset' && l.id !== excludeLedgerId);
    return (
      eligible.find((l) => /employee\s+advance|staff\s+advance/i.test(l.name)) ??
      findAdvanceAssetLedger(eligible)
    );
  };
  const direct = pick(ledgers);
  if (direct) return { ledger: direct, ledgers };
  const refreshed = await ensureLedgers();
  return { ledger: pick(refreshed), ledgers: refreshed };
}

export interface ResolvedBillPostingLedgers {
  payable: Ledger | null;
  tax: Ledger | null;
  tds: Ledger | null;
  retention: Ledger | null;
  advance: Ledger | null;
  missingFields: string[];
  complete: boolean;
  missingStarterBacked: boolean;
}

/**
 * Resolves required posting ledgers for a purchase bill from `ledgers` using starter/pattern
 * helpers. Manual deductions (recoveries and other deductions) have no starter default ledger and
 * always require fallback selection.
 */
export function resolveBillPostingLedgers(
  bill: Pick<Bill, 'taxPaise' | 'tdsPaise' | 'deductions'>,
  ledgers: readonly Ledger[],
): ResolvedBillPostingLedgers {
  const needsTax = bill.taxPaise > 0;
  const needsTds = bill.tdsPaise > 0;
  const needsRetention = (bill.deductions?.retentionPaise ?? 0) > 0;
  const needsAdvance = (bill.deductions?.advanceRecoveryPaise ?? 0) > 0;
  const needsRecovery = (bill.deductions?.recoveryPaise ?? 0) > 0;
  const needsOtherDeduction = (bill.deductions?.otherDeductionPaise ?? 0) > 0;

  const payable = findPayableLedger(ledgers);
  const tax = needsTax ? findInputGstLedger(ledgers) : null;
  const tds = needsTds ? findTdsPayableLedger(ledgers) : null;
  const retention = needsRetention ? findRetentionPayableLedger(ledgers) : null;
  const advance = needsAdvance ? findAdvanceAssetLedger(ledgers) : null;

  const missingStarterFields: string[] = [];
  if (!payable) missingStarterFields.push('payableLedgerId');
  if (needsTax && !tax) missingStarterFields.push('taxLedgerId');
  if (needsTds && !tds) missingStarterFields.push('tdsLedgerId');
  if (needsRetention && !retention) missingStarterFields.push('retentionLedgerId');
  if (needsAdvance && !advance) missingStarterFields.push('advanceLedgerId');

  const missingFields = [...missingStarterFields];
  if (needsRecovery) missingFields.push('recoveryLedgerId');
  if (needsOtherDeduction) missingFields.push('otherDeductionLedgerId');

  return {
    payable,
    tax,
    tds,
    retention,
    advance,
    missingFields,
    complete: missingFields.length === 0,
    missingStarterBacked: missingStarterFields.length > 0,
  };
}

export interface GuidedAccountOption {
  ledger: Ledger;
  group: string;
  badge: string;
}

export interface GuidedAccountSuggestions {
  defaultLedger: Ledger | null;
  recommended: Ledger[];
  other: Ledger[];
  options: GuidedAccountOption[];
  defaultReason: string | null;
  defaultLedgerGroupName: string;
}

/** User-facing badge text for a ledger option in Guided Payment / Receipt pickers. */
export function ledgerRoleBadge(ledger: Pick<Ledger, 'name' | 'nature'>): string {
  switch (ledger.nature) {
    case 'liability':
      return /client.*advance|advance.*from.*client/i.test(ledger.name)
        ? 'Client Advance'
        : 'Payable';
    case 'asset':
      if (/advance|staff\s+loan/i.test(ledger.name)) return 'Advance';
      if (/receivable|debtor|\bar\b/i.test(ledger.name)) return 'Receivable';
      return 'Asset';
    case 'expense':
      return 'Expense';
    case 'income':
      return 'Income';
    case 'equity':
      return 'Equity';
  }
}

function deduplicateLedgers(items: readonly (Ledger | null | undefined)[]): Ledger[] {
  const seen = new Set<string>();
  const result: Ledger[] = [];
  for (const item of items) {
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

function ledgersInGroupNames(
  ledgers: readonly Ledger[],
  ledgerGroups: readonly Pick<LedgerGroup, 'id' | 'name'>[] | undefined,
  names: readonly string[],
): Ledger[] {
  if (!ledgerGroups || ledgerGroups.length === 0) return [];
  const targets = new Set(names.map((n) => n.toLowerCase()));
  const matchingGroupIds = new Set(
    ledgerGroups.filter((g) => targets.has(g.name.toLowerCase())).map((g) => g.id),
  );
  return ledgers.filter((l) => matchingGroupIds.has(l.groupId));
}

function findPartyNamedLedgers(
  ledgers: readonly Ledger[],
  partyName: string,
  ledgerGroups?: readonly Pick<LedgerGroup, 'id' | 'name'>[],
): Ledger[] {
  const needle = partyName.trim().toLowerCase();
  if (needle.length < 3) return [];
  return ledgers.filter(
    (l) => !isCashOrBankLedger(l, ledgerGroups) && l.name.toLowerCase().includes(needle),
  );
}

/**
 * Resolves the smart default and prioritized account suggestions for Guided Payment / Receipt
 * based on the selected Contact type (and optional party-named ledgers).
 */
export function resolveGuidedAccountSuggestions({
  voucherType,
  party,
  ledgers,
  ledgerGroups,
}: {
  voucherType: 'payment' | 'receipt';
  party: Pick<Party, 'type' | 'name'> | null;
  ledgers: readonly Ledger[];
  ledgerGroups?: readonly Pick<LedgerGroup, 'id' | 'name'>[];
}): GuidedAccountSuggestions {
  if (!party) {
    const all = [...ledgers];
    return {
      defaultLedger: null,
      recommended: [],
      other: all,
      options: all.map((ledger) => ({
        ledger,
        group: 'All accounts',
        badge: ledgerRoleBadge(ledger),
      })),
      defaultReason: null,
      defaultLedgerGroupName: voucherType === 'payment' ? 'Sundry Creditors' : 'Sundry Debtors',
    };
  }

  const partyNamed = findPartyNamedLedgers(ledgers, party.name, ledgerGroups);
  const partyNamedLiability = partyNamed.find((l) => l.nature === 'liability') ?? null;
  const partyNamedAsset = partyNamed.find((l) => l.nature === 'asset') ?? null;
  const sundryCreditors = ledgersInGroupNames(ledgers, ledgerGroups, ['Sundry Creditors']);
  const sundryDebtors = ledgersInGroupNames(ledgers, ledgerGroups, ['Sundry Debtors']);
  const clientAdvanceGroupLedgers = ledgersInGroupNames(ledgers, ledgerGroups, [
    'Advances from Clients',
  ]);
  const employeeCostGroupLedgers = ledgersInGroupNames(ledgers, ledgerGroups, ['Employee Costs']);

  const payableLedger = findPayableLedger(ledgers);
  const retentionPayable = findRetentionPayableLedger(ledgers);
  const receivableLedgers = filterReceivableLedgers(ledgers);
  const receivableLedger = findReceivableLedger(ledgers);
  const retentionReceivable = findRetentionReceivableLedger(ledgers);
  const advanceLedgers = filterAdvanceAssetLedgers(ledgers);
  const advanceLedger = findAdvanceAssetLedger(ledgers);

  const clientAdvanceLiability =
    ledgers.find(
      (l) =>
        l.nature === 'liability' &&
        /client.*advance|customer.*advance|advance.*from.*client/i.test(l.name),
    ) ??
    clientAdvanceGroupLedgers.find((l) => l.nature === 'liability') ??
    null;

  const labourPayable =
    ledgers.find(
      (l) => l.nature === 'liability' && /labour.*payable|wages.*payable|worker.*payable/i.test(l.name),
    ) ?? null;
  const subcontractorPayable =
    ledgers.find(
      (l) =>
        l.nature === 'liability' && /subcontract.*payable|contractor.*payable/i.test(l.name),
    ) ?? null;
  const supplierPayable =
    ledgers.find(
      (l) => l.nature === 'liability' && /supplier.*payable|vendor.*payable/i.test(l.name),
    ) ?? null;
  const employeePayable =
    defaultEmployeePayableLedger(ledgers) ??
    ledgers.find(
      (l) =>
        l.nature === 'liability' && /salary.*payable|wages.*payable|payroll.*payable/i.test(l.name),
    ) ??
    null;
  const employeeAdvance =
    advanceLedgers.find((l) => /employee\s+advance|staff\s+advance|staff\s+loan/i.test(l.name)) ??
    advanceLedger;

  const labourExpenses = ledgers.filter(
    (l) => l.nature === 'expense' && (l.costCategory === 'labour' || /labour/i.test(l.name)),
  );
  const subcontractExpenses = ledgers.filter(
    (l) =>
      l.nature === 'expense' && (l.costCategory === 'subcontractor' || /subcontract/i.test(l.name)),
  );
  const materialEquipmentExpenses = ledgers.filter(
    (l) =>
      l.nature === 'expense' &&
      (l.costCategory === 'material' ||
        l.costCategory === 'equipment' ||
        /material|equipment/i.test(l.name)),
  );
  const employeeExpenses = deduplicateLedgers([
    ...ledgers.filter(
      (l) =>
        l.nature === 'expense' &&
        (l.costCategory === 'travel' || /salary|wages|staff|employee/i.test(l.name)),
    ),
    ...employeeCostGroupLedgers.filter((l) => l.nature === 'expense'),
  ]);
  const generalExpenses = ledgers.filter(
    (l) =>
      l.nature === 'expense' &&
      /general\s+site\s+expense|office\s*&?\s*admin|administrative\s+expense|site\s+expense/i.test(
        l.name,
      ),
  );
  const incomeLedgers = ledgers.filter((l) => l.nature === 'income');
  const orderedIncome = deduplicateLedgers([
    ...incomeLedgers.filter((l) => /contract\s+billing|contract\s+revenue/i.test(l.name)),
    ...incomeLedgers.filter((l) => /other\s+income/i.test(l.name)),
    ...incomeLedgers,
  ]);
  const otherIncomeFirst = deduplicateLedgers([
    ...incomeLedgers.filter((l) => /other\s+income/i.test(l.name)),
    ...incomeLedgers,
  ]);

  let defaultLedger: Ledger | null = null;
  let recommended: Ledger[] = [];
  let defaultReason: string | null = null;
  let defaultLedgerGroupName = voucherType === 'payment' ? 'Sundry Creditors' : 'Sundry Debtors';

  if (voucherType === 'payment') {
    switch (party.type) {
      case 'labour_contractor': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          labourPayable,
          payableLedger,
          ...sundryCreditors,
          retentionPayable,
          ...labourExpenses,
          ...advanceLedgers,
        ]);
        defaultLedger =
          partyNamedLiability ??
          labourPayable ??
          payableLedger ??
          sundryCreditors.find((l) => l.nature === 'liability') ??
          labourExpenses[0] ??
          ledgers.find((l) => !isCashOrBankLedger(l, ledgerGroups) && (l.nature === 'liability' || l.nature === 'expense')) ??
          null;
        defaultReason = 'Payable';
        defaultLedgerGroupName = 'Sundry Creditors';
        break;
      }
      case 'subcontractor': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          subcontractorPayable,
          payableLedger,
          retentionPayable,
          ...sundryCreditors,
          ...subcontractExpenses,
          ...advanceLedgers,
        ]);
        defaultLedger =
          partyNamedLiability ??
          subcontractorPayable ??
          payableLedger ??
          sundryCreditors.find((l) => l.nature === 'liability') ??
          subcontractExpenses[0] ??
          null;
        defaultReason = 'Payable';
        defaultLedgerGroupName = 'Sundry Creditors';
        break;
      }
      case 'supplier': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          supplierPayable,
          payableLedger,
          retentionPayable,
          ...sundryCreditors,
          ...materialEquipmentExpenses,
          ...advanceLedgers,
        ]);
        defaultLedger =
          partyNamedLiability ??
          supplierPayable ??
          payableLedger ??
          sundryCreditors.find((l) => l.nature === 'liability') ??
          materialEquipmentExpenses[0] ??
          null;
        defaultReason = 'Payable';
        defaultLedgerGroupName = 'Sundry Creditors';
        break;
      }
      case 'employee': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          employeePayable,
          payableLedger,
          ...sundryCreditors,
          employeeAdvance,
          ...advanceLedgers,
          ...employeeExpenses,
        ]);
        defaultLedger =
          partyNamedLiability ??
          employeePayable ??
          payableLedger ??
          employeeAdvance ??
          employeeExpenses[0] ??
          null;
        defaultReason = 'Payable';
        defaultLedgerGroupName = 'Sundry Creditors';
        break;
      }
      case 'customer': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          clientAdvanceLiability,
          ...clientAdvanceGroupLedgers,
          receivableLedger,
          retentionReceivable,
          ...sundryDebtors,
          payableLedger,
        ]);
        defaultLedger =
          partyNamedLiability ??
          partyNamedAsset ??
          clientAdvanceLiability ??
          receivableLedger ??
          payableLedger ??
          null;
        defaultReason = 'Client advance / refund';
        defaultLedgerGroupName = 'Advances from Clients';
        break;
      }
      case 'other': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          payableLedger,
          ...sundryCreditors,
          ...generalExpenses,
          ...advanceLedgers,
        ]);
        defaultLedger =
          partyNamedLiability ?? payableLedger ?? generalExpenses[0] ?? null;
        defaultReason = 'Payable';
        defaultLedgerGroupName = 'Sundry Creditors';
        break;
      }
    }
  } else {
    switch (party.type) {
      case 'customer': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          receivableLedger,
          retentionReceivable,
          ...receivableLedgers,
          ...sundryDebtors,
          clientAdvanceLiability,
          ...clientAdvanceGroupLedgers,
          ...orderedIncome,
        ]);
        defaultLedger =
          partyNamedAsset ??
          receivableLedger ??
          clientAdvanceLiability ??
          orderedIncome[0] ??
          null;
        defaultReason = 'Receivable';
        defaultLedgerGroupName = 'Sundry Debtors';
        break;
      }
      case 'labour_contractor':
      case 'subcontractor':
      case 'supplier': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          ...advanceLedgers,
          payableLedger,
          retentionPayable,
          receivableLedger,
          ...otherIncomeFirst,
        ]);
        defaultLedger =
          partyNamedAsset ??
          partyNamedLiability ??
          advanceLedger ??
          payableLedger ??
          receivableLedger ??
          null;
        defaultReason = 'Advance recovery / Payable refund';
        defaultLedgerGroupName = 'Deposits and Advances';
        break;
      }
      case 'employee': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          employeeAdvance,
          ...advanceLedgers,
          employeePayable,
          payableLedger,
          receivableLedger,
          ...otherIncomeFirst,
        ]);
        defaultLedger =
          partyNamedAsset ??
          employeeAdvance ??
          advanceLedger ??
          receivableLedger ??
          otherIncomeFirst[0] ??
          null;
        defaultReason = 'Advance recovery';
        defaultLedgerGroupName = 'Deposits and Advances';
        break;
      }
      case 'other': {
        recommended = deduplicateLedgers([
          ...partyNamed,
          receivableLedger,
          ...otherIncomeFirst,
          advanceLedger,
          payableLedger,
        ]);
        defaultLedger =
          partyNamedAsset ?? receivableLedger ?? otherIncomeFirst[0] ?? null;
        defaultReason = 'Receivable';
        defaultLedgerGroupName = 'Sundry Debtors';
        break;
      }
    }
  }

  const recommendedIds = new Set(recommended.map((l) => l.id));
  const other = ledgers.filter((l) => !recommendedIds.has(l.id));
  const recommendedGroup = `Recommended for ${partyTypeLabel(party.type)}`;
  const options: GuidedAccountOption[] = [
    ...recommended.map((ledger) => ({
      ledger,
      group: recommendedGroup,
      badge: ledgerRoleBadge(ledger),
    })),
    ...other.map((ledger) => ({
      ledger,
      group: recommended.length > 0 ? 'All other accounts' : 'All accounts',
      badge: ledgerRoleBadge(ledger),
    })),
  ];

  return {
    defaultLedger,
    recommended,
    other,
    options,
    defaultReason,
    defaultLedgerGroupName,
  };
}
