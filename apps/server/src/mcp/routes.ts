import type { FastifyInstance, FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { uuidv7 } from '@ledgerworks/db';
import type { ApiErrorBody } from '@ledgerworks/core';
import {
  MCP_EXAMPLE_PROMPTS,
  MCP_PROTOCOL_VERSION,
  type CreatedMcpTokenResponse,
  type McpCatalogResponse,
} from '@ledgerworks/domain';
import type { Database } from '../services';
import { dispatchMcpMessage, type JsonRpcResponse } from './protocol';
import {
  createMcpToken,
  listMcpTokens,
  McpTokenError,
  resolveMcpToken,
  revokeMcpToken,
} from './tokens';
import { listMcpToolDescriptors } from './tools';

export interface McpRouteOptions {
  db: Database;
  rootApp: FastifyInstance;
  requireSession: preHandlerHookHandler;
  publicUrl: string;
  appVersion: string;
}

const tokenIdParams = z.object({ tokenId: z.uuid() });

function firstHeaderValue(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const first = value.split(',')[0]?.trim();
  return first || null;
}

export function resolveMcpEndpointUrl(request: FastifyRequest, publicUrl: string): string {
  const forwardedHost = firstHeaderValue(request.headers['x-forwarded-host']);
  const host = forwardedHost ?? firstHeaderValue(request.headers.host);
  const forwardedProto = firstHeaderValue(request.headers['x-forwarded-proto']);
  if (host) {
    const proto = forwardedProto ?? (request.protocol === 'https' ? 'https' : 'https');
    return `${proto}://${host}/api/mcp`;
  }
  return `${publicUrl.replace(/\/+$/, '')}/api/mcp`;
}

function setMcpCorsHeaders(reply: FastifyReply) {
  reply.header('access-control-allow-origin', '*');
  reply.header('access-control-allow-methods', 'POST, GET, DELETE, OPTIONS');
  reply.header(
    'access-control-allow-headers',
    'Content-Type, Authorization, Accept, MCP-Session-Id, MCP-Protocol-Version',
  );
  reply.header('access-control-expose-headers', 'MCP-Session-Id');
}

function extractBearerToken(request: FastifyRequest): string | undefined {
  const auth = firstHeaderValue(request.headers.authorization);
  if (!auth) return undefined;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

export function registerMcpRoutes(app: FastifyInstance, options: McpRouteOptions) {
  const { db, rootApp, requireSession, publicUrl, appVersion } = options;

  // --- MCP Streamable HTTP endpoint (mounted at /api/mcp via Caddy) ---

  app.options('/mcp', async (_request, reply) => {
    setMcpCorsHeaders(reply);
    return reply.code(204).send();
  });

  app.get('/mcp', async (_request, reply) => {
    setMcpCorsHeaders(reply);
    return reply
      .code(405)
      .header('allow', 'POST, DELETE, OPTIONS')
      .send({
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32000,
          message:
            'This stateless LedgerWorks MCP Streamable HTTP endpoint accepts POST JSON-RPC 2.0 requests with an Authorization: Bearer <token> header.',
        },
      });
  });

  app.delete('/mcp', async (_request, reply) => {
    setMcpCorsHeaders(reply);
    return reply.code(204).send();
  });

  app.post('/mcp', async (request, reply) => {
    setMcpCorsHeaders(reply);
    reply.header('cache-control', 'no-store');

    const bearer = extractBearerToken(request);
    const resolved = await resolveMcpToken(db, bearer);
    if (!resolved) {
      return reply
        .code(401)
        .header('www-authenticate', 'Bearer realm="LedgerWorks MCP"')
        .send({
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message:
              'Invalid, expired, or revoked MCP access token. Create a new token in LedgerWorks -> AI & MCP connections.',
          },
        });
    }

    const body = request.body;
    if (body === undefined || body === null || (typeof body !== 'object' && !Array.isArray(body))) {
      return reply.code(400).send({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Request body must be a JSON-RPC 2.0 object or batch.' },
      });
    }

    const incomingSessionId = firstHeaderValue(request.headers['mcp-session-id']);
    const sessionId = incomingSessionId ?? uuidv7();
    reply.header('mcp-session-id', sessionId);

    const ctx = { auth: resolved, rootApp };
    const protocolOpts = { serverVersion: appVersion };

    if (Array.isArray(body)) {
      if (body.length === 0) {
        return reply.code(400).send({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'JSON-RPC batch must not be empty.' },
        });
      }
      const responses: JsonRpcResponse[] = [];
      for (const item of body) {
        const res = await dispatchMcpMessage(item, ctx, protocolOpts);
        if (res) responses.push(res);
      }
      if (responses.length === 0) {
        return reply.code(202).send();
      }
      return reply.code(200).header('content-type', 'application/json').send(responses);
    }

    const response = await dispatchMcpMessage(body, ctx, protocolOpts);
    if (!response) {
      return reply.code(202).send();
    }
    return reply.code(200).header('content-type', 'application/json').send(response);
  });

  // --- Self-service MCP connection management routes (authenticated user session) ---

  app.get('/mcp/catalog', { preHandler: requireSession }, async (request) => {
    return {
      serverName: 'ledgerworks-mcp',
      serverVersion: appVersion,
      protocolVersion: MCP_PROTOCOL_VERSION,
      endpointUrl: resolveMcpEndpointUrl(request, publicUrl),
      readOnly: true,
      tools: listMcpToolDescriptors(),
      examplePrompts: [...MCP_EXAMPLE_PROMPTS],
    } satisfies McpCatalogResponse;
  });

  app.get('/mcp/tokens', { preHandler: requireSession }, async (request) => {
    return listMcpTokens(db, request.auth!.user);
  });

  app.post('/mcp/tokens', { preHandler: requireSession }, async (request, reply) => {
    try {
      const created = await createMcpToken(db, request.auth!.user, request.body);
      return reply.code(201).send({
        ...created,
        endpointUrl: resolveMcpEndpointUrl(request, publicUrl),
      } satisfies CreatedMcpTokenResponse);
    } catch (error) {
      if (error instanceof McpTokenError) {
        return reply.code(error.status).send(error.body);
      }
      throw error;
    }
  });

  app.delete('/mcp/tokens/:tokenId', { preHandler: requireSession }, async (request, reply) => {
    const params = tokenIdParams.safeParse(request.params);
    if (!params.success) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'MCP connection not found.',
      } satisfies ApiErrorBody);
    }
    const found = await revokeMcpToken(db, request.auth!.user, params.data.tokenId);
    if (!found) {
      return reply.code(404).send({
        code: 'NOT_FOUND',
        message: 'MCP connection not found.',
      } satisfies ApiErrorBody);
    }
    return reply.code(204).send();
  });
}
