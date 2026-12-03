import { useState } from 'react';
import { useLoaderData } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip, { type ChipProps } from '@mui/material/Chip';
import Container from '@mui/material/Container';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import RefreshIcon from '@mui/icons-material/Refresh';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import {
  formatByteSize,
  formatDurationMs,
  type BackupRunKind,
  type BackupRunRecord,
  type BackupStatusResponse,
  type BackupTierHealthStatus,
} from '@ledgerworks/domain';
import { ApiError, getBackupStatus, verifyBackupStatus } from '../../api';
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
        label={row.status === 'succeeded' ? 'Succeeded' : row.status === 'failed' ? 'Failed' : 'Running'}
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
      row.s3Synced ? `${row.s3ObjectCount ?? 0} objs` : row.runKind === 'staging_restore' ? '—' : 'No',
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

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      setStatus(await getBackupStatus());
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

  const lastBackup = status.lastSuccessfulBackup;
  const lastRestore = status.lastStagingRestore;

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
              pgBackRest point-in-time recovery, nightly S3 / SeaweedFS mirror, encrypted restic offsite snapshots, and staging restore verification.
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
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                    {tier.detail}
                  </Typography>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>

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
    </Container>
  );
}
