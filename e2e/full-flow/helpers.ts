import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';
import {
  EMPTY_PARTY,
  todayInIndia,
  type BankAccount,
  type Company,
  type Ledger,
  type Party,
  type Project,
} from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, randomDigits } from '../support/companies';
import { DEPLOY_URL, type TestUser } from '../support/deployment';

export type CaseKind = 'POSITIVE' | 'NEGATIVE' | 'EDGE';

export async function caseStep(
  kind: CaseKind,
  title: string,
  fn: () => Promise<void>,
): Promise<void> {
  await test.step(`[${kind}] ${title}`, fn);
}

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

export function totpCode(secret: string, stepOffset = 0): string {
  return new TOTP({ secret: Secret.fromBase32(secret) }).generate({
    timestamp: Date.now() + stepOffset * 30_000,
  });
}

export function wrongTotpCode(secret: string): string {
  const valid = new Set([-1, 0, 1].map((offset) => totpCode(secret, offset)));
  for (let candidate = 0; ; candidate += 1) {
    const code = String(candidate).padStart(6, '0');
    if (!valid.has(code)) return code;
  }
}

export async function fillDate(
  scope: Page | Locator,
  page: Page,
  label: string | RegExp,
  iso: string,
): Promise<void> {
  const [year, month, day] = iso.split('-');
  await scope.getByRole('group', { name: label }).getByRole('spinbutton').first().click();
  await page.keyboard.type(`${day}${month}${year}`);
}

export function toDmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export async function selectMuiOption(
  page: Page,
  combobox: Locator,
  option: string | RegExp,
): Promise<void> {
  await combobox.click();
  await page.getByRole('option', { name: option }).first().click();
}

export const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

export const MINIMAL_PDF_BUFFER = Buffer.from(
  '%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n',
  'utf8',
);

export async function expectDeleteBlocked(
  api: APIRequestContext,
  url: string,
  allowedStatuses: number[] = [400, 409, 422, 423],
): Promise<void> {
  const res = await api.delete(url);
  expect(
    allowedStatuses,
    `Expected DELETE ${url} to be blocked with one of ${allowedStatuses.join(', ')}, got ${res.status()}: ${await res.text()}`,
  ).toContain(res.status());
}

export async function expectOkJson<T>(
  promise: Promise<{
    ok(): boolean;
    status(): number;
    text(): Promise<string>;
    json(): Promise<unknown>;
  }>,
  label = 'API request',
): Promise<T> {
  const res = await promise;
  expect(res.ok(), `${label} failed (${res.status()}): ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

export interface SeededWorkspace {
  company: Company;
  ledgers: Ledger[];
  bank: BankAccount;
  cashLedger: Ledger;
  otherIncome: Ledger;
  materialPurchases: Ledger;
  contractBilling: Ledger;
  tradePayables: Ledger;
  tradeReceivables: Ledger;
  retentionPayable: Ledger;
  retentionReceivable: Ledger;
  officeExpense: Ledger;
  travelExpense: Ledger;
  employeeAdvanceLedger: Ledger;
  reimbursementPayableLedger: Ledger;
  supplier: Party;
  client: Party;
  subcontractor: Party;
  labourContractor: Party;
  employee: Party;
  project: Project;
}

export async function seedFullWorkspace(
  ownerApi: APIRequestContext,
  label: string,
): Promise<SeededWorkspace> {
  const company = await createCompanyViaApi(ownerApi, label);
  const ledgersRes = await ownerApi.get(`/api/c/${company.id}/ledgers?balances=false`);
  expect(ledgersRes.ok(), await ledgersRes.text()).toBe(true);
  const ledgers = (await ledgersRes.json()) as Ledger[];

  const byName = (name: string, fallbackNature?: Ledger['nature']) =>
    ledgers.find((l) => l.name.toLowerCase() === name.toLowerCase()) ??
    (fallbackNature ? ledgers.find((l) => l.nature === fallbackNature)! : ledgers[0]!);

  const otherIncome = byName('Other Income', 'income');
  const materialPurchases = byName('Material Purchases', 'expense');
  const contractBilling = byName('Contract Billing', 'income');
  const tradePayables = byName('Trade Payables', 'liability');
  const tradeReceivables = byName('Trade Receivables', 'asset');
  const retentionPayable = byName('Retention Payable', 'liability');
  const retentionReceivable = byName('Retention Receivable', 'asset');
  const officeExpense = byName('Office Expenses', 'expense');
  const travelExpense = byName('Travel & Conveyance', 'expense');
  const cashLedger = byName('Cash in Hand', 'asset');

  const ensureNamedLedger = async (name: string, nature: Ledger['nature']) => {
    const existing = ledgers.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    const res = await ownerApi.post(`/api/c/${company.id}/ledgers`, {
      data: { name, nature },
    });
    expect(res.status(), await res.text()).toBe(201);
    const created = (await res.json()) as Ledger;
    ledgers.push(created);
    return created;
  };

  const employeeAdvanceLedger = await ensureNamedLedger('Employee Advances', 'asset');
  const reimbursementPayableLedger = await ensureNamedLedger(
    'Employee Reimbursements Payable',
    'liability',
  );

  const bankRes = await ownerApi.post(`/api/c/${company.id}/bank-accounts`, {
    data: {
      accountType: 'bank',
      name: `HDFC Main ${randomDigits(3)}`,
      bankName: 'HDFC Bank',
      accountNumber: `5020${randomDigits(8)}`,
      ifsc: 'HDFC0000123',
      openingBalancePaise: 50_00_000_00,
      openingContraLedgerId: otherIncome.id,
    },
  });
  expect(bankRes.status(), await bankRes.text()).toBe(201);
  const bank = (await bankRes.json()) as BankAccount;

  const tag = label.replace(/[^a-zA-Z0-9]/g, '');

  const createParty = async (type: Party['type'], name: string, extra: Partial<Party> = {}) => {
    const res = await ownerApi.post(`/api/c/${company.id}/parties`, {
      data: {
        ...EMPTY_PARTY,
        type,
        name: `${tag} ${name} ${randomDigits(4)}`,
        stateCode: '27',
        paymentTermsDays: 15,
        allowDuplicate: true,
        ...extra,
      },
    });
    expect(res.status(), await res.text()).toBe(201);
    return (await res.json()) as Party;
  };

  const supplier = await createParty('supplier', 'Cement Traders');
  const client = await createParty('customer', 'Infra Developers', {
    email: `client-${randomDigits(5)}@example.com`,
  });
  const subcontractor = await createParty('subcontractor', 'Earthworks Corp');
  const labourContractor = await createParty('labour_contractor', 'Masonry Gang');
  const employee = await createParty('employee', 'Site Engineer');

  const projRes = await ownerApi.post(`/api/c/${company.id}/projects`, {
    data: {
      code: `PRJ-${randomDigits(4)}`,
      name: `Metro Residency ${randomDigits(3)}`,
      clientId: client.id,
      location: 'Pune',
      contractValuePaise: 50_00_000_00,
      budgetByCategory: {
        material: 10_00_000_00,
        labour: 8_00_000_00,
        subcontractor: 5_00_000_00,
        equipment: 4_00_000_00,
        travel: 1_00_000_00,
        other: 1_00_000_00,
      },
      status: 'active',
      startDate: todayInIndia(),
    },
  });
  expect(projRes.status(), await projRes.text()).toBe(201);
  const project = (await projRes.json()) as Project;

  return {
    company,
    ledgers,
    bank,
    cashLedger,
    otherIncome,
    materialPurchases,
    contractBilling,
    tradePayables,
    tradeReceivables,
    retentionPayable,
    retentionReceivable,
    officeExpense,
    travelExpense,
    employeeAdvanceLedger,
    reimbursementPayableLedger,
    supplier,
    client,
    subcontractor,
    labourContractor,
    employee,
    project,
  };
}
