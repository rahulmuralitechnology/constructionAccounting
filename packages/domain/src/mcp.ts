import { formatPaise } from './money';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export const MCP_SUPPORTED_PROTOCOL_VERSIONS = [
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

export const MCP_TOKEN_PREFIX = 'lwmcp_';

export type McpTokenStatus = 'active' | 'expired' | 'revoked';

export interface McpCompanyScopeItem {
  id: string;
  code: string;
  legalName: string;
}

export interface McpTokenSummary {
  id: string;
  name: string;
  description: string;
  tokenPrefix: string;
  allowedCompanyIds: string[] | null;
  allowedCompanies: McpCompanyScopeItem[];
  status: McpTokenStatus;
  expiresAt: string | null;
  lastUsedAt: string | null;
  usageCount: number;
  createdAt: string;
  revokedAt: string | null;
}

export interface CreateMcpTokenInput {
  name: string;
  description?: string;
  companyIds?: string[] | null;
  expiresInDays?: number | null;
}

export interface CreatedMcpTokenResponse {
  token: string;
  connection: McpTokenSummary;
  endpointUrl: string;
}

export interface McpToolDescriptor {
  name: string;
  category: string;
  title: string;
  description: string;
}

export interface McpExamplePrompt {
  category: string;
  question: string;
}

export interface McpCatalogResponse {
  serverName: string;
  serverVersion: string;
  protocolVersion: string;
  endpointUrl: string;
  readOnly: true;
  tools: McpToolDescriptor[];
  examplePrompts: McpExamplePrompt[];
}

export const MCP_EXAMPLE_PROMPTS: readonly McpExamplePrompt[] = [
  {
    category: 'Accounting & Financial Statements',
    question:
      'Show the Trial Balance and Profit & Loss for my main company this financial year and highlight the top 5 expense ledgers.',
  },
  {
    category: 'Accounting & Financial Statements',
    question:
      'Why does our Balance Sheet cash balance differ from our net profit this month? Check the Cash Flow statement and explain.',
  },
  {
    category: 'Payables & Receivables',
    question:
      'Which supplier bills are overdue right now, and how much TDS and subcontractor retention is currently withheld?',
  },
  {
    category: 'Payables & Receivables',
    question:
      'Show the party ledger for our top subcontractor — list payables and receivables separately without netting them.',
  },
  {
    category: 'Construction Projects & Budgets',
    question:
      'Which construction projects are over budget right now? Break down budget vs actual by cost category and profitability.',
  },
  {
    category: 'Construction Projects & Budgets',
    question:
      'List all approved billable costs not yet billed to the client and summarize current site material balances.',
  },
  {
    category: 'Expenses & Cash',
    question:
      'Summarize our cash & bank position across accounts and check any pending TA/DA claims, employee advances, or petty cash balances.',
  },
  {
    category: 'Tax & Compliance',
    question:
      'Summarize GST input/output and TDS deductions for the current period and tell me what needs attention before filing.',
  },
  {
    category: 'Group Consolidation',
    question:
      'Give me an owner dashboard summary across all companies, including overdue items, pending approvals, and inter-company balances.',
  },
  {
    category: 'How-To & Policy Doubts',
    question:
      'How do monthly soft close, year-end hard close, and offline desktop limits (3, 7, and 14 days) work in LedgerWorks?',
  },
];

export interface ValidatedMcpTokenInput {
  name: string;
  description: string;
  companyIds: string[] | null;
  expiresInDays: number | null;
}

export function validateCreateMcpTokenInput(raw: unknown): {
  input: ValidatedMcpTokenInput;
  fieldErrors: Record<string, string>;
} {
  const fieldErrors: Record<string, string> = {};
  const record =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : ({} as Record<string, unknown>);

  const rawName = typeof record.name === 'string' ? record.name.trim() : '';
  if (rawName.length < 2) {
    fieldErrors.name = 'Enter a connection name of at least 2 characters.';
  } else if (rawName.length > 100) {
    fieldErrors.name = 'Connection name must be 100 characters or fewer.';
  }

  const rawDescription = typeof record.description === 'string' ? record.description.trim() : '';
  if (rawDescription.length > 300) {
    fieldErrors.description = 'Description must be 300 characters or fewer.';
  }

  let companyIds: string[] | null = null;
  if (record.companyIds !== undefined && record.companyIds !== null) {
    if (!Array.isArray(record.companyIds)) {
      fieldErrors.companyIds = 'Choose valid companies or allow all accessible companies.';
    } else {
      const cleaned: string[] = [];
      for (const item of record.companyIds) {
        if (typeof item !== 'string' || !item.trim()) {
          fieldErrors.companyIds = 'Every selected company ID must be a non-empty string.';
          break;
        }
        const trimmed = item.trim();
        if (!cleaned.includes(trimmed)) cleaned.push(trimmed);
      }
      if (!fieldErrors.companyIds) {
        if (cleaned.length === 0) {
          fieldErrors.companyIds = 'Select at least one company or allow all accessible companies.';
        } else {
          companyIds = cleaned;
        }
      }
    }
  }

  let expiresInDays: number | null = null;
  if (record.expiresInDays !== undefined && record.expiresInDays !== null) {
    const parsed =
      typeof record.expiresInDays === 'number'
        ? record.expiresInDays
        : Number(record.expiresInDays);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
      fieldErrors.expiresInDays = 'Expiry must be between 1 and 365 days, or no expiry.';
    } else {
      expiresInDays = parsed;
    }
  }

  return {
    input: {
      name: rawName,
      description: rawDescription,
      companyIds,
      expiresInDays,
    },
    fieldErrors,
  };
}

export function resolveMcpTokenStatus(
  row: { revokedAt: Date | string | null; expiresAt: Date | string | null },
  now = new Date(),
): McpTokenStatus {
  if (row.revokedAt !== null) return 'revoked';
  if (row.expiresAt !== null) {
    const expires = row.expiresAt instanceof Date ? row.expiresAt : new Date(row.expiresAt);
    if (!Number.isNaN(expires.getTime()) && expires.getTime() <= now.getTime()) {
      return 'expired';
    }
  }
  return 'active';
}

const MAX_ANNOTATE_DEPTH = 12;

/**
 * Recursively adds `<base>Inr` formatted INR siblings alongside numeric `*Paise` properties
 * while keeping the exact integer paise fields untouched.
 */
export function annotatePaiseForMcp(value: unknown, depth = 0): unknown {
  if (depth > MAX_ANNOTATE_DEPTH || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => annotatePaiseForMcp(item, depth + 1));
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }

  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const annotated = annotatePaiseForMcp(entry, depth + 1);
    out[key] = annotated;
    if (
      key.endsWith('Paise') &&
      key.length > 'Paise'.length &&
      typeof entry === 'number' &&
      Number.isFinite(entry)
    ) {
      const inrKey = `${key.slice(0, -'Paise'.length)}Inr`;
      if (!(inrKey in out) && !(inrKey in (value as Record<string, unknown>))) {
        out[inrKey] = formatPaise(entry);
      }
    }
  }
  return out;
}

/**
 * Bounds large array payloads so AI agent context windows stay fast and readable.
 */
export function truncateMcpResult(value: unknown, maxArrayItems = 150): unknown {
  if (Array.isArray(value)) {
    if (value.length <= maxArrayItems) return value;
    return {
      items: value.slice(0, maxArrayItems),
      truncated: true,
      totalCount: value.length,
      returnedCount: maxArrayItems,
    };
  }

  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const record = value as Record<string, unknown>;
    const truncatedFields: Record<string, { totalCount: number; returnedCount: number }> = {};
    let changed = false;
    const next: Record<string, unknown> = {};

    for (const [key, entry] of Object.entries(record)) {
      if (Array.isArray(entry) && entry.length > maxArrayItems) {
        next[key] = entry.slice(0, maxArrayItems);
        truncatedFields[key] = { totalCount: entry.length, returnedCount: maxArrayItems };
        changed = true;
      } else {
        next[key] = entry;
      }
    }

    if (changed) {
      next._truncatedFields = truncatedFields;
      return next;
    }
  }

  return value;
}

export interface McpClientConfigs {
  streamableHttpJson: string;
  claudeCodeCommand: string;
  claudeDesktopJson: string;
  curlTestCommand: string;
}

export function buildMcpClientConfigs(params: {
  endpointUrl: string;
  token: string;
  serverKey?: string;
}): McpClientConfigs {
  const serverKey = params.serverKey?.trim() || 'ledgerworks';
  const endpointUrl = params.endpointUrl.trim();
  const token = params.token.trim();

  const streamableHttpJson = JSON.stringify(
    {
      mcpServers: {
        [serverKey]: {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeCodeCommand = `claude mcp add --transport http ${serverKey} "${endpointUrl}" --header "Authorization: Bearer ${token}"`;

  const claudeDesktopJson = JSON.stringify(
    {
      mcpServers: {
        [serverKey]: {
          command: 'npx',
          args: [
            '-y',
            'mcp-remote',
            endpointUrl,
            '--header',
            `Authorization: Bearer ${token}`,
          ],
        },
      },
    },
    null,
    2,
  );

  const curlTestCommand = `curl -sS -X POST "${endpointUrl}" -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -H "Authorization: Bearer ${token}" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  return {
    streamableHttpJson,
    claudeCodeCommand,
    claudeDesktopJson,
    curlTestCommand,
  };
}
