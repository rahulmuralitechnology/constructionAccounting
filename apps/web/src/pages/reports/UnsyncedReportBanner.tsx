import { useState } from 'react';
import { Link as RouterLink, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import SyncIcon from '@mui/icons-material/Sync';
import { formatUnsyncedReportMessage } from '@ledgerworks/domain';
import { syncNow } from '../../api';
import { useSyncStatus } from '../../layout/AppLayout';

/**
 * Shown on desktop accounting reports when locally posted entries have not synced to the server yet.
 */
export function UnsyncedReportBanner({ companyId }: { companyId: string }) {
  const syncStatus = useSyncStatus();
  const revalidator = useRevalidator();
  const [syncing, setSyncing] = useState(false);

  const count = syncStatus?.unsyncedPostedByCompany?.[companyId] ?? 0;
  const message = formatUnsyncedReportMessage(count);
  if (!message) return null;

  async function handleSyncNow() {
    setSyncing(true);
    try {
      await syncNow();
      await revalidator.revalidate();
    } catch {
      await revalidator.revalidate();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Alert
      severity="info"
      role="alert"
      aria-label="Unsynced report entries"
      action={
        window.ledgerworks ? (
          syncStatus?.offline ? (
            window.ledgerworks.server ? (
              <Button component={RouterLink} to="/server" color="inherit" size="small">
                Server connection
              </Button>
            ) : undefined
          ) : (
            <Button
              color="inherit"
              size="small"
              startIcon={<SyncIcon />}
              onClick={handleSyncNow}
              disabled={syncing || Boolean(syncStatus?.syncing)}
            >
              {syncing || syncStatus?.syncing ? 'Syncing…' : 'Sync now'}
            </Button>
          )
        ) : undefined
      }
    >
      {message}
    </Alert>
  );
}
