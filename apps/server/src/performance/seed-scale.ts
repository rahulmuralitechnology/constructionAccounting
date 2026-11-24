import path from 'node:path';
import { createHash } from 'node:crypto';
import { eq, inArray, like, sql } from 'drizzle-orm';
import {
  companies,
  companyMembers,
  devices,
  dimensionValues,
  expenseCategories,
  expenseClaims,
  groupLedgerMappings,
  groupReportLines,
  ledgerGroups,
  ledgers,
  openingBalances,
  parties,
  projectBudgets,
  projects,
  users,
  vouchers,
} from '@ledgerworks/db';
import {
  evaluateVolumeTarget,
  FIVE_X_VOLUME_TARGET,
  planScaleDistribution,
  todayInIndia,
  type CompanyTransactionSlice,
  type PerformanceVolumeSnapshot,
} from '@ledgerworks/domain';
import { hashPassword } from '../auth/password';
import { seedChartOfAccounts } from '../chart/chart';
import { mapWithConcurrency, withCompany, type Transaction } from '../companies/context';
import { loadConfig } from '../config';
import { seedExpenseCategories } from '../expenses/routes';
import { createCurrentFinancialYear, listFinancialYears } from '../financial-years/years';
import { ensureDefaultGroupReportLines } from '../group/account-mapping';
import { createServices, type Database, type Services } from '../services';

export const PERF_USER_COUNT = FIVE_X_VOLUME_TARGET.users;
export const PERF_DEVICE_COUNT = FIVE_X_VOLUME_TARGET.devices;
export const PERF_COMPANY_COUNT = FIVE_X_VOLUME_TARGET.companies;
export const PERF_TOTAL_TRANSACTIONS = FIVE_X_VOLUME_TARGET.transactions;
export const PERF_PRIMARY_COMPANY_TRANSACTIONS = FIVE_X_VOLUME_TARGET.primaryCompanyTransactions;

export const PERF_OWNER_EMAIL = 'perf-user-001@perf.ledgerworks.local';
export const PERF_USER_PASSWORD = 'Perf-scale-benchmark-42!';

export interface ScaleSeedSummary {
  skipped: boolean;
  durationMs: number;
  volumes: PerformanceVolumeSnapshot & {
    voucherLines: number;
    bills: number;
    invoices: number;
    officeExpenses: number;
    claims: number;
    mappedLedgers: number;
  };
  ownerEmail: string;
  primaryCompanyCode: string;
  primaryCompanyId: string;
  companyIds: string[];
}

interface LedgerSpec {
  name: string;
  nature: 'asset' | 'liability' | 'equity' | 'income' | 'expense';
  groupLineCode: string;
  costCategory?: 'material' | 'labour' | 'other' | null;
}

const PERF_LEDGER_SPECS: readonly LedgerSpec[] = [
  { name: 'Perf Bank Account', nature: 'asset', groupLineCode: 'GRP-AST-CASH' },
  { name: 'Perf Cash in Hand', nature: 'asset', groupLineCode: 'GRP-AST-CASH' },
  { name: 'Perf Trade Receivables', nature: 'asset', groupLineCode: 'GRP-AST-AR' },
  { name: 'Perf Trade Payables', nature: 'liability', groupLineCode: 'GRP-LIB-AP' },
  { name: 'Perf Duties & GST', nature: 'liability', groupLineCode: 'GRP-LIB-TAX' },
  { name: 'Perf Share Capital', nature: 'equity', groupLineCode: 'GRP-EQ-CAP' },
  { name: 'Perf Contract Revenue', nature: 'income', groupLineCode: 'GRP-INC-CONT' },
  {
    name: 'Perf Material Expense',
    nature: 'expense',
    groupLineCode: 'GRP-EXP-MAT',
    costCategory: 'material',
  },
  {
    name: 'Perf Site Labour Expense',
    nature: 'expense',
    groupLineCode: 'GRP-EXP-LAB',
    costCategory: 'labour',
  },
  {
    name: 'Perf Office & Travel Expense',
    nature: 'expense',
    groupLineCode: 'GRP-EXP-OPS',
    costCategory: 'other',
  },
];

const DEFAULT_LINE_BY_NATURE: Record<LedgerSpec['nature'], string> = {
  asset: 'GRP-AST-FIXED',
  liability: 'GRP-LIB-AP',
  equity: 'GRP-EQ-CAP',
  income: 'GRP-INC-CONT',
  expense: 'GRP-EXP-OPS',
};

function deterministicUuidV7(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function sqlDeterministicUuid(seedExpr: ReturnType<typeof sql>) {
  return sql`(
    substr(md5(${seedExpr}), 1, 12)
    || '7'
    || substr(md5(${seedExpr}), 14, 3)
    || '8'
    || substr(md5(${seedExpr}), 18, 15)
  )::uuid`;
}

async function seedUsers(db: Database): Promise<{ ownerId: string; userIds: string[]; totalPerfUsers: number }> {
  const existingUsers = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(like(users.email, 'perf-user-%@perf.ledgerworks.local'));

  const existingByEmail = new Map(existingUsers.map((u) => [u.email, u.id]));
  if (existingUsers.length < PERF_USER_COUNT) {
    const passwordHash = await hashPassword(PERF_USER_PASSWORD);
    const toInsert: (typeof users.$inferInsert)[] = [];
    for (let i = 1; i <= PERF_USER_COUNT; i++) {
      const email = `perf-user-${String(i).padStart(3, '0')}@perf.ledgerworks.local`;
      if (existingByEmail.has(email)) continue;
      toInsert.push({
        id: deterministicUuidV7(`user:${email}`),
        email,
        displayName: `Perf User ${String(i).padStart(3, '0')}`,
        passwordHash,
        status: 'active',
        isOwner: i === 1,
      });
    }
    if (toInsert.length > 0) {
      await db.insert(users).values(toInsert).onConflictDoNothing({ target: users.email });
    }
  }

  const allPerfUsers = await db
    .select({ id: users.id, email: users.email, isOwner: users.isOwner })
    .from(users)
    .where(like(users.email, 'perf-user-%@perf.ledgerworks.local'));

  allPerfUsers.sort((a, b) => a.email.localeCompare(b.email));
  const owner = allPerfUsers.find((u) => u.email === PERF_OWNER_EMAIL);
  if (!owner) throw new Error(`Failed to seed ${PERF_OWNER_EMAIL}`);
  if (!owner.isOwner) {
    await db.update(users).set({ isOwner: true }).where(eq(users.id, owner.id));
  }
  return {
    ownerId: owner.id,
    userIds: allPerfUsers.map((u) => u.id),
    totalPerfUsers: allPerfUsers.length,
  };
}

async function seedDevices(db: Database, ownerId: string): Promise<number> {
  const existing = await db
    .select({ numberPrefix: devices.numberPrefix })
    .from(devices)
    .where(like(devices.numberPrefix, 'PD%'));

  const havePrefixes = new Set(existing.map((d) => d.numberPrefix));
  if (havePrefixes.size < PERF_DEVICE_COUNT) {
    const now = new Date();
    const toInsert: (typeof devices.$inferInsert)[] = [];
    for (let i = 1; i <= PERF_DEVICE_COUNT; i++) {
      const prefix = `PD${String(i).padStart(3, '0')}`;
      if (havePrefixes.has(prefix)) continue;
      toInsert.push({
        id: deterministicUuidV7(`device:${prefix}`),
        tokenHash: sha256Hex(`perf-device-token-${prefix}`),
        name: `Perf Terminal ${String(i).padStart(3, '0')}`,
        platform: 'linux',
        status: 'approved',
        numberPrefix: prefix,
        requestedBy: ownerId,
        requestedAt: now,
        approvedBy: ownerId,
        approvedAt: now,
        lastSeenAt: now,
      });
    }
    if (toInsert.length > 0) {
      await db
        .insert(devices)
        .values(toInsert)
        .onConflictDoNothing({ target: devices.numberPrefix });
    }
  }

  const countRows = await db
    .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(devices)
    .where(like(devices.numberPrefix, 'PD%'));
  return countRows[0]?.count ?? 0;
}

async function seedCompanyAndMembers(
  db: Database,
  plan: readonly CompanyTransactionSlice[],
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const existing = await db
    .select({ id: companies.id, code: companies.code })
    .from(companies)
    .where(like(companies.code, 'PERF-%'));

  const byCode = new Map(existing.map((c) => [c.code, c.id]));
  const toInsert: (typeof companies.$inferInsert)[] = [];

  for (const slice of plan) {
    if (byCode.has(slice.companyCode)) continue;
    toInsert.push({
      id: deterministicUuidV7(`company:${slice.companyCode}`),
      code: slice.companyCode,
      legalName: slice.legalName,
      tradeName: slice.legalName,
      entityType: 'private_limited',
      addressLine1: '100 Scale Industrial Park',
      city: 'Pune',
      stateCode: '27',
      pincode: '411001',
      currency: 'INR',
      fyStartMonth: 4,
      status: 'active',
    });
  }
  if (toInsert.length > 0) {
    await db.insert(companies).values(toInsert).onConflictDoNothing({ target: companies.code });
  }

  const allPerfCompanies = await db
    .select({ id: companies.id, code: companies.code })
    .from(companies)
    .where(like(companies.code, 'PERF-%'));

  const result = new Map(allPerfCompanies.map((c) => [c.code, c.id]));
  const companyIds = plan.map((s) => result.get(s.companyCode)!).filter(Boolean);

  // Assign perf-user-002 to all PERF-01..40 companies (cross-company 40-company search)
  // and distribute perf-user-003..200 across PERF-01..40.
  const nonOwnerIds = userIds.slice(1);
  if (nonOwnerIds.length > 0 && companyIds.length > 0) {
    const roles = ['company_admin', 'accountant', 'approver', 'cashier', 'auditor'] as const;
    const memberValues: (typeof companyMembers.$inferInsert)[] = [];
    const groupAdminId = nonOwnerIds[0]!;
    for (const cid of companyIds) {
      memberValues.push({
        userId: groupAdminId,
        companyId: cid,
        role: 'company_admin',
      });
    }
    for (let idx = 1; idx < nonOwnerIds.length; idx++) {
      memberValues.push({
        userId: nonOwnerIds[idx]!,
        companyId: companyIds[idx % companyIds.length]!,
        role: roles[idx % roles.length]!,
      });
    }
    await db.insert(companyMembers).values(memberValues).onConflictDoNothing();
  }

  return result;
}

async function ensureCompanyMastersInTx(
  tx: Transaction,
  companyId: string,
  slice: CompanyTransactionSlice,
  ownerId: string,
) {
  const existingGroups = await tx
    .select({ id: ledgerGroups.id, name: ledgerGroups.name, nature: ledgerGroups.nature, isPrimary: ledgerGroups.isPrimary })
    .from(ledgerGroups);
  if (existingGroups.length === 0) {
    await seedChartOfAccounts(tx, companyId);
  }
  await seedExpenseCategories(tx, companyId);

  const groups = await tx
    .select({ id: ledgerGroups.id, nature: ledgerGroups.nature, isPrimary: ledgerGroups.isPrimary })
    .from(ledgerGroups);
  const primaryGroupByNature = new Map(
    groups.filter((g) => g.isPrimary).map((g) => [g.nature, g.id]),
  );

  let years = await listFinancialYears(tx);
  if (years.length === 0) {
    await createCurrentFinancialYear(tx, companyId, 4);
    years = await listFinancialYears(tx);
  }
  const fy = years[0]!;

  const existingLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
    .from(ledgers);
  const existingLedgerNames = new Set(existingLedgers.map((l) => l.name));
  const missingLedgers = PERF_LEDGER_SPECS.filter((spec) => !existingLedgerNames.has(spec.name));
  if (missingLedgers.length > 0) {
    await tx
      .insert(ledgers)
      .values(
        missingLedgers.map((spec) => ({
          id: deterministicUuidV7(`ledger:${companyId}:${spec.name}`),
          companyId,
          groupId: primaryGroupByNature.get(spec.nature)!,
          name: spec.name,
          nature: spec.nature,
          costCategory: spec.costCategory ?? null,
        })),
      )
      .onConflictDoNothing();
  }

  const allCompanyLedgers = await tx
    .select({ id: ledgers.id, name: ledgers.name, nature: ledgers.nature })
    .from(ledgers);
  const ledgerByName = new Map(allCompanyLedgers.map((l) => [l.name, l.id]));

  const [catRow] = await tx
    .select({ id: expenseCategories.id })
    .from(expenseCategories)
    .limit(1);

  const isPrimaryCompany = slice.index === 1;
  const partyCount = isPrimaryCompany ? 50 : 10;
  const existingParties = await tx
    .select({ id: parties.id, code: parties.code, type: parties.type })
    .from(parties);
  const existingPartyCodes = new Set(existingParties.map((p) => p.code));
  const partyValues: (typeof parties.$inferInsert)[] = [];
  const codePrefix = slice.companyCode.replace('-', '');

  for (let i = 1; i <= partyCount; i++) {
    const pCode = `${codePrefix}-PTY-${String(i).padStart(2, '0')}`;
    if (existingPartyCodes.has(pCode)) continue;
    const type = i % 3 === 1 ? 'supplier' : i % 3 === 2 ? 'customer' : 'employee';
    partyValues.push({
      id: deterministicUuidV7(`party:${companyId}:${pCode}`),
      companyId,
      code: pCode,
      name:
        isPrimaryCompany && i === 1
          ? 'Apex Quantum Aggregates Perf01'
          : `${slice.companyCode} ${type === 'supplier' ? 'Supplier' : type === 'customer' ? 'Client' : 'Staff'} ${String(i).padStart(2, '0')}`,
      type,
      contactName: `Contact ${i}`,
      phone: `98000${String(slice.index * 100 + i).padStart(5, '0')}`,
      email: `party${i}@${codePrefix.toLowerCase()}.perf.local`,
      stateCode: '27',
      active: true,
    });
  }
  if (isPrimaryCompany && !existingPartyCodes.has('PERF01-SUP-NEEDLE')) {
    partyValues.push({
      id: deterministicUuidV7(`party:${companyId}:PERF01-SUP-NEEDLE`),
      companyId,
      code: 'PERF01-SUP-NEEDLE',
      name: 'Apex Quantum Aggregates Perf01',
      type: 'supplier',
      contactName: 'Vikram Perf Needle',
      phone: '9820099999',
      email: 'needle@perf01.perf.local',
      stateCode: '27',
      active: true,
    });
  }
  if (partyValues.length > 0) {
    await tx.insert(parties).values(partyValues).onConflictDoNothing();
  }

  const allParties = await tx
    .select({ id: parties.id, code: parties.code, type: parties.type })
    .from(parties);
  const supplierIds = allParties.filter((p) => p.type === 'supplier').map((p) => p.id);
  const customerIds = allParties.filter((p) => p.type === 'customer').map((p) => p.id);
  const employeeIds = allParties.filter((p) => p.type === 'employee').map((p) => p.id);

  const projectCount = isPrimaryCompany ? 5 : 2;
  const existingProjects = await tx.select({ id: projects.id, code: projects.code }).from(projects);
  const existingProjectCodes = new Set(existingProjects.map((p) => p.code));
  const projectValues: (typeof projects.$inferInsert)[] = [];
  const budgetValues: (typeof projectBudgets.$inferInsert)[] = [];
  const siteValues: (typeof dimensionValues.$inferInsert)[] = [];

  for (let i = 1; i <= projectCount; i++) {
    const prjCode = `${codePrefix}-PRJ-${String(i).padStart(2, '0')}`;
    if (!existingProjectCodes.has(prjCode)) {
      const projectId = deterministicUuidV7(`project:${companyId}:${prjCode}`);
      projectValues.push({
        id: projectId,
        companyId,
        code: prjCode,
        name:
          isPrimaryCompany && i === 1
            ? 'Perf01 Metro Flyover Phase 1'
            : `${slice.companyCode} Infrastructure Project ${i}`,
        status: 'active',
        clientId: customerIds[i % customerIds.length] ?? null,
        location: 'Pune Ring Road',
        managerUserId: ownerId,
        contractValuePaise: 500_000_000,
        startDate: fy.startDate,
      });
      budgetValues.push({
        id: deterministicUuidV7(`budget:${projectId}:material`),
        companyId,
        projectId,
        category: 'material',
        budgetPaise: 250_000_000,
      });
      const siteCode = `${codePrefix}-SITE-${String(i).padStart(2, '0')}`;
      siteValues.push({
        id: deterministicUuidV7(`site:${companyId}:${siteCode}`),
        companyId,
        kind: 'site',
        code: siteCode,
        name: `${slice.companyCode} North Pier Site ${i}`,
        projectId,
        location: `Sector ${i}`,
        status: 'active',
        active: true,
      });
    }
  }
  if (projectValues.length > 0) {
    await tx.insert(projects).values(projectValues).onConflictDoNothing();
    await tx.insert(projectBudgets).values(budgetValues).onConflictDoNothing();
    await tx.insert(dimensionValues).values(siteValues).onConflictDoNothing();
  }

  const allProjects = await tx.select({ id: projects.id }).from(projects);
  const allSites = await tx
    .select({ id: dimensionValues.id, projectId: dimensionValues.projectId })
    .from(dimensionValues)
    .where(eq(dimensionValues.kind, 'site'));

  // Balanced opening balances if none exist
  const [obCount] = await tx
    .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(openingBalances);
  if ((obCount?.count ?? 0) === 0) {
    await tx
      .insert(openingBalances)
      .values([
        {
          id: deterministicUuidV7(`ob:${companyId}:bank`),
          companyId,
          financialYearId: fy.id,
          ledgerId: ledgerByName.get('Perf Bank Account')!,
          projectId: null,
          lineNo: 1,
          debitPaise: 100_000_000,
          creditPaise: 0,
        },
        {
          id: deterministicUuidV7(`ob:${companyId}:equity`),
          companyId,
          financialYearId: fy.id,
          ledgerId: ledgerByName.get('Perf Share Capital')!,
          projectId: null,
          lineNo: 2,
          debitPaise: 0,
          creditPaise: 100_000_000,
        },
      ])
      .onConflictDoNothing();
  }

  return {
    fy,
    allCompanyLedgers,
    ledgerByName,
    categoryId: catRow!.id,
    supplierIds,
    customerIds,
    employeeIds,
    projectIds: allProjects.map((p) => p.id),
    sitePairs: allSites.filter((s) => Boolean(s.projectId)),
  };
}

async function seedCompanyTransactionsInTx(
  tx: Transaction,
  companyId: string,
  slice: CompanyTransactionSlice,
  ownerId: string,
  masters: Awaited<ReturnType<typeof ensureCompanyMastersInTx>>,
) {
  const [counts] = await Promise.all([
    tx
      .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
      .from(vouchers),
  ]);
  const [claimCountRow] = await tx
    .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(expenseClaims);

  const existingVouchers = counts[0]?.count ?? 0;
  const existingClaims = claimCountRow?.count ?? 0;
  if (existingVouchers >= slice.totalTransactions && existingClaims >= slice.claims) {
    return;
  }

  const today = todayInIndia();
  const startDate = masters.fy.startDate;
  const endDate = today <= masters.fy.endDate ? today : masters.fy.endDate;
  const effectiveEnd = endDate >= startDate ? endDate : startDate;

  const bankId = masters.ledgerByName.get('Perf Bank Account')!;
  const arId = masters.ledgerByName.get('Perf Trade Receivables')!;
  const apId = masters.ledgerByName.get('Perf Trade Payables')!;
  const incId = masters.ledgerByName.get('Perf Contract Revenue')!;
  const matExpId = masters.ledgerByName.get('Perf Material Expense')!;
  const offExpId = masters.ledgerByName.get('Perf Office & Travel Expense')!;

  const codePrefix = slice.companyCode.replace('-', '');
  const primarySite = masters.sitePairs[0] ?? null;
  const primaryProjectId = primarySite?.projectId ?? masters.projectIds[0] ?? null;
  const primarySiteId = primarySite?.id ?? null;
  const supplierId = masters.supplierIds[0]!;
  const customerId = masters.customerIds[0]!;
  const employeeId = masters.employeeIds[0]!;

  const totalVouchers = slice.totalTransactions;
  const nStandalone = slice.standaloneVouchers;
  const nBills = slice.bills;
  const nInvoices = slice.invoices;

  const billStart = nStandalone + 1;
  const billEnd = nStandalone + nBills;
  const invStart = billEnd + 1;
  const invEnd = billEnd + nInvoices;
  const expStart = invEnd + 1;
  const expEnd = totalVouchers;

  if (existingVouchers < totalVouchers) {
    // 1. Insert vouchers as 'draft' first (voucher_lines trigger rejects inserts under 'posted' parents).
    const vIdExpr = (seqExpr: ReturnType<typeof sql>) =>
      sqlDeterministicUuid(sql`${companyId} || ':voucher:' || (${seqExpr})::text`);
    const vDateExpr = sql`(
      ${startDate}::date
      + (
        (gs - 1) % greatest(1, (${effectiveEnd}::date - ${startDate}::date) + 1)
      ) * interval '1 day'
    )::date`;

    await tx.execute(sql`
      insert into vouchers (
        id, company_id, type, status, number, voucher_date, narration, created_by
      )
      select
        ${vIdExpr(sql`gs`)},
        ${companyId}::uuid,
        (case
          when gs <= ${nStandalone} then
            case when gs % 5 = 0 then 'receipt' else 'journal' end
          when gs <= ${billEnd} then 'journal'
          when gs <= ${invEnd} then 'journal'
          else 'payment'
        end)::voucher_type,
        'draft'::voucher_status,
        null,
        ${vDateExpr},
        case
          when ${slice.index === 1} and gs = ${nStandalone} then 'Scale benchmark journal PERF01-NEEDLE'
          when ${slice.index === 40} and gs = ${nStandalone} then 'Scale benchmark journal PERF40-NEEDLE'
          else ${codePrefix} || ' Scale voucher #' || gs::text
        end,
        ${ownerId}::uuid
      from generate_series(1, ${totalVouchers}) as gs
      on conflict (id) do nothing
    `);

    // 2. Insert 2 balanced lines per voucher (debit lineNo=1, credit lineNo=2).
    const amountExpr = sql`(((gs % 50) + 1) * 10000)::bigint`;
    const tagProjectExpr =
      primaryProjectId !== null
        ? sql`case when gs % 10 = 0 then ${primaryProjectId}::uuid else null end`
        : sql`null::uuid`;
    const tagSiteExpr =
      primarySiteId !== null
        ? sql`case when gs % 10 = 0 then ${primarySiteId}::uuid else null end`
        : sql`null::uuid`;

    await tx.execute(sql`
      insert into voucher_lines (
        id, company_id, voucher_id, ledger_id, line_no, debit_paise, credit_paise, project_id, site_id, party_id
      )
      select
        ${sqlDeterministicUuid(sql`${companyId} || ':vl:1:' || gs::text`)},
        ${companyId}::uuid,
        ${vIdExpr(sql`gs`)},
        (case
          when gs <= ${nStandalone} then
            case when gs % 5 = 0 then ${bankId}::uuid else ${matExpId}::uuid end
          when gs <= ${billEnd} then ${matExpId}::uuid
          when gs <= ${invEnd} then ${arId}::uuid
          else ${offExpId}::uuid
        end),
        1,
        ${amountExpr},
        0,
        case when gs <= ${invEnd} then ${tagProjectExpr} else null::uuid end,
        case when gs <= ${invEnd} then ${tagSiteExpr} else null::uuid end,
        case when gs between ${invStart} and ${invEnd} then ${customerId}::uuid else null::uuid end
      from generate_series(1, ${totalVouchers}) as gs
      on conflict (voucher_id, line_no) do nothing
    `);

    await tx.execute(sql`
      insert into voucher_lines (
        id, company_id, voucher_id, ledger_id, line_no, debit_paise, credit_paise, project_id, site_id, party_id
      )
      select
        ${sqlDeterministicUuid(sql`${companyId} || ':vl:2:' || gs::text`)},
        ${companyId}::uuid,
        ${vIdExpr(sql`gs`)},
        (case
          when gs <= ${nStandalone} then
            case when gs % 5 = 0 then ${incId}::uuid else ${bankId}::uuid end
          when gs <= ${billEnd} then ${apId}::uuid
          when gs <= ${invEnd} then ${incId}::uuid
          else ${bankId}::uuid
        end),
        2,
        0,
        ${amountExpr},
        null::uuid,
        null::uuid,
        case when gs between ${billStart} and ${billEnd} then ${supplierId}::uuid else null::uuid end
      from generate_series(1, ${totalVouchers}) as gs
      on conflict (voucher_id, line_no) do nothing
    `);

    // 3. Post all seeded draft vouchers in one set-based update with unique numbers.
    await tx.execute(sql`
      with numbered as (
        select
          ${vIdExpr(sql`gs`)} as vid,
          ${codePrefix} || '-JV-' || lpad(gs::text, 6, '0') as vnum
        from generate_series(1, ${totalVouchers}) as gs
      )
      update vouchers v
      set
        status = 'posted'::voucher_status,
        number = n.vnum,
        posted_at = now()
      from numbered n
      where v.id = n.vid and v.status = 'draft'
    `);

    // 4. Seed supplier bills + bill_lines linked to bill vouchers.
    if (nBills > 0) {
      const bIdExpr = sqlDeterministicUuid(sql`${companyId} || ':bill:' || gs::text`);
      const bVchExpr = sqlDeterministicUuid(sql`${companyId} || ':voucher:' || (${nStandalone} + gs)::text`);
      const bDateExpr = sql`(
        ${startDate}::date
        + (
          ((${nStandalone} + gs) - 1) % greatest(1, (${effectiveEnd}::date - ${startDate}::date) + 1)
        ) * interval '1 day'
      )::date`;
      const bAmtExpr = sql`((((${nStandalone} + gs) % 50) + 1) * 10000)::bigint`;

      await tx.execute(sql`
        insert into bills (
          id, company_id, party_id, supplier_invoice_number, invoice_date, due_date,
          narration, status, subtotal_paise, tax_paise, total_paise, voucher_id, created_by
        )
        select
          ${bIdExpr},
          ${companyId}::uuid,
          ${supplierId}::uuid,
          ${codePrefix} || '-BILL-' || lpad(gs::text, 5, '0'),
          ${bDateExpr},
          (${bDateExpr} + interval '15 days')::date,
          case
            when ${slice.index === 1} and gs = ${nBills} then 'Scale benchmark cement supply PERF01-NEEDLE'
            else ${codePrefix} || ' Material supply bill #' || gs::text
          end,
          'posted'::bill_status,
          ${bAmtExpr},
          0,
          ${bAmtExpr},
          ${bVchExpr},
          ${ownerId}::uuid
        from generate_series(1, ${nBills}) as gs
        on conflict (id) do nothing
      `);

      await tx.execute(sql`
        insert into bill_lines (
          id, company_id, bill_id, line_no, description, ledger_id,
          quantity_milli, rate_paise, tax_rate, amount_paise, tax_paise,
          project_id, site_id, cost_category, billable_status
        )
        select
          ${sqlDeterministicUuid(sql`${companyId} || ':bl:' || gs::text`)},
          ${companyId}::uuid,
          ${bIdExpr},
          1,
          'Scale aggregate and cement line #' || gs::text,
          ${matExpId}::uuid,
          1000,
          ${bAmtExpr},
          0,
          ${bAmtExpr},
          0,
          ${primaryProjectId !== null ? sql`case when (${nStandalone} + gs) % 10 = 0 then ${primaryProjectId}::uuid else null end` : sql`null::uuid`},
          ${primarySiteId !== null ? sql`case when (${nStandalone} + gs) % 10 = 0 then ${primarySiteId}::uuid else null end` : sql`null::uuid`},
          'material'::project_cost_category,
          'non_billable'::billable_status
        from generate_series(1, ${nBills}) as gs
        on conflict (bill_id, line_no) do nothing
      `);
    }

    // 5. Seed client invoices + invoice_lines linked to invoice vouchers.
    if (nInvoices > 0) {
      const iIdExpr = sqlDeterministicUuid(sql`${companyId} || ':inv:' || gs::text`);
      const iVchExpr = sqlDeterministicUuid(sql`${companyId} || ':voucher:' || (${billEnd} + gs)::text`);
      const iDateExpr = sql`(
        ${startDate}::date
        + (
          ((${billEnd} + gs) - 1) % greatest(1, (${effectiveEnd}::date - ${startDate}::date) + 1)
        ) * interval '1 day'
      )::date`;
      const iAmtExpr = sql`((((${billEnd} + gs) % 50) + 1) * 10000)::bigint`;

      await tx.execute(sql`
        insert into invoices (
          id, company_id, invoice_number, party_id, invoice_date, due_date,
          project_id, site_id, narration, status, subtotal_paise, tax_paise, total_paise,
          voucher_id, created_by
        )
        select
          ${iIdExpr},
          ${companyId}::uuid,
          ${codePrefix} || '-INV-' || lpad(gs::text, 5, '0'),
          ${customerId}::uuid,
          ${iDateExpr},
          (${iDateExpr} + interval '15 days')::date,
          ${primaryProjectId !== null ? sql`case when (${billEnd} + gs) % 10 = 0 then ${primaryProjectId}::uuid else null end` : sql`null::uuid`},
          ${primarySiteId !== null ? sql`case when (${billEnd} + gs) % 10 = 0 then ${primarySiteId}::uuid else null end` : sql`null::uuid`},
          case
            when ${slice.index === 1} and gs = ${nInvoices} then 'Scale benchmark milestone invoice PERF01-NEEDLE'
            when ${slice.index === 40} and gs = 1 then 'Scale benchmark cross-company PERF40-NEEDLE'
            else ${codePrefix} || ' Client progress billing #' || gs::text
          end,
          'posted'::invoice_status,
          ${iAmtExpr},
          0,
          ${iAmtExpr},
          ${iVchExpr},
          ${ownerId}::uuid
        from generate_series(1, ${nInvoices}) as gs
        on conflict (company_id, invoice_number) do nothing
      `);

      await tx.execute(sql`
        insert into invoice_lines (
          id, company_id, invoice_id, line_no, description, ledger_id,
          quantity_milli, rate_paise, tax_rate, amount_paise, tax_paise
        )
        select
          ${sqlDeterministicUuid(sql`${companyId} || ':il:' || gs::text`)},
          ${companyId}::uuid,
          ${iIdExpr},
          1,
          'Milestone work certificate #' || gs::text,
          ${incId}::uuid,
          1000,
          ${iAmtExpr},
          0,
          ${iAmtExpr},
          0
        from generate_series(1, ${nInvoices}) as gs
        on conflict (invoice_id, line_no) do nothing
      `);
    }

    // 6. Seed office_expenses linked to expense vouchers.
    const nExpenses = expEnd - expStart + 1;
    if (nExpenses > 0) {
      const eIdExpr = sqlDeterministicUuid(sql`${companyId} || ':exp:' || gs::text`);
      const eVchExpr = sqlDeterministicUuid(sql`${companyId} || ':voucher:' || (${invEnd} + gs)::text`);
      const eDateExpr = sql`(
        ${startDate}::date
        + (
          ((${invEnd} + gs) - 1) % greatest(1, (${effectiveEnd}::date - ${startDate}::date) + 1)
        ) * interval '1 day'
      )::date`;
      const eAmtExpr = sql`((((${invEnd} + gs) % 50) + 1) * 10000)::bigint`;

      await tx.execute(sql`
        insert into office_expenses (
          id, company_id, expense_number, expense_date, category_id, expense_ledger_id,
          vendor_name, description, amount_paise, tax_rate, tax_paise, total_paise,
          status, paid_from_ledger_id, voucher_id, created_by
        )
        select
          ${eIdExpr},
          ${companyId}::uuid,
          ${codePrefix} || '-EXP-' || lpad(gs::text, 5, '0'),
          ${eDateExpr},
          ${masters.categoryId}::uuid,
          ${offExpId}::uuid,
          'Perf Site Services',
          ${codePrefix} || ' Site office expense #' || gs::text,
          ${eAmtExpr},
          0,
          0,
          ${eAmtExpr},
          'posted'::office_expense_status,
          ${bankId}::uuid,
          ${eVchExpr},
          ${ownerId}::uuid
        from generate_series(1, ${nExpenses}) as gs
        on conflict (company_id, expense_number) do nothing
      `);
    }
  }

  // 7. Seed TA/DA expense claims.
  if (existingClaims < slice.claims && slice.claims > 0) {
    const cDateExpr = sql`(
      ${startDate}::date
      + ((gs - 1) % greatest(1, (${effectiveEnd}::date - ${startDate}::date) + 1)) * interval '1 day'
    )::date`;
    await tx.execute(sql`
      insert into expense_claims (
        id, company_id, claim_number, employee_id, method, from_date, to_date,
        purpose, origin, destination, total_paise, status, created_by
      )
      select
        ${sqlDeterministicUuid(sql`${companyId} || ':clm:' || gs::text`)},
        ${companyId}::uuid,
        ${codePrefix} || '-CLM-' || lpad(gs::text, 5, '0'),
        ${employeeId}::uuid,
        'actual'::claim_method,
        ${cDateExpr},
        ${cDateExpr},
        ${codePrefix} || ' Site inspection travel #' || gs::text,
        'Pune HQ',
        'Ring Road Site',
        150000,
        'posted'::claim_status,
        ${ownerId}::uuid
      from generate_series(1, ${slice.claims}) as gs
      on conflict (company_id, claim_number) do nothing
    `);
  }
}

/**
 * Seeds 5x target capacity data idempotently across PERF-01..PERF-40:
 * - 40 companies with mapped group lines for consolidated reporting,
 * - 200 users (1 owner + 199 company members),
 * - 125 approved devices,
 * - 100,000 balanced posted vouchers (200,000 voucher lines), 25,000 bills, 15,000 invoices,
 *   10,000 office expenses, and 5,000 TA/DA claims.
 */
export async function seedScaleDataset(
  services: Services,
  options: { companyCount?: number; totalTransactions?: number; primaryCompanyTransactions?: number } = {},
): Promise<ScaleSeedSummary> {
  const started = performance.now();
  const { db } = services;
  const plan = planScaleDistribution({
    companyCount: options.companyCount ?? PERF_COMPANY_COUNT,
    totalTransactions: options.totalTransactions ?? PERF_TOTAL_TRANSACTIONS,
    primaryCompanyTransactions:
      options.primaryCompanyTransactions ?? PERF_PRIMARY_COMPANY_TRANSACTIONS,
  });

  await ensureDefaultGroupReportLines(db);
  const groupLines = await db.select().from(groupReportLines);
  const lineIdByCode = new Map(groupLines.map((l) => [l.code, l.id]));

  const [{ ownerId, userIds, totalPerfUsers }, totalPerfDevices] = await Promise.all([
    seedUsers(db),
    seedDevices(db, deterministicUuidV7(`user:${PERF_OWNER_EMAIL}`)),
  ]);

  const companyIdByCode = await seedCompanyAndMembers(db, plan, userIds);
  const companyIds = plan.map((s) => companyIdByCode.get(s.companyCode)!);

  // Fast check: are all 40 companies already seeded & mapped?
  const existingMappings = await db
    .select({ companyId: groupLedgerMappings.companyId, ledgerId: groupLedgerMappings.ledgerId })
    .from(groupLedgerMappings)
    .where(inArray(groupLedgerMappings.companyId, companyIds));
  const mappedLedgersByCompany = new Map<string, Set<string>>();
  for (const m of existingMappings) {
    const set = mappedLedgersByCompany.get(m.companyId) ?? new Set<string>();
    set.add(m.ledgerId);
    mappedLedgersByCompany.set(m.companyId, set);
  }

  let alreadyComplete =
    totalPerfUsers >= PERF_USER_COUNT &&
    totalPerfDevices >= PERF_DEVICE_COUNT &&
    companyIds.length === plan.length;

  const statsList = await mapWithConcurrency(plan, 8, async (slice) => {
    const companyId = companyIdByCode.get(slice.companyCode)!;
    return withCompany(db, companyId, async (tx) => {
      const [vRow] = await tx
        .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
        .from(vouchers);
      const [lRows] = await Promise.all([
        tx.select({ id: ledgers.id }).from(ledgers),
      ]);
      const mappedSet = mappedLedgersByCompany.get(companyId) ?? new Set<string>();
      const allMapped = lRows.length > 0 && lRows.every((l) => mappedSet.has(l.id));
      return {
        slice,
        companyId,
        voucherCount: vRow?.count ?? 0,
        allMapped,
      };
    });
  });

  for (const item of statsList) {
    if (item.voucherCount < item.slice.totalTransactions || !item.allMapped) {
      alreadyComplete = false;
      break;
    }
  }

  if (!alreadyComplete) {
    const mappingValues: (typeof groupLedgerMappings.$inferInsert)[] = [];
    await mapWithConcurrency(plan, 4, async (slice) => {
      const companyId = companyIdByCode.get(slice.companyCode)!;
      const companyLedgers = await withCompany(db, companyId, async (tx) => {
        const masters = await ensureCompanyMastersInTx(tx, companyId, slice, ownerId);
        await seedCompanyTransactionsInTx(tx, companyId, slice, ownerId, masters);
        return masters.allCompanyLedgers;
      });
      for (const ledger of companyLedgers) {
        const spec = PERF_LEDGER_SPECS.find((s) => s.name === ledger.name);
        const targetCode = spec?.groupLineCode ?? DEFAULT_LINE_BY_NATURE[ledger.nature];
        const groupLineId = lineIdByCode.get(targetCode);
        if (!groupLineId) continue;
        mappingValues.push({
          id: deterministicUuidV7(`mapping:${companyId}:${ledger.id}`),
          companyId,
          ledgerId: ledger.id,
          groupLineId,
          mappedBy: ownerId,
        });
      }
    });

    if (mappingValues.length > 0) {
      await db
        .insert(groupLedgerMappings)
        .values(mappingValues)
        .onConflictDoUpdate({
          target: [groupLedgerMappings.companyId, groupLedgerMappings.ledgerId],
          set: {
            groupLineId: sql`excluded.group_line_id`,
            mappedBy: sql`excluded.mapped_by`,
            updatedAt: new Date(),
          },
        });
    }
  }

  if (!alreadyComplete) {
    try {
      await db.execute(sql`analyze vouchers, voucher_lines, bills, invoices, parties, projects`);
    } catch {
      // Non-owner app roles skip explicit ANALYZE and rely on autovacuum.
    }
  }

  // Final authoritative count check across all PERF-* companies.
  const finalStats = await mapWithConcurrency(plan, 8, async (slice) => {
    const companyId = companyIdByCode.get(slice.companyCode)!;
    return withCompany(db, companyId, async (tx) => {
      const [row] = await tx.execute(sql`
        select
          (select count(*)::int from vouchers) as vouchers,
          (select count(*)::int from voucher_lines) as voucher_lines,
          (select count(*)::int from bills) as bills,
          (select count(*)::int from invoices) as invoices,
          (select count(*)::int from office_expenses) as office_expenses,
          (select count(*)::int from expense_claims) as claims
      `).then((r) => r.rows as Array<Record<string, number>>);
      return {
        index: slice.index,
        vouchers: Number(row?.vouchers ?? 0),
        voucherLines: Number(row?.voucher_lines ?? 0),
        bills: Number(row?.bills ?? 0),
        invoices: Number(row?.invoices ?? 0),
        officeExpenses: Number(row?.office_expenses ?? 0),
        claims: Number(row?.claims ?? 0),
      };
    });
  });

  const mappedRow = await db
    .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(groupLedgerMappings)
    .where(inArray(groupLedgerMappings.companyId, companyIds));

  const totals = finalStats.reduce(
    (acc, item) => ({
      vouchers: acc.vouchers + item.vouchers,
      voucherLines: acc.voucherLines + item.voucherLines,
      bills: acc.bills + item.bills,
      invoices: acc.invoices + item.invoices,
      officeExpenses: acc.officeExpenses + item.officeExpenses,
      claims: acc.claims + item.claims,
    }),
    { vouchers: 0, voucherLines: 0, bills: 0, invoices: 0, officeExpenses: 0, claims: 0 },
  );
  const primaryVouchers = finalStats.find((s) => s.index === 1)?.vouchers ?? 0;

  const volumes = {
    companies: companyIds.length,
    users: totalPerfUsers,
    devices: totalPerfDevices,
    transactions: totals.vouchers,
    primaryCompanyTransactions: primaryVouchers,
    voucherLines: totals.voucherLines,
    bills: totals.bills,
    invoices: totals.invoices,
    officeExpenses: totals.officeExpenses,
    claims: totals.claims,
    mappedLedgers: mappedRow[0]?.count ?? 0,
  };

  const check = evaluateVolumeTarget(volumes, {
    companies: plan.length,
    users: PERF_USER_COUNT,
    devices: PERF_DEVICE_COUNT,
    transactions: options.totalTransactions ?? PERF_TOTAL_TRANSACTIONS,
    primaryCompanyTransactions:
      options.primaryCompanyTransactions ?? PERF_PRIMARY_COMPANY_TRANSACTIONS,
  });
  if (!check.met) {
    throw new Error(`Scale seed did not meet volume target: ${JSON.stringify(check.checks)}`);
  }

  return {
    skipped: alreadyComplete,
    durationMs: Math.round(performance.now() - started),
    volumes,
    ownerEmail: PERF_OWNER_EMAIL,
    primaryCompanyCode: 'PERF-01',
    primaryCompanyId: companyIdByCode.get('PERF-01')!,
    companyIds,
  };
}

const entryBase = path.basename(process.argv[1] ?? '');
if (entryBase === 'seed-scale.ts' || entryBase === 'seed-scale.js') {
  const config = loadConfig();
  const services = createServices(config);
  try {
    const result = await seedScaleDataset(services);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await services.close();
  }
}
