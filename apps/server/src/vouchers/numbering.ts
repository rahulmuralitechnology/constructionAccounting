import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { financialYears, voucherNumberSeries, uuidv7 } from '@ledgerworks/db';
import {
  DEFAULT_NUMBER_PADDING,
  defaultVoucherPrefix,
  VOUCHER_TYPES,
  type NumberingRule,
  type VoucherType,
} from '@ledgerworks/domain';
import type { Transaction } from '../companies/context';

type YearRow = typeof financialYears.$inferSelect;
type SeriesRow = typeof voucherNumberSeries.$inferSelect;

export const findYear = async (tx: Transaction, yearId: string) =>
  (await tx.select().from(financialYears).where(eq(financialYears.id, yearId)))[0];

export const findYearForDate = async (tx: Transaction, date: string) =>
  (
    await tx
      .select()
      .from(financialYears)
      .where(and(lte(financialYears.startDate, date), gte(financialYears.endDate, date)))
  )[0];

const toRule = (year: YearRow, type: VoucherType, row?: SeriesRow): NumberingRule => ({
  financialYearId: year.id,
  voucherType: type,
  prefix: row?.prefix ?? defaultVoucherPrefix(type, year.startDate, year.endDate),
  padding: row?.padding ?? DEFAULT_NUMBER_PADDING,
  nextNumber: row?.nextNumber ?? 1,
});

/** Rules for every voucher type in a year; types never used yet show their defaults. */
export async function listRules(tx: Transaction, year: YearRow): Promise<NumberingRule[]> {
  const rows = await tx
    .select()
    .from(voucherNumberSeries)
    .where(eq(voucherNumberSeries.financialYearId, year.id));
  return VOUCHER_TYPES.map(({ value }) =>
    toRule(
      year,
      value,
      rows.find((row) => row.voucherType === value),
    ),
  );
}

/** Creates the series with its defaults if needed, then locks it until the transaction ends. */
export async function lockSeries(tx: Transaction, year: YearRow, type: VoucherType) {
  const defaults = toRule(year, type);
  await tx
    .insert(voucherNumberSeries)
    .values({
      id: uuidv7(),
      companyId: year.companyId,
      financialYearId: year.id,
      voucherType: type,
      prefix: defaults.prefix,
      padding: defaults.padding,
      nextNumber: 1,
    })
    .onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(voucherNumberSeries)
    .where(
      and(
        eq(voucherNumberSeries.financialYearId, year.id),
        eq(voucherNumberSeries.voucherType, type),
      ),
    )
    .for('update');
  return row!;
}

export async function advanceSeries(tx: Transaction, series: SeriesRow) {
  await tx
    .update(voucherNumberSeries)
    .set({ nextNumber: sql`${voucherNumberSeries.nextNumber} + 1`, updatedAt: new Date() })
    .where(eq(voucherNumberSeries.id, series.id));
}
