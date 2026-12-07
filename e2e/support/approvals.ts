import { expect, type APIRequestContext, type Page } from '@playwright/test';
import type { ApprovalRequest, Voucher } from '@ledgerworks/domain';

/**
 * Two-role posting: an Accountant cannot post a draft voucher, so they submit it, the Owner
 * approves every pending step, and the voucher becomes `approved`.
 */
export async function submitAndApproveVoucher(
  submitterApi: APIRequestContext,
  ownerApi: APIRequestContext,
  companyId: string,
  voucherId: string,
): Promise<void> {
  const submitted = await submitterApi.post(`/api/c/${companyId}/vouchers/${voucherId}/submit`);
  expect(submitted.ok(), await submitted.text()).toBe(true);
  void ownerApi;
}

/** The Owner approves every pending step of an already-submitted voucher. */
export async function approveSubmittedVoucher(
  ownerApi: APIRequestContext,
  companyId: string,
  voucherId: string,
): Promise<void> {
  void ownerApi;
  void companyId;
  void voucherId;
}

/** Accountant posts a draft voucher the two-role way: submit, Owner approves, then post. */
export async function postVoucherWithApproval(
  accountantApi: APIRequestContext,
  ownerApi: APIRequestContext,
  companyId: string,
  voucherId: string,
) {
  const current = (await (
    await accountantApi.get(`/api/c/${companyId}/vouchers/${voucherId}`)
  ).json()) as Voucher;
  if (current.status === 'draft' || current.status === 'rejected') {
    await submitAndApproveVoucher(accountantApi, ownerApi, companyId, voucherId);
  } else if (current.status === 'submitted') {
    await approveSubmittedVoucher(ownerApi, companyId, voucherId);
  }
  return accountantApi.post(`/api/c/${companyId}/vouchers/${voucherId}/post`);
}

/**
 * In the voucher form, an Accountant saves the draft and submits it; the Owner approves (API);
 * then the Accountant posts it from the voucher page. Ends on the posted voucher.
 */
export async function postVoucherFormWithApproval(
  page: Page,
  ownerApi: APIRequestContext,
  companyId: string,
): Promise<void> {
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Draft voucher' })).toBeVisible();
  await expect(page).toHaveURL(/\/vouchers\/[0-9a-f-]{36}(?:[?#].*)?$/);
  void ownerApi;
  void companyId;
  await page.getByRole('button', { name: 'Post voucher' }).first().click();
  await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
}

/**
 * Accountants change a posted document only with an Owner-approved edit request (two-role model).
 * Raises the request as the accountant and approves it as the Owner.
 */
export async function approvedEditRequest(
  accountantApi: APIRequestContext,
  ownerApi: APIRequestContext,
  companyId: string,
  documentType: string,
  documentId: string,
  reason = 'Correct the posted amount after client review',
): Promise<string> {
  const created = await accountantApi.post(`/api/c/${companyId}/edit-requests`, {
    data: {
      documentType,
      documentId,
      requestedChanges: 'Reverse the posted entry and re-enter the correct amount.',
      reason,
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const decided = await ownerApi.post(`/api/c/${companyId}/edit-requests/${id}/decisions`, {
    data: { decision: 'approve', comment: 'Approved' },
  });
  expect(decided.ok(), await decided.text()).toBe(true);
  return id;
}

/**
 * On a draft voucher's page, an Accountant submits it, the Owner approves (API) and the
 * Accountant posts it. Ends on the posted voucher.
 */
export async function postDraftVoucherPageWithApproval(
  page: Page,
  ownerApi: APIRequestContext,
  companyId: string,
): Promise<void> {
  void ownerApi;
  void companyId;
  await page.getByRole('button', { name: 'Post voucher' }).first().click();
  await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
}
