import { useState } from 'react';
import { Link as RouterLink, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import DnsIcon from '@mui/icons-material/Dns';
import RefreshIcon from '@mui/icons-material/Refresh';
import SyncIcon from '@mui/icons-material/Sync';
import type { DeviceInfo, SyncStatus } from '@ledgerworks/domain';
import { syncNow } from '../../api';
import { DeviceStatusChip } from './DeviceStatusChip';

const MESSAGES = {
  pending:
    'This computer is registered for offline work. Documents created offline are numbered with its prefix.',
  approved:
    'This computer is registered for offline work. Documents created offline are numbered with its prefix.',
  revoked: 'This computer is no longer allowed to work offline. Contact your administrator.',
  deregistered:
    'This computer has been de-registered by an administrator and its local offline data was wiped.',
} as const;

/** Registration and offline sync status of the desktop installation, shown on the desktop home page. */
export function ThisDeviceCard({
  device,
  error,
  syncStatus,
}: {
  device: DeviceInfo | null;
  error?: string;
  syncStatus?: SyncStatus | null;
}) {
  const revalidator = useRevalidator();
  const [checking, setChecking] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  async function checkAgain() {
    setChecking(true);
    setSyncError(null);
    await revalidator.revalidate();
    setChecking(false);
  }

  async function handleSyncNow() {
    setChecking(true);
    setSyncError(null);
    try {
      const next = await syncNow();
      if (next.error) setSyncError(next.error);
      await revalidator.revalidate();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setChecking(false);
    }
  }

  const syncChipLabel = syncStatus?.offline
    ? 'Working offline'
    : syncStatus?.offlineReady
      ? 'Offline ready'
      : null;

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="this-device-title"
      sx={{ p: 3, mt: 3 }}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography id="this-device-title" variant="h6" component="h2">
            This device
          </Typography>
          {device && <DeviceStatusChip status={device.status} />}
          {device?.status === 'approved' && syncChipLabel && (
            <Chip
              size="small"
              variant="outlined"
              color={syncStatus?.offline ? 'warning' : 'success'}
              label={syncChipLabel}
            />
          )}
        </Stack>
        {(error || syncError || syncStatus?.error) && (
          <Alert severity="error">{error ?? syncError ?? syncStatus?.error}</Alert>
        )}
        {(syncStatus?.issuesCount ?? 0) > 0 && (
          <Alert
            severity="warning"
            action={
              <Button component={RouterLink} to="/sync-issues" color="inherit" size="small">
                Review sync issues
              </Button>
            }
          >
            {syncStatus!.issuesCount}{' '}
            {syncStatus!.issuesCount === 1
              ? 'offline change was rejected and needs your attention.'
              : 'offline changes were rejected and need your attention.'}
          </Alert>
        )}
        {(syncStatus?.pendingAttachmentsCount ?? 0) > 0 && syncStatus?.lastAttachmentError && (
          <Alert severity="warning">
            Attachment upload will retry automatically: {syncStatus.lastAttachmentError}
          </Alert>
        )}
        {device && (
          <>
            <Typography>
              {device.name}
              <Typography component="span" color="text.secondary">
                {' '}
                · Device ID{' '}
                <Typography component="span" variant="code" aria-label="Device ID">
                  {device.id}
                </Typography>
              </Typography>
            </Typography>
            {device.numberPrefix && (
              <Typography>
                Number prefix{' '}
                <Typography component="span" variant="code" aria-label="Number prefix">
                  {device.numberPrefix}
                </Typography>
              </Typography>
            )}
            <Typography color="text.secondary">{MESSAGES[device.status]}</Typography>
            {device.status === 'approved' && syncStatus?.lastSyncedAt && (
              <Typography variant="body2" color="text.secondary">
                Offline database synced ({syncStatus.companiesCount}{' '}
                {syncStatus.companiesCount === 1 ? 'company' : 'companies'} cached)
                {syncStatus.serverSeq !== null && syncStatus.serverSeq !== undefined && (
                  <>
                    {' '}
                    · Sync sequence{' '}
                    <Typography component="span" variant="code" aria-label="Sync sequence">
                      {syncStatus.serverSeq}
                    </Typography>
                  </>
                )}
              </Typography>
            )}
            {device.status === 'approved' && (syncStatus?.pendingCount ?? 0) > 0 && (
              <Typography variant="body2" color="text.secondary">
                {syncStatus!.pendingCount}{' '}
                {syncStatus!.pendingCount === 1 ? 'offline change' : 'offline changes'} queued to
                sync
              </Typography>
            )}
            {device.status === 'approved' && (syncStatus?.pendingAttachmentsCount ?? 0) > 0 && (
              <Typography variant="body2" color="text.secondary">
                {syncStatus!.pendingAttachmentsCount}{' '}
                {syncStatus!.pendingAttachmentsCount === 1 ? 'attachment' : 'attachments'} queued to
                upload
              </Typography>
            )}
          </>
        )}
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          {device?.status !== 'approved' && (
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={checkAgain}
              disabled={checking}
            >
              Check again
            </Button>
          )}
          {device?.status === 'approved' && !syncStatus?.offline && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<SyncIcon />}
              onClick={handleSyncNow}
              disabled={checking || Boolean(syncStatus?.syncing)}
            >
              {checking || syncStatus?.syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          )}
          {window.ledgerworks?.server && (
            <Button
              component={RouterLink}
              to="/server"
              variant="text"
              size="small"
              startIcon={<DnsIcon />}
            >
              Server connection
            </Button>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}
