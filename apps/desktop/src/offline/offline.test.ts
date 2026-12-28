import { randomBytes } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { argon2id } from 'hash-wasm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  Bill,
  DocumentContent,
  GlobalSearchResponse,
  NotificationsResponse,
  OutboxCommand,
  OwnerDashboardResponse,
  Party,
  ProjectProfitabilityReport,
  StoredDocument,
  SyncAttachmentUploadRequest,
  SyncAttachmentUploadResponse,
  SyncBootstrapResponse,
  SyncChangesResponse,
  SyncIssue,
  SyncPushRequest,
  SyncPushResponse,
  SyncStatus,
  TrialBalance,
  Voucher,
} from '@ledgerworks/domain';
import { parseRequest } from '../api-bridge';
import { loadDeviceIdentity, rotateDeviceIdentity } from '../device-identity';
import { LocalOfflineApi } from './local-api';
import { OFFLINE_DB_FILENAME, OfflineStore } from './store';
import { SyncManager } from './sync';

const tempDirs: string[] = [];

function createTempDir() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lw-offline-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

async function makeBootstrap(
  password: string,
  syncedAt = new Date().toISOString(),
): Promise<SyncBootstrapResponse> {
  const passwordHash = await argon2id({
    memorySize: 19_456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    password,
    salt: randomBytes(16),
    outputType: 'encoded',
  });

  return {
    syncedAt,
    serverSeq: 1794650400000,
    user: {
      id: '019a0000-0000-7000-8000-000000000001',
      email: 'priya.nair@deccaninfra.example',
      displayName: 'Priya Nair',
      isOwner: false,
      mfaEnabled: false,
      mfaSetupRequired: false,
      passwordHash,
    },
    device: {
      id: '019a0000-0000-7000-8000-000000000099',
      name: 'Site-Laptop-04',
      platform: 'darwin',
      status: 'approved',
      numberPrefix: 'SITE04',
      requestedByName: 'Priya Nair',
      requestedAt: '2026-11-14T09:50:00.000Z',
      approvedAt: '2026-11-14T09:55:00.000Z',
      lastSeenAt: '2026-11-14T10:00:00.000Z',
    },
    companies: [
      {
        summary: {
          id: '019a0000-0000-7000-8000-000000000010',
          code: 'DECCAN',
          legalName: 'Deccan Structural Works Pvt Ltd',
          status: 'active',
          role: 'accountant',
        },
        profile: {
          id: '019a0000-0000-7000-8000-000000000010',
          code: 'DECCAN',
          legalName: 'Deccan Structural Works Pvt Ltd',
          tradeName: 'Deccan Infra',
          entityType: 'private_limited',
          addressLine1: '45 Banjara Hills',
          addressLine2: '',
          city: 'Hyderabad',
          stateCode: '36',
          pincode: '500034',
          pan: 'AABCD5555E',
          gstin: '36AABCD5555E1Z3',
          cin: '',
          tan: '',
          contactName: 'Priya Nair',
          contactEmail: 'priya.nair@deccaninfra.example',
          contactPhone: '9848012345',
          currency: 'INR',
          fyStartMonth: 4,
          status: 'active',
          createdAt: '2026-04-01T00:00:00.000Z',
          updatedAt: '2026-04-01T00:00:00.000Z',
        },
        assignedProjectIds: null,
        ledgerGroups: [
          {
            id: 'grp-1',
            companyId: '019a0000-0000-7000-8000-000000000010',
            name: 'Direct Expenses',
            nature: 'expense',
            parentId: null,
            isPrimary: true,
            createdAt: '2026-04-01T00:00:00.000Z',
          },
          {
            id: 'grp-2',
            companyId: '019a0000-0000-7000-8000-000000000010',
            name: 'Current Liabilities',
            nature: 'liability',
            parentId: null,
            isPrimary: true,
            createdAt: '2026-04-01T00:00:00.000Z',
          },
        ],
        ledgers: [
          {
            id: 'led-steel',
            companyId: '019a0000-0000-7000-8000-000000000010',
            name: 'TMT Steel Reinforcement',
            groupId: 'grp-1',
            nature: 'expense',
            balancePaise: 750_000,
            requiredDimensions: [],
            createdAt: '2026-04-01T00:00:00.000Z',
          },
          {
            id: 'led-ap',
            companyId: '019a0000-0000-7000-8000-000000000010',
            name: 'Sundry Creditors',
            groupId: 'grp-2',
            nature: 'liability',
            balancePaise: -750_000,
            requiredDimensions: [],
            createdAt: '2026-04-01T00:00:00.000Z',
          },
        ],
        financialYears: [
          {
            id: 'fy-1',
            companyId: '019a0000-0000-7000-8000-000000000010',
            label: 'FY 2026–27',
            startDate: '2026-04-01',
            endDate: '2027-03-31',
            status: 'open',
            closedBy: null,
            closedAt: null,
            closingVoucher: null,
            createdAt: '2026-04-01T00:00:00.000Z',
            periods: [],
          },
        ],
        periodCloses: [],
        numberingRules: {},
        openingBalances: { year: null, lines: [] },
        dimensionValues: [],
        projects: [],
        people: [],
        parties: [
          {
            id: 'pty-1',
            code: 'SUP-99',
            name: 'Narmada Steel Rolling Mills',
            type: 'supplier',
            contactName: 'Vikram',
            phone: '9000011111',
            email: 'sales@narmadasteel.example',
            address: 'Balanagar',
            stateCode: '36',
            pincode: '500037',
            pan: 'AABCN9999N',
            gstin: '36AABCN9999N1Z4',
            paymentTermsDays: 30,
            creditLimitPaise: null,
            gradeId: null,
            active: true,
            createdAt: '2026-04-01T00:00:00.000Z',
          },
        ],
        partyDocuments: {},
        vouchers: [
          {
            id: 'vch-1',
            type: 'journal',
            status: 'posted',
            number: 'JV/26-27/0001',
            voucherDate: '2026-11-10',
            narration: 'Fe550D TMT supply',
            totalPaise: 750_000,
            postedAt: '2026-11-10T10:00:00.000Z',
            reversalOf: null,
            reversedBy: null,
            lines: [
              {
                lineNo: 1,
                ledgerId: 'led-steel',
                ledgerName: 'TMT Steel Reinforcement',
                debitPaise: 750_000,
                creditPaise: 0,
                dimensions: {},
                tags: [],
                partyId: null,
                partyName: null,
              },
              {
                lineNo: 2,
                ledgerId: 'led-ap',
                ledgerName: 'Sundry Creditors',
                debitPaise: 0,
                creditPaise: 750_000,
                dimensions: {},
                tags: [],
                partyId: 'pty-1',
                partyName: 'SUP-99 — Narmada Steel Rolling Mills',
              },
            ],
          },
        ],
        bills: [
          {
            id: 'bill-1',
            partyId: 'pty-1',
            partyName: 'SUP-99 — Narmada Steel Rolling Mills',
            supplierInvoiceNumber: 'NSRM/26-27/442',
            invoiceDate: '2026-11-10',
            dueDate: '2026-12-10',
            status: 'posted',
            subtotalPaise: 750_000,
            taxPaise: 0,
            totalPaise: 750_000,
            tdsPaise: 0,
            paidPaise: 0,
            debitNotePaise: 0,
            nettedPaise: 0,
            narration: 'Fe550D TMT supply',
            tdsSection: null,
            tdsRateBp: 0,
            recurringBillId: null,
            createdAt: '2026-11-10T10:00:00.000Z',
            voucher: { id: 'vch-1', number: 'PUR/26-27/0001' },
            payments: [],
            debitNotes: [],
            nettings: [],
            lines: [
              {
                lineNo: 1,
                description: 'Fe550D 16mm TMT',
                ledgerId: 'led-steel',
                ledgerName: 'TMT Steel Reinforcement',
                quantityMilli: 1_000,
                ratePaise: 750_000,
                taxRate: 0,
                amountPaise: 750_000,
                taxPaise: 0,
                projectId: null,
                siteId: null,
              },
            ],
          },
        ],
        billAttachments: {},
        payments: [],
        recurringBills: [],
        invoices: [],
        invoiceAttachments: {},
        retentionReleases: [],
        receipts: [],
        nettings: [],
        expenseCategories: [],
        expensePolicies: [],
        employeeGrades: [],
        officeExpenses: [],
        expenseAttachments: {},
        expenseClaims: [],
        claimAttachments: {},
        employeeAdvances: [],
        reimbursementPayments: [],
        pettyCashFunds: [],
        pettyCashAttachments: {},
        auditEntries: [],
      },
    ],
  };
}

describe('Encrypted OfflineStore and LocalOfflineApi', () => {
  it('[FR-011] [SEC-006] [evidence:unit_test] encrypts all sensitive values on disk, authenticates offline after restart, and enforces company permissions', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');

    const firstStore = new OfflineStore(userDataDir);
    firstStore.saveBootstrap(bootstrap);
    firstStore.close();

    // Inspect every SQLite file in userDataDir to confirm zero plaintext leakage on disk.
    const dbFiles = readdirSync(userDataDir).filter((name) => name.startsWith(OFFLINE_DB_FILENAME));
    expect(dbFiles).toContain(OFFLINE_DB_FILENAME);
    for (const file of dbFiles) {
      const raw = readFileSync(path.join(userDataDir, file)).toString('utf8');
      if (file === OFFLINE_DB_FILENAME) {
        expect(raw.startsWith('SQLite format 3')).toBe(true);
      }
      expect(raw).not.toContain('Deccan Structural Works');
      expect(raw).not.toContain('DECCAN');
      expect(raw).not.toContain('Narmada Steel');
      expect(raw).not.toContain('TMT Steel Reinforcement');
      expect(raw).not.toContain('NSRM/26-27/442');
      expect(raw).not.toContain('priya.nair@deccaninfra.example');
      expect(raw).not.toContain('Priya Nair');
      expect(raw).not.toContain('$argon2id$');
    }

    // Reopen store (simulating app restart with no network).
    const reopenedStore = new OfflineStore(userDataDir);
    const syncManager = new SyncManager({
      store: reopenedStore,
      fetchFromServer: async () => {
        throw new Error('Server unreachable');
      },
      isServerOffline: async () => true,
    });
    const localApi = new LocalOfflineApi(reopenedStore, syncManager);

    expect(reopenedStore.isOfflineReady()).toBe(true);

    // Wrong password rejected.
    const badPass = await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'priya.nair@deccaninfra.example', password: 'WrongPassword123!' },
    });
    expect(badPass.status).toBe(401);

    // Unknown user rejected identically.
    const unknownUser = await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'stranger@deccaninfra.example', password: 'CorrectHorseBattery99!' },
    });
    expect(unknownUser.status).toBe(401);

    // Valid password establishes offline session.
    const goodLogin = await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'PRIYA.NAIR@deccaninfra.example', password: 'CorrectHorseBattery99!' },
    });
    expect(goodLogin.status).toBe(200);

    // Permitted companies and records load offline.
    const companiesRes = await localApi.handle({ method: 'GET', path: '/me/companies' });
    expect(companiesRes.status).toBe(200);
    expect(companiesRes.body).toHaveLength(1);

    const companyId = bootstrap.companies[0]!.summary.id;
    const ledgersRes = await localApi.handle({
      method: 'GET',
      path: `/c/${companyId}/ledgers`,
    });
    expect(ledgersRes.status).toBe(200);
    expect(ledgersRes.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'TMT Steel Reinforcement', balancePaise: 750_000 }),
      ]),
    );

    const partyLedgerRes = await localApi.handle({
      method: 'GET',
      path: `/c/${companyId}/parties/pty-1/ledger`,
    });
    expect(partyLedgerRes.status).toBe(200);
    expect(partyLedgerRes.body).toMatchObject({ payablePaise: 750_000 });

    const partyLedgerExportRes = await localApi.handle({
      method: 'GET',
      path: `/c/${companyId}/exports/report?report=party-ledger&partyId=pty-1&format=pdf&delivery=base64`,
    });
    expect(partyLedgerExportRes.status).toBe(200);
    const exportedPdfBody = partyLedgerExportRes.body as {
      filename: string;
      contentType: string;
      contentBase64: string;
    };
    expect(exportedPdfBody.contentType).toBe('application/pdf');
    expect(exportedPdfBody.filename).toMatch(/^party-ledger-.*\.pdf$/);
    const pdfText = Buffer.from(exportedPdfBody.contentBase64, 'base64').toString('latin1');
    expect(pdfText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfText).toContain('Narmada Steel Rolling Mills');
    expect(pdfText).toContain('7,500.00');

    const billsRes = await localApi.handle({
      method: 'GET',
      path: `/c/${companyId}/bills`,
    });
    expect(billsRes.status).toBe(200);
    expect(billsRes.body).toEqual([
      expect.objectContaining({ supplierInvoiceNumber: 'NSRM/26-27/442', totalPaise: 750_000 }),
    ]);

    // Unpermitted company is strictly forbidden.
    const forbiddenRes = await localApi.handle({
      method: 'GET',
      path: '/c/019a0000-0000-7000-8000-999999999999/ledgers',
    });
    expect(forbiddenRes.status).toBe(403);

    // Sign out clears offline session.
    const logoutRes = await localApi.handle({ method: 'POST', path: '/auth/logout' });
    expect(logoutRes.status).toBe(204);
    const afterLogout = await localApi.handle({ method: 'GET', path: '/auth/session' });
    expect(afterLogout.status).toBe(401);

    // Revoking device wipes offline readiness.
    reopenedStore.clearForRevokedDevice({ ...bootstrap.device, status: 'revoked' });
    expect(reopenedStore.isOfflineReady()).toBe(false);
    reopenedStore.close();
  });

  it('queues encrypted idempotent commands offline, preserves drafts across failed pushes, and flushes cleanly on reconnect', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyId = bootstrap.companies[0]!.summary.id;

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);

    let offline = true;
    let failPushOnce = true;
    const pushedBatches: OutboxCommand[][] = [];
    const appliedByCommandId = new Map<string, Bill>();

    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => offline,
      fetchFromServer: async (req) => {
        if (req.method === 'POST' && req.path === '/sync/push') {
          if (failPushOnce) {
            failPushOnce = false;
            return { status: 503, body: { code: 'UNAVAILABLE', message: 'Temporary outage' } };
          }
          const { commands } = req.body as SyncPushRequest;
          pushedBatches.push(commands);
          const response: SyncPushResponse = {
            results: commands.map((cmd) => {
              const alreadyApplied = appliedByCommandId.get(cmd.commandId);
              if (alreadyApplied) {
                return {
                  commandId: cmd.commandId,
                  companyId: cmd.companyId,
                  commandType: cmd.commandType,
                  entityId: cmd.entityId,
                  status: 'applied',
                  idempotent: true,
                  result: alreadyApplied,
                  errorCode: null,
                  errorMessage: null,
                  appliedAt: '2026-11-14T11:00:00.000Z',
                };
              }
              const bill = store
                .loadCompanyData(bootstrap.user.id, companyId)!
                .bills.find((b) => b.id === cmd.entityId)!;
              appliedByCommandId.set(cmd.commandId, bill);
              return {
                commandId: cmd.commandId,
                companyId: cmd.companyId,
                commandType: cmd.commandType,
                entityId: cmd.entityId,
                status: 'applied',
                idempotent: false,
                result: bill,
                errorCode: null,
                errorMessage: null,
                appliedAt: '2026-11-14T11:00:00.000Z',
              };
            }),
          };
          return { status: 200, body: response };
        }
        if (req.method === 'GET' && req.path.startsWith('/sync/changes?')) {
          const syncedBills = [...appliedByCommandId.values()];
          const uniqueBills = [...new Map(syncedBills.map((b) => [b.id, b])).values()];
          const delta: SyncChangesResponse = {
            syncedAt: '2026-11-14T11:00:05.000Z',
            serverSeq: bootstrap.serverSeq + 2,
            user: bootstrap.user,
            device: bootstrap.device,
            addedCompanies: [],
            removedCompanyIds: [],
            companyUpdates: [
              {
                summary: bootstrap.companies[0]!.summary,
                assignedProjectIds: bootstrap.companies[0]!.assignedProjectIds,
              },
            ],
            changes: uniqueBills.map((bill) => ({
              companyId,
              collection: 'bills',
              entityId: bill.id,
              op: 'upsert',
              record: bill,
            })),
          };
          return { status: 200, body: delta };
        }
        throw new Error(`Unexpected server request: ${req.method} ${req.path}`);
      },
    });

    const localApi = new LocalOfflineApi(store, syncManager);
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    // Validation errors caught locally before queueing.
    const invalidBillRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/bills`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: '',
        invoiceDate: '2026-11-14',
        dueDate: '2026-12-14',
        narration: '',
        lines: [],
      },
    });
    expect(invalidBillRes.status).toBe(400);
    expect(store.countOutboxCommands(bootstrap.user.id)).toBe(0);

    // Create draft bill offline.
    const createRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/bills`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: 'OFF-INV-2026-77',
        invoiceDate: '2026-11-14',
        dueDate: '2026-12-14',
        narration: 'Offline TMT bar delivery Lot 77',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Fe550D 20mm TMT bars',
            ledgerId: 'led-steel',
            quantityMilli: 2_000,
            ratePaise: 620_000,
            taxRate: 18,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(createRes.status).toBe(201);
    const createdBill = createRes.body as Bill;
    expect(createdBill.status).toBe('draft');
    expect(createdBill.subtotalPaise).toBe(1_240_000);
    expect(createdBill.taxPaise).toBe(223_200);
    expect(createdBill.totalPaise).toBe(1_463_200);

    // Edit the draft bill offline -> queues second command with stable entityId.
    const editRes = await localApi.handle({
      method: 'PUT',
      path: `/c/${companyId}/bills/${createdBill.id}`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: 'OFF-INV-2026-77',
        invoiceDate: '2026-11-14',
        dueDate: '2026-12-14',
        narration: 'Offline TMT bar delivery Lot 77 (revised)',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Fe550D 20mm TMT bars',
            ledgerId: 'led-steel',
            quantityMilli: 2_500,
            ratePaise: 620_000,
            taxRate: 18,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(editRes.status).toBe(200);

    const statusWhileOffline = (await localApi.handle({ method: 'GET', path: '/sync/status' }))
      .body as SyncStatus;
    expect(statusWhileOffline.offline).toBe(true);
    expect(statusWhileOffline.pendingCount).toBe(2);

    const queued = store.listOutboxCommands(bootstrap.user.id);
    expect(queued.map((cmd) => cmd.commandType)).toEqual(['bill.create', 'bill.update']);
    expect(queued[0]!.entityId).toBe(createdBill.id);
    expect(queued[1]!.entityId).toBe(createdBill.id);
    expect(queued[0]!.commandId).not.toBe(queued[1]!.commandId);

    // Verify outbox payloads are encrypted on disk (zero plaintext invoice numbers / narrations).
    for (const file of readdirSync(userDataDir).filter((f) => f.startsWith(OFFLINE_DB_FILENAME))) {
      const raw = readFileSync(path.join(userDataDir, file)).toString('utf8');
      expect(raw).not.toContain('OFF-INV-2026-77');
      expect(raw).not.toContain('Offline TMT bar delivery');
      expect(raw).not.toContain('Fe550D 20mm TMT bars');
    }

    // Reconnect: first sync fails on push (503) — optimistic draft & outbox must remain intact!
    offline = false;
    const failedSync = await syncManager.syncNow();
    expect(failedSync.pendingCount).toBe(2);
    expect(failedSync.error).toBe('Temporary outage');
    const stillVisibleRes = await localApi.handle({
      method: 'GET',
      path: `/c/${companyId}/bills/${createdBill.id}`,
    });
    expect(stillVisibleRes.status).toBe(200);

    // Retry sync: push succeeds, outbox drains to 0, bootstrap refreshes cleanly.
    const okSync = await syncManager.syncNow();
    expect(okSync.pendingCount).toBe(0);
    expect(okSync.error).toBeNull();
    expect(pushedBatches).toHaveLength(1);
    expect(pushedBatches[0]).toHaveLength(2);

    // Subsequent sync does not re-send already drained commands.
    const repeatSync = await syncManager.syncNow();
    expect(repeatSync.pendingCount).toBe(0);
    expect(pushedBatches).toHaveLength(1);

    store.close();
  });

  it('pulls incremental changes since last serverSeq, adds newly granted companies, and purges revoked companies on disk', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    bootstrap.serverSeq = 42;
    const deccanCompany = bootstrap.companies[0]!;
    const deccanId = deccanCompany.summary.id;
    const konkanId = '019a0000-0000-7000-8000-000000000020';

    const store = new OfflineStore(userDataDir);
    const requestedPaths: string[] = [];

    let syncStep = 0;
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => false,
      fetchFromServer: async (req) => {
        requestedPaths.push(`${req.method} ${req.path}`);
        if (syncStep === 0) {
          expect(req.path).toBe('/sync/bootstrap');
          syncStep = 1;
          return { status: 200, body: bootstrap };
        }
        if (syncStep === 1) {
          expect(req.path).toBe(`/sync/changes?since=42&knownCompanies=${deccanId}`);
          syncStep = 2;
          const newParty: Party = {
            id: 'pty-new-web',
            code: 'SUP-108',
            name: 'Godavari Aggregates & Crushers',
            type: 'supplier',
            contactName: 'Raghav',
            phone: '9123456780',
            email: 'dispatch@godavariagg.example',
            address: 'Rajahmundry',
            stateCode: '37',
            pincode: '533101',
            pan: 'AABCG1080G',
            gstin: '37AABCG1080G1Z8',
            paymentTermsDays: 15,
            creditLimitPaise: null,
            gradeId: null,
            active: true,
            createdAt: '2026-11-14T11:10:00.000Z',
          };
          const konkanCompany = {
            ...deccanCompany,
            summary: {
              id: konkanId,
              code: 'KONKAN',
              legalName: 'Konkan Marine Piling LLP',
              status: 'active' as const,
              role: 'accountant' as const,
            },
            profile: {
              ...deccanCompany.profile,
              id: konkanId,
              code: 'KONKAN',
              legalName: 'Konkan Marine Piling LLP',
            },
          };
          const delta: SyncChangesResponse = {
            syncedAt: '2026-11-14T11:15:00.000Z',
            serverSeq: 58,
            user: bootstrap.user,
            device: bootstrap.device,
            addedCompanies: [konkanCompany],
            removedCompanyIds: [],
            companyUpdates: [
              {
                summary: deccanCompany.summary,
                assignedProjectIds: null,
              },
            ],
            changes: [
              {
                companyId: deccanId,
                collection: 'parties',
                entityId: newParty.id,
                op: 'upsert',
                record: newParty,
              },
              {
                companyId: deccanId,
                collection: 'bills',
                entityId: 'bill-1',
                op: 'delete',
              },
            ],
          };
          return { status: 200, body: delta };
        }

        // Step 2: revoke access to DECCAN; only KONKAN remains permitted.
        expect(req.path).toBe(`/sync/changes?since=58&knownCompanies=${deccanId}%2C${konkanId}`);
        const revokeDelta: SyncChangesResponse = {
          syncedAt: '2026-11-14T11:30:00.000Z',
          serverSeq: 64,
          user: bootstrap.user,
          device: bootstrap.device,
          addedCompanies: [],
          removedCompanyIds: [deccanId],
          companyUpdates: [
            {
              summary: {
                id: konkanId,
                code: 'KONKAN',
                legalName: 'Konkan Marine Piling LLP',
                status: 'active',
                role: 'accountant',
              },
              assignedProjectIds: null,
            },
          ],
          changes: [],
        };
        return { status: 200, body: revokeDelta };
      },
    });

    // 1. Initial sync uses /sync/bootstrap.
    const status1 = await syncManager.syncNow();
    expect(status1.serverSeq).toBe(42);
    expect(status1.companiesCount).toBe(1);

    // 2. Second sync uses incremental /sync/changes?since=42...
    const status2 = await syncManager.syncNow();
    expect(status2.serverSeq).toBe(58);
    expect(status2.companiesCount).toBe(2);

    const localApi = new LocalOfflineApi(store, syncManager);
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const partiesRes = await localApi.handle({
      method: 'GET',
      path: `/c/${deccanId}/parties`,
    });
    expect(partiesRes.status).toBe(200);
    expect(partiesRes.body).toEqual([
      expect.objectContaining({ code: 'SUP-108', name: 'Godavari Aggregates & Crushers' }),
      expect.objectContaining({ code: 'SUP-99', name: 'Narmada Steel Rolling Mills' }),
    ]);

    const billsAfterDelete = await localApi.handle({
      method: 'GET',
      path: `/c/${deccanId}/bills`,
    });
    expect(billsAfterDelete.body).toEqual([]);

    // 3. Third sync revokes DECCAN via removedCompanyIds -> immediately forbidden & purged!
    const status3 = await syncManager.syncNow();
    expect(status3.serverSeq).toBe(64);
    expect(status3.companiesCount).toBe(1);

    const revokedCompanyRes = await localApi.handle({
      method: 'GET',
      path: `/c/${deccanId}/parties`,
    });
    expect(revokedCompanyRes.status).toBe(403);
    expect(store.loadCompanyData(bootstrap.user.id, deccanId)).toBeNull();
    expect(requestedPaths).toHaveLength(3);

    store.close();
  });

  it('blocks internal sync routes from renderer IPC while allowing status and manual trigger', () => {
    expect(parseRequest({ method: 'GET', path: '/sync/status' })).toEqual({
      method: 'GET',
      path: '/sync/status',
      body: undefined,
    });
    expect(parseRequest({ method: 'POST', path: '/sync/now' })).toEqual({
      method: 'POST',
      path: '/sync/now',
      body: undefined,
    });
    expect(() => parseRequest({ method: 'GET', path: '/sync/bootstrap' })).toThrow();
    expect(() => parseRequest({ method: 'GET', path: '/sync/changes' })).toThrow();
    expect(() => parseRequest({ method: 'GET', path: '/sync/changes?since=0' })).toThrow();
    expect(() => parseRequest({ method: 'POST', path: '/sync/push', body: {} })).toThrow();
    expect(() => parseRequest({ method: 'POST', path: '/sync/attachments', body: {} })).toThrow();
    expect(() => parseRequest({ method: 'POST', path: '/sync/session', body: {} })).toThrow();
  });

  it('posts vouchers offline with consecutive device numbers, updates balances, and posts across restarts', async () => {
    const dir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyId = bootstrap.companies[0]!.summary.id;

    const store1 = new OfflineStore(dir);
    store1.saveBootstrap(bootstrap);

    const makeOfflineSync = (s: OfflineStore) =>
      new SyncManager({
        store: s,
        fetchFromServer: async () => {
          throw new Error('Server unreachable');
        },
        isServerOffline: async () => true,
      });

    const api1 = new LocalOfflineApi(store1, makeOfflineSync(store1));
    await api1.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    // 1. First within-limit voucher (₹12,000 <= ₹50,000) posts with SITE04-JV/26-27/0001.
    const create1 = await api1.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-11-11',
        narration: 'Batching plant diesel accrual',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 1_200_000, creditPaise: 0 },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 1_200_000, partyId: 'pty-1' },
        ],
      },
    });
    expect(create1.status).toBe(201);
    const v1 = create1.body as Voucher;

    const post1 = await api1.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${v1.id}/post`,
    });
    expect(post1.status).toBe(200);
    expect(post1.body).toMatchObject({
      id: v1.id,
      status: 'posted',
      number: 'SITE04-JV/26-27/0001',
      totalPaise: 1_200_000,
    });

    // Close and reopen store to ensure device sequence persists across restarts.
    store1.close();

    const store2 = new OfflineStore(dir);
    const api2 = new LocalOfflineApi(store2, makeOfflineSync(store2));
    await api2.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    // 2. Large voucher (₹75,000) also posts directly offline with consecutive device number SITE04-JV/26-27/0002.
    const createOver = await api2.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-11-12',
        narration: 'Tower crane hire milestone adjustment',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 7_500_000, creditPaise: 0 },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 7_500_000, partyId: 'pty-1' },
        ],
      },
    });
    expect(createOver.status).toBe(201);
    const vOver = createOver.body as Voucher;

    const postOver = await api2.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${vOver.id}/post`,
    });
    expect(postOver.status).toBe(200);
    expect(postOver.body).toMatchObject({
      id: vOver.id,
      status: 'posted',
      number: 'SITE04-JV/26-27/0002',
    });

    // 3. Third voucher gets consecutive number SITE04-JV/26-27/0003.
    const create2 = await api2.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-11-13',
        narration: 'Binding wire unloading charges',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 800_000, creditPaise: 0 },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 800_000, partyId: 'pty-1' },
        ],
      },
    });
    expect(create2.status).toBe(201);
    const v2 = create2.body as Voucher;

    const post2 = await api2.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${v2.id}/post`,
    });
    expect(post2.status).toBe(200);
    expect(post2.body).toMatchObject({
      id: v2.id,
      status: 'posted',
      number: 'SITE04-JV/26-27/0003',
    });

    // 4. Trial Balance includes initial ₹7,500 + ₹12,000 + ₹75,000 + ₹8,000 = ₹1,02,500 (10_250_000 paise).
    const tbRes = await api2.handle({
      method: 'GET',
      path: `/c/${companyId}/trial-balance?year=fy-1`,
    });
    expect(tbRes.status).toBe(200);
    const tb = tbRes.body as TrialBalance;
    const steelRow = tb.rows.find((row) => row.ledgerId === 'led-steel');
    expect(steelRow?.debitPaise).toBe(10_250_000);

    // 5. Outbox commands contain voucher.post with exact consecutive device numbers.
    const outbox = store2.listOutboxCommands();
    expect(outbox.map((cmd) => cmd.commandType)).toEqual([
      'voucher.create',
      'voucher.post',
      'voucher.create',
      'voucher.post',
      'voucher.create',
      'voucher.post',
    ]);
    expect(outbox[1]!.payload).toMatchObject({ number: 'SITE04-JV/26-27/0001' });
    expect(outbox[3]!.payload).toMatchObject({ number: 'SITE04-JV/26-27/0002' });
    expect(outbox[5]!.payload).toMatchObject({ number: 'SITE04-JV/26-27/0003' });

    store2.close();
  });

  it('allows accountants offline to post journals, bank vouchers, and petty cash with device numbers', async () => {
    const dir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyId = bootstrap.companies[0]!.summary.id;
    bootstrap.companies[0]!.summary.role = 'accountant';
    bootstrap.companies[0]!.ledgerGroups.push({
      id: 'grp-cash',
      companyId,
      name: 'Cash-in-hand',
      nature: 'asset',
      parentId: null,
      isPrimary: true,
      createdAt: '2026-04-01T00:00:00.000Z',
    });
    bootstrap.companies[0]!.ledgers.push(
      {
        id: 'led-petty',
        companyId,
        name: 'Site Petty Cash Float',
        groupId: 'grp-cash',
        nature: 'asset',
        balancePaise: 2_000_000,
        requiredDimensions: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'led-bank',
        companyId,
        name: 'HDFC Current Account',
        groupId: 'grp-cash',
        nature: 'asset',
        balancePaise: 50_000_000,
        requiredDimensions: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    );

    const store = new OfflineStore(dir);
    store.saveBootstrap(bootstrap);

    const syncManager = new SyncManager({
      store,
      fetchFromServer: async () => {
        throw new Error('Server unreachable');
      },
      isServerOffline: async () => true,
    });

    const api = new LocalOfflineApi(store, syncManager);
    await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    // 1. Accountant can post a journal voucher offline within limit.
    const jvCreate = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-11-12',
        narration: 'Journal adjustment',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 300_000, creditPaise: 0 },
          { ledgerId: 'led-petty', debitPaise: 0, creditPaise: 300_000 },
        ],
      },
    });
    const jv = jvCreate.body as Voucher;
    const jvPost = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${jv.id}/post`,
    });
    expect(jvPost.status).toBe(200);
    expect(jvPost.body).toMatchObject({ id: jv.id, status: 'posted' });

    // 2. Accountant can post a bank payment offline within limit.
    const bankCreate = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'payment',
        voucherDate: '2026-11-12',
        narration: 'Bank NEFT supplier payment',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 300_000, creditPaise: 0 },
          { ledgerId: 'led-bank', debitPaise: 0, creditPaise: 300_000 },
        ],
      },
    });
    const bankPv = bankCreate.body as Voucher;
    const bankPost = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${bankPv.id}/post`,
    });
    expect(bankPost.status).toBe(200);

    // 3. Accountant can post a petty-cash payment voucher within limit with device prefix.
    const pettyCreate = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'payment',
        voucherDate: '2026-11-12',
        narration: 'Site drinking water and courier petty cash',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 350_000, creditPaise: 0 },
          { ledgerId: 'led-petty', debitPaise: 0, creditPaise: 350_000 },
        ],
      },
    });
    const pettyPv = pettyCreate.body as Voucher;
    const pettyPost = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${pettyPv.id}/post`,
    });
    expect(pettyPost.status).toBe(200);
    expect(pettyPost.body).toMatchObject({
      id: pettyPv.id,
      status: 'posted',
      number: 'SITE04-PV/26-27/0002',
    });

    store.close();
  });

  it('records encrypted Sync issues for closed periods, draft edit conflicts, and revoked permissions, and resolves them cleanly', async () => {
    // Bridge route guard allows user-facing /sync/issues routes while still blocking internal sync routes.
    expect(() => parseRequest({ method: 'GET', path: '/sync/issues' })).not.toThrow();
    expect(() =>
      parseRequest({
        method: 'POST',
        path: '/sync/issues/iss-1/redate',
        body: { newDate: '2026-05-15' },
      }),
    ).not.toThrow();
    expect(() =>
      parseRequest({ method: 'POST', path: '/sync/issues/iss-1/overwrite' }),
    ).not.toThrow();
    expect(() =>
      parseRequest({ method: 'POST', path: '/sync/issues/iss-1/discard' }),
    ).not.toThrow();
    expect(() => parseRequest({ method: 'POST', path: '/sync/push', body: {} })).toThrow();

    const dir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyId = bootstrap.companies[0]!.summary.id;
    bootstrap.companies[0]!.financialYears[0]!.periods = [
      {
        id: 'per-apr',
        periodNo: 1,
        label: 'April 2026',
        startDate: '2026-04-01',
        endDate: '2026-04-30',
        status: 'open',
      },
      {
        id: 'per-may',
        periodNo: 2,
        label: 'May 2026',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'open',
      },
    ];
    const sharedDraftBill: Bill = {
      ...bootstrap.companies[0]!.bills[0]!,
      id: 'bill-draft-shared',
      supplierInvoiceNumber: 'NSRM/26-27/900',
      invoiceDate: '2026-05-05',
      dueDate: '2026-06-05',
      status: 'draft',
      voucher: null,
      narration: 'Initial server draft',
      updatedAt: '2026-05-05T09:00:00.000Z',
    };
    bootstrap.companies[0]!.bills.push(sharedDraftBill);

    const store = new OfflineStore(dir);
    store.saveBootstrap(bootstrap);

    let offline = true;
    const serverEditedBill: Bill = {
      ...sharedDraftBill,
      narration: 'Edited on server while desktop offline',
      subtotalPaise: 900_000,
      totalPaise: 900_000,
      updatedAt: '2026-05-06T12:00:00.000Z',
    };

    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => offline,
      fetchFromServer: async (req) => {
        if (req.method === 'POST' && req.path === '/sync/push') {
          const { commands } = req.body as SyncPushRequest;
          const response: SyncPushResponse = {
            results: commands.map((cmd) => {
              if (cmd.commandType === 'voucher.create' || cmd.commandType === 'voucher.post') {
                return {
                  commandId: cmd.commandId,
                  companyId: cmd.companyId,
                  commandType: cmd.commandType,
                  entityId: cmd.entityId,
                  status: 'rejected',
                  idempotent: false,
                  result: null,
                  errorCode: 'PERIOD_CLOSED',
                  errorMessage:
                    'April 2026 is closed. Post in an open month, or ask an approver to record a late entry.',
                  appliedAt: '2026-05-10T10:00:00.000Z',
                };
              }
              if (cmd.commandType === 'bill.update') {
                expect((cmd.payload as { baseUpdatedAt?: string }).baseUpdatedAt).toBe(
                  '2026-05-05T09:00:00.000Z',
                );
                return {
                  commandId: cmd.commandId,
                  companyId: cmd.companyId,
                  commandType: cmd.commandType,
                  entityId: cmd.entityId,
                  status: 'rejected',
                  idempotent: false,
                  result: serverEditedBill,
                  errorCode: 'DRAFT_CONFLICT',
                  errorMessage:
                    'This draft bill was edited on the server while this device was offline.',
                  appliedAt: '2026-05-10T10:00:01.000Z',
                };
              }
              return {
                commandId: cmd.commandId,
                companyId: cmd.companyId,
                commandType: cmd.commandType,
                entityId: cmd.entityId,
                status: 'rejected',
                idempotent: false,
                result: null,
                errorCode: 'FORBIDDEN',
                errorMessage: 'Auditors cannot create accounting records.',
                appliedAt: '2026-05-10T10:00:02.000Z',
              };
            }),
          };
          return { status: 200, body: response };
        }
        if (req.method === 'GET' && req.path.startsWith('/sync/changes?')) {
          const closedFy = {
            ...bootstrap.companies[0]!.financialYears[0]!,
            periods: [
              {
                ...bootstrap.companies[0]!.financialYears[0]!.periods[0]!,
                status: 'soft_closed' as const,
              },
              bootstrap.companies[0]!.financialYears[0]!.periods[1]!,
            ],
          };
          const delta: SyncChangesResponse = {
            syncedAt: '2026-05-10T10:00:05.000Z',
            serverSeq: bootstrap.serverSeq + 10,
            user: bootstrap.user,
            device: bootstrap.device,
            addedCompanies: [],
            removedCompanyIds: [],
            companyUpdates: [
              {
                summary: bootstrap.companies[0]!.summary,
                assignedProjectIds: null,
              },
            ],
            changes: [
              {
                companyId,
                collection: 'financialYears',
                entityId: closedFy.id,
                op: 'upsert',
                record: closedFy,
              },
              {
                companyId,
                collection: 'bills',
                entityId: serverEditedBill.id,
                op: 'upsert',
                record: serverEditedBill,
              },
            ],
          };
          return { status: 200, body: delta };
        }
        throw new Error(`Unexpected server call: ${req.method} ${req.path}`);
      },
    });

    const api = new LocalOfflineApi(store, syncManager);
    await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    // 1. Offline: create & post a voucher in April, edit shared draft bill, and create a party.
    const vCreate = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-04-15',
        narration: 'April shuttering ply adjustment',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 450_000, creditPaise: 0 },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 450_000, partyId: 'pty-1' },
        ],
      },
    });
    const vApril = vCreate.body as Voucher;
    const vPost = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${vApril.id}/post`,
    });
    expect(vPost.status).toBe(200);
    expect((vPost.body as Voucher).number).toBe('SITE04-JV/26-27/0001');

    const bUpdate = await api.handle({
      method: 'PUT',
      path: `/c/${companyId}/bills/${sharedDraftBill.id}`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: sharedDraftBill.supplierInvoiceNumber,
        invoiceDate: sharedDraftBill.invoiceDate,
        dueDate: sharedDraftBill.dueDate,
        narration: 'Offline edited narration by site accountant',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Fe550D 16mm TMT (offline qty update)',
            ledgerId: 'led-steel',
            quantityMilli: 1_500,
            ratePaise: 750_000,
            taxRate: 0,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(bUpdate.status).toBe(200);

    const pCreate = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/parties`,
      body: {
        code: 'SUP-REVOKED',
        name: 'Unauthorized Offline Vendor',
        type: 'supplier',
        contactName: '',
        phone: '',
        email: '',
        address: '',
        stateCode: '36',
        pincode: '',
        pan: '',
        gstin: '',
        paymentTermsDays: 30,
        creditLimitPaise: null,
      },
    });
    expect(pCreate.status).toBe(201);

    // 2. Reconnect & sync: all 3 items are rejected into Sync issues (voucher create+post coalesced into 1 issue!).
    offline = false;
    const syncedStatus = await syncManager.syncNow();
    expect(syncedStatus.pendingCount).toBe(0);
    expect(syncedStatus.issuesCount).toBe(3);

    // Verify zero plaintext leakage of sync issues on disk.
    for (const file of readdirSync(dir).filter((f) => f.startsWith(OFFLINE_DB_FILENAME))) {
      const raw = readFileSync(path.join(dir, file)).toString('utf8');
      expect(raw).not.toContain('April shuttering ply adjustment');
      expect(raw).not.toContain('April 2026 is closed');
      expect(raw).not.toContain('Offline edited narration');
      expect(raw).not.toContain('Auditors cannot create');
    }

    // Rejected April voucher must NOT remain counted in local Trial Balance!
    const tbAfterReject = (
      await api.handle({ method: 'GET', path: `/c/${companyId}/trial-balance?year=fy-1` })
    ).body as TrialBalance;
    expect(tbAfterReject.rows.find((r) => r.ledgerId === 'led-steel')?.debitPaise).toBe(750_000);

    const issuesRes = await api.handle({ method: 'GET', path: '/sync/issues' });
    expect(issuesRes.status).toBe(200);
    const issues = issuesRes.body as SyncIssue[];
    expect(issues).toHaveLength(3);

    const closedIssue = issues.find((i) => i.category === 'closed_period')!;
    const conflictIssue = issues.find((i) => i.category === 'draft_conflict')!;
    const forbiddenIssue = issues.find((i) => i.category === 'revoked_permission')!;

    expect(closedIssue.availableFixes).toEqual(['redate', 'discard']);
    expect(closedIssue.voucherNumber).toBe('SITE04-JV/26-27/0001');
    expect(conflictIssue.availableFixes).toEqual(['overwrite', 'discard']);
    expect(conflictIssue.serverSummary).toContain('Edited on server while desktop offline');
    expect(forbiddenIssue.availableFixes).toEqual(['discard']);

    // 3. Re-dating closed-period voucher into April again is rejected locally without losing the issue.
    const badRedate = await api.handle({
      method: 'POST',
      path: `/sync/issues/${closedIssue.id}/redate`,
      body: { newDate: '2026-04-20' },
    });
    expect(badRedate.status).toBe(422);
    expect(store.countSyncIssues(bootstrap.user.id)).toBe(3);
    expect(store.countOutboxCommands(bootstrap.user.id)).toBe(0);

    // 4. Re-dating into open May succeeds, preserves SITE04-JV/26-27/0001, and clears the issue!
    const goodRedate = await api.handle({
      method: 'POST',
      path: `/sync/issues/${closedIssue.id}/redate`,
      body: { newDate: '2026-05-15' },
    });
    expect(goodRedate.status).toBe(200);
    expect(store.countSyncIssues(bootstrap.user.id)).toBe(2);

    const redatedCommands = store.listOutboxCommands(bootstrap.user.id);
    expect(redatedCommands.map((c) => c.commandType)).toEqual(['voucher.create', 'voucher.post']);
    expect(redatedCommands[1]!.payload).toMatchObject({ number: 'SITE04-JV/26-27/0001' });

    // 5. Overwriting draft conflict queues bill.update with latest server updatedAt!
    const overwriteRes = await api.handle({
      method: 'POST',
      path: `/sync/issues/${conflictIssue.id}/overwrite`,
    });
    expect(overwriteRes.status).toBe(200);
    expect(store.countSyncIssues(bootstrap.user.id)).toBe(1);
    const overwriteCmd = store
      .listOutboxCommands(bootstrap.user.id)
      .find((c) => c.commandType === 'bill.update')!;
    expect((overwriteCmd.payload as { baseUpdatedAt?: string }).baseUpdatedAt).toBe(
      '2026-05-06T12:00:00.000Z',
    );

    // 6. Discarding revoked-permission issue clears Sync issues inbox to 0.
    const discardRes = await api.handle({
      method: 'POST',
      path: `/sync/issues/${forbiddenIssue.id}/discard`,
    });
    expect(discardRes.status).toBe(200);
    expect(store.countSyncIssues(bootstrap.user.id)).toBe(0);

    store.close();
  });

  it('saves attachments locally with AES-256-GCM encryption, replays outbox before uploading, holds sync-issue parents, and retries transient failures', async () => {
    const dir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyId = bootstrap.companies[0]!.summary.id;
    const store = new OfflineStore(dir);
    store.saveBootstrap(bootstrap);

    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const pngBase64 = pngBytes.toString('base64');

    let offline = true;
    let uploadAttempts = 0;
    const callOrder: string[] = [];
    const uploadedPayloads: SyncAttachmentUploadRequest[] = [];

    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => offline,
      retryDelayMs: () => 25,
      fetchFromServer: async (req) => {
        if (offline) throw new Error('Server unreachable');
        if (req.method === 'POST' && req.path === '/sync/push') {
          callOrder.push('push');
          const { commands } = req.body as SyncPushRequest;
          const results: SyncPushResponse['results'] = commands.map((cmd) => {
            if (
              cmd.commandType === 'party.create' &&
              (cmd.payload as { code?: string }).code === 'SUP-REJECT'
            ) {
              return {
                commandId: cmd.commandId,
                companyId: cmd.companyId,
                commandType: cmd.commandType,
                entityId: cmd.entityId,
                status: 'rejected',
                idempotent: false,
                result: null,
                errorCode: 'FORBIDDEN',
                errorMessage: 'Auditors cannot create parties.',
                appliedAt: '2026-11-15T06:00:00.000Z',
              };
            }
            return {
              commandId: cmd.commandId,
              companyId: cmd.companyId,
              commandType: cmd.commandType,
              entityId: cmd.entityId,
              status: 'applied',
              idempotent: false,
              result: null,
              errorCode: null,
              errorMessage: null,
              appliedAt: '2026-11-15T06:00:00.000Z',
            };
          });
          return {
            status: 200,
            body: { results } satisfies SyncPushResponse,
          };
        }

        if (req.method === 'POST' && req.path === '/sync/attachments') {
          callOrder.push('attachment');
          uploadAttempts += 1;
          const payload = req.body as SyncAttachmentUploadRequest;
          if (uploadAttempts === 1) {
            return {
              status: 503,
              body: {
                code: 'UNAVAILABLE',
                message: 'Temporary storage maintenance.',
              },
            };
          }
          uploadedPayloads.push(payload);
          const responseBody: SyncAttachmentUploadResponse = {
            status: 'uploaded',
            idempotent: false,
            document: {
              id: payload.attachmentId,
              category: payload.category,
              fileName: payload.fileName,
              contentType: payload.contentType,
              sizeBytes: pngBytes.length,
              uploadedBy: bootstrap.user.displayName,
              uploadedAt: '2026-11-15T06:00:02.000Z',
            },
          };
          return { status: 201, body: responseBody };
        }

        if (req.method === 'GET' && req.path.startsWith('/sync/changes')) {
          callOrder.push('changes');
          const delta: SyncChangesResponse = {
            syncedAt: '2026-11-15T06:00:03.000Z',
            serverSeq: 20,
            user: bootstrap.user,
            device: bootstrap.device,
            addedCompanies: [],
            removedCompanyIds: [],
            companyUpdates: [
              {
                summary: bootstrap.companies[0]!.summary,
                assignedProjectIds: null,
              },
            ],
            changes: [],
          };
          return { status: 200, body: delta };
        }

        throw new Error(`Unexpected request ${req.method} ${req.path}`);
      },
    });

    const api = new LocalOfflineApi(store, syncManager);
    await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    // 1. Create a draft bill offline and attach a PNG receipt photo.
    const createBillRes = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/bills`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: 'INV-OFF-ATT-01',
        invoiceDate: '2026-05-10',
        dueDate: '2026-06-09',
        narration: 'Site diesel receipt',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Diesel barrels',
            ledgerId: 'led-steel',
            quantityMilli: 2_000,
            ratePaise: 500_000,
            taxRate: 18,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(createBillRes.status).toBe(201);
    const offlineBill = createBillRes.body as Bill;

    // Invalid extension is rejected locally with 400.
    const badAtt = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments`,
      body: {
        category: 'invoice',
        fileName: 'malware.exe',
        contentType: 'application/octet-stream',
        dataBase64: Buffer.from('MZ').toString('base64'),
      },
    });
    expect(badAtt.status).toBe(400);

    // Valid receipt PNG saves locally immediately with uploadState = 'queued'.
    const uploadRes = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments`,
      body: {
        category: 'invoice',
        fileName: 'secret-receipt-photo.png',
        contentType: 'image/png',
        dataBase64: pngBase64,
      },
    });
    expect(uploadRes.status).toBe(201);
    const queuedDoc = uploadRes.body as StoredDocument;
    expect(queuedDoc).toMatchObject({
      fileName: 'secret-receipt-photo.png',
      contentType: 'image/png',
      sizeBytes: pngBytes.length,
      uploadState: 'queued',
    });

    // Create a party that will be rejected on push, and attach a document to it.
    const rejectedPartyRes = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/parties`,
      body: {
        code: 'SUP-REJECT',
        name: 'Held Attachment Vendor',
        type: 'supplier',
        contactName: '',
        phone: '',
        email: '',
        address: '',
        stateCode: '36',
        pincode: '',
        pan: '',
        gstin: '',
        paymentTermsDays: 30,
        creditLimitPaise: null,
      },
    });
    expect(rejectedPartyRes.status).toBe(201);
    const rejectedParty = rejectedPartyRes.body as Party;

    const heldDocRes = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/parties/${rejectedParty.id}/documents`,
      body: {
        category: 'tax_certificate',
        fileName: 'vendor-pan-card.png',
        contentType: 'image/png',
        dataBase64: pngBase64,
      },
    });
    expect(heldDocRes.status).toBe(201);

    // 2. Verify zero plaintext filename or raw PNG header bytes in SQLite files on disk.
    const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    for (const file of readdirSync(dir).filter((f) => f.startsWith(OFFLINE_DB_FILENAME))) {
      const rawBuf = readFileSync(path.join(dir, file));
      const rawUtf8 = rawBuf.toString('utf8');
      expect(rawUtf8).not.toContain('secret-receipt-photo.png');
      expect(rawUtf8).not.toContain('vendor-pan-card.png');
      expect(rawUtf8).not.toContain(pngBase64.slice(0, 24));
      expect(rawBuf.indexOf(pngSignature)).toBe(-1);
    }

    // 3. Offline GET list & content work locally before sync.
    const listOffline = await api.handle({
      method: 'GET',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments`,
    });
    expect(listOffline.status).toBe(200);
    expect(listOffline.body).toEqual([
      expect.objectContaining({
        id: queuedDoc.id,
        fileName: 'secret-receipt-photo.png',
        uploadState: 'queued',
      }),
    ]);

    const contentOffline = await api.handle({
      method: 'GET',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments/${queuedDoc.id}/content`,
    });
    expect(contentOffline.status).toBe(200);
    expect(contentOffline.body).toEqual({
      fileName: 'secret-receipt-photo.png',
      contentType: 'image/png',
      dataBase64: pngBase64,
    } satisfies DocumentContent);

    // 4. Reconnect: outbox pushes FIRST, rejectedParty gets a sync issue (so its attachment is held!),
    //    and bill attachment hits transient 503 on attempt 1 -> stays safely queued & schedules auto-retry!
    offline = false;
    const firstSync = await syncManager.syncNow();
    expect(callOrder.slice(0, 2)).toEqual(['push', 'attachment']);
    expect(firstSync.pendingCount).toBe(0);
    expect(firstSync.issuesCount).toBe(1);
    expect(firstSync.pendingAttachmentsCount).toBe(2);
    expect(firstSync.lastAttachmentError).toBe('Temporary storage maintenance.');

    const listRetrying = await api.handle({
      method: 'GET',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments`,
    });
    expect(listRetrying.body).toEqual([
      expect.objectContaining({
        id: queuedDoc.id,
        uploadState: 'failed',
        uploadError: 'Temporary storage maintenance.',
      }),
    ]);

    // Wait for automatic background timer retry to upload the bill attachment cleanly!
    const deadline = Date.now() + 2_000;
    while (Date.now() < deadline) {
      const st = await syncManager.status();
      if (st.pendingAttachmentsCount === 1 && !st.syncing) break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const afterRetryStatus = await syncManager.status();
    expect(afterRetryStatus.pendingAttachmentsCount).toBe(1); // Only the held sync-issue party doc remains!
    expect(afterRetryStatus.lastAttachmentError).toBeNull();
    expect(uploadedPayloads).toHaveLength(1);
    expect(uploadedPayloads[0]!.attachmentId).toBe(queuedDoc.id);

    // Bill attachment is now marked synced locally and its cached blob is still readable offline.
    offline = true;
    const listAfterSync = await api.handle({
      method: 'GET',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments`,
    });
    expect(listAfterSync.body).toEqual([
      expect.objectContaining({
        id: queuedDoc.id,
        fileName: 'secret-receipt-photo.png',
      }),
    ]);
    expect((listAfterSync.body as StoredDocument[])[0]!.uploadState).toBeUndefined();

    const contentAfterSync = await api.handle({
      method: 'GET',
      path: `/c/${companyId}/bills/${offlineBill.id}/attachments/${queuedDoc.id}/content`,
    });
    expect(contentAfterSync.status).toBe(200);
    expect((contentAfterSync.body as DocumentContent).dataBase64).toBe(pngBase64);

    // 5. Discarding the rejected offline-created party cleans up its orphaned held attachment!
    const issues = (await api.handle({ method: 'GET', path: '/sync/issues' })).body as SyncIssue[];
    expect(issues).toHaveLength(1);
    const discardHeld = await api.handle({
      method: 'POST',
      path: `/sync/issues/${issues[0]!.id}/discard`,
    });
    expect(discardHeld.status).toBe(200);
    expect((await syncManager.status()).pendingAttachmentsCount).toBe(0);

    syncManager.dispose();
    store.close();
  });

  it('enforces configurable offline time limits at Day 3, Day 7, and Day 14, and restores normal access after syncing', async () => {
    const userDataDir = createTempDir();
    const baseSyncedAt = '2026-06-01T09:00:00.000Z';
    const baseMs = Date.parse(baseSyncedAt);
    let currentMs = baseMs;
    let offline = true;

    const bootstrap = await makeBootstrap('CorrectHorseBattery99!', baseSyncedAt);
    const companyId = bootstrap.companies[0]!.summary.id;

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);

    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => offline,
      now: () => new Date(currentMs),
      fetchFromServer: async (req) => {
        if (req.method === 'POST' && req.path === '/sync/push') {
          const { commands } = req.body as SyncPushRequest;
          return {
            status: 200,
            body: {
              results: commands.map((cmd) => ({
                commandId: cmd.commandId,
                companyId: cmd.companyId,
                commandType: cmd.commandType,
                entityId: cmd.entityId,
                status: 'applied',
                idempotent: false,
                result: null,
                errorCode: null,
                errorMessage: null,
                appliedAt: new Date(currentMs).toISOString(),
              })),
            } satisfies SyncPushResponse,
          };
        }
        if (req.method === 'GET' && req.path.startsWith('/sync/changes')) {
          return {
            status: 200,
            body: {
              syncedAt: new Date(currentMs).toISOString(),
              serverSeq: 1794650500000,
              user: bootstrap.user,
              device: bootstrap.device,
              offlineLimits: { reminderDays: 2, postingBlockedDays: 5, readOnlyDays: 10 },
              addedCompanies: [],
              removedCompanyIds: [],
              companyUpdates: [],
              changes: [],
            } satisfies SyncChangesResponse,
          };
        }
        throw new Error(`Unexpected request ${req.method} ${req.path}`);
      },
    });
    const api = new LocalOfflineApi(store, syncManager, () => new Date(currentMs));

    const loginRes = await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'priya.nair@deccaninfra.example', password: 'CorrectHorseBattery99!' },
    });
    expect(loginRes.status).toBe(200);

    // Day 0 -> normal
    const day0 = (await api.handle({ method: 'GET', path: '/sync/status' })).body as SyncStatus;
    expect(day0.offlineLimitState.stage).toBe('normal');
    expect(day0.offlineLimitState.message).toBeNull();

    // Advance to Day 3 -> reminder banner, offline posting still works after signing in
    currentMs = baseMs + 3 * 86_400_000;
    const day3Login = await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'priya.nair@deccaninfra.example', password: 'CorrectHorseBattery99!' },
    });
    expect(day3Login.status).toBe(200);

    const day3 = (await api.handle({ method: 'GET', path: '/sync/status' })).body as SyncStatus;
    expect(day3.offlineLimitState.stage).toBe('reminder');
    expect(day3.offlineLimitState.offlineDays).toBe(3);
    expect(day3.offlineLimitState.message).toContain('3 days ago');

    const day3Draft = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-06-04',
        narration: 'Day 3 offline voucher',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 100_000, creditPaise: 0, dimensions: {} },
          {
            ledgerId: 'led-ap',
            debitPaise: 0,
            creditPaise: 100_000,
            dimensions: {},
            partyId: 'pty-1',
          },
        ],
      },
    });
    expect(day3Draft.status).toBe(201);
    const day3Post = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${(day3Draft.body as Voucher).id}/post`,
    });
    expect(day3Post.status).toBe(200);
    expect((day3Post.body as Voucher).status).toBe('posted');

    // Advance to Day 7 -> posting_blocked: drafts can still be saved, posting is rejected
    currentMs = baseMs + 7 * 86_400_000;
    const day7Login = await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'priya.nair@deccaninfra.example', password: 'CorrectHorseBattery99!' },
    });
    expect(day7Login.status).toBe(200);

    const day7 = (await api.handle({ method: 'GET', path: '/sync/status' })).body as SyncStatus;
    expect(day7.offlineLimitState.stage).toBe('posting_blocked');
    expect(day7.offlineLimitState.offlineDays).toBe(7);

    const day7Draft = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-06-08',
        narration: 'Day 7 draft voucher',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 120_000, creditPaise: 0, dimensions: {} },
          {
            ledgerId: 'led-ap',
            debitPaise: 0,
            creditPaise: 120_000,
            dimensions: {},
            partyId: 'pty-1',
          },
        ],
      },
    });
    expect(day7Draft.status).toBe(201);

    const day7Post = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers/${(day7Draft.body as Voucher).id}/post`,
    });
    expect(day7Post.status).toBe(403);
    expect(day7Post.body).toMatchObject({ code: 'OFFLINE_POSTING_BLOCKED' });

    // Advance to Day 14 -> read_only: all offline write mutations rejected, reads & login still work
    currentMs = baseMs + 14 * 86_400_000;
    const day14 = (await api.handle({ method: 'GET', path: '/sync/status' })).body as SyncStatus;
    expect(day14.offlineLimitState.stage).toBe('read_only');
    expect(day14.offlineLimitState.offlineDays).toBe(14);

    // Re-login offline at Day 14 still works so users can view records
    await api.handle({ method: 'POST', path: '/auth/logout' });
    const day14Login = await api.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'priya.nair@deccaninfra.example', password: 'CorrectHorseBattery99!' },
    });
    expect(day14Login.status).toBe(200);

    const day14CreateVoucher = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-06-15',
        narration: 'Blocked at day 14',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 50_000, creditPaise: 0, dimensions: {} },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 50_000, dimensions: {} },
        ],
      },
    });
    expect(day14CreateVoucher.status).toBe(403);
    expect(day14CreateVoucher.body).toEqual({
      code: 'OFFLINE_READ_ONLY',
      message: 'Offline time limit reached (14 days). Reconnect and sync to make changes.',
    });

    const day14CreateParty = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/parties`,
      body: { code: 'SUP-14', name: 'Blocked Supplier', type: 'supplier' },
    });
    expect(day14CreateParty.status).toBe(403);
    expect(day14CreateParty.body).toMatchObject({ code: 'OFFLINE_READ_ONLY' });

    // Safe read-only endpoints still work in read_only mode
    const day14Ledgers = await api.handle({ method: 'GET', path: `/c/${companyId}/ledgers` });
    expect(day14Ledgers.status).toBe(200);
    const day14RunRecurring = await api.handle({
      method: 'POST',
      path: `/c/${companyId}/recurring-bills/run`,
      body: {},
    });
    expect(day14RunRecurring.status).toBe(200);

    // Reconnect and sync -> restores normal stage and persists updated server offlineLimits (2/5/10)
    offline = false;
    const synced = await syncManager.syncNow();
    expect(synced.offlineLimitState.stage).toBe('normal');
    expect(synced.offlineLimitState.limits).toEqual({
      reminderDays: 2,
      postingBlockedDays: 5,
      readOnlyDays: 10,
    });

    // Disconnect again and advance 5 days -> hits custom postingBlockedDays (5 days)
    offline = true;
    currentMs += 5 * 86_400_000;
    const customDay5 = await syncManager.status();
    expect(customDay5.offlineLimitState.stage).toBe('posting_blocked');

    syncManager.dispose();
    store.close();
  });

  it('physically wipes offline.db, rotates master key and device identity, clears outbox/session, and records wipedByAdmin on de-registration', async () => {
    const userDataDir = createTempDir();
    const initialDevice = loadDeviceIdentity(userDataDir);
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    bootstrap.device = { ...bootstrap.device, id: initialDevice.id };
    const companyId = bootstrap.companies[0]!.summary.id;

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);

    const keyBeforeWipe = readFileSync(path.join(userDataDir, 'offline.key'));
    let currentDevice = initialDevice;
    let offline = true;

    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => offline,
      getDeviceId: () => currentDevice.id,
      onDeviceDeregistered: async () => {
        syncManager.resetForWipe();
        localApi.resetForWipe();
        store.wipeAndReset({
          wipedAt: '2026-11-15T10:00:00.000Z',
          previousDeviceId: currentDevice.id,
        });
        currentDevice = rotateDeviceIdentity(userDataDir);
      },
      fetchFromServer: async () => ({
        status: 403,
        body: {
          code: 'DEVICE_DEREGISTERED',
          message: 'This device has been de-registered by an administrator.',
        },
      }),
    });

    const localApi = new LocalOfflineApi(store, syncManager);
    const loginRes = await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });
    expect(loginRes.status).toBe(200);

    // Queue an offline draft bill and attachment blob before de-registration.
    const draftRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/bills`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: 'WIPE-TEST-001',
        invoiceDate: '2026-11-14',
        dueDate: '2026-12-14',
        narration: 'Sensitive offline draft before remote wipe',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'Sensitive item',
            ledgerId: 'led-steel',
            quantityMilli: 1_000,
            ratePaise: 100_000,
            taxRate: 0,
            projectId: null,
            siteId: null,
          },
        ],
      },
    });
    expect(draftRes.status).toBe(201);
    const draftBill = draftRes.body as Bill;
    const attachRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/bills/${draftBill.id}/attachments`,
      body: {
        category: 'invoice',
        fileName: 'secret-quote.pdf',
        contentType: 'application/pdf',
        dataBase64: Buffer.from('CONFIDENTIAL-QUOTE-BYTES').toString('base64'),
      },
    });
    expect(attachRes.status).toBe(201);
    expect(store.countOutboxCommands(bootstrap.user.id)).toBe(1);
    expect(store.countQueuedAttachments(bootstrap.user.id)).toBe(1);
    expect(store.isOfflineReady()).toBe(true);

    // Reconnect: server responds DEVICE_DEREGISTERED -> triggers full local wipe + identity rotation.
    offline = false;
    const postWipeStatus = await syncManager.syncNow();
    expect(postWipeStatus.offlineReady).toBe(false);
    expect(postWipeStatus.companiesCount).toBe(0);
    expect(postWipeStatus.pendingCount).toBe(0);
    expect(postWipeStatus.pendingAttachmentsCount).toBe(0);
    expect(postWipeStatus.issuesCount).toBe(0);
    expect(postWipeStatus.wipedByAdmin).toBe(true);
    expect(postWipeStatus.wipedAt).toBe('2026-11-15T10:00:00.000Z');
    expect(postWipeStatus.deviceId).toBe(currentDevice.id);
    expect(currentDevice.id).not.toBe(initialDevice.id);
    expect(currentDevice.token).not.toBe(initialDevice.token);
    expect(loadDeviceIdentity(userDataDir).id).toBe(currentDevice.id);

    // Master key was rotated and all cached data is gone.
    const keyAfterWipe = readFileSync(path.join(userDataDir, 'offline.key'));
    expect(keyAfterWipe.equals(keyBeforeWipe)).toBe(false);
    expect(store.getDevice()).toBeNull();
    expect(store.loadCompanyData(bootstrap.user.id, companyId)).toBeNull();
    expect(store.countOutboxCommands()).toBe(0);
    expect(store.countQueuedAttachments()).toBe(0);

    // Active local session is gone and offline login with cached credentials fails.
    offline = true;
    const sessionAfterWipe = await localApi.handle({ method: 'GET', path: '/auth/session' });
    expect(sessionAfterWipe.status).toBe(401);
    const offlineLoginAfterWipe = await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });
    expect(offlineLoginAfterWipe.status).toBe(403);

    // Fresh registration clears wipedByAdmin notice.
    store.clearWipedNotice();
    expect(store.getWipedNotice()).toBeNull();
    expect((await syncManager.status()).wipedByAdmin).toBe(false);

    syncManager.dispose();
    store.close();
  });

  it('tracks distinct unsynced posted entries per company and clears after sync', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!', '2026-11-14T10:00:00.000Z');
    const companyA = bootstrap.companies[0]!;
    const companyAId = companyA.summary.id;
    const companyBId = '019a0000-0000-7000-8000-000000000020';
    bootstrap.companies.push({
      ...companyA,
      summary: {
        ...companyA.summary,
        id: companyBId,
        code: 'KONKAN',
        legalName: 'Konkan Marine Civil Pvt Ltd',
      },
      profile: {
        ...companyA.profile,
        id: companyBId,
        code: 'KONKAN',
        legalName: 'Konkan Marine Civil Pvt Ltd',
      },
      vouchers: [],
      bills: [],
      invoices: [],
    });

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);

    let offline = true;
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => offline,
      now: () => new Date('2026-11-14T12:00:00.000Z'),
      fetchFromServer: async (req) => {
        if (req.method === 'POST' && req.path === '/sync/push') {
          const { commands } = req.body as SyncPushRequest;
          const results: SyncPushResponse['results'] = commands.map((cmd) => ({
            commandId: cmd.commandId,
            companyId: cmd.companyId,
            commandType: cmd.commandType,
            entityId: cmd.entityId,
            status: 'applied',
            idempotent: false,
            result: null,
            errorCode: null,
            errorMessage: null,
            appliedAt: '2026-11-14T12:05:00.000Z',
          }));
          return { status: 200, body: { results } satisfies SyncPushResponse };
        }
        if (req.method === 'GET' && req.path.startsWith('/sync/changes')) {
          const delta: SyncChangesResponse = {
            syncedAt: '2026-11-14T12:05:01.000Z',
            serverSeq: 1794650500000,
            user: bootstrap.user,
            device: bootstrap.device,
            addedCompanies: [],
            removedCompanyIds: [],
            companyUpdates: [],
            changes: [],
          };
          return { status: 200, body: delta };
        }
        return { status: 404, body: null };
      },
    });

    const localApi = new LocalOfflineApi(
      store,
      syncManager,
      () => new Date('2026-11-14T12:00:00.000Z'),
    );
    const loginRes = await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });
    expect(loginRes.status).toBe(200);

    // 1. Initially 0 unsynced entries in both companies.
    expect((await syncManager.status()).unsyncedPostedByCompany).toEqual({});

    // 2. Saving an offline draft voucher (not posted) -> pendingCount = 1, unsyncedPostedByCompany = 0.
    const draftRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyAId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-11-14',
        narration: 'Unposted offline draft',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 50_000, creditPaise: 0 },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 50_000 },
        ],
      },
    });
    expect(draftRes.status).toBe(201);
    const statusAfterDraft = await syncManager.status();
    expect(statusAfterDraft.pendingCount).toBe(1);
    expect(statusAfterDraft.unsyncedPostedByCompany).toEqual({});

    // 3. Creating + posting 1 voucher offline -> pendingCount = 3, unsyncedPostedByCompany[A] = 1, [B] = 0.
    const createPost1 = await localApi.handle({
      method: 'POST',
      path: `/c/${companyAId}/vouchers`,
      body: {
        type: 'journal',
        voucherDate: '2026-11-14',
        narration: 'First posted offline entry',
        lines: [
          { ledgerId: 'led-steel', debitPaise: 150_000, creditPaise: 0 },
          { ledgerId: 'led-ap', debitPaise: 0, creditPaise: 150_000 },
        ],
      },
    });
    expect(createPost1.status).toBe(201);
    const vch1 = createPost1.body as Voucher;
    const post1 = await localApi.handle({
      method: 'POST',
      path: `/c/${companyAId}/vouchers/${vch1.id}/post`,
    });
    expect(post1.status).toBe(200);

    const statusAfterOnePosted = await syncManager.status();
    expect(statusAfterOnePosted.pendingCount).toBe(3);
    expect(statusAfterOnePosted.unsyncedPostedByCompany).toEqual({ [companyAId]: 1 });
    expect(statusAfterOnePosted.unsyncedPostedByCompany[companyBId] ?? 0).toBe(0);

    // 4. Posting a second voucher (posting the earlier draft) -> unsyncedPostedByCompany[A] = 2, [B] = 0.
    const draftVoucher = draftRes.body as Voucher;
    const post2 = await localApi.handle({
      method: 'POST',
      path: `/c/${companyAId}/vouchers/${draftVoucher.id}/post`,
    });
    expect(post2.status).toBe(200);

    const statusAfterTwoPosted = await syncManager.status();
    expect(statusAfterTwoPosted.pendingCount).toBe(4);
    expect(statusAfterTwoPosted.unsyncedPostedByCompany).toEqual({ [companyAId]: 2 });
    expect(statusAfterTwoPosted.unsyncedPostedByCompany[companyBId] ?? 0).toBe(0);

    // 5. Reconnect and sync -> pendingCount = 0 and unsyncedPostedByCompany clears to {}.
    offline = false;
    const syncedStatus = await syncManager.syncNow();
    expect(syncedStatus.offline).toBe(false);
    expect(syncedStatus.pendingCount).toBe(0);
    expect(syncedStatus.unsyncedPostedByCompany).toEqual({});

    syncManager.dispose();
    store.close();
  });

  it('configures TA/DA grades offline, enforces permitted claim methods, and calculates 120 km × rate + DA', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyId = bootstrap.companies[0]!.summary.id;

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const localApi = new LocalOfflineApi(store, syncManager);
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const createS1 = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/tada-grades`,
      body: {
        code: 'S1',
        name: 'Site Engineer',
        perKmRatePaise: 1_200,
        dailyAllowancePaise: 80_000,
        allowActual: false,
        allowRate: true,
      },
    });
    expect(createS1.status).toBe(201);
    const s1Grade = createS1.body as { id: string; code: string };

    const createEmp = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/parties`,
      body: {
        code: 'EMP-10',
        name: 'Anil Deshmukh',
        type: 'employee',
        gradeId: s1Grade.id,
      },
    });
    expect(createEmp.status).toBe(201);
    const emp = createEmp.body as Party;
    expect(emp.gradeId).toBe(s1Grade.id);

    // Actual method is rejected for rate-only grade S1
    const rejectedActual = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/claims`,
      body: {
        employeeId: emp.id,
        method: 'actual',
        fromDate: '2026-11-12',
        toDate: '2026-11-12',
        purpose: 'Bridge pier inspection',
        origin: 'Pune',
        destination: 'Satara',
        lines: [
          {
            expenseDate: '2026-11-12',
            lineType: 'taxi',
            description: 'Cab',
            amountPaise: 50_000,
          },
        ],
      },
    });
    expect(rejectedActual.status).toBe(400);

    // Fixed-rate claim: 120 km × ₹12/km (₹1,440) + 1 day × ₹800/day (₹800) = ₹2,240
    const createdClaimRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/claims`,
      body: {
        employeeId: emp.id,
        method: 'rate',
        fromDate: '2026-11-12',
        toDate: '2026-11-12',
        purpose: 'Bridge pier inspection',
        origin: 'Pune',
        destination: 'Satara',
        lines: [],
        distanceKmMilli: 120_000,
        daysMilli: 1_000,
      },
    });
    expect(createdClaimRes.status).toBe(201);
    const claim = createdClaimRes.body as {
      kmAllowancePaise: number;
      dailyAllowanceTotalPaise: number;
      totalPaise: number;
      missingReceiptCount: number;
    };
    expect(claim.kmAllowancePaise).toBe(144_000);
    expect(claim.dailyAllowanceTotalPaise).toBe(80_000);
    expect(claim.totalPaise).toBe(224_000);
    expect(claim.missingReceiptCount).toBe(0);

    syncManager.dispose();
    store.close();
  });

  it('serves project profitability offline using synced invoices, credit notes, direct costs, and overheads', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const company = bootstrap.companies[0]!;
    const companyId = company.summary.id;
    const projectId = '019a0000-0000-7000-8000-000000000501';

    company.projects.push({
      id: projectId,
      companyId,
      code: 'PRJ-509',
      name: 'Flyover Package',
      status: 'active',
      clientId: 'pty-cust',
      clientName: 'CUS-01 · Metro Rail',
      location: 'Hyderabad',
      managerUserId: null,
      managerName: null,
      contractValuePaise: 100_000_000,
      startDate: '2026-04-01',
      endDate: null,
      notes: '',
      budgets: {
        labour: 0,
        subcontractor: 0,
        material: 0,
        equipment: 0,
        travel: 0,
        other: 0,
      },
      totalBudgetPaise: 0,
      siteCount: 1,
      createdAt: '2026-04-01T00:00:00.000Z',
      members: [],
      sites: [
        {
          id: 'site-1',
          projectId,
          code: 'S1',
          name: 'Pier Zone',
          location: 'Hyderabad',
          managerUserId: null,
          managerName: null,
          status: 'active',
          active: true,
          createdAt: '2026-04-01T00:00:00.000Z',
        },
      ],
      attendance: [],
      equipmentHires: [
        {
          id: 'hire-1',
          projectId,
          siteId: 'site-1',
          siteCode: 'S1',
          siteName: 'Pier Zone',
          equipment: 'Crane',
          supplierId: null,
          supplierName: null,
          billId: null,
          startDate: '2026-11-10',
          endDate: null,
          rateBasis: 'day',
          ratePaise: 2_000_000,
          durationMilli: 10_000,
          amountPaise: 20_000_000,
          reference: '',
          notes: '',
          createdAt: '2026-11-10T00:00:00.000Z',
        },
      ],
      overheads: [
        {
          id: 'ovh-1',
          companyId,
          projectId,
          allocationDate: '2026-11-14',
          description: 'HO engineering share',
          amountPaise: 5_000_000,
          notes: 'Monthly share',
          createdBy: bootstrap.user.id,
          createdAt: '2026-11-14T00:00:00.000Z',
        },
      ],
    });
    company.bills[0]!.lines[0]!.projectId = projectId;
    company.invoices.push(
      {
        id: 'inv-posted',
        invoiceNumber: 'INV-00001',
        partyId: 'pty-cust',
        partyName: 'CUS-01 · Metro Rail',
        invoiceDate: '2026-11-12',
        dueDate: '2026-12-12',
        projectId,
        projectName: 'PRJ-509 · Flyover Package',
        siteId: null,
        siteName: null,
        placeOfSupply: '36',
        interState: false,
        status: 'posted',
        narration: 'RA 1',
        subtotalPaise: 60_000_000,
        taxPaise: 10_800_000,
        totalPaise: 70_800_000,
        cgstPaise: 5_400_000,
        sgstPaise: 5_400_000,
        igstPaise: 0,
        retentionRateBp: 0,
        retentionPaise: 0,
        retentionReleaseDate: null,
        retentionReleasedPaise: 0,
        retentionLedgerId: null,
        retentionLedgerName: null,
        receivedPaise: 0,
        creditNotePaise: 5_900_000,
        nettedPaise: 0,
        createdAt: '2026-11-12T00:00:00.000Z',
        voucher: { id: 'vch-inv', number: 'JV/26-27/0099' },
        receipts: [],
        creditNotes: [
          {
            id: 'cn-1',
            invoiceId: 'inv-posted',
            creditNoteNumber: 'CN-00001',
            noteDate: '2026-11-13',
            reason: 'Rate revision',
            returnLedgerId: 'led-rev',
            returnLedgerName: 'Contract Revenue',
            amountPaise: 5_000_000,
            taxRate: 18,
            taxPaise: 900_000,
            totalPaise: 5_900_000,
            voucher: { id: 'vch-cn', number: 'JV/26-27/0100' },
            createdAt: '2026-11-13T00:00:00.000Z',
          },
        ],
        retentionReleases: [],
        nettings: [],
        lines: [],
      },
      {
        id: 'inv-draft',
        invoiceNumber: 'INV-00002',
        partyId: 'pty-cust',
        partyName: 'CUS-01 · Metro Rail',
        invoiceDate: '2026-11-14',
        dueDate: '2026-12-14',
        projectId,
        projectName: 'PRJ-509 · Flyover Package',
        siteId: null,
        siteName: null,
        placeOfSupply: '36',
        interState: false,
        status: 'draft',
        narration: 'Draft RA 2',
        subtotalPaise: 20_000_000,
        taxPaise: 0,
        totalPaise: 20_000_000,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        retentionRateBp: 0,
        retentionPaise: 0,
        retentionReleaseDate: null,
        retentionReleasedPaise: 0,
        retentionLedgerId: null,
        retentionLedgerName: null,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
        createdAt: '2026-11-14T00:00:00.000Z',
        voucher: null,
        receipts: [],
        creditNotes: [],
        retentionReleases: [],
        nettings: [],
        lines: [],
      },
    );

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const localApi = new LocalOfflineApi(store, syncManager);
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const res = await localApi.handle({
      method: 'GET',
      path: `/c/${companyId}/projects/${projectId}/profitability`,
    });
    expect(res.status).toBe(200);
    const report = res.body as ProjectProfitabilityReport;
    // Billed revenue = 60,000,000 - 5,000,000 = 55,000,000 (draft excluded)
    // Direct costs = bill-1 (750,000) + equipment hire (20,000,000) = 20,750,000
    // Overheads = 5,000,000 -> total costs = 25,750,000
    // Net margin = 55,000,000 - 25,750,000 = 29,250,000 -> 53.18%
    expect(report).toMatchObject({
      projectId,
      contractValuePaise: 100_000_000,
      billedRevenuePaise: 55_000_000,
      unbilledContractPaise: 45_000_000,
      directCostsPaise: 20_750_000,
      allocatedOverheadsPaise: 5_000_000,
      totalCostsPaise: 25_750_000,
      grossMarginPaise: 34_250_000,
      marginPaise: 29_250_000,
      marginPercent: 53.18,
    });
    expect(report.overheads).toHaveLength(1);
    expect(report.invoices).toHaveLength(1);
    expect(report.creditNotes).toHaveLength(1);

    syncManager.dispose();
    store.close();
  });

  it('serves owner dashboard offline for owners and rejects non-owners with 403', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const companyA = bootstrap.companies[0]!;
    const companyAId = companyA.summary.id;
    const companyBId = '019a0000-0000-7000-8000-000000000020';

    // Non-owner is blocked with 403.
    const nonOwnerStore = new OfflineStore(userDataDir);
    nonOwnerStore.saveBootstrap(bootstrap);
    const nonOwnerSync = new SyncManager({
      store: nonOwnerStore,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const nonOwnerApi = new LocalOfflineApi(nonOwnerStore, nonOwnerSync);
    await nonOwnerApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });
    const denied = await nonOwnerApi.handle({ method: 'GET', path: '/owner/dashboard' });
    expect(denied.status).toBe(403);
    nonOwnerSync.dispose();
    nonOwnerStore.close();

    // Owner bootstrap with Bank Accounts + posted voucher + pending approval.
    const ownerDir = createTempDir();
    const ownerBootstrap = await makeBootstrap('CorrectHorseBattery99!');
    ownerBootstrap.user.isOwner = true;
    const compA = ownerBootstrap.companies[0]!;
    compA.summary.role = null;
    compA.ledgerGroups.push({
      id: 'grp-bank-a',
      companyId: companyAId,
      name: 'Bank Accounts',
      nature: 'asset',
      parentId: null,
      isPrimary: false,
      createdAt: '2026-04-01T00:00:00.000Z',
    });
    compA.ledgers.push({
      id: 'led-bank-a',
      companyId: companyAId,
      name: 'Alpha HDFC',
      groupId: 'grp-bank-a',
      nature: 'asset',
      balancePaise: 5_000_000,
      requiredDimensions: [],
      createdAt: '2026-04-01T00:00:00.000Z',
    });
    compA.financialYears = [
      {
        id: 'fy-a',
        companyId: companyAId,
        label: 'FY 2026-27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        status: 'open',
        closedBy: null,
        closedAt: null,
        closingVoucher: null,
        periods: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
    ];
    compA.vouchers.push({
      id: 'vch-a1',
      type: 'journal',
      status: 'posted',
      number: 'JV-0001',
      voucherDate: '2026-05-01',
      narration: 'Expense & Bank',
      totalPaise: 1_200_000,
      postedAt: '2026-05-01T00:00:00.000Z',
      reversalOf: null,
      reversedBy: null,
      lines: [
        {
          lineNo: 1,
          ledgerId: 'led-steel',
          ledgerName: 'TMT Steel Reinforcement',
          debitPaise: 1_200_000,
          creditPaise: 0,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
        {
          lineNo: 2,
          ledgerId: 'led-bank-a',
          ledgerName: 'Alpha HDFC',
          debitPaise: 0,
          creditPaise: 1_200_000,
          dimensions: {},
          tags: [],
          partyId: null,
          partyName: null,
        },
      ],
    });
    compA.openingBalances = {
      year: {
        id: 'fy-a',
        companyId: companyAId,
        label: 'FY 2026-27',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        status: 'open',
        closedBy: null,
        closedAt: null,
        closingVoucher: null,
        periods: [],
        createdAt: '2026-04-01T00:00:00.000Z',
      },
      lines: [
        {
          ledgerId: 'led-bank-a',
          ledgerName: 'Alpha HDFC',
          projectId: null,
          projectCode: null,
          debitPaise: 5_000_000,
          creditPaise: 0,
        },
      ],
    };
    const compB = structuredClone(compA);
    compB.summary = {
      id: companyBId,
      code: 'BETA',
      legalName: 'Beta Infra Pvt Ltd',
      status: 'active',
      role: null,
    };
    compB.profile = {
      ...compB.profile,
      id: companyBId,
      code: 'BETA',
      legalName: 'Beta Infra Pvt Ltd',
    };
    compB.vouchers = [];
    compB.openingBalances = {
      ...compB.openingBalances,
      lines: [
        {
          ...compB.openingBalances.lines[0]!,
          debitPaise: 2_000_000,
        },
      ],
    };
    ownerBootstrap.companies.push(compB);

    const ownerStore = new OfflineStore(ownerDir);
    ownerStore.saveBootstrap(ownerBootstrap);
    const ownerSync = new SyncManager({
      store: ownerStore,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const ownerApi = new LocalOfflineApi(
      ownerStore,
      ownerSync,
      () => new Date('2026-05-10T10:00:00Z'),
    );
    await ownerApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: ownerBootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const combinedRes = await ownerApi.handle({
      method: 'GET',
      path: `/owner/dashboard?companyIds=${companyAId},${companyBId}&from=2026-04-01&to=2026-05-10&asAt=2026-05-10`,
    });
    expect(combinedRes.status).toBe(200);
    const dashboard = combinedRes.body as OwnerDashboardResponse;
    expect(dashboard.companies).toHaveLength(2);
    // Alpha bank = 5,000,000 - 1,200,000 = 3,800,000; Beta bank = 2,000,000 -> total 5,800,000
    expect(dashboard.totals.cashAndBankPaise).toBe(5_800_000);
    expect(dashboard.totals.expensesPaise).toBe(1_200_000);

    const singleRes = await ownerApi.handle({
      method: 'GET',
      path: `/owner/dashboard?companyIds=${companyAId}&from=2026-04-01&to=2026-05-10&asAt=2026-05-10`,
    });
    expect(singleRes.status).toBe(200);
    const single = singleRes.body as OwnerDashboardResponse;
    expect(single.companies).toHaveLength(1);
    expect(single.totals.cashAndBankPaise).toBe(3_800_000);

    ownerSync.dispose();
    ownerStore.close();
  });

  it('evaluates offline alerts (low petty cash, budget overrun, overdue) and persists muted preferences across reload', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const company = bootstrap.companies[0]!;
    const companyId = company.summary.id;
    company.summary.role = null;

    company.pettyCashFunds = [
      {
        id: 'pc-fund-1',
        companyId,
        name: 'Site Petty Cash',
        custodianId: 'emp-1',
        custodianCode: 'EMP-1',
        custodianName: 'Raju',
        ledgerId: 'led-cash',
        ledgerName: 'Petty Cash',
        authorizedFloatPaise: 1_000_000,
        departmentId: null,
        departmentName: null,
        projectId: null,
        projectName: null,
        siteId: null,
        siteName: null,
        active: true,
        openingBalancePaise: 0,
        totalFloatsAndReplenishmentsPaise: 1_000_000,
        totalVouchersPaise: 850_000,
        totalAdjustmentsPaise: 0,
        expectedBalancePaise: 150_000,
        imprestTopUpNeededPaise: 850_000,
        lastReconciledDate: null,
        lastCountedPaise: null,
        createdAt: '2026-05-01T00:00:00.000Z',
        updatedAt: '2026-05-02T00:00:00.000Z',
        entries: [],
        reconciliations: [],
      },
    ];

    company.projects = [
      {
        id: 'proj-over-1',
        companyId,
        code: 'PRJ-01',
        name: 'Metro Viaduct',
        status: 'active',
        clientId: null,
        clientName: null,
        location: '',
        managerUserId: null,
        managerName: null,
        contractValuePaise: 10_000_000,
        billingMarkupType: 'none',
        billingMarkupRateBp: 0,
        billingMarkupFixedPaise: 0,
        startDate: '2026-04-01',
        endDate: null,
        notes: '',
        budgets: {
          labour: 0,
          subcontractor: 0,
          material: 500_000,
          equipment: 0,
          travel: 0,
          other: 0,
        },
        totalBudgetPaise: 500_000,
        siteCount: 0,
        createdAt: '2026-04-01T00:00:00.000Z',
        members: [],
        sites: [],
        attendance: [],
        overheads: [],
        variations: [],
        milestones: [],
      },
    ];

    company.bills = [
      {
        id: 'bill-over-1',
        partyId: 'sup-1',
        partyName: 'SUP-1 · Cement Co',
        supplierInvoiceNumber: 'SUP/99',
        invoiceDate: '2026-04-05',
        dueDate: '2026-04-20',
        status: 'posted',
        subtotalPaise: 650_000,
        taxPaise: 0,
        totalPaise: 650_000,
        tdsPaise: 0,
        paidPaise: 0,
        debitNotePaise: 0,
        nettedPaise: 0,
        narration: 'Cement',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            lineNo: 1,
            description: 'OPC Cement',
            ledgerId: 'led-steel',
            ledgerName: 'Steel & Cement',
            quantityMilli: 1000,
            ratePaise: 650_000,
            taxRate: 0,
            amountPaise: 650_000,
            taxPaise: 0,
            projectId: 'proj-over-1',
            siteId: null,
            costCategory: 'material',
          },
        ],
        createdAt: '2026-04-05T00:00:00.000Z',
        voucher: { id: 'vch-bill-1', number: 'JV/1' },
        payments: [],
        debitNotes: [],
        nettings: [],
        recurringBillId: null,
      },
    ];

    let store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    let syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    let localApi = new LocalOfflineApi(store, syncManager, () => new Date('2026-05-10T10:00:00Z'));
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const initialRes = await localApi.handle({ method: 'GET', path: '/notifications' });
    expect(initialRes.status).toBe(200);
    const initial = initialRes.body as NotificationsResponse;
    expect(initial.activeCount).toBe(3);
    expect(initial.alerts.map((a) => a.alertType).sort()).toEqual([
      'budget_overrun',
      'low_petty_cash',
      'overdue_payable',
    ]);

    // Mute low_petty_cash offline
    const muteRes = await localApi.handle({
      method: 'PUT',
      path: '/notifications/preferences',
      body: { alertType: 'low_petty_cash', inAppEnabled: false },
    });
    expect(muteRes.status).toBe(200);
    const muted = muteRes.body as NotificationsResponse;
    expect(muted.activeCount).toBe(2);
    expect(muted.mutedCount).toBe(1);
    expect(muted.alerts.some((a) => a.alertType === 'low_petty_cash')).toBe(false);

    syncManager.dispose();
    store.close();

    // Reopen encrypted store offline and verify mute persisted across reload and sync
    store = new OfflineStore(userDataDir);
    syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    localApi = new LocalOfflineApi(store, syncManager, () => new Date('2026-05-10T10:00:00Z'));
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const reloadedRes = await localApi.handle({ method: 'GET', path: '/notifications' });
    expect(reloadedRes.status).toBe(200);
    const reloaded = reloadedRes.body as NotificationsResponse;
    expect(reloaded.activeCount).toBe(2);
    expect(reloaded.mutedCount).toBe(1);
    expect(reloaded.preferences.find((p) => p.alertType === 'low_petty_cash')?.inAppEnabled).toBe(
      false,
    );

    syncManager.dispose();
    store.close();
  });

  it('serves global search offline with company isolation and project scoping (F7.09)', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!', '2026-05-09T10:00:00Z');
    const company = bootstrap.companies[0]!;
    company.dimensionValues = [
      {
        id: 'site-1',
        kind: 'site',
        code: 'SITE-NW',
        name: 'Sahyadri North Pier',
        projectId: 'proj-1',
        location: 'Pune',
        status: 'active',
        active: true,
      },
      {
        id: 'site-2',
        kind: 'site',
        code: 'SITE-SW',
        name: 'Sahyadri South Yard',
        projectId: 'proj-2',
        location: 'Thane',
        status: 'active',
        active: true,
      },
    ];
    company.projects = [
      {
        id: 'proj-1',
        companyId: company.summary.id,
        code: 'PRJ-1',
        name: 'Sahyadri Tower',
        status: 'active',
        clientId: null,
        clientName: null,
        location: 'Pune',
        managerUserId: null,
        managerName: null,
        contractValuePaise: 500_000,
        startDate: '2026-04-01',
        endDate: null,
        notes: '',
        budgets: { labour: 0, subcontractor: 0, material: 0, equipment: 0, travel: 0, other: 0 },
        totalBudgetPaise: 0,
        siteCount: 1,
        createdAt: '2026-04-01T00:00:00.000Z',
        members: [],
        sites: [],
        attendance: [],
      },
      {
        id: 'proj-2',
        companyId: company.summary.id,
        code: 'PRJ-2',
        name: 'Sahyadri Hidden Wing',
        status: 'active',
        clientId: null,
        clientName: null,
        location: 'Thane',
        managerUserId: null,
        managerName: null,
        contractValuePaise: 600_000,
        startDate: '2026-04-01',
        endDate: null,
        notes: '',
        budgets: { labour: 0, subcontractor: 0, material: 0, equipment: 0, travel: 0, other: 0 },
        totalBudgetPaise: 0,
        siteCount: 1,
        createdAt: '2026-04-01T00:00:00.000Z',
        members: [],
        sites: [],
        attendance: [],
      },
    ];
    company.parties.push({
      id: 'emp-1',
      code: 'EMP-7',
      name: 'Sahyadri Supervisor',
      type: 'employee',
      contactName: '',
      phone: '9876543210',
      email: 'sup@deccaninfra.example',
      address: '',
      stateCode: '',
      pincode: '',
      pan: '',
      gstin: '',
      paymentTermsDays: null,
      creditLimitPaise: null,
      gradeId: null,
      active: true,
      createdAt: '2026-04-01T00:00:00.000Z',
    });
    company.invoices = [
      {
        id: 'inv-off-1',
        invoiceNumber: 'INV-00077',
        partyId: 'pty-1',
        partyName: 'SUP-99 · Narmada Steel Rolling Mills',
        invoiceDate: '2026-05-01',
        dueDate: '2026-05-15',
        projectId: 'proj-1',
        projectName: 'PRJ-1 · Sahyadri Tower',
        siteId: null,
        siteName: null,
        placeOfSupply: '36',
        interState: false,
        narration: 'Sahyadri milestone invoice',
        status: 'posted',
        subtotalPaise: 100_000,
        taxPaise: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalPaise: 100_000,
        retentionRateBp: 0,
        retentionPaise: 0,
        retentionReleaseDate: null,
        retentionReleasedPaise: 0,
        retentionLedgerId: null,
        retentionLedgerName: null,
        receivedPaise: 0,
        creditNotePaise: 0,
        nettedPaise: 0,
        lines: [],
        createdAt: '2026-05-01T00:00:00.000Z',
        voucher: null,
        creditNotes: [],
        retentionReleases: [],
        receipts: [],
        nettings: [],
      },
    ];

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const localApi = new LocalOfflineApi(
      store,
      syncManager,
      () => new Date('2026-05-10T10:00:00Z'),
    );
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const shortRes = await localApi.handle({ method: 'GET', path: '/search?q=S' });
    expect(shortRes.status).toBe(200);
    expect((shortRes.body as GlobalSearchResponse).results).toEqual([]);

    const unpermittedRes = await localApi.handle({
      method: 'GET',
      path: '/search?q=Sahyadri&companyId=019a0000-0000-7000-8000-000000009999',
    });
    expect(unpermittedRes.status).toBe(403);

    const invRes = await localApi.handle({ method: 'GET', path: '/search?q=INV-00077' });
    expect(invRes.status).toBe(200);
    expect((invRes.body as GlobalSearchResponse).results.map((r) => r.id)).toEqual(['inv-off-1']);

    const allRes = await localApi.handle({ method: 'GET', path: '/search?q=Sahyadri' });
    expect(allRes.status).toBe(200);
    expect((allRes.body as GlobalSearchResponse).results.map((r) => r.id).sort()).toEqual([
      'emp-1',
      'inv-off-1',
      'proj-1',
      'proj-2',
      'site-1',
      'site-2',
    ]);

    syncManager.dispose();
    store.close();
  });

  it('records offline attendance with 0 OT hours and optional OT rate per hour in outbox', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const company = bootstrap.companies[0]!;
    const projectId = '019a0000-0000-7000-8000-000000000701';
    const siteId = '019a0000-0000-7000-8000-000000000702';
    const contractorId = '019a0000-0000-7000-8000-000000000703';

    company.parties.push({
      id: contractorId,
      code: 'LC-OT',
      name: 'OT Labour Contractor',
      type: 'labour_contractor',
      contactName: '',
      phone: '',
      email: '',
      address: '',
      stateCode: '',
      pincode: '',
      pan: '',
      gstin: '',
      paymentTermsDays: 15,
      creditLimitPaise: null,
      gradeId: null,
      active: true,
      createdAt: '2026-12-08T00:00:00.000Z',
    });

    company.projects = [
      {
        id: projectId,
        companyId: company.summary.id,
        code: 'PRJ-OT',
        name: 'OT Test Project',
        status: 'active',
        clientId: null,
        clientName: null,
        location: 'Pune',
        managerUserId: null,
        managerName: null,
        contractValuePaise: 1_000_000,
        startDate: '2026-12-01',
        endDate: null,
        notes: '',
        budgets: {
          labour: 0,
          subcontractor: 0,
          material: 0,
          equipment: 0,
          travel: 0,
          other: 0,
        },
        totalBudgetPaise: 0,
        siteCount: 1,
        createdAt: '2026-12-01T00:00:00.000Z',
        members: [],
        sites: [
          {
            id: siteId,
            projectId,
            code: 'S1',
            name: 'Site 1',
            location: 'Pune',
            managerUserId: null,
            managerName: null,
            status: 'active',
            active: true,
            createdAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        attendance: [],
      },
    ];

    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const localApi = new LocalOfflineApi(
      store,
      syncManager,
      () => new Date('2026-12-08T10:00:00Z'),
    );
    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const resZeroOt = await localApi.handle({
      method: 'POST',
      path: `/c/${company.summary.id}/projects/${projectId}/attendance`,
      body: {
        siteId,
        contractorId,
        workDate: '2026-12-08',
        activity: 'Shuttering',
        workers: 5,
        hoursCenti: 0,
        otRatePaise: 0,
      },
    });
    expect(resZeroOt.status).toBe(201);

    const resWithOt = await localApi.handle({
      method: 'POST',
      path: `/c/${company.summary.id}/projects/${projectId}/attendance`,
      body: {
        siteId,
        contractorId,
        workDate: '2026-12-08',
        activity: 'Bar bending',
        workers: 6,
        hoursCenti: 1250,
        otRatePaise: 20_000,
      },
    });
    expect(resWithOt.status).toBe(201);

    const outbox = store.listOutboxCommands(bootstrap.user.id);
    const attCmds = outbox.filter((c: OutboxCommand) => c.commandType === 'attendance.create');
    expect(attCmds).toHaveLength(2);
    expect(attCmds[0]!.payload).toMatchObject({ hoursCenti: 0, otRatePaise: 0 });
    expect(attCmds[1]!.payload).toMatchObject({ hoursCenti: 1250, otRatePaise: 20_000 });

    syncManager.dispose();
    store.close();
  });

  it('auto-generates a contact code offline and blocks non-zero opening balance while offline', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const localApi = new LocalOfflineApi(
      store,
      syncManager,
      () => new Date('2026-12-08T10:00:00Z'),
    );

    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const companyId = bootstrap.companies[0]!.summary.id;
    const createdRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/parties`,
      body: {
        name: 'Offline Cement Co',
        type: 'supplier',
        openingBalancePaise: 0,
        openingBalanceType: 'credit',
      },
    });
    expect(createdRes.status).toBe(201);
    const createdParty = createdRes.body as Party;
    expect(createdParty.code).toMatch(/^SUP-\d{3}$/);

    const blockedRes = await localApi.handle({
      method: 'POST',
      path: `/c/${companyId}/parties`,
      body: {
        name: 'Offline Opening Vendor',
        type: 'supplier',
        openingBalancePaise: 150_000,
        openingBalanceType: 'credit',
      },
    });
    expect(blockedRes.status).toBe(409);
    expect(blockedRes.body).toMatchObject({ code: 'OFFLINE_POSTING_BLOCKED' });

    syncManager.dispose();
    store.close();
  });

  it('creates a simplified purchase bill offline without dueDate, ledgerId, or clientId and preserves costCategory, project, and billable status', async () => {
    const userDataDir = createTempDir();
    const bootstrap = await makeBootstrap('CorrectHorseBattery99!');
    const company = bootstrap.companies[0]!;
    company.projects.push({
      id: 'proj-niz',
      companyId: company.summary.id,
      code: 'PR-NIZ',
      name: 'NIZAMPOOKPARAMBI',
      status: 'active',
      clientId: null,
      clientName: null,
      location: '',
      managerUserId: null,
      managerName: null,
      contractValuePaise: 0,
      billingMarkupType: 'none',
      billingMarkupRateBp: 0,
      billingMarkupFixedPaise: 0,
      startDate: null,
      endDate: null,
      notes: '',
      budgets: {
        labour: 0,
        subcontractor: 0,
        material: 0,
        equipment: 0,
        travel: 0,
        other: 0,
      },
      totalBudgetPaise: 0,
      siteCount: 0,
      members: [],
      sites: [],
      attendance: [],
      createdAt: '2026-04-01T00:00:00.000Z',
    });
    const store = new OfflineStore(userDataDir);
    store.saveBootstrap(bootstrap);
    const syncManager = new SyncManager({
      store,
      isServerOffline: async () => true,
      fetchFromServer: async () => ({ status: 503, body: null }),
    });
    const localApi = new LocalOfflineApi(
      store,
      syncManager,
      () => new Date('2026-12-15T10:00:00Z'),
    );

    await localApi.handle({
      method: 'POST',
      path: '/auth/login',
      body: { email: bootstrap.user.email, password: 'CorrectHorseBattery99!' },
    });

    const createRes = await localApi.handle({
      method: 'POST',
      path: `/c/${company.summary.id}/bills`,
      body: {
        partyId: 'pty-1',
        supplierInvoiceNumber: '22',
        invoiceDate: '2026-12-15',
        narration: 'MSAN UNIT',
        tdsSection: null,
        tdsRateBp: 0,
        lines: [
          {
            description: 'M SAND',
            quantityMilli: 1_000,
            ratePaise: 550_000,
            taxCodeId: null,
            taxRateBp: null,
            taxRate: 0,
            projectId: 'proj-niz',
            siteId: null,
            costCategory: 'material',
            billableStatus: 'billable',
            clientId: null,
          },
        ],
      },
    });
    expect(createRes.status).toBe(201);
    const created = createRes.body as Bill;
    expect(created.dueDate).toBe('2026-12-15');
    expect(created.lines[0]).toMatchObject({
      description: 'M SAND',
      ledgerId: 'led-steel',
      projectId: 'proj-niz',
      projectName: 'PR-NIZ · NIZAMPOOKPARAMBI',
      costCategory: 'material',
      billableStatus: 'billable',
      clientId: null,
    });

    syncManager.dispose();
    store.close();
  });
});
