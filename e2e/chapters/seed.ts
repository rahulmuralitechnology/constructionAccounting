import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BankAccount,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';

export async function loginApi(
  playwright: PlaywrightWorkerArgs['playwright'],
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

export async function openRoute(page: Page, route: string): Promise<void> {
  await page.goto(route);
}

export interface SeededCompanyFixtures {
  owner: TestUser;
  accountant: TestUser;
  ownerApi: APIRequestContext;
  acctApi: APIRequestContext;
  company: Company;
  ledgers: Ledger[];
  bank: BankAccount;
  cashLedger: Ledger;
  otherIncome: Ledger;
  materialPurchases: Ledger;
  contractBilling: Ledger;
  tradePayables: Ledger;
  tradeReceivables: Ledger;
  inputGst: Ledger;
  outputGst: Ledger;
  tdsPayable: Ledger;
  retentionPayable: Ledger;
  retentionReceivable: Ledger;
  officeExpense: Ledger;
  travelExpense: Ledger;
  supplier: Party;
  client: Party;
  subcontractor: Party;
  employee: Party;
  project: Project;
}

export async function seedCompanyFixtures(
  playwright: PlaywrightWorkerArgs['playwright'],
  label: string,
): Promise<SeededCompanyFixtures> {
  const tag = label.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || 'ch';
  const owner = createUser(`${tag}-own`, { owner: true });
  const accountant = createUser(`${tag}-act`);

  const ownerApi = await loginApi(playwright, owner);
  const company = await createCompanyViaApi(ownerApi, label);
  grantCompany(accountant.email, company.code, 'accountant');
  const acctApi = await loginApi(playwright, accountant);

  const ledgersRes = await ownerApi.get(`/api/c/${company.id}/ledgers?balances=false`);
  expect(ledgersRes.ok(), await ledgersRes.text()).toBe(true);
  const ledgers = (await ledgersRes.json()) as Ledger[];

  const byName = (name: string, fallbackNature?: Ledger['nature']) =>
    ledgers.find((l) => l.name === name) ??
    (fallbackNature ? ledgers.find((l) => l.nature === fallbackNature)! : ledgers[0]!);

  const otherIncome = byName('Other Income', 'income');
  const materialPurchases = byName('Material Purchases', 'expense');
  const contractBilling = byName('Contract Billing', 'income');
  const tradePayables = byName('Trade Payables', 'liability');
  const tradeReceivables = byName('Trade Receivables', 'asset');
  const inputGst = byName('Input GST (Claimable)', 'asset');
  const outputGst = byName('Output GST Payable', 'liability');
  const tdsPayable = byName('TDS Payable', 'liability');
  const retentionPayable = byName('Retention Payable', 'liability');
  const retentionReceivable = byName('Retention Receivable', 'asset');
  const officeExpense = byName('Office Expenses', 'expense');
  const travelExpense = byName('Travel & Conveyance', 'expense');
  const cashLedger = byName('Cash in Hand', 'asset');

  const bankRes = await ownerApi.post(`/api/c/${company.id}/bank-accounts`, {
    data: {
      accountType: 'bank',
      name: `HDFC Main ${randomDigits(3)}`,
      bankName: 'HDFC Bank',
      accountNumber: `5020${randomDigits(8)}`,
      ifsc: 'HDFC0000123',
      openingBalancePaise: 25_00_000_00,
      openingContraLedgerId: otherIncome.id,
    },
  });
  expect(bankRes.status(), await bankRes.text()).toBe(201);
  const bank = (await bankRes.json()) as BankAccount;

  const supRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'supplier',
      code: `SUP-${randomDigits(4)}`,
      name: `Deccan Cement ${randomDigits(3)}`,
      stateCode: '27',
    },
  });
  expect(supRes.status(), await supRes.text()).toBe(201);
  const supplier = (await supRes.json()) as Party;

  const cliRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'customer',
      code: `CLI-${randomDigits(4)}`,
      name: `Sahyadri Infra ${randomDigits(3)}`,
      stateCode: '27',
    },
  });
  expect(cliRes.status(), await cliRes.text()).toBe(201);
  const client = (await cliRes.json()) as Party;

  const subRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'subcontractor',
      code: `SUB-${randomDigits(4)}`,
      name: `Kaveri Works ${randomDigits(3)}`,
      stateCode: '27',
    },
  });
  expect(subRes.status(), await subRes.text()).toBe(201);
  const subcontractor = (await subRes.json()) as Party;

  const empRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'employee',
      code: `EMP-${randomDigits(4)}`,
      name: `Arjun Nair ${randomDigits(3)}`,
      stateCode: '27',
    },
  });
  expect(empRes.status(), await empRes.text()).toBe(201);
  const employee = (await empRes.json()) as Party;

  const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
    data: {
      code: `PRJ-${randomDigits(4)}`,
      name: `Metro Residency ${randomDigits(3)}`,
      clientId: client.id,
      location: 'Kochi',
      contractValuePaise: 50_00_000_00,
      status: 'active',
      startDate: todayInIndia(),
    },
  });
  expect(projRes.status(), await projRes.text()).toBe(201);
  const project = (await projRes.json()) as Project;

  return {
    owner,
    accountant,
    ownerApi,
    acctApi,
    company,
    ledgers,
    bank,
    cashLedger,
    otherIncome,
    materialPurchases,
    contractBilling,
    tradePayables,
    tradeReceivables,
    inputGst,
    outputGst,
    tdsPayable,
    retentionPayable,
    retentionReceivable,
    officeExpense,
    travelExpense,
    supplier,
    client,
    subcontractor,
    employee,
    project,
  };
}

export async function createAndPostBillViaApi(
  fx: SeededCompanyFixtures,
  opts: {
    partyId?: string;
    ratePaise?: number;
    taxRate?: number;
    projectId?: string | null;
    billableStatus?: 'non_billable' | 'billable';
    clientId?: string | null;
    tdsSection?: string | null;
    tdsRateBp?: number;
  } = {},
): Promise<Bill> {
  const taxRate = opts.taxRate ?? 0;
  const res = await fx.acctApi.post(`/api/c/${fx.company.id}/bills`, {
    data: {
      partyId: opts.partyId ?? fx.supplier.id,
      supplierInvoiceNumber: `PB-${randomDigits(5)}`,
      invoiceDate: todayInIndia(),
      dueDate: todayInIndia(),
      placeOfSupply: '27',
      supplierGstin: '',
      inputTaxEligible: true,
      narration: 'Construction supply bill',
      ...(opts.tdsSection ? { tdsSection: opts.tdsSection, tdsRateBp: opts.tdsRateBp ?? 100 } : {}),
      lines: [
        {
          description: 'Site materials',
          ledgerId: fx.materialPurchases.id,
          quantityMilli: 1000,
          ratePaise: opts.ratePaise ?? 100_000,
          taxRate,
          projectId: opts.projectId ?? null,
          ...(opts.billableStatus ? { billableStatus: opts.billableStatus } : {}),
          ...(opts.clientId !== undefined
            ? { clientId: opts.clientId }
            : opts.billableStatus === 'billable'
              ? { clientId: fx.client.id }
              : {}),
        },
      ],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const bill = (await res.json()) as Bill;
  const subRes = await fx.acctApi.post(`/api/c/${fx.company.id}/bills/${bill.id}/submit`);
  expect(subRes.status(), await subRes.text()).toBe(200);
  const sub = (await subRes.json()) as Bill;
  if (sub.approval) {
    const appRes = await fx.ownerApi.post(
      `/api/c/${fx.company.id}/approvals/${sub.approval.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(appRes.status(), await appRes.text()).toBe(200);
  }
  const postRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/bills/${bill.id}/post`, {
    data: {
      payableLedgerId: fx.tradePayables.id,
      taxLedgerId: taxRate > 0 ? fx.inputGst.id : null,
      tdsLedgerId: opts.tdsSection ? fx.tdsPayable.id : null,
    },
  });
  expect(postRes.status(), await postRes.text()).toBe(200);
  return (await postRes.json()) as Bill;
}

export async function createAndPostInvoiceViaApi(
  fx: SeededCompanyFixtures,
  opts: {
    partyId?: string;
    ratePaise?: number;
    taxRate?: number;
    retentionRateBp?: number;
    projectId?: string | null;
  } = {},
): Promise<Invoice> {
  const taxRate = opts.taxRate ?? 0;
  const retBp = opts.retentionRateBp ?? 0;
  const res = await fx.acctApi.post(`/api/c/${fx.company.id}/invoices`, {
    data: {
      partyId: opts.partyId ?? fx.client.id,
      invoiceDate: todayInIndia(),
      dueDate: todayInIndia(),
      projectId: opts.projectId ?? fx.project.id,
      siteId: null,
      customerGstin: '',
      placeOfSupply: '27',
      narration: 'Construction milestone invoice',
      retentionRateBp: retBp,
      ...(retBp > 0 ? { retentionReleaseDate: todayInIndia() } : {}),
      lines: [
        {
          description: 'Civil structure work',
          ledgerId: fx.contractBilling.id,
          quantityMilli: 1000,
          ratePaise: opts.ratePaise ?? 200_000,
          taxRate,
        },
      ],
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const inv = (await res.json()) as Invoice;
  const subRes = await fx.acctApi.post(`/api/c/${fx.company.id}/invoices/${inv.id}/submit`);
  expect(subRes.status(), await subRes.text()).toBe(200);
  const sub = (await subRes.json()) as Invoice;
  if (sub.approval) {
    const appRes = await fx.ownerApi.post(
      `/api/c/${fx.company.id}/approvals/${sub.approval.id}/decisions`,
      { data: { decision: 'approve', comment: 'Approved' } },
    );
    expect(appRes.status(), await appRes.text()).toBe(200);
  }
  const postRes = await fx.ownerApi.post(`/api/c/${fx.company.id}/invoices/${inv.id}/post`, {
    data: {
      receivableLedgerId: fx.tradeReceivables.id,
      taxLedgerId: taxRate > 0 ? fx.outputGst.id : null,
      retentionLedgerId: retBp > 0 ? fx.retentionReceivable.id : null,
    },
  });
  expect(postRes.status(), await postRes.text()).toBe(200);
  return (await postRes.json()) as Invoice;
}
