import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  billLines,
  bills,
  creditNotes,
  customerReceipts,
  debitNotes,
  employeeGrades,
  equipmentHires,
  invoices,
  labourAttendance,
  ledgers,
  materialMovements,
  materials,
  parties,
  partyCompanySettings,
  partyNettings,
  payableRetentionReleases,
  paymentAllocations,
  projects,
  receiptAllocations,
  retentionReleases,
  supplierPayments,
  taxCodes,
  uuidv7,
  voucherLines,
  vouchers,
} from '@ledgerworks/db';
import type { ApiErrorBody, AuthUser } from '@ledgerworks/core';
import {
  currentPeriod,
  defaultOpeningBalanceType,
  signedPartyOpeningBalancePaise,
  describeDuplicate,
  diffRecords,
  duplicatePartyMessage,
  buildPartyLedger,
  employeeGradeLabel,
  EMPTY_PARTY,
  findPartyDuplicates,
  formatPaise,
  formatPartyField,
  normalizePartyInput,
  PARTY_CODE_PREFIX,
  PARTY_FIELD_LABELS,
  taxCodeLabel,
  todayInIndia,
  validateParty,
  validatePartyOpeningBalance,
  type AuditedPartyField,
  type Displayable,
  type OpeningBalanceType,
  type Party,
  type PartyInput,
  type PartyLedger,
  type PartyType,
  type PermissionAction,
  type VoucherLineInput,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { requirePermission, withCompany, type Transaction } from '../companies/context';
import { listAudit, recordAudit } from '../audit/audit';
import { resolveVoucherSourcesBatchInTx } from '../vouchers/linked-documents';
import { ensureStarterLedgerInTx, findOrCreateOpeningEquityLedgerInTx } from '../chart/chart';
import { listFinancialYears } from '../financial-years/years';
import { checkDefaultTaxCodeRefInTx } from '../tax/tax-codes';
import { checkDefaultTdsSectionRefInTx } from '../tax/tds';
import { insertLines, postDraft, PostingError } from '../vouchers/routes';

export interface PartyRouteOptions {
  db: Database;
  companyAccess: preHandlerHookHandler[];
}

const text = (max: number) => z.string().max(max).default('');

const partyBody = z.object({
  code: text(100),
  name: text(500),
  type: text(30),
  contactName: text(500),
  phone: text(100),
  email: text(500),
  address: text(2000),
  stateCode: text(10),
  pincode: text(20),
  pan: text(30),
  gstin: text(30),
  paymentTermsDays: z.number().nullable().default(null),
  creditLimitPaise: z.number().nullable().default(null),
  gradeId: z.string().max(100).nullable().optional(),
  defaultTaxCodeId: z.string().max(100).nullable().optional(),
  defaultTdsSection: z.string().max(40).nullable().optional(),
  openingBalancePaise: z.unknown().optional(),
  openingBalanceType: z.string().max(20).optional(),
  /** Set once the user has reviewed the possible duplicates and wants to save anyway. */
  allowDuplicate: z.boolean().default(false),
});
const duplicateBody = z.object({
  name: text(500),
  pan: text(30),
  gstin: text(30),
  phone: text(100),
  excludeId: z.uuid().optional(),
});
const partyParams = z.object({ partyId: z.uuid() });

const NOT_FOUND: ApiErrorBody = { code: 'NOT_FOUND', message: 'Party not found.' };

type PartyRow = typeof parties.$inferSelect;
type PartySettingsRow = Pick<
  typeof partyCompanySettings.$inferSelect,
  'gradeId' | 'defaultTaxCodeId'
>;

export const toParty = (
  row: PartyRow,
  companyId?: string,
  settings?: PartySettingsRow | null,
): Party => {
  const isOwnerCompany = !companyId || row.companyId === companyId;
  const effectiveGradeId =
    row.type !== 'employee'
      ? null
      : settings
        ? settings.gradeId
        : isOwnerCompany
          ? row.gradeId
          : null;
  const effectiveDefaultTaxCodeId = settings
    ? settings.defaultTaxCodeId
    : isOwnerCompany
      ? row.defaultTaxCodeId
      : null;

  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    contactName: row.contactName,
    phone: row.phone,
    email: row.email,
    address: row.address,
    stateCode: row.stateCode,
    pincode: row.pincode,
    pan: row.pan,
    gstin: row.gstin,
    paymentTermsDays: row.paymentTermsDays,
    creditLimitPaise: row.creditLimitPaise,
    gradeId: effectiveGradeId,
    defaultTaxCodeId: effectiveDefaultTaxCodeId,
    defaultTdsSection: row.defaultTdsSection,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
};

async function loadPartyOpeningBalancesMapInTx(
  tx: Transaction,
  asAt?: string,
): Promise<Map<string, number>> {
  const rows = await tx
    .select({
      partyId: voucherLines.partyId,
      amount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        sql`${voucherLines.partyId} is not null`,
        eq(vouchers.type, 'journal'),
        eq(vouchers.status, 'posted'),
        asAt ? sql`${vouchers.voucherDate} <= ${asAt}` : undefined,
        sql`(${vouchers.narration} like 'Opening balance%' or exists (select 1 from vouchers orig where orig.id = ${vouchers.reversalOfId} and orig.narration like 'Opening balance%'))`,
      ),
    )
    .groupBy(voucherLines.partyId);
  const map = new Map<string, number>();
  for (const row of rows) {
    if (row.partyId) map.set(row.partyId, Number(row.amount ?? 0));
  }
  return map;
}

async function loadPartySettlementMapsInTx(
  tx: Transaction,
  asAt?: string,
): Promise<{
  standaloneReceivableCredit: Map<string, number>;
  unallocatedPayment: Map<string, number>;
}> {
  const [standaloneRes, unallocPayRes] = await Promise.all([
    tx.execute(sql`
      select
        vl.party_id,
        coalesce(
          sum(
            case
              when l.nature = 'asset' and lower(l.name) not like '%retention%'
                then vl.credit_paise - vl.debit_paise
              else 0
            end
          ),
          0
        )::bigint as asset_net_credit,
        coalesce(
          sum(
            case
              when l.nature = 'liability' and lower(l.name) not like '%retention%'
                then vl.debit_paise - vl.credit_paise
              else 0
            end
          ),
          0
        )::bigint as liability_net_debit
      from voucher_lines vl
      inner join vouchers v on v.id = vl.voucher_id
      inner join ledgers l on l.id = vl.ledger_id
      where vl.party_id is not null
        and v.status = 'posted'
        ${asAt ? sql`and v.voucher_date <= ${asAt}` : sql``}
        and not (
          v.type = 'journal'
          and (
            v.narration like 'Opening balance%'
            or exists (
              select 1 from vouchers orig
              where orig.id = v.reversal_of_id
                and orig.narration like 'Opening balance%'
            )
          )
        )
        and voucher_linked_table(v.id) is null
      group by vl.party_id
    `),
    tx.execute(sql`
      with alloc as (
        select pa.payment_id, sum(pa.amount_paise) as allocated
        from payment_allocations pa
        group by pa.payment_id
      )
      select
        sp.party_id,
        coalesce(sum(greatest(0, sp.amount_paise - coalesce(a.allocated, 0))), 0)::bigint as unallocated_paise
      from supplier_payments sp
      left join alloc a on a.payment_id = sp.id
      where not exists (
        select 1 from vouchers rev
        where rev.reversal_of_id = sp.voucher_id
          and rev.status = 'posted'
      )
      ${asAt ? sql`and sp.payment_date <= ${asAt}` : sql``}
      group by sp.party_id
    `),
  ]);

  const standaloneReceivableCredit = new Map<string, number>();
  const unallocatedPayment = new Map<string, number>();

  for (const raw of (standaloneRes.rows ?? []) as Array<{
    party_id?: string;
    asset_net_credit?: string;
    liability_net_debit?: string;
  }>) {
    if (!raw.party_id) continue;
    const assetNet = Number(raw.asset_net_credit ?? 0);
    const liabNet = Number(raw.liability_net_debit ?? 0);
    if (assetNet !== 0) standaloneReceivableCredit.set(raw.party_id, assetNet);
    if (liabNet !== 0) {
      unallocatedPayment.set(raw.party_id, (unallocatedPayment.get(raw.party_id) ?? 0) + liabNet);
    }
  }
  for (const raw of (unallocPayRes.rows ?? []) as Array<{
    party_id?: string;
    unallocated_paise?: string;
  }>) {
    if (!raw.party_id) continue;
    const unalloc = Number(raw.unallocated_paise ?? 0);
    if (unalloc !== 0) {
      unallocatedPayment.set(raw.party_id, (unallocatedPayment.get(raw.party_id) ?? 0) + unalloc);
    }
  }

  return { standaloneReceivableCredit, unallocatedPayment };
}

export async function listPartiesInTx(
  tx: Transaction,
  companyId: string,
  orderBy: 'code' | 'name' = 'code',
  asAt?: string,
): Promise<Party[]> {
  const rows = await tx
    .select({
      party: parties,
      settings: {
        partyId: partyCompanySettings.partyId,
        gradeId: partyCompanySettings.gradeId,
        defaultTaxCodeId: partyCompanySettings.defaultTaxCodeId,
      },
    })
    .from(parties)
    .leftJoin(partyCompanySettings, eq(partyCompanySettings.partyId, parties.id))
    .orderBy(asc(orderBy === 'name' ? parties.name : parties.code));
  if (rows.length === 0) return [];
  const [openingMap, settlements] = await Promise.all([
    loadPartyOpeningBalancesMapInTx(tx, asAt),
    loadPartySettlementMapsInTx(tx, asAt),
  ]);
  return rows.map((row) => ({
    ...toParty(row.party, companyId, row.settings),
    openingBalancePaise: openingMap.get(row.party.id) ?? 0,
    standaloneReceivableCreditPaise: settlements.standaloneReceivableCredit.get(row.party.id) ?? 0,
    unallocatedPaymentPaise: settlements.unallocatedPayment.get(row.party.id) ?? 0,
  }));
}

async function loadPartyOpeningBalanceInTx(tx: Transaction, partyId: string): Promise<number> {
  const [row] = await tx
    .select({
      amount: sql<string>`coalesce(sum(${voucherLines.debitPaise} - ${voucherLines.creditPaise}), 0)`,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .where(
      and(
        eq(voucherLines.partyId, partyId),
        eq(vouchers.type, 'journal'),
        eq(vouchers.status, 'posted'),
        sql`(${vouchers.narration} like 'Opening balance%' or exists (select 1 from vouchers orig where orig.id = ${vouchers.reversalOfId} and orig.narration like 'Opening balance%'))`,
      ),
    );
  return Number(row?.amount ?? 0);
}

function formatPartyOpeningLabel(signedPaise: number): string {
  if (signedPaise === 0) return formatPaise(0);
  return signedPaise < 0 ? `${formatPaise(-signedPaise)} Cr` : `${formatPaise(signedPaise)} Dr`;
}

export async function loadPartyInTx(
  tx: Transaction,
  companyId: string,
  partyId: string,
): Promise<Party | null> {
  const [row] = await tx
    .select({
      party: parties,
      settings: {
        partyId: partyCompanySettings.partyId,
        gradeId: partyCompanySettings.gradeId,
        defaultTaxCodeId: partyCompanySettings.defaultTaxCodeId,
      },
    })
    .from(parties)
    .leftJoin(partyCompanySettings, eq(partyCompanySettings.partyId, parties.id))
    .where(eq(parties.id, partyId));
  if (!row) return null;
  const openingBalancePaise = await loadPartyOpeningBalanceInTx(tx, partyId);
  return { ...toParty(row.party, companyId, row.settings), openingBalancePaise };
}

const partyChanges = (
  before: PartyInput | null,
  after: PartyInput,
  gradeLabels: ReadonlyMap<string, string> = new Map(),
  taxCodeLabels: ReadonlyMap<string, string> = new Map(),
) =>
  diffRecords(before, after, PARTY_FIELD_LABELS, (field: AuditedPartyField, value: Displayable) => {
    if (field === 'gradeId') {
      if (value === null || value === undefined || value === '') return null;
      return gradeLabels.get(String(value)) ?? String(value);
    }
    if (field === 'defaultTaxCodeId') {
      if (value === null || value === undefined || value === '') return null;
      return taxCodeLabels.get(String(value)) ?? String(value);
    }
    return formatPartyField(field, value);
  });

export class PartyError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

function validatedParty(
  body: unknown,
  options: { validateOpeningBalance?: boolean } = {},
): {
  input: PartyInput;
  allowDuplicate: boolean;
  openingBalancePaise: number;
  openingBalanceType: OpeningBalanceType;
} {
  const parsed = partyBody.safeParse(body);
  const {
    allowDuplicate,
    openingBalancePaise: rawOpeningAmount,
    openingBalanceType: rawOpeningType,
    ...fields
  } = parsed.success
    ? parsed.data
    : {
        ...EMPTY_PARTY,
        type: '',
        allowDuplicate: false,
        openingBalancePaise: undefined,
        openingBalanceType: undefined,
      };
  const openingBalancePaise =
    rawOpeningAmount === undefined
      ? 0
      : typeof rawOpeningAmount === 'number'
        ? rawOpeningAmount
        : Number.NaN;
  const input = normalizePartyInput(fields as PartyInput);
  const fieldErrors: Record<string, string> = { ...validateParty(input) };
  if (options.validateOpeningBalance) {
    Object.assign(
      fieldErrors,
      validatePartyOpeningBalance({
        openingBalancePaise,
        openingBalanceType: rawOpeningType as OpeningBalanceType | undefined,
      }),
    );
  }
  const openingBalanceType: OpeningBalanceType =
    rawOpeningType === 'debit' || rawOpeningType === 'credit'
      ? rawOpeningType
      : defaultOpeningBalanceType(input.type);
  if (Object.keys(fieldErrors).length === 0) {
    return { input, allowDuplicate, openingBalancePaise, openingBalanceType };
  }
  throw new PartyError(400, {
    code: 'VALIDATION_FAILED',
    message: 'Check the highlighted fields.',
    fieldErrors,
  });
}

function partyCodeConflict(code: string) {
  const message = `This company already has a party with code ${code}.`;
  return new PartyError(409, {
    code: 'CONFLICT',
    message,
    fieldErrors: { code: message },
  });
}

function sendConflict(reply: FastifyReply, error: unknown, code: string) {
  if (error instanceof PartyError) return reply.code(error.status).send(error.body);
  if (error instanceof PostingError) {
    return reply
      .code(error.status)
      .send({ code: error.code, message: error.message } satisfies ApiErrorBody);
  }
  if ((error as { cause?: { code?: string } }).cause?.code !== '23505') throw error;
  const conflict = code
    ? partyCodeConflict(code)
    : new PartyError(409, {
        code: 'CONFLICT',
        message: 'A contact with this code already exists. Please try again.',
      });
  return reply.code(conflict.status).send(conflict.body);
}

/** Generates the next unique sequential party code (e.g. SUP-001, CLI-001) for `type`. */
export async function generatePartyCodeInTx(tx: Transaction, type: PartyType): Promise<string> {
  const prefix = PARTY_CODE_PREFIX[type] ?? 'PTY';
  const existingRows = await tx.select({ code: parties.code }).from(parties);
  const used = new Set(existingRows.map((row) => row.code.toUpperCase()));
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  let maxSeq = 0;
  for (const code of used) {
    const match = code.match(pattern);
    if (!match) continue;
    const seq = Number.parseInt(match[1]!, 10);
    if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
  }
  let next = maxSeq + 1;
  while (true) {
    const candidate = `${prefix}-${String(next).padStart(3, '0')}`;
    if (candidate.length <= 20 && !used.has(candidate)) {
      return candidate;
    }
    next++;
  }
}

async function resolveOpeningBalanceDateInTx(tx: Transaction): Promise<string> {
  const years = await listFinancialYears(tx);
  const openYears = years.filter((year) => year.status === 'open');
  if (openYears.length === 0) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: 'No open accounting period is available to record an opening balance.',
      fieldErrors: {
        openingBalancePaise: 'No open accounting period is available to record an opening balance.',
      },
    });
  }
  const today = todayInIndia();
  const current = currentPeriod(openYears, today);
  const targetYear = current?.year ?? openYears[0]!;
  if (targetYear.periods[0]?.status === 'open') {
    return targetYear.startDate;
  }
  if (current?.period?.status === 'open') {
    return today;
  }
  const openInTarget = targetYear.periods.find((period) => period.status === 'open');
  if (openInTarget) return openInTarget.startDate;
  for (const year of openYears) {
    const openPeriod = year.periods.find((period) => period.status === 'open');
    if (openPeriod) return openPeriod.startDate;
  }
  throw new PartyError(400, {
    code: 'VALIDATION_FAILED',
    message: 'No open accounting period is available to record an opening balance.',
    fieldErrors: {
      openingBalancePaise: 'No open accounting period is available to record an opening balance.',
    },
  });
}

/** Posts a balanced journal voucher recording the contact's opening balance against Opening Balance Equity. */
async function recordPartyOpeningBalanceInTx(
  tx: Transaction,
  params: {
    companyId: string;
    party: { id: string; name: string; type: PartyType };
    openingBalancePaise: number;
    openingBalanceType: OpeningBalanceType;
    actor: AuthUser;
    narrationPrefix?: string;
    openingBalanceDate?: string;
  },
): Promise<string> {
  const {
    companyId,
    party,
    openingBalancePaise,
    openingBalanceType,
    actor,
    narrationPrefix,
    openingBalanceDate,
  } = params;
  const explicitDate =
    typeof openingBalanceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(openingBalanceDate)
      ? openingBalanceDate
      : null;
  const [voucherDate, controlLedger, equityLedger] = await Promise.all([
    explicitDate ? Promise.resolve(explicitDate) : resolveOpeningBalanceDateInTx(tx),
    ensureStarterLedgerInTx(
      tx,
      companyId,
      party.type === 'customer' ? 'Trade Receivables' : 'Trade Payables',
    ),
    findOrCreateOpeningEquityLedgerInTx(tx, companyId, actor),
  ]);

  const lines: VoucherLineInput[] =
    openingBalanceType === 'debit'
      ? [
          {
            ledgerId: controlLedger.id,
            debitPaise: openingBalancePaise,
            creditPaise: 0,
            partyId: party.id,
          },
          {
            ledgerId: equityLedger.id,
            debitPaise: 0,
            creditPaise: openingBalancePaise,
            partyId: null,
          },
        ]
      : [
          {
            ledgerId: equityLedger.id,
            debitPaise: openingBalancePaise,
            creditPaise: 0,
            partyId: null,
          },
          {
            ledgerId: controlLedger.id,
            debitPaise: 0,
            creditPaise: openingBalancePaise,
            partyId: party.id,
          },
        ];

  const voucherId = uuidv7();
  await tx.insert(vouchers).values({
    id: voucherId,
    companyId,
    type: 'journal',
    status: 'draft',
    voucherDate,
    narration: `${narrationPrefix ?? 'Opening balance'} — ${party.name}`,
    createdBy: actor.id,
  });
  await insertLines(tx, companyId, voucherId, lines);
  const [draft] = await tx.select().from(vouchers).where(eq(vouchers.id, voucherId));
  const attempt = { number: '' };
  return postDraft(tx, draft!, actor, attempt, { system: true });
}

async function duplicatesOf(
  tx: Transaction,
  companyId: string,
  input: PartyInput,
  excludeId?: string,
) {
  const all = await listPartiesInTx(tx, companyId);
  return findPartyDuplicates(input, all, excludeId);
}

/** Refuses likely duplicates until the user confirms; returns a note for the history. */
async function checkPartyDuplicates(
  tx: Transaction,
  companyId: string,
  input: PartyInput,
  allowDuplicate: boolean,
  excludeId?: string,
) {
  const duplicates = await duplicatesOf(tx, companyId, input, excludeId);
  if (duplicates.length === 0) return undefined;
  if (!allowDuplicate) {
    throw new PartyError(409, {
      code: 'POSSIBLE_DUPLICATE',
      message: duplicatePartyMessage(duplicates),
    });
  }
  return `Saved after reviewing possible duplicates: ${duplicates.map(describeDuplicate).join('; ')}`;
}

async function validatePartyGrade(
  tx: Transaction,
  gradeId: string | null | undefined,
  currentGradeId?: string | null,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const idsToLoad = [gradeId, currentGradeId].filter(
    (id): id is string => Boolean(id) && z.uuid().safeParse(id).success,
  );
  if (gradeId && !z.uuid().safeParse(gradeId).success) {
    const message = 'Choose a TA/DA grade from this company.';
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: { gradeId: message },
    });
  }
  for (const id of new Set(idsToLoad)) {
    const [row] = await tx
      .select({
        id: employeeGrades.id,
        code: employeeGrades.code,
        name: employeeGrades.name,
        active: employeeGrades.active,
      })
      .from(employeeGrades)
      .where(eq(employeeGrades.id, id));
    if (row) {
      labels.set(row.id, employeeGradeLabel(row));
      if (id === gradeId && !row.active && id !== currentGradeId) {
        const message = `${employeeGradeLabel(row)} is inactive, so it cannot be assigned.`;
        throw new PartyError(400, {
          code: 'VALIDATION_FAILED',
          message,
          fieldErrors: { gradeId: message },
        });
      }
    } else if (id === gradeId) {
      const message = 'Choose a TA/DA grade from this company.';
      throw new PartyError(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { gradeId: message },
      });
    }
  }
  return labels;
}

async function validatePartyTaxCode(
  tx: Transaction,
  defaultTaxCodeId: string | null | undefined,
  currentTaxCodeId?: string | null,
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const { error, taxCode } = await checkDefaultTaxCodeRefInTx(
    tx,
    defaultTaxCodeId,
    currentTaxCodeId,
  );
  if (error) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: error,
      fieldErrors: { defaultTaxCodeId: error },
    });
  }
  if (taxCode) labels.set(taxCode.id, taxCodeLabel(taxCode));
  if (
    currentTaxCodeId &&
    currentTaxCodeId !== defaultTaxCodeId &&
    z.uuid().safeParse(currentTaxCodeId).success
  ) {
    const [prev] = await tx
      .select({ id: taxCodes.id, code: taxCodes.code, name: taxCodes.name })
      .from(taxCodes)
      .where(eq(taxCodes.id, currentTaxCodeId));
    if (prev) labels.set(prev.id, taxCodeLabel(prev));
  }
  return labels;
}

export async function createPartyInTx(
  tx: Transaction,
  companyId: string,
  actor: AuthUser,
  body: unknown,
  partyId?: string,
): Promise<Party> {
  const { input, allowDuplicate, openingBalancePaise, openingBalanceType } = validatedParty(body, {
    validateOpeningBalance: true,
  });
  const [gradeLabels, taxCodeLabels, tdsCheck] = await Promise.all([
    validatePartyGrade(tx, input.gradeId),
    validatePartyTaxCode(tx, input.defaultTaxCodeId),
    checkDefaultTdsSectionRefInTx(tx, input.defaultTdsSection),
  ]);
  if (tdsCheck.error) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: tdsCheck.error,
      fieldErrors: { defaultTdsSection: tdsCheck.error },
    });
  }
  let resolvedCode = input.code;
  if (resolvedCode) {
    const [sameCode] = await tx
      .select({ id: parties.id })
      .from(parties)
      .where(eq(parties.code, resolvedCode));
    if (sameCode) throw partyCodeConflict(resolvedCode);
  } else {
    resolvedCode = await generatePartyCodeInTx(tx, input.type);
  }
  const normalizedInput: PartyInput = {
    ...input,
    code: resolvedCode,
    defaultTdsSection: tdsCheck.section,
  };
  const note = await checkPartyDuplicates(tx, companyId, normalizedInput, allowDuplicate);
  const [row] = await tx
    .insert(parties)
    .values({
      id: partyId ?? uuidv7(),
      companyId,
      ...normalizedInput,
      gradeId: normalizedInput.gradeId ?? null,
      defaultTaxCodeId: normalizedInput.defaultTaxCodeId ?? null,
      defaultTdsSection: normalizedInput.defaultTdsSection ?? null,
    })
    .returning();
  if (normalizedInput.gradeId != null || normalizedInput.defaultTaxCodeId != null) {
    await tx.insert(partyCompanySettings).values({
      companyId,
      partyId: row!.id,
      gradeId: normalizedInput.gradeId ?? null,
      defaultTaxCodeId: normalizedInput.defaultTaxCodeId ?? null,
    });
  }
  const changes = partyChanges(null, normalizedInput, gradeLabels, taxCodeLabels);
  if (openingBalancePaise > 0) {
    const voucherNumber = await recordPartyOpeningBalanceInTx(tx, {
      companyId,
      party: { id: row!.id, name: row!.name, type: row!.type },
      openingBalancePaise,
      openingBalanceType,
      openingBalanceDate:
        typeof (body as { openingBalanceDate?: unknown } | null)?.openingBalanceDate === 'string'
          ? (body as { openingBalanceDate?: string }).openingBalanceDate || undefined
          : undefined,
      actor,
    });
    changes.push({
      field: 'openingBalance',
      label: 'Opening balance',
      before: null,
      after: `${formatPaise(openingBalancePaise)} ${openingBalanceType === 'debit' ? 'Dr' : 'Cr'} (${voucherNumber})`,
    });
  }
  await recordAudit(tx, {
    companyId,
    entityType: 'party',
    entityId: row!.id,
    action: 'create',
    actor,
    changes,
    summary: note,
  });
  return toParty(row!, companyId, {
    gradeId: normalizedInput.gradeId ?? null,
    defaultTaxCodeId: normalizedInput.defaultTaxCodeId ?? null,
  });
}

export async function updatePartyInTx(
  tx: Transaction,
  companyId: string,
  partyId: string,
  actor: AuthUser,
  body: unknown,
): Promise<Party> {
  const rawBodyObj = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const hasOpeningInput = rawBodyObj.openingBalancePaise !== undefined;
  const { input, allowDuplicate, openingBalancePaise, openingBalanceType } = validatedParty(body, {
    validateOpeningBalance: hasOpeningInput,
  });
  const [current] = await tx.select().from(parties).where(eq(parties.id, partyId)).for('update');
  if (!current) throw new PartyError(404, NOT_FOUND);
  const [currentSettings] = await tx
    .select({
      gradeId: partyCompanySettings.gradeId,
      defaultTaxCodeId: partyCompanySettings.defaultTaxCodeId,
    })
    .from(partyCompanySettings)
    .where(eq(partyCompanySettings.partyId, partyId));
  const currentParty = toParty(current, companyId, currentSettings ?? null);

  const [gradeLabels, taxCodeLabels, tdsCheck] = await Promise.all([
    validatePartyGrade(tx, input.gradeId, currentParty.gradeId),
    validatePartyTaxCode(tx, input.defaultTaxCodeId, currentParty.defaultTaxCodeId),
    checkDefaultTdsSectionRefInTx(tx, input.defaultTdsSection, currentParty.defaultTdsSection),
  ]);
  if (tdsCheck.error) {
    throw new PartyError(400, {
      code: 'VALIDATION_FAILED',
      message: tdsCheck.error,
      fieldErrors: { defaultTdsSection: tdsCheck.error },
    });
  }
  if (current.type !== 'customer' && input.type === 'customer') {
    const usedCheck = await tx.execute(
      sql`select party_used_outside_company(${current.id}::uuid, ${companyId}::uuid) as used`,
    );
    const usedRow = (usedCheck.rows?.[0] ?? null) as { used?: boolean } | null;
    if (usedRow?.used) {
      const message =
        'This contact is used in another company, so its type cannot be changed to Client.';
      throw new PartyError(400, {
        code: 'VALIDATION_FAILED',
        message,
        fieldErrors: { type: message },
      });
    }
  }
  const normalizedInput: PartyInput = {
    ...input,
    code: input.code || current.code,
    defaultTdsSection: tdsCheck.section,
  };
  const currentOpeningSigned = await loadPartyOpeningBalanceInTx(tx, current.id);
  const nextOpeningSigned = hasOpeningInput
    ? signedPartyOpeningBalancePaise(openingBalancePaise, openingBalanceType)
    : currentOpeningSigned;
  const openingDelta = nextOpeningSigned - currentOpeningSigned;

  const changes = partyChanges(currentParty, normalizedInput, gradeLabels, taxCodeLabels);
  if (openingDelta !== 0) {
    changes.push({
      field: 'openingBalance',
      label: 'Opening balance',
      before: formatPartyOpeningLabel(currentOpeningSigned),
      after: formatPartyOpeningLabel(nextOpeningSigned),
    });
  }
  if (changes.length === 0) {
    return { ...currentParty, openingBalancePaise: currentOpeningSigned };
  }
  const [sameCode] = await tx
    .select({ id: parties.id })
    .from(parties)
    .where(and(eq(parties.code, normalizedInput.code), ne(parties.id, current.id)));
  if (sameCode) throw partyCodeConflict(normalizedInput.code);
  const note = await checkPartyDuplicates(
    tx,
    companyId,
    normalizedInput,
    allowDuplicate,
    current.id,
  );
  const nextGradeId =
    normalizedInput.type === 'employee' ? (normalizedInput.gradeId ?? null) : null;
  const nextTaxCodeId = normalizedInput.defaultTaxCodeId ?? null;
  const updateOwnerFields = current.companyId === companyId || normalizedInput.type === 'customer';
  const now = new Date();
  const [updated] = await tx
    .update(parties)
    .set({
      code: normalizedInput.code,
      name: normalizedInput.name,
      type: normalizedInput.type,
      contactName: normalizedInput.contactName,
      phone: normalizedInput.phone,
      email: normalizedInput.email,
      address: normalizedInput.address,
      stateCode: normalizedInput.stateCode,
      pincode: normalizedInput.pincode,
      pan: normalizedInput.pan,
      gstin: normalizedInput.gstin,
      paymentTermsDays: normalizedInput.paymentTermsDays,
      creditLimitPaise: normalizedInput.creditLimitPaise,
      defaultTdsSection: normalizedInput.defaultTdsSection ?? null,
      ...(current.type !== 'customer' && normalizedInput.type === 'customer' ? { companyId } : {}),
      ...(updateOwnerFields
        ? { gradeId: nextGradeId, defaultTaxCodeId: nextTaxCodeId }
        : normalizedInput.type !== 'employee'
          ? { gradeId: null }
          : {}),
      updatedAt: now,
    })
    .where(eq(parties.id, current.id))
    .returning();
  await tx
    .insert(partyCompanySettings)
    .values({
      companyId,
      partyId: current.id,
      gradeId: nextGradeId,
      defaultTaxCodeId: nextTaxCodeId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [partyCompanySettings.companyId, partyCompanySettings.partyId],
      set: {
        gradeId: nextGradeId,
        defaultTaxCodeId: nextTaxCodeId,
        updatedAt: now,
      },
    });
  if (openingDelta !== 0) {
    await recordPartyOpeningBalanceInTx(tx, {
      companyId,
      party: { id: current.id, name: updated!.name, type: updated!.type },
      openingBalancePaise: Math.abs(openingDelta),
      openingBalanceType: openingDelta > 0 ? 'debit' : 'credit',
      openingBalanceDate:
        typeof rawBodyObj.openingBalanceDate === 'string'
          ? rawBodyObj.openingBalanceDate || undefined
          : undefined,
      actor,
      narrationPrefix:
        currentOpeningSigned === 0 ? 'Opening balance' : 'Opening balance adjustment',
    });
  }
  await recordAudit(tx, {
    companyId,
    entityType: 'party',
    entityId: current.id,
    action: 'edit',
    actor,
    changes,
    summary: note,
  });
  return {
    ...toParty(updated!, companyId, { gradeId: nextGradeId, defaultTaxCodeId: nextTaxCodeId }),
    openingBalancePaise: nextOpeningSigned,
  };
}

export async function loadPartyLedgerInTx(
  tx: Transaction,
  partyId: string,
  companyId?: string,
): Promise<PartyLedger | null> {
  const [party] = await tx.select({ id: parties.id }).from(parties).where(eq(parties.id, partyId));
  if (!party) return null;
  const lines = await tx
    .select({
      voucherId: vouchers.id,
      voucherNumber: vouchers.number,
      voucherType: vouchers.type,
      voucherDate: vouchers.voucherDate,
      narration: vouchers.narration,
      reversalOfId: vouchers.reversalOfId,
      lineNo: voucherLines.lineNo,
      ledgerName: ledgers.name,
      ledgerNature: ledgers.nature,
      debitPaise: voucherLines.debitPaise,
      creditPaise: voucherLines.creditPaise,
    })
    .from(voucherLines)
    .innerJoin(vouchers, eq(vouchers.id, voucherLines.voucherId))
    .innerJoin(ledgers, eq(ledgers.id, voucherLines.ledgerId))
    .where(and(eq(voucherLines.partyId, party.id), eq(vouchers.status, 'posted')));
  if (lines.length === 0) return buildPartyLedger([]);

  const voucherIds = [...new Set(lines.map((line) => line.voucherId))];
  const [reversalRows, sourceDocs] = await Promise.all([
    tx
      .select({ reversalOfId: vouchers.reversalOfId })
      .from(vouchers)
      .where(and(inArray(vouchers.reversalOfId, voucherIds), eq(vouchers.status, 'posted'))),
    companyId
      ? resolveVoucherSourcesBatchInTx(tx, companyId, voucherIds)
      : Promise.resolve(new Map()),
  ]);
  const reversedVoucherIds = new Set(
    reversalRows.map((r) => r.reversalOfId).filter((id): id is string => Boolean(id)),
  );
  const [
    voucherLineProjects,
    directBills,
    paymentBills,
    debitNoteBills,
    payableRetentionBills,
    invoiceProjects,
    receiptProjects,
    receiptAllocProjects,
    creditNoteProjects,
    retentionProjects,
    nettingLinks,
  ] = await Promise.all([
    tx
      .select({ voucherId: voucherLines.voucherId, projectName: projects.name })
      .from(voucherLines)
      .innerJoin(projects, eq(projects.id, voucherLines.projectId))
      .where(inArray(voucherLines.voucherId, voucherIds)),
    tx
      .select({ voucherId: bills.voucherId, billId: bills.id })
      .from(bills)
      .where(inArray(bills.voucherId, voucherIds)),
    tx
      .select({ voucherId: supplierPayments.voucherId, billId: paymentAllocations.billId })
      .from(supplierPayments)
      .innerJoin(paymentAllocations, eq(paymentAllocations.paymentId, supplierPayments.id))
      .where(inArray(supplierPayments.voucherId, voucherIds)),
    tx
      .select({ voucherId: debitNotes.voucherId, billId: debitNotes.billId })
      .from(debitNotes)
      .where(inArray(debitNotes.voucherId, voucherIds)),
    tx
      .select({
        voucherId: payableRetentionReleases.voucherId,
        billId: payableRetentionReleases.billId,
      })
      .from(payableRetentionReleases)
      .where(inArray(payableRetentionReleases.voucherId, voucherIds)),
    tx
      .select({ voucherId: invoices.voucherId, projectName: projects.name })
      .from(invoices)
      .innerJoin(projects, eq(projects.id, invoices.projectId))
      .where(inArray(invoices.voucherId, voucherIds)),
    tx
      .select({ voucherId: customerReceipts.voucherId, projectName: projects.name })
      .from(customerReceipts)
      .innerJoin(projects, eq(projects.id, customerReceipts.projectId))
      .where(inArray(customerReceipts.voucherId, voucherIds)),
    tx
      .select({ voucherId: customerReceipts.voucherId, projectName: projects.name })
      .from(customerReceipts)
      .innerJoin(receiptAllocations, eq(receiptAllocations.receiptId, customerReceipts.id))
      .innerJoin(invoices, eq(invoices.id, receiptAllocations.invoiceId))
      .innerJoin(projects, eq(projects.id, invoices.projectId))
      .where(inArray(customerReceipts.voucherId, voucherIds)),
    tx
      .select({ voucherId: creditNotes.voucherId, projectName: projects.name })
      .from(creditNotes)
      .innerJoin(invoices, eq(invoices.id, creditNotes.invoiceId))
      .innerJoin(projects, eq(projects.id, invoices.projectId))
      .where(inArray(creditNotes.voucherId, voucherIds)),
    tx
      .select({ voucherId: retentionReleases.voucherId, projectName: projects.name })
      .from(retentionReleases)
      .innerJoin(invoices, eq(invoices.id, retentionReleases.invoiceId))
      .innerJoin(projects, eq(projects.id, invoices.projectId))
      .where(inArray(retentionReleases.voucherId, voucherIds)),
    tx
      .select({
        voucherId: partyNettings.voucherId,
        billId: partyNettings.billId,
        invoiceProjectName: projects.name,
      })
      .from(partyNettings)
      .leftJoin(invoices, eq(invoices.id, partyNettings.invoiceId))
      .leftJoin(projects, eq(projects.id, invoices.projectId))
      .where(inArray(partyNettings.voucherId, voucherIds)),
  ]);

  const allBillLinks: Array<{ voucherId: string | null; billId: string }> = [
    ...directBills,
    ...paymentBills,
    ...debitNoteBills,
    ...payableRetentionBills,
    ...nettingLinks
      .filter((row): row is typeof row & { billId: string } => Boolean(row.billId))
      .map((row) => ({ voucherId: row.voucherId, billId: row.billId })),
  ];
  const allBillIds = [...new Set(allBillLinks.map((row) => row.billId))];

  const projectNamesByBill = new Map<string, Set<string>>();
  const activitiesByBill = new Map<string, string[]>();
  const workersByBill = new Map<string, number>();

  const addUniqueText = (map: Map<string, string[]>, key: string, raw: string | null) => {
    const textValue = (raw ?? '').trim();
    if (!textValue) return;
    const list = map.get(key) ?? [];
    const lower = textValue.toLowerCase();
    if (!list.some((item) => item.toLowerCase() === lower)) {
      list.push(textValue);
      map.set(key, list);
    }
  };

  if (allBillIds.length > 0) {
    const [billLineProjects, attendanceRows, equipmentHireRows, materialReceiptRows] =
      await Promise.all([
        tx
          .select({ billId: billLines.billId, projectName: projects.name })
          .from(billLines)
          .innerJoin(projects, eq(projects.id, billLines.projectId))
          .where(inArray(billLines.billId, allBillIds)),
        tx
          .select({
            billId: labourAttendance.billedBillId,
            projectName: projects.name,
            activity: labourAttendance.activity,
            workers: labourAttendance.workers,
          })
          .from(labourAttendance)
          .leftJoin(projects, eq(projects.id, labourAttendance.projectId))
          .where(inArray(labourAttendance.billedBillId, allBillIds))
          .orderBy(
            asc(labourAttendance.workDate),
            asc(labourAttendance.createdAt),
            asc(labourAttendance.id),
          ),
        tx
          .select({
            billId: equipmentHires.billId,
            projectName: projects.name,
            equipment: equipmentHires.equipment,
          })
          .from(equipmentHires)
          .leftJoin(projects, eq(projects.id, equipmentHires.projectId))
          .where(inArray(equipmentHires.billId, allBillIds))
          .orderBy(
            asc(equipmentHires.startDate),
            asc(equipmentHires.createdAt),
            asc(equipmentHires.id),
          ),
        tx
          .select({
            billId: materialMovements.billId,
            projectName: projects.name,
            materialName: materials.name,
          })
          .from(materialMovements)
          .leftJoin(projects, eq(projects.id, materialMovements.projectId))
          .leftJoin(materials, eq(materials.id, materialMovements.materialId))
          .where(
            and(
              eq(materialMovements.kind, 'receipt'),
              inArray(materialMovements.billId, allBillIds),
            ),
          )
          .orderBy(
            asc(materialMovements.movementDate),
            asc(materialMovements.createdAt),
            asc(materialMovements.id),
          ),
      ]);

    for (const row of billLineProjects) {
      if (!row.projectName) continue;
      const set = projectNamesByBill.get(row.billId) ?? new Set<string>();
      set.add(row.projectName);
      projectNamesByBill.set(row.billId, set);
    }
    for (const row of attendanceRows) {
      if (!row.billId) continue;
      if (row.projectName) {
        const set = projectNamesByBill.get(row.billId) ?? new Set<string>();
        set.add(row.projectName);
        projectNamesByBill.set(row.billId, set);
      }
      addUniqueText(activitiesByBill, row.billId, row.activity);
      workersByBill.set(row.billId, (workersByBill.get(row.billId) ?? 0) + row.workers);
    }
    for (const row of equipmentHireRows) {
      if (!row.billId) continue;
      if (row.projectName) {
        const set = projectNamesByBill.get(row.billId) ?? new Set<string>();
        set.add(row.projectName);
        projectNamesByBill.set(row.billId, set);
      }
      addUniqueText(activitiesByBill, row.billId, row.equipment);
    }
    for (const row of materialReceiptRows) {
      if (!row.billId) continue;
      if (row.projectName) {
        const set = projectNamesByBill.get(row.billId) ?? new Set<string>();
        set.add(row.projectName);
        projectNamesByBill.set(row.billId, set);
      }
      addUniqueText(activitiesByBill, row.billId, row.materialName);
    }
  }

  const projectNamesByVoucher = new Map<string, Set<string>>();
  const addVoucherProject = (voucherId: string | null, name: string | null | undefined) => {
    if (!voucherId || !name) return;
    const set = projectNamesByVoucher.get(voucherId) ?? new Set<string>();
    set.add(name);
    projectNamesByVoucher.set(voucherId, set);
  };

  for (const row of [
    ...voucherLineProjects,
    ...invoiceProjects,
    ...receiptProjects,
    ...receiptAllocProjects,
    ...creditNoteProjects,
    ...retentionProjects,
  ]) {
    addVoucherProject(row.voucherId, row.projectName);
  }
  for (const row of nettingLinks) {
    addVoucherProject(row.voucherId, row.invoiceProjectName);
  }

  const workTypesByVoucher = new Map<string, string[]>();
  for (const link of allBillLinks) {
    if (!link.voucherId) continue;
    for (const name of projectNamesByBill.get(link.billId) ?? []) {
      addVoucherProject(link.voucherId, name);
    }
    for (const activity of activitiesByBill.get(link.billId) ?? []) {
      addUniqueText(workTypesByVoucher, link.voucherId, activity);
    }
  }

  // Only attach worker counts to direct bill vouchers so payments/adjustments never double-count.
  const workersByVoucher = new Map<string, number>();
  for (const link of directBills) {
    if (!link.voucherId) continue;
    const count = workersByBill.get(link.billId);
    if (count != null) {
      workersByVoucher.set(link.voucherId, (workersByVoucher.get(link.voucherId) ?? 0) + count);
    }
  }

  return buildPartyLedger(
    lines.map((line) => {
      const projectSet = projectNamesByVoucher.get(line.voucherId);
      const workTypes = workTypesByVoucher.get(line.voucherId);
      const { reversalOfId, ...rest } = line;
      return {
        ...rest,
        projectName: projectSet && projectSet.size > 0 ? [...projectSet].join(', ') : null,
        workType: workTypes && workTypes.length > 0 ? workTypes.join(', ') : null,
        workers: workersByVoucher.get(line.voucherId) ?? null,
        isReversed: reversedVoucherIds.has(line.voucherId),
        isReversal: Boolean(reversalOfId),
        sourceDocument: sourceDocs.get(line.voucherId) ?? null,
      };
    }),
  );
}

export function registerPartyRoutes(app: FastifyInstance, options: PartyRouteOptions) {
  const { db, companyAccess } = options;
  const allowed = (action: PermissionAction) => ({
    preHandler: [...companyAccess, requirePermission('accounting', action)],
  });

  app.get('/c/:companyId/parties', allowed('view'), async (request) => {
    const q = request.query as { asAt?: string } | undefined;
    const asAt =
      typeof q?.asAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q.asAt) ? q.asAt : undefined;
    return withCompany(db, request.company!.id, (tx) =>
      listPartiesInTx(tx, request.company!.id, 'name', asAt),
    );
  });

  app.post('/c/:companyId/parties/duplicates', allowed('view'), async (request) => {
    const parsed = duplicateBody.safeParse(request.body);
    if (!parsed.success) return [];
    const { excludeId, ...fields } = parsed.data;
    const input = normalizePartyInput({ ...EMPTY_PARTY, ...fields });
    return withCompany(db, request.company!.id, (tx) =>
      duplicatesOf(tx, request.company!.id, input, excludeId),
    );
  });

  app.post('/c/:companyId/parties', allowed('create'), async (request, reply) => {
    const companyId = request.company!.id;
    let code = '';
    try {
      code = validatedParty(request.body, { validateOpeningBalance: true }).input.code;
      const created = await withCompany(db, companyId, (tx) =>
        createPartyInTx(tx, companyId, request.auth!.user, request.body),
      );
      return reply.code(201).send(created);
    } catch (error) {
      return sendConflict(reply, error, code);
    }
  });

  app.get('/c/:companyId/parties/:partyId', allowed('view'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const party = await withCompany(db, request.company!.id, (tx) =>
      loadPartyInTx(tx, request.company!.id, params.data.partyId),
    );
    return party ?? reply.code(404).send(NOT_FOUND);
  });

  app.get('/c/:companyId/parties/:partyId/ledger', allowed('view'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const ledger = await withCompany(db, request.company!.id, (tx) =>
      loadPartyLedgerInTx(tx, params.data.partyId, request.company!.id),
    );
    return ledger ?? reply.code(404).send(NOT_FOUND);
  });

  app.get('/c/:companyId/parties/:partyId/history', allowed('view'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    return withCompany(db, request.company!.id, (tx) =>
      listAudit(tx, 'party', params.data.partyId),
    );
  });

  app.put('/c/:companyId/parties/:partyId', allowed('edit'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    let code = '';
    try {
      code = validatedParty(request.body).input.code;
      return await withCompany(db, companyId, (tx) =>
        updatePartyInTx(tx, companyId, params.data.partyId, request.auth!.user, request.body),
      );
    } catch (error) {
      return sendConflict(reply, error, code);
    }
  });

  app.delete('/c/:companyId/parties/:partyId', allowed('edit'), async (request, reply) => {
    const params = partyParams.safeParse(request.params);
    if (!params.success) return reply.code(404).send(NOT_FOUND);
    const companyId = request.company!.id;
    const actor = request.auth!.user;
    try {
      const deleted = await withCompany(db, companyId, async (tx) => {
        const [current] = await tx
          .select()
          .from(parties)
          .where(eq(parties.id, params.data.partyId))
          .for('update');
        if (!current) return null;

        const usedOutsideRes = await tx.execute(
          sql`select party_used_outside_company(${current.id}::uuid, ${companyId}::uuid) as used`,
        );
        const usedOutside = (usedOutsideRes.rows?.[0] as { used?: boolean } | undefined)?.used;
        if (usedOutside) {
          throw new PartyError(409, {
            code: 'CONFLICT',
            message:
              'This contact is used in another company and cannot be deleted. Deactivate it instead.',
          });
        }

        const linkedVoucherRows = await tx
          .selectDistinct({ voucherId: voucherLines.voucherId })
          .from(voucherLines)
          .where(eq(voucherLines.partyId, current.id));
        const candidateVoucherIds = linkedVoucherRows.map((r) => r.voucherId);

        let deletableStandaloneVoucherIds: string[] = [];
        if (candidateVoucherIds.length > 0) {
          const checkRes = await tx.execute(sql`
            select
              v.id,
              voucher_linked_table(v.id) as linked_tbl,
              exists (
                select 1 from voucher_lines vl2
                where vl2.voucher_id = v.id
                  and vl2.party_id is not null
                  and vl2.party_id <> ${current.id}::uuid
              ) as has_other_party
            from vouchers v
            where v.id = any(array[${sql.join(
              candidateVoucherIds.map((id) => sql`${id}::uuid`),
              sql`, `,
            )}])
          `);
          const rowsCheck = (checkRes.rows ?? []) as Array<{
            id: string;
            linked_tbl: string | null;
            has_other_party: boolean;
          }>;
          const allStandaloneSingleParty =
            rowsCheck.length === candidateVoucherIds.length &&
            rowsCheck.every((r) => !r.linked_tbl && !r.has_other_party);
          if (allStandaloneSingleParty) {
            deletableStandaloneVoucherIds = rowsCheck.map((r) => r.id);
          }
        }

        await tx.execute(sql`savepoint sp_delete_party`);
        try {
          if (deletableStandaloneVoucherIds.length > 0) {
            await tx.execute(
              sql`select set_config('app.allow_posted_voucher_mutation', 'true', true)`,
            );
            await tx
              .update(vouchers)
              .set({ reversalOfId: null })
              .where(inArray(vouchers.reversalOfId, deletableStandaloneVoucherIds));
            await tx.delete(vouchers).where(inArray(vouchers.id, deletableStandaloneVoucherIds));
          }
          await tx.delete(parties).where(eq(parties.id, current.id));
          await tx.execute(sql`release savepoint sp_delete_party`);
        } catch (err) {
          await tx.execute(sql`rollback to savepoint sp_delete_party`);
          const pgCode =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          if (pgCode === '23503') {
            throw new PartyError(409, {
              code: 'CONFLICT',
              message:
                'This contact is linked to invoices, bills, payments, receipts, or project records and cannot be permanently deleted. Deactivate it instead.',
            });
          }
          throw err;
        }

        await recordAudit(tx, {
          companyId,
          entityType: 'party',
          entityId: current.id,
          action: 'delete',
          actor,
          summary: `Deleted contact ${current.name}`,
        });
        return { deleted: true as const, id: current.id };
      });
      return deleted ?? reply.code(404).send(NOT_FOUND);
    } catch (error) {
      if (error instanceof PartyError) return reply.code(error.status).send(error.body);
      throw error;
    }
  });

  for (const [action, active] of [
    ['deactivate', false],
    ['reactivate', true],
  ] as const) {
    app.post(
      `/c/:companyId/parties/:partyId/${action}`,
      allowed('edit'),
      async (request, reply) => {
        const params = partyParams.safeParse(request.params);
        if (!params.success) return reply.code(404).send(NOT_FOUND);
        const companyId = request.company!.id;
        const party = await withCompany(db, companyId, async (tx) => {
          const [updated] = await tx
            .update(parties)
            .set({ active, updatedAt: new Date() })
            .where(and(eq(parties.id, params.data.partyId), ne(parties.active, active)))
            .returning();
          if (updated) {
            await recordAudit(tx, {
              companyId,
              entityType: 'party',
              entityId: updated.id,
              action,
              actor: request.auth!.user,
            });
          }
          return loadPartyInTx(tx, companyId, params.data.partyId);
        });
        return party ?? reply.code(404).send(NOT_FOUND);
      },
    );
  }
}
