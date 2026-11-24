import { asc, inArray } from 'drizzle-orm';
import { accountingPeriods, financialYears, uuidv7, vouchers } from '@ledgerworks/db';
import {
  financialYearDates,
  financialYearStartFor,
  monthlyPeriods,
  todayInIndia,
  type FinancialYear,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

/** Creates a financial year and its twelve monthly periods. */
export async function createFinancialYear(
  tx: Transaction,
  companyId: string,
  startYear: number,
  startMonth: number,
) {
  const id = uuidv7();
  const [year] = await tx
    .insert(financialYears)
    .values({ id, companyId, ...financialYearDates(startYear, startMonth) })
    .returning();
  await tx.insert(accountingPeriods).values(
    monthlyPeriods(startYear, startMonth).map((period) => ({
      id: uuidv7(),
      companyId,
      financialYearId: id,
      ...period,
    })),
  );
  return year!;
}

/** New companies can post straight away: they get the financial year containing today. */
export function createCurrentFinancialYear(tx: Transaction, companyId: string, startMonth: number) {
  return createFinancialYear(
    tx,
    companyId,
    financialYearStartFor(todayInIndia(), startMonth),
    startMonth,
  );
}

/** All years of the current company, newest first, each with its periods. */
export async function listFinancialYears(tx: Transaction): Promise<FinancialYear[]> {
  const years = await tx.select().from(financialYears).orderBy(asc(financialYears.startDate));
  if (years.length === 0) return [];
  const periods = await tx
    .select()
    .from(accountingPeriods)
    .where(
      inArray(
        accountingPeriods.financialYearId,
        years.map((year) => year.id),
      ),
    )
    .orderBy(asc(accountingPeriods.periodNo));
  const closingIds = years.flatMap((year) =>
    year.closingVoucherId ? [year.closingVoucherId] : [],
  );
  const closing = closingIds.length
    ? await tx
        .select({ id: vouchers.id, number: vouchers.number })
        .from(vouchers)
        .where(inArray(vouchers.id, closingIds))
    : [];
  return years.reverse().map((year) => ({
    id: year.id,
    companyId: year.companyId,
    label: year.label,
    startDate: year.startDate,
    endDate: year.endDate,
    status: year.status,
    closedBy: year.closedBy,
    closedAt: year.closedAt?.toISOString() ?? null,
    closingVoucher: closing.find((voucher) => voucher.id === year.closingVoucherId) ?? null,
    createdAt: year.createdAt.toISOString(),
    periods: periods
      .filter((period) => period.financialYearId === year.id)
      .map((period) => ({
        id: period.id,
        periodNo: period.periodNo,
        label: period.label,
        startDate: period.startDate,
        endDate: period.endDate,
        status: period.status,
      })),
  }));
}
