import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { createCompanyViaApi } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

async function signIn(page: Page, user: TestUser) {
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

test.describe('LedgerWorks MCP server & self-service connections', () => {
  test.skip(({ target }) => target !== 'web', 'MCP HTTP connections are verified in the web app.');

  let owner: TestUser;

  test.beforeAll(() => {
    owner = createUser('mcp-owner', { owner: true });
  });

  test('creates a scoped MCP connection, queries live MCP tools/resources/prompts, and revokes it', async ({
    appPage,
    playwright,
  }) => {
    await signIn(appPage, owner);

    const companyA = await createCompanyViaApi(appPage.request, 'mcp-a');
    const companyB = await createCompanyViaApi(appPage.request, 'mcp-b');

    // Create a ledger in Company A; company creation already seeds the current financial year.
    const ledgerRes = await appPage.request.post(`${DEPLOY_URL}/api/c/${companyA.id}/ledgers`, {
      data: { name: 'MCP Cash Account', nature: 'asset' },
    });
    expect(ledgerRes.status()).toBe(201);

    const fyRes = await appPage.request.get(`${DEPLOY_URL}/api/c/${companyA.id}/financial-years`);
    expect(fyRes.status()).toBe(200);
    const years = (await fyRes.json()) as Array<{ startDate: string }>;
    expect(years.length).toBeGreaterThan(0);
    const expectedStartDate = years[0]!.startDate;

    // Navigate to AI & MCP page via the sidebar navigation.
    await appPage.reload();
    await appPage.getByRole('link', { name: 'AI & MCP' }).click();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'AI & MCP connections' }),
    ).toBeVisible();

    // Catalog & example prompts should render.
    await expect(appPage.getByText('What you can ask your AI agent')).toBeVisible();
    await expect(appPage.getByText('Available read-only MCP tools')).toBeVisible();

    // Open Create MCP connection dialog and scope strictly to Company A.
    await appPage.getByRole('button', { name: 'Create MCP connection' }).click();
    const createDialog = appPage.getByRole('dialog', { name: 'Create MCP connection' });
    await expect(createDialog).toBeVisible();

    await createDialog.getByLabel(/^Connection name/).fill('Cursor Site Analyst');
    await createDialog.getByLabel(/^Notes/).fill('Read-only Company A queries');
    await createDialog.getByLabel('Company access').click();
    await appPage.getByRole('option', { name: 'Selected companies only' }).click();
    await createDialog.getByLabel(`${companyA.code} — ${companyA.legalName}`).check();
    await createDialog.getByRole('button', { name: 'Create token' }).click();

    // One-time setup dialog opens with bearer token and client setup tabs.
    const setupDialog = appPage.getByRole('dialog', {
      name: /MCP connection ready: Cursor Site Analyst/,
    });
    await expect(setupDialog).toBeVisible();
    const tokenValue = await setupDialog.getByLabel('MCP access token').inputValue();
    expect(tokenValue).toMatch(/^lwmcp_/);
    const endpointValue = await setupDialog.getByLabel('MCP Streamable HTTP endpoint').inputValue();
    expect(endpointValue).toContain('/api/mcp');

    // Check client config tabs.
    await expect(setupDialog.locator('pre')).toContainText(tokenValue);
    await setupDialog.getByRole('tab', { name: 'Claude Code' }).click();
    await expect(setupDialog.locator('pre')).toContainText('claude mcp add --transport http');
    await setupDialog.getByRole('tab', { name: 'Claude Desktop' }).click();
    await expect(setupDialog.locator('pre')).toContainText('mcp-remote');
    await setupDialog.getByRole('tab', { name: 'Generic HTTP / curl' }).click();
    await expect(setupDialog.locator('pre')).toContainText('tools/list');

    await setupDialog.getByRole('button', { name: 'I have saved my token' }).click();
    await expect(setupDialog).toBeHidden();

    // Connection appears as Active in the connections table.
    const row = appPage.getByRole('row', { name: /Cursor Site Analyst/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('Active');
    await expect(row).toContainText(companyA.code);

    // Call the live Streamable HTTP MCP endpoint as an external AI agent (no cookies).
    const mcpClient = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });

    const unauthRes = await mcpClient.post('/api/mcp', {
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(unauthRes.status()).toBe(401);

    const headers = {
      authorization: `Bearer ${tokenValue}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    };

    const initRes = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'playwright-agent', version: '1.0.0' },
        },
      },
    });
    expect(initRes.status()).toBe(200);
    const initJson = (await initRes.json()) as {
      result: { protocolVersion: string; serverInfo: { name: string }; instructions: string };
    };
    expect(initJson.result.protocolVersion).toBe('2025-03-26');
    expect(initJson.result.serverInfo.name).toBe('ledgerworks-mcp');
    expect(initJson.result.instructions).toContain('read-only');

    const toolsRes = await mcpClient.post('/api/mcp', {
      headers,
      data: { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    });
    expect(toolsRes.status()).toBe(200);
    const toolsJson = (await toolsRes.json()) as {
      result: { tools: Array<{ name: string; inputSchema: { type: string } }> };
    };
    expect(toolsJson.result.tools.length).toBeGreaterThanOrEqual(30);
    expect(toolsJson.result.tools.every((t) => t.inputSchema.type === 'object')).toBe(true);

    // list_companies returns only Company A (not Company B).
    const companiesCall = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_companies', arguments: {} },
      },
    });
    expect(companiesCall.status()).toBe(200);
    const companiesPayload = JSON.parse(
      ((await companiesCall.json()) as { result: { content: Array<{ text: string }> } }).result
        .content[0]!.text,
    ) as { companies: Array<{ id: string }> };
    expect(companiesPayload.companies.map((c) => c.id)).toEqual([companyA.id]);

    // get_trial_balance succeeds for Company A and rejects out-of-scope Company B.
    const tbARes = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_trial_balance', arguments: { companyId: companyA.id } },
      },
    });
    expect(tbARes.status()).toBe(200);
    const tbAJson = (await tbARes.json()) as {
      result: { isError?: boolean; content: Array<{ text: string }> };
    };
    expect(tbAJson.result.isError).toBeFalsy();
    expect(tbAJson.result.content[0]!.text).toContain(expectedStartDate);

    const tbBRes = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_trial_balance', arguments: { companyId: companyB.id } },
      },
    });
    expect(tbBRes.status()).toBe(200);
    const tbBJson = (await tbBRes.json()) as { result: { isError?: boolean } };
    expect(tbBJson.result.isError).toBe(true);

    // search_help_guides answers policy & workflow doubts.
    const helpRes = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'search_help_guides', arguments: { query: 'offline 14 days' } },
      },
    });
    expect(helpRes.status()).toBe(200);
    const helpText = ((await helpRes.json()) as { result: { content: Array<{ text: string }> } })
      .result.content[0]!.text;
    expect(helpText).toContain('SQLCipher');

    // resources/read & prompts/get succeed.
    const resRead = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 7,
        method: 'resources/read',
        params: { uri: 'ledgerworks://overview' },
      },
    });
    expect(resRead.status()).toBe(200);
    expect(await resRead.text()).toContain(companyA.legalName);

    const promptGet = await mcpClient.post('/api/mcp', {
      headers,
      data: {
        jsonrpc: '2.0',
        id: 8,
        method: 'prompts/get',
        params: { name: 'financial-health-check', arguments: { companyNameOrId: companyA.code } },
      },
    });
    expect(promptGet.status()).toBe(200);

    // Revoke the MCP token from the UI and verify immediate 401 rejection.
    await row.getByRole('button', { name: 'Revoke' }).click();
    const revokeDialog = appPage.getByRole('dialog', { name: 'Revoke MCP connection?' });
    await expect(revokeDialog).toBeVisible();
    await revokeDialog.getByRole('button', { name: 'Revoke token' }).click();
    await expect(revokeDialog).toBeHidden();
    await expect(row).toContainText('Revoked');

    const afterRevoke = await mcpClient.post('/api/mcp', {
      headers,
      data: { jsonrpc: '2.0', id: 9, method: 'tools/list' },
    });
    expect(afterRevoke.status()).toBe(401);

    await mcpClient.dispose();
  });
});
