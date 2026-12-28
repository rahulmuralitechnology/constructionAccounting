import type { Page } from '@playwright/test';
import { expect } from '../fixtures';
import { selectMuiOption, TINY_PNG_BUFFER } from '../helpers';

export class ProjectsAndExpensesPage {
  constructor(private readonly page: Page) {}

  async createExpensePolicy(opts: {
    companyId: string;
    categoryName: string;
    limitRupees: string;
    receiptThresholdRupees: string;
  }): Promise<void> {
    await this.page.goto(`/c/${opts.companyId}/expense-policies`);
    await this.page.getByRole('button', { name: 'New policy rule' }).click();
    const pDlg = this.page.getByRole('dialog', { name: 'New policy rule' });
    await selectMuiOption(
      this.page,
      pDlg.getByRole('combobox', { name: /^Policy scope/ }),
      'Office expense category',
    );
    await selectMuiOption(
      this.page,
      pDlg.getByRole('combobox', { name: /^Expense category/ }),
      opts.categoryName,
    );
    await pDlg.getByLabel('Spending limit (₹)').fill(opts.limitRupees);
    await pDlg.getByRole('checkbox', { name: 'Require receipt' }).check();
    await pDlg.getByLabel('Receipt required from (₹)').fill(opts.receiptThresholdRupees);
    await pDlg.getByRole('button', { name: 'Create rule' }).click();
    await expect(pDlg).toHaveCount(0);
  }

  async createAndPostOfficeExpense(opts: {
    companyId: string;
    categoryName: string;
    description: string;
    amountRupees: string;
    settlementLedgerName: string;
  }): Promise<string> {
    await this.page.goto(`/c/${opts.companyId}/expenses/new`);
    await selectMuiOption(
      this.page,
      this.page.getByRole('combobox', { name: /^Category/ }),
      opts.categoryName,
    );
    await expect(this.page.getByRole('combobox', { name: /^Expense ledger/ })).not.toHaveValue('');
    await this.page.getByLabel(/^Description/).fill(opts.description);
    await this.page.getByLabel(/^Amount \(₹\)/).fill(opts.amountRupees);
    await this.page.locator('input[type="file"]').first().setInputFiles({
      name: 'receipt.png',
      mimeType: 'image/png',
      buffer: TINY_PNG_BUFFER,
    });
    await expect(this.page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
    await this.page.getByRole('button', { name: 'Save expense' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${opts.companyId}/expenses/[0-9a-f-]+$`));
    const expenseId = this.page.url().split('/').at(-1)!;

    await this.page.getByRole('button', { name: 'Post expense' }).click();
    const postDlg = this.page.getByRole('dialog', { name: /Post office expense/ });
    await selectMuiOption(
      this.page,
      postDlg.getByRole('combobox', { name: /^Paid from or payable ledger/ }),
      new RegExp(opts.settlementLedgerName),
    );
    await postDlg.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(postDlg).toHaveCount(0);
    await expect(this.page.getByLabel('Expense status')).toHaveText('Confirmed');
    return expenseId;
  }

  async logLabourAttendance(opts: {
    contractorName: string;
    activity: string;
    workers: string;
    hours: string;
  }): Promise<void> {
    const attSection = this.page.getByRole('region', { name: 'Labour attendance' });
    await selectMuiOption(
      this.page,
      attSection.getByRole('combobox', { name: 'Contractor row 1' }),
      new RegExp(opts.contractorName),
    );
    await attSection.getByLabel('Activity row 1').fill(opts.activity);
    await attSection.getByLabel('Workers row 1').fill(opts.workers);
    await attSection.getByLabel('Hours row 1').fill(opts.hours);
    await attSection.getByRole('button', { name: 'Save attendance' }).click();
    await expect(attSection.getByRole('table', { name: 'Attendance register' })).toContainText(
      opts.activity,
    );
  }

  async addProjectMilestone(title: string, percentage: string, description: string): Promise<void> {
    const mSec = this.page.getByRole('region', { name: 'Milestones' });
    await mSec.getByRole('button', { name: 'Add milestone' }).click();
    const mDlg = this.page.getByRole('dialog', { name: 'Add milestone' });
    await mDlg.getByLabel(/^Milestone title/).fill(title);
    await mDlg.getByLabel(/^Percentage/).fill(percentage);
    await mDlg.getByLabel('Description').fill(description);
    await mDlg.getByRole('button', { name: 'Add milestone' }).click();
    await expect(mDlg).toBeHidden();
    await expect(mSec.getByRole('grid', { name: 'Milestones' })).toContainText(title);
  }

  async addProjectVariation(
    title: string,
    amountRupees: string,
    description: string,
  ): Promise<void> {
    const vSec = this.page.getByRole('region', { name: 'Variations & change orders' });
    await vSec.getByRole('button', { name: 'Add variation' }).click();
    const vDlg = this.page.getByRole('dialog', { name: 'Add variation' });
    await vDlg.getByLabel(/^Title/).fill(title);
    await vDlg.getByLabel(/^Amount \(₹\)/).fill(amountRupees);
    await vDlg.getByLabel('Description').fill(description);
    await vDlg.getByRole('button', { name: 'Add variation' }).click();
    await expect(vDlg).toBeHidden();
  }

  async deleteCurrentDraftExpense(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete draft' }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete draft expense\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete draft' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/expenses$`));
  }

  async deleteCurrentDraftClaim(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete draft' }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete draft claim\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete draft' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/claims$`));
  }

  async deleteCurrentAdvance(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete', exact: true }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete employee advance/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/employee-advances$`));
  }

  async deleteCurrentReimbursement(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete', exact: true }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete employee reimbursement\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/reimbursements$`));
  }
}
