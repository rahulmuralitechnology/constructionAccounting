import type { APIRequestContext, Page } from '@playwright/test';
import type {
  Company,
  ConsolidationCheckResponse,
  GroupAccountMappingsResponse,
  Ledger,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import { openSideNavItem, signInUi } from '../support/ui';

const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });

test.describe('F7.02 Group account mapping', () => {
  test.skip(({ target }) => target !== 'web', 'Group account mapping is verified in the web app.');
  test.describe.configure({ mode: 'serial' });

  let ownerApi: APIRequestContext;
  let accountantApi: APIRequestContext;

  let owner: TestUser;
  let accountant: TestUser;

  let companyA: Company;
  let companyB: Company;

  let bankA: Ledger;
  let dueFromB: Ledger;
  let subcontractorPayableA: Ledger;
  let shareCapitalA: Ledger;
  let contractRevenueA: Ledger;
  let materialPurchasesA: Ledger;

  let bankB: Ledger;
  let dueToA: Ledger;
  let ownerEquityB: Ledger;
  let contractRevenueB: Ledger;
  let siteMiscB: Ledger;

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

    owner = createUser('gam-owner', { owner: true });
    ownerApi = await login(owner);

    companyA = await createCompanyViaApi(ownerApi, 'Map Alpha');
    companyB = await createCompanyViaApi(ownerApi, 'Map Beta');

    accountant = createUser('gam-accountant');
    grantCompany(accountant.email, companyA.code, 'accountant');
    grantCompany(accountant.email, companyB.code, 'accountant');
    accountantApi = await login(accountant);

    const createLedger = async (companyId: string, name: string, nature: string) => {
      const res = await ownerApi.post(`/api/c/${companyId}/ledgers`, {
        data: { name: `${name} ${randomDigits(4)}`, nature },
      });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()) as Ledger;
    };

    bankA = await createLedger(companyA.id, 'HDFC Bank A', 'asset');
    dueFromB = await createLedger(companyA.id, 'Due from Company B', 'asset');
    subcontractorPayableA = await createLedger(companyA.id, 'Subcontractor Payable', 'liability');
    shareCapitalA = await createLedger(companyA.id, 'Share Capital A', 'equity');
    contractRevenueA = await createLedger(companyA.id, 'Contract Revenue A', 'income');
    materialPurchasesA = await createLedger(companyA.id, 'Material Purchases A', 'expense');

    bankB = await createLedger(companyB.id, 'ICICI Bank B', 'asset');
    dueToA = await createLedger(companyB.id, 'Due to Company A', 'liability');
    ownerEquityB = await createLedger(companyB.id, 'Owner Equity B', 'equity');
    contractRevenueB = await createLedger(companyB.id, 'Contract Revenue B', 'income');
    siteMiscB = await createLedger(companyB.id, 'Site Miscellaneous', 'expense');
  });

  test.afterAll(async () => {
    await ownerApi.dispose();
    await accountantApi.dispose();
  });

  test('non-owner accountant cannot access group account mapping UI or APIs', async ({
    appPage,
    openRoute,
  }) => {
    await signInUi(appPage, accountant);
    await expect(sideNav(appPage).getByRole('link', { name: 'Group account mapping' })).toHaveCount(
      0,
    );

    const mappingsRes = await accountantApi.get('/api/group/account-mappings');
    expect(mappingsRes.status()).toBe(403);

    const consolidationRes = await accountantApi.get(
      `/api/group/consolidation?companyIds=${companyA.id},${companyB.id}`,
    );
    expect(consolidationRes.status()).toBe(403);

    const addLineRes = await accountantApi.post('/api/group/report-lines', {
      data: { code: 'GRP-DENY', name: 'Denied Line', nature: 'expense' },
    });
    expect(addLineRes.status()).toBe(403);

    await openRoute('/group/account-mapping');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Access denied' })).toBeVisible();
    await expect(
      appPage.getByText('Only the group owner can manage group account mappings.'),
    ).toBeVisible();
  });

  test('owner maps ledgers, persists across reloads, sees consolidation blocked until unmapped ledgers are fixed', async ({
    appPage,
  }) => {
    const initialState = (await (
      await ownerApi.get(`/api/group/account-mappings?companyIds=${companyA.id},${companyB.id}`)
    ).json()) as GroupAccountMappingsResponse;
    const totalLedgers = initialState.readiness.totalLedgers;
    const starterLedgers = initialState.companyLedgers.filter(
      (l) =>
        ![
          bankA.id,
          dueFromB.id,
          subcontractorPayableA.id,
          shareCapitalA.id,
          contractRevenueA.id,
          materialPurchasesA.id,
          bankB.id,
          dueToA.id,
          ownerEquityB.id,
          contractRevenueB.id,
          siteMiscB.id,
        ].includes(l.ledgerId),
    );
    const defaultCodeByNature: Record<string, string> = {
      asset: 'GRP-AST-CASH',
      liability: 'GRP-LIB-AP',
      equity: 'GRP-EQ-CAP',
      income: 'GRP-INC-CONT',
      expense: 'GRP-EXP-OPS',
    };
    if (starterLedgers.length > 0) {
      const lineIdByCode = new Map(initialState.groupLines.map((line) => [line.code, line.id]));
      const seedRes = await ownerApi.put('/api/group/account-mappings', {
        data: {
          selectedCompanyIds: [companyA.id, companyB.id],
          updates: starterLedgers.map((l) => ({
            companyId: l.companyId,
            ledgerId: l.ledgerId,
            groupLineId:
              lineIdByCode.get(defaultCodeByNature[l.nature]!) ??
              initialState.groupLines.find((gl) => gl.nature === l.nature)!.id,
          })),
        },
      });
      expect(seedRes.status(), await seedRes.text()).toBe(200);
    }

    await signInUi(appPage, owner);

    await openSideNavItem(appPage, 'Group', 'Group account mapping');

    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Group account mapping' }),
    ).toBeVisible();

    // Select Company A and Company B in the Companies multi-select.
    const companiesCombo = appPage.getByRole('combobox', { name: 'Companies' });
    await companiesCombo.hover();
    await appPage.getByRole('button', { name: 'Clear' }).click();
    await expect(appPage.getByText('Select at least one company to map ledgers.')).toBeVisible();

    await companiesCombo.click();
    await companiesCombo.fill(companyA.code);
    await appPage.getByRole('option', { name: new RegExp(companyA.code) }).click();
    await appPage.keyboard.press('Escape');

    await companiesCombo.click();
    await companiesCombo.fill(companyB.code);
    await appPage.getByRole('option', { name: new RegExp(companyB.code) }).click();
    await appPage.keyboard.press('Escape');

    const grid = appPage.getByRole('grid', { name: 'Company ledger mappings' });
    await expect(grid.getByRole('row')).toHaveCount(totalLedgers + 1);
    await expect(appPage.getByRole('alert', { name: 'Unmapped ledger warning' })).toContainText(
      `11 of ${totalLedgers} ledgers across selected companies are unmapped`,
    );

    // Create a custom shared group line via "Add group line" dialog.
    const customSuffix = randomDigits(4);
    const customCode = `GRP-EXP-SITE-${customSuffix}`;
    const customName = `Site Consumables ${customSuffix}`;

    await appPage.getByRole('button', { name: 'Add group line' }).click();
    const addDialog = appPage.getByRole('dialog', { name: 'Add group line' });
    await expect(addDialog).toBeVisible();
    await addDialog.getByLabel(/^Code/).fill(customCode);
    await addDialog.getByLabel(/^Line name/).fill(customName);
    await addDialog.getByRole('combobox', { name: 'Nature' }).click();
    await appPage.getByRole('option', { name: 'Expense', exact: true }).click();
    await expect(addDialog.getByLabel('Statement')).toHaveValue('Profit & Loss');
    await addDialog.getByRole('button', { name: 'Create group line' }).click();
    await expect(addDialog).toBeHidden();
    await expect(
      appPage.getByText(`Created group report line ${customCode} · ${customName}.`),
    ).toBeVisible();

    // Verify dropdown options filter strictly by ledger nature and show Inter-company tags.
    const bankARow = grid.getByRole('row', { name: new RegExp(bankA.name) });
    await bankARow.getByRole('combobox', { name: 'Group report line' }).click();
    await expect(appPage.getByRole('option', { name: /Contract & Project Revenue/ })).toHaveCount(
      0,
    );
    await expect(appPage.getByRole('option', { name: /Inter-company Receivables/ })).toContainText(
      'Inter-company',
    );
    await appPage.getByRole('option', { name: /GRP-AST-CASH · Cash & Bank/ }).click();

    const mapLedger = async (ledgerName: string, optionRegex: RegExp) => {
      const row = grid.getByRole('row', { name: new RegExp(ledgerName) });
      await row.getByRole('combobox', { name: 'Group report line' }).click();
      await appPage.getByRole('option', { name: optionRegex }).click();
    };

    // Map all ledgers EXCEPT Subcontractor Payable (Company A) and Site Miscellaneous (Company B).
    await mapLedger(dueFromB.name, /GRP-AST-IC · Inter-company Receivables/);
    await mapLedger(shareCapitalA.name, /GRP-EQ-CAP · Share Capital & Owner Equity/);
    await mapLedger(contractRevenueA.name, /GRP-INC-CONT · Contract & Project Revenue/);
    await mapLedger(materialPurchasesA.name, /GRP-EXP-MAT · Material & Direct Project Costs/);

    await mapLedger(bankB.name, /GRP-AST-CASH · Cash & Bank/);
    await mapLedger(dueToA.name, /GRP-LIB-IC · Inter-company Payables/);
    await mapLedger(ownerEquityB.name, /GRP-EQ-RES · Reserves & Opening Capital/);
    await mapLedger(contractRevenueB.name, /GRP-INC-CONT · Contract & Project Revenue/);

    await appPage.getByRole('button', { name: 'Save mappings' }).click();
    await expect(appPage.getByText('Group account mappings saved.')).toBeVisible();

    // Reload page and confirm saved mappings and 2-unmapped warning persist.
    await appPage.reload();
    await expect(
      appPage.getByRole('heading', { level: 1, name: 'Group account mapping' }),
    ).toBeVisible();
    await expect(appPage.getByRole('alert', { name: 'Unmapped ledger warning' })).toContainText(
      `2 of ${totalLedgers} ledgers across selected companies are unmapped`,
    );
    await expect(grid.getByRole('row', { name: new RegExp(bankA.name) })).toContainText(
      'GRP-AST-CASH · Cash & Bank',
    );
    await expect(grid.getByRole('row', { name: new RegExp(dueToA.name) })).toContainText(
      'GRP-LIB-IC · Inter-company Payables',
    );
    await expect(
      grid.getByRole('row', { name: new RegExp(subcontractorPayableA.name) }),
    ).toContainText('Unmapped');
    await expect(grid.getByRole('row', { name: new RegExp(siteMiscB.name) })).toContainText(
      'Unmapped',
    );

    // Run consolidation preview -> blocked with exact list of the 2 unmapped ledgers.
    await appPage.getByRole('button', { name: 'Run consolidation preview' }).click();
    const blockedAlert = appPage.getByRole('alert', { name: 'Consolidation blocked' });
    await expect(blockedAlert).toBeVisible();
    await expect(blockedAlert).toContainText(
      'Consolidation is blocked until all unmapped ledgers are mapped',
    );

    const unmappedList = blockedAlert.getByRole('list', { name: 'Unmapped ledgers' });
    await expect(unmappedList.getByRole('listitem')).toHaveCount(2);
    await expect(unmappedList).toContainText(subcontractorPayableA.name);
    await expect(unmappedList).toContainText(siteMiscB.name);
    await expect(unmappedList).not.toContainText(bankA.name);
    await expect(unmappedList).not.toContainText(contractRevenueB.name);

    // Quick click filters table to unmapped ledgers.
    await unmappedList.getByRole('button', { name: 'Show in table' }).first().click();
    await expect(appPage.getByRole('switch', { name: 'Unmapped only' })).toBeChecked();
    await expect(grid.getByRole('row')).toHaveCount(3); // header + 2 unmapped rows

    // Confirm API rejects mapping an asset ledger to an income group line (400).
    const stateBefore = (await (
      await ownerApi.get(`/api/group/account-mappings?companyIds=${companyA.id},${companyB.id}`)
    ).json()) as GroupAccountMappingsResponse;
    const incomeLine = stateBefore.groupLines.find((line) => line.nature === 'income')!;
    const badNatureRes = await ownerApi.put('/api/group/account-mappings', {
      data: {
        updates: [{ companyId: companyA.id, ledgerId: bankA.id, groupLineId: incomeLine.id }],
        selectedCompanyIds: [companyA.id, companyB.id],
      },
    });
    expect(badNatureRes.status()).toBe(400);

    // Map both remaining unmapped ledgers (Site Miscellaneous to the newly created custom line).
    await mapLedger(subcontractorPayableA.name, /GRP-LIB-AP · Trade & Contractor Payables/);
    await mapLedger(siteMiscB.name, new RegExp(`${customCode} · ${customName}`));

    await appPage.getByRole('button', { name: 'Save mappings' }).click();
    await expect(appPage.getByText('Group account mappings saved.')).toBeVisible();

    // Unmapped warning disappears and mapping status shows all ledgers mapped.
    await expect(appPage.getByRole('alert', { name: 'Unmapped ledger warning' })).toHaveCount(0);
    await expect(appPage.getByRole('alert', { name: 'Mapping status' })).toContainText(
      `All ${totalLedgers} ledgers across selected companies are mapped.`,
    );

    // Turn off Unmapped only and verify consolidation preview now succeeds cleanly.
    await appPage.getByRole('switch', { name: 'Unmapped only' }).click();
    await expect(grid.getByRole('row')).toHaveCount(totalLedgers + 1);

    await appPage.getByRole('button', { name: 'Run consolidation preview' }).click();
    await expect(appPage.getByRole('alert', { name: 'Consolidation blocked' })).toHaveCount(0);
    await expect(appPage.getByRole('alert', { name: 'Consolidation ready' })).toContainText(
      `Consolidation ready — all ${totalLedgers} ledgers across selected companies are mapped.`,
    );

    const apiReadyRes = await ownerApi.get(
      `/api/group/consolidation?companyIds=${companyA.id},${companyB.id}`,
    );
    expect(apiReadyRes.status()).toBe(200);
    const apiReady = (await apiReadyRes.json()) as ConsolidationCheckResponse;
    expect(apiReady.ready).toBe(true);
    expect(apiReady.readiness.unmappedCount).toBe(0);
    expect(apiReady.readiness.totalLedgers).toBe(totalLedgers);
  });
});
