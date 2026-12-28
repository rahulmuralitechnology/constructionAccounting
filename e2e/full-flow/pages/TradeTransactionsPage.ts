import type { Page } from '@playwright/test';
import { expect } from '../fixtures';
import { expandAccordion } from '../../support/ui';
import { fillDate, selectMuiOption } from '../helpers';

export class TradeTransactionsPage {
  constructor(private readonly page: Page) {}

  async createPurchaseBill(opts: {
    companyId: string;
    supplierName: string;
    invoiceNumber: string;
    projectName?: string;
    description: string;
    quantity: string;
    rate: string;
    retentionRupees?: string;
  }): Promise<string> {
    await this.page.goto(`/c/${opts.companyId}/bills/new`);
    await selectMuiOption(
      this.page,
      this.page.getByRole('combobox', { name: /^Supplier/ }),
      new RegExp(opts.supplierName),
    );
    await this.page
      .getByRole('textbox', { name: /^Supplier invoice number/ })
      .fill(opts.invoiceNumber);
    if (opts.projectName) {
      await selectMuiOption(
        this.page,
        this.page.getByRole('combobox', { name: 'Project', exact: true }),
        new RegExp(opts.projectName),
      );
    }
    await this.page
      .getByRole('textbox', { name: /^Description for line 1/ })
      .fill(opts.description);
    await this.page.getByRole('textbox', { name: /^Quantity for line 1/ }).fill(opts.quantity);
    await this.page.getByRole('textbox', { name: /^Rate for line 1/ }).fill(opts.rate);

    if (opts.retentionRupees) {
      await expandAccordion(this.page, /Deductions & Held-back \(Retention\)/);
      await this.page.getByLabel(/^Retention \(₹\)/).fill(opts.retentionRupees);
    }

    await expect(this.page.getByRole('status', { name: 'Plain-English summary' })).toBeVisible();
    await this.page.getByRole('button', { name: 'Save bill' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${opts.companyId}/bills/[0-9a-f-]+$`));
    return this.page.url().split('/').at(-1)!;
  }

  async confirmCurrentBill(): Promise<void> {
    await this.page.getByRole('button', { name: 'Confirm (Post to accounts)' }).click();
    await expect(this.page.getByLabel('Bill status')).toHaveText('Confirmed');
  }

  async raiseDebitNote(billNo: string, reason: string, amountRupees: string): Promise<void> {
    const dnRegion = this.page.getByRole('region', { name: 'Debit notes' });
    await dnRegion.getByRole('button', { name: 'Raise debit note' }).click();
    const dnDlg = this.page.getByRole('dialog', { name: `Debit note against bill ${billNo}` });
    await dnDlg.getByLabel(/^Reason/).fill(reason);
    await dnDlg.getByLabel(/^Amount/).fill(amountRupees);
    await dnDlg.getByRole('button', { name: 'Raise debit note' }).click();
    await expect(dnDlg).toHaveCount(0);
  }

  async createClientInvoice(opts: {
    companyId: string;
    projectName: string;
    expectedClientName: string;
    description: string;
    incomeLedgerName: string;
    quantity: string;
    rate: string;
    retentionPercent?: string;
    retentionReleaseDate?: string;
  }): Promise<string> {
    await this.page.goto(`/c/${opts.companyId}/invoices/new`);
    await selectMuiOption(
      this.page,
      this.page.getByRole('combobox', { name: 'Project', exact: true }),
      new RegExp(opts.projectName),
    );
    await expect(
      this.page.getByText(
        new RegExp(`Client:.*${opts.expectedClientName}.*\\(derived from project\\)`),
      ),
    ).toBeVisible();

    await this.page
      .getByRole('textbox', { name: /^Description for line 1/ })
      .fill(opts.description);
    await selectMuiOption(
      this.page,
      this.page.getByRole('combobox', { name: /^Income ledger for line 1/ }),
      new RegExp(opts.incomeLedgerName),
    );
    await this.page.getByRole('textbox', { name: /^Quantity for line 1/ }).fill(opts.quantity);
    await this.page.getByRole('textbox', { name: /^Rate for line 1/ }).fill(opts.rate);

    if (opts.retentionPercent && opts.retentionReleaseDate) {
      await expandAccordion(this.page, /Held-back \(Retention\)/);
      await this.page.getByLabel('Retention (%)').fill(opts.retentionPercent);
      await fillDate(this.page, this.page, /^Retention release date/, opts.retentionReleaseDate);
    }

    await this.page.getByRole('button', { name: 'Save invoice' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${opts.companyId}/invoices/[0-9a-f-]+$`));
    return this.page.url().split('/').at(-1)!;
  }

  async confirmCurrentInvoice(): Promise<string> {
    await expect(this.page.getByLabel('Invoice status')).toHaveText('Draft');
    await this.page.getByRole('button', { name: 'Confirm (Post to accounts)' }).click();
    const postDlg = this.page.getByRole('dialog', { name: /^Post invoice/i });
    await expect(postDlg).toBeVisible();
    const recBtn = postDlg.getByRole('button', { name: 'Use recommended accounts' });
    if (await recBtn.isVisible()) {
      await recBtn.click();
    }
    await postDlg.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(postDlg).toHaveCount(0);
    await expect(this.page.getByLabel('Invoice status')).toHaveText('Confirmed');
    return (await this.page.getByRole('heading', { level: 1 }).textContent())!
      .replace('Invoice ', '')
      .trim();
  }

  async raiseCreditNote(invoiceNo: string, reason: string, amountRupees: string): Promise<void> {
    const notes = this.page.getByRole('region', { name: 'Credit notes' });
    await notes.getByRole('button', { name: 'Raise credit note' }).click();
    const cnDlg = this.page.getByRole('dialog', {
      name: new RegExp(`Credit note against invoice ${invoiceNo}`),
    });
    await cnDlg.getByLabel(/^Reason/).fill(reason);
    await cnDlg.getByLabel(/^Amount/).fill(amountRupees);
    await cnDlg.getByRole('button', { name: 'Raise credit note' }).click();
    await expect(cnDlg).toHaveCount(0);
  }

  async editDraftBill(opts: { description?: string; rate?: string }): Promise<void> {
    await this.page.getByRole('button', { name: 'Edit bill' }).click();
    if (opts.description !== undefined) {
      await this.page
        .getByRole('textbox', { name: /^Description for line 1/ })
        .fill(opts.description);
    }
    if (opts.rate !== undefined) {
      await this.page.getByRole('textbox', { name: /^Rate for line 1/ }).fill(opts.rate);
    }
    await this.page.getByRole('button', { name: 'Save changes' }).click();
    await expect(this.page).toHaveURL(/\/bills\/[0-9a-f-]+$/);
  }

  async deleteCurrentDraftBill(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete draft' }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete draft bill\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete draft' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/bills$`));
  }

  async editDraftInvoice(opts: { description?: string; rate?: string }): Promise<void> {
    await this.page.getByRole('button', { name: 'Edit invoice' }).click();
    if (opts.description !== undefined) {
      await this.page
        .getByRole('textbox', { name: /^Description for line 1/ })
        .fill(opts.description);
    }
    if (opts.rate !== undefined) {
      await this.page.getByRole('textbox', { name: /^Rate for line 1/ }).fill(opts.rate);
    }
    await this.page.getByRole('button', { name: 'Save changes' }).click();
    await expect(this.page).toHaveURL(/\/invoices\/[0-9a-f-]+$/);
  }

  async deleteCurrentDraftInvoice(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete draft' }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete draft invoice\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete draft' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/invoices$`));
  }

  async deleteCurrentPayment(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete', exact: true }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete supplier payment\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/payments$`));
  }

  async deleteCurrentReceipt(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete', exact: true }).click();
    const dlg = this.page.getByRole('dialog', { name: /Delete customer receipt\?/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/receipts$`));
  }
}
