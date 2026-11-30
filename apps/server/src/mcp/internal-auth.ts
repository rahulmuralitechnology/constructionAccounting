import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { AuthUser } from '@ledgerworks/core';

export const INTERNAL_MCP_NONCE_HEADER = 'x-ledgerworks-internal-mcp-nonce';

export interface InternalMcpAuthContext {
  sessionId: string;
  user: AuthUser;
  expiresAt: Date;
}

const pendingNonces = new Map<string, InternalMcpAuthContext>();

/**
 * Issues a single-use, strictly in-process nonce for internal GET `app.inject` calls made by
 * MCP tool handlers, and guarantees cleanup even if the handler throws.
 */
export async function withInternalMcpAuth<T>(
  auth: InternalMcpAuthContext,
  fn: (nonce: string) => Promise<T>,
): Promise<T> {
  const nonce = randomBytes(32).toString('hex');
  pendingNonces.set(nonce, auth);
  try {
    return await fn(nonce);
  } finally {
    pendingNonces.delete(nonce);
  }
}

/**
 * Consumes a single-use internal MCP auth nonce on GET requests only.
 * Non-GET requests always return null so MCP internal auth can never mutate state.
 */
export function consumeInternalMcpAuth(request: FastifyRequest): InternalMcpAuthContext | null {
  if (request.method !== 'GET') return null;
  const rawNonce = request.headers[INTERNAL_MCP_NONCE_HEADER];
  if (typeof rawNonce !== 'string' || !rawNonce) return null;
  const auth = pendingNonces.get(rawNonce);
  if (!auth) return null;
  pendingNonces.delete(rawNonce);
  return auth;
}
