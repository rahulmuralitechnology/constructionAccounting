import type { IsoDate } from './financial-year';
import { isOpeningBalanceType, type OpeningBalanceType } from './party';
import type { PaymentMode } from './payment';
import { MAX_LINE_PAISE, type VoucherType } from './voucher';

export const BANK_ACCOUNT_TYPES = ['bank', 'cash', 'petty_cash'] as const;
export type BankAccountType = (typeof BANK_ACCOUNT_TYPES)[number];

export const BANK_ACCOUNT_TYPE_LABELS: Record<BankAccountType, string> = {
  bank: 'Bank',
  cash: 'Cash',
  petty_cash: 'Petty cash',
};

export const isBankAccountType = (value: unknown): value is BankAccountType =>
  typeof value === 'string' && (BANK_ACCOUNT_TYPES as readonly string[]).includes(value);

export const bankAccountTypeLabel = (type: BankAccountType): string =>
  BANK_ACCOUNT_TYPE_LABELS[type] ?? type;

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const isValidIfsc = (ifsc: string): boolean => IFSC_PATTERN.test(ifsc);

export interface BankAccount {
  id: string;
  companyId: string;
  ledgerId: string;
  ledgerName: string;
  accountType: BankAccountType;
  name: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  notes: string;
  active: boolean;
  openingBalancePaise: number;
  currentBalancePaise: number;
  lastTransactionDate: IsoDate | null;
  createdAt: string;
  updatedAt: string;
}

export interface BankAccountInput {
  accountType: BankAccountType;
  name: string;
  ledgerId?: string | null;
  openingBalancePaise?: number;
  openingBalanceType?: OpeningBalanceType;
  openingContraLedgerId?: string | null;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
  notes?: string;
  active?: boolean;
}

export interface BankAccountUpdateInput {
  accountType: BankAccountType;
  name: string;
  openingBalancePaise?: number;
  openingBalanceType?: OpeningBalanceType;
  openingContraLedgerId?: string | null;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
  notes?: string;
  active?: boolean;
}

/** Converts a non-negative opening balance magnitude + Debit/Credit side into signed asset paise (Debit = +, Credit/OD = -). */
export function signedBankOpeningBalancePaise(
  amountPaise: number,
  type: OpeningBalanceType = 'debit',
): number {
  if (!amountPaise) return 0;
  return type === 'credit' ? -amountPaise : amountPaise;
}

export interface BankAccountSummaryTotals {
  totalBankPaise: number;
  totalCashPaise: number;
  totalPettyCashPaise: number;
  combinedCashAndBankPaise: number;
  activeCount: number;
  totalCount: number;
}

export interface BankAccountListResponse {
  accounts: BankAccount[];
  totals: BankAccountSummaryTotals;
}

export interface BankAccountTransactionInputRow {
  voucherId: string;
  lineNo: number;
  voucherDate: IsoDate;
  voucherNumber: string | null;
  voucherType: VoucherType;
  transactionKind: string;
  partyName: string;
  mode: PaymentMode | null;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  narration: string;
  debitPaise: number;
  creditPaise: number;
}

export interface BankAccountTransactionRow extends BankAccountTransactionInputRow {
  id: string;
  runningBalancePaise: number;
}

export interface BankAccountHistory {
  account: BankAccount;
  from: IsoDate | null;
  to: IsoDate | null;
  openingBalancePaise: number;
  totalDepositsPaise: number;
  totalWithdrawalsPaise: number;
  closingBalancePaise: number;
  transactions: BankAccountTransactionRow[];
}

export const BANK_ACCOUNT_AUDIT_FIELDS = {
  accountType: 'Account type',
  name: 'Account name',
  openingBalance: 'Opening balance',
  bankName: 'Bank name',
  accountNumber: 'Account number',
  ifsc: 'IFSC',
  branch: 'Branch',
  notes: 'Notes',
  active: 'Status',
} as const;

export function normalizeBankAccountInput(input: BankAccountInput): BankAccountInput {
  const isBank = input.accountType === 'bank';
  return {
    ...input,
    name: input.name.trim(),
    ledgerId: input.ledgerId ? input.ledgerId.trim() : null,
    openingContraLedgerId: input.openingContraLedgerId ? input.openingContraLedgerId.trim() : null,
    bankName: isBank ? (input.bankName ?? '').trim() : '',
    accountNumber: isBank ? (input.accountNumber ?? '').trim() : '',
    ifsc: isBank ? (input.ifsc ?? '').trim().toUpperCase() : '',
    branch: isBank ? (input.branch ?? '').trim() : '',
    notes: (input.notes ?? '').trim(),
  };
}

export function validateBankAccount(
  raw: BankAccountInput,
  _options?: { isUpdate?: boolean },
): Record<string, string> {
  void _options;
  const input = normalizeBankAccountInput(raw);
  const errors: Record<string, string> = {};

  if (!isBankAccountType(input.accountType)) {
    errors.accountType = 'Choose Bank, Cash, or Petty cash.';
  }

  if (!input.name) {
    errors.name = 'Enter the account name.';
  } else if (input.name.length > 120) {
    errors.name = 'Use at most 120 characters.';
  }

  if (input.accountType === 'bank') {
    if (!input.bankName) {
      errors.bankName = 'Enter the bank name.';
    } else if (input.bankName.length > 120) {
      errors.bankName = 'Use at most 120 characters.';
    }
    if (input.accountNumber && input.accountNumber.length > 40) {
      errors.accountNumber = 'Use at most 40 characters.';
    }
    if (input.ifsc && !isValidIfsc(input.ifsc)) {
      errors.ifsc = 'Enter a valid 11-character IFSC, e.g. HDFC0001234.';
    }
    if (input.branch && input.branch.length > 120) {
      errors.branch = 'Use at most 120 characters.';
    }
  }

  if (input.notes && input.notes.length > 500) {
    errors.notes = 'Use at most 500 characters.';
  }

  if (input.openingBalancePaise !== undefined) {
    if (
      !Number.isSafeInteger(input.openingBalancePaise) ||
      input.openingBalancePaise < 0 ||
      input.openingBalancePaise > MAX_LINE_PAISE
    ) {
      errors.openingBalancePaise = 'Enter a valid opening balance (zero or more).';
    }
  }

  if (input.openingBalanceType !== undefined && !isOpeningBalanceType(input.openingBalanceType)) {
    errors.openingBalanceType = 'Choose Debit or Credit.';
  }

  return errors;
}

export function summarizeBankAccounts(accounts: readonly BankAccount[]): BankAccountSummaryTotals {
  let totalBankPaise = 0;
  let totalCashPaise = 0;
  let totalPettyCashPaise = 0;
  let activeCount = 0;

  for (const account of accounts) {
    if (!account.active) continue;
    activeCount += 1;
    if (account.accountType === 'bank') totalBankPaise += account.currentBalancePaise;
    else if (account.accountType === 'cash') totalCashPaise += account.currentBalancePaise;
    else if (account.accountType === 'petty_cash')
      totalPettyCashPaise += account.currentBalancePaise;
  }

  return {
    totalBankPaise,
    totalCashPaise,
    totalPettyCashPaise,
    combinedCashAndBankPaise: totalBankPaise + totalCashPaise + totalPettyCashPaise,
    activeCount,
    totalCount: accounts.length,
  };
}

/** Computes running balances chronologically starting from `openingBalancePaise`. */
export function computeBankAccountHistory(params: {
  account: BankAccount;
  from: IsoDate | null;
  to: IsoDate | null;
  openingBalancePaise: number;
  rows: readonly BankAccountTransactionInputRow[];
}): BankAccountHistory {
  let running = params.openingBalancePaise;
  let totalDepositsPaise = 0;
  let totalWithdrawalsPaise = 0;

  const transactions: BankAccountTransactionRow[] = params.rows.map((row) => {
    running += row.debitPaise - row.creditPaise;
    totalDepositsPaise += row.debitPaise;
    totalWithdrawalsPaise += row.creditPaise;
    return {
      ...row,
      id: `${row.voucherId}-${row.lineNo}`,
      runningBalancePaise: running,
    };
  });

  return {
    account: params.account,
    from: params.from,
    to: params.to,
    openingBalancePaise: params.openingBalancePaise,
    totalDepositsPaise,
    totalWithdrawalsPaise,
    closingBalancePaise: running,
    transactions,
  };
}
