import type { ApiErrorBody, BridgeRequest, BridgeResponse } from '@ledgerworks/core';
import {
  attachmentRetryDelayMs,
  evaluateOfflineLimitState,
  type SyncAttachmentUploadRequest,
  type SyncAttachmentUploadResponse,
  type SyncBootstrapResponse,
  type SyncChangesResponse,
  type SyncPushRequest,
  type SyncPushResponse,
  type SyncStatus,
} from '@ledgerworks/domain';
import type { OfflineStore } from './store';

export interface SyncManagerOptions {
  store: OfflineStore;
  fetchFromServer: (request: BridgeRequest) => Promise<BridgeResponse>;
  isServerOffline: () => Promise<boolean>;
  retryDelayMs?: (attempt: number) => number;
  now?: () => Date;
  getDeviceId?: () => string;
  onDeviceDeregistered?: () => Promise<void>;
}

export class SyncManager {
  private readonly store: OfflineStore;
  private readonly fetchFromServer: (request: BridgeRequest) => Promise<BridgeResponse>;
  private readonly isServerOffline: () => Promise<boolean>;
  private readonly retryDelayMs: (attempt: number) => number;
  private readonly now: () => Date;
  private readonly getDeviceId?: () => string;
  private readonly onDeviceDeregistered?: () => Promise<void>;
  private inFlight: Promise<SyncStatus> | null = null;
  private rerunRequested = false;
  private rerunForceRetry = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private lastError: string | null = null;
  private activeUserId: string | undefined;

  constructor({
    store,
    fetchFromServer,
    isServerOffline,
    retryDelayMs,
    now,
    getDeviceId,
    onDeviceDeregistered,
  }: SyncManagerOptions) {
    this.store = store;
    this.fetchFromServer = fetchFromServer;
    this.isServerOffline = isServerOffline;
    this.retryDelayMs = retryDelayMs ?? attachmentRetryDelayMs;
    this.now = now ?? (() => new Date());
    this.getDeviceId = getDeviceId;
    this.onDeviceDeregistered = onDeviceDeregistered;
  }

  isOffline(): Promise<boolean> {
    return this.isServerOffline();
  }

  setActiveUserId(userId: string | undefined): void {
    this.activeUserId = userId;
    if (!userId) {
      this.clearRetryTimer();
    }
  }

  getActiveUserId(): string | undefined {
    return this.activeUserId;
  }

  dispose(): void {
    this.clearRetryTimer();
  }

  resetForWipe(): void {
    this.clearRetryTimer();
    this.activeUserId = undefined;
    this.lastError = null;
    this.rerunRequested = false;
    this.rerunForceRetry = false;
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private scheduleNextAttachmentRetry(): void {
    this.clearRetryTimer();
    if (!this.activeUserId) return;

    const candidates = this.store
      .listQueuedAttachments(this.activeUserId)
      .filter(
        (att) =>
          !this.store.hasPendingEntityCommands(att.companyId, att.entityId) &&
          !this.store.hasSyncIssueForEntity(att.companyId, att.entityId),
      );
    if (candidates.length === 0) return;

    const now = this.now().getTime();
    let earliestMs = Infinity;
    for (const att of candidates) {
      if (!att.nextRetryAt) {
        earliestMs = Math.min(earliestMs, now + this.retryDelayMs(1));
      } else {
        const parsed = Date.parse(att.nextRetryAt);
        earliestMs = Math.min(
          earliestMs,
          Number.isFinite(parsed) ? parsed : now + this.retryDelayMs(1),
        );
      }
    }
    if (!Number.isFinite(earliestMs)) return;

    const waitMs = Math.max(200, earliestMs - now);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.triggerBackgroundSync({ forceAttachmentRetry: false });
    }, waitMs);
    this.retryTimer.unref?.();
  }

  async status(): Promise<SyncStatus> {
    const offline = await this.isServerOffline();
    const meta = this.store.getSyncMeta(this.activeUserId);
    const offlineLimitState = evaluateOfflineLimitState(
      meta.lastSyncedAt,
      this.now().toISOString(),
      offline,
      meta.offlineLimits,
    );
    return {
      offline,
      offlineReady: meta.offlineReady,
      syncing: this.inFlight !== null,
      pendingCount: meta.pendingCount,
      unsyncedPostedByCompany: meta.unsyncedPostedByCompany,
      pendingAttachmentsCount: meta.pendingAttachmentsCount,
      issuesCount: meta.issuesCount,
      lastSyncedAt: meta.lastSyncedAt,
      serverSeq: meta.serverSeq,
      companiesCount: meta.companiesCount,
      error: this.lastError,
      lastAttachmentError: meta.lastAttachmentError,
      offlineLimitState,
      wipedByAdmin: meta.wipedByAdmin,
      wipedAt: meta.wipedAt,
      deviceId: this.getDeviceId?.() ?? this.store.getDevice()?.id ?? null,
    };
  }

  triggerBackgroundSync(options?: { forceAttachmentRetry?: boolean }): void {
    void this.syncNow({ forceAttachmentRetry: options?.forceAttachmentRetry ?? false }).catch(
      () => {},
    );
  }

  syncNow(options?: { forceAttachmentRetry?: boolean }): Promise<SyncStatus> {
    const force = options?.forceAttachmentRetry ?? true;
    if (this.inFlight) {
      this.rerunRequested = true;
      if (force) this.rerunForceRetry = true;
      return this.inFlight;
    }
    this.clearRetryTimer();
    const run = this.runSyncLoop(force).finally(() => {
      this.inFlight = null;
      this.scheduleNextAttachmentRetry();
    });
    this.inFlight = run;
    return run;
  }

  private async runSyncLoop(initialForceRetry: boolean): Promise<SyncStatus> {
    let forceRetry = initialForceRetry;
    let latestStatus: SyncStatus;
    do {
      this.rerunRequested = false;
      this.rerunForceRetry = false;
      latestStatus = await this.performSync(forceRetry);
      forceRetry = this.rerunForceRetry;
    } while (this.rerunRequested);
    return latestStatus;
  }

  private async performSync(forceAttachmentRetry: boolean): Promise<SyncStatus> {
    try {
      const pending = this.activeUserId ? this.store.listOutboxCommands(this.activeUserId) : [];

      if (pending.length > 0) {
        const pushPayload: SyncPushRequest = { commands: pending };
        const pushResponse = await this.fetchFromServer({
          method: 'POST',
          path: '/sync/push',
          body: pushPayload,
        });

        if (pushResponse.status !== 200 || !pushResponse.body) {
          const err = pushResponse.body as Partial<ApiErrorBody> | null;
          if (err?.code === 'DEVICE_DEREGISTERED') {
            await this.onDeviceDeregistered?.();
            return this.status();
          }
          if (err?.code === 'DEVICE_NOT_APPROVED') {
            this.lastError = null;
          } else {
            this.lastError = err?.message ?? `Outbox push failed (${pushResponse.status}).`;
          }
          return this.status();
        }

        const { results } = pushResponse.body as SyncPushResponse;
        this.store.reconcilePushResults(results);
        const rejected = results.filter((item) => item.status === 'rejected');
        if (rejected.length > 0) {
          this.store.recordRejectedCommands(rejected);
        }
      }

      const canContinue = await this.uploadQueuedAttachments(forceAttachmentRetry);
      if (!canContinue) {
        return this.status();
      }

      const cursor = this.store.getIncrementalSyncCursor(this.activeUserId);
      if (cursor !== null) {
        const params = new URLSearchParams({ since: String(cursor.serverSeq) });
        if (cursor.knownCompanyIds.length > 0) {
          params.set('knownCompanies', cursor.knownCompanyIds.join(','));
        }
        const response = await this.fetchFromServer({
          method: 'GET',
          path: `/sync/changes?${params.toString()}`,
        });

        if (response.status === 200 && response.body) {
          const delta = response.body as SyncChangesResponse;
          const nowIso = this.now().toISOString();
          const syncedAt =
            Date.parse(nowIso) > Date.parse(delta.syncedAt) ? nowIso : delta.syncedAt;
          this.store.applyChanges({ ...delta, syncedAt });
          this.activeUserId = delta.user.id;
          this.lastError = null;
        } else {
          await this.handleSyncFailure(response);
        }
      } else {
        const response = await this.fetchFromServer({
          method: 'GET',
          path: '/sync/bootstrap',
        });

        if (response.status === 200 && response.body) {
          const bootstrap = response.body as SyncBootstrapResponse;
          const nowIso = this.now().toISOString();
          const syncedAt =
            Date.parse(nowIso) > Date.parse(bootstrap.syncedAt) ? nowIso : bootstrap.syncedAt;
          this.store.saveBootstrap({ ...bootstrap, syncedAt });
          this.activeUserId = bootstrap.user.id;
          this.lastError = null;
        } else {
          await this.handleSyncFailure(response);
        }
      }
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : 'Sync failed.';
    }
    return this.status();
  }

  private async uploadQueuedAttachments(forceAttachmentRetry: boolean): Promise<boolean> {
    if (!this.activeUserId) return true;
    const queued = this.store.listQueuedAttachments(this.activeUserId);
    if (queued.length === 0) return true;

    for (const att of queued) {
      if (
        this.store.hasPendingEntityCommands(att.companyId, att.entityId) ||
        this.store.hasSyncIssueForEntity(att.companyId, att.entityId)
      ) {
        continue;
      }

      if (!forceAttachmentRetry && att.nextRetryAt) {
        const retryAtMs = Date.parse(att.nextRetryAt);
        if (Number.isFinite(retryAtMs) && retryAtMs > this.now().getTime()) {
          continue;
        }
      }

      const blob = this.store.readAttachmentBlob(att.companyId, att.attachmentId);
      if (!blob) {
        const nextRetryAt = new Date(
          this.now().getTime() + this.retryDelayMs(att.attempts + 1),
        ).toISOString();
        this.store.recordAttachmentAttemptFailure(
          att.attachmentId,
          'Attachment file data could not be read locally.',
          nextRetryAt,
        );
        continue;
      }

      const payload: SyncAttachmentUploadRequest = {
        attachmentId: att.attachmentId,
        companyId: att.companyId,
        userId: att.userId,
        entityType: att.entityType,
        entityId: att.entityId,
        category: att.category,
        fileName: att.fileName,
        contentType: att.contentType,
        dataBase64: blob.dataBase64,
      };

      let response: BridgeResponse;
      try {
        response = await this.fetchFromServer({
          method: 'POST',
          path: '/sync/attachments',
          body: payload,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'The LedgerWorks server is unreachable.';
        const nextRetryAt = new Date(
          this.now().getTime() + this.retryDelayMs(att.attempts + 1),
        ).toISOString();
        this.store.recordAttachmentAttemptFailure(att.attachmentId, message, nextRetryAt);
        return false;
      }

      if ((response.status === 200 || response.status === 201) && response.body) {
        const uploaded = response.body as SyncAttachmentUploadResponse;
        this.store.markAttachmentUploaded(
          att.companyId,
          att.entityType,
          att.entityId,
          att.attachmentId,
          uploaded.document,
        );
        continue;
      }

      const apiErr = response.body as Partial<ApiErrorBody> | null;
      if (apiErr?.code === 'DEVICE_DEREGISTERED') {
        await this.onDeviceDeregistered?.();
        return false;
      }
      if (
        response.status === 403 &&
        typeof apiErr?.message === 'string' &&
        apiErr.message.includes('no longer allowed to work offline')
      ) {
        await this.handleSyncFailure(response);
        return false;
      }
      if (apiErr?.code === 'DEVICE_NOT_APPROVED') {
        return true;
      }

      const message = apiErr?.message ?? `Attachment upload failed (${response.status}).`;
      const nextRetryAt = new Date(
        this.now().getTime() + this.retryDelayMs(att.attempts + 1),
      ).toISOString();
      this.store.recordAttachmentAttemptFailure(att.attachmentId, message, nextRetryAt);
    }

    return true;
  }

  private async handleSyncFailure(response: BridgeResponse): Promise<void> {
    const err = response.body as Partial<ApiErrorBody> | null;
    if (err?.code === 'DEVICE_DEREGISTERED') {
      await this.onDeviceDeregistered?.();
      return;
    }
    if (
      response.status === 403 &&
      typeof err?.message === 'string' &&
      err.message.includes('no longer allowed to work offline')
    ) {
      const currentDevice = this.store.getDevice();
      if (currentDevice) {
        this.store.clearForRevokedDevice({ ...currentDevice, status: 'revoked' });
      }
      this.activeUserId = undefined;
      this.lastError = err.message;
      return;
    }
    if (err?.code === 'DEVICE_NOT_APPROVED') {
      // Device is still pending approval; not an error banner state.
      this.lastError = null;
      return;
    }
    this.lastError = err?.message ?? `Sync failed (${response.status}).`;
  }
}
