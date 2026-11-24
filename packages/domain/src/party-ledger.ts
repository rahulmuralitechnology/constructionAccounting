import type { LedgerNature } from './ledger';
import type { IsoDate } from './financial-year';
import type { VoucherType } from './voucher';

/** Which balance a party line affects; payables and receivables are never offset. */
export type PartyAccountSide = 'payable' | 'receivable' | 'other';

export const PARTY_SIDE_LABELS: Record<PartyAccountSide, string> = {
  payable: 'Payable',
  receivable: 'Receivable',
  other: 'Other',
};

export const partySide = (nature: LedgerNature): PartyAccountSide =>
  nature === 'liability' ? 'payable' : nature === 'asset' ? 'receivable' : 'other';

export interface PartyLedgerLine {
  voucherId: string;
  voucherNumber: string | null;
  voucherType: VoucherType;
  voucherDate: IsoDate;
  narration: string;
  lineNo: number;
  ledgerName: string;
  ledgerNature: LedgerNature;
  debitPaise: number;
  creditPaise: number;
}

export interface PartyLedgerEntry extends Omit<PartyLedgerLine, 'ledgerNature'> {
  side: PartyAccountSide;
}

export interface PartyLedger {
  /** What the company owes the party: credits less debits on liability ledgers. */
  payablePaise: number;
  /** What the party owes the company: debits less credits on asset ledgers. */
  receivablePaise: number;
  entries: PartyLedgerEntry[];
}

export function buildPartyLedger(lines: PartyLedgerLine[]): PartyLedger {
  let payablePaise = 0;
  let receivablePaise = 0;
  const entries = [...lines]
    .sort(
      (a, b) =>
        a.voucherDate.localeCompare(b.voucherDate) ||
        (a.voucherNumber ?? '').localeCompare(b.voucherNumber ?? '') ||
        a.lineNo - b.lineNo,
    )
    .map(({ ledgerNature, ...line }) => {
      const side = partySide(ledgerNature);
      if (side === 'payable') payablePaise += line.creditPaise - line.debitPaise;
      if (side === 'receivable') receivablePaise += line.debitPaise - line.creditPaise;
      return { ...line, side };
    });
  return { payablePaise, receivablePaise, entries };
}
