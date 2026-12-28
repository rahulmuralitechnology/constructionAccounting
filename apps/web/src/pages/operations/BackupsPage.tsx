import { useEffect, useState } from 'react';
import { useLoaderData } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip, { type ChipProps } from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import RefreshIcon from '@mui/icons-material/Refresh';
import RestoreIcon from '@mui/icons-material/Restore';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import {
  formatByteSize,
  formatDurationMs,
  type BackupRunKind,
  type BackupRunRecord,
  type BackupStatusResponse,
  type BackupTierHealthStatus,
  type GitBackupBranchInfo,
  type GitBackupBranchesResponse,
  type GitRestoreMode,
} from '@ledgerworks/domain';
import {
  ApiError,
  getBackupStatus,
  getGitBackupBranches,
  restoreFromGitBackup,
  verifyBackupStatus,
} from '../../api';
import { PageHelpLine } from '../../components/PageHelpLine';

export type BackupsPageData = BackupStatusResponse;

function statusColor(status: BackupTierHealthStatus): ChipProps['color'] {
  switch (status) {
    case 'healthy':
      return 'success';
    case 'warning':
    case 'overdue':
      return 'warning';
    case 'failed':
      return 'error';
    default:
      return 'default';
  }
}

function statusLabel(status: BackupTierHealthStatus): string {
  switch (status) {
    case 'healthy':
      return 'Healthy';
    case 'warning':
      return 'Attention needed';
    case 'overdue':
      return 'Overdue';
    case 'failed':
      return 'Failed';
    default:
      return 'Not yet run';
  }
}

function alertSeverity(status: BackupTierHealthStatus): 'success' | 'warning' | 'error' | 'info' {
  switch (status) {
    case 'healthy':
      return 'success';
    case 'warning':
    case 'overdue':
      return 'warning';
    case 'failed':
      return 'error';
    default:
      return 'info';
  }
}

function runKindLabel(kind: BackupRunKind): string {
  switch (kind) {
    case 'full':
      return 'Full backup';
    case 'diff':
      return 'Differential';
    case 'incr':
      return 'Incremental';
    case 'verify':
      return 'Health verify';
    case 'staging_restore':
      return 'Staging restore';
  }
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

const HISTORY_COLUMNS: GridColDef<BackupRunRecord>[] = [
  {
    field: 'startedAt',
    headerName: 'Started',
    minWidth: 185,
    flex: 1,
    valueFormatter: (value: string | null) => formatTimestamp(value),
  },
  {
    field: 'runKind',
    headerName: 'Type',
    minWidth: 140,
    valueGetter: (_value, row) => runKindLabel(row.runKind),
  },
  {
    field: 'status',
    headerName: 'Outcome',
    minWidth: 115,
    renderCell: ({ row }) => (
      <Chip
        size="small"
        label={
          row.status === 'succeeded' ? 'Succeeded' : row.status === 'failed' ? 'Failed' : 'Running'
        }
        color={row.status === 'succeeded' ? 'success' : row.status === 'failed' ? 'error' : 'info'}
        variant="outlined"
      />
    ),
  },
  {
    field: 'pgbackrestLabel',
    headerName: 'pgBackRest label',
    minWidth: 175,
    valueGetter: (_value, row) => row.pgbackrestLabel ?? '—',
  },
  {
    field: 'backupSizeBytes',
    headerName: 'Backup size',
    minWidth: 120,
    align: 'right',
    headerAlign: 'right',
    valueGetter: (_value, row) => formatByteSize(row.backupSizeBytes),
  },
  {
    field: 's3Synced',
    headerName: 'S3 copy',
    minWidth: 120,
    valueGetter: (_value, row) =>
      row.s3Synced
        ? `${row.s3ObjectCount ?? 0} objs`
        : row.runKind === 'staging_restore'
          ? '—'
          : 'No',
  },
  {
    field: 'resticSnapshotId',
    headerName: 'Restic snapshot',
    minWidth: 140,
    valueGetter: (_value, row) => row.resticSnapshotId ?? '—',
  },
  {
    field: 'durationMs',
    headerName: 'Duration',
    minWidth: 105,
    align: 'right',
    headerAlign: 'right',
    valueGetter: (_value, row) => formatDurationMs(row.durationMs),
  },
  {
    field: 'verifiedRecordCheck',
    headerName: 'Details / Verification',
    minWidth: 230,
    flex: 1.4,
    valueGetter: (_value, row) =>
      row.errorMessage ?? row.verifiedRecordCheck ?? row.stagingTarget ?? '—',
  },
];

export function BackupsPage() {
  const initialData = useLoaderData() as BackupsPageData;
  const [status, setStatus] = useState<BackupStatusResponse>(initialData);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gitBackups, setGitBackups] = useState<GitBackupBranchesResponse | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [restoreDialogBranch, setRestoreDialogBranch] = useState<GitBackupBranchInfo | null>(null);
  const [restoreMode, setRestoreMode] = useState<GitRestoreMode>('db');
  const [confirmText, setConfirmText] = useState('');
  const [restoreSubmitting, setRestoreSubmitting] = useState(false);
  const [pollingRestore, setPollingRestore] = useState(false);

  async function loadGitBackups() {
    setGitLoading(true);
    try {
      const data = await getGitBackupBranches();
      setGitBackups(data);
      if (data.restoreInFlight || data.restoreState?.status === 'running') {
        setPollingRestore(true);
      }
    } catch {
      // Keep page functional even if supervisor endpoint is temporarily offline.
    } finally {
      setGitLoading(false);
    }
  }

  useEffect(() => {
    void loadGitBackups();
  }, []);

  useEffect(() => {
    if (!pollingRestore) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const data = await getGitBackupBranches();
        if (cancelled) return;
        setGitBackups(data);
        const stillRunning = data.restoreInFlight || data.restoreState?.status === 'running';
        if (!stillRunning) {
          setPollingRestore(false);
          try {
            setStatus(await getBackupStatus());
          } catch {
            // Ignore transient refresh error right after slot restart.
          }
        }
      } catch {
        // Ignore brief 502/network hiccups while the API slot restarts during restore.
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollingRestore]);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      const [nextStatus, nextGit] = await Promise.all([
        getBackupStatus(),
        getGitBackupBranches().catch(() => null),
      ]);
      setStatus(nextStatus);
      if (nextGit) setGitBackups(nextGit);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not refresh backup status.');
    } finally {
      setBusy(false);
    }
  }

  async function runVerify() {
    setBusy(true);
    setError(null);
    try {
      setStatus(await verifyBackupStatus());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not run storage verification.');
    } finally {
      setBusy(false);
    }
  }

  function openRestoreDialog(branchInfo: GitBackupBranchInfo) {
    setRestoreDialogBranch(branchInfo);
    setRestoreMode('db');
    setConfirmText('');
    setError(null);
  }

  async function handleConfirmRestore() {
    if (!restoreDialogBranch) return;
    setRestoreSubmitting(true);
    setError(null);
    try {
      await restoreFromGitBackup({
        branch: restoreDialogBranch.branch,
        mode: restoreMode,
      });
      setRestoreDialogBranch(null);
      setConfirmText('');
      setPollingRestore(true);
      await loadGitBackups();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start restore from Git.');
    } finally {
      setRestoreSubmitting(false);
    }
  }

  const lastBackup = status.lastSuccessfulBackup;
  const lastRestore = status.lastStagingRestore;
  const latestGitBranch = gitBackups?.branches[0] ?? null;
  const restoreState = gitBackups?.restoreState ?? null;
  const isRestoreActive =
    pollingRestore || Boolean(gitBackups?.restoreInFlight) || restoreState?.status === 'running';

  return (
    <Container component="main" maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
        >
          <Box>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Typography variant="h4" component="h1">
                Backups & recovery
              </Typography>
              <Chip
                label={statusLabel(status.overallStatus)}
                color={statusColor(status.overallStatus)}
                size="small"
              />
            </Stack>
            <PageHelpLine />
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              pgBackRest point-in-time recovery, nightly S3 / SeaweedFS mirror, encrypted restic
              offsite snapshots, and staging restore verification.
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.5}>
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={() => void refresh()}
              disabled={busy}
            >
              Refresh status
            </Button>
            <Button
              variant="contained"
              startIcon={<VerifiedUserIcon />}
              onClick={() => void runVerify()}
              disabled={busy}
            >
              Verify storage & archiver
            </Button>
          </Stack>
        </Stack>

        {error && <Alert severity="error">{error}</Alert>}

        <Alert severity={alertSeverity(status.overallStatus)}>{status.statusHeadline}</Alert>

        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 4 }}>
            <Card variant="outlined" sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="overline" color="text.secondary">
                  Last successful backup
                </Typography>
                <Typography variant="h6" sx={{ mt: 0.5 }}>
                  {lastBackup
                    ? formatTimestamp(lastBackup.finishedAt ?? lastBackup.startedAt)
                    : 'No successful backup yet'}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {lastBackup
                    ? `${runKindLabel(lastBackup.runKind)} (${lastBackup.pgbackrestLabel ?? 'stanza ledgerworks'}) · ${formatByteSize(lastBackup.backupSizeBytes)}`
                    : 'Run deploy/scripts/backup-run.sh to execute a full pgBackRest, S3 copy, and restic offsite snapshot.'}
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <Card variant="outlined" sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="overline" color="text.secondary">
                  Point-in-time recovery window
                </Typography>
                <Typography variant="h6" sx={{ mt: 0.5 }}>
                  {status.pitrWindow.latestAt
                    ? formatTimestamp(status.pitrWindow.latestAt)
                    : 'Not available'}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  Earliest recoverable point: {formatTimestamp(status.pitrWindow.earliestAt)}
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          <Grid size={{ xs: 12, md: 4 }}>
            <Card variant="outlined" sx={{ height: '100%' }}>
              <CardContent>
                <Typography variant="overline" color="text.secondary">
                  Last staging restore test
                </Typography>
                <Typography variant="h6" sx={{ mt: 0.5 }}>
                  {lastRestore
                    ? formatTimestamp(lastRestore.finishedAt ?? lastRestore.startedAt)
                    : 'Not yet verified'}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  {lastRestore
                    ? `Target ${lastRestore.stagingTarget ?? 'latest'} · ${lastRestore.verifiedRecordCheck ?? 'verified'}`
                    : 'Run deploy/scripts/restore-staging.sh to test recovery against an isolated staging PostgreSQL instance.'}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        </Grid>

        <Grid container spacing={2}>
          {status.tiers.map((tier) => (
            <Grid key={tier.key} size={{ xs: 12, md: 4 }}>
              <Card variant="outlined" sx={{ height: '100%' }}>
                <CardContent>
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Typography variant="subtitle1" fontWeight={600}>
                      {tier.label}
                    </Typography>
                    <Chip
                      label={statusLabel(tier.status)}
                      color={statusColor(tier.status)}
                      size="small"
                      variant="outlined"
                    />
                  </Stack>
                  <Typography variant="body2" sx={{ mt: 1 }}>
                    {tier.summary}
                  </Typography>
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    display="block"
                    sx={{ mt: 0.5 }}
                  >
                    {tier.detail}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>

        <Card variant="outlined">
          <CardContent>
            <Stack spacing={2}>
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                spacing={1.5}
                sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' } }}
              >
                <Box>
                  <Typography variant="h6">Git backup snapshots (one-click restore)</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Daily encrypted database + codebase branches kept for 7 backup days on Git. An
                    automatic pre-restore safety backup is always taken before restoring.
                  </Typography>
                </Box>
                <Button
                  variant="contained"
                  color="warning"
                  startIcon={<RestoreIcon />}
                  disabled={!latestGitBranch || isRestoreActive || gitLoading}
                  onClick={() => latestGitBranch && openRestoreDialog(latestGitBranch)}
                >
                  Restore latest from Git
                </Button>
              </Stack>

              {isRestoreActive && (
                <Alert severity="info" icon={<CircularProgress size={18} color="inherit" />}>
                  Restoring {restoreState?.branch ?? 'Git backup'} (
                  {restoreState?.mode === 'full' ? 'DB + codebase' : 'DB only'})
                  {restoreState?.stage ? ` — stage: ${restoreState.stage}` : ''}. The API restarts
                  briefly during restore; status updates automatically.
                </Alert>
              )}

              {!isRestoreActive && restoreState?.status === 'succeeded' && (
                <Alert severity="success">
                  Last Git restore succeeded ({restoreState.branch},{' '}
                  {restoreState.mode === 'full' ? 'DB + codebase' : 'DB only'})
                  {restoreState.verifiedSummary ? ` · ${restoreState.verifiedSummary}` : ''}
                  {restoreState.safetyDumpPath
                    ? ` · Safety dump: ${restoreState.safetyDumpPath}`
                    : ''}
                </Alert>
              )}

              {!isRestoreActive && restoreState?.status === 'failed' && (
                <Alert severity="error">
                  Last Git restore failed ({restoreState.branch}):{' '}
                  {restoreState.errorMessage ?? 'Unknown error'}
                </Alert>
              )}

              {gitBackups?.error && !gitBackups.branches.length && (
                <Alert severity="warning">{gitBackups.error}</Alert>
              )}

              {gitLoading && !gitBackups ? (
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 1 }}>
                  <CircularProgress size={18} />
                  <Typography variant="body2" color="text.secondary">
                    Loading Git backup branches...
                  </Typography>
                </Stack>
              ) : gitBackups && gitBackups.branches.length > 0 ? (
                <Paper variant="outlined">
                  <Table size="small" aria-label="Git backup branches">
                    <TableHead>
                      <TableRow>
                        <TableCell>Backup branch</TableCell>
                        <TableCell>Date</TableCell>
                        <TableCell>Time</TableCell>
                        <TableCell>Commit</TableCell>
                        <TableCell align="right">Action</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {gitBackups.branches.map((item, idx) => (
                        <TableRow key={item.branch} hover>
                          <TableCell>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                              <Typography variant="body2" fontWeight={idx === 0 ? 600 : 400}>
                                {item.branch}
                              </Typography>
                              {idx === 0 && (
                                <Chip
                                  label="Latest"
                                  size="small"
                                  color="primary"
                                  variant="outlined"
                                />
                              )}
                            </Stack>
                          </TableCell>
                          <TableCell>{item.dateKey}</TableCell>
                          <TableCell>{item.timeKey.replace(/-/g, ':')}</TableCell>
                          <TableCell>
                            <code>{item.commit.slice(0, 8)}</code>
                          </TableCell>
                          <TableCell align="right">
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<RestoreIcon />}
                              disabled={isRestoreActive}
                              onClick={() => openRestoreDialog(item)}
                            >
                              Restore
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Paper>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  No remote Git backup branches loaded yet.
                </Typography>
              )}

              <Typography variant="caption" color="text.secondary">
                Server desktop launcher fallback (works even if the web app is down):{' '}
                <code>D:\LedgerWorks-Backups\Restore-From-Git.cmd</code>
              </Typography>
            </Stack>
          </CardContent>
        </Card>

        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="subtitle2" gutterBottom>
            Runbook commands (on-premise host)
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Nightly backup & offsite copy: <code>./deploy/scripts/backup-run.sh --type full</code> ·
            Isolated PITR staging restore: <code>./deploy/scripts/restore-staging.sh</code> ·
            Install nightly cron (02:00 AM): <code>./deploy/scripts/install-backup-cron.sh</code>
          </Typography>
        </Paper>

        <Box>
          <Typography variant="h6" gutterBottom>
            Backup & recovery run history
          </Typography>
          <Paper variant="outlined">
            <DataGrid
              aria-label="Backup and recovery history"
              rows={status.runs}
              columns={HISTORY_COLUMNS}
              autoHeight
              disableRowSelectionOnClick
              pageSizeOptions={[10, 25, 50]}
              initialState={{
                pagination: { paginationModel: { page: 0, pageSize: 10 } },
              }}
            />
          </Paper>
        </Box>
      </Stack>

      <Dialog
        open={Boolean(restoreDialogBranch)}
        onClose={() => !restoreSubmitting && setRestoreDialogBranch(null)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Restore server from Git backup</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Alert severity="warning">
              This replaces the live PostgreSQL database with the selected snapshot. An automatic
              pre-restore safety backup of the current database is saved first in{' '}
              <code>D:\LedgerWorks-Backups\pre-restore-safety\</code>.
            </Alert>

            <Box>
              <Typography variant="subtitle2">Selected snapshot</Typography>
              <Typography variant="body2" color="text.secondary">
                {restoreDialogBranch?.branch} (commit{' '}
                <code>{restoreDialogBranch?.commit.slice(0, 8)}</code>)
              </Typography>
            </Box>

            <Box>
              <Typography variant="subtitle2" gutterBottom>
                Restore scope
              </Typography>
              <RadioGroup
                value={restoreMode}
                onChange={(e) => setRestoreMode(e.target.value as GitRestoreMode)}
              >
                <FormControlLabel
                  value="db"
                  control={<Radio />}
                  label="Database only (recommended, ~10s — keeps current app version)"
                />
                <FormControlLabel
                  value="full"
                  control={<Radio />}
                  label="Database + Codebase (restores DB and rebuilds/redeploys Web & API from that branch)"
                />
              </RadioGroup>
            </Box>

            <TextField
              label="Type RESTORE to confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="RESTORE"
              fullWidth
              autoComplete="off"
              disabled={restoreSubmitting}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRestoreDialogBranch(null)} disabled={restoreSubmitting}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="warning"
            startIcon={<RestoreIcon />}
            disabled={confirmText.trim() !== 'RESTORE' || restoreSubmitting}
            onClick={() => void handleConfirmRestore()}
          >
            {restoreSubmitting ? 'Starting restore...' : 'Restore now'}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
