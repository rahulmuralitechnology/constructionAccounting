import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  annotatePaiseForMcp,
  HELP_GUIDES,
  mergeGlobalSearchResults,
  todayInIndia,
  truncateMcpResult,
  type CompanySummary,
  type GlobalSearchResponse,
  type GlobalSearchResult,
  type McpToolDescriptor,
} from '@ledgerworks/domain';
import { INTERNAL_MCP_NONCE_HEADER, withInternalMcpAuth } from './internal-auth';
import type { ResolvedMcpAuth } from './tokens';

export interface McpToolExecutionContext {
  auth: ResolvedMcpAuth;
  rootApp: FastifyInstance;
}

export interface McpToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

export interface RegisteredMcpTool {
  name: string;
  category: string;
  title: string;
  description: string;
  schema: z.ZodType;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    destructiveHint: false;
    idempotentHint: true;
    openWorldHint: false;
  };
  handler: (ctx: McpToolExecutionContext, args: unknown) => Promise<McpToolResult>;
}

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isoDateDesc = 'Date in YYYY-MM-DD format';
const companyIdSchema = z.string().describe('Company UUID (from list_companies)');

function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const generated = z.toJSONSchema(schema, {
    target: 'draft-7',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  delete generated.$schema;
  return generated;
}

function okResult(payload: unknown): McpToolResult {
  const bounded = truncateMcpResult(payload);
  const annotated = annotatePaiseForMcp(bounded);
  return {
    content: [{ type: 'text', text: JSON.stringify(annotated, null, 2) }],
  };
}

function errorResult(message: string, details?: Record<string, unknown>): McpToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({ error: message, ...(details ?? {}) }, null, 2),
      },
    ],
  };
}

function buildQueryUrl(
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>,
): string {
  if (!params) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

async function fetchLedgerWorksGet(
  ctx: McpToolExecutionContext,
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>,
): Promise<{ ok: true; data: unknown } | { ok: false; result: McpToolResult }> {
  const url = buildQueryUrl(path, params);
  const response = await withInternalMcpAuth(
    {
      sessionId: `mcp:${ctx.auth.tokenId}`,
      user: ctx.auth.user,
      expiresAt: new Date(Date.now() + 60_000),
    },
    (nonce) =>
      ctx.rootApp.inject({
        method: 'GET',
        url,
        headers: {
          [INTERNAL_MCP_NONCE_HEADER]: nonce,
        },
      }),
  );

  let parsedBody: unknown;
  try {
    parsedBody = response.body ? JSON.parse(response.body) : null;
  } catch {
    parsedBody = response.body;
  }

  if (response.statusCode >= 400) {
    const errObj =
      parsedBody && typeof parsedBody === 'object' ? (parsedBody as Record<string, unknown>) : {};
    const message =
      typeof errObj.message === 'string'
        ? errObj.message
        : `LedgerWorks API returned HTTP ${response.statusCode}`;
    const code = typeof errObj.code === 'string' ? errObj.code : `HTTP_${response.statusCode}`;
    return {
      ok: false,
      result: errorResult(message, { code, status: response.statusCode, path }),
    };
  }

  return { ok: true, data: parsedBody };
}

async function invokeLedgerWorksGet(
  ctx: McpToolExecutionContext,
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>,
): Promise<McpToolResult> {
  const res = await fetchLedgerWorksGet(ctx, path, params);
  return res.ok ? okResult(res.data) : res.result;
}

function assertCompanyInScope(
  ctx: McpToolExecutionContext,
  companyId: string,
): { ok: true; company: CompanySummary } | { ok: false; result: McpToolResult } {
  const trimmed = companyId.trim();
  if (!uuidRegex.test(trimmed)) {
    return {
      ok: false,
      result: errorResult('Invalid companyId UUID. Call list_companies to get valid company IDs.'),
    };
  }
  const company = ctx.auth.companies.find((item) => item.id === trimmed);
  if (!company) {
    return {
      ok: false,
      result: errorResult(
        'Company is not accessible with this MCP connection. Call list_companies to see accessible companies.',
        { code: 'FORBIDDEN', companyId: trimmed },
      ),
    };
  }
  return { ok: true, company };
}

function resolveGroupCompanyIds(
  ctx: McpToolExecutionContext,
  requestedIds?: string[],
): { ok: true; companyIdsCsv: string | undefined } | { ok: false; result: McpToolResult } {
  const scopedIds = ctx.auth.companies.map((c) => c.id);
  if (requestedIds && requestedIds.length > 0) {
    const allowedSet = new Set(scopedIds);
    for (const id of requestedIds) {
      if (!uuidRegex.test(id)) {
        return { ok: false, result: errorResult(`Invalid companyId UUID: ${id}`) };
      }
      if (!allowedSet.has(id)) {
        return {
          ok: false,
          result: errorResult(`Company ${id} is outside this MCP connection's allowed scope.`, {
            code: 'FORBIDDEN',
          }),
        };
      }
    }
    return { ok: true, companyIdsCsv: requestedIds.join(',') };
  }

  if (ctx.auth.allowedCompanyIds !== null) {
    if (scopedIds.length === 0) {
      return {
        ok: false,
        result: errorResult('No accessible companies remain in this MCP connection scope.'),
      };
    }
    return { ok: true, companyIdsCsv: scopedIds.join(',') };
  }

  return { ok: true, companyIdsCsv: undefined };
}

function defineTool<S extends z.ZodType>(spec: {
  name: string;
  category: string;
  title: string;
  description: string;
  schema: S;
  handler: (ctx: McpToolExecutionContext, args: z.infer<S>) => Promise<McpToolResult>;
}): RegisteredMcpTool {
  return {
    name: spec.name,
    category: spec.category,
    title: spec.title,
    description: spec.description,
    schema: spec.schema,
    inputSchema: toJsonSchema(spec.schema),
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    handler: (ctx, args) => spec.handler(ctx, args as z.infer<S>),
  };
}

const DOMAIN_KNOWLEDGE_ENTRIES = [
  {
    id: 'domain-money-paise-inr',
    title: 'Money storage in paise and INR formatting',
    keywords: ['paise', 'inr', 'currency', 'rupees', 'rounding', 'money', 'amount'],
    summary:
      'LedgerWorks stores every monetary amount as exact integer paise (1 INR = 100 paise) to prevent floating-point rounding drift. MCP responses include both original *Paise fields and formatted *Inr fields.',
  },
  {
    id: 'domain-indian-fy',
    title: 'Indian Financial Year (April to March) and Period Closing',
    keywords: ['financial year', 'fy', 'april', 'march', 'period', 'soft close', 'hard close', 'lock', 'reopen'],
    summary:
      'Default Indian financial years run from 1 April to 31 March with 12 monthly accounting periods. Monthly soft close requires clearing the close checklist (bank reconciliations, pending approvals, unsynced devices, inter-company matches, tax review) and can be reopened by a Company Admin with an audited reason. Year-end hard close is Owner-only, transfers net profit/loss to retained earnings, carries forward balances, and starts a new voucher numbering year.',
  },
  {
    id: 'domain-separate-ap-ar',
    title: 'Separate Payables (AP) and Receivables (AR) — Never Auto-Offset',
    keywords: ['payable', 'receivable', 'ap', 'ar', 'netting', 'offset', 'party ledger', 'contractor'],
    summary:
      'When a party is both a supplier/contractor and a customer, LedgerWorks always tracks Payables (AP) and Receivables (AR) separately and never auto-offsets them. Settling AP against AR requires an explicit Party Netting document that goes through approval.',
  },
  {
    id: 'domain-tds-and-retention',
    title: 'TDS Withholding and Subcontractor Retention',
    keywords: ['tds', 'withholding', 'retention', 'holdback', 'deduction', 'subcontractor', 'bill'],
    summary:
      'Supplier and subcontractor bills can deduct TDS (Section 194C, 194J, etc.) and hold retention/recoveries/advances. Net payable equals Gross minus TDS minus Deductions; supplier payments are capped at net payable while withheld retention is tracked separately until released on its release date.',
  },
  {
    id: 'domain-offline-desktop',
    title: 'Windows Desktop Offline Mode & Time Limits (3 / 7 / 14 days)',
    keywords: ['offline', 'desktop', 'sync', '3 days', '7 days', '14 days', 'device', 'wipe', 'windows'],
    summary:
      'The Windows Electron desktop app uses an encrypted SQLite (SQLCipher) cache and idempotent outbox queue. Offline posting uses per-device voucher number prefixes and respects user role and approval limits (Cashier limited to petty cash). Offline time limits: reminder banner at 3 days, posting blocked at 7 days, read-only mode at 14 days; de-registered devices wipe local data on next start or sync.',
  },
  {
    id: 'domain-approvals-and-permissions',
    title: 'Role-Based Permissions, Project Scoping, and Approval Routing',
    keywords: ['role', 'permission', 'owner', 'admin', 'accountant', 'project manager', 'approver', 'cashier', 'auditor', 'approval'],
    summary:
      'Access is enforced by company membership roles (Owner has access across all companies; Company Admin, Accountant, Project Manager, Approver, Cashier, Auditor). Project Managers are strictly scoped to assigned projects. Multi-step approvals route bills, invoices, expenses, claims, journals, and netting documents by amount limit and project.',
  },
  {
    id: 'domain-mcp-security',
    title: 'How LedgerWorks MCP Connection Security Works',
    keywords: ['mcp', 'ai', 'agent', 'token', 'bearer', 'read-only', 'scope', 'security', 'cursor', 'claude'],
    summary:
      'Every LedgerWorks MCP token is strictly read-only, belongs to the user who created it, enforces that user’s company/project permissions and PostgreSQL Row-Level Security, and can optionally be restricted to a subset of companies and an expiry date. Tokens can be revoked at any time from AI & MCP Connections.',
  },
];

export const LEDGERWORKS_MCP_TOOLS: readonly RegisteredMcpTool[] = [
  // 1. Workspace & Discovery
  defineTool({
    name: 'get_workspace_overview',
    category: 'Workspace & Discovery',
    title: 'Get Workspace Overview',
    description:
      'Returns the authenticated user, MCP connection scope, accessible companies with roles, today’s date in India (IST), and LedgerWorks accounting conventions. Call this first when starting a session.',
    schema: z.object({}),
    handler: async (ctx) =>
      okResult({
        user: {
          id: ctx.auth.user.id,
          displayName: ctx.auth.user.displayName,
          email: ctx.auth.user.email,
          isOwner: ctx.auth.user.isOwner,
        },
        connection: {
          tokenName: ctx.auth.tokenName,
          scopedToCompanyIds: ctx.auth.allowedCompanyIds,
          readOnly: true,
        },
        todayInIndia: todayInIndia(),
        conventions: {
          currency: 'INR (stored as integer paise; *Inr siblings added for convenience)',
          financialYear: 'Indian Financial Year (April 1 to March 31 by default)',
          separateApAr: 'Payables and Receivables are kept separate unless explicitly netted',
        },
        accessibleCompanies: ctx.auth.companies,
      }),
  }),

  defineTool({
    name: 'list_companies',
    category: 'Workspace & Discovery',
    title: 'List Accessible Companies',
    description:
      'Lists all companies accessible to this MCP connection along with each company’s UUID, code, legal name, active status, your role, and approval limit.',
    schema: z.object({}),
    handler: async (ctx) => okResult({ companies: ctx.auth.companies }),
  }),

  defineTool({
    name: 'search_records',
    category: 'Workspace & Discovery',
    title: 'Search Records Across Companies',
    description:
      'Global search across invoices, supplier bills, vouchers, parties, employees, projects, and sites. Automatically respects the MCP connection’s company scope and user permissions.',
    schema: z.object({
      q: z.string().min(2).describe('Search text (minimum 2 characters)'),
      companyId: z.string().optional().describe('Optional company UUID to narrow the search'),
      type: z
        .enum(['all', 'invoice', 'bill', 'party', 'employee', 'voucher', 'project', 'site'])
        .optional()
        .describe('Optional entity type filter'),
      limit: z.number().int().min(1).max(100).optional().describe('Max results (default 25)'),
    }),
    handler: async (ctx, args) => {
      const limit = args.limit ?? 25;
      if (args.companyId) {
        const check = assertCompanyInScope(ctx, args.companyId);
        if (!check.ok) return check.result;
        return invokeLedgerWorksGet(ctx, '/search', {
          q: args.q,
          companyId: check.company.id,
          type: args.type,
          limit,
        });
      }

      if (ctx.auth.allowedCompanyIds === null) {
        return invokeLedgerWorksGet(ctx, '/search', {
          q: args.q,
          type: args.type,
          limit,
        });
      }

      if (ctx.auth.companies.length === 0) {
        return okResult({ query: args.q.trim(), results: [], totalCount: 0 });
      }

      const perCompany: GlobalSearchResult[][] = [];
      for (const company of ctx.auth.companies) {
        const res = await fetchLedgerWorksGet(ctx, '/search', {
          q: args.q,
          companyId: company.id,
          type: args.type,
          limit,
        });
        if (!res.ok) return res.result;
        const body = res.data as GlobalSearchResponse;
        perCompany.push(body.results ?? []);
      }

      const merged = mergeGlobalSearchResults(perCompany, args.q.trim(), limit);
      return okResult({
        query: args.q.trim(),
        results: merged.slice(0, limit),
        totalCount: merged.length,
      });
    },
  }),

  defineTool({
    name: 'list_financial_years',
    category: 'Workspace & Discovery',
    title: 'List Financial Years & Periods',
    description:
      'Lists financial years and their 12 monthly accounting periods (including open/closed status) for a company.',
    schema: z.object({ companyId: companyIdSchema }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/financial-years`);
    },
  }),

  defineTool({
    name: 'get_period_close_status',
    category: 'Workspace & Discovery',
    title: 'Get Period Close Checklist & Status',
    description:
      'Returns the monthly close checklist (bank recs, pending approvals, unsynced devices, inter-company match, tax review) and lock status for a period.',
    schema: z.object({
      companyId: companyIdSchema,
      periodId: z.string().describe('Accounting period UUID (from list_financial_years)'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.periodId)) return errorResult('Invalid periodId UUID.');
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/periods/${args.periodId}/close`);
    },
  }),

  // 2. Accounting & Financial Statements
  defineTool({
    name: 'list_chart_of_accounts',
    category: 'Accounting & Financial Statements',
    title: 'List Chart of Accounts',
    description:
      'Returns ledger groups (assets, liabilities, equity, income, expenses) and all ledgers for a company, optionally including current balances.',
    schema: z.object({
      companyId: companyIdSchema,
      includeBalances: z
        .boolean()
        .optional()
        .describe('Include current ledger balances (default true)'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const [groupsRes, ledgersRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/ledger-groups`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/ledgers`, {
          balances: args.includeBalances === false ? 'false' : undefined,
        }),
      ]);
      if (!groupsRes.ok) return groupsRes.result;
      if (!ledgersRes.ok) return ledgersRes.result;
      return okResult({ groups: groupsRes.data, ledgers: ledgersRes.data });
    },
  }),

  defineTool({
    name: 'get_trial_balance',
    category: 'Accounting & Financial Statements',
    title: 'Get Trial Balance',
    description:
      'Returns the Trial Balance (opening, debit, credit, closing balances per ledger) for a company and financial year or monthly period.',
    schema: z.object({
      companyId: companyIdSchema,
      yearId: z.string().optional().describe('Optional financial year UUID'),
      periodId: z.string().optional().describe('Optional monthly period UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/trial-balance`, {
        year: args.yearId,
        period: args.periodId,
      });
    },
  }),

  defineTool({
    name: 'get_general_ledger',
    category: 'Accounting & Financial Statements',
    title: 'Get General Ledger Statement',
    description:
      'Returns posted transactions and running balance for a specific ledger, optionally filtered by date range or cost allocation dimension.',
    schema: z.object({
      companyId: companyIdSchema,
      ledgerId: z.string().describe('Ledger UUID (from list_chart_of_accounts or get_trial_balance)'),
      from: z.string().optional().describe(`Start date (${isoDateDesc})`),
      to: z.string().optional().describe(`End date (${isoDateDesc})`),
      dimension: z
        .enum(['project', 'site', 'department', 'cost_code', 'cost_centre'])
        .optional()
        .describe('Optional cost allocation dimension filter'),
      value: z.string().optional().describe('Optional dimension value ID or project UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.ledgerId)) return errorResult('Invalid ledgerId UUID.');
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/ledgers/${args.ledgerId}/entries`, {
        from: args.from,
        to: args.to,
        dimension: args.dimension,
        value: args.value,
      });
    },
  }),

  defineTool({
    name: 'get_profit_and_loss',
    category: 'Accounting & Financial Statements',
    title: 'Get Profit & Loss Statement',
    description:
      'Returns the Income & Expense (Profit & Loss) statement for a company and financial year or period, with optional prior-period comparison.',
    schema: z.object({
      companyId: companyIdSchema,
      yearId: z.string().optional().describe('Optional financial year UUID'),
      periodId: z.string().optional().describe('Optional period UUID'),
      comparePrevious: z
        .boolean()
        .optional()
        .describe('Include previous year/month comparison column'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/profit-loss`, {
        year: args.yearId,
        period: args.periodId,
        compare: args.comparePrevious ? 'previous' : undefined,
      });
    },
  }),

  defineTool({
    name: 'get_balance_sheet',
    category: 'Accounting & Financial Statements',
    title: 'Get Balance Sheet',
    description:
      'Returns Assets, Liabilities, and Equity (including current-year profit) as at a specified date.',
    schema: z.object({
      companyId: companyIdSchema,
      asAt: z.string().optional().describe(`As-at date (${isoDateDesc}, defaults to today in India)`),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/balance-sheet`, {
        asAt: args.asAt,
      });
    },
  }),

  defineTool({
    name: 'get_cash_flow',
    category: 'Accounting & Financial Statements',
    title: 'Get Cash Flow Statement',
    description:
      'Returns the indirect-method Cash Flow statement (operating, investing, financing activities) for a company.',
    schema: z.object({
      companyId: companyIdSchema,
      from: z.string().optional().describe(`Start date (${isoDateDesc})`),
      to: z.string().optional().describe(`End date (${isoDateDesc})`),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/cash-flow`, {
        from: args.from,
        to: args.to,
      });
    },
  }),

  defineTool({
    name: 'list_vouchers',
    category: 'Accounting & Financial Statements',
    title: 'List Double-Entry Vouchers',
    description:
      'Lists receipt, payment, journal, and adjustment vouchers for a company, with optional filters by status, type, or date range.',
    schema: z.object({
      companyId: companyIdSchema,
      status: z.string().optional().describe('Optional status filter (e.g. draft, submitted, posted, reversed)'),
      type: z.string().optional().describe('Optional voucher type filter (receipt, payment, journal, adjustment)'),
      from: z.string().optional().describe(`Start voucherDate (${isoDateDesc})`),
      to: z.string().optional().describe(`End voucherDate (${isoDateDesc})`),
      limit: z.number().int().min(1).max(200).optional().describe('Max vouchers to return (default 100)'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const res = await fetchLedgerWorksGet(ctx, `/c/${check.company.id}/vouchers`, {
        limit: args.status || args.type || args.from || args.to ? 500 : (args.limit ?? 100),
      });
      if (!res.ok) return res.result;
      let items = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
      if (args.status) items = items.filter((v) => v.status === args.status);
      if (args.type) items = items.filter((v) => v.type === args.type);
      if (args.from) items = items.filter((v) => typeof v.voucherDate === 'string' && v.voucherDate >= args.from!);
      if (args.to) items = items.filter((v) => typeof v.voucherDate === 'string' && v.voucherDate <= args.to!);
      return okResult(items.slice(0, args.limit ?? 100));
    },
  }),

  defineTool({
    name: 'get_voucher_detail',
    category: 'Accounting & Financial Statements',
    title: 'Get Voucher Detail',
    description:
      'Returns complete details of a single voucher including every debit/credit line, party, cost allocation tags, and reversal links.',
    schema: z.object({
      companyId: companyIdSchema,
      voucherId: z.string().describe('Voucher UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.voucherId)) return errorResult('Invalid voucherId UUID.');
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/vouchers/${args.voucherId}`);
    },
  }),

  // 3. Parties, Payables & Receivables
  defineTool({
    name: 'list_parties',
    category: 'Parties, Payables & Receivables',
    title: 'List Parties',
    description:
      'Lists customers, suppliers, subcontractors, labour contractors, and employees for a company with optional type, active status, or text filter.',
    schema: z.object({
      companyId: companyIdSchema,
      type: z
        .enum(['customer', 'supplier', 'subcontractor', 'labour_contractor', 'employee', 'other'])
        .optional()
        .describe('Optional party type filter'),
      activeOnly: z.boolean().optional().describe('If true, return only active parties'),
      search: z.string().optional().describe('Case-insensitive substring match on code, name, PAN, or GSTIN'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const res = await fetchLedgerWorksGet(ctx, `/c/${check.company.id}/parties`);
      if (!res.ok) return res.result;
      let items = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
      if (args.type) items = items.filter((p) => p.type === args.type);
      if (args.activeOnly) items = items.filter((p) => p.active === true);
      if (args.search?.trim()) {
        const needle = args.search.trim().toLowerCase();
        items = items.filter((p) =>
          [p.code, p.name, p.pan, p.gstin, p.contactName].some(
            (val) => typeof val === 'string' && val.toLowerCase().includes(needle),
          ),
        );
      }
      return okResult(items);
    },
  }),

  defineTool({
    name: 'get_party_ledger',
    category: 'Parties, Payables & Receivables',
    title: 'Get Party Statement (Separate AP & AR)',
    description:
      'Returns party profile plus its statement showing Payables (AP) and Receivables (AR) separately without auto-offsetting.',
    schema: z.object({
      companyId: companyIdSchema,
      partyId: z.string().describe('Party UUID (from list_parties)'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.partyId)) return errorResult('Invalid partyId UUID.');
      const [partyRes, ledgerRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/parties/${args.partyId}`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/parties/${args.partyId}/ledger`),
      ]);
      if (!partyRes.ok) return partyRes.result;
      if (!ledgerRes.ok) return ledgerRes.result;
      return okResult({ party: partyRes.data, statement: ledgerRes.data });
    },
  }),

  defineTool({
    name: 'list_supplier_bills',
    category: 'Parties, Payables & Receivables',
    title: 'List Supplier & Contractor Bills',
    description:
      'Lists supplier and subcontractor bills for a company with optional status or party filter.',
    schema: z.object({
      companyId: companyIdSchema,
      status: z.string().optional().describe('Optional bill status (draft, submitted, approved, posted, rejected)'),
      partyId: z.string().optional().describe('Optional supplier/contractor party UUID'),
      limit: z.number().int().min(1).max(200).optional().describe('Max bills to return (default 100)'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const res = await fetchLedgerWorksGet(ctx, `/c/${check.company.id}/bills`, {
        limit: args.status || args.partyId ? 500 : (args.limit ?? 100),
      });
      if (!res.ok) return res.result;
      let items = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
      if (args.status) items = items.filter((b) => b.status === args.status);
      if (args.partyId) items = items.filter((b) => b.partyId === args.partyId);
      return okResult(items.slice(0, args.limit ?? 100));
    },
  }),

  defineTool({
    name: 'get_supplier_bill_detail',
    category: 'Parties, Payables & Receivables',
    title: 'Get Supplier Bill Detail',
    description:
      'Returns full supplier/contractor bill details including line items, taxes, TDS withholding, subcontractor deductions, retention, and payment allocations.',
    schema: z.object({
      companyId: companyIdSchema,
      billId: z.string().describe('Bill UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.billId)) return errorResult('Invalid billId UUID.');
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/bills/${args.billId}`);
    },
  }),

  defineTool({
    name: 'get_payables_summary',
    category: 'Parties, Payables & Receivables',
    title: 'Get Open Payables & Retained Amounts',
    description:
      'Returns all open/due/overdue supplier payables and tracked payable retention items for a company.',
    schema: z.object({ companyId: companyIdSchema }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const [payablesRes, retentionRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/payables`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/payable-retention`),
      ]);
      if (!payablesRes.ok) return payablesRes.result;
      if (!retentionRes.ok) return retentionRes.result;
      return okResult({ payables: payablesRes.data, payableRetention: retentionRes.data });
    },
  }),

  defineTool({
    name: 'list_supplier_payments',
    category: 'Parties, Payables & Receivables',
    title: 'List Supplier Payments',
    description: 'Lists payments made to suppliers and contractors for a company.',
    schema: z.object({
      companyId: companyIdSchema,
      partyId: z.string().optional().describe('Optional party UUID filter'),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const res = await fetchLedgerWorksGet(ctx, `/c/${check.company.id}/payments`);
      if (!res.ok) return res.result;
      let items = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
      if (args.partyId) items = items.filter((p) => p.partyId === args.partyId);
      return okResult(items.slice(0, args.limit ?? 100));
    },
  }),

  defineTool({
    name: 'list_client_invoices',
    category: 'Parties, Payables & Receivables',
    title: 'List Client Invoices',
    description:
      'Lists client invoices for a company with optional filters by status, customer partyId, or projectId.',
    schema: z.object({
      companyId: companyIdSchema,
      status: z.string().optional().describe('Optional invoice status filter'),
      partyId: z.string().optional().describe('Optional customer party UUID'),
      projectId: z.string().optional().describe('Optional project UUID'),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const res = await fetchLedgerWorksGet(ctx, `/c/${check.company.id}/invoices`, {
        limit: args.status || args.partyId || args.projectId ? 500 : (args.limit ?? 100),
      });
      if (!res.ok) return res.result;
      let items = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
      if (args.status) items = items.filter((i) => i.status === args.status);
      if (args.partyId) items = items.filter((i) => i.partyId === args.partyId);
      if (args.projectId) items = items.filter((i) => i.projectId === args.projectId);
      return okResult(items.slice(0, args.limit ?? 100));
    },
  }),

  defineTool({
    name: 'get_client_invoice_detail',
    category: 'Parties, Payables & Receivables',
    title: 'Get Client Invoice Detail',
    description:
      'Returns complete details of a client invoice including billing mode, lines, taxes, credit notes, retention, and receipt allocations.',
    schema: z.object({
      companyId: companyIdSchema,
      invoiceId: z.string().describe('Invoice UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.invoiceId)) return errorResult('Invalid invoiceId UUID.');
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/invoices/${args.invoiceId}`);
    },
  }),

  defineTool({
    name: 'list_customer_receipts',
    category: 'Parties, Payables & Receivables',
    title: 'List Customer Receipts',
    description: 'Lists customer receipts and unallocated receipt balances for a company.',
    schema: z.object({
      companyId: companyIdSchema,
      partyId: z.string().optional().describe('Optional customer party UUID filter'),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const res = await fetchLedgerWorksGet(ctx, `/c/${check.company.id}/receipts`);
      if (!res.ok) return res.result;
      let items = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
      if (args.partyId) items = items.filter((r) => r.partyId === args.partyId);
      return okResult(items.slice(0, args.limit ?? 100));
    },
  }),

  defineTool({
    name: 'get_ageing_report',
    category: 'Parties, Payables & Receivables',
    title: 'Get AP & AR Ageing Report',
    description:
      'Returns Accounts Payable (AP) and Accounts Receivable (AR) ageing buckets (current, 1-30, 31-60, 61-90, 90+ days) by party, optionally scoped to a project or party.',
    schema: z.object({
      companyId: companyIdSchema,
      asAt: z.string().optional().describe(`As-at date (${isoDateDesc})`),
      projectId: z.string().optional().describe('Optional project UUID filter'),
      partyId: z.string().optional().describe('Optional party UUID filter'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/ageing`, {
        asAt: args.asAt,
        projectId: args.projectId,
        partyId: args.partyId,
      });
    },
  }),

  // 4. Expenses, TA/DA, Advances & Petty Cash
  defineTool({
    name: 'list_office_expenses',
    category: 'Expenses, TA/DA & Petty Cash',
    title: 'List Office Expenses',
    description:
      'Lists office expenses (rent, utilities, stationery, repairs, etc.) for a company with optional status filter.',
    schema: z.object({
      companyId: companyIdSchema,
      status: z.enum(['draft', 'submitted', 'approved', 'rejected', 'posted']).optional(),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/expenses`, {
        status: args.status,
        limit: args.limit ?? 100,
      });
    },
  }),

  defineTool({
    name: 'list_tada_claims',
    category: 'Expenses, TA/DA & Petty Cash',
    title: 'List Employee TA/DA Claims',
    description:
      'Lists employee travel and daily allowance (TA/DA) claims with optional employee or status filter.',
    schema: z.object({
      companyId: companyIdSchema,
      employeeId: z.string().optional().describe('Optional employee party UUID'),
      status: z
        .enum(['draft', 'submitted', 'returned', 'approved', 'rejected', 'posted', 'settled'])
        .optional(),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/claims`, {
        employeeId: args.employeeId,
        status: args.status,
        limit: args.limit ?? 100,
      });
    },
  }),

  defineTool({
    name: 'get_advances_and_reimbursements',
    category: 'Expenses, TA/DA & Petty Cash',
    title: 'Get Employee Advances & Reimbursements',
    description:
      'Lists employee advances (outstanding and settled) and out-of-pocket employee reimbursements for a company.',
    schema: z.object({ companyId: companyIdSchema }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const [advancesRes, reimbRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/employee-advances`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/reimbursements`),
      ]);
      if (!advancesRes.ok) return advancesRes.result;
      if (!reimbRes.ok) return reimbRes.result;
      return okResult({ advances: advancesRes.data, reimbursements: reimbRes.data });
    },
  }),

  defineTool({
    name: 'list_petty_cash_funds',
    category: 'Expenses, TA/DA & Petty Cash',
    title: 'List or Inspect Petty Cash Funds',
    description:
      'Lists all petty cash floats/custodians/balances for a company, or fetches detailed vouchers and reconciliations when fundId is supplied.',
    schema: z.object({
      companyId: companyIdSchema,
      fundId: z.string().optional().describe('Optional petty cash fund UUID for full ledger & reconciliation detail'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (args.fundId) {
        if (!uuidRegex.test(args.fundId)) return errorResult('Invalid fundId UUID.');
        return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/petty-cash/${args.fundId}`);
      }
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/petty-cash`);
    },
  }),

  defineTool({
    name: 'get_expense_report',
    category: 'Expenses, TA/DA & Petty Cash',
    title: 'Get Consolidated Expense & Advance Report',
    description:
      'Returns the consolidated expense report across office expenses, TA/DA claims, advances, reimbursements, and petty cash.',
    schema: z.object({
      companyId: companyIdSchema,
      periodId: z.string().optional().describe('Optional period UUID'),
      fromDate: z.string().optional().describe(`Start date (${isoDateDesc})`),
      toDate: z.string().optional().describe(`End date (${isoDateDesc})`),
      employeeId: z.string().optional().describe('Optional employee UUID'),
      categoryId: z.string().optional().describe('Optional expense category UUID'),
      projectId: z.string().optional().describe('Optional project UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/expense-reports`, {
        periodId: args.periodId,
        fromDate: args.fromDate,
        toDate: args.toDate,
        employeeId: args.employeeId,
        categoryId: args.categoryId,
        projectId: args.projectId,
      });
    },
  }),

  // 5. Construction Projects & Billing
  defineTool({
    name: 'list_projects',
    category: 'Construction Projects & Billing',
    title: 'List Construction Projects',
    description:
      'Lists construction projects with sites, client, contract value, manager, and active/closed status for a company.',
    schema: z.object({ companyId: companyIdSchema }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/projects`);
    },
  }),

  defineTool({
    name: 'get_project_overview',
    category: 'Construction Projects & Billing',
    title: 'Get Project Detail, Costs & Profitability',
    description:
      'Returns project profile (sites, milestones, variations, rate schedules, budgets), cost breakdown (budget vs actual by category), and project profitability.',
    schema: z.object({
      companyId: companyIdSchema,
      projectId: z.string().describe('Project UUID (from list_projects)'),
      siteId: z.string().optional().describe('Optional site UUID filter for costs'),
      fromDate: z.string().optional().describe(`Optional start date for costs (${isoDateDesc})`),
      toDate: z.string().optional().describe(`Optional end date for costs (${isoDateDesc})`),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.projectId)) return errorResult('Invalid projectId UUID.');
      const [detailRes, costsRes, profitRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/projects/${args.projectId}`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/projects/${args.projectId}/costs`, {
          siteId: args.siteId,
          fromDate: args.fromDate,
          toDate: args.toDate,
        }),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/projects/${args.projectId}/profitability`),
      ]);
      if (!detailRes.ok) return detailRes.result;
      if (!costsRes.ok) return costsRes.result;
      if (!profitRes.ok) return profitRes.result;
      return okResult({
        project: detailRes.data,
        costs: costsRes.data,
        profitability: profitRes.data,
      });
    },
  }),

  defineTool({
    name: 'get_project_report_pack',
    category: 'Construction Projects & Billing',
    title: 'Get Project Report Pack',
    description:
      'Returns the consolidated project report pack (costs, budget variance with committed amounts, billing & unbilled backlog, contractor retention, profitability).',
    schema: z.object({
      companyId: companyIdSchema,
      projectId: z.string().describe('Project UUID'),
      siteId: z.string().optional().describe('Optional site UUID'),
      periodId: z.string().optional().describe('Optional period UUID'),
      fromDate: z.string().optional().describe(`Start date (${isoDateDesc})`),
      toDate: z.string().optional().describe(`End date (${isoDateDesc})`),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.projectId)) return errorResult('Invalid projectId UUID.');
      return invokeLedgerWorksGet(ctx, `/c/${check.company.id}/project-reports`, {
        projectId: args.projectId,
        siteId: args.siteId,
        periodId: args.periodId,
        fromDate: args.fromDate,
        toDate: args.toDate,
      });
    },
  }),

  defineTool({
    name: 'list_billable_costs_and_materials',
    category: 'Construction Projects & Billing',
    title: 'List Billable Costs & Site Materials',
    description:
      'Lists billable/non-billable project costs (exact-cost / cost-plus readiness) and site material inventory/valuations for a company.',
    schema: z.object({
      companyId: companyIdSchema,
      projectId: z.string().optional().describe('Optional project UUID filter'),
      readyOnly: z
        .boolean()
        .optional()
        .describe('If true, return only approved unbilled billable costs ready to invoice'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const [billableRes, materialsRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/billable-costs`, {
          projectId: args.projectId,
          readyOnly: args.readyOnly ? 'true' : undefined,
        }),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/materials`),
      ]);
      if (!billableRes.ok) return billableRes.result;
      if (!materialsRes.ok) return materialsRes.result;
      return okResult({
        billableCosts: billableRes.data,
        materials: materialsRes.data,
      });
    },
  }),

  // 6. Banking, Cash & Tax
  defineTool({
    name: 'get_cash_and_bank',
    category: 'Banking, Cash & Tax',
    title: 'Get Cash, Bank Accounts, Cheques & Reconciliation',
    description:
      'Returns company cash & bank accounts and cash position, plus optional single-account transaction history, bank reconciliation view, or cheque register.',
    schema: z.object({
      companyId: companyIdSchema,
      accountId: z
        .string()
        .optional()
        .describe('Optional bank/cash account UUID for detailed transaction history and reconciliation'),
      includeCheques: z.boolean().optional().describe('Also return the cheque register'),
      asAt: z.string().optional().describe(`As-at date for cash position (${isoDateDesc})`),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (args.accountId && !uuidRegex.test(args.accountId)) {
        return errorResult('Invalid accountId UUID.');
      }

      const [accountsRes, positionRes, detailRes, reconRes, chequesRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/bank-accounts`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/cash-position`, { asAt: args.asAt }),
        args.accountId
          ? fetchLedgerWorksGet(ctx, `/c/${check.company.id}/bank-accounts/${args.accountId}`)
          : Promise.resolve(null),
        args.accountId
          ? fetchLedgerWorksGet(
              ctx,
              `/c/${check.company.id}/bank-accounts/${args.accountId}/reconciliation`,
            )
          : Promise.resolve(null),
        args.includeCheques
          ? fetchLedgerWorksGet(ctx, `/c/${check.company.id}/banking/cheques`)
          : Promise.resolve(null),
      ]);

      if (!accountsRes.ok) return accountsRes.result;
      if (!positionRes.ok) return positionRes.result;
      if (detailRes && !detailRes.ok) return detailRes.result;

      return okResult({
        accounts: accountsRes.data,
        cashPosition: positionRes.data,
        ...(detailRes ? { accountDetail: detailRes.data } : {}),
        ...(reconRes && reconRes.ok ? { reconciliation: reconRes.data } : {}),
        ...(chequesRes && chequesRes.ok ? { chequeRegister: chequesRes.data } : {}),
      });
    },
  }),

  defineTool({
    name: 'get_tax_and_tds_summary',
    category: 'Banking, Cash & Tax',
    title: 'Get GST Tax Report & TDS Summary',
    description:
      'Returns the GST input/output tax report, configured tax codes, and party TDS deduction summary for a company.',
    schema: z.object({
      companyId: companyIdSchema,
      from: z.string().optional().describe(`Start date (${isoDateDesc})`),
      to: z.string().optional().describe(`End date (${isoDateDesc})`),
      periodId: z.string().optional().describe('Optional period UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      const [taxReportRes, taxCodesRes, tdsSummaryRes] = await Promise.all([
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/tax-reports`, {
          from: args.from,
          to: args.to,
          periodId: args.periodId,
        }),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/tax-codes`),
        fetchLedgerWorksGet(ctx, `/c/${check.company.id}/tds/summary`, {
          from: args.from,
          to: args.to,
        }),
      ]);
      if (!taxReportRes.ok) return taxReportRes.result;
      if (!taxCodesRes.ok) return taxCodesRes.result;
      if (!tdsSummaryRes.ok) return tdsSummaryRes.result;
      return okResult({
        taxReport: taxReportRes.data,
        taxCodes: taxCodesRes.data,
        tdsSummary: tdsSummaryRes.data,
      });
    },
  }),

  // 7. Approvals, Notifications, Group & Audit
  defineTool({
    name: 'list_approvals_and_notifications',
    category: 'Approvals, Group & Audit',
    title: 'List Pending Approvals & Alerts',
    description:
      'Returns pending approval requests for a company and/or live alerts (overdue bills/invoices, budget overruns, low petty cash, pending approvals) scoped to accessible companies.',
    schema: z.object({
      companyId: z.string().optional().describe('Optional company UUID to inspect its approval inbox & alerts'),
    }),
    handler: async (ctx, args) => {
      if (args.companyId) {
        const check = assertCompanyInScope(ctx, args.companyId);
        if (!check.ok) return check.result;
        const [approvalsRes, notifRes] = await Promise.all([
          fetchLedgerWorksGet(ctx, `/c/${check.company.id}/approvals`),
          fetchLedgerWorksGet(ctx, '/notifications', { companyId: check.company.id }),
        ]);
        if (!approvalsRes.ok) return approvalsRes.result;
        if (!notifRes.ok) return notifRes.result;
        return okResult({
          companyId: check.company.id,
          pendingApprovals: approvalsRes.data,
          notifications: notifRes.data,
        });
      }

      const scope = resolveGroupCompanyIds(ctx);
      if (!scope.ok) return scope.result;
      return invokeLedgerWorksGet(ctx, '/notifications', {
        companyIds: scope.companyIdsCsv,
      });
    },
  }),

  defineTool({
    name: 'get_group_overview',
    category: 'Approvals, Group & Audit',
    title: 'Get Owner & Group Consolidation Overview',
    description:
      'Fetches multi-company Owner/Group views (owner_dashboard, cash_position, consolidation, consolidated_cash_flow, or intercompany) strictly bounded by this MCP connection’s company scope.',
    schema: z.object({
      mode: z
        .enum([
          'owner_dashboard',
          'cash_position',
          'consolidation',
          'consolidated_cash_flow',
          'intercompany',
        ])
        .describe('Which group view to load'),
      companyIds: z
        .array(z.string())
        .optional()
        .describe('Optional subset of accessible company UUIDs'),
      from: z.string().optional().describe(`Start date (${isoDateDesc})`),
      to: z.string().optional().describe(`End date (${isoDateDesc})`),
      asAt: z.string().optional().describe(`As-at date (${isoDateDesc})`),
    }),
    handler: async (ctx, args) => {
      const scope = resolveGroupCompanyIds(ctx, args.companyIds);
      if (!scope.ok) return scope.result;

      if (args.mode === 'intercompany') {
        const res = await fetchLedgerWorksGet(ctx, '/inter-company');
        if (!res.ok) return res.result;
        if (ctx.auth.allowedCompanyIds === null && !args.companyIds?.length) {
          return okResult(res.data);
        }
        const allowedSet = new Set(
          args.companyIds?.length ? args.companyIds : ctx.auth.companies.map((c) => c.id),
        );
        const rows = Array.isArray(res.data) ? (res.data as Array<Record<string, unknown>>) : [];
        const filtered = rows.filter(
          (row) =>
            typeof row.fromCompanyId === 'string' &&
            typeof row.toCompanyId === 'string' &&
            allowedSet.has(row.fromCompanyId) &&
            allowedSet.has(row.toCompanyId),
        );
        return okResult(filtered);
      }

      const pathByMode: Record<
        Exclude<typeof args.mode, 'intercompany'>,
        string
      > = {
        owner_dashboard: '/owner-dashboard',
        cash_position: '/cash-position',
        consolidation: '/group/consolidation',
        consolidated_cash_flow: '/group/cash-flow',
      };

      return invokeLedgerWorksGet(ctx, pathByMode[args.mode], {
        companyIds: scope.companyIdsCsv,
        from: args.from,
        to: args.to,
        asAt: args.asAt,
      });
    },
  }),

  defineTool({
    name: 'get_record_audit_history',
    category: 'Approvals, Group & Audit',
    title: 'Get Record Audit History',
    description:
      'Returns the append-only audit log (who, when, action, before/after field changes) for a specific business record.',
    schema: z.object({
      companyId: companyIdSchema,
      entityType: z
        .enum([
          'bill',
          'invoice',
          'voucher',
          'party',
          'ledger',
          'project',
          'expense',
          'claim',
          'payment',
          'receipt',
        ])
        .describe('Record type'),
      entityId: z.string().describe('Record UUID'),
    }),
    handler: async (ctx, args) => {
      const check = assertCompanyInScope(ctx, args.companyId);
      if (!check.ok) return check.result;
      if (!uuidRegex.test(args.entityId)) return errorResult('Invalid entityId UUID.');

      const segmentByType: Record<typeof args.entityType, string> = {
        bill: 'bills',
        invoice: 'invoices',
        voucher: 'vouchers',
        party: 'parties',
        ledger: 'ledgers',
        project: 'projects',
        expense: 'expenses',
        claim: 'claims',
        payment: 'payments',
        receipt: 'receipts',
      };
      return invokeLedgerWorksGet(
        ctx,
        `/c/${check.company.id}/${segmentByType[args.entityType]}/${args.entityId}/history`,
      );
    },
  }),

  // 8. Help & Domain Knowledge
  defineTool({
    name: 'search_help_guides',
    category: 'Help & Domain Knowledge',
    title: 'Search Help Guides & LedgerWorks Rules',
    description:
      'Searches built-in role-based Help Centre guides and LedgerWorks accounting/construction rules (INR paise, Indian FY, separate AP/AR, TDS, subcontractor retention, offline limits, approvals, period close) to answer any workflow or policy doubt.',
    schema: z.object({
      query: z
        .string()
        .optional()
        .describe('Keywords or question (e.g. "offline", "TDS", "netting", "period close", "retention")'),
      role: z
        .enum(['owner', 'accountant', 'cashier', 'project_manager', 'approver', 'auditor'])
        .optional()
        .describe('Optional LedgerWorks role to filter guides'),
    }),
    handler: async (_ctx, args) => {
      const q = (args.query ?? '').trim().toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);

      const guides = HELP_GUIDES.filter((guide) => {
        if (args.role && !guide.roles.includes(args.role)) return false;
        if (tokens.length === 0) return true;
        const haystack = [
          guide.title,
          guide.summary,
          ...guide.sections.flatMap((s) => [s.heading, ...s.steps]),
        ]
          .join(' ')
          .toLowerCase();
        return tokens.some((token) => haystack.includes(token));
      });

      const rules = DOMAIN_KNOWLEDGE_ENTRIES.filter((entry) => {
        if (tokens.length === 0) return true;
        const haystack = `${entry.title} ${entry.summary} ${entry.keywords.join(' ')}`.toLowerCase();
        return tokens.some((token) => haystack.includes(token));
      });

      return okResult({
        query: args.query ?? '',
        domainRules: rules,
        helpGuides: guides,
      });
    },
  }),
];

export const LEDGERWORKS_MCP_TOOLS_BY_NAME = new Map(
  LEDGERWORKS_MCP_TOOLS.map((tool) => [tool.name, tool]),
);

export function listMcpToolDescriptors(): McpToolDescriptor[] {
  return LEDGERWORKS_MCP_TOOLS.map((tool) => ({
    name: tool.name,
    category: tool.category,
    title: tool.title,
    description: tool.description,
  }));
}
