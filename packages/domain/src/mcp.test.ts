import { describe, expect, it } from 'vitest';
import {
  annotatePaiseForMcp,
  buildMcpClientConfigs,
  resolveMcpTokenStatus,
  truncateMcpResult,
  validateCreateMcpTokenInput,
} from './mcp';

describe('validateCreateMcpTokenInput', () => {
  it('accepts valid unscoped and company-scoped payloads', () => {
    const unscoped = validateCreateMcpTokenInput({
      name: '  Cursor Analyst  ',
      description: '  Read-only queries  ',
      companyIds: null,
      expiresInDays: 90,
    });
    expect(unscoped.fieldErrors).toEqual({});
    expect(unscoped.input).toEqual({
      name: 'Cursor Analyst',
      description: 'Read-only queries',
      companyIds: null,
      expiresInDays: 90,
    });

    const scoped = validateCreateMcpTokenInput({
      name: 'Claude Desktop',
      companyIds: ['c1', 'c1', 'c2'],
    });
    expect(scoped.fieldErrors).toEqual({});
    expect(scoped.input.companyIds).toEqual(['c1', 'c2']);
    expect(scoped.input.expiresInDays).toBeNull();
  });

  it('rejects invalid names, empty company arrays, and out-of-range expiry', () => {
    const result = validateCreateMcpTokenInput({
      name: 'A',
      description: 'x'.repeat(301),
      companyIds: [],
      expiresInDays: 400,
    });
    expect(result.fieldErrors.name).toBeDefined();
    expect(result.fieldErrors.description).toBeDefined();
    expect(result.fieldErrors.companyIds).toBeDefined();
    expect(result.fieldErrors.expiresInDays).toBeDefined();
  });
});

describe('resolveMcpTokenStatus', () => {
  const now = new Date('2026-11-30T12:00:00.000Z');

  it('distinguishes active, expired, and revoked tokens', () => {
    expect(resolveMcpTokenStatus({ revokedAt: null, expiresAt: null }, now)).toBe('active');
    expect(
      resolveMcpTokenStatus({ revokedAt: null, expiresAt: '2026-12-01T00:00:00.000Z' }, now),
    ).toBe('active');
    expect(
      resolveMcpTokenStatus({ revokedAt: null, expiresAt: '2026-11-30T12:00:00.000Z' }, now),
    ).toBe('expired');
    expect(
      resolveMcpTokenStatus(
        {
          revokedAt: '2026-11-29T12:00:00.000Z',
          expiresAt: '2026-12-01T00:00:00.000Z',
        },
        now,
      ),
    ).toBe('revoked');
  });
});

describe('annotatePaiseForMcp', () => {
  it('adds formatted INR sibling keys beside *Paise fields recursively', () => {
    const output = annotatePaiseForMcp({
      totalPaise: 12345600,
      nested: [{ balancePaise: -5000, label: 'Cash' }],
      plainNumber: 42,
    }) as Record<string, unknown>;

    expect(output.totalPaise).toBe(12345600);
    expect(output.totalInr).toContain('1,23,456.00');
    const nested = output.nested as Array<Record<string, unknown>>;
    expect(nested[0]!.balancePaise).toBe(-5000);
    expect(nested[0]!.balanceInr).toContain('50.00');
    expect(output.plainNumber).toBe(42);
  });
});

describe('truncateMcpResult', () => {
  it('caps large top-level arrays and object array fields', () => {
    const top = truncateMcpResult([1, 2, 3, 4], 2);
    expect(top).toEqual({
      items: [1, 2],
      truncated: true,
      totalCount: 4,
      returnedCount: 2,
    });

    const nested = truncateMcpResult({ rows: [1, 2, 3], meta: 'ok' }, 2) as Record<
      string,
      unknown
    >;
    expect(nested.rows).toEqual([1, 2]);
    expect(nested.meta).toBe('ok');
    expect(nested._truncatedFields).toEqual({ rows: { totalCount: 3, returnedCount: 2 } });
  });
});

describe('buildMcpClientConfigs', () => {
  it('produces valid JSON and CLI snippets for AI agents', () => {
    const configs = buildMcpClientConfigs({
      endpointUrl: 'https://localhost:8443/api/mcp',
      token: 'lwmcp_test123',
    });

    const httpParsed = JSON.parse(configs.streamableHttpJson) as {
      mcpServers: { ledgerworks: { url: string; headers: { Authorization: string } } };
    };
    expect(httpParsed.mcpServers.ledgerworks.url).toBe('https://localhost:8443/api/mcp');
    expect(httpParsed.mcpServers.ledgerworks.headers.Authorization).toBe('Bearer lwmcp_test123');

    const desktopParsed = JSON.parse(configs.claudeDesktopJson) as {
      mcpServers: { ledgerworks: { command: string; args: string[] } };
    };
    expect(desktopParsed.mcpServers.ledgerworks.command).toBe('npx');
    expect(desktopParsed.mcpServers.ledgerworks.args).toContain('https://localhost:8443/api/mcp');

    expect(configs.claudeCodeCommand).toContain('claude mcp add --transport http ledgerworks');
    expect(configs.curlTestCommand).toContain('Bearer lwmcp_test123');
  });
});
