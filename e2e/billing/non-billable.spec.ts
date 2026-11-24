import { type APIRequestContext, type Page } from '@playwright/test';
import {
  gstinCheckCharacter,
  rupeesToPaise,
  todayInIndia,
  type Bill,
  type ExpenseClaim,
  type Ledger,
  type OfficeExpense,
  type Party,
  type PettyCashEntry,
  type PettyCashFund,
  type ProjectDetail,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { DEPLOY_URL, createUser, type TestUser } from '../support/deployment';

async function signInUi(page: Page, user: TestUser) {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sign in to LedgerWorks' }),
  ).toBeVisible();
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Welcome/ })).toBeVisible();
}

async function signedInApi(
  playwright: Parameters<Parameters<typeof test>[1]>[0]['playwright'],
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
  expect(response.status(), await response.text()).toBe(200);
  return api;
}

async function findLedger(
  api: APIRequestContext,
  companyId: string,
  opts: { nature?: string; nameIncludes?: string },
): Promise<Ledger> {
  const res = await api.get(`/api/c/${companyId}/ledgers`);
  expect(res.status(), await res.text()).toBe(200);
  const ledgers = (await res.json()) as Ledger[];
  const match = ledgers.find((l) => {
    if (opts.nature && l.nature !== opts.nature) return false;
    if (opts.nameIncludes && !l.name.toLowerCase().includes(opts.nameIncludes.toLowerCase())) {
      return false;
    }
    return true;
  });
  if (match) return match;
  throw new Error(`Missing ledger for ${JSON.stringify(opts)}`);
}

async function createLedger(
  api: APIRequestContext,
  companyId: string,
  groupName: string,
  name: string,
): Promise<Ledger> {
  const groupsRes = await api.get(`/api/c/${companyId}/ledger-groups`);
  expect(groupsRes.status(), await groupsRes.text()).toBe(200);
  const groups = (await groupsRes.json()) as { id: string; name: string }[];
  const group = groups.find((g) => g.name === groupName);
  expect(group, `Chart group ${groupName} not found`).toBeTruthy();
  const res = await api.post(`/api/c/${companyId}/ledgers`, {
    data: { groupId: group!.id, name },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as Ledger;
}

async function approvePendingDoc(
  approverApi: APIRequestContext,
  companyId: string,
  documentId: string,
) {
  const listRes = await approverApi.get(`/api/c/${companyId}/approvals`);
  expect(listRes.status()).toBe(200);
  const approvals = (await listRes.json()) as { id: string; documentId: string }[];
  const req = approvals.find((item) => item.documentId === documentId);
  expect(req, `Approval request not found for document ${documentId}`).toBeTruthy();
  const decRes = await approverApi.post(`/api/c/${companyId}/approvals/${req!.id}/decisions`, {
    data: { decision: 'approve', comment: 'Approved in E2E' },
  });
  expect(decRes.status(), await decRes.text()).toBe(200);
}

test.describe('F5.14 — Non-billable work', () => {
  test.skip(({ target }) => target !== 'web', 'Non-billable billing workflow is verified in web.');

  test('excludes non-billable costs and activities from all billing selections while retaining them in project cost & profitability', async ({
    playwright,
    appPage,
  }) => {
    test.setTimeout(120_000);
    const today = todayInIndia();
    const owner = createUser('nb-owner', { owner: true });
    const accountant = createUser('nb-acct');
    const approver = createUser('nb-appr');

    const ownerApi = await signedInApi(playwright, owner);
    const company = await createCompanyViaApi(ownerApi, 'NonBillable');
    grantCompany(accountant.email, company.code, 'accountant');
    grantCompany(approver.email, company.code, 'approver');

    const accountantApi = await signedInApi(playwright, accountant);
    const approverApi = await signedInApi(playwright, approver);

    try {
      // 1. Setup Ledgers
      const bankLedger = await createLedger(ownerApi, company.id, 'Bank Accounts', 'HDFC Project Current');
      const pettyLedger = await createLedger(ownerApi, company.id, 'Cash-in-Hand', 'Site Imprest Cash');
      const siteExpenseLedger = await createLedger(ownerApi, company.id, 'Site Expenses', 'Site Consumables');
      const creditorsLedger = await findLedger(ownerApi, company.id, {
        nature: 'liability',
        nameIncludes: 'Creditor',
      }).catch(() => createLedger(ownerApi, company.id, 'Sundry Creditors', 'Trade Payables'));
      const contractIncomeLedger = await createLedger(
        ownerApi,
        company.id,
        'Contract Revenue',
        'Contract Billing Income',
      );

      // 2. Setup Parties (Customer, Supplier, Labour Contractor, Employee)
      const clientPan = 'AAACA1234A';
      const clientGstinPrefix = `27${clientPan}1Z`;
      const clientRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
        data: {
          code: `CLI-${randomDigits(3)}`,
          name: 'Apex Metro Rail Corp',
          type: 'customer',
          contactName: 'R. Menon',
          phone: '9820012345',
          email: 'client@example.com',
          address: 'BKC, Mumbai',
          stateCode: '27',
          pincode: '400051',
          pan: clientPan,
          gstin: `${clientGstinPrefix}${gstinCheckCharacter(clientGstinPrefix)}`,
          paymentTermsDays: 15,
          creditLimitPaise: null,
        },
      });
      expect(clientRes.status(), await clientRes.text()).toBe(201);
      const client = (await clientRes.json()) as Party;

      const supplierRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
        data: {
          code: `SUP-${randomDigits(3)}`,
          name: 'Western Infra Suppliers',
          type: 'supplier',
          contactName: 'S. Kulkarni',
          phone: '9820054321',
          email: 'sup@example.com',
          address: 'MIDC Pune',
          stateCode: '27',
          pincode: '411019',
          pan: 'AAACS1234B',
          gstin: '',
          paymentTermsDays: 30,
          creditLimitPaise: null,
        },
      });
      expect(supplierRes.status(), await supplierRes.text()).toBe(201);
      const supplier = (await supplierRes.json()) as Party;

      const contractorRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
        data: {
          code: `LAB-${randomDigits(3)}`,
          name: 'Shakti Site Workforce',
          type: 'labour_contractor',
          contactName: 'V. Patil',
          phone: '9820099999',
          email: 'labour@example.com',
          address: 'Thane',
          stateCode: '27',
          pincode: '400601',
          pan: '',
          gstin: '',
          paymentTermsDays: 15,
          creditLimitPaise: null,
        },
      });
      expect(contractorRes.status(), await contractorRes.text()).toBe(201);
      const contractor = (await contractorRes.json()) as Party;

      const employeeRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
        data: {
          code: `EMP-${randomDigits(3)}`,
          name: 'Arjun Deshmukh',
          type: 'employee',
          contactName: 'Arjun Deshmukh',
          phone: '9820077777',
          email: 'arjun@example.com',
          address: 'Pune',
          stateCode: '27',
          pincode: '411001',
          pan: '',
          gstin: '',
          paymentTermsDays: null,
          creditLimitPaise: null,
        },
      });
      expect(employeeRes.status(), await employeeRes.text()).toBe(201);
      const employee = (await employeeRes.json()) as Party;

      // 3. Setup Project + Site
      const projectRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
        data: {
          code: `PRJ-${randomDigits(3)}`,
          name: 'Phase II Viaduct Package',
          clientId: client.id,
          status: 'active',
          location: 'Pune',
          contractValuePaise: rupeesToPaise('200000'),
          startDate: today,
          endDate: null,
          notes: '',
          billingMarkupType: 'percent',
          billingMarkupRateBp: 1000,
          budgets: {
            labour: rupeesToPaise('50000'),
            subcontractor: rupeesToPaise('50000'),
            material: rupeesToPaise('50000'),
            equipment: rupeesToPaise('50000'),
            travel: rupeesToPaise('20000'),
            other: rupeesToPaise('20000'),
          },
          sites: [{ code: 'S1', name: 'Pier P1', location: 'Chinchwad' }],
        },
      });
      expect(projectRes.status(), await projectRes.text()).toBe(201);
      const project = (await projectRes.json()) as ProjectDetail;
      const site = project.sites[0]!;

      // 4. Setup Expense Category, Material + Stock Receipt, Petty Cash Fund + Float
      const catRes = await accountantApi.post(`/api/c/${company.id}/expense-categories`, {
        data: {
          name: 'Site Consumables & Testing',
          defaultLedgerId: siteExpenseLedger.id,
          defaultProjectId: project.id,
          defaultSiteId: site.id,
          active: true,
        },
      });
      expect(catRes.status(), await catRes.text()).toBe(201);
      const category = (await catRes.json()) as { id: string };

      const matRes = await ownerApi.post(`/api/c/${company.id}/materials`, {
        data: { code: `CEM-${randomDigits(3)}`, name: 'OPC 53 Cement', unit: 'Bag' },
      });
      expect(matRes.status(), await matRes.text()).toBe(201);
      const material = (await matRes.json()) as { id: string; code: string; name: string };

      const rcptRes = await ownerApi.post(
        `/api/c/${company.id}/projects/${project.id}/materials/receipts`,
        {
          data: {
            siteId: site.id,
            materialId: material.id,
            movementDate: today,
            quantityMilli: 100_000,
            ratePaise: rupeesToPaise('400'),
            supplierId: supplier.id,
            reference: 'GRN-NB-01',
          },
        },
      );
      expect(rcptRes.status(), await rcptRes.text()).toBe(201);

      const fundRes = await ownerApi.post(`/api/c/${company.id}/petty-cash`, {
        data: {
          name: 'Pier P1 Imprest',
          custodianId: employee.id,
          ledgerId: pettyLedger.id,
          authorizedFloatPaise: rupeesToPaise('20000'),
          projectId: project.id,
          siteId: site.id,
          active: true,
        },
      });
      expect(fundRes.status(), await fundRes.text()).toBe(201);
      const fund = (await fundRes.json()) as PettyCashFund;

      const floatRes = await ownerApi.post(
        `/api/c/${company.id}/petty-cash/${fund.id}/replenishments`,
        {
          data: {
            entryType: 'float',
            entryDate: today,
            amountPaise: rupeesToPaise('10000'),
            mode: 'bank_transfer',
            reference: 'FLT-NB-01',
            sourceLedgerId: bankLedger.id,
            narration: 'Initial site float',
          },
        },
      );
      expect(floatRes.status(), await floatRes.text()).toBe(201);

      // 5. Create Billable control items + Non-billable costs (Office Expense, TA/DA Claim, Petty Cash, Supplier Bill Line)
      // 5a. Billable control expense (₹5,000) + Reclassify expense (₹2,500)
      const billableExpRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
        data: {
          expenseDate: today,
          categoryId: category.id,
          expenseLedgerId: siteExpenseLedger.id,
          partyId: null,
          vendorName: 'GeoCore Testing Lab',
          reference: 'EXP-B-01',
          description: 'Billable Core Soil Testing',
          narration: 'Client testing scope',
          amountPaise: rupeesToPaise('5000'),
          taxRate: 0,
          departmentId: null,
          projectId: project.id,
          siteId: site.id,
          billableStatus: 'billable',
          clientId: client.id,
        },
      });
      expect(billableExpRes.status(), await billableExpRes.text()).toBe(201);
      const billableExp = (await billableExpRes.json()) as OfficeExpense;
      expect((await accountantApi.post(`/api/c/${company.id}/expenses/${billableExp.id}/submit`)).status()).toBe(200);
      await approvePendingDoc(approverApi, company.id, billableExp.id);
      expect(
        (
          await accountantApi.post(`/api/c/${company.id}/expenses/${billableExp.id}/post`, {
            data: { paidFromLedgerId: bankLedger.id },
          })
        ).status(),
      ).toBe(200);

      const reclassifyExpRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
        data: {
          expenseDate: today,
          categoryId: category.id,
          expenseLedgerId: siteExpenseLedger.id,
          partyId: null,
          vendorName: 'Internal Survey Co',
          reference: 'EXP-RECLASS',
          description: 'Reclassify Internal Survey Fee',
          narration: 'Initially marked billable then reclassified',
          amountPaise: rupeesToPaise('2500'),
          taxRate: 0,
          departmentId: null,
          projectId: project.id,
          siteId: site.id,
          billableStatus: 'billable',
          clientId: client.id,
        },
      });
      expect(reclassifyExpRes.status(), await reclassifyExpRes.text()).toBe(201);
      const reclassifyExp = (await reclassifyExpRes.json()) as OfficeExpense;
      expect((await accountantApi.post(`/api/c/${company.id}/expenses/${reclassifyExp.id}/submit`)).status()).toBe(200);
      await approvePendingDoc(approverApi, company.id, reclassifyExp.id);
      expect(
        (
          await accountantApi.post(`/api/c/${company.id}/expenses/${reclassifyExp.id}/post`, {
            data: { paidFromLedgerId: bankLedger.id },
          })
        ).status(),
      ).toBe(200);

      // 5b. Non-billable Office Expense (₹3,000, posted)
      const nbExpRes = await accountantApi.post(`/api/c/${company.id}/expenses`, {
        data: {
          expenseDate: today,
          categoryId: category.id,
          expenseLedgerId: siteExpenseLedger.id,
          partyId: null,
          vendorName: 'SafeGear Store',
          reference: 'EXP-NB-01',
          description: 'NB Safety Helmet Stock',
          narration: 'Internal PPE cost',
          amountPaise: rupeesToPaise('3000'),
          taxRate: 0,
          departmentId: null,
          projectId: project.id,
          siteId: site.id,
          billableStatus: 'non_billable',
          clientId: null,
        },
      });
      expect(nbExpRes.status(), await nbExpRes.text()).toBe(201);
      const nbExp = (await nbExpRes.json()) as OfficeExpense;
      expect((await accountantApi.post(`/api/c/${company.id}/expenses/${nbExp.id}/submit`)).status()).toBe(200);
      await approvePendingDoc(approverApi, company.id, nbExp.id);
      expect(
        (
          await accountantApi.post(`/api/c/${company.id}/expenses/${nbExp.id}/post`, {
            data: { paidFromLedgerId: bankLedger.id },
          })
        ).status(),
      ).toBe(200);

      // 5c. Non-billable TA/DA Claim (₹2,000, approved & posted)
      const nbClaimRes = await accountantApi.post(`/api/c/${company.id}/claims`, {
        data: {
          employeeId: employee.id,
          method: 'actual',
          fromDate: today,
          toDate: today,
          purpose: 'NB Internal Audit Travel',
          origin: 'HO Pune',
          destination: 'Pier P1',
          departmentId: null,
          projectId: project.id,
          siteId: site.id,
          billableStatus: 'non_billable',
          clientId: null,
          lines: [
            {
              expenseDate: today,
              lineType: 'taxi',
              description: 'NB Internal Audit Travel',
              amountPaise: rupeesToPaise('2000'),
              ledgerId: siteExpenseLedger.id,
            },
          ],
        },
      });
      expect(nbClaimRes.status(), await nbClaimRes.text()).toBe(201);
      const nbClaim = (await nbClaimRes.json()) as ExpenseClaim;
      expect((await accountantApi.post(`/api/c/${company.id}/claims/${nbClaim.id}/submit`)).status()).toBe(200);
      await approvePendingDoc(approverApi, company.id, nbClaim.id);
      expect(
        (
          await accountantApi.post(`/api/c/${company.id}/claims/${nbClaim.id}/post`, {
            data: {
              paidFromLedgerId: bankLedger.id,
              defaultExpenseLedgerId: siteExpenseLedger.id,
            },
          })
        ).status(),
      ).toBe(200);

      // 5d. Non-billable Petty Cash Voucher (₹800, posted on creation)
      const nbPettyRes = await ownerApi.post(
        `/api/c/${company.id}/petty-cash/${fund.id}/vouchers`,
        {
          data: {
            entryDate: today,
            categoryId: category.id,
            expenseLedgerId: siteExpenseLedger.id,
            amountPaise: rupeesToPaise('800'),
            payeeName: 'Site Refreshments',
            description: 'NB Crew Drinking Water',
            projectId: project.id,
            siteId: site.id,
            billableStatus: 'non_billable',
            clientId: null,
          },
        },
      );
      expect(nbPettyRes.status(), await nbPettyRes.text()).toBe(201);
      const nbPettyBody = (await nbPettyRes.json()) as { fund: PettyCashFund; entry: PettyCashEntry };
      const nbPettyEntry = nbPettyBody.entry;
      expect(nbPettyEntry).toBeTruthy();

      // 5e. Non-billable Supplier Bill Line (₹4,000, approved & posted)
      const nbBillRes = await accountantApi.post(`/api/c/${company.id}/bills`, {
        data: {
          partyId: supplier.id,
          supplierInvoiceNumber: `SUP-NB-${randomDigits(3)}`,
          invoiceDate: today,
          dueDate: today,
          narration: 'Internal rectification supply',
          tdsSection: null,
          tdsRateBp: 0,
          lines: [
            {
              description: 'NB Formwork Rework Bill',
              ledgerId: siteExpenseLedger.id,
              quantityMilli: 1_000,
              ratePaise: rupeesToPaise('4000'),
              taxRate: 0,
              projectId: project.id,
              siteId: site.id,
              billableStatus: 'non_billable',
              clientId: null,
            },
          ],
        },
      });
      expect(nbBillRes.status(), await nbBillRes.text()).toBe(201);
      const nbBill = (await nbBillRes.json()) as Bill;
      const nbBillLine = nbBill.lines[0]!;
      expect((await accountantApi.post(`/api/c/${company.id}/bills/${nbBill.id}/submit`)).status()).toBe(200);
      await approvePendingDoc(approverApi, company.id, nbBill.id);
      expect(
        (
          await accountantApi.post(`/api/c/${company.id}/bills/${nbBill.id}/post`, {
            data: { payableLedgerId: creditorsLedger.id },
          })
        ).status(),
      ).toBe(200);

      // 5f. Agreed-Rate Schedule + Approved Billable & Non-billable Work Entries
      const schedRes = await ownerApi.post(
        `/api/c/${company.id}/projects/${project.id}/rate-schedules`,
        {
          data: {
            itemName: 'Pier Concrete Work',
            unit: 'Cum',
            ratePaise: rupeesToPaise('5000'),
            ledgerId: contractIncomeLedger.id,
            taxRate: 18,
            active: true,
          },
        },
      );
      expect(schedRes.status(), await schedRes.text()).toBe(201);
      const afterSched = (await schedRes.json()) as ProjectDetail;
      const schedule = afterSched.rateSchedules![0]!;

      const bWorkRes = await ownerApi.post(
        `/api/c/${company.id}/projects/${project.id}/work-entries`,
        {
          data: {
            rateScheduleId: schedule.id,
            siteId: site.id,
            workDate: today,
            description: 'Billable Pier Cap Pour',
            quantityMilli: 4_000,
            isBillable: true,
          },
        },
      );
      expect(bWorkRes.status(), await bWorkRes.text()).toBe(201);

      const nbWorkRes = await ownerApi.post(
        `/api/c/${company.id}/projects/${project.id}/work-entries`,
        {
          data: {
            rateScheduleId: schedule.id,
            siteId: site.id,
            workDate: today,
            description: 'NB Site Rework Masonry',
            quantityMilli: 2_000,
            isBillable: false,
          },
        },
      );
      expect(nbWorkRes.status(), await nbWorkRes.text()).toBe(201);
      const afterEntries = (await nbWorkRes.json()) as ProjectDetail;
      const bWorkEntry = afterEntries.workEntries!.find((e) => e.description === 'Billable Pier Cap Pour')!;
      const nbWorkEntry = afterEntries.workEntries!.find((e) => e.description === 'NB Site Rework Masonry')!;

      expect(
        (
          await approverApi.post(
            `/api/c/${company.id}/projects/${project.id}/work-entries/${bWorkEntry.id}/approve`,
          )
        ).status(),
      ).toBe(200);
      expect(
        (
          await approverApi.post(
            `/api/c/${company.id}/projects/${project.id}/work-entries/${nbWorkEntry.id}/approve`,
          )
        ).status(),
      ).toBe(200);

      // 6. Sign into UI as Owner so we can record project activities via UI + inspect Billing & Project screens cleanly
      await signInUi(appPage, owner);

      // Navigate to Project page & test UI controls for Attendance, Materials, Equipment Hire
      await appPage.goto(`/c/${company.id}/projects/${project.id}`);
      await expect(appPage.getByRole('heading', { level: 1 })).toContainText(project.name);

      // 6a. Record Non-billable Labour Attendance via UI (leave "Billable to client" unchecked)
      const attSection = appPage.getByRole('region', { name: 'Labour attendance' });
      await attSection.getByRole('button', { name: 'Record attendance' }).click();
      const attDialog = appPage.getByRole('dialog');
      await attDialog.getByLabel('Site').click();
      await appPage.getByRole('option', { name: /S1 · Pier P1/ }).click();
      await attDialog.getByLabel('Contractor').click();
      await appPage.getByRole('option', { name: new RegExp(contractor.name) }).click();
      await attDialog.getByLabel('Activity').fill('NB Site Housekeeping Gang');
      await attDialog.getByLabel('Workers present').fill('5');
      await attDialog.getByLabel('Total hours').fill('40');
      await expect(attDialog.getByRole('checkbox', { name: 'Billable to client' })).not.toBeChecked();
      await attDialog.getByRole('button', { name: 'Save attendance' }).click();
      await expect(attSection.getByText('NB Site Housekeeping Gang')).toBeVisible();

      // 6b. Record BOTH a Billable and Non-billable Material Issue via UI
      const matSection = appPage.getByRole('region', { name: 'Materials' });
      await matSection.getByRole('button', { name: 'Issue material' }).click();
      let matDialog = appPage.getByRole('dialog');
      await matDialog.getByLabel('Site').click();
      await appPage.getByRole('option', { name: /S1 · Pier P1/ }).click();
      await matDialog.getByLabel('Material').click();
      await appPage.getByRole('option', { name: /OPC 53 Cement/ }).click();
      await matDialog.getByLabel('Quantity issued').fill('5');
      await matDialog.getByLabel('Activity').fill('NB Plinth Rectification');
      await expect(matDialog.getByRole('checkbox', { name: 'Billable to client' })).not.toBeChecked();
      await matDialog.getByRole('button', { name: 'Save issue' }).click();
      await expect(matSection.getByText('NB Plinth Rectification')).toBeVisible();

      await matSection.getByRole('button', { name: 'Issue material' }).click();
      matDialog = appPage.getByRole('dialog');
      await matDialog.getByLabel('Site').click();
      await appPage.getByRole('option', { name: /S1 · Pier P1/ }).click();
      await matDialog.getByLabel('Material').click();
      await appPage.getByRole('option', { name: /OPC 53 Cement/ }).click();
      await matDialog.getByLabel('Quantity issued').fill('10');
      await matDialog.getByLabel('Activity').fill('Billable Ramp Concrete');
      await matDialog.getByRole('checkbox', { name: 'Billable to client' }).check();
      await matDialog.getByRole('button', { name: 'Save issue' }).click();
      await expect(matSection.getByText('Billable Ramp Concrete')).toBeVisible();

      // 6c. Record Non-billable + Billable + Reclassify Equipment Hires via UI
      const equipSection = appPage.getByRole('region', { name: 'Equipment hire' });
      await equipSection.getByRole('button', { name: 'Record hire' }).click();
      let equipDialog = appPage.getByRole('dialog');
      await equipDialog.getByLabel('Equipment').fill('NB Sump Dewatering Pump');
      await equipDialog.getByLabel('Site').click();
      await appPage.getByRole('option', { name: /S1 · Pier P1/ }).click();
      await equipDialog.getByLabel('Rate (₹)').fill('1000');
      await equipDialog.getByLabel('Duration (days)').fill('2');
      await equipDialog.getByLabel('Reference').fill('LOG-NB-EQ');
      await expect(equipDialog.getByRole('checkbox', { name: 'Billable to client' })).not.toBeChecked();
      await equipDialog.getByRole('button', { name: 'Save hire' }).click();
      await expect(equipSection.getByText('NB Sump Dewatering Pump')).toBeVisible();

      await equipSection.getByRole('button', { name: 'Record hire' }).click();
      equipDialog = appPage.getByRole('dialog');
      await equipDialog.getByLabel('Equipment').fill('Billable Tower Crane');
      await equipDialog.getByLabel('Site').click();
      await appPage.getByRole('option', { name: /S1 · Pier P1/ }).click();
      await equipDialog.getByLabel('Rate (₹)').fill('3000');
      await equipDialog.getByLabel('Duration (days)').fill('2');
      await equipDialog.getByLabel('Reference').fill('LOG-B-EQ');
      await equipDialog.getByRole('checkbox', { name: 'Billable to client' }).check();
      await equipDialog.getByRole('button', { name: 'Save hire' }).click();
      await expect(equipSection.getByText('Billable Tower Crane')).toBeVisible();

      // Fetch updated project details to get IDs of newly created material issue & equipment hire for API negative checks later
      const freshProjRes = await ownerApi.get(`/api/c/${company.id}/projects/${project.id}`);
      expect(freshProjRes.status()).toBe(200);
      const freshProject = (await freshProjRes.json()) as ProjectDetail;
      const nbMaterialIssue = freshProject.materialMovements!.find(
        (m) => m.kind === 'issue' && m.activity === 'NB Plinth Rectification',
      )!;
      const nbEquipmentHire = freshProject.equipmentHires!.find(
        (h) => h.equipment === 'NB Sump Dewatering Pump',
      )!;

      // 6d. Verify Agreed-rate billing selection screen excludes NB Site Rework Masonry
      const agreedSection = appPage.getByRole('region', { name: 'Agreed-rate schedules & billing' });
      // Default tab ('All entries') shows NB entry as disabled checkbox
      await expect(
        agreedSection.getByRole('checkbox', { name: /unavailable for billing/i }),
      ).toBeDisabled();
      // Switching to "Ready to bill" billing selection hides NB entry completely!
      await agreedSection.getByRole('tab', { name: /Ready to bill/ }).click();
      await expect(agreedSection.getByText('Billable Pier Cap Pour')).toBeVisible();
      await expect(agreedSection.getByText('NB Site Rework Masonry')).toHaveCount(0);

      // Select billable work entry & verify billing dialog contains ONLY billable entry
      await agreedSection
        .getByRole('checkbox', { name: /Select Pier Concrete Work \(4 Cum\)/ })
        .check();
      await agreedSection.getByRole('button', { name: 'Create agreed-rate invoice' }).click();
      const agreedDlg = appPage.getByRole('dialog');
      await expect(agreedDlg.getByText('Billable Pier Cap Pour')).toBeVisible();
      await expect(agreedDlg.getByText('NB Site Rework Masonry')).toHaveCount(0);
      await agreedDlg.getByRole('button', { name: 'Cancel' }).click();

      // Non-billable tab shows NB entry read-only with zero row checkboxes
      await agreedSection.getByRole('tab', { name: /Non-billable/ }).click();
      await expect(agreedSection.getByText('NB Site Rework Masonry')).toBeVisible();
      await expect(agreedSection.getByRole('checkbox')).toHaveCount(0);

      // 6e. Verify Read-only "Non-billable costs and activities" section on Project page
      const nbAuditSection = appPage.getByRole('region', {
        name: 'Non-billable costs and activities',
      });
      await expect(nbAuditSection.getByText('NB Site Rework Masonry')).toBeVisible();
      await expect(nbAuditSection.getByText('NB Site Housekeeping Gang')).toBeVisible();
      await expect(nbAuditSection.getByText('NB Plinth Rectification')).toBeVisible();
      await expect(nbAuditSection.getByText('NB Sump Dewatering Pump')).toBeVisible();
      await expect(nbAuditSection.getByRole('checkbox')).toHaveCount(0);
      await expect(nbAuditSection.getByRole('button')).toHaveCount(0);

      // 6f. Verify F5.09 Profitability & Cost tracking still count all posted non-billable direct costs!
      // Posted direct costs =
      // BillableExp(5000) + ReclassifyExp(2500) + NBExp(3000) + NBClaim(2000) + NBPetty(800) + NBBill(4000)
      // + MatIssues (5*400=2000 + 10*400=4000 = 6000) + EquipHires (1000*2=2000 + 3000*2=6000 = 8000)
      // Total = 31,300 -> formatted ₹31,300.00
      const costSection = appPage.getByRole('region', { name: 'Project cost tracking' });
      await expect(costSection).toContainText('Total actual cost');
      await expect(costSection).toContainText('₹31,300.00');
      await expect(
        costSection.getByRole('table', { name: 'Costs by category' }).getByRole('row', { name: /^Total / }),
      ).toContainText('₹31,300.00');
      const profitSection = appPage.getByRole('region', { name: 'Project profitability' });
      await expect(
        profitSection.getByRole('row', { name: /^Direct costs/ }),
      ).toContainText('₹31,300.00');

      // 7. Navigate to Billable Costs page & verify EVERY non-billable cost NEVER appears in any billing selection screen
      await appPage.goto(`/c/${company.id}/billable-costs`);
      await expect(appPage.getByRole('heading', { level: 1, name: 'Billable costs' })).toBeVisible();

      const nonBillableDescriptions = [
        'NB Safety Helmet Stock',
        'NB Internal Audit Travel',
        'NB Crew Drinking Water',
        'NB Formwork Rework Bill',
        'NB Plinth Rectification',
        'NB Sump Dewatering Pump',
      ];

      // Billable cost list tab: Billable controls ARE visible; NONE of the non-billable costs appear
      await expect(appPage.getByText('Billable Core Soil Testing')).toBeVisible();
      await expect(appPage.getByText('Reclassify Internal Survey Fee')).toBeVisible();
      await expect(appPage.getByText('Billable Ramp Concrete')).toBeVisible();
      await expect(appPage.getByText('Billable Tower Crane')).toBeVisible();
      for (const desc of nonBillableDescriptions) {
        await expect(appPage.getByText(desc)).toHaveCount(0);
      }

      // Reclassify "Reclassify Internal Survey Fee" from Billable -> Non-billable via UI
      await appPage
        .getByRole('button', { name: `Classify ${reclassifyExp.expenseNumber}` })
        .click();
      const classifyDlg = appPage.getByRole('dialog');
      await classifyDlg.getByLabel('Billable status').click();
      await appPage.getByRole('option', { name: 'Non-billable', exact: true }).click();
      await classifyDlg.getByRole('button', { name: 'Save classification' }).click();
      await expect(appPage.getByText('Reclassify Internal Survey Fee')).toHaveCount(0);

      // Ready to bill tab: NONE of the non-billable or reclassified items appear
      await appPage.getByRole('tab', { name: /Ready to bill/ }).click();
      await expect(appPage.getByText('Billable Core Soil Testing')).toBeVisible();
      for (const desc of [...nonBillableDescriptions, 'Reclassify Internal Survey Fee']) {
        await expect(appPage.getByText(desc)).toHaveCount(0);
      }

      // Open Cost-plus / Exact-cost Billing Selection Dialog: verify non-billable items NEVER appear inside it
      await appPage
        .getByRole('checkbox', { name: `Select ${billableExp.expenseNumber}` })
        .check();
      await appPage.getByRole('button', { name: /Bill cost-plus|Bill at exact cost/ }).click();
      const billingDlg = appPage.getByRole('dialog');
      await expect(billingDlg.getByText('Billable Core Soil Testing')).toBeVisible();
      for (const desc of [...nonBillableDescriptions, 'Reclassify Internal Survey Fee']) {
        await expect(billingDlg.getByText(desc)).toHaveCount(0);
      }
      await billingDlg.getByRole('button', { name: 'Cancel' }).click();

      // Pending review tab retains exact expected empty state text (F4.11 compatibility)
      await appPage.getByRole('tab', { name: /Pending review/ }).click();
      await expect(
        appPage.getByText('No expenses or claims pending billability review.'),
      ).toBeVisible();

      // 8. API Negative Assertions: billing endpoints explicitly reject EVERY non-billable cost & work entry
      const nbRefs = [
        { sourceType: 'expense', sourceId: nbExp.id },
        { sourceType: 'expense', sourceId: reclassifyExp.id },
        { sourceType: 'claim', sourceId: nbClaim.id },
        { sourceType: 'petty_cash', sourceId: nbPettyEntry.id },
        { sourceType: 'bill_line', sourceId: nbBillLine.id },
        { sourceType: 'material_issue', sourceId: nbMaterialIssue.id },
        { sourceType: 'equipment_hire', sourceId: nbEquipmentHire.id },
      ];
      for (const ref of nbRefs) {
        const res = await accountantApi.post(`/api/c/${company.id}/billable-costs/exact-cost-invoice`, {
          data: {
            items: [ref],
            projectId: project.id,
            invoiceDate: today,
            dueDate: today,
            placeOfSupply: '27',
            incomeLedgerId: contractIncomeLedger.id,
            taxRate: 18,
            narration: 'Should be rejected',
          },
        });
        expect(res.status(), `Expected 400 for exact-cost ${ref.sourceType}`).toBe(400);
        expect((await res.text()).toLowerCase()).toContain('non-billable');
      }

      const cpRejectRes = await accountantApi.post(
        `/api/c/${company.id}/billable-costs/cost-plus-invoice`,
        {
          data: {
            items: [{ sourceType: 'equipment_hire', sourceId: nbEquipmentHire.id }],
            projectId: project.id,
            invoiceDate: today,
            dueDate: today,
            placeOfSupply: '27',
            incomeLedgerId: contractIncomeLedger.id,
            taxRate: 18,
            billingMarkupType: 'percent',
            billingMarkupRateBp: 1000,
            billingMarkupFixedPaise: 0,
            narration: 'Should be rejected',
          },
        },
      );
      expect(cpRejectRes.status(), await cpRejectRes.text()).toBe(400);
      expect((await cpRejectRes.text()).toLowerCase()).toContain('non-billable');

      const arRejectRes = await accountantApi.post(
        `/api/c/${company.id}/projects/${project.id}/agreed-rate-invoices`,
        {
          data: {
            workEntryIds: [nbWorkEntry.id],
            incomeLedgerId: contractIncomeLedger.id,
            taxRate: 18,
            invoiceDate: today,
            dueDate: today,
            placeOfSupply: '27',
            narration: 'Should be rejected',
          },
        },
      );
      expect(arRejectRes.status(), await arRejectRes.text()).toBe(400);
      expect((await arRejectRes.text()).toLowerCase()).toContain('non-billable');
    } finally {
      await ownerApi.dispose();
      await accountantApi.dispose();
      await approverApi.dispose();
    }
  });
});
