import { z } from 'zod';
import {
  HELP_GUIDES,
  MCP_PROTOCOL_VERSION,
  MCP_SUPPORTED_PROTOCOL_VERSIONS,
  todayInIndia,
} from '@ledgerworks/domain';
import {
  LEDGERWORKS_MCP_TOOLS,
  LEDGERWORKS_MCP_TOOLS_BY_NAME,
  type McpToolExecutionContext,
} from './tools';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpProtocolOptions {
  serverVersion: string;
}

const SERVER_NAME = 'ledgerworks-mcp';

const SERVER_INSTRUCTIONS = [
  'You are connected to LedgerWorks (multi-company Indian construction accounting & operations) over a strictly read-only MCP connection.',
  'Always call get_workspace_overview or list_companies first to discover the user’s accessible company UUIDs and roles.',
  'Monetary fields are stored as integer paise (*Paise); every response also provides formatted INR siblings (*Inr).',
  'Financial years run April to March (Indian FY) by default.',
  'Payables (AP) and Receivables (AR) for the same party are tracked separately and never auto-offset.',
  'For workflow, policy, TDS, retention, period close, or desktop offline-mode doubts, call search_help_guides.',
].join(' ');

const MCP_PROMPTS = [
  {
    name: 'financial-health-check',
    description:
      'Review Trial Balance, Profit & Loss, Balance Sheet, and Cash Position for a company.',
    arguments: [
      {
        name: 'companyNameOrId',
        description: 'Optional company name, code, or UUID to focus on',
        required: false,
      },
    ],
  },
  {
    name: 'project-cost-review',
    description:
      'Analyze construction project budgets vs actuals, cost categories, unbilled costs, and profitability.',
    arguments: [
      {
        name: 'projectNameOrId',
        description: 'Optional project name, code, or UUID',
        required: false,
      },
    ],
  },
  {
    name: 'party-statement-review',
    description:
      'Inspect a supplier, subcontractor, or customer statement with separate AP/AR balances, TDS, and retention.',
    arguments: [
      {
        name: 'partyName',
        description: 'Supplier, subcontractor, or customer name/code',
        required: true,
      },
    ],
  },
  {
    name: 'month-end-close-check',
    description:
      'Verify open period close checklist items, GST/TDS summaries, and overdue items before closing a month.',
    arguments: [
      {
        name: 'companyNameOrId',
        description: 'Optional company name, code, or UUID',
        required: false,
      },
    ],
  },
] as const;

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

function jsonRpcResult(id: string | number | null, result: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    result,
  };
}

function negotiateProtocolVersion(params: unknown): string {
  if (params && typeof params === 'object') {
    const requested = (params as Record<string, unknown>).protocolVersion;
    if (
      typeof requested === 'string' &&
      (MCP_SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ) {
      return requested;
    }
  }
  return MCP_PROTOCOL_VERSION;
}

export async function dispatchMcpMessage(
  rawMessage: unknown,
  ctx: McpToolExecutionContext,
  options: McpProtocolOptions,
): Promise<JsonRpcResponse | null> {
  if (!rawMessage || typeof rawMessage !== 'object' || Array.isArray(rawMessage)) {
    return jsonRpcError(null, -32600, 'Invalid JSON-RPC request object.');
  }

  const msg = rawMessage as Record<string, unknown>;
  const hasId = 'id' in msg && msg.id !== undefined;
  const id =
    typeof msg.id === 'string' || typeof msg.id === 'number' || msg.id === null ? msg.id : null;

  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || !msg.method) {
    return hasId ? jsonRpcError(id, -32600, 'Invalid JSON-RPC 2.0 envelope.') : null;
  }

  const method = msg.method;
  const params = msg.params;

  // Notifications carry no `id` and expect no JSON-RPC response body.
  if (!hasId || method.startsWith('notifications/')) {
    if (!hasId) return null;
  }

  try {
    switch (method) {
      case 'initialize': {
        const protocolVersion = negotiateProtocolVersion(params);
        return jsonRpcResult(id, {
          protocolVersion,
          capabilities: {
            tools: {},
            resources: {},
            prompts: {},
          },
          serverInfo: {
            name: SERVER_NAME,
            version: options.serverVersion,
          },
          instructions: SERVER_INSTRUCTIONS,
        });
      }

      case 'ping':
        return jsonRpcResult(id, {});

      case 'tools/list':
        return jsonRpcResult(id, {
          tools: LEDGERWORKS_MCP_TOOLS.map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: tool.annotations,
          })),
        });

      case 'tools/call': {
        if (!params || typeof params !== 'object') {
          return jsonRpcError(id, -32602, 'tools/call requires params object with name.');
        }
        const callParams = params as Record<string, unknown>;
        if (typeof callParams.name !== 'string' || !callParams.name) {
          return jsonRpcError(id, -32602, 'tools/call requires a non-empty tool name.');
        }

        const tool = LEDGERWORKS_MCP_TOOLS_BY_NAME.get(callParams.name);
        if (!tool) {
          return jsonRpcError(id, -32602, `Unknown MCP tool: ${callParams.name}`);
        }

        const rawArgs = callParams.arguments === undefined ? {} : callParams.arguments;
        const parsed = tool.schema.safeParse(rawArgs);
        if (!parsed.success) {
          return jsonRpcResult(id, {
            isError: true,
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    error: 'Invalid tool arguments.',
                    details: z.prettifyError(parsed.error),
                  },
                  null,
                  2,
                ),
              },
            ],
          });
        }

        const result = await tool.handler(ctx, parsed.data);
        return jsonRpcResult(id, result);
      }

      case 'resources/list':
        return jsonRpcResult(id, {
          resources: [
            {
              uri: 'ledgerworks://overview',
              name: 'LedgerWorks Workspace Overview',
              description:
                'Authenticated user, accessible companies, roles, and LedgerWorks accounting rules.',
              mimeType: 'application/json',
            },
            {
              uri: 'ledgerworks://help/guides',
              name: 'LedgerWorks Role-Based Help Guides',
              description: 'Complete list of built-in role-based LedgerWorks user & policy guides.',
              mimeType: 'application/json',
            },
          ],
        });

      case 'resources/templates/list':
        return jsonRpcResult(id, {
          resourceTemplates: [
            {
              uriTemplate: 'ledgerworks://help/guides/{guideId}',
              name: 'LedgerWorks Help Guide',
              description: 'Detailed steps and rules for a specific LedgerWorks Help Centre guide.',
              mimeType: 'application/json',
            },
          ],
        });

      case 'resources/read': {
        if (
          !params ||
          typeof params !== 'object' ||
          typeof (params as Record<string, unknown>).uri !== 'string'
        ) {
          return jsonRpcError(id, -32602, 'resources/read requires params.uri string.');
        }
        const uri = String((params as Record<string, unknown>).uri);

        if (uri === 'ledgerworks://overview') {
          return jsonRpcResult(id, {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(
                  {
                    user: {
                      id: ctx.auth.user.id,
                      displayName: ctx.auth.user.displayName,
                      email: ctx.auth.user.email,
                      isOwner: ctx.auth.user.isOwner,
                    },
                    connectionName: ctx.auth.tokenName,
                    todayInIndia: todayInIndia(),
                    accessibleCompanies: ctx.auth.companies,
                    instructions: SERVER_INSTRUCTIONS,
                  },
                  null,
                  2,
                ),
              },
            ],
          });
        }

        if (uri === 'ledgerworks://help/guides') {
          return jsonRpcResult(id, {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(HELP_GUIDES, null, 2),
              },
            ],
          });
        }

        if (uri.startsWith('ledgerworks://help/guides/')) {
          const guideId = uri.slice('ledgerworks://help/guides/'.length);
          const guide = HELP_GUIDES.find((item) => item.id === guideId);
          if (!guide) {
            return jsonRpcError(id, -32602, `Help guide not found: ${guideId}`);
          }
          return jsonRpcResult(id, {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(guide, null, 2),
              },
            ],
          });
        }

        return jsonRpcError(id, -32602, `Unknown resource URI: ${uri}`);
      }

      case 'prompts/list':
        return jsonRpcResult(id, { prompts: MCP_PROMPTS });

      case 'prompts/get': {
        if (
          !params ||
          typeof params !== 'object' ||
          typeof (params as Record<string, unknown>).name !== 'string'
        ) {
          return jsonRpcError(id, -32602, 'prompts/get requires params.name string.');
        }
        const promptParams = params as { name: string; arguments?: Record<string, unknown> };
        const promptDef = MCP_PROMPTS.find((p) => p.name === promptParams.name);
        if (!promptDef) {
          return jsonRpcError(id, -32602, `Unknown prompt: ${promptParams.name}`);
        }
        const args = promptParams.arguments ?? {};
        const companyHint =
          typeof args.companyNameOrId === 'string' && args.companyNameOrId
            ? ` Focus on company "${args.companyNameOrId}".`
            : '';
        const projectHint =
          typeof args.projectNameOrId === 'string' && args.projectNameOrId
            ? ` Focus on project "${args.projectNameOrId}".`
            : '';
        const partyHint =
          typeof args.partyName === 'string' && args.partyName
            ? ` Party: "${args.partyName}".`
            : '';

        const textByPrompt: Record<string, string> = {
          'financial-health-check': `Use list_companies, get_trial_balance, get_profit_and_loss, get_balance_sheet, and get_cash_and_bank to summarize financial health in INR.${companyHint}`,
          'project-cost-review': `Use list_companies, list_projects, get_project_overview, and list_billable_costs_and_materials to review budget vs actuals, overruns, unbilled costs, and margin.${projectHint}`,
          'party-statement-review': `Use list_companies, list_parties, get_party_ledger, and get_ageing_report to review payables and receivables separately (never auto-offset) plus TDS/retention.${partyHint}`,
          'month-end-close-check': `Use list_companies, list_financial_years, get_period_close_status, list_notifications, and get_tax_and_tds_summary to verify readiness for monthly soft close.${companyHint}`,
        };

        return jsonRpcResult(id, {
          description: promptDef.description,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: textByPrompt[promptDef.name]!,
              },
            },
          ],
        });
      }

      default:
        return jsonRpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal MCP execution error';
    return jsonRpcError(id, -32603, message);
  }
}
