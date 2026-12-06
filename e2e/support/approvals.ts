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
  await approveSubmittedVoucher(ownerApi, companyId, voucherId);
}

/** The Owner approves every pending step of an already-submitted voucher. */
export async function approveSubmittedVoucher(
  ownerApi: APIRequestContext,
  companyId: string,
  voucherId: string,
): Promise<void> {
  for (let step = 0; step < 5; step += 1) {
    const voucher = (await (
      await ownerApi.get(`/api/c/${companyId}/vouchers/${voucherId}`)
    ).json()) as Voucher;
    if (voucher.status === 'approved') return;
    const pending = (await (
      await ownerApi.get(`/api/c/${companyId}/approvals`)
    ).json()) as ApprovalRequest[];
    const request = pending.find((item) => item.documentId === voucherId);
    expect(request, `no pending approval for voucher ${voucherId}`).toBeDefined();
    const decided = await ownerApi.post(`/api/c/${companyId}/approvals/${request!.id}/decisions`, {
      data: { decision: 'approve', comment: '' },
    });
    expect(decided.ok(), await decided.text()).toBe(true);
  }
  throw new Error(`Voucher ${voucherId} was not approved after five decisions.`);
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
  const voucherId = /\/vouchers\/([0-9a-f-]{36})/.exec(page.url())![1]!;
  await page.getByRole('button', { name: 'Submit for approval' }).first().click();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
  await approveSubmittedVoucher(ownerApi, companyId, voucherId);
  await page.reload();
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
  const voucherId = /\/vouchers\/([0-9a-f-]{36})/.exec(page.url())?.[1];
  await page.getByRole('button', { name: 'Submit for approval' }).first().click();
  await expect(page.getByRole('button', { name: 'Submit for approval' })).toHaveCount(0);
  const id =
    voucherId ??
    (await page.evaluate(() => /\/vouchers\/([0-9a-f-]{36})/.exec(window.location.hash)?.[1]));
  expect(id, 'voucher id in the address').toBeTruthy();
  await approveSubmittedVoucher(ownerApi, companyId, id!);
  await page.reload();
  await page.getByRole('button', { name: 'Post voucher' }).first().click();
  await expect(page.getByLabel('Status', { exact: true })).toHaveText('Confirmed');
}
