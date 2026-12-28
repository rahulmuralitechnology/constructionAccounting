export const BACKUP_RUN_KINDS = ['full', 'diff', 'incr', 'verify', 'staging_restore'] as const;
export type BackupRunKind = (typeof BACKUP_RUN_KINDS)[number];

export const BACKUP_RUN_STATUSES = ['running', 'succeeded', 'failed'] as const;
export type BackupRunStatus = (typeof BACKUP_RUN_STATUSES)[number];

export type BackupTierHealthStatus =
  'healthy' | 'warning' | 'overdue' | 'failed' | 'not_configured';

export type BackupTierKey = 'pgbackrest' | 's3_copy' | 'restic_offsite';

export const DEFAULT_BACKUP_MAX_AGE_HOURS = 26;

export interface BackupRunRecord {
  id: string;
  runKind: BackupRunKind;
  status: BackupRunStatus;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  stanza: string;
  pgbackrestLabel: string | null;
  backupSizeBytes: number | null;
  repoSizeBytes: number | null;
  walStartLsn: string | null;
  walStopLsn: string | null;
  pitrEarliestAt: string | null;
  pitrLatestAt: string | null;
  s3Synced: boolean;
  s3Bucket: string | null;
  s3Endpoint: string | null;
  s3ObjectCount: number | null;
  s3SizeBytes: number | null;
  resticSynced: boolean;
  resticSnapshotId: string | null;
  resticRepo: string | null;
  stagingRestored: boolean;
  stagingTarget: string | null;
  verifiedRecordCheck: string | null;
  errorMessage: string | null;
}

export interface BackupTierSummary {
  key: BackupTierKey;
  label: string;
  description: string;
  status: BackupTierHealthStatus;
  lastSuccessAt: string | null;
  summary: string;
  detail: string;
}

export interface BackupS3BucketLive {
  bucket: string;
  endpoint: string;
  reachable: boolean;
  objectCount: number | null;
  totalBytes: number | null;
}

export interface BackupStatusResponse {
  overallStatus: BackupTierHealthStatus;
  statusHeadline: string;
  lastSuccessfulBackup: BackupRunRecord | null;
  lastStagingRestore: BackupRunRecord | null;
  latestFailure: BackupRunRecord | null;
  pitrWindow: {
    earliestAt: string | null;
    latestAt: string | null;
  };
  s3BucketLive: BackupS3BucketLive;
  tiers: BackupTierSummary[];
  runs: BackupRunRecord[];
  maxRpoHours: number;
}

const ARCHIVE_BACKUP_KINDS = new Set<BackupRunKind>(['full', 'diff', 'incr']);

export function isArchiveBackupKind(kind: BackupRunKind): boolean {
  return ARCHIVE_BACKUP_KINDS.has(kind);
}

export function formatByteSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

export function formatDurationMs(durationMs: number | null | undefined): string {
  if (
    durationMs === null ||
    durationMs === undefined ||
    !Number.isFinite(durationMs) ||
    durationMs < 0
  ) {
    return '—';
  }
  if (durationMs < 1000) return `${Math.round(durationMs)} ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

function timestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function ageHours(iso: string | null | undefined, now: Date): number {
  const ts = timestampMs(iso);
  if (!ts) return Number.POSITIVE_INFINITY;
  return Math.max(0, (now.getTime() - ts) / (60 * 60 * 1000));
}

function sortRunsNewestFirst(runs: readonly BackupRunRecord[]): BackupRunRecord[] {
  return [...runs].sort((a, b) => {
    const aMs = timestampMs(a.finishedAt ?? a.startedAt);
    const bMs = timestampMs(b.finishedAt ?? b.startedAt);
    return bMs - aMs;
  });
}

function worstStatus(statuses: readonly BackupTierHealthStatus[]): BackupTierHealthStatus {
  const priority: Record<BackupTierHealthStatus, number> = {
    failed: 4,
    overdue: 3,
    not_configured: 2,
    warning: 1,
    healthy: 0,
  };
  let worst: BackupTierHealthStatus = 'healthy';
  for (const status of statuses) {
    if (priority[status] > priority[worst]) worst = status;
  }
  return worst;
}

/** Evaluates multi-tier backup health (pgBackRest PITR, nightly S3 copy, encrypted restic offsite). */
export function evaluateBackupHealth(input: {
  runs: readonly BackupRunRecord[];
  s3BucketLive: BackupS3BucketLive;
  now?: Date;
  maxRpoHours?: number;
}): BackupStatusResponse {
  const now = input.now ?? new Date();
  const maxRpoHours = input.maxRpoHours ?? DEFAULT_BACKUP_MAX_AGE_HOURS;
  const ordered = sortRunsNewestFirst(input.runs);

  const succeededArchive = ordered.filter(
    (run) => run.status === 'succeeded' && isArchiveBackupKind(run.runKind),
  );
  const lastSuccessfulBackup = succeededArchive[0] ?? null;

  const succeededStaging = ordered.filter(
    (run) => run.status === 'succeeded' && run.runKind === 'staging_restore' && run.stagingRestored,
  );
  const lastStagingRestore = succeededStaging[0] ?? null;

  const latestFailure = ordered.find((run) => run.status === 'failed') ?? null;

  const lastS3Success = ordered.find((run) => run.status === 'succeeded' && run.s3Synced) ?? null;
  const lastResticSuccess =
    ordered.find((run) => run.status === 'succeeded' && run.resticSynced) ?? null;

  let pgBackRestStatus: BackupTierHealthStatus;
  if (!lastSuccessfulBackup) {
    pgBackRestStatus = latestFailure ? 'failed' : 'not_configured';
  } else if (
    latestFailure &&
    isArchiveBackupKind(latestFailure.runKind) &&
    timestampMs(latestFailure.finishedAt ?? latestFailure.startedAt) >
      timestampMs(lastSuccessfulBackup.finishedAt ?? lastSuccessfulBackup.startedAt)
  ) {
    pgBackRestStatus = 'failed';
  } else if (
    ageHours(lastSuccessfulBackup.finishedAt ?? lastSuccessfulBackup.startedAt, now) > maxRpoHours
  ) {
    pgBackRestStatus = 'overdue';
  } else {
    pgBackRestStatus = 'healthy';
  }

  let s3Status: BackupTierHealthStatus;
  if (!input.s3BucketLive.reachable) {
    s3Status = 'failed';
  } else if (!lastS3Success) {
    s3Status = lastSuccessfulBackup ? 'warning' : 'not_configured';
  } else if (ageHours(lastS3Success.finishedAt ?? lastS3Success.startedAt, now) > maxRpoHours) {
    s3Status = 'overdue';
  } else {
    s3Status = 'healthy';
  }

  let resticStatus: BackupTierHealthStatus;
  if (!lastResticSuccess) {
    resticStatus = lastSuccessfulBackup ? 'warning' : 'not_configured';
  } else if (
    ageHours(lastResticSuccess.finishedAt ?? lastResticSuccess.startedAt, now) > maxRpoHours
  ) {
    resticStatus = 'overdue';
  } else {
    resticStatus = 'healthy';
  }

  const tiers: BackupTierSummary[] = [
    {
      key: 'pgbackrest',
      label: 'pgBackRest PITR & WAL archive',
      description:
        'Continuous WAL archiving and encrypted local base backups for point-in-time recovery.',
      status: pgBackRestStatus,
      lastSuccessAt: lastSuccessfulBackup?.finishedAt ?? lastSuccessfulBackup?.startedAt ?? null,
      summary: lastSuccessfulBackup
        ? `${lastSuccessfulBackup.runKind.toUpperCase()} (${lastSuccessfulBackup.pgbackrestLabel ?? 'recorded'}) · ${formatByteSize(lastSuccessfulBackup.backupSizeBytes)}`
        : 'No pgBackRest backup recorded yet',
      detail: lastSuccessfulBackup
        ? `WAL ${lastSuccessfulBackup.walStartLsn ?? '—'} → ${lastSuccessfulBackup.walStopLsn ?? '—'} · Repo ${formatByteSize(lastSuccessfulBackup.repoSizeBytes)}`
        : 'Run deploy/scripts/backup-run.sh to initialize stanza and create the first base backup.',
    },
    {
      key: 's3_copy',
      label: 'Nightly S3 / MinIO-compatible copy',
      description:
        'Synced pgBackRest repository and S3 attachments mirrored to backup object storage.',
      status: s3Status,
      lastSuccessAt: lastS3Success?.finishedAt ?? lastS3Success?.startedAt ?? null,
      summary: lastS3Success
        ? `${lastS3Success.s3Bucket ?? input.s3BucketLive.bucket} · ${lastS3Success.s3ObjectCount ?? input.s3BucketLive.objectCount ?? 0} objects (${formatByteSize(lastS3Success.s3SizeBytes ?? input.s3BucketLive.totalBytes)})`
        : input.s3BucketLive.reachable
          ? `Bucket ${input.s3BucketLive.bucket} reachable; awaiting first copy`
          : `Bucket ${input.s3BucketLive.bucket} unreachable`,
      detail: `Endpoint ${input.s3BucketLive.endpoint} (${input.s3BucketLive.reachable ? 'reachable' : 'unreachable'})`,
    },
    {
      key: 'restic_offsite',
      label: 'Encrypted offsite copy (restic)',
      description: 'Deduplicated AES-256 encrypted restic snapshots for offsite disaster recovery.',
      status: resticStatus,
      lastSuccessAt: lastResticSuccess?.finishedAt ?? lastResticSuccess?.startedAt ?? null,
      summary: lastResticSuccess
        ? `Snapshot ${lastResticSuccess.resticSnapshotId ?? 'recorded'}`
        : 'No encrypted restic offsite snapshot recorded yet',
      detail: lastResticSuccess?.resticRepo
        ? `Repository ${lastResticSuccess.resticRepo}`
        : 'Encrypted offsite snapshot metadata updates when deploy/scripts/backup-run.sh runs.',
    },
  ];

  const overallStatus = worstStatus(tiers.map((t) => t.status));

  let statusHeadline: string;
  switch (overallStatus) {
    case 'healthy':
      statusHeadline = 'All backup tiers are current and verified.';
      break;
    case 'warning':
      statusHeadline =
        'Primary backup completed, but one or more offsite copy tiers need attention.';
      break;
    case 'overdue':
      statusHeadline = `No successful backup within the ${maxRpoHours}-hour recovery point window.`;
      break;
    case 'failed':
      statusHeadline = latestFailure?.errorMessage
        ? `Latest backup check reported a failure: ${latestFailure.errorMessage}`
        : 'A backup tier or storage target reported a failure.';
      break;
    default:
      statusHeadline = 'No backups have run yet on this deployment.';
      break;
  }

  return {
    overallStatus,
    statusHeadline,
    lastSuccessfulBackup,
    lastStagingRestore,
    latestFailure,
    pitrWindow: {
      earliestAt: lastSuccessfulBackup?.pitrEarliestAt ?? null,
      latestAt: lastSuccessfulBackup?.pitrLatestAt ?? lastSuccessfulBackup?.finishedAt ?? null,
    },
    s3BucketLive: input.s3BucketLive,
    tiers,
    runs: ordered,
    maxRpoHours,
  };
}

export const GIT_BACKUP_BRANCH_REGEX = /^backup\/(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2})$/;

export type GitRestoreMode = 'db' | 'full';

export interface GitBackupBranchInfo {
  branch: string;
  commit: string;
  dateKey: string;
  timeKey: string;
}

export interface GitRestoreState {
  status: 'running' | 'succeeded' | 'failed';
  stage: string;
  branch: string | null;
  mode: GitRestoreMode;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  safetyDumpPath: string | null;
  verifiedSummary: string | null;
  preRestoreBranch: string | null;
  restoredBranch: string | null;
  errorMessage: string | null;
}

export interface GitBackupBranchesResponse {
  available: boolean;
  remote: string | null;
  branches: GitBackupBranchInfo[];
  lastGitBackup: {
    date?: string;
    pushedAt?: string;
    branch?: string;
    commit?: string;
    remote?: string;
    prunedBranches?: string[];
  } | null;
  restoreState: GitRestoreState | null;
  restoreInFlight: boolean;
  error?: string;
}

export interface GitRestoreTriggerResponse {
  ok: boolean;
  status: 'started';
  branch: string;
  mode: GitRestoreMode;
}
