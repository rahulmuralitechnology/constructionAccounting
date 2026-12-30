import type { BankAccount, BankAccountType } from './bank-account';
import type { CompanyStatus } from './company';
import { todayInIndia, type IsoDate } from './financial-year';

export interface CashPositionCompanyInfo {
  id: string;
  code: string;
  legalName: string;
  status: CompanyStatus;
}

export interface CashPositionTotals {
  bankPaise: number;
  cashPaise: number;
  pettyCashPaise: number;
  totalPaise: number;
  accountCount: number;
  bankCount: number;
  cashCount: number;
  pettyCashCount: number;
}

export interface CashPositionAccountRow extends BankAccount {
  companyCode: string;
  companyName: string;
}

export interface CompanyCashPosition {
  company: CashPositionCompanyInfo;
  asAtDate: IsoDate;
  totals: CashPositionTotals;
  accounts: CashPositionAccountRow[];
  inactiveAccountCount: number;
  /** Count of posted, non-reversed cheque vouchers dated on or before `asAtDate` not yet matched in bank reconciliation. */
  unclearedChequeCount?: number;
}

export interface ConsolidatedCompanyOption {
  id: string;
  code: string;
  legalName: string;
  status: CompanyStatus;
}

export interface CompanyCashPositionSummary {
  companyId: string;
  companyCode: string;
  companyName: string;
  status: CompanyStatus;
  bankPaise: number;
  cashPaise: number;
  pettyCashPaise: number;
  totalPaise: number;
  accountCount: number;
  bankCount: number;
  cashCount: number;
  pettyCashCount: number;
  accounts: CashPositionAccountRow[];
}

export interface ConsolidatedCashPosition {
  asAtDate: IsoDate;
  selectedCompanyIds: string[];
  availableCompanies: ConsolidatedCompanyOption[];
  totals: CashPositionTotals;
  companies: CompanyCashPositionSummary[];
  accounts: CashPositionAccountRow[];
}

const ACCOUNT_TYPE_ORDER: Record<BankAccountType, number> = {
  bank: 0,
  cash: 1,
  petty_cash: 2,
};

function compareAccounts(a: BankAccount, b: BankAccount): number {
  const activeDiff = Number(b.active) - Number(a.active);
  if (activeDiff !== 0) return activeDiff;
  const typeDiff = ACCOUNT_TYPE_ORDER[a.accountType] - ACCOUNT_TYPE_ORDER[b.accountType];
  if (typeDiff !== 0) return typeDiff;
  const nameDiff = a.name.localeCompare(b.name, 'en-IN', { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  return a.id.localeCompare(b.id);
}

function compareConsolidatedAccounts(a: CashPositionAccountRow, b: CashPositionAccountRow): number {
  const companyDiff = a.companyName.localeCompare(b.companyName, 'en-IN', {
    sensitivity: 'base',
  });
  if (companyDiff !== 0) return companyDiff;
  const codeDiff = a.companyCode.localeCompare(b.companyCode, 'en-IN', { sensitivity: 'base' });
  if (codeDiff !== 0) return codeDiff;
  return compareAccounts(a, b);
}

function compareCompanies(a: ConsolidatedCompanyOption, b: ConsolidatedCompanyOption): number {
  const nameDiff = a.legalName.localeCompare(b.legalName, 'en-IN', { sensitivity: 'base' });
  if (nameDiff !== 0) return nameDiff;
  return a.code.localeCompare(b.code, 'en-IN', { sensitivity: 'base' });
}

function summarizeCashPositionAccounts(accounts: readonly BankAccount[]): CashPositionTotals {
  let bankPaise = 0;
  let cashPaise = 0;
  let pettyCashPaise = 0;
  let bankCount = 0;
  let cashCount = 0;
  let pettyCashCount = 0;

  for (const account of accounts) {
    if (!account.active) continue;
    if (account.accountType === 'bank') {
      bankPaise += account.currentBalancePaise;
      bankCount += 1;
    } else if (account.accountType === 'cash') {
      cashPaise += account.currentBalancePaise;
      cashCount += 1;
    } else if (account.accountType === 'petty_cash') {
      pettyCashPaise += account.currentBalancePaise;
      pettyCashCount += 1;
    }
  }

  return {
    bankPaise,
    cashPaise,
    pettyCashPaise,
    totalPaise: bankPaise + cashPaise + pettyCashPaise,
    accountCount: bankCount + cashCount + pettyCashCount,
    bankCount,
    cashCount,
    pettyCashCount,
  };
}

/**
 * Aggregates one company's cash, petty cash, and bank accounts into a cash position snapshot.
 * Inactive accounts are excluded from totals and from the active account list by default.
 */
export function buildCompanyCashPosition(params: {
  company: CashPositionCompanyInfo;
  accounts: readonly BankAccount[];
  asAtDate?: IsoDate;
  includeInactiveAccounts?: boolean;
}): CompanyCashPosition {
  const asAtDate = params.asAtDate ?? todayInIndia();
  const activeAccounts = params.accounts.filter((account) => account.active);
  const inactiveAccountCount = params.accounts.length - activeAccounts.length;
  const visible = (
    params.includeInactiveAccounts ? [...params.accounts] : [...activeAccounts]
  ).sort(compareAccounts);

  const accounts: CashPositionAccountRow[] = visible.map((account) => ({
    ...account,
    companyCode: params.company.code,
    companyName: params.company.legalName,
  }));

  return {
    company: params.company,
    asAtDate,
    totals: summarizeCashPositionAccounts(activeAccounts),
    accounts,
    inactiveAccountCount,
  };
}

/**
 * Aggregates cash position snapshots across multiple companies for the owner.
 * Inactive companies are excluded unless `includeInactiveCompanies` is true.
 */
export function buildConsolidatedCashPosition(params: {
  companyPositions: readonly CompanyCashPosition[];
  selectedCompanyIds?: readonly string[];
  includeInactiveCompanies?: boolean;
  availableCompanies?: readonly ConsolidatedCompanyOption[];
  asAtDate?: IsoDate;
}): ConsolidatedCashPosition {
  const asAtDate = params.asAtDate ?? params.companyPositions[0]?.asAtDate ?? todayInIndia();
  const includeInactiveCompanies = params.includeInactiveCompanies ?? false;
  const selectedSet = params.selectedCompanyIds ? new Set(params.selectedCompanyIds) : null;

  const eligibleSource: ConsolidatedCompanyOption[] =
    params.availableCompanies !== undefined
      ? [...params.availableCompanies]
      : params.companyPositions.map((position) => position.company);

  const availableCompanies = eligibleSource
    .filter((company) => includeInactiveCompanies || company.status === 'active')
    .sort(compareCompanies);

  const includedPositions = params.companyPositions
    .filter((position) => {
      if (!includeInactiveCompanies && position.company.status !== 'active') return false;
      if (selectedSet && !selectedSet.has(position.company.id)) return false;
      return true;
    })
    .sort((a, b) => compareCompanies(a.company, b.company));

  let bankPaise = 0;
  let cashPaise = 0;
  let pettyCashPaise = 0;
  let bankCount = 0;
  let cashCount = 0;
  let pettyCashCount = 0;

  const companies: CompanyCashPositionSummary[] = [];
  const accounts: CashPositionAccountRow[] = [];

  for (const position of includedPositions) {
    bankPaise += position.totals.bankPaise;
    cashPaise += position.totals.cashPaise;
    pettyCashPaise += position.totals.pettyCashPaise;
    bankCount += position.totals.bankCount;
    cashCount += position.totals.cashCount;
    pettyCashCount += position.totals.pettyCashCount;

    companies.push({
      companyId: position.company.id,
      companyCode: position.company.code,
      companyName: position.company.legalName,
      status: position.company.status,
      bankPaise: position.totals.bankPaise,
      cashPaise: position.totals.cashPaise,
      pettyCashPaise: position.totals.pettyCashPaise,
      totalPaise: position.totals.totalPaise,
      accountCount: position.totals.accountCount,
      bankCount: position.totals.bankCount,
      cashCount: position.totals.cashCount,
      pettyCashCount: position.totals.pettyCashCount,
      accounts: position.accounts,
    });

    for (const account of position.accounts) {
      if (account.active) accounts.push(account);
    }
  }

  accounts.sort(compareConsolidatedAccounts);

  return {
    asAtDate,
    selectedCompanyIds: includedPositions.map((position) => position.company.id),
    availableCompanies,
    totals: {
      bankPaise,
      cashPaise,
      pettyCashPaise,
      totalPaise: bankPaise + cashPaise + pettyCashPaise,
      accountCount: bankCount + cashCount + pettyCashCount,
      bankCount,
      cashCount,
      pettyCashCount,
    },
    companies,
    accounts,
  };
}
