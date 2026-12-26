import type { Page } from '@playwright/test';
import { expect } from '../fixtures';
import { selectMuiOption } from '../helpers';

export class CompanyAndContactsPage {
  constructor(private readonly page: Page) {}

  async fillCompanyForm(details: {
    code: string;
    legalName: string;
    addressLine1: string;
    city: string;
    state: string;
    pincode: string;
  }): Promise<void> {
    await this.page.goto('/companies/new');
    await expect(this.page.getByRole('heading', { level: 1, name: 'New company' })).toBeVisible();
    await this.page.getByLabel('Company code').fill(details.code);
    await this.page.getByLabel('Legal name').fill(details.legalName);
    await this.page.getByLabel('Address line 1').fill(details.addressLine1);
    await this.page.getByLabel('City').fill(details.city);
    await selectMuiOption(this.page, this.page.getByLabel('State'), details.state);
    await this.page.getByLabel('PIN code').fill(details.pincode);
    await this.page.getByRole('button', { name: 'Create company' }).click();
  }

  async openOverview(companyId: string): Promise<void> {
    await this.page.goto(`/c/${companyId}/overview`);
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/overview$`));
  }

  async runTwoMinTour(): Promise<void> {
    await this.page.getByRole('button', { name: '2-min tour' }).click();
    const tour = this.page.getByRole('dialog', { name: /2-minute guided tour/ });
    await expect(tour).toBeVisible();
    await tour.getByRole('button', { name: 'Next' }).click();
    await tour.getByRole('button', { name: 'Next' }).click();
    await tour.getByRole('button', { name: 'Next' }).click();
    await tour.getByRole('button', { name: 'Done' }).click();
    await expect(tour).toHaveCount(0);
  }

  async openTaskChooser(searchQuery: string, expectedText: string): Promise<void> {
    await this.page.getByRole('button', { name: 'What happened today?' }).click();
    const chooser = this.page.getByRole('dialog', { name: 'What happened today?' });
    await chooser.getByLabel('Search what happened').fill(searchQuery);
    await expect(chooser).toContainText(expectedText);
    await chooser.getByRole('button', { name: 'Close' }).click();
  }

  async verifySimpleSidebarDiscovery(): Promise<void> {
    const nav = this.page.getByRole('navigation', { name: 'Side navigation' });
    await nav.getByRole('switch', { name: 'Simple sidebar' }).click();
    await expect(nav.getByRole('button', { name: 'Reports' })).toHaveCount(0);
    await nav.getByLabel('Filter menu').fill('Trial Balance');
    await expect(nav.getByRole('link', { name: 'Trial Balance' })).toBeVisible();
    await nav.getByLabel('Filter menu').fill('');
    await nav.getByRole('switch', { name: 'Simple sidebar' }).click();
  }

  async createContactViaForm(
    companyId: string,
    opts: {
      name: string;
      email?: string;
      phone?: string;
      typeLabel?: string;
      openingBalanceRupees?: string;
      openingBalanceType?: string;
    },
  ): Promise<void> {
    await this.page.goto(`/c/${companyId}/parties/new`);
    await expect(this.page.getByRole('heading', { level: 1, name: 'New contact' })).toBeVisible();
    if (opts.typeLabel) {
      const typeSelect = this.page.getByRole('combobox', { name: /^Contact type/i });
      if (await typeSelect.isVisible()) {
        await selectMuiOption(this.page, typeSelect, opts.typeLabel);
      }
    }
    await this.page.getByLabel('Contact name').fill(opts.name);
    if (opts.email) {
      await this.page.getByLabel('Email').fill(opts.email);
    }
    if (opts.phone) {
      await this.page.getByLabel('Phone').fill(opts.phone);
    }
    if (opts.openingBalanceRupees) {
      await this.page.getByLabel('Opening balance (₹)').fill(opts.openingBalanceRupees);
    }
    if (opts.openingBalanceType) {
      await selectMuiOption(
        this.page,
        this.page.getByRole('combobox', { name: /^Balance type/i }),
        opts.openingBalanceType,
      );
    }
    await this.page.getByRole('button', { name: 'Create party' }).click();
  }

  async editCurrentContact(opts: {
    name?: string;
    phone?: string;
    openingBalanceRupees?: string;
    openingBalanceType?: string;
  }): Promise<void> {
    if (opts.name !== undefined) {
      await this.page.getByLabel('Contact name').fill(opts.name);
    }
    if (opts.phone !== undefined) {
      await this.page.getByLabel('Phone').fill(opts.phone);
    }
    if (opts.openingBalanceRupees !== undefined) {
      await this.page.getByLabel('Opening balance (₹)').fill(opts.openingBalanceRupees);
    }
    if (opts.openingBalanceType) {
      await selectMuiOption(
        this.page,
        this.page.getByRole('combobox', { name: /^Balance type/i }),
        opts.openingBalanceType,
      );
    }
    await this.page.getByRole('button', { name: 'Save changes' }).click();
    await expect(this.page.getByText(/saved|updated/i).first()).toBeVisible();
  }

  async deleteCurrentContact(companyId: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Delete party' }).click();
    const dlg = this.page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Delete party' }).click();
    await expect(this.page).toHaveURL(new RegExp(`/c/${companyId}/parties$`));
  }

  async deactivateCompany(companyId: string): Promise<void> {
    await this.page.goto(`/companies/${companyId}`);
    await this.page.getByRole('button', { name: 'Deactivate company' }).click();
    const dlg = this.page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Deactivate', exact: true }).click();
    await expect(this.page.getByText('Inactive', { exact: true }).first()).toBeVisible();
  }

  async reactivateCompany(companyId: string): Promise<void> {
    await this.page.goto(`/companies/${companyId}`);
    await this.page.getByRole('button', { name: 'Reactivate' }).click();
    await expect(this.page.getByText('Active', { exact: true }).first()).toBeVisible();
  }

  async deactivateCurrentContact(): Promise<void> {
    await this.page.getByRole('button', { name: 'Deactivate party' }).click();
    const dlg = this.page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Deactivate', exact: true }).click();
    await expect(this.page.getByLabel('Contact status')).toHaveText('Inactive');
  }

  async reactivateCurrentContact(): Promise<void> {
    await this.page.getByRole('button', { name: 'Reactivate' }).click();
    await expect(this.page.getByLabel('Contact status')).toHaveText('Active');
  }
}
