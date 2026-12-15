import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  can,
  DEFAULT_SEARCH_LIMIT,
  formatBillSearchResult,
  formatInvoiceSearchResult,
  formatPartySearchResult,
  formatProjectSearchResult,
  formatSiteSearchResult,
  formatVoucherSearchResult,
  isProjectScoped,
  isSearchEntityType,
  MAX_SEARCH_LIMIT,
  mergeGlobalSearchResults,
  MIN_SEARCH_QUERY_LENGTH,
  partyLabel,
  type BillStatus,
  type CompanySummary,
  type GlobalSearchResponse,
  type GlobalSearchResult,
  type InvoiceStatus,
  type PartyType,
  type ProjectStatus,
  type SearchEntityType,
  type VoucherStatus,
  type VoucherType,
} from '@ledgerworks/domain';
import {
  accessibleCompanies,
  mapCompaniesWithConcurrency,
  type Transaction,
} from '../companies/context';
import { assignedProjectSet } from '../projects/routes';
import type { Database } from '../services';

export interface SearchRouteOptions {
  db: Database;
  requireSession: preHandlerHookHandler;
}

const searchQuerySchema = z.object({
  q: z.string().max(200).default(''),
  companyId: z.string().max(100).optional(),
  type: z.string().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_SEARCH_LIMIT).default(DEFAULT_SEARCH_LIMIT),
});

interface SearchSqlRow {
  id: string;
  entity_type: SearchEntityType;
  code_or_number: string;
  name_or_subtype: string;
  party_code: string;
  extra_1: string;
  extra_2: string;
  extra_3: string;
  extra_4: string;
  extra_5: string;
  status: string;
  project_id: string | null;
  record_date: string | null;
  amount_paise: string | number | null;
  match_rank: number;
}

/** Escapes LIKE/ILIKE wildcards using `!` so user input is matched literally. */
export function escapeLikePattern(value: string): string {
  return value.replaceAll('!', '!!').replaceAll('%', '!%').replaceAll('_', '!_');
}

/** Escapes LIKE/ILIKE wildcards using PostgreSQL default backslash so trigram/C-like fast paths stay enabled. */
function escapeDefaultLikePattern(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function mapSqlRow(company: CompanySummary, row: SearchSqlRow): GlobalSearchResult {
  switch (row.entity_type) {
    case 'invoice':
      return formatInvoiceSearchResult(company, {
        id: row.id,
        invoiceNumber: row.code_or_number,
        partyName: partyLabel({ code: row.party_code, name: row.name_or_subtype }),
        narration: row.extra_1,
        status: row.status as InvoiceStatus,
        projectId: row.project_id,
        invoiceDate: row.record_date ?? '',
        totalPaise: Number(row.amount_paise ?? 0),
      });
    case 'bill':
      return formatBillSearchResult(company, {
        id: row.id,
        supplierInvoiceNumber: row.code_or_number,
        partyName: partyLabel({ code: row.party_code, name: row.name_or_subtype }),
        narration: row.extra_1,
        status: row.status as BillStatus,
        projectId: null,
        invoiceDate: row.record_date ?? '',
        totalPaise: Number(row.amount_paise ?? 0),
      });
    case 'party':
    case 'employee':
      return formatPartySearchResult(company, {
        id: row.id,
        code: row.code_or_number,
        name: row.name_or_subtype,
        type: row.status as PartyType,
        contactName: row.extra_1,
        gstin: row.extra_2,
        pan: row.extra_3,
        phone: row.extra_4,
        email: row.extra_5,
      });
    case 'voucher':
      return formatVoucherSearchResult(company, {
        id: row.id,
        type: row.name_or_subtype as VoucherType,
        status: row.status as VoucherStatus,
        number: row.code_or_number || null,
        voucherDate: row.record_date ?? '',
        narration: row.extra_1,
        totalPaise: Number(row.amount_paise ?? 0),
      });
    case 'project':
      return formatProjectSearchResult(company, {
        id: row.id,
        code: row.code_or_number,
        name: row.name_or_subtype,
        location: row.extra_1,
        status: row.status as ProjectStatus,
        clientName:
          row.party_code && row.extra_2
            ? partyLabel({ code: row.party_code, name: row.extra_2 })
            : row.extra_2 || null,
        startDate: row.record_date,
        contractValuePaise: row.amount_paise === null ? 0 : Number(row.amount_paise),
      });
    case 'site':
      return formatSiteSearchResult(company, {
        id: row.id,
        code: row.code_or_number,
        name: row.name_or_subtype,
        projectId: row.project_id,
        projectCode: row.party_code || null,
        projectName: row.extra_2 || null,
        location: row.extra_1,
        status: row.status as ProjectStatus,
      });
  }
}

async function searchCompanyInTx(
  tx: Transaction,
  options: {
    company: CompanySummary;
    userId: string;
    query: string;
    typeFilter: SearchEntityType | null;
    limit: number;
  },
): Promise<GlobalSearchResult[]> {
  const { company, userId, query, typeFilter, limit } = options;
  const canViewAccounting = can(company.role, 'accounting', 'view');
  const canViewProjects = can(company.role, 'projects', 'view');
  const scoped = isProjectScoped(company.role);

  const wants = (type: SearchEntityType) => typeFilter === null || typeFilter === type;

  const needsProjectScope =
    scoped &&
    ((canViewAccounting && (wants('invoice') || wants('bill') || wants('voucher'))) ||
      (canViewProjects && wants('project')) ||
      ((canViewProjects || canViewAccounting) && wants('site')));

  const assignedSet = needsProjectScope ? await assignedProjectSet(tx, userId) : null;
  const assignedIds = assignedSet ? [...assignedSet] : [];
  const hasAssignedProjects = !scoped || assignedIds.length > 0;
  const assignedSql =
    assignedIds.length > 0
      ? sql.join(
          assignedIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )
      : null;

  const escaped = escapeDefaultLikePattern(query);
  const exactLower = query.toLowerCase();
  const prefixPattern = `${escaped}%`;
  const containsPattern = `%${escaped}%`;
  const branchLimit = typeFilter ? limit : Math.min(25, limit);

  const branches: SQL[] = [];

  if (canViewAccounting && wants('invoice') && hasAssignedProjects) {
    const scopeSql = assignedSql
      ? sql`and i.project_id is not null and i.project_id in (${assignedSql})`
      : sql``;
    const invoiceSelect = sql`
      select
        i.id::text as id,
        'invoice'::text as entity_type,
        i.invoice_number as code_or_number,
        p.name as name_or_subtype,
        p.code as party_code,
        i.narration as extra_1,
        ''::text as extra_2,
        ''::text as extra_3,
        ''::text as extra_4,
        ''::text as extra_5,
        i.status::text as status,
        i.project_id::text as project_id,
        i.invoice_date::text as record_date,
        i.total_paise::bigint as amount_paise,
        (case
          when lower(i.invoice_number) = ${exactLower} then 3100
          when lower(p.name) = ${exactLower} or lower(p.code) = ${exactLower} then 3090
          when i.invoice_number ilike ${prefixPattern} then 2100
          when p.name ilike ${prefixPattern} or p.code ilike ${prefixPattern} then 2090
          else 1090
        end)::integer as match_rank
      from invoices i
      inner join parties p on p.id = i.party_id
      where i.company_id = ${company.id}::uuid
        ${scopeSql}
    `;
    branches.push(sql`(
      select * from (
        (
          ${invoiceSelect}
          and (
            i.invoice_number ilike ${containsPattern}
            or i.narration ilike ${containsPattern}
          )
          order by match_rank desc, i.invoice_date desc, i.invoice_number asc
          limit ${branchLimit}
        )
        union
        (
          ${invoiceSelect}
          and (p.type <> 'customer' or p.company_id = ${company.id}::uuid)
          and (
            p.name ilike ${containsPattern}
            or p.code ilike ${containsPattern}
          )
          order by match_rank desc, i.invoice_date desc, i.invoice_number asc
          limit ${branchLimit}
        )
      ) inv_hits
      order by match_rank desc, record_date desc, code_or_number asc
      limit ${branchLimit}
    )`);
  }

  if (canViewAccounting && wants('bill') && hasAssignedProjects) {
    const scopeSql = assignedSql
      ? sql`
        and exists (
          select 1 from bill_lines bl
          where bl.bill_id = b.id and bl.project_id in (${assignedSql})
        )
        and not exists (
          select 1 from bill_lines bl
          where bl.bill_id = b.id
            and bl.project_id is not null
            and bl.project_id not in (${assignedSql})
        )`
      : sql``;
    const billSelect = sql`
      select
        b.id::text as id,
        'bill'::text as entity_type,
        b.supplier_invoice_number as code_or_number,
        p.name as name_or_subtype,
        p.code as party_code,
        b.narration as extra_1,
        ''::text as extra_2,
        ''::text as extra_3,
        ''::text as extra_4,
        ''::text as extra_5,
        b.status::text as status,
        null::text as project_id,
        b.invoice_date::text as record_date,
        b.total_paise::bigint as amount_paise,
        (case
          when lower(b.supplier_invoice_number) = ${exactLower} then 3100
          when lower(p.name) = ${exactLower} or lower(p.code) = ${exactLower} then 3090
          when b.supplier_invoice_number ilike ${prefixPattern} then 2100
          when p.name ilike ${prefixPattern} or p.code ilike ${prefixPattern} then 2090
          else 1090
        end)::integer as match_rank
      from bills b
      inner join parties p on p.id = b.party_id
      where b.company_id = ${company.id}::uuid
        ${scopeSql}
    `;
    branches.push(sql`(
      select * from (
        (
          ${billSelect}
          and (
            b.supplier_invoice_number ilike ${containsPattern}
            or b.narration ilike ${containsPattern}
          )
          order by match_rank desc, b.invoice_date desc, b.supplier_invoice_number asc
          limit ${branchLimit}
        )
        union
        (
          ${billSelect}
          and (p.type <> 'customer' or p.company_id = ${company.id}::uuid)
          and (
            p.name ilike ${containsPattern}
            or p.code ilike ${containsPattern}
          )
          order by match_rank desc, b.invoice_date desc, b.supplier_invoice_number asc
          limit ${branchLimit}
        )
      ) bill_hits
      order by match_rank desc, record_date desc, code_or_number asc
      limit ${branchLimit}
    )`);
  }

  if (canViewAccounting && wants('party')) {
    branches.push(sql`(
      select
        p.id::text as id,
        'party'::text as entity_type,
        p.code as code_or_number,
        p.name as name_or_subtype,
        ''::text as party_code,
        p.contact_name as extra_1,
        p.gstin as extra_2,
        p.pan as extra_3,
        p.phone as extra_4,
        p.email as extra_5,
        p.type::text as status,
        null::text as project_id,
        null::text as record_date,
        null::bigint as amount_paise,
        (case
          when lower(p.code) = ${exactLower} then 3100
          when lower(p.name) = ${exactLower} then 3095
          when lower(p.gstin) = ${exactLower} or lower(p.pan) = ${exactLower} then 3085
          when p.code ilike ${prefixPattern} then 2100
          when p.name ilike ${prefixPattern} then 2095
          else 1090
        end)::integer as match_rank
      from parties p
      where (p.type <> 'customer' or p.company_id = ${company.id}::uuid)
        and p.type <> 'employee'
        and (
          p.code ilike ${containsPattern}
          or p.name ilike ${containsPattern}
          or p.contact_name ilike ${containsPattern}
          or p.gstin ilike ${containsPattern}
          or p.pan ilike ${containsPattern}
          or p.phone ilike ${containsPattern}
          or p.email ilike ${containsPattern}
        )
      order by match_rank desc, p.name asc, p.code asc
      limit ${branchLimit}
    )`);
  }

  if ((canViewAccounting || canViewProjects) && wants('employee')) {
    branches.push(sql`(
      select
        p.id::text as id,
        'employee'::text as entity_type,
        p.code as code_or_number,
        p.name as name_or_subtype,
        ''::text as party_code,
        p.contact_name as extra_1,
        ''::text as extra_2,
        ''::text as extra_3,
        p.phone as extra_4,
        p.email as extra_5,
        p.type::text as status,
        null::text as project_id,
        null::text as record_date,
        null::bigint as amount_paise,
        (case
          when lower(p.code) = ${exactLower} then 3100
          when lower(p.name) = ${exactLower} then 3095
          when p.code ilike ${prefixPattern} then 2100
          when p.name ilike ${prefixPattern} then 2095
          else 1090
        end)::integer as match_rank
      from parties p
      where p.type = 'employee'
        and (
          p.code ilike ${containsPattern}
          or p.name ilike ${containsPattern}
          or p.contact_name ilike ${containsPattern}
          or p.email ilike ${containsPattern}
          or p.phone ilike ${containsPattern}
        )
      order by match_rank desc, p.name asc, p.code asc
      limit ${branchLimit}
    )`);
  }

  if (canViewAccounting && wants('voucher') && hasAssignedProjects) {
    const scopeSql = assignedSql
      ? sql`
        and exists (
          select 1 from voucher_lines vl
          where vl.voucher_id = v.id and vl.project_id in (${assignedSql})
        )
        and not exists (
          select 1 from voucher_lines vl
          where vl.voucher_id = v.id
            and vl.project_id is not null
            and vl.project_id not in (${assignedSql})
        )`
      : sql``;
    branches.push(sql`(
      select
        vsub.id,
        'voucher'::text as entity_type,
        vsub.code_or_number,
        vsub.name_or_subtype,
        ''::text as party_code,
        vsub.extra_1,
        ''::text as extra_2,
        ''::text as extra_3,
        ''::text as extra_4,
        ''::text as extra_5,
        vsub.status,
        null::text as project_id,
        vsub.record_date,
        coalesce(
          (select sum(vl.debit_paise) from voucher_lines vl where vl.voucher_id = vsub.uuid_id),
          0
        )::bigint as amount_paise,
        vsub.match_rank
      from (
        select
          v.id as uuid_id,
          v.id::text as id,
          coalesce(v.number, '') as code_or_number,
          v.type::text as name_or_subtype,
          v.narration as extra_1,
          v.status::text as status,
          v.voucher_date::text as record_date,
          (case
            when lower(coalesce(v.number, '')) = ${exactLower} then 3100
            when coalesce(v.number, '') ilike ${prefixPattern} then 2100
            when lower(v.narration) = ${exactLower} then 3095
            when v.narration ilike ${prefixPattern} then 2095
            else 1090
          end)::integer as match_rank
        from vouchers v
        where v.company_id = ${company.id}::uuid
          ${scopeSql}
          and (
            v.number ilike ${containsPattern}
            or v.narration ilike ${containsPattern}
          )
        order by match_rank desc, v.voucher_date desc, v.id asc
        limit ${branchLimit}
      ) vsub
    )`);
  }

  if (canViewProjects && wants('project') && hasAssignedProjects) {
    const scopeSql = assignedSql ? sql`and pr.id in (${assignedSql})` : sql``;
    branches.push(sql`(
      select
        pr.id::text as id,
        'project'::text as entity_type,
        pr.code as code_or_number,
        pr.name as name_or_subtype,
        coalesce(cl.code, '') as party_code,
        pr.location as extra_1,
        coalesce(cl.name, '') as extra_2,
        ''::text as extra_3,
        ''::text as extra_4,
        ''::text as extra_5,
        pr.status::text as status,
        pr.id::text as project_id,
        pr.start_date::text as record_date,
        nullif(pr.contract_value_paise, 0)::bigint as amount_paise,
        (case
          when lower(pr.code) = ${exactLower} then 3100
          when lower(pr.name) = ${exactLower} then 3095
          when pr.code ilike ${prefixPattern} then 2100
          when pr.name ilike ${prefixPattern} then 2095
          else 1090
        end)::integer as match_rank
      from projects pr
      left join parties cl on cl.id = pr.client_id
      where pr.company_id = ${company.id}::uuid
        ${scopeSql}
        and (
          pr.code ilike ${containsPattern}
          or pr.name ilike ${containsPattern}
          or pr.location ilike ${containsPattern}
        )
      order by match_rank desc, pr.code asc
      limit ${branchLimit}
    )`);
  }

  if ((canViewProjects || canViewAccounting) && wants('site') && hasAssignedProjects) {
    const scopeSql = assignedSql
      ? sql`and d.project_id is not null and d.project_id in (${assignedSql})`
      : sql``;
    branches.push(sql`(
      select
        d.id::text as id,
        'site'::text as entity_type,
        d.code as code_or_number,
        d.name as name_or_subtype,
        coalesce(pr.code, '') as party_code,
        d.location as extra_1,
        coalesce(pr.name, '') as extra_2,
        ''::text as extra_3,
        ''::text as extra_4,
        ''::text as extra_5,
        d.status::text as status,
        d.project_id::text as project_id,
        null::text as record_date,
        null::bigint as amount_paise,
        (case
          when lower(d.code) = ${exactLower} then 3100
          when lower(d.name) = ${exactLower} then 3095
          when d.code ilike ${prefixPattern} then 2100
          when d.name ilike ${prefixPattern} then 2095
          else 1090
        end)::integer as match_rank
      from dimension_values d
      left join projects pr on pr.id = d.project_id
      where d.company_id = ${company.id}::uuid
        and d.kind = 'site'
        ${scopeSql}
        and (
          d.code ilike ${containsPattern}
          or d.name ilike ${containsPattern}
          or d.location ilike ${containsPattern}
        )
      order by match_rank desc, d.code asc
      limit ${branchLimit}
    )`);
  }

  if (branches.length === 0) return [];

  const combined = sql`
    select * from (
      ${sql.join(branches, sql` union all `)}
    ) search_hits
    order by match_rank desc, record_date desc nulls last, code_or_number asc
    limit ${limit}
  `;

  const result = await tx.execute(combined);
  const rows = (result.rows ?? []) as unknown as SearchSqlRow[];
  return rows.map((row) => mapSqlRow(company, row));
}

interface BatchSearchSqlRow extends SearchSqlRow {
  company_id: string;
}

async function searchBatchInDb(
  db: Database,
  companies: readonly CompanySummary[],
  options: {
    query: string;
    typeFilter: SearchEntityType | null;
    limit: number;
  },
): Promise<GlobalSearchResult[]> {
  if (companies.length === 0) return [];
  const companyById = new Map(companies.map((c) => [c.id, c]));
  const idsCsv = companies.map((c) => c.id).join(',');
  const acctCsv = companies.map((c) => (can(c.role, 'accounting', 'view') ? 't' : 'f')).join(',');
  const projCsv = companies.map((c) => (can(c.role, 'projects', 'view') ? 't' : 'f')).join(',');
  const res = await db.transaction((tx) =>
    tx.execute(sql`
      select * from lw_search_companies(
        string_to_array(${idsCsv}, ',')::uuid[],
        string_to_array(${acctCsv}, ',')::boolean[],
        string_to_array(${projCsv}, ',')::boolean[],
        ${options.query},
        ${options.typeFilter}::text,
        ${options.limit}
      )
    `),
  );
  const rows = (res.rows ?? []) as unknown as BatchSearchSqlRow[];
  const mapped: GlobalSearchResult[] = [];
  for (const row of rows) {
    const company = companyById.get(row.company_id);
    if (company) mapped.push(mapSqlRow(company, row));
  }
  return mapped;
}

export function registerSearchRoutes(app: FastifyInstance, options: SearchRouteOptions) {
  const { db, requireSession } = options;

  app.get('/search', { preHandler: requireSession }, async (request, reply) => {
    const parsed = searchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Check the search parameters.',
      } satisfies ApiErrorBody);
    }

    const rawCompanyId = parsed.data.companyId?.trim() || undefined;
    if (rawCompanyId && !z.uuid().safeParse(rawCompanyId).success) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a valid company.',
      } satisfies ApiErrorBody);
    }

    const rawType = parsed.data.type?.trim() || undefined;
    if (rawType && rawType !== 'all' && !isSearchEntityType(rawType)) {
      return reply.code(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Choose a valid search type.',
      } satisfies ApiErrorBody);
    }

    const user = request.auth!.user;
    const targetCompanies = await accessibleCompanies(db, user, rawCompanyId);
    if (rawCompanyId && targetCompanies.length === 0) {
      return reply.code(403).send({
        code: 'FORBIDDEN',
        message: 'You do not have access to this company.',
      } satisfies ApiErrorBody);
    }

    const trimmedQuery = parsed.data.q.trim();
    if (trimmedQuery.length < MIN_SEARCH_QUERY_LENGTH || targetCompanies.length === 0) {
      return {
        query: trimmedQuery,
        results: [],
        totalCount: 0,
      } satisfies GlobalSearchResponse;
    }

    const typeFilter = rawType && rawType !== 'all' ? (rawType as SearchEntityType) : null;
    const limit = parsed.data.limit;

    const batchEligible =
      targetCompanies.length > 1 ? targetCompanies.filter((c) => !isProjectScoped(c.role)) : [];
    const rowScoped =
      targetCompanies.length === 1
        ? targetCompanies
        : targetCompanies.filter((c) => isProjectScoped(c.role));

    const [batchResults, scopedResults] = await Promise.all([
      batchEligible.length > 0
        ? searchBatchInDb(db, batchEligible, {
            query: trimmedQuery,
            typeFilter,
            limit,
          })
        : Promise.resolve([]),
      rowScoped.length > 0
        ? mapCompaniesWithConcurrency(
            db,
            rowScoped,
            Math.min(4, rowScoped.length),
            (tx, company) =>
              searchCompanyInTx(tx, {
                company,
                userId: user.id,
                query: trimmedQuery,
                typeFilter,
                limit,
              }),
          )
        : Promise.resolve([]),
    ]);

    const perCompanyResults: GlobalSearchResult[][] =
      batchResults.length > 0 ? [batchResults, ...scopedResults] : scopedResults;

    const allMerged = mergeGlobalSearchResults(perCompanyResults, trimmedQuery, MAX_SEARCH_LIMIT);
    return {
      query: trimmedQuery,
      results: allMerged.slice(0, limit),
      totalCount: allMerged.length,
    } satisfies GlobalSearchResponse;
  });
}
