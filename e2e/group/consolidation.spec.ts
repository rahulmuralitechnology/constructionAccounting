import type { APIRequestContext, Locator, Page } from '@playwright/test';
import {
  currentPeriod,
  formatPaise,
  todayInIndia,
  type Company,
  type ConsolidatedReportResponse,
  type FinancialYear,
  type GroupAccountMappingsResponse,
  type IntercompanyTransaction,
  type Ledger,
  type Voucher,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openSideNavItem, signInUi } from '../support/ui';

async function setDatePicker(page: Page, labelPrefix: string, isoDate: string) {
  const [year, month, day] = isoDate.split('-');
  await page
    .getByRole('group', { name: new RegExp(`^${labelPrefix}`) })
    .getByRole('spinbutton')
    .first()
    .click();
  await page.keyboard.type(`${day}${month}${year}`);
}

const rupees = (amount: number) => amount * 100;
const money = (amount: number) => formatPaise(rupees(amount));
const formatDisplayDate = (iso: string) => iso.split('-').reverse().join('/');

async function selectCompanies(page: Page, companies: Company[]) {
  const companiesCombo = page.getByRole('combobox', { name: 'Companies' });
  await companiesCombo.hover();
  const clearBtn = page.getByRole('button', { name: 'Clear' });
  if (await clearBtn.isVisible()) {
    await clearBtn.click();
    await expect(
      page.getByText('Select at least one company to run consolidated financial reports.'),
    ).toBeVisible();
  }
  for (const company of companies) {
    await companiesCombo.click();
    await companiesCombo.fill(company.code);
    await page.getByRole('option', { name: new RegExp(company.code) }).click();
    await page.keyboard.press('Escape');
  }
}

async function expectGridRowAmounts(
  grid: Locator,
  linePattern: RegExp,
  amounts: number[],
) {
  const row = grid.getByRole('row', { name: linePattern });
  await expect(row).toBeVisible();
  const cells = row.getByRole('gridcell');
  for (const [index, amount] of amounts.entries()) {
    await expect(cells.nth(1 + index)).toHaveText(money(amount));
  }
}

async function expectSummaryRowAmounts(
  table: Locator,
  labelPattern: RegExp,
  amounts: number[],
) {
  const row = table.getByRole('row', { name: labelPattern });
  await expect(row).toBeVisible();
  const cells = row.getByRole('cell');
  for (const [index, amount] of amounts.entries()) {
    await expect(cells.nth(index)).toHaveText(money(amount));
  }
}

test.describe('F7.03 Consolidated reporting with eliminations', () => {
  test.skip(
    ({ target }) => target !== 'web',
    'Consolidated reporting is verified in the web app.',
  );
  test.describe.configure({ mode: 'serial' });

  const today = todayInIndia();

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;

  let companyA: Company;
  let companyB: Company;
  let fyA: FinancialYear;
  let icDocNumber: string;

  let bankA: Ledger;
  let dueFromB: Ledger;
  let capitalA: Ledger;
  let revenueA: Ledger;
  let icRecoveryIncomeA: Ledger;
  let electricityA: Ledger;

  let bankB: Ledger;
  let dueToA: Ledger;
  let capitalB: Ledger;
  let revenueB: Ledger;
  let icSharedCostB: Ledger;

  test.beforeAll(async ({ playwright }) => {
    const login = async (user: TestUser) => {
      const api = await playwright.request.newContext({
        baseURL: DEPLOY_URL,
        ignoreHTTPSErrors: true,
      });
      const response = await api.post('/api/auth/login', {
        data: { email: user.email, password: user.password },
      });
      expect(response.ok()).toBe(true);
      return api;
    };

    owner = createUser('consol-owner', { owner: true });
    ownerApi = await login(owner);

    companyA = await createCompanyViaApi(ownerApi, 'Consol Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Consol Beta');

    accountant = createUser('consol-accountant');
    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(accountant.email, companyB.code, 'accountant');
    accountantApi = await login(accountant);

    const yearsARes = await ownerApi.get(`/api/c/${companyA.id}/financial-years`);
    expect(yearsARes.ok()).toBe(true);
    const yearsA = (await yearsARes.json()) as FinancialYear[];
    fyA = currentPeriod(yearsA, today)?.year ?? yearsA[0]!;

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    bankA = await createLedger(companyA.id, 'Bank A', 'asset');
    dueFromB = await createLedger(companyA.id, 'Due from Company B', 'asset');
    capitalA = await createLedger(companyA.id, 'Share Capital A', 'equity');
    revenueA = await createLedger(companyA.id, 'Project Revenue A', 'income');
    icRecoveryIncomeA = await createLedger(companyA.id, 'Inter-company Recovery Income', 'income');
    electricityA = await createLedger(companyA.id, 'Electricity Expense A', 'expense');

    bankB = await createLedger(companyB.id, 'Bank B', 'asset');
    dueToA = await createLedger(companyB.id, 'Due to Company A', 'liability');
    capitalB = await createLedger(companyB.id, 'Share Capital B', 'equity');
    revenueB = await createLedger(companyB.id, 'Project Revenue B', 'income');
    icSharedCostB = await createLedger(companyB.id, 'Inter-company Shared Cost', 'expense');

    const postJournal = async (
      companyId: string,
      debit: Ledger,
      credit: Ledger,
      amountRupees: number,
      post = true,
    ) => {
      const created = await ownerApi.post(`/api/c/${companyId}/vouchers`, {
        data: {
          type: 'journal',
          voucherDate: today,
          narration: `${debit.name} / ${credit.name}`,
          lines: [
            { ledgerId: debit.id, debitPaise: rupees(amountRupees), creditPaise: 0 },
            { ledgerId: credit.id, debitPaise: 0, creditPaise: rupees(amountRupees) },
          ],
        },
      });
      expect(created.status(), await created.text()).toBe(201);
      const voucher = (await created.json()) as Voucher;
      if (post) {
        const posted = await ownerApi.post(`/api/c/${companyId}/vouchers/${voucher.id}/post`);
        expect(posted.status(), await posted.text()).toBe(200);
      }
    };

    // Opening/capital + external revenues
    await postJournal(companyA.id, bankA, capitalA, 100_000);
    await postJournal(companyA.id, bankA, revenueA, 50_000);
    await postJournal(companyB.id, bankB, capitalB, 50_000);
    await postJournal(companyB.id, bankB, revenueB, 30_000);

    // Ex 16 external bill paid by Company A: ₹12,000 Electricity Expense
    await postJournal(companyA.id, electricityA, bankA, 12_000);

    // Draft voucher that must NOT appear in consolidated reports
    await postJournal(companyA.id, bankA, revenueA, 99_999, false);

    // Ex 16 ₹4,000 inter-company charge from Company A to Company B via F7.01
    const icCreate = await ownerApi.post('/api/inter-company', {
      data: {
        txnDate: today,
        txnType: 'charge',
        sourceCompanyId: companyA.id,
        targetCompanyId: companyB.id,
        totalAmountPaise: rupees(4_000),
        allocatedAmountPaise: rupees(4_000),
        sourcePrimaryLedgerId: icRecoveryIncomeA.id,
        sourceSettlementLedgerId: null,
        sourceIntercompanyLedgerId: dueFromB.id,
        targetPrimaryLedgerId: icSharedCostB.id,
        targetIntercompanyLedgerId: dueToA.id,
        narration: 'Ex 16 electricity cost allocation',
      },
    });
    expect(icCreate.status(), await icCreate.text()).toBe(201);
    const icDoc = (await icCreate.json()) as IntercompanyTransaction;
    icDocNumber = icDoc.documentNumber;

    const icSubmit = await ownerApi.post(`/api/inter-company/${icDoc.id}/submit`);
    expect(icSubmit.status(), await icSubmit.text()).toBe(200);
    const icApprove = await ownerApi.post(`/api/inter-company/${icDoc.id}/approve`);
    expect(icApprove.status(), await icApprove.text()).toBe(200);
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('non-owner accountant is denied access to consolidated reports UI and API', async ({
    appPage,
    openRoute,
  }) => {
    await signInUi(appPage, accountant);
    await expect(
      appPage.getByRole('navigation', { name: 'Side navigation' }).getByRole('link', { name: 'Consolidated reports' }),
    ).toHaveCount(0);

    const apiRes = await accountantApi.get(
      `/api/group/consolidation?companyIds=${companyA.id},${companyB.id}`,
    );
    expect(apiRes.status()).toBe(403);

    await openRoute(`/group/consolidation?companyIds=${companyA.id},${companyB.id}`);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
    await expect(
      appPage.getByText('Only the group owner can view consolidated reports.'),
    ).toBeVisible();
  });

  test('blocks until ledgers are mapped, eliminates Ex 16 amounts, and flags mismatches when A and B disagree', async ({
    appPage,
    openRoute,
  }) => {
    await signInUi(appPage, owner);

    // 1. Before mapping, /group/consolidation blocks with unmapped ledger list.
    await openRoute(`/group/consolidation?companyIds=${companyA.id},${companyB.id}`);
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Consolidated financial reports' }),
    ).toBeVisible();
    const blockedAlert = appPage.getByRole('alert', { name: 'Consolidation blocked' });
    await expect(blockedAlert).toBeVisible();
    await expect(blockedAlert).toContainText(bankA.name);
    await expect(blockedAlert).toContainText(dueToA.name);
    await expect(
      blockedAlert.getByRole('button', { name: 'Fix in Group account mapping' }),
    ).toBeVisible();

    // Map all ledgers of Company A and Company B to shared group report lines.
    const mappingRes = await ownerApi.get(
      `/api/group/account-mappings?companyIds=${companyA.id},${companyB.id}`,
    );
    expect(mappingRes.ok()).toBe(true);
    const mappingState = (await mappingRes.json()) as GroupAccountMappingsResponse;
    const lineId = (code: string) =>
      mappingState.groupLines.find((line) => line.code === code)!.id;

    const explicitUpdates = [
      { companyId: companyA.id, ledgerId: bankA.id, groupLineId: lineId('GRP-AST-CASH') },
      { companyId: companyA.id, ledgerId: dueFromB.id, groupLineId: lineId('GRP-AST-IC') },
      { companyId: companyA.id, ledgerId: capitalA.id, groupLineId: lineId('GRP-EQ-CAP') },
      { companyId: companyA.id, ledgerId: revenueA.id, groupLineId: lineId('GRP-INC-CONT') },
      {
        companyId: companyA.id,
        ledgerId: icRecoveryIncomeA.id,
        groupLineId: lineId('GRP-INC-IC'),
      },
      {
        companyId: companyA.id,
        ledgerId: electricityA.id,
        groupLineId: lineId('GRP-EXP-OPS'),
      },
      { companyId: companyB.id, ledgerId: bankB.id, groupLineId: lineId('GRP-AST-CASH') },
      { companyId: companyB.id, ledgerId: dueToA.id, groupLineId: lineId('GRP-LIB-IC') },
      { companyId: companyB.id, ledgerId: capitalB.id, groupLineId: lineId('GRP-EQ-CAP') },
      { companyId: companyB.id, ledgerId: revenueB.id, groupLineId: lineId('GRP-INC-CONT') },
      {
        companyId: companyB.id,
        ledgerId: icSharedCostB.id,
        groupLineId: lineId('GRP-EXP-IC'),
      },
    ];
    const explicitIds = new Set(explicitUpdates.map((u) => u.ledgerId));
    const defaultCodeByNature: Record<string, string> = {
      asset: 'GRP-AST-CASH',
      liability: 'GRP-LIB-AP',
      equity: 'GRP-EQ-CAP',
      income: 'GRP-INC-CONT',
      expense: 'GRP-EXP-OPS',
    };
    const starterUpdates = mappingState.companyLedgers
      .filter((l) => !explicitIds.has(l.ledgerId))
      .map((l) => ({
        companyId: l.companyId,
        ledgerId: l.ledgerId,
        groupLineId:
          mappingState.groupLines.find((gl) => gl.code === defaultCodeByNature[l.nature])?.id ??
          mappingState.groupLines.find((gl) => gl.nature === l.nature)!.id,
      }));

    const saveMappingsRes = await ownerApi.put('/api/group/account-mappings', {
      data: {
        selectedCompanyIds: [companyA.id, companyB.id],
        updates: [...explicitUpdates, ...starterUpdates],
      },
    });
    expect(saveMappingsRes.status(), await saveMappingsRes.text()).toBe(200);

    // 2. Navigate via side nav and select Company A, Company B, and period.
    await openSideNavItem(appPage, 'Group', 'Consolidated reports');
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Consolidated financial reports' }),
    ).toBeVisible();

    await selectCompanies(appPage, [companyA, companyB]);
    await setDatePicker(appPage, 'From date', fyA.startDate);
    await setDatePicker(appPage, 'To date', fyA.endDate);
    await setDatePicker(appPage, 'As-at date', today);
    await appPage.getByRole('button', { name: 'Refresh' }).click();

    // Verify Report Header explicitly lists both companies AND reporting period.
    const headerCard = appPage.getByLabel('Report header');
    await expect(headerCard).toContainText(`${companyA.code} · ${companyA.legalName}`);
    await expect(headerCard).toContainText(`${companyB.code} · ${companyB.legalName}`);
    await expect(appPage.getByLabel('Reporting period')).toContainText(
      `From ${formatDisplayDate(fyA.startDate)} to ${formatDisplayDate(fyA.endDate)} · Balance sheet as at ${formatDisplayDate(today)}`,
    );

    // Verify zero mismatches banner initially.
    await expect(appPage.getByRole('alert', { name: 'Inter-company mismatch warning' })).toHaveCount(
      0,
    );

    // Determine exact company column order (companies are sorted alphabetically by legalName).
    const sorted = [companyA, companyB].sort((a, b) =>
      a.legalName.localeCompare(b.legalName, 'en-IN', { sensitivity: 'base' }),
    );
    const isAFirst = sorted[0]!.id === companyA.id;
    const pair = (aVal: number, bVal: number) => (isAFirst ? [aVal, bVal] : [bVal, aVal]);

    // Verify Consolidated P&L eliminates Ex 16 ₹4,000 inter-company income & expense.
    const incomeGrid = appPage.getByRole('grid', { name: 'Consolidated income' });
    await expectGridRowAmounts(incomeGrid, /Contract & Project Revenue/, [
      ...pair(50_000, 30_000),
      0,
      80_000,
    ]);
    await expectGridRowAmounts(incomeGrid, /Inter-company Income \/ Recoveries/, [
      ...pair(4_000, 0),
      -4_000,
      0,
    ]);

    const expenseGrid = appPage.getByRole('grid', { name: 'Consolidated expenses' });
    await expectGridRowAmounts(expenseGrid, /Operating & Office Expenses/, [
      ...pair(12_000, 0),
      0,
      12_000,
    ]);
    await expectGridRowAmounts(expenseGrid, /Inter-company Expenses \/ Charges/, [
      ...pair(0, 4_000),
      -4_000,
      0,
    ]);

    const pnlSummary = appPage.getByRole('table', { name: 'Consolidated P&L summary' });
    await expectSummaryRowAmounts(pnlSummary, /^Total income/, [
      ...pair(54_000, 30_000),
      -4_000,
      80_000,
    ]);
    await expectSummaryRowAmounts(pnlSummary, /^Total expenses/, [
      ...pair(12_000, 4_000),
      -4_000,
      12_000,
    ]);
    await expectSummaryRowAmounts(pnlSummary, /^Net profit/, [...pair(42_000, 26_000), 0, 68_000]);

    // Verify Consolidated Balance Sheet eliminates Due from B / Due to A ₹4,000 and stays balanced.
    await appPage.getByRole('tab', { name: 'Consolidated Balance Sheet' }).click();
    const assetsGrid = appPage.getByRole('grid', { name: 'Consolidated assets' });
    await expectGridRowAmounts(assetsGrid, /Cash & Bank/, [...pair(138_000, 80_000), 0, 218_000]);
    await expectGridRowAmounts(assetsGrid, /Inter-company Receivables/, [
      ...pair(4_000, 0),
      -4_000,
      0,
    ]);

    const liabilitiesGrid = appPage.getByRole('grid', { name: 'Consolidated liabilities' });
    await expectGridRowAmounts(liabilitiesGrid, /Inter-company Payables/, [
      ...pair(0, 4_000),
      -4_000,
      0,
    ]);

    await expect(appPage.getByRole('status', { name: 'Consolidated balance check' })).toHaveText(
      'Assets equal liabilities and equity',
    );
    const bsTotals = appPage.getByRole('table', { name: 'Consolidated balance sheet totals' });
    await expectSummaryRowAmounts(bsTotals, /^Total assets/, [
      ...pair(142_000, 80_000),
      -4_000,
      218_000,
    ]);
    await expectSummaryRowAmounts(bsTotals, /^Liabilities and equity/, [
      ...pair(142_000, 80_000),
      -4_000,
      218_000,
    ]);

    // Verify Inter-company Mismatch Report tab shows 0 mismatches.
    await appPage.getByRole('tab', { name: /Inter-company Mismatch Report/ }).click();
    await expect(appPage.getByRole('alert', { name: 'Mismatch summary' })).toContainText(
      'All inter-company reciprocal balances and linked transaction pairs match',
    );
    const txGrid = appPage.getByRole('grid', { name: 'Linked inter-company transaction checks' });
    await expect(txGrid.getByRole('row', { name: new RegExp(icDocNumber) })).toContainText(
      'Matched',
    );

    // 3. Mismatch scenario: post an unreciprocated ₹1,500 entry in Company A only.
    const unreciprocatedRes = await ownerApi.post(`/api/c/${companyA.id}/vouchers`, {
      data: {
        type: 'journal',
        voucherDate: today,
        narration: 'Unreciprocated IC charge in Company A',
        lines: [
          { ledgerId: dueFromB.id, debitPaise: rupees(1_500), creditPaise: 0 },
          { ledgerId: icRecoveryIncomeA.id, debitPaise: 0, creditPaise: rupees(1_500) },
        ],
      },
    });
    expect(unreciprocatedRes.status(), await unreciprocatedRes.text()).toBe(201);
    const unrecipVoucher = (await unreciprocatedRes.json()) as Voucher;
    const unrecipPost = await ownerApi.post(
      `/api/c/${companyA.id}/vouchers/${unrecipVoucher.id}/post`,
    );
    expect(unrecipPost.status(), await unrecipPost.text()).toBe(200);

    await appPage.reload();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Consolidated financial reports' }),
    ).toBeVisible();

    // Banner warns about the disagreement and links to the Mismatch Report tab.
    const mismatchBanner = appPage.getByRole('alert', { name: 'Inter-company mismatch warning' });
    await expect(mismatchBanner).toBeVisible();
    await expect(mismatchBanner).toContainText('2 inter-company checks flag a disagreement');

    // Verify P&L still eliminates only the matched ₹4,000, leaving ₹1,500 discrepancy visible.
    const incomeGridAfter = appPage.getByRole('grid', { name: 'Consolidated income' });
    await expectGridRowAmounts(incomeGridAfter, /Inter-company Income \/ Recoveries/, [
      ...pair(5_500, 0),
      -4_000,
      1_500,
    ]);

    // Open Mismatch Report tab and verify exact ₹1,500 discrepancy and A vs B figures.
    await mismatchBanner.getByRole('button', { name: 'View mismatch report' }).click();

    const reciprocalTable = appPage.getByRole('table', { name: 'Inter-company reciprocal checks' });
    const pnlCheckRow = reciprocalTable.getByRole('row', { name: /P&L reciprocal check/ });
    await expect(pnlCheckRow).toContainText(money(5_500));
    await expect(pnlCheckRow).toContainText(money(4_000));
    await expect(pnlCheckRow).toContainText(money(1_500));
    await expect(pnlCheckRow).toContainText('Mismatch');

    const bsCheckRow = reciprocalTable.getByRole('row', { name: /Balance sheet reciprocal check/ });
    await expect(bsCheckRow).toContainText(money(5_500));
    await expect(bsCheckRow).toContainText(money(4_000));
    await expect(bsCheckRow).toContainText(money(1_500));
    await expect(bsCheckRow).toContainText('Mismatch');

    const pnlContributors = appPage.getByRole('table', {
      name: 'P&L inter-company contributors',
    });
    await expect(pnlContributors).toContainText(icRecoveryIncomeA.name);
    await expect(pnlContributors).toContainText(money(5_500));
    await expect(pnlContributors).toContainText(icSharedCostB.name);
    await expect(pnlContributors).toContainText(money(4_000));

    const bsContributors = appPage.getByRole('table', {
      name: 'Balance sheet inter-company contributors',
    });
    await expect(bsContributors).toContainText(dueFromB.name);
    await expect(bsContributors).toContainText(money(5_500));
    await expect(bsContributors).toContainText(dueToA.name);
    await expect(bsContributors).toContainText(money(4_000));

    // Confirm Balance Sheet still balances via API check.
    const finalApiRes = await ownerApi.get(
      `/api/group/consolidation?companyIds=${companyA.id},${companyB.id}&from=${fyA.startDate}&to=${fyA.endDate}&asAt=${today}`,
    );
    expect(finalApiRes.status()).toBe(200);
    const finalReport = (await finalApiRes.json()) as ConsolidatedReportResponse;
    expect(finalReport.ready).toBe(true);
    expect(finalReport.balanceSheet.balanced).toBe(true);
    expect(finalReport.mismatches.hasMismatch).toBe(true);
    expect(finalReport.mismatches.pnlCheck.discrepancyPaise).toBe(rupees(1_500));
    expect(finalReport.mismatches.balanceSheetCheck.discrepancyPaise).toBe(rupees(1_500));
  });
});
