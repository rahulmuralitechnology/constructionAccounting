import type { APIRequestContext } from '@playwright/test';
import { type Company } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { signInUi } from '../support/ui';

async function loginApi(
  playwright: Parameters<typeof test.beforeAll>[0] extends never
    ? never
    : import('@playwright/test').PlaywrightWorkerArgs['playwright'],
  user: TestUser,
): Promise<APIRequestContext> {
  const api = await playwright.request.newContext({
    baseURL: DEPLOY_URL,
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { origin: DEPLOY_URL },
  });
  const response = await api.post('/api/auth/login', {
    data: { email: user.email, password: user.password },
  });
  expect(response.ok(), await response.text()).toBe(true);
  return api;
}

test.describe('Guided voucher entry: required Contact & optional contact-aware Paid for / Received from', () => {
  test.describe.configure({ mode: 'serial', timeout: 180_000 });

  let owner: TestUser;
  let company: Company;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('guided-vc-owner', { owner: true });
    const ownerApi = await loginApi(playwright, owner);
    company = await createCompanyViaApi(ownerApi, 'Guided Voucher');
    await ownerApi.dispose();
  });

  test('requires Contact, auto-shows Payable for labour Anwar, supports optional Paid for, inline create, and Receipt', async ({
    appPage,
    openRoute,
  }) => {
    const suffix = Date.now().toString().slice(-5);
    const labourName = `Anwar ${suffix}`;
    const customLedgerName = `Anwar Labour Payable ${suffix}`;
    const clientName = `Metro Client ${suffix}`;

    await signInUi(appPage, owner);

    // 1. Open New Voucher -> switch to Payment
    await openRoute(`/c/${company.id}/vouchers/new`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'New voucher' })).toBeVisible();
    await appPage.getByRole('combobox', { name: 'Voucher type' }).click();
    await appPage.getByRole('option', { name: 'Payment', exact: true }).click();
    const guidedSection = appPage.getByRole('region', { name: 'Guided voucher entry' });
    await expect(guidedSection).toBeVisible();

    // Paid from Cash in Hand, Amount 50000, but Contact missing -> blocked
    await guidedSection.getByRole('combobox', { name: /Paid from/ }).click();
    await appPage.getByRole('option', { name: 'Cash in Hand', exact: true }).click();
    await guidedSection.getByRole('textbox', { name: /Amount \(₹\)/ }).fill('50000');
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage.getByText('Choose a contact before saving.')).toBeVisible();
    await expect(appPage.getByText('Choose a contact.')).toBeVisible();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/vouchers/new$`));

    // 2. Inline-create Labour contractor "Anwar" from Contact autocomplete
    const contactInput = guidedSection.getByRole('combobox', { name: /^Contact/ });
    await contactInput.click();
    await contactInput.fill(labourName);
    await appPage
      .getByRole('option', { name: new RegExp(`\\+ Create contact "${labourName}"`) })
      .click();

    const contactDlg = appPage.getByRole('dialog', { name: 'Quick add contact' });
    await expect(contactDlg).toBeVisible();
    await expect(contactDlg.getByLabel(/^Contact name/)).toHaveValue(labourName);
    await contactDlg.getByRole('combobox', { name: 'Contact type' }).click();
    await appPage.getByRole('option', { name: 'Labour contractor', exact: true }).click();
    await contactDlg.getByRole('button', { name: 'Add contact' }).click();
    await expect(contactDlg).toBeHidden();

    // Contact is selected as Anwar and Paid for automatically selects Trade Payables (Payable)
    await expect(contactInput).toHaveValue(new RegExp(labourName));
    const paidForInput = guidedSection.getByRole('combobox', { name: /Paid for/ });
    await expect(paidForInput).toHaveValue('Trade Payables');
    await expect(
      guidedSection.getByText(/Auto-selected Payable for Labour contractor/),
    ).toBeVisible();

    // Open Paid for dropdown: verify Recommended group, All other accounts, and Create new option
    await paidForInput.click();
    await expect(appPage.getByText('Recommended for Labour contractor')).toBeVisible();
    await expect(appPage.getByRole('option', { name: /Trade Payables/ })).toBeVisible();
    await expect(appPage.getByRole('option', { name: /Site Labour Charges/ })).toBeVisible();
    await expect(appPage.getByRole('option', { name: /Site Advances/ })).toBeVisible();
    await expect(appPage.getByText('All other accounts')).toBeVisible();
    await expect(appPage.getByRole('option', { name: /\+ Create new account/ })).toBeVisible();
    await appPage.keyboard.press('Escape');

    // 3. Paid for is optional: clear it and Post voucher directly
    const clearPaidForBtn = paidForInput.locator('..').getByRole('button', { name: 'Clear' });
    await clearPaidForBtn.click();
    await expect(paidForInput).toHaveValue('');
    await expect(
      guidedSection.getByText(
        /Optional — will automatically post to Trade Payables \(Payable\) when saved\./,
      ),
    ).toBeVisible();

    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/vouchers/[0-9a-f-]+$`));
    await expect(appPage.getByLabel('Status')).toHaveText('Confirmed');
    const linesTable = appPage.getByRole('table', { name: 'Voucher lines' });
    await expect(linesTable).toContainText('Trade Payables');
    await expect(linesTable).toContainText('Cash in Hand');
    await expect(linesTable).toContainText(labourName);
    await expect(linesTable).toContainText('₹50,000.00');

    // 4. Inline Create Account in Paid for when existing contact Anwar is selected
    await openRoute(`/c/${company.id}/vouchers/new`);
    await appPage.getByRole('combobox', { name: 'Voucher type' }).click();
    await appPage.getByRole('option', { name: 'Payment', exact: true }).click();
    await expect(guidedSection).toBeVisible();

    await guidedSection.getByRole('combobox', { name: /Paid from/ }).click();
    await appPage.getByRole('option', { name: 'Cash in Hand', exact: true }).click();
    await guidedSection.getByRole('combobox', { name: /^Contact/ }).click();
    await appPage.getByRole('option', { name: new RegExp(labourName) }).click();
    await expect(guidedSection.getByRole('combobox', { name: /Paid for/ })).toHaveValue(
      'Trade Payables',
    );

    const paidFor2 = guidedSection.getByRole('combobox', { name: /Paid for/ });
    await paidFor2.click();
    await paidFor2.fill(customLedgerName);
    await appPage
      .getByRole('option', { name: new RegExp(`\\+ Create account "${customLedgerName}"`) })
      .click();

    const ledgerDlg = appPage.getByRole('dialog', { name: 'Quick add ledger' });
    await expect(ledgerDlg).toBeVisible();
    await expect(ledgerDlg.getByLabel(/^Ledger name/)).toHaveValue(customLedgerName);
    await ledgerDlg.getByRole('button', { name: 'Add ledger' }).click();
    await expect(ledgerDlg).toBeHidden();

    await expect(paidFor2).toHaveValue(customLedgerName);
    await guidedSection.getByRole('textbox', { name: /Amount \(₹\)/ }).fill('12500');
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/vouchers/[0-9a-f-]+$`));
    await expect(appPage.getByRole('table', { name: 'Voucher lines' })).toContainText(
      customLedgerName,
    );

    // 5. Guided Receipt with Client -> Trade Receivables & optional Received from
    await openRoute(`/c/${company.id}/vouchers/new`);
    await appPage.getByRole('combobox', { name: 'Voucher type' }).click();
    await appPage.getByRole('option', { name: 'Receipt', exact: true }).click();
    await expect(guidedSection).toBeVisible();

    await guidedSection.getByRole('combobox', { name: /Received into/ }).click();
    await appPage.getByRole('option', { name: 'Cash in Hand', exact: true }).click();

    const receiptContact = guidedSection.getByRole('combobox', { name: /^Contact/ });
    await receiptContact.click();
    await receiptContact.fill(clientName);
    await appPage
      .getByRole('option', { name: new RegExp(`\\+ Create contact "${clientName}"`) })
      .click();
    const clientDlg = appPage.getByRole('dialog', { name: 'Quick add contact' });
    await expect(clientDlg).toBeVisible();
    await clientDlg.getByRole('button', { name: 'Add contact' }).click();
    await expect(clientDlg).toBeHidden();

    const receivedFrom = guidedSection.getByRole('combobox', { name: /Received from/ });
    await expect(receivedFrom).toHaveValue('Trade Receivables');
    await receivedFrom.hover();
    await receivedFrom.locator('..').getByRole('button', { name: 'Clear' }).click();
    await expect(receivedFrom).toHaveValue('');
    await expect(
      guidedSection.getByText(
        /Optional — will automatically post to Trade Receivables \(Receivable\) when saved\./,
      ),
    ).toBeVisible();

    await guidedSection.getByRole('textbox', { name: /Amount \(₹\)/ }).fill('25000');
    await appPage.getByRole('button', { name: 'Save draft' }).click();
    await expect(appPage).toHaveURL(new RegExp(`/c/${company.id}/vouchers/[0-9a-f-]+$`));
    await expect(appPage.getByRole('table', { name: 'Voucher lines' })).toContainText(
      'Trade Receivables',
    );
    await expect(appPage.getByRole('table', { name: 'Voucher lines' })).toContainText(clientName);

    // 6. Manual Debit / Credit view still works cleanly alongside Guided mode
    await openRoute(`/c/${company.id}/vouchers/new`);
    await appPage.getByRole('combobox', { name: 'Voucher type' }).click();
    await appPage.getByRole('option', { name: 'Payment', exact: true }).click();
    await appPage.getByRole('button', { name: 'Switch to Debit / Credit view' }).click();
    const manualLines = appPage.getByRole('table', { name: 'Voucher lines' });
    await expect(manualLines).toBeVisible();
    await manualLines
      .getByRole('combobox', { name: 'Ledger for line 1' })
      .fill('General Site Expenses');
    await appPage.getByRole('option', { name: 'General Site Expenses', exact: true }).click();
    await manualLines.getByLabel('Debit for line 1').fill('500');
    await manualLines.getByRole('combobox', { name: 'Ledger for line 2' }).fill('Cash in Hand');
    await appPage.getByRole('option', { name: 'Cash in Hand', exact: true }).click();
    await manualLines.getByLabel('Credit for line 2').fill('500');
    await appPage.getByRole('button', { name: 'Post voucher' }).click();
    await expect(appPage.getByLabel('Status')).toHaveText('Confirmed');
  });
});
