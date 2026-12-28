import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { AuthUser } from '@ledgerworks/core';
import type { CompanySummary } from '@ledgerworks/domain';
import {
  consumeInternalMcpAuth,
  INTERNAL_MCP_NONCE_HEADER,
  withInternalMcpAuth,
} from './internal-auth';
import { dispatchMcpMessage } from './protocol';
import { LEDGERWORKS_MCP_TOOLS, type McpToolExecutionContext } from './tools';

const sampleUser: AuthUser = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'accountant@example.com',
  displayName: 'Asha Accountant',
  mfaEnabled: true,
  mfaSetupRequired: false,
  isOwner: false,
};

const sampleCompanies: CompanySummary[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'APEX',
    legalName: 'Apex Infra Pvt Ltd',
    status: 'active',
    role: 'accountant',
  },
];

function createMockContext(): { ctx: McpToolExecutionContext; cleanup: () => Promise<void> } {
  const rootApp = Fastify({ logger: false });
  rootApp.get('/c/:companyId/trial-balance', async (request) => {
    const auth = consumeInternalMcpAuth(request);
    if (!auth) throw new Error('Expected internal MCP auth');
    return {
      companyId: (request.params as { companyId: string }).companyId,
      rows: [
        {
          ledgerName: 'Cash on Hand',
          openingPaise: 100000,
          debitPaise: 50000,
          creditPaise: 0,
          closingPaise: 150000,
        },
      ],
    };
  });

  return {
    ctx: {
      auth: {
        tokenId: '22222222-2222-4222-8222-222222222222',
        tokenName: 'Test Agent',
        user: sampleUser,
        allowedCompanyIds: [sampleCompanies[0]!.id],
        companies: sampleCompanies,
      },
      rootApp,
    },
    cleanup: () => rootApp.close(),
  };
}

describe('internal-auth', () => {
  it('[SEC-005] [evidence:unit_test] allows single-use GET consumption and rejects non-GET requests', async () => {
    const app = Fastify({ logger: false });
    app.get('/probe', async (req) => ({ auth: consumeInternalMcpAuth(req)?.user.email ?? null }));
    app.post('/probe', async (req) => ({ auth: consumeInternalMcpAuth(req)?.user.email ?? null }));

    await withInternalMcpAuth(
      { sessionId: 'mcp:1', user: sampleUser, expiresAt: new Date(Date.now() + 60_000) },
      async (nonce) => {
        const postRes = await app.inject({
          method: 'POST',
          url: '/probe',
          headers: { [INTERNAL_MCP_NONCE_HEADER]: nonce },
        });
        expect(postRes.json()).toEqual({ auth: null });

        const firstGet = await app.inject({
          method: 'GET',
          url: '/probe',
          headers: { [INTERNAL_MCP_NONCE_HEADER]: nonce },
        });
        expect(firstGet.json()).toEqual({ auth: sampleUser.email });

        const replayGet = await app.inject({
          method: 'GET',
          url: '/probe',
          headers: { [INTERNAL_MCP_NONCE_HEADER]: nonce },
        });
        expect(replayGet.json()).toEqual({ auth: null });
      },
    );

    await app.close();
  });
});

describe('MCP protocol dispatcher', () => {
  it('handles initialize, notifications, ping, and tools/list with valid schemas', async () => {
    const { ctx, cleanup } = createMockContext();
    try {
      const init = await dispatchMcpMessage(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test' } },
        },
        ctx,
        { serverVersion: '1.2.3' },
      );
      expect(init?.result).toMatchObject({
        protocolVersion: '2025-03-26',
        serverInfo: { name: 'ledgerworks-mcp', version: '1.2.3' },
        capabilities: { tools: {}, resources: {}, prompts: {} },
      });

      const notif = await dispatchMcpMessage(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        ctx,
        { serverVersion: '1.2.3' },
      );
      expect(notif).toBeNull();

      const ping = await dispatchMcpMessage({ jsonrpc: '2.0', id: 2, method: 'ping' }, ctx, {
        serverVersion: '1.2.3',
      });
      expect(ping?.result).toEqual({});

      const toolsList = await dispatchMcpMessage(
        { jsonrpc: '2.0', id: 3, method: 'tools/list' },
        ctx,
        { serverVersion: '1.2.3' },
      );
      const listed = (toolsList?.result as { tools: Array<Record<string, unknown>> }).tools;
      expect(listed.length).toBe(LEDGERWORKS_MCP_TOOLS.length);
      for (const tool of listed) {
        expect(tool.inputSchema).toMatchObject({ type: 'object' });
        expect((tool.inputSchema as Record<string, unknown>).$schema).toBeUndefined();
        expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      }
    } finally {
      await cleanup();
    }
  });

  it('executes tools, enforces company scope, and annotates INR amounts', async () => {
    const { ctx, cleanup } = createMockContext();
    try {
      const tb = await dispatchMcpMessage(
        {
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: {
            name: 'get_trial_balance',
            arguments: { companyId: sampleCompanies[0]!.id },
          },
        },
        ctx,
        { serverVersion: '1.0.0' },
      );
      const tbResult = tb?.result as { content: Array<{ text: string }>; isError?: boolean };
      expect(tbResult.isError).toBeFalsy();
      const parsedTb = JSON.parse(tbResult.content[0]!.text) as {
        rows: Array<{ closingPaise: number; closingInr: string }>;
      };
      expect(parsedTb.rows[0]!.closingPaise).toBe(150000);
      expect(parsedTb.rows[0]!.closingInr).toContain('1,500.00');

      const outOfScope = await dispatchMcpMessage(
        {
          jsonrpc: '2.0',
          id: 11,
          method: 'tools/call',
          params: {
            name: 'get_trial_balance',
            arguments: { companyId: '99999999-9999-4999-8999-999999999999' },
          },
        },
        ctx,
        { serverVersion: '1.0.0' },
      );
      expect((outOfScope?.result as { isError?: boolean }).isError).toBe(true);

      const help = await dispatchMcpMessage(
        {
          jsonrpc: '2.0',
          id: 12,
          method: 'tools/call',
          params: {
            name: 'search_help_guides',
            arguments: { query: 'TDS retention' },
          },
        },
        ctx,
        { serverVersion: '1.0.0' },
      );
      const helpPayload = JSON.parse(
        (help?.result as { content: Array<{ text: string }> }).content[0]!.text,
      ) as { domainRules: Array<{ id: string }> };
      expect(helpPayload.domainRules.some((r) => r.id === 'domain-tds-and-retention')).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it('serves resources, prompts, and standard JSON-RPC errors', async () => {
    const { ctx, cleanup } = createMockContext();
    try {
      const resourcesList = await dispatchMcpMessage(
        { jsonrpc: '2.0', id: 20, method: 'resources/list' },
        ctx,
        { serverVersion: '1.0.0' },
      );
      expect(
        (resourcesList?.result as { resources: Array<{ uri: string }> }).resources.map(
          (r) => r.uri,
        ),
      ).toContain('ledgerworks://overview');

      const overview = await dispatchMcpMessage(
        {
          jsonrpc: '2.0',
          id: 21,
          method: 'resources/read',
          params: { uri: 'ledgerworks://overview' },
        },
        ctx,
        { serverVersion: '1.0.0' },
      );
      const overviewText = (overview?.result as { contents: Array<{ text: string }> }).contents[0]!
        .text;
      expect(overviewText).toContain('Apex Infra Pvt Ltd');

      const promptsList = await dispatchMcpMessage(
        { jsonrpc: '2.0', id: 22, method: 'prompts/list' },
        ctx,
        { serverVersion: '1.0.0' },
      );
      expect(
        (promptsList?.result as { prompts: Array<{ name: string }> }).prompts.length,
      ).toBeGreaterThanOrEqual(4);

      const promptGet = await dispatchMcpMessage(
        {
          jsonrpc: '2.0',
          id: 23,
          method: 'prompts/get',
          params: { name: 'party-statement-review', arguments: { partyName: 'Ramesh Steel' } },
        },
        ctx,
        { serverVersion: '1.0.0' },
      );
      expect(
        (promptGet?.result as { messages: Array<{ content: { text: string } }> }).messages[0]!
          .content.text,
      ).toContain('Ramesh Steel');

      const unknownMethod = await dispatchMcpMessage(
        { jsonrpc: '2.0', id: 24, method: 'nonexistent/method' },
        ctx,
        { serverVersion: '1.0.0' },
      );
      expect(unknownMethod?.error?.code).toBe(-32601);

      const unknownTool = await dispatchMcpMessage(
        { jsonrpc: '2.0', id: 25, method: 'tools/call', params: { name: 'no_such_tool' } },
        ctx,
        { serverVersion: '1.0.0' },
      );
      expect(unknownTool?.error?.code).toBe(-32602);
    } finally {
      await cleanup();
    }
  });
});
