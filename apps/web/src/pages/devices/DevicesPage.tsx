import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Container from '@mui/material/Container';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import {
  DEFAULT_OFFLINE_LIMITS,
  suggestNumberPrefix,
  validateOfflineTimeLimits,
  type DeviceInfo,
  type OfflineTimeLimits,
} from '@ledgerworks/domain';
import {
  ApiError,
  approveDevice,
  deregisterDevice,
  revokeDevice,
  updateOfflineSettings,
} from '../../api';
import { useOfflineRestrictions } from '../../layout/AppLayout';
import { DeviceStatusChip } from './DeviceStatusChip';
import { PageHelpLine } from '../../components/PageHelpLine';

const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export interface DevicesData {
  devices: DeviceInfo[];
  settings: OfflineTimeLimits;
  canEditLimits?: boolean;
}

export function DevicesPage() {
  const loaderData = useLoaderData() as DevicesData | DeviceInfo[];
  const devices = Array.isArray(loaderData) ? loaderData : loaderData.devices;
  const settings = Array.isArray(loaderData) ? DEFAULT_OFFLINE_LIMITS : loaderData.settings;
  const canEditLimits = Array.isArray(loaderData) ? true : (loaderData.canEditLimits ?? true);
  const { syncStatus } = useOfflineRestrictions();
  const isOffline = Boolean(syncStatus?.offline);
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [approving, setApproving] = useState<DeviceInfo | null>(null);
  const [deregistering, setDeregistering] = useState<DeviceInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke(device: DeviceInfo) {
    setError(null);
    try {
      await revokeDevice(device.id);
      await revalidator.revalidate();
      setNotice(`${device.name} can no longer work offline.`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not revoke the device.');
    }
  }

  const columns: GridColDef<DeviceInfo>[] = [
    { field: 'name', headerName: 'Computer', flex: 1, minWidth: 180 },
    {
      field: 'id',
      headerName: 'Device ID',
      width: 140,
      renderCell: ({ value }) => (
        <Typography variant="code" title={value as string}>
          {(value as string).slice(0, 8)}
        </Typography>
      ),
    },
    { field: 'requestedByName', headerName: 'Requested by', flex: 1, minWidth: 160 },
    {
      field: 'requestedAt',
      headerName: 'Requested',
      width: 180,
      valueFormatter: (value: string) => dateTime.format(new Date(value)),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 220,
      renderCell: ({ row }) => <DeviceStatusChip status={row.status} wipedAt={row.wipedAt} />,
    },
    { field: 'numberPrefix', headerName: 'Number prefix', width: 140 },
    {
      field: 'actions',
      headerName: 'Actions',
      width: 240,
      sortable: false,
      renderCell: ({ row }) =>
        row.status === 'deregistered' ? (
          <Typography variant="body2" color="text.secondary">
            {row.wipedAt ? `Wiped ${dateTime.format(new Date(row.wipedAt))}` : 'Wipe pending'}
          </Typography>
        ) : (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', height: '100%' }}>
            {row.status === 'approved' ? (
              <Button
                size="small"
                color="error"
                aria-label={`Revoke ${row.name}`}
                disabled={isOffline}
                onClick={() => revoke(row)}
              >
                Revoke
              </Button>
            ) : (
              <Button
                size="small"
                variant="outlined"
                aria-label={`Approve ${row.name}`}
                disabled={isOffline}
                onClick={() => setApproving(row)}
              >
                Approve
              </Button>
            )}
            <Button
              size="small"
              color="error"
              variant="text"
              aria-label={`De-register ${row.name}`}
              disabled={isOffline}
              onClick={() => setDeregistering(row)}
            >
              De-register
            </Button>
          </Stack>
        ),
    },
  ];

  return (
    <Container component="main" maxWidth="lg" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Box>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/home')} sx={{ mb: 1 }}>
            Back to home
          </Button>
          <Typography variant="h4" component="h1">
            Devices
          </Typography>
          <PageHelpLine />
          <Typography color="text.secondary">
            Desktop installations that have asked to work offline. Each approved device numbers its
            offline documents with its own prefix so numbers never clash.
          </Typography>
        </Box>
        {error && <Alert severity="error">{error}</Alert>}
        <Paper variant="outlined">
          <DataGrid
            aria-label="Devices"
            rows={devices}
            columns={columns}
            autoHeight
            disableRowSelectionOnClick
            hideFooter={devices.length <= 25}
            localeText={{ noRowsLabel: 'No desktop installations have registered yet.' }}
            sx={{ border: 0 }}
          />
        </Paper>

        <OfflineLimitsSection
          key={`${settings.reminderDays}-${settings.postingBlockedDays}-${settings.readOnlyDays}`}
          settings={settings}
          isOffline={isOffline}
          canEdit={canEditLimits}
          onSaved={async () => {
            setError(null);
            await revalidator.revalidate();
            setNotice('Offline time limits saved.');
          }}
          onError={(message) => setError(message)}
        />
      </Stack>

      {approving && (
        <ApproveDialog
          device={approving}
          suggestion={suggestNumberPrefix(devices.map((device) => device.numberPrefix))}
          onClose={() => setApproving(null)}
          onApproved={(device) => {
            setApproving(null);
            setNotice(`${device.name} approved with prefix ${device.numberPrefix}.`);
          }}
        />
      )}
      {deregistering && (
        <DeregisterDialog
          device={deregistering}
          onClose={() => setDeregistering(null)}
          onDeregistered={(device) => {
            setDeregistering(null);
            setNotice(
              `${device.name} has been de-registered and will wipe its local database on next start or connection.`,
            );
          }}
        />
      )}
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
  );
}

function DeregisterDialog({
  device,
  onClose,
  onDeregistered,
}: {
  device: DeviceInfo;
  onClose: () => void;
  onDeregistered: (device: DeviceInfo) => void;
}) {
  const revalidator = useRevalidator();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleConfirm() {
    setSaving(true);
    setError(null);
    try {
      const updated = await deregisterDevice(device.id);
      await revalidator.revalidate();
      onDeregistered(updated);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not de-register the device.');
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>De-register {device.name}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="warning">
            De-registering permanently wipes all cached company data, offline sign-in credentials,
            and unsynced drafts on {device.name} the next time it starts or connects to the server.
          </Alert>
          <Typography variant="body2" color="text.secondary">
            Device ID{' '}
            <Typography component="span" variant="code">
              {device.id}
            </Typography>{' '}
            will be blocked from syncing and returned to the device registration screen.
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={handleConfirm} color="error" variant="contained" disabled={saving}>
          {saving ? 'De-registering…' : 'De-register device'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ApproveDialog({
  device,
  suggestion,
  onClose,
  onApproved,
}: {
  device: DeviceInfo;
  suggestion: string;
  onClose: () => void;
  onApproved: (device: DeviceInfo) => void;
}) {
  const revalidator = useRevalidator();
  const [prefix, setPrefix] = useState(device.numberPrefix ?? suggestion);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const approved = await approveDevice(device.id, prefix);
      await revalidator.revalidate();
      onApproved(approved);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not approve the device.');
      setSaving(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        <DialogTitle>Approve {device.name}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography color="text.secondary">
              Requested by {device.requestedByName ?? 'an unknown user'} on{' '}
              {dateTime.format(new Date(device.requestedAt))}.
            </Typography>
            <TextField
              label="Number prefix"
              value={prefix}
              onChange={(event) => setPrefix(event.target.value.toUpperCase())}
              required
              autoFocus
              fullWidth
              error={Boolean(error)}
              helperText={
                error ?? `Offline voucher numbers will look like ${prefix || suggestion}-0001.`
              }
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            Approve device
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function OfflineLimitsSection({
  settings,
  isOffline,
  canEdit,
  onSaved,
  onError,
}: {
  settings: OfflineTimeLimits;
  isOffline: boolean;
  canEdit: boolean;
  onSaved: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [reminderDays, setReminderDays] = useState(String(settings.reminderDays));
  const [postingBlockedDays, setPostingBlockedDays] = useState(String(settings.postingBlockedDays));
  const [readOnlyDays, setReadOnlyDays] = useState(String(settings.readOnlyDays));
  const [limitErrors, setLimitErrors] = useState<Record<string, string>>({});
  const [savingLimits, setSavingLimits] = useState(false);
  const disabled = savingLimits || isOffline || !canEdit;

  async function handleSaveLimits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    onError(null);
    const candidate = {
      reminderDays: reminderDays.trim() === '' ? Number.NaN : Number(reminderDays),
      postingBlockedDays:
        postingBlockedDays.trim() === '' ? Number.NaN : Number(postingBlockedDays),
      readOnlyDays: readOnlyDays.trim() === '' ? Number.NaN : Number(readOnlyDays),
    };
    const errors = validateOfflineTimeLimits(candidate);
    if (Object.keys(errors).length > 0) {
      setLimitErrors(errors);
      return;
    }
    setLimitErrors({});
    setSavingLimits(true);
    try {
      await updateOfflineSettings(candidate);
      await onSaved();
    } catch (caught) {
      if (caught instanceof ApiError && Object.keys(caught.fieldErrors).length > 0) {
        setLimitErrors(caught.fieldErrors);
      } else {
        onError(
          caught instanceof ApiError ? caught.message : 'Could not save offline time limits.',
        );
      }
    } finally {
      setSavingLimits(false);
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: 3 }}>
      <Box component="form" onSubmit={handleSaveLimits} noValidate>
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="h6" component="h2">
              Offline time limits
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Configure how many days approved desktop computers can work without syncing before
              showing a reminder, disabling offline posting, and entering read-only mode.
            </Typography>
          </Box>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="flex-start">
            <TextField
              label="Reminder banner (days)"
              type="number"
              value={reminderDays}
              onChange={(event) => setReminderDays(event.target.value)}
              disabled={disabled}
              fullWidth
              slotProps={{ htmlInput: { min: 1, max: 88, step: 1 } }}
              error={Boolean(limitErrors.reminderDays)}
              helperText={limitErrors.reminderDays ?? 'Show a sync reminder banner'}
            />
            <TextField
              label="Block offline posting (days)"
              type="number"
              value={postingBlockedDays}
              onChange={(event) => setPostingBlockedDays(event.target.value)}
              disabled={disabled}
              fullWidth
              slotProps={{ htmlInput: { min: 2, max: 89, step: 1 } }}
              error={Boolean(limitErrors.postingBlockedDays)}
              helperText={limitErrors.postingBlockedDays ?? 'Allow drafts, disable posting'}
            />
            <TextField
              label="Read-only offline mode (days)"
              type="number"
              value={readOnlyDays}
              onChange={(event) => setReadOnlyDays(event.target.value)}
              disabled={disabled}
              fullWidth
              slotProps={{ htmlInput: { min: 3, max: 90, step: 1 } }}
              error={Boolean(limitErrors.readOnlyDays)}
              helperText={limitErrors.readOnlyDays ?? 'Disable all offline changes (max 90)'}
            />
          </Stack>
          <Box>
            <Button type="submit" variant="contained" disabled={disabled}>
              Save offline limits
            </Button>
          </Box>
        </Stack>
      </Box>
    </Paper>
  );
}
