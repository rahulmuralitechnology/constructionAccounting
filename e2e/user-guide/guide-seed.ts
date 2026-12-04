import type { APIRequestContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  EMPTY_COMPANY,
  EMPTY_PARTY,
  gstinCheckCharacter,
  todayInIndia,
  type BankAccount,
  type Bill,
  type Company,
  type Invoice,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { grantCompany, randomDigits } from '../support/companies';
import { compose, DEPLOY_URL, type TestUser } from '../support/deployment';
import { signInUi } from '../support/ui';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const randLetters = (n: number) =>
  Array.from({ length: n }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');

export function uniqueGstin(stateCode = '27'): { pan: string; gstin: string } {
  const pan = `${randLetters(3)}C${randLetters(1)}${randomDigits(4)}${randLetters(1)}`;
  const first14 = `${stateCode}${pan}1Z`;
  return { pan, gstin: first14 + gstinCheckCharacter(first14) };
}

export function createGuideUser(
  slug: string,
  displayName: string,
  options: { owner?: boolean } = {},
): TestUser {
  const unique = `${Date.now().toString().slice(-5)}${Math.random().toString(36).slice(2, 5)}`;
  const user: TestUser = {
    email: `${slug}.${unique}@kaveriinfra.in`,
    password: 'Kaveri@2026#Secure',
    displayName,
  };
  compose(
    [
      'exec',
      '-T',
      'api',
      'node',
      'dist/cli.js',
      'create-user',
      '--email',
      user.email,
      '--name',
      user.displayName,
      '--password-stdin',
      ...(options.owner ? ['--owner'] : []),
    ],
    user.password,
  );
  return user;
}

export async function loginGuideApi(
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

export async function quickSignIn(page: Page, user: TestUser): Promise<void> {
  await page.goto('/');
  await signInUi(page, user);
}

export async function openGuideRoute(page: Page, route: string): Promise<void> {
  await page.goto(route);
}

export async function createGuideCompany(
  ownerApi: APIRequestContext,
  opts: {
    codePrefix?: string;
    legalName?: string;
    city?: string;
    stateCode?: string;
    pincode?: string;
  } = {},
): Promise<Company> {
  const stateCode = opts.stateCode ?? '27';
  const { pan, gstin } = uniqueGstin(stateCode);
  const code = `${opts.codePrefix ?? 'KIP'}${randomDigits(4)}`;
  const response = await ownerApi.post(`${DEPLOY_URL}/api/companies`, {
    data: {
      ...EMPTY_COMPANY,
      code,
      legalName: opts.legalName ?? 'Kaveri InfraBuild Projects Pvt. Ltd.',
      tradeName: 'Kaveri InfraBuild',
      addressLine1: '402, Trade Centre, Bandra Kurla Complex',
      addressLine2: 'Bandra East',
      city: opts.city ?? 'Mumbai',
      stateCode,
      pincode: opts.pincode ?? '400051',
      pan,
      gstin,
      contactName: 'Rajesh Kulkarni',
      contactEmail: 'accounts@kaveriinfra.in',
      contactPhone: '9820112233',
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as Company;
}

export interface GuideCompanyFixtures {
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

export async function seedGuideFixtures(
  playwright: PlaywrightWorkerArgs['playwright'],
  tag: string,
  opts: { companyName?: string } = {},
): Promise<GuideCompanyFixtures> {
  const cleanTag = tag.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'guide';
  const owner = createGuideUser(`${cleanTag}.owner`, 'Rajesh Kulkarni', { owner: true });
  const accountant = createGuideUser(`${cleanTag}.acct`, 'Priya Deshmukh');

  const ownerApi = await loginGuideApi(playwright, owner);
  const company = await createGuideCompany(ownerApi, {
    legalName: opts.companyName ?? 'Kaveri InfraBuild Projects Pvt. Ltd.',
  });
  grantCompany(accountant.email, company.code, 'accountant');
  const acctApi = await loginGuideApi(playwright, accountant);

  const ledgersRes = await ownerApi.get(`/api/c/${company.id}/ledgers?balances=false`);
  expect(ledgersRes.ok(), await ledgersRes.text()).toBe(true);
  const ledgers = (await ledgersRes.json()) as Ledger[];

  const byName = (name: string, fallbackNature: Ledger['nature']): Ledger => {
    const exact = ledgers.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (exact) return exact;
    const partial = ledgers.find((l) => l.nature === fallbackNature);
    if (!partial) throw new Error(`Missing ledger ${name} (${fallbackNature})`);
    return partial;
  };

  const otherIncome = byName('Other Income', 'income');
  const materialPurchases = byName('Materials Consumed', 'expense');
  const contractBilling = byName('Contract Revenue', 'income');
  const tradePayables = byName('Sundry Creditors', 'liability');
  const tradeReceivables = byName('Sundry Debtors', 'asset');
  const inputGst = byName('Input GST (Claimable)', 'asset');
  const outputGst = byName('Output GST (Collected)', 'liability');
  const tdsPayable = byName('TDS Payable', 'liability');
  const retentionPayable = byName('Retention Payable', 'liability');
  const retentionReceivable = byName('Retention Receivable', 'asset');
  const officeExpense = byName('Office Expenses', 'expense');
  const travelExpense = byName('Travel & Conveyance', 'expense');
  const cashLedger = byName('Cash in Hand', 'asset');

  const bankRes = await ownerApi.post(`/api/c/${company.id}/bank-accounts`, {
    data: {
      accountType: 'bank',
      name: 'HDFC Current Account — BKC',
      bankName: 'HDFC Bank',
      accountNumber: `5020${randomDigits(8)}`,
      ifsc: 'HDFC0000240',
      openingBalancePaise: 25_00_000_00,
      openingContraLedgerId: otherIncome.id,
    },
  });
  expect(bankRes.status(), await bankRes.text()).toBe(201);
  const bank = (await bankRes.json()) as BankAccount;

  const supTax = uniqueGstin('27');
  const supRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'supplier',
      code: 'SUP-ULT01',
      name: 'Ultratech ReadyMix & Cement Agencies',
      contactName: 'Ramesh Shetty',
      phone: '9820145210',
      email: 'billing@ultratechagencies.in',
      stateCode: '27',
      pan: supTax.pan,
      gstin: supTax.gstin,
      paymentTermsDays: 30,
      defaultTdsSection: '194C',
    },
  });
  expect(supRes.status(), await supRes.text()).toBe(201);
  const supplier = (await supRes.json()) as Party;

  const cliTax = uniqueGstin('27');
  const cliRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'customer',
      code: 'CLI-PMR01',
      name: 'Pune Metro Corridor Development Ltd.',
      contactName: 'Ananya Joshi',
      phone: '9822098741',
      email: 'accounts@punemetrocorridor.in',
      stateCode: '27',
      pan: cliTax.pan,
      gstin: cliTax.gstin,
      paymentTermsDays: 15,
    },
  });
  expect(cliRes.status(), await cliRes.text()).toBe(201);
  const client = (await cliRes.json()) as Party;

  const subRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'subcontractor',
      code: 'SUB-SHV01',
      name: 'Shivneri Shuttering & Bar-Bending Works',
      contactName: 'Vikram Pawar',
      phone: '9819088776',
      stateCode: '27',
      paymentTermsDays: 30,
      defaultTdsSection: '194C',
    },
  });
  expect(subRes.status(), await subRes.text()).toBe(201);
  const subcontractor = (await subRes.json()) as Party;

  const empRes = await ownerApi.post(`/api/c/${company.id}/parties`, {
    data: {
      ...EMPTY_PARTY,
      type: 'employee',
      code: 'EMP-101',
      name: 'Arjun Nair',
      contactName: 'Arjun Nair',
      phone: '9819223344',
      email: 'arjun.nair@kaveriinfra.in',
      stateCode: '27',
    },
  });
  expect(empRes.status(), await empRes.text()).toBe(201);
  const employee = (await empRes.json()) as Party;

  const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
    data: {
      code: 'PRJ-BKC-01',
      name: 'BKC Commercial Tower — Phase 2',
      clientId: client.id,
      location: 'Bandra Kurla Complex, Mumbai',
      contractValuePaise: 2_500_000_000,
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      status: 'active',
      budgets: {
        materialsPaise: 1_100_000_000,
        labourPaise: 650_000_000,
        equipmentPaise: 250_000_000,
        subcontractorPaise: 300_000_000,
        overheadPaise: 200_000_000,
      },
      notes: '14-storey RCC commercial frame with podium parking',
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

export async function seedPostedBill(
  fx: GuideCompanyFixtures,
  opts: {
    partyId?: string;
    supplierInvoiceNumber?: string;
    description?: string;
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
      supplierInvoiceNumber: opts.supplierInvoiceNumber ?? `INV/ULT/26-27/${randomDigits(4)}`,
      invoiceDate: todayInIndia(),
      dueDate: todayInIndia(),
      placeOfSupply: '27',
      supplierGstin: '',
      inputTaxEligible: true,
      narration: opts.description ?? 'Ready-Mix Concrete & Cement supply — Tower A',
      ...(opts.tdsSection ? { tdsSection: opts.tdsSection, tdsRateBp: opts.tdsRateBp ?? 100 } : {}),
      lines: [
        {
          description: opts.description ?? 'M30 Ready-Mix Concrete — Podium Slab',
          ledgerId: fx.materialPurchases.id,
          quantityMilli: 1000,
          ratePaise: opts.ratePaise ?? 261_000_00,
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
      { data: { decision: 'approve', comment: 'Verified against weighbridge slip' } },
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

export async function seedPostedInvoice(
  fx: GuideCompanyFixtures,
  opts: {
    partyId?: string;
    description?: string;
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
      narration: opts.description ?? 'Running Account Bill 01 — Plinth & Podium Slabs',
      retentionRateBp: retBp,
      ...(retBp > 0 ? { retentionReleaseDate: todayInIndia() } : {}),
      lines: [
        {
          description: opts.description ?? 'RA Bill 01 — Civil Structure & Slabs',
          ledgerId: fx.contractBilling.id,
          quantityMilli: 1000,
          ratePaise: opts.ratePaise ?? 1_250_000_00,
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
      { data: { decision: 'approve', comment: 'Engineer-certified RA measurements' } },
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
