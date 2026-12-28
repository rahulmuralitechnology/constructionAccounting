import type { IsoDate } from './financial-year';
import { isPaymentMode, type PaymentMode } from './payment';
import { MAX_LINE_PAISE, type VoucherLineInput } from './voucher';

export const TRANSFER_PAYMENT_MODES: readonly PaymentMode[] = [
  'bank_transfer',
  'cheque',
  'cash',
  'other',
];

export interface AccountTransfer {
  id: string;
  companyId: string;
  transferNumber: string;
  transferDate: IsoDate;
  fromAccountId: string;
  fromAccountName: string;
  fromLedgerId: string;
  toAccountId: string;
  toAccountName: string;
  toLedgerId: string;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  narration: string;
  voucher: { id: string; number: string | null };
  warnings?: string[];
  createdAt: string;
}

export interface AccountTransferInput {
  transferDate: IsoDate;
  fromAccountId: string;
  toAccountId: string;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  bankReference?: string;
  chequeDate?: IsoDate | null;
  narration?: string;
}

export const formatTransferNumber = (sequence: number): string =>
  `TRF-${String(sequence).padStart(5, '0')}`;

export function nextTransferNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^TRF-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatTransferNumber(highest + 1);
}

export function transferReferenceLabel(mode: PaymentMode): string {
  return mode === 'cheque' ? 'Cheque number' : 'Reference';
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d;
}

export function normalizeAccountTransferInput(input: AccountTransferInput): AccountTransferInput {
  return {
    ...input,
    transferDate: input.transferDate.trim(),
    fromAccountId: input.fromAccountId.trim(),
    toAccountId: input.toAccountId.trim(),
    mode: input.mode,
    reference: input.reference.trim(),
    bankReference: (input.bankReference ?? '').trim(),
    chequeDate:
      input.mode === 'cheque' && input.chequeDate?.trim() ? input.chequeDate.trim() : null,
    narration: (input.narration ?? '').trim(),
  };
}

export function validateAccountTransfer(raw: AccountTransferInput): Record<string, string> {
  const input = normalizeAccountTransferInput(raw);
  const errors: Record<string, string> = {};

  if (!isValidIsoDate(input.transferDate)) {
    errors.transferDate = 'Enter the transfer date.';
  }
  if (!input.fromAccountId) {
    errors.fromAccountId = 'Choose the account to transfer from.';
  }
  if (!input.toAccountId) {
    errors.toAccountId = 'Choose the account to transfer to.';
  } else if (input.fromAccountId && input.fromAccountId === input.toAccountId) {
    errors.toAccountId = 'Destination account must be different from the source account.';
  }
  if (
    !Number.isSafeInteger(input.amountPaise) ||
    input.amountPaise <= 0 ||
    input.amountPaise > MAX_LINE_PAISE
  ) {
    errors.amountPaise = 'Enter a transfer amount greater than zero.';
  }
  if (!isPaymentMode(input.mode)) {
    errors.mode = 'Choose the transfer mode.';
  }
  if (!input.reference) {
    errors.reference =
      input.mode === 'cheque' ? 'Enter the cheque number.' : 'Enter a transfer reference.';
  } else if (input.reference.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }
  if ((input.bankReference ?? '').length > 100) {
    errors.bankReference = 'Use at most 100 characters.';
  }
  const rawChequeDate = raw.chequeDate?.trim() || null;
  if (rawChequeDate && !isValidIsoDate(rawChequeDate)) {
    errors.chequeDate = 'Enter a valid cheque date.';
  }
  if ((input.narration ?? '').length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }

  return errors;
}

/**
 * Balanced double-entry voucher lines for an account transfer:
 * - Line 1: Debit destination account ledger (`toLedgerId`)
 * - Line 2: Credit source account ledger (`fromLedgerId`)
 */
export function accountTransferPostingLines(input: {
  fromLedgerId: string;
  toLedgerId: string;
  amountPaise: number;
}): VoucherLineInput[] {
  return [
    {
      ledgerId: input.toLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
      dimensions: {},
      partyId: null,
    },
    {
      ledgerId: input.fromLedgerId,
      debitPaise: 0,
      creditPaise: input.amountPaise,
      dimensions: {},
      partyId: null,
    },
  ];
}

export function accountTransferNarration(input: {
  transferNumber: string;
  fromAccountName: string;
  toAccountName: string;
  reference: string;
  narration?: string;
}): string {
  const custom = (input.narration ?? '').trim();
  if (custom) return custom;
  return `Transfer ${input.transferNumber}: ${input.fromAccountName} to ${input.toAccountName} (${input.reference})`;
}
