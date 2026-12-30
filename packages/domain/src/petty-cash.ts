import { validateBillableFields, type BillableStatus } from './billable';
import type { IsoDate } from './financial-year';
import type { Ledger, LedgerNature } from './ledger';
import { formatPaise } from './money';
import type { Party, PartyType } from './party';
import { isPaymentMode, type PaymentMode } from './payment';
import { can } from './permissions';
import type { CompanyRole } from './users';
import type { LineDimensions } from './dimension';
import type { ExpenseCategoryDefaultsSource, ExpenseCategoryTargetFields } from './expense';
import { isProjectCostCategory, type ProjectCostCategory } from './project';
import type { VoucherLineInput } from './voucher';

export const PETTY_CASH_ENTRY_TYPES = [
  'float',
  'replenishment',
  'expense',
  'return',
  'transfer_out',
  'transfer_in',
] as const;
export type PettyCashEntryType = (typeof PETTY_CASH_ENTRY_TYPES)[number];

export const PETTY_CASH_ENTRY_TYPE_LABELS: Record<PettyCashEntryType, string> = {
  float: 'Initial float',
  replenishment: 'Replenishment',
  expense: 'Petty cash voucher',
  return: 'Cash return',
  transfer_out: 'Handover out',
  transfer_in: 'Handover in',
};

export const PETTY_CASH_SPEND_KINDS = ['site_expense', 'self_ta'] as const;
export type PettyCashSpendKind = (typeof PETTY_CASH_SPEND_KINDS)[number];

export const PETTY_CASH_SPEND_KIND_LABELS: Record<PettyCashSpendKind, string> = {
  site_expense: 'Site expense',
  self_ta: 'Self TA',
};

export function isPettyCashSpendKind(value: unknown): value is PettyCashSpendKind {
  return value === 'site_expense' || value === 'self_ta';
}

/** Employees and `other` parties (e.g. site supervisors) can hold petty cash imprest wallets. */
export function isPettyCashCustodianPartyType(type: PartyType): boolean {
  return type === 'employee' || type === 'other';
}

export const PETTY_CASH_RECONCILIATION_STATUSES = ['balanced', 'shortage', 'excess'] as const;
export type PettyCashReconciliationStatus = (typeof PETTY_CASH_RECONCILIATION_STATUSES)[number];

export const PETTY_CASH_RECONCILIATION_STATUS_LABELS: Record<
  PettyCashReconciliationStatus,
  string
> = {
  balanced: 'Balanced',
  shortage: 'Shortage',
  excess: 'Excess',
};

/** Roles permitted to create or edit petty cash fund definitions and custodian assignments (`null` = group owner). */
export function canManagePettyCashFund(role: CompanyRole | null): boolean {
  return can(role, 'accounting', 'edit');
}

/**
 * Roles permitted to record petty cash floats/replenishments, petty cash expense vouchers,
 * receipt attachments, and physical cash-count reconciliations (`null` = owner, or `accountant`).
 */
export function canRecordPettyCash(role: CompanyRole | null): boolean {
  return can(role, 'accounting', 'post');
}

export interface PettyCashFundSummary {
  id: string;
  companyId: string;
  name: string;
  custodianId: string;
  custodianCode: string;
  custodianName: string;
  ledgerId: string;
  ledgerName: string;
  authorizedFloatPaise: number;
  allowOverspend?: boolean;
  departmentId: string | null;
  departmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  active: boolean;
  openingBalancePaise: number;
  totalFloatsAndReplenishmentsPaise: number;
  totalVouchersPaise: number;
  totalSiteExpensesPaise?: number;
  totalSelfTaPaise?: number;
  totalReturnsPaise?: number;
  totalTransfersInPaise?: number;
  totalTransfersOutPaise?: number;
  totalAdjustmentsPaise: number;
  expectedBalancePaise: number;
  dueToHolderPaise?: number;
  imprestTopUpNeededPaise: number;
  lastReconciledDate: IsoDate | null;
  lastCountedPaise: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface PettyCashEntry {
  id: string;
  companyId: string;
  fundId: string;
  entryType: PettyCashEntryType;
  spendKind?: PettyCashSpendKind | null;
  counterpartyFundId?: string | null;
  counterpartyFundName?: string | null;
  counterpartyCustodianName?: string | null;
  entryNumber: string;
  entryDate: IsoDate;
  amountPaise: number;
  mode: PaymentMode | null;
  reference: string;
  sourceLedgerId: string | null;
  sourceLedgerName: string | null;
  payeeName: string;
  partyId: string | null;
  partyName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  expenseLedgerId: string | null;
  expenseLedgerName: string | null;
  description: string;
  narration: string;
  departmentId: string | null;
  departmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  siteId: string | null;
  siteName: string | null;
  costCategory?: ProjectCostCategory | null;
  billableStatus: BillableStatus;
  clientId: string | null;
  clientName: string | null;
  billedInvoiceId: string | null;
  billedInvoiceNumber: string | null;
  voucher: { id: string; number: string | null };
  createdAt: string;
}

export interface PettyCashReconciliation {
  id: string;
  companyId: string;
  fundId: string;
  reconciliationNumber: string;
  countDate: IsoDate;
  expectedPaise: number;
  countedPaise: number;
  differencePaise: number;
  status: PettyCashReconciliationStatus;
  adjustmentLedgerId: string | null;
  adjustmentLedgerName: string | null;
  notes: string;
  voucher: { id: string; number: string | null } | null;
  createdAt: string;
}

export interface PettyCashFund extends PettyCashFundSummary {
  entries: PettyCashEntry[];
  reconciliations: PettyCashReconciliation[];
}

export function toPettyCashFundSummary(fund: PettyCashFund): PettyCashFundSummary {
  return {
    id: fund.id,
    companyId: fund.companyId,
    name: fund.name,
    custodianId: fund.custodianId,
    custodianCode: fund.custodianCode,
    custodianName: fund.custodianName,
    ledgerId: fund.ledgerId,
    ledgerName: fund.ledgerName,
    authorizedFloatPaise: fund.authorizedFloatPaise,
    allowOverspend: fund.allowOverspend ?? false,
    departmentId: fund.departmentId,
    departmentName: fund.departmentName,
    projectId: fund.projectId,
    projectName: fund.projectName,
    siteId: fund.siteId,
    siteName: fund.siteName,
    active: fund.active,
    openingBalancePaise: fund.openingBalancePaise,
    totalFloatsAndReplenishmentsPaise: fund.totalFloatsAndReplenishmentsPaise,
    totalVouchersPaise: fund.totalVouchersPaise,
    totalSiteExpensesPaise: fund.totalSiteExpensesPaise ?? fund.totalVouchersPaise,
    totalSelfTaPaise: fund.totalSelfTaPaise ?? 0,
    totalReturnsPaise: fund.totalReturnsPaise ?? 0,
    totalTransfersInPaise: fund.totalTransfersInPaise ?? 0,
    totalTransfersOutPaise: fund.totalTransfersOutPaise ?? 0,
    totalAdjustmentsPaise: fund.totalAdjustmentsPaise,
    expectedBalancePaise: fund.expectedBalancePaise,
    dueToHolderPaise:
      fund.dueToHolderPaise ??
      (fund.expectedBalancePaise < 0 ? Math.abs(fund.expectedBalancePaise) : 0),
    imprestTopUpNeededPaise: fund.imprestTopUpNeededPaise,
    lastReconciledDate: fund.lastReconciledDate,
    lastCountedPaise: fund.lastCountedPaise,
    createdAt: fund.createdAt,
    updatedAt: fund.updatedAt,
  };
}

export interface PettyCashFundInput {
  name: string;
  custodianId: string;
  ledgerId: string;
  createLedger?: boolean;
  authorizedFloatPaise: number;
  allowOverspend?: boolean;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
  active?: boolean;
}

export interface PettyCashFundUpdateInput {
  name?: string;
  custodianId?: string;
  authorizedFloatPaise?: number;
  allowOverspend?: boolean;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
  active?: boolean;
}

export interface PettyCashReplenishmentInput {
  entryType?: 'float' | 'replenishment';
  entryDate: IsoDate;
  amountPaise: number;
  mode: PaymentMode;
  reference?: string;
  sourceLedgerId: string;
  narration?: string;
}

export interface PettyCashVoucherInput {
  entryDate: IsoDate;
  spendKind?: PettyCashSpendKind;
  categoryId?: string | null;
  expenseLedgerId: string;
  amountPaise: number;
  payeeName?: string;
  partyId?: string | null;
  description: string;
  reference?: string;
  narration?: string;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
  costCategory?: ProjectCostCategory | null;
  billableStatus?: BillableStatus;
  clientId?: string | null;
}

export interface PettyCashReturnInput {
  entryDate: IsoDate;
  amountPaise: number;
  mode: PaymentMode;
  reference?: string;
  destinationLedgerId: string;
  narration?: string;
}

export interface PettyCashHandoverInput {
  entryDate: IsoDate;
  targetFundId: string;
  amountPaise: number;
  mode?: PaymentMode;
  reference?: string;
  narration?: string;
}

export interface PettyCashReconciliationInput {
  countDate: IsoDate;
  countedPaise: number;
  adjustmentLedgerId?: string | null;
  notes?: string;
}

export const formatPettyCashReplenishmentNumber = (sequence: number): string =>
  `PC-TOP-${String(sequence).padStart(5, '0')}`;

export function nextPettyCashReplenishmentNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^PC-TOP-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatPettyCashReplenishmentNumber(highest + 1);
}

export const formatPettyCashVoucherNumber = (sequence: number): string =>
  `PCV-${String(sequence).padStart(5, '0')}`;

export function nextPettyCashVoucherNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^PCV-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatPettyCashVoucherNumber(highest + 1);
}

export const formatPettyCashReconciliationNumber = (sequence: number): string =>
  `PCR-${String(sequence).padStart(5, '0')}`;

export function nextPettyCashReconciliationNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^PCR-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatPettyCashReconciliationNumber(highest + 1);
}

export const formatPettyCashReturnNumber = (sequence: number): string =>
  `PC-RET-${String(sequence).padStart(5, '0')}`;

export function nextPettyCashReturnNumber(existing: readonly string[]): string {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^PC-RET-(\d+)$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatPettyCashReturnNumber(highest + 1);
}

export const formatPettyCashHandoverNumbers = (
  sequence: number,
): { outNumber: string; inNumber: string } => {
  const padded = String(sequence).padStart(5, '0');
  return {
    outNumber: `PC-XFR-${padded}-OUT`,
    inNumber: `PC-XFR-${padded}-IN`,
  };
};

export function nextPettyCashHandoverNumbers(existing: readonly string[]): {
  outNumber: string;
  inNumber: string;
} {
  let highest = 0;
  for (const number of existing) {
    const match = number.match(/^PC-XFR-(\d+)(?:-(?:OUT|IN))?$/);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return formatPettyCashHandoverNumbers(highest + 1);
}

export function pettyCashCustodianLabel(fund: {
  custodianCode?: string | null;
  custodianName: string;
}): string {
  return fund.custodianName;
}

/**
 * Pure computation of the expected physical cash in a petty cash fund (Req 8.10, Ex 6):
 * `openingBalance + floatsAndReplenishments + transfersIn − vouchers − returns − transfersOut + priorPostedAdjustments`.
 *
 * Example 6: `₹10,000 + ₹5,000 − ₹3,200 = ₹11,800` (`1_000_000 + 500_000 - 320_000 = 1_180_000`).
 */
export function computePettyCashExpectedBalance(input: {
  openingBalancePaise?: number;
  floatsAndReplenishmentsPaise: number;
  vouchersPaise: number;
  returnsPaise?: number;
  transfersInPaise?: number;
  transfersOutPaise?: number;
  adjustmentsPaise?: number;
}): number {
  return (
    (input.openingBalancePaise ?? 0) +
    input.floatsAndReplenishmentsPaise +
    (input.transfersInPaise ?? 0) -
    input.vouchersPaise -
    (input.returnsPaise ?? 0) -
    (input.transfersOutPaise ?? 0) +
    (input.adjustmentsPaise ?? 0)
  );
}

export function summarizePettyCashMovements(
  entries: readonly (Pick<PettyCashEntry, 'entryType' | 'entryDate' | 'amountPaise'> & {
    spendKind?: PettyCashSpendKind | null;
  })[],
  reconciliations: readonly Pick<
    PettyCashReconciliation,
    'countDate' | 'countedPaise' | 'differencePaise'
  >[],
  options: { openingBalancePaise?: number; authorizedFloatPaise?: number; asOfDate?: IsoDate } = {},
): {
  openingBalancePaise: number;
  totalFloatsAndReplenishmentsPaise: number;
  totalVouchersPaise: number;
  totalSiteExpensesPaise: number;
  totalSelfTaPaise: number;
  totalReturnsPaise: number;
  totalTransfersInPaise: number;
  totalTransfersOutPaise: number;
  totalAdjustmentsPaise: number;
  expectedBalancePaise: number;
  dueToHolderPaise: number;
  imprestTopUpNeededPaise: number;
  lastReconciledDate: IsoDate | null;
  lastCountedPaise: number | null;
} {
  const openingBalancePaise = options.openingBalancePaise ?? 0;
  let totalFloatsAndReplenishmentsPaise = 0;
  let totalVouchersPaise = 0;
  let totalSiteExpensesPaise = 0;
  let totalSelfTaPaise = 0;
  let totalReturnsPaise = 0;
  let totalTransfersInPaise = 0;
  let totalTransfersOutPaise = 0;

  for (const entry of entries) {
    if (options.asOfDate && entry.entryDate > options.asOfDate) continue;
    switch (entry.entryType) {
      case 'float':
      case 'replenishment':
        totalFloatsAndReplenishmentsPaise += entry.amountPaise;
        break;
      case 'expense':
        totalVouchersPaise += entry.amountPaise;
        if (entry.spendKind === 'self_ta') {
          totalSelfTaPaise += entry.amountPaise;
        } else {
          totalSiteExpensesPaise += entry.amountPaise;
        }
        break;
      case 'return':
        totalReturnsPaise += entry.amountPaise;
        break;
      case 'transfer_in':
        totalTransfersInPaise += entry.amountPaise;
        break;
      case 'transfer_out':
        totalTransfersOutPaise += entry.amountPaise;
        break;
    }
  }

  let totalAdjustmentsPaise = 0;
  let lastReconciledDate: IsoDate | null = null;
  let lastCountedPaise: number | null = null;

  for (const rec of reconciliations) {
    if (options.asOfDate && rec.countDate > options.asOfDate) continue;
    totalAdjustmentsPaise += rec.differencePaise;
    if (lastReconciledDate === null || rec.countDate >= lastReconciledDate) {
      lastReconciledDate = rec.countDate;
      lastCountedPaise = rec.countedPaise;
    }
  }

  const expectedBalancePaise = computePettyCashExpectedBalance({
    openingBalancePaise,
    floatsAndReplenishmentsPaise: totalFloatsAndReplenishmentsPaise,
    vouchersPaise: totalVouchersPaise,
    returnsPaise: totalReturnsPaise,
    transfersInPaise: totalTransfersInPaise,
    transfersOutPaise: totalTransfersOutPaise,
    adjustmentsPaise: totalAdjustmentsPaise,
  });

  const dueToHolderPaise = expectedBalancePaise < 0 ? Math.abs(expectedBalancePaise) : 0;
  const authorizedFloatPaise = options.authorizedFloatPaise ?? 0;
  const imprestTopUpNeededPaise = Math.max(0, authorizedFloatPaise - expectedBalancePaise);

  return {
    openingBalancePaise,
    totalFloatsAndReplenishmentsPaise,
    totalVouchersPaise,
    totalSiteExpensesPaise,
    totalSelfTaPaise,
    totalReturnsPaise,
    totalTransfersInPaise,
    totalTransfersOutPaise,
    totalAdjustmentsPaise,
    expectedBalancePaise,
    dueToHolderPaise,
    imprestTopUpNeededPaise,
    lastReconciledDate,
    lastCountedPaise,
  };
}

/**
 * Compares physical cash counted against expected petty cash balance:
 * - `differencePaise === 0` -> `'balanced'`
 * - `differencePaise < 0` (`counted < expected`) -> `'shortage'`
 * - `differencePaise > 0` (`counted > expected`) -> `'excess'`
 */
export function computePettyCashCountDifference(
  expectedPaise: number,
  countedPaise: number,
): {
  differencePaise: number;
  absDifferencePaise: number;
  status: PettyCashReconciliationStatus;
} {
  const differencePaise = countedPaise - expectedPaise;
  const status: PettyCashReconciliationStatus =
    differencePaise === 0 ? 'balanced' : differencePaise < 0 ? 'shortage' : 'excess';
  return {
    differencePaise,
    absDifferencePaise: Math.abs(differencePaise),
    status,
  };
}

/**
 * Auto-fills mapped expense ledger and optional default dimensions when choosing an expense
 * category on a petty cash voucher, falling back to the petty cash fund's default dimensions
 * when clearing a previous category's default.
 */
export function applyPettyCashVoucherCategoryDefaults(
  nextCategory: ExpenseCategoryDefaultsSource | null,
  current: ExpenseCategoryTargetFields,
  previousCategory: ExpenseCategoryDefaultsSource | null = null,
  fundDefaults: {
    departmentId?: string | null;
    projectId?: string | null;
    siteId?: string | null;
  } = {},
): ExpenseCategoryTargetFields {
  const resolveLedger = (): string => {
    if (nextCategory?.defaultLedgerId) return nextCategory.defaultLedgerId;
    if (
      previousCategory?.defaultLedgerId &&
      current.expenseLedgerId === previousCategory.defaultLedgerId
    ) {
      return '';
    }
    return current.expenseLedgerId;
  };

  const resolveOptional = (
    currentVal: string | null,
    nextDefault: string | null | undefined,
    prevDefault: string | null | undefined,
    fundDefault: string | null | undefined,
  ): string | null => {
    if (nextDefault) return nextDefault;
    if (prevDefault && currentVal === prevDefault) return fundDefault ?? null;
    if (!currentVal && fundDefault) return fundDefault;
    return currentVal;
  };

  return {
    expenseLedgerId: resolveLedger(),
    departmentId: resolveOptional(
      current.departmentId,
      nextCategory?.defaultDepartmentId,
      previousCategory?.defaultDepartmentId,
      fundDefaults.departmentId,
    ),
    projectId: resolveOptional(
      current.projectId,
      nextCategory?.defaultProjectId,
      previousCategory?.defaultProjectId,
      fundDefaults.projectId,
    ),
    siteId: resolveOptional(
      current.siteId,
      nextCategory?.defaultSiteId,
      previousCategory?.defaultSiteId,
      fundDefaults.siteId,
    ),
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (value: string) => ISO_DATE.test(value) && !Number.isNaN(Date.parse(value));

export function validatePettyCashFund(
  input: PettyCashFundInput,
  context: {
    custodian: Pick<Party, 'id' | 'type' | 'active'> | undefined;
    ledger: (Pick<Ledger, 'id' | 'nature'> & { isSummary?: boolean }) | undefined;
    existingNames?: readonly string[];
    existingLedgerIds?: readonly string[];
    allowSharedLedger?: boolean;
  },
): Record<string, string> {
  const errors: Record<string, string> = {};
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    errors.name = 'Enter the petty cash fund name.';
  } else if (trimmedName.length > 100) {
    errors.name = 'Use at most 100 characters.';
  } else if (
    context.existingNames?.some(
      (existing) => existing.trim().toLowerCase() === trimmedName.toLowerCase(),
    )
  ) {
    errors.name = 'A petty cash fund with this name already exists.';
  }

  if (!input.custodianId) {
    errors.custodianId = 'Choose an employee custodian.';
  } else if (!context.custodian || !isPettyCashCustodianPartyType(context.custodian.type)) {
    errors.custodianId = 'Custodian must be an employee party.';
  } else if (!context.custodian.active) {
    errors.custodianId = 'Custodian employee is inactive.';
  }

  const allowSharedLedger = context.allowSharedLedger ?? true;
  if (input.createLedger && !input.ledgerId) {
    // Server will create or reuse a dedicated petty cash asset ledger named after the fund.
  } else if (!input.ledgerId) {
    errors.ledgerId = 'Choose the petty cash asset ledger.';
  } else if (!context.ledger || context.ledger.isSummary || context.ledger.nature !== 'asset') {
    errors.ledgerId = 'Choose an active asset posting ledger for petty cash.';
  } else if (!allowSharedLedger && context.existingLedgerIds?.includes(input.ledgerId)) {
    errors.ledgerId = 'This ledger is already assigned to another petty cash fund.';
  }

  if (!Number.isInteger(input.authorizedFloatPaise) || input.authorizedFloatPaise <= 0) {
    errors.authorizedFloatPaise = 'Enter an authorized float greater than zero.';
  }

  return errors;
}

export function validatePettyCashReplenishment(
  input: PettyCashReplenishmentInput,
  context: {
    fundLedgerId: string;
    fundActive: boolean;
    sourceLedger: (Pick<Ledger, 'id' | 'nature'> & { isSummary?: boolean }) | undefined;
  },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!context.fundActive) {
    errors.form = 'Cannot replenish an inactive petty cash fund.';
  }
  if (
    input.entryType !== undefined &&
    input.entryType !== 'float' &&
    input.entryType !== 'replenishment'
  ) {
    errors.entryType = 'Choose initial float or replenishment.';
  }
  if (!isDate(input.entryDate)) {
    errors.entryDate = 'Enter a valid date.';
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount greater than zero.';
  }
  const trimmedRef = (input.reference ?? '').trim();
  if (!isPaymentMode(input.mode)) {
    errors.mode = 'Choose a payment mode.';
  } else if (input.mode === 'cheque' && !trimmedRef) {
    errors.reference = 'Enter the cheque number.';
  } else if (trimmedRef.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }
  if (!input.sourceLedgerId) {
    errors.sourceLedgerId = 'Choose the cash or bank ledger.';
  } else if (input.sourceLedgerId === context.fundLedgerId) {
    errors.sourceLedgerId =
      'Source cash or bank ledger must be distinct from the petty cash ledger.';
  } else if (
    !context.sourceLedger ||
    context.sourceLedger.isSummary ||
    context.sourceLedger.nature !== 'asset'
  ) {
    errors.sourceLedgerId = 'Choose an active cash or bank asset ledger.';
  }
  if (input.narration && input.narration.trim().length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }
  return errors;
}

export function validatePettyCashVoucher(
  input: PettyCashVoucherInput,
  context: {
    fundLedgerId: string;
    fundActive: boolean;
    categoryActive: boolean | undefined;
    expenseLedger: (Pick<Ledger, 'id' | 'nature'> & { isSummary?: boolean }) | undefined;
    availableBalancePaise?: number;
    allowOverspend?: boolean;
  },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!context.fundActive) {
    errors.form = 'Cannot record vouchers on an inactive petty cash fund.';
  }
  if (!isDate(input.entryDate)) {
    errors.entryDate = 'Enter a valid voucher date.';
  }
  const spendKind: PettyCashSpendKind = input.spendKind ?? 'site_expense';
  if (input.spendKind !== undefined && !isPettyCashSpendKind(input.spendKind)) {
    errors.spendKind = 'Choose Site expense or Self TA.';
  }
  const categoryId = (input.categoryId ?? '').trim();
  if (!categoryId) {
    if (spendKind !== 'self_ta') {
      errors.categoryId = 'Choose an expense category.';
    }
  } else if (!context.categoryActive) {
    errors.categoryId = 'Choose an active expense category.';
  }
  if (!input.expenseLedgerId) {
    errors.expenseLedgerId = 'Choose an expense ledger.';
  } else if (input.expenseLedgerId === context.fundLedgerId) {
    errors.expenseLedgerId = 'Expense ledger must be distinct from the petty cash ledger.';
  } else if (
    !context.expenseLedger ||
    context.expenseLedger.isSummary ||
    context.expenseLedger.nature !== 'expense'
  ) {
    errors.expenseLedgerId = 'Choose an active expense posting ledger.';
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount greater than zero.';
  } else if (
    !context.allowOverspend &&
    context.availableBalancePaise !== undefined &&
    input.amountPaise > context.availableBalancePaise
  ) {
    errors.amountPaise = `Amount exceeds available petty cash (${formatPaise(context.availableBalancePaise)}). Replenish the fund first.`;
  }
  const desc = input.description.trim();
  if (!desc) {
    errors.description = 'Enter what the petty cash was spent on.';
  } else if (desc.length > 240) {
    errors.description = 'Use at most 240 characters.';
  }
  if (input.payeeName && input.payeeName.trim().length > 120) {
    errors.payeeName = 'Use at most 120 characters.';
  }
  if (input.reference && input.reference.trim().length > 80) {
    errors.reference = 'Use at most 80 characters.';
  }
  if (input.narration && input.narration.trim().length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }
  Object.assign(errors, validateBillableFields(input));
  if (
    input.costCategory !== undefined &&
    input.costCategory !== null &&
    !isProjectCostCategory(input.costCategory)
  ) {
    errors.costCategory = 'Choose a valid cost category.';
  }
  return errors;
}

export function validatePettyCashReturn(
  input: PettyCashReturnInput,
  context: {
    fundLedgerId: string;
    fundActive: boolean;
    destinationLedger: (Pick<Ledger, 'id' | 'nature'> & { isSummary?: boolean }) | undefined;
    availableBalancePaise?: number;
  },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!context.fundActive) {
    errors.form = 'Cannot return cash from an inactive petty cash fund.';
  }
  if (!isDate(input.entryDate)) {
    errors.entryDate = 'Enter a valid return date.';
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount greater than zero.';
  } else if (context.availableBalancePaise !== undefined) {
    if (context.availableBalancePaise <= 0) {
      errors.amountPaise = 'There is no positive cash balance to return.';
    } else if (input.amountPaise > context.availableBalancePaise) {
      errors.amountPaise = `Amount exceeds available petty cash (${formatPaise(context.availableBalancePaise)}).`;
    }
  }
  const trimmedRef = (input.reference ?? '').trim();
  if (!isPaymentMode(input.mode)) {
    errors.mode = 'Choose a payment mode.';
  } else if (input.mode === 'cheque' && !trimmedRef) {
    errors.reference = 'Enter the cheque number.';
  } else if (trimmedRef.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }
  if (!input.destinationLedgerId) {
    errors.destinationLedgerId = 'Choose the cash or bank ledger.';
  } else if (input.destinationLedgerId === context.fundLedgerId) {
    errors.destinationLedgerId =
      'Destination cash or bank ledger must be distinct from the petty cash ledger.';
  } else if (
    !context.destinationLedger ||
    context.destinationLedger.isSummary ||
    context.destinationLedger.nature !== 'asset'
  ) {
    errors.destinationLedgerId = 'Choose an active cash or bank asset ledger.';
  }
  if (input.narration && input.narration.trim().length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }
  return errors;
}

export function validatePettyCashHandover(
  input: PettyCashHandoverInput,
  context: {
    sourceFundId: string;
    sourceFundActive: boolean;
    targetFundActive: boolean | undefined;
    allowOverspend?: boolean;
    availableBalancePaise?: number;
  },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!context.sourceFundActive) {
    errors.form = 'Cannot hand over cash from an inactive petty cash fund.';
  }
  if (!isDate(input.entryDate)) {
    errors.entryDate = 'Enter a valid handover date.';
  }
  if (!input.targetFundId) {
    errors.targetFundId = 'Choose the receiving petty cash fund.';
  } else if (input.targetFundId === context.sourceFundId) {
    errors.targetFundId = 'Receiving petty cash fund must be different from the source fund.';
  } else if (context.targetFundActive === undefined) {
    errors.targetFundId = 'Choose an active petty cash fund.';
  } else if (!context.targetFundActive) {
    errors.targetFundId = 'Receiving petty cash fund is inactive.';
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    errors.amountPaise = 'Enter an amount greater than zero.';
  } else if (
    !context.allowOverspend &&
    context.availableBalancePaise !== undefined &&
    input.amountPaise > context.availableBalancePaise
  ) {
    errors.amountPaise = `Amount exceeds available petty cash (${formatPaise(context.availableBalancePaise)}).`;
  }
  const mode = input.mode ?? 'cash';
  const trimmedRef = (input.reference ?? '').trim();
  if (!isPaymentMode(mode)) {
    errors.mode = 'Choose a valid handover mode.';
  } else if (mode === 'cheque' && !trimmedRef) {
    errors.reference = 'Enter the cheque number.';
  } else if (trimmedRef.length > 100) {
    errors.reference = 'Use at most 100 characters.';
  }
  if (input.narration && input.narration.trim().length > 500) {
    errors.narration = 'Use at most 500 characters.';
  }
  return errors;
}

export function validatePettyCashReconciliation(
  input: PettyCashReconciliationInput,
  context: {
    fundLedgerId: string;
    expectedPaise: number;
    adjustmentLedger: (Pick<Ledger, 'id' | 'nature'> & { isSummary?: boolean }) | undefined;
    latestActivityDate?: IsoDate | null;
  },
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isDate(input.countDate)) {
    errors.countDate = 'Enter a valid cash count date.';
  } else if (context.latestActivityDate && input.countDate < context.latestActivityDate) {
    errors.countDate = `Choose a count date on or after ${context.latestActivityDate}.`;
  }

  if (!Number.isInteger(input.countedPaise) || input.countedPaise < 0) {
    errors.countedPaise = 'Enter the physical cash counted (zero or greater).';
    return errors;
  }

  const { differencePaise, status } = computePettyCashCountDifference(
    context.expectedPaise,
    input.countedPaise,
  );

  if (differencePaise !== 0) {
    if (!input.adjustmentLedgerId) {
      errors.adjustmentLedgerId =
        status === 'shortage'
          ? 'Choose an expense ledger to post the cash shortage.'
          : 'Choose an income or expense ledger to post the cash excess.';
    } else if (input.adjustmentLedgerId === context.fundLedgerId) {
      errors.adjustmentLedgerId = 'Adjustment ledger must be distinct from the petty cash ledger.';
    } else if (!context.adjustmentLedger || context.adjustmentLedger.isSummary) {
      errors.adjustmentLedgerId = 'Choose an active posting ledger for the adjustment.';
    } else if (status === 'shortage' && context.adjustmentLedger.nature !== 'expense') {
      errors.adjustmentLedgerId = 'Cash shortage must be posted to an expense ledger.';
    } else if (
      status === 'excess' &&
      context.adjustmentLedger.nature !== 'income' &&
      context.adjustmentLedger.nature !== 'expense'
    ) {
      errors.adjustmentLedgerId = 'Cash excess must be posted to an income or expense ledger.';
    }
  }

  if (input.notes && input.notes.trim().length > 500) {
    errors.notes = 'Use at most 500 characters.';
  }

  return errors;
}

/**
 * Balanced posting lines for an initial float or replenishment (`payment` voucher):
 * - Debit petty cash asset ledger (`fundLedgerId`)
 * - Credit source cash/bank asset ledger (`sourceLedgerId`)
 */
export function pettyCashReplenishmentPostingLines(input: {
  fundLedgerId: string;
  sourceLedgerId: string;
  amountPaise: number;
  custodianId?: string | null;
}): VoucherLineInput[] {
  return [
    {
      ledgerId: input.fundLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
      ...(input.custodianId ? { partyId: input.custodianId } : {}),
    },
    {
      ledgerId: input.sourceLedgerId,
      debitPaise: 0,
      creditPaise: input.amountPaise,
    },
  ];
}

/**
 * Balanced posting lines for a petty cash expense voucher (`payment` voucher):
 * - Debit mapped `expenseLedgerId` (carrying optional department, project, site dimensions and party)
 * - Credit petty cash asset ledger (`fundLedgerId`)
 */
export function pettyCashVoucherPostingLines(input: {
  fundLedgerId: string;
  expenseLedgerId: string;
  amountPaise: number;
  partyId?: string | null;
  custodianId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
}): VoucherLineInput[] {
  const dimensions: LineDimensions = {};
  if (input.departmentId) dimensions.department = input.departmentId;
  if (input.projectId) dimensions.project = input.projectId;
  if (input.siteId) dimensions.site = input.siteId;

  return [
    {
      ledgerId: input.expenseLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
      ...(input.partyId ? { partyId: input.partyId } : {}),
      ...(Object.keys(dimensions).length > 0 ? { dimensions } : {}),
    },
    {
      ledgerId: input.fundLedgerId,
      debitPaise: 0,
      creditPaise: input.amountPaise,
      ...(input.custodianId ? { partyId: input.custodianId } : {}),
    },
  ];
}

/**
 * Balanced posting lines for a petty cash return to company (`receipt` voucher):
 * - Debit destination cash/bank asset ledger (`destinationLedgerId`)
 * - Credit petty cash asset ledger (`fundLedgerId`), tagged to `custodianId` when provided
 */
export function pettyCashReturnPostingLines(input: {
  fundLedgerId: string;
  destinationLedgerId: string;
  amountPaise: number;
  custodianId?: string | null;
}): VoucherLineInput[] {
  return [
    {
      ledgerId: input.destinationLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
    },
    {
      ledgerId: input.fundLedgerId,
      debitPaise: 0,
      creditPaise: input.amountPaise,
      ...(input.custodianId ? { partyId: input.custodianId } : {}),
    },
  ];
}

/**
 * Balanced posting lines for a cash handover between two petty cash funds/holders (`journal` voucher):
 * - Debit receiving petty cash ledger (`targetFundLedgerId`, tagged to `targetCustodianId`)
 * - Credit giving petty cash ledger (`sourceFundLedgerId`, tagged to `sourceCustodianId`)
 */
export function pettyCashHandoverPostingLines(input: {
  sourceFundLedgerId: string;
  targetFundLedgerId: string;
  amountPaise: number;
  sourceCustodianId?: string | null;
  targetCustodianId?: string | null;
}): VoucherLineInput[] {
  return [
    {
      ledgerId: input.targetFundLedgerId,
      debitPaise: input.amountPaise,
      creditPaise: 0,
      ...(input.targetCustodianId ? { partyId: input.targetCustodianId } : {}),
    },
    {
      ledgerId: input.sourceFundLedgerId,
      debitPaise: 0,
      creditPaise: input.amountPaise,
      ...(input.sourceCustodianId ? { partyId: input.sourceCustodianId } : {}),
    },
  ];
}

/**
 * Balanced posting lines for a petty cash reconciliation difference (`adjustment` voucher `AJ/...`):
 * - Shortage (`differencePaise < 0`): `Dr adjustmentLedgerId`, `Cr fundLedgerId`
 * - Excess (`differencePaise > 0`): `Dr fundLedgerId`, `Cr adjustmentLedgerId`
 * - Balanced (`differencePaise === 0`): `[]` (no voucher required)
 */
export function pettyCashReconciliationPostingLines(input: {
  fundLedgerId: string;
  adjustmentLedgerId: string;
  differencePaise: number;
  adjustmentLedgerNature?: LedgerNature;
  custodianId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  siteId?: string | null;
}): VoucherLineInput[] {
  if (input.differencePaise === 0) return [];

  const absPaise = Math.abs(input.differencePaise);
  const dimensions: LineDimensions = {};
  if (input.departmentId) dimensions.department = input.departmentId;
  if (input.projectId) dimensions.project = input.projectId;
  if (input.siteId) dimensions.site = input.siteId;
  const withDims = Object.keys(dimensions).length > 0 ? { dimensions } : {};

  if (input.differencePaise < 0) {
    return [
      {
        ledgerId: input.adjustmentLedgerId,
        debitPaise: absPaise,
        creditPaise: 0,
        ...withDims,
      },
      {
        ledgerId: input.fundLedgerId,
        debitPaise: 0,
        creditPaise: absPaise,
        ...(input.custodianId ? { partyId: input.custodianId } : {}),
      },
    ];
  }

  return [
    {
      ledgerId: input.fundLedgerId,
      debitPaise: absPaise,
      creditPaise: 0,
      ...(input.custodianId ? { partyId: input.custodianId } : {}),
    },
    {
      ledgerId: input.adjustmentLedgerId,
      debitPaise: 0,
      creditPaise: absPaise,
      ...withDims,
    },
  ];
}

export function pettyCashReplenishmentNarration(input: {
  entryNumber: string;
  entryType: 'float' | 'replenishment';
  fundName: string;
  custodianName: string;
  narration?: string;
}): string {
  if (input.narration?.trim()) return input.narration.trim();
  const label =
    input.entryType === 'float' ? 'Petty cash initial float' : 'Petty cash replenishment';
  return `${label} ${input.entryNumber} — ${input.fundName} (${input.custodianName})`;
}

export function pettyCashVoucherNarration(input: {
  entryNumber: string;
  fundName: string;
  categoryName?: string | null;
  spendKind?: PettyCashSpendKind | null;
  description: string;
  payeeName?: string;
  narration?: string;
}): string {
  if (input.narration?.trim()) return input.narration.trim();
  const payee = input.payeeName?.trim() ? ` to ${input.payeeName.trim()}` : '';
  const kindLabel =
    input.categoryName?.trim() || (input.spendKind === 'self_ta' ? 'Self TA' : 'Petty cash');
  return `Petty cash voucher ${input.entryNumber} (${input.fundName})${payee} — ${kindLabel}: ${input.description}`;
}

export function pettyCashReturnNarration(input: {
  entryNumber: string;
  fundName: string;
  custodianName: string;
  destinationLedgerName: string;
  narration?: string;
}): string {
  if (input.narration?.trim()) return input.narration.trim();
  return `Petty cash return ${input.entryNumber} — ${input.fundName} (${input.custodianName}) to ${input.destinationLedgerName}`;
}

export function pettyCashHandoverNarration(input: {
  outNumber: string;
  inNumber: string;
  sourceFundName: string;
  sourceCustodianName: string;
  targetFundName: string;
  targetCustodianName: string;
  narration?: string;
}): string {
  if (input.narration?.trim()) return input.narration.trim();
  return `Petty cash handover ${input.outNumber} / ${input.inNumber} — ${input.sourceFundName} (${input.sourceCustodianName}) to ${input.targetFundName} (${input.targetCustodianName})`;
}

export function pettyCashReconciliationNarration(input: {
  reconciliationNumber: string;
  fundName: string;
  expectedPaise: number;
  countedPaise: number;
  differencePaise: number;
  notes?: string;
}): string {
  const { absDifferencePaise, status } = computePettyCashCountDifference(
    input.expectedPaise,
    input.countedPaise,
  );
  const base = `Petty cash reconciliation ${input.reconciliationNumber} (${input.fundName}) — expected ${formatPaise(input.expectedPaise)}, counted ${formatPaise(input.countedPaise)}, ${status} ${formatPaise(absDifferencePaise)}`;
  return input.notes?.trim() ? `${base} (${input.notes.trim()})` : base;
}

/** Picks a default Travel / TA expense ledger when one clearly matches by name. */
export function defaultTravelExpenseLedger<
  T extends Pick<Ledger, 'id' | 'name' | 'nature'> & { isSummary?: boolean },
>(ledgers: readonly T[]): T | null {
  const expenseLedgers = ledgers.filter((l) => l.nature === 'expense' && !l.isSummary);
  return expenseLedgers.find((l) => /travel|ta\s*\/\s*da|\bta\b|conveyance/i.test(l.name)) ?? null;
}

export const PETTY_CASH_FUND_AUDIT_FIELDS = {
  name: 'Fund name',
  custodian: 'Custodian',
  ledgerName: 'Petty cash ledger',
  authorizedFloat: 'Authorized float',
  allowOverspend: 'Allow overspend',
  departmentName: 'Default department',
  projectName: 'Default project',
  siteName: 'Default site',
  status: 'Status',
} as const;

export function pettyCashFundAuditView(
  fund: Pick<
    PettyCashFundSummary,
    | 'name'
    | 'custodianCode'
    | 'custodianName'
    | 'ledgerName'
    | 'authorizedFloatPaise'
    | 'allowOverspend'
    | 'departmentName'
    | 'projectName'
    | 'siteName'
    | 'active'
  >,
): Record<keyof typeof PETTY_CASH_FUND_AUDIT_FIELDS, string> {
  return {
    name: fund.name,
    custodian: pettyCashCustodianLabel(fund),
    ledgerName: fund.ledgerName,
    authorizedFloat: formatPaise(fund.authorizedFloatPaise),
    allowOverspend: fund.allowOverspend ? 'Allowed' : 'Blocked',
    departmentName: fund.departmentName ?? '',
    projectName: fund.projectName ?? '',
    siteName: fund.siteName ?? '',
    status: fund.active ? 'Active' : 'Inactive',
  };
}

export function isPettyCashFundInProjectScope<E extends { projectId: string | null }>(
  fund: { projectId: string | null; entries: readonly E[] },
  assignedProjectIds: ReadonlySet<string>,
): boolean {
  if (fund.projectId !== null && assignedProjectIds.has(fund.projectId)) {
    return true;
  }
  return fund.entries.some(
    (entry) => entry.projectId !== null && assignedProjectIds.has(entry.projectId),
  );
}
