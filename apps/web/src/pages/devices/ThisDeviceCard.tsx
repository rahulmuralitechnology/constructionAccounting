import { useState } from 'react';
import { useRevalidator } from 'react-router';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import RefreshIcon from '@mui/icons-material/Refresh';
import type { DeviceInfo } from '@ledgerworks/domain';
import { DeviceStatusChip } from './DeviceStatusChip';

const MESSAGES = {
  pending:
    'An administrator needs to approve this computer before it can work offline. You can keep working online meanwhile.',
  approved:
    'This computer can work offline. Documents created offline are numbered with its prefix.',
  revoked: 'This computer is no longer allowed to work offline. Contact your administrator.',
} as const;

/** Registration status of the desktop installation, shown on the desktop home page. */
export function ThisDeviceCard({ device, error }: { device: DeviceInfo | null; error?: string }) {
  const revalidator = useRevalidator();
  const [checking, setChecking] = useState(false);

  async function checkAgain() {
    setChecking(true);
    await revalidator.revalidate();
    setChecking(false);
  }

  return (
    <Paper
      variant="outlined"
      component="section"
      aria-labelledby="this-device-title"
      sx={{ p: 3, mt: 3 }}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Typography id="this-device-title" variant="h6" component="h2">
            This device
          </Typography>
          {device && <DeviceStatusChip status={device.status} />}
        </Stack>
        {error && <Alert severity="error">{error}</Alert>}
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
          </>
        )}
        {device?.status !== 'approved' && (
          <Button
            variant="outlined"
            startIcon={<RefreshIcon />}
            onClick={checkAgain}
            disabled={checking}
            sx={{ alignSelf: 'flex-start' }}
          >
            Check again
          </Button>
        )}
      </Stack>
    </Paper>
  );
}
