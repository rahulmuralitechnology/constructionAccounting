import type { Page } from '@playwright/test';
import { expect } from '../fixtures';
import { selectMuiOption } from '../helpers';

export class BankingReportsAdminPage {
  constructor(private readonly page: Page) {}

  async transferFunds(opts: {
    companyId: string;
    fromAccountName: string;
    toAccountName: RegExp;
    amountRupees: string;
    reference: string;
  }): Promise<void> {
    await this.page.goto(`/c/${opts.companyId}/banking`);
    await this.page.getByRole('button', { name: 'Transfer funds' }).click();
    const tDlg = this.page.getByRole('dialog', { name: 'Transfer funds' });
    await selectMuiOption(
      this.page,
      tDlg.getByRole('combobox', { name: /^From account/ }),
      new RegExp(opts.fromAccountName),
    );
    await selectMuiOption(
      this.page,
      tDlg.getByRole('combobox', { name: /^To account/ }),
      opts.toAccountName,
    );
    await tDlg.getByLabel(/^Amount \(INR\)/).fill(opts.amountRupees);
    await tDlg.getByLabel(/^Reference/).fill(opts.reference);
    await tDlg.getByRole('button', { name: 'Record transfer' }).click();
    await expect(tDlg).toBeHidden();
  }

  async verifyAllCoreReports(companyId: string): Promise<void> {
    for (const seg of [
      'trial-balance',
      'profit-and-loss',
      'balance-sheet',
      'cash-flow',
      'general-ledger',
      'ageing',
      'expense-reports',
      'project-reports',
    ]) {
      await this.page.goto(`/c/${companyId}/${seg}`);
      await expect(this.page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(this.page.locator('body')).not.toContainText('NaN');
    }
  }

  async exportTrialBalance(companyId: string): Promise<void> {
    await this.page.goto(`/c/${companyId}/trial-balance`);
    for (const btnLabel of [/Export CSV/i, /Export Excel|Export XLSX/i, /Export PDF/i]) {
      const btn = this.page.getByRole('button', { name: btnLabel }).first();
      if (await btn.isVisible()) {
        const dlPromise = this.page.waitForEvent('download');
        await btn.click();
        const dl = await dlPromise;
        expect(dl.suggestedFilename().length).toBeGreaterThan(0);
      }
    }
  }

  async createMcpConnection(name: string): Promise<string> {
    await this.page.goto('/mcp');
    await this.page.getByRole('button', { name: 'Create MCP connection' }).click();
    const mcpDlg = this.page.getByRole('dialog', { name: 'Create MCP connection' });
    await mcpDlg.getByLabel(/^Connection name/).fill(name);
    await mcpDlg.getByRole('button', { name: 'Create token' }).click();
    const readyDlg = this.page.getByRole('dialog', { name: /MCP connection ready/ });
    const token = await readyDlg.getByLabel('MCP access token').inputValue();
    expect(token).toMatch(/^lwmcp_/);
    await readyDlg.getByRole('button', { name: 'I have saved my token' }).click();
    return token;
  }

  async revokeMcpConnection(name: string): Promise<void> {
    await this.page.goto('/mcp');
    const row = this.page.getByRole('row', { name: new RegExp(name) });
    await row.getByRole('button', { name: 'Revoke' }).click();
    const confirmDlg = this.page.getByRole('dialog');
    if (await confirmDlg.isVisible()) {
      await confirmDlg.getByRole('button', { name: 'Revoke' }).last().click();
    }
  }

  async assertNoHorizontalOverflow(): Promise<void> {
    const hasOverflow = await this.page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasOverflow).toBe(false);
  }
}
