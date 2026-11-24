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
import { suggestNumberPrefix, type DeviceInfo } from '@ledgerworks/domain';
import { ApiError, approveDevice, revokeDevice } from '../../api';
import { DeviceStatusChip } from './DeviceStatusChip';

const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function DevicesPage() {
  const devices = useLoaderData() as DeviceInfo[];
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [approving, setApproving] = useState<DeviceInfo | null>(null);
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
      width: 190,
      renderCell: ({ row }) => <DeviceStatusChip status={row.status} />,
    },
    { field: 'numberPrefix', headerName: 'Number prefix', width: 140 },
    {
      field: 'actions',
      headerName: 'Actions',
      width: 140,
      sortable: false,
      renderCell: ({ row }) =>
        row.status === 'approved' ? (
          <Button
            size="small"
            color="error"
            aria-label={`Revoke ${row.name}`}
            onClick={() => revoke(row)}
          >
            Revoke
          </Button>
        ) : (
          <Button
            size="small"
            variant="outlined"
            aria-label={`Approve ${row.name}`}
            onClick={() => setApproving(row)}
          >
            Approve
          </Button>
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
      <Snackbar
        open={notice !== null}
        autoHideDuration={6000}
        onClose={() => setNotice(null)}
        message={notice}
      />
    </Container>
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
