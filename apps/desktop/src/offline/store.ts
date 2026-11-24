import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { DatabaseSync as DatabaseSyncInstance } from 'node:sqlite';

const { DatabaseSync } = createRequire(import.meta.url)(
  'node:sqlite',
) as typeof import('node:sqlite');
import {
  classifySyncRejection,
  claimRouteLabel,
  claimTotals,
  countUnsyncedPostedByCompany,
  employeeGradeLabel,
  expensePolicyTargetLabel,
  formatIsoDate,
  formatPaise,
  isActualExpenseLineType,
  isClaimEditable,
  mergeAlertPreferenceUpdates,
  normalizeOfflineTimeLimits,
  normalizeUserAlertPreferences,
  partyLabel,
  sortEmployeeGrades,
  sortExpenseCategories,
  sortExpensePolicies,
  syncCommandEntityType,
  voucherTotals,
  voucherTypeLabel,
  type ActualExpenseLineType,
  type ApprovalDocumentType,
  type ApprovalRequest,
  type Bill,
  type BillInput,
  type ClaimLine,
  type Company,
  type CompanySummary,
  type DeviceInfo,
  type DimensionValue,
  type DocumentContent,
  type EmployeeAdvance,
  type EmployeeGrade,
  type EmployeeGradeInput,
  type EmployeeReimbursement,
  type ExpenseCategory,
  type ExpenseCategoryInput,
  type ExpenseClaim,
  type ExpenseClaimInput,
  type ExpensePolicyInput,
  type ExpensePolicyRule,
  type FinancialYear,
  type Invoice,
  type InvoiceInput,
  type IsoDate,
  type Ledger,
  type LedgerGroup,
  type Netting,
  type OfficeExpense,
  type OfficeExpenseInput,
  type OfflineTimeLimits,
  type OutboxCommand,
  type Party,
  type PartyInput,
  type Payment,
  type PeriodClose,
  type PettyCashFund,
  type ProjectDetail,
  type ProjectMember,
  type QueuedAttachment,
  type Receipt,
  type RecurringBill,
  type RetentionReleaseDetail,
  type StoredDocument,
  type SyncAttachmentEntity,
  type SyncBootstrapResponse,
  type SyncChangesResponse,
  type SyncCommandResult,
  type SyncCompanyData,
  type SyncCompanyMeta,
  type SyncedAuditRecord,
  type SyncedUserCredentials,
  type SyncIssue,
  type SyncIssueEntityType,
  type UpdateAlertPreferenceInput,
  type UserAlertPreference,
  type Voucher,
  type VoucherInput,
  type VoucherType,
  type WipedDeviceNotice,
} from '@ledgerworks/domain';
import {
  decryptJson,
  encryptJson,
  hmacIndex,
  loadOrCreateMasterKey,
  rotateMasterKey,
  type SafeStorageLike,
} from './crypto';

export interface StoredOfflineUser extends SyncedUserCredentials {
  syncedAt: string;
}

export interface SyncIssueStoredPayload {
  input: unknown;
  postPayload: { number?: string | null; postedAt?: string | null } | null;
}

interface SyncStateMeta {
  lastSyncedAt: string;
  serverSeq: number;
  lastUserId: string;
}

type CompanyMetaRecord = SyncCompanyMeta;

interface UserMembershipRecord {
  summary: CompanySummary;
  assignedProjectIds: string[] | null;
}

const COLLECTIONS = {
  meta: 'meta',
  ledgerGroups: 'ledgerGroups',
  ledgers: 'ledgers',
  financialYears: 'financialYears',
  periodCloses: 'periodCloses',
  dimensionValues: 'dimensionValues',
  projects: 'projects',
  people: 'people',
  parties: 'parties',
  vouchers: 'vouchers',
  bills: 'bills',
  payments: 'payments',
  recurringBills: 'recurringBills',
  invoices: 'invoices',
  retentionReleases: 'retentionReleases',
  receipts: 'receipts',
  nettings: 'nettings',
  expenseCategories: 'expenseCategories',
  expensePolicies: 'expensePolicies',
  employeeGrades: 'employeeGrades',
  officeExpenses: 'officeExpenses',
  expenseClaims: 'expenseClaims',
  employeeAdvances: 'employeeAdvances',
  reimbursementPayments: 'reimbursementPayments',
  pettyCashFunds: 'pettyCashFunds',
  approvalRequests: 'approvalRequests',
  auditEntries: 'auditEntries',
} as const;

export type OfflineCollection = Exclude<keyof typeof COLLECTIONS, 'meta'>;

export const OFFLINE_DB_FILENAME = 'offline.db';

export class OfflineStore {
  readonly dbPath: string;
  private readonly userDataDir: string;
  private readonly safeStorage?: SafeStorageLike;
  private db: DatabaseSyncInstance;
  private key: Buffer;
  private txDepth = 0;

  constructor(userDataDir: string, safeStorage?: SafeStorageLike) {
    mkdirSync(userDataDir, { recursive: true });
    this.userDataDir = userDataDir;
    this.safeStorage = safeStorage;
    this.key = loadOrCreateMasterKey(userDataDir, safeStorage);
    this.dbPath = path.join(userDataDir, OFFLINE_DB_FILENAME);
    this.db = this.openDatabase();
  }

  private openDatabase(): DatabaseSyncInstance {
    const db = new DatabaseSync(this.dbPath);
    try {
      chmodSync(this.dbPath, 0o600);
    } catch {
      // Ignore on filesystems without POSIX mode bits.
    }
    this.db = db;
    this.initSchema();
    return db;
  }

  private initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS meta (
        key_hash TEXT PRIMARY KEY,
        payload BLOB NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS offline_users (
        user_hash TEXT PRIMARY KEY,
        email_hash TEXT NOT NULL UNIQUE,
        payload BLOB NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS user_companies (
        user_hash TEXT NOT NULL,
        company_hash TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        payload BLOB NOT NULL,
        PRIMARY KEY (user_hash, company_hash)
      ) STRICT;

      CREATE TABLE IF NOT EXISTS company_records (
        company_hash TEXT NOT NULL,
        collection_hash TEXT NOT NULL,
        record_hash TEXT NOT NULL,
        sort_order INTEGER NOT NULL,
        payload BLOB NOT NULL,
        PRIMARY KEY (company_hash, collection_hash, record_hash)
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_company_records_lookup
        ON company_records (company_hash, collection_hash, sort_order);

      CREATE TABLE IF NOT EXISTS outbox_commands (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        company_hash TEXT NOT NULL,
        command_hash TEXT NOT NULL UNIQUE,
        payload BLOB NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS sync_issues (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        user_hash TEXT NOT NULL,
        issue_hash TEXT NOT NULL UNIQUE,
        payload BLOB NOT NULL
      ) STRICT;

      CREATE INDEX IF NOT EXISTS idx_sync_issues_user
        ON sync_issues (user_hash, seq DESC);

      CREATE TABLE IF NOT EXISTS attachment_queue (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        company_hash TEXT NOT NULL,
        attachment_hash TEXT NOT NULL UNIQUE,
        payload BLOB NOT NULL
      ) STRICT;

      CREATE TABLE IF NOT EXISTS attachment_blobs (
        company_hash TEXT NOT NULL,
        attachment_hash TEXT NOT NULL,
        payload BLOB NOT NULL,
        PRIMARY KEY (company_hash, attachment_hash)
      ) STRICT;
    `);
  }

  private setMeta(name: string, value: unknown) {
    const keyHash = hmacIndex(this.key, 'meta', name);
    const blob = encryptJson(this.key, `meta:${keyHash}`, value);
    this.db
      .prepare(
        `INSERT INTO meta (key_hash, payload) VALUES (?, ?)
         ON CONFLICT (key_hash) DO UPDATE SET payload = excluded.payload`,
      )
      .run(keyHash, blob);
  }

  private getMeta<T>(name: string): T | null {
    const keyHash = hmacIndex(this.key, 'meta', name);
    const row = this.db.prepare('SELECT payload FROM meta WHERE key_hash = ?').get(keyHash) as
      { payload: Uint8Array } | undefined;
    if (!row) return null;
    return decryptJson<T>(this.key, `meta:${keyHash}`, row.payload);
  }

  private deleteMeta(name: string): void {
    const keyHash = hmacIndex(this.key, 'meta', name);
    this.db.prepare('DELETE FROM meta WHERE key_hash = ?').run(keyHash);
  }

  saveDevice(device: DeviceInfo): void {
    this.setMeta('device', device);
  }

  getDevice(): DeviceInfo | null {
    return this.getMeta<DeviceInfo>('device');
  }

  getWipedNotice(): WipedDeviceNotice | null {
    return this.getMeta<WipedDeviceNotice>('wiped_notice');
  }

  clearWipedNotice(): void {
    this.deleteMeta('wiped_notice');
  }

  /**
   * Remote wipe for a de-registered installation: closes SQLite, deletes `offline.db` (and WAL/SHM),
   * rotates the 256-bit encryption key, and opens a fresh empty database so zero cached users,
   * password hashes, company records, outbox commands, sync issues, or attachment blobs survive.
   */
  wipeAndReset(notice?: WipedDeviceNotice): void {
    try {
      this.db.close();
    } catch {
      // Already closed.
    }
    this.txDepth = 0;
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(`${this.dbPath}${suffix}`, { force: true });
    }
    this.key = rotateMasterKey(this.userDataDir, this.safeStorage);
    this.openDatabase();
    if (notice) {
      this.setMeta('wiped_notice', notice);
    }
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  saveOfflineLimits(limits: OfflineTimeLimits): void {
    this.setMeta('offline_limits', normalizeOfflineTimeLimits(limits));
  }

  getOfflineLimits(): OfflineTimeLimits {
    return normalizeOfflineTimeLimits(this.getMeta<OfflineTimeLimits>('offline_limits'));
  }

  private alertPreferencesMetaKey(userId: string): string {
    return `alert_preferences:${userId}`;
  }

  getUserAlertPreferencesState(userId: string): {
    preferences: UserAlertPreference[];
    pendingSync: boolean;
  } {
    const stored = this.getMeta<{
      preferences?: UserAlertPreference[];
      pendingSync?: boolean;
    }>(this.alertPreferencesMetaKey(userId));
    return {
      preferences: normalizeUserAlertPreferences(stored?.preferences ?? []),
      pendingSync: Boolean(stored?.pendingSync),
    };
  }

  getUserAlertPreferences(userId: string): UserAlertPreference[] {
    return this.getUserAlertPreferencesState(userId).preferences;
  }

  saveUserAlertPreferences(
    userId: string,
    preferences: readonly UserAlertPreference[],
    options?: { pendingSync?: boolean },
  ): UserAlertPreference[] {
    const normalized = normalizeUserAlertPreferences(preferences);
    this.setMeta(this.alertPreferencesMetaKey(userId), {
      preferences: normalized,
      pendingSync: options?.pendingSync ?? false,
    });
    return normalized;
  }

  updateUserAlertPreferences(
    userId: string,
    updates: readonly UpdateAlertPreferenceInput[],
    updatedAtIso: string,
    options?: { pendingSync?: boolean },
  ): UserAlertPreference[] {
    return this.runInTransaction(() => {
      const current = this.getUserAlertPreferences(userId);
      const next = mergeAlertPreferenceUpdates(current, updates, updatedAtIso);
      return this.saveUserAlertPreferences(userId, next, options);
    });
  }

  /**
   * Allocates the next monotonic per-device sequence number for `(companyId, financialYearId, voucherType)`
   * inside a SQLite transaction. Persisted in encrypted `meta` so numbers remain strictly consecutive
   * across app restarts and sync rounds, and cleared only if the device is revoked.
   */
  nextDeviceVoucherSeq(
    companyId: string,
    financialYearId: string,
    voucherType: VoucherType,
  ): number {
    return this.runInTransaction(() => {
      const counters = this.getMeta<Record<string, number>>('device_voucher_seqs') ?? {};
      const counterKey = `${companyId}:${financialYearId}:${voucherType}`;
      const next = (counters[counterKey] ?? 0) + 1;
      counters[counterKey] = next;
      this.setMeta('device_voucher_seqs', counters);
      return next;
    });
  }

  /**
   * Revoked installations must immediately lose offline sign-in and cached company data,
   * while retaining the revoked device record so the UI can explain why offline access stopped.
   */
  clearForRevokedDevice(device: DeviceInfo): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM offline_users');
      this.db.exec('DELETE FROM user_companies');
      this.db.exec('DELETE FROM company_records');
      this.db.exec('DELETE FROM outbox_commands');
      this.db.exec('DELETE FROM sync_issues');
      this.db.exec('DELETE FROM attachment_queue');
      this.db.exec('DELETE FROM attachment_blobs');
      this.db.exec('DELETE FROM meta');
      this.setMeta('device', device);
      this.db.exec('COMMIT');
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private upsertStoredUser(user: SyncedUserCredentials, syncedAt: string): string {
    const normalizedEmail = user.email.trim().toLowerCase();
    const userHash = hmacIndex(this.key, 'user', user.id);
    const emailHash = hmacIndex(this.key, 'email', normalizedEmail);
    const storedUser: StoredOfflineUser = {
      ...user,
      email: normalizedEmail,
      syncedAt,
    };
    this.db
      .prepare('DELETE FROM offline_users WHERE email_hash = ? AND user_hash != ?')
      .run(emailHash, userHash);
    this.db
      .prepare(
        `INSERT INTO offline_users (user_hash, email_hash, payload)
         VALUES (?, ?, ?)
         ON CONFLICT (user_hash) DO UPDATE SET
           email_hash = excluded.email_hash,
           payload = excluded.payload`,
      )
      .run(userHash, emailHash, encryptJson(this.key, `user:${userHash}`, storedUser));
    return userHash;
  }

  private writeCompanyMeta(companyHash: string, meta: CompanyMetaRecord): void {
    const collectionHash = hmacIndex(this.key, 'collection', COLLECTIONS.meta);
    const recordHash = hmacIndex(this.key, 'record', `${COLLECTIONS.meta}:singleton`);
    const aad = `record:${companyHash}:${collectionHash}:${recordHash}`;
    this.db
      .prepare(
        `INSERT INTO company_records (company_hash, collection_hash, record_hash, sort_order, payload)
         VALUES (?, ?, ?, 0, ?)
         ON CONFLICT (company_hash, collection_hash, record_hash)
         DO UPDATE SET payload = excluded.payload`,
      )
      .run(companyHash, collectionHash, recordHash, encryptJson(this.key, aad, meta));
  }

  private writeCompanySnapshot(company: SyncCompanyData): void {
    const companyHash = hmacIndex(this.key, 'company', company.summary.id);
    this.db.prepare('DELETE FROM company_records WHERE company_hash = ?').run(companyHash);

    const insertRecord = this.db.prepare(
      `INSERT INTO company_records (company_hash, collection_hash, record_hash, sort_order, payload)
       VALUES (?, ?, ?, ?, ?)`,
    );

    const writeCollection = <T>(
      collection: string,
      items: readonly T[],
      idOf: (item: T, index: number) => string,
    ) => {
      const collectionHash = hmacIndex(this.key, 'collection', collection);
      items.forEach((item, index) => {
        const recordHash = hmacIndex(this.key, 'record', `${collection}:${idOf(item, index)}`);
        const aad = `record:${companyHash}:${collectionHash}:${recordHash}`;
        insertRecord.run(
          companyHash,
          collectionHash,
          recordHash,
          index,
          encryptJson(this.key, aad, item),
        );
      });
    };

    const companyMeta: CompanyMetaRecord = {
      profile: company.profile,
      openingBalances: company.openingBalances,
      numberingRules: company.numberingRules,
      partyDocuments: company.partyDocuments,
      billAttachments: company.billAttachments,
      invoiceAttachments: company.invoiceAttachments,
      expenseAttachments: company.expenseAttachments,
      claimAttachments: company.claimAttachments,
      pettyCashAttachments: company.pettyCashAttachments ?? {},
      approvalWorkflows: company.approvalWorkflows,
    };
    this.writeCompanyMeta(companyHash, companyMeta);
    writeCollection(COLLECTIONS.ledgerGroups, company.ledgerGroups, (x) => x.id);
    writeCollection(COLLECTIONS.ledgers, company.ledgers, (x) => x.id);
    writeCollection(COLLECTIONS.financialYears, company.financialYears, (x) => x.id);
    writeCollection(COLLECTIONS.periodCloses, company.periodCloses, (x) => x.period.id);
    writeCollection(COLLECTIONS.dimensionValues, company.dimensionValues, (x) => x.id);
    writeCollection(COLLECTIONS.projects, company.projects, (x) => x.id);
    writeCollection(COLLECTIONS.people, company.people, (x) => x.userId);
    writeCollection(COLLECTIONS.parties, company.parties, (x) => x.id);
    writeCollection(COLLECTIONS.vouchers, company.vouchers, (x) => x.id);
    writeCollection(COLLECTIONS.bills, company.bills, (x) => x.id);
    writeCollection(COLLECTIONS.payments, company.payments, (x) => x.id);
    writeCollection(COLLECTIONS.recurringBills, company.recurringBills, (x) => x.id);
    writeCollection(COLLECTIONS.invoices, company.invoices, (x) => x.id);
    writeCollection(COLLECTIONS.retentionReleases, company.retentionReleases, (x) => x.id);
    writeCollection(COLLECTIONS.receipts, company.receipts, (x) => x.id);
    writeCollection(COLLECTIONS.nettings, company.nettings, (x) => x.id);
    writeCollection(COLLECTIONS.expenseCategories, company.expenseCategories, (x) => x.id);
    writeCollection(COLLECTIONS.expensePolicies, company.expensePolicies ?? [], (x) => x.id);
    writeCollection(COLLECTIONS.employeeGrades, company.employeeGrades, (x) => x.id);
    writeCollection(COLLECTIONS.officeExpenses, company.officeExpenses, (x) => x.id);
    writeCollection(COLLECTIONS.expenseClaims, company.expenseClaims, (x) => x.id);
    writeCollection(COLLECTIONS.employeeAdvances, company.employeeAdvances, (x) => x.id);
    writeCollection(COLLECTIONS.reimbursementPayments, company.reimbursementPayments, (x) => x.id);
    writeCollection(COLLECTIONS.pettyCashFunds, company.pettyCashFunds ?? [], (x) => x.id);
    writeCollection(COLLECTIONS.approvalRequests, company.approvalRequests, (x) => x.id);
    writeCollection(COLLECTIONS.auditEntries, company.auditEntries, (x) => x.id);
  }

  private writeUserMemberships(
    userHash: string,
    memberships: readonly UserMembershipRecord[],
  ): void {
    this.db.prepare('DELETE FROM user_companies WHERE user_hash = ?').run(userHash);
    const insertMembership = this.db.prepare(
      'INSERT INTO user_companies (user_hash, company_hash, sort_order, payload) VALUES (?, ?, ?, ?)',
    );
    const ordered = [...memberships].sort((a, b) => a.summary.code.localeCompare(b.summary.code));
    ordered.forEach((membership, index) => {
      const companyHash = hmacIndex(this.key, 'company', membership.summary.id);
      insertMembership.run(
        userHash,
        companyHash,
        index,
        encryptJson(this.key, `membership:${userHash}:${companyHash}`, membership),
      );
    });
  }

  private purgeOrphanCompanyRecords(): void {
    this.db.exec(`
      DELETE FROM company_records
      WHERE company_hash NOT IN (SELECT DISTINCT company_hash FROM user_companies);
      DELETE FROM attachment_blobs
      WHERE company_hash NOT IN (SELECT DISTINCT company_hash FROM user_companies);
    `);
  }

  saveBootstrap(bootstrap: SyncBootstrapResponse): void {
    this.runInTransaction(() => {
      const userHash = this.upsertStoredUser(bootstrap.user, bootstrap.syncedAt);
      const memberships: UserMembershipRecord[] = bootstrap.companies.map((company) => ({
        summary: company.summary,
        assignedProjectIds: company.assignedProjectIds,
      }));
      this.writeUserMemberships(userHash, memberships);

      for (const company of bootstrap.companies) {
        this.writeCompanySnapshot(company);
      }

      this.purgeOrphanCompanyRecords();

      this.setMeta('device', bootstrap.device);
      if (bootstrap.offlineLimits) {
        this.saveOfflineLimits(bootstrap.offlineLimits);
      }
      if (
        bootstrap.alertPreferences &&
        !this.getUserAlertPreferencesState(bootstrap.user.id).pendingSync
      ) {
        this.saveUserAlertPreferences(bootstrap.user.id, bootstrap.alertPreferences, {
          pendingSync: false,
        });
      }
      this.setMeta('sync_state', {
        lastSyncedAt: bootstrap.syncedAt,
        serverSeq: bootstrap.serverSeq,
        lastUserId: bootstrap.user.id,
      } satisfies SyncStateMeta);
    });
  }

  /**
   * Returns the incremental sync cursor for `userId` (or the last-synced user) when this
   * installation has already completed an initial bootstrap for that user, otherwise `null`.
   */
  getIncrementalSyncCursor(userId?: string): {
    serverSeq: number;
    knownCompanyIds: string[];
  } | null {
    const state = this.getMeta<SyncStateMeta>('sync_state');
    if (!state || typeof state.serverSeq !== 'number' || !state.lastSyncedAt) return null;
    const targetUserId = userId ?? state.lastUserId;
    if (!targetUserId || state.lastUserId !== targetUserId) return null;
    if (!this.getUserById(targetUserId)) return null;
    return {
      serverSeq: state.serverSeq,
      knownCompanyIds: this.listUserCompanies(targetUserId).map((company) => company.id),
    };
  }

  /**
   * Atomically applies an incremental server change batch: updates user credentials & device
   * metadata, removes revoked companies, adds newly granted companies, updates company-level
   * metadata, and upserts/deletes individual entity records.
   */
  applyChanges(delta: SyncChangesResponse): void {
    this.runInTransaction(() => {
      const userHash = this.upsertStoredUser(delta.user, delta.syncedAt);

      const currentRows = this.db
        .prepare(
          'SELECT company_hash, payload FROM user_companies WHERE user_hash = ? ORDER BY sort_order ASC',
        )
        .all(userHash) as { company_hash: string; payload: Uint8Array }[];

      const membershipsById = new Map<string, UserMembershipRecord>();
      for (const row of currentRows) {
        const membership = decryptJson<UserMembershipRecord>(
          this.key,
          `membership:${userHash}:${row.company_hash}`,
          row.payload,
        );
        membershipsById.set(membership.summary.id, membership);
      }

      const removedSet = new Set(delta.removedCompanyIds);
      for (const removedId of removedSet) {
        membershipsById.delete(removedId);
      }

      for (const update of delta.companyUpdates) {
        if (removedSet.has(update.summary.id)) continue;
        membershipsById.set(update.summary.id, {
          summary: update.summary,
          assignedProjectIds: update.assignedProjectIds,
        });
        if (update.meta) {
          const companyHash = hmacIndex(this.key, 'company', update.summary.id);
          this.writeCompanyMeta(companyHash, update.meta);
        }
      }

      const fullReplacedIds = new Set<string>();
      for (const added of delta.addedCompanies) {
        fullReplacedIds.add(added.summary.id);
        membershipsById.set(added.summary.id, {
          summary: added.summary,
          assignedProjectIds: added.assignedProjectIds,
        });
        this.writeCompanySnapshot(added);
      }

      this.writeUserMemberships(userHash, [...membershipsById.values()]);

      for (const change of delta.changes) {
        if (removedSet.has(change.companyId) || fullReplacedIds.has(change.companyId)) continue;
        if (!membershipsById.has(change.companyId)) continue;
        if (change.op === 'delete') {
          this.deleteCompanyRecord(change.companyId, change.collection, change.entityId);
        } else {
          this.upsertCompanyRecord(
            change.companyId,
            change.collection,
            change.entityId,
            change.record,
          );
        }
      }

      this.purgeOrphanCompanyRecords();

      this.setMeta('device', delta.device);
      if (delta.offlineLimits) {
        this.saveOfflineLimits(delta.offlineLimits);
      }
      if (delta.alertPreferences && !this.getUserAlertPreferencesState(delta.user.id).pendingSync) {
        this.saveUserAlertPreferences(delta.user.id, delta.alertPreferences, {
          pendingSync: false,
        });
      }
      this.setMeta('sync_state', {
        lastSyncedAt: delta.syncedAt,
        serverSeq: delta.serverSeq,
        lastUserId: delta.user.id,
      } satisfies SyncStateMeta);
    });
  }

  isOfflineReady(): boolean {
    const device = this.getDevice();
    if (!device || device.status !== 'approved') return false;
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM offline_users').get() as
      { count: number } | undefined;
    return (row?.count ?? 0) > 0;
  }

  getSyncMeta(userId?: string): {
    offlineReady: boolean;
    pendingCount: number;
    unsyncedPostedByCompany: Record<string, number>;
    pendingAttachmentsCount: number;
    lastAttachmentError: string | null;
    issuesCount: number;
    lastSyncedAt: string | null;
    serverSeq: number | null;
    companiesCount: number;
    offlineLimits: OfflineTimeLimits;
    wipedByAdmin: boolean;
    wipedAt: string | null;
  } {
    const state = this.getMeta<SyncStateMeta>('sync_state');
    const wipedNotice = this.getWipedNotice();
    const targetUserId = userId ?? state?.lastUserId;
    const permittedCompanies = targetUserId ? this.listUserCompanies(targetUserId) : null;
    const companiesCount = permittedCompanies ? permittedCompanies.length : 0;
    const outboxCommands = this.listOutboxCommands(targetUserId);
    const pendingCount = outboxCommands.length;
    const allDeviceOutboxCommands = targetUserId ? this.listOutboxCommands() : outboxCommands;
    const syncIssueKeys = new Set(
      this.listSyncIssues().map((issue) => `${issue.companyId}:${issue.entityId}`),
    );
    const rawUnsyncedPosted = countUnsyncedPostedByCompany(allDeviceOutboxCommands, syncIssueKeys);
    const unsyncedPostedByCompany = permittedCompanies
      ? Object.fromEntries(
          permittedCompanies
            .filter((company) => (rawUnsyncedPosted[company.id] ?? 0) > 0)
            .map((company) => [company.id, rawUnsyncedPosted[company.id]!]),
        )
      : rawUnsyncedPosted;
    const queuedAttachments = this.listQueuedAttachments(targetUserId);
    const pendingAttachmentsCount = queuedAttachments.length;
    const lastAttachmentError =
      queuedAttachments.find((item) => item.lastError !== null)?.lastError ?? null;
    const issuesCount = this.countSyncIssues(targetUserId);
    return {
      offlineReady: this.isOfflineReady(),
      pendingCount,
      unsyncedPostedByCompany,
      pendingAttachmentsCount,
      lastAttachmentError,
      issuesCount,
      lastSyncedAt: state?.lastSyncedAt ?? null,
      serverSeq: typeof state?.serverSeq === 'number' ? state.serverSeq : null,
      companiesCount,
      offlineLimits: this.getOfflineLimits(),
      wipedByAdmin: wipedNotice !== null,
      wipedAt: wipedNotice?.wipedAt ?? null,
    };
  }

  runInTransaction<T>(work: () => T): T {
    if (this.txDepth === 0) {
      this.db.exec('BEGIN IMMEDIATE');
      this.txDepth = 1;
      try {
        const result = work();
        this.db.exec('COMMIT');
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        return result;
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      } finally {
        this.txDepth = 0;
      }
    }

    const savepoint = `lw_sp_${this.txDepth}`;
    this.db.exec(`SAVEPOINT ${savepoint}`);
    this.txDepth += 1;
    try {
      const result = work();
      this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (error) {
      this.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      this.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      throw error;
    } finally {
      this.txDepth -= 1;
    }
  }

  upsertCompanyRecord<T>(
    companyId: string,
    collection: OfflineCollection,
    recordId: string,
    item: T,
  ): void {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const collectionHash = hmacIndex(this.key, 'collection', collection);
    const recordHash = hmacIndex(this.key, 'record', `${collection}:${recordId}`);
    const aad = `record:${companyHash}:${collectionHash}:${recordHash}`;
    const nextRow = this.db
      .prepare(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order
         FROM company_records
         WHERE company_hash = ? AND collection_hash = ?`,
      )
      .get(companyHash, collectionHash) as { next_order: number } | undefined;
    const sortOrder = nextRow?.next_order ?? 0;
    this.db
      .prepare(
        `INSERT INTO company_records (company_hash, collection_hash, record_hash, sort_order, payload)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (company_hash, collection_hash, record_hash)
         DO UPDATE SET payload = excluded.payload`,
      )
      .run(companyHash, collectionHash, recordHash, sortOrder, encryptJson(this.key, aad, item));
  }

  deleteCompanyRecord(companyId: string, collection: OfflineCollection, recordId: string): void {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const collectionHash = hmacIndex(this.key, 'collection', collection);
    const recordHash = hmacIndex(this.key, 'record', `${collection}:${recordId}`);
    this.db
      .prepare(
        `DELETE FROM company_records
         WHERE company_hash = ? AND collection_hash = ? AND record_hash = ?`,
      )
      .run(companyHash, collectionHash, recordHash);
  }

  enqueueOutboxCommand(command: OutboxCommand): void {
    const companyHash = hmacIndex(this.key, 'company', command.companyId);
    const commandHash = hmacIndex(this.key, 'command', command.commandId);
    const aad = `outbox:${companyHash}:${commandHash}`;
    this.db
      .prepare(
        `INSERT INTO outbox_commands (company_hash, command_hash, payload)
         VALUES (?, ?, ?)
         ON CONFLICT (command_hash) DO NOTHING`,
      )
      .run(companyHash, commandHash, encryptJson(this.key, aad, command));
  }

  listOutboxCommands(userId?: string): OutboxCommand[] {
    const rows = this.db
      .prepare('SELECT company_hash, command_hash, payload FROM outbox_commands ORDER BY seq ASC')
      .all() as { company_hash: string; command_hash: string; payload: Uint8Array }[];
    const commands = rows.map((row) =>
      decryptJson<OutboxCommand>(
        this.key,
        `outbox:${row.company_hash}:${row.command_hash}`,
        row.payload,
      ),
    );
    return userId ? commands.filter((command) => command.userId === userId) : commands;
  }

  countOutboxCommands(userId?: string): number {
    return this.listOutboxCommands(userId).length;
  }

  hasPendingCreateCommand(companyId: string, entityId: string): boolean {
    return this.listOutboxCommands().some(
      (cmd) =>
        cmd.companyId === companyId &&
        cmd.entityId === entityId &&
        cmd.commandType.endsWith('.create'),
    );
  }

  hasPendingEntityCommands(companyId: string, entityId: string): boolean {
    return this.listOutboxCommands().some(
      (cmd) => cmd.companyId === companyId && cmd.entityId === entityId,
    );
  }

  hasSyncIssueForEntity(companyId: string, entityId: string): boolean {
    return this.listSyncIssues().some(
      (issue) => issue.companyId === companyId && issue.entityId === entityId,
    );
  }

  saveAttachmentBlob(companyId: string, attachmentId: string, blob: DocumentContent): void {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const attachmentHash = hmacIndex(this.key, 'attachment', attachmentId);
    const aad = `att_blob:${companyHash}:${attachmentHash}`;
    this.db
      .prepare(
        `INSERT INTO attachment_blobs (company_hash, attachment_hash, payload)
         VALUES (?, ?, ?)
         ON CONFLICT (company_hash, attachment_hash)
         DO UPDATE SET payload = excluded.payload`,
      )
      .run(companyHash, attachmentHash, encryptJson(this.key, aad, blob));
  }

  readAttachmentBlob(companyId: string, attachmentId: string): DocumentContent | null {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const attachmentHash = hmacIndex(this.key, 'attachment', attachmentId);
    const row = this.db
      .prepare(
        'SELECT payload FROM attachment_blobs WHERE company_hash = ? AND attachment_hash = ?',
      )
      .get(companyHash, attachmentHash) as { payload: Uint8Array } | undefined;
    if (!row) return null;
    return decryptJson<DocumentContent>(
      this.key,
      `att_blob:${companyHash}:${attachmentHash}`,
      row.payload,
    );
  }

  enqueueAttachment(
    item: QueuedAttachment,
    blob: DocumentContent,
    auditSummary: string,
  ): StoredDocument {
    return this.runInTransaction(() => {
      const companyHash = hmacIndex(this.key, 'company', item.companyId);
      const attachmentHash = hmacIndex(this.key, 'attachment', item.attachmentId);
      const queueAad = `att_queue:${companyHash}:${attachmentHash}`;
      this.db
        .prepare(
          `INSERT INTO attachment_queue (company_hash, attachment_hash, payload)
           VALUES (?, ?, ?)
           ON CONFLICT (attachment_hash) DO UPDATE SET payload = excluded.payload`,
        )
        .run(companyHash, attachmentHash, encryptJson(this.key, queueAad, item));

      this.saveAttachmentBlob(item.companyId, item.attachmentId, blob);

      const auditRecord: SyncedAuditRecord = {
        id: item.attachmentId,
        entityType: item.entityType,
        entityId: item.entityId,
        entry: {
          id: item.attachmentId,
          action: 'upload',
          actorName: item.uploadedBy,
          occurredAt: item.createdAt,
          changes: [],
          summary: auditSummary,
        },
      };
      this.upsertCompanyRecord(item.companyId, 'auditEntries', item.attachmentId, auditRecord);

      return {
        id: item.attachmentId,
        category: item.category,
        fileName: item.fileName,
        contentType: item.contentType,
        sizeBytes: item.sizeBytes,
        uploadedBy: item.uploadedBy,
        uploadedAt: item.createdAt,
        uploadState: 'queued',
      };
    });
  }

  listQueuedAttachments(userId?: string): QueuedAttachment[] {
    const rows = this.db
      .prepare(
        'SELECT company_hash, attachment_hash, payload FROM attachment_queue ORDER BY seq ASC',
      )
      .all() as { company_hash: string; attachment_hash: string; payload: Uint8Array }[];
    const items = rows.map((row) =>
      decryptJson<QueuedAttachment>(
        this.key,
        `att_queue:${row.company_hash}:${row.attachment_hash}`,
        row.payload,
      ),
    );
    return userId ? items.filter((item) => item.userId === userId) : items;
  }

  countQueuedAttachments(userId?: string): number {
    return this.listQueuedAttachments(userId).length;
  }

  hasQueuedAttachment(companyId: string, attachmentId: string): boolean {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const attachmentHash = hmacIndex(this.key, 'attachment', attachmentId);
    const row = this.db
      .prepare(
        'SELECT 1 AS present FROM attachment_queue WHERE company_hash = ? AND attachment_hash = ?',
      )
      .get(companyHash, attachmentHash) as { present: number } | undefined;
    return Boolean(row);
  }

  recordAttachmentAttemptFailure(
    attachmentId: string,
    errorMessage: string,
    nextRetryAt: string,
  ): void {
    const attachmentHash = hmacIndex(this.key, 'attachment', attachmentId);
    this.runInTransaction(() => {
      const row = this.db
        .prepare('SELECT company_hash, payload FROM attachment_queue WHERE attachment_hash = ?')
        .get(attachmentHash) as { company_hash: string; payload: Uint8Array } | undefined;
      if (!row) return;
      const aad = `att_queue:${row.company_hash}:${attachmentHash}`;
      const existing = decryptJson<QueuedAttachment>(this.key, aad, row.payload);
      const updated: QueuedAttachment = {
        ...existing,
        attempts: existing.attempts + 1,
        lastError: errorMessage,
        nextRetryAt,
      };
      this.db
        .prepare('UPDATE attachment_queue SET payload = ? WHERE attachment_hash = ?')
        .run(encryptJson(this.key, aad, updated), attachmentHash);
    });
  }

  markAttachmentUploaded(
    companyId: string,
    entityType: SyncAttachmentEntity,
    entityId: string,
    attachmentId: string,
    serverDoc: StoredDocument,
  ): void {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const attachmentHash = hmacIndex(this.key, 'attachment', attachmentId);
    this.runInTransaction(() => {
      this.db.prepare('DELETE FROM attachment_queue WHERE attachment_hash = ?').run(attachmentHash);
      this.deleteCompanyRecord(companyId, 'auditEntries', attachmentId);

      const [meta] = this.readCollection<CompanyMetaRecord>(companyHash, COLLECTIONS.meta);
      if (meta) {
        const targetMap =
          entityType === 'bill'
            ? { ...meta.billAttachments }
            : entityType === 'invoice'
              ? { ...meta.invoiceAttachments }
              : entityType === 'expense'
                ? { ...(meta.expenseAttachments ?? {}) }
                : entityType === 'claim'
                  ? { ...(meta.claimAttachments ?? {}) }
                  : entityType === 'petty_cash'
                    ? { ...(meta.pettyCashAttachments ?? {}) }
                    : { ...meta.partyDocuments };
        const currentList = targetMap[entityId] ?? [];
        const merged = [serverDoc, ...currentList.filter((item) => item.id !== serverDoc.id)].sort(
          (a, b) => b.uploadedAt.localeCompare(a.uploadedAt),
        );
        targetMap[entityId] = merged;

        this.writeCompanyMeta(companyHash, {
          ...meta,
          ...(entityType === 'bill'
            ? { billAttachments: targetMap }
            : entityType === 'invoice'
              ? { invoiceAttachments: targetMap }
              : entityType === 'expense'
                ? { expenseAttachments: targetMap }
                : entityType === 'claim'
                  ? { claimAttachments: targetMap }
                  : entityType === 'petty_cash'
                    ? { pettyCashAttachments: targetMap }
                    : { partyDocuments: targetMap }),
        });
      }
    });
  }

  removeQueuedAttachmentsForEntity(
    companyId: string,
    entityType: SyncAttachmentEntity,
    entityId: string,
  ): void {
    const queued = this.listQueuedAttachments().filter(
      (item) =>
        item.companyId === companyId &&
        item.entityType === entityType &&
        item.entityId === entityId,
    );
    if (queued.length === 0) return;
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const delQueue = this.db.prepare('DELETE FROM attachment_queue WHERE attachment_hash = ?');
    const delBlob = this.db.prepare(
      'DELETE FROM attachment_blobs WHERE company_hash = ? AND attachment_hash = ?',
    );
    this.runInTransaction(() => {
      for (const item of queued) {
        const attachmentHash = hmacIndex(this.key, 'attachment', item.attachmentId);
        delQueue.run(attachmentHash);
        delBlob.run(companyHash, attachmentHash);
        this.deleteCompanyRecord(companyId, 'auditEntries', item.attachmentId);
      }
    });
  }

  listEntityAttachments(
    companyId: string,
    entityType: SyncAttachmentEntity,
    entityId: string,
    serverDocs: readonly StoredDocument[],
  ): StoredDocument[] {
    const seenIds = new Set(serverDocs.map((doc) => doc.id));
    const localQueued = this.listQueuedAttachments()
      .filter(
        (item) =>
          item.companyId === companyId &&
          item.entityType === entityType &&
          item.entityId === entityId &&
          !seenIds.has(item.attachmentId),
      )
      .map((item): StoredDocument => ({
        id: item.attachmentId,
        category: item.category,
        fileName: item.fileName,
        contentType: item.contentType,
        sizeBytes: item.sizeBytes,
        uploadedBy: item.uploadedBy,
        uploadedAt: item.createdAt,
        uploadState: item.lastError ? 'failed' : 'queued',
        uploadError: item.lastError,
      }));
    if (localQueued.length === 0) return [...serverDocs];
    return [...localQueued, ...serverDocs].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  }

  private mergeCompanyAttachments(
    companyId: string,
    entityType: SyncAttachmentEntity,
    serverMap: Record<string, StoredDocument[]>,
    queuedForCompany: readonly QueuedAttachment[],
  ): Record<string, StoredDocument[]> {
    const matching = queuedForCompany.filter((item) => item.entityType === entityType);
    if (matching.length === 0) return serverMap;
    const result: Record<string, StoredDocument[]> = { ...serverMap };
    const entityIds = new Set(matching.map((item) => item.entityId));
    for (const entityId of entityIds) {
      const existing = result[entityId] ?? [];
      const seenIds = new Set(existing.map((doc) => doc.id));
      const extras = matching
        .filter((item) => item.entityId === entityId && !seenIds.has(item.attachmentId))
        .map((item): StoredDocument => ({
          id: item.attachmentId,
          category: item.category,
          fileName: item.fileName,
          contentType: item.contentType,
          sizeBytes: item.sizeBytes,
          uploadedBy: item.uploadedBy,
          uploadedAt: item.createdAt,
          uploadState: item.lastError ? 'failed' : 'queued',
          uploadError: item.lastError,
        }));
      if (extras.length > 0) {
        result[entityId] = [...extras, ...existing].sort((a, b) =>
          b.uploadedAt.localeCompare(a.uploadedAt),
        );
      }
    }
    return result;
  }

  removeOutboxCommands(commandIds: readonly string[]): void {
    if (commandIds.length === 0) return;
    const del = this.db.prepare('DELETE FROM outbox_commands WHERE command_hash = ?');
    this.runInTransaction(() => {
      for (const commandId of commandIds) {
        del.run(hmacIndex(this.key, 'command', commandId));
      }
    });
  }

  saveSyncIssue(issue: SyncIssue): void {
    this.runInTransaction(() => {
      const existing = this.listSyncIssues(issue.userId);
      for (const prev of existing) {
        if (
          prev.id !== issue.id &&
          prev.companyId === issue.companyId &&
          prev.entityId === issue.entityId
        ) {
          this.removeSyncIssue(prev.id);
        }
      }

      const userHash = hmacIndex(this.key, 'user', issue.userId);
      const issueHash = hmacIndex(this.key, 'sync_issue', issue.id);
      const aad = `issue:${userHash}:${issueHash}`;
      this.db
        .prepare(
          `INSERT INTO sync_issues (user_hash, issue_hash, payload)
           VALUES (?, ?, ?)
           ON CONFLICT (issue_hash) DO UPDATE SET
             user_hash = excluded.user_hash,
             payload = excluded.payload`,
        )
        .run(userHash, issueHash, encryptJson(this.key, aad, issue));
    });
  }

  listSyncIssues(userId?: string): SyncIssue[] {
    const state = this.getMeta<SyncStateMeta>('sync_state');
    const targetUserId = userId ?? state?.lastUserId;
    if (targetUserId) {
      const userHash = hmacIndex(this.key, 'user', targetUserId);
      const rows = this.db
        .prepare(
          'SELECT issue_hash, payload FROM sync_issues WHERE user_hash = ? ORDER BY seq DESC',
        )
        .all(userHash) as { issue_hash: string; payload: Uint8Array }[];
      return rows.map((row) =>
        decryptJson<SyncIssue>(this.key, `issue:${userHash}:${row.issue_hash}`, row.payload),
      );
    }

    const rows = this.db
      .prepare('SELECT user_hash, issue_hash, payload FROM sync_issues ORDER BY seq DESC')
      .all() as { user_hash: string; issue_hash: string; payload: Uint8Array }[];
    return rows.map((row) =>
      decryptJson<SyncIssue>(this.key, `issue:${row.user_hash}:${row.issue_hash}`, row.payload),
    );
  }

  getSyncIssue(userId: string, issueId: string): SyncIssue | null {
    const userHash = hmacIndex(this.key, 'user', userId);
    const issueHash = hmacIndex(this.key, 'sync_issue', issueId);
    const row = this.db
      .prepare('SELECT payload FROM sync_issues WHERE user_hash = ? AND issue_hash = ?')
      .get(userHash, issueHash) as { payload: Uint8Array } | undefined;
    if (!row) return null;
    return decryptJson<SyncIssue>(this.key, `issue:${userHash}:${issueHash}`, row.payload);
  }

  removeSyncIssue(issueId: string): void {
    const issueHash = hmacIndex(this.key, 'sync_issue', issueId);
    this.db.prepare('DELETE FROM sync_issues WHERE issue_hash = ?').run(issueHash);
  }

  countSyncIssues(userId?: string): number {
    const state = this.getMeta<SyncStateMeta>('sync_state');
    const targetUserId = userId ?? state?.lastUserId;
    if (!targetUserId) return 0;
    const userHash = hmacIndex(this.key, 'user', targetUserId);
    const row = this.db
      .prepare('SELECT COUNT(*) AS count FROM sync_issues WHERE user_hash = ?')
      .get(userHash) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  private resolveCompanyLabel(userId: string, companyId: string): string {
    if (userId) {
      const found = this.listUserCompanies(userId).find((item) => item.id === companyId);
      if (found) return `${found.code} · ${found.legalName}`;
    }
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const [meta] = this.readCollection<CompanyMetaRecord>(companyHash, COLLECTIONS.meta);
    if (meta?.profile) return `${meta.profile.code} · ${meta.profile.legalName}`;
    return 'Company';
  }

  private readLocalEntity(
    companyId: string,
    entityType: SyncIssueEntityType,
    entityId: string,
  ):
    | Voucher
    | Bill
    | Invoice
    | Party
    | OfficeExpense
    | ExpenseCategory
    | ExpensePolicyRule
    | EmployeeGrade
    | ExpenseClaim
    | null {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    switch (entityType) {
      case 'voucher':
        return (
          this.readCollection<Voucher>(companyHash, COLLECTIONS.vouchers).find(
            (v) => v.id === entityId,
          ) ?? null
        );
      case 'bill':
        return (
          this.readCollection<Bill>(companyHash, COLLECTIONS.bills).find(
            (b) => b.id === entityId,
          ) ?? null
        );
      case 'invoice':
        return (
          this.readCollection<Invoice>(companyHash, COLLECTIONS.invoices).find(
            (inv) => inv.id === entityId,
          ) ?? null
        );
      case 'expense':
        return (
          this.readCollection<OfficeExpense>(companyHash, COLLECTIONS.officeExpenses).find(
            (exp) => exp.id === entityId,
          ) ?? null
        );
      case 'expense_category':
        return (
          this.readCollection<ExpenseCategory>(companyHash, COLLECTIONS.expenseCategories).find(
            (cat) => cat.id === entityId,
          ) ?? null
        );
      case 'expense_policy':
        return (
          this.readCollection<ExpensePolicyRule>(companyHash, COLLECTIONS.expensePolicies).find(
            (pol) => pol.id === entityId,
          ) ?? null
        );
      case 'employee_grade':
        return (
          this.readCollection<EmployeeGrade>(companyHash, COLLECTIONS.employeeGrades).find(
            (g) => g.id === entityId,
          ) ?? null
        );
      case 'claim':
        return (
          this.readCollection<ExpenseClaim>(companyHash, COLLECTIONS.expenseClaims).find(
            (clm) => clm.id === entityId,
          ) ?? null
        );
      case 'party':
        return (
          this.readCollection<Party>(companyHash, COLLECTIONS.parties).find(
            (p) => p.id === entityId,
          ) ?? null
        );
      case 'attendance':
        return null;
    }
  }

  private reconstructInputFromEntity(
    entityType: SyncIssueEntityType,
    entity:
      | Voucher
      | Bill
      | Invoice
      | Party
      | OfficeExpense
      | ExpenseCategory
      | ExpensePolicyRule
      | EmployeeGrade
      | ExpenseClaim
      | null,
  ): unknown {
    if (!entity) return null;
    if (entityType === 'voucher') {
      const v = entity as Voucher;
      return {
        type: v.type,
        voucherDate: v.voucherDate,
        narration: v.narration,
        lines: v.lines.map((line) => ({
          ledgerId: line.ledgerId,
          debitPaise: line.debitPaise,
          creditPaise: line.creditPaise,
          dimensions: line.dimensions,
          partyId: line.partyId,
        })),
      } satisfies VoucherInput;
    }
    if (entityType === 'bill') {
      const b = entity as Bill;
      return {
        partyId: b.partyId,
        supplierInvoiceNumber: b.supplierInvoiceNumber,
        invoiceDate: b.invoiceDate,
        dueDate: b.dueDate,
        narration: b.narration,
        tdsSection: b.tdsSection,
        tdsRateBp: b.tdsRateBp,
        ...(b.supplierGstin !== undefined ? { supplierGstin: b.supplierGstin } : {}),
        ...(b.placeOfSupply !== undefined ? { placeOfSupply: b.placeOfSupply } : {}),
        ...(b.inputTaxEligible !== undefined ? { inputTaxEligible: b.inputTaxEligible } : {}),
        ...(b.inputTaxIneligibleReason !== undefined
          ? { inputTaxIneligibleReason: b.inputTaxIneligibleReason }
          : {}),
        lines: b.lines.map((line) => ({
          description: line.description,
          ledgerId: line.ledgerId,
          quantityMilli: line.quantityMilli,
          ratePaise: line.ratePaise,
          taxRate: line.taxRate,
          projectId: line.projectId,
          siteId: line.siteId,
        })),
        allowDuplicate: true,
      };
    }
    if (entityType === 'invoice') {
      const inv = entity as Invoice;
      return {
        partyId: inv.partyId,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        projectId: inv.projectId,
        siteId: inv.siteId,
        ...(inv.customerGstin !== undefined ? { customerGstin: inv.customerGstin } : {}),
        placeOfSupply: inv.placeOfSupply,
        narration: inv.narration,
        retentionRateBp: inv.retentionRateBp,
        retentionReleaseDate: inv.retentionReleaseDate,
        lines: inv.lines.map((line) => ({
          description: line.description,
          ledgerId: line.ledgerId,
          quantityMilli: line.quantityMilli,
          ratePaise: line.ratePaise,
          taxRate: line.taxRate,
        })),
      } satisfies InvoiceInput;
    }
    if (entityType === 'expense') {
      const exp = entity as OfficeExpense;
      return {
        expenseDate: exp.expenseDate,
        categoryId: exp.categoryId,
        expenseLedgerId: exp.expenseLedgerId,
        partyId: exp.partyId,
        vendorName: exp.vendorName,
        reference: exp.reference,
        description: exp.description,
        narration: exp.narration,
        amountPaise: exp.amountPaise,
        taxRate: exp.taxRate,
        ...(exp.vendorGstin !== undefined ? { vendorGstin: exp.vendorGstin } : {}),
        ...(exp.placeOfSupply !== undefined ? { placeOfSupply: exp.placeOfSupply } : {}),
        ...(exp.inputTaxEligible !== undefined ? { inputTaxEligible: exp.inputTaxEligible } : {}),
        ...(exp.inputTaxIneligibleReason !== undefined
          ? { inputTaxIneligibleReason: exp.inputTaxIneligibleReason }
          : {}),
        departmentId: exp.departmentId,
        projectId: exp.projectId,
        siteId: exp.siteId,
      } satisfies OfficeExpenseInput;
    }
    if (entityType === 'expense_category') {
      const cat = entity as ExpenseCategory;
      return {
        name: cat.name,
        defaultLedgerId: cat.defaultLedgerId,
        defaultDepartmentId: cat.defaultDepartmentId,
        defaultProjectId: cat.defaultProjectId,
        defaultSiteId: cat.defaultSiteId,
      } satisfies ExpenseCategoryInput;
    }
    if (entityType === 'expense_policy') {
      const pol = entity as ExpensePolicyRule;
      return {
        scopeType: pol.scopeType,
        claimLineType: pol.claimLineType,
        gradeId: pol.gradeId,
        categoryId: pol.categoryId,
        limitPaise: pol.limitPaise,
        receiptRequired: pol.receiptRequired,
        receiptThresholdPaise: pol.receiptThresholdPaise,
      } satisfies ExpensePolicyInput;
    }
    if (entityType === 'employee_grade') {
      const g = entity as EmployeeGrade;
      return {
        code: g.code,
        name: g.name,
        perKmRatePaise: g.perKmRatePaise,
        dailyAllowancePaise: g.dailyAllowancePaise,
        allowActual: g.allowActual,
        allowRate: g.allowRate,
      } satisfies EmployeeGradeInput;
    }
    if (entityType === 'claim') {
      const clm = entity as ExpenseClaim;
      return {
        employeeId: clm.employeeId,
        method: clm.method,
        fromDate: clm.fromDate,
        toDate: clm.toDate,
        purpose: clm.purpose,
        origin: clm.origin,
        destination: clm.destination,
        departmentId: clm.departmentId,
        projectId: clm.projectId,
        siteId: clm.siteId,
        narration: clm.narration,
        lines:
          clm.method === 'actual'
            ? clm.lines
                .filter((line): line is ClaimLine & { lineType: ActualExpenseLineType } =>
                  isActualExpenseLineType(line.lineType),
                )
                .map((line) => ({
                  expenseDate: line.expenseDate,
                  lineType: line.lineType,
                  description: line.description,
                  amountPaise: line.amountPaise,
                  ledgerId: line.ledgerId,
                  receiptAttachmentId: line.receiptAttachmentId,
                }))
            : [],
        ...(clm.method === 'rate'
          ? {
              distanceKmMilli: clm.distanceKmMilli,
              daysMilli: clm.daysMilli,
              rateExpenseLedgerId: clm.lines[0]?.ledgerId ?? null,
            }
          : {}),
      } satisfies ExpenseClaimInput;
    }
    const p = entity as Party;
    return {
      code: p.code,
      name: p.name,
      type: p.type,
      contactName: p.contactName,
      phone: p.phone,
      email: p.email,
      address: p.address,
      stateCode: p.stateCode,
      pincode: p.pincode,
      pan: p.pan,
      gstin: p.gstin,
      paymentTermsDays: p.paymentTermsDays,
      creditLimitPaise: p.creditLimitPaise,
      gradeId: p.gradeId,
      allowDuplicate: true,
    };
  }

  private buildSyncIssueFromGroup(
    group: readonly SyncCommandResult[],
    outboxById: ReadonlyMap<string, OutboxCommand>,
    localEntityBefore:
      | Voucher
      | Bill
      | Invoice
      | Party
      | OfficeExpense
      | ExpenseCategory
      | ExpensePolicyRule
      | EmployeeGrade
      | ExpenseClaim
      | null,
    companyName: string,
    fallbackUserId: string,
  ): SyncIssue {
    const firstResult = group[0]!;
    const terminalResult = group.at(-1)!;
    const firstOutbox = outboxById.get(firstResult.commandId);
    const userId = firstOutbox?.userId ?? fallbackUserId;
    const entityType = syncCommandEntityType(terminalResult.commandType);
    const createdOffline = group.some((item) => item.commandType.endsWith('.create'));
    const submitAfterSave = group.some((item) => item.commandType.endsWith('.submit'));

    let rawInput: unknown = null;
    let postPayload: SyncIssueStoredPayload['postPayload'] = null;
    for (const item of group) {
      const outbox = outboxById.get(item.commandId);
      if (!outbox) continue;
      if (item.commandType.endsWith('.create') || item.commandType.endsWith('.update')) {
        if (outbox.payload && typeof outbox.payload === 'object') {
          const copy = { ...(outbox.payload as Record<string, unknown>) };
          delete copy.baseUpdatedAt;
          rawInput = copy;
        } else {
          rawInput = outbox.payload;
        }
      } else if (item.commandType === 'voucher.post') {
        if (outbox.payload && typeof outbox.payload === 'object') {
          postPayload = outbox.payload as SyncIssueStoredPayload['postPayload'];
        }
      }
    }
    if (rawInput === null) {
      rawInput = this.reconstructInputFromEntity(entityType, localEntityBefore);
    }

    const serverObj =
      terminalResult.result && typeof terminalResult.result === 'object'
        ? (terminalResult.result as Record<string, unknown>)
        : null;
    const serverStillDraft =
      entityType === 'party' ||
      entityType === 'expense_category' ||
      entityType === 'expense_policy' ||
      entityType === 'employee_grade'
        ? true
        : serverObj && typeof serverObj.status === 'string'
          ? entityType === 'claim'
            ? isClaimEditable(serverObj.status as ExpenseClaim['status'])
            : serverObj.status === 'draft'
          : true;

    const { category, availableFixes } = classifySyncRejection({
      errorCode: terminalResult.errorCode,
      commandType: terminalResult.commandType,
      serverStillDraft,
    });

    let entityTitle: string;
    let documentDate: IsoDate | null = null;
    let amountPaise: number | null = null;
    let voucherNumber: string | null = null;
    let offlineSummary: string | null;
    let serverSummary: string | null = null;

    if (entityType === 'voucher') {
      const lv = localEntityBefore as Voucher | null;
      const vi = rawInput as Partial<VoucherInput> | null;
      const vType = lv?.type ?? vi?.type ?? 'journal';
      const narration = (lv?.narration ?? vi?.narration ?? '').trim();
      voucherNumber =
        (typeof postPayload?.number === 'string' ? postPayload.number : null) ?? lv?.number ?? null;
      documentDate = lv?.voucherDate ?? vi?.voucherDate ?? null;
      amountPaise =
        lv?.totalPaise ?? (Array.isArray(vi?.lines) ? voucherTotals(vi.lines).debit : null);
      const baseLabel = voucherNumber
        ? `${voucherTypeLabel(vType)} ${voucherNumber}`
        : `${voucherTypeLabel(vType)} voucher`;
      entityTitle = narration ? `${baseLabel} — ${narration}` : baseLabel;
      const parts: string[] = [voucherTypeLabel(vType)];
      if (documentDate) parts.push(`Dated ${formatIsoDate(documentDate)}`);
      if (narration) parts.push(narration);
      if (amountPaise !== null) parts.push(formatPaise(amountPaise));
      offlineSummary = parts.join(' · ');

      if (serverObj) {
        const sv = serverObj as unknown as Voucher;
        const sParts = [`${voucherTypeLabel(sv.type)} (${sv.status})`];
        if (sv.voucherDate) sParts.push(`Dated ${formatIsoDate(sv.voucherDate)}`);
        if (sv.narration) sParts.push(sv.narration);
        if (typeof sv.totalPaise === 'number') sParts.push(formatPaise(sv.totalPaise));
        serverSummary = sParts.join(' · ');
      }
    } else if (entityType === 'bill') {
      const lb = localEntityBefore as Bill | null;
      const bi = rawInput as Partial<BillInput> | null;
      const invNo = lb?.supplierInvoiceNumber ?? bi?.supplierInvoiceNumber ?? '';
      documentDate = lb?.invoiceDate ?? bi?.invoiceDate ?? null;
      amountPaise = lb?.totalPaise ?? null;
      entityTitle = lb
        ? `Bill ${lb.supplierInvoiceNumber} — ${lb.partyName}`
        : invNo
          ? `Bill ${invNo}`
          : 'Supplier bill';
      const parts: string[] = [];
      if (invNo) parts.push(`Invoice ${invNo}`);
      if (documentDate) parts.push(`Dated ${formatIsoDate(documentDate)}`);
      if (amountPaise !== null) parts.push(`Total ${formatPaise(amountPaise)}`);
      const narration = (lb?.narration ?? bi?.narration ?? '').trim();
      if (narration) parts.push(narration);
      offlineSummary = parts.length > 0 ? parts.join(' · ') : null;

      if (serverObj) {
        const sb = serverObj as unknown as Bill;
        const sParts = [`Invoice ${sb.supplierInvoiceNumber} (${sb.status})`];
        if (sb.invoiceDate) sParts.push(`Dated ${formatIsoDate(sb.invoiceDate)}`);
        if (typeof sb.totalPaise === 'number') sParts.push(`Total ${formatPaise(sb.totalPaise)}`);
        if (sb.narration) sParts.push(sb.narration);
        serverSummary = sParts.join(' · ');
      }
    } else if (entityType === 'invoice') {
      const li = localEntityBefore as Invoice | null;
      const ii = rawInput as Partial<InvoiceInput> | null;
      documentDate = li?.invoiceDate ?? ii?.invoiceDate ?? null;
      amountPaise = li?.totalPaise ?? null;
      entityTitle = li ? `Invoice ${li.invoiceNumber} — ${li.partyName}` : 'Customer invoice';
      const parts: string[] = [];
      if (li?.invoiceNumber) parts.push(`Invoice ${li.invoiceNumber}`);
      if (documentDate) parts.push(`Dated ${formatIsoDate(documentDate)}`);
      if (amountPaise !== null) parts.push(`Total ${formatPaise(amountPaise)}`);
      const narration = (li?.narration ?? ii?.narration ?? '').trim();
      if (narration) parts.push(narration);
      offlineSummary = parts.length > 0 ? parts.join(' · ') : null;

      if (serverObj) {
        const si = serverObj as unknown as Invoice;
        const sParts = [`Invoice ${si.invoiceNumber} (${si.status})`];
        if (si.invoiceDate) sParts.push(`Dated ${formatIsoDate(si.invoiceDate)}`);
        if (typeof si.totalPaise === 'number') sParts.push(`Total ${formatPaise(si.totalPaise)}`);
        if (si.narration) sParts.push(si.narration);
        serverSummary = sParts.join(' · ');
      }
    } else if (entityType === 'expense') {
      const le = localEntityBefore as OfficeExpense | null;
      const ei = rawInput as Partial<OfficeExpenseInput> | null;
      documentDate = le?.expenseDate ?? ei?.expenseDate ?? null;
      amountPaise = le?.totalPaise ?? ei?.amountPaise ?? null;
      entityTitle = le
        ? `Expense ${le.expenseNumber} — ${le.categoryName}`
        : ei?.description
          ? `Office expense — ${ei.description}`
          : 'Office expense';
      const parts: string[] = [];
      if (le?.expenseNumber) parts.push(le.expenseNumber);
      if (documentDate) parts.push(`Dated ${formatIsoDate(documentDate)}`);
      if (amountPaise !== null) parts.push(`Total ${formatPaise(amountPaise)}`);
      const descText = (le?.description ?? ei?.description ?? '').trim();
      if (descText) parts.push(descText);
      offlineSummary = parts.length > 0 ? parts.join(' · ') : null;

      if (serverObj) {
        const se = serverObj as unknown as OfficeExpense;
        const sParts = [`Expense ${se.expenseNumber} (${se.status})`];
        if (se.expenseDate) sParts.push(`Dated ${formatIsoDate(se.expenseDate)}`);
        if (typeof se.totalPaise === 'number') sParts.push(`Total ${formatPaise(se.totalPaise)}`);
        if (se.description) sParts.push(se.description);
        serverSummary = sParts.join(' · ');
      }
    } else if (entityType === 'expense_category') {
      const lc = localEntityBefore as ExpenseCategory | null;
      const ci = rawInput as Partial<ExpenseCategoryInput> | null;
      const catName = lc?.name ?? ci?.name ?? '';
      entityTitle = catName ? `Expense category ${catName}` : 'Expense category';
      offlineSummary = catName ? `Category ${catName}` : null;
    } else if (entityType === 'expense_policy') {
      const lp = localEntityBefore as ExpensePolicyRule | null;
      const label = lp ? expensePolicyTargetLabel(lp) : '';
      entityTitle = label ? `Expense policy (${label})` : 'Expense policy rule';
      offlineSummary = label || null;
    } else if (entityType === 'employee_grade') {
      const lg = localEntityBefore as EmployeeGrade | null;
      const gi = rawInput as Partial<EmployeeGradeInput> | null;
      const code = lg?.code ?? gi?.code ?? '';
      const name = lg?.name ?? gi?.name ?? '';
      const label = code && name ? employeeGradeLabel({ code, name }) : code || name;
      entityTitle = label ? `TA/DA grade ${label}` : 'TA/DA grade';
      offlineSummary = label ? `Grade ${label}` : null;
    } else if (entityType === 'claim') {
      const lclm = localEntityBefore as ExpenseClaim | null;
      const cli = rawInput as Partial<ExpenseClaimInput> | null;
      documentDate = lclm?.fromDate ?? cli?.fromDate ?? null;
      amountPaise =
        lclm?.totalPaise ?? (Array.isArray(cli?.lines) ? claimTotals(cli.lines).totalPaise : null);
      entityTitle = lclm
        ? `TA/DA claim ${lclm.claimNumber} — ${lclm.employeeName}`
        : cli?.purpose
          ? `TA/DA claim — ${cli.purpose}`
          : 'TA/DA claim';
      const parts: string[] = [];
      if (lclm?.claimNumber) parts.push(lclm.claimNumber);
      if (documentDate) parts.push(`From ${formatIsoDate(documentDate)}`);
      if (amountPaise !== null) parts.push(`Total ${formatPaise(amountPaise)}`);
      const purposeText = (lclm?.purpose ?? cli?.purpose ?? '').trim();
      if (purposeText) parts.push(purposeText);
      offlineSummary = parts.length > 0 ? parts.join(' · ') : null;

      if (serverObj) {
        const sc = serverObj as unknown as ExpenseClaim;
        const sParts = [`Claim ${sc.claimNumber} (${sc.status})`];
        if (sc.origin && sc.destination) sParts.push(claimRouteLabel(sc));
        if (typeof sc.totalPaise === 'number') sParts.push(`Total ${formatPaise(sc.totalPaise)}`);
        if (sc.purpose) sParts.push(sc.purpose);
        serverSummary = sParts.join(' · ');
      }
    } else if (entityType === 'attendance') {
      const ai = rawInput as { workDate?: string; activity?: string; workers?: number } | null;
      documentDate = (ai?.workDate as IsoDate | undefined) ?? null;
      entityTitle = ai?.activity ? `Labour attendance — ${ai.activity}` : 'Labour attendance';
      const parts: string[] = [];
      if (documentDate) parts.push(formatIsoDate(documentDate));
      if (typeof ai?.workers === 'number') parts.push(`${ai.workers} workers`);
      offlineSummary = parts.length > 0 ? parts.join(' · ') : null;
    } else {
      const lp = localEntityBefore as Party | null;
      const pi = rawInput as Partial<PartyInput> | null;
      entityTitle = lp
        ? `Party ${partyLabel(lp)}`
        : pi?.name
          ? `Party ${pi.code ? `${pi.code} — ` : ''}${pi.name}`
          : 'Party';
      const parts: string[] = [];
      if (lp) parts.push(partyLabel(lp));
      else if (pi?.name) parts.push(`${pi.code ? `${pi.code} — ` : ''}${pi.name}`);
      const phone = lp?.phone ?? pi?.phone;
      if (phone) parts.push(phone);
      const gstin = lp?.gstin ?? pi?.gstin;
      if (gstin) parts.push(`GSTIN ${gstin}`);
      offlineSummary = parts.length > 0 ? parts.join(' · ') : null;

      if (serverObj) {
        const sp = serverObj as unknown as Party;
        const sParts = [partyLabel(sp)];
        if (sp.phone) sParts.push(sp.phone);
        if (sp.gstin) sParts.push(`GSTIN ${sp.gstin}`);
        serverSummary = sParts.join(' · ');
      }
    }

    const storedPayload: SyncIssueStoredPayload = {
      input: rawInput,
      postPayload,
    };

    return {
      id: terminalResult.commandId,
      companyId: terminalResult.companyId,
      companyName,
      userId,
      commandType: terminalResult.commandType,
      entityType,
      entityId: terminalResult.entityId,
      entityTitle,
      documentDate,
      amountPaise,
      voucherNumber,
      category,
      errorCode: terminalResult.errorCode ?? 'VALIDATION_FAILED',
      reason:
        terminalResult.errorMessage ?? 'This offline change could not be applied on the server.',
      ...(terminalResult.fieldErrors ? { fieldErrors: terminalResult.fieldErrors } : {}),
      availableFixes,
      createdOffline,
      submitAfterSave,
      payload: storedPayload,
      offlineSummary,
      serverSummary,
      createdAt: firstOutbox?.createdAt ?? terminalResult.appliedAt,
      rejectedAt: terminalResult.appliedAt,
    };
  }

  private removeOptimisticApprovalForDocument(
    companyId: string,
    documentType: ApprovalDocumentType,
    documentId: string,
    keepApprovalId?: string | null,
  ): void {
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const approvals = this.readCollection<ApprovalRequest>(
      companyHash,
      COLLECTIONS.approvalRequests,
    );
    for (const req of approvals) {
      if (
        req.documentType === documentType &&
        req.documentId === documentId &&
        req.id !== keepApprovalId
      ) {
        this.deleteCompanyRecord(companyId, 'approvalRequests', req.id);
      }
    }
  }

  /**
   * Reconciles server push outcomes against local optimistic state before incremental changes
   * are applied: drains processed outbox commands, removes temporary local audit entries (which
   * are replaced by server audit rows), reverts or deletes rejected optimistic changes, and
   * records structured Sync issues for user resolution.
   */
  reconcilePushResults(results: readonly SyncCommandResult[]): void {
    if (results.length === 0) return;
    const delOutbox = this.db.prepare('DELETE FROM outbox_commands WHERE command_hash = ?');
    this.runInTransaction(() => {
      const outboxById = new Map(this.listOutboxCommands().map((cmd) => [cmd.commandId, cmd]));
      const fallbackUserId = this.getMeta<SyncStateMeta>('sync_state')?.lastUserId ?? '';

      const preEntityByKey = new Map<
        string,
        | Voucher
        | Bill
        | Invoice
        | Party
        | OfficeExpense
        | ExpenseCategory
        | ExpensePolicyRule
        | EmployeeGrade
        | ExpenseClaim
        | null
      >();
      const companyNameByKey = new Map<string, string>();
      for (const item of results) {
        if (item.status !== 'rejected') continue;
        const entityType = syncCommandEntityType(item.commandType);
        const entityKey = `${item.companyId}:${entityType}:${item.entityId}`;
        if (!preEntityByKey.has(entityKey)) {
          preEntityByKey.set(
            entityKey,
            this.readLocalEntity(item.companyId, entityType, item.entityId),
          );
        }
        const userId = outboxById.get(item.commandId)?.userId ?? fallbackUserId;
        const compKey = `${userId}:${item.companyId}`;
        if (!companyNameByKey.has(compKey)) {
          companyNameByKey.set(compKey, this.resolveCompanyLabel(userId, item.companyId));
        }
      }

      for (const item of results) {
        delOutbox.run(hmacIndex(this.key, 'command', item.commandId));
        this.deleteCompanyRecord(item.companyId, 'auditEntries', item.commandId);

        if (item.status === 'rejected') {
          const entityType = syncCommandEntityType(item.commandType);
          const collection: OfflineCollection =
            entityType === 'bill'
              ? 'bills'
              : entityType === 'voucher'
                ? 'vouchers'
                : entityType === 'invoice'
                  ? 'invoices'
                  : entityType === 'expense'
                    ? 'officeExpenses'
                    : entityType === 'expense_category'
                      ? 'expenseCategories'
                      : entityType === 'expense_policy'
                        ? 'expensePolicies'
                        : entityType === 'employee_grade'
                          ? 'employeeGrades'
                          : entityType === 'claim'
                            ? 'expenseClaims'
                            : 'parties';

          if (item.commandType === 'bill.submit') {
            const keepId = (item.result as Bill | null)?.approval?.id ?? null;
            this.removeOptimisticApprovalForDocument(item.companyId, 'bill', item.entityId, keepId);
          } else if (item.commandType === 'voucher.submit') {
            const keepId = (item.result as Voucher | null)?.approval?.id ?? null;
            this.removeOptimisticApprovalForDocument(
              item.companyId,
              'journal',
              item.entityId,
              keepId,
            );
          } else if (item.commandType === 'invoice.submit') {
            const keepId = (item.result as Invoice | null)?.approval?.id ?? null;
            this.removeOptimisticApprovalForDocument(
              item.companyId,
              'invoice',
              item.entityId,
              keepId,
            );
          } else if (item.commandType === 'expense.submit') {
            const keepId = (item.result as OfficeExpense | null)?.approval?.id ?? null;
            this.removeOptimisticApprovalForDocument(
              item.companyId,
              'expense',
              item.entityId,
              keepId,
            );
          } else if (item.commandType === 'claim.submit') {
            const keepId = (item.result as ExpenseClaim | null)?.approval?.id ?? null;
            this.removeOptimisticApprovalForDocument(
              item.companyId,
              'claim',
              item.entityId,
              keepId,
            );
          }

          if (item.commandType.endsWith('.create')) {
            this.deleteCompanyRecord(item.companyId, collection, item.entityId);
          } else if (item.result && typeof item.result === 'object') {
            this.upsertCompanyRecord(item.companyId, collection, item.entityId, item.result);
            const serverApproval = (item.result as { approval?: ApprovalRequest | null }).approval;
            if (serverApproval?.id) {
              this.upsertCompanyRecord(
                item.companyId,
                'approvalRequests',
                serverApproval.id,
                serverApproval,
              );
            }
          } else if (item.errorCode === 'NOT_FOUND') {
            this.deleteCompanyRecord(item.companyId, collection, item.entityId);
          } else if (item.commandType === 'voucher.post' || item.commandType === 'voucher.submit') {
            const target = this.readLocalEntity(
              item.companyId,
              'voucher',
              item.entityId,
            ) as Voucher | null;
            if (target && target.status !== 'draft') {
              this.upsertCompanyRecord(item.companyId, 'vouchers', target.id, {
                ...target,
                status: 'draft',
                number: null,
                postedAt: null,
                approval: null,
              } satisfies Voucher);
            }
          } else if (item.commandType === 'bill.submit') {
            const target = this.readLocalEntity(
              item.companyId,
              'bill',
              item.entityId,
            ) as Bill | null;
            if (target && target.status === 'submitted') {
              this.upsertCompanyRecord(item.companyId, 'bills', target.id, {
                ...target,
                status: 'draft',
                approval: null,
              } satisfies Bill);
            }
          } else if (item.commandType === 'invoice.submit') {
            const target = this.readLocalEntity(
              item.companyId,
              'invoice',
              item.entityId,
            ) as Invoice | null;
            if (target && target.status === 'submitted') {
              this.upsertCompanyRecord(item.companyId, 'invoices', target.id, {
                ...target,
                status: 'draft',
                approval: null,
              } satisfies Invoice);
            }
          } else if (item.commandType === 'expense.submit') {
            const target = this.readLocalEntity(
              item.companyId,
              'expense',
              item.entityId,
            ) as OfficeExpense | null;
            if (target && target.status === 'submitted') {
              this.upsertCompanyRecord(item.companyId, 'officeExpenses', target.id, {
                ...target,
                status: 'draft',
                approval: null,
              } satisfies OfficeExpense);
            }
          } else if (item.commandType === 'claim.submit') {
            const target = this.readLocalEntity(
              item.companyId,
              'claim',
              item.entityId,
            ) as ExpenseClaim | null;
            if (target && target.status === 'submitted') {
              this.upsertCompanyRecord(item.companyId, 'expenseClaims', target.id, {
                ...target,
                status: 'draft',
                approval: null,
              } satisfies ExpenseClaim);
            }
          }
          continue;
        }

        if (item.commandType === 'voucher.delete') {
          this.deleteCompanyRecord(item.companyId, 'vouchers', item.entityId);
        } else if (item.result && typeof item.result === 'object') {
          if (
            item.commandType === 'bill.create' ||
            item.commandType === 'bill.update' ||
            item.commandType === 'bill.submit'
          ) {
            this.upsertCompanyRecord(item.companyId, 'bills', item.entityId, item.result);
          } else if (
            item.commandType === 'voucher.create' ||
            item.commandType === 'voucher.update' ||
            item.commandType === 'voucher.post' ||
            item.commandType === 'voucher.submit'
          ) {
            const voucherResult = item.result as Voucher;
            if (item.commandType === 'voucher.submit') {
              this.removeOptimisticApprovalForDocument(
                item.companyId,
                'journal',
                item.entityId,
                voucherResult.approval?.id ?? null,
              );
              if (voucherResult.approval) {
                this.upsertCompanyRecord(
                  item.companyId,
                  'approvalRequests',
                  voucherResult.approval.id,
                  voucherResult.approval,
                );
              }
            }
            this.upsertCompanyRecord(item.companyId, 'vouchers', item.entityId, voucherResult);
          } else if (
            item.commandType === 'invoice.create' ||
            item.commandType === 'invoice.update' ||
            item.commandType === 'invoice.submit'
          ) {
            this.upsertCompanyRecord(item.companyId, 'invoices', item.entityId, item.result);
          } else if (
            item.commandType === 'expense.create' ||
            item.commandType === 'expense.update' ||
            item.commandType === 'expense.submit'
          ) {
            this.upsertCompanyRecord(item.companyId, 'officeExpenses', item.entityId, item.result);
          } else if (
            item.commandType === 'claim.create' ||
            item.commandType === 'claim.update' ||
            item.commandType === 'claim.submit'
          ) {
            this.upsertCompanyRecord(item.companyId, 'expenseClaims', item.entityId, item.result);
          } else if (
            item.commandType === 'expense_category.create' ||
            item.commandType === 'expense_category.update'
          ) {
            this.upsertCompanyRecord(
              item.companyId,
              'expenseCategories',
              item.entityId,
              item.result,
            );
          } else if (
            item.commandType === 'expense_policy.create' ||
            item.commandType === 'expense_policy.update'
          ) {
            this.upsertCompanyRecord(item.companyId, 'expensePolicies', item.entityId, item.result);
          } else if (
            item.commandType === 'employee_grade.create' ||
            item.commandType === 'employee_grade.update'
          ) {
            this.upsertCompanyRecord(item.companyId, 'employeeGrades', item.entityId, item.result);
          } else if (item.commandType === 'party.create' || item.commandType === 'party.update') {
            this.upsertCompanyRecord(item.companyId, 'parties', item.entityId, item.result);
          } else if (item.commandType === 'attendance.create') {
            const project = item.result as { id?: string } | null;
            if (project?.id) {
              this.upsertCompanyRecord(item.companyId, 'projects', project.id, item.result);
            }
          }
        }
      }

      const rejectedGroups: SyncCommandResult[][] = [];
      for (const item of results) {
        if (item.status !== 'rejected' || item.idempotent) continue;
        const prevGroup = rejectedGroups.at(-1);
        const prevItem = prevGroup?.[0];
        if (
          prevGroup &&
          prevItem &&
          prevItem.companyId === item.companyId &&
          prevItem.entityId === item.entityId
        ) {
          prevGroup.push(item);
        } else {
          rejectedGroups.push([item]);
        }
      }

      for (const group of rejectedGroups) {
        const first = group[0]!;
        const entityType = syncCommandEntityType(first.commandType);
        const localBefore =
          preEntityByKey.get(`${first.companyId}:${entityType}:${first.entityId}`) ?? null;
        const userId = outboxById.get(first.commandId)?.userId ?? fallbackUserId;
        const companyName = companyNameByKey.get(`${userId}:${first.companyId}`) ?? 'Company';
        const issue = this.buildSyncIssueFromGroup(
          group,
          outboxById,
          localBefore,
          companyName,
          fallbackUserId,
        );
        this.saveSyncIssue(issue);
      }
    });
  }

  recordRejectedCommands(results: readonly SyncCommandResult[]): void {
    if (results.length === 0) return;
    const existing = this.listRejectedCommands();
    const byId = new Map(existing.map((entry) => [entry.commandId, entry]));
    for (const item of results) {
      byId.set(item.commandId, item);
    }
    this.setMeta('rejected_commands', [...byId.values()]);
  }

  listRejectedCommands(): SyncCommandResult[] {
    return this.getMeta<SyncCommandResult[]>('rejected_commands') ?? [];
  }

  findUserByEmail(email: string): StoredOfflineUser | null {
    const emailHash = hmacIndex(this.key, 'email', email.trim().toLowerCase());
    const row = this.db
      .prepare('SELECT user_hash, payload FROM offline_users WHERE email_hash = ?')
      .get(emailHash) as { user_hash: string; payload: Uint8Array } | undefined;
    if (!row) return null;
    return decryptJson<StoredOfflineUser>(this.key, `user:${row.user_hash}`, row.payload);
  }

  getUserById(userId: string): StoredOfflineUser | null {
    const userHash = hmacIndex(this.key, 'user', userId);
    const row = this.db
      .prepare('SELECT payload FROM offline_users WHERE user_hash = ?')
      .get(userHash) as { payload: Uint8Array } | undefined;
    if (!row) return null;
    return decryptJson<StoredOfflineUser>(this.key, `user:${userHash}`, row.payload);
  }

  listUserCompanies(userId: string): CompanySummary[] {
    const userHash = hmacIndex(this.key, 'user', userId);
    const rows = this.db
      .prepare(
        'SELECT company_hash, payload FROM user_companies WHERE user_hash = ? ORDER BY sort_order ASC',
      )
      .all(userHash) as { company_hash: string; payload: Uint8Array }[];
    return rows.map(
      (row) =>
        decryptJson<UserMembershipRecord>(
          this.key,
          `membership:${userHash}:${row.company_hash}`,
          row.payload,
        ).summary,
    );
  }

  listOwnerCompanies(userId: string): Company[] {
    const summaries = this.listUserCompanies(userId);
    const profiles: Company[] = [];
    for (const summary of summaries) {
      const data = this.loadCompanyData(userId, summary.id);
      if (data) profiles.push(data.profile);
    }
    return profiles;
  }

  private readCollection<T>(companyHash: string, collection: string): T[] {
    const collectionHash = hmacIndex(this.key, 'collection', collection);
    const rows = this.db
      .prepare(
        `SELECT record_hash, payload
         FROM company_records
         WHERE company_hash = ? AND collection_hash = ?
         ORDER BY sort_order ASC`,
      )
      .all(companyHash, collectionHash) as { record_hash: string; payload: Uint8Array }[];
    return rows.map((row) =>
      decryptJson<T>(
        this.key,
        `record:${companyHash}:${collectionHash}:${row.record_hash}`,
        row.payload,
      ),
    );
  }

  loadCompanyData(userId: string, companyId: string): SyncCompanyData | null {
    const userHash = hmacIndex(this.key, 'user', userId);
    const companyHash = hmacIndex(this.key, 'company', companyId);
    const membershipRow = this.db
      .prepare('SELECT payload FROM user_companies WHERE user_hash = ? AND company_hash = ?')
      .get(userHash, companyHash) as { payload: Uint8Array } | undefined;
    if (!membershipRow) return null;

    const membership = decryptJson<UserMembershipRecord>(
      this.key,
      `membership:${userHash}:${companyHash}`,
      membershipRow.payload,
    );
    const [meta] = this.readCollection<CompanyMetaRecord>(companyHash, COLLECTIONS.meta);
    if (!meta) return null;
    const queuedForCompany = this.listQueuedAttachments().filter(
      (item) => item.companyId === companyId,
    );

    return {
      summary: membership.summary,
      profile: meta.profile,
      assignedProjectIds: membership.assignedProjectIds,
      ledgerGroups: this.readCollection<LedgerGroup>(companyHash, COLLECTIONS.ledgerGroups).sort(
        (a, b) => a.name.localeCompare(b.name),
      ),
      ledgers: this.readCollection<Ledger>(companyHash, COLLECTIONS.ledgers).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
      financialYears: this.readCollection<FinancialYear>(
        companyHash,
        COLLECTIONS.financialYears,
      ).sort((a, b) => a.startDate.localeCompare(b.startDate)),
      periodCloses: this.readCollection<PeriodClose>(companyHash, COLLECTIONS.periodCloses).sort(
        (a, b) => a.period.periodNo - b.period.periodNo,
      ),
      numberingRules: meta.numberingRules,
      openingBalances: meta.openingBalances,
      dimensionValues: this.readCollection<DimensionValue>(
        companyHash,
        COLLECTIONS.dimensionValues,
      ).sort((a, b) => a.kind.localeCompare(b.kind) || a.code.localeCompare(b.code)),
      projects: this.readCollection<ProjectDetail>(companyHash, COLLECTIONS.projects).sort((a, b) =>
        a.code.localeCompare(b.code),
      ),
      people: this.readCollection<ProjectMember>(companyHash, COLLECTIONS.people).sort((a, b) =>
        a.displayName.localeCompare(b.displayName),
      ),
      parties: this.readCollection<Party>(companyHash, COLLECTIONS.parties).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
      partyDocuments: this.mergeCompanyAttachments(
        companyId,
        'party',
        meta.partyDocuments,
        queuedForCompany,
      ),
      vouchers: this.readCollection<Voucher>(companyHash, COLLECTIONS.vouchers),
      bills: this.readCollection<Bill>(companyHash, COLLECTIONS.bills),
      billAttachments: this.mergeCompanyAttachments(
        companyId,
        'bill',
        meta.billAttachments,
        queuedForCompany,
      ),
      payments: this.readCollection<Payment>(companyHash, COLLECTIONS.payments),
      recurringBills: this.readCollection<RecurringBill>(
        companyHash,
        COLLECTIONS.recurringBills,
      ).sort((a, b) => a.name.localeCompare(b.name)),
      invoices: this.readCollection<Invoice>(companyHash, COLLECTIONS.invoices),
      invoiceAttachments: this.mergeCompanyAttachments(
        companyId,
        'invoice',
        meta.invoiceAttachments,
        queuedForCompany,
      ),
      retentionReleases: this.readCollection<RetentionReleaseDetail>(
        companyHash,
        COLLECTIONS.retentionReleases,
      ).sort(
        (a, b) =>
          b.releaseDate.localeCompare(a.releaseDate) || b.createdAt.localeCompare(a.createdAt),
      ),
      receipts: this.readCollection<Receipt>(companyHash, COLLECTIONS.receipts),
      nettings: this.readCollection<Netting>(companyHash, COLLECTIONS.nettings),
      expenseCategories: sortExpenseCategories(
        this.readCollection<ExpenseCategory>(companyHash, COLLECTIONS.expenseCategories),
      ),
      expensePolicies: sortExpensePolicies(
        this.readCollection<ExpensePolicyRule>(companyHash, COLLECTIONS.expensePolicies),
      ),
      employeeGrades: sortEmployeeGrades(
        this.readCollection<EmployeeGrade>(companyHash, COLLECTIONS.employeeGrades),
      ),
      officeExpenses: this.readCollection<OfficeExpense>(companyHash, COLLECTIONS.officeExpenses),
      expenseAttachments: this.mergeCompanyAttachments(
        companyId,
        'expense',
        meta.expenseAttachments ?? {},
        queuedForCompany,
      ),
      expenseClaims: this.readCollection<ExpenseClaim>(companyHash, COLLECTIONS.expenseClaims),
      claimAttachments: this.mergeCompanyAttachments(
        companyId,
        'claim',
        meta.claimAttachments ?? {},
        queuedForCompany,
      ),
      employeeAdvances: this.readCollection<EmployeeAdvance>(
        companyHash,
        COLLECTIONS.employeeAdvances,
      ),
      reimbursementPayments: this.readCollection<EmployeeReimbursement>(
        companyHash,
        COLLECTIONS.reimbursementPayments,
      ),
      pettyCashFunds: this.readCollection<PettyCashFund>(
        companyHash,
        COLLECTIONS.pettyCashFunds,
      ),
      pettyCashAttachments: this.mergeCompanyAttachments(
        companyId,
        'petty_cash',
        meta.pettyCashAttachments ?? {},
        queuedForCompany,
      ),
      approvalWorkflows: meta.approvalWorkflows,
      approvalRequests: this.readCollection<ApprovalRequest>(
        companyHash,
        COLLECTIONS.approvalRequests,
      ),
      auditEntries: this.readCollection<SyncedAuditRecord>(companyHash, COLLECTIONS.auditEntries),
    };
  }

  close(): void {
    this.db.close();
  }
}
