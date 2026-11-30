import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { request as playwrightRequest } from '@playwright/test';

const EMPTY_COMPANY = {
  code: '',
  legalName: '',
  tradeName: '',
  entityType: 'private_limited',
  addressLine1: '',
  addressLine2: '',
  city: '',
  stateCode: '',
  pincode: '',
  pan: '',
  gstin: '',
  cin: '',
  tan: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  currency: 'INR',
  fyStartMonth: 4,
};

const EMPTY_PARTY = {
  code: '',
  name: '',
  type: 'supplier',
  contactName: '',
  phone: '',
  email: '',
  address: '',
  stateCode: '',
  pincode: '',
  pan: '',
  gstin: '',
  paymentTermsDays: null,
  creditLimitPaise: null,
  gradeId: null,
  defaultTaxCodeId: null,
  defaultTdsSection: null,
};

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
function gstinCheckCharacter(first14) {
  let sum = 0;
  for (let index = 0; index < 14; index++) {
    const product = GSTIN_CHARSET.indexOf(first14[index]) * (index % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARSET[(36 - (sum % 36)) % 36];
}

function loadEnv(envPath = path.resolve('.env')) {
  const raw = readFileSync(envPath, 'utf8');
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    env[key] = val;
  }
  return env;
}

const COMPOSE_FILES = ['-f', 'deploy/docker-compose.yml', '-f', 'deploy/docker-compose.dev.yml'];

function compose(args, input) {
  return execFileSync('docker', ['compose', ...COMPOSE_FILES, ...args], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function cli(args, input) {
  try {
    return {
      ok: true,
      out: compose(['exec', '-T', 'api', 'node', 'dist/cli.js', ...args], input),
    };
  } catch (err) {
    return {
      ok: false,
      out: String(err.stderr || err.stdout || err.message || ''),
    };
  }
}

function makeGstin(stateCode, pan) {
  const first14 = `${stateCode}${pan}1Z`;
  return first14 + gstinCheckCharacter(first14);
}

async function apiJson(ctx, method, url, data) {
  const res =
    method === 'GET'
      ? await ctx.get(url)
      : method === 'POST'
        ? await ctx.post(url, data !== undefined ? { data } : undefined)
        : await ctx.put(url, data !== undefined ? { data } : undefined);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok()) {
    throw new Error(`${method} ${url} failed (${res.status()}): ${typeof json === 'string' ? json : JSON.stringify(json)}`);
  }
  return json;
}

async function ensureCompany(ownerApi, spec) {
  const existing = await apiJson(ownerApi, 'GET', '/api/companies');
  const found = existing.find((c) => c.code === spec.code);
  if (found) return found;
  return apiJson(ownerApi, 'POST', '/api/companies', {
    ...EMPTY_COMPANY,
    ...spec,
  });
}

async function ensureLedger(ownerApi, companyId, name, nature, extra = {}) {
  const list = await apiJson(ownerApi, 'GET', `/api/c/${companyId}/ledgers`);
  const found = list.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  return apiJson(ownerApi, 'POST', `/api/c/${companyId}/ledgers`, {
    name,
    nature,
    ...extra,
  });
}

async function ensureDimension(ownerApi, companyId, kind, code, name) {
  const list = await apiJson(ownerApi, 'GET', `/api/c/${companyId}/dimensions`);
  const found = list.find((d) => d.kind === kind && d.code === code);
  if (found) return found;
  return apiJson(ownerApi, 'POST', `/api/c/${companyId}/dimensions`, { kind, code, name });
}

async function ensureParty(ownerApi, companyId, spec) {
  const list = await apiJson(ownerApi, 'GET', `/api/c/${companyId}/parties`);
  const found = list.find((p) => p.code === spec.code);
  if (found) return found;
  return apiJson(ownerApi, 'POST', `/api/c/${companyId}/parties`, {
    ...EMPTY_PARTY,
    ...spec,
  });
}

async function ensureProject(ownerApi, companyId, spec) {
  const list = await apiJson(ownerApi, 'GET', `/api/c/${companyId}/projects`);
  const found = list.find((p) => p.code === spec.code);
  if (found) return found;
  return apiJson(ownerApi, 'POST', `/api/c/${companyId}/projects`, spec);
}

async function main() {
  const env = loadEnv();
  if (env.DEMO_ENVIRONMENT !== 'staging') {
    throw new Error('Refusing to seed: DEMO_ENVIRONMENT must be "staging".');
  }
  const baseURL = env.DEMO_APP_URL;
  if (!baseURL || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(baseURL)) {
    throw new Error(`Refusing to seed non-local staging URL: ${baseURL}`);
  }

  const users = [
    {
      roleSlug: 'owner',
      email: env.DEMO_OWNER_EMAIL,
      password: env.DEMO_OWNER_PASSWORD,
      name: 'Raghavan Nair (Group Owner)',
      owner: true,
      grants: [],
    },
    {
      roleSlug: 'company-admin',
      email: env.DEMO_COMPANY_ADMIN_EMAIL,
      password: env.DEMO_COMPANY_ADMIN_PASSWORD,
      name: 'Meera Pillai (Company Admin)',
      owner: false,
      grants: [{ company: env.DEMO_PRIMARY_COMPANY_CODE, role: 'company_admin' }],
    },
    {
      roleSlug: 'accountant',
      email: env.DEMO_ACCOUNTANT_EMAIL,
      password: env.DEMO_ACCOUNTANT_PASSWORD,
      name: 'Suresh Varma (Accountant)',
      owner: false,
      grants: [
        { company: env.DEMO_PRIMARY_COMPANY_CODE, role: 'accountant' },
        { company: env.DEMO_SECONDARY_COMPANY_CODE, role: 'accountant' },
      ],
    },
    {
      roleSlug: 'project-manager',
      email: env.DEMO_PROJECT_MANAGER_EMAIL,
      password: env.DEMO_PROJECT_MANAGER_PASSWORD,
      name: 'Karthik Raj (Project Manager)',
      owner: false,
      grants: [{ company: env.DEMO_PRIMARY_COMPANY_CODE, role: 'project_manager' }],
    },
    {
      roleSlug: 'approver',
      email: env.DEMO_APPROVER_EMAIL,
      password: env.DEMO_APPROVER_PASSWORD,
      name: 'Lakshmi Menon (Approver)',
      owner: false,
      grants: [
        { company: env.DEMO_PRIMARY_COMPANY_CODE, role: 'approver', limitPaise: '50000000' },
      ],
    },
    {
      roleSlug: 'cashier',
      email: env.DEMO_CASHIER_EMAIL,
      password: env.DEMO_CASHIER_PASSWORD,
      name: 'Deepak Kumar (Cashier)',
      owner: false,
      grants: [{ company: env.DEMO_PRIMARY_COMPANY_CODE, role: 'cashier' }],
    },
    {
      roleSlug: 'auditor',
      email: env.DEMO_AUDITOR_EMAIL,
      password: env.DEMO_AUDITOR_PASSWORD,
      name: 'Anitha Krishnan (Auditor)',
      owner: false,
      grants: [{ company: env.DEMO_PRIMARY_COMPANY_CODE, role: 'auditor' }],
    },
  ];

  // 1. Create demo users idempotently (owner first so we can sign in and create companies).
  for (const u of users) {
    if (!u.email || !u.password) {
      throw new Error(`Missing email or password in .env for role ${u.roleSlug}`);
    }
    const res = cli(
      [
        'create-user',
        '--email',
        u.email,
        '--name',
        u.name,
        '--password-stdin',
        ...(u.owner ? ['--owner'] : []),
      ],
      u.password,
    );
    if (!res.ok && !res.out.includes('already exists')) {
      throw new Error(`Failed creating ${u.roleSlug}: ${res.out}`);
    }
    console.log(`User ready: ${u.roleSlug} (${u.email})`);
  }

  const loginCtx = async (email, password) => {
    const ctx = await playwrightRequest.newContext({ baseURL, ignoreHTTPSErrors: true });
    await apiJson(ctx, 'POST', '/api/auth/login', { email, password });
    return ctx;
  };

  const ownerApi = await loginCtx(env.DEMO_OWNER_EMAIL, env.DEMO_OWNER_PASSWORD);
  let accountantApi = null;
  let approverApi = null;

  try {
    // 2. Ensure two fake demo companies exist.
    const mipPan = 'AABCM4812K';
    const kcwPan = 'AADCK9134M';
    const mip = await ensureCompany(ownerApi, {
      code: env.DEMO_PRIMARY_COMPANY_CODE,
      legalName: 'Malabar Infra Projects Private Limited',
      pan: mipPan,
      gstin: makeGstin('32', mipPan),
      addressLine1: '42 Marine Drive',
      city: 'Kochi',
      stateCode: '32',
      pincode: '682031',
      contactEmail: 'accounts@malabarinfra-demo.test',
      contactPhone: '0484-2300100',
    });

    const kcw = await ensureCompany(ownerApi, {
      code: env.DEMO_SECONDARY_COMPANY_CODE,
      legalName: 'Kaveri Civil Works Private Limited',
      pan: kcwPan,
      gstin: makeGstin('29', kcwPan),
      addressLine1: '18 Residency Road',
      city: 'Bengaluru',
      stateCode: '29',
      pincode: '560025',
      contactEmail: 'accounts@kavericivil-demo.test',
      contactPhone: '080-4100200',
    });
    console.log(`Companies ready: ${mip.code} (${mip.id}), ${kcw.code} (${kcw.id})`);

    // 3. Grant company memberships for non-owner users.
    for (const u of users) {
      for (const g of u.grants) {
        const args = ['grant-company', '--email', u.email, '--company', g.company, '--role', g.role];
        if (g.limitPaise) args.push('--approval-limit-paise', g.limitPaise);
        const res = cli(args);
        if (!res.ok) throw new Error(`grant-company failed for ${u.roleSlug}: ${res.out}`);
      }
    }
    console.log('Company role grants applied.');
    accountantApi = await loginCtx(env.DEMO_ACCOUNTANT_EMAIL, env.DEMO_ACCOUNTANT_PASSWORD);
    approverApi = await loginCtx(env.DEMO_APPROVER_EMAIL, env.DEMO_APPROVER_PASSWORD);

    // 4. Ensure Financial Year 2026-27 exists in both companies.
    for (const c of [mip, kcw]) {
      const years = await apiJson(ownerApi, 'GET', `/api/c/${c.id}/financial-years`);
      if (!years.some((y) => y.startDate === '2026-04-01')) {
        await apiJson(ownerApi, 'POST', `/api/c/${c.id}/financial-years`, {
          label: 'FY 2026-27',
          startDate: '2026-04-01',
          endDate: '2027-03-31',
        });
      }
    }

    // 5. Ledgers in MIP & KCW.
    const hdfcMip = await ensureLedger(ownerApi, mip.id, 'HDFC Bank Current A/C', 'asset');
    const pettyLedgerMip = await ensureLedger(ownerApi, mip.id, 'Kochi Site Petty Cash Ledger', 'asset');
    const debtorsMip = await ensureLedger(ownerApi, mip.id, 'Sundry Debtors - Clients', 'asset');
    const dueFromKcw = await ensureLedger(ownerApi, mip.id, 'Due from Kaveri Civil Works', 'asset');
    const creditorsMip = await ensureLedger(ownerApi, mip.id, 'Sundry Creditors - Suppliers', 'liability');
    const outputGstMip = await ensureLedger(ownerApi, mip.id, 'Output GST Payable', 'liability');
    const inputGstMip = await ensureLedger(ownerApi, mip.id, 'Input GST Receivable', 'asset');
    const revenueMip = await ensureLedger(ownerApi, mip.id, 'Contract Civil Revenue', 'income');
    const cementMip = await ensureLedger(ownerApi, mip.id, 'Cement & Steel Purchases', 'expense');
    const elecMip = await ensureLedger(ownerApi, mip.id, 'Site & Office Electricity', 'expense');
    const travelMip = await ensureLedger(ownerApi, mip.id, 'Travel & Conveyance', 'expense');

    const hdfcKcw = await ensureLedger(ownerApi, kcw.id, 'ICICI Bank Current A/C', 'asset');
    const elecKcw = await ensureLedger(ownerApi, kcw.id, 'Office Electricity Expense', 'expense');
    const dueToMip = await ensureLedger(ownerApi, kcw.id, 'Due to Malabar Infra', 'liability');

    // 6. Cash & Bank accounts in MIP.
    const bankRes = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/bank-accounts`);
    if (!bankRes.accounts.some((a) => a.ledgerId === hdfcMip.id)) {
      await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/bank-accounts`, {
        accountType: 'bank',
        name: 'HDFC Corporate Current A/C',
        ledgerId: hdfcMip.id,
        openingBalancePaise: 250_000_000, // ₹25,00,000
        bankName: 'HDFC Bank',
        accountNumber: '50200012349876',
        ifsc: 'HDFC0000124',
        branch: 'MG Road Kochi',
      });
    }

    // 7. Dimensions in MIP.
    const site1 = await ensureDimension(ownerApi, mip.id, 'site', 'SITE-NH66', 'NH-66 Edappally Viaduct');
    const site2 = await ensureDimension(ownerApi, mip.id, 'site', 'SITE-INFO', 'Kakkanad Infopark Tower');
    const deptEng = await ensureDimension(ownerApi, mip.id, 'department', 'DEPT-ENG', 'Civil Engineering');

    // 8. Parties in MIP.
    const customer = await ensureParty(ownerApi, mip.id, {
      code: 'CUS-TMR',
      name: 'Travancore Metro Rail Corp',
      type: 'customer',
      stateCode: '32',
      paymentTermsDays: 30,
      city: 'Kochi',
      email: 'billing@travancoremetro-demo.test',
    });
    const supplier = await ensureParty(ownerApi, mip.id, {
      code: 'SUP-CSC',
      name: 'Cochin Steel & Cement Traders',
      type: 'supplier',
      stateCode: '32',
      paymentTermsDays: 30,
      city: 'Ernakulam',
      email: 'sales@cochinsteel-demo.test',
    });
    await ensureParty(ownerApi, mip.id, {
      code: 'SUB-PEP',
      name: 'Periyar Earthmovers & Piling',
      type: 'subcontractor',
      stateCode: '32',
      paymentTermsDays: 15,
      city: 'Aluva',
    });
    await ensureParty(ownerApi, mip.id, {
      code: 'LAB-ESL',
      name: 'Ernakulam Skilled Labour Guild',
      type: 'labour_contractor',
      stateCode: '32',
      paymentTermsDays: 7,
      city: 'Kochi',
    });
    const employee = await ensureParty(ownerApi, mip.id, {
      code: 'EMP-001',
      name: 'Arun Menon',
      type: 'employee',
      stateCode: '32',
      city: 'Kochi',
    });

    // 9. Two Projects in MIP; assign ONLY Project 1 to Project Manager.
    const proj1 = await ensureProject(ownerApi, mip.id, {
      code: 'MIP-NH66',
      name: 'NH-66 Kochi Bypass Flyover',
      clientId: customer.id,
      location: 'Edappally, Kochi',
      contractValuePaise: 500_000_000,
      startDate: '2026-04-01',
      endDate: '2027-03-31',
      budgets: {
        materialsPaise: 150_000_000,
        labourPaise: 100_000_000,
        subcontractorsPaise: 80_000_000,
        equipmentPaise: 40_000_000,
        travelPaise: 10_000_000,
        otherPaise: 20_000_000,
      },
    });
    await ensureProject(ownerApi, mip.id, {
      code: 'MIP-INFO',
      name: 'Infopark Phase III Commercial Block',
      clientId: customer.id,
      location: 'Kakkanad, Kochi',
      contractValuePaise: 320_000_000,
      startDate: '2026-05-01',
      endDate: '2027-03-31',
    });

    const allUsers = await apiJson(ownerApi, 'GET', '/api/users');
    const pmUser = allUsers.find((u) => u.email === env.DEMO_PROJECT_MANAGER_EMAIL);
    if (pmUser) {
      await apiJson(ownerApi, 'PUT', `/api/c/${mip.id}/projects/${proj1.id}/members`, {
        userId: pmUser.id,
      });
    }

    // 10. Posted Voucher in MIP.
    const vouchers = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/vouchers`);
    if (vouchers.length === 0) {
      const v = await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/vouchers`, {
        type: 'journal',
        voucherDate: '2026-11-10',
        narration: 'Site mobilization advance transfer for NH-66 Flyover',
        lines: [
          {
            ledgerId: cementMip.id,
            debitPaise: 5_000_000,
            creditPaise: 0,
            dimensions: { project: proj1.id, site: site1.id },
          },
          {
            ledgerId: hdfcMip.id,
            debitPaise: 0,
            creditPaise: 5_000_000,
          },
        ],
      });
      await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/vouchers/${v.id}/post`, {});
    }

    // 11. Bills: 1 Submitted (for Approver Inbox) + 1 Posted.
    let bills = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/bills`);
    if (!bills.some((b) => b.supplierInvoiceNumber === 'CSC/2026/1042')) {
      const pendingBill = await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/bills`, {
        partyId: supplier.id,
        supplierInvoiceNumber: 'CSC/2026/1042',
        invoiceDate: '2026-11-15',
        dueDate: '2026-12-15',
        narration: 'OPC 53 Cement and TMT Bars for NH-66 Pier P4',
        lines: [
          {
            description: 'OPC 53 Grade Cement (250 bags)',
            ledgerId: cementMip.id,
            quantityMilli: 250_000,
            ratePaise: 39_000,
            taxRate: 28,
            projectId: proj1.id,
            siteId: site1.id,
          },
        ],
      });
      await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/bills/${pendingBill.id}/submit`, {});
    }

    bills = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/bills`);
    let postedBill = bills.find((b) => b.supplierInvoiceNumber === 'CSC/2026/0988');
    if (!postedBill) {
      postedBill = await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/bills`, {
        partyId: supplier.id,
        supplierInvoiceNumber: 'CSC/2026/0988',
        invoiceDate: '2026-11-05',
        dueDate: '2026-12-05',
        narration: 'Initial reinforcement steel batch',
        lines: [
          {
            description: 'Fe 500D TMT Steel 16mm (2 tonnes)',
            ledgerId: cementMip.id,
            quantityMilli: 2_000,
            ratePaise: 6_400_000,
            taxRate: 18,
            projectId: proj1.id,
            siteId: site1.id,
          },
        ],
      });
      await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/bills/${postedBill.id}/submit`, {});
    }
    if (postedBill.status === 'submitted') {
      const inbox = await apiJson(approverApi, 'GET', `/api/c/${mip.id}/approvals`);
      const reqItem = inbox.find((r) => r.documentId === postedBill.id);
      if (reqItem) {
        await apiJson(approverApi, 'POST', `/api/c/${mip.id}/approvals/${reqItem.id}/decisions`, {
          decision: 'approve',
          comment: 'Approved for staging demo dataset.',
        });
        postedBill = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/bills/${postedBill.id}`);
      }
    }
    if (postedBill.status === 'approved') {
      await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/bills/${postedBill.id}/post`, {
        payableLedgerId: creditorsMip.id,
        taxLedgerId: inputGstMip.id,
      });
    }

    // 12. Client Invoice + Receipt in MIP.
    const invoices = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/invoices`);
    if (invoices.length === 0) {
      const inv = await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/invoices`, {
        partyId: customer.id,
        invoiceDate: '2026-11-12',
        dueDate: '2026-12-12',
        projectId: proj1.id,
        siteId: site1.id,
        placeOfSupply: '32',
        narration: 'RA Bill #01 - Substructure and Pile Cap Works',
        lines: [
          {
            description: 'RCC Pile Cap & Substructure M35 Concrete (100 cum)',
            ledgerId: revenueMip.id,
            quantityMilli: 100_000,
            ratePaise: 650_000,
            taxRate: 18,
          },
        ],
      });
      await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/invoices/${inv.id}/submit`, {});
      const inbox = await apiJson(approverApi, 'GET', `/api/c/${mip.id}/approvals`);
      const reqItem = inbox.find((r) => r.documentId === inv.id);
      if (reqItem) {
        await apiJson(approverApi, 'POST', `/api/c/${mip.id}/approvals/${reqItem.id}/decisions`, {
          decision: 'approve',
          comment: 'RA Bill #01 certified.',
        });
      }
      await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/invoices/${inv.id}/post`, {
        receivableLedgerId: debtorsMip.id,
        taxLedgerId: outputGstMip.id,
      });

      const receipts = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/receipts`);
      if (receipts.length === 0) {
        await apiJson(accountantApi, 'POST', `/api/c/${mip.id}/receipts`, {
          partyId: customer.id,
          receiptDate: '2026-11-18',
          mode: 'bank_transfer',
          reference: 'NEFT-TMR-20261118',
          receivedIntoLedgerId: hdfcMip.id,
          receivableLedgerId: debtorsMip.id,
          narration: 'Part payment against RA Bill #01',
          amountPaise: 30_000_000,
          allocations: [{ invoiceId: inv.id, amountPaise: 30_000_000 }],
        });
      }
    }

    // 13. Office Expense & TA/DA Claim in MIP.
    const categories = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/expense-categories`);
    const elecCat = categories.find((c) => /electric/i.test(c.name)) ?? categories[0];
    const expenses = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/expenses`);
    if (expenses.length === 0 && elecCat) {
      await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/expenses`, {
        expenseDate: '2026-11-14',
        categoryId: elecCat.id,
        expenseLedgerId: elecMip.id,
        vendorName: 'Kerala State Electricity Board',
        reference: 'KSEB-2026-11',
        description: 'Kochi Site Office Monthly Power Bill',
        amountPaise: 450_000,
        taxRate: 0,
        departmentId: deptEng.id,
        projectId: proj1.id,
        siteId: site1.id,
      });
    }

    const claims = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/claims`);
    if (claims.length === 0) {
      await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/claims`, {
        employeeId: employee.id,
        method: 'actual',
        fromDate: '2026-11-16',
        toDate: '2026-11-17',
        purpose: 'Site inspection and client review meeting',
        origin: 'Kochi',
        destination: 'Thrissur',
        departmentId: deptEng.id,
        projectId: proj1.id,
        siteId: site1.id,
        lines: [
          {
            expenseDate: '2026-11-16',
            lineType: 'taxi',
            description: 'Highway toll and cab travel',
            amountPaise: 185_000,
            ledgerId: travelMip.id,
          },
        ],
      });
    }

    // 14. Petty Cash Fund + Float in MIP.
    const funds = await apiJson(ownerApi, 'GET', `/api/c/${mip.id}/petty-cash`);
    if (funds.length === 0) {
      const fund = await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/petty-cash`, {
        name: 'Kochi Site Petty Cash',
        custodianId: employee.id,
        ledgerId: pettyLedgerMip.id,
        authorizedFloatPaise: 2_500_000, // ₹25,000
        departmentId: deptEng.id,
        projectId: proj1.id,
        siteId: site1.id,
      });
      await apiJson(ownerApi, 'POST', `/api/c/${mip.id}/petty-cash/${fund.id}/replenishments`, {
        entryType: 'float',
        entryDate: '2026-11-01',
        amountPaise: 2_500_000,
        mode: 'bank_transfer',
        reference: 'PC-FLOAT-01',
        sourceLedgerId: hdfcMip.id,
        narration: 'Initial site petty cash float',
      });
    }

    // 15. Inter-Company draft transaction between MIP and KCW.
    const icList = await apiJson(ownerApi, 'GET', '/api/inter-company');
    if (icList.length === 0) {
      await apiJson(ownerApi, 'POST', '/api/inter-company', {
        txnDate: '2026-11-18',
        txnType: 'charge',
        sourceCompanyId: mip.id,
        targetCompanyId: kcw.id,
        totalAmountPaise: 1_200_000,
        allocatedAmountPaise: 1_200_000,
        sourcePrimaryLedgerId: elecMip.id,
        sourceIntercompanyLedgerId: dueFromKcw.id,
        targetPrimaryLedgerId: elecKcw.id,
        targetIntercompanyLedgerId: dueToMip.id,
        narration: 'Shared regional survey consultancy allocation',
      });
    }

    console.log('Staging demo seed completed cleanly.');
  } finally {
    await ownerApi.dispose();
    if (accountantApi) await accountantApi.dispose();
    if (approverApi) await approverApi.dispose();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
